// المستحقات للاختبار (تحديث 058، وقاعدته الحالية من تحديث 063): طالبات الدورة اللواتي عليهن اختبار جزء لم يجتزنه بعد.
// اختبار الجزء يكون في دورة بعد الدورة التي أنهته فيها، لا في الدورة نفسها.
// تدخل: من أنهت الجزء في دورة قبل هذه الدورة، أو اختبرت فيه قبلها ولم تجتزه، ما دام اسمها في هذه الدورة وغير منسحبة.
// تخرج: إذا سُجّل لها اجتياز الجزء (أو شهادته) في أي دورة. ومن أنهت الجزء في هذه الدورة، أو اختبرت فيها ولم تجتز، فاختبارها في دورتها القادمة.
// الترتيب (تحديث 070): القوائم تذكر الجزء الذي عليه الدور فقط. فإذا اجتازته استحقت الذي بعده في دورتها التالية، لا في الدورة نفسها.
// وما ينتظر دوره (locked) يظهر مظللًا عند المعلمة فقط.
// الإدارة ترى القائمة في صفحة الدورة مقسّمة حسب المعلمة، والمعلمة ترى الجزء بجانب اسم طالبتها في جدولها. الاختبار نفسه في juzexam.js.
import { sb, fetchAll, getCourses, canOpen } from './db.js';
import { esc, arCompare, toast } from './ui.js';
import { juzLabel } from './constants.js';
import { courseSequence } from './lapsed.js';
import { isWithdrawn } from './withdrawn.js';
import { plainName } from './normalize.js';
import { foldAttr, foldBody } from './fold.js';

// التنسيق هنا لا في style.css حتى لا يعتمد التحديث على رقم نسخة الملف في index.html
if (!document.getElementById('jw-css')) document.head.insertAdjacentHTML('beforeend', '<style id="jw-css">.jw{background:#eeeaec!important;color:#6f6369!important;border:1px dashed #b9adb3!important;cursor:pointer;box-shadow:none}.jw:focus-visible{outline:3px solid var(--rose-400);outline-offset:1px}</style>');
/** سمة الجزء الذي لم يحن وقته: الضغط عليه في أي صفحة يوضح السبب */
export const waitAttr = x => `data-wait="${x.n}|${x.wait}" title="بعد اجتياز ${esc(juzLabel(x.wait))}"`;
document.addEventListener('click', e => { const b = e.target.closest?.('[data-wait]'); if (!b) return; const [n, w] = b.dataset.wait.split('|');
  toast(`هذا مش وقته الآن. ما تقدر الطالبة تختبر ${juzLabel(n)} إلا بعد ما تجتاز ${juzLabel(w)}.`, 'warn', 6000); });

/**
 * مسار الطالبة من أرقام أجزائها كلها (المنجزة والمختبَرة والمجتازة): قائمة صاعدة من الجزء 1، وقائمة نازلة من الجزء 30 (سورة الناس).
 * الفاصل بينهما أكبر فراغ في أرقامها، فغالبًا إحداهما فارغة.
 */
export function juzPaths(ns) {
  const l = [...new Set(ns)].sort((a, b) => a - b); if (!l.length) return [[], []];
  let cut = 30 - l.at(-1) >= l[0] - 1 ? l.length : 0, gap = Math.max(30 - l.at(-1), l[0] - 1);
  for (let i = 1; i < l.length; i++) if (l[i] - l[i - 1] - 1 > gap) { gap = l[i] - l[i - 1] - 1; cut = i; }
  return [l.slice(0, cut), l.slice(cut).reverse()];
}
/**
 * الأجزاء غير المجتازة بترتيب اختبارها: [{ n, wait, before }]. wait = الجزء الذي يلزم اجتيازه قبله (null = عليه الدور)، before = ما قبله في مسارها.
 * للطالبة مسار واحد: إن غيّرته فمسارها الحالي هو الذي أنهت فيه جزءًا آخر مرة، وأجزاء مسارها القديم { n, off: true } بلا اختبار (ولا يُحذف شيء).
 * recs: كل سجلاتها (إنجاز واختبار وشهادة). at: ترتيب الدورة. إن لم يُعرف الأحدث بقي المساران.
 */
export function testOrder(recs, open, at) {
  const paths = juzPaths(recs.map(x => x.juz_no)).filter(p => p.length);
  const last = p => recs.filter(x => x.completed && p.includes(x.juz_no)).map(x => [at(x.course_id), x.completed_on || '']).reduce((m, x) => x[0] > m[0] || (x[0] === m[0] && x[1] > m[1]) ? x : m, [-1, '']);
  const [a, b] = paths.map(last), old = !b || (a[0] === b[0] && a[1] === b[1]) ? -1 : a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]) ? 1 : 0;
  return paths.flatMap((p, i) => { const l = p.filter(n => open.has(n)); return l.map((n, x) => i === old ? { n, off: true } : { n, wait: x ? l[x - 1] : null, before: p.slice(0, p.indexOf(n)) }); });
}

/**
 * due = [{ s, juz: [{ n, from }] }] اختبارهن في هذه الدورة، later = [{ s, juz }] اختبارهن في دورتهن القادمة.
 * locked = طالبة ← [{ n, wait, old }] أجزاء تنتظر اجتياز wait. old = أنهته قبل هذه الدورة.
 * enr: طالبات الدورة. rn: ترتيب الدورات بتاريخها. from = الدورة السابقة التي أنهت فيها الجزء، أو null.
 */
export function dueOf(courseId, enr, { prog, tests, certs, rn }) {
  const at = id => rn.get(id) ?? Infinity, mine = at(courseId), before = id => id !== courseId && at(id) < mine, k = x => `${x.student_id}|${x.juz_no}`;
  const over = new Set([...tests.filter(t => t.result === 'passed'), ...certs].map(k)), failedHere = new Set(tests.filter(t => t.result === 'failed' && t.course_id === courseId).map(k));
  const cand = new Map(); // طالبة|جزء ← الدورة السابقة التي أنهته فيها (الأقدم)، أو null إن لم يُسجَّل إلا اختبارها
  for (const p of prog) if (before(p.course_id)) { const c = cand.get(k(p)); if (!c || at(p.course_id) < at(c)) cand.set(k(p), p.course_id); }
  for (const t of tests) if (t.result === 'failed' && before(t.course_id) && !cand.has(k(t))) cand.set(k(t), null);
  const by = new Map(enr.filter(e => !isWithdrawn(e)).map(e => [e.student_id, { s: e, due: [], later: [] }]));
  const put = (f, key, from) => { const [sid, n] = key.split('|'), x = by.get(sid); if (x && !over.has(key)) x[f].push({ n: +n, from }); };
  for (const [key, from] of cand) if (!failedHere.has(key)) put('due', key, from);
  for (const key of new Set([...prog.filter(p => p.course_id === courseId).map(k), ...failedHere])) if (failedHere.has(key) || !cand.has(key)) put('later', key, null);
  const all = new Map([...by.keys()].map(id => [id, []])); for (const x of [...prog, ...tests, ...certs]) all.get(x.student_id)?.push(x);
  const passedAt = new Map(), locked = new Map(); // طالبة|جزء ← ترتيب الدورة التي اجتازته فيها
  for (const x of [...tests.filter(t => t.result === 'passed'), ...certs]) passedAt.set(k(x), Math.min(passedAt.get(k(x)) ?? Infinity, x.course_id === courseId ? mine : at(x.course_id)));
  for (const [id, x] of by) {
    const d = new Map(x.due.map(j => [j.n, j])), l = new Map(x.later.map(j => [j.n, j])); x.due = []; x.later = [];
    for (const { n, wait, off, before: prev } of testOrder(all.get(id), new Set([...d.keys(), ...l.keys()]), at)) {
      if (off) continue;
      if (wait) { if (!locked.has(id)) locked.set(id, []); locked.get(id).push({ n, wait, old: d.has(n) }); }
      else if (d.has(n) && !prev.some(p => passedAt.get(`${id}|${p}`) >= mine)) x.due.push(d.get(n)); // اجتازت ما قبله في هذه الدورة: دورتها القادمة
      else x.later.push(d.get(n) || l.get(n));
    }
  }
  const pick = f => [...by.values()].filter(x => x[f].length).map(x => ({ s: x.s, juz: x[f] })).sort((a, b) => arCompare(a.s.full_name, b.s.full_name));
  return { due: pick('due'), later: pick('later'), locked };
}

/** { due, later, locked, teachers } لدورة. teacherId: طالبات هذه المعلمة فقط. teachers: طالبة ← معلماتها في الدورة */
export async function loadDue(course, teacherId = null) {
  const q = (t, c, f) => fetchAll(() => f(sb.from(t).select(c)).order('id'));
  const [seq, prog, tests, certs, ps, enr] = await Promise.all([courseSequence(), q('juz_progress', 'id, student_id, course_id, juz_no, completed, completed_on', x => x.eq('completed', true)),
    q('juz_tests', 'id, student_id, course_id, juz_no, result', x => x.neq('result', 'not_tested')), q('certificates', 'id, student_id, course_id, juz_no', x => x.eq('issued', true)),
    q('period_students', 'id, student_id, course_id, teacher_periods(teacher_id, teachers(full_name))', x => x.eq('course_id', course.id)),
    fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, participation_status, current_level_name').eq('course_id', course.id).order('student_id'))]);
  const rn = new Map(seq.map(s => [s.course_id, s.rn]));
  const teachers = new Map(); // طالبة ← Map(معرّف المعلمة ← اسمها)
  for (const p of ps) { const t = p.teacher_periods; if (!t || (teacherId && t.teacher_id !== teacherId)) continue; if (!teachers.has(p.student_id)) teachers.set(p.student_id, new Map()); teachers.get(p.student_id).set(t.teacher_id, t.teachers?.full_name || 'معلمة'); }
  const list = teacherId ? enr.filter(e => teachers.has(e.student_id)).map(e => ({ ...e, full_name: plainName(e.full_name) })) : enr;
  return { teachers, ...dueOf(course.id, list, { prog, tests, certs, rn }) };
}

/** [{ id, name, items }] حسب المعلمة بالترتيب، ومن ليس لها معلمة في الدورة آخرًا. one(عنصر) = معلمة واحدة بعينها (التي اختبرت) */
export function byTeacher(items, teachers, one = null) {
  const by = new Map();
  for (const x of items) { let l = [...teachers.get(x.s.student_id) || [['', '']]]; if (one) l = [l.find(t => t[0] === one(x)) || l[0]]; for (const [id, name] of l) { if (!by.has(id)) by.set(id, { id, name, items: [] }); by.get(id).items.push(x); } }
  return [...by.values()].sort((a, b) => !a.id - !b.id || arCompare(a.name, b.name));
}

const chips = (x, course, names) => x.juz.map(j => { const t = esc(juzLabel(j.n));
  return `${canOpen('juz') ? `<a class="badge info" href="#/juz?course=${course.id}&tests=1" title="فتح الموافقات لتسجيل النتيجة">${t}</a>` : `<span class="badge info">${t}</span>`}${j.from && names.get(j.from) ? ` <small class="muted" style="display:inline">أنهته في ${esc(names.get(j.from))}</small>` : ''}`; }).join(' ');
const rowHtml = (x, course, names) => `<div class="bc-row" data-due="${x.s.student_id}"><div><b><a href="#/student/${x.s.student_id}">${esc(x.s.full_name)}</a></b>${x.s.current_level_name ? `<small>${esc(x.s.current_level_name)}</small>` : ''}<div style="display:flex;flex-wrap:wrap;gap:.3rem .5rem;align-items:center;margin-top:.2rem">${chips(x, course, names)}</div></div></div>`;
const LATER = 'أنهين جزءًا أو اختبرن في هذه الدورة، واختبارهن في دورتهن القادمة';
const courseNames = async () => new Map((await getCourses()).map(c => [c.id, c.name]));

/** خانة «المستحقات للاختبار» داخل صفحة الدورة، مقسّمة حسب المعلمة */
export async function mountDue(box, course) {
  if (!box || !canOpen('juz')) return;
  try {
    const [{ due, later, teachers }, names] = await Promise.all([loadDue(course), courseNames()]), groups = byTeacher(due, teachers), title = g => g.id ? `طالبات المعلمة ${g.name}` : 'بدون معلمة في هذه الدورة';
    box.innerHTML = `<details class="card bc" id="due-card" ${foldAttr(course.id, 'due')}>${foldBody(`📝 المستحقات للاختبار (${due.length})`, '', `${due.length ? '<div class="bc-bar"><button class="btn sm ghost" data-copy>📋 نسخ القائمة</button></div>' : ''}
      ${due.length ? `<div class="muted" style="font-size:.85rem">أنهين الجزء في دورة سابقة، واختبارهن في هذه الدورة. اضغطي على الجزء لفتح الموافقات. ومن عندها أكثر من جزء يظهر الذي عليه الدور فقط.</div>
        ${groups.map(g => `<section data-due-teacher="${g.id}" style="margin-top:1rem"><h4 style="margin:0;color:var(--rose-700)">👩‍🏫 ${esc(title(g))} <span class="badge grey">${g.items.length}</span></h4>${g.items.map(x => rowHtml(x, course, names)).join('')}</section>`).join('')}` : '<div class="bc-none">ما في طالبة عليها اختبار في هذه الدورة</div>'}
      ${later.length ? `<details data-later style="margin-top:.9rem"><summary style="cursor:pointer">${LATER} (${later.length})</summary>${later.map(x => rowHtml(x, course, names)).join('')}</details>` : ''}`)}</details>`;
    box.querySelector('[data-copy]')?.addEventListener('click', async () => {
      const text = [`المستحقات للاختبار — ${course.name}`, ...groups.flatMap(g => ['', `${title(g)}:`, ...g.items.map((x, i) => `${i + 1}. ${x.s.full_name}: ${x.juz.map(j => juzLabel(j.n)).join('، ')}`)])].join('\n');
      try { await navigator.clipboard.writeText(text); toast('تم النسخ ✅'); } catch { toast('تعذّر النسخ', 'warn'); }
    });
  } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}
