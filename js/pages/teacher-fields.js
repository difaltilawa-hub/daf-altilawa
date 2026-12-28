// خيارات قوائم المعلمات المنسدلة (للإدارة فقط) — تُعرض في «دورات جديدة»: setup = إعدادات الدورة، وبدونه الإعدادات العامة
import { sb, run, fetchAll, getSettings, getFieldOptions, getLevels, invalidate } from '../db.js';
import { levelsList, courseLevelsBox } from './simple-list.js';
import { copyLevelIds } from './teacher.js';
import { esc, emptyState, formModal, toast, toastError, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { amountsCard } from '../amounts.js';
import { TAG_COLORS } from '../constants.js';

export async function teacherFieldsPane(p, { admin, redraw, setup = null, saveSetup, course = null }) {
  const draw = redraw;
  invalidate('settings', 'field_options');
  invalidate('levels');
  const cid = setup?.course_id || null;
  const [gen, allOpts, levels] = await Promise.all([getSettings(), getFieldOptions(), getLevels()]);
  const s = setup ? { teacher_field1_name: setup.field1_name, teacher_field2_name: setup.field2_name, copy_level_ids: setup.copy_level_ids ?? gen.copy_level_ids } : gen;
  const opts = allOpts.filter(o => (o.course_id || null) === cid);
  const copyLv = copyLevelIds(s, levels);
  const used = await fetchAll(() => { const q = sb.from('teacher_week_evals').select('id, m1_opt1_id, m1_opt2_id, m2_opt1_id, m2_opt2_id').order('id'); return cid ? q.eq('course_id', cid) : q; });
  const useCount = oid => used.filter(u => [u.m1_opt1_id, u.m1_opt2_id, u.m2_opt1_id, u.m2_opt2_id].includes(oid)).length;
  const names = { 1: s.teacher_field1_name || 'القائمة 1', 2: s.teacher_field2_name || 'القائمة 2' };
  p.innerHTML = `<div class="alert">في صفحة كل معلمة يظهر لكل طالبة لقاءان (اللقاء الأول واللقاء الثاني)، وفي كل لقاء: القائمة المنسدلة 1 والقائمة المنسدلة 2 وخانة ملاحظات. نفس الخيارات تُستخدم في اللقاءين. حددي هنا اسم كل قائمة والخيارات التي بداخلها ولون كل خيار.</div>
    <div class="grid-2">${[1, 2].map(n => `<div class="card" data-field="${n}">
      <div class="card-head"><h2>الخانة المنسدلة ${n === 1 ? 'الأولى' : 'الثانية'}</h2>${admin ? `<button class="btn sm" data-add>${icon('plus')} إضافة خيار</button>` : ''}</div>
      <form data-name class="add-note" style="margin-bottom:1rem"><input name="v" required maxlength="60" value="${esc(names[n])}" aria-label="اسم الخانة" ${admin ? '' : 'disabled'}>${admin ? '<button class="btn sm secondary">حفظ الاسم</button>' : ''}</form>
      <div class="table-wrap"><table><thead><tr><th>الخيار</th><th class="num">الترتيب</th><th class="num">مستخدم</th><th>الحالة</th>${admin ? '<th></th>' : ''}</tr></thead><tbody>
      ${opts.filter(o => o.field_no === n).map(o => `<tr data-id="${o.id}" ${o.is_active ? '' : 'style="opacity:.55"'}><td><span class="badge" style="background:${o.color}22;color:${o.color};border:1px solid ${o.color}55">${esc(o.label)}</span></td>
        <td class="num">${o.sort_order}</td><td class="num">${useCount(o.id)}</td><td>${o.is_active ? '<span class="badge ok">ظاهر</span>' : '<span class="badge grey">مخفي</span>'}</td>
        ${admin ? `<td style="white-space:nowrap"><button class="btn sm ghost" data-edit>${icon('edit')}</button><button class="btn sm ghost" data-toggle>${o.is_active ? 'إخفاء' : 'إظهار'}</button>${useCount(o.id) ? '' : `<button class="btn sm danger" data-del>${icon('trash')}</button>`}</td>` : ''}</tr>`).join('')
        || `<tr><td colspan="5">${emptyState('لا توجد خيارات بعد')}</td></tr>`}</tbody></table></div></div>`).join('')}</div>
    <div id="amt-card" style="margin-top:1rem"></div>
    <div class="card" id="copy-card" style="margin-top:1rem"><div class="card-head"><h2>✍️ علامة النسخ</h2></div>
      <div class="muted" style="margin-bottom:.6rem">تظهر في صفحة المعلمة في اللقاء الأول واللقاء الثاني لطالبات المستويات المحددة هنا فقط، وتضغط عليها المعلمة إذا كان على الطالبة نسخ.</div>
      <div style="display:flex;flex-wrap:wrap;gap:.4rem 1.2rem">${levels.map(l => `<label style="display:flex;gap:.35rem;align-items:center"><input type="checkbox" data-copylv="${l.id}" ${copyLv.has(l.id) ? 'checked' : ''} ${admin ? '' : 'disabled'}> ${esc(l.name)}</label>`).join('') || '<span class="muted">لا توجد مستويات</span>'}</div>
      ${admin ? '<button class="btn sm secondary" id="copy-save" style="margin-top:.7rem">حفظ المستويات</button>' : ''}</div>
    <div id="clv-card" style="margin-top:1rem"></div><div id="lv-card" style="margin-top:1rem"></div>`;
  await amountsCard(p.querySelector('#amt-card'), { admin });
  if (course) await courseLevelsBox(p.querySelector('#clv-card'), course);
  await levelsList(p.querySelector('#lv-card'), { admin, draw });
  const optForm = (n, o) => formModal({
    title: o ? `تعديل الخيار: ${o.label}` : `خيار جديد — ${names[n]}`,
    fields: `<div class="field"><label>نص الخيار *</label><input name="label" required maxlength="60" value="${esc(o?.label)}"></div>
      <div class="field"><label>اللون</label><div style="display:flex;gap:.4rem;align-items:center;flex-wrap:wrap">${TAG_COLORS.map(c => `<button type="button" class="icon-swatch" data-color="${c}" style="background:${c}"></button>`).join('')}<input type="color" name="color" value="${esc(o?.color || TAG_COLORS[0])}" style="width:60px"></div></div>
      <div class="field"><label>الترتيب</label><input type="number" name="sort_order" value="${o?.sort_order ?? opts.filter(x => x.field_no === n).length + 1}"></div>
      <div class="field"><label>معاينة</label><span id="pv" class="badge"></span></div>`,
    onOpen: form => {
      const upd = () => { const pv = form.querySelector('#pv'); const c = form.color.value; pv.style.cssText = `background:${c}22;color:${c};border:1px solid ${c}55`; pv.textContent = form.label.value || 'نص الخيار'; };
      form.addEventListener('input', upd);
      form.addEventListener('click', e => { const b = e.target.closest('[data-color]'); if (b) { form.color.value = b.dataset.color; upd(); } });
      upd();
    },
    onSubmit: async d => {
      const payload = { label: d.label.trim(), color: d.color, sort_order: +d.sort_order || 0 };
      if (o) await run(sb.from('teacher_field_options').update(payload).eq('id', o.id)); else await run(sb.from('teacher_field_options').insert({ ...payload, field_no: n, course_id: cid }));
      invalidate('field_options'); toast('تم حفظ الخيار'); draw();
    },
  });
  p.querySelector('#copy-save')?.addEventListener('click', async () => {
    const ids = [...p.querySelectorAll('[data-copylv]:checked')].map(i => i.dataset.copylv);
    try { if (setup) await saveSetup({ copy_level_ids: ids }); else await run(sb.from('app_settings').upsert({ key: 'copy_level_ids', value: ids, description: 'المستويات التي تظهر لطالباتها علامة النسخ في صفحة المعلمة' })); invalidate('settings'); toast('تم حفظ مستويات علامة النسخ'); } catch (err) { toastError(err); }
  });
  p.querySelectorAll('[data-field]').forEach(card => {
    const n = +card.dataset.field;
    card.querySelector('[data-add]')?.addEventListener('click', () => optForm(n, null));
    card.querySelector('[data-name]').addEventListener('submit', async e => {
      e.preventDefault(); const v = e.target.v.value.trim(); if (!v) return;
      try { if (setup) await saveSetup({ [`field${n}_name`]: v }); else await run(sb.from('app_settings').upsert({ key: `teacher_field${n}_name`, value: v, description: `اسم الخانة المنسدلة ${n} في صفحة المعلمة` })); invalidate('settings'); toast('تم حفظ اسم الخانة'); } catch (err) { toastError(err); }
    });
    card.querySelector('tbody').addEventListener('click', async e => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return; const o = opts.find(x => x.id === tr.dataset.id);
      try {
        if (e.target.closest('[data-edit]')) optForm(n, o);
        if (e.target.closest('[data-toggle]')) { await run(sb.from('teacher_field_options').update({ is_active: !o.is_active }).eq('id', o.id)); invalidate('field_options'); toast('تم التحديث'); draw(); }
        if (e.target.closest('[data-del]')) { if (await confirmDialog(`حذف الخيار «${o.label}»؟`, { danger: true, confirmText: 'حذف' })) { await run(sb.from('teacher_field_options').delete().eq('id', o.id)); invalidate('field_options'); toast('تم الحذف'); draw(); } }
      } catch (err) { toastError(err); }
    });
  });
}
