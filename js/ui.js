import { icon } from './icons.js';
import { PARTICIPATION, GENERAL_STATUS, COURSE_STATUS } from './constants.js';

export const esc = v => v == null ? '' : String(v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function today() {
  const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}
export function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(String(d).length === 10 ? d + 'T00:00:00' : d);
  if (isNaN(dt)) return esc(d);
  return dt.toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' });
}
export function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('ar-EG-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export const pct = v => v == null ? '—' : `${Number(v).toLocaleString('en', { maximumFractionDigits: 1 })}%`;
export const studentCode = no => no ? `${no}` : '—';

export const badge = (map, key) => { const m = map[key]; return m ? `<span class="badge ${m.cls}">${esc(m.label)}</span>` : ''; };
export const participationBadge = k => badge(PARTICIPATION, k);
export const generalBadge = k => badge(GENERAL_STATUS, k);
export const courseBadge = k => badge(COURSE_STATUS, k);

export function options(list, selected, { value = 'id', label = 'name', empty = null } = {}) {
  let html = empty != null ? `<option value="">${esc(empty)}</option>` : '';
  for (const it of list) {
    const v = typeof it === 'object' ? it[value] : it; const l = typeof it === 'object' ? it[label] : it;
    html += `<option value="${esc(v)}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
  }
  return html;
}
export function mapOptions(map, selected, empty = null) {
  return options(Object.entries(map).map(([k, v]) => ({ id: k, name: typeof v === 'string' ? v : v.label })), selected, { empty });
}

export function emptyState(text, ic = 'inbox') {
  return `<div class="empty">${icon(ic)}<div>${esc(text)}</div></div>`;
}
export const loader = () => '<div class="loader"></div>';

// ------------------------------------------------------------ التنبيهات
export function toast(msg, type = 'success', ms = 3800) {
  let box = $('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `<span>${esc(msg)}</span>`;
  box.appendChild(t);
  setTimeout(() => t.remove(), type === 'error' ? ms + 3000 : ms);
}
export const toastError = e => toast(e?.message || String(e), 'error');

// ------------------------------------------------------------ النوافذ
export function modal({ title, body = '', foot = null, wide = false, onClose = null }) {
  const bd = document.createElement('div');
  bd.className = 'modal-backdrop';
  bd.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="close-x" data-close aria-label="إغلاق">×</button></div>
    <div class="modal-body">${body}</div>
    ${foot !== null ? `<div class="modal-foot">${foot}</div>` : ''}
  </div>`;
  document.body.appendChild(bd);
  const close = () => { bd.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  bd.addEventListener('mousedown', e => { if (e.target === bd) bd.dataset.down = '1'; });
  bd.addEventListener('mouseup', e => { if (e.target === bd && bd.dataset.down) close(); delete bd.dataset.down; });
  bd.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  setTimeout(() => bd.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea')?.focus(), 30);
  return { el: bd, body: bd.querySelector('.modal-body'), close };
}

export function confirmDialog(message, { title = 'تأكيد العملية', confirmText = 'تأكيد', danger = false, requireText = null } = {}) {
  return new Promise(resolve => {
    let done = false;
    const m = modal({
      title,
      body: `<p style="margin-top:0">${esc(message)}</p>${requireText ? `<div class="field"><label>للتأكيد اكتبي: <b>${esc(requireText)}</b></label><input data-req autocomplete="off"></div>` : ''}`,
      foot: `<button class="btn ${danger ? 'danger' : ''}" data-ok>${esc(confirmText)}</button><button class="btn ghost" data-close>إلغاء</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    const ok = m.el.querySelector('[data-ok]');
    if (requireText) {
      ok.disabled = true;
      m.el.querySelector('[data-req]').addEventListener('input', e => { ok.disabled = e.target.value.trim() !== requireText; });
    }
    ok.addEventListener('click', () => { done = true; m.close(); resolve(true); });
  });
}

/** نافذة نموذج: fields HTML، onSubmit(FormData كائن) يعيد true للإغلاق */
export function formModal({ title, fields, submitText = 'حفظ', wide = false, onSubmit, onOpen, onClose }) {
  const m = modal({
    title, wide, onClose,
    body: `<form novalidate>${fields}<button type="submit" hidden></button></form>`,
    foot: `<button class="btn" data-submit>${icon('check')} ${esc(submitText)}</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  const form = m.el.querySelector('form');
  const btn = m.el.querySelector('[data-submit]');
  const submit = async e => {
    e?.preventDefault();
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form).entries());
    form.querySelectorAll('input[type=checkbox][name]').forEach(cb => { data[cb.name] = cb.checked; });
    btn.disabled = true;
    try { const r = await onSubmit(data, form, m); if (r !== false) m.close(); }
    catch (err) { toastError(err); }
    finally { btn.disabled = false; }
  };
  form.addEventListener('submit', submit);
  btn.addEventListener('click', submit);
  onOpen && onOpen(form, m);
  return m;
}

/** ترتيب عربي */
export const arCompare = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'ar');

/** تأخير تنفيذ الدالة (للبحث أثناء الكتابة) */
export function debounce(fn, ms = 250) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
