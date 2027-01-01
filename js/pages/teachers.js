import { sb, run, canEdit, isAdmin, getCourses, invalidate } from '../db.js';
import { esc, options, emptyState, formModal, toast, toastError, confirmDialog, arCompare } from '../ui.js';
import { icon } from '../icons.js';
import { loadCombined, combinedHtml, bindCombined } from './combined.js';
import { loadCourseIcons, courseIconHtml, bindCourseIcons } from '../courseicons.js';
import { activePeriodCounts } from '../withdrawn.js';
import { groupByCourse, coursesHtml, bindCourses, periodCount, periodOrder, studentsText, periodsText, teachersText } from '../bycourse.js';

/** courseId = الدورة المحددة تلقائيًا للمعلمة الجديدة */
export async function openTeacherForm(t, onSaved, courseId = '') {
  const v = t || { course_id: courseId };
  // خانة الدورة تظهر بعد تنفيذ تحديث 036 في قاعدة البيانات
  const [courses, hasCourse] = await Promise.all([getCourses().catch(() => []), sb.from('teachers').select('course_id').limit(1).then(r => !r.error, () => false)]);
  formModal({
    title: t ? `تعديل: ${v.full_name}` : 'إضافة معلمة',
    fields: `<div class="field"><label>اسم المعلمة *</label><input name="full_name" required minlength="2" maxlength="120" value="${esc(v.full_name)}"></div>
      ${hasCourse ? `<div class="field"><label>الدورة</label><select name="course_id">${options([...courses].reverse(), v.course_id, { empty: '— اختاري الدورة —' })}</select>
        <small class="muted">صفحة المعلمة تفتح على هذه الدورة. ولو أضفتِ لها فترة في دورة أحدث انتقلت إليها تلقائيًا.</small></div>` : ''}
      <div class="field"><label>إيميل المعلمة (لربط حسابها في الموقع)</label><input name="email" type="email" dir="ltr" maxlength="200" value="${esc(v.email)}" placeholder="name@gmail.com">
        <small class="muted">اكتبي الإيميل الذي سجّلت (أو ستسجّل) به المعلمة في الموقع. يُربط حسابها تلقائيًا، فتدخل وترى صفحتها فقط.</small></div>
      <div class="field"><label>رقم التواصل (اختياري)</label><input name="phone" dir="ltr" inputmode="tel" maxlength="20" value="${esc(v.phone)}"></div>
      <div class="field"><label>ملاحظات</label><textarea name="notes" maxlength="1000">${esc(v.notes)}</textarea></div>`,
    onSubmit: async d => {
      const payload = { full_name: d.full_name.trim().replace(/\s+/g, ' '), phone: d.phone.trim() || null, notes: d.notes.trim() || null };
      if ('course_id' in d) payload.course_id = d.course_id || null;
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

/** إضافة من داخل الدورة: معلمة موجودة ← فترة جديدة لها في هذه الدورة، أو معلمة جديدة (تحديث 037) */
export async function openAddToCourse(course, onSaved) {
  const list = (await run(sb.from('teachers').select('id, full_name, teacher_periods(course_id)').eq('is_active', true))).sort((a, b) => arCompare(a.full_name, b.full_name));
  if (!list.length) return openTeacherForm(null, onSaved, course.id);
  const here = t => t.teacher_periods.some(p => p.course_id === course.id);
  formModal({
    title: `إضافة إلى ${course.name}`, submitText: 'متابعة',
    fields: `<div class="field"><label>مين المعلمة؟</label><select name="teacher"><option value="">➕ معلمة جديدة</option>
        <optgroup label="معلمة موجودة (إضافة فترة لها)">${list.map(t => `<option value="${t.id}">${esc(t.full_name)}${here(t) ? ' — لها فترات في هذه الدورة' : ''}</option>`).join('')}</optgroup></select>
      <small class="muted">المعلمة الموجودة تضيفين لها فترة في هذه الدورة، وفتراتها في الدورات الثانية تبقى كما هي.</small></div>`,
    onSubmit: d => {
      if (d.teacher) location.hash = newPeriodHref(d.teacher, course.id);
      else setTimeout(() => openTeacherForm(null, onSaved, course.id), 0); // بعد إقفال هذه النافذة
    },
  });
}
export const newPeriodHref = (teacherId, courseId) => `#/teacher/${teacherId}?course=${courseId}&new=1`;

export async function render(el) {
  invalidate('courses');
  let linked = new Map(), icons, combined;
  const load = async () => {
    [icons, combined] = await Promise.all([loadCourseIcons(), loadCombined()]);
    if (isAdmin()) linked = new Map((await run(sb.from('profiles').select('teacher_id, email, is_active').not('teacher_id', 'is', null)).catch(() => [])).map(p => [p.teacher_id, p]));
    const list = await run(sb.from('teachers').select('*, teacher_periods(id, name, time_text, sort_order, course_id, period_students(count))'));
    await activePeriodCounts(list.flatMap(t => t.teacher_periods || []));
    return list.sort((a, b) => arCompare(a.full_name, b.full_name));
  };
  let [courses, list] = await Promise.all([getCourses(), load()]);
  const periodsIn = (t, course) => (t.teacher_periods || []).filter(p => p.course_id === course?.id).sort(periodOrder);
  const sum = ps => ps.reduce((a, p) => a + periodCount(p), 0);
  const cardHtml = (t, course) => {
    const ps = periodsIn(t, course), href = `#/teacher/${t.id}${course ? '?course=' + course.id : ''}`;
    const account = !isAdmin() ? '' : linked.has(t.id) ? '<span class="badge ok" title="حساب المعلمة مربوط">🔗 مربوط بحسابها</span>' : t.email ? '<span class="badge warn" title="لم تسجّل بهذا الإيميل بعد">⏳ لم تسجّل بعد</span>' : '<span class="badge grey">بدون إيميل</span>';
    return `<div class="bc-card ${t.is_active ? '' : 'off'}" data-id="${t.id}">
      <div class="bc-top">${courseIconHtml(icons, { kind: 'teacher', ref: t.id, course, name: t.full_name, avatar: t.avatar }, 38)}<div><b>${esc(t.full_name)}</b>${course ? `<small>${studentsText(sum(ps))} في هذه الدورة</small>` : ''}</div>
        ${canEdit('teachers') ? `<button class="btn sm ghost" data-edit title="تعديل" aria-label="تعديل ${esc(t.full_name)}">${icon('edit')}</button>` : ''}</div>
      ${account || !t.is_active ? `<div>${account}${t.is_active ? '' : ' <span class="badge grey">موقوفة</span>'}</div>` : ''}
      ${t.phone || (isAdmin() && t.email) ? `<div class="bc-meta">${[t.phone, isAdmin() && t.email].filter(Boolean).map(x => `<bdi dir="ltr">${esc(x)}</bdi>`).join(' · ')}</div>` : ''}
      ${t.notes ? `<div class="bc-meta">${esc(t.notes)}</div>` : ''}
      ${ps.map(p => `<a class="bc-per" href="${href}&period=${p.id}">${icon('clock')}<span>${esc(p.name)}${p.time_text ? ` <small>${esc(p.time_text)}</small>` : ''}</span><span class="badge">${studentsText(periodCount(p))}</span></a>`).join('')}
      ${ps.length ? '' : `<div class="bc-meta">${course ? 'لا توجد فترات لها في هذه الدورة بعد' : 'لم تُحدَّد لها دورة ولا فترات بعد'}</div>`}
      <div class="bc-foot"><a class="btn sm secondary" href="${href}">صفحة المعلمة</a>
        ${canEdit('teachers') ? `${course ? `<a class="btn sm ghost" href="${newPeriodHref(t.id, course.id)}">${icon('plus')} فترة</a>` : ''}<button class="btn sm ghost" data-toggle>${t.is_active ? 'إيقاف' : 'تفعيل'}</button>` : ''}
        ${isAdmin() && !t.teacher_periods?.length ? `<button class="btn sm danger" data-del title="حذف" aria-label="حذف ${esc(t.full_name)}">${icon('trash')}</button>` : ''}</div></div>`;
  };
  const draw = () => {
    // دورات المعلمة: كل دورة لها فيها فترات، ودورتها المختارة. والدورات غير المنتهية تظهر حتى لو كانت فارغة
    const groups = groupByCourse(courses, list, t => [...(t.teacher_periods || []).map(p => p.course_id), t.course_id].filter(Boolean), c => (canEdit('teachers') && c.status !== 'finished') || combined.list.some(cp => cp.course_id === c.id));
    el.innerHTML = `
      <div class="page-head"><div><h1>المعلمات</h1><div class="sub">معلمات كل دورة وفتراتهن، الدورة الأحدث أولًا</div></div>${canEdit('teacher_evals') ? '<div class="actions"><a class="btn secondary" href="#/import-teacher">📥 التقارير القديمة</a></div>' : ''}</div>
      <div id="by-course">${groups.length ? coursesHtml('teachers', groups, {
        sub: g => { const n = g.items.reduce((a, t) => a + periodsIn(t, g.course).length, 0), s = g.items.reduce((a, t) => a + sum(periodsIn(t, g.course)), 0);
          return !g.items.length ? 'لا توجد معلمات بعد' : teachersText(g.items.length) + (g.course ? ` · ${periodsText(n)} · ${studentsText(s)}` : ''); },
        body: g => `${g.course ? `<div class="bc-bar"><span class="muted">معلمات هذه الدورة وفتراتهن</span>${canEdit('teachers') ? `<button class="btn" data-add="${g.course.id}">${icon('plus')} إضافة معلمة أو فترة لهذه الدورة</button>` : ''}</div>`
          : '<div class="muted" style="margin-bottom:.8rem">اختاري لهن الدورة من زر التعديل.</div>'}
          ${g.items.length ? `<div class="bc-grid">${g.items.map(t => cardHtml(t, g.course)).join('')}</div>` : '<div class="bc-none">ما أضفتِ معلمات لهذه الدورة بعد</div>'}
          ${g.course && (g.items.some(t => periodsIn(t, g.course).length) || combined.list.some(cp => cp.course_id === g.course.id)) ? combinedHtml(combined, g.course.id) : ''}`,
      }) : `<div class="card">${emptyState(courses.length ? 'لا توجد معلمات بعد. أضيفيهن من صفحة الدورة.' : 'أنشئي دورة أولًا، ثم أضيفي معلماتها.', 'user')}</div>`}</div>
      ${combined.warn ? `<div class="alert warn">${combined.warn}</div>` : ''}`;
    const box = el.querySelector('#by-course');
    bindCourses(box, 'teachers');
    bindCombined(box);
    bindCourseIcons(box, () => icons, refresh);
    box.addEventListener('click', async e => {
      const add = e.target.closest('[data-add]');
      const t = list.find(x => x.id === e.target.closest('[data-id]')?.dataset.id);
      try {
        if (add) return await openAddToCourse(courses.find(c => c.id === add.dataset.add), refresh);
        if (!t) return;
        if (e.target.closest('[data-edit]')) openTeacherForm(t, refresh);
        if (e.target.closest('[data-toggle]')) { await run(sb.from('teachers').update({ is_active: !t.is_active }).eq('id', t.id)); toast('تم التحديث'); refresh(); }
        if (e.target.closest('[data-del]')) {
          if (!(await confirmDialog(`حذف المعلمة «${t.full_name}»؟ (متاح فقط لمعلمة ليس لها فترات)`, { danger: true, confirmText: 'حذف' }))) return;
          await run(sb.from('teachers').delete().eq('id', t.id)); toast('تم الحذف'); refresh();
        }
      } catch (err) { toastError(err); }
    });
  };
  const refresh = async () => { try { list = await load(); draw(); } catch (err) { toastError(err); } };
  draw();
}
