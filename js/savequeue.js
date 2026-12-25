// الحفظ في صفحة المعلمة وصفحة المشرفة (تحديث 027، أُعيد بناؤه في 042)
// كل تغيير يُكتب في هذا الجهاز (localStorage) قبل إرساله، ولا يُحذف منه إلا بعد أن يؤكد الخادم حفظه.
//  • تعذّر الإرسال (انقطاع، خطأ مؤقت في الخادم، انتهاء الجلسة): يبقى ويُعاد إرساله تلقائيًا.
//  • رفضه الخادم (مثل بطاقة مقفلة): يبقى مع سبب الرفض حتى تعيد المحاولة أو تلغيه المستخدمة بنفسها.
import { sb, session, arabicError, newAct } from './db.js';
import { toast, modal, esc } from './ui.js';

const KEY = () => 'dt_pending_' + (session.user?.id || 'anon');
const TIMEOUT = 25000, PARALLEL = 4;
const idOf = op => op.table + '|' + op.key;

// ------------------------------------------------ التخزين في الجهاز
let mem = null; // بديل إذا منع المتصفح التخزين: يبقى في الصفحة المفتوحة
function load() {
  if (mem) return mem;
  try { return JSON.parse(localStorage.getItem(KEY()) || '[]'); } catch { return []; }
}
function store(q) {
  if (mem) { mem = q; return; }
  try { if (q.length) localStorage.setItem(KEY(), JSON.stringify(q)); else localStorage.removeItem(KEY()); }
  catch { mem = q; }
}
let seq = 0;
const stamp = () => Date.now() + (seq = (seq + 1) % 1000) / 1000; // رقم مميز لكل تغيير

/** ما حُفظ في الجهاز قبل تحديث 042 كان صفًا بعدة خانات: نفصل الخانات حتى لا تعطل خانة مرفوضة غيرها */
function migrate() {
  const q = load(); if (!q.some(o => o.merge)) return;
  store(q.flatMap(({ merge, ...o }) => {
    if (!merge || o.action !== 'upsert') return [o];
    const { period_student_id, week_no, ...cells } = o.row;
    return Object.entries(cells).map(([f, v]) => ({ ...o, key: `${o.key}|${f}`, row: { period_student_id, week_no, [f]: v }, hold: true, at: stamp() }));
  }));
}

export const pendingCount = () => load().length;
/** التغييرات التي لم يؤكدها الخادم بعد، لعرضها في الصفحة بدل ترك خاناتها فارغة */
export const pendingOps = table => load().filter(o => o.table === table);
export const saveInfo = () => { const q = load(); return { total: q.length, rejected: q.filter(o => o.error), problem, lastSaved }; };

// ------------------------------------------------ الشريط
let problem = '', lastSaved = null, lastErr = '', hideT = null;
const PROBLEM = {
  offline: 'لا يوجد إنترنت',
  server: 'تعذّر الوصول إلى الخادم',
  auth: 'انتهت جلسة الدخول، حدّثي الصفحة وسجّلي الدخول من جديد',
};
export const problemText = () => PROBLEM[problem] || '';
const changes = n => n === 1 ? 'تغيير واحد' : n === 2 ? 'تغييران' : n <= 10 ? `${n} تغييرات` : `${n} تغييرًا`;
export const changesText = changes;

function bar() {
  let b = document.getElementById('save-bar');
  if (!b) {
    b = document.createElement('div'); b.id = 'save-bar'; b.className = 'save-bar hide'; b.setAttribute('role', 'status'); document.body.appendChild(b);
    b.addEventListener('click', () => { if (load().some(o => o.error)) ensureSaved({ leaving: false }); });
  }
  return b;
}
function showStatus(state) {
  const q = load(), n = q.length, bad = q.filter(o => o.error).length, b = bar(); clearTimeout(hideT);
  if (bad) { b.className = 'save-bar err'; b.style.cursor = 'pointer'; b.textContent = `✖ لم يُقبل ${changes(bad)} — اضغطي هنا للتفاصيل`; }
  else if (n && problem) { b.className = 'save-bar warn'; b.textContent = `⚠️ ${PROBLEM[problem]} — محفوظ مؤقتًا في جهازك (${changes(n)} بانتظار الإرسال). لا تمسحي بيانات المتصفح.`; }
  else if (n) { b.className = 'save-bar saving'; b.innerHTML = '<span class="spin"></span> جاري الحفظ…'; }
  else if (state === 'error') { b.className = 'save-bar err'; b.textContent = '✖ لم يُحفظ: ' + lastErr; hideT = setTimeout(() => b.classList.add('hide'), 6000); }
  else if (state === 'saved') { b.className = 'save-bar ok'; b.textContent = '✅ تم الحفظ'; hideT = setTimeout(() => b.classList.add('hide'), 2500); }
  else b.className = 'save-bar hide';
  if (!bad) b.style.cursor = '';
  window.dispatchEvent(new CustomEvent('dt-save-state'));
}

// ------------------------------------------------ الإرسال
// op = { table, action: 'upsert'|'delete', row?, onConflict?, match?, key, label?, hold? }
/** هل رفض الخادم المحتوى نفسه؟ غير ذلك (انقطاع، ازدحام، جلسة) مؤقت ويُعاد إرساله */
const isRejection = err => /^(22|23|42|P0)/.test(err?.code || '') || /^PGRST[12]/.test(err?.code || '');
const temporary = kind => Object.assign(new Error(PROBLEM[kind]), { kind });

// كل خانة عملٌ وحدها في زر «تراجع». والكتابة المتواصلة في خانة نص واحدة عمل واحد (تحديث 067)
let lastAct = { id: '', act: '', t: 0 };
function actOf(op) {
  const id = idOf(op), text = /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || '');
  if (!(text && lastAct.id === id && Date.now() - lastAct.t < 60000)) lastAct = { id, act: newAct(), t: 0 };
  lastAct.t = Date.now(); return lastAct.act;
}

async function send(op) {
  const { data } = await sb.auth.getSession();
  if (!session.user || data.session?.user?.id !== session.user.id) throw temporary('auth'); // بدون جلسة يُرفض كل شيء
  let q;
  if (op.action === 'upsert') q = sb.from(op.table).upsert(op.row, { onConflict: op.onConflict }).select().single();
  else { q = sb.from(op.table).delete(); for (const [k, v] of Object.entries(op.match)) q = q.eq(k, v); }
  q = q.setHeader('x-client-info', 'supabase-js-web ' + actOf(op));
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), TIMEOUT);
  let res;
  try { res = await q.abortSignal(stop.signal); } finally { clearTimeout(t); }
  const err = res.error; if (!err) return res.data;
  if (/^PGRST30/.test(err.code || '') || res.status === 401) { await sb.auth.refreshSession().catch(() => {}); throw temporary('auth'); }
  if (isRejection(err)) throw Object.assign(new Error(arabicError(err)), { raw: err, rejected: true });
  throw temporary(navigator.onLine ? 'server' : 'offline');
}

const waiters = new Map(), inflight = new Set(); // at → { resolve, reject } | الخانات الجاري إرسالها
let paused = false, wait = 3000, timer = null, lateSent = 0;
const settle = (at, how, v) => { const w = waiters.get(at); waiters.delete(at); if (w) w[how](v); return !!w; };

function pause(kind) {
  problem = kind; paused = true;
  for (const at of [...waiters.keys()]) settle(at, 'resolve', { queued: true });
  clearTimeout(timer); timer = setTimeout(() => pump(true), wait); wait = Math.min(wait * 2, 30000);
  showStatus();
}
async function run(op) {
  const id = idOf(op); inflight.add(id);
  try {
    const data = await send(op);
    store(load().filter(x => x.at !== op.at));
    problem = ''; wait = 3000; lastSaved = new Date();
    if (!settle(op.at, 'resolve', data || {})) lateSent++;
  } catch (e) {
    if (!e.rejected) pause(e.kind || (navigator.onLine ? 'server' : 'offline'));
    else if (op.hold || !waiters.has(op.at)) {
      store(load().map(x => x.at === op.at ? { ...x, error: e.message } : x));
      settle(op.at, 'resolve', { queued: true, error: e.message });
    } else { // صفحة المشرفة تعيد الرمز السابق وتعرض السبب فورًا
      store(load().filter(x => x.at !== op.at)); lastErr = e.message; settle(op.at, 'reject', e);
      inflight.delete(id); showStatus('error'); return pump();
    }
  }
  inflight.delete(id);
  if (!load().some(o => !o.error) && lateSent) {
    toast(`تم إرسال ${lateSent} ${lateSent === 1 ? 'تغيير' : 'تغييرات'} محفوظة مؤقتًا ✓`, 'success'); lateSent = 0;
  }
  showStatus('saved'); pump();
}
/** يرسل المنتظر، ولا يرسل تغييرين لنفس الخانة معًا حتى يثبت الأخير */
function pump(force = false) {
  if (force) paused = false;
  if (!session.user || !pendingCount()) return;
  if (!navigator.onLine) { if (!paused || waiters.size) pause('offline'); return; }
  while (!paused && inflight.size < PARALLEL) {
    const op = load().find(x => !x.error && !inflight.has(idOf(x)));
    if (!op) break;
    run(op);
  }
}

/**
 * حفظ تغيير. يرجع الصف المحفوظ، أو {queued:true} إذا بقي في الجهاز بانتظار الإرسال (ومعه error إذا رُفض).
 * بدون hold يُرمى خطأ الرفض للصفحة ولا يبقى التغيير.
 */
export function save(op) {
  migrate();
  op = { ...op, at: stamp() };
  const q = load(), old = q.find(x => idOf(x) === idOf(op));
  store([...q.filter(x => x !== old), op]);
  if (old) settle(old.at, 'resolve', { queued: true });
  const done = new Promise((resolve, reject) => waiters.set(op.at, { resolve, reject }));
  showStatus(); pump(true);
  return done;
}
/** إلغاء تغيير رفضه الخادم (بطلب المستخدمة فقط) */
function discard(at) { store(load().filter(x => x.at !== at)); showStatus(); window.dispatchEvent(new CustomEvent('dt-save-discard')); }
function retryRejected() { store(load().map(({ error, ...x }) => x)); showStatus(); pump(true); }

// ------------------------------------------------ لا خروج قبل اكتمال الحفظ
/** الصفحة تسجل هنا دالة تلتقط ما كُتب ولم يُرسل بعد (المؤشر ما زال داخل الخانة) */
export const typing = new Set();
const collect = () => typing.forEach(fn => fn());
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** ينتظر اكتمال الحفظ. true = كل شيء محفوظ في قاعدة البيانات، false = اختارت البقاء */
let open = null;
export function ensureSaved({ leaving = true } = {}) {
  collect();
  if (!pendingCount()) return Promise.resolve(true);
  pump(true);
  return open ||= waitSaved(leaving).finally(() => { open = null; });
}
async function waitSaved(leaving) {
  for (let i = 0; i < 6 && load().some(o => !o.error); i++) { await sleep(100); if (!pendingCount()) return true; } // غالبًا يكتمل قبل أن تلاحظ
  return new Promise(resolve => {
    let ok = false;
    const m = modal({ title: leaving ? 'لحظة، لم يكتمل حفظ البيانات' : 'تغييرات لم تُحفظ', body: '<div id="sv-body"></div>',
      foot: '<button class="btn" id="sv-retry">إعادة المحاولة</button><button class="btn ghost" data-close>البقاء في الصفحة</button>',
      onClose: () => { window.removeEventListener('dt-save-state', draw); clearInterval(tick); resolve(ok); } });
    const box = m.el.querySelector('#sv-body'); let html = '';
    function draw() {
      if (!session.user) return m.close();
      const { total, rejected } = saveInfo();
      if (!total) { ok = true; return m.close(); }
      const n = total - rejected.length;
      const next = (n ? problem
          ? `<div class="alert warn"><b>${PROBLEM[problem]}.</b><br>${changes(n)} لم تصل إلى قاعدة البيانات بعد، وهي محفوظة مؤقتًا في هذا الجهاز. ${problem === 'auth' ? '' : `ابقي في الصفحة، وستُرسل تلقائيًا${leaving ? ' ثم تنتقلين' : ''} فور عودة الاتصال.`}</div>`
          : `<div class="alert"><span class="spin"></span> جاري حفظ ${changes(n)}…${leaving ? ' ستنتقلين تلقائيًا عند الانتهاء.' : ''}</div>` : '')
        + (rejected.length ? `<div class="alert err">لم تُقبل هذه التغييرات. أعيدي المحاولة، أو ألغي الإدخال إذا لم تعودي تحتاجينه:</div>
          <ul class="sv-list">${rejected.map(o => `<li><div><b>${esc(o.label || 'تغيير')}</b><small>${esc(o.error)}</small></div><button class="btn sm danger" data-drop="${o.at}">إلغاء الإدخال</button></li>`).join('')}</ul>` : '');
      if (next !== html) box.innerHTML = html = next;
    }
    box.addEventListener('click', e => { const b = e.target.closest('[data-drop]'); if (b) discard(+b.dataset.drop); });
    m.el.querySelector('#sv-retry').addEventListener('click', retryRejected);
    window.addEventListener('dt-save-state', draw);
    const tick = setInterval(draw, 1000);
    draw();
  });
}

// ------------------------------------------------ التشغيل
window.addEventListener('online', () => setTimeout(() => pump(true), 800));
window.addEventListener('offline', () => { if (pendingCount()) pause('offline'); });
window.addEventListener('storage', e => { if (e.key === KEY()) showStatus(); }); // تبويب آخر أرسل أو أضاف
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') collect(); else pump(true); });
window.addEventListener('beforeunload', e => { collect(); if (pendingCount()) { e.preventDefault(); e.returnValue = ''; } });
/** يُستدعى بعد تسجيل الدخول: يرسل ما بقي من مرة سابقة */
export function resumePending() { migrate(); if (pendingCount()) { showStatus(); pump(true); } }
