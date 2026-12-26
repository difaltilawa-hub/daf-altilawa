// تقرير الإنجاز في ملف الطالبة (تحديث 073): سطرها هي من تقرير المشرفة، لكل أسابيع الدورة في جدول واحد.
// البيانات من _student_reports في 073_student_report.sql، والرموز من المنطق نفسه الذي تستخدمه صفحة المشرفة.
import { esc } from './ui.js';
import { rsMerge } from './supreport.js';
import { markLogic, ordName, fill, stripStars } from './marklogic.js';
import { HOLIDAY } from './holidays.js';

/** { rows: [{ w, slots } | { w, holiday }], legend, title } أو null إذا لم يُسجَّل لها شيء */
export function studentReport(r, { withdrawn = false } = {}) {
  if (!r.marks.length) return null;
  const syms = r.symbols, X = { G: r, syms, symById: new Map(syms.map(s => [s.id, s])), markMap: new Map(r.marks.map(m => [`me|${m.week_no}|${m.day_no}|${m.kind}`, m])), pendMap: new Map(r.pending.map(p => [`me|${p.w}|${p.d}|${p.k}`, p])) };
  const L = markLogic(X), S = rsMerge(r.settings);
  // المنسحبة: إلى آخر أسبوع سُجّل لها فيه. غيرها: إلى آخر أسبوع بدأته المجموعة
  const last = Math.min(r.total_weeks, withdrawn ? Math.max(...r.marks.map(m => m.week_no)) : r.last_week), weeks = Array.from({ length: last }, (_, i) => i + 1);
  return { rows: weeks.map(w => L.sessionKeys(w).length ? { w, slots: L.slots([w], 'me', S) } : { w, holiday: true }), legend: L.legend(weeks, S), title: stripStars(fill(S.legend_title, { 'الدورة': '', 'المجموعة': r.name || '' })) };
}
export const reportHtml = x => `<div class="table-wrap"><table data-report><thead><tr><th>الأسبوع</th><th>الرموز</th></tr></thead><tbody>
  ${x.rows.map(r => `<tr><td>${ordName(r.w)}</td><td class="pfd-sym">${r.holiday ? `<small>${HOLIDAY} إجازة رسمية</small>` : r.slots.map(s => `<span>${esc(s)}</span>`).join(' ')}</td></tr>`).join('')}</tbody></table></div>
  <div class="pfd-legend"><b>${esc(x.title || 'رموز الدورة:')}</b>${x.legend.map(l => `<span>${esc(l)}</span>`).join('')}</div>`;
