// الجولات (تحديث 093): جولة تفقدية للمشرفة العامة على طالبات كل المجموعات في لقاء واحد. للإدارة فقط.
// الضغط هنا يُحفظ في tour_done وحده: رموز المشرفة (sup_marks) تُقرأ لمعرفة من دخلت التلاوة، ولا يُكتب فيها شيء.
import { sb, run, fetchAll, getCourses, getSettings, getFieldOptions, currentCourseOf, isAdmin, invalidate } from '../db.js';
import { setPageCourse } from '../theme.js';
import { esc, options, emptyState, toast, toastError, arCompare, debounce, confirmDialog, formModal, modal } from '../ui.js';
import { normalizeName } from '../normalize.js';
import { nameToSave } from '../cleanname.js';
import { withdrawnMap, withdrawnPoints } from '../withdrawn.js';
import { markLogic, ordName, fill } from '../marklogic.js';
import { HOLIDAY } from '../holidays.js';
import { optionChip } from './teacher.js';

const KEY = 'tours_f';
const NEED_SQL = 'لحفظ الجولات نفّذي ملف التحديث <b>093_tours.sql</b> في Supabase.';
// ما يظهر في مربع الطالبة ونص التقرير: تحددهما الإدارة من زر «الإعدادات» في الصفحة (app_settings ← tours_settings)
const SHOW = { level: 'المستوى', amount: 'مقدار المقرر', copy: 'النسخ والتسجيل (اختيار المعلمة من القائمة الثانية)' };
const DEF = { level: true, amount: true, copy: true, head: '> شُعلات مُـنجزة 🔥:', head_left: '> شُعلات مُـتبقية 🔥:', row: '*• {المجموعة}: {العدد}✨.*' };
const missingTable = e => ['42P01', 'PGRST205'].includes(e.raw?.code);

// التنسيق هنا لا في style.css حتى لا يعتمد التحديث على رقم نسخة الملف في index.html
const CSS = `<style>
.tr-g { margin: 0 0 .6rem; padding: 0; min-width: 0; } .tr-g > .tr-in { padding: 0 .9rem .9rem; }
.tr-gh { display: flex; align-items: center; gap: .7rem; width: 100%; padding: .75rem .9rem; border: 0; background: none; font: inherit; color: inherit; text-align: start; cursor: pointer; } .tr-gh > b { flex: 1; min-width: 0; font-size: 1.08rem; color: var(--rose-800); }
.tr-gh .n { font-size: 1.25rem; font-weight: 700; color: var(--rose-800); } .tr-gh small { color: var(--muted); min-width: 92px; } .tr-gh::after { content: '▾'; color: var(--rose-700); transition: transform .15s; } .tr-g.is-open .tr-gh::after { transform: rotate(180deg); }
.tr-sum { display: flex; align-items: baseline; gap: .7rem; padding: 0 .9rem; margin-bottom: .6rem; } .tr-sum b { flex: 1; } .tr-sum .n { font-weight: 700; } .tr-sum small { color: var(--muted); min-width: 92px; margin-inline-end: 1.3rem; }
@media (min-width: 701px) { .tr-g .tr-grid { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); } }
.tr-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .55rem; }
.tr-s { display: flex; flex-direction: column; align-items: flex-start; gap: .3rem; min-width: 0; padding: .65rem .7rem; text-align: start; font: inherit; color: inherit; cursor: pointer; background: #fff; border: 1.5px solid var(--rose-200); border-radius: 14px; }
.tr-s:hover, .tr-s:focus-visible { border-color: var(--rose-600); } .tr-s:disabled { cursor: default; opacity: .7; }
.tr-s b { overflow-wrap: anywhere; line-height: 1.45; } .tr-s small { color: var(--muted); }
.tr-s.has-copy { background: #fff4d6; border-color: #dfa32e; } .tr-s.has-copy:hover, .tr-s.has-copy:focus-visible { border-color: #a8741a; }
.tr-s.is-done:not(.has-copy) { background: var(--rose-50); }
.tr-g details { margin-top: .8rem; } .tr-g summary { cursor: pointer; font-weight: 700; color: var(--rose-800); padding: .3rem 0; }
.tr-head { margin-bottom: .6rem; } .tr-ic { font-size: 1.15rem; min-width: 46px; justify-content: center; }
.tr-where { margin-bottom: .7rem; } .tr-where summary { cursor: pointer; color: var(--rose-800); font-weight: 600; padding: .2rem 0; } .tr-where .filters { margin-top: .5rem; }
.tr-names { line-height: 1.9; color: var(--muted); }
@media (max-width: 700px) { .tr-f { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .6rem; } }
</style>`;

/** مجموعات الدورة وطالباتها ورموز التلاوة. لا يتغيّر بتغيير اللقاء */
async function loadCourse(course) {
  const groups = (await run(sb.from('sup_groups').select('*').eq('course_id', course.id).order('created_at'))).filter(g => g.kind !== 'absence' && g.is_active !== false);
  const ids = groups.map(g => g.id), of = (t, f = q => q) => ids.length ? fetchAll(() => f(sb.from(t).select('*').in('group_id', ids)).order('id')) : [];
  const [syms, studs, marks, out, outAt, enr] = await Promise.all([of('sup_symbols'), of('sup_students'), of('sup_marks', q => q.eq('kind', 'lqa')), withdrawnMap(course.id), withdrawnPoints(course.id),
    fetchAll(() => sb.from('v_enrollments').select('student_id, current_level_name').eq('course_id', course.id).order('student_id'))]);
  const symById = new Map(syms.map(s => [s.id, s])), markMap = new Map(marks.map(m => [`${m.sup_student_id}|${m.week_no}|${m.day_no}|lqa`, m])), levelOf = new Map(enr.map(e => [e.student_id, e.current_level_name]));
  for (const g of groups) {
    g.logic = markLogic({ G: g, syms: syms.filter(s => s.group_id === g.id), markMap, symById, pendMap: new Map((g.import_layout?.pending || []).map(p => [`${p.s}|${p.w}|${p.d}|${p.k}`, p])) });
    g.students = studs.filter(s => s.group_id === g.id).map(s => ({ id: s.id, sid: s.student_id, name: nameToSave(s.full_name), level: levelOf.get(s.student_id) || '' })).sort((a, b) => arCompare(a.name, b.name));
  }
  const last = marks.reduce((a, m) => m.week_no > a.w || (m.week_no === a.w && m.day_no > a.d) ? { w: m.week_no, d: m.day_no } : a, { w: 1, d: 1 }); // آخر لقاء سجّلت فيه المشرفات
  return { groups, markMap, out, outAt, last, enrolled: new Set(levelOf.keys()) };
}
/** ما يخص اللقاء: مقدار المقرر والنسخ من المعلمة، ومن أنجزن، والجولات. ready = false قبل ملف 093 */
async function loadMeeting(course, w, d) {
  const at = (t, cols) => fetchAll(() => sb.from(t).select(cols).eq('course_id', course.id).eq('week_no', w).eq('day_no', d).order(t === 'tour_done' ? 'student_id' : 'round_no'));
  const evalRows = cols => fetchAll(() => sb.from('teacher_week_evals').select(cols).eq('course_id', course.id).eq('week_no', w).order('id'));
  const evals = d > 2 ? [] : evalRows(`id, student_id, m${d}_opt2_id, m${d}_amount, m${d}_copy`).catch(e => { if (e.raw?.code === '42703') return evalRows('*'); throw e; }); // قبل ملف 088
  let ready = true;
  const soft = p => p.catch(e => { if (!missingTable(e)) throw e; ready = false; return []; });
  const [evs, done, rounds] = await Promise.all([evals, soft(at('tour_done', 'student_id, round_no')), soft(at('tour_rounds', 'round_no'))]);
  const amount = new Map(), copy = new Set(), opt = new Map();
  for (const e of evs) { const a = e[`m${d}_amount`]; if (a) amount.set(e.student_id, [...new Set([...(amount.get(e.student_id) || []), a])]); if (e[`m${d}_copy`]) copy.add(e.student_id); const o = e[`m${d}_opt2_id`]; if (o) opt.set(e.student_id, [...new Set([...(opt.get(e.student_id) || []), o])]); }
  return { amount, copy, opt, ready, done: new Map(done.map(x => [x.student_id, x.round_no])), round: Math.max(1, ...rounds.map(r => r.round_no), ...done.map(x => x.round_no)) };
}

/** رموز التلاوة في لقاء واحد: طلب صغير يتكرر والصفحة مفتوحة */
const loadMarks = (C, w, d) => fetchAll(() => sb.from('sup_marks').select('id, group_id, sup_student_id, week_no, day_no, kind, symbol_id').in('group_id', C.groups.map(g => g.id)).eq('week_no', w).eq('day_no', d).eq('kind', 'lqa').order('id'));
const EVERY = 15000; // كل كم تتحدّث الصفحة وحدها

export async function render(el, { query = {} }) {
  if (!isAdmin()) { el.innerHTML = '<div class="alert err">هذه الصفحة للإدارة فقط</div>'; return; }
  invalidate('courses');
  invalidate('settings');
  const [courses, sets, allOpts] = await Promise.all([getCourses(), getSettings(), getFieldOptions()]), optOf = new Map(allOpts.map(o => [o.id, o]));
  let S = { ...DEF, ...sets.tours_settings };
  if (!courses.length) { el.innerHTML = '<div class="alert">لا توجد دورات بعد. <a href="#/courses">أنشئي دورة</a> أولًا.</div>'; return; }
  let st = { course: currentCourseOf(courses).id, group: '' };
  try { st = { ...st, ...JSON.parse(sessionStorage.getItem(KEY) || '{}') }; } catch { /* تجاهل */ }
  if (query.course) st.course = query.course;
  if (!courses.some(c => c.id === st.course)) st.course = currentCourseOf(courses).id;
  let C, M, w = 1, d = 1, q = '', token = 0;
  let lateNo = 0, edits = 0, touched = 0; // عدد الضغطات، ووقت آخر لمسة: التحديث التلقائي لا يسبق ضغطة ولا يقطعها
  const late = new Map(); // من ظهرن والصفحة مفتوحة: يُضفن آخر القائمة حتى لا تتحرك المربعات تحت الإصبع
  const busy = new Set(), opened = new Set(); // طالبات يجري حفظهن، وقوائم مفتوحة
  const course = () => courses.find(c => c.id === st.course);

  el.innerHTML = `${CSS}<nav class="tabs no-print"><a class="tab-link" href="#/supervision">🌸 المجموعات</a><a class="tab-link" href="#/tours" aria-current="page" style="color:var(--rose-700);border-bottom-color:var(--rose-600)">🔎 الجولات</a></nav>
    <div class="page-head tr-head"><div><h1>الجولات</h1></div>
      <div class="actions"><button class="btn secondary tr-ic" data-copy="now" title="نسخ تقرير المنجزات" aria-label="نسخ تقرير المنجزات">✔️</button><button class="btn secondary tr-ic" data-copy="left" title="نسخ تقرير المتبقيات" aria-label="نسخ تقرير المتبقيات">✖️</button>
        <button class="btn ghost tr-ic" id="tr-set" title="إعدادات الجولات" aria-label="إعدادات الجولات">⚙️</button><button class="btn" id="tr-new">🔄 تصفير العدّاد</button></div></div>
    <div id="tr-sql"></div>
    <details class="tr-where no-print"><summary id="tr-now"></summary><div class="filters tr-f">
      <div><label for="tr-course">الدورة</label><select id="tr-course">${options([...courses].reverse(), st.course)}</select></div>
      <div><label for="tr-week">الأسبوع</label><select id="tr-week"></select></div>
      <div><label for="tr-day">اللقاء</label><select id="tr-day"></select></div>
      <div class="grow"><label for="tr-q">بحث</label><input type="search" id="tr-q" placeholder="اسم الطالبة"></div></div></details>
    <div id="tr-body"></div>`;
  const $ = s => el.querySelector(s);

  /** حالة كل طالبات المجموعة في اللقاء: left باقيات، done أنجزن، absent غائبات، unknown لم تُسجَّل تلاوتهن، unlinked بلا سجل في الدورة */
  function split(g) {
    const r = { left: [], done: [], absent: [], unknown: [], unlinked: [], holiday: g.logic.hol(w, d), none: w > (g.total_weeks || 1) || d > g.logic.spw() };
    if (r.holiday || r.none) return r;
    for (const s of g.students) {
      const p = C.outAt.get(s.sid); if (p ? p.w < w || (p.w === w && p.d <= d) : C.out.has(s.sid)) continue; // منسحبة
      const v = g.logic.val(w, 'lqa', d, s.id);
      if (M.done.has(s.sid)) r.done.push(s);
      else if (g.logic.isAbs(v)) r.absent.push(s);
      else if (!s.sid || !C.enrolled.has(s.sid)) r.unlinked.push(s);
      else if (v || g.logic.isFirst(w, d, s.id)) r.left.push(s); // أول لقاء للطالبة بلا رمز عند المشرفة
      else r.unknown.push(s);
    }
    return r;
  }
  const inRound = (r, n) => r.done.filter(s => M.done.get(s.sid) === n).length;
  const entered = r => r.left.length + r.done.length;
  // اختيار المعلمة من القائمة الثانية في هذا اللقاء. من عليها نسخ يتلوّن مربعها، ومن ليس عليها لا يُكتب عنها شيء
  const optsOf = s => (M.opt.get(s.sid) || []).map(o => optOf.get(o)).filter(Boolean);
  const isCopy = o => /نسخ/.test(o.label) && !/(بدون|بلا|دون|ما عليها|ليس عليها)\s*نسخ/.test(o.label);
  const hasCopy = s => S.copy && (M.copy.has(s.sid) || optsOf(s).some(isCopy));
  const chips = s => (S.level && s.level ? `<span class="badge grey">${esc(s.level)}</span>` : '')
    + (S.amount ? `<small>📖 ${M.amount.has(s.sid) ? esc(M.amount.get(s.sid).join('، ')) : 'المقرر ما تحدد'}</small>` : '')
    + (S.copy ? optsOf(s).map(optionChip).join('') + (M.copy.has(s.sid) && !optsOf(s).some(isCopy) ? '<span class="badge warn">✍️ نسخ</span>' : '') : '');
  const square = s => { const n = M.done.get(s.sid);
    return `<button type="button" class="tr-s ${n ? 'is-done' : ''} ${hasCopy(s) ? 'has-copy' : ''}" data-sid="${s.sid}" aria-pressed="${!!n}" title="${n ? 'إلغاء الإنجاز' : 'أنجزت'}" ${M.ready && !busy.has(s.sid) ? '' : 'disabled'}><b class="nm">${n ? '✅ ' : ''}${esc(s.name)}</b>${chips(s)}${n && M.round > 1 ? `<small>الجولة ${n}</small>` : ''}</button>`; };
  const grid = l => `<div class="tr-grid">${l.map(square).join('')}</div>`;
  const fold = (k, title, body) => `<details data-k="${k}" ${q || opened.has(k) ? 'open' : ''}><summary>${title}</summary>${body}</details>`;

  /** المفتوحة هي التي ضغطتها. وفي البحث: كل مجموعة فيها نتيجة */
  const nqOpen = (g, r) => { const nq = normalizeName(q); return nq ? [r.left, r.done, r.unknown, r.absent, r.unlinked].some(l => l.some(s => normalizeName(s.name).includes(nq))) : st.group === g.id; };
  function groupHtml(g, r) {
    const isOpen = nqOpen(g, r), nq = normalizeName(q), f = l => nq ? l.filter(s => normalizeName(s.name).includes(nq)) : l, names = l => `<div class="tr-names">${l.map(s => esc(s.name)).join('، ')}</div>`;
    const left = f(r.left).sort((a, b) => (late.get(a.sid) || 0) - (late.get(b.sid) || 0)), done = f(r.done).sort((a, b) => M.done.get(b.sid) - M.done.get(a.sid) || arCompare(a.name, b.name)), unk = f(r.unknown), abs = f(r.absent), unl = f(r.unlinked);
    const body = r.none ? '<div class="muted">هذا اللقاء ليس ضمن لقاءات المجموعة</div>' : r.holiday ? `<div class="muted">${HOLIDAY} إجازة رسمية</div>`
      : `${left.length ? grid(left) : `<div class="muted">${nq ? 'لا توجد نتائج هنا' : r.done.length ? '🌸 كل من دخلن التلاوة أنجزن' : 'ما سجّلت المشرفة من دخلن التلاوة بعد'}</div>`}
        ${done.length ? fold('d' + g.id, `✅ أنجزن (${done.length})`, grid(done)) : ''}
        ${unk.length ? fold('u' + g.id, `⏳ لم تُسجَّل تلاوتهن بعد (${unk.length})`, `<div class="muted" style="margin-bottom:.5rem">لا يدخلن في العدد إلا إذا سجّلتهن المشرفة أو ضغطتِ على اسم إحداهن.</div>${grid(unk)}`) : ''}
        ${abs.length ? fold('a' + g.id, `غائبات عن التلاوة (${abs.length})`, names(abs)) : ''}
        ${unl.length ? fold('n' + g.id, `⚠️ أسماء غير مربوطة بسجل الدورة (${unl.length})`, `<div class="muted">اربطيها من <a href="#/sgroup/${g.id}?tab=setup">إعداد المجموعة</a> حتى تدخل في الجولة.</div>${names(unl)}`) : ''}`;
    return `<section class="card tr-g ${isOpen ? 'is-open' : ''}" data-g="${g.id}"><button type="button" class="tr-gh" data-pick="${g.id}" aria-expanded="${isOpen}"><b>${esc(g.name)}</b><span class="n">✔ ${inRound(r, M.round)}</span><small>باقي ${r.left.length} من ${entered(r)}</small></button>${isOpen ? `<div class="tr-in">${body}</div>` : ''}</section>`;
  }
  /** تقريران منفصلان: now من أنجزن في الجولة، left الباقيات */
  const reportText = (rows, head, k) => [head, ...(head ? [''] : []), ...rows.map(x => fill(S.row, { 'المجموعة': x.name, 'العدد': x[k] }))].join('\n');
  let texts = {};
  function draw() {
    sessionStorage.setItem(KEY, JSON.stringify(st));
    $('#tr-sql').innerHTML = M.ready ? '' : `<div class="alert warn">${NEED_SQL}</div>`;
    $('#tr-now').textContent = [course().name, `الأسبوع ${w}`, `اللقاء ${ordName(d)}`, `الجولة ${M.round}`, q.trim() && `بحث: ${q.trim()}`].filter(Boolean).join(' · ');
    el.querySelectorAll('[data-copy]').forEach(b => { b.disabled = !C.groups.length; });
    $('#tr-new').disabled = !M.ready || !C.groups.length;
    if (!C.groups.length) { $('#tr-body').innerHTML = `<div class="card">${emptyState('ما في مجموعات مشرفات في هذه الدورة', 'flower')}</div>`; return; }
    const parts = C.groups.map(g => ({ g, r: split(g) }));
    if (st.group && !C.groups.some(g => g.id === st.group)) st.group = '';
    const rows = parts.filter(x => !x.r.none && !x.r.holiday).map(({ g, r }) => ({ id: g.id, name: g.name, all: entered(r), now: inRound(r, M.round), left: r.left.length }));
    const add = k => rows.reduce((a, x) => a + x[k], 0), sum = { id: '', name: 'كل المجموعات', all: add('all'), now: add('now'), left: add('left') };
    texts = { now: reportText(rows, S.head, 'now'), left: reportText(rows, S.head_left, 'left') };
    $('#tr-body').innerHTML = `
      <div class="tr-sum"><b>كل المجموعات</b><span class="n">✔ ${sum.now}</span><small>باقي ${sum.left} من ${sum.all}</small></div>
      ${parts.some(({ g }) => g.logic.noCard(w, d)) ? '<div class="alert">هذا آخر لقاء في الدورة، وليس فيه بطاقة عند المشرفات.</div>' : ''}
      ${parts.map(x => groupHtml(x.g, x.r)).join('')}`;
  }
  function drawPickers() {
    const W = Math.max(1, ...C.groups.map(g => g.total_weeks || 1)), D = Math.max(1, ...C.groups.map(g => g.logic.spw()));
    w = Math.min(w, W); d = Math.min(d, D);
    $('#tr-week').innerHTML = options(Array.from({ length: W }, (_, i) => ({ id: i + 1, name: `الأسبوع ${i + 1}` })), w);
    $('#tr-day').innerHTML = options(Array.from({ length: D }, (_, i) => ({ id: i + 1, name: `اللقاء ${ordName(i + 1)}` })), d);
  }
  /** full: الدورة كلها. keep: البقاء على اللقاء المفتوح */
  async function load({ full = false, keep = false } = {}) {
    const t = ++token, c = course(); let nc = C;
    if (full) { nc = await loadCourse(c); if (t !== token) return; }
    const nw = full && !keep ? nc.last.w : w, nd = full && !keep ? nc.last.d : d, nm = await loadMeeting(c, nw, nd);
    if (t !== token || !$('#tr-body')) return;
    C = nc; M = nm; w = nw; d = nd; late.clear(); drawPickers(); draw();
  }
  const quiet = () => !busy.size && Date.now() - touched > 800 && !document.querySelector('.modal-backdrop');
  const leftIds = () => new Set(C.groups.flatMap(g => split(g).left.map(s => s.sid)));
  /** ما سجّلته المعلمات والمشرفات أثناء الجولة، بدون أن يتغيّر مكان الصفحة ولا ما هو مفتوح فيها */
  async function refresh() {
    if (!M || !C.groups.length || !quiet()) return;
    const t = token, n = edits, c = C, at = [w, d], [rows, nm] = await Promise.all([loadMarks(c, w, d), loadMeeting(course(), w, d)]);
    if (t !== token || n !== edits || c !== C || at[0] !== w || at[1] !== d || !$('#tr-body') || !quiet()) return; // تغيّر شيء أثناء الطلب: المرة القادمة
    const sig = (marks, m) => JSON.stringify([marks.map(x => x.sup_student_id + x.symbol_id).sort(), [...m.done].sort(), m.round, m.ready, [...m.amount].sort(), [...m.copy].sort(), [...m.opt].sort()]);
    const now = [...C.markMap.values()].filter(x => x.week_no === w && x.day_no === d);
    if (sig(now, M) === sig(rows, nm)) return;
    const was = leftIds();
    for (const [k, x] of C.markMap) if (x.week_no === w && x.day_no === d) C.markMap.delete(k);
    for (const x of rows) C.markMap.set(`${x.sup_student_id}|${w}|${d}|lqa`, x);
    M = nm; for (const sid of leftIds()) if (!was.has(sid)) { late.delete(sid); late.set(sid, ++lateNo); }
    const seen = [...el.querySelectorAll('.tr-s')].find(b => b.getBoundingClientRect().bottom > 60 && b.offsetParent), sid = seen?.dataset.sid, top = seen?.getBoundingClientRect().top;
    draw();
    const same = sid && scrollY > 0 && el.querySelector(`.tr-s[data-sid="${sid}"]`); if (same) window.scrollBy(0, same.getBoundingClientRect().top - top);
  }
  const change = o => load(o).catch(toastError);
  setPageCourse(st.course);
  await load({ full: true });

  $('#tr-course').addEventListener('change', e => { st.course = e.target.value; st.group = ''; opened.clear(); setPageCourse(st.course); change({ full: true }); });
  $('#tr-week').addEventListener('change', e => { w = +e.target.value; change(); });
  $('#tr-day').addEventListener('change', e => { d = +e.target.value; change(); });
  $('#tr-q').addEventListener('input', debounce(e => { q = e.target.value; draw(); }));
  $('#tr-body').addEventListener('toggle', e => { const k = e.target.dataset?.k; if (k && !q) e.target.open ? opened.add(k) : opened.delete(k); }, true);
  $('#tr-new').addEventListener('click', async e => {
    const n = M.round + 1, b = e.currentTarget, m = M, at = { course_id: st.course, week_no: w, day_no: d, round_no: n };
    if (!await confirmDialog(`يبدأ العدّ من صفر للجولة ${n}، ومن أنجزن قبلها يبقين تحت مع المنجزات. انسخي تقرير هذه الجولة قبل التصفير.`, { title: 'تصفير العدّاد', confirmText: 'تصفير' })) return;
    b.disabled = true;
    try { await run(sb.from('tour_rounds').upsert(at, { onConflict: 'course_id,week_no,day_no,round_no', ignoreDuplicates: true })); m.round = Math.max(m.round, n); toast(`بدأت الجولة ${n} من صفر`); } catch (err) { toastError(err); }
    draw();
  });
  $('#tr-set').addEventListener('click', () => formModal({ title: 'إعدادات الجولات',
    fields: `<div class="field"><label>ما يظهر في مربع الطالبة مع اسمها</label>${Object.entries(SHOW).map(([k, l]) => `<div><label style="font-weight:500"><input type="checkbox" name="${k}" ${S[k] ? 'checked' : ''}> ${l}</label></div>`).join('')}</div>
      <div class="field"><label for="tr-head">أول سطر في تقرير المنجزات</label><input id="tr-head" name="head" maxlength="200" value="${esc(S.head)}"></div>
      <div class="field"><label for="tr-head-left">أول سطر في تقرير المتبقيات</label><input id="tr-head-left" name="head_left" maxlength="200" value="${esc(S.head_left)}"></div>
      <div class="field"><label for="tr-row">سطر كل مجموعة في التقريرين</label><input id="tr-row" name="row" maxlength="200" required value="${esc(S.row)}"><small class="muted">اتركي {المجموعة} و{العدد} كما هما: يتبدّلان باسم المجموعة وعددها.</small></div>`,
    onSubmit: async v => {
      if (!v.row.includes('{العدد}')) { toast('سطر المجموعة يحتاج {العدد}', 'warn'); return false; }
      const next = { level: v.level, amount: v.amount, copy: v.copy, head: v.head.trim(), head_left: v.head_left.trim(), row: v.row.trim() };
      await run(sb.from('app_settings').upsert({ key: 'tours_settings', value: next, description: 'ما يظهر في صفحة الجولات ونص تقريرها' }));
      invalidate('settings'); S = next; draw(); toast('تم حفظ إعدادات الجولات');
    } }));
  // ✔ تقرير المنجزات و✖ تقرير المتبقيات: ضغطة تنسخ، بدون أن يأخذ النص مكانًا في الصفحة
  el.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    const t = texts[b.dataset.copy], name = b.dataset.copy === 'now' ? 'تقرير المنجزات' : 'تقرير المتبقيات';
    try { await navigator.clipboard.writeText(t); toast(`تم نسخ ${name}`); }
    catch { modal({ title: name, body: `<p class="muted" style="margin-top:0">تعذّر النسخ من الزر. حدّدي النص وانسخيه.</p><textarea readonly rows="8" style="width:100%">${esc(t)}</textarea>` }); }
  }));
  $('#tr-body').addEventListener('click', async e => {
    const pick = e.target.closest('[data-pick]'); if (pick) { // تُفتح مجموعة واحدة، فلا تمرّين على غيرها
      const id = pick.dataset.pick, top = pick.getBoundingClientRect().top; st.group = st.group === id ? '' : id; draw();
      const h = el.querySelector(`[data-pick="${id}"]`); window.scrollBy(0, h.getBoundingClientRect().top - Math.max(70, Math.min(top, 200))); h.focus({ preventScroll: true }); return;
    }
    const b = e.target.closest('[data-sid]'); if (!b) return;
    const sid = b.dataset.sid; if (busy.has(sid)) return;
    // تنتقل الطالبة فورًا، وترجع مكانها إذا تعذّر الحفظ
    const m = M, was = m.done.get(sid), key = { student_id: sid, course_id: st.course, week_no: w, day_no: d };
    edits++; busy.add(sid); if (was) m.done.delete(sid); else m.done.set(sid, m.round);
    draw();
    try {
      if (was) await run(sb.from('tour_done').delete().match(key));
      else await run(sb.from('tour_done').upsert({ ...key, round_no: m.round }, { onConflict: 'student_id,course_id,week_no,day_no', ignoreDuplicates: true }));
    } catch (err) { if (was) m.done.set(sid, was); else m.done.delete(sid); toastError(err); }
    busy.delete(sid); if ($('#tr-body')) draw();
  });
  el.addEventListener('pointerdown', () => { touched = Date.now(); }, true);
  const timer = setInterval(() => { if (!$('#tr-body')) return clearInterval(timer); if (!document.hidden) refresh().catch(() => {}); }, EVERY); // تعذّر مرة: يعيد وحده
  // ما سجّلته المشرفات والصفحة مفتوحة يظهر عند الرجوع إليها
  const back = () => { if (!el.isConnected || !$('#tr-body')) return document.removeEventListener('visibilitychange', back); if (!document.hidden && quiet()) load({ full: true, keep: true }).catch(() => {}); };
  document.addEventListener('visibilitychange', back);
}
