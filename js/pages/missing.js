// صفحة «بيانات ناقصة»: الدورة ← المجموعة ← الأسبوع ← الطالبات (تحديث 044)
import { isAdmin, invalidate } from '../db.js';
import { esc, emptyState, options, toast, toastError, confirmDialog } from '../ui.js';
import { loadMissing, resetMissing, changeSkip, cellText, seesMissing } from '../missing.js';
import { studentsText } from '../bycourse.js';

export async function render(el, { query }) {
  if (!seesMissing()) { el.innerHTML = '<div class="alert err">هذه الصفحة للإدارة والمشرفات فقط.</div>'; return; }
  let course = query.course || '', data; const open = new Set();
  const load = async () => { resetMissing(); invalidate('courses'); data = await loadMissing(); };
  await load();
  const link = (g, w, x) => `#/sgroup/${g.id}?tab=track&week=${w}${x ? `&day=${x.cells[0].d}&student=${x.s.id}` : ''}`;
  const hideBtn = (k, t, label) => isAdmin() ? `<button class="btn sm ghost" data-hide="${esc(k)}" data-t="${esc(t)}" title="إخفاء من الناقص" aria-label="إخفاء ${esc(t)}">${label}</button>` : '';
  const weekHtml = (g, w) => { const key = `${g.id}|${w.w}`;
    return `<details class="wd" data-wk="${key}" ${open.has(key) ? 'open' : ''}><summary>الأسبوع ${w.w} — ${w.whole ? 'فارغ بالكامل لكل الطالبات' : studentsText(w.items.length)}</summary>
      <div style="display:flex;gap:.4rem;flex-wrap:wrap;padding:.5rem 1rem"><a class="btn sm" href="${link(g, w.w)}">تعبئة الأسبوع ${w.w}</a>${hideBtn(key, `الأسبوع ${w.w} في ${g.name}`, 'إخفاء الأسبوع')}</div>
      ${w.items.map(x => `<div class="wd-item" style="display:flex;justify-content:space-between;align-items:center;gap:.5rem"><div><a href="${link(g, w.w, x)}"><b>${esc(x.s.full_name)}</b></a> <small class="muted">${x.all ? 'الأسبوع كامل' : x.cells.map(c => esc(cellText(c))).join('، ')}</small></div>${hideBtn(`${key}|${x.s.id}`, `${x.s.full_name} في الأسبوع ${w.w}`, '✕')}</div>`).join('')}</details>`; };
  const draw = () => {
    const courses = [...new Map(data.groups.map(x => [x.g.course_id, x.course])).values()].filter(Boolean).sort((a, b) => b.course_no - a.course_no);
    if (course && !courses.some(c => c.id === course)) course = '';
    el.innerHTML = `<div class="page-head"><div><h1>⏳ بيانات ناقصة</h1><div class="sub">الخانات التي لم تُعبّأ في الأسابيع المنتهية. كل خانة تختفي من هنا بعد تعبئتها</div></div></div>
      ${courses.length > 1 ? `<div class="filters"><div><label>الدورة</label><select id="ms-course">${options(courses, course, { empty: 'كل الدورات' })}</select></div></div>` : ''}
      ${courses.filter(c => !course || c.id === course).map(c => `<div class="card" data-course="${c.id}"><div class="card-head"><h3>${esc(c.name)}</h3></div>
        ${data.groups.filter(x => x.g.course_id === c.id).map(x => `<section data-group="${x.g.id}" style="margin-bottom:1rem"><h4 style="margin:.2rem 0 .4rem">${esc(x.g.icon && !x.g.icon.startsWith('data:') ? x.g.icon : '🌸')} ${esc(x.g.name)}</h4>${x.weeks.map(w => weekHtml(x.g, w)).join('')}</section>`).join('')}</div>`).join('') || `<div class="card">${emptyState('لا توجد بيانات ناقصة', 'checklist')}</div>`}
      ${isAdmin() && data.skip.size ? `<div class="muted">أخفيتِ ${data.skip.size} من القائمة. <button class="btn sm ghost" id="ms-back">إظهارها من جديد</button></div>` : ''}`;
    el.querySelector('#ms-course')?.addEventListener('change', e => { course = e.target.value; draw(); });
    el.querySelectorAll('[data-wk]').forEach(d => d.addEventListener('toggle', () => d.open ? open.add(d.dataset.wk) : open.delete(d.dataset.wk)));
    const change = async fn => { try { await changeSkip(fn); await load(); draw(); } catch (err) { toastError(err); } };
    el.querySelectorAll('[data-hide]').forEach(b => b.addEventListener('click', async () => {
      if (await confirmDialog(`إخفاء ${b.dataset.t} من الناقص؟ تبقى الخانات فارغة، ويختفي التنبيه عندك وعند المشرفة.`, { confirmText: 'إخفاء' })) { await change(s => s.add(b.dataset.hide)); toast('تم الإخفاء'); }
    }));
    el.querySelector('#ms-back')?.addEventListener('click', () => change(s => s.clear()));
  };
  draw();
}
