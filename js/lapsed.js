// حالة الطالبة تلقائيًا حسب وجود اسمها في الدورات (تحديث 050)
// ما سجلت من دورة إلى 3 = متوقفة، و4 دورات فأكثر = منقطعة. «منسحبة» و«مؤرشفة» تُسجَّلان يدويًا وتبقيان
import { rpc, getCourses } from './db.js';
import { today } from './ui.js';
import { GENERAL_STATUS } from './constants.js';
export const LAPSED_AFTER = 4;
export const GENERAL_ALL = { active: GENERAL_STATUS.active, paused: GENERAL_STATUS.paused, lapsed: { label: 'منقطعة', cls: 'err' }, withdrawn: GENERAL_STATUS.withdrawn, archived: GENERAL_STATUS.archived };

/** [{ course_id, rn, started }] الدورات التي فيها طالبات بترتيب تاريخها */
export const courseSequence = () => rpc('course_sequence').catch(async () => // قبل تنفيذ 050 في قاعدة البيانات
  (await getCourses()).filter(c => !c.start_date || c.start_date <= today()).map((c, i) => ({ course_id: c.id, rn: i + 1, started: true })));
export const isAbsentStatus = missed => missed <= 0 ? 'active' : missed < LAPSED_AFTER ? 'paused' : 'lapsed';
/** دالة: (معرّفات دورات الطالبة، الحالة المحفوظة) ← { key, missed } */
export async function generalChecker() {
  const seq = await courseSequence(), rn = new Map(seq.map(s => [s.course_id, s.rn]));
  return (courseIds, stored = 'active') => {
    const last = Math.max(0, ...courseIds.map(id => rn.get(id) || 0));
    const missed = last ? seq.filter(s => s.started && s.rn > last).length : 0;
    return { key: ['withdrawn', 'archived'].includes(stored) ? stored : isAbsentStatus(missed), missed };
  };
}
export const missedText = n => n === 1 ? 'لم تسجّل في آخر دورة' : n === 2 ? 'لم تسجّل في آخر دورتين' : `لم تسجّل في آخر ${n} ${n <= 10 ? 'دورات' : 'دورة'}`;
export const stateBadge = s => `<span class="badge ${GENERAL_ALL[s.key].cls}" ${s.missed ? `title="${missedText(s.missed)}"` : ''}>${GENERAL_ALL[s.key].label}</span>`;
/** الحالة التي ستُحسب عند التسجيل في دورة: (معرّفات دوراتها) ← new | continuing | returned */
export async function joinStatus(course) {
  const seq = await courseSequence(), courses = await getCourses();
  const at = c => [c.start_date || courses.filter(x => x.start_date && x.course_no > c.course_no).map(x => x.start_date).sort()[0] || courses.filter(x => x.start_date && x.course_no < c.course_no).map(x => x.start_date).sort().pop() || '1900-01-01', c.course_no];
  const mine = at(course), before = c => { const k = at(c); return k[0] === mine[0] ? k[1] < mine[1] : k[0] < mine[0]; };
  const prev = seq.filter(s => { const c = courses.find(x => x.id === s.course_id); return c && c.id !== course.id && before(c); }).sort((a, b) => a.rn - b.rn).map(s => s.course_id);
  return ids => !prev.some(id => ids.includes(id)) ? 'new' : ids.includes(prev[prev.length - 1]) ? 'continuing' : 'returned';
}
