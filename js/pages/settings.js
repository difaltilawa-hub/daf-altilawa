import { sb, run, getTags, getLevels, getNoteTypes, getReqTypes, getSettings, getCourses, getFieldOptions, invalidate, isAdmin, session } from '../db.js';
import { esc, options, mapOptions, emptyState, formModal, toast, toastError, confirmDialog, fmtDateTime } from '../ui.js';
import { icon, TAG_ICONS } from '../icons.js';
import { VALUE_TYPES, REQ_KINDS, ROLES, TAG_COLORS } from '../constants.js';

const TABS = [['tags', 'إدارة الخانات والعلامات المخصصة'], ['levels', 'المستويات'], ['notes', 'أنواع الملاحظات'], ['reqs', 'أنواع الاستحقاقات'], ['teacherFields', 'خانات المعلمات'], ['course', 'إعدادات الدورة'], ['account', 'الحساب والصلاحيات']];

export async function render(el, { query }) {
  let tab = query.tab || 'tags';
  el.innerHTML = `<div class="page-head"><div><h1>الإعدادات</h1><div class="sub">${isAdmin() ? 'التحكم في خصائص النظام دون الحاجة لتعديل البرمجة' : 'عرض فقط — التعديل متاح للمديرة'}</div></div></div>
    <div class="tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div><div id="pane"></div>`;
  el.querySelector('.tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab;
    el.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('active', x === b)); draw();
  });
  const pane = () => el.querySelector('#pane');
  const draw = async () => { pane().innerHTML = '<div class="loader"></div>'; try { await ({ tags, levels, notes, reqs, course, account, teacherFields })[tab](pane()); } catch (e) { pane().innerHTML = `<div class="alert err">${esc(e.message)}</div>`; } };
  const admin = isAdmin();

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
  async function simpleList(p, { table, title, load, cacheKey, extra = null, help = '' }) {
    invalidate(cacheKey);
    const list = await load();
    p.innerHTML = `<div class="card"><div class="card-head"><h2>${title}</h2>${admin ? `<button class="btn" id="add">${icon('plus')} إضافة</button>` : ''}</div>
      ${help ? `<div class="alert">${help}</div>` : ''}
      <div class="table-wrap"><table><thead><tr><th>الاسم</th>${extra ? `<th>${extra.label}</th>` : ''}<th class="num">الترتيب</th><th>الحالة</th>${admin ? '<th></th>' : ''}</tr></thead><tbody>
      ${list.map(x => `<tr data-id="${x.id}"><td><b>${esc(x.name)}</b></td>${extra ? `<td>${esc(extra.show(x))}</td>` : ''}<td class="num">${x.sort_order}</td>
        <td>${x.is_active ? '<span class="badge ok">مفعّل</span>' : '<span class="badge grey">موقوف</span>'}</td>
        ${admin ? `<td><button class="btn sm ghost" data-edit>${icon('edit')}</button><button class="btn sm ghost" data-toggle>${x.is_active ? 'إيقاف' : 'تفعيل'}</button></td>` : ''}</tr>`).join('')}</tbody></table></div></div>`;
    const form = x => formModal({
      title: x ? `تعديل: ${x.name}` : 'إضافة', fields: `<div class="field"><label>الاسم *</label><input name="name" required maxlength="80" value="${esc(x?.name)}"></div>
        ${extra ? `<div class="field"><label>${extra.label}</label>${extra.input(x)}</div>` : ''}
        <div class="field"><label>الترتيب</label><input type="number" name="sort_order" value="${x?.sort_order ?? list.length + 1}"></div>`,
      onSubmit: async d => {
        const payload = { name: d.name.trim(), sort_order: +d.sort_order || 0, ...(extra ? extra.read(d) : {}) };
        if (x) await run(sb.from(table).update(payload).eq('id', x.id)); else await run(sb.from(table).insert(payload));
        invalidate(cacheKey); toast('تم الحفظ'); draw();
      },
    });
    p.querySelector('#add')?.addEventListener('click', () => form(null));
    p.querySelector('tbody').addEventListener('click', async e => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return; const x = list.find(i => i.id === tr.dataset.id);
      if (e.target.closest('[data-edit]')) form(x);
      if (e.target.closest('[data-toggle]')) { try { await run(sb.from(table).update({ is_active: !x.is_active }).eq('id', x.id)); invalidate(cacheKey); toast('تم التحديث'); draw(); } catch (err) { toastError(err); } }
    });
  }
  const levels = p => simpleList(p, { table: 'levels', title: 'المستويات', cacheKey: 'levels', load: () => getLevels(true),
    help: 'الترتيب يحدد اتجاه الانتقال: الانتقال إلى مستوى ترتيبه أعلى يُحتسب «للأعلى». المستويات الموقوفة تبقى في السجلات التاريخية ولا تظهر في الاختيارات الجديدة.' });
  const notes = p => simpleList(p, { table: 'note_types', title: 'أنواع الملاحظات', cacheKey: 'note_types', load: getNoteTypes });
  const reqs = p => simpleList(p, { table: 'requirement_types', title: 'أنواع الاستحقاقات الأسبوعية', cacheKey: 'req_types', load: getReqTypes,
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
  async function teacherFields(p) {
    invalidate('settings', 'field_options');
    const [s, opts] = await Promise.all([getSettings(), getFieldOptions()]);
    const used = await run(sb.from('period_students').select('m1_opt1_id, m1_opt2_id, m2_opt1_id, m2_opt2_id'));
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
          || `<tr><td colspan="5">${emptyState('لا توجد خيارات بعد')}</td></tr>`}</tbody></table></div></div>`).join('')}</div>`;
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
        if (o) await run(sb.from('teacher_field_options').update(payload).eq('id', o.id)); else await run(sb.from('teacher_field_options').insert({ ...payload, field_no: n }));
        invalidate('field_options'); toast('تم حفظ الخيار'); draw();
      },
    });
    p.querySelectorAll('[data-field]').forEach(card => {
      const n = +card.dataset.field;
      card.querySelector('[data-add]')?.addEventListener('click', () => optForm(n, null));
      card.querySelector('[data-name]').addEventListener('submit', async e => {
        e.preventDefault(); const v = e.target.v.value.trim(); if (!v) return;
        try { await run(sb.from('app_settings').upsert({ key: `teacher_field${n}_name`, value: v, description: `اسم الخانة المنسدلة ${n} في صفحة المعلمة` })); invalidate('settings'); toast('تم حفظ اسم الخانة'); } catch (err) { toastError(err); }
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

  async function account(p) {
    const me = session.profile;
    const users = admin ? await run(sb.from('profiles').select('*').order('created_at')) : [];
    p.innerHTML = `<div class="grid-2"><div class="card"><h2>حسابي</h2><dl class="kv"><dt>البريد</dt><dd dir="ltr" style="text-align:end">${esc(me.email)}</dd><dt>الصلاحية</dt><dd>${esc(ROLES[me.role])}</dd></dl>
      <form id="pw" style="margin-top:1rem"><div class="field"><label>كلمة مرور جديدة</label><input type="password" name="pw" minlength="8" required dir="ltr" autocomplete="new-password"></div>
      <div class="field"><label>تأكيد كلمة المرور</label><input type="password" name="pw2" minlength="8" required dir="ltr" autocomplete="new-password"></div><button class="btn">تغيير كلمة المرور</button></form></div>
      <div class="card"><h2>الصلاحيات</h2><dl class="kv"><dt>مديرة</dt><dd style="font-weight:400">كل الصلاحيات: الإعدادات، المستخدمات، الدمج والحذف</dd><dt>مُدخلة بيانات</dt><dd style="font-weight:400">إضافة وتعديل الطالبات والدورات والحضور والتقييم والأجزاء</dd><dt>اطلاع فقط</dt><dd style="font-weight:400">عرض البيانات والتقارير دون تعديل</dd></dl></div></div>
      ${admin ? `<div class="card"><h2>المستخدمات</h2><div class="alert">المستخدمة الجديدة تُنشئ حسابها من صفحة الدخول (أو تضيفينها من لوحة Supabase ← Authentication)، ثم تفعّلينها هنا وتحددين صلاحيتها.</div>
        <div class="table-wrap"><table><thead><tr><th>البريد</th><th>الصلاحية</th><th>مفعّل</th><th>تاريخ الإنشاء</th></tr></thead><tbody>
        ${users.map(u => `<tr data-id="${u.id}"><td dir="ltr" style="text-align:end">${esc(u.email)}</td><td><select class="inline-input" data-role>${mapOptions(ROLES, u.role)}</select></td>
          <td><label class="check"><input type="checkbox" data-active ${u.is_active ? 'checked' : ''}> مفعّل</label></td><td>${fmtDateTime(u.created_at)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
    p.querySelector('#pw').addEventListener('submit', async e => {
      e.preventDefault(); const f = e.target; if (!f.reportValidity()) return;
      if (f.pw.value !== f.pw2.value) return toast('كلمتا المرور غير متطابقتين', 'warn');
      const { error } = await sb.auth.updateUser({ password: f.pw.value });
      if (error) toastError(error); else { toast('تم تغيير كلمة المرور'); f.reset(); }
    });
    p.querySelector('tbody')?.addEventListener('change', async e => {
      const tr = e.target.closest('tr[data-id]'); const patch = e.target.matches('[data-role]') ? { role: e.target.value } : { is_active: e.target.checked };
      try { await run(sb.from('profiles').update(patch).eq('id', tr.dataset.id)); toast('تم تحديث الصلاحية'); } catch (err) { toastError(err); draw(); }
    });
  }
  draw();
}
