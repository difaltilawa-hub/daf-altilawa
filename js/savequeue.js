// تحديث 027: علامة الحفظ + الحفظ المؤقت بدون إنترنت (صفحة المعلمة وصفحة المشرفة)
// كل تغيير يُرسل فورًا. إذا انقطع الإنترنت يُحفظ في هذا الجهاز (localStorage) ويُرسل تلقائيًا عند عودة الاتصال.
import { sb, session, arabicError } from './db.js';
import { toast } from './ui.js';

const KEY = () => 'dt_pending_' + (session.user?.id || 'anon');
let busy = 0, flushing = null, lastErr = '';

const load = () => { try { return JSON.parse(localStorage.getItem(KEY()) || '[]'); } catch { return []; } };
const store = q => { if (q.length) localStorage.setItem(KEY(), JSON.stringify(q)); else localStorage.removeItem(KEY()); };
export const pendingCount = () => load().length;

export function isNetworkError(e) {
  const m = (e && (e.message || String(e))) || '';
  return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|fetch failed|ERR_INTERNET|network/i.test(m);
}

// ------------------------------------------------ الشريط
function bar() {
  let b = document.getElementById('save-bar');
  if (!b) { b = document.createElement('div'); b.id = 'save-bar'; b.className = 'save-bar'; b.setAttribute('role', 'status'); document.body.appendChild(b); }
  return b;
}
let hideT = null;
export function showStatus(state) {
  const n = pendingCount(), b = bar(); clearTimeout(hideT);
  if (n) {
    b.className = 'save-bar warn';
    b.innerHTML = navigator.onLine
      ? `<span class="spin"></span> جاري إرسال ${n} ${n === 1 ? 'تغيير محفوظ مؤقتًا' : 'تغييرات محفوظة مؤقتًا'}…`
      : `⚠️ لا يوجد إنترنت — محفوظ مؤقتًا في جهازك (${n} ${n === 1 ? 'تغيير' : 'تغييرات'} بانتظار الإرسال). لا تمسحي بيانات المتصفح.`;
    return;
  }
  if (busy || state === 'saving') { b.className = 'save-bar saving'; b.innerHTML = '<span class="spin"></span> جاري الحفظ…'; return; }
  if (state === 'error') { b.className = 'save-bar err'; b.textContent = '✖ لم يُحفظ: ' + lastErr; hideT = setTimeout(() => b.classList.add('hide'), 6000); return; }
  if (state === 'saved') { b.className = 'save-bar ok'; b.textContent = '✅ تم الحفظ'; hideT = setTimeout(() => b.classList.add('hide'), 2500); return; }
  b.className = 'save-bar hide';
}

// ------------------------------------------------ العمليات (قابلة للحفظ في الجهاز)
// op = { table, action: 'upsert'|'delete', row?, onConflict?, match?, key, merge? }
async function exec(op) {
  let q;
  if (op.action === 'upsert') q = sb.from(op.table).upsert(op.row, { onConflict: op.onConflict }).select().single();
  else { q = sb.from(op.table).delete(); for (const [k, v] of Object.entries(op.match)) q = q.eq(k, v); }
  let res;
  try { res = await q; } catch (e) { throw Object.assign(new Error(e.message || String(e)), { net: isNetworkError(e) }); }
  if (res.error) { const e = new Error(arabicError(res.error)); e.raw = res.error; e.net = isNetworkError(res.error) || res.error.status === 0; throw e; }
  return res.data;
}
function enqueue(op) {
  const q = load(); const i = q.findIndex(x => x.table === op.table && x.key === op.key);
  if (i >= 0) {
    const old = q[i]; q.splice(i, 1);
    if (op.merge && old.action === 'upsert' && op.action === 'upsert') op = { ...op, row: { ...old.row, ...op.row } };
  }
  q.push({ ...op, at: Date.now() }); store(q);
}

/**
 * حفظ مع علامة الحالة. يرجع الصف المحفوظ، أو {queued:true} إذا حُفظ مؤقتًا بسبب انقطاع الإنترنت.
 * أخطاء غير الإنترنت (صلاحية، قفل البطاقة…) تُرمى كالمعتاد.
 */
export async function save(op) {
  // لو فيه تغييرات قديمة بانتظار الإرسال، نضيف هذا خلفها حتى يبقى الترتيب صحيحًا
  if (pendingCount()) { enqueue(op); showStatus(); flush(); return { queued: true }; }
  busy++; showStatus('saving');
  try { const d = await exec(op); busy--; showStatus('saved'); return d; }
  catch (e) {
    busy--;
    if (e.net) { enqueue(op); showStatus(); return { queued: true }; }
    lastErr = e.message; showStatus('error'); throw e;
  }
}

/** إرسال كل المحفوظ مؤقتًا بالترتيب */
export function flush() {
  if (flushing || !session.user || !navigator.onLine) return flushing;
  flushing = (async () => {
    let sent = 0; const failed = [];
    for (;;) {
      const q = load(); if (!q.length) break;
      const op = q[0]; showStatus();
      try { await exec(op); sent++; }
      catch (e) {
        if (e.net) break; // ما زال الاتصال مقطوعًا
        failed.push(e.message); // مرفوض من الخادم (مثلًا البطاقة مقفلة): نتركه ونكمل
      }
      store(load().filter(x => !(x.table === op.table && x.key === op.key && x.at === op.at)));
    }
    flushing = null;
    if (failed.length) { lastErr = failed[0]; toast(`لم يُقبل ${failed.length} من التغييرات المحفوظة مؤقتًا: ${failed[0]}`, 'error', 8000); showStatus('error'); }
    else if (sent) { showStatus('saved'); toast(`تم إرسال ${sent} ${sent === 1 ? 'تغيير' : 'تغييرات'} محفوظة مؤقتًا ✓`, 'success'); window.dispatchEvent(new CustomEvent('dt-synced')); }
    else showStatus();
  })();
  return flushing;
}

// ------------------------------------------------ التشغيل
window.addEventListener('online', () => setTimeout(flush, 800));
window.addEventListener('offline', () => showStatus());
setInterval(() => { if (pendingCount() && navigator.onLine) flush(); }, 20000);
window.addEventListener('beforeunload', e => { if (pendingCount() || busy) { e.preventDefault(); e.returnValue = ''; } });
/** يُستدعى بعد تسجيل الدخول: يرسل ما بقي من مرة سابقة */
export function resumePending() { if (pendingCount()) { showStatus(); flush(); } }
