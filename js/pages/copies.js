// متابعة النسخ (تحديث 075): الطالبات اللاتي ضغطت لهن المعلمة «✍️ نسخ»، ومن أنجزت منهن. للإدارة فقط.
// العلامة والملاحظة من صفحة المعلمة نفسها (teacher_week_evals)، و«أنجزت» تسجّلها الإدارة هنا (copy_done).
import { sb, run, fetchAll, getCourses, getFieldOptions, currentCourseOf, isAdmin, invalidate } from '../db.js';
import { setPageCourse } from '../theme.js';
import { esc, options, emptyState, toast, toastError, arCompare, debounce, fmtDate } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName, plainName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';
import { isWithdrawn, withdrawnHtml } from '../withdrawn.js';
import { optionChip } from './teacher.js';

const ALL = 'all', MEET = ['اللقاء الأول', 'اللقاء الثاني'], KEY = 'copies_f';
const NEED_SQL = 'لتسجيل «أنجزت» نفّذي ملف التحديث <b>075_copy_followup.sql</b> في Supabase.';
const inChunks = async (ids, get) => { const u = [...new Set(ids)], out = []; for (let i = 0; i < u.length; i += 150) out.push(...await fetchAll(() => get(u.slice(i, i + 150)))); return out; };

// التنسيق هنا لا في style.css حتى لا يعتمد التحديث على رقم نسخة الملف في index.html
const CSS = `<style>
.cf td { vertical-align: top; } .cf tbody + tbody { border-top: 2px solid var(--rose-200); }
.cf .cf-note { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 200px; } .cf .cf-when { min-width: 130px; } .cf .cf-act { width: 1%; white-space: nowrap; }
.cf tr.is-done .cf-when, .cf tr.is-done .cf-note { opacity: .6; } .cf .cf-act small { display: block; color: var(--muted); }
.cf-sec { margin-top: 1.2rem; } .cf-sec > summary { cursor: pointer; font-weight: 700; color: var(--rose-800); padding: .4rem 0; }
@media (max-width: 700px) {
  .cf, .cf tbody, .cf tr, .cf td { display: block; width: auto !important; } .cf thead { display: none; }
  .cf tbody { border: 1.5px solid var(--rose-200) !important; border-radius: 12px; margin-bottom: .8rem; padding: .4rem .3rem; } .cf td { border: 0; padding: .25rem .6rem; min-width: 0 !important; }
  .cf td.num { display: none; } .cf tr + tr { border-top: 1px dashed var(--rose-200); margin-top: .5rem; padding-top: .4rem; } .cf .cf-act .btn { width: 100%; justify-content: center; }
}
@media print { .cf .cf-act .btn { display: none; } }</style>`;

/** كل علامات النسخ مجمّعة حسب الطالبة: { students: [{ id, name, items }], gone, ready }. ready = false قبل ملف 075 */
async function load(courses) {
  const evs = await fetchAll(() => sb.from('teacher_week_evals').select('id, period_student_id, student_id, course_id, week_no, m1_opt1_id, m1_opt2_id, m1_note, m1_copy, m2_opt1_id, m2_opt2_id, m2_note, m2_copy').or('m1_copy.is.true,m2_copy.is.true').order('id'));
  const [ps, enr, done] = await Promise.all([
    inChunks(evs.map(e => e.period_student_id), ids => sb.from('period_students').select('id, teacher_periods(id, name, time_text, teacher_id, teachers(full_name))').in('id', ids).order('id')),
    inChunks(evs.map(e => e.student_id), ids => sb.from('v_enrollments').select('student_id, course_id, full_name, student_no, participation_status, withdrawn_on, current_level_name').in('student_id', ids).order('student_id').order('course_id')),
    fetchAll(() => sb.from('copy_done').select('eval_id, meeting, done_at').order('eval_id').order('meeting')).catch(e => { if (['42P01', 'PGRST205'].includes(e.raw?.code)) return null; throw e; }),
  ]);
  const pOf = new Map(ps.map(p => [p.id, p.teacher_periods])), eOf = new Map(enr.map(e => [`${e.student_id}|${e.course_id}`, e])), dOf = new Map((done || []).map(d => [`${d.eval_id}|${d.meeting}`, d.done_at])), cOf = new Map(courses.map(c => [c.id, c]));
  const items = evs.flatMap(v => [1, 2].filter(m => v[`m${m}_copy`]).map(m => {
    const p = pOf.get(v.period_student_id) || {}, e = eOf.get(`${v.student_id}|${v.course_id}`) || {};
    return { key: `${v.id}|${m}`, eval_id: v.id, meeting: m, week: v.week_no, sid: v.student_id, course: cOf.get(v.course_id) || { id: v.course_id, name: '—' }, e, name: plainName(e.full_name || '—'), teacher_id: p.teacher_id, teacher: p.teachers?.full_name || '—', period_id: p.id,
      period: p.name ? p.name + (p.time_text ? ` (${p.time_text})` : '') : '', opts: [v[`m${m}_opt1_id`], v[`m${m}_opt2_id`]].filter(Boolean), note: (v[`m${m}_note`] || '').trim(), done: dOf.get(`${v.id}|${m}`) || null };
  })).sort((a, b) => (b.course.course_no || 0) - (a.course.course_no || 0) || a.week - b.week || a.meeting - b.meeting);
  return { items, ready: !!done };
}

export async function render(el, { query = {} }) {
  if (!isAdmin()) { el.innerHTML = '<div class="alert err">هذه الصفحة للإدارة فقط</div>'; return; }
  invalidate('courses');
  const [courses, allOpts] = await Promise.all([getCourses(), getFieldOptions()]);
  if (!courses.length) { el.innerHTML = '<div class="alert">لا توجد دورات بعد. <a href="#/courses">أنشئي دورة</a> أولًا.</div>'; return; }
  const optOf = new Map(allOpts.map(o => [o.id, o]));
  let data = await load(courses);

  // الاختيار يبقى محفوظًا عند فتح ملف طالبة ثم الرجوع
  let st = { course: currentCourseOf(courses).id, teacher: '', q: '' };
  try { st = { ...st, ...JSON.parse(sessionStorage.getItem(KEY) || '{}') }; } catch { /* تجاهل */ }
  if (query.course) st.course = query.course;
  if (st.course !== ALL && !courses.some(c => c.id === st.course)) st.course = currentCourseOf(courses).id;
  let doneOpen = false;
  const busy = new Set(); // لقاءات يجري حفظها الآن

  const active = () => data.items.filter(x => !isWithdrawn(x.e));
  const inCourse = l => l.filter(x => st.course === ALL || x.course.id === st.course);
  const students = l => { const by = new Map(); for (const x of l) { if (!by.has(x.sid)) by.set(x.sid, { id: x.sid, name: x.name, items: [] }); by.get(x.sid).items.push(x); } return [...by.values()].sort((a, b) => arCompare(a.name, b.name)); };
  const left = s => s.items.some(x => !x.done);
  const shown = () => { const q = normalizeName(st.q); return students(inCourse(active()).filter(x => (!st.teacher || x.teacher_id === st.teacher) && (!q || normalizeName(x.name).includes(q)))); };

  el.innerHTML = `${CSS}
    <div class="page-head"><div><h1>✍️ متابعة النسخ</h1><div class="sub">الطالبات اللاتي ضغطت لهن المعلمة زر «نسخ»، مع ملاحظتها في اللقاء نفسه. هذه الصفحة للإدارة فقط</div></div>
      <div class="actions"><button class="btn ghost" id="cf-exp">${icon('download')} تصدير</button><button class="btn ghost" id="cf-print">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>متابعة النسخ</h2></div>
    ${data.ready ? '' : `<div class="alert warn" id="cf-sql">${NEED_SQL}</div>`}
    <div class="stats" id="cf-stats"></div>
    <div class="card"><div class="filters no-print" id="cf-filters">
        <div><label>الدورة</label><select id="cf-course"></select></div>
        <div><label>المعلمة</label><select id="cf-teacher"></select></div>
        <div class="grow"><label>بحث</label><input type="search" id="cf-q" placeholder="اسم الطالبة" value="${esc(st.q)}"></div>
      </div><div id="cf-body"></div></div>`;
  const $ = s => el.querySelector(s);

  function drawFilters() {
    const wait = new Map(); for (const x of active()) if (!x.done) { if (!wait.has(x.course.id)) wait.set(x.course.id, new Set()); wait.get(x.course.id).add(x.sid); }
    $('#cf-course').innerHTML = `<option value="${ALL}">كل الدورات</option>${options([...courses].reverse().map(c => ({ id: c.id, name: c.name + (wait.has(c.id) ? ` (باقي ${wait.get(c.id).size})` : '') })), st.course)}`;
    $('#cf-course').value = st.course;
    const ts = [...new Map(inCourse(active()).filter(x => x.teacher_id).map(x => [x.teacher_id, { id: x.teacher_id, name: x.teacher }])).values()].sort((a, b) => arCompare(a.name, b.name));
    if (st.teacher && !ts.some(t => t.id === st.teacher)) st.teacher = '';
    $('#cf-teacher').innerHTML = options(ts, st.teacher, { empty: 'كل المعلمات' });
  }
  const action = x => `<button type="button" class="btn sm ${x.done ? 'ghost' : ''}" data-done="${x.key}" aria-pressed="${!!x.done}" ${busy.has(x.key) || !data.ready ? 'disabled' : ''}>${x.done ? 'إلغاء' : 'أنجزت ✅'}</button>`;
  const teacherCell = x => `<a href="#/teacher/${x.teacher_id}?course=${x.course.id}&period=${x.period_id}&week=${x.week}" title="فتح صفحة المعلمة"><b>${esc(x.teacher)}</b></a>${x.period ? `<br><small class="muted">${esc(x.period)}</small>` : ''}`;
  const table = list => `<div class="table-wrap"><table class="cf"><thead><tr><th class="num">#</th><th>الطالبة</th><th>المعلمة</th><th>اللقاء</th><th>ملاحظة المعلمة</th><th>النسخ</th></tr></thead>
    ${list.map((s, i) => `<tbody data-sid="${s.id}">${s.items.map((x, j) => `<tr data-key="${x.key}" class="${x.done ? 'is-done' : ''}">${j ? '' : `<td class="num muted" rowspan="${s.items.length}">${i + 1}</td>
      <td rowspan="${s.items.length}" style="min-width:140px"><a href="#/student/${s.id}"><b>${esc(s.name)}</b></a>${x.e.current_level_name ? `<br><small class="muted">${esc(x.e.current_level_name)}</small>` : ''}</td>`}
      <td style="min-width:120px">${teacherCell(x)}</td>
      <td class="cf-when"><b>الأسبوع ${x.week}</b> · ${MEET[x.meeting - 1]}${st.course === ALL ? `<br><small class="muted">${esc(x.course.name)}</small>` : ''}</td>
      <td class="cf-note">${x.opts.map(o => optionChip(optOf.get(o))).filter(c => c !== '—').join(' ')}${x.note ? `<div>${esc(x.note)}</div>` : '<div class="muted">ما كتبت ملاحظة</div>'}</td>
      <td class="cf-act">${x.done ? `<span class="badge ok">✅ أنجزت</span> ` : ''}${action(x)}${x.done ? `<small>${fmtDate(x.done)}</small>` : ''}</td></tr>`).join('')}</tbody>`).join('')}</table></div>`;

  function draw() {
    sessionStorage.setItem(KEY, JSON.stringify(st));
    drawFilters();
    const list = shown(), wait = list.filter(left), over = list.filter(s => !left(s)), box = (l, v, c, id) => `<div class="stat ${c}"><div class="label">${l}</div><div class="value" id="${id}">${v}</div></div>`;
    $('#cf-stats').innerHTML = box('طالبات عليهن نسخ', list.length, 'accent', 'cf-n') + box('باقي عليهن', wait.length, 'warn', 'cf-wait') + box('أنجزن', over.length, 'ok', 'cf-ok');
    const any = inCourse(active()).length;
    $('#cf-body').innerHTML = (!list.length ? emptyState(any ? 'لا توجد نتائج مطابقة' : 'ما في طالبات عليهن نسخ هنا. أول ما تضغط المعلمة زر «نسخ» تظهر الطالبة في هذه الصفحة') : wait.length ? table(wait) : `<div class="empty">🌸<div>كل الطالبات هنا أنجزن النسخ</div></div>`)
      + (over.length ? `<details class="cf-sec" id="cf-over" ${doneOpen ? 'open' : ''}><summary>✅ أنجزن النسخ (${over.length})</summary>${table(over)}</details>` : '')
      + withdrawnHtml('copies', students(inCourse(data.items.filter(x => isWithdrawn(x.e)))).map(s => ({ name: `<a href="#/student/${s.id}">${esc(s.name)}</a>`, since: s.items[0].e.withdrawn_on, sub: s.items[0].teacher,
        body: s.items.map(x => `<div class="cb-line"><span class="cb-when">الأسبوع ${x.week} · ${MEET[x.meeting - 1]}</span> ${x.done ? '<span class="badge ok">✅ أنجزت</span>' : ''} ${x.note ? `<small>${esc(x.note)}</small>` : ''}</div>`).join('') })));
    $('#cf-over')?.addEventListener('toggle', e => { doneOpen = e.target.open; });
  }
  const page = () => setPageCourse(st.course === ALL ? null : st.course);
  page(); draw();

  const reload = async () => { data = await load(courses); if (el.contains($('#cf-body'))) draw(); };
  $('#cf-course').addEventListener('change', e => { st.course = e.target.value; page(); draw(); });
  $('#cf-teacher').addEventListener('change', e => { st.teacher = e.target.value; draw(); });
  $('#cf-q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  $('#cf-body').addEventListener('click', async e => {
    const b = e.target.closest('[data-done]'); if (!b) return;
    const x = data.items.find(i => i.key === b.dataset.done); if (!x || busy.has(x.key)) return;
    const on = !x.done; busy.add(x.key); b.disabled = true;
    try {
      if (on) await run(sb.from('copy_done').upsert({ eval_id: x.eval_id, meeting: x.meeting, student_id: x.sid }, { onConflict: 'eval_id,meeting', ignoreDuplicates: true }));
      else await run(sb.from('copy_done').delete().eq('eval_id', x.eval_id).eq('meeting', x.meeting));
      const now = data.items.find(i => i.key === x.key); if (now) now.done = on ? new Date().toISOString() : null; // قد تكون القائمة تحدّثت أثناء الحفظ
      toast(on ? `${x.name}: أنجزت النسخ` : `${x.name}: رجعت لمن باقي عليهن نسخ`);
    } catch (err) {
      if (err.raw?.code === '23503') { toast('المعلمة حذفت هذا التقييم. حدّثنا القائمة لك.', 'warn'); reload().catch(toastError); } else toastError(err);
    }
    busy.delete(x.key); if (b.isConnected || el.contains($('#cf-body'))) draw();
  });
  $('#cf-print').addEventListener('click', () => window.print());
  $('#cf-exp').addEventListener('click', () => exportXlsx([['الرقم', 'الطالبة', 'المستوى', 'المعلمة', 'الفترة', 'الدورة', 'الأسبوع', 'اللقاء', 'تقييم المعلمة', 'ملاحظة المعلمة', 'أنجزت النسخ'],
    ...shown().flatMap(s => s.items.map(x => [x.e.student_no, s.name, x.e.current_level_name || '', x.teacher, x.period, x.course.name, x.week, MEET[x.meeting - 1], x.opts.map(o => optOf.get(o)?.label).filter(Boolean).join('، '), x.note, x.done ? 'نعم' : 'لا']))], 'متابعة النسخ', 'النسخ'));
  // علامة ضغطتها معلمة والصفحة مفتوحة: تظهر عند الرجوع إليها
  const back = () => { if (!$('#cf-body')) return document.removeEventListener('visibilitychange', back); if (!document.hidden && !busy.size) reload().catch(() => {}); };
  document.addEventListener('visibilitychange', back);
}
