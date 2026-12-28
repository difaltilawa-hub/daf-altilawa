// مقدار مقرر الطالبة في كل لقاء (تحديث 088): تختاره المعلمة بالتقريب ويظهر للمشرفة والإدارة.
// لا يُعرض في صفحة الطالبة ولا ترسله دوالها. يُحفظ نصًا في teacher_week_evals (m1_amount / m2_amount)، والخيارات في app_settings بالمفتاح teacher_amounts.
import { sb, run, getSettings, invalidate } from './db.js';
import { esc, toast, toastError } from './ui.js';
import { icon } from './icons.js';

export const AMOUNTS = ['وجه كامل', 'نصف وجه', 'ثلث وجه', 'ربع وجه'], OTHER = 'غير ذلك';
const MAX = 60;
export const amountsOf = settings => { const l = settings?.teacher_amounts; return Array.isArray(l) ? l.filter(x => typeof x === 'string' && x.trim() && x !== OTHER) : AMOUNTS; };
export const amountChip = v => v ? `<span class="badge info" data-amount title="مقدار المقرر">📖 ${esc(v)}</span>` : '';

/** القائمة ومعها مربع الكتابة. ما ليس من الخيارات (مكتوب باليد، أو خيار حُذف) يظهر في المربع. open = اختارت «غير ذلك» ولم تكتب بعد */
export function amountField(m, value, list, { disabled = false, open = false } = {}) {
  const other = value ? !list.includes(value) : open, dis = disabled ? 'disabled' : '';
  return `<div data-amt="${m}" style="margin-top:.3rem"><select class="inline-input" data-f="${m}_amount" aria-label="مقدار المقرر" ${dis}><option value="">المقرر</option>${[...list, OTHER].map(x => `<option value="${esc(x)}" ${(x === OTHER ? other : x === value) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <input class="inline-input ${other ? '' : 'hidden'}" data-amt-text maxlength="${MAX}" style="width:130px;margin-top:.3rem" placeholder="اكتبي المقدار" aria-label="اكتبي مقدار المقرر" value="${other ? esc(value) : ''}" ${dis}></div>`;
}
/** يقرأ ما في الخانة: { other, value } */
export function readAmount(box) {
  const other = box.querySelector('select').value === OTHER;
  return { other, value: (other ? box.querySelector('[data-amt-text]').value.trim() : box.querySelector('select').value) || null };
}

/** بطاقة تعديل الخيارات في الإعدادات ← قوائم المعلمات. القائمة واحدة لكل الدورات */
export async function amountsCard(el, { admin }) {
  let list = [...amountsOf(await getSettings())];
  const row = v => `<div data-am-row style="display:flex;gap:.4rem;align-items:center;margin-bottom:.4rem"><input value="${esc(v)}" maxlength="${MAX}" aria-label="خيار المقرر" style="flex:1 1 160px;max-width:320px" ${admin ? '' : 'disabled'}>${admin ? `<button type="button" class="btn sm ghost" data-am-up title="تقديم" aria-label="تقديم">↑</button><button type="button" class="btn sm danger" data-am-del title="حذف" aria-label="حذف">${icon('trash')}</button>` : ''}</div>`;
  const draw = () => {
    el.innerHTML = `<div class="card" id="amounts"><div class="card-head"><h2>📖 مقدار المقرر</h2>${admin ? `<button type="button" class="btn sm" data-am-add>${icon('plus')} إضافة خيار</button>` : ''}</div>
      <div class="muted" style="margin-bottom:.6rem">قائمة تظهر للمعلمة في كل لقاء، ويظهر اختيارها للمشرفة. لا تظهر في صفحة الطالبة. خيار «${OTHER}» موجود دائمًا في آخرها وتكتب فيه المعلمة. القائمة واحدة لكل الدورات، وتعديلها لا يغيّر ما سُجّل قبله.</div>
      <div data-am-list>${list.map(row).join('')}</div>${admin ? '<button type="button" class="btn sm secondary" data-am-save style="margin-top:.4rem">حفظ القائمة</button>' : ''}</div>`;
  };
  const read = () => [...el.querySelectorAll('[data-am-row] input')].map(i => i.value.trim());
  draw();
  if (!admin) return;
  el.addEventListener('click', async e => {
    const at = b => [...el.querySelectorAll('[data-am-row]')].indexOf(b.closest('[data-am-row]')), up = e.target.closest('[data-am-up]'), del = e.target.closest('[data-am-del]'), save = e.target.closest('[data-am-save]');
    if (e.target.closest('[data-am-add]')) { list = [...read(), '']; draw(); el.querySelector('[data-am-row]:last-child input').focus(); }
    else if (up) { const i = at(up); list = read(); if (i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); }
    else if (del) { const i = at(del); list = read().filter((_, k) => k !== i); draw(); }
    else if (save) {
      list = [...new Set(read())].filter(x => x && x !== OTHER); save.disabled = true;
      try { await run(sb.from('app_settings').upsert({ key: 'teacher_amounts', value: list, description: 'خيارات مقدار المقرر في صفحة المعلمة' })); invalidate('settings'); draw(); toast('تم حفظ قائمة المقرر'); }
      catch (err) { save.disabled = false; toastError(err); }
    }
  });
}
