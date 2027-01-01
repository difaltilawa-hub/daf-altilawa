// =====================================================================
//  التحديث التلقائي (تحديث 101)
//  index.html يعرف رقم النسخة المنشورة من تاريخ نشر GitHub، ويجهّز ملفاتها كلها قبل استعمالها.
//  هنا: والموقع مفتوح نسأل كل دقيقة عن نسخة جديدة، ثم نحدّث الصفحة في وقت لا يضيع فيه شيء:
//   • لا شيء مكتوب ولا نافذة مفتوحة ولا حفظ جارٍ: تتحدث وحدها.
//   • كتبت شيئًا في الصفحة: يظهر شريط صغير، وتتحدث عند انتقالها لصفحة أخرى أو بضغطها «تحديث».
//  لا يحتاج أي تحديث قادم إلى خطوة إضافية. صفحة التدريب لا تستعمله (ليس فيها window.__dt).
// =====================================================================
import { toast } from './ui.js';
import { session } from './db.js';
import { pendingCount, typing, ensureSaved } from './savequeue.js';

/** الرسالة والشريط للطاقم فقط. الطالبة والزائرة يتحدث الموقع عندهما بهدوء، ومن كتبت شيئًا تتحدث صفحتها عند انتقالها (تحديث 117) */
const staff = () => !!session.profile;
const dt = window.__dt, EVERY = 60000, AFTER_CLICK = 180000, AFTER_READ = 5000, BACK = 'dt_back';
let ready = false, going = false, checking = null, lastCheck = Date.now(), writes = 0;
let typed = false, clicked = false, lastMove = Date.now(), bar = null, readyAt = 0, later = false;

/** هل وصلت نسخة أحدث وجُهزت ملفاتها؟ */
export const updateReady = () => ready;

function check() {
  if (!dt || ready) return Promise.resolve(ready);
  lastCheck = Date.now();
  return checking ||= (async () => {
    try {
      const v = await dt.latest(); if (!v) return false;
      if (!dt.ver) { dt.ver = v; return false; }
      if (v <= dt.ver) return false;
      dt.save(v, await dt.prepare(v)); // إن لم تكتمل الملفات بعد نعيد المحاولة في المرة القادمة
      ready = true; readyAt = Date.now(); return true;
    } catch { return false; } finally { checking = null; }
  })();
}

function reload() {
  if (going) return; going = true;
  try { sessionStorage.setItem(BACK, JSON.stringify({ h: location.hash, y: Math.round(scrollY), s: staff() })); } catch { /* بدون تخزين */ }
  location.reload();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** عند الانتقال لصفحة أخرى: ننتظر ما يُحفظ الآن ثم نحدّث. إن لم يكتمل ننتقل كالعادة ويبقى التحديث منتظرًا */
export async function updateOr(next) {
  typing.forEach(fn => fn());
  for (let i = 0; i < 30 && (writes || pendingCount()); i++) await sleep(100);
  if (writes || pendingCount()) return next();
  reload();
}
/** تعذّر فتح صفحة: ربما نُشر تحديث والصفحة مفتوحة بملفات قديمة. true = سنحدّث الآن */
export async function recover() {
  if (!dt || !(await check()) || writes || pendingCount()) return false;
  reload(); return true;
}

function safeNow() {
  const a = document.activeElement, idle = Date.now() - lastMove;
  if (typed || writes || pendingCount() || document.querySelector('.modal-backdrop')) return false;
  if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return false;
  if ([...document.querySelectorAll('video, audio')].some(m => !m.paused && !m.ended)) return false;
  // الضغط قد يكون اختيارًا لم يُحفظ بعد (الإعدادات وصفحات الإدراج): هناك لا نحدّث وحدنا
  if (clicked) return !/^#\/?(settings|admin-setup|report-settings|import)/.test(location.hash) && idle > AFTER_CLICK;
  return idle > AFTER_READ;
}
function showBar() {
  if (bar || later || !staff()) return;
  bar = document.createElement('div'); bar.className = 'up-bar no-print'; bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>🌸 وصل تحديث جديد للموقع. احفظي ما بيدك ثم اضغطي</span><button type="button" class="btn sm" data-go>تحديث</button><button type="button" class="x" aria-label="لاحقًا">×</button>';
  bar.querySelector('.x').onclick = () => { later = true; bar.remove(); bar = null; };
  bar.querySelector('[data-go]').onclick = async () => { if (await ensureSaved({ leaving: false })) updateOr(() => toast('لم يكتمل الحفظ بعد. انتظري قليلًا ثم اضغطي «تحديث»', 'warn')); };
  document.body.appendChild(bar);
}
function tick() {
  if (going) return;
  if (!ready) { if (document.visibilityState === 'visible' && Date.now() - lastCheck >= EVERY) check(); return; }
  if (safeNow()) return reload();
  if (Date.now() - readyAt > 8000) showBar();
}

/** بعد التحديث: ترجع لنفس المكان من الصفحة */
function goBack() {
  let b = null; try { b = JSON.parse(sessionStorage.getItem(BACK)); sessionStorage.removeItem(BACK); } catch { /* بدون تخزين */ }
  if (!b) return;
  if (b.s) toast('تم تحديث الموقع 🌸', 'info');
  if (!b.y || b.h !== location.hash) return;
  let stop = false; const end = () => { stop = true; }, evs = ['pointerdown', 'wheel', 'touchstart', 'keydown', 'hashchange'];
  evs.forEach(e => window.addEventListener(e, end, { once: true, passive: true }));
  let n = 0; const t = setInterval(() => {
    if (stop || ++n > 40) return clearInterval(t);
    if (document.documentElement.scrollHeight - innerHeight >= b.y && Math.abs(scrollY - b.y) > 2) scrollTo(0, b.y);
  }, 100);
}

if (dt) {
  const css = document.createElement('style');
  css.textContent = `.up-bar { position: fixed; bottom: 4.4rem; left: 50%; transform: translateX(-50%); z-index: 250; display: flex; align-items: center; gap: .6rem; width: max-content; max-width: calc(100vw - 1.5rem); padding: .5rem .9rem; background: #fff; color: var(--rose-800); border: 1.5px solid var(--rose-200); border-radius: 16px; box-shadow: 0 6px 20px rgba(120, 40, 70, .18); font-size: .9rem; line-height: 1.6; }
.up-bar .btn { flex: none; } .up-bar .x { flex: none; background: none; border: 0; font-size: 1.3rem; line-height: 1; padding: .4rem; color: var(--rose-700); cursor: pointer; }
@media print { .up-bar { display: none; } }`;
  document.head.appendChild(css);
  // ما يُرسل الآن للحفظ لا نقطعه
  const realFetch = window.fetch;
  window.fetch = async function (u, o) {
    const m = String(o?.method || u?.method || 'GET').toUpperCase(); if (m === 'GET' || m === 'HEAD') return realFetch.call(window, u, o);
    writes++; try { return await realFetch.call(window, u, o); } finally { writes--; }
  };
  const on = (evs, fn) => evs.forEach(e => window.addEventListener(e, fn, { capture: true, passive: true }));
  on(['input', 'change', 'paste', 'drop'], () => { typed = true; lastMove = Date.now(); });
  on(['click'], e => { if (e.target.closest?.('#view, #pub, .modal-backdrop')) clicked = true; });
  on(['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'touchmove', 'scroll'], () => { lastMove = Date.now(); });
  window.addEventListener('hashchange', () => { typed = clicked = later = false; });
  const soon = () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 15000) check(); };
  document.addEventListener('visibilitychange', soon); window.addEventListener('online', soon); window.addEventListener('focus', soon);
  setInterval(tick, 1000);
  goBack();
}
