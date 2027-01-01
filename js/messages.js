// الرسائل (تحديث 024 + 026): رسالة واحدة لأكثر من جهة، ردود طاقم العمل، تفاعلات الطالبات
import { rich, plain, mountRich } from './rich.js';
import { sb, run, rpc, session, isAdmin, isTeacher, isSupervisor } from './db.js';
import { esc, modal, formModal, toast, toastError, confirmDialog, fmtDateTime } from './ui.js';
import { shrinkImage } from './imagepick.js';
import { bindStudentPush, pushOff } from './push.js';

const MAX_FILE = 4 * 1024 * 1024;
export const DEFAULT_EMOJIS = ['❤️', '👍', '🤲', '🌸'];
const readDataUrl = file => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('تعذّرت قراءة الملف')); fr.readAsDataURL(file); });
const bodyHtml = t => esc(t || '').replace(/\n/g, '<br>');
const hasStudents = m => (m.targets || []).some(t => t.kind.startsWith('students'));
const hasStaff = m => (m.targets || []).some(t => !t.kind.startsWith('students'));
export const REPLY_MODES = [['both', '😊💬 تفاعل وردود نصية'], ['reactions', '😊 تفاعل بالإيموجي فقط'], ['text', '💬 ردود نصية فقط'], ['none', '🚫 بدون رد']];
const modeOf = m => m.reply_mode || 'both';
const canReact = m => ['reactions', 'both'].includes(modeOf(m));
const canText = m => ['text', 'both'].includes(modeOf(m));
const modeLabel = m => (REPLY_MODES.find(x => x[0] === modeOf(m)) || REPLY_MODES[0])[1];

/** فتح ملف مرفق (data URL) في نافذة جديدة أو تنزيله */
export async function openAttachment(dataUrl, name) {
  try {
    const blob = await (await fetch(dataUrl)).blob(); const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.target = '_blank';
    if (!/^(application\/pdf|image\/)/.test(blob.type)) a.download = name || 'ملف';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { toastError(e); }
}

export function reactionsHtml(r) {
  const e = Object.entries(r || {}).filter(([, n]) => n > 0);
  return e.length ? `<span class="msg-reacts">${e.map(([k, n]) => `<span class="msg-react">${esc(k)} ${n}</span>`).join('')}</span>` : '';
}
function contentHtml(m, { fileLink = false } = {}) {
  return `${m.title ? `<div class="msg-title">${rich(m.title)}</div>` : ''}
    ${m.body ? `<div class="msg-body">${rich(m.body)}</div>` : ''}
    ${m.image ? `<img class="msg-img" src="${esc(m.image)}" alt="صورة مرفقة">` : ''}
    ${m.file_name ? (fileLink && m.file_data ? `<a class="btn sm secondary msg-file" href="${esc(m.file_data)}" download="${esc(m.file_name)}">📎 ${esc(m.file_name)}</a>`
      : `<button type="button" class="btn sm secondary msg-file" data-msgfile="${m.id}">📎 ${esc(m.file_name)}</button>`) : ''}`;
}

// ------------------------------------------------ إنشاء/تعديل رسالة (المديرة والمعلمة والمشرفة)
export async function composeModal({ msg = null, onSaved } = {}) {
  let opts = []; try { opts = await rpc('msg_my_target_options'); } catch (e) { return toastError(e); }
  const by = k => opts.filter(o => o.kind === k);
  const cur = msg?.targets || [];
  const has = k => cur.some(t => t.kind === k);
  const refOf = k => cur.find(t => t.kind === k)?.ref || '';
  const sel = (name, list, selected, all) => `<select data-tref="${name}">${all ? `<option value="">${all}</option>` : ''}${list.map(o => `<option value="${o.id}" ${o.id === selected ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
  const rows = [];
  if (isAdmin()) rows.push(`<div class="msg-trow"><label class="check"><input type="checkbox" data-t="students_all" ${has('students_all') ? 'checked' : ''}> 🎓 كل طالبات دفء التلاوة</label></div>`);
  if (by('students_course').length) rows.push(`<div class="msg-trow"><label class="check"><input type="checkbox" data-t="students_course" ${has('students_course') ? 'checked' : ''}> 🎓 طالبات دورة</label>${sel('students_course', [...by('students_course')].reverse(), refOf('students_course'))}</div>`);
  if (by('students_period').length) rows.push(`<div class="msg-trow"><label class="check"><input type="checkbox" data-t="students_period" ${has('students_period') || (!msg && isTeacher()) ? 'checked' : ''}> 🎓 طالبات ${isTeacher() ? 'فترتي' : 'فترة معلمة'}</label>${sel('students_period', [...by('students_period')].reverse(), refOf('students_period'))}</div>`);
  if (by('students_group').length) rows.push(`<div class="msg-trow"><label class="check"><input type="checkbox" data-t="students_group" ${has('students_group') || (!msg && isSupervisor()) ? 'checked' : ''}> 🎓 طالبات ${isSupervisor() ? 'مجموعتي' : 'مجموعة مشرفة'}</label>${sel('students_group', by('students_group'), refOf('students_group'))}</div>`);
  if (isAdmin()) {
    rows.push(`<div class="msg-trow"><label class="check"><input type="checkbox" data-t="sup" ${has('supervisors_all') || has('supervisor') ? 'checked' : ''}> 🌸 المشرفات</label>${sel('sup', by('supervisor'), refOf('supervisor'), 'كل المشرفات')}</div>`);
    rows.push(`<div class="msg-trow"><label class="check"><input type="checkbox" data-t="tch" ${has('teachers_all') || has('teacher') ? 'checked' : ''}> 👩‍🏫 المعلمات</label>${sel('tch', by('teacher'), refOf('teacher'), 'كل المعلمات')}</div>`);
  }
  if (!rows.length) return toast('لا توجد جهات متاحة لك للإرسال بعد (لا توجد فترات أو مجموعات مرتبطة بحسابك).', 'warn', 6000);
  const m0 = msg || {};
  let img = m0.image || null, file = m0.file_name ? { name: m0.file_name, keep: true } : null;
  formModal({
    title: msg ? 'تعديل الرسالة' : '✉️ رسالة جديدة', wide: true, submitText: msg ? 'حفظ' : 'إرسال',
    fields: `
      <div class="field"><label>إلى (اختاري جهة أو أكثر)</label><div class="msg-targets">${rows.join('')}</div>
        <div class="help">الطالبات يشفن الرسالة من «🎓 دخول الطالبات» برقمها ورمز الدخول (أو آخر 4 أرقام من جوالها). رسائل «كل الطالبات» تظهر أيضًا في الصفحة الرئيسية العامة.</div></div>
      <div class="field"><label>طريقة الرد على الرسالة (لكل من وصلته)</label><select name="reply_mode">${REPLY_MODES.map(([k, l]) => `<option value="${k}" ${(m0.reply_mode || 'both') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="help">التفاعل والردود يظهرن لكل من وصلته الرسالة.</div></div>
      <div class="field"><label>العنوان (اختياري)</label><input name="title" maxlength="400" value="${esc(m0.title)}"></div>
      <div class="field"><label>نص الرسالة</label><textarea name="body" rows="5" maxlength="10000">${esc(m0.body)}</textarea></div>
      <div class="form-grid">
        <div class="field"><label>صورة (اختياري)</label><input type="file" id="m-img" accept="image/*"><div class="help" id="img-st">${img ? 'توجد صورة — <a href="#" id="img-rm">إزالة</a>' : ''}</div></div>
        <div class="field"><label>ملف (اختياري، حتى 4 ميجا)</label><input type="file" id="m-file"><div class="help" id="file-st">${file ? `📎 ${esc(file.name)} — <a href="#" id="file-rm">إزالة</a>` : ''}</div></div>
      </div>`,
    onOpen: form => {
      form.addEventListener('change', e => { const s = e.target.closest('[data-tref]'); if (s) { const cb = s.closest('.msg-trow')?.querySelector('[data-t]'); if (cb) cb.checked = true; } });
      mountRich(form.elements.title); mountRich(form.elements.body);
      form.addEventListener('click', e => {
        if (e.target.id === 'img-rm') { e.preventDefault(); img = null; form.querySelector('#img-st').textContent = 'أُزيلت الصورة'; }
        if (e.target.id === 'file-rm') { e.preventDefault(); file = null; form.querySelector('#file-st').textContent = 'أُزيل الملف'; }
      });
      form.querySelector('#m-img').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return;
        try { img = await shrinkImage(f, 1400, 0.85); form.querySelector('#img-st').textContent = '✓ ' + f.name; } catch (err) { toastError(err); e.target.value = ''; } });
      form.querySelector('#m-file').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return;
        if (f.size > MAX_FILE) { toast('الملف أكبر من 4 ميجا', 'warn'); e.target.value = ''; return; }
        file = { name: f.name, type: f.type || 'application/octet-stream', data: await readDataUrl(f) }; form.querySelector('#file-st').textContent = '✓ ' + f.name; });
    },
    onSubmit: async (d, form) => {
      const T = [];
      form.querySelectorAll('[data-t]:checked').forEach(cb => {
        const k = cb.dataset.t, ref = form.querySelector(`[data-tref="${k}"]`)?.value || null;
        if (k === 'sup') T.push(ref ? { kind: 'supervisor', ref } : { kind: 'supervisors_all', ref: null });
        else if (k === 'tch') T.push(ref ? { kind: 'teacher', ref } : { kind: 'teachers_all', ref: null });
        else if (k === 'students_all') T.push({ kind: k, ref: null });
        else if (ref) T.push({ kind: k, ref });
      });
      if (!T.length) throw new Error('اختاري جهة واحدة على الأقل');
      if (!d.title.trim() && !d.body.trim() && !img && !file) throw new Error('اكتبي نصًا أو أرفقي صورة أو ملفًا');
      const row = { title: d.title.trim() || null, body: d.body.trim() || null, image: img, reply_mode: d.reply_mode || 'both' };
      if (!file) Object.assign(row, { file_name: null, file_type: null, file_data: null });
      else if (!file.keep) Object.assign(row, { file_name: file.name, file_type: file.type, file_data: file.data });
      let id = msg?.id;
      if (msg) { await run(sb.from('admin_messages').update(row).eq('id', id)); await run(sb.from('message_targets').delete().eq('message_id', id)); }
      else id = (await run(sb.from('admin_messages').insert({ ...row, created_by: session.user.id }).select('id').single())).id;
      try { await run(sb.from('message_targets').insert(T.map(t => ({ ...t, message_id: id })))); }
      catch (e) { if (!msg) await run(sb.from('admin_messages').delete().eq('id', id)); throw e; }
      toast(msg ? 'تم حفظ الرسالة' : 'تم إرسال الرسالة'); onSaved && onSaved();
    },
  });
}

// ------------------------------------------------ صندوق الرسائل لطاقم العمل (المديرة والمشرفة والمعلمة)
export async function mountMessages(box, { title = '✉️ الرسائل' } = {}) {
  if (!box) return;
  const canSend = isAdmin() || isTeacher() || isSupervisor();
  const state = { filter: 'all', open: new Set() };
  let list = [], emojis = DEFAULT_EMOJIS;
  const load = async () => {
    try { list = await rpc('my_messages'); try { const e = await rpc('reaction_emojis'); if (Array.isArray(e) && e.length) emojis = e; } catch {} }
    catch (e) { box.innerHTML = isAdmin() ? `<div class="alert warn">الرسائل تحتاج تنفيذ ملفات التحديث 024 و026 في Supabase.</div>` : ''; return false; }
    return true;
  };
  const itemHtml = m => {
    const unread = m.to_me && !m.is_read, open = state.open.has(m.id), canEditMsg = m.mine || isAdmin();
    return `<details class="msg-item ${unread ? 'unread' : ''}" data-id="${m.id}" ${open ? 'open' : ''}>
      <summary><span class="msg-sum">${unread ? '🔴 ' : ''}<b>${esc(plain(m.title) || plain(m.body).slice(0, 70) || (m.image ? 'صورة' : 'ملف'))}</b></span>
        <span class="msg-meta"><span class="muted">${m.mine ? 'أرسلتِها' : 'من: ' + esc(m.sender_name || '')} · ${fmtDateTime(m.created_at)}</span>
        ${m.replies ? `<span class="badge">💬 ${m.replies}</span>` : ''}${reactionsHtml(m.reactions)}</span></summary>
      <div class="msg-to">إلى: ${(m.targets || []).map(t => `<span class="badge grey">${esc(t.label)}</span>`).join(' ')}</div>
      ${contentHtml(m)}
      <div class="msg-actions">
        ${canEditMsg && hasStaff(m) ? `<button class="btn sm ghost" data-readers="${m.id}">👁️ قرأتها ${m.reads}</button>` : ''}
        <span class="badge grey" title="طريقة الرد">${modeLabel(m)}</span>
        ${canEditMsg ? `<button class="btn sm ghost" data-edit="${m.id}">✏️ تعديل</button><button class="btn sm ghost" data-del="${m.id}">🗑️ حذف</button>` : ''}
      </div>
      ${canReact(m) ? `<div class="st-reacts staff-reacts">${emojis.map(em => `<button type="button" class="st-react ${m.my_reaction === em ? 'sel' : ''}" data-sreact="${esc(em)}" data-mid="${m.id}">${esc(em)} <small>${(m.reactions || {})[em] || ''}</small></button>`).join('')}</div>` : ''}
      ${canText(m) || m.replies ? `<div class="msg-thread" data-thread="${m.id}"><div class="muted">…</div></div>` : ''}
    </details>`;
  };
  const draw = () => {
    const L = list.filter(m => state.filter === 'all' || (state.filter === 'in' ? m.to_me : m.mine));
    const unread = list.filter(m => m.to_me && !m.is_read).length;
    if (!list.length && !canSend) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="card msg-card"><div class="card-head"><h2>${title} ${unread ? `<span class="badge err">${unread} جديدة</span>` : ''}</h2>
        ${canSend ? '<button class="btn" id="msg-new">✉️ رسالة جديدة</button>' : ''}</div>
      ${list.length ? `<div class="msg-filters">${[['all', 'الكل'], ['in', 'الواردة'], ['out', 'المرسلة']].map(([k, l]) => `<button data-flt="${k}" class="${state.filter === k ? 'active' : ''}">${l}</button>`).join('')}</div>` : ''}
      ${L.length ? `<div class="msg-list">${L.map(itemHtml).join('')}</div>` : `<div class="muted">${list.length ? 'لا توجد رسائل هنا.' : 'لا توجد رسائل بعد.'}</div>`}</div>`;
  };
  const loadThread = async id => {
    const t = box.querySelector(`[data-thread="${id}"]`); if (!t) return;
    const m = list.find(x => x.id === id);
    try {
      const r = await rpc('message_thread', { p_message: id });
      t.innerHTML = `<div class="msg-replies">${r.map(x => `<div class="msg-reply"><b>${esc(x.name)}</b> <span class="muted">${fmtDateTime(x.created_at)}</span>
          ${(x.user_id && x.user_id === session.user?.id) || isAdmin() || m?.mine ? `<button class="btn sm ghost" data-rdel="${x.id}" title="حذف الرد">✕</button>` : ''}<div>${bodyHtml(x.body)}</div></div>`).join('') || '<div class="muted">لا توجد ردود بعد.</div>'}</div>
        ${m && canText(m) ? `<form class="msg-reply-form" data-reply="${id}"><textarea rows="2" maxlength="4000" placeholder="اكتبي ردًا يظهر لكل من وصلته الرسالة"></textarea><button class="btn sm">💬 رد</button></form>` : ''}`;
    } catch (e) { t.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
  };
  box.addEventListener('toggle', async e => {
    const d = e.target.closest?.('details.msg-item'); if (!d) return;
    const id = d.dataset.id, m = list.find(x => x.id === id);
    if (!d.open) { state.open.delete(id); return; }
    state.open.add(id);
    if (m && m.to_me && !m.is_read) {
      try { await run(sb.from('message_reads').insert({ message_id: m.id, user_id: session.user.id })); m.is_read = true; refreshMsgBadge(); } catch {}
      d.classList.remove('unread'); const s = d.querySelector('.msg-sum'); s.innerHTML = s.innerHTML.replace('🔴 ', '');
      const n = list.filter(x => x.to_me && !x.is_read).length, bd = box.querySelector('h2 .badge'); if (bd) { if (n) bd.textContent = n + ' جديدة'; else bd.remove(); }
    }
    loadThread(id);
  }, true);
  box.addEventListener('submit', async e => {
    const f = e.target.closest('[data-reply]'); if (!f) return; e.preventDefault();
    const txt = f.querySelector('textarea').value.trim(); if (!txt) return;
    try { await run(sb.from('message_replies').insert({ message_id: f.dataset.reply, body: txt, user_id: session.user.id }));
      const m = list.find(x => x.id === f.dataset.reply); if (m) m.replies++; toast('تم إرسال الرد'); loadThread(f.dataset.reply); } catch (err) { toastError(err); }
  });
  box.addEventListener('click', async e => {
    const b = e.target.closest('#msg-new,[data-flt],[data-edit],[data-del],[data-readers],[data-msgfile],[data-rdel],[data-sreact]'); if (!b) return;
    try {
      if (b.dataset.sreact) { b.disabled = true; await rpc('staff_react', { p_message: b.dataset.mid, p_emoji: b.dataset.sreact }); return refresh(); }
      if (b.id === 'msg-new') return composeModal({ onSaved: refresh });
      if (b.dataset.flt) { state.filter = b.dataset.flt; draw(); state.open.forEach(id => loadThread(id)); return; }
      if (b.dataset.msgfile) { const [f] = await run(sb.from('admin_messages').select('file_data, file_name').eq('id', b.dataset.msgfile)); return openAttachment(f.file_data, f.file_name); }
      if (b.dataset.edit) { const [m] = await run(sb.from('admin_messages').select('*').eq('id', b.dataset.edit)); m.targets = list.find(x => x.id === m.id)?.targets || []; return composeModal({ msg: m, onSaved: refresh }); }
      if (b.dataset.del) { if (!(await confirmDialog('حذف هذه الرسالة عند الجميع؟', { danger: true, confirmText: 'حذف' }))) return;
        await run(sb.from('admin_messages').delete().eq('id', b.dataset.del)); toast('تم الحذف'); return refresh(); }
      if (b.dataset.rdel) { const id = b.closest('[data-thread]').dataset.thread; await run(sb.from('message_replies').delete().eq('id', b.dataset.rdel));
        const m = list.find(x => x.id === id); if (m) m.replies = Math.max(0, m.replies - 1); return loadThread(id); }
      if (b.dataset.readers) { const r = await rpc('message_readers', { p_message: b.dataset.readers });
        modal({ title: '👁️ من قرأت الرسالة', body: r.length ? `<ul class="msg-readers">${r.map(x => `<li><b>${esc(x.name)}</b> <span class="muted">${fmtDateTime(x.read_at)}</span></li>`).join('')}</ul>` : '<div class="muted">لم تقرأها أحد بعد.</div>' }); }
    } catch (err) { toastError(err); }
  });
  const refresh = async () => { if (await load()) { draw(); state.open.forEach(id => loadThread(id)); } };
  await refresh();
}
/** تنبيه صغير في الصفحة الرئيسية عند وجود رسائل جديدة (الرسائل نفسها في صفحة ✉️ الرسائل) */
export async function newMsgNotice(box) {
  if (!box) return;
  try {
    const n = (await rpc('my_messages')).filter(m => m.to_me && !m.is_read).length;
    box.innerHTML = n ? `<a class="alert info msg-notice" href="#/messages">✉️ لديك ${n} ${n === 1 ? 'رسالة جديدة' : 'رسائل جديدة'} — اضغطي لفتح الرسائل</a>` : '';
  } catch { box.innerHTML = ''; }
}
// أسماء من تحديث 024
export const mountAdminMessages = newMsgNotice;
export const mountInbox = newMsgNotice;

/** عدد الرسائل غير المقروءة على زر «✉️ الرسائل» في القائمة */
export async function refreshMsgBadge() {
  const a = document.querySelector('#nav a[data-page="messages"]'); if (!a) return;
  try {
    const list = await rpc('my_messages'); const n = list.filter(m => m.to_me && !m.is_read).length;
    a.querySelector('.nav-count')?.remove(); if (n) a.insertAdjacentHTML('beforeend', `<span class="nav-count">${n}</span>`);
  } catch {}
}

// ------------------------------------------------ الصفحة العامة: رسائل «كل الطالبات»
export async function publicMessagesHtml() {
  try {
    const { data, error } = await sb.rpc('public_messages'); if (error || !data?.length) return '';
    return `<div class="card msg-card"><div class="card-head"><h2>✉️ رسائل للطالبات</h2><a class="btn sm secondary" href="#/student-area">🎓 دخول الطالبات</a></div><div class="msg-list">${data.map(m => `<div class="msg-item">
      <div class="msg-meta"><span class="muted">${fmtDateTime(m.created_at)}</span>${reactionsHtml(m.reactions)}</div>${contentHtml(m, { fileLink: true })}</div>`).join('')}</div></div>`;
  } catch { return ''; }
}

// ------------------------------------------------ صفحة الطالبة (بدون حساب): رقمها + رمز الدخول أو آخر 4 أرقام من جوالها
const TOKEN_KEY = 'dt_student_token', TAB_KEY = 'dt_st_tab';
export async function renderStudentPage(root) {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return studentLogin(root);
  const turn = root._turn = (root._turn || 0) + 1, old = root.querySelector('.sa #st-body'); // القائمة تبقى أثناء الانتقال
  (old || root).innerHTML = '<div class="loader"></div>';
  let d, area, guides, booking, moved;
  try { const [{ loadArea, loadGuides }, { loadBooking }] = await Promise.all([import('./studentarea.js'), import('./booking.js')]), a = loadArea(token), g = loadGuides(token), bk = loadBooking(token), mv = sb.rpc('student_moves', { p_token: token }).then(r => r.data, () => null); a.catch(() => {}); const r = await sb.rpc('student_messages', { p_token: token }); if (r.error) throw r.error; d = r.data; if (d.has_password) { area = await a; guides = await g; booking = await bk; moved = await mv; } }
  catch (e) {
    // انقطاع الإنترنت لا يُخرج الطالبة من حسابها (تحديث 080)
    if (e.code !== 'P0001') { root.innerHTML = '<div class="alert err">تعذّر الاتصال. تأكدي من الإنترنت ثم أعيدي المحاولة.</div><button class="btn secondary" id="st-again">إعادة المحاولة</button>'; root.querySelector('#st-again').onclick = () => renderStudentPage(root); return; }
    localStorage.removeItem(TOKEN_KEY); return studentLogin(root, e.message);
  }
  if (!d.has_password) return studentSetPassword(root, token, d);
  const seenKey = 'dt_seen_' + (d.id || d.name), seen = new Set(JSON.parse(localStorage.getItem(seenKey) || '[]'));
  const newCount = d.messages.filter(m => !seen.has(m.id)).length;
  if (root._turn !== turn) return;
  const { renderArea, TABS } = await import('./studentarea.js');
  const asked = location.hash.match(/^#\/student-area\?tab=(msgs|profile|home|track|account|guides)/)?.[1]; // من إشعار الجوال (تحديث 080)
  if (asked) { sessionStorage.setItem(TAB_KEY, asked); history.replaceState(null, '', '#/student-area'); }
  const was = sessionStorage.getItem(TAB_KEY), tab = TABS.includes(was) ? was : 'home';
  const go = t => { sessionStorage.setItem(TAB_KEY, t); renderStudentPage(root).then(() => scrollTo(0, 0)); };
  return renderArea(root, token, d, area, { tab, guides, booking, moved, unread: newCount, go, messages: body => studentMessages(root, body, token, d, seen, seenKey), push: () => bindStudentPush(root, token), account: body => studentAccount(root, body, token, d) });
}
// «حسابي» (تحديث 099): رقم الجوال، كلمة السر، الإشعارات، تسجيل الخروج
const phoneOf = v => v.trim().replace(/[٠-٩۰-۹]/g, c => c.charCodeAt(0) & 15);
function studentAccount(root, body, token, d) {
  body.innerHTML = `<div class="sa-acct"><div class="page-head"><h1>حسابي</h1></div>
    <form class="card" id="ac-ph"><h2>📱 رقم جوالي</h2><div class="field"><label for="ac-phone">رقم الجوال</label><input id="ac-phone" type="tel" inputmode="tel" dir="ltr" required autocomplete="tel" value="${esc(d.phone || '')}" placeholder="05xxxxxxxx"></div><div class="ac-err"></div><button class="btn">حفظ الرقم</button></form>
    <form class="card" id="ac-pw"><h2>🔒 كلمة السر</h2><div class="field"><label for="ac-pw1">كلمة السر الجديدة (6 على الأقل)</label><input type="password" id="ac-pw1" required autocomplete="new-password"></div>
      <div class="field"><label for="ac-pw2">تأكيد كلمة السر</label><input type="password" id="ac-pw2" required autocomplete="new-password"></div><div class="ac-err"></div><button class="btn">تغيير كلمة السر</button></form>
    <div class="card" id="sa-push" hidden><h2>🔔 الإشعارات</h2><p class="muted">تصلك على جوالك الرسائل والتعويض والنسخ وتغيير المستوى.</p><button type="button" class="btn secondary" id="st-push">تفعيل الإشعارات أو إيقافها</button></div>
    <button type="button" class="btn ghost" id="st-out">تسجيل الخروج</button></div>`;
  const form = (id, save) => body.querySelector(id).addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, btn = f.querySelector('button'), err = f.querySelector('.ac-err'); err.innerHTML = ''; btn.disabled = true;
    try { await save(f); } catch (x) { err.innerHTML = `<div class="alert err">${esc(x.code === 'PGRST202' ? 'حفظ الرقم يجهز قريبًا. حاولي لاحقًا.' : x.message)}</div>`; }
    btn.disabled = false; });
  form('#ac-ph', async f => { const ph = phoneOf(f.querySelector('#ac-phone').value), r = await sb.rpc('student_set_phone', { p_token: token, p_phone: ph }); if (r.error) throw r.error; d.phone = ph; f.querySelector('#ac-phone').value = ph; toast('تم حفظ رقم جوالك'); });
  form('#ac-pw', async f => {
    const [a, b] = ['#ac-pw1', '#ac-pw2'].map(i => f.querySelector(i).value);
    if (a.length < 6) throw new Error('كلمة السر لازم تكون 6 أحرف أو أرقام على الأقل'); if (a !== b) throw new Error('كلمتا السر غير متطابقتين');
    const r = await sb.rpc('student_set_password', { p_token: token, p_password: a, p_phone: null }); if (r.error) throw r.error; f.reset(); toast('تم تغيير كلمة السر'); });
  body.querySelector('#st-out').onclick = async () => { try { await pushOff(true); } catch { /* بدون إشعارات */ } try { await sb.rpc('student_logout', { p_token: token }); } catch {} localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TAB_KEY); renderStudentPage(root); };
}
function studentMessages(root, body, token, d, seen, seenKey) {
  const emojis = (d.emojis && d.emojis.length ? d.emojis : DEFAULT_EMOJIS);
  body.innerHTML = `${d.messages.length ? `<div class="msg-list">${d.messages.map(m => `<div class="card msg-item st-msg" data-id="${m.id}">
      <div class="msg-meta"><span class="muted">من: ${esc(m.sender || 'الإدارة')} · ${fmtDateTime(m.created_at)}</span></div>
      ${contentHtml(m, { fileLink: true })}
      ${canReact(m) ? `<div class="st-reacts">${emojis.map(em => `<button class="st-react ${m.mine === em ? 'sel' : ''}" data-em="${esc(em)}">${esc(em)} <small>${(m.reactions || {})[em] || ''}</small></button>`).join('')}</div>` : ''}
      ${(m.replies || []).length ? `<div class="msg-thread"><div class="msg-replies">${m.replies.map(x => `<div class="msg-reply"><b>${esc(x.name)}</b> <span class="muted">${fmtDateTime(x.created_at)}</span><div>${bodyHtml(x.body)}</div></div>`).join('')}</div></div>` : ''}
      ${canText(m) ? `<form class="msg-reply-form st-reply"><textarea rows="2" maxlength="4000" placeholder="اكتبي ردك (يظهر لكل من وصلته الرسالة)"></textarea><button class="btn sm">💬 رد</button></form>` : ''}
    </div>`).join('')}</div>` : '<div class="card" style="text-align:center">لا توجد رسائل لك بعد 🌷</div>'}`;
  // علامة «جديدة» للرسائل التي لم تفتحها الطالبة من قبل
  root.querySelectorAll('.st-msg').forEach(c => { if (!seen.has(c.dataset.id)) c.querySelector('.msg-meta').insertAdjacentHTML('afterbegin', '<span class="badge err st-new">🔴 جديدة</span> '); });
  localStorage.setItem(seenKey, JSON.stringify(d.messages.map(m => m.id)));
  root.querySelectorAll('.st-reply').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault(); const txt = f.querySelector('textarea').value.trim(); if (!txt) return;
    const btn = f.querySelector('button'); btn.disabled = true;
    const r = await sb.rpc('student_reply', { p_token: token, p_message: f.closest('[data-id]').dataset.id, p_body: txt });
    if (r.error) { toast(r.error.message, 'error'); btn.disabled = false; return; }
    toast('تم إرسال ردك'); renderStudentPage(root);
  }));
  root.querySelectorAll('.st-react').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    const r = await sb.rpc('student_react', { p_token: token, p_message: b.closest('[data-id]').dataset.id, p_emoji: b.dataset.em });
    if (r.error) { toast(r.error.message, 'error'); b.disabled = false; return; }
    renderStudentPage(root);
  }));
}
function studentSetPassword(root, token, d) {
  import('./studentarea.js').then(m => m.resetTop(root));
  root.innerHTML = `<div class="auth-card" style="margin:1rem auto;max-width:440px"><h2 style="text-align:center">أهلًا ${esc(d.name)} 🌸</h2>
    <p class="muted" style="text-align:center">هذا أول دخول لك. أنشئي كلمة سر، وفي المرات القادمة ادخلي برقمك وكلمة السر.</p>
    <div id="st-err"></div>
    <form id="pw-form"><div class="field"><label>كلمة السر الجديدة (6 على الأقل)</label><input type="password" id="pw1" minlength="6" required autocomplete="new-password"></div>
      <div class="field"><label>تأكيد كلمة السر</label><input type="password" id="pw2" minlength="6" required autocomplete="new-password"></div>
      <div class="field"><label>رقم جوالك (اختياري)</label><input id="pw-ph" inputmode="tel" dir="ltr" value="${esc(d.phone || '')}" placeholder="05xxxxxxxx"></div>
      <button class="btn" style="width:100%">حفظ</button></form></div>`;
  root.querySelector('#pw-form').addEventListener('submit', async e => {
    e.preventDefault(); const a = root.querySelector('#pw1').value, b = root.querySelector('#pw2').value;
    const err = m => { root.querySelector('#st-err').innerHTML = `<div class="alert err">${esc(m)}</div>`; };
    if (a.length < 6) return err('كلمة السر لازم تكون 6 أحرف أو أرقام على الأقل');
    if (a !== b) return err('كلمتا السر غير متطابقتين');
    const r = await sb.rpc('student_set_password', { p_token: token, p_password: a, p_phone: phoneOf(root.querySelector('#pw-ph').value) || null });
    if (r.error) return err(r.error.message);
    toast('تم حفظ كلمة السر ✓ — في المرة القادمة ادخلي برقمك وكلمة السر'); renderStudentPage(root);
  });
}
function studentLogin(root, err = '') {
  import('./studentarea.js').then(m => m.resetTop(root));
  root.innerHTML = `<div class="auth-card" style="margin:1rem auto;max-width:420px"><h2 style="text-align:center">🎓 دخول الطالبات</h2>
    <p class="muted" style="text-align:center">اكتبي رقمك في دفء التلاوة، ثم كلمة السر. أول مرة: اكتبي رمز الدخول (4 أرقام) أو آخر 4 أرقام من جوالك المسجّل.</p>
    ${err ? `<div class="alert err">${esc(err)}</div>` : ''}
    <form id="st-form"><div class="field"><label>رقم الطالبة</label><input id="st-no" inputmode="numeric" required placeholder="مثال: 1024"></div>
      <div class="field"><label>كلمة السر (أو رمز الدخول في أول مرة)</label><input id="st-ph" type="password" required autocomplete="current-password"></div>
      <button class="btn" style="width:100%">دخول</button></form>
    <p class="muted" style="font-size:.85rem;text-align:center;margin-top:.8rem">لا تعرفين رقمك أو رمزك؟ اسألي مشرفتك.</p></div>`;
  root.querySelector('#st-form').addEventListener('submit', async e => {
    e.preventDefault(); const btn = e.target.querySelector('button'); btn.disabled = true;
    const r = await sb.rpc('student_login', { p_no: root.querySelector('#st-no').value.trim(), p_secret: root.querySelector('#st-ph').value });
    if (r.error) { btn.disabled = false; return studentLogin(root, r.error.message); }
    localStorage.setItem(TOKEN_KEY, r.data.token); renderStudentPage(root);
  });
}
