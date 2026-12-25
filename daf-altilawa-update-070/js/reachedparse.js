// قراءة قائمة «اسم الطالبة: أين وصلت» الملصوقة من واتساب أو Word أو Excel (تحديث 069)
import { normalizeName, matchKey, similarity, plainName } from './normalize.js';

const SURAHS = `الفاتحة|البقرة|آل عمران|النساء|المائدة|الأنعام|الأعراف|الأنفال|التوبة|يونس|هود|يوسف|الرعد|إبراهيم|الحجر|النحل|الإسراء|الكهف|مريم|طه|الأنبياء|الحج|المؤمنون|النور|الفرقان|الشعراء|النمل|القصص|العنكبوت|الروم|لقمان|السجدة|الأحزاب|سبأ|فاطر|يس|الصافات|ص|الزمر|غافر|فصلت|الشورى|الزخرف|الدخان|الجاثية|الأحقاف|محمد|الفتح|الحجرات|ق|الذاريات|الطور|النجم|القمر|الرحمن|الواقعة|الحديد|المجادلة|الحشر|الممتحنة|الصف|الجمعة|المنافقون|التغابن|الطلاق|التحريم|الملك|القلم|الحاقة|المعارج|نوح|الجن|المزمل|المدثر|القيامة|الإنسان|المرسلات|النبأ|النازعات|عبس|التكوير|الانفطار|المطففين|الانشقاق|البروج|الطارق|الأعلى|الغاشية|الفجر|البلد|الشمس|الليل|الضحى|الشرح|التين|العلق|القدر|البينة|الزلزلة|العاديات|القارعة|التكاثر|العصر|الهمزة|الفيل|قريش|الماعون|الكوثر|الكافرون|النصر|المسد|الإخلاص|الفلق|الناس`;
const SURAH = new Set(SURAHS.split('|').flatMap(s => { const k = matchKey(s); return k.length > 3 && k.startsWith('ال') && k !== 'العمران' ? [k, k.slice(2)] : [k]; }));
// عدد آيات كل سورة بالترتيب، وأسماء أخرى شائعة للسور
const AYAT = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
const COUNT = new Map(SURAHS.split('|').flatMap((s, i) => { const k = matchKey(s); return [[k, AYAT[i]], ...(k.length > 3 && k.startsWith('ال') ? [[k.slice(2), AYAT[i]]] : [])]; }));
for (const [a, b] of Object.entries({ 'براءة': 'التوبة', 'ياسين': 'يس', 'المؤمنين': 'المؤمنون', 'المنافقين': 'المنافقون', 'الكافرين': 'الكافرون', 'المطففون': 'المطففين', 'الدهر': 'الإنسان', 'تبارك': 'الملك', 'عم': 'النبأ', 'الانشراح': 'الشرح', 'الزلزال': 'الزلزلة', 'اللهب': 'المسد', 'الصمد': 'الإخلاص', 'القتال': 'محمد', 'المؤمن': 'غافر', 'النباء': 'النبأ', 'اقرأ': 'العلق' })) COUNT.set(matchKey(a), COUNT.get(matchKey(b)));
const PAGE = new Set(['صفحه', 'الصفحه', 'جزء', 'الجزء', 'اجزاء', 'حزب', 'الحزب', 'وجه', 'الوجه', 'ربع', 'الربع', 'ص']);
const WHOLE = new Set([...PAGE, 'ختمت', 'خاتمه', 'الختمه', 'القران']);
/** سبب التنبيه على المكان المكتوب: سورة غير معروفة، أو رقم آية أكبر من آيات السورة. '' = سليم */
export function placeProblem(place) {
  const w = words(place); let cur = null, page = false, known = false;
  for (let k = 0; k < w.length; k++) {
    const two = w[k].n === 'ال' && w[k + 1] && COUNT.has('ال' + w[k + 1].n), key = two ? 'ال' + w[k + 1].n : w[k].n;
    if (COUNT.has(key) && !(key === 'ص' && cur)) { cur = { name: two ? `${w[k].t} ${w[k + 1].t}` : w[k].t, n: COUNT.get(key) }; page = false; known = true; if (two) k++; continue; }
    if (WHOLE.has(key)) { page = PAGE.has(key); known = true; continue; }
    if (AYAH.has(key)) page = false;
    if (!cur || page) continue;
    for (const x of digits(w[k].t).match(/^\d+$/) || []) if (+x > cur.n || +x === 0) return `آيات سورة ${cur.name} ${cur.n} فقط`;
  }
  return known ? '' : 'اسم السورة غير واضح';
}

// كلمة تدل على أن ما بعدها مكان وليس اسمًا
const PLACE = new Set(['سوره', 'السوره', 'جزء', 'الجزء', 'صفحه', 'الصفحه', 'حزب', 'الحزب', 'وجه', 'الوجه', 'ختمت', 'خاتمه', 'وصلت', 'الي', 'عند', 'نهايه', 'بدايه', 'اخر', 'اول', 'منتصف', 'نصف', 'ربع', 'انهت', 'وقفت', 'توقفت']);
const AYAH = new Set(['ايه', 'الايه', 'ايات', 'الايات', 'صفحه', 'الي', 'ص']);
const HEAD = new Set(['الاسم', 'اسم الطالبه', 'الطالبه', 'اسماء الطالبات', 'السوره', 'الايه', 'اين وصلت', 'المكان', 'name']);
const OUT = /(^|[\s(،,\-–])((?:[أاإ]نسحبت|منسحبه|منسحبة|انسحاب)[^)]*)\)?/, NEVER = /(^|[\s(،,\-–])((?:لم|ما)\s+(?:تدخل|دخلت|تحضر|حضرت|تبدأ|تبدا|بدأت|بدت|تقرأ|تقرا|قرأت|تصحح|تشارك|شاركت)[^)]*)\)?/;
const SEP = /[:：=|؛;،,\/\\–—_←→⬅➡(]|\.{2,}|\s-|-\s|-(?=[^\d٠-٩])/;
const digits = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const isNum = t => /^[\d٠-٩][\d٠-٩\-–:.]*$/.test(t);

const clean = s => plainName(String(s ?? '').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').replace(/[*~`>]/g, ' ').replace(/[\u00A0\t]/g, ' '));
const noNumber = s => s.replace(/^[\s.\-–_•·▪●◦✓✔]*(?:[\d٠-٩]+\s*[.\-–)\/:ـ،,]*\s*)?/, '');
const tidy = s => s.replace(/^[\s:：=|؛;،,.\/\\\-–—_←→⬅➡]+/, '').replace(/[\s:：=|؛;،,.\/\\\-–—_]+$/, '').replace(/([^\s(])\(/g, '$1 (').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+/g, ' ')
  .replace(/^وصلت\s*(?:(?:إلى|الى|عند)\s+)?/, '').replace(/^\(([^()]*)\)$/, '$1').trim();

/** كلمات السطر مع مواضعها، والأقواس والفواصل حدود بين الكلمات */
function words(s) { const out = []; for (const m of s.matchAll(/[^\s:：=|؛;،,\/\\–—_←→⬅➡()\-]+|[\d٠-٩]+/g)) out.push({ t: m[0], n: normalizeName(m[0]), i: m.index, end: m.index + m[0].length }); return out; }
/** عدد كلمات اسم السورة التي تبدأ عند هذه الكلمة (0 = ليست سورة) */
const surahAt = (w, k) => w[k + 1] && SURAH.has(w[k].n + w[k + 1].n) && ['ال'].includes(w[k].n) ? 2 : SURAH.has(w[k].n) ? 1 : 0;
/** هل يبدأ النص بمكان؟ */
function startsPlace(s) { const w = words(s); return !!w.length && (PLACE.has(w[0].n) || isNum(w[0].t) || !!surahAt(w, 0)); }

/** يفصل ملاحظة «انسحبت» أو «لم تدخل» عن المكان */
function splitNote(raw) {
  let place = raw, note = '', out = false;
  for (const [re, w] of [[OUT, true], [NEVER, false]]) { const m = place.match(re); if (m) { note = [note, m[2].trim()].filter(Boolean).join('، '); out ||= w; place = place.slice(0, m.index) + ' ' + place.slice(m.index + m[0].length); } }
  return { place: tidy(place).slice(0, 300), note, out };
}

/** أول موضع يبدأ عنده المكان في سطر لم يُعرف اسمه */
function cutAt(s) {
  const w = words(s), sep = s.search(SEP);
  let at = -1;
  for (let k = 1; k < w.length; k++) {
    const len = surahAt(w, k), nx = w[k + len];
    if (PLACE.has(w[k].n) || (AYAH.has(w[k].n) && nx && isNum(w[k + 1]?.t || '')) || (len && nx && (isNum(nx.t) || AYAH.has(nx.n))) || (isNum(w[k].t))) { at = w[k].i; break; }
  }
  if (at < 0 && sep <= 0 && w.length > 2) { const k = [w.length - 2, w.length - 1].find(k => k >= 2 && surahAt(w, k) === w.length - k); if (k) at = w[k].i; } // «سارة محمد القحطاني التين»
  if (sep > 0 && (at < 0 || sep < at)) at = sep;
  return at;
}

/**
 * students: [{student_id, full_name, …}] طالبات الدورة أو الفترة، aliases: [{student_id, alias}]
 * النتيجة: { rows: [{ line, name, place, note, out, sid, near: [sid], sure }], unread: [سطر], headNo }
 * sid لا يُملأ إلا إذا طابق الاسم تمامًا طالبة واحدة. near: الأقرب للاختيار، sure: المقترح واحد واضح
 */
export function parseReached(text, students, aliases = []) {
  const byKey = new Map(), ids = new Set(students.map(s => s.student_id));
  const add = (n, sid) => { const k = matchKey(n); if (k) byKey.set(k, (byKey.get(k) || new Set()).add(sid)); };
  for (const s of students) add(s.full_name, s.student_id);
  for (const a of aliases) if (ids.has(a.student_id) && !byKey.has(matchKey(a.alias))) add(a.alias, a.student_id);
  const rows = [], unread = []; let headNo = null, last = null;
  const push = (line, name, raw) => { last = { line, name: tidy(name), ...splitNote(raw) }; rows.push(last); };

  for (const src of String(text || '').replace(/\r/g, '').split('\n')) {
    if (!src.trim()) continue;
    let line;
    if (src.includes('\t')) { // صف من Excel: الاسم ثم المكان في خانة أو خانتين (السورة، الآية)
      let cells = src.split('\t').map(c => clean(c).trim()).filter(Boolean);
      if (cells.some(c => HEAD.has(normalizeName(c)))) continue;
      if (cells.length > 2 && isNum(cells[0])) cells = cells.slice(1);
      cells = cells.filter(c => !/^\+?[\d٠-٩\s]{8,}$/.test(c));
      if (cells.length === 3 && SURAH.has(matchKey(cells[1])) && isNum(cells[2])) cells = [cells[0], `${cells[1]} آية ${cells[2]}`];
      if (cells.length > 1) { push(cells.join(' — '), noNumber(cells[0]), cells.slice(1).join(' ')); continue; }
      line = cells[0] || ''; if (!line) continue;
    } else line = clean(src);
    if (/دفء التلاو[ةه]|(^|\s)الدور[ةه](\s|$)/.test(line)) { const n = digits(line).match(/\d+/g); if (!headNo && n?.length === 1) headNo = +n[0]; continue; } // عنوان الرسالة ورقم الدورة فيه
    line = noNumber(line).trim();
    if (!normalizeName(line).replace(/[\d ]/g, '')) { if (last && !last.place && !last.note && /\d|[٠-٩]/.test(line)) Object.assign(last, splitNote(line)); continue; }
    if (HEAD.has(normalizeName(line))) continue;
    // 1) الاسم المسجل في أول السطر، وبعده فاصل أو مكان
    const w = words(line); let hit = null;
    for (let k = w.length; k > 0 && !hit; k--) {
      if (!byKey.has(matchKey(line.slice(0, w[k - 1].end)))) continue;
      const rest = line.slice(w[k - 1].end);
      if (!tidy(rest) || SEP.test(rest.trimStart().slice(0, 2)) || startsPlace(rest) || splitNote(rest).note) hit = [line.slice(0, w[k - 1].end), rest];
    }
    if (hit) { push(line, ...hit); continue; }
    // 2) سطر فيه المكان وحده: يتبع الاسم الذي فوقه
    if (startsPlace(line) && cutAt(line) !== line.search(SEP) && last && !last.place && !last.note) { Object.assign(last, splitNote(line)); last.line += ' — ' + line; continue; }
    if (last && !last.place && !last.note && startsPlace(line) && !/[:：]/.test(line)) { Object.assign(last, splitNote(line)); last.line += ' — ' + line; continue; }
    // 3) اسم غير مطابق: يُفصل عند أول فاصل أو كلمة مكان
    const at = cutAt(line);
    if (at > 0 && normalizeName(line.slice(0, at))) push(line, line.slice(0, at), line.slice(at));
    else { const x = splitNote(line); push(line, x.note ? x.place : line, x.note ? line : ''); }
  }

  const taken = new Set();
  for (const r of rows) { const s = byKey.get(matchKey(r.name)); r.sid = s?.size === 1 ? [...s][0] : ''; r.near = s?.size > 1 ? [...s] : []; r.sure = false; if (r.sid) taken.add(r.sid); }
  const out = [];
  for (const r of rows) {
    if (!r.sid && !r.near.length) {
      const c = students.map(s => ({ sid: s.student_id, s: similarity(r.name, s.full_name) })).filter(x => x.s >= 0.6).sort((a, b) => b.s - a.s);
      if (!r.place && !r.note && (c[0]?.s ?? 0) < 0.75) { unread.push(r.line); continue; } // عنوان أو كلام، وليس طالبة
      r.near = c.slice(0, 5).map(x => x.sid);
      const free = c.filter(x => !taken.has(x.sid));
      if (free[0]?.s >= 0.84 && !(free[1]?.s > free[0].s - 0.08)) { r.sure = true; r.near = [free[0].sid, ...r.near.filter(x => x !== free[0].sid)]; }
    }
    out.push(r);
  }
  return { rows: out, unread, headNo };
}
