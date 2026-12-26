// قراءة جهات الاتصال (تحديث 071): نص ملصوق بأي ترتيب، أو ملف vcf من الجوال، أو جدول Excel / CSV
import { normalizeName, similarity } from './normalize.js';
import { parseCSV } from './xlsx.js';

const HIDDEN = /[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g; // علامات اتجاه خفية تنسخها الجوالات (تبقى \u200d لأنها من الإيموجي)
const latin = s => s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6f0);
const PHONE_LABEL = '(?:رقم )?(?:الجوال|جوال|الهاتف|هاتف|الواتساب|الواتس|واتساب|واتس|التواصل|الموبايل|موبايل)|رقمها|الرقم|رقم|(?:tele)?phone|mobile|cell|tel|whatsapp|iphone|home|work';
const LABEL_END = new RegExp(`(?:^|[\\s,،:|-])(?:${PHONE_LABEL})\\s*[:=-]*\\s*$`, 'i');
const LABEL_START = new RegExp(`^\\s*(?:(?:${PHONE_LABEL})\\s*(?:[:=]|$)|(?:الاسم|اسم الطالبة|الطالبة|name)\\s*[:=])\\s*`, 'i');
const SKIP = new Set(['الاسم', 'اسم', 'الاسماء', 'اسم الطالبه', 'اسماء الطالبات', 'الطالبه', 'الطالبات', 'جهات الاتصال', 'جهه اتصال', 'رقم', 'الرقم', 'الجوال', 'جوال', 'رقم الجوال', 'الهاتف', 'هاتف', 'رقم الهاتف', 'واتساب', 'واتس',
  'التواصل', 'رقم التواصل', 'المنزل', 'العمل', 'ملاحظات', 'المستوي', 'الدوره', 'انت', 'you', 'name', 'names', 'phone', 'mobile', 'home', 'work', 'iphone', 'contacts', 'email']);

/** يزيل الإيموجي وأرقام الإيموجي (8️⃣) والأرقام: للمطابقة فقط */
export const bareName = n => normalizeName(String(n ?? '').replace(/[0-9#*]\ufe0f?\u20e3/g, ' ')).replace(/[0-9]/g, ' ').replace(/\s+/g, ' ').trim();
const isName = s => { const n = bareName(s); return n.replace(/ /g, '').length >= 2 && !SKIP.has(n) && !/https?:|www\.|\S@\S+\.\S/i.test(s); };
function cleanName(s) {
  let t = s.replace(/\S+@\S+\.\S+/g, ' ').replace(/\s+/g, ' ');
  t = t.replace(/^[\s>*"'~•\-–—:.,|_/]+/, '').replace(/^[0-9٠-٩۰-۹]{1,3}\s*[-–.):/ـ]+\s*(?=\D)/, '').replace(/^[0-9٠-٩]{1,3}\s+(?=\D)/, '');
  for (let i = 0; i < 2; i++) t = t.replace(LABEL_START, '').replace(LABEL_END, '');
  return t.replace(/\(\s*\)/g, '').replace(/^[\s>*"'~•\-–—:.,|_/]+|[\s"'•\-–—:.,|_/=*]+$/g, '').trim();
}

const digits = p => String(p || '').replace(/\D/g, '');
export function cleanPhone(raw) {
  let t = latin(String(raw ?? '')).trim().replace(/^\(?[1-9]\d?[\s\-)]+(?=\+|0\d{7}|5\d{8}$|9665)/, '');
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(t)) return null; // تاريخ
  const d = digits(t); return d.length >= 8 && d.length <= 15 ? (t.startsWith('+') ? '+' : '') + d : null;
}
/** الرقم نفسه مهما اختلفت كتابته: +966501234567 = 0501234567 */
export function samePhone(a, b) {
  const x = digits(a).replace(/^0+/, ''), y = digits(b).replace(/^0+/, ''), [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 8 && l.endsWith(s);
}

/** قطع جزء من السطر بالترتيب: { n: اسم } أو { p: رقم } */
function pieces(line) {
  const flat = latin(line), out = []; let at = 0;
  const text = s => { for (const x of s.split(/\t|:::/)) { const n = cleanName(x); if (isName(n)) out.push({ n }); } };
  for (const m of flat.matchAll(/(?:\+|00)?\s?\(?\d[\d \u00a0\-()]{5,28}\d/g)) {
    const parts = digits(m[0]).length > 13 ? m[0].split(/[\s\u00a0]+(?=\+|0|5\d{8}|9665)/) : [m[0]], ps = parts.map(p => cleanPhone(p.replace(/^\+\s/, '+'))).filter(Boolean);
    if (!ps.length) continue;
    text(line.slice(at, m.index)); ps.forEach(p => out.push({ p })); at = m.index + m[0].length;
  }
  text(line.slice(at));
  return out;
}
/** اسم ثم رقم ثم اسم ثم رقم (أو العكس) ← [{ n, p }]، وإلا null */
const paired = l => l.length && l.length % 2 === 0 && l.every((x, i) => !(x.n && x.p) && !!x.n === (i % 2 ? !l[0].n : !!l[0].n)) ? l.filter((_, i) => i % 2 === 0).map((x, i) => ({ ...x, ...l[i * 2 + 1] })) : null;
/** قطع السطر كله: الاسم والرقم المتجاوران بلا فاصلة قطعة واحدة { n, p } */
function lineItems(line) {
  const one = l => { const N = l.filter(x => x.n), P = l.filter(x => x.p); return N.length === 1 && P.length ? [{ n: N[0].n, p: P[0].p }] : paired(l) || l; };
  if (line.includes('\t')) { const l = pieces(line), n = l.find(x => x.n), p = l.find(x => x.p); return n && p ? [{ ...n, ...p }] : [n || p].filter(Boolean); } // صف جدول: أول اسم وأول رقم
  const l = line.split(/[,،;؛]/).flatMap(x => one(pieces(x)));
  return paired(l) || l;
}

function vcards(text) {
  const out = [], lines = [];
  for (const l of text.replace(/\r/g, '').split('\n')) {
    const last = lines.length - 1;
    if (/^[ \t]/.test(l) && last >= 0) lines[last] += l.slice(1);
    else if (last >= 0 && /QUOTED-PRINTABLE/i.test(lines[last].split(':')[0]) && lines[last].endsWith('=')) lines[last] = lines[last].slice(0, -1) + l;
    else lines.push(l);
  }
  const value = (head, v) => {
    if (/QUOTED-PRINTABLE/i.test(head)) { try { v = decodeURIComponent(v.replace(/%/g, '%25').replace(/=([0-9A-F]{2})/gi, '%$1')); } catch { /* يبقى كما هو */ } }
    return v;
  };
  const plain = v => v.replace(/\\n/gi, ' ').replace(/\\([,;:\\])/g, '$1').replace(HIDDEN, '').replace(/\s+/g, ' ').trim();
  let c = null;
  for (const l of lines) {
    if (/^BEGIN:VCARD/i.test(l)) { c = { fn: '', n: '', tel: [] }; continue; }
    if (!c) continue;
    if (/^END:VCARD/i.test(l)) { out.push({ name: c.fn || c.n, phone: (c.tel.find(t => t.cell) || c.tel[0])?.p || null }); c = null; continue; }
    const i = l.indexOf(':'); if (i < 0) continue;
    const head = l.slice(0, i), key = head.split(';')[0].replace(/^.*\./, '').toUpperCase(), v = value(head, l.slice(i + 1));
    if (key === 'FN') c.fn = plain(v);
    else if (key === 'N') { const p = v.split(/(?<!\\);/).map(plain); c.n = [p[1], p[2], p[0]].filter(Boolean).join(' '); }
    else if (key === 'TEL') { const p = cleanPhone(v.replace(/^tel:/i, '').replace(HIDDEN, '')); if (p) c.tel.push({ p, cell: /cell|mobile|iphone/i.test(head) }); }
  }
  return out;
}

/** جدول له عناوين أعمدة (تصدير جوجل أو Excel). null إن لم توجد عناوين */
function headed(rows) {
  const norm = c => normalizeName(c).replace(/ \d+/g, '');
  for (let h = 0; h < Math.min(3, rows.length); h++) {
    const H = rows[h].map(norm), find = re => H.findIndex(c => re.test(c));
    const first = find(/^(first|given) name$|^الاسم الاول$/), mid = find(/^(middle|additional) name$|^اسم الاب$/), last = find(/^(last|family) name$|^الاسم الاخير$|^(اسم )?العايله$/);
    let full = find(/^(name|full name|display name|اسم|الاسم|الاسماء|(ال)?اسم (الطالبه|الكامل|الثلاثي)|الطالبه)$/); if (full < 0 && first < 0) continue;
    const tel = H.map((c, i) => /phone|mobile|^tel|جوال|هاتف|واتس|التواصل|موبايل/.test(c) && !/label|type|fax|نوع/.test(c) ? i : -1).filter(i => i >= 0);
    if (rows[h].filter(c => String(c).trim()).length < 2) continue;
    return rows.slice(h + 1).map(r => {
      const parts = [first, mid, last].filter(i => i >= 0).map(i => String(r[i] ?? '').trim()).filter(Boolean).join(' ');
      return { name: cleanName(String((first >= 0 && parts) || r[full] || '').replace(HIDDEN, '')), phone: tel.flatMap(i => String(r[i] ?? '').split(':::')).map(p => cleanPhone(p.replace(HIDDEN, ''))).find(Boolean) || null };
    }).filter(e => e.name || e.phone);
  }
  return null;
}

/**
 * النتيجة: { entries: [{ name, phone }], orphans: [أرقام بلا أسماء] }
 * input: نص، أو صفوف جدول (مصفوفة خلايا)
 */
export function parseContacts(input) {
  const entries = [], orphans = [];
  const add = (name, phone = null) => { const e = { name: name.replace(/\s+/g, ' ').trim().slice(0, 150), phone }; entries.push(e); return e; };
  const done = () => ({ entries, orphans: [...new Set(orphans)] });
  const take = list => { for (const e of list) if (isName(e.name)) add(e.name, e.phone); else if (e.phone) orphans.push(e.phone); };
  let text;
  if (Array.isArray(input)) {
    const t = headed(input); if (t) { take(t); return done(); }
    text = input.map(r => r.length > 1 ? r.map(c => String(c ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t') : String(r[0] ?? '')).join('\n');
  } else {
    text = String(input ?? '');
    if (/BEGIN:VCARD/i.test(text)) { take(vcards(text)); text = text.replace(/BEGIN:VCARD[\s\S]*?END:VCARD/gi, ''); }
    const top = text.trimStart().split('\n')[0];
    if (/\t/.test(top) || /(first|given|last|full|display) name|^"?name"?,/i.test(top)) { const t = headed(parseCSV(text.trim())); if (t) { take(t); return done(); } }
  }
  text = text.replace(HIDDEN, '');
  const lines = text.replace(/\r/g, '\n').split('\n').filter(l => l.trim()).map(lineItems).filter(l => l.length);
  const only = (l, k) => l?.length === 1 && !!l[0][k] && !l[0][k === 'n' ? 'p' : 'n'];
  // الرقم في سطر وحده: يتبع الاسم الذي قبله، إلا إذا كانت القائمة تبدأ بالأرقام فيتبع الاسم الذي بعده
  const phoneFirst = only(lines[0], 'p') && only(lines[1], 'n');
  let wait = null, prev = null;
  const drop = () => { if (wait) orphans.push(wait); wait = null; };
  for (const l of lines) {
    if (only(l, 'p')) {
      if (phoneFirst) { drop(); wait = l[0].p; }
      else if (prev) { if (!prev.phone) prev.phone = l[0].p; } // رقم ثانٍ للاسم نفسه يُترك
      else orphans.push(l[0].p);
    } else if (only(l, 'n')) { prev = add(l[0].n, wait); wait = null; }
    else { drop(); prev = null; l.forEach(x => { if (x.n) add(x.n, x.p); else orphans.push(x.p); }); } // أسماء وأرقام متفرقة (مثل أعضاء مجموعة واتساب): لا نخمّن صاحبة الرقم
  }
  drop();
  return done();
}

// عدد الأحرف المشتركة بين اسمين: فحص سريع يستبعد البعيد قبل حساب التشابه الكامل
const bag = k => { const b = new Uint8Array(64); for (const ch of k) b[ch.charCodeAt(0) & 63]++; return b; };
const shared = (a, b) => { let n = 0; for (let i = 0; i < 64; i++) n += a[i] < b[i] ? a[i] : b[i]; return n; };

/**
 * مطابقة جهات الاتصال مع السجل. students: [{ id, full_name, phone }]، aliases: [{ student_id, alias }]
 * kind: match نفسها أكيد | ask تُسأل عنها (cands: [{ s, why }]) | new | dup مكررة في القائمة
 */
export function matchContacts(entries, students, aliases = []) {
  const byId = new Map(students.map(s => [s.id, s])), names = [], byKey = new Map(), byTail = new Map();
  const put = (m, k, v) => { if (!k) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
  const addName = (s, n) => { const bare = bareName(n); if (!bare) return; names.push({ s, bare, key: bare.replace(/ /g, ''), first: bare.split(' ')[0], one: !bare.includes(' '), words: bare.split(' '), bag: bag(bare.replace(/ /g, '')) }); put(byKey, bare.replace(/ /g, ''), s); };
  students.forEach(s => { addName(s, s.full_name); if (digits(s.phone).length >= 8) put(byTail, digits(s.phone).slice(-8), s); });
  aliases.forEach(a => { const s = byId.get(a.student_id); if (s) addName(s, a.alias); });
  const out = [], seen = new Map();
  entries.forEach(e => {
    const bare = bareName(e.name), key = bare.replace(/ /g, ''), r = { name: e.name, phone: e.phone || null, kind: 'new', s: null, cands: [] };
    const twin = (seen.get(key) || []).find(x => !x.phone || !r.phone || samePhone(x.phone, r.phone));
    if (twin) { if (!twin.phone && r.phone) { twin.phone = r.phone; } r.kind = 'dup'; r.of = twin; out.push(r); return; }
    seen.set(key, [...(seen.get(key) || []), r]); out.push(r);
  });
  for (const r of out) {
    if (r.kind === 'dup') continue;
    const bare = bareName(r.name), key = bare.replace(/ /g, ''), first = bare.split(' ')[0], one = !bare.includes(' '), words = bare.split(' '), mine = bag(key);
    const exact = [...(byKey.get(key) || [])], sameNo = r.phone ? [...(byTail.get(digits(r.phone).slice(-8)) || [])].filter(s => samePhone(s.phone, r.phone)) : [];
    const both = exact.filter(s => sameNo.includes(s)), clash = s => r.phone && digits(s.phone).length >= 8 && !samePhone(s.phone, r.phone);
    if (both.length === 1) { r.kind = 'match'; r.s = both[0]; continue; }
    // الاسم نفسه ولا شيء يعارضه. اسم من كلمة واحدة لا يكفي وحده
    if (exact.length === 1 && !sameNo.length && !clash(exact[0]) && !one) { r.kind = 'match'; r.s = exact[0]; continue; }
    const c = new Map(), cand = (s, why, score) => { const o = c.get(s.id); if (!o || o.score < score) c.set(s.id, { s, why, score }); };
    sameNo.forEach(s => cand(s, exact.includes(s) ? 'الاسم والرقم نفسهما' : 'الرقم نفسه', 3));
    exact.forEach(s => cand(s, clash(s) ? 'الاسم نفسه والرقم مختلف' : 'الاسم نفسه', 2));
    for (const n of names) {
      if (c.has(n.s.id) && c.get(n.s.id).score >= 2) continue;
      if ((one || n.one) && n.first === first) { cand(n.s, 'الاسم الأول نفسه', 0.7); continue; }
      if (shared(mine, n.bag) / Math.max(key.length, n.key.length) < 0.65 && n.words.filter(w => words.includes(w)).length < 2) continue;
      const sc = similarity(bare, n.bare); if (sc >= 0.78) cand(n.s, 'الاسم متشابه', sc);
    }
    if (c.size) { r.kind = 'ask'; r.cands = [...c.values()].sort((a, b) => b.score - a.score).slice(0, 5); }
  }
  return out;
}
