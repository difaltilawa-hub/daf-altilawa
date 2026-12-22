// تقسيم المعلمات والمشرفات حسب الدورة (تحديث 037)
import { esc, courseBadge } from './ui.js';

/** العدد مع التمييز الصحيح: واحدة، اثنتان، 3–10 جمع، وما بعدها مفرد */
export const countText = (n, one, two, few, many) => n === 0 ? `0 ${many}` : n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`;
export const studentsText = n => countText(n, 'طالبة واحدة', 'طالبتان', 'طالبات', 'طالبة');
export const periodsText = n => countText(n, 'فترة واحدة', 'فترتان', 'فترات', 'فترة');
export const teachersText = n => countText(n, 'معلمة واحدة', 'معلمتان', 'معلمات', 'معلمة');
export const groupsText = n => countText(n, 'مجموعة واحدة', 'مجموعتان', 'مجموعات', 'مجموعة');

/** عدد طالبات الفترة من استعلام period_students(count) */
export const periodCount = p => p.period_students?.[0]?.count || 0;
export const periodOrder = (a, b) => a.sort_order - b.sort_order || String(a.name).localeCompare(String(b.name), 'ar');

/**
 * توزيع العناصر على الدورات، الأحدث أولًا. العنصر قد يظهر في أكثر من دورة.
 * courseIds(item) = أرقام دورات العنصر؛ بدون دورات ← قسم «بدون دورة» في الآخر.
 * keep(course) = دورات تظهر حتى لو كانت فارغة.
 */
export function groupByCourse(courses, items, courseIds, keep = () => false) {
  const map = new Map(), none = [];
  const known = new Set(courses.map(c => c.id));
  for (const it of items) {
    const ids = [...new Set(courseIds(it))].filter(id => known.has(id));
    if (!ids.length) none.push(it);
    for (const id of ids) { if (!map.has(id)) map.set(id, []); map.get(id).push(it); }
  }
  const out = [...courses].sort((a, b) => b.course_no - a.course_no).filter(c => map.has(c.id) || keep(c)).map(course => ({ course, items: map.get(course.id) || [] }));
  if (none.length) out.push({ course: null, items: none });
  return out;
}

// ما فتحته المستخدمة أو أقفلته يبقى كما هو أثناء التنقل بين الصفحات
const opened = new Map();

/** قائمة الدورات القابلة للفتح والإقفال: الدورة الجارية الأحدث مفتوحة والباقي مقفل */
export function coursesHtml(key, groups, { sub, body }) {
  const first = groups.find(g => g.course?.status === 'running') || groups[0];
  return groups.map(g => {
    const id = g.course?.id || 'none', k = `${key}:${id}`, open = opened.has(k) ? opened.get(k) : g === first;
    return `<details class="card bc" data-bc="${id}" ${open ? 'open' : ''}><summary><span class="bc-no">${g.course ? g.course.course_no : '—'}</span>
      <span class="bc-t"><b>${esc(g.course ? g.course.name : 'بدون دورة')} ${g.course ? courseBadge(g.course.status) : ''}</b><small>${sub(g)}</small></span></summary>
      <div class="bc-in">${body(g)}</div></details>`;
  }).join('');
}
export function bindCourses(box, key) {
  box.querySelectorAll('details[data-bc]').forEach(d => d.addEventListener('toggle', () => opened.set(`${key}:${d.dataset.bc}`, d.open)));
}
