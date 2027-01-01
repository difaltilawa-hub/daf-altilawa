// أزرار صغيرة بالإيموجي في صف واحد أعلى القائمة الجانبية، فوق التنبيهات، تختارها كل واحدة لحسابها (تحديث 117)
import { sb, session, run, rpc, isAdmin, isSupervisor, canOpen, getCourses, currentCourseOf, myGroupIds } from './db.js';
import { esc, toast, toastError } from './ui.js';
import { isApp } from './install.js';
import { ensureSaved } from './savequeue.js';

const SQL = '117_side_buttons.sql';
const sup = () => isAdmin() || isSupervisor();
const page = p => () => canOpen(p);
// [المفتاح، الإيموجي، الاسم، لمن، الرابط]
const BUTTONS = [
  ['reload', '↻', 'تحديث الصفحة', () => true, null, 'يظهر داخل التطبيق في الجوال فقط'],
  ['tours', '🔎', 'الجولات', isAdmin, '#/tours'],
  ['event', '🎉', 'الفعالية', page('events'), '#/events', 'يفتح الفعالية الحالية على طول'],
  ['group', '🌸', 'مجموعتي', sup, '#/supervision', 'يفتح متابعة مجموعتك في الدورة الحالية'],
  ['missing', '⏳', 'بيانات ناقصة', page('missing'), '#/missing'],
  ['attendance', '📋', 'الحضور والإنجاز', page('attendance'), '#/attendance'],
  ['makeups', '🔁', 'التعويضات', page('makeups'), '#/makeups'],
  ['copies', '✍️', 'متابعة النسخ', page('copies'), '#/copies'],
  ['students', '👩‍🎓', 'الطالبات', page('students'), '#/students'],
  ['courses', '📚', 'الدورات', page('courses'), '#/courses'],
  ['teachers', '👩‍🏫', 'المعلمات', page('teachers'), '#/teachers'],
  ['messages', '💌', 'الرسائل', page('messages'), '#/messages'],
  ['juz', '🏅', 'إنجاز الأجزاء', page('juz'), '#/juz'],
];
const DEFAULT = ['reload', 'tours', 'event', 'group'];
const pref = () => session.profile?.side_buttons || {};
const mine = () => BUTTONS.filter(b => b[3]());
const chosen = () => { const k = pref().keys || DEFAULT; return mine().filter(b => k.includes(b[0])); };

const row = () => chosen().filter(b => b[0] !== 'reload' || isApp()).map(([k, ic, name, , href]) => k === 'reload'
  ? `<button type="button" data-reload aria-label="${name}" title="${name}">${ic}</button>`
  : `<a href="${href}" data-sb="${k}" aria-label="${name}" title="${name}">${ic}</a>`).join('');
export const sideButtonsHtml = () => `<div class="side-btns">${row()}</div>`;

/** الفعالية الجارية إن كانت واحدة، وإلا قائمة الفعاليات */
async function eventHref() {
  const l = await rpc('my_events'), on = l.filter(e => e.stage !== 'ended'), e = on.length === 1 ? on[0] : l.length === 1 ? l[0] : null;
  return e ? `#/events/${e.id}` : '#/events';
}
const groupsOf = async () => { const [l, c, k] = await Promise.all([rpc('sup_my_groups'), getCourses(), run(sb.from('sup_groups').select('id, kind'))]), abs = new Set(k.filter(g => g.kind === 'absence').map(g => g.id)); return { list: l.filter(g => !abs.has(g.id)), course: currentCourseOf(c) }; };
const same = s => String(s || '').replace(/[^\p{L}\p{N}]/gu, '');
/** مجموعتها في الدورة الحالية: التي اختارتها، أو التي بالاسم نفسه في الدورة الجديدة، أو المسجّلة عليها */
async function myGroup() {
  const [{ list, course }, ids] = await Promise.all([groupsOf(), myGroupIds()]), now = list.filter(g => g.course_id === course?.id), p = pref().group;
  if (p) { const g = now.find(g => g.id === p.id) || now.find(g => same(g.name) === same(p.name)); if (g) return g; }
  const own = now.filter(g => ids.has(g.id)); return own.length === 1 ? own[0] : null;
}
async function groupHref() {
  const g = await myGroup(); if (g) return `#/sgroup/${g.id}?tab=track`;
  if (isAdmin()) toast('اختاري مجموعتك مرة واحدة من الإعدادات ← «أزرار القائمة»، ثم يفتحها الزر على طول', 'info', 7000);
  return '#/supervision';
}
/** يُستدعى مرة بعد رسم الهيكل: close تغلق القائمة في الجوال */
export function bindSideButtons(close) {
  document.querySelector('.side-btns').addEventListener('click', async e => {
    if (e.target.closest('[data-reload]')) { if (await ensureSaved()) location.reload(); return; }
    const a = e.target.closest('a[data-sb]'); if (!a) return; close();
    const find = { event: eventHref, group: groupHref }[a.dataset.sb]; if (!find || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); if (a.dataset.busy) return; a.dataset.busy = 1;
    let to = a.getAttribute('href'); try { to = await find(); } catch { /* تفتح القائمة العامة */ }
    delete a.dataset.busy; location.hash = to;
  });
}

/** قسم «أزرار القائمة»: في الإعدادات وفي «حسابي» */
export async function sideButtonsPane(el) {
  const draw = () => {
    const on = chosen().map(b => b[0]);
    el.innerHTML = `<div class="card sb-card"><h2>أزرار القائمة</h2><p class="muted">الأزرار الصغيرة أعلى القائمة الجانبية، فوق التنبيهات. الاختيار لحسابك أنتِ فقط.</p>
      ${mine().map(([k, ic, name, , , note]) => `<label class="sb-row"><input type="checkbox" data-k="${k}"${on.includes(k) ? ' checked' : ''}><span class="sb-ic" aria-hidden="true">${ic}</span><span><b>${name}</b>${note ? `<small>${note}</small>` : ''}</span></label>${k === 'group' ? '<div class="sb-group" id="sb-group"></div>' : ''}`).join('')}</div>`;
    drawGroup();
  };
  const save = async v => {
    const { error } = await sb.rpc('set_my_side_buttons', { p_buttons: v });
    if (error) { if (['PGRST202', '42883'].includes(error.code)) toast(`لحفظ اختيارك نفّذي ملف ${SQL} في Supabase أولًا`, 'warn', 7000); else toastError(error); return false; }
    session.profile.side_buttons = v; document.querySelector('.side-btns').innerHTML = row(); toast('تم الحفظ'); return true;
  };
  async function drawGroup() {
    const box = el.querySelector('#sb-group'); if (!box) return;
    let d, g; try { [d, g] = await Promise.all([groupsOf(), myGroup()]); } catch { return; }
    const now = d.list.filter(x => x.course_id === d.course?.id); if (!box.isConnected) return;
    box.innerHTML = now.length ? `<label for="sb-g">المجموعة التي تتابعينها${d.course ? ` في ${esc(d.course.name)}` : ''}</label><select id="sb-g">${g ? '' : '<option value="">اختاري مجموعتك</option>'}${now.map(x => `<option value="${x.id}"${x.id === g?.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <small>في الدورة القادمة يفتح المجموعة التي بالاسم نفسه. إذا تغيّر الاسم اختاريها من هنا.</small>` : '<small>لا توجد مجموعات في الدورة الحالية بعد.</small>';
    box.querySelector('select')?.addEventListener('change', async e => { const x = now.find(y => y.id === e.target.value); if (x && !(await save({ ...pref(), group: { id: x.id, name: x.name } }))) drawGroup(); });
  }
  draw();
  el.onchange = async e => {
    const c = e.target.closest('[data-k]'); if (!c) return;
    const all = [...el.querySelectorAll('[data-k]')]; all.forEach(x => { x.disabled = true; });
    const ok = await save({ ...pref(), keys: all.filter(x => x.checked).map(x => x.dataset.k) });
    all.forEach(x => { x.disabled = false; }); if (!ok) c.checked = !c.checked;
  };
}
