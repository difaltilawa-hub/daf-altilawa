// الطالبة المنسحبة من الدورة (تحديث 040): تخرج من المتابعة والتقارير، وتبقى للاطلاع في سطر مقفل آخر الصفحة.
// لا يُحذف شيء: إذا تغيّرت حالتها رجعت لمكانها بتقييماتها.
import { sb, run, rpc, fetchAll } from './db.js';
import { esc, fmtDate } from './ui.js';

export const isWithdrawn = e => e?.participation_status === 'withdrawn';

const withdrawnEnrollments = (courseId = null) => fetchAll(() => {
  const q = sb.from('enrollments').select('id, student_id, course_id, withdrawn_on').eq('participation_status', 'withdrawn').order('id');
  return courseId ? q.eq('course_id', courseId) : q;
});
/** منسحبات دورة واحدة: student_id ← تاريخ الانسحاب */
export const withdrawnMap = async courseId => new Map(courseId ? (await withdrawnEnrollments(courseId)).map(e => [e.student_id, e.withdrawn_on]) : []);

/** من أي لقاء انسحبت: student_id ← { w, d }. من سُجّل انسحابها بتاريخ فقط (صفحة الدورة) ليست هنا (تحديث 048) */
export const withdrawnPoints = async courseId => new Map(!courseId ? [] : (await fetchAll(() => sb.from('enrollments').select('id, student_id, withdrawn_week, withdrawn_day')
  .eq('course_id', courseId).eq('participation_status', 'withdrawn').not('withdrawn_week', 'is', null).order('id')).catch(e => { if (e.raw?.code === '42703') return []; throw e; })) // قبل ملف 048
  .map(e => [e.student_id, { w: e.withdrawn_week, d: e.withdrawn_day || 1 }]));
const need048 = p => p.catch(e => { throw e.raw?.code === 'PGRST202' ? new Error('لتفعيل زر الانسحاب نفّذي ملف التحديث 048_withdraw_buttons.sql في Supabase.') : e; });
export const withdrawStudent = (student, course, week, day) => need048(rpc('withdraw_student', { p_student: student, p_course: course, p_week: week, p_day: day }));
export const undoWithdraw = (student, course) => need048(rpc('undo_withdraw', { p_student: student, p_course: course }));

/** صفوف جدول لطالبات منسحبات من نفس دورتها، على دفعات */
async function rowsOf(table, columns, courseOf, courseId) {
  const out = new Set((await withdrawnEnrollments(courseId)).map(e => `${e.student_id}|${e.course_id}`)), ids = [...new Set([...out].map(k => k.split('|')[0]))], rows = [];
  for (let i = 0; i < ids.length; i += 150) rows.push(...await fetchAll(() => sb.from(table).select(columns).in('student_id', ids.slice(i, i + 150)).order('id')));
  return rows.filter(r => out.has(`${r.student_id}|${courseOf(r)}`));
}
/** أعداد الفترات بدون المنسحبات: يعدّل period_students(count) في القائمة نفسها */
export async function activePeriodCounts(periods, courseId = null) {
  if (!periods.length) return periods;
  const by = new Map(periods.map(p => [p.id, p]));
  for (const r of await rowsOf('period_students', 'id, student_id, course_id, period_id', x => x.course_id, courseId)) { const c = by.get(r.period_id)?.period_students?.[0]; if (c) c.count--; }
  return periods;
}
/** أعداد مجموعات المشرفات بدون المنسحبات: يعدّل students_count في القائمة نفسها */
export async function activeGroupCounts(groups) {
  if (!groups.length) return groups;
  const by = new Map(groups.map(g => [g.id, g]));
  for (const r of await rowsOf('sup_students', 'id, student_id, group_id', x => by.get(x.group_id)?.course_id, null)) by.get(r.group_id).students_count--;
  return groups;
}

// يبقى السطر مفتوحًا أو مقفلًا كما تركته المستخدمة عند إعادة رسم الصفحة
const opened = new Set();
document.addEventListener('toggle', e => { const k = e.target.dataset?.wd; if (k) e.target.open ? opened.add(k) : opened.delete(k); }, true);

/** سطر «المنسحبات» المقفل. items: [{ name (HTML), since, from, sub, body (HTML), action (HTML) }]. from = نص اللقاء الذي انسحبت منه. due = تنبيه بجانب العنوان */
export function withdrawnHtml(key, items, { due = '', note = 'للاطلاع فقط، ولا تدخل في المتابعة ولا التقارير.' } = {}) {
  if (!items.length) return '';
  return `<details class="wd no-print" data-wd="${esc(key)}" ${opened.has(key) ? 'open' : ''}><summary>المنسحبات (${items.length})${due ? ` <span class="badge warn" data-wd-due>${esc(due)}</span>` : ''}</summary>
    <div class="muted wd-note">${esc(note)}</div>
    ${items.map(x => `<div class="wd-item"><div class="wd-head"><b>${x.name}</b>${x.from || x.since ? ` <small class="muted">انسحبت ${x.from ? esc(x.from) : fmtDate(x.since)}</small>` : ''}${x.sub ? ` <small class="muted">· ${esc(x.sub)}</small>` : ''}${x.action ? ' ' + x.action : ''}</div>${x.body || '<div class="muted">ما لها تقييم مسجّل</div>'}</div>`).join('')}</details>`;
}
