// =====================================================================
//  دفء التلاوة كتطبيق على الجوال (تحديث 079)
//  الموقع نفسه يُضاف إلى الشاشة الرئيسية باسمه وشعاره (manifest.webmanifest و icons/).
//  لا يُخزَّن الموقع داخل التطبيق: يُفتح من الإنترنت كل مرة، فتصل التحديثات كما تصل للموقع.
// =====================================================================
import { modal } from './ui.js';
import { ensureSaved } from './savequeue.js';
import { pushBtnHtml, bindPush } from './push.js';

const HIDE_KEY = 'dt_install_hide';
export const isApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const isPhone = () => isIOS() || /android/i.test(navigator.userAgent);
const hidden = () => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } };

// أندرويد (كروم): نافذة الإضافة الجاهزة من المتصفح، نحتفظ بها حتى تضغط الزر
let ready = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ready = e; });
window.addEventListener('appinstalled', () => { ready = null; document.querySelectorAll('.app-strip, [data-install]').forEach(e => e.remove()); });

const style = document.createElement('style');
style.textContent = `.app-strip { display: flex; align-items: center; gap: .6rem; background: var(--rose-50); border: 1px solid var(--rose-200); border-radius: 14px; padding: .55rem .8rem; margin-bottom: 1rem; }
.app-strip img { width: 42px; height: 42px; border-radius: 10px; flex-shrink: 0; }
.app-strip span { flex: 1; font-size: .9rem; line-height: 1.6; }
.app-strip .x { background: none; border: 0; font-size: 1.3rem; line-height: 1; color: var(--rose-700); cursor: pointer; padding: .4rem; }
label.pu-k { display: flex; align-items: center; gap: .55rem; min-height: 40px; cursor: pointer; font-weight: 400; }
label.pu-k input { width: 20px; height: 20px; flex-shrink: 0; }
.app-steps { margin: 0; padding-inline-start: 1.3rem; line-height: 2.1; }
.app-steps li { margin-bottom: .3rem; }
@media print { .app-strip { display: none; } }`;
document.head.appendChild(style);

const IOS = `<ol class="app-steps"><li>افتحي هذه الصفحة في متصفح <b>Safari</b>.</li>
  <li>اضغطي زر المشاركة <b>(مربع يخرج منه سهم لأعلى)</b>. إذا لم يظهر، اضغطي النقاط الثلاث <b>•••</b> ثم «مشاركة».</li>
  <li>انزلي في القائمة واختاري <b>«إضافة إلى الشاشة الرئيسية»</b>. إذا لم تجديها، اضغطي «عرض المزيد».</li>
  <li>إذا ظهر خيار <b>«فتح كتطبيق ويب»</b> فاتركيه مفعّلًا، ثم اضغطي <b>«إضافة»</b>.</li></ol>
  <p class="muted">أول مرة تفتحين التطبيق سجّلي دخولك فيه مرة واحدة، حتى لو كنتِ داخلة من المتصفح.</p>`;
const ANDROID = `<ol class="app-steps"><li>افتحي هذه الصفحة في متصفح <b>Chrome</b>.</li>
  <li>اضغطي النقاط الثلاث <b>⋮</b> في أعلى الشاشة.</li>
  <li>اختاري <b>«إضافة إلى الشاشة الرئيسية»</b> أو <b>«تثبيت التطبيق»</b>، ثم أكّدي.</li></ol>`;

/** زر الإضافة: نافذة المتصفح إن كانت جاهزة، وإلا الخطوات حسب نوع الجوال */
export async function installApp() {
  if (ready) { const e = ready; ready = null; e.prompt(); return; }
  modal({ title: '📱 إضافة التطبيق إلى جوالك', body: isIOS() ? IOS : ANDROID, foot: '<button class="btn" data-close>فهمت</button>' });
}

/** زر في القائمة الجانبية (الإدارة والمشرفات والمعلمات)، من الجوال فقط */
export const installBtnHtml = () => (isApp() || !isPhone() ? '' : '<button class="btn ghost sm" data-install style="margin-bottom:.45rem">📱 أضيفي التطبيق لجوالك</button>') + pushBtnHtml();
/** زر تحديث الصفحة داخل التطبيق، لأن التطبيق ليس فيه زر تحديث المتصفح */
export const reloadBtnHtml = () => isApp() ? '<button class="btn ghost icon" data-reload aria-label="تحديث الصفحة" title="تحديث الصفحة">↻</button>' : '';

export function bindInstall(root = document) {
  root.querySelectorAll('[data-install]').forEach(b => { b.onclick = installApp; });
  root.querySelectorAll('[data-reload]').forEach(b => { b.onclick = async () => { if (await ensureSaved()) location.reload(); }; });
  if (root !== document) bindPush(root);
}

/** شريط في الصفحة العامة وصفحة الطالبة، يختفي بعد الإضافة أو بالضغط على × */
export function installStrip(before) {
  if (isApp() || !isPhone() || hidden() || !before) return;
  const el = document.createElement('div'); el.className = 'app-strip';
  el.innerHTML = `<img src="icons/app-192.png" alt=""><span>دفء التلاوة تطبيق في جوالك</span><button class="btn sm" data-install>أضيفيه</button><button class="x" aria-label="إخفاء">×</button>`;
  el.querySelector('.x').onclick = () => { try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* بدون تخزين */ } el.remove(); };
  bindInstall(el); el.style.margin = '1rem auto 0'; el.style.width = 'min(1150px, calc(100% - 2rem))';
  before.before(el);
}

/** الطالبة التي سجّلت دخولها يفتح التطبيق على صفحتها مباشرة، لا على الصفحة العامة */
export function openStudentHome() {
  let token = null; try { token = localStorage.getItem('dt_student_token'); } catch { /* بدون تخزين */ }
  if (isApp() && token && !location.hash.replace(/^#\/?/, '')) history.replaceState(null, '', '#/student-area');
}
