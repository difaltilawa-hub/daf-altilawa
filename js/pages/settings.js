import { sb, run, getTags, getLevels, getNoteTypes, getReqTypes, getSettings, getCourses, getFieldOptions, invalidate, isAdmin, rolesOf, session } from '../db.js';
import { esc, options, mapOptions, emptyState, formModal, modal, toast, toastError, confirmDialog, fmtDate } from '../ui.js';
import { icon, TAG_ICONS } from '../icons.js';
import { simpleList, levelsList } from './simple-list.js';
import { studentViewPane } from './student-view.js';
import { guidesPane } from './guides-setup.js';
import { countersPane } from './counters-setup.js';
import { sideButtonsPane } from '../sidebuttons.js';
import { avatarHtml } from '../imagepick.js';
import { positionOf, editName, editAvatar } from '../staff.js';
import { VALUE_TYPES, REQ_KINDS, ROLE_SHORT, SECTIONS, TAG_COLORS } from '../constants.js';

// خمسة أزرار، وأقسام كل زر جنب بعض فوق المحتوى (تحديث 119). 'viewer' = للعرض فقط ولا يظهر للإدارة
const GROUPS = [
  { ic: '🎨', title: 'شكل الموقع', items: [['look', 'طابع الموقع'], ['fonts', 'خطوط الموقع'], ['home', 'الصفحة الرئيسية والشعار'], ['buttons', 'أزرار القائمة'], ['counters', 'العداد']] },
  { ic: '🌸', title: 'صفحة الطالبة', items: [['studentView', 'ما تراه الطالبة'], ['guides', 'الشروحات'], ['reactions', 'الرسائل والتفاعلات']] },
  { ic: '🗂️', title: 'الدورات والمعلمات', items: [['courseSetup', 'دورات جديدة'], ['training', 'تجربة المعلمات'], ['course', 'إعدادات الدورة', 'viewer'], ['levels', 'المستويات', 'viewer']] },
  { ic: '📋', title: 'القوائم', items: [['reqs', 'الاستحقاقات'], ['notes', 'أنواع الملاحظات'], ['tags', 'الخانات والعلامات']] },
  { ic: '👥', title: 'الحساب والصلاحيات', items: [['account', 'الحساب والصلاحيات']] },
];
const ADMIN_KEYS = ['look', 'home', 'courseSetup', 'fonts', 'training'];
const SETUP_KEYS = { course: 'course', levels: 'teacherFields', symbols: 'symbols', challenge: 'challenge', report: 'report', teacherFields: 'teacherFields' }; // قوائم داخل «دورات جديدة» (تحديث 034)
const ADMIN_ONLY = ['reactions', 'studentView', 'guides', 'counters'];
export async function render(el, { query }) {
  const admin = isAdmin();
  if (admin && SETUP_KEYS[query.tab]) query = { ...query, open: SETUP_KEYS[query.tab], tab: 'courseSetup' };
  const groups = GROUPS.map(g => ({ ...g, items: g.items.filter(i => admin ? i[2] !== 'viewer' : (!ADMIN_KEYS.includes(i[0]) && !ADMIN_ONLY.includes(i[0]))) })).filter(g => g.items.length);
  const all = groups.flatMap(g => g.items.map(i => i[0])), groupOf = k => groups.find(g => g.items.some(i => i[0] === k));
  let tab = all.includes(query.tab) ? query.tab : all[0];
  el.innerHTML = `<div class="page-head"><div><h1>الإعدادات</h1><div class="sub">${admin ? 'اختاري الزر، وأقسامه تطلع لك فوق جنب بعض.' : 'عرض فقط، والتعديل متاح للمديرة'}</div></div>${admin ? '<div class="actions"><a class="btn secondary" href="#/import-reports">📥 التقارير القديمة</a></div>' : ''}</div>
    <div class="set-layout"><nav class="set-menu card" aria-label="الإعدادات"></nav><div class="set-body"><nav class="tabs set-strip" aria-label="أقسام الإعدادات"></nav><div id="pane"></div></div></div>`;
  const menu = () => {
    const g = groupOf(tab), strip = el.querySelector('.set-strip');
    el.querySelector('.set-menu').innerHTML = groups.map(x => `<button type="button" data-tab="${x.items[0][0]}" class="${x === g ? 'active' : ''}"${x === g ? ' aria-current="true"' : ''}><span class="set-ic" aria-hidden="true">${x.ic}</span><span><b>${x.title}</b>${x.items.length > 1 ? `<small>${x.items.map(i => i[1]).join('، ')}</small>` : ''}</span></button>`).join('');
    strip.hidden = g.items.length < 2;
    strip.innerHTML = g.items.map(([k, l]) => `<button type="button" class="tab-link${k === tab ? ' active' : ''}" data-tab="${k}"${k === tab ? ' aria-current="true"' : ''}>${l}</button>`).join('');
  };
  el.querySelector('.set-layout').addEventListener('click', e => {
    const b = e.target.closest('.set-menu [data-tab], .set-strip [data-tab]'); if (!b) return; tab = b.dataset.tab; query = {};
    menu(); history.replaceState(null, '', '#/settings?tab=' + tab); draw();
  });
  menu();
  const pane = () => el.querySelector('#pane');
  const draw = async () => { pane().innerHTML = '<div class="loader"></div>'; try { if (ADMIN_KEYS.includes(tab)) { const m = await import('./admin-setup.js'); await m.adminPane(pane(), tab, query); } else await ({ tags, levels, notes, reqs, course, account, reactions, studentView: studentViewPane, guides: guidesPane, counters: countersPane, buttons: sideButtonsPane })[tab](pane()); } catch (e) { pane().innerHTML = `<div class="alert err">${esc(e.message)}</div>`; } };

  // ------------------------------------------------ إيموجيات تفاعل الطالبات مع الرسائل (تحديث 026)
  async function reactions(p0) {
    invalidate('settings');
    const p = document.createElement('div'); p0.innerHTML = ''; p0.appendChild(p);
    let list = (await getSettings()).message_reactions || ['❤️', '👍', '🤲', '🌸'];
    const save = async () => { await run(sb.from('app_settings').upsert({ key: 'message_reactions', value: list, description: 'إيموجيات تفاعل الطالبات مع الرسائل' }, { onConflict: 'key' })); invalidate('settings'); toast('تم الحفظ'); };
    const draw = () => {
      p.innerHTML = `<div class="card"><h2>💬 إيموجيات تفاعل الطالبات</h2>
        <p class="muted">هذه الإيموجيات تظهر تحت كل رسالة عند الطالبة، تختار واحدًا منها. وعدد التفاعلات يظهر لك وللمرسِلة ولكل الطالبات اللي وصلتهن الرسالة.</p>
        <div class="react-edit">${list.map((e, i) => `<span class="react-chip">${esc(e)} <button class="btn sm ghost" data-rm="${i}" title="حذف">✕</button>${i ? `<button class="btn sm ghost" data-up="${i}" title="تقديم">→</button>` : ''}</span>`).join('') || '<span class="muted">لا توجد إيموجيات</span>'}</div>
        <form id="re-add" class="filters" style="margin-top:1rem;align-items:flex-end"><div><label>إيموجي جديد</label><input id="re-in" maxlength="8" style="width:110px;font-size:1.3rem;text-align:center" placeholder="🤍"></div><button class="btn">إضافة</button></form>
        <div class="help">حتى 8 إيموجيات. التفاعلات السابقة بإيموجي محذوف تبقى محسوبة.</div>
        <hr style="margin:1.2rem 0;border:0;border-top:1px solid var(--grey-pink-light)">
        <h2>🎓 دخول الطالبات</h2>
        <p class="muted">تدخل الطالبة من زر «🎓 دخول الطالبات» أعلى الصفحة العامة برقمها ورمز الدخول (4 أرقام)، أو آخر 4 أرقام من جوالها المسجّل. رمز كل طالبة يظهر في ملفها، وتقدرين تصدّرين كل الرموز من صفحة «الطالبات» ← «🔑 رموز الدخول».</p></div>`;
    };
    draw();
    p.addEventListener('click', async e => { const b = e.target.closest('[data-rm],[data-up]'); if (!b) return;
      if (b.dataset.rm) list.splice(+b.dataset.rm, 1); else { const i = +b.dataset.up; [list[i - 1], list[i]] = [list[i], list[i - 1]]; }
      try { await save(); } catch (err) { toastError(err); } draw(); });
    p.addEventListener('submit', async e => { if (e.target.id !== 're-add') return; e.preventDefault();
      const v = p.querySelector('#re-in').value.trim(); if (!v) return;
      if (list.includes(v)) return toast('موجود من قبل', 'info'); if (list.length >= 8) return toast('الحد 8 إيموجيات', 'warn');
      list.push(v); try { await save(); } catch (err) { toastError(err); } draw(); });
  }

  // ------------------------------------------------ العلامات
  async function tags(p) {
    invalidate('tags');
    const [list, courses] = await Promise.all([getTags(), getCourses()]);
    const counts = await run(sb.from('enrollment_tags').select('tag_id, value_bool, value_text'));
    const cnt = id => counts.filter(c => c.tag_id === id && (c.value_bool || c.value_text)).length;
    p.innerHTML = `<div class="card"><div class="card-head"><h2>العلامات المخصصة</h2>${admin ? `<button class="btn" id="add">${icon('plus')} علامة جديدة</button>` : ''}</div>
      <div class="alert">كل علامة مستقلة لكل طالبة في كل دورة. تفعيل علامة لطالبة في دورة لا يؤثر على دوراتها الأخرى، ويُحفظ سجل التغييرات.</div>
      <div class="table-wrap"><table><thead><tr><th>العلامة</th><th>التصنيف</th><th>النوع</th><th>الظهور في الدورات</th><th>قائمة الطالبات</th><th>الملف الشخصي</th><th class="num">مفعّلة لـ</th><th>الحالة</th>${admin ? '<th></th>' : ''}</tr></thead><tbody>
      ${list.length ? list.map(t => `<tr data-id="${t.id}" ${t.is_hidden ? 'style="opacity:.55"' : ''}>
        <td><span class="tag-chip" style="background:${esc(t.color)}">${icon(t.icon)} ${esc(t.name)}</span></td><td>${esc(t.category || '—')}</td>
        <td>${esc(VALUE_TYPES[t.value_type])}${t.value_type === 'status' ? `<br><small>${t.status_options.map(esc).join('، ')}</small>` : ''}</td>
        <td>${t.scope === 'all' ? 'جميع الدورات' : (t.tag_courses || []).map(tc => esc(courses.find(c => c.id === tc.course_id)?.name || '')).join('، ') || '—'}</td>
        <td>${t.show_in_list ? '✓' : '—'}</td><td>${t.show_in_profile ? '✓' : '—'}</td><td class="num"><a href="#/reports?type=tags">${cnt(t.id)}</a></td>
        <td>${t.is_hidden ? '<span class="badge grey">مخفية</span>' : '<span class="badge ok">ظاهرة</span>'}</td>
        ${admin ? `<td style="white-space:nowrap"><button class="btn sm ghost" data-edit>${icon('edit')}</button><button class="btn sm ghost" data-hide>${t.is_hidden ? 'إظهار' : 'إخفاء'}</button>${cnt(t.id) ? '' : `<button class="btn sm danger" data-del>${icon('trash')}</button>`}</td>` : ''}</tr>`).join('')
        : `<tr><td colspan="9">${emptyState('لا توجد علامات')}</td></tr>`}</tbody></table></div></div>`;
    p.querySelector('#add')?.addEventListener('click', () => tagForm(null, courses));
    p.querySelector('tbody').addEventListener('click', async e => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return; const t = list.find(x => x.id === tr.dataset.id);
      try {
        if (e.target.closest('[data-edit]')) tagForm(t, courses);
        if (e.target.closest('[data-hide]')) { await run(sb.from('tags').update({ is_hidden: !t.is_hidden }).eq('id', t.id)); toast(t.is_hidden ? 'تم إظهار العلامة' : 'تم إخفاء العلامة (تبقى بياناتها محفوظة)'); draw(); }
        if (e.target.closest('[data-del]')) { if (await confirmDialog(`حذف العلامة «${t.name}»؟ (غير مستخدمة لأي طالبة)`, { danger: true, confirmText: 'حذف' })) { await run(sb.from('tags').delete().eq('id', t.id)); toast('تم الحذف'); draw(); } }
      } catch (err) { toastError(err); }
    });
  }
  function tagForm(t, courses) {
    const v = t || { icon: 'star', color: TAG_COLORS[0], value_type: 'check', scope: 'all', show_in_list: true, show_in_profile: true, status_options: [] };
    formModal({
      title: t ? `تعديل العلامة: ${t.name}` : 'علامة جديدة', wide: true,
      fields: `<div class="form-grid">
        <div class="field"><label>اسم العلامة *</label><input name="name" required maxlength="60" value="${esc(v.name)}"></div>
        <div class="field"><label>نوع العلامة (تصنيف)</label><input name="category" maxlength="60" value="${esc(v.category)}" placeholder="مثال: مالي، اختبارات، شهادات"></div>
        <div class="field"><label>طبيعة العلامة *</label><select name="value_type">${mapOptions(VALUE_TYPES, v.value_type)}</select></div>
        <div class="field" data-opts><label>خيارات الحالة (خيار في كل سطر)</label><textarea name="status_options" rows="3">${esc((v.status_options || []).join('\n'))}</textarea></div>
      </div>
      <div class="field"><label>شكل الأيقونة</label><input type="hidden" name="icon" value="${esc(v.icon)}"><div style="display:flex;flex-wrap:wrap;gap:.35rem" id="icons">${TAG_ICONS.map(i => `<button type="button" class="icon-swatch ${i === v.icon ? 'sel' : ''}" data-icon="${i}" title="${i}">${icon(i)}</button>`).join('')}</div></div>
      <div class="field"><label>لون الأيقونة</label><div style="display:flex;gap:.4rem;align-items:center;flex-wrap:wrap">${TAG_COLORS.map(c => `<button type="button" class="icon-swatch" data-color="${c}" style="background:${c}"></button>`).join('')}<input type="color" name="color" value="${esc(v.color)}" style="width:60px"></div></div>
      <div class="form-grid">
        <div class="field"><label>الظهور في الدورات</label><select name="scope"><option value="all" ${v.scope === 'all' ? 'selected' : ''}>جميع الدورات</option><option value="selected" ${v.scope === 'selected' ? 'selected' : ''}>دورات محددة</option></select></div>
        <div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" name="show_in_list" ${v.show_in_list ? 'checked' : ''}> تظهر في قائمة الطالبات بصفحة الدورة</label><label class="check"><input type="checkbox" name="show_in_profile" ${v.show_in_profile ? 'checked' : ''}> تظهر في الملف الشخصي</label></div>
      </div>
      <div class="field" data-courses><label>الدورات المحددة</label><div style="display:flex;flex-wrap:wrap;gap:.8rem">${courses.map(c => `<label class="check"><input type="checkbox" data-course="${c.id}" ${(v.tag_courses || []).some(tc => tc.course_id === c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('') || '<span class="muted">لا توجد دورات</span>'}</div></div>
      <div class="field"><label>معاينة</label><span id="pv" class="tag-chip"></span></div>`,
      onOpen: form => {
        const upd = () => {
          form.querySelector('[data-opts]').classList.toggle('hidden', form.value_type.value !== 'status');
          form.querySelector('[data-courses]').classList.toggle('hidden', form.scope.value !== 'selected');
          const pv = form.querySelector('#pv'); pv.style.background = form.color.value; pv.innerHTML = icon(form.icon.value) + ' ' + esc(form.name.value || 'اسم العلامة');
        };
        form.addEventListener('input', upd); form.addEventListener('change', upd);
        form.querySelector('#icons').addEventListener('click', e => { const b = e.target.closest('[data-icon]'); if (!b) return; form.icon.value = b.dataset.icon; form.querySelectorAll('[data-icon]').forEach(x => x.classList.toggle('sel', x === b)); upd(); });
        form.addEventListener('click', e => { const b = e.target.closest('[data-color]'); if (b) { form.color.value = b.dataset.color; upd(); } });
        upd();
      },
      onSubmit: async (d, form) => {
        const opts = d.status_options.split('\n').map(s => s.trim()).filter(Boolean);
        if (d.value_type === 'status' && opts.length < 2) throw new Error('أضيفي خيارين على الأقل لعلامة الحالة');
        const sel = [...form.querySelectorAll('[data-course]:checked')].map(x => x.dataset.course);
        if (d.scope === 'selected' && !sel.length) throw new Error('اختاري دورة واحدة على الأقل');
        const payload = { name: d.name.trim(), category: d.category.trim() || null, value_type: d.value_type, status_options: d.value_type === 'status' ? opts : [],
          icon: d.icon, color: d.color, scope: d.scope, show_in_list: d.show_in_list, show_in_profile: d.show_in_profile };
        const row = t ? await run(sb.from('tags').update(payload).eq('id', t.id).select().single()) : await run(sb.from('tags').insert({ ...payload, sort_order: 100 }).select().single());
        await run(sb.from('tag_courses').delete().eq('tag_id', row.id));
        if (d.scope === 'selected') await run(sb.from('tag_courses').insert(sel.map(c => ({ tag_id: row.id, course_id: c }))));
        invalidate('tags'); toast('تم حفظ العلامة'); draw();
      },
    });
  }

  // ------------------------------------------------ قوائم بسيطة (مستويات، ملاحظات، استحقاقات)
  const simple = (p, o) => simpleList(p, { admin, draw, ...o });
  const levels = p => levelsList(p, { admin, draw });
  const notes = p => simple(p, { table: 'note_types', title: 'أنواع الملاحظات', cacheKey: 'note_types', load: getNoteTypes });
  const reqs = p => simple(p, { table: 'requirement_types', title: 'أنواع الاستحقاقات الأسبوعية', cacheKey: 'req_types', load: getReqTypes,
    help: 'تُستخدم هذه الأنواع عند إنشاء دورة جديدة لتوليد استحقاقات كل أسبوع (الافتراضي: لقاءا تلاوة وبطاقتا إنجاز = 20 استحقاقًا في 5 أسابيع). تعديلها لا يغيّر الدورات السابقة؛ ويمكن توليد الناقص لدورة من صفحتها.',
    extra: { label: 'النوع', show: x => REQ_KINDS[x.kind], input: x => `<select name="kind">${mapOptions(REQ_KINDS, x?.kind || 'meeting')}</select>`, read: d => ({ kind: d.kind }) } });

  async function course(p) {
    invalidate('settings');
    const s = await getSettings(); const rt = (await getReqTypes()).filter(r => r.is_active);
    p.innerHTML = `<div class="card"><h2>إعدادات الدورة الافتراضية</h2>
      <form id="cf" style="max-width:420px"><div class="field"><label>عدد أسابيع الدورة</label><input type="number" name="weeks" min="1" max="52" value="${esc(s.weeks_count ?? 5)}" ${admin ? '' : 'disabled'}>
      <div class="help">مع ${rt.length} استحقاقات أسبوعية مفعّلة = ${(s.weeks_count ?? 5) * rt.length} استحقاقًا لكل طالبة. يُطبق على الدورات الجديدة، ويمكن تعديل عدد أسابيع كل دورة من صفحتها.</div></div>
      ${admin ? '<button class="btn">حفظ</button>' : ''}</form>
      <p class="muted">لتعديل لقاءات التلاوة وبطاقات الإنجاز استخدمي تبويب «أنواع الاستحقاقات».</p></div>`;
    p.querySelector('#cf').addEventListener('submit', async e => {
      e.preventDefault(); const w = parseInt(e.target.weeks.value, 10);
      if (!(w >= 1 && w <= 52)) return toast('أدخلي رقمًا بين 1 و52', 'warn');
      try { await run(sb.from('app_settings').upsert({ key: 'weeks_count', value: w, description: 'عدد أسابيع الدورة الافتراضي' })); invalidate('settings'); toast('تم الحفظ'); draw(); } catch (err) { toastError(err); }
    });
  }

  // ------------------------------------------------ خانات صفحة المعلمة
  async function account(p) {
    const me = session.profile;
    const users = admin ? await run(sb.from('profiles').select('*').order('created_at')) : [];
    const tlist = admin ? await run(sb.from('teachers').select('id, full_name').order('full_name')).catch(() => []) : [];
    p.innerHTML = `<div class="grid-2"><div class="card"><h2>حسابي</h2><div class="acc-avatar">${avatarHtml(me.avatar, me.full_name, 72)}<button type="button" class="btn sm secondary" id="my-pic">🖼️ تغيير صورتي</button></div>
      <dl class="kv"><dt>الاسم</dt><dd>${esc(me.full_name || '—')} <button type="button" class="btn ghost sm" id="my-name">${icon('edit')} ${me.full_name ? 'تغيير اسمي' : 'اكتبي اسمك'}</button></dd><dt>المنصب</dt><dd>${esc(positionOf(me))}</dd></dl>
      <a class="btn secondary sm" href="#/account">جوالي وإيميل الدخول</a>
      <form id="pw" style="margin-top:1rem"><div class="field"><label>كلمة مرور جديدة</label><input type="password" name="pw" minlength="8" required dir="ltr" autocomplete="new-password"></div>
      <div class="field"><label>تأكيد كلمة المرور</label><input type="password" name="pw2" minlength="8" required dir="ltr" autocomplete="new-password"></div><button class="btn">تغيير كلمة المرور</button></form></div>
      <div class="card"><h2>الصلاحيات</h2><dl class="kv ur-help">${Object.keys(ROLE_INFO).map(k => `<dt>${roleName(k)}</dt><dd>${ROLE_INFO[k][1]}</dd>`).join('')}</dl></div></div>
      ${admin ? `<div class="card"><h2>المستخدمات</h2><div class="alert">تقدرين تعطين الشخص الواحد أكثر من صلاحية من زر «تعديل الصلاحيات». المستخدمة الجديدة تُنشئ حسابها من صفحة الدخول، ثم تحددين صلاحيتها وتفعّلينها هنا.</div>
        ${users[0]?.roles ? '' : '<div class="alert warn">أكثر من صلاحية للشخص الواحد تحتاج تنفيذ ملف التحديث <b>045_multi_roles.sql</b> في Supabase.</div>'}
        <div class="table-wrap"><table class="ur-table"><thead><tr><th>المستخدمة</th><th>الصلاحيات</th><th>الحساب</th><th></th></tr></thead><tbody id="users">
        ${users.map(u => { const self = u.id === me.id, ed = u.roles?.includes('editor'), te = rolesOf(u).includes('teacher');
          return `<tr data-id="${u.id}"><td class="ur-who"><b>${esc(u.full_name || u.email)}</b>${u.full_name ? `<small dir="ltr">${esc(u.email)}</small>` : ''}<small>منذ ${fmtDate(u.created_at)}</small></td>
          <td><div class="ur-roles">${rolesOf(u).map(r => `<span class="badge ${ROLE_CLS[r]}">${roleName(r)}</span>`).join('')}</div>
            ${ed ? `<small class="ur-sec">تُدخل: ${u.entry_sections ? SECTIONS.filter(x => u.entry_sections.includes(x[0])).map(x => x[2]).join('، ') : 'كل الأقسام'}</small>` : ''}
            ${te ? `<small class="ur-sec">${u.teacher_id ? `صفحتها: ${esc(tlist.find(t => t.id === u.teacher_id)?.full_name || '—')}` : '⚠️ لم تُربط بسجل معلمة بعد'}</small>` : ''}</td>
          <td>${self ? '<span class="muted">حسابك</span>' : `<label class="check"><input type="checkbox" data-active ${u.is_active ? 'checked' : ''}> مفعّل</label>`}</td>
          <td>${self ? '' : `<button class="btn sm secondary" data-perms ${u.roles ? '' : 'disabled'}>${icon('edit')} تعديل الصلاحيات</button>`}</td></tr>`; }).join('')}</tbody></table></div></div>` : ''}`;
    p.querySelector('#my-name').onclick = () => editName(draw); p.querySelector('#my-pic').onclick = () => editAvatar(draw);
    p.querySelector('#pw').addEventListener('submit', async e => {
      e.preventDefault(); const f = e.target; if (!f.reportValidity()) return;
      if (f.pw.value !== f.pw2.value) return toast('كلمتا المرور غير متطابقتين', 'warn');
      const { error } = await sb.auth.updateUser({ password: f.pw.value });
      if (error) toastError(error); else { toast('تم تغيير كلمة المرور'); f.reset(); }
    });
    p.querySelector('#users')?.addEventListener('change', async e => {
      if (!e.target.matches('[data-active]')) return;
      try { await run(sb.from('profiles').update({ is_active: e.target.checked }).eq('id', e.target.closest('tr').dataset.id)); toast(e.target.checked ? 'تم تفعيل الحساب' : 'تم إيقاف الحساب'); } catch (err) { toastError(err); draw(); }
    });
    p.querySelector('#users')?.addEventListener('click', e => { const b = e.target.closest('[data-perms]'); if (b) openPerms(users.find(u => u.id === b.closest('tr').dataset.id), tlist, draw); });
  }
  draw();
}

// ------------------------------------------------ نافذة «تعديل الصلاحيات» (تحديث 045)
const ROLE_CLS = { admin: 'warn', general_supervisor: 'warn', supervisor: '', teacher: 'ok', editor: 'info', viewer: 'grey' };
const ROLE_INFO = {
  supervisor: ['🌸', 'تتابع مجموعاتها، وتطّلع على صفحات المعلمات'],
  teacher: ['🌷', 'صفحتها وتقييم طالباتها'],
  editor: ['✏️', 'تضيف وتعدّل في الأقسام اللي تحددينها لها'],
  viewer: ['👁️', 'تشوف كل البيانات والتقارير بدون تعديل'],
};
const roleName = r => `${ROLE_INFO[r]?.[0] || '👑'} ${ROLE_SHORT[r]}`;

function openPerms(u, teachers, onSaved) {
  const name = u.full_name || u.email, has = r => u.roles.includes(r), full = has('admin') || has('general_supervisor');
  const opt = (type, attrs, on, t, s, more = '') => `<div class="pr-opt"><label><input type="${type}" ${attrs} ${on ? 'checked' : ''}><span><b>${t}</b><small>${s}</small></span></label>${more}</div>`;
  const secs = `<div class="pr-more" data-for="editor"><div class="pr-head"><b>اختاري البيانات اللي تقدر تدخلها</b><span class="actions"><button type="button" class="btn sm ghost" data-all="1">اختيار الكل</button><button type="button" class="btn sm ghost" data-all="">إلغاء الكل</button></span></div>
    <div class="pr-grid">${SECTIONS.map(([k, ic, t, s]) => opt('checkbox', `data-sec="${k}"`, has('editor') && (!u.entry_sections || u.entry_sections.includes(k)), `${ic} ${t}`, s)).join('')}</div></div>`;
  const link = `<div class="pr-more" data-for="teacher"><label>سجل المعلمة المربوط بحسابها</label><select id="pr-teacher"><option value="">— اختاري سجل المعلمة —</option>${teachers.map(t => `<option value="${t.id}" ${u.teacher_id === t.id ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('')}</select></div>`;
  const m = modal({
    title: `صلاحيات: ${name}`, wide: true,
    body: `<div class="pr"><h4>نوع الحساب</h4><div class="pr-grid">
        ${opt('radio', 'name="pr-kind" value="full"', full, '👑 كل الصلاحيات', 'مديرة أو مشرفة عامة', `<div class="pr-more" data-kind="full"><select id="pr-full" aria-label="مديرة أو مشرفة عامة"><option value="general_supervisor">مشرفة عامة</option><option value="admin" ${has('admin') ? 'selected' : ''}>مديرة</option></select></div>`)}
        ${opt('radio', 'name="pr-kind" value="some"', !full, '🎀 صلاحيات محددة', 'أختار لها واحدة أو أكثر')}</div>
      <div id="pr-some"><h4>صلاحياتها <small class="muted">تقدرين تختارين أكثر من واحدة</small></h4>
        ${Object.keys(ROLE_INFO).map(r => opt('checkbox', `data-r="${r}"`, has(r), roleName(r), ROLE_INFO[r][1], r === 'editor' ? secs : r === 'teacher' ? link : '')).join('')}</div>
      <div id="pr-sum" class="alert ok" role="status"></div>
      <div class="muted">🔒 الإعدادات والحسابات والدمج والحذف تبقى للإدارة فقط.</div></div>`,
    foot: `<button class="btn" id="pr-save">${icon('check')} حفظ الصلاحيات</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  const $ = s => m.el.querySelector(s), $$ = s => [...m.el.querySelectorAll(s)];
  const read = () => {
    const all = $('[name=pr-kind]:checked').value === 'full';
    const roles = all ? [$('#pr-full').value] : $$('[data-r]:checked').map(x => x.dataset.r);
    const sec = $$('[data-sec]:checked').map(x => x.dataset.sec);
    return { roles, sections: roles.includes('editor') ? sec : [], everySection: sec.length === SECTIONS.length };
  };
  function sum() {
    const { roles, sections, everySection } = read(), r = x => roles.includes(x), full = r('admin') || r('general_supervisor');
    m.el.querySelectorAll('.pr-opt').forEach(o => o.classList.toggle('on', !!o.querySelector('input').checked));
    $('#pr-some').hidden = full; $('[data-kind=full]').hidden = !full;
    $$('[data-for]').forEach(b => { b.hidden = !r(b.dataset.for); });
    const bits = full ? ['لها كل صلاحيات الموقع، ومنها الإعدادات وحسابات المستخدمات'] : [
      r('supervisor') && 'تتابع مجموعاتها كمشرفة', r('teacher') && 'تقيّم طالباتها في صفحتها كمعلمة',
      r('editor') && sections.length && (everySection ? 'تدخل بيانات كل الطالبات في كل الأقسام' : `تدخل بيانات كل الطالبات في: ${SECTIONS.filter(x => sections.includes(x[0])).map(x => x[2]).join('، ')}`),
      r('viewer') && 'تشوف كل البيانات والتقارير بدون تعديل'].filter(Boolean);
    const bad = !roles.length ? 'اختاري صلاحية واحدة على الأقل.' : r('editor') && !sections.length ? 'اختاري قسمًا واحدًا على الأقل لإدخال البيانات.' : '';
    $('#pr-sum').className = `alert ${bad ? 'warn' : 'ok'}`;
    $('#pr-sum').textContent = bad || `النتيجة: ${bits.join('، و')}.`;
    $('#pr-save').disabled = !!bad;
  }
  m.el.addEventListener('change', sum);
  m.el.addEventListener('click', e => { const b = e.target.closest('[data-all]'); if (b) { $$('[data-sec]').forEach(x => { x.checked = !!b.dataset.all; }); sum(); } });
  $('#pr-save').addEventListener('click', async e => {
    const { roles, sections, everySection } = read(); e.target.disabled = true;
    try {
      if (roles.includes('admin') && !has('admin') && !(await confirmDialog(`جعل «${name}» مديرة يعطيها كل الصلاحيات، ومنها الحذف وتغيير صلاحيات غيرها. متأكدة؟`, { confirmText: 'نعم، مديرة' }))) { e.target.disabled = false; return; }
      const row = await run(sb.from('profiles').update({ roles, entry_sections: roles.includes('editor') && !everySection ? sections : null, teacher_id: roles.includes('teacher') ? $('#pr-teacher').value || null : null }).eq('id', u.id).select().single());
      if (roles.includes('editor') && !everySection && sections.some(s => !row.entry_sections?.includes(s))) toast('قسم «إدراج التقارير القديمة» يحتاج تنفيذ ملف 046_old_reports_entry.sql في Supabase أولًا.', 'warn', 7000);
      toast(u.is_active ? 'تم حفظ الصلاحيات. تظهر لها عند فتح الموقع من جديد' : 'تم حفظ الصلاحيات. فعّلي الحساب حتى تدخل'); m.close(); onSaved();
    } catch (err) { toastError(err); e.target.disabled = false; }
  });
  sum();
}
