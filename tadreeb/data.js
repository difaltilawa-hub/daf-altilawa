// تدريب المعلمات (تحديث 084): قاعدة بيانات وهمية داخل المتصفح بدل Supabase.
// صفحات الموقع تعمل كما هي، وكل ما تكتبه يبقى هنا في هذا الجهاز. لا شيء يُكتب في قاعدة البيانات الحقيقية:
//  • العميل الحقيقي لا يُحمَّل أصلًا، و fetch مقفل إلا عن قراءة شكل الموقع وأسماء القوائم.
//  • ذاكرة الصفحة منفصلة عن ذاكرة الموقع في الجهاز نفسه، فلا تختلط بتقييمات المعلمة المنتظرة ولا بجلستها.
{
const real = window.localStorage, KEY = 'daf_tadreeb_1', realFetch = window.fetch.bind(window);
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
const LOOKS = ['site_look', 'site_themes', 'site_font', 'get_site_branding', 'home_data'];
const deny = () => Promise.reject(new TypeError('صفحة التدريب لا ترسل شيئًا'));
window.fetch = (u, o = {}) => new URL(u.url || u, location.href).origin === location.origin && (o.method || u.method || 'GET').toUpperCase() === 'GET' ? realFetch(u, o) : deny();
window.XMLHttpRequest = class { constructor() { throw new TypeError('صفحة التدريب لا ترسل شيئًا'); } };
navigator.sendBeacon = () => false;
let server = null; // { url, key } من config.js
async function ask(path, init = {}, ms = 5000) {
  if (!server || /YOUR-/.test(server.url + server.key)) throw new Error('no server');
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), ms);
  try { const r = await realFetch(server.url + '/rest/v1/' + path, { ...init, signal: stop.signal, headers: { apikey: server.key, Authorization: 'Bearer ' + (init.token || server.key), 'Content-Type': 'application/json' } }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
const readLook = (fn, args = {}, ms) => LOOKS.includes(fn) ? ask('rpc/' + fn, { method: 'POST', body: JSON.stringify(args) }, ms) : deny();
/** أسماء القوائم وخياراتها ومستويات الموقع: تُقرأ فقط إذا كانت المعلمة داخلة إلى حسابها في هذا المتصفح (GET لا يغيّر شيئًا) */
async function readLists() {
  const ref = new URL(server.url).hostname.split('.')[0], s = read(`sb-${ref}-auth-token`), token = s?.access_token;
  if (!token || (s.expires_at || 0) * 1000 < Date.now() + 5000) return null;
  const get = p => ask(p, { token });
  const [settings, options, levels, setups, courses] = await Promise.all([get('app_settings?select=key,value&key=in.(teacher_field1_name,teacher_field2_name,copy_level_ids)'), get('teacher_field_options?select=*'), get('levels?select=*'),
    get('course_setups?select=*').catch(() => []), get('courses?select=id,course_no,weeks_count,status,level_ids')]);
  return { settings, options, levels, setups, courses };
}

// ---------- بيانات الأمثلة
const OPTIONS = [[1, 'ممتاز', '#3f7657'], [1, 'جيد جدًا', '#6f6aa8'], [1, 'جيد', '#b7843a'], [1, 'غائبة', '#b24a5a'], [2, 'منتظمة', '#3f7657'], [2, 'تحتاج متابعة', '#b7843a'], [2, 'ما ردّت 📵', '#b24a5a']]
  .map(([field_no, label, color], i) => ({ id: 'opt' + i, field_no, label, color, sort_order: i, is_active: true, course_id: null }));
function seed(cfg) {
  const course = cfg.course || 'c-train', prev = 'c-prev', no = cfg.no || 2, db = {}, uid = p => { let n = 0; return () => p + ++n; };
  const lists = cfg.lists, own = lists?.setups.find(s => s.course_id === course);
  let opts = lists ? lists.options.filter(o => (o.course_id || null) === (own ? course : null)) : [], sample = ![1, 2].every(f => opts.some(o => o.field_no === f && o.is_active));
  if (sample) opts = OPTIONS.map(o => ({ ...o, course_id: own ? course : null }));
  const conf = lists?.courses.find(c => c.id === course), allowed = conf?.level_ids?.length ? new Set(conf.level_ids) : null;
  let levels = (lists?.levels || []).filter(l => l.is_active && !/غير محدد/.test(l.name) && (!allowed || allowed.has(l.id))).sort((a, b) => a.sort_order - b.sort_order);
  if (levels.length < 2) levels = [{ id: 'lv1', name: 'المستوى الأول', sort_order: 1, is_active: true }, { id: 'lv2', name: 'المستوى الثاني', sort_order: 2, is_active: true }];
  const set = Object.fromEntries((lists?.settings || []).map(r => [r.key, r.value])), names = own ? [own.field1_name, own.field2_name] : [set.teacher_field1_name, set.teacher_field2_name];
  const copyIds = (own?.copy_level_ids ?? set.copy_level_ids) || [], copyLv = levels.find(l => copyIds.includes(l.id)) || levels.find(l => /ثاني/.test(l.name)) || levels[1], other = levels.find(l => l !== copyLv);
  db.app_settings = [['teacher_field1_name', names[0] || 'الخانة الأولى'], ['teacher_field2_name', names[1] || 'الخانة الثانية'], ['copy_level_ids', [copyLv.id]]].map(([key, value]) => ({ key, value }));
  db.teacher_field_options = opts; db.levels = levels; db.course_setups = [];
  if (own) db.teacher_field_options = opts.map(o => ({ ...o, course_id: null }));
  const weeks = Math.min(12, Math.max(4, conf?.weeks_count || 5));
  db.courses = [{ id: prev, name: 'الدورة السابقة', course_no: no - 1, status: 'finished', start_date: iso(-90), end_date: iso(-50), weeks_count: 5 },
    { id: course, name: 'دورة التدريب', course_no: no, status: 'running', start_date: iso(-15), end_date: iso(weeks * 7 - 15), weeks_count: weeks, level_ids: null }];
  db.teachers = [{ id: T, full_name: 'معلمة (تدريب)', avatar: null, is_active: true, course_id: course }];
  db.teacher_periods = [{ id: 'p1', name: 'الأولى', time_text: '4:00 م', sort_order: 1 }, { id: 'p2', name: 'الثانية', time_text: '5:00 م', sort_order: 2 }].map(p => ({ ...p, teacher_id: T, course_id: course, notes: null }));
  const S = [['s1', 'أمل (مثال)', other, 'p1'], ['s2', 'بشرى (مثال)', copyLv, 'p1'], ['s3', 'جنى (مثال)', other, 'p1'], ['s4', 'دانة (مثال)', other, 'p1'], ['s5', 'ريم (مثال)', copyLv, 'p2'], ['s6', 'سلمى (مثال)', other, 'p2']];
  db.students = S.map(([id, full_name], i) => ({ id, full_name, student_no: 900 + i, phone: null, general_status: 'active' }));
  db.enrollments = S.flatMap(([id, , lv]) => [prev, course].map(c => ({ id: `e-${id}-${c}`, student_id: id, course_id: c, participation_status: 'continuing', enrolled_on: c === prev ? iso(-90) : iso(-15), withdrawn_on: null, current_level_id: lv.id })));
  db.period_students = S.map(([id, , , p]) => ({ id: 'ps-' + id, period_id: p, student_id: id, course_id: course }));
  const f = n => opts.filter(o => o.field_no === n && o.is_active !== false).sort((a, b) => a.sort_order - b.sort_order), id = uid('w'), a = f(1), b = f(2), pick = (l, i) => l[i % Math.min(2, l.length)].id;
  db.teacher_week_evals = ['s1', 's2', 's3', 's4'].flatMap((s, i) => [1, 2].map(w => ({ id: id(), period_student_id: 'ps-' + s, student_id: s, course_id: course, week_no: w, m1_opt1_id: pick(a, i + w), m1_opt2_id: pick(b, i), m1_note: null, m1_copy: false, m2_opt1_id: pick(a, i), m2_opt2_id: pick(b, w), m2_note: s === 's1' && w === 2 ? 'البقرة 142: يشاء، مد\nالبقرة 143: إن، غنة\nالبقرة 144: قبلة، تغيير حركة' : null, m2_copy: false })));
  db.juz_progress = [['s4', 30], ['s4', 29], ['s2', 1]].map(([student_id, juz_no], i) => ({ id: 'j' + i, student_id, course_id: prev, juz_no, completed: true, completed_on: iso(-60 + i), teacher_id: T }));
  db.course_reached = S.slice(0, 4).map(([student_id], i) => ({ id: 'r' + i, student_id, course_id: prev, teacher_id: T, reached: ['سورة البقرة آية 141', 'سورة آل عمران', 'سورة الملك', 'سورة الجن'][i] }));
  db.profiles = [{ id: 'u-train', email: '', full_name: 'معلمة (تدريب)', role: 'teacher', roles: ['teacher'], teacher_id: T, is_active: true, avatar: null }];
  db.level_changes = [];
  return { db, sampleLists: sample };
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
let acts = [], gest = 0, nextId = Date.now();
['pointerdown', 'keydown', 'change'].forEach(e => addEventListener(e, () => { gest++; }, true));
const NAMES = () => new Map(box.db.students.map(s => [s.id, s.full_name]));
function wrote(table, op, rows, before, act) {
  if (!rows.length) return;
  const key = act || 'g' + gest, last = acts.at(-1), names = [...new Set(rows.map(r => NAMES().get(r.student_id || String(r.period_student_id || '').replace('ps-', ''))).filter(Boolean))];
  const item = { t: table, op, n: rows.length, names };
  if (last?.action === key) { if (!last.items.some(i => i.t === table && i.op === op)) last.items.push(item); last.at = new Date().toISOString(); }
  else { acts.push({ action: key, at: new Date().toISOString(), items: [item], before }); acts = acts.slice(-20); }
  persist(); dispatchEvent(new CustomEvent('dt-wrote')); dispatchEvent(new CustomEvent('tadreeb', { detail: { table, op, rows: clone(rows) } }));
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
      const add = v => { const r = { id: 'n' + ++nextId, created_at: now, updated_at: now, ...v }; list.push(r); return r; };
      if (this.op === 'insert') out = vals.map(add);
      else if (this.op === 'upsert') out = vals.map(v => { const old = list.find(r => this.on.every(k => String(r[k]) === String(v[k]))); return old ? (this.ign ? old : Object.assign(old, v, { updated_at: now })) : add(v); });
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
  undo_list: ({ p_limit = 5 }) => acts.slice(-p_limit).reverse().map(({ before, ...a }) => a),
  undo_last({ p_action }) { const a = acts.at(-1); if (!a) return { ok: false, reason: 'empty' }; if (a.action !== p_action) return { ok: false, reason: 'newer' }; acts.pop(); box.db = JSON.parse(a.before); persist(); return { ok: true, tables: a.items.map(i => i.t) }; },
  course_sequence: () => [...box.db.courses].sort((a, b) => a.course_no - b.course_no).map((c, i) => ({ course_id: c.id, rn: i + 1 })),
  // جنى عليها بطاقة لم تُنجز، حتى ترى المعلمة شكل القفل
  card_blocks: () => [{ student_id: 's3', group_name: 'مجموعة (تدريب)', week_no: 2, day_no: 2, emoji: '❌', label: 'لم تنجز' }],
  teacher_option_symbols: () => [], my_messages: () => [], reaction_emojis: () => [], student_report_staff: () => ({}),
  change_level(a) { const before = JSON.stringify(box.db), e = box.db.enrollments.find(x => x.student_id === a.p_student && x.course_id === a.p_course), row = { id: 'n' + ++nextId, student_id: a.p_student, course_id: a.p_course, from_level_id: e.current_level_id, to_level_id: a.p_level, week_no: a.p_week, note: a.p_note, changed_on: iso(0), created_at: new Date().toISOString() };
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
  /** يجهّز الأمثلة مرة واحدة، بأسماء القوائم الحقيقية إن أمكن قراءتها */
  async start(url, key) {
    server = { url, key }; if (box.db) return;
    const quiet = p => p.catch(() => null), [home, lists] = await Promise.all([quiet(readLook('home_data', {}, 4000)), quiet(readLists())]);
    const cs = home?.courses || [], c = cs.filter(x => x.status === 'running').sort((a, b) => b.course_no - a.course_no)[0] || cs[0];
    Object.assign(box, seed({ course: c?.id, no: c?.course_no, lists })); flush();
  },
  reset() { for (const k of Object.keys(box)) delete box[k]; clearTimeout(timer); real.removeItem(KEY); real.removeItem('daf_mushaf_train_1'); removeEventListener('pagehide', flush); location.hash = ''; location.reload(); },
};
}
