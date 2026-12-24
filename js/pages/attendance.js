import { sb, run, fetchAll, getCourses, currentCourseOf, canEdit } from '../db.js';
import { setPageCourse } from '../theme.js';
import { esc, options, emptyState, toastError, toast, debounce, arCompare, pct, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName } from '../normalize.js';
import { isHoliday } from '../holidays.js';
import { exportXlsx } from '../xlsx.js';

const STATES = ['', 'present', 'excused', 'unexcused'];
const SYM = { '': '·', present: '✓', excused: 'ع', unexcused: 'غ', partial: 'ن', followup: 'ت' };
const TXT = { '': 'غير مسجل', present: 'حاضرة / منجزة', excused: 'غائبة بعذر', unexcused: 'غائبة دون عذر', partial: 'إنجاز ناقص (يُحسب منجزة)', followup: 'غياب تابع (لا يُحتسب)' };

export async function render(el, { query }) {
  const courses = await getCourses();
  if (!courses.length) { el.innerHTML = `<div class="alert">لا توجد دورات. <a href="#/courses">أنشئي دورة</a> أولًا.</div>`; return; }
  if (query.course === 'all') return renderAll(el, courses, query);
  const course = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  setPageCourse(course.id);
  const [reqs, enr, att] = await Promise.all([
    run(sb.from('course_requirements').select('*').eq('course_id', course.id).order('week_no').order('sort_order')),
    fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status, withdrawn_on, current_level_name').eq('course_id', course.id)),
    fetchAll(() => sb.from('attendance').select('*').eq('course_id', course.id)),
  ]);
  enr.sort((a, b) => arCompare(a.full_name, b.full_name));
  const map = new Map(att.map(a => [a.student_id + '|' + a.requirement_id, a]));
  const weeks = [...new Set(reqs.map(r => r.week_no))];
  const state = { week: query.week || '', q: '', kind: '' };
  const stateOf = a => !a ? '' : a.status === 'followup' ? 'followup' : a.status === 'present' ? (a.note === 'إنجاز ناقص' ? 'partial' : 'present') : a.excuse === 'excused' ? 'excused' : 'unexcused';
  // الدورة التلقائية: تتعبأ من متابعة المشرفات وتُعرض فقط
  const auto = !!course.auto_attendance, edit = canEdit('attendance') && !auto;
  // اسم مختصر لكل خانة حسب اليوم: تلاوة ١، بطاقة ١، تلاوة ٢ …
  const dayOf = new Map(); { const cnt = new Map(); for (const r of reqs) { const k = r.week_no + '|' + r.kind; cnt.set(k, (cnt.get(k) || 0) + 1); dayOf.set(r.id, cnt.get(k)); } }
  const short = r => r.kind === 'meeting' ? `تلاوة ${dayOf.get(r.id)}` : r.kind === 'card' ? `بطاقة ${dayOf.get(r.id)}` : r.title;
  const locked = (e, r) => e.withdrawn_on && r.due_date && r.due_date > e.withdrawn_on;

  el.innerHTML = `
    <div class="page-head">
      <div><h1>الحضور والإنجاز</h1><div class="sub">${auto ? 'هذه الدورة تتعبأ تلقائيًا من متابعة المشرفات' : 'لقاءات التلاوة وبطاقات الإنجاز — اضغطي على الخانة لتغيير الحالة، ويُحفظ التغيير فورًا'}</div></div>
      <div class="actions"><select id="course" style="width:auto"><option value="all">📚 كل الدورات</option>${options([...courses].reverse(), course.id)}</select>
        <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div>
    </div>
    <div class="print-title"><h2>الحضور والإنجاز — ${esc(course.name)}</h2></div>
    ${auto ? `<div class="alert ok">🔄 <b>تعبئة تلقائية:</b> الخانات تتعبأ من رموز المشرفات وتتحدّث معها، والتعديل يكون من صفحة المشرفة. لإيقافها: صفحة الدورة ← تعديل الدورة.</div>` : ''}
    <div class="stats" id="stats"></div>
    <div class="card">
      <div class="filters">
        <div><label>الأسبوع</label><select id="week"><option value="">جميع الأسابيع</option>${weeks.map(w => `<option value="${w}" ${String(w) === state.week ? 'selected' : ''}>الأسبوع ${w}</option>`).join('')}</select></div>
        <div><label>النوع</label><select id="kind"><option value="">الكل</option><option value="meeting">لقاءات التلاوة</option><option value="card">بطاقات الإنجاز</option></select></div>
        <div class="grow"><label>بحث</label><input type="search" id="q" placeholder="اسم الطالبة"></div>
      </div>
      <div class="legend" style="margin-bottom:.7rem">
        ${[...STATES, 'partial', 'followup'].map(s => `<span><button class="att-cell ${s}" tabindex="-1">${SYM[s]}</button>${TXT[s]}</span>`).join('')}
        <span><button class="att-cell locked" tabindex="-1"></button>بعد تاريخ الانسحاب (لا يُحتسب)</span>
      </div>
      ${!reqs.length ? `<div class="alert warn">لا توجد استحقاقات لهذه الدورة. أضيفيها من صفحة الدورة ← إدارة الاستحقاقات.</div>` : ''}
      <div class="table-wrap" id="grid"></div>
    </div>`;

  const visibleReqs = () => reqs.filter(r => (!state.week || String(r.week_no) === state.week) && (!state.kind || r.kind === state.kind));
  const summary = (e, list) => {
    let p = 0, ex = 0, un = 0, el2 = 0;
    for (const r of list) {
      if (locked(e, r)) continue;
      const s = stateOf(map.get(e.student_id + '|' + r.id));
      if (s === 'followup') continue; el2++;
      if (s === 'present' || s === 'partial') p++; else if (s === 'excused') ex++; else if (s === 'unexcused') un++;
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
        <tr>${vr.map(r => `<th style="font-weight:500;font-size:.75rem;white-space:normal;min-width:60px" title="${esc(r.title)}${r.due_date ? ' — ' + r.due_date : ''}">${esc(short(r))}
          ${edit ? `<br><button class="btn sm ghost" style="padding:0 .3rem;font-size:.7rem" data-all="${r.id}" title="تسجيل غير المسجلات حاضرات">✓ للكل</button>` : ''}</th>`).join('')}</tr>
      </thead>
      <tbody>${list.map(e => { const s = summary(e, vr); return `<tr data-sid="${e.student_id}">
        <td><a href="#/student/${e.student_id}">${esc(e.full_name)}</a>${e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : e.participation_status === 'paused' ? ' <span class="badge warn">متوقفة</span>' : ''}</td>
        ${vr.map(r => { const lk = locked(e, r); const st = stateOf(map.get(e.student_id + '|' + r.id));
          return `<td><button class="att-cell ${lk ? 'locked' : st}" data-req="${r.id}" ${lk || !edit ? 'disabled' : ''} title="${esc(r.title)}: ${lk ? 'بعد الانسحاب' : TXT[st]}${(n => n && st !== 'partial' && st !== 'followup' ? ' — ' + n : '')(map.get(e.student_id + '|' + r.id)?.note)}" aria-label="${esc(e.full_name)} ${esc(r.title)} ${TXT[st]}">${lk ? '' : SYM[st]}</button></td>`; }).join('')}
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
    // غياب التلاوة يجعل بطاقة نفس اليوم «غياب تابع» تلقائيًا (من قاعدة البيانات) — نحدّث الصف
    if (reqs.find(x => x.id === rid)?.kind === 'meeting') {
      try { const rows = await run(sb.from('attendance').select('*').eq('course_id', course.id).eq('student_id', sid));
        for (const k of [...map.keys()]) if (k.startsWith(sid + '|')) map.delete(k);
        rows.forEach(x => map.set(x.student_id + '|' + x.requirement_id, x)); } catch {}
      drawGrid(); return;
    }
    const tr = b.closest('tr'); const en = enr.find(x => x.student_id === sid); const s = summary(en, visibleReqs());
    const st = stateOf(map.get(sid + '|' + rid));
    b.className = `att-cell ${st}`; b.textContent = SYM[st]; b.disabled = false; b.title = TXT[st];
    const tds = tr.querySelectorAll('td'); const n = tds.length;
    tds[n - 4].textContent = s.p; tds[n - 3].textContent = s.ex; tds[n - 2].textContent = s.un; tds[n - 1].textContent = pct(s.rate);
    drawStats();
  });

  el.querySelector('#exp').addEventListener('click', () => {
    const vr = visibleReqs();
    const rows = [['الرقم', 'الطالبة', 'حالة المشاركة', ...vr.map(r => `أ${r.week_no} - ${short(r)}`), 'حاضرة/منجزة', 'بعذر', 'دون عذر', 'النسبة %'],
      ...enr.map(e => { const s = summary(e, vr); return [e.student_no, e.full_name, e.participation_status === 'withdrawn' ? 'منسحبة' : '',
        ...vr.map(r => locked(e, r) ? 'بعد الانسحاب' : TXT[stateOf(map.get(e.student_id + '|' + r.id))]), s.p, s.ex, s.un, s.rate == null ? '' : Math.round(s.rate * 10) / 10]; })];
    exportXlsx(rows, `الحضور - ${course.name}`, 'الحضور');
  });
}

// ------------------------------------------------ كل الدورات: غياب كل طالبة في كل دورة
async function renderAll(el, courses, query) {
  const cById = new Map(courses.map(c => [c.id, c]));
  const [sum, enr, groups, supSt, absSyms] = await Promise.all([
    fetchAll(() => sb.from('v_attendance_summary').select('*')),
    fetchAll(() => sb.from('v_enrollments').select('student_id, course_id, full_name, student_no, participation_status')),
    run(sb.from('sup_groups').select('*')).catch(() => []),
    fetchAll(() => sb.from('sup_students').select('id, student_id, group_id')).catch(() => []),
    fetchAll(() => sb.from('sup_symbols').select('id, kind').eq('meaning', 'absence')).catch(() => []),
  ]);
  // غيابات متابعة المشرفات (رموز «يُحسب غيابًا»)
  const gOf = new Map(groups.map(g => [g.id, g])), gCourse = new Map(groups.map(g => [g.id, g.course_id])), ssMap = new Map(supSt.map(x => [x.id, x]));
  const absIds = absSyms.map(x => x.id); let marks = [];
  for (let i = 0; i < absIds.length; i += 100) marks = marks.concat(await fetchAll(() => sb.from('sup_marks').select('sup_student_id, week_no, day_no, kind, symbol_id').in('symbol_id', absIds.slice(i, i + 100))).catch(() => []));
  const supAbs = new Map();
  for (const m of marks) { const ss = ssMap.get(m.sup_student_id); if (!ss?.student_id || isHoliday(gOf.get(ss.group_id), m.week_no, m.day_no)) continue; const k = ss.student_id + '|' + gCourse.get(ss.group_id); const o = supAbs.get(k) || { lqa: 0, btq: 0 }; if (m.kind === 'lqa') o.lqa++; else if (m.kind === 'btq') o.btq++; supAbs.set(k, o); }
  const sumMap = new Map(sum.map(x => [x.student_id + '|' + x.course_id, x]));
  const rows = enr.map(e => { const k = e.student_id + '|' + e.course_id, a = sumMap.get(k) || {}, sp = supAbs.get(k) || { lqa: 0, btq: 0 }, c = cById.get(e.course_id) || {};
    return { ...e, course: c, ab_ex: +a.absent_excused || 0, ab_un: +a.absent_unexcused || 0, present: +a.present || 0, rate: a.attendance_rate, sp_lqa: sp.lqa, sp_btq: sp.btq,
      total: (+a.absent_excused || 0) + (+a.absent_unexcused || 0) + sp.lqa + sp.btq }; });
  const state = { q: query.q || '', onlyAbs: false };
  el.innerHTML = `
    <div class="page-head"><div><h1>الحضور والإنجاز — كل الدورات</h1><div class="sub">ابحثي باسم الطالبة لتري غيابها في كل دورة سجّلت فيها</div></div>
      <div class="actions"><select id="course" style="width:auto"><option value="all" selected>📚 كل الدورات</option>${options([...courses].reverse(), '')}</select>
        <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>الحضور والغياب — كل الدورات</h2></div>
    <div class="card">
      <div class="filters">
        <div class="grow"><label>بحث باسم الطالبة أو رقمها</label><input type="search" id="q" value="${esc(state.q)}" placeholder="مثال: أسماء"></div>
        <div><label>&nbsp;</label><label class="check"><input type="checkbox" id="only"> من عندها غياب فقط</label></div>
      </div>
      <div class="muted" style="font-size:.85rem;margin-bottom:.5rem">«صفحة الحضور» = ما سُجّل في هذه الصفحة. «متابعة المشرفات» = رموز الغياب في التلاوة والبطاقة (بدون غياب تابع).</div>
      <div id="sum" style="margin-bottom:.6rem"></div>
      <div class="table-wrap" id="grid"></div>
    </div>`;
  const list = () => { const q = normalizeName(state.q);
    return rows.filter(r => (!q || normalizeName(r.full_name).includes(q) || String(r.student_no) === state.q.trim()) && (!state.onlyAbs || r.total > 0))
      .sort((a, b) => arCompare(a.full_name, b.full_name) || (b.course.course_no || 0) - (a.course.course_no || 0)); };
  const draw = () => {
    const L = list(); const studs = new Set(L.map(r => r.student_id));
    el.querySelector('#sum').innerHTML = studs.size === 1 && L.length ? (r => `<div class="alert ok" style="margin:0"><b>${esc(L[0].full_name)}</b>: ${L.length} دورة — مجموع الغياب ${L.reduce((t, x) => t + x.total, 0)} (بعذر ${L.reduce((t, x) => t + x.ab_ex, 0)}، بدون عذر ${L.reduce((t, x) => t + x.ab_un, 0)}، تلاوة عند المشرفات ${L.reduce((t, x) => t + x.sp_lqa, 0)}، بطاقة ${L.reduce((t, x) => t + x.sp_btq, 0)})</div>`)() : `<span class="muted">${L.length} صف — ${studs.size} طالبة</span>`;
    el.querySelector('#grid').innerHTML = L.length ? `<table><thead><tr><th>الطالبة</th><th>الدورة</th><th>الحالة</th><th class="num">حاضرة</th><th class="num">غياب بعذر</th><th class="num">غياب بدون عذر</th><th class="num">نسبة الحضور</th><th class="num">غياب تلاوة (المشرفات)</th><th class="num">غياب بطاقة (المشرفات)</th><th class="num">مجموع الغياب</th></tr></thead><tbody>
      ${L.slice(0, 1500).map(r => `<tr><td><a href="#/student/${r.student_id}">${esc(r.full_name)}</a></td><td><a href="#/attendance?course=${r.course_id}">${esc(r.course.name || '—')}</a></td><td>${esc({ new: 'جديدة', continuing: 'مستمرة', paused: 'متوقفة', returned: 'عائدة', withdrawn: 'منسحبة' }[r.participation_status] || '')}</td>
        <td class="num">${r.present}</td><td class="num">${r.ab_ex || '—'}</td><td class="num">${r.ab_un || '—'}</td><td class="num">${r.rate == null ? '—' : r.rate + '%'}</td><td class="num">${r.sp_lqa || '—'}</td><td class="num">${r.sp_btq || '—'}</td><td class="num"><b>${r.total || '—'}</b></td></tr>`).join('')}
      </tbody></table>${L.length > 1500 ? '<div class="muted">يُعرض أول 1500 صف. استخدمي البحث.</div>' : ''}` : emptyState('لا توجد نتائج');
  };
  draw();
  el.querySelector('#course').addEventListener('change', e => { location.hash = `#/attendance?course=${e.target.value}`; });
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; draw(); }, 200));
  el.querySelector('#only').addEventListener('change', e => { state.onlyAbs = e.target.checked; draw(); });
  el.querySelector('#exp').addEventListener('click', () => exportXlsx([['الرقم', 'الطالبة', 'الدورة', 'حاضرة', 'غياب بعذر', 'غياب بدون عذر', 'نسبة الحضور', 'غياب تلاوة (المشرفات)', 'غياب بطاقة (المشرفات)', 'مجموع الغياب'],
    ...list().map(r => [r.student_no, r.full_name, r.course.name || '', r.present, r.ab_ex, r.ab_un, r.rate ?? '', r.sp_lqa, r.sp_btq, r.total])], 'الحضور - كل الدورات', 'الحضور'));
}
