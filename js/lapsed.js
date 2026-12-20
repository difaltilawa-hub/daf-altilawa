// الطالبة «منقطعة»: سجّلت في دورة سابقة، لكنها لم تسجّل في آخر دورتين (أو أكثر) بدأتا
import { today } from './ui.js';
export const LAPSED_LABEL = 'منقطعة';
export const LAPSED_BADGE = `<span class="badge warn" title="لم تسجّل في آخر دورتين أو أكثر">⏸️ ${LAPSED_LABEL}</span>`;
/** يعيد دالة تفحص: هل الطالبة منقطعة؟ courseIds = معرّفات دورات الطالبة */
export function lapsedChecker(courses) {
  const t = today();
  const started = [...courses].filter(c => !c.start_date || c.start_date <= t).sort((a, b) => (a.course_no || 0) - (b.course_no || 0));
  if (started.length < 2) return () => false;
  const last2 = new Set(started.slice(-2).map(c => c.id));
  return (courseIds, generalStatus = 'active') => ['active', 'paused'].includes(generalStatus) && courseIds.length > 0 && !courseIds.some(id => last2.has(id));
}
