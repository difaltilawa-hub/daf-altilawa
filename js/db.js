import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const configured = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.includes('YOUR-');
export const sb = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
  global: { fetch: taggedFetch },
}) : null;

// ------------------------------------------------------------ زر «تراجع» (تحديث 067)
// كل طلب تعديل يحمل رمز الضغطة التي سببته، فيرجع كل ما نتج عنها معًا. الرمز داخل ترويسة يرسلها Supabase أصلًا
const TAG = 'x-client-info', pageId = Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
let actNo = 0, cellNo = 0, gesture = true, busy = 0, lastEnd = 0;
if (typeof window !== 'undefined') ['pointerdown', 'keydown', 'change', 'drop', 'paste'].forEach(e => window.addEventListener(e, () => { gesture = true; }, true));
export const newAct = () => `act/${pageId}-c${++cellNo}`;
/** ضغطة جديدة تبدأ عملًا جديدًا، إلا إذا كانت طلبات العمل السابق ما زالت متتابعة */
function currentAct() {
  const gap = busy ? 0 : Date.now() - lastEnd;
  if (!actNo || (gesture && gap > 250) || gap > 10000) actNo++;
  gesture = false;
  return `act/${pageId}-${actNo}`;
}
const READS = /\/rpc\/(event_page|event_pics|undo_list|undo_last|get_|home_|public_|site_|my_|card_|course_|dashboard|levels_on|message_|msg_|reaction_|student_|sup_my|sup_absence|sup_course|supervisors_|teacher_option)/;
async function taggedFetch(url, init = {}) {
  if (['GET', 'HEAD'].includes((init.method || 'GET').toUpperCase()) || !String(url).includes('/rest/v1/') || READS.test(url)) return fetch(url, init);
  const headers = new Headers(init.headers), old = headers.get(TAG) || 'supabase-js', own = old.includes('act/');
  if (!own) { headers.set(TAG, `${old} ${currentAct()}`); busy++; }
  try { return await fetch(url, { ...init, headers }); }
  finally { if (!own) { busy--; lastEnd = Date.now(); } window.dispatchEvent(new CustomEvent('dt-wrote')); }
}

/** ترجمة أخطاء قاعدة البيانات والاتصال إلى رسائل عربية واضحة */
export function arabicError(err) {
  if (!err) return 'حدث خطأ غير معروف';
  const msg = err.message || String(err);
  if (!navigator.onLine || /Failed to fetch|NetworkError|Load failed|fetch failed|ERR_INTERNET/i.test(msg))
    return 'تعذّر الاتصال بالخادم. تحققي من اتصال الإنترنت ثم أعيدي المحاولة؛ لم يتم حفظ التغيير.';
  switch (err.code) {
    case '23505': return 'هذا السجل موجود مسبقًا (قيمة مكررة غير مسموح بها).';
    case '23503': return 'لا يمكن تنفيذ العملية لارتباط السجل ببيانات أخرى محفوظة.';
    case '23514': return 'إحدى القيم المدخلة غير صالحة. راجعي الحقول وأعيدي المحاولة.';
    case '23502': return 'يوجد حقل مطلوب لم يتم تعبئته.';
    case '42501': return /[؀-ۿ]/.test(msg) ? msg : 'ليست لديك صلاحية لتنفيذ هذه العملية.';
    case 'PGRST301': case 'PGRST303': return 'انتهت الجلسة. سجّلي الدخول مرة أخرى.';
  }
  if (['42P01', '42703', 'PGRST204', 'PGRST205', 'PGRST200'].includes(err.code) || /does not exist|Could not find the (table|column)/i.test(msg))
    return /sup_/i.test(msg) ? 'قسم المشرفات غير مفعّل في قاعدة البيانات بعد: نفّذي ملف التحديث supabase/004_supervisors.sql في Supabase.' : /teacher|period_students|m[12]_(opt|note)/i.test(msg) ? 'قسم المعلمات غير محدَّث في قاعدة البيانات بعد: نفّذي ملف التحديث supabase/003_teachers_meetings.sql في Supabase.' : 'جدول غير موجود في قاعدة البيانات. تأكدي من تنفيذ ملفات SQL في مجلد supabase.';
  if (/row-level security/i.test(msg)) return 'ليست لديك صلاحية لتنفيذ هذه العملية.';
  if (/JWT expired/i.test(msg)) return 'انتهت الجلسة. سجّلي الدخول مرة أخرى.';
  if (/Invalid login credentials/i.test(msg)) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  if (/Email not confirmed/i.test(msg)) return 'لم يتم تأكيد البريد الإلكتروني بعد. افتحي رسالة التأكيد في بريدك.';
  if (/[؀-ۿ]/.test(msg)) return msg;
  return 'حدث خطأ: ' + msg;
}

/** تنفيذ استعلام Supabase وإرجاع البيانات أو رمي خطأ عربي */
export async function run(query) {
  let res;
  try { res = await query; } catch (e) { throw new Error(arabicError(e)); }
  if (res.error) { const e = new Error(arabicError(res.error)); e.raw = res.error; throw e; }
  return res.data;
}
export const rpc = (fn, args) => run(sb.rpc(fn, args));

/** جلب كل الصفوف (يتجاوز حد 1000 صف لكل طلب) */
export async function fetchAll(build, pageSize = 1000) {
  const out = [];
  for (let from = 0; ; from += pageSize) {
    const rows = await run(build().range(from, from + pageSize - 1));
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}

// ------------------------------------------------------------ ذاكرة مؤقتة للقوائم المرجعية
const cache = {};
export function invalidate(...keys) { (keys.length ? keys : Object.keys(cache)).forEach(k => delete cache[k]); }
async function cached(key, loader) { if (!cache[key]) cache[key] = loader().catch(e => { delete cache[key]; throw e; }); return cache[key]; }

export const getLevels = (all = false) => cached('levels', () => run(sb.from('levels').select('*').order('sort_order')))
  .then(l => all ? l : l.filter(x => x.is_active));
/** مستويات الدورة المختارة لها (تحديث 049). بدون اختيار: كل المستويات. used: مستويات فيها طالبات الآن، تبقى ظاهرة ولو لم تُختر */
export function levelsForCourse(levels, course, used = []) {
  const ids = course?.level_ids; if (!ids?.length) return levels;
  const keep = new Set([...ids, ...used]), list = levels.filter(l => keep.has(l.id));
  return list.length ? list : levels;
}
// مكان الدورة حسب تاريخها؛ الدورة بدون تاريخ تأخذ مكانها من رقمها
const courseKey = (c, courses) => {
  const dates = f => courses.filter(x => x.start_date && f(x.course_no)).map(x => x.start_date).sort();
  return [c.start_date || dates(n => n > c.course_no)[0] || dates(n => n < c.course_no).pop() || '1900-01-01', c.course_no || 0];
};
const later = (a, b) => a[0] === b[0] ? a[1] > b[1] : a[0] > b[0];
/** آخر مستوى وصلت له كل طالبة قبل هذه الدورة، حسب تاريخ الدورات لا وقت الإدخال (تحديث 049). Map: student_id → level_id */
export async function lastLevels(course, studentId = null) {
  const [courses, rows] = await Promise.all([getCourses(), fetchAll(() => { const q = sb.from('enrollments').select('id, student_id, course_id, current_level_id').not('current_level_id', 'is', null).order('id'); return studentId ? q.eq('student_id', studentId) : q; })]);
  const key = new Map(courses.map(c => [c.id, courseKey(c, courses)])), mine = key.get(course.id) || courseKey(course, courses), best = new Map();
  for (const r of rows) {
    const k = key.get(r.course_id); if (r.course_id === course.id || !k || !later(mine, k)) continue;
    const cur = best.get(r.student_id); if (!cur || later(k, cur.k)) best.set(r.student_id, { k, level: r.current_level_id });
  }
  return new Map([...best].map(([sid, b]) => [sid, b.level]));
}
export const getCourses = () => cached('courses', () => run(sb.from('courses').select('*').order('course_no')));
export const getTags = () => cached('tags', () => run(sb.from('tags').select('*, tag_courses(course_id)').order('sort_order').order('name')));
export const getNoteTypes = () => cached('note_types', () => run(sb.from('note_types').select('*').order('sort_order')));
export const getReqTypes = () => cached('req_types', () => run(sb.from('requirement_types').select('*').order('sort_order')));
export const getFieldOptions = () => cached('field_options', () => run(sb.from('teacher_field_options').select('*').order('field_no').order('sort_order').order('label')));
// إعدادات خاصة بدورات بعينها (تحديث 034). قبل تنفيذه: لا شيء، فكل الدورات على الإعدادات العامة
export const getCourseSetups = () => cached('course_setups', () => run(sb.from('course_setups').select('*')).catch(() => []));
export const getSettings = () => cached('settings', async () => {
  const rows = await run(sb.from('app_settings').select('*'));
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
});

/** إعدادات الدورة: الخاصة بها إن وُجدت، وإلا العامة */
export async function getSettingsFor(courseId) {
  const [s, setups] = await Promise.all([getSettings(), getCourseSetups()]);
  return settingsWith(s, setups, courseId);
}
export function settingsWith(s, setups, courseId) {
  const x = courseId && setups.find(c => c.course_id === courseId);
  return x ? { ...s, sup_report_settings: x.report_settings, teacher_field1_name: x.field1_name, teacher_field2_name: x.field2_name,
    copy_level_ids: x.copy_level_ids ?? s.copy_level_ids, sup_excellence: { emoji: x.excellence_emoji, label: x.excellence_label } } : s;
}
/** خيارات قوائم المعلمات التي تُستخدم في الدورة */
export function optionsForCourse(opts, setups, courseId) {
  const own = setups.some(c => c.course_id === courseId);
  return opts.filter(o => (o.course_id || null) === (own ? courseId : null));
}

/** العلامات الظاهرة في دورة معينة */
export function tagsForCourse(tags, courseId, where = 'list') {
  return tags.filter(t => !t.is_hidden
    && (where === 'list' ? t.show_in_list : t.show_in_profile)
    && (t.scope === 'all' || (t.tag_courses || []).some(tc => tc.course_id === courseId)));
}

export function currentCourseOf(courses) {
  const running = courses.filter(c => c.status === 'running').sort((a, b) => b.course_no - a.course_no);
  return running[0] || [...courses].sort((a, b) => b.course_no - a.course_no)[0] || null;
}

export const session = { user: null, profile: null };
// للحساب صلاحية أو أكثر (تحديث 045). قبل تنفيذ ملفه في قاعدة البيانات: الصلاحية الواحدة القديمة
export const rolesOf = p => p?.roles?.length ? p.roles : p?.role ? [p.role] : [];
const has = r => rolesOf(session.profile).includes(r);
export const isAdmin = () => has('admin') || has('general_supervisor');
export const isSupervisor = () => has('supervisor');
export const isTeacher = () => has('teacher');
/** من طاقم الإدارة: مديرة أو مشرفة عامة أو مدخلة بيانات أو اطلاع */
export const isStaff = () => isAdmin() || has('editor') || has('viewer');
/** هل لها إدخال هذا القسم؟ (مفاتيح الأقسام في constants.js ← SECTIONS) */
export const canEdit = section => isAdmin() || (has('editor') && (!session.profile.entry_sections || session.profile.entry_sections.includes(section)));
/** ترى كل صفحات الموقع: الإدارة، والاطلاع، ومدخلة كل الأقسام */
export const seesAll = () => isAdmin() || has('viewer') || (has('editor') && !session.profile.entry_sections);
/** صفحتها هي كمعلمة؟ */
export const isMyTeacherPage = id => isTeacher() && !!id && id === session.profile.teacher_id;

const SECTION_PAGES = { students: ['students'], courses: ['courses', 'course', 'import', 'actions'], attendance: ['attendance'], juz: ['juz'],
  teachers: ['teachers', 'teacher'], teacher_evals: ['teachers', 'teacher', 'import-teacher'], groups: ['supervision', 'sgroup'], old_reports: ['import-reports'] };
/** هل تفتح هذه الصفحة بصلاحيات حسابها؟ */
export function canOpen(page, id = null) {
  if (page === 'booking') return !!(session.booking?.page || (session.booking?.setup && isAdmin())); // تختارها صاحبة الإعدادات (تحديث 103)
  if (page === 'events') return isAdmin() || (isSupervisor() && !!session.events); // الفعاليات (تحديث 110)
  if (seesAll() || ['', 'account'].includes(page)) return true;
  if (['messages', 'makeups'].includes(page)) return isSupervisor() || isTeacher();
  if (isSupervisor() && ['supervision', 'sgroup', 'missing', 'teachers', 'teacher'].includes(page)) return true;
  if (isTeacher() && (page === 'student' || (page === 'teacher' && isMyTeacherPage(id)))) return true;
  return has('editor') && (page === 'student' || session.profile.entry_sections.some(s => SECTION_PAGES[s]?.includes(page)));
}

/** مجموعات المشرفة نفسها. من لها صلاحية أخرى معها تقرأ كل المجموعات، فنحتاج تمييز مجموعاتها */
export const myGroupIds = async () => new Set((await run(sb.from('sup_members').select('group_id').eq('user_id', session.user.id))).map(r => r.group_id));
/** { ro, back, label } لصفحة مجموعة: هل تعدّلها، وإلى أين ترجع */
export async function groupAccess(id) {
  const mine = isSupervisor() && (!isStaff() || (await myGroupIds()).has(id));
  return { ro: !mine && !canEdit('groups'), back: isSupervisor() && !mine ? '#/supervision?all=1' : '#/supervision', label: mine ? 'مجموعاتي' : 'كل المجموعات' };
}
