// تدريب المعلمات (تحديث 084): قاعدة بيانات وهمية داخل المتصفح بدل Supabase.
// صفحات الموقع تعمل كما هي على طالبات أمثلة. ومن تحديث 086 التجربة مشتركة: ما يُكتب هنا يصل لكل من معها رابط التدريب، ويُحفظ في جداول training_ وحدها (086_training_setup.sql):
//  • العميل الحقيقي لا يُحمَّل أصلًا، و fetch مقفل إلا عن قراءة شكل الموقع وإعدادات التدريب (تحديث 086: «الإعدادات» ← «تجربة المعلمات»).
//  • ذاكرة الصفحة منفصلة عن ذاكرة الموقع في الجهاز نفسه، فلا تختلط بتقييمات المعلمة المنتظرة ولا بجلستها.
{
const real = window.localStorage, KEY = 'daf_tadreeb_1', MUSHAF = 'daf_mushaf_train_1', realFetch = window.fetch.bind(window);
const read = k => { try { return JSON.parse(real.getItem(k)); } catch { return null; } };
const T = 't-train', DAY = 864e5, iso = n => new Date(Date.now() + n * DAY - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10), clone = x => JSON.parse(JSON.stringify(x ?? null));

// ---------- الذاكرة المنفصلة
let box = read(KEY) || {};
let timer; const flush = () => { clearTimeout(timer); try { real.setItem(KEY, JSON.stringify(box)); } catch { /* بدون تخزين */ } };
const persist = () => { clearTimeout(timer); timer = setTimeout(flush, 150); };
addEventListener('pagehide', flush);
const memory = name => { const m = () => box[name] ||= {};
  return { getItem: k => m()[k] ?? null, setItem: (k, v) => { m()[k] = String(v); persist(); }, removeItem: k => { delete m()[k]; persist(); }, clear: () => { box[name] = {}; persist(); }, key: i => Object.keys(m())[i] ?? null, get length() { return Object.keys(m()).length; } }; };
const look = real.getItem('daf_look'); // آخر شكل للموقع في هذا الجهاز، للقراءة فقط
Object.defineProperty(window, 'localStorage', { value: memory('local'), configurable: false });
Object.defineProperty(window, 'sessionStorage', { value: memory('session'), configurable: false });
// متصفح لا يسمح بفصل الذاكرة: نتوقف قبل تشغيل أي شيء
if (window.localStorage === real || window.localStorage.getItem !== Object.getOwnPropertyDescriptor(window, 'localStorage')?.value?.getItem) { document.getElementById('app').innerHTML = '<div class="alert warn">صفحة التدريب لا تعمل في هذا المتصفح. افتحي الرابط من متصفح آخر.</div>'; throw new Error('storage'); }
if (look) window.localStorage.setItem('daf_look', look);

// ---------- القفل: لا يخرج من الصفحة إلا القراءة المسموحة
const LOOKS = ['site_look', 'site_themes', 'site_font', 'get_site_branding', 'home_data', 'training_setup'], SHARE = ['training_pull', 'training_push'];
const deny = () => Promise.reject(new TypeError('صفحة التدريب لا ترسل شيئًا'));
window.fetch = (u, o = {}) => new URL(u.url || u, location.href).origin === location.origin && (o.method || u.method || 'GET').toUpperCase() === 'GET' ? realFetch(u, o) : deny();
window.XMLHttpRequest = class { constructor() { throw new TypeError('صفحة التدريب لا ترسل شيئًا'); } };
navigator.sendBeacon = () => false;
let server = null; // { url, key } من config.js
async function ask(path, init = {}, ms = 5000) {
  if (!server || /YOUR-/.test(server.url + server.key)) throw new Error('no server');
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), ms);
  try { const r = await realFetch(server.url + '/rest/v1/' + path, { ...init, signal: stop.signal, headers: { apikey: server.key, Authorization: 'Bearer ' + server.key, 'Content-Type': 'application/json' } }); if (!r.ok) throw Object.assign(new Error(r.status), { status: r.status }); return await r.json(); }
  finally { clearTimeout(t); }
}
const readLook = (fn, args = {}, ms) => LOOKS.includes(fn) || SHARE.includes(fn) ? ask('rpc/' + fn, { method: 'POST', body: JSON.stringify(args) }, ms) : deny();
// ---------- بيانات الأمثلة
const OPTIONS = [[1, 'ممتاز', '#3f7657'], [1, 'جيد جدًا', '#6f6aa8'], [1, 'جيد', '#b7843a'], [1, 'غائبة', '#b24a5a'], [2, 'منتظمة', '#3f7657'], [2, 'تحتاج متابعة', '#b7843a'], [2, 'ما ردّت 📵', '#b24a5a']]
  .map(([field_no, label, color], i) => ({ id: 'opt' + i, field_no, label, color, sort_order: i, is_active: true, course_id: null }));
// معرّف الخيار من نصه، فيبقى اختيار المعلمة صحيحًا إذا تغيّر ترتيب القائمة أو لونها
const hash = t => { let h = 5381; for (const c of t) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
/** البداية نفسها في كل جهاز، وفوقها يأتي ما كتبته المعلمات. الفترتان متشابهتان: ثلاث طالبات في كل فترة */
function seed(cfg) {
  const course = cfg.course?.id || 'c-train', prev = 'c-prev', no = cfg.course?.no || 2, db = {}, uid = p => { let n = 0; return () => p + ++n; };
  const lists = cfg.lists?.length === 2 && cfg.lists.every(l => l.items?.length) ? cfg.lists : null;
  const opts = lists ? lists.flatMap((l, k) => l.items.map((o, i) => ({ id: `opt${k + 1}-${hash(o.label)}`, field_no: k + 1, label: o.label, color: o.color, sort_order: i, is_active: true, course_id: null }))) : OPTIONS;
  let levels = (cfg.levels || []).filter(l => !/غير محدد/.test(l.name)).map(l => ({ ...l, is_active: true }));
  if (levels.length < 2) levels = [{ id: 'lv1', name: 'المستوى الأول', sort_order: 1, is_active: true }, { id: 'lv2', name: 'المستوى الثاني', sort_order: 2, is_active: true }];
  // مستويات النسخ كما في الدورة. لا بد من مستوى واحد على الأقل حتى تجرّب المعلمة زر النسخ
  let copy = levels.filter(l => Array.isArray(cfg.copy) ? cfg.copy.includes(l.id) : /ثاني/.test(l.name)); if (!copy.length) copy = [levels[1]];
  const copyLv = copy[0], other = levels.find(l => !copy.includes(l)) || levels.find(l => l !== copyLv);
  db.app_settings = [['teacher_field1_name', lists ? lists[0].name || 'القائمة 1' : 'الخانة الأولى'], ['teacher_field2_name', lists ? lists[1].name || 'القائمة 2' : 'الخانة الثانية'], ['copy_level_ids', copy.map(l => l.id)], ...(Array.isArray(cfg.amounts) ? [['teacher_amounts', cfg.amounts]] : [])].map(([key, value]) => ({ key, value }));
  db.teacher_field_options = opts; db.levels = levels; db.course_setups = [];
  const weeks = Math.min(12, Math.max(4, cfg.course?.weeks || 5));
  db.courses = [{ id: prev, name: 'الدورة السابقة', course_no: no - 1, status: 'finished', start_date: iso(-90), end_date: iso(-50), weeks_count: 5 },
    { id: course, name: 'دورة التدريب', course_no: no, status: 'running', start_date: iso(-15), end_date: iso(weeks * 7 - 15), weeks_count: weeks, level_ids: null }];
  db.teachers = [{ id: T, full_name: 'معلمة (تدريب)', avatar: null, is_active: true, course_id: course }];
  db.teacher_periods = cfg.periods.map((name, i) => ({ id: 'p' + (i + 1), name, time_text: null, sort_order: i + 1, teacher_id: T, course_id: course, notes: null }));
  const S = [['s1', 'أمل (مثال)', other, 'p1'], ['s2', 'بشرى (مثال)', copyLv, 'p1'], ['s3', 'جنى (مثال)', other, 'p1'], ['s4', 'ريم (مثال)', other, 'p2'], ['s5', 'سلمى (مثال)', copyLv, 'p2'], ['s6', 'دانة (مثال)', other, 'p2']];
  db.students = S.map(([id, full_name], i) => ({ id, full_name, student_no: 900 + i, phone: null, general_status: 'active' }));
  db.enrollments = S.flatMap(([id, , lv]) => [prev, course].map(c => ({ id: `e-${id}-${c}`, student_id: id, course_id: c, participation_status: 'continuing', enrolled_on: c === prev ? iso(-90) : iso(-15), withdrawn_on: null, current_level_id: lv.id })));
  db.period_students = S.map(([id, , , p]) => ({ id: 'ps-' + id, period_id: p, student_id: id, course_id: course }));
  const f = n => opts.filter(o => o.field_no === n && o.is_active !== false).sort((a, b) => a.sort_order - b.sort_order), id = uid('w'), a = f(1), b = f(2), pick = (l, i) => l[i % Math.min(2, l.length)].id;
  const had = i => i % 3 === 0; // أول طالبة في كل فترة: عليها ملاحظات من اللقاء السابق، وجزؤها مستحق للاختبار
  db.teacher_week_evals = S.flatMap(([s], i) => [1, 2].map(w => ({ id: id(), period_student_id: 'ps-' + s, student_id: s, course_id: course, week_no: w, m1_opt1_id: pick(a, i + w), m1_opt2_id: pick(b, i), m1_note: null, m1_copy: false, m2_opt1_id: pick(a, i), m2_opt2_id: pick(b, w), m2_note: had(i) && w === 2 ? `البقرة 142: يشاء، ${cfg.examples[0]}\nالبقرة 143: إن، ${cfg.examples[1]}\nالبقرة 144: قبلة، ${cfg.examples[2]}` : null, m2_copy: false })));
  // مواضع الكلمات الثلاث في quran.json (الوجه 22)
  db.mushaf = S.filter((_, i) => had(i)).flatMap(([s]) => [[2539, 'khafi'], [2583, 'khafi'], [2595, 'jali']].map(([i, kind], n) => ({ id: `m-${s}-${n}`, s, meet: 4, i, ay: 0, kind, type: cfg.examples[n], letter: null })));
  db.juz_progress = [['s1', 30], ['s1', 29], ['s2', 1], ['s4', 30], ['s4', 29], ['s5', 1]].map(([student_id, juz_no], i) => ({ id: 'j' + i, student_id, course_id: prev, juz_no, completed: true, completed_on: iso(-60 + i), teacher_id: T }));
  db.course_reached = S.map(([student_id], i) => ({ id: 'r' + i, student_id, course_id: prev, teacher_id: T, reached: ['سورة البقرة آية 141', 'سورة آل عمران', 'سورة الملك'][i % 3] }));
  db.profiles = [{ id: 'u-train', email: '', full_name: 'معلمة (تدريب)', role: 'teacher', roles: ['teacher'], teacher_id: T, is_active: true, avatar: null }];
  db.level_changes = [];
  return { db };
}

// ---------- قراءة وكتابة على طريقة Supabase
const ONE = { teacher_periods: 'period_id', teachers: 'teacher_id', students: 'student_id', courses: 'course_id', levels: 'level_id' }, MANY = { period_students: 'period_id', teacher_periods: 'teacher_id', tag_courses: 'tag_id', student_aliases: 'student_id' };
function rowsOf(t) {
  const db = box.db; if (t !== 'v_enrollments') return db[t] ||= [];
  return db.enrollments.map(e => { const s = db.students.find(x => x.id === e.student_id), c = db.courses.find(x => x.id === e.course_id), l = db.levels.find(x => x.id === e.current_level_id);
    return { ...e, full_name: s?.full_name, student_no: s?.student_no, phone: s?.phone, general_status: s?.general_status, course_name: c?.name, course_no: c?.course_no, start_date: c?.start_date, end_date: c?.end_date, course_status: c?.status, current_level_name: l?.name || null, current_level_order: l?.sort_order, start_level_id: e.current_level_id, end_level_id: e.current_level_id, level_moves: db.level_changes.filter(x => x.student_id === e.student_id && x.course_id === e.course_id).length }; });
}
/** يضيف الجداول المتصلة المذكورة في select، مثل teacher_periods(name, teachers(full_name)) */
function embed(t, row, sel) {
  const out = clone(row); let depth = 0, name = '', inner = '';
  for (const ch of (sel || '*') + ',') {
    if (ch === '(' && depth++ === 0) continue;
    if (ch === ')' && --depth === 0) continue;
    if (depth) { inner += ch; continue; }
    if (ch !== ',') { name += ch; continue; }
    const n = name.trim().split(':').pop().split('!')[0]; if (inner) {
      if (ONE[n] && ONE[n] in row) { const x = rowsOf(n).find(r => r.id === row[ONE[n]]); out[n] = x ? embed(n, x, inner) : null; }
      else { const l = rowsOf(n).filter(r => r[MANY[n]] === row.id); out[n] = inner.trim() === 'count' ? [{ count: l.length }] : l.map(r => embed(n, r, inner)); } }
    name = inner = '';
  }
  return out;
}
let acts = [], gest = 0;
const newId = () => 'n' + crypto.getRandomValues(new Uint32Array(3)).reduce((t, x) => t + x.toString(36), '');
['pointerdown', 'keydown', 'change'].forEach(e => addEventListener(e, () => { gest++; }, true));
const NAMES = () => new Map(box.db.students.map(s => [s.id, s.full_name]));

// ---------- التجربة المشتركة: يُرسل ما تغيّر من خانات فقط، ويُقرأ ما كتبته الأخريات كل بضع ثوان
const SHARED = ['students', 'enrollments', 'period_students', 'teacher_week_evals', 'juz_progress', 'course_reached', 'teacher_student_notes', 'level_changes', 'juz_exams', 'mushaf'];
const byId = l => new Map((l || []).map(r => [r.id, r]));
/** [{ t, id, old, neu }] بين نسختين. old = null صف جديد، neu = null صف محذوف */
const changesOf = (was, now) => SHARED.flatMap(t => { const a = byId(was[t]), b = byId(now[t]), out = [];
  for (const [id, neu] of b) { const old = a.get(id); if (!old) out.push({ t, id, old: null, neu: clone(neu) }); else if (JSON.stringify(old) !== JSON.stringify(neu)) out.push({ t, id, old, neu: clone(neu) }); }
  for (const [id, old] of a) if (!b.has(id)) out.push({ t, id, old, neu: null }); return out; });
const setOf = c => c.old ? Object.fromEntries([...new Set([...Object.keys(c.old), ...Object.keys(c.neu)])].filter(k => k !== 'id' && JSON.stringify(c.old[k] ?? null) !== JSON.stringify(c.neu[k] ?? null)).map(k => [k, c.neu[k] ?? null])) : c.neu;
const outKey = (t, id) => t + ' ' + id;
let sendT, sends = 0, sending = false, offline = false;
function share(list) {
  if (!box.code) return; const out = box.out ||= {};
  for (const c of list) { const k = outKey(c.t, c.id), set = c.neu && setOf(c); out[k] = { t: c.t, id: c.id, set: set && { ...(out[k]?.set || {}), ...set } }; }
  clearTimeout(sendT); sendT = setTimeout(send, 400);
}
// معرّف الدورة الحقيقي لا يخرج: مكانه c-now، فتبقى التجربة صحيحة إذا اختيرت دورة أخرى
const courseId = () => box.db.courses.at(-1).id, encode = x => JSON.parse(JSON.stringify(x).replaceAll(courseId(), 'c-now')), decode = x => JSON.parse(JSON.stringify(x).replaceAll('c-now', courseId()));
const net = bad => { if (bad !== offline) { offline = bad; dispatchEvent(new CustomEvent('tadreeb-net', { detail: { offline } })); } };
async function send() {
  clearTimeout(sendT); const keys = Object.keys(box.out || {}).slice(0, 200); if (sending || !box.code || !keys.length) return; sending = true; sends++;
  const was = Object.fromEntries(keys.map(k => [k, JSON.stringify(box.out[k])])), drop = () => { for (const k of keys) if (box.out[k] && JSON.stringify(box.out[k]) === was[k]) delete box.out[k]; persist(); };
  try {
    const epoch = await readLook('training_push', { p_code: box.code, p_epoch: box.epoch, p_who: box.who || 'p1', p_changes: encode(keys.map(k => box.out[k])) }, 12000);
    drop(); net(false); if (epoch !== box.epoch) stale();
  } catch (e) { if (e.status === 400) { console.warn('training', e); drop(); } else net(true); } // 400: قيمة لا تُقبل، فلا نعيدها إلى ما لا نهاية
  sending = false; if (!offline && Object.keys(box.out).length) sendT = setTimeout(send, 400);
}
let isStale = false; const stale = () => { if (!isStale) { isStale = true; dispatchEvent(new CustomEvent('tadreeb-stale')); } };
/** يضع ما وصل فوق الموجود، وما كتبته هذه المعلمة ولم يُرسل بعد يبقى كما هو. يرجع ما تغيّر فعلًا */
function take(got) {
  const done = [];
  for (const { t, id, d } of decode(got.rows)) {
    if (!SHARED.includes(t)) continue; const l = rowsOf(t), at = l.findIndex(r => r.id === id), mine = box.out?.[outKey(t, id)];
    if (mine && !mine.set) continue;
    if (!d) { if (at >= 0 && !mine) { l.splice(at, 1); done.push({ t, id }); } continue; }
    const set = Object.fromEntries(Object.entries(d).filter(([k]) => !(mine && k in mine.set))), was = JSON.stringify(l[at]);
    if (at < 0) l.push({ ...set, id }); else Object.assign(l[at], set, { id });
    if (JSON.stringify(l[at < 0 ? l.length - 1 : at]) !== was) done.push({ t, id, keys: Object.keys(set).filter(k => at < 0 || JSON.stringify(set[k]) !== JSON.stringify(JSON.parse(was)[k])) });
  }
  // صف ناقص (طالبة حُذف أصلها مثلًا) لا يُعرض
  const need = { students: 'full_name', enrollments: 'student_id', period_students: 'student_id', teacher_week_evals: 'period_student_id', mushaf: 's' };
  for (const [t, k] of Object.entries(need)) if (box.db[t]?.some(r => !r[k])) box.db[t] = box.db[t].filter(r => r[k]);
  box.seq = got.seq; box.log = [...(box.log || []), ...decode(got.log).filter(x => !(box.log || []).some(y => y.seq === x.seq))].slice(-60);
  mushafWas = clone(box.db.mushaf); persist(); return done;
}
async function pull() {
  if (!box.code || sending || document.hidden || isStale) return;
  const n = sends;
  try {
    const got = await readLook('training_pull', { p_code: box.code, p_since: box.seq || 0 }, 12000); net(false);
    if (n !== sends) return; // أُرسل شيء أثناء القراءة، فقد يكون ما وصل أقدم مما على الشاشة
    if (got.epoch !== box.epoch || got.stamp !== box.stamp) return stale();
    const news = got.log.length, done = take(got); if (done.length || news) dispatchEvent(new CustomEvent('tadreeb-news', { detail: { rows: done } }));
    if (Object.keys(box.out || {}).length) send();
  } catch (e) { e.status === 403 ? stale() : net(true); }
}
addEventListener('visibilitychange', () => document.hidden ? send() : pull());

let mushafWas = [];
function wrote(table, op, rows, before, act) {
  if (!rows.length) return;
  const key = act || 'g' + gest, last = acts.at(-1), names = [...new Set(rows.map(r => NAMES().get(r.student_id || String(r.period_student_id || '').replace('ps-', ''))).filter(Boolean))];
  const item = { t: table, op, n: rows.length, names }, ch = changesOf(JSON.parse(before), box.db);
  if (last?.action === key) { if (!last.items.some(i => i.t === table && i.op === op)) last.items.push(item); last.at = new Date().toISOString(); last.ch.push(...ch); }
  else { acts.push({ action: key, at: new Date().toISOString(), items: [item], ch }); acts = acts.slice(-20); }
  share(ch); persist(); dispatchEvent(new CustomEvent('dt-wrote')); dispatchEvent(new CustomEvent('tadreeb', { detail: { table, op, rows: clone(rows) } }));
}
/** يرجع ما غيّرته هذه المعلمة فقط، ولا يمس ما كتبته غيرها بعده في خانات أخرى */
function undo(a) {
  const was = clone(box.db);
  for (const c of [...a.ch].reverse()) { const l = rowsOf(c.t), at = l.findIndex(r => r.id === c.id);
    if (!c.old) { if (at >= 0) l.splice(at, 1); } else if (at < 0) l.push(clone(c.old)); else if (c.neu) for (const k of Object.keys(setOf(c))) l[at][k] = clone(c.old[k]); }
  share(changesOf(was, box.db)); persist();
}
class Query {
  constructor(t) { this.t = t; this.f = []; this.o = []; this.op = 'read'; }
  select(s) { this.sel = s || '*'; this.ret = true; return this; }
  insert(v) { this.op = 'insert'; this.v = v; return this; }
  upsert(v, o = {}) { this.op = 'upsert'; this.v = v; this.on = (o.onConflict || 'id').split(',').map(x => x.trim()); this.ign = o.ignoreDuplicates; return this; }
  update(v) { this.op = 'update'; this.v = v; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.f.push(r => c.includes('.') || String(r[c]) === String(v)); return this; }
  neq(c, v) { this.f.push(r => r[c] != null && String(r[c]) !== String(v)); return this; }
  in(c, l) { const s = new Set(l.map(String)); this.f.push(r => s.has(String(r[c]))); return this; }
  is(c, v) { this.f.push(r => (r[c] ?? null) === v); return this; }
  not(c, op, v) { this.f.push(r => op === 'is' ? (r[c] ?? null) !== v : String(r[c]) !== String(v)); return this; }
  match(m) { for (const [k, v] of Object.entries(m)) this.eq(k, v); return this; }
  gte(c, v) { this.f.push(r => r[c] >= v); return this; } lte(c, v) { this.f.push(r => r[c] <= v); return this; }
  gt(c, v) { this.f.push(r => r[c] > v); return this; } lt(c, v) { this.f.push(r => r[c] < v); return this; }
  ilike(c, v) { const q = v.replaceAll('%', ''); this.f.push(r => String(r[c] || '').includes(q)); return this; }
  or() { return this; }
  order(c, o = {}) { this.o.push([c, o.ascending === false ? -1 : 1]); return this; }
  limit(n) { this.n = n; return this; }
  range(a, b) { this.from = a; this.n = b - a + 1; return this; }
  single() { this.one = 1; return this; } maybeSingle() { this.one = 2; return this; }
  setHeader(k, v) { this.act = /act\/\S+/.exec(v)?.[0]; return this; }
  abortSignal() { return this; }
  then(ok, no) { return new Promise(r => setTimeout(r, this.op === 'read' ? 0 : 120)).then(() => this.run()).then(ok, no); }
  run() {
    const hit = r => this.f.every(f => f(r)), before = this.op === 'read' ? null : JSON.stringify(box.db), now = new Date().toISOString(); let out;
    if (this.op === 'read') out = rowsOf(this.t).filter(hit);
    else {
      const list = rowsOf(this.t), vals = this.v ? [].concat(this.v).map(clone) : [];
      const add = v => { const r = { id: newId(), created_at: now, updated_at: now, ...v }; list.push(r); return r; };
      // صف بمفتاح معروف (الطالبة والأسبوع مثلًا): معرّفه منه، فلا يتكرر إذا كتبت فيه اثنتان معًا
      const known = v => { const k = [this.t, ...this.on.map(c => v[c])].join('_'); return /^[\w|-]{1,150}$/.test(k) ? { id: k } : {}; };
      if (this.op === 'insert') out = vals.map(add);
      else if (this.op === 'upsert') out = vals.map(v => { const old = list.find(r => this.on.every(k => String(r[k]) === String(v[k]))); return old ? (this.ign ? old : Object.assign(old, v, { updated_at: now })) : add({ ...known(v), ...v }); });
      else if (this.op === 'update') out = list.filter(hit).map(r => Object.assign(r, clone(this.v)));
      else { out = list.filter(hit); box.db[this.t] = list.filter(r => !hit(r)); }
      wrote(this.t, { insert: 'I', upsert: 'U', update: 'U', delete: 'D' }[this.op], out, before, this.act);
      if (!this.ret) return { data: null, error: null, status: 204 };
    }
    const count = out.length;
    if (this.o.length) out = [...out].sort((a, b) => { for (const [c, d] of this.o) { const x = a[c], y = b[c]; if (x === y) continue; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : -1) * d; } return 0; });
    out = out.slice(this.from || 0, this.n ? (this.from || 0) + this.n : undefined).map(r => embed(this.t, r, this.sel));
    if (this.one) return out.length ? { data: out[0], error: null, status: 200 } : { data: null, error: this.one === 2 ? null : { code: 'PGRST116', message: 'لا يوجد سجل' }, status: this.one === 2 ? 200 : 406 };
    return { data: out, count, error: null, status: 200 };
  }
}
const FN = {
  undo_list: ({ p_limit = 5 }) => acts.slice(-p_limit).reverse().map(({ ch, ...a }) => a),
  undo_last({ p_action }) { const a = acts.at(-1); if (!a) return { ok: false, reason: 'empty' }; if (a.action !== p_action) return { ok: false, reason: 'newer' }; acts.pop(); undo(a); return { ok: true, tables: a.items.map(i => i.t) }; },
  course_sequence: () => [...box.db.courses].sort((a, b) => a.course_no - b.course_no).map((c, i) => ({ course_id: c.id, rn: i + 1 })),
  // الطالبة الثالثة في كل فترة عليها بطاقة لم تُنجز، حتى ترى المعلمة شكل القفل
  card_blocks: () => ['s3', 's6'].map(student_id => ({ student_id, group_name: 'مجموعة (تدريب)', week_no: 2, day_no: 2, emoji: '❌', label: 'لم تنجز' })),
  teacher_option_symbols: () => [], my_messages: () => [], reaction_emojis: () => [], student_report_staff: () => ({}),
  change_level(a) { const before = JSON.stringify(box.db), e = box.db.enrollments.find(x => x.student_id === a.p_student && x.course_id === a.p_course), row = { id: newId(), student_id: a.p_student, course_id: a.p_course, from_level_id: e.current_level_id, to_level_id: a.p_level, week_no: a.p_week, note: a.p_note, changed_on: iso(0), created_at: new Date().toISOString() };
    box.db.level_changes.push(row); e.current_level_id = a.p_level; wrote('level_changes', 'I', [row], before); return null; },
};
const user = { id: 'u-train', email: '' }, sess = { user }, closed = { data: { user: null, session: null }, error: { message: 'هذه صفحة تدريب، والحسابات لا تتغير من هنا.' } };
const client = {
  from: t => new Query(t),
  async rpc(fn, args = {}) {
    if (LOOKS.includes(fn)) { try { const d = await readLook(fn, args); return { data: d, error: null }; } catch (e) { return fn === 'home_data' ? { data: {}, error: null } : { data: null, error: { code: 'offline', message: e.message } }; } }
    if (FN[fn]) return { data: clone(FN[fn](args)), error: null };
    if (/push/.test(fn)) return { data: null, error: { code: 'TRAINING', message: 'الإشعارات لا تعمل في صفحة التدريب' } };
    return { data: null, error: { code: 'PGRST202', message: 'هذا الجزء غير متاح في صفحة التدريب' } };
  },
  auth: { getSession: async () => ({ data: { session: sess }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session: sess }, error: null }),
    onAuthStateChange: cb => { setTimeout(() => cb('SIGNED_IN', sess), 0); return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async () => { dispatchEvent(new CustomEvent('tadreeb', { detail: { signOut: true } })); return { error: null }; },
    signInWithPassword: async () => closed, signUp: async () => closed, updateUser: async () => closed, resetPasswordForEmail: async () => closed },
};
window.supabase = { createClient: () => client };

window.tadreeb = {
  T, box, flush,
  /** يقرأ إعدادات التدريب وما كتبته المعلمات، ويجهّز الأمثلة. إذا تغيّرت الإعدادات تتجهز من جديد ويبقى ما كتبته المعلمات فوقها */
  async start(url, key, { kindsOf, periodsOf }) {
    server = { url, key };
    const q = new URLSearchParams(location.search), code = q.get('k') || box.code, stop = (text, again) => {
      document.getElementById('app').innerHTML = `<div class="alert warn" style="margin:1rem">${text}${again ? '<br><button class="btn" style="margin-top:.7rem" onclick="location.reload()">إعادة المحاولة</button>' : ''}</div>`; return new Promise(() => {}); };
    let setup = null, got = null;
    try {
      setup = await readLook('training_setup', {}, 10000);
      if (!code) return stop('هذا رابط قديم لصفحة التدريب. اطلبي الرابط الجديد من الإدارة.');
      const now = JSON.stringify(setup), same = box.setup === now && box.code === code;
      got = await readLook('training_pull', { p_code: code, p_since: same ? box.seq || 0 : 0 }, 10000);
      if (same && got.epoch !== box.epoch) got = await readLook('training_pull', { p_code: code, p_since: 0 }, 10000);
      if (!same || got.epoch !== box.epoch) this.fresh(setup, got.epoch === box.epoch && box.code === code, { setup: now, stamp: setup.stamp, code, epoch: got.epoch }, kindsOf, periodsOf);
      take(got);
    } catch (e) {
      if (e.status === 403) return stop('رابط التدريب غير صحيح. اطلبي الرابط الجديد من الإدارة.');
      if (e.status !== 404 && e.message !== 'no server') { if (!box.stamp) return stop('لم نستطع قراءة قوائم الدورة. تأكدي من الإنترنت ثم اضغطي «إعادة المحاولة».', true); offline = true; } // لا نعرض قوائم مختلفة عن الموقع
      else if (box.setup !== 'none') { // ملف 086 لم يُنفَّذ بعد: قوائم أمثلة، والتجربة في هذا الجهاز وحده
        const cs = (await readLook('home_data', {}, 4000).catch(() => null))?.courses || [], c = cs.filter(x => x.status === 'running').sort((a, b) => b.course_no - a.course_no)[0] || cs[0];
        this.fresh({ course: c && { id: c.id, no: c.course_no } }, false, { setup: 'none' }, kindsOf, periodsOf);
      }
    }
    if (q.has('watch')) box.who = 'admin'; else if (box.who === 'admin') delete box.who;
    mushafWas = clone(box.db.mushaf); flush();
    if (box.code) { setInterval(pull, 4000); send(); }
  },
  /** أمثلة جديدة. keep: يبقى الشرح في خطوته وما لم يُرسل بعد */
  fresh(setup, keep, more, kindsOf, periodsOf) {
    const cfg = { ...setup, periods: periodsOf(setup.periods) }, kinds = kindsOf(setup.kinds), like = (k, re, i) => kinds[k].items.find(t => re.test(t)) || kinds[k].items[i % kinds[k].items.length];
    cfg.examples = [like('khafi', /(^|\s)(ال)?مد/, 0), like('khafi', /غن[ةه]/, 1), like('jali', /حرك/, 0)];
    const was = box.db?.courses && courseId(), old = keep ? { guide: box.guide, out: box.out, who: box.who } : {};
    for (const k of Object.keys(box)) delete box[k];
    if (look) window.localStorage.setItem('daf_look', look);
    if (!keep) real.removeItem(MUSHAF);
    Object.assign(box, seed(cfg), { kinds, ...old, ...more });
    if (box.out) box.out = JSON.parse(JSON.stringify(box.out).replaceAll(was, courseId()));
    for (const { t, id, set } of Object.values(box.out || {})) { const l = rowsOf(t), r = l.find(x => x.id === id); if (!set) box.db[t] = l.filter(x => x !== r); else if (r) Object.assign(r, set); else l.push({ ...set, id }); }
  },
  /** يستدعيها المصحف بعد كل تغيير في ملاحظاته */
  mushafSaved() { const list = changesOf({ mushaf: mushafWas }, { mushaf: box.db.mushaf }); mushafWas = clone(box.db.mushaf); if (list.length) { share(list); persist(); } },
  newId,
  addStudent({ name, level, period }) {
    const before = JSON.stringify(box.db), id = newId(), course_id = courseId(), db = box.db, ps = { id: 'ps-' + id, period_id: period, student_id: id, course_id };
    db.students.push({ id, full_name: name, student_no: Math.max(...db.students.map(s => s.student_no || 0)) + 1, phone: null, general_status: 'active' });
    db.enrollments.push({ id: 'e-' + id, student_id: id, course_id, participation_status: 'new', enrolled_on: iso(0), withdrawn_on: null, current_level_id: level }); db.period_students.push(ps);
    gest++; wrote('period_students', 'I', [ps], before);
  },
  get offline() { return offline; },
  reset() { for (const k of Object.keys(box)) delete box[k]; clearTimeout(timer); real.removeItem(KEY); real.removeItem(MUSHAF); removeEventListener('pagehide', flush); location.hash = ''; location.reload(); },
};
}
