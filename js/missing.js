// بيانات ناقصة (تحديث 044): خانات المتابعة الفارغة في مجموعات المشرفات.
// تُحسب ناقصة: كل خانة فارغة في أسبوع انتهى، وكل خانة تُركت عمدًا للتعبئة عند إدراج تقرير قديم
// (sup_groups.import_layout.pending: [{ w: الأسبوع, s: طالبة المجموعة, d: اللقاء, k: lqa|btq|chl, t: رمزها في التقرير }]).
// لا تُحسب: الأسابيع التي لم تنتهِ، والمنسحبات، والمجموعات المؤرشفة، وأول لقاء بلا رمز، والغياب التابع، وبطاقة آخر لقاء، وما أخفته الإدارة.
// المديرة ترى كل المجموعات، والمشرفة مجموعاتها فقط (صلاحيات قاعدة البيانات)، ويزول التنبيه وحده عند التعبئة.
import { sb, run, rpc, fetchAll, getCourses, isAdmin, isSupervisor, isStaff, myGroupIds, session } from './db.js';
import { esc, arCompare } from './ui.js';
import { studentsText, countText } from './bycourse.js';
import { withdrawnMap } from './withdrawn.js';
import { isHoliday } from './holidays.js';

const KIND = { lqa: 'تلاوة', btq: 'بطاقة', chl: 'تحدي' };
export const cellText = c => `${KIND[c.k]} ${c.d}${c.t ? ` (${c.t})` : ''}`;
export const weekText = (w, n) => `الأسبوع ${w}: ${studentsText(n)} لم يكتمل إنجازهن`;
export const seesMissing = () => isAdmin() || isSupervisor();

/** عدد الأسابيع المنتهية. دورة بلا تاريخ بداية: ما قبل آخر أسبوع سُجّل فيه شيء */
export function weeksDone(course, total, lastMarked = 0) {
  if (course?.status === 'finished') return total;
  if (!course?.start_date) return Math.min(total, Math.max(0, lastMarked - 1));
  return Math.min(total, Math.max(0, Math.floor((Date.now() - new Date(course.start_date + 'T00:00:00').getTime()) / 6048e5)));
}

/**
 * نواقص مجموعة: [{ w, whole, items: [{ s, all, cells: [{ d, k, t }] }] }]
 * students بدون المنسحبات. has/absent(طالبة|أسبوع|لقاء|نوع): للخانة رمز / رمزها غياب.
 */
export function groupMissing(G, students, { done, has, absent, skip }) {
  const spw = G.sessions_per_week || 1, total = G.total_weeks || 1, weeks = new Map(), ids = new Map(students.map(s => [s.id, s]));
  const pend = new Map((G.import_layout?.pending || []).filter(p => ids.has(p.s)).map(p => [`${p.s}|${p.w}|${p.d}|${p.k}`, p]));
  for (const s of students) {
    let first = null;
    for (let w = 1; w <= total && !first; w++) for (let d = 1; d <= spw; d++) if (!isHoliday(G, w, d) && !absent(`${s.id}|${w}|${d}|lqa`)) { first = `${w}|${d}`; break; }
    for (let w = 1; w <= total; w++) {
      if (skip.has(`${G.id}|${w}`) || skip.has(`${G.id}|${w}|${s.id}`)) continue;
      const cells = []; let slots = 0;
      for (let d = 1; d <= spw; d++) for (const k of ['lqa', 'btq', 'chl']) {
        if (isHoliday(G, w, d)) continue; // إجازة رسمية (تحديث 054)
        const key = `${s.id}|${w}|${d}|${k}`, p = pend.get(key);
        if (k === 'chl' ? !p : k === 'btq' && w === total && d === spw) continue; // التحدي اختياري، وآخر لقاء بدون بطاقة
        if (k === 'btq' && absent(`${s.id}|${w}|${d}|lqa`)) continue; // غياب تابع
        if (k === 'lqa' && !p && first === `${w}|${d}` && !has(key)) continue; // أول لقاء مع المعلمة بلا رمز
        slots++;
        if (!has(key) && (p || w <= done)) cells.push({ d, k, t: p?.t });
      }
      if (cells.length) { if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push({ s, cells, all: cells.length === slots && cells.length > 1 }); }
    }
  }
  return [...weeks].sort((a, b) => a[0] - b[0]).map(([w, items]) => ({ w, items: items.sort((a, b) => arCompare(a.s.full_name, b.s.full_name)), whole: items.length === students.length && items.every(x => x.all) }));
}

// ------------------------------------------------ بطاقات لم تُعوَّض (تحديث 055)
/**
 * طالبات عليهن بطاقة غائبة أو ناقصة لم تُعوَّض: [{ s, cards: [{ w, d, inc, t }] }]
 * students بدون المنسحبات. mark(طالبة|أسبوع|لقاء|نوع) = { meaning, comp } أو undefined.
 * لا يدخل: الإجازة الرسمية، والغياب التابع، وآخر لقاء (بلا بطاقة). البطاقة الفارغة مكانها «بيانات ناقصة».
 */
export function groupCards(G, students, mark) {
  const spw = G.sessions_per_week || 1, total = G.total_weeks || 1, list = [];
  for (const s of students) {
    const cards = [];
    for (let w = 1; w <= total; w++) for (let d = 1; d <= spw; d++) {
      if (isHoliday(G, w, d) || (w === total && d === spw) || mark(`${s.id}|${w}|${d}|lqa`)?.meaning === 'absence') continue;
      const m = mark(`${s.id}|${w}|${d}|btq`);
      if (m && !m.comp && ['absence', 'incomplete'].includes(m.meaning)) cards.push({ w, d, inc: m.meaning === 'incomplete' });
    }
    if (cards.length) list.push({ s, cards });
  }
  return list.sort((a, b) => arCompare(a.s.full_name, b.s.full_name));
}
export const cardText = c => `الأسبوع ${c.w} اللقاء ${c.d}${c.inc ? ' (ناقصة)' : ''}`;
export const cardsTitle = n => `🔁 ${studentsText(n)} ${n === 1 ? 'باقي ما عوّضت بطاقتها' : n === 2 ? 'باقي ما عوّضتا بطاقتيهما' : 'باقي ما عوّضن بطاقاتهن'}`;

// ------------------------------------------------ ما أخفته الإدارة: «مجموعة|أسبوع» أو «مجموعة|أسبوع|طالبة»
const SKIP = 'missing_skip';
export const loadSkip = async () => { const v = (await run(sb.from('app_settings').select('value').eq('key', SKIP)))[0]?.value; return new Set(Array.isArray(v) ? v : []); };
/** يعدّل قائمة المخفي بعد قراءتها من جديد */
export async function changeSkip(edit) {
  const set = await loadSkip(); edit(set);
  await run(sb.from('app_settings').upsert({ key: SKIP, value: [...set], description: 'بيانات ناقصة أُخفي تنبيهها' })); resetMissing();
}

/** يُرجع تنبيه ما أُخفي، من شاشة إدراج التقارير. غير الإدارة لا تكتب في الإعدادات مباشرة (تحديث 046) */
export async function unhideMissing(keys) {
  if (isAdmin()) return changeSkip(s => keys.forEach(k => s.delete(k)));
  await rpc('sup_missing_unhide', { p_keys: keys }); resetMissing();
}

// ------------------------------------------------ كل المجموعات، مع حفظ النتيجة دقيقة
let memo = null;
export const resetMissing = () => { memo = null; };
export function loadMissing() {
  if (!memo || memo.user !== session.user?.id || Date.now() - memo.at > 60000) { const m = { user: session.user?.id, at: Date.now(), data: compute() }; memo = m; m.data.catch(() => { if (memo === m) memo = null; }); }
  return memo.data;
}
/** { skip, groups: [{ g, course, weeks }] للمجموعات التي فيها نواقص فقط، cards: [{ g, course, list }] بطاقات لم تُعوَّض في الدورات غير المنتهية } */
async function compute() {
  let [courses, all, skip, mine] = await Promise.all([getCourses(), run(sb.from('sup_groups').select('*')), loadSkip(), isStaff() && !isAdmin() ? myGroupIds() : null]);
  if (mine) all = all.filter(g => mine.has(g.id)); // مشرفة لها صلاحية أخرى: مجموعاتها هي فقط
  const groups = all.filter(g => g.is_active !== false && g.kind !== 'absence' && g.course_id), gone = new Map();
  await Promise.all([...new Set(groups.map(g => g.course_id))].map(async c => gone.set(c, await withdrawnMap(c))));
  const res = await Promise.all(groups.map(async g => {
    const q = (t, c) => fetchAll(() => sb.from(t).select(c).eq('group_id', g.id).order('id'));
    const [students, marks, syms] = await Promise.all([q('sup_students', 'id, student_id, full_name'), q('sup_marks', 'id, sup_student_id, week_no, day_no, kind, symbol_id, compensated_at'), q('sup_symbols', 'id, meaning')]);
    const sym = new Map(syms.map(s => [s.id, s])), m = new Map(marks.map(x => [`${x.sup_student_id}|${x.week_no}|${x.day_no}|${x.kind}`, { ...sym.get(x.symbol_id), comp: x.compensated_at }])), active = students.filter(s => !gone.get(g.course_id).has(s.student_id));
    const course = courses.find(c => c.id === g.course_id), done = weeksDone(course, g.total_weeks || 1, marks.reduce((a, x) => Math.max(a, x.week_no), 0));
    return { g, course, weeks: groupMissing(g, active, { done, skip, has: k => m.has(k), absent: k => m.get(k)?.meaning === 'absence' }), list: course?.status === 'finished' ? [] : groupCards(g, active, k => m.get(k)) };
  }));
  return { skip, groups: res.filter(x => x.weeks.length), cards: res.filter(x => x.list.length) };
}

const weeksCount = n => countText(n, 'أسبوع واحد', 'أسبوعين', 'أسابيع', 'أسبوعًا');
/** يملأ أماكن [data-miss=المجموعة] بشارات الأسابيع الناقصة بعد رسم الصفحة. داخل بطاقة هي نفسها رابط تكون الشارة نصًا */
export async function fillMissing(box) {
  const spots = [...box.querySelectorAll('[data-miss]')]; if (!spots.length || !seesMissing()) return;
  try {
    const { groups } = await loadMissing();
    for (const s of spots) {
      const x = groups.find(y => y.g.id === s.dataset.miss); if (!x) { s.innerHTML = ''; continue; }
      const bit = (href, t) => s.closest('a') ? `<span class="badge warn">⏳ ${t}</span>` : `<a class="badge warn" href="${href}">⏳ ${t}</a>`;
      s.innerHTML = x.weeks.length > 2 ? bit(`#/missing?course=${x.g.course_id}`, `بيانات ناقصة في ${weeksCount(x.weeks.length)}`)
        : x.weeks.map(w => bit(`#/sgroup/${x.g.id}?tab=track&week=${w.w}`, weekText(w.w, w.items.length))).join(' ');
    }
  } catch (e) { console.warn('missing', e); }
}
/** تذكير التعويض في الصفحة الرئيسية: اسم كل طالبة وبطاقاتها، والضغط يفتح خانتها */
function cardsHtml(cards) {
  if (!cards.length) return '';
  const n = cards.reduce((a, x) => a + x.list.length, 0), many = new Set(cards.map(x => x.g.course_id)).size > 1;
  return `<div class="alert warn" id="cards-notice"><b>${cardsTitle(n)}</b>
    ${cards.map(x => `<details data-cards="${x.g.id}" ${n <= 15 ? 'open' : ''} style="margin-top:.4rem"><summary style="cursor:pointer">${esc(x.g.name)}${many ? ` <small>(${esc(x.course?.name || '')})</small>` : ''} — ${x.list.length}</summary>
      <ul style="margin:.3rem 0;padding-inline-start:1.2rem">${x.list.map(({ s, cards: c }) => `<li><a href="#/sgroup/${x.g.id}?tab=track&week=${c[0].w}&day=${c[0].d}&student=${s.id}"><b>${esc(s.full_name)}</b></a> <small>${c.map(k => cardText(k)).join('، ')}</small></li>`).join('')}</ul></details>`).join('')}</div>`;
}
/** تنبيها الصفحة الرئيسية: التعويض ثم البيانات الناقصة */
export async function missingNotice(box) {
  if (!box || !seesMissing()) return;
  try {
    const { groups, cards } = await loadMissing();
    const by = new Map(); for (const x of groups) { const k = x.course?.name || 'دورة'; by.set(k, [...(by.get(k) || []), x.g.name]); }
    box.innerHTML = cardsHtml(cards) + (!groups.length ? '' : `<div class="alert warn" id="miss-notice"><b>⏳ بيانات ناقصة</b><div style="margin:.3rem 0 .5rem">${[...by].map(([c, gs]) => `${esc(c)}: ${gs.map(esc).join('، ')}`).join('<br>')}</div><a class="btn sm secondary" href="#/missing">عرض الناقص وإكماله</a></div>`);
  } catch (e) { console.warn('missing', e); }
}
