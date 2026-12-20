// رسائل المديرة (تحديث 024): للطالبات (عامة) أو للمشرفات/المعلمات (الكل أو واحدة)
import { sb, run, rpc, session } from './db.js';
import { esc, modal, formModal, toast, toastError, confirmDialog, fmtDateTime } from './ui.js';
import { shrinkImage } from './imagepick.js';

export const AUD = { students: '🎓 كل الطالبات', supervisors: '🌸 المشرفات', teachers: '👩‍🏫 المعلمات' };
const MAX_FILE = 4 * 1024 * 1024;

const readDataUrl = file => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('تعذّرت قراءة الملف')); fr.readAsDataURL(file); });
const bodyHtml = t => esc(t || '').replace(/\n/g, '<br>');

/** فتح ملف مرفق (data URL) في نافذة جديدة أو تنزيله */
export async function openAttachment(dataUrl, name) {
  try {
    const blob = await (await fetch(dataUrl)).blob(); const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.target = '_blank';
    if (!/^(application\/pdf|image\/)/.test(blob.type)) a.download = name || 'ملف';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { toastError(e); }
}

function msgBody(m, { fileBtn = true, noTitle = false } = {}) {
  return `${m.title && !noTitle ? `<div class="msg-title">${esc(m.title)}</div>` : ''}
    ${m.body ? `<div class="msg-body">${bodyHtml(m.body)}</div>` : ''}
    ${m.image ? `<img class="msg-img" src="${esc(m.image)}" alt="صورة مرفقة">` : ''}
    ${fileBtn && m.file_name ? `<button type="button" class="btn sm secondary msg-file" data-msgfile="${m.id}">📎 ${esc(m.file_name)}</button>` : ''}`;
}

// ------------------------------------------------ المديرة: إنشاء/تعديل رسالة
export async function composeModal({ msg = null, onSaved } = {}) {
  let rec = []; try { rec = await rpc('message_recipients'); } catch { rec = []; }
  const m0 = msg || { audience: 'supervisors' };
  let img = m0.image || null, file = m0.file_data ? { name: m0.file_name, type: m0.file_type, data: m0.file_data } : null;
  const targets = aud => aud === 'students' ? '' : `<option value="">الكل</option>${rec.filter(r => r.kind === (aud === 'supervisors' ? 'supervisor' : 'teacher'))
    .map(r => `<option value="${r.id}" ${(m0.target_user === r.id || m0.target_teacher === r.id) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}`;
  formModal({
    title: msg ? 'تعديل الرسالة' : '✉️ رسالة جديدة', wide: true, submitText: msg ? 'حفظ' : 'إرسال',
    fields: `
      <div class="field"><label>لمن؟</label><div class="msg-aud">${Object.entries(AUD).map(([k, l]) => `<label class="check"><input type="radio" name="aud" value="${k}" ${m0.audience === k ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
      <div class="field" id="tgt-wrap"><label id="tgt-lbl"></label><select name="target" id="tgt"></select></div>
      <div class="alert" id="pub-note" style="display:none">رسائل الطالبات تظهر في الصفحة الرئيسية العامة للموقع (يراها أي أحد يفتح الرابط).</div>
      <div class="field"><label>العنوان (اختياري)</label><input name="title" maxlength="200" value="${esc(m0.title)}"></div>
      <div class="field"><label>نص الرسالة</label><textarea name="body" rows="5" maxlength="10000">${esc(m0.body)}</textarea></div>
      <div class="form-grid">
        <div class="field"><label>صورة (اختياري)</label><input type="file" id="m-img" accept="image/*"><div class="help" id="img-st">${img ? 'توجد صورة — <a href="#" id="img-rm">إزالة</a>' : ''}</div></div>
        <div class="field"><label>ملف (اختياري، حتى 4 ميجا)</label><input type="file" id="m-file"><div class="help" id="file-st">${file ? `📎 ${esc(file.name)} — <a href="#" id="file-rm">إزالة</a>` : ''}</div></div>
      </div>`,
    onOpen: form => {
      const sync = () => { const a = form.querySelector('[name=aud]:checked').value;
        form.querySelector('#tgt-wrap').style.display = a === 'students' ? 'none' : '';
        form.querySelector('#pub-note').style.display = a === 'students' ? '' : 'none';
        form.querySelector('#tgt-lbl').textContent = a === 'supervisors' ? 'مشرفة محددة أو الكل' : 'معلمة محددة أو الكل';
        form.querySelector('#tgt').innerHTML = targets(a); };
      form.querySelectorAll('[name=aud]').forEach(r => r.addEventListener('change', sync)); sync();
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
      const aud = form.querySelector('[name=aud]:checked').value, tgt = form.querySelector('#tgt').value || null;
      if (!d.title.trim() && !d.body.trim() && !img && !file) throw new Error('اكتبي نصًا أو أرفقي صورة أو ملفًا');
      const row = { audience: aud, title: d.title.trim() || null, body: d.body.trim() || null, image: img,
        file_name: file?.name || null, file_type: file?.type || null, file_data: file?.data || null,
        target_user: aud === 'supervisors' ? tgt : null, target_teacher: aud === 'teachers' ? tgt : null };
      if (msg) await run(sb.from('admin_messages').update(row).eq('id', msg.id));
      else await run(sb.from('admin_messages').insert(row));
      toast(msg ? 'تم حفظ الرسالة' : 'تم إرسال الرسالة'); onSaved && onSaved();
    },
  });
}

// ------------------------------------------------ المديرة: بطاقة الرسائل في الصفحة الرئيسية
export async function mountAdminMessages(box) {
  const draw = async () => {
    let list = [], reads = [], rec = [];
    try {
      [list, reads, rec] = await Promise.all([
        run(sb.from('admin_messages').select('id, title, body, image, file_name, audience, target_user, target_teacher, created_at').order('created_at', { ascending: false }).limit(30)),
        run(sb.from('message_reads').select('message_id')), rpc('message_recipients'),
      ]);
    } catch (e) { box.innerHTML = `<div class="alert warn">الرسائل تحتاج تنفيذ ملف التحديث 024 في Supabase.</div>`; return; }
    const nm = new Map(rec.map(r => [r.id, r.name])), cnt = new Map(); reads.forEach(r => cnt.set(r.message_id, (cnt.get(r.message_id) || 0) + 1));
    const to = m => m.audience === 'students' ? AUD.students : `${AUD[m.audience]}: ${esc(nm.get(m.target_user || m.target_teacher) || 'الكل')}`;
    box.innerHTML = `<div class="card msg-card"><div class="card-head"><h2>✉️ الرسائل</h2><button class="btn" id="msg-new">✉️ رسالة جديدة</button></div>
      ${list.length ? `<div class="msg-list">${list.map(m => `<div class="msg-item" data-id="${m.id}">
        <div class="msg-meta"><span class="badge">${to(m)}</span><span class="muted">${fmtDateTime(m.created_at)}</span>
          ${m.audience === 'students' ? '' : `<button class="btn sm ghost" data-readers="${m.id}">👁️ قرأتها ${cnt.get(m.id) || 0}</button>`}
          <button class="btn sm ghost" data-edit="${m.id}">✏️</button><button class="btn sm ghost" data-del="${m.id}">🗑️</button></div>
        ${msgBody(m)}</div>`).join('')}</div>` : '<div class="muted">لم تُرسل رسائل بعد. اضغطي «رسالة جديدة» لإرسال رسالة للطالبات أو المشرفات أو المعلمات.</div>'}</div>`;
    box.querySelector('#msg-new').onclick = () => composeModal({ onSaved: draw });
  };
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-edit],[data-del],[data-readers],[data-msgfile]'); if (!b) return;
    try {
      if (b.dataset.msgfile) { const [f] = await run(sb.from('admin_messages').select('file_data, file_name').eq('id', b.dataset.msgfile)); return openAttachment(f.file_data, f.file_name); }
      if (b.dataset.edit) { const [m] = await run(sb.from('admin_messages').select('*').eq('id', b.dataset.edit)); return composeModal({ msg: m, onSaved: draw }); }
      if (b.dataset.del) { if (!(await confirmDialog('حذف هذه الرسالة عند الجميع؟', { danger: true, confirmText: 'حذف' }))) return;
        await run(sb.from('admin_messages').delete().eq('id', b.dataset.del)); toast('تم الحذف'); return draw(); }
      if (b.dataset.readers) { const r = await rpc('message_readers', { p_message: b.dataset.readers });
        modal({ title: '👁️ من قرأت الرسالة', body: r.length ? `<ul class="msg-readers">${r.map(x => `<li><b>${esc(x.name)}</b> <span class="muted">${fmtDateTime(x.read_at)}</span></li>`).join('')}</ul>` : '<div class="muted">لم تقرأها أحد بعد.</div>' }); }
    } catch (err) { toastError(err); }
  });
  await draw();
}

// ------------------------------------------------ المشرفة/المعلمة: صندوق الرسائل
export async function mountInbox(box) {
  let list = [], reads = [];
  try {
    [list, reads] = await Promise.all([
      run(sb.from('admin_messages').select('id, title, body, image, file_name, created_at').order('created_at', { ascending: false }).limit(30)),
      run(sb.from('message_reads').select('message_id').eq('user_id', session.user?.id)),
    ]);
  } catch { box.innerHTML = ''; return; }
  if (!list.length) { box.innerHTML = ''; return; }
  const read = new Set(reads.map(r => r.message_id));
  const draw = () => {
    const n = list.filter(m => !read.has(m.id)).length;
    box.innerHTML = `<div class="card msg-card"><div class="card-head"><h2>✉️ رسائل الإدارة ${n ? `<span class="badge err">${n} جديدة</span>` : ''}</h2></div>
      <div class="msg-list">${list.map(m => `<details class="msg-item ${read.has(m.id) ? '' : 'unread'}" data-id="${m.id}" ${read.has(m.id) ? '' : ''}>
        <summary>${read.has(m.id) ? '' : '🔴 '}<b>${esc(m.title || (m.body || '').slice(0, 60) || (m.image ? 'صورة' : 'ملف'))}</b> <span class="muted">${fmtDateTime(m.created_at)}</span></summary>
        ${msgBody(m, { noTitle: true })}</details>`).join('')}</div></div>`;
  };
  draw();
  box.addEventListener('toggle', async e => {
    const d = e.target.closest?.('details.msg-item'); if (!d || !d.open || read.has(d.dataset.id)) return;
    try { await run(sb.from('message_reads').insert({ message_id: d.dataset.id, user_id: session.user.id })); read.add(d.dataset.id);
      d.classList.remove('unread'); d.querySelector('summary').innerHTML = d.querySelector('summary').innerHTML.replace('🔴 ', '');
      const n = list.filter(m => !read.has(m.id)).length; const bd = box.querySelector('h2 .badge'); if (bd) { if (n) bd.textContent = n + ' جديدة'; else bd.remove(); }
      refreshMsgBadge();
    } catch {}
  }, true);
  box.addEventListener('click', async e => { const b = e.target.closest('[data-msgfile]'); if (!b) return;
    try { const [f] = await run(sb.from('admin_messages').select('file_data, file_name').eq('id', b.dataset.msgfile)); openAttachment(f.file_data, f.file_name); } catch (err) { toastError(err); } });
}

/** عدد الرسائل غير المقروءة على زر «الصفحة الرئيسية» في القائمة (للمشرفة والمعلمة) */
export async function refreshMsgBadge() {
  const a = document.querySelector('#nav a[data-page=""]'); if (!a) return;
  try {
    const [list, reads] = await Promise.all([run(sb.from('admin_messages').select('id')), run(sb.from('message_reads').select('message_id').eq('user_id', session.user?.id))]);
    const r = new Set(reads.map(x => x.message_id)); const n = list.filter(m => !r.has(m.id)).length;
    a.querySelector('.nav-count')?.remove(); if (n) a.insertAdjacentHTML('beforeend', `<span class="nav-count">${n}</span>`);
  } catch {}
}

// ------------------------------------------------ الصفحة العامة: رسائل الطالبات
export async function publicMessagesHtml() {
  try {
    const { data, error } = await sb.rpc('public_messages'); if (error || !data?.length) return '';
    return `<div class="card msg-card"><h2>✉️ رسائل للطالبات</h2><div class="msg-list">${data.map(m => `<div class="msg-item">
      <div class="msg-meta"><span class="muted">${fmtDateTime(m.created_at)}</span></div>${msgBody(m, { fileBtn: false })}
      ${m.file_name ? `<a class="btn sm secondary msg-file" href="${esc(m.file_data)}" download="${esc(m.file_name)}">📎 ${esc(m.file_name)}</a>` : ''}</div>`).join('')}</div></div>`;
  } catch { return ''; }
}
