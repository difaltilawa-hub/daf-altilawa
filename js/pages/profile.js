// الملف الشخصي للطالبة — نفس الصفحة للإدارة وللطالبة (تحديث 028)
// تبويب «الملف الشخصي»: ما تراه الطالبة نفسه (+ أزرار التعديل للإدارة)
// تبويب «🔒 خاص بالإدارة»: الملاحظات، ملاحظات المعلمة، العلامات المخصصة، «منقطعة» — لا يظهر للطالبة أبدًا
import { loadMoves, segments } from '../transfer.js';
import { noteOf } from '../copytext.js';
import { themeAttr } from '../theme.js';
import { sb, run, getLevels, getTags, getNoteTypes, getCourses, getFieldOptions, getSettingsFor, tagsForCourse, canEdit, canOpen, isAdmin } from '../db.js';
import { optionChip } from './teacher.js';
import { esc, today, fmtDate, fmtDateTime, pct, participationBadge, courseBadge, emptyState, badge, toast, toastError } from '../ui.js';
import { icon } from '../icons.js';
import { avatarHtml } from '../imagepick.js';
import { studentReport, reportHtml } from '../studentreport.js';
import { TEST_RESULTS, juzLabel, weekLabel } from '../constants.js';
import { juzChips, openCertFile } from '../juzpick.js';
import { generalChecker, stateBadge, missedText } from '../lapsed.js';
import { fullView, hiddenNames, loadViews } from '../studentview.js';
import { loadStaffExcellence, excellenceCards, bindExcellenceCards, courseStarHtml, coverStar, starSummary } from '../excellence.js';
import { loadNotes, notesHtml, asNote } from '../teachernotes.js';
import { openStudentForm, openEnrollForm, openLevelChange, openLevelWeek, openStatusChange, tagButtons, bindTagEvents, notesBlock, bindNoteEvents } from '../components.js';

const byNewest = (a, b) => (b.start_date || b.enrolled_on || '').localeCompare(a.start_date || a.enrolled_on || '') || (b.course_no || 0) - (a.course_no || 0);
const coverHtml = (img, name) => img
  ? `<img class="pc-cover" src="${esc(img)}" alt="">`
  : `<div class="pc-cover pc-ph"><span>📖</span><small>${esc(name)}</small></div>`;

// ------------------------------------------------ الإدارة وطاقم العمل
export async function render(el, { id, query = {} }) {
  const [stRows, levels, courses] = await Promise.all([
    run(sb.from('students').select('*').eq('id', id)), getLevels(true), getCourses()]);
  const st = stRows[0];
  if (!st) { el.innerHTML = '<div class="alert err">الطالبة غير موجودة</div>'; return; }
  const [enr, juzP, juzT, certs, att, imgs, files, stars] = await Promise.all([
    run(sb.from('v_enrollments').select('*').eq('student_id', id)),
    run(sb.from('juz_progress').select('*').eq('student_id', id)),
    run(sb.from('juz_tests').select('*').eq('student_id', id)),
    run(sb.from('certificates').select('*').eq('student_id', id)),
    run(sb.from('v_attendance_summary').select('*').eq('student_id', id)),
    run(sb.from('course_images').select('course_id, image')).catch(() => []), // قبل تحديث 028
    run(sb.from('certificate_files').select('certificate_id, file_name').eq('student_id', id)).catch(() => []),
    loadStaffExcellence(id), // الدورات التي تميزت فيها (تحديث 089)
  ]);
  const imgMap = new Map(imgs.map(r => [r.course_id, r.image]));
  enr.forEach(e => { e.image = imgMap.get(e.course_id) || null; });
  const P = { st, levels, enr, juzP, juzT, certs, att, files, stars };
  const state = P.state = (await generalChecker())(enr.map(e => e.course_id), st.general_status);
  const notEnrolled = courses.filter(c => !enr.some(e => e.course_id === c.id));
  const tab = query.tab === 'private' ? 'private' : 'main';

  el.innerHTML = `
    <div class="page-head">
      <div><h1>${esc(st.full_name)}</h1><div class="sub">الرقم التعريفي: <b>${st.student_no}</b></div></div>
      <div class="actions">
        ${canEdit('students') ? `<button class="btn secondary" id="edit">${icon('edit')} تعديل البيانات</button>` : ''}
        ${canEdit('courses') && notEnrolled.length ? `<select id="enroll-course" style="width:auto">${'<option value="">تسجيل في دورة...</option>' + notEnrolled.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>` : ''}
        ${canOpen('reports') ? `<a class="btn ghost" href="#/reports?type=journey&student=${id}">${icon('printer')} تقرير المسيرة</a>` : ''}
      </div>
    </div>
    <div class="pf-tabs">
      <a href="#/student/${id}" class="${tab === 'main' ? 'active' : ''}" data-ptab="main">📋 الملف الشخصي <small>(تراه الطالبة)</small></a>
      <a href="#/student/${id}?tab=private" class="${tab === 'private' ? 'active' : ''}" data-ptab="private">🔒 خاص بالإدارة <small>(لا تراه الطالبة)</small></a>
    </div>
    <div id="pf-body"></div>`;
  const body = el.querySelector('#pf-body');
  const rerender = () => render(el, { id, query });
  const levelName = lid => P.levels.find(l => l.id === lid)?.name || '—';
  const reopen = async e => { await rerender(); const d = el.querySelector(`details[data-course="${e.course_id}"]`); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest' }); } };

  if (tab === 'main') {
    body.innerHTML = profileHtml(P, { staff: true });
    bindProfile(body, P, {
      staff: true,
      openCert: certId => openCertFile(certId),
      loadCourse: cid => staffCourseData(id, cid),
      onLevel: e => openLevelChange({ enrollment: e, onSaved: () => reopen(e) }),
      onLevelWeek: (e, x) => openLevelWeek({ change: x, enrollment: e, from: levelName(x.from_level_id), to: levelName(x.to_level_id), onSaved: () => reopen(e) }),
      onStatus: e => openStatusChange({ enrollment: e, onSaved: rerender }),
    });
    // رمز الدخول وحالة كلمة السر
    const box = body.querySelector('#portal-st');
    if (box) (async () => {
      try { const { data: at, error } = await sb.rpc('student_portal_status', { p_student: id }); if (error) throw error;
        box.innerHTML = at ? `أنشأت كلمة سر (${fmtDateTime(at)}) <button class="btn sm ghost" id="pw-reset">إعادة تعيين كلمة السر</button>` : 'لم تُنشئ كلمة سر بعد — تدخل برقمها ورمز الدخول';
        box.querySelector('#pw-reset')?.addEventListener('click', async () => { try { const { error: e2 } = await sb.rpc('student_reset_password', { p_student: id }); if (e2) throw e2; rerender(); } catch (e) { toastError(e); } });
      } catch { box.textContent = '—'; }
    })();
    body.querySelector('#new-code')?.addEventListener('click', async () => {
      const code = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
      try { await run(sb.from('students').update({ login_code: code }).eq('id', id)); rerender(); } catch (e) { toastError(e); }
    });
  } else {
    await privateTab(body, P, { state });
  }
  el.querySelector('#edit')?.addEventListener('click', () => openStudentForm(st, rerender));
  el.querySelector('#enroll-course')?.addEventListener('change', e => {
    const c = courses.find(x => x.id === e.target.value); e.target.value = '';
    if (c) openEnrollForm({ course: c, student: st, onSaved: rerender });
  });
}

async function staffCourseData(id, cid) {
  const [fopts, sets, ps, twe, rch, lc, grp, views, tn, rep, mv] = await Promise.all([
    getFieldOptions().catch(() => []), getSettingsFor(cid),
    run(sb.from('period_students').select('id, period_id, teacher_periods(name, time_text, teacher_id, teachers(full_name))').eq('student_id', id).eq('course_id', cid)).catch(() => []),
    run(sb.from('teacher_week_evals').select('*').eq('student_id', id).eq('course_id', cid).order('week_no')).catch(() => []),
    run(sb.from('course_reached').select('reached, updated_at, teachers(full_name)').eq('student_id', id).eq('course_id', cid)).catch(() => []),
    run(sb.from('level_changes').select('*').eq('student_id', id).eq('course_id', cid).order('changed_on').order('created_at')),
    run(sb.from('sup_students').select('sup_groups!inner(name, course_id, kind, icon)').eq('student_id', id).eq('sup_groups.course_id', cid)).catch(() => []),
    loadViews().catch(() => null),
    loadNotes({ student_id: id, course_id: cid, kind: 'student' }),
    run(sb.rpc('student_report_staff', { p_student: id, p_course: cid })).catch(e => { if (['PGRST202', '42883'].includes(e.raw?.code)) return {}; throw e; }), // {} قبل تنفيذ ملف 073
    loadMoves(cid).catch(() => []),
  ]);
  return {
    hidden: hiddenNames(views?.get(cid)), groups: [...new Set(grp.filter(x => x.sup_groups.kind !== 'absence').map(x => x.sup_groups.name))], group_icons: Object.fromEntries(grp.filter(x => x.sup_groups.icon).map(x => [x.sup_groups.name, x.sup_groups.icon])),
    moves: mv.filter(x => x.sid === id), options: fopts, f1: sets.teacher_field1_name, f2: sets.teacher_field2_name,
    periods: ps.map(x => ({ id: x.id, period: x.teacher_periods?.name, time_text: x.teacher_periods?.time_text, teacher: x.teacher_periods?.teachers?.full_name, teacher_id: x.teacher_periods?.teacher_id, period_id: x.period_id })),
    week_evals: twe, reached: rch[0] ? { reached: rch[0].reached, updated_at: rch[0].updated_at, teacher: rch[0].teachers?.full_name } : null,
    level_changes: lc, teacher_notes: tn && tn.map(asNote), reports: rep.reports, week_notes: rep.week_notes,
  };
}

// ------------------------------------------------ الطالبة (بعد الدخول برقمها وكلمة السر)
/** بيانات الطالبة لصفحاتها («مسيرتي» و«متابعة إنجازي») وطريقة تحميل دورة وفتح شهادة */
async function studentParts(token) {
  const [r, x] = await Promise.all([sb.rpc('student_profile', { p_token: token }), sb.rpc('student_excellence', { p_token: token })]); // x: بدون ملف 089 تبقى الصفحة كما كانت
  if (r.error) throw r.error;
  const d = r.data;
  return { P: { st: d.student, levels: d.levels, enr: d.enrollments, juzP: d.juz_progress, juzT: d.juz_tests, certs: d.certificates, att: d.attendance, files: d.cert_files, stars: x.data || [] }, ctx: {
    staff: false,
    openCert: async certId => {
      const x = await sb.rpc('student_cert_file', { p_token: token, p_cert: certId });
      if (x.error || !x.data) return toast(x.error?.message || 'لا يوجد ملف لهذه الشهادة', 'warn');
      const blob = await (await fetch(x.data.data)).blob(); const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; if (!/^(application\/pdf|image\/)/.test(blob.type)) a.download = x.data.file_name || 'شهادة';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    loadCourse: async cid => {
      const x = await sb.rpc('student_course', { p_token: token, p_course: cid }); if (x.error) throw x.error;
      return { ...x.data, f1: x.data.field_names?.f1, f2: x.data.field_names?.f2 };
    },
  } };
}
/** كل ما يخص دورة واحدة، لصفحة «متابعة إنجازي» (تحديث 098) */
export async function renderStudentCourse(el, token, cid) {
  const { P, ctx } = await studentParts(token), e = P.enr.find(x => x.course_id === cid); if (!e) return;
  el.innerHTML = courseHtml(P, e, await ctx.loadCourse(cid), false);
  el.querySelector('[data-drop=tilawa]')?.setAttribute('open', '');
  bindProfile(el, P, ctx);
}
export async function renderStudentProfile(el, token) {
  el.innerHTML = '<div class="loader"></div>';
  let x; try { x = await studentParts(token); } catch (e) { el.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
  el.innerHTML = excellenceCards(x.P) + profileHtml(x.P, { staff: false });
  bindExcellenceCards(el, token);
  bindProfile(el, x.P, x.ctx);
}

/** معاينة الإدارة: دورة واحدة كما تراها الطالبة (بيانات student_view_preview) */
export function studentPreviewHtml(d, cid) {
  const p = d.profile, P = { st: p.student, levels: p.levels, enr: p.enrollments, juzP: p.juz_progress, juzT: p.juz_tests, certs: p.certificates, att: p.attendance, files: p.cert_files }, e = P.enr.find(x => x.course_id === cid);
  return `<details class="course-item pc-item" open${themeAttr(e.course_id)}><summary onclick="return false">${coverHtml(e.image, e.course_name)}<b class="pc-name">${esc(e.course_name)}</b></summary><div class="course-body">${courseHtml(P, e, { ...d.course, f1: d.course.field_names?.f1, f2: d.course.field_names?.f2 }, false)}</div></details>`;
}

// ------------------------------------------------ الصفحة المشتركة
function profileHtml(P, { staff }) {
  const { st, enr, juzP, juzT, certs, files } = P;
  enr.sort(byNewest);
  const doneJuz = new Set(juzP.filter(j => j.completed).map(j => j.juz_no));
  const passedJuz = new Set(juzT.filter(t => t.result === 'passed').map(t => t.juz_no));
  const certJuz = new Set(certs.filter(c => c.issued).map(c => c.juz_no));
  const cfiles = new Map(files.map(f => [f.certificate_id, f]));
  return `
    <div class="grid-2">
      <div class="card"><h2>البيانات الأساسية</h2><dl class="kv">
        <dt>الرقم التعريفي</dt><dd>${st.student_no}</dd>
        <dt>الاسم</dt><dd>${esc(st.full_name)}</dd>
        <dt>رقم التواصل</dt><dd dir="ltr" style="text-align:end">${esc(st.phone || '—')}</dd>
        ${staff && canEdit('students') && st.login_code !== undefined ? `<dt>🔑 رمز دخول الطالبة</dt><dd><b dir="ltr">${esc(st.login_code || '—')}</b> <button class="btn sm ghost" id="new-code" title="رمز جديد">🔄 تغيير</button></dd>
        <dt>🔒 دخول الطالبة</dt><dd id="portal-st" class="muted">…</dd>` : ''}
        <dt>تاريخ التسجيل</dt><dd>${fmtDate(st.registered_on)}</dd>
        ${staff ? `<dt>الحالة العامة</dt><dd>${stateBadge(P.state)}</dd>` : ''}
      </dl></div>
      <div class="card"><h2>ملخص المسيرة</h2>
        <div class="stats" style="grid-template-columns:repeat(3,1fr);margin-bottom:.8rem">
          <div class="stat accent"><div class="label">الدورات</div><div class="value">${enr.length}</div></div>
          <div class="stat ok"><div class="label">أجزاء منجزة</div><div class="value">${doneJuz.size}</div></div>
          <div class="stat"><div class="label">اختبارات مجتازة</div><div class="value">${passedJuz.size}</div></div>
        </div>
        ${starSummary(P, staff)}
        ${enr[0]?.current_level_name ? `<div id="pf-level" style="margin-bottom:.8rem"><b>المستوى الحالي:</b> <span class="badge info">${esc(enr[0].current_level_name)}</span> <small class="muted">من ${esc(enr[0].course_name)}</small></div>` : ''}
        <div class="juz-grid">${Array.from({ length: 30 }, (_, i) => i + 1).map(n => `<div class="juz-box ${passedJuz.has(n) ? 'passed' : doneJuz.has(n) ? 'done' : ''}" title="${esc(juzLabel(n))}${doneJuz.has(n) ? ' — أتمّته' : ''}${passedJuz.has(n) ? ' — اجتازت الاختبار' : ''}">${n}</div>`).join('')}</div>
        <div class="legend" style="margin-top:.5rem"><span><span class="juz-box done" style="padding:0 .4rem">ن</span> أتمّت الجزء</span><span><span class="juz-box passed" style="padding:0 .4rem">ن</span> اجتازت الاختبار</span></div>
        <div class="jz-summary">
          <div><b>الأجزاء المنجزة:</b> ${juzChips(doneJuz)}</div>
          <div><b>اجتازت الاختبار:</b> ${juzChips(passedJuz, 'ok')}</div>
          <div><b>الشهادات:</b> ${juzChips(certJuz, 'info')}</div>
          ${cfiles.size ? `<div><b>ملفات الشهادات:</b> ${certs.filter(c => cfiles.has(c.id)).sort((a, b) => a.juz_no - b.juz_no).map(c => `<button type="button" class="badge info clickable" data-cfile="${c.id}" title="${esc(cfiles.get(c.id).file_name)}">📄 ${esc(juzLabel(c.juz_no))}</button>`).join(' ')}</div>` : ''}
        </div>
      </div>
    </div>
    <div class="card"><div class="card-head"><h2>الدورات <small class="muted">(الأحدث أولًا — اضغطي على الدورة لعرض تفاصيلها)</small></h2></div>
      <div class="course-list pc-list" id="courses">${enr.length ? enr.map(e => `<details class="course-item pc-item" data-course="${e.course_id}" data-look="${e.course_id}"${themeAttr(e.course_id)}>
          <summary>${coverHtml(e.image, e.course_name)}<b class="pc-name">${esc(e.course_name)}</b>${coverStar(P, e)}</summary>
          <div class="course-body"><div class="loader"></div></div></details>`).join('') : emptyState('لم تُسجَّل في أي دورة بعد', 'calendar')}</div>
    </div>`;
}

function bindProfile(root, P, ctx) {
  root.addEventListener('click', e => { const b = e.target.closest('[data-cfile]'); if (b) { e.preventDefault(); ctx.openCert(b.dataset.cfile); } });
  root.querySelectorAll('details.pc-item').forEach(d => d.addEventListener('toggle', async () => {
    if (!d.open || d.dataset.loaded) return; d.dataset.loaded = '1';
    const e = P.enr.find(x => x.course_id === d.dataset.course), body = d.querySelector('.course-body');
    let C; try { C = await ctx.loadCourse(e.course_id); body.innerHTML = courseHtml(P, e, C, ctx.staff); }
    catch (err) { body.innerHTML = `<div class="alert err">${esc(err.message || String(err))}</div>`; return; }
    body.addEventListener('click', ev => {
      if (ev.target.closest('[data-lvl]')) ctx.onLevel?.(e);
      const lw = ev.target.closest('[data-lweek]'); if (lw) ctx.onLevelWeek?.(e, C.level_changes.find(x => x.id === lw.dataset.lweek));
      if (ev.target.closest('[data-st]')) ctx.onStatus?.(e);
    });
  }));
}

function courseHtml(P, e, C, staff) {
  const cid = e.course_id;
  const levelName = lid => P.levels.find(l => l.id === lid)?.name || '—';
  const a = P.att.find(x => x.course_id === cid) || {};
  const jp = P.juzP.filter(j => j.course_id === cid), jt = P.juzT.filter(j => j.course_id === cid && j.result === 'passed'), /* ما لم تجتزه لا يظهر في سجلها (تحديث 072) */ jc = P.certs.filter(j => j.course_id === cid && j.issued);
  const cfiles = new Set(P.files.map(f => f.certificate_id));
  const juzNos = [...new Set([...jp, ...jt, ...jc].map(x => x.juz_no))].sort((x, y) => x - y);
  const rch = C.reached, opts = C.options || [];
  // الطالبة ترى ما سمحت به الإدارة لهذه الدورة، والخانة الفارغة تختفي عندها إذا فُعّل ذلك (تحديث 051). الإدارة ترى الكل
  const V = staff ? null : fullView(C.view), noEmpty = !!V?.hide_empty;
  const show = (key, has) => staff || (V[key] && (has || !noEmpty));
  // سطر واحد للمستوى (تحديث 065): مستواها، وإذا انتقلت خلال الدورة فالانتقال وأسبوعه
  const moves = (C.level_changes || []).filter(x => x.from_level_id);
  const ended = e.course_status === 'finished' || (e.end_date && e.end_date < today());
  const levelLine = moves.length ? esc(levelName(moves[0].from_level_id)) + moves.map(x => ` ← <b>${esc(levelName(x.to_level_id))}</b>${x.week_no ? ` (${esc(weekLabel(x.week_no))})` : ''}`).join('') : esc(e.current_level_name || '—');
  const weekButtons = !staff || !canEdit('courses') ? '' : moves.filter(x => x.week_no !== undefined).map(x => `<button class="btn sm ghost" data-lweek="${x.id}">${icon('edit')} ${x.week_no ? 'تعديل' : 'تحديد'} أسبوع الانتقال${moves.length > 1 ? ` إلى ${esc(levelName(x.to_level_id))}` : ''}</button> `).join('');
  const levelBox = !show('level', e.current_level_name) ? '' : `
        <div class="section-title">${icon('layers')} المستوى في هذه الدورة</div>
        <dl class="kv"><dt>${ended || moves.length ? 'المستوى' : 'المستوى الحالي'}</dt><dd data-level-line>${levelLine}</dd>
          <dt>تاريخ الالتحاق</dt><dd>${fmtDate(e.enrolled_on)}</dd>
          ${e.withdrawn_on ? `<dt>تاريخ الانسحاب</dt><dd>${fmtDate(e.withdrawn_on)}</dd>` : ''}</dl>`;
  const buttons = `
        ${weekButtons}${staff && canEdit('courses') ? `<button class="btn sm secondary" data-lvl>${icon('swap')} تغيير المستوى</button> <button class="btn sm ghost" data-st>تغيير حالة المشاركة</button>` : ''}`;
  const reachedBox = !show('reached', rch) ? '' : `
        <div class="section-title">🏁 أين وصلت في نهاية الدورة</div>
        ${rch ? `<div class="alert ok" style="margin:0"><b>${esc(rch.reached)}</b> <small class="muted">${rch.teacher ? '— ' + esc(rch.teacher) : ''} · ${fmtDate(String(rch.updated_at).slice(0, 10))}</small></div>` : '<div class="muted">لم يُكتب بعد.</div>'}`;
  const tns = C.teacher_notes || []; // null قبل تنفيذ ملف 064
  const noteBox = !C.teacher_notes || !show('tnote', tns.length) ? '' : `
        <div class="section-title">💬 ملاحظة المعلمة</div>
        <div data-tnotes>${tns.length ? notesHtml(tns) : '<div class="muted">لا توجد ملاحظة.</div>'}</div>`;
  const teacherBox = tilawaHtml(C, V, opts, cid);
  // الحضور والإنجاز: سطر الأعداد، وتحته تقرير المشرفة لها وحدها (تحديث 073). جدول الاستحقاقات يبقى في صفحة «الحضور والإنجاز» فقط
  const hasAtt = ['present', 'absent_excused', 'absent_unexcused', 'cards_done'].some(k => a[k] > 0), groups = (C.groups || []).join('، ');
  const reports = (C.reports || []).map(r => ({ r, x: studentReport(r, { withdrawn: e.participation_status === 'withdrawn' }) })).filter(y => y.x);
  const line = !show('attendance', hasAtt) ? '' : `<div class="pfd-line"><span>نسبة الحضور <b>${pct(a.attendance_rate)}</b></span><span>بطاقات الإنجاز <b>${a.cards_done ?? 0} من ${a.cards_eligible ?? 0}</b></span><span>غياب بعذر <b>${a.absent_excused ?? 0}</b></span><span>غياب دون عذر <b>${a.absent_unexcused ?? 0}</b></span></div>`;
  const star = (P.stars || []).find(x => x.course_id === cid);
  const reps = reports.map(({ r, x }) => drop('📊', 'تقرير الإنجاز', (reports.length > 1 && r.name ? r.name : 'كل أسابيع الدورة') + (star ? ` · ${star.emoji} متميزة` : ''), reportHtml(x), 'report')).join('')
    || (C.reports && (staff || (V.report && !noEmpty)) ? drop('📊', 'تقرير الإنجاز', 'لم تُسجّل المشرفة رموزًا لها بعد', '', 'report') : '');
  // المجموعة أول ما يظهر، ثم المعلمة، ثم الحضور والإنجاز، ثم الأجزاء والشهادات (ترتيب طلبته)
  const groupBox = groups ? `<div style="margin-top:1rem">${drop(C.groups.map(n => C.group_icons?.[n] ? avatarHtml(C.group_icons[n], n, 38) : '🌸').join(''), 'المجموعة', groups, '', 'group')}</div>` : staff || (V.group && !noEmpty) ? `<div class="muted" style="margin-top:1rem">🌸 ${staff ? 'لم تُسجَّل في مجموعة في هذه الدورة.' : 'لم تُسجَّلي في مجموعة في هذه الدورة.'}</div>` : '';
  const attBox = !line && !reps ? '' : `
    <div class="section-title">${icon('checklist')} الحضور والإنجاز</div>${line}${reps}`;
  // تظهر فقط لمن عندها جزء أو شهادة في الدورة (طلب 073)
  const juzBox = !juzNos.length ? (staff && canEdit('juz') ? `<div class="muted" style="margin-top:1rem;font-size:.85rem">لا توجد أجزاء ولا شهادات في هذه الدورة، والخانة مخفية عن الطالبة. <a href="#/juz?course=${cid}">تسجيل إنجاز</a></div>` : '') : !show('juz', true) ? '' : `
    <div class="section-title">${icon('book')} الأجزاء والشهادات</div>
    ${drop('🎓', 'الأجزاء والشهادات', juzNos.map(n => juzLabel(n)).join('، '), `<div class="table-wrap"><table><thead><tr><th>الجزء</th><th>الإتمام</th><th>الاختبار والشهادة</th></tr></thead><tbody>
      ${juzNos.map(n => { const p = jp.find(x => x.juz_no === n), t = jt.find(x => x.juz_no === n), c = jc.find(x => x.juz_no === n);
        return `<tr><td>${esc(juzLabel(n))}</td><td>${p?.completed ? `<span class="badge ok">أتمّته</span> ${fmtDate(p.completed_on)}` : '<span class="badge grey">لم تُتمّه</span>'}</td>
        <td>${t || c ? badge(TEST_RESULTS, 'passed') : '<span class="muted">—</span>'} ${t?.score ? '· ' + esc(t.score) : ''}${c && cfiles.has(c.id) ? ` <button type="button" class="badge info clickable" data-cfile="${c.id}">📄 عرض الشهادة</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>`, 'juz')}`;
  const right = reachedBox + noteBox;
  return `
    <div class="pc-head">${courseBadge(e.course_status)} ${participationBadge(e.participation_status)}
      <small class="muted">${fmtDate(e.start_date)} — ${fmtDate(e.end_date)}</small>
      ${a.attendance_rate != null ? `<small class="muted">· الحضور ${pct(a.attendance_rate)}</small>` : ''}</div>
    ${staff && C.hidden?.length ? `<div class="alert" data-hidden>🙈 مخفي عن الطالبة في هذه الدورة: ${C.hidden.join('، ')}.${isAdmin() ? ' <a href="#/settings?tab=studentView">تعديل</a>' : ''}</div>` : ''}
    ${courseStarHtml(P, e, staff)}
    ${levelBox && right ? `<div class="grid-2" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))"><div style="min-width:0">${levelBox}${buttons}</div><div style="min-width:0">${right}</div></div>` : levelBox + right}
    ${groupBox}${teacherBox}${attBox}${juzBox}`;
}

/** خانة تنفتح بالضغط، وبدون محتوى تبقى سطرًا فقط (تحديث 073) */
const drop = (ic, title, sub, body, key) => { const head = `<span class="pfd-ic" aria-hidden="true">${ic}</span><span class="pfd-t"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>`;
  return body ? `<details class="pfd" data-drop="${key}"><summary>${head}<span class="pfd-ch" aria-hidden="true">⌄</span></summary><div class="pfd-body">${body}</div></details>` : `<div class="pfd" data-drop="${key}"><div class="pfd-head">${head}</div></div>`; };

/** ملاحظات التلاوة: مع أي معلمة وأي فترة، وبالضغط تقييمها في كل لقاء. V = null عند الإدارة */
function tilawaHtml(C, V, opts, cid) {
  const ps = V?.teacher === 'none' ? [] : C.periods || [], full = !V || V.teacher === 'full';
  const title = `<div class="section-title">${icon('user')} التلاوة</div>`;
  if (!ps.length) return !V || (V.teacher !== 'none' && !V.hide_empty) ? `${title}<div class="muted">${V ? 'لم تُوزَّعي على معلمة في هذه الدورة.' : 'لم تُوزَّع على معلمة في هذه الدورة.'}</div>` : '';
  const notes = new Map((C.week_notes || []).map(n => [`${n.period_student_id}|${n.week_no}`, n]));
  // من انتقلت أثناء الدورة: تقييماتها مع كل معلمة في خانة وحدها (تحديث 108)
  const parts = ps.flatMap(x => { const l = segments((C.moves || []).filter(y => y.ps === x.id), x); return l.map(s => ({ ...x, ...s, id: x.id, period_id: s.move ? s.pid : x.period_id, teacher_id: s.move ? s.tid : x.teacher_id })); });
  return title + parts.map(x => {
    const evs = new Map((C.week_evals || []).filter(w => w.period_student_id === x.id).map(w => [w.week_no, w]));
    const weeks = !full ? [] : [...new Set([...[...evs.values()].filter(w => ['m1_opt1_id', 'm1_opt2_id', 'm2_opt1_id', 'm2_opt2_id'].some(k => w[k] && x.has(w.week_no, k.slice(0, 2)))).map(w => w.week_no), ...[...notes.values()].filter(n => n.period_student_id === x.id && ['m1', 'm2'].some(m => n[m + '_note'] && x.has(n.week_no, m))).map(n => n.week_no)])].sort((p, q) => p - q);
    const cell = (w, m) => { if (!x.has(w, m)) return ''; const v = evs.get(w) || {}, n = notes.get(`${x.id}|${w}`)?.[m + '_note'], chips = [1, 2].map(i => opts.find(o => o.id === v[`${m}_opt${i}_id`])).filter(Boolean).map(optionChip);
      if (!V && v[m + '_copy']) chips.push('<span class="badge warn" title="على الطالبة نسخ">✍️ نسخ</span>');
      return (chips.join(' ') || (n ? '' : '—')) + (n ? `<div class="pfd-note">${esc(n)}</div>` : ''); };
    const link = !V && x.teacher_id && canOpen('teacher', x.teacher_id) ? `<div style="margin-top:.6rem"><a href="#/teacher/${x.teacher_id}?course=${cid}&period=${x.period_id}">فتح صفحة المعلمة</a></div>` : '';
    const body = weeks.length ? `<div class="table-wrap"><table data-evals><thead><tr><th>الأسبوع</th><th>اللقاء الأول</th><th>اللقاء الثاني</th></tr></thead><tbody>${weeks.map(w => `<tr><td class="num">${w}</td><td>${cell(w, 'm1')}</td><td>${cell(w, 'm2')}</td></tr>`).join('')}</tbody></table></div>` : '';
    if (x.move && !body && V) return '';
    const last = !V && x.move?.reached ? `<div style="margin-top:.6rem">🏁 آخر مقرر معها: <b>${esc(x.move.reached)}</b></div>` : '';
    const who = [`مع المعلمة ${x.teacher || '—'}`, x.period, x.time_text].filter(Boolean).join(' · ');
    return drop('📖', full ? 'ملاحظات التلاوة' : 'المعلمة', who + (full && !body ? ' · لا توجد تقييمات بعد' : ''), (body || link || last) && body + last + link, 'tilawa');
  }).join('');
}

// ------------------------------------------------ 🔒 خاص بالإدارة
/** الاختبارات التي لم تجتزها، بالدورة والجزء (تحديث 109). للمديرة والمشرفة العامة فقط: لا تظهر للطالبة ولا للمعلمة ولا للمشرفة */
function notPassedHtml({ enr, juzT }) {
  const order = new Map(enr.map((e, i) => [e.course_id, i])), name = cid => enr.find(e => e.course_id === cid)?.course_name || 'دورة سابقة';
  const list = juzT.filter(t => t.result === 'failed').sort((a, b) => (order.get(a.course_id) ?? 999) - (order.get(b.course_id) ?? 999) || a.juz_no - b.juz_no);
  const later = n => juzT.find(t => t.juz_no === n && t.result === 'passed');
  return `<div class="card" data-notpassed><h2>📝 اختبارات ما اجتازتها</h2>
    ${!list.length ? '<div class="muted">ما عندها اختبار ما اجتازته.</div>' : `<div class="stats" style="margin-bottom:.8rem"><div class="stat"><div class="label">مرات عدم الاجتياز</div><div class="value">${list.length}</div><div class="hint">في كل الدورات</div></div></div>
    <div class="table-wrap"><table><thead><tr><th>الدورة</th><th>الجزء</th><th>بعدها</th></tr></thead><tbody>
      ${list.map(t => { const p = later(t.juz_no); return `<tr><td>${esc(name(t.course_id))}</td><td>${esc(juzLabel(t.juz_no))}</td><td>${p ? `<span class="badge ok">اجتازته في ${esc(name(p.course_id))}</span>` : '<span class="badge warn">ما اجتازته إلى الآن</span>'}</td></tr>`; }).join('')}</tbody></table></div>`}</div>`;
}
async function privateTab(body, P, { state }) {
  const { st, enr } = P; const id = st.id;
  enr.sort(byNewest);
  const [allTags, noteTypes, tv, th, nt, twe, ev, jp, jt, jc, an] = await Promise.all([getTags(), getNoteTypes(),
    run(sb.from('enrollment_tags').select('*').eq('student_id', id)),
    run(sb.from('tag_history').select('*').eq('student_id', id).order('changed_at', { ascending: false }).limit(200)),
    run(sb.from('enrollment_notes').select('*').eq('student_id', id).order('note_date').order('created_at')),
    run(sb.from('teacher_week_evals').select('*').eq('student_id', id).order('week_no')).catch(() => []),
    run(sb.from('evaluations').select('course_id, notes, curriculum').eq('student_id', id)),
    run(sb.from('juz_progress').select('course_id, juz_no, notes').eq('student_id', id).not('notes', 'is', null)),
    run(sb.from('juz_tests').select('course_id, juz_no, notes').eq('student_id', id).not('notes', 'is', null)),
    run(sb.from('certificates').select('course_id, juz_no, notes').eq('student_id', id).not('notes', 'is', null)),
    loadNotes({ student_id: id, kind: 'admin' }),
  ]);
  const tagName = tid => allTags.find(t => t.id === tid)?.name || 'علامة محذوفة';
  body.innerHTML = `
    <div class="alert info">🔒 هذا التبويب لطاقم العمل فقط، وما يظهر للطالبة لما تدخل صفحتها.</div>
    <div class="card"><h2>بيانات خاصة</h2><dl class="kv">
      <dt>الحالة العامة</dt><dd>${stateBadge(state)}</dd>
      <dt>آخر الدورات</dt><dd>${state.missed ? missedText(state.missed) : enr.length ? 'مسجّلة في آخر دورة' : '—'}</dd>
      <dt>ملاحظات</dt><dd style="font-weight:400">${esc(st.notes || '—')}</dd>
    </dl></div>
    ${an?.length ? `<div class="card" data-admin-notes><h2>🔒 ملاحظات المعلمات للإدارة فقط</h2>
      ${notesHtml(enr.flatMap(e => an.filter(n => n.course_id === e.course_id).map(n => ({ ...asNote(n), course: e.course_name }))))}</div>` : ''}
    ${isAdmin() ? notPassedHtml(P) : ''}
    <div class="card"><h2>حسب الدورة <small class="muted">(الأحدث أولًا)</small></h2>
      ${enr.length ? enr.map(e => `<details class="course-item pv-course" data-course="${e.course_id}"><summary><b>${esc(e.course_name)}</b></summary><div class="course-body" data-pv="${e.course_id}"></div></details>`).join('') : emptyState('لم تُسجَّل في أي دورة بعد', 'calendar')}
    </div>`;
  const tagMaps = new Map(), notesBy = new Map();
  for (const e of enr) {
    const cid = e.course_id, box = body.querySelector(`[data-pv="${cid}"]`);
    const tags = tagsForCourse(allTags, cid, 'profile');
    tagMaps.set(cid, new Map(tv.filter(r => r.course_id === cid).map(r => [r.tag_id, r])));
    notesBy.set(cid, nt.filter(n => n.course_id === cid));
    const draw = () => {
      const hist = th.filter(h => h.course_id === cid).slice(0, 30);
      const tnotes = twe.filter(w => w.course_id === cid && (noteOf(w, 'm1') || noteOf(w, 'm2')));
      const evx = ev.find(x => x.course_id === cid);
      const jn = [...jp, ...jt, ...jc].filter(x => x.course_id === cid);
      box.innerHTML = `
        <div class="section-title">${icon('flag')} العلامات المخصصة</div>
        ${tags.length ? tagButtons(tags, tagMaps.get(cid), { studentId: id, courseId: cid }) : '<div class="muted">لا توجد علامات</div>'}
        ${hist.length ? `<details style="margin-top:.4rem"><summary class="muted" style="cursor:pointer;font-size:.82rem">سجل تغييرات العلامات (${hist.length})</summary>
          <ul style="font-size:.8rem;margin:.3rem 0;padding-inline-start:1.1rem">${hist.map(h => `<li>${esc(tagName(h.tag_id))}: ${h.new_bool ? 'تفعيل' : h.new_text ? 'القيمة «' + esc(h.new_text) + '»' : 'إلغاء'} — ${fmtDateTime(h.changed_at)}</li>`).join('')}</ul></details>` : ''}
        <div class="section-title">${icon('pen')} ملاحظات الدورة</div>
        <div data-notes-wrap>${notesBlock(notesBy.get(cid), { studentId: id, courseId: cid, noteTypes })}</div>
        <div class="section-title">👩‍🏫 ملاحظات المعلمة</div>
        ${tnotes.length ? `<div class="table-wrap"><table><thead><tr><th>الأسبوع</th><th>اللقاء الأول</th><th>اللقاء الثاني</th></tr></thead><tbody>
          ${tnotes.map(w => `<tr><td class="num">${w.week_no}</td><td style="white-space:pre-line">${esc(noteOf(w, 'm1') || '—')}</td><td style="white-space:pre-line">${esc(noteOf(w, 'm2') || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="muted">لا توجد ملاحظات.</div>'}
        ${evx?.notes || evx?.curriculum ? `<div class="section-title">${icon('star')} ملاحظات التقييم</div><dl class="kv">${evx.curriculum ? `<dt>المقرر (قديم)</dt><dd>${esc(evx.curriculum)}</dd>` : ''}${evx.notes ? `<dt>الملاحظات</dt><dd>${esc(evx.notes)}</dd>` : ''}</dl>` : ''}
        ${jn.length ? `<div class="section-title">${icon('book')} ملاحظات الأجزاء</div><ul>${jn.map(x => `<li>${esc(juzLabel(x.juz_no))}: ${esc(x.notes)}</li>`).join('')}</ul>` : ''}`;
    };
    draw();
    bindTagEvents(box, { tags, getValues: () => tagMaps.get(cid), onChange: draw });
    bindNoteEvents(box, { getNotes: () => notesBy.get(cid), noteTypes, onChange: draw });
  }
}
