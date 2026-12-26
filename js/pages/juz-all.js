// إنجاز الأجزاء في كل الدورات (تحديث 068): صف لكل طالبة عندها جزء أو اختبار أو شهادة، وبجانب كل جزء دورته وحالته، ويُحذف من مكانه.
import { sb, run, fetchAll, getCourses, currentCourseOf, canEdit, isAdmin } from '../db.js';
import { esc, options, emptyState, toast, toastError, arCompare, debounce, fmtDate, modal } from '../ui.js';
import { icon } from '../icons.js';
import { TEST_RESULTS, juzLabel } from '../constants.js';
import { normalizeName } from '../normalize.js';
import { juzOptions, bindJuzSearch } from '../components.js';
import { exportXlsx } from '../xlsx.js';
import { openCertFile } from '../juzpick.js';
import { courseSequence } from '../lapsed.js';
import { dueOf, juzPaths, testOrder } from '../duetests.js';

export const ALL = 'all';
export const courseOptions = (courses, selected) => `<option value="${ALL}" ${selected === ALL ? 'selected' : ''}>كل الدورات</option>${options([...courses].reverse(), selected)}`;

const inChunks = async (ids, get) => { const out = []; for (let i = 0; i < ids.length; i += 150) out.push(...await fetchAll(() => get(ids.slice(i, i + 150)))); return out; };

/** [{ id, name, no, juz: [{ n, done, tests, certs, state, dueIn, wait, off }] }]. wait: جزء يلزم اجتيازه قبله، off: من مسارها القديم (تحديث 070). state: passed اجتازت، due اختبارها في دورة مسجّلة فيها الآن (dueIn)، next في دورتها القادمة */
async function loadAll(courses) {
  const q = (t, c, f) => fetchAll(() => f(sb.from(t).select(c)).order('id'));
  const open = courses.filter(c => c.status !== 'finished').map(c => c.id);
  const [seq, prog, tests, certs, enr] = await Promise.all([courseSequence(),
    q('juz_progress', '*', x => x.eq('completed', true)), q('juz_tests', '*', x => x.neq('result', 'not_tested')), q('certificates', '*', x => x.eq('issued', true)),
    open.length ? fetchAll(() => sb.from('v_enrollments').select('student_id, course_id, full_name, participation_status').in('course_id', open).order('course_id').order('student_id')) : []]);
  const sids = [...new Set([...prog, ...tests, ...certs].map(x => x.student_id))], tids = [...new Set(prog.map(p => p.teacher_id).filter(Boolean))];
  const [students, files, teachers] = await Promise.all([inChunks(sids, ids => sb.from('students').select('id, full_name, student_no').in('id', ids).order('id')),
    inChunks(certs.map(c => c.id), ids => sb.from('certificate_files').select('certificate_id').in('certificate_id', ids).order('certificate_id')).catch(() => []),
    inChunks(tids, ids => sb.from('teachers').select('id, full_name').in('id', ids).order('id')).catch(() => [])]);
  const hasFile = new Set(files.map(f => f.certificate_id)), tName = new Map(teachers.map(t => [t.id, t.full_name])), rn = new Map(seq.map(s => [s.course_id, s.rn])), at = id => rn.get(id) ?? Infinity;
  const dueIn = new Map(); // طالبة|جزء ← أقرب دورة غير منتهية عليها اختباره فيها
  for (const id of open.sort((a, b) => at(a) - at(b))) for (const x of dueOf(id, enr.filter(e => e.course_id === id), { prog, tests, certs, rn }).due) for (const j of x.juz) { const k = `${x.s.student_id}|${j.n}`; if (!dueIn.has(k)) dueIn.set(k, id); }
  const by = new Map(students.map(s => [s.id, { id: s.id, name: s.full_name, no: s.student_no, juz: new Map() }]));
  const put = (f, x) => { const s = by.get(x.student_id); if (!s) return; if (!s.juz.has(x.juz_no)) s.juz.set(x.juz_no, { n: x.juz_no, done: [], tests: [], certs: [] }); s.juz.get(x.juz_no)[f].push(x); };
  prog.forEach(p => put('done', { ...p, teacher: tName.get(p.teacher_id) })); tests.forEach(t => put('tests', t)); certs.forEach(c => put('certs', { ...c, file: hasFile.has(c.id) }));
  const byCourse = (a, b) => at(a.course_id) - at(b.course_id);
  const isPassed = j => j.certs.length > 0 || j.tests.some(t => t.result === 'passed');
  return [...by.values()].map(s => { const ns = [...s.juz.keys()], recs = [...s.juz.values()].flatMap(j => [...j.done, ...j.tests, ...j.certs]);
   const order = new Map(testOrder(recs, new Set(ns.filter(n => !isPassed(s.juz.get(n)))), at).map(o => [o.n, o]));
   return { ...s, juz: juzPaths(ns).flat().map(n => s.juz.get(n)).map(j => {
    const k = `${s.id}|${j.n}`, passed = isPassed(j);
    ['done', 'tests', 'certs'].forEach(f => j[f].sort(byCourse));
    return { ...j, state: passed ? 'passed' : dueIn.has(k) ? 'due' : 'next', dueIn: dueIn.get(k) || null, wait: order.get(j.n)?.wait || null, off: !!order.get(j.n)?.off };
  }) }; }).sort((a, b) => arCompare(a.name, b.name));
}

/** نتائج الجزء حسب الدورة: الاجتياز والشهادة في الدورة نفسها شيء واحد، وما لم تجتزه لا يُعرض إلا في نافذة الحذف (تحديث 072). [{ course_id, passed, test, cert, file }] */
const results = j => {
  const by = new Map(); for (const [f, l] of [['test', j.tests], ['cert', j.certs]]) for (const x of l) by.set(x.course_id, { ...by.get(x.course_id), course_id: x.course_id, [f]: x });
  return [...by.values()].map(x => ({ ...x, passed: !!x.cert || x.test?.result === 'passed', file: x.cert?.file ? x.cert.id : null }));
};

/** نافذة حذف جزء من طالبة: كل ما سُجّل له ودورته، وتختار ما يُحذف */
function openRemove({ s, j, nameOf, onSaved }) {
  const items = [...j.done.map(x => ['juz_progress', x, 'إنجاز الجزء', x.completed_on]), ...results(j).map(x => ['juz_tests', x, x.passed ? `اجتياز الاختبار والشهادة${x.file ? ' (مع ملفها)' : ''}` : `اختبار: ${TEST_RESULTS[x.test.result].label}`])];
  const m = modal({ title: `حذف ${juzLabel(j.n)}`,
    body: `<p style="margin-top:0"><b>${esc(s.name)}</b><br>${items.length > 1 ? 'اختاري ما تريدين حذفه:' : 'سيُحذف هذا التسجيل:'}</p>${items.map(([, x, label, d], i) => `<label class="check" style="display:flex;gap:.5rem;padding:.5rem 0"><input type="checkbox" name="jr" value="${i}" ${items.length === 1 ? 'checked' : ''}><span><b>${esc(label)}</b> — ${esc(nameOf(x.course_id))}${d ? ` <small class="muted">${fmtDate(d)}</small>` : ''}${x.teacher ? ` <small class="muted">سجّلته المعلمة ${esc(x.teacher)}</small>` : ''}</span></label>`).join('')}
      <div class="muted" style="font-size:.85rem">إذا حذفتِ شيئًا بالخطأ، ارجعيه من زر «تراجع».</div>`,
    foot: '<button class="btn danger" id="jr-ok">حذف</button><button class="btn ghost" data-close>إلغاء</button>' });
  const ok = m.el.querySelector('#jr-ok'), picked = () => [...m.el.querySelectorAll('[name=jr]:checked')].map(i => items[+i.value]);
  const sync = () => { ok.disabled = !picked().length; }; sync(); m.el.addEventListener('change', sync);
  ok.addEventListener('click', async () => {
    ok.disabled = true;
    const clear = { juz_progress: { completed: false, completed_on: null }, juz_tests: { result: 'not_tested', tested_on: null }, certificates: { issued: false, issued_on: null } };
    try {
      for (const [t, x] of picked().flatMap(([t, x]) => t === 'juz_tests' ? [['juz_tests', x.test], ['certificates', x.cert]].filter(y => y[1]) : [[t, x]])) {
        if (x.file) await run(sb.from('certificate_files').delete().eq('certificate_id', x.id));
        await run(isAdmin() ? sb.from(t).delete().eq('id', x.id) : sb.from(t).update(clear[t]).eq('id', x.id)); // الحذف النهائي للمديرة، وغيرها يُلغى التسجيل
      }
      toast('تم الحذف'); m.close();
    } catch (err) { toastError(err); sync(); }
    await onSaved();
  });
}

export async function renderAll(el) {
  const courses = await getCourses(), names = new Map(courses.map(c => [c.id, c.name])), nameOf = id => names.get(id) || 'دورة';
  let data = await loadAll(courses);
  const st = { juz: '', q: '', filter: '' }, ed = canEdit('juz');
  el.innerHTML = `
    <div class="page-head"><div><h1>إنجاز الأجزاء واختباراتها</h1><div class="sub">كل طالبة أنهت جزءًا أو عليها اختبار أو عندها شهادة، في كل الدورات</div></div>
      <div class="actions"><select id="course" aria-label="الدورة" style="width:auto">${courseOptions(courses, ALL)}</select>
      ${ed ? '<button class="btn" id="juz-done">📖 تسجيل إنجاز جزء</button>' : ''}
      <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>إنجاز الأجزاء — كل الدورات</h2></div>
    <div class="stats" id="stats"></div>
    <div class="card"><div class="filters">
        <div class="grow"><label>بحث بالاسم</label><input type="search" id="q"></div>
        <div><label>الحالة</label><select id="filter"><option value="">الكل</option><option value="wait">عليهن اختبار</option><option value="passed">اجتزن وأخذن الشهادة</option></select></div>
        <div><label>بحث عن جزء (رقم أو اسم)</label><input id="juz-q" placeholder="مثال: 30 أو تبارك"></div>
        <div class="grow"><label>الجزء</label><select id="juz">${juzOptions('', 'كل الأجزاء')}</select></div>
      </div><div id="body"></div></div>`;
  const $ = s => el.querySelector(s);
  bindJuzSearch($('#juz-q'), $('#juz'));
  const mustTest = j => j.state !== 'passed' && !j.wait && !j.off;
  const fits = j => (!st.juz || j.n === +st.juz) && (!st.filter || (st.filter === 'wait' ? mustTest(j) : j.state === 'passed'));
  const shown = () => { const q = normalizeName(st.q); return data.filter(s => !q || normalizeName(s.name).includes(q)).map(s => ({ ...s, juz: s.juz.filter(fits) })).filter(s => s.juz.length); };
  const line = (x, d, extra = '') => `<div>${esc(nameOf(x.course_id))}${d ? ` <small class="muted" style="display:inline-block">${fmtDate(d)}</small>` : ''}${extra}</div>`;
  const dueText = j => j.off ? 'من مسارها السابق' : j.wait ? `بعد اجتياز ${juzLabel(j.wait)}` : j.state === 'due' ? `اختبارها في ${nameOf(j.dueIn)}` : 'اختبارها في دورتها القادمة';
  const testCell = j => results(j).filter(x => x.passed).map(x => `<div><span class="badge ok">${esc(TEST_RESULTS.passed.label)}</span> ${esc(nameOf(x.course_id))}${x.file ? ` <button type="button" class="badge info clickable" data-cfile="${x.file}">📄 الشهادة</button>` : ''}</div>`).join('')
    + (j.state === 'passed' ? '' : j.wait || j.off ? `<small class="muted">${esc(dueText(j))}</small>` : j.state === 'due' && ed ? `<a class="badge warn" href="#/juz?course=${j.dueIn}&tests=1" title="فتح الموافقات لتسجيل النتيجة">📝 ${esc(dueText(j))}</a>` : `<span class="badge ${j.state === 'due' ? 'warn' : 'grey'}">📝 ${esc(dueText(j))}</span>`);
  function draw() {
    const list = shown(), all = list.flatMap(s => s.juz), n = f => all.filter(f).length, stat = (l, v, c = '') => `<div class="stat ${c}"><div class="label">${l}</div><div class="value">${v}</div></div>`;
    $('#stats').innerHTML = stat('الطالبات', list.length, 'accent') + stat('أجزاء منجزة', n(j => j.done.length), 'ok') + stat('عليها اختبار', n(mustTest), 'warn') + stat('اجتزن وأخذن الشهادة', n(j => j.state === 'passed'), 'ok');
    $('#body').innerHTML = !list.length ? emptyState(data.length ? 'لا توجد نتائج مطابقة' : 'لم يُسجَّل أي جزء بعد') : `<div class="table-wrap"><table id="ja-table"><thead><tr><th>الطالبة</th><th>الجزء</th><th>أنهته في</th><th>الاختبار والشهادة</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>
      ${list.map(s => s.juz.map((j, i) => `<tr data-sid="${s.id}" data-n="${j.n}">${i ? '' : `<td rowspan="${s.juz.length}" style="min-width:140px;vertical-align:top"><a href="#/student/${s.id}"><b>${esc(s.name)}</b></a></td>`}
        <td style="min-width:120px">${esc(juzLabel(j.n))}</td>
        <td style="min-width:150px">${j.done.map(p => line(p, p.completed_on, p.teacher ? `<small class="muted" style="display:block">سجّلته المعلمة ${esc(p.teacher)}</small>` : '')).join('') || '<span class="muted">غير مسجّل</span>'}</td>
        <td style="min-width:190px">${testCell(j)}</td>
        ${ed ? '<td><button type="button" class="btn sm ghost" data-del>حذف</button></td>' : ''}</tr>`).join('')).join('')}</tbody></table></div>`;
  }
  draw();
  $('#course').addEventListener('change', e => { location.hash = `#/juz?course=${e.target.value}`; });
  $('#juz').addEventListener('change', e => { st.juz = e.target.value; draw(); });
  $('#filter').addEventListener('change', e => { st.filter = e.target.value; draw(); });
  $('#q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  $('#body').addEventListener('click', e => {
    const f = e.target.closest('[data-cfile]'); if (f) return openCertFile(f.dataset.cfile);
    const b = e.target.closest('[data-del]'); if (!b) return;
    const tr = b.closest('tr'), s = data.find(x => x.id === tr.dataset.sid);
    openRemove({ s, j: s.juz.find(x => x.n === +tr.dataset.n), nameOf, onSaved: async () => { try { data = await loadAll(courses); draw(); } catch (err) { toastError(err); } } });
  });
  $('#juz-done')?.addEventListener('click', () => {
    const m = modal({ title: '📖 تسجيل إنجاز جزء', body: `<div class="field"><label>في أي دورة أنهين الجزء؟</label><select id="ja-course">${options([...courses].reverse(), currentCourseOf(courses).id)}</select></div>`, foot: '<button class="btn" id="ja-go">التالي</button><button class="btn ghost" data-close>إلغاء</button>' });
    m.el.querySelector('#ja-go').addEventListener('click', () => { const id = m.el.querySelector('#ja-course').value; m.close(); location.hash = `#/juz?course=${id}&add=1`; });
  });
  $('#exp').addEventListener('click', () => {
    const j2 = (l, f) => l.map(f).join('، ');
    exportXlsx([['الرقم', 'الطالبة', 'الجزء', 'أنهته في', 'تاريخ الإتمام', 'الاختبار والشهادة', 'دورة الاختبار'],
      ...shown().flatMap(s => s.juz.map(j => [s.no, s.name, j.n, j2(j.done, x => nameOf(x.course_id)), j2(j.done, x => x.completed_on || ''), [...results(j).filter(x => x.passed).map(() => TEST_RESULTS.passed.label), ...(j.state === 'passed' ? [] : [dueText(j)])].join('، '), j2(results(j).filter(x => x.passed), x => nameOf(x.course_id))]))], 'الأجزاء - كل الدورات', 'الأجزاء');
  });
}
