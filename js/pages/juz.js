import { sb, run, fetchAll, getCourses, currentCourseOf, canEdit } from '../db.js';
import { esc, options, emptyState, toast, toastError, arCompare, debounce, today, fmtDate, badge } from '../ui.js';
import { icon } from '../icons.js';
import { TEST_RESULTS, juzLabel } from '../constants.js';
import { normalizeName } from '../normalize.js';
import { juzOptions, bindJuzSearch } from '../components.js';
import { exportXlsx } from '../xlsx.js';

export async function render(el, { query }) {
  const courses = await getCourses();
  if (!courses.length) { el.innerHTML = `<div class="alert">لا توجد دورات بعد.</div>`; return; }
  const course = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  let enr, prog, tests, certs;
  const load = async () => {
    [enr, prog, tests, certs] = await Promise.all([
      fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status, current_level_name').eq('course_id', course.id)),
      fetchAll(() => sb.from('juz_progress').select('*').eq('course_id', course.id)),
      fetchAll(() => sb.from('juz_tests').select('*').eq('course_id', course.id)),
      fetchAll(() => sb.from('certificates').select('*').eq('course_id', course.id)),
    ]);
    enr.sort((a, b) => arCompare(a.full_name, b.full_name));
  };
  await load();
  const state = { juz: query.juz || '', q: '', filter: '' };
  const find = (arr, sid, j) => arr.find(x => x.student_id === sid && x.juz_no === +j);

  el.innerHTML = `
    <div class="page-head"><div><h1>إنجاز الأجزاء واختباراتها</h1><div class="sub">ثلاث حالات مستقلة: إتمام الجزء، اجتياز الاختبار، إصدار الشهادة — بقرار يدوي منك</div></div>
      <div class="actions"><select id="course" style="width:auto">${options([...courses].reverse(), course.id)}</select>
      <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>إنجاز الأجزاء — ${esc(course.name)}</h2></div>
    <div class="stats" id="stats"></div>
    <div class="card">
      <div class="filters">
        <div><label>بحث عن جزء (رقم أو اسم)</label><input id="juz-q" placeholder="مثال: 30 أو تبارك"></div>
        <div class="grow"><label>الجزء</label><select id="juz">${juzOptions(state.juz, 'كل الأجزاء (ملخص الدورة)')}</select></div>
        <div><label>تصفية</label><select id="filter"><option value="">الكل</option><option value="done_passed">أنهت واجتازت</option><option value="done_notpassed">أنهت ولم تجتز</option><option value="notdone">لم تُنهِ</option><option value="norecord">بدون قرار</option></select></div>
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

  function drawStats() {
    const j = state.juz;
    const P = j ? prog.filter(x => x.juz_no === +j) : prog, T = j ? tests.filter(x => x.juz_no === +j) : tests, C = j ? certs.filter(x => x.juz_no === +j) : certs;
    const s = (l, v, c = '') => `<div class="stat ${c}"><div class="label">${l}</div><div class="value">${v}</div></div>`;
    el.querySelector('#stats').innerHTML = s('الطالبات في الدورة', enr.length, 'accent')
      + s(j ? 'أتممن الجزء' : 'إنجازات الأجزاء (دون تكرار)', new Set(P.filter(x => x.completed).map(x => x.student_id + '|' + x.juz_no)).size, 'ok')
      + s('اجتزن الاختبار', new Set(T.filter(x => x.result === 'passed').map(x => x.student_id + '|' + x.juz_no)).size, 'ok')
      + s('لم يجتزن', T.filter(x => x.result === 'failed').length, 'err')
      + s('شهادات صادرة', C.filter(x => x.issued).length);
  }

  function drawJuz() {
    const j = +state.juz; const q = normalizeName(state.q);
    const list = enr.filter(e => (!q || normalizeName(e.full_name).includes(q)) && (!state.filter || cat(e.student_id, j) === state.filter));
    const ro = !canEdit() ? 'disabled' : '';
    el.querySelector('#body').innerHTML = `<div class="alert">${esc(juzLabel(j))}: حددي لكل طالبة قرار الإتمام، ونتيجة الاختبار، وإصدار الشهادة، ثم اضغطي «حفظ» في صفها.</div>
      <div class="table-wrap"><table><thead><tr><th>الطالبة</th><th>إتمام الجزء</th><th>تاريخ الإتمام</th><th>الاختبار</th><th>تاريخ الاختبار</th><th>النتيجة / ملاحظات الاختبار</th><th>الشهادة</th><th>تاريخ الإصدار</th><th>ملاحظات إضافية</th>${canEdit() ? '<th></th>' : ''}</tr></thead>
      <tbody>${list.length ? list.map(e => { const p = find(prog, e.student_id, j) || {}, t = find(tests, e.student_id, j) || {}, c = find(certs, e.student_id, j) || {};
        return `<tr data-sid="${e.student_id}">
          <td style="min-width:150px"><a href="#/student/${e.student_id}">${esc(e.full_name)}</a>${e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : ''}</td>
          <td><select class="inline-input" name="completed" ${ro}><option value="">— لم يُحدد</option><option value="1" ${p.completed === true ? 'selected' : ''}>أنهت الجزء</option><option value="0" ${p.completed === false ? 'selected' : ''}>لم تُنهِ الجزء</option></select></td>
          <td><input type="date" class="inline-input" name="completed_on" value="${esc(p.completed_on)}" ${ro}></td>
          <td><select class="inline-input" name="result" ${ro}>${Object.entries(TEST_RESULTS).map(([k, v]) => `<option value="${k}" ${(t.result || 'not_tested') === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></td>
          <td><input type="date" class="inline-input" name="tested_on" value="${esc(t.tested_on)}" ${ro}></td>
          <td><input class="inline-input" name="score" maxlength="300" value="${esc(t.score)}" ${ro}></td>
          <td><label class="check"><input type="checkbox" name="issued" ${c.issued ? 'checked' : ''} ${ro}> صدرت</label></td>
          <td><input type="date" class="inline-input" name="issued_on" value="${esc(c.issued_on)}" ${ro}></td>
          <td><input class="inline-input" name="notes" maxlength="500" value="${esc(p.notes || '')}" ${ro}></td>
          ${canEdit() ? `<td><button class="btn sm" data-save>${icon('check')} حفظ</button></td>` : ''}</tr>`; }).join('')
        : `<tr><td colspan="10">${emptyState('لا توجد طالبات مطابقة')}</td></tr>`}</tbody></table></div>`;
  }

  function drawSummary() {
    const q = normalizeName(state.q);
    const list = enr.filter(e => !q || normalizeName(e.full_name).includes(q));
    el.querySelector('#body').innerHTML = `<div class="alert">اختاري جزءًا من القائمة لتسجيل الإتمام والاختبار والشهادة. يعرض الجدول التالي ملخص إنجازات كل طالبة في هذه الدورة.</div>
      <div class="table-wrap"><table><thead><tr><th>الطالبة</th><th>الأجزاء المنجزة</th><th>اجتازت اختبار</th><th>لم تجتز</th><th>الشهادات</th></tr></thead><tbody>
      ${list.length ? list.map(e => { const P = prog.filter(x => x.student_id === e.student_id && x.completed).map(x => x.juz_no).sort((a, b) => a - b);
        const T = tests.filter(x => x.student_id === e.student_id); const C = certs.filter(x => x.student_id === e.student_id && x.issued).map(x => x.juz_no);
        return `<tr><td><a href="#/student/${e.student_id}">${esc(e.full_name)}</a></td><td>${P.length ? P.map(n => `<span class="badge">${n}</span>`).join(' ') : '—'}</td>
          <td>${T.filter(x => x.result === 'passed').map(x => `<span class="badge ok">${x.juz_no}</span>`).join(' ') || '—'}</td>
          <td>${T.filter(x => x.result === 'failed').map(x => `<span class="badge err">${x.juz_no}</span>`).join(' ') || '—'}</td>
          <td>${C.map(n => `<span class="badge info">${n}</span>`).join(' ') || '—'}</td></tr>`; }).join('') : `<tr><td colspan="5">${emptyState('لا توجد طالبات')}</td></tr>`}
      </tbody></table></div>`;
  }
  const draw = () => { drawStats(); state.juz ? drawJuz() : drawSummary(); el.querySelector('#filter').disabled = !state.juz; };
  draw();

  el.querySelector('#course').addEventListener('change', e => { location.hash = `#/juz?course=${e.target.value}`; });
  el.querySelector('#juz').addEventListener('change', e => { state.juz = e.target.value; draw(); });
  el.querySelector('#filter').addEventListener('change', e => { state.filter = e.target.value; draw(); });
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; draw(); }));

  el.querySelector('#body').addEventListener('change', e => {
    const tr = e.target.closest('tr[data-sid]'); if (!tr) return;
    const f = n => tr.querySelector(`[name=${n}]`);
    if (e.target.name === 'completed' && e.target.value === '1' && !f('completed_on').value) f('completed_on').value = today();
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
      if (!issued) { if (c) await run(sb.from('certificates').delete().eq('id', c.id)); }
      else await run(sb.from('certificates').upsert({ ...base, issued: true, issued_on: v('issued_on').value }, { onConflict: 'student_id,course_id,juz_no' }));
      await load(); toast('تم الحفظ'); drawStats();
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
