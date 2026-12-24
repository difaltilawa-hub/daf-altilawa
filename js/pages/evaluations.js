import { sb, run, fetchAll, getCourses, getLevels, levelsForCourse, currentCourseOf, canEdit } from '../db.js';
import { setPageCourse } from '../theme.js';
import { esc, options, emptyState, formModal, toast, arCompare, debounce, fmtDate, today } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';

const FIELDS = [
  // «المقرر» صار «أين وصلت» عند المعلمة (تحديث 018)
  ['recitation_status', 'حالة التلاوة'], ['clear_errors', 'اللحون الجلية'], ['error_type', 'نوع اللحن'],
  ['error_positions', 'مواضع اللحن'], ['notes', 'الملاحظات'], ['recommendation', 'التوصية'],
];

export async function render(el, { query }) {
  const [courses, levels] = await Promise.all([getCourses(), getLevels(true)]);
  if (!courses.length) { el.innerHTML = `<div class="alert">لا توجد دورات بعد.</div>`; return; }
  const course = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  setPageCourse(course.id);
  const lname = id => levels.find(l => l.id === id)?.name || '—';
  let enr, evals;
  const load = async () => {
    [enr, evals] = await Promise.all([
      fetchAll(() => sb.from('v_enrollments').select('student_id, course_id, full_name, student_no, current_level_id, current_level_name, participation_status').eq('course_id', course.id)),
      fetchAll(() => sb.from('evaluations').select('*').eq('course_id', course.id)),
    ]);
    enr.sort((a, b) => arCompare(a.full_name, b.full_name));
  };
  await load();
  const state = { level: query.level || '', q: '', has: '' };
  const evOf = sid => evals.find(e => e.student_id === sid);

  el.innerHTML = `
    <div class="page-head"><div><h1>التقييم والمناهج</h1><div class="sub">تقييم مستقل لكل طالبة في كل دورة — لا يؤثر على الدورات الأخرى</div></div>
      <div class="actions"><select id="course" style="width:auto">${options([...courses].reverse(), course.id)}</select>
      <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>التقييم والمناهج — ${esc(course.name)}</h2></div>
    <div class="card">
      <div class="filters">
        <div><label>المستوى الحالي</label><select id="level">${options(levelsForCourse(levels, course, enr.map(e => e.current_level_id)), state.level, { empty: 'كل المستويات' })}</select></div>
        <div><label>التقييم</label><select id="has"><option value="">الكل</option><option value="yes">مُقيَّمات</option><option value="no">لم تُقيَّم بعد</option></select></div>
        <div class="grow"><label>بحث</label><input type="search" id="q" placeholder="اسم الطالبة"></div>
      </div>
      <div class="muted" id="count" style="margin-bottom:.5rem"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الطالبة</th><th>المستوى</th>${FIELDS.map(f => `<th>${f[1]}</th>`).join('')}<th>التاريخ</th>${canEdit('evaluations') ? '<th></th>' : ''}</tr></thead>
        <tbody id="rows"></tbody></table></div>
    </div>`;

  const filtered = () => {
    const q = normalizeName(state.q);
    return enr.filter(e => (!state.level || e.current_level_id === state.level) && (!q || normalizeName(e.full_name).includes(q))
      && (!state.has || (state.has === 'yes') === !!evOf(e.student_id)));
  };
  const draw = () => {
    const list = filtered();
    el.querySelector('#count').textContent = `عدد الطالبات: ${list.length}` + (state.level ? ` في ${lname(state.level)}` : '');
    el.querySelector('#rows').innerHTML = list.length ? list.map(e => { const v = evOf(e.student_id) || {};
      return `<tr data-sid="${e.student_id}"><td><a href="#/student/${e.student_id}">${esc(e.full_name)}</a>${e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : ''}</td>
        <td>${esc(v.level_id ? lname(v.level_id) : e.current_level_name || '—')}</td>
        ${FIELDS.map(f => `<td style="max-width:220px">${esc(v[f[0]] || '—')}</td>`).join('')}
        <td>${v.evaluated_on ? fmtDate(v.evaluated_on) : '—'}</td>
        ${canEdit('evaluations') ? `<td><button class="btn sm secondary" data-edit>${icon('edit')} ${v.id ? 'تعديل' : 'تقييم'}</button></td>` : ''}</tr>`; }).join('')
      : `<tr><td colspan="${FIELDS.length + 4}">${emptyState('لا توجد طالبات')}</td></tr>`;
  };
  draw();

  el.querySelector('#course').addEventListener('change', e => { location.hash = `#/evaluations?course=${e.target.value}`; });
  el.querySelector('#level').addEventListener('change', e => { state.level = e.target.value; draw(); });
  el.querySelector('#has').addEventListener('change', e => { state.has = e.target.value; draw(); });
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; draw(); }));
  el.querySelector('#rows').addEventListener('click', e => {
    if (!e.target.closest('[data-edit]')) return;
    const en = enr.find(x => x.student_id === e.target.closest('tr').dataset.sid); const v = evOf(en.student_id) || {};
    formModal({
      title: `تقييم ${en.full_name} — ${course.name}`, wide: true,
      fields: `<div class="form-grid">
        <div class="field"><label>المستوى</label><select name="level_id">${options(levelsForCourse(levels, course, [v.level_id || en.current_level_id]), v.level_id || en.current_level_id, { empty: '—' })}</select></div>
        <div class="field"><label>تاريخ التقييم</label><input type="date" name="evaluated_on" required value="${esc(v.evaluated_on || today())}"></div>
        ${FIELDS.slice(0, 4).map(f => `<div class="field"><label>${f[1]}</label><input name="${f[0]}" maxlength="500" value="${esc(v[f[0]])}"></div>`).join('')}</div>
        ${FIELDS.slice(4).map(f => `<div class="field"><label>${f[1]}</label><textarea name="${f[0]}" maxlength="3000">${esc(v[f[0]])}</textarea></div>`).join('')}`,
      onSubmit: async d => {
        const payload = { student_id: en.student_id, course_id: course.id, level_id: d.level_id || null, evaluated_on: d.evaluated_on };
        FIELDS.forEach(f => { payload[f[0]] = d[f[0]].trim() || null; });
        const row = await run(sb.from('evaluations').upsert(payload, { onConflict: 'student_id,course_id' }).select().single());
        const i = evals.findIndex(x => x.student_id === en.student_id); if (i >= 0) evals[i] = row; else evals.push(row);
        toast('تم حفظ التقييم'); draw();
      },
    });
  });
  el.querySelector('#exp').addEventListener('click', () => exportXlsx([['الرقم', 'الطالبة', 'المستوى', ...FIELDS.map(f => f[1]), 'تاريخ التقييم'],
    ...filtered().map(e => { const v = evOf(e.student_id) || {}; return [e.student_no, e.full_name, v.level_id ? lname(v.level_id) : e.current_level_name || '', ...FIELDS.map(f => v[f[0]] || ''), v.evaluated_on || '']; })],
    `التقييم - ${course.name}`, 'التقييم'));
}
