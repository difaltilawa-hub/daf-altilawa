// تطبيع الأسماء العربية ومطابقتها — نفس قواعد الدالة normalize_ar_name في قاعدة البيانات
const TASHKEEL = /[ً-ٰٟۖ-ۭـ]/g;

export function normalizeName(input) {
  if (input == null) return '';
  let s = String(input).replace(TASHKEEL, '');
  s = s.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
  s = s.replace(/[^ء-يa-zA-Z0-9 ]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim().toLowerCase();
  s = s.replace(/(^| )عبد (ال)/g, '$1عبد$2');
  return s;
}

/** مفتاح المطابقة المؤكدة: الاسم المطبّع بدون مسافات */
export function matchKey(name) { return normalizeName(name).replace(/ /g, ''); }

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** درجة تشابه بين 0 و 1 */
export function similarity(a, b) {
  const na = normalizeName(a), nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na.replace(/ /g, '') === nb.replace(/ /g, '')) return 1;
  const ca = na.replace(/ /g, ''), cb = nb.replace(/ /g, '');
  const lev = 1 - levenshtein(ca, cb) / Math.max(ca.length, cb.length);
  const ta = na.split(' '), tb = nb.split(' ');
  const setB = new Set(tb);
  const common = ta.filter(t => setB.has(t)).length;
  let tokenScore = 0;
  const [shorter, longer] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  // اسم مختصر محتوى بالكامل في اسم أطول: "أسماء الجناحي" ⊂ "أسماء محمد الجناحي"
  if (shorter.length >= 2 && shorter.every(t => longer.includes(t)) && shorter[0] === longer[0]) tokenScore = 0.86;
  else tokenScore = (common / Math.max(ta.length, tb.length)) * 0.8;
  // نفس الاسم الأول مع تشابه كبير في الباقي
  let fuzzyTokens = 0;
  if (ta.length === tb.length && ta.length > 1) {
    const per = ta.map((t, i) => 1 - levenshtein(t, tb[i]) / Math.max(t.length, tb[i].length));
    fuzzyTokens = per.reduce((x, y) => x + y, 0) / per.length;
  }
  return Math.max(lev, tokenScore, fuzzyTokens * 0.98);
}

const HEADER_WORDS = new Set(['الاسم', 'اسم', 'الاسماء', 'اسم الطالبه', 'اسماء الطالبات', 'الطالبه', 'الطالبات', 'م', 'رقم', 'الرقم', 'الاسم الكامل', 'الاسم الثلاثي',
  'الجوال', 'رقم الجوال', 'الهاتف', 'رقم الهاتف', 'التواصل', 'رقم التواصل', 'ملاحظات', 'الملاحظات', 'الحاله', 'المستوي', 'name', 'names', 'student', 'phone', 'mobile']);
const PHONE_RE = /^\+?[\d٠-٩\s()\-]{7,20}$/;
const toLatinDigits = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

function cleanCell(c) {
  return String(c ?? '').replace(/^\s*[\d٠-٩]+\s*[-.)\/ـ:]+\s*/, '').replace(/^\s*[\d٠-٩]+\s+(?=\D)/, '').trim();
}
function looksLikeName(c) {
  const n = normalizeName(c);
  return n.length >= 2 && /[ء-يa-z]/.test(n) && !HEADER_WORDS.has(n);
}

/** يحوّل صفوفًا (مصفوفة خلايا) إلى قائمة {name, phone} */
export function rowsToEntries(rows, nameCol = null) {
  const out = [];
  for (const row of rows) {
    const cells = row.map(c => String(c ?? '').trim()).filter(c => c !== '');
    if (!cells.length) continue;
    if (cells.some(c => HEADER_WORDS.has(normalizeName(c))) && cells.length > 1) continue; // صف عناوين الأعمدة
    let name = null, phone = null;
    if (nameCol != null) name = cleanCell(row[nameCol] ?? '');
    else name = cells.map(cleanCell).find(looksLikeName) || null;
    const ph = cells.find(c => PHONE_RE.test(c) && /\d{7,}|[٠-٩]{7,}/.test(c.replace(/\D/g, '') || c));
    if (ph) phone = toLatinDigits(ph).replace(/[^\d+]/g, '');
    if (name && looksLikeName(name)) out.push({ name: name.replace(/\s+/g, ' '), phone });
  }
  return out;
}

/** تحليل نص ملصوق من Word أو Excel أو مكتوب يدويًا */
export function parseNameList(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const rows = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.includes('\t')) { rows.push(line.split('\t')); continue; }       // صف من Excel
    const parts = line.split(/[,;،؛]/).map(p => p.trim()).filter(Boolean);
    const nameParts = parts.filter(p => looksLikeName(cleanCell(p)) && !/\d{5,}/.test(p));
    if (nameParts.length > 1 && nameParts.length === parts.length) nameParts.forEach(p => rows.push([p])); // قائمة مفصولة بفواصل
    else rows.push(parts.length ? parts : [line]);
  }
  return rowsToEntries(rows);
}

/**
 * مطابقة قائمة أسماء مع الطالبات الموجودات.
 * students: [{id, full_name, student_no}] ، aliases: [{student_id, alias}]
 * enrolledIds: Set بمعرّفات الطالبات المسجلات مسبقًا في الدورة المستهدفة
 * النتيجة لكل اسم: kind = 'match' | 'new' | 'review' | 'dup'
 */
export function matchEntries(entries, students, aliases = [], enrolledIds = new Set(), opts = {}) {
  const threshold = opts.threshold ?? 0.78;
  const byKey = new Map();
  const add = (key, st) => { if (!byKey.has(key)) byKey.set(key, new Map()); byKey.get(key).set(st.id, st); };
  const byId = new Map(students.map(s => [s.id, s]));
  for (const s of students) add(matchKey(s.full_name), s);
  for (const a of aliases) { const s = byId.get(a.student_id); if (s) add(matchKey(a.alias), s); }

  const seen = new Map();
  return entries.map((e, idx) => {
    const key = matchKey(e.name);
    const res = { idx, name: e.name, phone: e.phone || null, key, kind: 'new', student: null, candidates: [], dupOf: null, alreadyEnrolled: false };
    if (seen.has(key)) { res.kind = 'dup'; res.dupOf = seen.get(key); return res; }
    seen.set(key, idx);
    const exact = byKey.get(key);
    if (exact && exact.size === 1) {
      res.kind = 'match'; res.student = [...exact.values()][0];
    } else if (exact && exact.size > 1) {
      res.kind = 'review'; res.candidates = [...exact.values()].map(s => ({ student: s, score: 1 }));
    } else {
      const cands = [];
      for (const s of students) {
        const sc = similarity(e.name, s.full_name);
        if (sc >= threshold) cands.push({ student: s, score: sc });
      }
      for (const a of aliases) {
        const s = byId.get(a.student_id); if (!s) continue;
        const sc = similarity(e.name, a.alias);
        const ex = cands.find(c => c.student.id === s.id);
        if (sc >= threshold) { if (ex) ex.score = Math.max(ex.score, sc); else cands.push({ student: s, score: sc }); }
      }
      cands.sort((x, y) => y.score - x.score);
      if (cands.length) { res.kind = 'review'; res.candidates = cands.slice(0, 4); }
    }
    if (res.student && enrolledIds.has(res.student.id)) res.alreadyEnrolled = true;
    return res;
  });
}

/** الاسم للعرض بدون إيموجي (للتقارير وصفحات المعلمات والمشرفات). صفحة الطالبات والتقارير العامة تعرض الاسم كما هو. */
export function plainName(name) {
  return String(name ?? '')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\u200D\uFE0E\uFE0F\u20E3]/gu, '')
    .replace(/\s+/g, ' ').trim();
}
