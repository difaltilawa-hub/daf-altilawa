// «أين وصلت» في الدورة السابقة: يظهر بخط صغير بجانب اسم الطالبة في الدورة الجديدة
import { sb, fetchAll } from './db.js';
import { esc } from './ui.js';

/** Map: student_id → { reached, course_name } من آخر دورة سابقة كتبت فيها المعلمة أين وصلت */
export async function prevReachedMap(courses, course, studentIds) {
  const prev = courses.filter(c => (c.course_no || 0) < (course.course_no || 0));
  const out = new Map(); if (!prev.length || !studentIds.length) return out;
  const no = new Map(prev.map(c => [c.id, c]));
  const ids = [...new Set(studentIds)];
  for (let i = 0; i < ids.length; i += 150) {
    const rows = await fetchAll(() => sb.from('course_reached').select('student_id, course_id, reached').in('student_id', ids.slice(i, i + 150))).catch(() => []);
    for (const r of rows) {
      const c = no.get(r.course_id); if (!c) continue;
      const cur = out.get(r.student_id);
      if (!cur || (c.course_no || 0) > cur.course_no) out.set(r.student_id, { reached: r.reached, course_name: c.name, course_no: c.course_no || 0 });
    }
  }
  return out;
}
export const prevReachedHtml = p => p ? `<small class="prev-reach" title="أين وصلت في ${esc(p.course_name)}">🏁 السابق (${esc(p.course_name)}): ${esc(p.reached)}</small>` : '';

// ------------------------------------------------ «أين وصلت» للمنسحبة (تحديث 087)
const ABSENT = /غياب|غائب|غابت|لم تحضر|ما حضرت|عتذ/;
/** خيارات قوائم المعلمة التي تعني أنها لم تحضر */
export const absentOptions = opts => new Set(opts.filter(o => ABSENT.test(o.label)).map(o => o.id));
/** اللقاءات التي حضرتها الطالبة في أسبوع من تقييم المعلمة: [1، 2] */
export const metInWeek = (v, absent) => [1, 2].filter(i => { const x = [v[`m${i}_opt1_id`], v[`m${i}_opt2_id`]].filter(Boolean); return x.length > 0 && !x.some(o => absent.has(o)); });
