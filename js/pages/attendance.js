import { sb, run, fetchAll, getCourses, currentCourseOf, canEdit } from '../db.js';
import { esc, options, emptyState, toastError, toast, debounce, arCompare, pct, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';

const STATES = ['', 'present', 'excused', 'unexcused'];
const SYM = { '': '·', present: '✓', excused: 'ع', unexcused: 'غ' };
const TXT = { '': 'غير مسجل', present: 'حاضرة / منجزة', excused: 'غائبة بعذر', unexcused: 'غائبة دون عذر' };

export async function render(el, { query }) {
  const courses = await getCourses();
  if (!courses.length) { el.innerHTML = `<div class="alert">لا توجد دورات. <a href="#/courses">أنشئي دورة</a> أولًا.</div>`; return; }
  const course = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  const [reqs, enr, att] = await Promise.all([
    run(sb.from('course_requirements').select('*').eq('course_id', course.id).order('week_no').order('sort_order')),
    fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status, withdrawn_on, current_level_name').eq('course_id', course.id)),
    fetchAll(() => sb.from('attendance').select('*').eq('course_id', course.id)),
  ]);
  enr.sort((a, b) => arCompare(a.full_name, b.full_name));
  const map = new Map(att.map(a => [a.student_id + '|' + a.requirement_id, a]));
  const weeks = [...new Set(reqs.map(r => r.week_no))];
  const state = { week: query.week || '', q: '', kind: '' };
  const stateOf = a => !a ? '' : a.status === 'present' ? 'present' : a.excuse === 'excused' ? 'excused' : 'unexcused';
  const locked = (e, r) => e.withdrawn_on && r.due_date && r.due_date > e.withdrawn_on;

  el.innerHTML = `
    <div class="page-head">
      <div><h1>الحضور والإنجاز</h1><div class="sub">لقاءات التلاوة وبطاقات الإنجاز — اضغطي على الخانة لتغيير الحالة، ويُحفظ التغيير فورًا</div></div>
      <div class="actions"><select id="course" style="width:auto">${options([...courses].reverse(), course.id)}</select>
        <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div>
    </div>
    <div class="print-title"><h2>الحضور والإنجاز — ${esc(course.name)}</h2></div>
    <div class="stats" id="stats"></div>
    <div class="card">
      <div class="filters">
        <div><label>الأسبوع</label><select id="week"><option value="">جميع الأسابيع</option>${weeks.map(w => `<option value="${w}" ${String(w) === state.week ? 'selected' : ''}>الأسبوع ${w}</option>`).join('')}</select></div>
        <div><label>النوع</label><select id="kind"><option value="">الكل</option><option value="meeting">لقاءات التلاوة</option><option value="card">بطاقات الإنجاز</option></select></div>
        <div class="grow"><label>بحث</label><input type="search" id="q" placeholder="اسم الطالبة"></div>
      </div>
      <div class="legend" style="margin-bottom:.7rem">
        ${STATES.map(s => `<span><button class="att-cell ${s}" tabindex="-1">${SYM[s]}</button>${TXT[s]}</span>`).join('')}
        <span><button class="att-cell locked" tabindex="-1"></button>بعد تاريخ الانسحاب (لا يُحتسب)</span>
      </div>
      ${!reqs.length ? `<div class="alert warn">لا توجد استحقاقات لهذه الدورة. أضيفيها من صفحة الدورة ← إدارة الاستحقاقات.</div>` : ''}
      <div class="table-wrap" id="grid"></div>
    </div>`;

  const visibleReqs = () => reqs.filter(r => (!state.week || String(r.week_no) === state.week) && (!state.kind || r.kind === state.kind));
  const summary = (e, list) => {
    let p = 0, ex = 0, un = 0, el2 = 0;
    for (const r of list) {
      if (locked(e, r)) continue; el2++;
      const s = stateOf(map.get(e.student_id + '|' + r.id));
      if (s === 'present') p++; else if (s === 'excused') ex++; else if (s === 'unexcused') un++;
    }
    return { p, ex, un, eligible: el2, rate: p + ex + un ? (100 * p / (p + ex + un)) : null };
  };

  function drawStats() {
    const vr = visibleReqs(); let p = 0, ex = 0, un = 0, eli = 0;
    for (const e of enr) { const s = summary(e, vr); p += s.p; ex += s.ex; un += s.un; eli += s.eligible; }
    const st = (l, v, c = '') => `<div class="stat ${c}"><div class="label">${l}</div><div class="value">${v}</div></div>`;
    el.querySelector('#stats').innerHTML = st('الطالبات', enr.length, 'accent') + st('حاضرة / منجزة', p, 'ok') + st('غياب بعذر', ex, 'warn')
      + st('غياب دون عذر', un, 'err') + st('نسبة الحضور', pct(p + ex + un ? 100 * p / (p + ex + un) : null)) + st('غير مسجل', eli - p - ex - un);
  }

  function drawGrid() {
    const vr = visibleReqs();
    const q = normalizeName(state.q);
    const list = enr.filter(e => !q || normalizeName(e.full_name).includes(q));
    if (!enr.length) { el.querySelector('#grid').innerHTML = emptyState('لا توجد طالبات مسجلات في هذه الدورة'); drawStats(); return; }
    const wk = [...new Set(vr.map(r => r.week_no))];
    el.querySelector('#grid').innerHTML = `<table class="att-table">
      <thead>
        <tr><th rowspan="2">الطالبة</th>${wk.map(w => `<th colspan="${vr.filter(r => r.week_no === w).length}">الأسبوع ${w}</th>`).join('')}
          <th rowspan="2">✓</th><th rowspan="2">بعذر</th><th rowspan="2">دون عذر</th><th rowspan="2">النسبة</th></tr>
        <tr>${vr.map(r => `<th style="font-weight:500;font-size:.75rem;white-space:normal;min-width:60px" title="${esc(r.title)}${r.due_date ? ' — ' + r.due_date : ''}">${esc(r.title)}
          ${canEdit() ? `<br><button class="btn sm ghost" style="padding:0 .3rem;font-size:.7rem" data-all="${r.id}" title="تسجيل غير المسجلات حاضرات">✓ للكل</button>` : ''}</th>`).join('')}</tr>
      </thead>
      <tbody>${list.map(e => { const s = summary(e, vr); return `<tr data-sid="${e.student_id}">
        <td><a href="#/student/${e.student_id}">${esc(e.full_name)}</a>${e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : e.participation_status === 'paused' ? ' <span class="badge warn">متوقفة</span>' : ''}</td>
        ${vr.map(r => { const lk = locked(e, r); const st = stateOf(map.get(e.student_id + '|' + r.id));
          return `<td><button class="att-cell ${lk ? 'locked' : st}" data-req="${r.id}" ${lk || !canEdit() ? 'disabled' : ''} title="${esc(r.title)}: ${lk ? 'بعد الانسحاب' : TXT[st]}" aria-label="${esc(e.full_name)} ${esc(r.title)} ${TXT[st]}">${lk ? '' : SYM[st]}</button></td>`; }).join('')}
        <td>${s.p}</td><td>${s.ex}</td><td>${s.un}</td><td>${pct(s.rate)}</td></tr>`; }).join('')}</tbody></table>`;
    drawStats();
  }
  drawGrid();

  el.querySelector('#course').addEventListener('change', e => { location.hash = `#/attendance?course=${e.target.value}`; });
  el.querySelector('#week').addEventListener('change', e => { state.week = e.target.value; drawGrid(); });
  el.querySelector('#kind').addEventListener('change', e => { state.kind = e.target.value; drawGrid(); });
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; drawGrid(); }));

  async function setState(sid, rid, next) {
    const key = sid + '|' + rid; const cur = map.get(key);
    if (next === '') { if (cur) await run(sb.from('attendance').delete().eq('id', cur.id)); map.delete(key); return; }
    const row = await run(sb.from('attendance').upsert({ student_id: sid, course_id: course.id, requirement_id: rid,
      status: next === 'present' ? 'present' : 'absent', excuse: next === 'present' ? null : next }, { onConflict: 'student_id,requirement_id' }).select().single());
    map.set(key, row);
  }

  el.querySelector('#grid').addEventListener('click', async e => {
    const all = e.target.closest('[data-all]');
    if (all) {
      const r = reqs.find(x => x.id === all.dataset.all);
      const targets = enr.filter(en => !locked(en, r) && !map.has(en.student_id + '|' + r.id));
      if (!targets.length) return toast('جميع الطالبات مسجلات لهذا الاستحقاق', 'info');
      if (!(await confirmDialog(`تسجيل ${targets.length} طالبة غير مسجلة كحاضرات/منجزات في «${r.title}» (الأسبوع ${r.week_no})؟`))) return;
      try {
        const rows = await run(sb.from('attendance').upsert(targets.map(en => ({ student_id: en.student_id, course_id: course.id, requirement_id: r.id, status: 'present', excuse: null })), { onConflict: 'student_id,requirement_id' }).select());
        rows.forEach(x => map.set(x.student_id + '|' + x.requirement_id, x)); toast('تم التسجيل'); drawGrid();
      } catch (err) { toastError(err); }
      return;
    }
    const b = e.target.closest('button.att-cell[data-req]'); if (!b || b.disabled) return;
    const sid = b.closest('tr').dataset.sid; const rid = b.dataset.req;
    const cur = stateOf(map.get(sid + '|' + rid));
    const next = STATES[(STATES.indexOf(cur) + 1) % STATES.length];
    b.classList.add('saving'); b.disabled = true;
    try { await setState(sid, rid, next); } catch (err) { toastError(err); }
    const tr = b.closest('tr'); const en = enr.find(x => x.student_id === sid); const s = summary(en, visibleReqs());
    const st = stateOf(map.get(sid + '|' + rid));
    b.className = `att-cell ${st}`; b.textContent = SYM[st]; b.disabled = false; b.title = TXT[st];
    const tds = tr.querySelectorAll('td'); const n = tds.length;
    tds[n - 4].textContent = s.p; tds[n - 3].textContent = s.ex; tds[n - 2].textContent = s.un; tds[n - 1].textContent = pct(s.rate);
    drawStats();
  });

  el.querySelector('#exp').addEventListener('click', () => {
    const vr = visibleReqs();
    const rows = [['الرقم', 'الطالبة', 'حالة المشاركة', ...vr.map(r => `أ${r.week_no} - ${r.title}`), 'حاضرة/منجزة', 'بعذر', 'دون عذر', 'النسبة %'],
      ...enr.map(e => { const s = summary(e, vr); return [e.student_no, e.full_name, e.participation_status === 'withdrawn' ? 'منسحبة' : '',
        ...vr.map(r => locked(e, r) ? 'بعد الانسحاب' : TXT[stateOf(map.get(e.student_id + '|' + r.id))]), s.p, s.ex, s.un, s.rate == null ? '' : Math.round(s.rate * 10) / 10]; })];
    exportXlsx(rows, `الحضور - ${course.name}`, 'الحضور');
  });
}
