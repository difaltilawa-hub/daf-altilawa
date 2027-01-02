// =====================================================================
//  إشعارات الجوال (تحديث 080): التفعيل من هذا الجهاز واختيار ما يصل.
//  مَن يصلها ماذا ومتى: في قاعدة البيانات (080_push.sql). الاستقبال: sw.js. الإرسال: دالة push في Supabase.
//  who = { token } للطالبة، أو {} لحساب الموقع. الجهاز الواحد قد يُفعَّل للاثنين.
// =====================================================================
import { sb, session, rpc, isAdmin, isSupervisor, isTeacher } from './db.js';
import { esc, modal, toast, toastError, fmtDateTime } from './ui.js';
import { isApp, isIOS, isPhone, installApp } from './install.js';

const FLAG = 'dt_push_', HIDE = 'dt_push_hide', HIDE_ST = 'dt_push_hide_st';
const get = k => { try { return localStorage.getItem(k); } catch { return null; } }, put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* بدون تخزين */ } };
const kind = who => who.token ? 'student' : 'staff', call = (who, f, args = {}) => who.token ? rpc('student_push_' + f, { p_token: who.token, ...args }) : rpc('my_push_' + f, args);
// علامة هذا الجهاز: لأي حساب فُعّلت الإشعارات. للطالبة رقم جلستها يتغير، فيكفي أنها مفعّلة
const mark = who => who.token ? '1' : session.user?.id, isOn = who => Notification.permission === 'granted' && get(FLAG + kind(who)) === mark(who);
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const canStaff = () => isAdmin() || isSupervisor() || isTeacher();
const missing = e => ['PGRST202', '42883'].includes(e?.raw?.code || e?.code);

// ------------------------------------------------ الجهاز
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
const NO_SERVICE = 'هذا الجهاز لا يستقبل إشعارات المواقع.';
async function device(key) {
  let reg;
  try {
    await navigator.serviceWorker.register('sw.js'); reg = await within(navigator.serviceWorker.ready, 15000);
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options?.applicationServerKey && b64(sub.options.applicationServerKey) !== key) { await sub.unsubscribe(); sub = null; }
    return sub || await within(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), 25000);
  } catch (e) {
    console.warn('push', e);
    // هواوي بلا خدمات قوقل، وبعض المتصفحات: لا توجد خدمة إشعارات في الجهاز
    if (navigator.onLine && (['AbortError', 'NotSupportedError', 'InvalidStateError'].includes(e.name) || e.message === 'timeout')) throw Object.assign(new Error(NO_SERVICE), { noService: true });
    throw new Error('تعذّر تفعيل الإشعارات. تأكدي من الإنترنت ثم أعيدي المحاولة.');
  }
}
async function register(who, key) {
  const s = (await device(key)).toJSON();
  await call(who, 'on', { p_endpoint: s.endpoint, p_p256dh: s.keys.p256dh, p_auth: s.keys.auth });
  put(FLAG + kind(who), mark(who)); return s.endpoint;
}
const endpoint = async () => (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.endpoint;
/** يوقف إشعارات هذا الجهاز لحساب الموقع أو للطالبة. keep: خروج فقط، وتعود مع دخول صاحبة الحساب نفسها */
export async function pushOff(student, keep = false) {
  if (!keep) put(FLAG + (student ? 'student' : 'staff'), null);
  if (!supported()) return;
  const e = await endpoint(); if (e) await rpc('my_push_off', { p_endpoint: e, p_student: student });
}
if (sb && supported()) sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') setTimeout(() => pushOff(false, true).catch(() => {}), 0); });
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
  const h = e.data?.dtOpen; if (typeof h !== 'string' || !h.startsWith('#/')) return;
  if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h;
});

// ------------------------------------------------ النافذة
const HUAWEI = `<p>أجهزة هواوي التي ليس فيها خدمات قوقل لا تصلها الإشعارات. التطبيق نفسه يعمل فيها، وكل جديد يظهر عند فتحه.</p>`;
const denied = () => isIOS() ? 'افتحي إعدادات الآيفون ← الإشعارات ← دفء التلاوة، وفعّلي «السماح بالإشعارات»، ثم ارجعي هنا.'
  : isPhone() ? 'اضغطي مطوّلًا على أيقونة التطبيق ← معلومات التطبيق ← الإشعارات، وفعّليها. وإذا كنتِ في المتصفح: القفل بجانب عنوان الموقع ← الأذونات ← الإشعارات.' : 'اضغطي على القفل بجانب عنوان الموقع، واسمحي بالإشعارات، ثم حدّثي الصفحة.';
const SETUP = `<ol class="app-steps"><li>في Supabase افتحي <b>Edge Functions</b> من القائمة.</li><li>انشري الدالة باسم <b>push</b> من الملف <b>080_push_function.txt</b>.</li><li>في صفحة الدالة أطفئي خيار <b>Verify JWT</b>.</li><li>انتظري دقيقتين ثم افتحي هذه النافذة من جديد.</li></ol>`;
const reason = a => { const e = a?.last_error || ''; return /^401/.test(e) ? 'الدالة منشورة، لكن خيار Verify JWT ما زال مفعّلًا. أطفئيه من صفحة الدالة.' : /^404/.test(e) ? 'لا توجد دالة باسم push في Supabase حتى الآن.' : e ? 'آخر رد: ' + e : 'لم يصل رد من الدالة حتى الآن.'; };
const troubled = a => a?.last_error_at && (!a.last_ok || a.last_error_at > a.last_ok);
function adminHtml(info) {
  const a = info.admin; if (!a) return '';
  return `<details class="al-sec" style="margin-top:1rem" ${info.key ? '' : 'open'}><summary><b>حالة الخدمة</b> ${info.key && !troubled(a) ? '<span class="badge ok">تعمل</span>' : '<span class="badge warn">تحتاج نظرة</span>'}</summary>
    <div class="muted" style="margin:.4rem 0">فعّلتها ${a.staff} من الطاقم و${a.students} من الطالبات.${a.last_ok ? ` آخر إرسال ناجح: ${fmtDateTime(a.last_ok)}.` : ''}</div>
    ${!info.key || troubled(a) ? `<div class="alert warn" data-reason>${esc(reason(a))}</div>` : ''}${info.key ? '' : SETUP}
    ${info.key && !/^404/.test(a.last_error || '') ? '' : `<div class="field"><label>رابط الدالة (إذا سمّيتِها باسم آخر)</label><input dir="ltr" id="pu-url" value="${esc(a.url)}"></div><button type="button" class="btn sm secondary" id="pu-save">حفظ الرابط</button>`}</details>`;
}
export function openPush(who = {}) {
  const m = modal({ title: '🔔 إشعارات الجهاز', body: '<div id="pu"><div class="loader"></div></div>', foot: '<button class="btn ghost" data-close>إغلاق</button>' }), box = m.el.querySelector('#pu');
  let info = null, broken = false;
  const draw = () => {
    const on = supported() && isOn(who), off = new Set(info.off);
    const state = !supported() ? (isIOS() && !isApp() ? `<p>في الآيفون تعمل الإشعارات من التطبيق. أضيفيه إلى الشاشة الرئيسية، ثم افتحيه منها وفعّلي الإشعارات.</p><button type="button" class="btn" id="pu-app">طريقة إضافة التطبيق</button>`
        : `<div class="alert warn">${isIOS() ? 'الإشعارات تحتاج نظام iOS 16.4 أو أحدث. حدّثي نظام الآيفون ثم أعيدي المحاولة.' : NO_SERVICE}</div>${isIOS() ? '' : HUAWEI}`)
      : broken ? `<div class="alert warn" id="pu-none">${NO_SERVICE}</div>${HUAWEI}`
      : !info.key ? (info.admin ? '' : '<div class="alert">الإشعارات لم تُجهَّز بعد. جرّبي لاحقًا.</div>')
      : Notification.permission === 'denied' ? `<div class="alert warn"><b>الإشعارات ممنوعة في هذا الجهاز.</b><br>${denied()}</div>`
      : on ? `<div class="alert ok">✅ الإشعارات مفعّلة في هذا الجهاز.</div><div class="actions"><button type="button" class="btn sm secondary" id="pu-test">إرسال إشعار تجربة</button><button type="button" class="btn sm ghost" id="pu-off">إيقافها في هذا الجهاز</button></div>`
      : `<p>تصلك على شاشة الجهاز حتى والتطبيق مقفل. فعّليها مرة واحدة من كل جهاز.</p><button type="button" class="btn" id="pu-on" style="width:100%;justify-content:center">تفعيل الإشعارات</button>`;
    box.innerHTML = `${state}${info.key && !broken && supported() && info.kinds.length ? `<div class="section-title" style="margin-top:1.1rem">ما يصلني</div>${info.kinds.map(([k, l]) => `<label class="pu-k"><input type="checkbox" data-k="${k}" ${off.has(k) ? '' : 'checked'}> ${esc(l)}</label>`).join('')}` : ''}${adminHtml(info)}`;
    const on_ = (id, f) => { const b = box.querySelector(id); if (b) b.onclick = async () => { b.disabled = true; try { await f(); } catch (e) { if (e.noService) { broken = true; if (who.token) put(HIDE_ST, '1'); } else toastError(e); } if (who.token) paintStudent(); if (box.isConnected) draw(); }; };
    on_('#pu-app', async () => { m.close(); installApp(); });
    // طلب الإذن أول شيء بعد الضغطة مباشرة: الآيفون يرفضه إذا سبقه انتظار
    on_('#pu-on', async () => { const p = await Notification.requestPermission(); if (p !== 'granted') return; await register(who, info.key); document.querySelectorAll('.push-strip').forEach(e => e.remove()); toast('تم تفعيل الإشعارات'); });
    on_('#pu-off', async () => { await pushOff(!!who.token); toast('أُوقفت الإشعارات في هذا الجهاز', 'info'); });
    on_('#pu-test', async () => { const e = await register(who, info.key); await call(who, 'test', { p_endpoint: e }); toast('أرسلناه، ويصل خلال دقيقة أو دقيقتين', 'info', 6000); });
    on_('#pu-save', async () => { await rpc('my_push_url', { p_url: box.querySelector('#pu-url').value.trim() }); toast('تم الحفظ. انتظري دقيقتين ثم افتحي النافذة من جديد.'); });
    box.querySelectorAll('[data-k]').forEach(c => { c.onchange = async () => {
      const v = [...box.querySelectorAll('[data-k]')].filter(x => !x.checked).map(x => x.dataset.k), old = info.off; info.off = v;
      try { await call(who, 'prefs', { p_off: v }); } catch (e) { info.off = old; toastError(e); draw(); } }; });
  };
  call(who, 'info').then(d => { info = d; draw(); }).catch(e => { box.innerHTML = `<div class="alert err">${esc(missing(e) ? 'لتفعيل الإشعارات نفّذي ملف 080_push.sql في Supabase.' : e.message)}</div>`; });
}

// ------------------------------------------------ أزرار التفعيل
const strip = (who, before) => {
  if (!before || get(HIDE) || document.querySelector('.push-strip')) return;
  const el = document.createElement('div'); el.className = 'app-strip push-strip no-print';
  el.innerHTML = '<span>🔔 فعّلي الإشعارات ليصلك كل جديد</span><button type="button" class="btn sm" data-go>تفعيل</button><button type="button" class="x" aria-label="إخفاء">×</button>';
  el.querySelector('[data-go]').onclick = () => openPush(who); el.querySelector('.x').onclick = () => { put(HIDE, '1'); el.remove(); };
  if (before.id === 'view') el.style.margin = '.8rem 1rem 0';
  before.before(el);
};
/** يجدد تسجيل الجهاز المفعّل (العنوان قد يتغير)، أو يعرض شريط التفعيل على الجوال */
async function refresh(who, info, before) {
  if (!info.key || !supported()) return;
  if (isOn(who)) return register(who, info.key).catch(e => console.warn('push', e));
  if (isPhone() && Notification.permission !== 'denied') strip(who, before);
}
export const pushBtnHtml = () => canStaff() ? '<button type="button" class="btn ghost sm" data-push hidden style="margin-bottom:.45rem">🔔 إشعارات الجهاز</button>' : '';
export function bindPush(root) {
  const b = root.querySelector('[data-push]'); if (!b) return;
  b.onclick = () => openPush();
  rpc('my_push_info').then(i => { if (!b.isConnected) return; b.hidden = !i.key && !i.admin; return refresh({}, i, document.querySelector('#view')); }).catch(e => { if (!missing(e)) console.warn('push', e); else if (isAdmin()) b.hidden = false; });
}
/** صفحة الطالبة: شريط في رئيسيتها، وبند «الإشعارات» في قائمتها وحالته، وزر «حسابي» (تحديث 122). يجدد تسجيل الجهاز المفعّل */
let student = null, serviceOn = false;
function paintStudent() {
  if (!student || !serviceOn || !student.root.isConnected) return;
  const { root, who } = student, on = supported() && isOn(who), can = supported() || (isIOS() && !isApp()), open = e => { e.preventDefault(); openPush(who); }; // الآيفون: من المتصفح تفتح النافذة على طريقة إضافة التطبيق
  const box = root.querySelector('#sa-push'); if (box) { box.hidden = false; box.querySelector('#st-push').onclick = open; }
  const nav = root.querySelector('#sa-pn'); if (nav) { nav.hidden = false; nav.onclick = e => { root.querySelector('#sa-shade').click(); open(e); }; const t = nav.querySelector('.badge'); t.hidden = !can; t.className = 'badge ' + (on ? 'ok' : 'warn'); t.textContent = on ? 'مفعّلة' : 'غير مفعّلة'; }
  const slot = root.querySelector('#sa-strip'); if (!slot) return;
  if (on || !can || get(HIDE_ST)) { slot.replaceChildren(); return; }
  if (slot.firstChild) return;
  slot.innerHTML = '<div class="app-strip sa-push-strip no-print"><span><b>🔔 فعّلي الإشعارات</b><br>تصلك رسائل مشرفتك والحجز المسبق وكل جديد</span><button type="button" class="btn sm" data-go>تفعيل</button><button type="button" class="x" aria-label="إخفاء">×</button></div>';
  slot.querySelector('[data-go]').onclick = open; slot.querySelector('.x').onclick = () => { put(HIDE_ST, '1'); slot.replaceChildren(); };
}
export function bindStudentPush(root, token) {
  const who = { token }; student = { root, who }; paintStudent();
  rpc('student_push_info', { p_token: token }).then(i => { serviceOn = !!i.key; if (!i.key) return; paintStudent(); return refresh(who, i, null); }).catch(e => { if (!missing(e)) console.warn('push', e); });
}
