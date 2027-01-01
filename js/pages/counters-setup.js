// الإعدادات ← العداد (تحديث 110): عدّاد تنازلي في الصفحة الرئيسية، لبداية الدورة القادمة أو أي إعلان
import { sb, run, getSettings, invalidate } from '../db.js';
import { esc, formModal, toast, toastError, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { makkahTime } from '../uploads.js';
import '../events.js';
import { rich, plain, mountRich } from '../rich.js';
import { toMakkah, fromMakkah } from '../countdown.js';

export async function countersPane(p0) {
  const p = document.createElement('div'); p0.innerHTML = ''; p0.appendChild(p); let list = [];
  const load = async () => { invalidate('settings'); const v = (await getSettings()).home_counters; list = Array.isArray(v) ? v : []; };
  const save = async next => { await run(sb.from('app_settings').upsert({ key: 'home_counters', value: next, description: 'عدادات الصفحة الرئيسية' }, { onConflict: 'key' })); invalidate('settings'); list = next; toast('تم الحفظ'); draw(); };
  const over = x => new Date(x.until) <= new Date();
  const draw = () => { p.innerHTML = `<div class="card"><div class="card-head"><h2>⏱️ العداد</h2><button type="button" class="btn sm" data-add>${icon('plus')} إضافة عداد</button></div>
    <p class="muted">يظهر أعلى الصفحة الرئيسية للجميع، ويختفي وحده عند انتهاء وقته. عداد الفعالية نفسها يُضبط من إعدادات الفعالية داخل الدورة.</p>
    ${list.length ? list.map((x, i) => `<div class="ev-mine" data-c="${i}"><div><b>${rich(x.title)}</b> <span class="badge ${over(x) ? 'grey' : x.on === false ? 'warn' : 'ok'}">${over(x) ? 'انتهى' : x.on === false ? 'مخفي' : 'ظاهر'}</span><br><small class="muted">${makkahTime(x.until)} (توقيت مكة)</small></div>
      <div class="ev-row" style="flex:none">${over(x) ? '' : `<button type="button" class="btn sm ghost" data-on="${i}">${x.on === false ? 'إظهار' : 'إخفاء'}</button>`}<button type="button" class="btn sm ghost" data-edit="${i}">تعديل</button><button type="button" class="btn sm danger" data-del="${i}">حذف</button></div></div>`).join('') : '<p class="muted">لا يوجد عداد بعد.</p>'}</div>`; };
  const form = i => { const x = list[i]; formModal({ title: x ? 'تعديل العداد' : 'إضافة عداد', fields: `<div class="field"><label for="cn-t">النص فوق العداد</label><input id="cn-t" name="title" maxlength="200" value="${esc(x?.title || '')}" placeholder="مثال: تبدأ الدورة العاشرة بعد"></div>
      <div class="field"><label for="cn-u">اليوم والساعة</label><input id="cn-u" name="until" type="datetime-local" required value="${x ? toMakkah(x.until) : ''}"><div class="help">بتوقيت مكة</div></div>`,
    onOpen: f => mountRich(f.title),
    onSubmit: async f => { const until = fromMakkah(f.until); if (!f.title.trim()) { toast('اكتبي النص', 'warn'); return false; } if (new Date(until) <= new Date()) { toast('اختاري وقتًا لم يأتِ بعد', 'warn'); return false; }
      const y = { title: f.title.trim(), until, on: x?.on !== false }; await save(x ? list.map((z, k) => k === i ? y : z) : [...list, y]); } }); };
  p.addEventListener('click', async e => { const b = e.target.closest('[data-add], [data-edit], [data-on], [data-del]'); if (!b) return;
    try { if ('add' in b.dataset) form(-1); else if (b.dataset.edit) form(+b.dataset.edit); else if (b.dataset.on) await save(list.map((x, k) => k === +b.dataset.on ? { ...x, on: x.on === false } : x));
      else if (await confirmDialog(`حذف العداد «${plain(list[+b.dataset.del].title)}»؟`, { danger: true, confirmText: 'حذف' })) await save(list.filter((_, k) => k !== +b.dataset.del)); } catch (err) { toastError(err); } });
  await load(); draw();
}
