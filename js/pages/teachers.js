import { sb, run, canEdit, isAdmin } from '../db.js';
import { esc, emptyState, formModal, toast, toastError, confirmDialog, arCompare } from '../ui.js';
import { icon } from '../icons.js';
import { avatarHtml } from '../imagepick.js';
import { mountCombinedList } from './combined.js';

export function openTeacherForm(t, onSaved) {
  const v = t || {};
  formModal({
    title: t ? `تعديل: ${v.full_name}` : 'إضافة معلمة',
    fields: `<div class="field"><label>اسم المعلمة *</label><input name="full_name" required minlength="2" maxlength="120" value="${esc(v.full_name)}"></div>
      <div class="field"><label>إيميل المعلمة (لربط حسابها في الموقع)</label><input name="email" type="email" dir="ltr" maxlength="200" value="${esc(v.email)}" placeholder="name@gmail.com">
        <small class="muted">اكتبي الإيميل الذي سجّلت (أو ستسجّل) به المعلمة في الموقع. يُربط حسابها تلقائيًا، فتدخل وترى صفحتها فقط.</small></div>
      <div class="field"><label>رقم التواصل (اختياري)</label><input name="phone" dir="ltr" inputmode="tel" maxlength="20" value="${esc(v.phone)}"></div>
      <div class="field"><label>ملاحظات</label><textarea name="notes" maxlength="1000">${esc(v.notes)}</textarea></div>`,
    onSubmit: async d => {
      const payload = { full_name: d.full_name.trim().replace(/\s+/g, ' '), phone: d.phone.trim() || null, notes: d.notes.trim() || null };
      if ('email' in d) payload.email = d.email.trim().toLowerCase() || null;
      const row = t ? await run(sb.from('teachers').update(payload).eq('id', t.id).select().single()) : await run(sb.from('teachers').insert(payload).select().single());
      let msg = t ? 'تم حفظ بيانات المعلمة' : 'تمت إضافة المعلمة';
      if (payload.email) { const pr = await run(sb.from('profiles').select('id, role, teacher_id').eq('email', payload.email)).catch(() => []);
        msg += pr.some(x => x.teacher_id === row.id) ? ' — وتم ربط حسابها ✅' : pr.length ? ' — يوجد حساب بهذا الإيميل لكن صلاحيته ليست «معلمة»، غيّريها من الإعدادات' : ' — سيُربط حسابها تلقائيًا عندما تسجّل بهذا الإيميل'; }
      toast(msg);
      onSaved && onSaved(row);
    },
  });
}

export async function render(el) {
  let linked = new Map();
  const load = async () => {
    if (isAdmin()) linked = new Map((await run(sb.from('profiles').select('teacher_id, email, is_active').not('teacher_id', 'is', null)).catch(() => [])).map(p => [p.teacher_id, p]));
    return (await run(sb.from('teachers').select('*, teacher_periods(id, course_id, period_students(count))'))).sort((a, b) => arCompare(a.full_name, b.full_name));
  };
  let list = await load();
  const draw = () => {
    el.innerHTML = `
      <div class="page-head"><div><h1>المعلمات</h1><div class="sub">لكل معلمة صفحة خاصة فيها فتراتها وطالبات كل فترة في كل دورة</div></div>
        <div class="actions">${canEdit() ? `<button class="btn" id="add">${icon('plus')} إضافة معلمة</button>` : ''}</div></div>
      ${isAdmin() ? '<div id="combined-box"></div>' : ''}
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th>المعلمة</th><th>رقم التواصل</th><th class="num">الفترات</th><th class="num">الطالبات (كل الدورات)</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${list.length ? list.map(t => {
          const periods = t.teacher_periods || [];
          const studs = periods.reduce((a, p) => a + (p.period_students?.[0]?.count || 0), 0);
          return `<tr data-id="${t.id}" ${t.is_active ? '' : 'style="opacity:.6"'}>
            <td>${avatarHtml(t.avatar, t.full_name, 30)} <a href="#/teacher/${t.id}"><b>${esc(t.full_name)}</b></a>${t.notes ? `<br><small>${esc(t.notes)}</small>` : ''}${isAdmin() ? `<br><small dir="ltr">${esc(t.email || '')}</small> ${linked.has(t.id) ? '<span class="badge ok" title="حساب المعلمة مربوط">🔗 مربوط بحسابها</span>' : t.email ? '<span class="badge warn" title="لم تسجّل بهذا الإيميل بعد">⏳ لم تسجّل بعد</span>' : '<span class="badge grey">بدون إيميل</span>'}` : ''}</td>
            <td dir="ltr" style="text-align:end">${esc(t.phone || '—')}</td><td class="num">${periods.length}</td><td class="num">${studs}</td>
            <td>${t.is_active ? '<span class="badge ok">نشطة</span>' : '<span class="badge grey">موقوفة</span>'}</td>
            <td style="white-space:nowrap"><a class="btn sm secondary" href="#/teacher/${t.id}">صفحة المعلمة</a>
              ${canEdit() ? `<button class="btn sm ghost" data-edit title="تعديل">${icon('edit')}</button><button class="btn sm ghost" data-toggle>${t.is_active ? 'إيقاف' : 'تفعيل'}</button>` : ''}
              ${isAdmin() && !periods.length ? `<button class="btn sm danger" data-del title="حذف">${icon('trash')}</button>` : ''}</td></tr>`;
        }).join('') : `<tr><td colspan="6">${emptyState('لا توجد معلمات بعد. أضيفي المعلمة الأولى.', 'user')}</td></tr>`}</tbody>
      </table></div></div>`;
    if (isAdmin()) mountCombinedList(el.querySelector('#combined-box'));
    el.querySelector('#add')?.addEventListener('click', () => openTeacherForm(null, refresh));
    el.querySelector('tbody').addEventListener('click', async e => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return;
      const t = list.find(x => x.id === tr.dataset.id);
      try {
        if (e.target.closest('[data-edit]')) openTeacherForm(t, refresh);
        if (e.target.closest('[data-toggle]')) { await run(sb.from('teachers').update({ is_active: !t.is_active }).eq('id', t.id)); toast('تم التحديث'); refresh(); }
        if (e.target.closest('[data-del]')) {
          if (!(await confirmDialog(`حذف المعلمة «${t.full_name}»؟ (متاح فقط لمعلمة ليس لها فترات)`, { danger: true, confirmText: 'حذف' }))) return;
          await run(sb.from('teachers').delete().eq('id', t.id)); toast('تم الحذف'); refresh();
        }
      } catch (err) { toastError(err); }
    });
  };
  const refresh = async () => { list = await load(); draw(); };
  draw();
}
