import { sb, run, fetchAll, getLevels, getTags, getNoteTypes, getCourses, getFieldOptions, getSettings, tagsForCourse, canEdit } from '../db.js';
import { optionChip } from './teacher.js';
import { esc, fmtDate, fmtDateTime, pct, generalBadge, participationBadge, courseBadge, emptyState, badge, toastError } from '../ui.js';
import { icon } from '../icons.js';
import { ACTION_TYPES, TEST_RESULTS, juzLabel } from '../constants.js';
import { juzChips, juzShort, openCertFile } from '../juzpick.js';
import { lapsedChecker, LAPSED_BADGE } from '../lapsed.js';
import { openStudentForm, openEnrollForm, openLevelChange, openStatusChange, tagButtons, bindTagEvents, notesBlock, bindNoteEvents } from '../components.js';

export async function render(el, { id }) {
  const [stRows, levels, allTags, noteTypes, courses] = await Promise.all([
    run(sb.from('students').select('*, student_aliases(alias)').eq('id', id)), getLevels(true), getTags(), getNoteTypes(), getCourses()]);
  const st = stRows[0];
  if (!st) { el.innerHTML = '<div class="alert err">الطالبة غير موجودة</div>'; return; }
  const levelName = lid => levels.find(l => l.id === lid)?.name || '—';

  const [enr, juzP, juzT, certs, actions, att] = await Promise.all([
    run(sb.from('v_enrollments').select('*').eq('student_id', id)),
    run(sb.from('juz_progress').select('*').eq('student_id', id)),
    run(sb.from('juz_tests').select('*').eq('student_id', id)),
    run(sb.from('certificates').select('*').eq('student_id', id)),
    run(sb.from('student_actions').select('*, courses(name)').eq('student_id', id).order('action_date', { ascending: false }).order('created_at', { ascending: false })),
    run(sb.from('v_attendance_summary').select('*').eq('student_id', id)),
  ]);
  enr.sort((a, b) => (a.start_date || a.enrolled_on || '').localeCompare(b.start_date || b.enrolled_on || '') || a.course_no - b.course_no);

  // ملفات الشهادات (تحديث 014) — بدون محتوى الملف
  const cfiles = new Map((await run(sb.from('certificate_files').select('certificate_id, file_name').eq('student_id', id)).catch(() => [])).map(f => [f.certificate_id, f]));
  const failedJuz = new Set(juzT.filter(t => t.result === 'failed').map(t => t.juz_no));
  const doneJuz = new Set(juzP.filter(j => j.completed).map(j => j.juz_no));
  const passedJuz = new Set(juzT.filter(t => t.result === 'passed').map(t => t.juz_no));
  const certJuz = new Set(certs.filter(c => c.issued).map(c => c.juz_no));
  const isLapsedSt = lapsedChecker(courses)(enr.map(e => e.course_id), st.general_status);
  const notEnrolled = courses.filter(c => !enr.some(e => e.course_id === c.id));

  el.innerHTML = `
    <div class="page-head">
      <div><h1>${esc(st.full_name)}</h1><div class="sub">الرقم التعريفي: <b>${st.student_no}</b> · ${generalBadge(st.general_status)}${isLapsedSt ? ' ' + LAPSED_BADGE : ''}</div></div>
      <div class="actions">
        ${canEdit() ? `<button class="btn secondary" id="edit">${icon('edit')} تعديل البيانات</button>` : ''}
        ${canEdit() && notEnrolled.length ? `<select id="enroll-course" style="width:auto">${'<option value="">تسجيل في دورة...</option>' + notEnrolled.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>` : ''}
        <a class="btn ghost" href="#/reports?type=journey&student=${id}">${icon('printer')} تقرير المسيرة</a>
      </div>
    </div>
    <div class="grid-2">
      <div class="card"><h2>البيانات الأساسية</h2><dl class="kv">
        <dt>الرقم التعريفي</dt><dd>${st.student_no}</dd>
        <dt>الاسم</dt><dd>${esc(st.full_name)}</dd>
        ${st.student_aliases?.length ? `<dt>صيغ أخرى للاسم</dt><dd>${st.student_aliases.map(a => esc(a.alias)).join('، ')}</dd>` : ''}
        <dt>رقم التواصل</dt><dd dir="ltr" style="text-align:end">${esc(st.phone || '—')}</dd>
        ${canEdit() && st.login_code !== undefined ? `<dt>🔑 رمز دخول الطالبة</dt><dd><b dir="ltr">${esc(st.login_code || '—')}</b> <button class="btn sm ghost" id="new-code" title="رمز جديد">🔄 تغيير</button></dd>
        <dt>🔒 دخول الطالبة</dt><dd id="portal-st" class="muted">…</dd>` : ''}
        <dt>تاريخ التسجيل</dt><dd>${fmtDate(st.registered_on)}</dd>
        <dt>الحالة العامة</dt><dd>${generalBadge(st.general_status)}${isLapsedSt ? ' ' + LAPSED_BADGE : ''}</dd>
        ${st.notes ? `<dt>ملاحظات</dt><dd style="font-weight:400">${esc(st.notes)}</dd>` : ''}
      </dl></div>
      <div class="card"><h2>ملخص المسيرة</h2>
        <div class="stats" style="grid-template-columns:repeat(3,1fr);margin-bottom:.8rem">
          <div class="stat accent"><div class="label">الدورات</div><div class="value">${enr.length}</div></div>
          <div class="stat ok"><div class="label">أجزاء منجزة</div><div class="value">${doneJuz.size}</div></div>
          <div class="stat"><div class="label">اختبارات مجتازة</div><div class="value">${passedJuz.size}</div></div>
        </div>
        <div class="juz-grid">${Array.from({ length: 30 }, (_, i) => i + 1).map(n => `<div class="juz-box ${passedJuz.has(n) ? 'passed' : doneJuz.has(n) ? 'done' : ''}" title="${esc(juzLabel(n))}${doneJuz.has(n) ? ' — أتمّته' : ''}${passedJuz.has(n) ? ' — اجتازت الاختبار' : ''}${certJuz.has(n) ? ' — صدرت الشهادة' : ''}">${n}${certJuz.has(n) ? '★' : ''}</div>`).join('')}</div>
        <div class="legend" style="margin-top:.5rem"><span><span class="juz-box done" style="padding:0 .4rem">ن</span> أتمّت الجزء</span><span><span class="juz-box passed" style="padding:0 .4rem">ن</span> اجتازت الاختبار</span><span>★ صدرت الشهادة</span></div>
        <div class="jz-summary">
          <div><b>الأجزاء المنجزة:</b> ${juzChips(doneJuz)}</div>
          <div><b>اجتازت الاختبار:</b> ${juzChips(passedJuz, 'ok')}</div>
          <div><b>لم تجتز الاختبار:</b> ${juzChips(failedJuz, 'err')}</div>
          <div><b>الشهادات:</b> ${juzChips(certJuz, 'info')}</div>
          ${cfiles.size ? `<div><b>ملفات الشهادات:</b> ${certs.filter(c => cfiles.has(c.id)).sort((a, b) => a.juz_no - b.juz_no).map(c => `<button type="button" class="badge info clickable" data-cfile="${c.id}" title="${esc(cfiles.get(c.id).file_name)}">📄 شهادة الجزء ${esc(juzShort(c.juz_no))}</button>`).join(' ')}</div>` : ''}
        </div>
      </div>
    </div>
    <div class="card"><div class="card-head"><h2>الدورات التي شاركت فيها <small class="muted">(مرتبة زمنيًا — اضغطي على الدورة لعرض تفاصيلها)</small></h2></div>
      <div class="course-list" id="courses">${enr.length ? enr.map(e => {
        const a = att.find(x => x.course_id === e.course_id);
        return `<details class="course-item" data-course="${e.course_id}">
          <summary><b>${esc(e.course_name)}</b> ${courseBadge(e.course_status)} ${participationBadge(e.participation_status)}
            <span class="badge info">${esc(e.current_level_name || '—')}</span>
            <small class="muted">${fmtDate(e.start_date)} — ${fmtDate(e.end_date)}</small>
            ${a?.attendance_rate != null ? `<small class="muted">· الحضور ${pct(a.attendance_rate)}</small>` : ''}</summary>
          <div class="course-body"><div class="loader"></div></div></details>`;
      }).join('') : emptyState('لم تُسجَّل في أي دورة بعد', 'calendar')}</div>
    </div>
    <div class="card"><h2>📜 سجل الطالبة <small class="muted">(التحاق، استمرار، توقف، عودة، انسحاب، انتقال مستوى)</small></h2>
      ${actions.length ? `<ul class="timeline">${actions.map(a => `<li><div><b>${esc(ACTION_TYPES[a.action_type])}</b> ${a.courses ? `— ${esc(a.courses.name)}` : ''} ${a.details ? `<small>(${esc(a.details)})</small>` : ''}</div>
        <div class="t-date">${fmtDate(a.action_date)}${a.note ? ` · ${esc(a.note)}` : ''}</div></li>`).join('')}</ul>` : emptyState('لا توجد إجراءات', 'history')}
    </div>`;

  if (!window.__cfBound) { window.__cfBound = true; document.addEventListener('click', e => { const b = e.target.closest('[data-cfile]'); if (b && location.hash.startsWith('#/student/')) openCertFile(b.dataset.cfile); }); }
  el.querySelector('#edit')?.addEventListener('click', () => openStudentForm(st, () => render(el, { id })));
  if (el.querySelector('#portal-st')) (async () => {
    const box = el.querySelector('#portal-st');
    try { const { data: at, error } = await sb.rpc('student_portal_status', { p_student: id }); if (error) throw error;
      box.innerHTML = at ? `أنشأت كلمة سر (${fmtDateTime(at)}) <button class="btn sm ghost" id="pw-reset">إعادة تعيين كلمة السر</button>` : 'لم تُنشئ كلمة سر بعد — تدخل برقمها ورمز الدخول';
      box.querySelector('#pw-reset')?.addEventListener('click', async () => { try { const { error: e2 } = await sb.rpc('student_reset_password', { p_student: id }); if (e2) throw e2; render(el, { id }); } catch (e) { toastError(e); } });
    } catch { box.textContent = '—'; }
  })();
  el.querySelector('#new-code')?.addEventListener('click', async () => {
    const code = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    try { await run(sb.from('students').update({ login_code: code }).eq('id', id)); render(el, { id }); } catch (e) { toastError(e); }
  });
  el.querySelector('#enroll-course')?.addEventListener('change', e => {
    const c = courses.find(x => x.id === e.target.value); e.target.value = '';
    if (c) openEnrollForm({ course: c, student: st, onSaved: () => render(el, { id }) });
  });

  // تحميل تفاصيل الدورة عند فتحها فقط
  el.querySelectorAll('details.course-item').forEach(d => d.addEventListener('toggle', () => {
    if (d.open && !d.dataset.loaded) { d.dataset.loaded = '1'; loadCourse(d, enr.find(e => e.course_id === d.dataset.course)); }
  }));

  async function loadCourse(d, e) {
    const body = d.querySelector('.course-body');
    const cid = e.course_id;
    // قسم المعلمات (تحديث 002) — لا يتعطل الملف إن لم يُنفَّذ التحديث بعد
    const [fopts, sets, ps, twe, rch] = await Promise.all([getFieldOptions().catch(() => []), getSettings(),
      run(sb.from('period_students').select('*, teacher_periods(name, time_text, teacher_id, teachers(full_name))').eq('student_id', id).eq('course_id', e.course_id)).catch(() => []),
      run(sb.from('teacher_week_evals').select('*').eq('student_id', id).eq('course_id', e.course_id).order('week_no')).catch(() => []),
      run(sb.from('course_reached').select('reached, updated_at, teachers(full_name)').eq('student_id', id).eq('course_id', e.course_id)).catch(() => [])]);
    // صف لكل أسبوع فيه تقييم (تحديث 013)
    const psWeeks = ps.flatMap(x => { const ws = twe.filter(w => w.period_student_id === x.id); return ws.length ? ws.map(w => ({ x, w })) : [{ x, w: null }]; });
    const [lc, ev, tv, th, nt, reqs, at] = await Promise.all([
      run(sb.from('level_changes').select('*').eq('student_id', id).eq('course_id', cid).order('changed_on').order('created_at')),
      run(sb.from('evaluations').select('*').eq('student_id', id).eq('course_id', cid)),
      run(sb.from('enrollment_tags').select('*').eq('student_id', id).eq('course_id', cid)),
      run(sb.from('tag_history').select('*').eq('student_id', id).eq('course_id', cid).order('changed_at', { ascending: false }).limit(30)),
      run(sb.from('enrollment_notes').select('*').eq('student_id', id).eq('course_id', cid).order('note_date').order('created_at')),
      run(sb.from('course_requirements').select('*').eq('course_id', cid).order('week_no').order('sort_order')),
      run(sb.from('attendance').select('*').eq('student_id', id).eq('course_id', cid)),
    ]);
    const tags = tagsForCourse(allTags, cid, 'profile');
    const tagMap = new Map(tv.map(r => [r.tag_id, r]));
    const evl = ev[0];
    const a = att.find(x => x.course_id === cid) || {};
    const attMap = new Map(at.map(r => [r.requirement_id, r]));
    const jp = juzP.filter(j => j.course_id === cid), jt = juzT.filter(j => j.course_id === cid), jc = certs.filter(j => j.course_id === cid);
    const juzNos = [...new Set([...jp, ...jt, ...jc].map(x => x.juz_no))].sort((x, y) => x - y);
    const courseActions = actions.filter(x => x.course_id === cid);
    const tagName = tid => allTags.find(t => t.id === tid)?.name || 'علامة محذوفة';

    const draw = () => {
      body.innerHTML = `
      <div class="grid-2">
        <div>
          <div class="section-title">${icon('layers')} المستوى في هذه الدورة</div>
          <dl class="kv"><dt>المستوى الحالي</dt><dd>${esc(e.current_level_name || '—')}</dd>
            <dt>عند بداية الدورة</dt><dd>${esc(levelName(e.start_level_id))}</dd>
            <dt>عند نهاية الدورة</dt><dd>${esc(levelName(e.end_level_id))}</dd>
            <dt>تاريخ الالتحاق</dt><dd>${fmtDate(e.enrolled_on)}</dd>
            ${e.withdrawn_on ? `<dt>تاريخ الانسحاب</dt><dd>${fmtDate(e.withdrawn_on)}</dd>` : ''}</dl>
          <div class="section-title">${icon('swap')} سجل انتقالات المستوى</div>
          <ul class="timeline">${lc.map(x => `<li><div>${x.from_level_id ? `${esc(levelName(x.from_level_id))} ← <b>${esc(levelName(x.to_level_id))}</b>` : `المستوى الأولي: <b>${esc(levelName(x.to_level_id))}</b>`}</div>
            <div class="t-date">${fmtDate(x.changed_on)}${x.note && x.note !== 'المستوى الأولي' ? ' · ' + esc(x.note) : ''}</div></li>`).join('')}</ul>
          ${canEdit() ? `<button class="btn sm secondary" data-lvl>${icon('swap')} تغيير المستوى</button> <button class="btn sm ghost" data-st>تغيير حالة المشاركة</button>` : ''}
        </div>
        <div>
          <div class="section-title">🏁 أين وصلت في نهاية الدورة</div>
          ${rch[0] ? `<div class="alert ok" style="margin:0"><b>${esc(rch[0].reached)}</b> <small class="muted">${rch[0].teachers?.full_name ? '— ' + esc(rch[0].teachers.full_name) : ''} · ${fmtDate(rch[0].updated_at.slice(0, 10))}</small></div>` : '<div class="muted">لم تكتبه المعلمة بعد</div>'}
          <div class="section-title">${icon('star')} التقييم والمقرر</div>
          ${evl ? `<dl class="kv"><dt>المستوى عند التقييم</dt><dd>${esc(levelName(evl.level_id))}</dd>${evl.curriculum ? `<dt>المقرر (قديم)</dt><dd>${esc(evl.curriculum)}</dd>` : ''}
            <dt>حالة التلاوة</dt><dd>${esc(evl.recitation_status || '—')}</dd><dt>اللحون الجلية</dt><dd>${esc(evl.clear_errors || '—')}</dd>
            <dt>نوع اللحن</dt><dd>${esc(evl.error_type || '—')}</dd><dt>مواضع اللحن</dt><dd>${esc(evl.error_positions || '—')}</dd>
            <dt>الملاحظات</dt><dd>${esc(evl.notes || '—')}</dd><dt>التوصية</dt><dd>${esc(evl.recommendation || '—')}</dd>
            <dt>تاريخ التقييم</dt><dd>${fmtDate(evl.evaluated_on)}</dd></dl>` : `<div class="muted">لا يوجد تقييم مسجل. <a href="#/evaluations?course=${cid}">تسجيل تقييم</a></div>`}
          <div class="section-title">${icon('flag')} العلامات المخصصة في هذه الدورة</div>
          ${tags.length ? tagButtons(tags, tagMap, { studentId: id, courseId: cid }) : '<div class="muted">لا توجد علامات</div>'}
          ${th.length ? `<details style="margin-top:.4rem"><summary class="muted" style="cursor:pointer;font-size:.82rem">سجل تغييرات العلامات (${th.length})</summary>
            <ul style="font-size:.8rem;margin:.3rem 0;padding-inline-start:1.1rem">${th.map(h => `<li>${esc(tagName(h.tag_id))}: ${h.new_bool ? 'تفعيل' : h.new_text ? 'القيمة «' + esc(h.new_text) + '»' : 'إلغاء'} — ${fmtDateTime(h.changed_at)}</li>`).join('')}</ul></details>` : ''}
        </div>
      </div>
      <div class="section-title">${icon('user')} المعلمة والفترة في هذه الدورة</div>
      ${ps.length ? `<div class="table-wrap"><table><thead><tr><th rowspan="2">المعلمة</th><th rowspan="2">الفترة</th><th rowspan="2">الأسبوع</th>${['اللقاء الأول', 'اللقاء الثاني'].map(l => `<th colspan="3" style="text-align:center">${l}</th>`).join('')}</tr>
        <tr>${[1, 2].map(() => `<th>${esc(sets.teacher_field1_name || 'القائمة 1')}</th><th>${esc(sets.teacher_field2_name || 'القائمة 2')}</th><th>ملاحظات</th>`).join('')}</tr></thead><tbody>
        ${psWeeks.map(({ x, w }) => `<tr><td><a href="#/teacher/${x.teacher_periods?.teacher_id}?course=${cid}&period=${x.period_id}">${esc(x.teacher_periods?.teachers?.full_name)}</a></td><td>${esc(x.teacher_periods?.name)}${x.teacher_periods?.time_text ? ` <small>(${esc(x.teacher_periods.time_text)})</small>` : ''}</td>
          <td class="num">${w ? w.week_no : '—'}</td>${['m1', 'm2'].map(m => `<td>${optionChip(fopts.find(o => o.id === w?.[m + '_opt1_id']))}</td><td>${optionChip(fopts.find(o => o.id === w?.[m + '_opt2_id']))}</td><td>${esc(w?.[m + '_note'] || '—')}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>` : '<div class="muted">لم تُوزَّع على معلمة في هذه الدورة.</div>'}
      <div class="section-title">${icon('pen')} ملاحظات هذه الدورة</div>
      <div data-notes-wrap>${notesBlock(nt, { studentId: id, courseId: cid, noteTypes })}</div>
      <div class="section-title">${icon('checklist')} الحضور والإنجاز</div>
      <div class="legend" style="margin-bottom:.4rem"><span>حاضرة/منجزة: <b>${a.present ?? 0}</b></span><span>غياب بعذر: <b>${a.absent_excused ?? 0}</b></span><span>غياب دون عذر: <b>${a.absent_unexcused ?? 0}</b></span>
        <span>بطاقات الإنجاز: <b>${a.cards_done ?? 0}/${a.cards_eligible ?? 0}</b></span><span>نسبة الحضور: <b>${pct(a.attendance_rate)}</b></span><span>غير مسجّل: <b>${a.unrecorded ?? 0}</b></span></div>
      <div class="table-wrap"><table class="att-table"><thead><tr><th>الأسبوع</th>${[...new Set(reqs.map(r => r.week_no))].length ? '' : ''}<th>الاستحقاقات</th></tr></thead><tbody>
        ${[...new Set(reqs.map(r => r.week_no))].map(w => `<tr><td>الأسبوع ${w}</td><td style="text-align:start">${reqs.filter(r => r.week_no === w).map(r => {
          const x = attMap.get(r.id); const locked = e.withdrawn_on && r.due_date && r.due_date > e.withdrawn_on;
          const cls = locked ? 'locked' : !x ? '' : x.status === 'followup' ? 'followup' : x.status === 'present' ? 'present' : x.excuse === 'excused' ? 'excused' : 'unexcused';
          const t = locked ? 'بعد الانسحاب' : !x ? 'غير مسجل' : x.status === 'followup' ? 'غياب تابع' : x.status === 'present' ? (x.note === 'إنجاز ناقص' ? 'منجزة (ناقص)' : 'حاضرة/منجزة') : x.excuse === 'excused' ? 'غائبة بعذر' : 'غائبة دون عذر';
          return `<span class="badge ${cls === 'present' ? 'ok' : cls === 'excused' ? 'warn' : cls === 'unexcused' ? 'err' : 'grey'}" style="margin:2px">${esc(r.title)}: ${t}</span>`;
        }).join('')}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="section-title">${icon('book')} الأجزاء والاختبارات والشهادات في هذه الدورة</div>
      ${juzNos.length ? `<div class="table-wrap"><table><thead><tr><th>الجزء</th><th>الإتمام</th><th>الاختبار</th><th>الشهادة</th><th>ملاحظات</th></tr></thead><tbody>
        ${juzNos.map(n => { const p = jp.find(x => x.juz_no === n), t = jt.find(x => x.juz_no === n), c = jc.find(x => x.juz_no === n);
          return `<tr><td>${esc(juzLabel(n))}</td><td>${p?.completed ? `<span class="badge ok">أتمّته</span> ${fmtDate(p.completed_on)}` : '<span class="badge grey">لم تُتمّه</span>'}</td>
          <td>${t ? `${badge(TEST_RESULTS, t.result)} ${t.tested_on ? fmtDate(t.tested_on) : ''} ${t.score ? '· ' + esc(t.score) : ''}` : '<span class="badge grey">لم تختبر</span>'}</td>
          <td>${c?.issued ? `<span class="badge ok">صدرت</span> ${fmtDate(c.issued_on)}${cfiles.has(c.id) ? ` <button type="button" class="badge info clickable" data-cfile="${c.id}">📄 عرض الشهادة</button>` : ''}` : '<span class="badge grey">لم تصدر</span>'}</td>
          <td>${esc([p?.notes, t?.notes, c?.notes].filter(Boolean).join(' | ') || '—')}</td></tr>`; }).join('')}
      </tbody></table></div>` : '<div class="muted">لا توجد سجلات أجزاء في هذه الدورة. <a href="#/juz?course=' + cid + '">تسجيل إنجاز</a></div>'}
      <div class="section-title">${icon('history')} إجراءات هذه الدورة</div>
      ${courseActions.length ? `<ul class="timeline">${courseActions.map(x => `<li><b>${esc(ACTION_TYPES[x.action_type])}</b> ${x.details ? `<small>(${esc(x.details)})</small>` : ''}<div class="t-date">${fmtDate(x.action_date)}${x.note ? ' · ' + esc(x.note) : ''}</div></li>`).join('')}</ul>` : '<div class="muted">—</div>'}`;
    };
    draw();
    bindTagEvents(body, { tags, getValues: () => tagMap, onChange: draw });
    bindNoteEvents(body, { getNotes: () => nt, noteTypes, onChange: draw });
    body.addEventListener('click', ev => {
      if (ev.target.closest('[data-lvl]')) openLevelChange({ enrollment: e, onSaved: () => render(el, { id }) });
      if (ev.target.closest('[data-st]')) openStatusChange({ enrollment: e, onSaved: () => render(el, { id }) });
    });
  }
}
