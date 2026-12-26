// ما تراه الطالبة في كل دورة (تحديث 051). كل شيء يظهر تلقائيًا، والإدارة تخفي ما تريد من الإعدادات.
// الإخفاء نفسه في قاعدة البيانات (_student_course_data): المخفي لا يصل إلى جهاز الطالبة.
import { sb, run } from './db.js';

export const TEACHER_VIEW = {
  full: ['اسم المعلمة مع التقييم', 'تشوف اسم معلمتها وفترتها، وتقييمها في كل أسبوع ولقاء', 'الاسم والتقييم', 'ok'],
  name: ['اسم المعلمة فقط', 'تشوف اسم معلمتها وفترتها، والتقييم ما يظهر لها', 'الاسم فقط', 'warn'],
  none: ['لا يظهر شيء', 'لا اسم المعلمة ولا التقييم', 'مخفية', 'grey'],
};
export const VIEW_ITEMS = [
  ['attendance', '✅', 'الحضور والإنجاز', 'سطر نسبة الحضور وأعداد الغياب والبطاقات'], ['report', '📊', 'تقرير الإنجاز', 'رموزها في تقرير المشرفة، لكل أسابيع الدورة'],
  ['reached', '🏁', 'أين وصلت', 'ما كتبته المعلمة في نهاية الدورة'], ['tnote', '💬', 'ملاحظة المعلمة', 'ما كتبته المعلمة للطالبة في هذه الدورة'], ['juz', '📖', 'الأجزاء والشهادات', 'أجزاء هذه الدورة واختباراتها'],
  ['level', '📶', 'المستوى', 'مستواها وانتقالاتها في الدورة']];
// wnotes: ما كتبته المعلمة بجانب كل لقاء. مخفي ما لم تفعّله الإدارة، لأنه كُتب على أنه لا يصل للطالبة (تحديث 073)
export const fullView = v => ({ teacher: 'full', group: true, hide_empty: true, wnotes: false, ...Object.fromEntries(VIEW_ITEMS.map(([k]) => [k, true])), ...(v || {}) });

/** ما أُخفي عن الطالبة في الدورة، بالأسماء */
export function hiddenNames(view) {
  const v = fullView(view);
  return [v.teacher === 'none' ? 'المعلمة وتقييمها' : v.teacher === 'name' ? 'تقييم المعلمة' : '', v.group ? '' : 'المجموعة', ...VIEW_ITEMS.map(([k, , l]) => v[k] ? '' : l)].filter(Boolean);
}
/** course_id ← الإعداد، أو null قبل تنفيذ ملف 051 */
export const loadViews = () => run(sb.from('course_student_view').select('course_id, view')).then(r => new Map(r.map(x => [x.course_id, x.view]))).catch(e => { if (['42P01', 'PGRST205'].includes(e.raw?.code)) return null; throw e; });
