// قسم المشرفات: قائمة المجموعات، وإنشاؤها وربطها بالدورة والمشرفات
import { sb, run, rpc, canEdit, isAdmin, isSupervisor, getCourses } from '../db.js';
import { esc, emptyState, formModal, toast, toastError, confirmDialog, options } from '../ui.js';
import { icon } from '../icons.js';
import { avatarHtml } from '../imagepick.js';
import { announcementsHtml, loadAnnouncements } from './dashboard.js';

async function supervisorsList() {
  const rows = await run(sb.from('profiles').select('id, email, full_name, role, is_active').eq('role', 'supervisor'));
  return rows.sort((a, b) => String(a.full_name || a.email).localeCompare(String(b.full_name || b.email), 'ar'));
}

export async function openGroupForm(g, groups, onSaved) {
  const [courses, sups, members] = await Promise.all([getCourses(), supervisorsList(),
    g ? run(sb.from('sup_members').select('user_id').eq('group_id', g.id)) : []]);
  const mine = new Set(members.map(m => m.user_id));
  const others = groups.filter(x => !g || x.id !== g.id);
  formModal({
    title: g ? `تعديل: ${g.name}` : 'إضافة مجموعة مشرفة', wide: true,
    fields: `<div class="grid-2" style="gap:.8rem">
        <div class="field"><label>اسم المجموعة *</label><input name="name" required maxlength="120" placeholder="مثال: مجموعة شهد" value="${esc(g?.name)}"></div>
        <div class="field"><label>الدورة</label><select name="course_id">${options(courses, g?.course_id, { empty: '— بدون دورة —' })}</select></div>
        <div class="field"><label>عدد أسابيع الدورة</label><input name="total_weeks" type="number" min="1" max="52" required value="${g?.total_weeks ?? 5}"></div>
        <div class="field"><label>عدد لقاءات (أيام) كل أسبوع</label><input name="sessions_per_week" type="number" min="1" max="7" required value="${g?.sessions_per_week ?? 2}"></div>
      </div>
      <div class="field"><label>المشرفات المسؤولات عن المجموعة</label>
        ${sups.length ? `<div style="display:flex;flex-wrap:wrap;gap:.4rem .9rem">${sups.map(u => `<label style="font-weight:500"><input type="checkbox" data-member value="${u.id}" ${mine.has(u.id) ? 'checked' : ''}> ${esc(u.full_name || u.email)}${u.is_active ? '' : ' <small class="muted">(غير مفعّل)</small>'}</label>`).join('')}</div>`
          : '<div class="alert">لا توجد حسابات مشرفات بعد. أنشئي الحساب من Supabase ثم اجعلي صلاحيته «مشرفة» من الإعدادات ← الحساب والصلاحيات.</div>'}</div>
      ${!g && others.length ? `<div class="field"><label>نسخ الإعدادات (عدد الأسابيع واللقاءات وقالب التقرير اليومي) من مجموعة سابقة (اختياري)</label><select name="copy_from">${options(others, '', { empty: '— لا —' })}</select></div>` : ''}
      <div class="field"><label>ملاحظات</label><textarea name="notes" maxlength="1000">${esc(g?.notes)}</textarea></div>`,
    onSubmit: async (d, form) => {
      const payload = { name: d.name.trim(), course_id: d.course_id || null, total_weeks: +d.total_weeks, sessions_per_week: +d.sessions_per_week, notes: d.notes.trim() || null };
      const row = g ? await run(sb.from('sup_groups').update(payload).eq('id', g.id).select().single()) : await run(sb.from('sup_groups').insert(payload).select().single());
      const want = new Set([...form.querySelectorAll('[data-member]:checked')].map(c => c.value));
      const add = [...want].filter(u => !mine.has(u)), del = [...mine].filter(u => !want.has(u));
      if (add.length) await run(sb.from('sup_members').insert(add.map(user_id => ({ group_id: row.id, user_id }))));
      if (del.length) await run(sb.from('sup_members').delete().eq('group_id', row.id).in('user_id', del));
      if (d.copy_from) await rpc('sup_copy_setup', { p_from: d.copy_from, p_to: row.id, p_teachers: true });
      toast(g ? 'تم حفظ المجموعة' : 'تمت إضافة المجموعة');
      onSaved && onSaved(row);
    },
  });
}

export async function render(el) {
  let groups = await rpc('sup_my_groups');
  let icons = new Map();
  try { icons = new Map((await run(sb.from('sup_groups').select('id, icon'))).map(r => [r.id, r.icon])); } catch { /* قبل تحديث 010 */ }
  const anns = isSupervisor() ? await loadAnnouncements() : [];
  const draw = () => {
    if (isSupervisor()) {
      el.innerHTML = `<div class="page-head"><div><h1>مجموعاتي</h1><div class="sub">اختاري المجموعة لفتح المتابعة</div></div></div>
        ${announcementsHtml(anns)}
        ${groups.length ? `<div class="sg-home">${groups.filter(g => g.is_active).map(g => `<a class="sg-card" href="#/sgroup/${g.id}">
          <span class="sg-card-icon">${icons.get(g.id) ? avatarHtml(icons.get(g.id), g.name, 44) : icon('flower')}</span><b>${esc(g.name)}</b><small>${esc(g.course_name || '')}${g.course_name ? ' · ' : ''}${g.students_count} طالبة</small></a>`).join('')}</div>`
          : emptyState('لم تُضَف لأي مجموعة بعد. تواصلي مع المديرة لإضافتك.', 'flower')}`;
      return;
    }
    el.innerHTML = `<div class="page-head"><div><h1>المشرفات والمتابعة</h1><div class="sub">لكل مشرفة مجموعة فيها طالباتها ومتابعتهن اليومية بالرموز والتقارير. المشرفة ترى مجموعاتها وطالباتها، وصفحات المعلمات للاطلاع فقط. المشرفة العامة لها كل الصلاحيات.</div></div>
        <div class="actions">${isAdmin() ? '<a class="btn secondary" href="#/settings?tab=symbols">⚙️ الإعدادات (الرموز والتقرير)</a>' : ''}${canEdit() ? `<button class="btn" id="add">${icon('plus')} إضافة مجموعة</button>` : ''}</div></div>
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th>المجموعة</th><th>الدورة</th><th>المشرفات</th><th class="num">الطالبات</th><th class="num">الأسابيع × اللقاءات</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${groups.length ? groups.map(g => `<tr data-id="${g.id}" ${g.is_active ? '' : 'style="opacity:.6"'}>
          <td>${avatarHtml(icons.get(g.id) || '🌸', g.name, 28)} <a href="#/sgroup/${g.id}"><b>${esc(g.name)}</b></a></td><td>${esc(g.course_name || '—')}</td><td>${esc(g.members || '—')}</td>
          <td class="num">${g.students_count}</td><td class="num">${g.total_weeks} × ${g.sessions_per_week}</td>
          <td>${g.is_active ? '<span class="badge ok">نشطة</span>' : '<span class="badge grey">مؤرشفة</span>'}</td>
          <td style="white-space:nowrap"><a class="btn sm secondary" href="#/sgroup/${g.id}">فتح المتابعة</a>
            ${canEdit() ? `<button class="btn sm ghost" data-edit title="تعديل">${icon('edit')}</button><button class="btn sm ghost" data-toggle>${g.is_active ? 'أرشفة' : 'تنشيط'}</button>` : ''}
            ${isAdmin() ? `<button class="btn sm danger" data-del title="حذف">${icon('trash')}</button>` : ''}</td></tr>`).join('')
          : `<tr><td colspan="7">${emptyState('لا توجد مجموعات بعد. أضيفي مجموعة لكل مشرفة.', 'flower')}</td></tr>`}</tbody></table></div></div>
      <div class="alert" style="margin-top:1rem"><b>إضافة مشرفة:</b> أنشئي حسابها من Supabase (Authentication ← Users ← Add user)، ثم من <a href="#/settings?tab=account">الإعدادات ← الحساب والصلاحيات</a> فعّلي الحساب واختاري الصلاحية «مشرفة»، ثم أضيفيها للمجموعة من زر التعديل.</div>`;
    const refresh = async () => { groups = await rpc('sup_my_groups'); draw(); };
    el.querySelector('#add')?.addEventListener('click', () => openGroupForm(null, groups, refresh));
    el.querySelector('tbody').addEventListener('click', async e => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return;
      const g = groups.find(x => x.id === tr.dataset.id);
      try {
        if (e.target.closest('[data-edit]')) openGroupForm(await run(sb.from('sup_groups').select('*').eq('id', g.id).single()), groups, refresh);
        if (e.target.closest('[data-toggle]')) { await run(sb.from('sup_groups').update({ is_active: !g.is_active }).eq('id', g.id)); toast('تم التحديث'); refresh(); }
        if (e.target.closest('[data-del]')) {
          if (!(await confirmDialog(`حذف «${g.name}» مع كل طالباتها ومتابعتها نهائيًا؟ لا يؤثر ذلك على سجل الطالبات الموحد. يمكنك بدلًا من الحذف «أرشفة» المجموعة.`, { danger: true, confirmText: 'حذف نهائي', requireText: 'حذف' }))) return;
          await run(sb.from('sup_groups').delete().eq('id', g.id)); toast('تم الحذف'); refresh();
        }
      } catch (err) { toastError(err); }
    });
  };
  draw();
}
