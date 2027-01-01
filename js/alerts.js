// جرس التنبيهات (تحديث 066): كل التنبيهات في مكان واحد بدل الصفحة الرئيسية.
// التنبيه يُحسب من البيانات نفسها، فيختفي وحده عند حل سببه. وتستطيع صاحبة الحساب حذفه بيدها (alert_dismissals)،
// والحذف يخصها وحدها ولا يغيّر البيانات، وتقدر ترجّعه من «المحذوفة». إذا حدث شيء جديد للطالبة نفسها يرجع تنبيهها.
//   الإدارة: كل الأنواع. المشرفة: مجموعاتها والرسائل. المعلمة: الرسائل.
// عنصر = { type, href, title, sub, parts: [{ key, text }] }. يختفي إذا حُذفت كل أجزائه، ويعرض ما لم يُحذف منها.
import { plain } from './rich.js';
import { makkahTime } from './uploads.js';
import { sb, run, rpc, fetchAll, getCourses, isAdmin, isSupervisor, isTeacher, canEdit, session } from './db.js';
import { esc, modal, toast, toastError, fmtDate, loader, arCompare } from './ui.js';
import { loadMissing, resetMissing, seesMissing, weekText, cardText } from './missing.js';
import { juzLabel } from './constants.js';
import { moveAlerts } from './transfer.js';

const TYPES = { msg: '✉️ رسائل جديدة', exam: '📝 اختبارات بانتظار موافقتك', note: '🔒 ملاحظات المعلمات للإدارة', move: '🔄 نقل طالبات', upl: '📷 تعويضات ونسخ بانتظار المراجعة', evt: '🎉 صور فعالية بانتظار القبول', card: '🔁 بطاقات لم تُعوَّض', miss: '⏳ بيانات ناقصة' };
const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9.5a6 6 0 0 1 12 0c0 5.5 2 7 2 7H4s2-1.5 2-7"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/></svg>';
const KEEP = 5 * 60000; // العدد على الجرس يُحسب من جديد كل خمس دقائق أثناء التنقل، وفتح الجرس يحسبه فورًا
const hasBell = () => isAdmin() || isSupervisor() || isTeacher() || canEdit('juz');

// التنسيق هنا لا في style.css حتى لا يعتمد التحديث على رقم نسخة الملف في index.html
if (!document.getElementById('al-css')) document.head.insertAdjacentHTML('beforeend', `<style id="al-css">
.bell{font:inherit;cursor:pointer;color:var(--rose-700);display:inline-flex;align-items:center;gap:.65rem}.bell svg{width:22px;height:22px}.bell:focus-visible{outline:3px solid var(--rose-400);outline-offset:1px}
.bell.row{margin:0 .7rem .3rem;padding:.6rem .8rem;border:1px solid var(--rose-200);border-radius:10px;background:#fff;font-weight:600}.bell.row:hover{background:var(--rose-100)}
.bell.top{position:relative;border:0;background:none;padding:.5rem;border-radius:10px}.bell.top .bell-n{position:absolute;top:0;inset-inline-start:0}
.bell-n{background:var(--err);color:#fff;border-radius:999px;min-width:20px;padding:0 .35rem;font-size:.75rem;font-weight:700;line-height:20px;text-align:center}.bell.row .bell-n{margin-inline-start:auto}.bell-n[hidden]{display:none}
.al-sec{margin-bottom:.9rem}.al-sec>summary{cursor:pointer;color:var(--rose-800);padding:.3rem 0}.al-bar{display:flex;justify-content:flex-end;margin-bottom:.2rem}
.al-it{display:flex;align-items:center;gap:.4rem;border:1px solid var(--grey-pink-light);border-radius:12px;margin-top:.4rem;padding-inline-end:.4rem}.al-it>a,.al-it>span{flex:1;min-width:0;padding:.55rem .8rem;color:var(--text);overflow-wrap:anywhere}.al-it>a:hover{text-decoration:none;background:var(--rose-50);border-radius:12px}.al-it small{display:block}
.al-x{min-width:40px;min-height:40px;justify-content:center}
@media print{.bell{display:none!important}}
</style>`);

export const bellHtml = where => !hasBell() ? '' : `<button type="button" class="bell ${where}" data-bell aria-label="التنبيهات">${BELL}${where === 'row' ? '<span>التنبيهات</span>' : ''}<span class="bell-n" hidden></span></button>`;

// ------------------------------------------------ المصادر
const messages = async () => (await rpc('my_messages')).filter(m => m.to_me && !m.is_read).map(m => ({ type: 'msg', href: '#/messages', title: 'رسالة جديدة', sub: fmtDate(m.created_at), parts: [{ key: `msg|${m.id}`, text: '' }] }));

/** ما رفعته الطالبات ولم يُراجع (تحديث 098). المفتاح فيه وقت الإرسال: إعادة الرفع ترجع التنبيه */
const uploads = async () => (await rpc('my_uploads_waiting').catch(e => { if (['PGRST202', '42883'].includes(e.raw?.code)) return []; throw e; })).map(u => ({ type: 'upl', href: u.kind === 'card' ? '#/makeups' : '#/copies', title: u.name, sub: u.course,
  parts: [{ key: `upl|${u.id}|${new Date(u.sent_at).getTime()}`, text: `${u.kind === 'card' ? 'تعويض' : 'نسخ'}: الأسبوع ${u.w} اللقاء ${u.d}، أرسلته ${makkahTime(u.sent_at)}` }] }));

/** صور أرسلتها الطالبات في فعالية ولم تُقبل بعد (تحديث 110). المفتاح فيه رقم آخر صورة: صورة جديدة ترجع التنبيه */
const eventPics = async () => (await rpc('my_events_waiting').catch(e => { if (['PGRST202', '42883'].includes(e.raw?.code)) return []; throw e; })).map(x => ({ type: 'evt', href: `#/events/${x.event}`, title: plain(x.title), sub: x.group, parts: [{ key: `evt|${x.page}|${x.last}`, text: `بانتظار قبولك: ${x.n}` }] }));

/** اختبارات سجّلتها المعلمات ولم تعتمد الإدارة نتيجتها. تُفحص الدورات التي فيها علامات بلا نتيجة فقط */
async function exams() {
  const key = x => `${x.student_id}|${x.course_id}|${x.juz_no}`;
  const [rows, tests, courses] = await Promise.all([fetchAll(() => sb.from('juz_exams').select('id, student_id, course_id, juz_no').order('id')).catch(e => { if (['42P01', 'PGRST205'].includes(e.raw?.code)) return []; throw e; }),
    fetchAll(() => sb.from('juz_tests').select('id, student_id, course_id, juz_no').neq('result', 'not_tested').order('id')), getCourses()]);
  const over = new Set(tests.map(key)), wait = new Set(rows.filter(x => !over.has(key(x))).map(x => x.course_id));
  if (!wait.size) return [];
  const { loadApprovals } = await import('./juzexam.js');
  return (await Promise.all(courses.filter(c => wait.has(c.id)).map(async c => (await loadApprovals(c)).asked.map(x => ({ type: 'exam', href: `#/juz?course=${c.id}&tests=1`, title: x.s.full_name, sub: c.name, parts: [{ key: `exam|${c.id}|${x.s.student_id}|${x.n}`, text: juzLabel(x.n) }] }))))).flat();
}

async function notes() {
  const mod = await import('./teachernotes.js').catch(() => null); // الموقع يعمل ولو لم يُرفع ملف تحديث 064 بعد
  const list = await mod?.loadNotes({ kind: 'admin' }); if (!list?.length) return [];
  const ids = [...new Set(list.map(n => n.student_id))], names = new Map(), courses = new Map((await getCourses()).map(c => [c.id, c.name]));
  for (let i = 0; i < ids.length; i += 150) for (const s of await run(sb.from('students').select('id, full_name').in('id', ids.slice(i, i + 150)))) names.set(s.id, s.full_name);
  // المفتاح فيه وقت التعديل: إذا غيّرت المعلمة ملاحظتها رجع التنبيه. وفتح الملاحظة من الجرس يكفي لإخفائها
  return list.reverse().map(n => ({ type: 'note', read: true, href: `#/student/${n.student_id}?tab=private`, title: names.get(n.student_id) || 'طالبة', sub: [n.teachers?.full_name, courses.get(n.course_id)].filter(Boolean).join(' · '),
    parts: [{ key: `note|${n.id}|${new Date(n.updated_at).getTime()}`, text: n.body.length > 90 ? n.body.slice(0, 90) + '…' : n.body }] }));
}

// الغياب عن التلاوة لا تنبيه له، ولا لبطاقته (تحديث 078)
async function followUp(fresh) {
  if (fresh) { quiet = true; resetMissing(); quiet = false; }
  const { groups, cards } = await loadMissing(KEEP), many = new Set([...groups, ...cards].map(x => x.g.course_id)).size > 1;
  const at = x => x.g.name + (many && x.course ? ` · ${x.course.name}` : ''), go = (g, s, c) => `#/sgroup/${g.id}?tab=track&week=${c.w}&day=${c.d}&student=${s.id}`, byGroup = (a, b) => arCompare(a.g.name, b.g.name);
  return [
    ...[...cards].sort(byGroup).flatMap(x => x.list.map(({ s, cards: l }) => ({ type: 'card', href: go(x.g, s, l[0]), title: s.full_name, sub: at(x), parts: l.map(c => ({ key: `card|${s.id}|${c.w}|${c.d}`, text: cardText(c) })) }))),
    ...[...groups].sort(byGroup).map(x => ({ type: 'miss', href: x.weeks.length > 1 ? `#/missing?course=${x.g.course_id}` : `#/sgroup/${x.g.id}?tab=track&week=${x.weeks[0].w}`, title: x.g.name, sub: x.course?.name || '',
      parts: x.weeks.map(w => ({ key: `miss|${x.g.id}|${w.w}`, text: w.whole ? `الأسبوع ${w.w} فارغ بالكامل` : weekText(w.w, w.items.length) })) })),
  ];
}

// ------------------------------------------------ الحالة
let S = null, running = null, stale = true, quiet = false; // S = { user, at, items, gone: Set المفاتيح المحذوفة | null قبل ملف 066, failed }
const recent = new Map(); // المفتاح ← { off, done }: حذف أو إرجاع لم يصل للخادم قبل بدء الحساب، فلا يضيع أثره
const mine = () => S && S.user === session.user?.id;
async function collect(fresh) {
  const user = session.user?.id, start = Date.now(); let failed = false; stale = false;
  const part = (on, f) => on ? f().catch(e => { console.warn('alerts', e); failed = true; return []; }) : [];
  const [gone, ...lists] = await Promise.all([
    fetchAll(() => sb.from('alert_dismissals').select('key').order('key')).then(r => new Set(r.map(x => x.key))).catch(e => { if (['42P01', 'PGRST205'].includes(e.raw?.code)) return null; throw e; }),
    part(isAdmin() || isSupervisor() || isTeacher(), messages), part(isAdmin() || isSupervisor() || isTeacher(), uploads), part(isAdmin() || isSupervisor() || isTeacher(), moveAlerts), part(isAdmin() || isSupervisor(), eventPics), part(canEdit('juz'), exams), part(isAdmin(), notes), part(seesMissing(), () => followUp(fresh))]);
  if (session.user?.id !== user) return;
  if (gone) for (const [k, x] of recent) if (!x.done || x.done >= start) x.off ? gone.add(k) : gone.delete(k); else recent.delete(k);
  S = { user, at: start, items: lists.flat(), gone, failed }; badge();
}
const left = it => it.parts.filter(p => !S.gone?.has(p.key));
const live = () => mine() ? S.items.filter(it => left(it).length) : [];
function badge() {
  const n = live().length;
  document.querySelectorAll('[data-bell]').forEach(b => { const c = b.querySelector('.bell-n'); c.hidden = !n; c.textContent = n > 99 ? '+99' : n; b.setAttribute('aria-label', n ? `التنبيهات: ${n}` : 'التنبيهات'); });
}
/** يحدّث العدد على الجرس. force: احسبي من جديد الآن */
export function refreshBell(force = false) {
  if (!hasBell() || !document.querySelector('[data-bell]')) return Promise.resolve();
  if (!force && !stale && mine() && Date.now() - S.at < KEEP) { badge(); return Promise.resolve(); }
  if (running && !force) return running;
  const r = (running || Promise.resolve()).catch(() => {}).then(() => collect(force)).catch(e => { stale = true; throw e; }); running = r;
  return r.finally(() => { if (running === r) running = null; });
}
// ما يتغير في هذه الصفحات قد يحل تنبيهًا، فيُعاد الحساب عند الخروج منها
const SOLVES = ['juz', 'messages', 'student', 'course', 'sgroup', 'missing', 'import-reports', 'teacher', 'makeups', 'copies', 'events']; let last = null;
export function bellRoute(page) { if (SOLVES.includes(last)) stale = true; last = page; refreshBell().catch(e => console.warn('alerts', e)); }
// تعويض أو رمز سجّلته المشرفة الآن: يتحدث العدد بعد أن تتوقف عن الضغط بثوانٍ
let timer = null;
window.addEventListener('dt-moved', () => refreshBell(true).catch(() => {}));
document.addEventListener('missing-changed', () => { if (quiet) return; stale = true; clearTimeout(timer); timer = setTimeout(() => { if (session.profile) refreshBell().catch(() => {}); }, 4000); });

// ------------------------------------------------ الحذف والإرجاع
async function change(keys, off) {
  if (!S.gone) return toast('لحذف التنبيهات نفّذي ملف 066_alerts.sql في Supabase.', 'warn', 6000);
  const user = S.user, apply = v => keys.forEach(k => { recent.set(k, { off: v, done: 0 }); v ? S.gone?.add(k) : S.gone?.delete(k); });
  apply(off); badge();
  try {
    for (let i = 0; i < keys.length; i += 50) { const l = keys.slice(i, i + 50);
      await run(off ? sb.from('alert_dismissals').upsert(l.map(key => ({ user_id: user, key })), { onConflict: 'user_id,key', ignoreDuplicates: true }) : sb.from('alert_dismissals').delete().eq('user_id', user).in('key', l)); }
  } catch (e) { apply(!off); badge(); toastError(e); }
  keys.forEach(k => { const x = recent.get(k); if (x) x.done = Date.now(); });
}

// ------------------------------------------------ النافذة
export function openBell() {
  const m = modal({ title: '🔔 التنبيهات', body: `<div id="al-body">${loader()}</div>`, foot: '<button class="btn ghost" data-close>إغلاق</button>' }), box = m.el.querySelector('#al-body');
  const closed = new Set(); let shown = [], hidden = [], goneOpen = false;
  const row = (it, i, del) => { const parts = del ? it.parts : left(it), txt = parts.map(p => p.text).filter(Boolean).join('، '), inner = `<b>${esc(it.title)}</b>${txt ? `<small style="color:var(--text)">${esc(txt)}</small>` : ''}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}`;
    return `<div class="al-it">${del ? `<span>${inner}</span><button type="button" class="btn sm ghost" data-back="${i}">إرجاع</button>` : `<a href="${it.href}" data-i="${i}">${inner}</a><button type="button" class="btn sm ghost al-x" data-del="${i}" title="حذف التنبيه" aria-label="حذف تنبيه ${esc(it.title)}">✕</button>`}</div>`; };
  const draw = () => {
    if (!mine() || !box.isConnected) return;
    shown = live(); hidden = S.items.filter(it => !left(it).length); const top = box.parentElement.scrollTop;
    box.innerHTML = `${S.failed ? '<div class="alert warn">تعذّر تحميل بعض التنبيهات. أغلقي النافذة وافتحيها مرة أخرى.</div>' : ''}
      ${shown.length ? '<div class="muted" style="margin-bottom:.6rem">يختفي التنبيه وحده إذا انحل. وعلامة ✕ تحذفه من عندك فقط.</div>' : S.failed ? '' : '<div class="empty" id="al-none">🌸<div>ما عندك تنبيهات</div></div>'}
      ${Object.entries(TYPES).map(([t, name]) => { const l = shown.map((it, i) => [it, i]).filter(([it]) => it.type === t);
        return l.length ? `<details class="al-sec" data-sec="${t}" ${closed.has(t) ? '' : 'open'}><summary><b>${name}</b> <span class="badge grey">${l.length}</span></summary>${l.length > 1 ? `<div class="al-bar"><button type="button" class="btn sm ghost" data-all="${t}">حذف الكل</button></div>` : ''}${l.map(([it, i]) => row(it, i)).join('')}</details>` : ''; }).join('')}
      ${hidden.length ? `<details class="al-sec" data-gone ${goneOpen ? 'open' : ''}><summary class="muted">المحذوفة (${hidden.length})</summary>${hidden.map((it, i) => row(it, i, true)).join('')}</details>` : ''}`;
    box.parentElement.scrollTop = top;
    box.querySelectorAll('details').forEach(d => d.addEventListener('toggle', () => { if (d.dataset.sec) d.open ? closed.delete(d.dataset.sec) : closed.add(d.dataset.sec); else goneOpen = d.open; }));
  };
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-i], [data-del], [data-all], [data-back]'); if (!b) return;
    const keys = l => l.flatMap(it => it.parts.map(p => p.key));
    if (b.dataset.i) { const it = shown[+b.dataset.i]; if (it.read && S.gone) change(keys([it]), true); m.close(); if (it.open) { e.preventDefault(); it.open(); } return; }
    const all = b.dataset.all && shown.filter(it => it.type === b.dataset.all);
    const p = b.dataset.back ? change(keys([hidden[+b.dataset.back]]), false) : change(keys(all || [shown[+b.dataset.del]]), true);
    draw(); await p; draw();
  });
  draw(); // آخر ما حُسب يظهر فورًا، ثم الجديد
  refreshBell(true).then(draw).catch(e => { if (!mine()) box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; });
}
