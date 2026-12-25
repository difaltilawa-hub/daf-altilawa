import { sb, run, fetchAll, getCourses, canEdit, isAdmin } from '../db.js';
import { setPageCourse } from '../theme.js';
import { juzMulti, juzChips, checkedJuz, bindJuzMulti, uploadCertModal, openCertFile, juzShort, juzDate, juzDoneModal } from '../juzpick.js';
import { esc, emptyState, toast, toastError, arCompare, debounce, today, fmtDate, badge, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { loadApprovals, bannerHtml, openApprovals } from '../juzexam.js';
import { TEST_RESULTS, juzLabel } from '../constants.js';
import { normalizeName } from '../normalize.js';
import { juzOptions, bindJuzSearch } from '../components.js';
import { exportXlsx } from '../xlsx.js';
import { loadDue } from '../duetests.js';
import { courseOptions, renderAll } from './juz-all.js';

export async function render(el, { query }) {
  const courses = await getCourses();
  if (!courses.length) { el.innerHTML = `<div class="alert">لا توجد دورات بعد.</div>`; return; }
  const course = courses.find(c => c.id === query.course);
  if (!course) return renderAll(el); // بدون دورة محددة: كل الدورات (تحديث 068)
  setPageCourse(course.id);
  let enr, prog, tests, certs, due, locked, files = new Map(), teachersById = new Map();
  const load = async () => {
    let d;
    [enr, prog, tests, certs, d] = await Promise.all([
      fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status, current_level_name').eq('course_id', course.id)),
      fetchAll(() => sb.from('juz_progress').select('*').eq('course_id', course.id)),
      fetchAll(() => sb.from('juz_tests').select('*').eq('course_id', course.id)),
      fetchAll(() => sb.from('certificates').select('*').eq('course_id', course.id)),
      loadDue(course),
    ]);
    locked = d.locked;
    due = new Map(['due', 'later'].flatMap(f => d[f].map(x => [`${f}|${x.s.student_id}`, x.juz]))); // المستحقات: due في هذه الدورة، later في دورتها القادمة
    // ملفات الشهادات (بدون محتوى الملف) + أسماء المعلمات اللواتي سجّلن الإنجاز
    files = new Map();
    const cids = certs.map(c => c.id);
    for (let i = 0; i < cids.length; i += 150) for (const f of await fetchAll(() => sb.from('certificate_files').select('certificate_id, file_name').in('certificate_id', cids.slice(i, i + 150))).catch(() => [])) files.set(f.certificate_id, f);
    const tids = [...new Set(prog.map(p => p.teacher_id).filter(Boolean))];
    teachersById = new Map(tids.length ? (await run(sb.from('teachers').select('id, full_name').in('id', tids)).catch(() => [])).map(t => [t.id, t.full_name]) : []);
    enr.sort((a, b) => arCompare(a.full_name, b.full_name));
  };
  await load();
  const doneDate = (await juzDate(course)).date; // الدورة المنتهية: آخر يوم فيها (تحديث 057)
  const state = { juz: query.juz || '', q: '', filter: '', rest: false }, names = new Map(courses.map(c => [c.id, c.name]));
  const find = (arr, sid, j) => arr.find(x => x.student_id === sid && x.juz_no === +j);

  el.innerHTML = `
    <div class="page-head"><div><h1>إنجاز الأجزاء واختباراتها</h1><div class="sub">طالبات ${esc(course.name)}: من أنهت جزءًا فيها، ومن عليها اختبار فيها، ومن اختُبرت أو أخذت شهادة</div></div>
      <div class="actions"><select id="course" aria-label="الدورة" style="width:auto">${courseOptions(courses, course.id)}</select>
      ${canEdit('juz') ? '<button class="btn" id="juz-done">📖 إنجاز جزء لعدة طالبات</button>' : ''}
      <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>إنجاز الأجزاء — ${esc(course.name)}</h2></div>
    <div id="ask"></div>
    <div class="stats" id="stats" style="grid-template-columns:repeat(auto-fit,minmax(135px,1fr))"></div>
    <div class="card">
      <div class="filters">
        <div><label>بحث عن جزء (رقم أو اسم)</label><input id="juz-q" placeholder="مثال: 30 أو تبارك"></div>
        <div class="grow"><label>الجزء</label><select id="juz">${juzOptions(state.juz, 'كل الأجزاء (ملخص الدورة)')}</select></div>
        <div><label>تصفية</label><select id="filter"></select></div>
        <div class="grow"><label>بحث بالاسم</label><input type="search" id="q"></div>
      </div>
      <div id="body"></div>
    </div>`;
  bindJuzSearch(el.querySelector('#juz-q'), el.querySelector('#juz'));

  const cat = (sid, j) => {
    const p = find(prog, sid, j), t = find(tests, sid, j);
    if (!p) return 'norecord';
    if (!p.completed) return 'notdone';
    return t?.result === 'passed' ? 'done_passed' : 'done_notpassed';
  };

  // تظهر من لها شيء في هذه الدورة، والبقية مطويات تحت الجدول للتسجيل لهن
  const dueHere = sid => due.get('due|' + sid) || [], later = sid => due.get('later|' + sid) || [];
  const has = (sid, j) => [prog.filter(p => p.completed), tests.filter(t => t.result !== 'not_tested'), certs.filter(c => c.issued)].some(l => l.some(x => x.student_id === sid && (!j || x.juz_no === j))) || dueHere(sid).some(x => !j || x.n === j);
  const FILTERS = { due: ['عليهن اختبار في هذه الدورة', sid => dueHere(sid).length], done: ['أنهين جزءًا في هذه الدورة', sid => K.done.get(sid).length], passed: ['اجتزن الاختبار', sid => K.passed.get(sid).length], failed: ['لم يجتزن', sid => K.failed.get(sid).length], cert: ['عندهن شهادة', sid => K.cert.get(sid).length] };
  const JUZ_FILTERS = { done_passed: ['أنهت واجتازت'], done_notpassed: ['أنهت ولم تجتز'], notdone: ['لم تُنهِ'], norecord: ['بدون قرار'] };
  const drawFilter = () => { const F = state.juz ? JUZ_FILTERS : FILTERS; if (!F[state.filter]) state.filter = ''; el.querySelector('#filter').innerHTML = `<option value="">الكل</option>${Object.entries(F).map(([k, [l]]) => `<option value="${k}" ${k === state.filter ? 'selected' : ''}>${l}</option>`).join('')}`; };
  /** main الظاهرات، rest المطويات. table(قائمة) يرسم الجدول */
  function drawLists(list, j, table) {
    const main = state.filter ? list : list.filter(e => has(e.student_id, j)), rest = state.filter ? [] : list.filter(e => !main.includes(e)), open = state.rest || !!state.q;
    return (main.length ? table(main) : rest.length && state.q ? '' : emptyState(state.filter || state.q ? 'لا توجد طالبات مطابقة' : 'لا يوجد جزء ولا اختبار مستحق في هذه الدورة بعد'))
      + (rest.length ? `<details id="jz-rest" class="no-print" ${open ? 'open' : ''} style="margin-top:1rem"><summary style="cursor:pointer"><b>بقية طالبات الدورة (${rest.length})</b> <span class="muted">ما عندهن شي هنا. افتحيها إذا تبين تسجّلين لإحداهن</span></summary><div style="margin-top:.6rem">${table(rest)}</div></details>` : '');
  }
  const juzNames = l => l.map(x => juzShort(x.n)).join('، ');
  const stateHtml = sid => [
    ...dueHere(sid).map(x => `<div>${canEdit('juz') ? `<button type="button" class="badge warn clickable" data-ask title="فتح الموافقات لتسجيل النتيجة">📝 ${esc(juzLabel(x.n))}</button>` : `<span class="badge warn">📝 ${esc(juzLabel(x.n))}</span>`}${x.from ? `<small class="muted" style="display:block">أنهته في ${esc(names.get(x.from) || 'دورة سابقة')}</small>` : ''}</div>`),
    later(sid).length ? `<div><small class="muted" style="display:block">اختبارها في دورتها القادمة:</small><small>${esc(juzNames(later(sid)))}</small></div>` : '',
  ].join('') || '<span class="muted">—</span>';

  function drawStats() {
    const j = state.juz;
    const P = j ? prog.filter(x => x.juz_no === +j) : prog, T = j ? tests.filter(x => x.juz_no === +j) : tests, C = j ? certs.filter(x => x.juz_no === +j) : certs;
    const s = (l, v, c = '') => `<div class="stat ${c}"><div class="label">${l}</div><div class="value">${v}</div></div>`;
    el.querySelector('#stats').innerHTML = s('الطالبات في الدورة', enr.length, 'accent')
      + s('عليهن اختبار هنا', enr.filter(e => dueHere(e.student_id).some(x => !j || x.n === +j)).length, 'warn')
      + s(j ? 'أتممن الجزء' : 'أجزاء منجزة هنا', new Set(P.filter(x => x.completed).map(x => x.student_id + '|' + x.juz_no)).size, 'ok')
      + s('اجتزن الاختبار', new Set(T.filter(x => x.result === 'passed').map(x => x.student_id + '|' + x.juz_no)).size, 'ok')
      + s('لم يجتزن', T.filter(x => x.result === 'failed').length, 'err')
      + s('شهادات صادرة', C.filter(x => x.issued).length);
  }

  function drawJuz() {
    const j = +state.juz; const q = normalizeName(state.q);
    const list = enr.filter(e => (!q || normalizeName(e.full_name).includes(q)) && (!state.filter || cat(e.student_id, j) === state.filter));
    const ro = !canEdit('juz') ? 'disabled' : '';
    el.querySelector('#body').innerHTML = `<div class="alert">${esc(juzLabel(j))}: حددي لكل طالبة قرار الإتمام، ونتيجة الاختبار، وإصدار الشهادة، ثم اضغطي «حفظ» في صفها.</div>
      ${drawLists(list, j, rows => `<div class="table-wrap"><table><thead><tr><th>الطالبة</th><th>إتمام الجزء</th><th>تاريخ الإتمام</th><th>الاختبار</th><th>تاريخ الاختبار</th><th>النتيجة / ملاحظات الاختبار</th><th>الشهادة</th><th>تاريخ الإصدار</th><th>ملاحظات إضافية</th>${canEdit('juz') ? '<th></th>' : ''}</tr></thead>
      <tbody>${rows.map(e => { const p = find(prog, e.student_id, j) || {}, t = find(tests, e.student_id, j) || {}, c = find(certs, e.student_id, j) || {};
        return `<tr data-sid="${e.student_id}">
          <td style="min-width:150px"><a href="#/student/${e.student_id}">${esc(e.full_name)}</a>${e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : ''}${dueHere(e.student_id).filter(x => x.n === j).map(x => `<div><span class="badge warn">📝 عليها اختباره هنا</span>${x.from ? ` <small class="muted">أنهته في ${esc(names.get(x.from) || 'دورة سابقة')}</small>` : ''}</div>`).join('')}</td>
          <td><select class="inline-input" name="completed" ${ro}><option value="">— لم يُحدد</option><option value="1" ${p.completed === true ? 'selected' : ''}>أنهت الجزء</option><option value="0" ${p.completed === false ? 'selected' : ''}>لم تُنهِ الجزء</option></select></td>
          <td><input type="date" class="inline-input" name="completed_on" value="${esc(p.completed_on)}" ${ro}></td>
          <td><select class="inline-input" name="result" ${ro}>${Object.entries(TEST_RESULTS).map(([k, v]) => `<option value="${k}" ${(t.result || 'not_tested') === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></td>
          <td><input type="date" class="inline-input" name="tested_on" value="${esc(t.tested_on)}" ${ro}></td>
          <td><input class="inline-input" name="score" maxlength="300" value="${esc(t.score)}" ${ro}></td>
          <td><label class="check"><input type="checkbox" name="issued" ${c.issued ? 'checked' : ''} ${ro}> صدرت</label></td>
          <td><input type="date" class="inline-input" name="issued_on" value="${esc(c.issued_on)}" ${ro}></td>
          <td><input class="inline-input" name="notes" maxlength="500" value="${esc(p.notes || '')}" ${ro}></td>
          ${canEdit('juz') ? `<td><button class="btn sm" data-save>${icon('check')} حفظ</button></td>` : ''}</tr>`; }).join('')}</tbody></table></div>`)}`;
  }

  // ملخص الدورة: صف لكل طالبة، وأربع قوائم متعددة الاختيار
  const K = {
    done: { label: 'الأجزاء المنجزة', cls: '', get: sid => prog.filter(x => x.student_id === sid && x.completed).map(x => x.juz_no) },
    passed: { label: 'اجتازت الاختبار', cls: 'ok', get: sid => tests.filter(x => x.student_id === sid && x.result === 'passed').map(x => x.juz_no) },
    failed: { label: 'لم تجتز الاختبار', cls: 'err', get: sid => tests.filter(x => x.student_id === sid && x.result === 'failed').map(x => x.juz_no) },
    cert: { label: 'الشهادة', cls: 'info', get: sid => certs.filter(x => x.student_id === sid && x.issued).map(x => x.juz_no) },
  };
  function drawSummary() {
    const q = normalizeName(state.q);
    const list = enr.filter(e => (!q || normalizeName(e.full_name).includes(q)) && (!state.filter || FILTERS[state.filter][1](e.student_id)));
    const ed = canEdit('juz');
    const certCell = e => {
      const mine = certs.filter(x => x.student_id === e.student_id && x.issued && files.has(x.id));
      const fl = mine.length ? `<div class="jz-files">${mine.sort((a, b) => a.juz_no - b.juz_no).map(c => `<button type="button" class="badge info clickable" data-cfile="${c.id}" title="فتح ملف شهادة ${esc(juzLabel(c.juz_no))}">📄 ${esc(juzShort(c.juz_no))}</button>`).join(' ')}</div>` : '';
      return `${juzMulti('cert', K.cert.get(e.student_id), { cls: 'info', disabled: !ed, label: 'الشهادة — ' + e.full_name })}${fl}${ed ? `<button type="button" class="btn sm ghost" data-upcert style="margin-top:.3rem">📎 رفع شهادة</button>` : ''}`;
    };
    const doneTitle = sid => prog.filter(x => x.student_id === sid && x.completed && x.teacher_id).map(x => `${juzShort(x.juz_no)}: ${teachersById.get(x.teacher_id) || 'معلمة'}`).join('، ');
    el.querySelector('#body').innerHTML = `<div class="alert">اضغطي على أي خانة لتفتح قائمة الأجزاء، واختاري أكثر من جزء، ثم «حفظ». الأجزاء المختارة تظهر هنا وفي صفحة الطالبة. لتفاصيل جزء واحد (التواريخ والدرجة) اختاريه من قائمة «الجزء» بالأعلى.</div>
      ${drawLists(list, 0, rows => `<div class="table-wrap jz-table"><table><thead><tr><th>الطالبة</th><th>عليها اختبار</th><th>أنهتها في هذه الدورة</th><th>اجتازت الاختبار</th><th>لم تجتز الاختبار</th><th>الشهادة</th></tr></thead><tbody>
      ${rows.map(e => { const dt = doneTitle(e.student_id);
        return `<tr data-sid="${e.student_id}"><td style="min-width:110px"><a href="#/student/${e.student_id}">${esc(e.full_name)}</a>${e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : ''}</td>
          <td data-state style="min-width:165px">${stateHtml(e.student_id)}</td>
          <td style="min-width:115px" ${dt ? `title="سجّلته المعلمة — ${esc(dt)}"` : ''}>${juzMulti('done', K.done.get(e.student_id), { disabled: !ed, label: 'الأجزاء المنجزة — ' + e.full_name })}${dt ? '<div class="muted" style="font-size:.75rem">👩‍🏫 بعضها سجّلته المعلمة</div>' : ''}</td>
          <td style="min-width:115px">${juzMulti('passed', K.passed.get(e.student_id), { cls: 'ok', disabled: !ed, label: 'اجتازت الاختبار — ' + e.full_name })}</td>
          <td style="min-width:115px">${juzMulti('failed', K.failed.get(e.student_id), { cls: 'err', disabled: !ed, label: 'لم تجتز الاختبار — ' + e.full_name })}</td>
          <td style="min-width:125px">${certCell(e)}</td></tr>`; }).join('')}
      </tbody></table></div>`)}`;
  }

  // تنبيه فقط ولا يمنع، حتى تقدر الإدارة تسجّل نتائج الدورات القديمة (تحديث 070)
  const warnOrder = (sid, ns, passed = []) => {
    const x = (locked.get(sid) || []).find(y => ns.includes(y.n) && !passed.includes(y.wait));
    if (x) toast(`تنبيه: سُجّلت نتيجة ${juzLabel(x.n)} والطالبة ما اجتازت ${juzLabel(x.wait)} الذي قبله.`, 'warn', 7000);
  };

  // حفظ الاختيار المتعدد: الإضافات والحذف
  async function saveMulti(sid, kind, want) {
    const cur = new Set(K[kind].get(sid));
    const add = [...want].filter(n => !cur.has(n)), del = [...cur].filter(n => !want.has(n));
    if (!add.length && !del.length) return false;
    const base = n => ({ student_id: sid, course_id: course.id, juz_no: n });
    const admin = isAdmin();
    if (kind === 'done') {
      if (add.length) await run(sb.from('juz_progress').upsert(add.map(n => ({ ...base(n), completed: true, completed_on: find(prog, sid, n)?.completed_on || doneDate })), { onConflict: 'student_id,course_id,juz_no' }));
      for (const n of del) { const p = find(prog, sid, n); if (admin) await run(sb.from('juz_progress').delete().eq('id', p.id)); else await run(sb.from('juz_progress').update({ completed: false, completed_on: null }).eq('id', p.id)); }
    } else if (kind === 'passed' || kind === 'failed') {
      const r = kind;
      if (add.length) await run(sb.from('juz_tests').upsert(add.map(n => { const t = find(tests, sid, n); return { ...base(n), result: r, tested_on: t?.tested_on || today(), score: t?.score || null }; }), { onConflict: 'student_id,course_id,juz_no' }));
      warnOrder(sid, add, r === 'passed' ? add : []);
      for (const n of del) { const t = find(tests, sid, n); if (!t || t.result !== r) continue; if (admin && !t.score && !t.notes) await run(sb.from('juz_tests').delete().eq('id', t.id)); else await run(sb.from('juz_tests').update({ result: 'not_tested', tested_on: null }).eq('id', t.id)); }
    } else if (kind === 'cert') {
      const withFile = del.filter(n => files.has(find(certs, sid, n)?.id));
      if (withFile.length && !await confirmDialog(`الشهادة ${withFile.map(juzShort).join('، ')} فيها ملف مرفوع، وسيُحذف الملف. متابعة؟`, { danger: true, confirmText: 'حذف' })) return false;
      if (add.length) await run(sb.from('certificates').upsert(add.map(n => ({ ...base(n), issued: true, issued_on: today() })), { onConflict: 'student_id,course_id,juz_no' }));
      for (const n of del) { const c = find(certs, sid, n); if (files.has(c.id)) await run(sb.from('certificate_files').delete().eq('certificate_id', c.id)); if (admin) await run(sb.from('certificates').delete().eq('id', c.id)); else await run(sb.from('certificates').update({ issued: false, issued_on: null }).eq('id', c.id)); }
    }
    // تنبيه: اجتياز ورسوب لنفس الجزء لا يجتمعان (upsert يستبدل النتيجة)
    return true;
  }

  const draw = () => { drawStats(); drawFilter(); state.juz ? drawJuz() : drawSummary(); el.querySelector('#jz-rest')?.addEventListener('toggle', e => { if (!state.q) state.rest = e.target.open; }); };
  draw();

  // الموافقات على اختبارات المعلمات (تحديث 063)
  let asks = null;
  const drawAsk = async () => {
    const box = el.querySelector('#ask'); if (!canEdit('juz')) return;
    try { asks = await loadApprovals(course); box.innerHTML = bannerHtml(asks); } catch (err) { asks = null; box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
  };
  const openAsk = () => openApprovals({ course, data: asks, onClose: changed => { if (changed) load().then(() => { draw(); return drawAsk(); }).catch(toastError); } });
  el.querySelector('#ask').addEventListener('click', e => { if (e.target.closest('#jx-open')) openAsk(); });
  drawAsk().then(() => { if (query.tests && asks && (asks.asked.length || asks.rest.length) && el.querySelector('#ask')?.isConnected) openAsk(); });

  el.querySelector('#course').addEventListener('change', e => { location.hash = `#/juz?course=${e.target.value}`; });
  el.querySelector('#juz').addEventListener('change', e => { state.juz = e.target.value; draw(); });
  el.querySelector('#filter').addEventListener('change', e => { state.filter = e.target.value; draw(); });
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; draw(); }));

  el.querySelector('#juz-done')?.addEventListener('click', () => {
    if (!enr.length) return toast('لا توجد طالبات في هذه الدورة', 'warn');
    juzDoneModal({ students: enr.map(e => ({ student_id: e.student_id, full_name: e.full_name, withdrawn: e.participation_status === 'withdrawn' })), course, progress: prog, onSaved: async () => { await load(); draw(); } }).catch(toastError);
  });

  if (query.add) { history.replaceState(null, '', `#/juz?course=${course.id}`); el.querySelector('#juz-done')?.click(); }

  bindJuzMulti(el.querySelector('#body'));
  el.querySelector('#body').addEventListener('click', async e => {
    if (e.target.closest('[data-ask]')) return asks ? openAsk() : null;
    const cf = e.target.closest('[data-cfile]'); if (cf) return openCertFile(cf.dataset.cfile);
    const up = e.target.closest('[data-upcert]');
    if (up) { const sid = up.closest('tr').dataset.sid; return uploadCertModal({ student: enr.find(x => x.student_id === sid), courseId: course.id, certs: certs.filter(c => c.student_id === sid), files, onSaved: async () => { await load(); draw(); } }); }
    const ms = e.target.closest('[data-msave]'); if (!ms) return;
    const d = ms.closest('details.jz-ms'); const sid = d.closest('tr').dataset.sid; const kind = d.dataset.k;
    ms.disabled = true;
    try { const changed = await saveMulti(sid, kind, checkedJuz(d, 'jz-' + kind)); d.open = false; if (changed) { await load(); toast('تم الحفظ'); drawAsk(); } draw(); }
    catch (err) { toastError(err); ms.disabled = false; }
  });
  el.querySelector('#body').addEventListener('change', e => {
    const tr = e.target.closest('tr[data-sid]'); if (!tr) return;
    const f = n => tr.querySelector(`[name=${n}]`);
    if (e.target.name === 'completed' && e.target.value === '1' && !f('completed_on').value) f('completed_on').value = doneDate;
    if (e.target.name === 'result' && e.target.value !== 'not_tested' && !f('tested_on').value) f('tested_on').value = today();
    if (e.target.name === 'issued' && e.target.checked && !f('issued_on').value) f('issued_on').value = today();
  });
  el.querySelector('#body').addEventListener('click', async e => {
    const b = e.target.closest('[data-save]'); if (!b) return;
    const tr = b.closest('tr'); const sid = tr.dataset.sid; const j = +state.juz;
    const v = n => tr.querySelector(`[name=${n}]`);
    const completed = v('completed').value, result = v('result').value, issued = v('issued').checked;
    if (completed === '1' && !v('completed_on').value) return toast('حددي تاريخ إتمام الجزء', 'warn');
    if (result !== 'not_tested' && !v('tested_on').value) return toast('حددي تاريخ الاختبار', 'warn');
    if (issued && !v('issued_on').value) return toast('حددي تاريخ إصدار الشهادة', 'warn');
    if (issued && result !== 'passed') toast('تنبيه: سُجّلت الشهادة دون تسجيل اجتياز الاختبار.', 'warn');
    b.disabled = true;
    const base = { student_id: sid, course_id: course.id, juz_no: j };
    try {
      const p = find(prog, sid, j), t = find(tests, sid, j), c = find(certs, sid, j);
      if (completed === '') { if (p) await run(sb.from('juz_progress').delete().eq('id', p.id)); }
      else await run(sb.from('juz_progress').upsert({ ...base, completed: completed === '1', completed_on: completed === '1' ? v('completed_on').value : (v('completed_on').value || null), notes: v('notes').value.trim() || null }, { onConflict: 'student_id,course_id,juz_no' }));
      if (result === 'not_tested' && !v('score').value.trim()) { if (t) await run(sb.from('juz_tests').delete().eq('id', t.id)); }
      else await run(sb.from('juz_tests').upsert({ ...base, result, tested_on: v('tested_on').value || null, score: v('score').value.trim() || null }, { onConflict: 'student_id,course_id,juz_no' }));
      if (result !== 'not_tested' && result !== t?.result) warnOrder(sid, [j]);
      if (!issued) { if (c) await run(sb.from('certificates').delete().eq('id', c.id)); }
      else await run(sb.from('certificates').upsert({ ...base, issued: true, issued_on: v('issued_on').value }, { onConflict: 'student_id,course_id,juz_no' }));
      await load(); toast('تم الحفظ'); drawStats(); drawAsk();
    } catch (err) { toastError(err); }
    b.disabled = false;
  });

  el.querySelector('#exp').addEventListener('click', () => {
    const rows = [['الرقم', 'الطالبة', 'الجزء', 'الإتمام', 'تاريخ الإتمام', 'الاختبار', 'تاريخ الاختبار', 'النتيجة/ملاحظات', 'الشهادة', 'تاريخ الإصدار', 'ملاحظات']];
    const keys = new Set([...prog, ...tests, ...certs].map(x => x.student_id + '|' + x.juz_no));
    for (const k of keys) {
      const [sid, j] = k.split('|'); if (state.juz && j !== state.juz) continue;
      const e = enr.find(x => x.student_id === sid); if (!e) continue;
      const p = find(prog, sid, j), t = find(tests, sid, j), c = find(certs, sid, j);
      rows.push([e.student_no, e.full_name, +j, p ? (p.completed ? 'أنهت' : 'لم تُنهِ') : '', p?.completed_on || '', TEST_RESULTS[t?.result || 'not_tested'].label, t?.tested_on || '', t?.score || '', c?.issued ? 'صدرت' : '', c?.issued_on || '', p?.notes || '']);
    }
    exportXlsx(rows, `الأجزاء - ${course.name}`, 'الأجزاء');
  });
}
