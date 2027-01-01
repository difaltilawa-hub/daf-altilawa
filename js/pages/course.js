import { sb, run, rpc, fetchAll, getLevels, levelsForCourse, lastLevels, getTags, getNoteTypes, getCourses, tagsForCourse, canEdit, canOpen, isAdmin, invalidate } from '../db.js';
import { setPageCourse } from '../theme.js';
import { esc, options, mapOptions, courseBadge, participationBadge, fmtDate, emptyState, debounce, arCompare, formModal, modal, toast, toastError, confirmDialog, today } from '../ui.js';
import { icon } from '../icons.js';
import { PARTICIPATION, REQ_KINDS, isUnsetLevel } from '../constants.js';
import { normalizeName } from '../normalize.js';
import { isAbsentStatus } from '../lapsed.js';
import { loadNotes, notesHtml, asNote } from '../teachernotes.js';
import { openEnrollForm, openLevelChange, openStatusChange, tagButtons, bindTagEvents, notesBlock, bindNoteEvents, openStudentForm } from '../components.js';
import { openCourseForm } from './courses.js';
import { exportXlsx } from '../xlsx.js';
import { prevReachedMap, prevReachedHtml } from '../reached.js';
import { openCourseReached } from '../reachedpaste.js';
import { avatarHtml } from '../imagepick.js';
import { openAddToCourse } from './teachers.js';
import { loadGroups, openGroupForm, loadMembers, membersHtml } from './supervision.js';
import { activePeriodCounts } from '../withdrawn.js';
import { fillMissing } from '../missing.js';
import { foldAttr, foldBody } from '../fold.js';
import { mountEvents } from './events.js';
import { mountDue } from '../duetests.js';
import { mountExcellence, loadStaffExcellence } from '../excellence.js';
import { distributeBtn, openDistribute } from '../distribute.js';
import { loadCombined, combinedHtml, bindCombined } from './combined.js';
import { loadCourseIcons, courseIconHtml, bindCourseIcons } from '../courseicons.js';
import { periodCount, periodOrder, studentsText } from '../bycourse.js';

/** معلمات الدورة ومجموعات مشرفاتها داخل صفحة الدورة (تحديث 037)، كل منهما قائمة منسدلة (تحديث 104) */
function mountStaff(box, course) {
  const row = (av, name, small, href, label, off, extra = '') => `<div class="bc-row" ${off ? 'style="opacity:.6"' : ''}>${av}<div><b>${esc(name)}</b><small>${esc(small)}</small>${extra}</div>${canOpen(href.split('/')[1]) ? `<a class="btn sm ghost" href="${href}">${label}</a>` : ''}</div>`;
  const cardHtml = (ic, title, add, rows, none, sec, more = '') => foldBody(`${icon(ic)} ${title} (${rows.length})`, '', `${canEdit(sec) ? `<div class="bc-bar"><button class="btn sm" data-add>${icon('plus')} ${add}</button></div>` : ''}${rows.length ? rows.join('') : `<div class="bc-none">${none}</div>`}${more}`);
  box.innerHTML = [['c-teachers', 'user', 'المعلمات'], ['c-groups', 'flower', 'مجموعات المشرفات']].map(([k, ic, t]) => `<details class="card bc" id="${k}" ${foldAttr(course.id, k)}>${foldBody(`${icon(ic)} ${t}`, '', '<div class="loader"></div>')}</details>`).join('');
  // فشل أحد القسمين لا يوقف صفحة الدورة
  const part = (sel, load) => { const c = box.querySelector(sel);
    bindCourseIcons(c, () => c.icons, () => draw());
    const draw = async () => { try { await load(c, draw); } catch (err) { c.innerHTML = `<summary><div class="alert err" style="margin:0">${esc(err.message)}</div></summary>`; } };
    draw(); };
  bindCombined(box.querySelector('#c-teachers'));
  part('#c-teachers', async (c, draw) => {
    const [combined, all, icons] = await Promise.all([loadCombined(course.id), run(sb.from('teachers').select('*, teacher_periods(id, name, sort_order, course_id, period_students(count))')), loadCourseIcons({ course_id: course.id })]);
    c.icons = icons;
    await activePeriodCounts(all.flatMap(t => t.teacher_periods), course.id);
    const list = all.map(t => ({ ...t, ps: t.teacher_periods.filter(p => p.course_id === course.id).sort(periodOrder) })).filter(t => t.ps.length || t.course_id === course.id).sort((a, b) => arCompare(a.full_name, b.full_name));
    c.innerHTML = cardHtml('user', 'المعلمات', 'إضافة معلمة أو فترة', list.map(t => row(courseIconHtml(icons, { kind: 'teacher', ref: t.id, course, name: t.full_name, avatar: t.avatar }, 34), t.full_name, t.ps.map(p => `${p.name} (${periodCount(p)})`).join('، ') || 'لا توجد فترات بعد', `#/teacher/${t.id}?course=${course.id}`, 'صفحتها', !t.is_active)), 'ما أضفتِ معلمات لهذه الدورة بعد', 'teachers', list.some(t => t.ps.length) || combined.list.length ? combinedHtml(combined, course.id) : '');
    c.querySelector('[data-add]')?.addEventListener('click', () => openAddToCourse(course, draw).catch(toastError));
  });
  part('#c-groups', async (c, draw) => {
    const [groups, icons, members] = await Promise.all([loadGroups(), loadCourseIcons({ course_id: course.id }), loadMembers()]), abs = g => g.kind === 'absence';
    c.icons = icons;
    const list = groups.filter(g => g.course_id === course.id).sort((a, b) => abs(a) - abs(b));
    c.innerHTML = cardHtml('flower', 'مجموعات المشرفات', 'إضافة مجموعة', list.map(g => row(avatarHtml(g.icon || (abs(g) ? '🗂️' : '🌸'), g.name, 34), g.name, (abs(g) ? 'يتجمّع تلقائيًا' : studentsText(g.students_count)) + (g.is_active ? '' : ' · مؤرشفة'), `#/sgroup/${g.id}`, abs(g) ? 'فتح الحصر' : 'فتح المتابعة', !g.is_active, membersHtml(g, members, icons, course) + `<div data-miss="${g.id}" style="margin-top:.3rem"></div>`)), 'ما أضفتِ مجموعات لهذه الدورة بعد', 'groups', distributeBtn(list, course.id) ? `<div style="margin-top:.8rem">${distributeBtn(list, course.id)}</div>` : '');
    c.querySelector('[data-distribute]')?.addEventListener('click', () => openDistribute(course, list, members, draw).catch(toastError));
    fillMissing(c);
    c.querySelector('[data-add]')?.addEventListener('click', () => openGroupForm(null, groups, draw, course.id).catch(toastError));
  });
}

export async function render(el, { id }) {
  const [courseRows, allLevels, allTags, noteTypes] = await Promise.all([
    run(sb.from('courses').select('*').eq('id', id)), getLevels(), getTags(), getNoteTypes()]);
  const course = courseRows[0];
  if (!course) { el.innerHTML = `<div class="alert err">الدورة غير موجودة</div>`; return; }
  setPageCourse(id);
  const tags = tagsForCourse(allTags, course.id, 'list');
  // مستويات الدورة، ومعها أي مستوى فيه طالبات (تحديث 049)
  const lvUsed = (list = enr) => levelsForCourse(allLevels, course, list.map(e => e.current_level_id));
  let enr = [], tagVals = new Map(), notes = new Map(), prevR = new Map(), adminNotes = new Map(), juzN = 0, certN = 0, excN = 0;
  const state = { q: '', level: '', status: '', tag: '' };

  async function load() {
    const [e, t, n, an, jz, ct] = await Promise.all([
      fetchAll(() => sb.from('v_enrollments').select('*').eq('course_id', id).order('full_name')),
      fetchAll(() => sb.from('enrollment_tags').select('*').eq('course_id', id)),
      fetchAll(() => sb.from('enrollment_notes').select('*').eq('course_id', id).order('note_date').order('created_at')),
      isAdmin() ? loadNotes({ course_id: id, kind: 'admin' }) : null, // ما كتبته المعلمات للإدارة فقط (تحديث 064)
      // من أتممن جزءًا ومن أخذن الشهادة في هذه الدورة (تحديث 077)
      fetchAll(() => sb.from('juz_progress').select('id, student_id').eq('course_id', id).eq('completed', true).order('id')),
      fetchAll(() => sb.from('certificates').select('id, student_id').eq('course_id', id).eq('issued', true).order('id')),
    ]);
    juzN = new Set(jz.map(x => x.student_id)).size; certN = new Set(ct.map(x => x.student_id)).size;
    adminNotes = new Map(); for (const x of an || []) adminNotes.set(x.student_id, [...(adminNotes.get(x.student_id) || []), asNote(x)]);
    enr = e.sort((a, b) => arCompare(a.full_name, b.full_name));
    prevR = await prevReachedMap(await getCourses(), course, enr.map(x => x.student_id));
    tagVals = new Map(); notes = new Map();
    for (const x of enr) { tagVals.set(x.student_id, new Map()); notes.set(x.student_id, []); }
    for (const r of t) tagVals.get(r.student_id)?.set(r.tag_id, r);
    for (const r of n) notes.get(r.student_id)?.push(r);
  }
  // المتميزات: تظهر في الأرقام بعد انتهاء الدورة أو إرسال رسالتهن، مثل الصفحة الرئيسية (تحديث 089)
  const loadExc = async () => { excN = (await loadStaffExcellence()).filter(x => x.course_id === id).length; const s = el.querySelector('#stats'); if (s) s.innerHTML = statsHtml(); };
  await load();
  let absentN = 0; // المتوقفات عن الدورة: كانت معنا وليس اسمها هنا

  const isActiveTag = (sid, t) => { const v = tagVals.get(sid)?.get(t.id); return !!(v && (v.value_bool || v.value_text)); };
  const filtered = () => {
    const q = normalizeName(state.q);
    return enr.filter(e => (!q || normalizeName(e.full_name).includes(q) || String(e.student_no).includes(q))
      && (!state.level || e.current_level_id === state.level)
      && (!state.status || e.participation_status === state.status)
      && (!state.tag || (state.tag.startsWith('!') ? !isActiveTag(e.student_id, { id: state.tag.slice(1) }) : isActiveTag(e.student_id, { id: state.tag }))));
  };

  function statsHtml() {
    const cnt = f => enr.filter(f).length;
    const s = (l, v, c = '') => `<div class="stat ${c}"><div class="label">${esc(l)}</div><div class="value">${v}</div></div>`;
    return s('إجمالي المشاركات', enr.length, 'accent')
      + lvUsed(enr.filter(e => e.participation_status !== 'withdrawn')).filter(l => !isUnsetLevel(l.name)).map(l => s(l.name, cnt(e => e.current_level_id === l.id && e.participation_status !== 'withdrawn'))).join('')
      + Object.entries(PARTICIPATION).map(([k, v]) => s(v.label, cnt(e => e.participation_status === k) + (k === 'paused' ? absentN : 0), k === 'withdrawn' ? 'err' : k === 'paused' ? 'warn' : '')).join('')
      + (juzN ? s('أتممن جزءًا أو أكثر', juzN, 'ok') : '') + (certN ? s('أخذن الشهادة', certN, 'ok') : '') + (excN ? s('المتميزات', excN, 'accent') : '')
      + tags.filter(t => t.value_type !== 'text')
        .filter(t => t.name !== 'الشهادة' || cnt(e => isActiveTag(e.student_id, t))) // علامة «الشهادة» اليدوية: لا تظهر صفرًا بجانب «أخذن الشهادة»
        .map(t => s(t.name, cnt(e => isActiveTag(e.student_id, t)))).join('');
  }

  function rowHtml(e, i) {
    const withdrawn = e.participation_status === 'withdrawn';
    return `<tr data-sid="${e.student_id}" ${withdrawn ? 'style="background:var(--t-50, #fdf7f8)"' : ''}>
      <td class="num muted">${i + 1}</td>
      <td style="min-width:170px"><a href="#/student/${e.student_id}"><b>${esc(e.full_name)}</b></a><br><small>رقم ${e.student_no}</small>${prevReachedHtml(prevR.get(e.student_id))}
        ${e.level_moves ? `<br><small title="عدد الانتقالات">${icon('swap', 'style="width:13px;height:13px;vertical-align:-2px"')} ${e.level_moves} انتقال</small>` : ''}</td>
      <td>${canEdit('courses') ? `<select class="inline-input" data-level aria-label="المستوى الحالي">${options(levelsForCourse(allLevels, course, [e.current_level_id]), e.current_level_id, { empty: e.current_level_id ? null : '—' })}</select>` : esc(e.current_level_name || '—')}</td>
      <td><span class="${canEdit('courses') ? 'badge clickable' : ''}" data-status style="padding:0;background:none">${participationBadge(e.participation_status)}</span>
        ${withdrawn ? `<br><small>منذ ${fmtDate(e.withdrawn_on)}</small>` : e.participation_status === 'paused' && e.paused_on ? `<br><small>منذ ${fmtDate(e.paused_on)}</small>` : ''}</td>
      <td>${tagButtons(tags, tagVals.get(e.student_id), { studentId: e.student_id, courseId: id })}</td>
      <td class="notes-cell">${notesBlock(notes.get(e.student_id), { studentId: e.student_id, courseId: id, noteTypes, compact: true })}${adminNotes.has(e.student_id) ? `<div data-admin-notes><small><b>🔒 من المعلمة للإدارة فقط</b></small>${notesHtml(adminNotes.get(e.student_id))}</div>` : ''}</td>
      ${isAdmin() ? `<td><button class="btn sm danger icon" data-unenroll title="إلغاء التسجيل (خطأ إدخال)">${icon('x')}</button></td>` : ''}
    </tr>`;
  }

  function drawTable() {
    const list = filtered();
    el.querySelector('#stats').innerHTML = statsHtml();
    el.querySelector('#all-n').textContent = `(${enr.length})`;
    el.querySelector('#count').textContent = `المعروض: ${list.length} من ${enr.length}`;
    el.querySelector('#rows').innerHTML = list.length ? list.map(rowHtml).join('')
      : `<tr><td colspan="7">${emptyState(enr.length ? 'لا توجد نتائج مطابقة' : 'لا توجد طالبات مسجلات في هذه الدورة بعد', 'users')}</td></tr>`;
  }
  const redrawRow = sid => {
    const tr = el.querySelector(`tr[data-sid="${sid}"]`);
    const e = enr.find(x => x.student_id === sid);
    if (tr && e) { const i = [...tr.parentNode.children].indexOf(tr); tr.outerHTML = rowHtml(e, i); }
    el.querySelector('#stats').innerHTML = statsHtml();
  };
  // من كانت معنا وليس اسمها في هذه الدورة (تحديث 050)
  async function drawAbsent() {
    const list = await rpc('course_absent', { p_course: id }).catch(() => []), box = el.querySelector('#absent'); if (!box) return;
    const part = (key, title, hint) => { const l = list.filter(r => isAbsentStatus(r.missed) === key).sort((a, b) => a.missed - b.missed || arCompare(a.full_name, b.full_name));
      return l.length ? `<details class="card bc" data-absent="${key}" ${foldAttr(id, key)}>${foldBody(`${title} (${l.length})`, hint, `<div style="display:flex;flex-wrap:wrap;gap:.4rem .6rem">${l.map(r => `<a class="badge ${key === 'lapsed' ? 'err' : 'warn'}" href="#/student/${r.student_id}">${esc(r.full_name)}</a>`).join('')}</div>`)}</details>` : ''; };
    box.innerHTML = part('paused', '⏸️ المتوقفات عن هذه الدورة', 'كانت معنا وما سجلت من دورة إلى 3 دورات') + part('lapsed', '🔕 المنقطعات', 'ما سجلت 4 دورات أو أكثر');
    absentN = list.filter(r => isAbsentStatus(r.missed) === 'paused').length; el.querySelector('#stats').innerHTML = statsHtml();
  }
  const reloadAll = async () => { await load(); drawTable(); drawAbsent(); mountDue(el.querySelector('#due'), course); showExc(); };

  el.innerHTML = `
    <div class="page-head">
      <div><h1>${esc(course.name)} <small class="muted">(رقم ${course.course_no})</small> ${courseBadge(course.status)}</h1>
        <div class="sub">${fmtDate(course.start_date)} — ${fmtDate(course.end_date)} · ${course.weeks_count} أسابيع</div></div>
      <div class="actions">
        ${canEdit('courses') ? `<button class="btn" id="enroll">${icon('plus')} تسجيل طالبة</button>
        <button class="btn secondary" id="new-student">${icon('user')} طالبة جديدة</button>
        <a class="btn secondary" href="#/import?course=${id}">${icon('upload')} استيراد قائمة</a>
        <button class="btn secondary" id="transfer">${icon('arrowRight')} نقل من دورة سابقة</button>` : ''}
      </div>
    </div>
    <div class="actions no-print" style="margin-bottom:1rem">
      ${[['attendance', `attendance?course=${id}`, 'checklist', 'الحضور والإنجاز'], ['juz', `juz?course=${id}`, 'book', 'الأجزاء'], ['reports', `reports?type=enrollments&course=${id}`, 'chart', 'تقرير الدورة']]
        .filter(x => canOpen(x[0])).map(x => `<a class="btn ghost sm" href="#/${x[1]}">${icon(x[2])} ${x[3]}</a>`).join('')}
      ${canEdit('teacher_evals') ? '<button class="btn ghost sm" id="reached-paste">🏁 أين وصلت الطالبات</button>' : ''}
      ${canEdit('courses') ? `<button class="btn ghost sm" id="reqs">${icon('calendar')} إدارة الاستحقاقات</button><button class="btn ghost sm" id="edit">${icon('edit')} تعديل الدورة</button>` : ''}
      <button class="btn ghost sm" id="exp">${icon('download')} تصدير القائمة</button>
    </div>
    ${course.notes ? `<div class="alert">${esc(course.notes)}</div>` : ''}
    <div class="stats" id="stats"></div>
    <div class="bc-two no-print" id="staff"></div>
    <details class="card bc" id="c-students" ${foldAttr(id, 'c-students')}>${foldBody(`${icon('users')} طالبات الدورة <span id="all-n"></span>`, '', `
      <div class="filters">
        <div class="grow"><label>بحث</label><input type="search" id="q" placeholder="الاسم أو الرقم التعريفي"></div>
        <div><label>المستوى الحالي</label><select id="f-level">${options(lvUsed(), '', { empty: 'الكل' })}</select></div>
        <div><label>حالة المشاركة</label><select id="f-status">${mapOptions(PARTICIPATION, '', 'الكل')}</select></div>
        <div><label>العلامة</label><select id="f-tag"><option value="">الكل</option>${tags.map(t => `<option value="${t.id}">تحمل: ${esc(t.name)}</option><option value="!${t.id}">لا تحمل: ${esc(t.name)}</option>`).join('')}</select></div>
      </div>
      <div id="count" class="muted" style="margin-bottom:.5rem"></div>
      <div class="table-wrap"><table>
        <thead><tr><th class="num">#</th><th>الطالبة</th><th>المستوى الحالي</th><th>المشاركة</th><th>العلامات</th><th>ملاحظات هذه الدورة</th>${isAdmin() ? '<th></th>' : ''}</tr></thead>
        <tbody id="rows"></tbody>
      </table></div>`)}</details>
    ${isAdmin() ? '<div id="events" class="no-print"></div>' : ''}
    <div id="due" class="no-print"></div>
    <div id="exc" class="no-print"></div>
    <div id="absent" class="no-print"></div>`;
  drawTable();
  mountStaff(el.querySelector('#staff'), course);
  mountDue(el.querySelector('#due'), course); // المستحقات للاختبار (تحديث 058)
  drawAbsent();
  if (isAdmin()) mountEvents(el.querySelector('#events'), course); // الفعاليات (تحديث 110)
  const showExc = () => { loadExc(); return mountExcellence(el.querySelector('#exc'), course, loadExc); };
  showExc(); // المتميزات ورسالتهن (تحديث 089)

  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; drawTable(); }, 200));
  el.querySelector('#f-level').addEventListener('change', e => { state.level = e.target.value; drawTable(); });
  el.querySelector('#f-status').addEventListener('change', e => { state.status = e.target.value; drawTable(); });
  el.querySelector('#f-tag').addEventListener('change', e => { state.tag = e.target.value; drawTable(); });

  const rows = el.querySelector('#rows');
  bindTagEvents(rows, { tags, getValues: sid => tagVals.get(sid), onChange: redrawRow });
  bindNoteEvents(rows, { getNotes: sid => notes.get(sid), noteTypes, onChange: redrawRow });
  rows.addEventListener('change', e => {
    const sel = e.target.closest('select[data-level]'); if (!sel) return;
    const sid = sel.closest('tr').dataset.sid; const en = enr.find(x => x.student_id === sid);
    openLevelChange({ enrollment: en, newLevelId: sel.value, onSaved: reloadAll, onCancel: () => { sel.value = en.current_level_id || ''; } });
  });
  rows.addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-sid]'); if (!tr) return;
    const en = enr.find(x => x.student_id === tr.dataset.sid);
    if (e.target.closest('[data-status]') && canEdit('courses')) openStatusChange({ enrollment: en, onSaved: reloadAll });
    if (e.target.closest('[data-unenroll]')) {
      if (!(await confirmDialog(`إلغاء تسجيل «${en.full_name}» من هذه الدورة سيحذف كل بياناتها في هذه الدورة فقط (الحضور، الملاحظات، العلامات، المستويات). استخدميه فقط لتصحيح خطأ إدخال. لتسجيل الانسحاب استخدمي «حالة المشاركة».`, { danger: true, confirmText: 'إلغاء التسجيل', requireText: 'إلغاء' }))) return;
      try { await run(sb.from('enrollments').delete().eq('id', en.id)); toast('تم إلغاء التسجيل'); reloadAll(); } catch (err) { toastError(err); }
    }
  });

  el.querySelector('#enroll')?.addEventListener('click', () => openEnrollForm({ course, onSaved: reloadAll }));
  el.querySelector('#new-student')?.addEventListener('click', () => openStudentForm(null, s => openEnrollForm({ course, student: s, onSaved: reloadAll })));
  el.querySelector('#edit')?.addEventListener('click', () => openCourseForm(course, () => { invalidate('courses'); location.reload(); }));
  el.querySelector('#transfer')?.addEventListener('click', () => openTransfer(course, allLevels, enr, reloadAll));
  el.querySelector('#reached-paste')?.addEventListener('click', () => openCourseReached(course).catch(toastError)); // تحديث 069
  el.querySelector('#reqs')?.addEventListener('click', () => openRequirements(course));
  el.querySelector('#exp').addEventListener('click', () => {
    const rowsX = [['الرقم التعريفي', 'اسم الطالبة', 'المستوى الحالي', 'حالة المشاركة', ...tags.map(t => t.name), 'الملاحظات'],
      ...filtered().map(e => [e.student_no, e.full_name, e.current_level_name || '', PARTICIPATION[e.participation_status]?.label,
        ...tags.map(t => { const v = tagVals.get(e.student_id)?.get(t.id); return t.value_type === 'check' ? (v?.value_bool ? '✓' : '') : (v?.value_text || ''); }),
        (notes.get(e.student_id) || []).map(n => n.body).join(' | ')])];
    exportXlsx(rowsX, course.name, course.name);
  });
}

// ------------------------------------------------------------ نقل من دورة سابقة
async function openTransfer(course, levels, currentEnr, onDone) {
  const courses = (await getCourses()).filter(c => c.id !== course.id).sort((a, b) => b.course_no - a.course_no);
  if (!courses.length) return toast('لا توجد دورات أخرى للنقل منها', 'warn');
  const own = levelsForCourse(levels, course), ownOr = id => own.some(l => l.id === id) ? id : own[0]?.id; // مستوى غير موجود في الدورة الجديدة ← أول مستوياتها
  const already = new Set(currentEnr.map(e => e.student_id));
  const m = modal({
    title: `نقل طالبات إلى ${course.name}`, wide: true,
    body: `<div class="filters"><div><label>الدورة المصدر</label><select id="src">${options(courses, courses.find(c => c.course_no < course.course_no)?.id || courses[0].id)}</select></div>
      <div><label>حالة المشاركة في الدورة الجديدة</label><select id="st">${options([{ id: '', name: 'تلقائي حسب الدورات' }, { id: 'continuing', name: 'مستمرة' }, { id: 'returned', name: 'عائدة بعد التوقف' }, { id: 'new', name: 'جديدة' }], '')}</select></div></div>
      <div class="alert">راجعي القائمة قبل الاعتماد: يمكنك إلغاء تحديد أي طالبة وتعديل مستواها في الدورة الجديدة. لا تتغير بيانات الدورة المصدر.</div>
      <div id="list">${'<div class="loader"></div>'}</div>`,
    foot: `<button class="btn" id="go">${icon('check')} اعتماد النقل</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  const last = await lastLevels(course); // آخر مستوى لها قبل هذه الدورة حسب التاريخ، ولو كانت الدورة المصدر أقدم
  let src = [];
  const loadSrc = async () => {
    src = await fetchAll(() => sb.from('v_enrollments').select('*').eq('course_id', m.el.querySelector('#src').value));
    src.sort((a, b) => arCompare(a.full_name, b.full_name));
    m.el.querySelector('#list').innerHTML = src.length ? `<label class="check" style="margin-bottom:.5rem"><input type="checkbox" id="all" checked> تحديد الكل</label>
      <div class="table-wrap"><table><thead><tr><th></th><th>الطالبة</th><th>الحالة في المصدر</th><th>المستوى في نهاية المصدر</th><th>المستوى في الدورة الجديدة</th></tr></thead><tbody>
      ${src.map(e => { const dis = already.has(e.student_id); const def = !dis && e.participation_status !== 'withdrawn';
        return `<tr data-sid="${e.student_id}"><td><input type="checkbox" data-pick ${def ? 'checked' : ''} ${dis ? 'disabled' : ''}></td>
        <td>${esc(e.full_name)} ${dis ? '<span class="badge grey">مسجلة مسبقًا</span>' : ''}</td><td>${participationBadge(e.participation_status)}</td>
        <td>${esc(levels.find(l => l.id === e.end_level_id)?.name || e.current_level_name || '—')}</td>
        <td><select class="inline-input" data-lvl>${options(own, ownOr(last.get(e.student_id) || e.end_level_id || e.current_level_id))}</select></td></tr>`; }).join('')}
      </tbody></table></div>` : emptyState('لا توجد طالبات في الدورة المصدر');
    m.el.querySelector('#all')?.addEventListener('change', ev => m.el.querySelectorAll('[data-pick]:not(:disabled)').forEach(cb => { cb.checked = ev.target.checked; }));
  };
  m.el.querySelector('#src').addEventListener('change', loadSrc);
  await loadSrc();
  m.el.querySelector('#go').addEventListener('click', async ev => {
    const status = m.el.querySelector('#st').value;
    const items = [...m.el.querySelectorAll('tr[data-sid]')].filter(tr => tr.querySelector('[data-pick]').checked)
      .map(tr => ({ name: src.find(s => s.student_id === tr.dataset.sid).full_name, action: 'existing', student_id: tr.dataset.sid, level_id: tr.querySelector('[data-lvl]').value, status }));
    if (!items.length) return toast('لم تحددي أي طالبة', 'warn');
    if (!(await confirmDialog(`نقل ${items.length} طالبة إلى ${course.name}؟`, { confirmText: 'اعتماد النقل' }))) return;
    ev.target.disabled = true;
    try {
      const r = await rpc('commit_import', { p_course: course.id, p_items: items, p_source: 'نقل من ' + m.el.querySelector('#src').selectedOptions[0].textContent });
      toast(`تم تسجيل ${items.length - (r.skipped || 0)} طالبة في الدورة`);
      m.close(); onDone();
    } catch (err) { toastError(err); ev.target.disabled = false; }
  });
}

// ------------------------------------------------------------ إدارة استحقاقات الدورة
async function openRequirements(course) {
  const m = modal({ title: `استحقاقات ${course.name}`, wide: true, body: '<div class="loader"></div>',
    foot: `<button class="btn secondary" id="gen">${icon('plus')} توليد الاستحقاقات الناقصة من الإعدادات</button><button class="btn ghost" data-close>إغلاق</button>` });
  const draw = async () => {
    const reqs = await run(sb.from('course_requirements').select('*, attendance(count)').eq('course_id', course.id).order('week_no').order('sort_order'));
    m.body.innerHTML = `<div class="alert">تاريخ الاستحقاق يُستخدم لاستبعاد ما يقع بعد تاريخ انسحاب الطالبة. لا يمكن حذف استحقاق سُجّل له حضور.</div>
      <div class="table-wrap"><table><thead><tr><th>الأسبوع</th><th>الاستحقاق</th><th>النوع</th><th>تاريخ الاستحقاق</th><th class="num">سجلات</th><th></th></tr></thead><tbody>
      ${reqs.map(r => `<tr data-id="${r.id}"><td>${r.week_no}</td><td><input class="inline-input" data-f="title" value="${esc(r.title)}"></td>
        <td><select class="inline-input" data-f="kind">${mapOptions(REQ_KINDS, r.kind)}</select></td>
        <td><input type="date" class="inline-input" data-f="due_date" value="${esc(r.due_date)}"></td>
        <td class="num">${r.attendance?.[0]?.count || 0}</td>
        <td>${r.attendance?.[0]?.count ? '' : `<button class="btn sm danger icon" data-del>${icon('trash')}</button>`}</td></tr>`).join('')}
      </tbody></table></div>
      <form id="add-req" class="filters" style="margin-top:1rem"><div><label>الأسبوع</label><input type="number" name="week_no" min="1" max="52" required value="1"></div>
        <div class="grow"><label>اسم الاستحقاق</label><input name="title" required></div>
        <div><label>النوع</label><select name="kind">${mapOptions(REQ_KINDS, 'meeting')}</select></div>
        <div><label>التاريخ</label><input type="date" name="due_date"></div>
        <div style="flex:0"><button class="btn">${icon('plus')} إضافة</button></div></form>`;
  };
  await draw();
  m.body.addEventListener('change', async e => {
    const inp = e.target.closest('[data-f]'); if (!inp) return;
    try { await run(sb.from('course_requirements').update({ [inp.dataset.f]: inp.value || null }).eq('id', inp.closest('tr').dataset.id)); toast('تم الحفظ'); }
    catch (err) { toastError(err); }
  });
  m.body.addEventListener('click', async e => {
    if (!e.target.closest('[data-del]')) return;
    if (!(await confirmDialog('حذف هذا الاستحقاق من الدورة؟', { danger: true }))) return;
    try { await run(sb.from('course_requirements').delete().eq('id', e.target.closest('tr').dataset.id)); toast('تم الحذف'); draw(); } catch (err) { toastError(err); }
  });
  m.body.addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target; if (!f.reportValidity()) return;
    try {
      await run(sb.from('course_requirements').insert({ course_id: course.id, week_no: +f.week_no.value, title: f.title.value.trim(), kind: f.kind.value, due_date: f.due_date.value || null, sort_order: +f.week_no.value * 100 + 50 }));
      toast('تمت إضافة الاستحقاق'); draw();
    } catch (err) { toastError(err); }
  });
  m.el.querySelector('#gen').addEventListener('click', async () => {
    try { const n = await rpc('generate_course_requirements', { p_course: course.id }); toast(n ? `تمت إضافة ${n} استحقاق` : 'لا توجد استحقاقات ناقصة', 'info'); draw(); } catch (err) { toastError(err); }
  });
}
