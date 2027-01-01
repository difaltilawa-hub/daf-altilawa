// متابعة النسخ (تحديث 075): الطالبات اللاتي ضغطت لهن المعلمة «✍️ نسخ»، ومن أنجزت منهن. للإدارة فقط.
// عند «أنجزت» لطالبة المستوى الثاني تُختار عدد اللحون، ومجموعها في الدورة ينبّه عند الاقتراب من الحد وعند الوصول إليه (تحديث 097).
// العلامة والملاحظة من صفحة المعلمة نفسها (teacher_week_evals)، و«أنجزت» تسجّلها الإدارة هنا (copy_done).
import { sb, run, rpc, fetchAll, getCourses, getFieldOptions, getLevels, getSettings, currentCourseOf, isAdmin, invalidate } from '../db.js';
import { setPageCourse } from '../theme.js';
import { esc, options, emptyState, toast, toastError, modal, formModal, confirmDialog, arCompare, debounce, fmtDate } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName, plainName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';
import { isWithdrawn, withdrawnHtml } from '../withdrawn.js';
import { isUnsetLevel } from '../constants.js';
import { isFirstLevel } from '../levelup.js';
import { openLevelChange } from '../components.js';
import { optionChip } from './teacher.js';
import { sentHtml, wordsHtml, picsHtml, viewPic, askRedo, noSql } from '../uploads.js';
import { editWords } from './makeups.js';
import { refreshBell } from '../alerts.js';
import { loadMoves, movesByPs, segments } from '../transfer.js';

const ALL = 'all', MEET = ['اللقاء الأول', 'اللقاء الثاني'], KEY = 'copies_f';
const NEED_SQL = 'لتسجيل «أنجزت» نفّذي ملف التحديث <b>075_copy_followup.sql</b> في Supabase.';
const NEED_LAHN = 'لاختيار عدد اللحون نفّذي ملف التحديث <b>097_copy_count.sql</b> في Supabase.';
const LIMIT = 5; // حد اللحون في الدورة ما لم تغيّره الإدارة (app_settings.copy_lahn_limit)
export const lahnText = n => n === 1 ? 'لحن واحد' : n === 2 ? 'لحنان' : n <= 10 ? `${n} لحون` : `${n} لحنًا`;
const inChunks = async (ids, get) => { const u = [...new Set(ids)], out = []; for (let i = 0; i < u.length; i += 150) out.push(...await fetchAll(() => get(u.slice(i, i + 150)))); return out; };

// التنسيق هنا لا في style.css حتى لا يعتمد التحديث على رقم نسخة الملف في index.html
const CSS = `<style>
.cf td { vertical-align: top; } .cf tbody + tbody { border-top: 2px solid var(--rose-200); }
.cf .cf-note { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 200px; } .cf .cf-when { min-width: 130px; } .cf .cf-act { width: 1%; white-space: nowrap; }
.cf tr.is-done .cf-when, .cf tr.is-done .cf-note { color: var(--muted); } .cf .cf-act small { display: block; color: var(--muted); }
.cf-up { white-space: normal; border: 1px solid var(--rose-200); border-radius: 10px; background: #fff; padding: .45rem .6rem; margin-top: .4rem; } .cf .up-w { margin: .2rem 0; font-size: 1rem; } .cf .cf-act .btn { margin-bottom: .3rem; }
.cf-sec { margin-top: 1.2rem; } .cf-sec > summary { cursor: pointer; font-weight: 700; color: var(--rose-800); padding: .4rem 0; }
tbody.cf-near > tr > td { background: var(--warn-bg); } tbody.cf-full > tr > td { background: var(--err-bg); }
.cf-tot { margin-top: .35rem; } .cf-prev { display: inline-block; margin-bottom: .35rem; font-weight: 600; color: var(--rose-800); }
.cf-al { border: 1.5px solid var(--warn); background: var(--warn-bg); border-radius: 14px; padding: .8rem 1rem; margin-bottom: 1rem; } .cf-al.full { border-color: var(--err); background: var(--err-bg); }
.cf-al h3 { margin: 0 0 .4rem; } .cf-al div { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .7rem; padding: .3rem 0; }
.cf-nums { display: grid; grid-template-columns: repeat(5, 1fr); gap: .5rem; margin: .8rem 0; } .cf-nums .btn { justify-content: center; font-size: 1.15rem; min-height: 48px; } .cf-other { display: flex; gap: .5rem; align-items: center; } .cf-other input { width: 7rem; }
@media (max-width: 700px) {
  .cf, .cf tbody, .cf tr, .cf td { display: block; width: auto !important; } .cf thead { display: none; }
  .cf tbody { border: 1.5px solid var(--rose-200) !important; border-radius: 12px; margin-bottom: .8rem; padding: .4rem .3rem; } .cf td { border: 0; padding: .25rem .6rem; min-width: 0 !important; }
  tbody.cf-near { background: var(--warn-bg); } tbody.cf-full { background: var(--err-bg); }
  .cf td.num { display: none; } .cf tr + tr { border-top: 1px dashed var(--rose-200); margin-top: .5rem; padding-top: .4rem; } .cf tr:not(.is-done) .cf-act .btn { width: 100%; justify-content: center; }
}
@media print { .cf .cf-act .btn { display: none; } }</style>`;

/** كل علامات النسخ: { items, enr, ready, counts }. ready = false قبل ملف 075، وcounts = false قبل ملف 097 */
async function load(courses) {
  const evs = await fetchAll(() => sb.from('teacher_week_evals').select('id, period_student_id, student_id, course_id, week_no, m1_opt1_id, m1_opt2_id, m1_note, m1_copy, m2_opt1_id, m2_opt2_id, m2_note, m2_copy').or('m1_copy.is.true,m2_copy.is.true').order('id'));
  // ما رفعته الطالبات والنسخ بجانب 📝 (تحديث 098). null قبل تنفيذ الملف
  const up = await rpc('my_copy_list').then(l => new Map(l.map(x => [`${x.eval}|${x.m}`, x]))).catch(e => { if (noSql(e) || e.raw?.code === '42P01') return null; throw e; });
  let counts = true; const dones = cols => fetchAll(() => sb.from('copy_done').select(cols).order('eval_id').order('meeting'));
  const [moved, ps, enr, done] = await Promise.all([loadMoves().catch(() => []).then(movesByPs),
    inChunks(evs.map(e => e.period_student_id), ids => sb.from('period_students').select('id, teacher_periods(id, name, time_text, teacher_id, teachers(full_name))').in('id', ids).order('id')),
    inChunks(evs.map(e => e.student_id), ids => sb.from('v_enrollments').select('student_id, course_id, full_name, student_no, participation_status, withdrawn_on, current_level_id, current_level_name').in('student_id', ids).order('student_id').order('course_id')),
    dones('eval_id, meeting, done_at, lahn').catch(e => { if (e.raw?.code !== '42703') throw e; counts = false; return dones('eval_id, meeting, done_at'); }).catch(e => { if (['42P01', 'PGRST205'].includes(e.raw?.code)) return null; throw e; }),
  ]);
  const pOf = new Map(ps.map(p => [p.id, p.teacher_periods])), eOf = new Map(enr.map(e => [`${e.student_id}|${e.course_id}`, e])), dOf = new Map((done || []).map(d => [`${d.eval_id}|${d.meeting}`, d])), cOf = new Map(courses.map(c => [c.id, c]));
  const items = evs.flatMap(v => [1, 2].filter(m => v[`m${m}_copy`]).map(m => {
    let p = pOf.get(v.period_student_id) || {}; const was = moved.has(v.period_student_id) && segments(moved.get(v.period_student_id), {}).find(s => s.has(v.week_no, m)); // قبل نقلها: المعلمة التي طلبت النسخ
    if (was?.move) p = { id: was.pid, name: was.period, time_text: was.time, teacher_id: was.tid, teachers: { full_name: was.teacher } };
    const d = dOf.get(`${v.id}|${m}`), e = eOf.get(`${v.student_id}|${v.course_id}`) || {};
    return { key: `${v.id}|${m}`, eval_id: v.id, meeting: m, week: v.week_no, sid: v.student_id, course: cOf.get(v.course_id) || { id: v.course_id, name: '—' }, e, name: plainName(e.full_name || '—'), teacher_id: p.teacher_id, teacher: p.teachers?.full_name || '—', period_id: p.id,
      period: p.name ? p.name + (p.time_text ? ` (${p.time_text})` : '') : '', opts: [v[`m${m}_opt1_id`], v[`m${m}_opt2_id`]].filter(Boolean), note: (v[`m${m}_note`] || '').trim(), done: d?.done_at || null, lahn: d?.lahn || null, up: up?.get(`${v.id}|${m}`) || null };
  })).sort((a, b) => (b.course.course_no || 0) - (a.course.course_no || 0) || a.week - b.week || a.meeting - b.meeting);
  return { items, enr, up: !!up, ready: !!done, counts: !!done && counts };
}

export async function render(el, { query = {} }) {
  if (!isAdmin()) { el.innerHTML = '<div class="alert err">هذه الصفحة للإدارة فقط</div>'; return; }
  invalidate('courses', 'settings');
  const [courses, allOpts, levels, settings] = await Promise.all([getCourses(), getFieldOptions(), getLevels(), getSettings()]);
  let limit = +settings.copy_lahn_limit || LIMIT;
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

  const sent = x => !x.done && x.up?.state === 'waiting' && !!x.up.id, pics = new Map(); // صورة تنتظر المراجعة
  const active = () => data.items.filter(x => !isWithdrawn(x.e));
  const inCourse = l => l.filter(x => st.course === ALL || x.course.id === st.course);
  // الطالبة في كل دورة لحالها، لأن مجموع اللحون لكل دورة
  const students = l => { const by = new Map(); for (const x of l) { const k = `${x.sid}|${x.course.id}`; if (!by.has(k)) by.set(k, { id: x.sid, name: x.name, items: [] }); by.get(k).items.push(x); } return [...by.values()].sort((a, b) => b.items.some(sent) - a.items.some(sent) || arCompare(a.name, b.name)); };
  const left = s => s.items.some(x => !x.done);
  const people = l => new Set(l.map(s => s.id)).size;
  // ---- اللحون: كل ما أنجزته الطالبة في الدورة، مهما كان الفرز المختار
  const total = (sid, cid) => data.items.reduce((n, x) => n + (x.sid === sid && x.course.id === cid && x.done ? x.lahn || 0 : 0), 0);
  const isFirst = e => isFirstLevel(e.current_level_name) && !isUnsetLevel(e.current_level_name);
  const counted = x => data.counts && !isFirst(x.e); // المستوى الأول: «أنجزت» بدون عدد
  const no = id => courses.find(c => c.id === id)?.course_no || 0;
  const later = e => data.enr.filter(o => o.student_id === e.student_id && no(o.course_id) > no(e.course_id) && !isWithdrawn(o));
  /** full وصلت الحد ولم تُنقل بعد، near باقي لها لحن واحد، '' غير ذلك */
  const alertOf = x => { const n = total(x.sid, x.course.id); if (!n || isFirst(x.e) || isWithdrawn(x.e) || later(x.e).some(isFirst)) return ''; return n >= limit ? 'full' : n === limit - 1 ? 'near' : ''; };
  const shown = () => { const q = normalizeName(st.q); return students(inCourse(active()).filter(x => (!st.teacher || x.teacher_id === st.teacher) && (!q || normalizeName(x.name).includes(q)))); };

  el.innerHTML = `${CSS}
    <div class="page-head"><div><h1>✍️ متابعة النسخ</h1><div class="sub">الطالبات اللاتي ضغطت لهن المعلمة زر «نسخ»، مع ملاحظتها وصورة النسخ التي رفعتها الطالبة. هذه الصفحة للإدارة فقط</div></div>
      <div class="actions"><button class="btn ghost" id="cf-exp">${icon('download')} تصدير</button><button class="btn ghost" id="cf-print">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>متابعة النسخ</h2></div>
    ${data.ready ? '' : `<div class="alert warn" id="cf-sql">${NEED_SQL}</div>`}
    ${data.ready && !data.counts ? `<div class="alert warn" id="cf-sql">${NEED_LAHN}</div>` : ''}
    <div class="stats" id="cf-stats"></div><div id="cf-alerts"></div>
    <div class="card"><div class="filters no-print" id="cf-filters">
        <div><label>الدورة</label><select id="cf-course"></select></div>
        <div><label>المعلمة</label><select id="cf-teacher"></select></div>
        <div class="grow"><label>بحث</label><input type="search" id="cf-q" placeholder="اسم الطالبة" value="${esc(st.q)}"></div>
      </div>${data.counts ? '<div class="muted no-print" style="margin:.2rem 0 .8rem">حد اللحون في الدورة: <b id="cf-limit"></b> <button type="button" class="btn sm ghost" id="cf-limit-edit">تغيير</button></div>' : ''}<div id="cf-body"></div></div>`;
  const $ = s => el.querySelector(s);

  function drawFilters() {
    const wait = new Map(); for (const x of active()) if (!x.done) { if (!wait.has(x.course.id)) wait.set(x.course.id, new Set()); wait.get(x.course.id).add(x.sid); }
    $('#cf-course').innerHTML = `<option value="${ALL}">كل الدورات</option>${options([...courses].reverse().map(c => ({ id: c.id, name: c.name + (wait.has(c.id) ? ` (باقي ${wait.get(c.id).size})` : '') })), st.course)}`;
    $('#cf-course').value = st.course;
    const ts = [...new Map(inCourse(active()).filter(x => x.teacher_id).map(x => [x.teacher_id, { id: x.teacher_id, name: x.teacher }])).values()].sort((a, b) => arCompare(a.name, b.name));
    if (st.teacher && !ts.some(t => t.id === st.teacher)) st.teacher = '';
    $('#cf-teacher').innerHTML = options(ts, st.teacher, { empty: 'كل المعلمات' });
  }
  const action = x => `<button type="button" class="btn sm ${x.done ? 'ghost' : ''}" data-done="${x.key}" aria-pressed="${!!x.done}" ${busy.has(x.key) || !data.ready ? 'disabled' : ''}>${x.done ? 'إلغاء' : sent(x) ? 'قبول ✅' : 'أنجزت ✅'}</button>${sent(x) ? ` <button type="button" class="btn sm secondary" data-redo="${x.key}" ${busy.has(x.key) ? 'disabled' : ''}>📷 تحتاج إعادة</button>` : ''}`;
  /** النسخ المطلوب، وما رفعته الطالبة */
  const upload = x => { const u = x.up; if (!u) return ''; const f = pics.get(u.id), w = wordsHtml(u);
    return `<div class="cf-up"><small class="muted">📝 تراه الطالبة</small>${w || '<div class="muted">الكلمات غير واضحة، وما تظهر لها</div>'}<button type="button" class="btn sm ghost no-print" data-words="${x.key}">✏️ ${u.text ? 'تعديل' : 'كتابة'} النسخ</button></div>${u.id ? `<div class="cf-up" data-state="${u.state}">${x.done ? '' : u.state === 'redo' ? `<span class="badge warn">📷 بانتظار إعادة الطالبة</span><div>${esc(u.staff_note || '')}</div>` : '<span class="badge info">⏳ صورة بانتظار المراجعة</span>'}<div>${sentHtml(u)}</div>${u.note ? `<div>ملاحظة الطالبة: ${esc(u.note)}</div>` : ''}${f ? `<div class="up-pics">${picsHtml(f, { name: 'صورة النسخ' }) || '<span class="muted">لا توجد صورة</span>'}</div>` : ` <button type="button" class="btn sm secondary no-print" data-show="${x.key}">🖼️ عرض الصورة</button>`}</div>` : ''}`; };
  const totalBadge = x => { const n = total(x.sid, x.course.id), a = alertOf(x); return !n ? '' : `<div class="cf-tot"><span class="badge ${a === 'full' ? 'err' : a === 'near' ? 'warn' : 'info'}" data-total="${n}">${a === 'full' ? '🔔 وصلت الحد: ' : a === 'near' ? '⚠️ قربت: ' : 'المجموع: '}${n} من ${limit}</span></div>`; };
  const prev = x => { const n = x.done ? 0 : total(x.sid, x.course.id); return n ? `<span class="cf-prev" data-prev>السابق: ${lahnText(n)}</span><br>` : ''; };
  const lahnBtn = x => !counted(x) && !x.lahn ? '' : `<button type="button" class="btn sm ${x.lahn ? 'ghost' : 'secondary'}" data-lahn="${x.key}" title="تغيير عدد اللحون" ${busy.has(x.key) || !data.counts ? 'disabled' : ''}>${x.lahn ? lahnText(x.lahn) : 'كم لحن؟'}</button> `;
  const teacherCell = x => `<a href="#/teacher/${x.teacher_id}?course=${x.course.id}&period=${x.period_id}&week=${x.week}" title="فتح صفحة المعلمة"><b>${esc(x.teacher)}</b></a>${x.period ? `<br><small class="muted">${esc(x.period)}</small>` : ''}`;
  const table = list => `<div class="table-wrap"><table class="cf"><thead><tr><th class="num">#</th><th>الطالبة</th><th>المعلمة</th><th>اللقاء</th><th>ملاحظة المعلمة</th><th>النسخ</th></tr></thead>
    ${list.map((s, i) => `<tbody data-sid="${s.id}" class="${(a => a && 'cf-' + a)(alertOf(s.items[0]))}">${s.items.map((x, j) => `<tr data-key="${x.key}" class="${x.done ? 'is-done' : ''}">${j ? '' : `<td class="num muted" rowspan="${s.items.length}">${i + 1}</td>
      <td rowspan="${s.items.length}" style="min-width:140px"><a href="#/student/${s.id}"><b>${esc(s.name)}</b></a>${x.e.current_level_name ? `<br><small class="muted">${esc(x.e.current_level_name)}</small>` : ''}${totalBadge(x)}</td>`}
      <td style="min-width:120px">${teacherCell(x)}</td>
      <td class="cf-when"><b>الأسبوع ${x.week}</b> · ${MEET[x.meeting - 1]}${st.course === ALL ? `<br><small class="muted">${esc(x.course.name)}</small>` : ''}</td>
      <td class="cf-note">${x.opts.map(o => optionChip(optOf.get(o))).filter(c => c !== '—').join(' ')}${x.note ? `<div>${esc(x.note)}</div>` : '<div class="muted">ما كتبت ملاحظة</div>'}${upload(x)}</td>
      <td class="cf-act">${prev(x)}${x.done ? `<span class="badge ok">✅ أنجزت</span> ${lahnBtn(x)}` : ''}${action(x)}${x.done ? `<small>${fmtDate(x.done)}</small>` : ''}</td></tr>`).join('')}</tbody>`).join('')}</table></div>`;

  /** من وصلن الحد يبقين فوق بعد «أنجزت» حتى تنقلهن الإدارة */
  function drawAlerts() {
    const all = students(inCourse(active())).map(s => ({ s, x: s.items[0], a: alertOf(s.items[0]) })), box = (a, title) => { const l = all.filter(y => y.a === a);
      return !l.length ? '' : `<div class="cf-al ${a}" data-al="${a}" style="display:block"><h3>${title} (${l.length})</h3>${l.map(({ s, x }) => `<div data-al-sid="${s.id}"><a href="#/student/${s.id}"><b>${esc(s.name)}</b></a> <span>${lahnText(total(s.id, x.course.id))}</span> <small class="muted">${esc(x.teacher)}${st.course === ALL ? ` · ${esc(x.course.name)}` : ''}</small>${a === 'full' ? `<button type="button" class="btn sm no-print" data-move="${x.key}">نقلها للمستوى الأول</button>` : ''}</div>`).join('')}</div>`; };
    $('#cf-alerts').innerHTML = box('full', '🔔 لازم تنتقل للمستوى الأول') + box('near', '⚠️ قربت توصل الحد');
    if ($('#cf-limit')) $('#cf-limit').textContent = lahnText(limit);
  }
  function draw() {
    sessionStorage.setItem(KEY, JSON.stringify(st));
    drawFilters(); drawAlerts();
    const list = shown(), wait = list.filter(left), over = list.filter(s => !left(s)), box = (l, v, c, id) => `<div class="stat ${c}"><div class="label">${l}</div><div class="value" id="${id}">${v}</div></div>`;
    $('#cf-stats').innerHTML = box('طالبات عليهن نسخ', people(list), 'accent', 'cf-n') + (data.up ? box('صور بانتظار المراجعة', list.flatMap(s => s.items).filter(sent).length, 'warn', 'cf-sent') : '') + box('باقي عليهن', people(wait), 'warn', 'cf-wait') + box('أنجزن', people(list) - people(wait), 'ok', 'cf-ok');
    const any = inCourse(active()).length;
    $('#cf-body').innerHTML = (!list.length ? emptyState(any ? 'لا توجد نتائج مطابقة' : 'ما في طالبات عليهن نسخ هنا. أول ما تضغط المعلمة زر «نسخ» تظهر الطالبة في هذه الصفحة') : wait.length ? table(wait) : `<div class="empty">🌸<div>كل الطالبات هنا أنجزن النسخ</div></div>`)
      + (over.length ? `<details class="cf-sec" id="cf-over" ${doneOpen ? 'open' : ''}><summary>✅ أنجزن النسخ (${over.length})</summary>${table(over)}</details>` : '')
      + withdrawnHtml('copies', students(inCourse(data.items.filter(x => isWithdrawn(x.e)))).map(s => ({ name: `<a href="#/student/${s.id}">${esc(s.name)}</a>`, since: s.items[0].e.withdrawn_on, sub: s.items[0].teacher,
        body: s.items.map(x => `<div class="cb-line"><span class="cb-when">الأسبوع ${x.week} · ${MEET[x.meeting - 1]}</span> ${x.done ? '<span class="badge ok">✅ أنجزت</span>' : ''} ${x.note ? `<small>${esc(x.note)}</small>` : ''}</div>`).join('') })));
    list.flatMap(s => s.items).filter(x => sent(x) && !pics.has(x.up.id)).slice(0, 12).forEach(show); // أول الصور المنتظرة تظهر وحدها
    $('#cf-over')?.addEventListener('toggle', e => { doneOpen = e.target.open; });
  }
  async function show(x) { const id = x.up.id; if (pics.has(id)) return; pics.set(id, null);
    try { pics.set(id, await rpc('my_upload_files', { p_upload: id })); } catch (e) { pics.delete(id); return toastError(e); }
    if ($('#cf-body') && !document.querySelector('.modal-backdrop')) draw(); }
  const page = () => setPageCourse(st.course === ALL ? null : st.course);
  page(); draw();

  const reload = async () => { data = await load(courses); pics.clear(); if (el.contains($('#cf-body'))) draw(); };
  $('#cf-course').addEventListener('change', e => { st.course = e.target.value; page(); draw(); });
  $('#cf-teacher').addEventListener('change', e => { st.teacher = e.target.value; draw(); });
  $('#cf-q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  /** حفظ «أنجزت» أو إلغائها. lahn: عدد اللحون، أو null بدون عدد */
  async function save(x, on, lahn = null) {
    if (busy.has(x.key)) return;
    const was = alertOf(x), edit = on && x.done; busy.add(x.key); draw();
    try {
      if (on && sent(x)) { await rpc('review_upload', { p_upload: x.up.id, p_sent_at: x.up.sent_at, p_accept: true, p_note: null, p_lahn: data.counts ? lahn : null }); x.up.state = 'accepted'; refreshBell(true).catch(() => {}); }
      else if (on) await run(sb.from('copy_done').upsert({ eval_id: x.eval_id, meeting: x.meeting, student_id: x.sid, ...(data.counts ? { lahn } : {}) }, { onConflict: 'eval_id,meeting' }));
      else await run(sb.from('copy_done').delete().eq('eval_id', x.eval_id).eq('meeting', x.meeting));
      const now = data.items.find(i => i.key === x.key); if (now) { now.done = on ? now.done || new Date().toISOString() : null; now.lahn = on ? lahn : null; if (!on && now.up?.id && now.up.state === 'accepted') now.up.state = 'waiting'; } // قد تكون القائمة تحدّثت أثناء الحفظ
      const n = total(x.sid, x.course.id), a = alertOf(now || x);
      if (on && a === 'full' && was !== 'full') toast(`🔔 ${x.name}: مجموعها ${lahnText(n)}، لازم تنتقل للمستوى الأول`, 'warn', 7000);
      else if (on && a === 'near' && was !== 'near') toast(`⚠️ ${x.name}: مجموعها ${lahnText(n)}، قربت توصل الحد`, 'warn', 6000);
      else toast(!on ? `${x.name}: رجعت لمن باقي عليهن نسخ` : edit ? `${x.name}: تم تغيير العدد إلى ${lahnText(lahn)}` : `${x.name}: أنجزت النسخ${lahn ? `، ${lahnText(lahn)}` : ''}`);
    } catch (err) {
      if (on && x.up?.id && err.raw?.code === 'P0001') { toastError(err); reload().catch(toastError); } else if (err.raw?.code === '23503') { toast('المعلمة حذفت هذا التقييم. حدّثنا القائمة لك.', 'warn'); reload().catch(toastError); } else toastError(err);
    }
    busy.delete(x.key); if ($('#cf-body')) draw();
  }
  /** كم لحن كان عندها في هذا النسخ؟ ضغطة واحدة على العدد تحفظ */
  function askLahn(x) {
    const n = total(x.sid, x.course.id) - (x.done ? x.lahn || 0 : 0);
    const hint = x.up?.words?.length && (x.up.text || x.up.sure) ? x.up.words.length : 0;
    const m = modal({ title: `كم لحن عند ${x.name}؟`, body: `<div class="muted">الأسبوع ${x.week} · ${MEET[x.meeting - 1]}${n ? ` — <b>السابق: ${lahnText(n)}</b>` : ''}</div>${x.note ? `<div class="alert" style="white-space:pre-wrap;margin-top:.6rem">${esc(x.note)}</div>` : ''}${hint ? `<div class="up-copy" style="margin:.6rem 0 0">${wordsHtml(x.up)}<small>المكتوب: ${hint === 1 ? 'كلمة واحدة' : hint === 2 ? 'كلمتان' : `${hint} كلمات`}</small></div>` : ''}
      <div class="cf-nums">${Array.from({ length: 10 }, (_, i) => `<button type="button" class="btn ${x.lahn === i + 1 ? '' : 'secondary'}" data-n="${i + 1}">${i + 1}</button>`).join('')}</div>
      <div class="cf-other"><label for="cf-more" style="margin:0">أكثر من 10:</label><input type="number" id="cf-more" min="1" max="999" inputmode="numeric" value="${x.lahn > 10 ? x.lahn : ''}"><button type="button" class="btn sm" id="cf-more-ok">حفظ</button></div>`, foot: '<button class="btn ghost" data-close>إلغاء</button>' });
    const pick = v => { m.close(); save(x, true, v); };
    m.el.querySelector('.cf-nums').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (b) pick(+b.dataset.n); });
    const more = () => { const i = m.el.querySelector('#cf-more'), v = +i.value; if (Number.isInteger(v) && v >= 1 && v <= 999) pick(v); else { toast('اكتبي عددًا من 1 إلى 999', 'warn'); i.focus(); } };
    m.el.querySelector('#cf-more-ok').addEventListener('click', more);
    m.el.querySelector('#cf-more').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); more(); } });
  }
  /** نقلها للمستوى الأول في هذه الدورة. وإذا كانت مسجلة في دورة بعدها بالمستوى الثاني تُسأل الإدارة عنها أيضًا */
  function move(x) {
    const first = levels.find(l => isFirstLevel(l.name) && !isUnsetLevel(l.name)); if (!first) return toast('ما لقينا مستوى اسمه «الأول» في الإعدادات', 'warn');
    return openLevelChange({ enrollment: { ...x.e, full_name: x.name }, newLevelId: first.id, onSaved: async () => {
      try {
        for (const o of later(x.e).filter(y => y.current_level_id && !isFirst(y) && !isUnsetLevel(y.current_level_name))) {
          const name = courses.find(c => c.id === o.course_id)?.name || 'الدورة التالية';
          if (await confirmDialog(`${x.name} مسجلة أيضًا في «${name}» وهي هناك في «${o.current_level_name}». ننقلها للمستوى الأول هناك كمان؟`, { title: 'الدورة التالية', confirmText: 'نعم، انقليها' })) await run(sb.rpc('change_level', { p_student: x.sid, p_course: o.course_id, p_level: first.id, p_week: null, p_note: null }));
        }
        await reload();
      } catch (err) { toastError(err); }
    } });
  }
  const find = k => data.items.find(i => i.key === k);
  $('#cf-body').addEventListener('click', e => {
    const b = e.target.closest('[data-done], [data-lahn], [data-redo], [data-words], [data-show], [data-pic]'); if (!b) return;
    if (b.dataset.pic) { const p = [...pics.values()].flat().find(y => y?.id === b.dataset.pic); return p && viewPic(p.data); }
    const x = find(b.dataset.done || b.dataset.lahn || b.dataset.redo || b.dataset.words || b.dataset.show); if (!x || busy.has(x.key)) return;
    if (b.dataset.show) return show(x);
    if (b.dataset.words) return editWords({ ...x.up, note: x.note }, x.name, reload);
    if (b.dataset.redo) return askRedo({ name: x.name, kind: 'copy', onSend: async note => { try { await rpc('review_upload', { p_upload: x.up.id, p_sent_at: x.up.sent_at, p_accept: false, p_note: note, p_lahn: null }); refreshBell(true).catch(() => {}); } finally { await reload(); } } });
    if (b.dataset.lahn) return askLahn(x);
    if (x.done) return save(x, false);
    return counted(x) ? askLahn(x) : save(x, true);
  });
  $('#cf-alerts').addEventListener('click', e => { const b = e.target.closest('[data-move]'), x = b && find(b.dataset.move); if (x) Promise.resolve(move(x)).catch(toastError); });
  $('#cf-limit-edit')?.addEventListener('click', () => formModal({ title: 'حد اللحون في الدورة', fields: `<div class="field"><label>بعد كم لحن تنتقل الطالبة للمستوى الأول؟</label><input type="number" name="n" min="1" max="999" required value="${limit}"></div><div class="muted">يطلع لك التنبيه لما يبقى لها لحن واحد، ولما توصل الحد.</div>`,
    onSubmit: async d => { await run(sb.from('app_settings').upsert({ key: 'copy_lahn_limit', value: +d.n, description: 'عدد اللحون في الدورة الذي تنتقل بعده الطالبة من المستوى الثاني إلى الأول' })); invalidate('settings'); limit = +d.n; toast('تم حفظ الحد'); draw(); } }));
  $('#cf-print').addEventListener('click', () => window.print());
  $('#cf-exp').addEventListener('click', () => exportXlsx([['الرقم', 'الطالبة', 'المستوى', 'المعلمة', 'الفترة', 'الدورة', 'الأسبوع', 'اللقاء', 'تقييم المعلمة', 'ملاحظة المعلمة', 'النسخ', 'أنجزت النسخ', 'عدد اللحون', 'مجموعها في الدورة'],
    ...shown().flatMap(s => s.items.map(x => [x.e.student_no, s.name, x.e.current_level_name || '', x.teacher, x.period, x.course.name, x.week, MEET[x.meeting - 1], x.opts.map(o => optOf.get(o)?.label).filter(Boolean).join('، '), x.note, x.up?.text || (x.up?.sure ? x.up.words.join('، ') : ''), x.done ? 'نعم' : 'لا', x.lahn || '', total(x.sid, x.course.id) || '']))], 'متابعة النسخ', 'النسخ'));
  // علامة ضغطتها معلمة والصفحة مفتوحة: تظهر عند الرجوع إليها
  const back = () => { if (!$('#cf-body')) return document.removeEventListener('visibilitychange', back); if (!document.hidden && !busy.size) reload().catch(() => {}); };
  document.addEventListener('visibilitychange', back);
}
