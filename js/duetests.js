// المستحقات للاختبار (تحديث 058): طالبات الدورة اللواتي عليهن اختبار جزء لم يجتزنه بعد.
// تدخل: من أنهت الجزء في هذه الدورة أو في دورة قبلها، أو اختبرت فيه من قبل ولم تجتزه، ما دام اسمها في هذه الدورة وغير منسحبة.
// تخرج: إذا سُجّل لها اجتياز الجزء (أو شهادته) في أي دورة. ومن اختبرت في هذه الدورة ولم تجتز يرجع اسمها في دورتها القادمة.
import { sb, fetchAll, getCourses, canOpen } from './db.js';
import { esc, arCompare, toast, today } from './ui.js';
import { juzLabel } from './constants.js';
import { studentsText } from './bycourse.js';
import { courseSequence } from './lapsed.js';
import { isWithdrawn } from './withdrawn.js';

/**
 * due = [{ s, juz: [{ n, from }] }] عليهن اختبار، again = [{ s, juz }] اختبرن في هذه الدورة وتُعاد لهن لاحقًا.
 * enr: طالبات الدورة. rn: ترتيب الدورات بتاريخها. from = الدورة السابقة التي أنهت فيها الجزء، أو null.
 */
export function dueOf(courseId, enr, { prog, tests, certs, rn }) {
  const mine = rn.get(courseId) ?? Infinity, upTo = id => id === courseId || (rn.get(id) ?? Infinity) < mine, k = x => `${x.student_id}|${x.juz_no}`;
  const over = new Set([...tests.filter(t => t.result === 'passed'), ...certs].map(k)), failedHere = new Set(tests.filter(t => t.result === 'failed' && t.course_id === courseId).map(k));
  const cand = new Map(); // طالبة|جزء ← الدورة التي أنهته فيها (الأقدم)، أو null إن لم يُسجَّل إلا اختبارها
  for (const p of prog) if (upTo(p.course_id)) { const c = cand.get(k(p)); if (!c || (rn.get(p.course_id) ?? Infinity) < (rn.get(c) ?? Infinity)) cand.set(k(p), p.course_id); }
  for (const t of tests) if (t.result === 'failed' && upTo(t.course_id) && !cand.has(k(t))) cand.set(k(t), null);
  const by = new Map(enr.filter(e => !isWithdrawn(e)).map(e => [e.student_id, { s: e, due: [], again: [] }]));
  for (const [key, from] of cand) {
    const [sid, n] = key.split('|'), x = by.get(sid); if (!x || over.has(key)) continue;
    (failedHere.has(key) ? x.again : x.due).push({ n: +n, from: from === courseId ? null : from });
  }
  const pick = f => [...by.values()].filter(x => x[f].length).map(x => ({ s: x.s, juz: x[f].sort((a, b) => a.n - b.n) })).sort((a, b) => arCompare(a.s.full_name, b.s.full_name));
  return { due: pick('due'), again: pick('again') };
}

/** بيانات الأجزاء كلها مرة واحدة، ثم { due, again } لكل دورة مطلوبة */
async function load(courses) {
  const q = (t, c, f) => fetchAll(() => f(sb.from(t).select(c)).order('id'));
  const [seq, prog, tests, certs, ...enr] = await Promise.all([courseSequence(), q('juz_progress', 'id, student_id, course_id, juz_no', x => x.eq('completed', true)),
    q('juz_tests', 'id, student_id, course_id, juz_no, result', x => x.neq('result', 'not_tested')), q('certificates', 'id, student_id, juz_no', x => x.eq('issued', true)),
    ...courses.map(c => fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, participation_status').eq('course_id', c.id).order('student_id')))]);
  const rn = new Map(seq.map(s => [s.course_id, s.rn]));
  return courses.map((course, i) => ({ course, ...dueOf(course.id, enr[i], { prog, tests, certs, rn }) }));
}

const chips = (x, course, names) => x.juz.map(j => `<a class="badge info" href="#/juz?course=${course.id}&juz=${j.n}" title="فتح الجزء لتسجيل نتيجة الاختبار">${esc(juzLabel(j.n))}</a>${j.from && names.get(j.from) ? ` <small class="muted" style="display:inline">أنهته في ${esc(names.get(j.from))}</small>` : ''}`).join(' ');

/** خانة «المستحقات للاختبار» داخل صفحة الدورة */
export async function mountDue(box, course, scroll = false) {
  if (!box || !canOpen('juz')) return;
  try {
    const [[{ due, again }], courses] = await Promise.all([load([course]), getCourses()]), names = new Map(courses.map(c => [c.id, c.name]));
    const row = x => `<div class="bc-row" data-due="${x.s.student_id}"><div><b><a href="#/student/${x.s.student_id}">${esc(x.s.full_name)}</a></b><div style="display:flex;flex-wrap:wrap;gap:.3rem .5rem;align-items:center;margin-top:.2rem">${chips(x, course, names)}</div></div></div>`;
    box.innerHTML = `<div class="card" id="due-card"><div class="card-head"><h3>📝 المستحقات للاختبار (${due.length})</h3>${due.length ? '<button class="btn sm ghost" data-copy>📋 نسخ القائمة</button>' : ''}</div>
      ${due.length ? `<div class="muted" style="font-size:.85rem">اضغطي على الجزء لتسجيل نتيجة الاختبار. يبقى الاسم هنا وفي دوراتها القادمة حتى تجتاز.</div>${due.map(row).join('')}` : '<div class="bc-none">ما في طالبة عليها اختبار الآن</div>'}
      ${again.length ? `<details data-again style="margin-top:.7rem"><summary style="cursor:pointer">اختبرن في هذه الدورة، والإعادة في الدورة القادمة (${again.length})</summary>${again.map(row).join('')}</details>` : ''}</div>`;
    box.querySelector('[data-copy]')?.addEventListener('click', async () => {
      const text = [`المستحقات للاختبار — ${course.name}`, '', ...due.map((x, i) => `${i + 1}. ${x.s.full_name}: ${x.juz.map(j => juzLabel(j.n)).join('، ')}`)].join('\n');
      try { await navigator.clipboard.writeText(text); toast('تم النسخ ✅'); } catch { toast('تعذّر النسخ', 'warn'); }
    });
    if (scroll) box.style.scrollMarginTop = '76px', box.scrollIntoView({ block: 'start' });
  } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}

/** تذكير الصفحة الرئيسية: الدورات التي بدأت ولم تنتهِ */
export async function dueNotice(box) {
  if (!box || !canOpen('juz')) return;
  try {
    const open = (await getCourses()).filter(c => c.status !== 'finished' && (!c.start_date || c.start_date <= today())); if (!open.length) return;
    const list = (await load(open)).filter(x => x.due.length); if (!list.length) return;
    box.innerHTML = `<div class="alert" id="due-notice"><b>📝 المستحقات للاختبار</b>${list.map(({ course, due }) => `<details data-due-course="${course.id}" ${due.length <= 15 ? 'open' : ''} style="margin-top:.4rem"><summary style="cursor:pointer">${esc(course.name)}: ${studentsText(due.length)}</summary>
      <ul style="margin:.3rem 0;padding-inline-start:1.2rem">${due.map(x => `<li><b>${esc(x.s.full_name)}</b> <small>عندها اختبار ${x.juz.map(j => esc(juzLabel(j.n))).join('، ')}</small></li>`).join('')}</ul>
      ${canOpen('course') ? `<a class="btn sm secondary" href="#/course/${course.id}?due=1">فتح القائمة في الدورة</a>` : `<a class="btn sm secondary" href="#/juz?course=${course.id}">فتح صفحة الأجزاء</a>`}</details>`).join('')}</div>`;
  } catch (e) { console.warn('due tests', e); }
}
