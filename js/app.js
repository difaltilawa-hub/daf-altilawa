import { sb, configured, session, run, arabicError, invalidate, rolesOf, isAdmin, isSupervisor, isTeacher, isStaff, seesAll, canEdit, canOpen, isMyTeacherPage } from './db.js';
import { icon } from './icons.js';
import { esc, $, toast, loader, modal } from './ui.js';
import { nameOf, positionOf, setGreet } from './staff.js';
import { rich } from './rich.js';
import { avatarHtml, iconPicker } from './imagepick.js';
import { ensureSaved, resumePending } from './savequeue.js';
import { initUndo } from './undo.js';
import { updateReady, updateOr, recover } from './update.js';
import { loadThemes, applyTheme, pageStart, pageEnd, leavePages } from './theme.js';
import { sectionTabs, sectionNav } from './sections.js';
import { tokenOf } from './events.js';
import { bellHtml, bellRoute, openBell } from './alerts.js';
import { sideButtonsHtml, bindSideButtons } from './sidebuttons.js';
import { installBtnHtml, bindInstall, installStrip, openStudentHome } from './install.js';

const routes = {
  '': () => import('./pages/dashboard.js'),
  students: () => import('./pages/students.js'),
  student: () => import('./pages/profile.js'),
  courses: () => import('./pages/courses.js'),
  course: () => import('./pages/course.js'),
  import: () => import('./pages/import.js'),
  attendance: () => import('./pages/attendance.js'),
  juz: () => import('./pages/juz.js'),
  copies: () => import('./pages/copies.js'),
  makeups: () => import('./pages/makeups.js'),
  booking: () => import('./pages/booking.js'),
  events: () => import('./pages/events.js'),
  teachers: () => import('./pages/teachers.js'),
  teacher: () => import('./pages/teacher.js'),
  combined: () => import('./pages/combined.js'),
  supervision: () => import('./pages/supervision.js'),
  tours: () => import('./pages/tours.js'),
  sgroup: () => import('./pages/sgroup.js'),
  missing: () => import('./pages/missing.js'),
  'admin-setup': () => import('./pages/admin-setup.js'),
  'report-settings': () => import('./pages/admin-setup.js'),
  reports: () => import('./pages/reports.js'),
  settings: () => import('./pages/settings.js'),
  account: () => import('./pages/account.js'),
  messages: () => import('./pages/messages.js'),
  'import-reports': () => import('./pages/import-reports.js'),
  'import-teacher': () => import('./pages/import-teacher.js'),
};

const NAV = [
  ['', 'home', 'الصفحة الرئيسية'],
  ['messages', 'inbox', 'الرسائل', 'admin'],
  ['students', 'users', 'الطالبات'],
  ['courses', 'calendar', 'الدورات'],
  ['teachers', 'user', 'المعلمات'],
  ['supervision', 'flower', 'المشرفات والمتابعة'],
  ['import-reports', 'upload', 'إدراج تقارير قديمة', 'old_reports'], // للمديرة زرها في الإعدادات (تحديث 046)
  ['attendance', 'checklist', 'الحضور والإنجاز', 'not-admin'], // للإدارة داخل «المشرفات والمتابعة»، ومعه «بيانات ناقصة» (تحديث 105)
  ['juz', 'book', 'إنجاز الأجزاء'],
  ['makeups', 'swap', 'التعويضات والنسخ', 'admin'], // ومعها «متابعة النسخ» (تحديث 105)
  ['booking', 'seat', 'الحجز المسبق', 'admin'],
  ['reports', 'chart', 'التقارير'],
  null,
  ['settings', 'settings', 'الإعدادات'],
];

const SUP_NAV = [['', 'home', 'الصفحة الرئيسية'], ['messages', 'inbox', 'الرسائل'], ['supervision', 'flower', 'مجموعاتي'], ['missing', 'clock', 'بيانات ناقصة'], ['makeups', 'swap', 'التعويضات'], ['booking', 'seat', 'الحجز المسبق'], ['events', 'heart', 'الفعاليات'], ['teachers', 'user', 'المعلمات (اطلاع)'], ['account', 'settings', 'حسابي']];
const MY_PAGE = () => [session.profile?.teacher_id ? 'teacher/' + session.profile.teacher_id : '', 'user', 'صفحتي'];
const ALL_GROUPS = 'supervision?all=1';
/** عناصر القائمة حسب صلاحيات الحساب. النص وحده عنوان فوق مجموعة عناصر (تحديث 045) */
function navItems() {
  const sup = isSupervisor(), te = isTeacher();
  if (!sup && !te && seesAll()) return NAV.filter(n => !n || !n[3] || (n[3] === 'admin' ? isAdmin() : !isAdmin() && (n[3] === 'not-admin' || canEdit(n[3]))));
  if (!isStaff() && !te) return SUP_NAV;
  if (!isStaff() && !sup) return [NAV[0], ['messages', 'inbox', 'الرسائل'], MY_PAGE(), ['makeups', 'swap', 'التعويضات'], ['account', 'settings', 'حسابي']];
  // أكثر من صلاحية، أو إدخال أقسام محددة
  const staff = NAV.filter(n => n && n[0] && n[3] !== 'admin' && n[0] !== 'settings' && (n[3] && n[3] !== 'not-admin' ? canEdit(n[3]) : seesAll() || (n[0] === 'supervision' ? canEdit('groups') : n[0] === 'teachers' ? canEdit('teachers') || canEdit('teacher_evals') : canOpen(n[0]))) && isStaff())
    .map(n => sup && n[0] === 'supervision' ? [ALL_GROUPS, n[1], 'كل المجموعات'] : n);
  return [NAV[0], ...(sup || te ? [['messages', 'inbox', 'الرسائل']] : []),
    ...(sup ? ['🌸 عملي كمشرفة', ...SUP_NAV.filter(n => ['supervision', 'missing', 'makeups', 'booking', 'events'].includes(n[0]) || (n[0] === 'teachers' && !staff.some(s => s[0] === 'teachers')))] : []),
    ...(te ? ['🌷 عملي كمعلمة', MY_PAGE(), ...(sup ? [] : [['makeups', 'swap', 'التعويضات']])] : []),
    ...(staff.length ? [rolesOf(session.profile).includes('editor') ? '✏️ إدخال البيانات' : '👁️ بيانات الموقع', ...staff] : []),
    null, ...(seesAll() ? [NAV.at(-1)] : []), ['account', 'settings', 'حسابي']];
}
const navHtml = () => navItems().filter(n => !['booking', 'events'].includes(n?.[0]) || canOpen(n[0])).map(n => !n ? '<div class="nav-sep"></div>' : typeof n === 'string' ? `<div class="nav-title">${n}</div>` : `<a href="#/${n[0]}" data-page="${n[0]}">${icon(n[1])}<span>${n[2]}</span></a>`).join('');

// أيقونة الموقع والعبارة تحت الاسم (تُحدَّدان من «الإعدادات ← الصفحة الرئيسية»). بدون عبارة لا يظهر السطر (تحديث 062)
let LOGO = null, TAGLINE = '', NAME_IMG, brandingLoaded = false;
const logoHtml = () => !LOGO ? icon('book') : LOGO.startsWith('data:image/') ? `<img src="${LOGO}" alt="">` : `<span class="emo-logo">${esc(LOGO)}</span>`;
/** وسط شريط الجوال (تحديث 116): رسمة الاسم، أو صورة رُفعت بدلها، أو الكلمة إذا كانت القيمة '' */
export const nameImage = v => v === '' ? '' : v || 'icons/name.png';
const barName = () => { const u = nameImage(NAME_IMG); return u ? `<img src="${esc(u)}" alt="دفء التلاوة">` : 'دفء التلاوة'; };
export function applyNameImage(v) { NAME_IMG = v; const e = $('#bar-name'); if (e) e.innerHTML = barName(); }
const brandHtml = () => `<div class="brand"><div class="brand-logo">${logoHtml()}</div><div><div class="brand-name">دفء التلاوة</div><div class="brand-sub"${TAGLINE ? '' : ' hidden'}>${rich(TAGLINE)}</div></div></div>`;
function setFavicon() {
  const link = document.querySelector('link[rel=icon]'); if (!link) return;
  if (!LOGO) { link.href = 'favicon.svg'; link.type = 'image/svg+xml'; return; }
  if (LOGO.startsWith('data:image/')) { link.href = LOGO; link.type = LOGO.slice(5, LOGO.indexOf(';')); return; }
  link.type = 'image/svg+xml';
  link.href = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="85">${LOGO.replace(/[<>&]/g, '')}</text></svg>`);
}
/** تحديث الأيقونة والعبارة في كل مكان (بعد تغييرهما من صفحة الإدارة) */
export function applyBranding(logo, tagline) {
  if (logo !== undefined) LOGO = logo || null;
  if (tagline !== undefined) { TAGLINE = tagline || ''; document.querySelectorAll('.brand-sub').forEach(e => { e.innerHTML = rich(TAGLINE); e.hidden = !TAGLINE; }); }
  document.querySelectorAll('.brand-logo').forEach(e => { e.innerHTML = logoHtml(); });
  setFavicon();
}
async function loadBranding() {
  try { const { data } = await sb.rpc('get_site_branding'); LOGO = data?.logo || null; TAGLINE = data?.tagline || ''; NAME_IMG = data?.name_image; setGreet(data?.greeting); } catch { LOGO = null; TAGLINE = ''; }
  setFavicon();
}

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const [page, id] = path.split('/');
  return { page: page || '', id: id || null, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}

// ------------------------------------------------------------ شاشات خاصة
function renderNotConfigured() {
  $('#app').innerHTML = `<div class="auth-wrap"><div class="auth-card">${brandHtml()}
    <div class="alert warn">لم يتم ربط الموقع بقاعدة بيانات Supabase بعد.</div>
    <p>افتحي الملف <code>js/config.js</code> وضعي فيه رابط مشروع Supabase والمفتاح العام (anon key)، ثم نفّذي ملف <code>supabase/schema.sql</code> في محرر SQL. التفاصيل في ملف <code>docs/SUPABASE_SETUP.md</code>.</p>
  </div></div>`;
}

// الصفحة الرئيسية العامة للزوار (قبل تسجيل الدخول)
async function renderPublic() {
  $('#app').innerHTML = `<div class="public-wrap one-font"><header class="public-top">${brandHtml()}<button class="btn" id="go-login">${icon('lock')} تسجيل الدخول</button></header>
    <main class="content public-content" id="pub">${loader()}</main></div>`;
  $('#go-login').addEventListener('click', loginChooser); const pub = $('#pub'); installStrip(pub);
  try {
    const r = await sb.rpc('home_data');
    if (!pub.isConnected) return; // انتقلت لصفحة الدخول أو دخلت أثناء التحميل
    if (!r.error) {
      const d = r.data || {};
      if (d.branding && ((d.branding.logo || null) !== LOGO || (d.branding.tagline || '') !== TAGLINE)) applyBranding(d.branding.logo || null, d.branding.tagline || '');
      const { homeHtml } = await import('./home.js');
      const html = homeHtml(d, { staff: false });
      pub.innerHTML = html.trim() ? html : `<div class="card" style="text-align:center"><h2>أهلًا بك في دفء التلاوة</h2></div>`;
      return;
    }
    // قبل تنفيذ تحديث 029: الصفحة العامة القديمة
    const { publicHomeHtml } = await import('./pages/dashboard.js');
    const { data, error } = await sb.rpc('public_home'); if (error) throw error;
    if (!pub.isConnected) return;
    if (data?.branding && (data.branding.logo || null) !== LOGO) applyBranding(data.branding.logo || null);
    const { publicMessagesHtml } = await import('./messages.js');
    const html = (await publicMessagesHtml()) + publicHomeHtml(data || {});
    pub.innerHTML = html.trim() ? html : `<div class="card" style="text-align:center"><h2>أهلًا بك في دفء التلاوة</h2></div>`;
  } catch (e) {
    // قبل تنفيذ تحديث 011 تظهر صفحة الدخول مباشرة
    console.warn('public home', e); if (pub.isConnected) renderLogin();
  }
}
/** زر «تسجيل الدخول»: اختيار الإدارة والمعلمات أو الطالبات */
function loginChooser() {
  const m = modal({ title: 'تسجيل الدخول', body: `<div class="login-choice">
      <a class="choice" href="#/login" id="pick-staff">${icon('lock')}<b>الإدارة والمعلمات</b><small>المديرة والمشرفات والمعلمات (بالبريد وكلمة المرور)</small></a>
      <a class="choice" href="#/student-area" id="pick-student"><span style="font-size:1.6rem">🎓</span><b>الطالبات</b><small>برقم الطالبة وكلمة السر أو رمز الدخول</small></a></div>` });
  m.el.querySelectorAll('.choice').forEach(a => a.addEventListener('click', () => m.close()));
}
async function renderStudentArea() {
  $('#app').innerHTML = `<div class="public-wrap"><header class="public-top"><a href="#/" title="الصفحة الرئيسية للموقع" style="color:inherit;text-decoration:none">${brandHtml()}</a><div><a class="btn ghost" href="#/">الصفحة الرئيسية</a> <a class="btn secondary" href="#/login">${icon('lock')} دخول الإدارة والمعلمات</a></div></header>
    <main class="content public-content" id="pub">${loader()}</main></div>`;
  installStrip($('#pub'));
  try { (await import('./messages.js')).renderStudentPage($('#pub')); } catch (e) { $('#pub').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}
const showAnon = () => { leavePages(); const h = location.hash.replace(/^#\/?/, ''); return h.startsWith('login') ? renderLogin() : h.startsWith('student-area') ? renderStudentArea() : renderPublic(); };

function renderLogin() {
  $('#app').innerHTML = `<div class="auth-wrap"><div class="auth-card">${brandHtml()}
    <form id="login-form" novalidate>
      <div class="field"><label for="email">البريد الإلكتروني</label><input id="email" name="email" type="email" required autocomplete="username" dir="ltr"></div>
      <div class="field"><label for="password">كلمة المرور</label><input id="password" name="password" type="password" required minlength="6" autocomplete="current-password" dir="ltr"></div>
      <div id="login-msg"></div>
      <button class="btn" style="width:100%" type="submit">${icon('lock')} تسجيل الدخول</button>
      <div style="text-align:center;margin-top:.7rem;font-size:.9rem"><a href="#/student-area">🎓 طالبة؟ ادخلي من هنا</a> · <a href="#/">الصفحة الرئيسية</a></div>
    </form>
    <div style="display:flex;justify-content:space-between;margin-top:1rem;font-size:.85rem">
      <a href="#" id="forgot">نسيت كلمة المرور؟</a><a href="#" id="signup">إنشاء حساب جديد</a>
    </div>
    <div style="text-align:center;margin-top:1rem;font-size:.85rem"><a href="#/">← العودة للصفحة الرئيسية</a></div>
  </div></div>`;
  const msg = t => { $('#login-msg').innerHTML = t ? `<div class="alert err">${esc(t)}</div>` : ''; };
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target; if (!f.reportValidity()) return;
    const btn = f.querySelector('button'); btn.disabled = true; msg('');
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    btn.disabled = false;
    if (error) msg(arabicError(error));
  });
  $('#forgot').addEventListener('click', async e => {
    e.preventDefault();
    const email = $('#email').value.trim();
    if (!email) return msg('اكتبي بريدك الإلكتروني أولًا ثم اضغطي «نسيت كلمة المرور».');
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) msg(arabicError(error)); else toast('أُرسل رابط إعادة تعيين كلمة المرور إلى بريدك.');
  });
  $('#signup').addEventListener('click', async e => {
    e.preventDefault();
    const f = $('#login-form'); if (!f.reportValidity()) return;
    const { data, error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.password.value });
    if (error) return msg(arabicError(error));
    if (!data.session) toast('تم إنشاء الحساب. افتحي رسالة التأكيد في بريدك ثم سجّلي الدخول.', 'info', 8000);
  });
}

function renderPending() {
  $('#app').innerHTML = `<div class="auth-wrap"><div class="auth-card">${brandHtml()}
    <div class="alert warn">تم إنشاء حسابك (${esc(session.user.email)}) وهو بانتظار تفعيل المديرة وتحديد صلاحياتك.</div>
    <button class="btn secondary" id="recheck">إعادة التحقق</button> <button class="btn ghost" id="lo">تسجيل الخروج</button>
  </div></div>`;
  $('#recheck').onclick = () => boot();
  $('#lo').onclick = () => sb.auth.signOut();
}

function renderPasswordReset() {
  $('#app').innerHTML = `<div class="auth-wrap"><div class="auth-card">${brandHtml()}
    <form id="pw-form"><div class="field"><label>كلمة المرور الجديدة</label><input name="pw" type="password" minlength="8" required dir="ltr"></div>
    <button class="btn" type="submit">حفظ كلمة المرور</button></form></div></div>`;
  $('#pw-form').addEventListener('submit', async e => {
    e.preventDefault(); if (!e.target.reportValidity()) return;
    const { error } = await sb.auth.updateUser({ password: e.target.pw.value });
    if (error) toast(arabicError(error), 'error'); else { toast('تم تغيير كلمة المرور'); location.hash = '#/'; boot(); }
  });
}

// ------------------------------------------------------------ الهيكل
function renderShell() {
  const p = session.profile;
  $('#app').innerHTML = `<div class="layout">
    <aside class="sidebar" id="sidebar">${brandHtml()}${sideButtonsHtml()}${bellHtml('row')}
      <nav class="nav" id="nav">${navHtml()}</nav>
      <div class="sidebar-foot">
        <div class="user-chip"><button class="av-btn" id="my-avatar" title="حسابي">${avatarHtml(p.avatar, p.full_name, 34)}</button>
          <div><a href="#/account" data-name style="display:block;font-weight:600;color:inherit;text-decoration:none" title="حسابي">${esc(nameOf(p))}</a><small>${esc(positionOf(p))}</small></div></div>
        ${installBtnHtml()}<button class="btn ghost sm" id="logout">${icon('logout')} تسجيل الخروج</button>
      </div>
    </aside>
    <div class="main">
      <div class="topbar"><button class="btn ghost icon" id="menu-btn" aria-label="القائمة">${icon('menu')}</button><b class="brand-name" id="bar-name">${barName()}</b><span style="display:flex;gap:.3rem">${bellHtml('top')}</span></div>
      <div id="sec-tabs"></div><main class="content" id="view"></main>
    </div>
  </div>`;
  $('#logout').onclick = async () => { if (onTeacherPage() && !(await ensureSaved())) return; await sb.auth.signOut(); };
  bindInstall($('#app'));
  $('#my-avatar').onclick = () => { location.hash = '#/account'; toggleSidebar(false); };
  $('#menu-btn').onclick = () => toggleSidebar(true);
  document.querySelectorAll('[data-bell]').forEach(b => { b.onclick = () => { toggleSidebar(false); openBell(); }; }); // جرس التنبيهات (تحديث 066)
  $('#nav').addEventListener('click', () => toggleSidebar(false)); bindSideButtons(() => toggleSidebar(false));
  applyTheme();
}
function toggleSidebar(open) {
  $('#sidebar').classList.toggle('open', open);
  let bd = $('.sidebar-backdrop');
  if (open && !bd) { bd = document.createElement('div'); bd.className = 'sidebar-backdrop'; bd.onclick = () => toggleSidebar(false); document.body.appendChild(bd); }
  if (!open && bd) bd.remove();
}

let navToken = 0, shownHash = '';
// المعلمة لا تنتقل من صفحتها قبل اكتمال حفظ ما أدخلته (تحديث 042)
const onTeacherPage = () => /^#\/?teacher\//.test(shownHash);
async function leaveTeacherPage() {
  const target = location.hash;
  history.replaceState(null, '', shownHash); // نبقى في الصفحة إلى أن يكتمل الحفظ
  if (await ensureSaved()) { history.replaceState(null, '', target); if (updateReady()) return updateOr(route); route(); }
}
async function route() {
  if (!session.profile) return;
  let { page, id, query } = parseHash();
  // المشرفة لا ترى إلا صفحات المتابعة
  if (isSupervisor() && !isStaff() && !isTeacher() && !canOpen(page, id)) { page = 'supervision'; id = null; }
  // المعلمة: الصفحة الرئيسية وصفحتها فقط
  if (isTeacher() && !isStaff() && !isSupervisor() && !canOpen(page, id)) { const h = session.profile.teacher_id ? '#/teacher/' + session.profile.teacher_id : '#/'; if (location.hash !== h) { history.replaceState(null, '', h); } page = session.profile.teacher_id ? 'teacher' : ''; id = session.profile.teacher_id || null; query = {}; }
  // أكثر من صلاحية أو أقسام محددة: ما هو خارجها يرجع للصفحة الرئيسية
  if (routes[page] && !canOpen(page, id)) { toast('هذا القسم ليس ضمن صلاحيات حسابك', 'warn'); history.replaceState(null, '', '#/'); page = ''; id = null; query = {}; }
  if (!routes[page]) { history.replaceState(null, '', '#/'); page = ''; id = null; query = {}; } // رابط صفحة لم تعد موجودة
  shownHash = location.hash;
  const loaderFn = routes[page] || routes[''];
  const old = $('#view'); if (!old) return;
  // مكان جديد لكل صفحة: صفحة سابقة لم يكتمل تحميلها لا تكتب فوق التي فُتحت بعدها (تحديث 105)
  const view = old.cloneNode(false); old.replaceWith(view);
  $('#sec-tabs').innerHTML = sectionTabs(page); const inSection = sectionNav(page);
  document.querySelectorAll('#nav a').forEach(a => {
    const p = a.dataset.page, own = isMyTeacherPage(id);
    if (page === 'supervision' && query.all && isSupervisor()) return a.classList.toggle('active', p === ALL_GROUPS);
    if (inSection) return a.classList.toggle('active', p === inSection);
    a.classList.toggle('active', p === page || (p === 'students' && page === 'student') || (p === 'courses' && page === 'course') || (p === 'teachers' && ['teacher', 'combined', 'import-teacher'].includes(page) && !own) || (p.startsWith('teacher/') && page === 'teacher' && own) || (p === 'supervision' && ['sgroup', 'tours'].includes(page)) || (p === 'settings' && ['admin-setup', 'import-reports', 'report-settings'].includes(page)) || (p === 'courses' && (page === 'import' || (page === 'events' && isAdmin()))));
  });
  view.innerHTML = loader();
  const token = ++navToken; pageStart();
  try {
    let mod; try { mod = await loaderFn(); } catch (e) { if (await recover()) return; throw e; } // ملفات قديمة بعد نشر تحديث (تحديث 101)
    if (token !== navToken) return;
    await mod.render(view, { id, query });
    if (token === navToken) pageEnd();
  } catch (e) {
    if (token !== navToken) return;
    console.error(e);
    view.innerHTML = `<div class="alert err">${esc(e.message || arabicError(e))}</div><button class="btn secondary" onclick="location.reload()">إعادة المحاولة</button>`;
  }
  window.scrollTo(0, 0);
  bellRoute(page);
}
export const rerender = route;

// ------------------------------------------------------------ التشغيل
let started = false, shownEvent = false, eventFor = null;
async function boot() {
  if (!configured) return renderNotConfigured();
  if (!brandingLoaded) { brandingLoaded = true; await Promise.all([loadBranding(), loadThemes().catch(() => {})]); }
  // رابط مجموعة في فعالية: صفحة قائمة بذاتها، بدخول أو بدونه (تحديث 110)
  const ev = tokenOf(location.hash); if (ev) { shownEvent = true; if (eventFor !== ev) { eventFor = ev; (await import('./eventpage.js')).renderEvent($('#app'), ev, brandHtml()); } return; }
  const { data } = await sb.auth.getSession();
  session.user = data.session?.user || null;
  if (!session.user) { session.profile = null; if (!started) openStudentHome(); started = true; return showAnon(); }
  started = true;
  try {
    const [rows, bk, evs] = await Promise.all([run(sb.from('profiles').select('*').eq('id', session.user.id)), sb.rpc('my_booking_access').then(r => r.error ? { setup: r.error.code === 'PGRST202' } : r.data, () => null), sb.rpc('my_events_any').then(r => !!r.data, () => false)]);
    session.profile = rows[0] || null; session.events = evs; session.booking = bk; // من تظهر له صفحة الحجز المسبق (تحديث 103)
  } catch (e) {
    $('#app').innerHTML = `<div class="auth-wrap"><div class="auth-card">${brandHtml()}<div class="alert err">${esc(e.message)}</div><button class="btn" onclick="location.reload()">إعادة المحاولة</button></div></div>`;
    return;
  }
  if (!session.profile || !session.profile.is_active) { const u = session.user; session.profile = null; session.user = u; return renderPending(); }
  // معلمة لم تكتب اسمها: اسمها في سجل المعلمات بدل إيميلها (تحديث 114)
  const P = session.profile; if (!P.full_name && P.teacher_id) P.full_name = (await sb.from('teachers').select('full_name').eq('id', P.teacher_id).maybeSingle().then(r => r, () => ({}))).data?.full_name || null;
  invalidate();
  if (/^#\/?login/.test(location.hash)) history.replaceState(null, '', '#/');
  renderShell();
  initUndo(route);
  route();
  resumePending();
  if (isAdmin() || isSupervisor() || isTeacher()) import('./messages.js').then(m => m.refreshMsgBadge()).catch(() => {});
}

window.addEventListener('hashchange', () => {
  if (shownEvent || tokenOf(location.hash)) return location.reload(); // دخول صفحة فعالية أو خروج منها
  const show = () => sb && !session.user ? showAnon() : route();
  if (sb && session.user && onTeacherPage() && location.hash !== shownHash) return leaveTeacherPage();
  if (updateReady()) return updateOr(show); // وصل تحديث: الانتقال أنسب وقت له (تحديث 101)
  show();
});
const offlineBar = () => {
  let bar = $('.offline-bar');
  if (!navigator.onLine && !bar) { bar = document.createElement('div'); bar.className = 'offline-bar'; bar.textContent = 'انقطع الاتصال بالإنترنت — رموز المشرفات وتقييمات المعلمات تُحفظ مؤقتًا في جهازك وتُرسل تلقائيًا عند عودة الاتصال. باقي الصفحات تحتاج الإنترنت.'; document.body.appendChild(bar); }
  if (navigator.onLine && bar) { bar.remove(); toast('عاد الاتصال بالإنترنت', 'info'); }
};
window.addEventListener('online', offlineBar);
window.addEventListener('offline', offlineBar);

if (sb) {
  let lastUser = undefined;
  sb.auth.onAuthStateChange((event, s) => {
    if (event === 'PASSWORD_RECOVERY') return renderPasswordReset();
    const uid = s?.user?.id || null;
    if (uid !== lastUser) { lastUser = uid; setTimeout(boot, 0); }
  });
} else boot();
