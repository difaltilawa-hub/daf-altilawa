// مكونات مشتركة بين الصفحات: نماذج الطالبة، تغيير المستوى والحالة، العلامات، الملاحظات
import { sb, run, rpc, getLevels, getCourses, levelsForCourse, lastLevels, getNoteTypes, canEdit } from './db.js';
import { esc, formModal, options, mapOptions, today, toast, confirmDialog, fmtDate, toastError } from './ui.js';
import { icon } from './icons.js';
import { GENERAL_STATUS, PARTICIPATION, juzLabel, weekLabel } from './constants.js';
import { normalizeName, similarity } from './normalize.js';
import { nameToSave } from './cleanname.js';

// ------------------------------------------------------------ الطالبة
export function openStudentForm(student = null, onSaved) {
  const s = student || {};
  formModal({
    title: student ? `تعديل بيانات: ${s.full_name}` : 'إضافة طالبة جديدة',
    fields: `
      ${student ? `<div class="alert">الرقم التعريفي الثابت: <b>${s.student_no}</b></div>` : ''}
      <div class="field"><label>اسم الطالبة *</label><input name="full_name" required minlength="2" maxlength="150" value="${esc(s.full_name)}"></div>
      <div id="dup-warn"></div>
      <div class="form-grid">
        <div class="field"><label>رقم التواصل (اختياري)</label><input name="phone" dir="ltr" inputmode="tel" maxlength="20" value="${esc(s.phone)}" placeholder="05xxxxxxxx"></div>
        <div class="field"><label>تاريخ التسجيل</label><input name="registered_on" type="date" required value="${esc(s.registered_on || today())}"></div>
        <div class="field"><label>الحالة العامة</label><select name="general_status">${options([{ id: 'active', name: 'تلقائي حسب الدورات' }, { id: 'withdrawn', name: GENERAL_STATUS.withdrawn.label }, { id: 'archived', name: GENERAL_STATUS.archived.label }], ['withdrawn', 'archived'].includes(s.general_status) ? s.general_status : 'active')}</select></div>
      </div>
      <div class="field"><label>ملاحظات عامة</label><textarea name="notes" maxlength="2000">${esc(s.notes)}</textarea></div>`,
    onOpen: form => {
      if (student) return;
      const input = form.full_name;
      input.addEventListener('blur', async () => {
        const n = normalizeName(input.value); if (n.length < 3) return;
        const first = n.split(' ')[0];
        const rows = await run(sb.from('students').select('id, full_name, student_no').ilike('normalized_name', `%${first}%`).limit(300)).catch(() => []);
        const sim = rows.map(r => ({ ...r, sc: similarity(r.full_name, input.value) })).filter(r => r.sc >= 0.78).sort((a, b) => b.sc - a.sc).slice(0, 3);
        form.querySelector('#dup-warn').innerHTML = sim.length ? `<div class="alert warn">توجد أسماء مشابهة مسجلة: ${sim.map(r => `<a href="#/student/${r.id}" target="_blank">${esc(r.full_name)} (${r.student_no})</a>`).join('، ')}. تأكدي أنها ليست الطالبة نفسها قبل الإضافة.</div>` : '';
      });
    },
    onSubmit: async d => {
      if (d.phone.trim() && !/^[0-9+()\- ]{5,20}$/.test(d.phone.trim())) throw new Error('رقم التواصل غير صالح: استخدمي الأرقام فقط (5 إلى 20 خانة)');
      const payload = { full_name: nameToSave(d.full_name), phone: d.phone.trim() || null, registered_on: d.registered_on,
        general_status: d.general_status, notes: d.notes.trim() || null };
      let saved;
      if (student) saved = await run(sb.from('students').update(payload).eq('id', s.id).select().single());
      else saved = await run(sb.from('students').insert(payload).select().single());
      toast(student ? 'تم حفظ التعديلات' : `تمت إضافة الطالبة برقم تعريفي ${saved.student_no}`);
      onSaved && onSaved(saved);
    },
  });
}

// ------------------------------------------------------------ تسجيل طالبة في دورة
export async function openEnrollForm({ course, student = null, onSaved }) {
  // المستوى المقترح: آخر مستوى وصلت له الطالبة في الدورات التي قبل هذه الدورة (تحديث 049)
  const levels = levelsForCourse(await getLevels(), course), last = await lastLevels(course, student?.id), old = course.end_date && course.end_date < today();
  const levelFor = sid => levels.some(l => l.id === last.get(sid)) ? last.get(sid) : levels[0]?.id;
  let students = [];
  if (!student) {
    students = await run(sb.from('students').select('id, full_name, student_no').order('full_name').limit(5000));
    const enrolled = new Set((await run(sb.from('enrollments').select('student_id').eq('course_id', course.id))).map(r => r.student_id));
    students = students.filter(s => !enrolled.has(s.id));
  }
  const findStudent = label => { const no = (label.split('—').pop() || '').trim();
    return students.find(s => String(s.student_no) === no)?.id || students.find(s => normalizeName(s.full_name) === normalizeName(label))?.id; };
  formModal({
    title: `تسجيل طالبة في ${course.name}`,
    fields: `
      ${student ? `<div class="alert">الطالبة: <b>${esc(student.full_name)}</b></div>` : `
      <div class="field"><label>الطالبة *</label>
        <input list="enroll-students" name="student_label" required placeholder="اكتبي الاسم أو الرقم التعريفي للبحث" autocomplete="off">
        <datalist id="enroll-students">${students.map(s => `<option value="${esc(s.full_name)} — ${s.student_no}">`).join('')}</datalist>
        <div class="help">لإضافة طالبة غير موجودة في قاعدة البيانات استخدمي «إضافة طالبة جديدة» أو صفحة الاستيراد.</div></div>`}
      <div class="form-grid">
        <div class="field"><label>المستوى الأولي *</label><select name="level_id" required>${options(levels, levelFor(student?.id))}</select><div class="help">يبدأ بآخر مستوى لها في الدورات السابقة، وتقدرين تغيّرينه.</div></div>
        <div class="field"><label>حالة المشاركة</label><select name="status">${options([{ id: '', name: 'تلقائي حسب الدورات (جديدة / مستمرة / عائدة)' }, ...Object.entries(PARTICIPATION).filter(([k]) => k !== 'withdrawn').map(([k, v]) => ({ id: k, name: v.label }))], '')}</select></div>
        <div class="field"><label>تاريخ الالتحاق</label><input type="date" name="date" required value="${esc(course.start_date && (old || course.start_date > today()) ? course.start_date : today())}"></div>
      </div>
      <div class="field"><label>ملاحظة</label><input name="note" maxlength="500"></div>`,
    onOpen: form => {
      let touched = false; form.level_id.addEventListener('change', () => { touched = true; });
      form.student_label?.addEventListener('input', () => { const sid = findStudent(form.student_label.value); if (sid && !touched) form.level_id.value = levelFor(sid); });
    },
    onSubmit: async d => {
      let sid = student?.id;
      if (!sid) {
        sid = findStudent(d.student_label);
        if (!sid) throw new Error('اختاري الطالبة من القائمة المقترحة');
      }
      await rpc('enroll_student', { p_student: sid, p_course: course.id, p_level: d.level_id, p_status: d.status || null, p_date: d.date, p_note: d.note || null });
      toast('تم تسجيل الطالبة في الدورة');
      onSaved && onSaved();
    },
  });
}

// ------------------------------------------------------------ تغيير المستوى
/** قائمة «أسبوع الانتقال» (تحديث 065): أسابيع الدورة حتى الأسبوع الحالي. now = الأسبوع الحالي، وفارغ إذا الدورة انتهت أو لم تبدأ */
function courseWeeks(c) {
  const total = c.weeks_count || 5, t = today();
  const running = c.start_date && t >= c.start_date && (c.end_date ? t <= c.end_date : c.status !== 'finished');
  const now = running ? Math.min(total, Math.floor((Date.parse(t) - Date.parse(c.start_date)) / 6048e5) + 1) : null;
  return { now, list: n => Array.from({ length: Math.max(now || total, n || 0) }, (_, i) => ({ id: String(i + 1), name: weekLabel(i + 1) + (i + 1 === now ? ' (الحالي)' : '') })) };
}
/** الأسبوع الحالي للدورة، أو null إذا انتهت أو لم تبدأ */
export const courseWeekNow = c => courseWeeks(c).now;
const weekField = (c, selected) => `<div class="field"><label>أسبوع الانتقال (اختياري)</label><select name="week">${options([{ id: '', name: 'غير محدد' }, ...courseWeeks(c).list(selected)], String(selected || ''))}</select></div>`;
export const need065 = e => /change_level|set_level_change_week/.test(e.raw?.message || '') && e.raw?.code === 'PGRST202' ? new Error('نفّذي ملف 065_level_week.sql في Supabase أولًا، ثم حدّثي الصفحة.') : e;

/** تصحيح أسبوع انتقال مسجّل */
export async function openLevelWeek({ change, enrollment, from, to, onSaved }) {
  const c = (await getCourses()).find(x => x.id === enrollment.course_id) || {};
  return formModal({
    title: `أسبوع الانتقال: ${enrollment.full_name}`,
    fields: `<div class="alert">${esc(from)} ← <b>${esc(to)}</b> في ${esc(enrollment.course_name)}</div>${weekField(c, change.week_no)}`,
    onSubmit: async d => {
      try { await rpc('set_level_change_week', { p_id: change.id, p_week: d.week ? +d.week : null }); } catch (e) { throw need065(e); }
      toast('تم تعديل أسبوع الانتقال');
      onSaved && onSaved();
    },
  });
}

export async function openLevelChange({ enrollment, newLevelId = null, onSaved, onCancel }) {
  const [all, courses] = await Promise.all([getLevels(), getCourses()]);
  const levels = levelsForCourse(all, courses.find(c => c.id === enrollment.course_id), [newLevelId]);
  if (!levels.some(l => l.id !== enrollment.current_level_id)) { toast('هذه الدورة فيها مستوى واحد فقط. لإضافة مستوى لها: الإعدادات ← دورات جديدة ← قوائم المعلمات', 'warn'); onCancel && onCancel(); return; }
  const c = courses.find(x => x.id === enrollment.course_id) || {};
  let saved = false;
  return formModal({
    title: `تغيير مستوى: ${enrollment.full_name}`,
    fields: `
      <div class="alert">المستوى الحالي: <b>${esc(enrollment.current_level_name || '—')}</b>. سيُحفظ المستوى السابق والجديد وأسبوع الانتقال، ولن تتأثر الدورات الأخرى.</div>
      <div class="form-grid">
        <div class="field"><label>المستوى الجديد *</label><select name="level_id" required>${options(levels.filter(l => l.id !== enrollment.current_level_id), newLevelId)}</select></div>
        ${weekField(c, courseWeeks(c).now)}
      </div>
      <div class="field"><label>ملاحظة (اختياري)</label><input name="note" maxlength="500"></div>`,
    onClose: () => { if (!saved && onCancel) onCancel(); },
    onSubmit: async d => {
      try { await rpc('change_level', { p_student: enrollment.student_id, p_course: enrollment.course_id, p_level: d.level_id, p_week: d.week ? +d.week : null, p_note: d.note || null }); } catch (e) { throw need065(e); }
      saved = true;
      toast('تم تسجيل انتقال المستوى');
      onSaved && onSaved();
    },
  });
}

// ------------------------------------------------------------ تغيير حالة المشاركة
export function openStatusChange({ enrollment, onSaved }) {
  const opts = Object.entries(PARTICIPATION).filter(([k]) => k !== enrollment.participation_status);
  formModal({
    title: `حالة مشاركة: ${enrollment.full_name}`,
    fields: `
      <div class="alert">الحالة الحالية: <b>${esc(PARTICIPATION[enrollment.participation_status]?.label)}</b>. تُحفظ كل الحالات السابقة في سجل الإجراءات.</div>
      <div class="form-grid">
        <div class="field"><label>الحالة الجديدة *</label><select name="status" required>${options([...opts.map(([k, v]) => ({ id: k, name: v.label })), { id: 'auto', name: 'تلقائي حسب الدورات' }])}</select></div>
        <div class="field"><label>تاريخ الإجراء *</label><input type="date" name="date" required value="${today()}"></div>
      </div>
      <div class="alert warn hidden" id="wd-warn">عند الانسحاب لا تُحتسب استحقاقات الحضور والإنجاز الواقعة بعد هذا التاريخ، وتبقى كل البيانات السابقة محفوظة.</div>
      <div class="field"><label>ملاحظات</label><input name="note" maxlength="500"></div>`,
    onOpen: form => {
      const upd = () => form.querySelector('#wd-warn').classList.toggle('hidden', form.status.value !== 'withdrawn');
      form.status.addEventListener('change', upd); upd();
    },
    onSubmit: async d => {
      if (d.status === 'withdrawn' && !(await confirmDialog(`تأكيد تسجيل انسحاب ${enrollment.full_name} بتاريخ ${d.date}؟`, { danger: true, confirmText: 'تسجيل الانسحاب' }))) return false;
      await rpc('change_participation', { p_student: enrollment.student_id, p_course: enrollment.course_id, p_status: d.status, p_date: d.date, p_note: d.note || null });
      toast('تم تحديث حالة المشاركة');
      onSaved && onSaved();
    },
  });
}

// ------------------------------------------------------------ العلامات المخصصة
/** يرسم أزرار العلامات لطالبة في دورة. values: Map(tag_id -> row) */
export function tagButtons(tags, values, { studentId, courseId, readonly = !canEdit('courses') }) {
  return `<div class="tag-row" data-tags data-student="${studentId}" data-course="${courseId}">${tags.map(t => {
    const v = values.get(t.id);
    if (t.value_type === 'check') {
      const on = !!v?.value_bool;
      return `<button type="button" class="tag-btn ${on ? 'on' : ''}" data-tag="${t.id}" data-type="check" ${readonly ? 'disabled' : ''}
        style="${on ? `background:${t.color}` : ''}" title="${esc(t.name)}${on ? ' (مفعّلة)' : ''}">${icon(t.icon, `style="color:${t.color}"`)}<span>${esc(t.name)}</span></button>`;
    }
    if (t.value_type === 'status') {
      return `<span class="tag-btn ${v?.value_text ? 'on' : ''}" style="${v?.value_text ? `background:${t.color}` : ''}" title="${esc(t.name)}">${icon(t.icon, `style="color:${t.color}"`)}
        <select class="inline-input" data-tag="${t.id}" data-type="status" ${readonly ? 'disabled' : ''} style="border:none;background:transparent;color:inherit;min-width:0;padding:0 .2rem;font-size:.76rem">
        ${options(t.status_options.map(o => ({ id: o, name: o })), v?.value_text, { empty: t.name })}</select></span>`;
    }
    return `<button type="button" class="tag-btn ${v?.value_text ? 'on' : ''}" data-tag="${t.id}" data-type="text" ${readonly ? 'disabled' : ''}
      style="${v?.value_text ? `background:${t.color}` : ''}" title="${esc(t.name)}">${icon(t.icon, `style="color:${t.color}"`)}<span>${esc(t.name)}${v?.value_text ? ': ' + esc(v.value_text) : ''}</span></button>`;
  }).join('')}</div>`;
}

/** ربط أحداث أزرار العلامات داخل حاوية (تفويض الأحداث). getValues(studentId) يعيد Map */
export function bindTagEvents(root, { tags, getValues, onChange }) {
  const save = async (el, studentId, courseId, tagId, patch) => {
    const values = getValues(studentId);
    const cur = values.get(tagId);
    el.classList.add('saving');
    try {
      let row;
      if (patch === null) {
        if (cur) await run(sb.from('enrollment_tags').delete().eq('id', cur.id));
        values.delete(tagId);
      } else {
        row = await run(sb.from('enrollment_tags').upsert({ student_id: studentId, course_id: courseId, tag_id: tagId, ...patch },
          { onConflict: 'student_id,course_id,tag_id' }).select().single());
        values.set(tagId, row);
      }
      onChange && onChange(studentId);
    } catch (e) { toastError(e); onChange && onChange(studentId); }
  };
  root.addEventListener('click', async e => {
    const b = e.target.closest('button[data-tag]'); if (!b || b.disabled) return;
    const box = b.closest('[data-tags]'); const sid = box.dataset.student; const cid = box.dataset.course;
    const tag = tags.find(t => t.id === b.dataset.tag);
    const cur = getValues(sid).get(tag.id);
    if (b.dataset.type === 'check') {
      await save(b, sid, cid, tag.id, cur?.value_bool ? null : { value_bool: true, value_text: null });
    } else if (b.dataset.type === 'text') {
      formModal({
        title: tag.name, submitText: 'حفظ',
        fields: `<div class="field"><label>${esc(tag.name)}</label><input name="v" maxlength="300" value="${esc(cur?.value_text)}"><div class="help">اتركي الحقل فارغًا لإزالة المعلومة.</div></div>`,
        onSubmit: async d => { await save(b, sid, cid, tag.id, d.v.trim() ? { value_text: d.v.trim(), value_bool: null } : null); },
      });
    }
  });
  root.addEventListener('change', async e => {
    const s = e.target.closest('select[data-tag]'); if (!s) return;
    const box = s.closest('[data-tags]');
    await save(s, box.dataset.student, box.dataset.course, s.dataset.tag, s.value ? { value_text: s.value, value_bool: null } : null);
  });
}

// ------------------------------------------------------------ الملاحظات لكل دورة
export function notesBlock(notes, { studentId, courseId, noteTypes, compact = false, readonly = !canEdit('courses') }) {
  const types = new Map(noteTypes.map(t => [t.id, t.name]));
  return `<div data-notes data-student="${studentId}" data-course="${courseId}">
    ${notes.map(n => `<div class="note-item" data-note="${n.id}">
      <div>${esc(n.body)}</div>
      <div class="meta"><span>${fmtDate(n.note_date)}</span>${n.note_type_id ? `<span class="badge grey">${esc(types.get(n.note_type_id) || '')}</span>` : ''}
      ${readonly ? '' : `<button type="button" data-note-edit>تعديل</button><button type="button" data-note-del>حذف</button>`}</div>
    </div>`).join('') || (compact ? '' : '<div class="muted" style="font-size:.85rem">لا توجد ملاحظات</div>')}
    ${readonly ? '' : `<form class="add-note" data-note-add><input name="body" placeholder="إضافة ملاحظة..." maxlength="2000" aria-label="ملاحظة جديدة"><button class="btn sm secondary" title="إضافة">${icon('plus')}</button></form>`}
  </div>`;
}

export function bindNoteEvents(root, { getNotes, noteTypes, onChange }) {
  root.addEventListener('submit', async e => {
    const f = e.target.closest('form[data-note-add]'); if (!f) return;
    e.preventDefault();
    const box = f.closest('[data-notes]'); const body = f.body.value.trim();
    if (!body) return;
    f.querySelector('button').disabled = true;
    try {
      const row = await run(sb.from('enrollment_notes').insert({ student_id: box.dataset.student, course_id: box.dataset.course, body, note_date: today() }).select().single());
      getNotes(box.dataset.student, box.dataset.course).push(row);
      toast('تمت إضافة الملاحظة');
      onChange(box.dataset.student);
    } catch (err) { toastError(err); f.querySelector('button').disabled = false; }
  });
  root.addEventListener('click', async e => {
    const item = e.target.closest('[data-note]'); if (!item) return;
    const box = item.closest('[data-notes]');
    const list = getNotes(box.dataset.student, box.dataset.course);
    const note = list.find(n => n.id === item.dataset.note);
    if (e.target.closest('[data-note-del]')) {
      if (!(await confirmDialog('هل تريدين حذف هذه الملاحظة نهائيًا؟', { danger: true, confirmText: 'حذف' }))) return;
      try { await run(sb.from('enrollment_notes').delete().eq('id', note.id)); list.splice(list.indexOf(note), 1); toast('تم حذف الملاحظة'); onChange(box.dataset.student); }
      catch (err) { toastError(err); }
    } else if (e.target.closest('[data-note-edit]')) {
      formModal({
        title: 'تعديل الملاحظة',
        fields: `<div class="field"><label>الملاحظة</label><textarea name="body" required maxlength="2000">${esc(note.body)}</textarea></div>
          <div class="form-grid"><div class="field"><label>التاريخ</label><input type="date" name="note_date" required value="${note.note_date}"></div>
          <div class="field"><label>نوع الملاحظة</label><select name="note_type_id">${options(noteTypes.filter(t => t.is_active || t.id === note.note_type_id), note.note_type_id, { empty: '—' })}</select></div></div>`,
        onSubmit: async d => {
          const row = await run(sb.from('enrollment_notes').update({ body: d.body.trim(), note_date: d.note_date, note_type_id: d.note_type_id || null }).eq('id', note.id).select().single());
          Object.assign(note, row); toast('تم تعديل الملاحظة'); onChange(box.dataset.student);
        },
      });
    }
  });
}

/** مُحدِّد جزء قابل للبحث */
export function juzPicker(name, selected, { required = false, empty = 'اختاري الجزء' } = {}) {
  return `<select name="${name}" ${required ? 'required' : ''} data-juz-select>${juzOptions(selected, empty)}</select>`;
}
export function juzOptions(selected, empty = 'اختاري الجزء') {
  let h = empty != null ? `<option value="">${esc(empty)}</option>` : '';
  for (let i = 1; i <= 30; i++) h += `<option value="${i}" ${String(selected) === String(i) ? 'selected' : ''}>${i} — ${esc(juzLabel(i))}</option>`;
  return h;
}
/** حقل بحث يرشّح خيارات قائمة الأجزاء */
export function bindJuzSearch(input, select) {
  input.addEventListener('input', () => {
    const q = normalizeName(input.value);
    let first = null;
    [...select.options].forEach(o => {
      if (!o.value) return;
      const show = !q || normalizeName(o.textContent).includes(q) || o.value === q;
      o.hidden = !show; if (show && !first) first = o;
    });
    if (first && q) { select.value = first.value; select.dispatchEvent(new Event('change')); }
  });
}
