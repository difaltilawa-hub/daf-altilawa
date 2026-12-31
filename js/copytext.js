// سطر النسخ داخل خانة ملاحظات المعلمة (تحديث 098): 📝 ثابتة، وما يُكتب بجانبها يُحفظ في m1_copy_text / m2_copy_text وتراه الطالبة.
import { sb } from './db.js';
import { esc } from './ui.js';

let known = null;
/** هل نُفّذ ملف 098؟ قبله تبقى خانة الملاحظات كما كانت */
export const hasCopyText = () => known ||= Promise.resolve(sb.from('teacher_week_evals').select('m1_copy_text').limit(1)).then(r => {
  if (r.error?.code === '42703') return false;
  if (r.error) known = null; return true; // انقطاع: لا نخفي السطر
}, () => { known = null; return true; });

/** ملاحظة اللقاء كاملة كما في خانة المعلمة، ومعها سطر 📝 */
export const noteOf = (v, m) => [v?.[m + '_note'], v?.[m + '_copy_text'] && '📝 ' + v[m + '_copy_text']].filter(x => (x || '').trim()).join('\n');

export const noteBox = (m, v, dis) => `<div class="tn-box ${dis ? 'off' : ''}"><textarea class="inline-input" data-f="${m}_note" rows="1" maxlength="2000" aria-label="ملاحظات" ${dis ? 'disabled' : ''}>${esc(v[m + '_note'])}</textarea><label class="tn-copy" title="ما يُكتب بجانب 📝 تراه الطالبة"><span>📝</span><textarea class="inline-input" data-f="${m}_copy_text" rows="1" maxlength="1000" placeholder="هنا يُكتب النسخ" ${dis ? 'disabled' : ''}>${esc(v[m + '_copy_text'])}</textarea></label></div>`;

if (!document.getElementById('tn-css')) document.head.insertAdjacentHTML('beforeend', `<style id="tn-css">
.tn-box{width:165px;border:1.5px solid var(--rose-200);border-radius:10px;background:#fff;overflow:hidden}.tn-box:focus-within{border-color:var(--rose-500)}.tn-box.off{opacity:.6}
.tp-table .tn-box textarea.inline-input{display:block;width:100%;min-width:0;min-height:34px;max-height:220px;border:0;border-radius:0;box-shadow:none;background:transparent;resize:vertical;field-sizing:content}
.tp-table .tn-box textarea.inline-input:focus{outline:0;box-shadow:none}.tp-table .tn-box textarea.tp-bad{background:#fdecee}
.tn-copy{display:flex;align-items:flex-start;margin:0;border-top:1px dashed var(--rose-200);background:var(--rose-50);font-weight:400;cursor:text}.tn-copy>span{padding:.4rem .4rem 0 0;font-size:.9rem;user-select:none}
.tn-copy textarea::placeholder{color:var(--muted);opacity:.75}
@media print{.tn-copy:has(textarea:placeholder-shown){display:none}}
</style>`);
