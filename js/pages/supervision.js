// قسم المشرفات: قائمة المجموعات، وإنشاؤها وربطها بالدورة والمشرفات
import { sb, run, rpc, canEdit, isAdmin, isSupervisor, isStaff, seesAll, canOpen, myGroupIds, getCourses, invalidate, session } from '../db.js';
import { esc, emptyState, formModal, toast, toastError, confirmDialog, options } from '../ui.js';
import { icon } from '../icons.js';
import { avatarHtml } from '../imagepick.js';
import { announcementsHtml, loadAnnouncements } from './dashboard.js';
import { loadCourseIcons, courseIconHtml, bindCourseIcons } from '../courseicons.js';
import { activeGroupCounts } from '../withdrawn.js';
import { distributeBtn, openDistribute } from '../distribute.js';
import { fillMissing, resetMissing } from '../missing.js';
import { groupByCourse, coursesHtml, bindCourses, studentsText, groupsText, countText } from '../bycourse.js';

async function supervisorsList() {
  // قبل تنفيذ تحديث 045: من جدول الحسابات مباشرة
  const rows = await rpc('supervisors_list').catch(() => run(sb.from('profiles').select('id, email, full_name, role, is_active').eq('role', 'supervisor')));
  return rows.sort((a, b) => String(a.full_name || a.email).localeCompare(String(b.full_name || b.email), 'ar'));
}

/** نوع كل مجموعة (تحديث 032) وأيقونتها (تحديث 010) مع قائمة المجموعات */
export async function loadGroups() {
  const [list, kinds, icons] = await Promise.all([rpc('sup_my_groups'),
    run(sb.from('sup_groups').select('id, kind')).catch(() => []), run(sb.from('sup_groups').select('id, icon')).catch(() => [])]);
  const k = new Map(kinds.map(r => [r.id, r.kind])), ic = new Map(icons.map(r => [r.id, r.icon]));
  return activeGroupCounts(list.map(x => ({ ...x, kind: k.get(x.id) || 'normal', icon: ic.get(x.id) || null })));
}

/** مشرفات كل مجموعة: group_id ← [{ id, name, avatar }]. من لا ترى الحسابات يبقى لها نص الأسماء */
export async function loadMembers() {
  const map = new Map();
  const rows = await run(sb.from('sup_members').select('group_id, user_id, profiles(full_name, email, avatar)')).catch(() => []);
  for (const r of rows) if (r.profiles) { if (!map.has(r.group_id)) map.set(r.group_id, []); map.get(r.group_id).push({ id: r.user_id, name: r.profiles.full_name || r.profiles.email, avatar: r.profiles.avatar }); }
  for (const l of map.values()) l.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  return map;
}
/** المشرفات بأيقوناتهن في دورة المجموعة، أو نص الأسماء */
export const membersHtml = (g, members, icons, course) => { const l = members.get(g.id) || [];
  return l.length ? `<div class="ci-list">${l.map(u => courseIconHtml(icons, { kind: 'user', ref: u.id, course, name: u.name, avatar: u.avatar }, 26, u.name)).join('')}</div>` : `<small class="muted">${g.members ? 'المشرفات: ' + esc(g.members) : 'لم تُحدَّد مشرفة بعد'}</small>`; };

/** courseId = الدورة المحددة تلقائيًا للمجموعة الجديدة */
export async function openGroupForm(g, groups, onSaved, courseId = '') {
  invalidate('courses');
  const [courses, sups, members] = await Promise.all([getCourses(), supervisorsList(),
    g ? run(sb.from('sup_members').select('user_id').eq('group_id', g.id)) : []]);
  const mine = new Set(members.map(m => m.user_id));
  const others = groups.filter(x => (!g || x.id !== g.id) && x.kind !== 'absence');
  const isAbs = g?.kind === 'absence';
  formModal({
    title: g ? `تعديل: ${g.name}` : 'إضافة مجموعة مشرفة', wide: true,
    fields: `${g ? '' : `<label class="al-kind"><input type="checkbox" name="is_absence"> <span><b>🗂️ هذه مجموعة حصر متكررات الغياب</b><small>تجمع غيابات طالبات الدورة تلقائيًا من المعلمات ومجموعات المشرفات، ولا يُسجَّل فيها شيء.</small></span></label>`}<div class="grid-2" style="gap:.8rem">
        <div class="field"><label>اسم المجموعة *</label><input name="name" required maxlength="120" placeholder="مثال: مجموعة شهد" value="${esc(g?.name)}"></div>
        <div class="field"><label>الدورة</label><select name="course_id">${options(courses, g ? g.course_id : courseId, { empty: '— بدون دورة —' })}</select></div>
        <div class="field"><label>عدد أسابيع الدورة</label><input name="total_weeks" type="number" min="1" max="52" required value="${g?.total_weeks ?? (courses.find(c => c.id === courseId)?.weeks_count || 5)}"></div>
        <div class="field"><label>عدد لقاءات (أيام) كل أسبوع</label><input name="sessions_per_week" type="number" min="1" max="7" required value="${g?.sessions_per_week ?? 2}"></div>
      </div>
      <div class="field"><label>المشرفات المسؤولات عن المجموعة</label>
        ${sups.length ? `<div style="display:flex;flex-wrap:wrap;gap:.4rem .9rem">${sups.map(u => `<label style="font-weight:500"><input type="checkbox" data-member value="${u.id}" ${mine.has(u.id) ? 'checked' : ''}> ${esc(u.full_name || u.email)}${u.is_active ? '' : ' <small class="muted">(غير مفعّل)</small>'}</label>`).join('')}</div>`
          : '<div class="alert">لا توجد حسابات مشرفات بعد. أنشئي الحساب من Supabase ثم اجعلي صلاحيته «مشرفة» من الإعدادات ← الحساب والصلاحيات.</div>'}</div>
      ${!g && others.length ? `<div class="field" data-copyfrom><label>نسخ الإعدادات (عدد الأسابيع واللقاءات وقالب التقرير اليومي) من مجموعة سابقة (اختياري)</label><select name="copy_from">${options(others, '', { empty: '— لا —' })}</select></div>` : ''}
      <div class="field"><label>ملاحظات</label><textarea name="notes" maxlength="1000">${esc(g?.notes)}</textarea></div>`,
    onOpen: form => {
      // عدد أسابيع المجموعة الجديدة = أسابيع الدورة المختارة (تحديث 034)
      if (!g) form.course_id.addEventListener('change', () => { const c = courses.find(x => x.id === form.course_id.value); if (c?.weeks_count) form.total_weeks.value = c.weeks_count; });
      const cb = form.querySelector('[name=is_absence]'); if (!cb) return;
      cb.addEventListener('change', () => {
        const cf = form.querySelector('[data-copyfrom]'); if (cf) cf.hidden = cb.checked;
        const c = courses.find(x => x.id === form.course_id.value), name = form.querySelector('[name=name]');
        if (cb.checked && !name.value.trim()) name.value = 'حصر متكررات الغياب' + (c ? ' — ' + c.name : '');
      });
    },
    onSubmit: async (d, form) => {
      const abs = g ? isAbs : d.is_absence;
      if (abs && !d.course_id) { toast('اختاري الدورة حتى تُجمع غياباتها', 'warn'); return false; }
      const payload = { name: d.name.trim(), course_id: d.course_id || null, total_weeks: +d.total_weeks, sessions_per_week: +d.sessions_per_week, notes: d.notes.trim() || null };
      const row = g ? await run(sb.from('sup_groups').update(payload).eq('id', g.id).select().single()) : await run(sb.from('sup_groups').insert(abs ? { ...payload, kind: 'absence' } : payload).select().single());
      const want = new Set([...form.querySelectorAll('[data-member]:checked')].map(c => c.value));
      const add = [...want].filter(u => !mine.has(u)), del = [...mine].filter(u => !want.has(u) && sups.some(s => s.id === u)); // من لا تظهر في القائمة لا تُزال
      if (add.length) await run(sb.from('sup_members').insert(add.map(user_id => ({ group_id: row.id, user_id }))));
      if (del.length) await run(sb.from('sup_members').delete().eq('group_id', row.id).in('user_id', del));
      if (d.copy_from && !abs) await rpc('sup_copy_setup', { p_from: d.copy_from, p_to: row.id, p_teachers: true });
      toast(g ? 'تم حفظ المجموعة' : 'تمت إضافة المجموعة');
      onSaved && onSaved(row);
    },
  });
}

export async function render(el, { query = {} } = {}) {
  invalidate('courses');
  // المشرفة ترى مجموعاتها. ومن لها معها إدخال المجموعات ترى الكل من «كل المجموعات» (تحديث 045)
  const mine = isSupervisor() && !(query.all && (seesAll() || canEdit('groups')));
  let [courses, groups, icons, members] = await Promise.all([getCourses(), loadGroups(), loadCourseIcons(mine ? { user_id: session.user.id } : {}), mine ? new Map() : loadMembers()]);
  if (mine && isStaff()) { const my = await myGroupIds(); groups = groups.filter(g => my.has(g.id)); }
  const anns = mine ? await loadAnnouncements() : [];
  const isAbs = g => g.kind === 'absence';
  const sub = ({ items }) => { const normal = items.filter(g => !isAbs(g));
    return [normal.length ? `${groupsText(normal.length)} · ${studentsText(normal.reduce((a, g) => a + g.students_count, 0))}` : '', items.some(isAbs) ? 'حصر الغياب' : ''].filter(Boolean).join(' · ') || 'لا توجد مجموعات بعد'; };
  const avatar = g => avatarHtml(g.icon || (isAbs(g) ? '🗂️' : '🌸'), g.name, 38);
  // حصر الغياب بعد المجموعات
  const byCourse = (list, keep) => groupByCourse(courses, [...list].sort((a, b) => isAbs(a) - isAbs(b)), g => g.course_id ? [g.course_id] : [], keep);
  const myCard = g => `<a class="bc-card ${isAbs(g) ? 'abs' : ''}" href="#/sgroup/${g.id}"><div class="bc-top">${avatar(g)}<div><b>${esc(g.name)}</b><small>${isAbs(g) ? '🗂️ حصر متكررات الغياب' : studentsText(g.students_count)}</small></div></div>
    <div data-miss="${g.id}"></div>
    <div class="bc-foot"><span class="btn sm secondary">${isAbs(g) ? 'فتح الحصر' : 'فتح المتابعة'}</span></div></a>`;
  const card = g => `<div class="bc-card ${isAbs(g) ? 'abs' : ''} ${g.is_active ? '' : 'off'}" data-id="${g.id}">
    <div class="bc-top">${avatar(g)}<div><b>${esc(g.name)}</b></div>
      ${canEdit('groups') ? `<button class="btn sm ghost" data-edit title="تعديل" aria-label="تعديل ${esc(g.name)}">${icon('edit')}</button>` : ''}</div>
    ${membersHtml(g, members, icons, courses.find(c => c.id === g.course_id))}
    ${isAbs(g) || !g.is_active ? `<div>${isAbs(g) ? '<span class="badge info">🗂️ حصر الغياب</span>' : ''}${g.is_active ? '' : ' <span class="badge grey">مؤرشفة</span>'}</div>` : ''}
    <div data-miss="${g.id}"></div>
    ${isAbs(g) ? '<div class="bc-meta">يتجمّع تلقائيًا من كل الدورة</div>' : `<div class="bc-per">${icon('users')}<span>${studentsText(g.students_count)}</span><small style="margin-inline-start:auto">${countText(g.total_weeks, 'أسبوع واحد', 'أسبوعان', 'أسابيع', 'أسبوعًا')} × ${countText(g.sessions_per_week, 'لقاء واحد', 'لقاءان', 'لقاءات', 'لقاء')}</small></div>`}
    <div class="bc-foot"><a class="btn sm secondary" href="#/sgroup/${g.id}">${isAbs(g) ? 'فتح الحصر' : 'فتح المتابعة'}</a>
      ${canEdit('groups') ? `<button class="btn sm ghost" data-toggle>${g.is_active ? 'أرشفة' : 'تنشيط'}</button>` : ''}
      ${isAdmin() ? `<button class="btn sm danger" data-del title="حذف" aria-label="حذف ${esc(g.name)}">${icon('trash')}</button>` : ''}</div></div>`;
  const oldBtn = canEdit('old_reports') ? '<div class="actions"><a class="btn secondary" href="#/import-reports">📥 إدراج تقارير قديمة</a></div>' : '';
  const draw = () => {
    if (mine) {
      const list = byCourse(groups.filter(g => g.is_active));
      el.innerHTML = `<div class="page-head"><div><h1>مجموعاتي</h1><div class="sub">اختاري المجموعة لفتح المتابعة</div></div>${oldBtn}</div>
        ${announcementsHtml(anns)}
        <div id="by-course">${list.length ? coursesHtml('mygroups', list, { sub, mark: g => { const ic = g.course && icons.get('user', g.course.id, session.user.id); return ic ? `<span class="ci-course">${avatarHtml(ic, '', 28)}</span>` : ''; }, body: g => `<div class="bc-grid">${g.items.map(myCard).join('')}</div>` })
          : emptyState('لم تُضَف لأي مجموعة بعد. تواصلي مع المديرة لإضافتك.', 'flower')}</div>`;
      bindCourses(el.querySelector('#by-course'), 'mygroups'); fillMissing(el);
      return;
    }
    const list = byCourse(groups, c => canEdit('groups') && c.status !== 'finished');
    el.innerHTML = `${isAdmin() ? `<nav class="tabs no-print"><a class="tab-link" href="#/supervision" aria-current="page" style="color:var(--rose-700);border-bottom-color:var(--rose-600)">🌸 المجموعات</a><a class="tab-link" href="#/tours">🔎 الجولات</a></nav>` : ''}<div class="page-head"><div><h1>المشرفات والمتابعة</h1><div class="sub">مجموعات كل دورة ومشرفاتها، الدورة الأحدث أولًا</div></div>
        <div class="actions">${canOpen('missing') ? '<a class="btn secondary" href="#/missing">⏳ بيانات ناقصة</a>' : ''}${isAdmin() ? '<a class="btn secondary" href="#/settings?tab=courseSetup">⚙️ الإعدادات (الرموز والتقرير)</a>' : ''}</div></div>
      <div id="by-course">${list.length ? coursesHtml('groups', list, { sub,
        body: g => `${g.course ? `<div class="bc-bar"><span class="muted">مجموعات المشرفات في هذه الدورة</span>${distributeBtn(groups, g.course.id, 'btn secondary')}${canEdit('groups') ? `<button class="btn" data-add="${g.course.id}">${icon('plus')} إضافة مجموعة لهذه الدورة</button>` : ''}</div>`
          : '<div class="muted" style="margin-bottom:.8rem">اختاري لها الدورة من زر التعديل.</div>'}
          ${g.items.length ? `<div class="bc-grid">${g.items.map(card).join('')}</div>` : '<div class="bc-none">ما أضفتِ مجموعات لهذه الدورة بعد</div>'}`,
      }) : `<div class="card">${emptyState(courses.length ? 'لا توجد مجموعات بعد. أضيفيها من صفحة الدورة.' : 'أنشئي دورة أولًا، ثم أضيفي مجموعاتها.', 'flower')}</div>`}</div>
      ${!isAdmin() ? '' : `<div class="alert" style="margin-top:1rem"><b>إضافة مشرفة:</b> أنشئي حسابها من Supabase (Authentication ← Users ← Add user)، ثم من <a href="#/settings?tab=account">الإعدادات ← الحساب والصلاحيات</a> فعّلي الحساب واختاري الصلاحية «مشرفة»، ثم أضيفيها للمجموعة من زر التعديل.</div>`}`;
    const box = el.querySelector('#by-course');
    bindCourses(box, 'groups'); fillMissing(box);
    const refresh = async () => { resetMissing(); try { [groups, icons, members] = await Promise.all([loadGroups(), loadCourseIcons(), loadMembers()]); draw(); } catch (err) { toastError(err); } };
    bindCourseIcons(box, () => icons, refresh);
    box.addEventListener('click', async e => {
      const add = e.target.closest('[data-add]');
      const g = groups.find(x => x.id === e.target.closest('[data-id]')?.dataset.id);
      try {
        const ds = e.target.closest('[data-distribute]');
        if (ds) return await openDistribute(courses.find(c => c.id === ds.dataset.distribute), groups, members, refresh);
        if (add) return await openGroupForm(null, groups, refresh, add.dataset.add);
        if (!g) return;
        if (e.target.closest('[data-edit]')) await openGroupForm(await run(sb.from('sup_groups').select('*').eq('id', g.id).single()), groups, refresh);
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
