// الإعدادات ← «الشروحات» (تحديث 100): فيديو وشرح مكتوب لكل مستوى. الطالبة ترى شرح مستواها فقط
import { sb, run, getLevels, invalidate } from '../db.js';
import { esc, formModal, confirmDialog, toast, toastError } from '../ui.js';
import { icon } from '../icons.js';
import { isUnsetLevel } from '../constants.js';
import { guideHtml, isLink } from '../guides.js';
import { rich, mountRich } from '../rich.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

const KEY = 'level_guides', MAX = 50, mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);

/** يفتح المقطع في المتصفح: مقاسه وصورة من أوله. يرفض ما لا يشتغل */
function inspect(file) {
  return new Promise((ok, no) => {
    const v = document.createElement('video'), url = URL.createObjectURL(file); let info = null;
    const end = (f, x) => { clearTimeout(t); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); f(x); };
    const t = setTimeout(() => info ? end(ok, info) : end(no, new Error('تعذّر فتح المقطع. جرّبي مقطعًا بصيغة MP4')), 12000);
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onerror = () => { if (v.getAttribute('src')) end(no, new Error('هذا المقطع ما يشتغل في المتصفح. احفظيه بصيغة MP4 ثم ارفعيه')); };
    v.onloadedmetadata = () => { if (!v.videoWidth) return end(no, new Error('الملف ما فيه صورة فيديو. اختاري مقطع فيديو')); info = { w: v.videoWidth, h: v.videoHeight }; v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => { try { const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); info.poster = c.toDataURL('image/jpeg', .6); } catch { /* بدون صورة */ } end(ok, info); };
    v.src = url;
  });
}
/** صيغة HEVC (تصوير الآيفون) لا تشتغل في كل الجوالات */
async function isHevc(file) {
  const part = async (a, b) => new TextDecoder('latin1').decode(await file.slice(a, b).arrayBuffer());
  return /hvc1|hev1/.test(await part(0, 2097152) + await part(Math.max(0, file.size - 2097152), file.size));
}
async function upload(file, type, onPct, box) {
  const { data } = await sb.auth.getSession(), path = `${crypto.randomUUID()}.${type === 'video/webm' ? 'webm' : 'mp4'}`;
  await new Promise((ok, no) => {
    const x = box.xhr = new XMLHttpRequest(); x.open('POST', `${SUPABASE_URL}/storage/v1/object/guides/${path}`);
    for (const [k, v] of [['apikey', SUPABASE_ANON_KEY], ['authorization', 'Bearer ' + data.session?.access_token], ['content-type', type], ['cache-control', 'max-age=31536000']]) x.setRequestHeader(k, v);
    x.upload.onprogress = e => e.lengthComputable && onPct(Math.min(99, Math.round(100 * e.loaded / e.total)));
    x.onload = () => { if (x.status < 300) return ok(); let m = ''; try { m = JSON.parse(x.responseText).message || ''; } catch { /* رد غير متوقع */ }
      no(new Error(/bucket not found/i.test(m) ? 'نفّذي ملف 100_guides.sql في Supabase أولًا' : x.status === 413 || /maximum allowed size/i.test(m) ? `المقطع أكبر من ${MAX} ميجا. صغّري حجمه ثم ارفعيه` : 'تعذّر رفع المقطع. حاولي مرة أخرى' + (m ? ` (${m})` : ''))); };
    x.onerror = () => no(new Error('انقطع الرفع. تأكدي من الإنترنت ثم أعيدي المحاولة')); x.onabort = () => no(new Error('أُوقف الرفع'));
    x.send(file);
  });
  return path;
}
export async function guidesPane(p) {
  const read = async () => (await run(sb.from('app_settings').select('value').eq('key', KEY)))[0]?.value || {};
  const levels = (await getLevels()).filter(l => !isUnsetLevel(l.name) && l.is_active !== false);
  let all = await read();
  // المقاطع التي لم تعد في أي شرح تُحذف بعد يوم، فيبقى زر «تراجع» صالحًا
  sb.storage.from('guides').list('', { limit: 1000 }).then(({ data }) => {
    const used = new Set(Object.values(all).flat().map(x => x.file)), old = (data || []).filter(f => f.created_at && !used.has(f.name) && Date.now() - new Date(f.created_at) > 864e5).map(f => f.name);
    return old.length && sb.storage.from('guides').remove(old);
  }).catch(e => console.warn('guides', e));
  // نقرأ المحفوظ قبل كل حفظ حتى لا يضيع ما أضافته مديرة أخرى
  const change = async (lv, f) => { const v = await read(); v[lv] = f(v[lv] || []); await run(sb.from('app_settings').upsert({ key: KEY, value: v, description: 'شروحات كل مستوى للطالبات' }, { onConflict: 'key' })); invalidate('settings'); all = v; draw(); };
  const draw = () => {
    const any = Object.values(all).some(l => l.length);
    p.innerHTML = `<div class="card"><h2>🎬 الشروحات</h2><p class="muted" style="margin:0">أضيفي لكل مستوى شرحه، والطالبة ترى شرح مستواها فقط في بند «الشروحات». ${any ? '' : '<b>البند مخفي عن الطالبات حتى تضيفي أول شرح.</b>'}</p></div>
      ${levels.map(l => { const list = all[l.id] || []; return `<div class="card" data-lv="${l.id}"><div class="card-head"><h2>${esc(l.name)}</h2><button type="button" class="btn sm" data-add>${icon('plus')} إضافة شرح</button></div>
        ${list.length ? list.map((x, i) => `<div class="gd-row" data-id="${esc(x.id)}" style="border-top:1px solid var(--grey-pink-light);padding:.9rem 0"><div class="card-head"><b>${rich(x.title)}</b><span style="display:flex;gap:.3rem">${i ? '<button type="button" class="btn sm ghost" data-up title="تقديم">↑</button>' : ''}<button type="button" class="btn sm ghost" data-edit>${icon('edit')} تعديل</button><button type="button" class="btn sm danger" data-del>حذف</button></span></div><div style="max-width:460px">${guideHtml(x)}</div></div>`).join('') : '<div class="muted">ما فيه شرح لهذا المستوى.</div>'}</div>`; }).join('')}`;
  };
  const form = (lv, x) => {
    const box = {};
    formModal({ title: x ? 'تعديل الشرح' : `شرح ${levels.find(l => l.id === lv).name}`, onClose: () => box.xhr?.abort(), fields: `
      <div class="field"><label>العنوان *</label><input name="title" required maxlength="400" value="${esc(x?.title || '')}" placeholder="مثال: كيف أنجز بطاقتي؟"></div>
      <div class="field"><label>${x?.file ? 'تغيير المقطع' : 'مقطع الفيديو'}</label><input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"><div class="help">من جوالك أو جهازك، بحد ${MAX} ميجا.</div>
        ${x?.file ? '<label class="check"><input type="checkbox" name="drop"> حذف المقطع الحالي</label>' : ''}<div data-up-state role="status"></div></div>
      <div class="field"><label>الشرح المكتوب</label><textarea name="text" rows="7" maxlength="6000">${esc(x?.text || '')}</textarea></div>
      <details ${x?.url ? 'open' : ''}><summary>عندي رابط بدل المقطع</summary><div class="field"><input name="url" dir="ltr" inputmode="url" maxlength="500" aria-label="رابط الفيديو" value="${esc(x?.url || '')}" placeholder="https://"></div></details>`,
      onOpen: form => { mountRich(form.elements.title); mountRich(form.text); },
      onSubmit: async (f, form) => {
        const file = f.video?.size ? f.video : null, say = t => { form.querySelector('[data-up-state]').innerHTML = t ? `<div class="alert" style="margin:.6rem 0 0">${t}</div>` : ''; };
        const y = { ...(f.drop ? {} : x), id: x?.id || crypto.randomUUID(), title: f.title.trim(), url: f.url.trim(), text: f.text.trim() };
        if (!y.title) throw new Error('اكتبي العنوان'); if (!file && !y.file && !y.url && !y.text) throw new Error('أضيفي المقطع أو الشرح المكتوب');
        if (y.url && !isLink(y.url)) throw new Error('الرابط غير صحيح. انسخيه كاملًا، ويبدأ بـ https');
        if (file) {
          if (file.size > MAX * 1048576) throw new Error(`حجم المقطع ${mb(file.size)} ميجا، والحد ${MAX} ميجا. صغّري حجمه ثم ارفعيه`);
          try {
            say('جارٍ فحص المقطع…'); const info = await inspect(file);
            if (await isHevc(file) && !(await confirmDialog('هذا المقطع بصيغة HEVC (تصوير الآيفون)، وقد لا يشتغل في بعض الجوالات. الأفضل حفظه بصيغة MP4 العادية.', { title: 'صيغة المقطع', confirmText: 'رفعه كما هو' }))) return false;
            const type = /webm$/i.test(file.type || file.name) ? 'video/webm' : 'video/mp4';
            say('جارٍ الرفع… <b>0%</b>'); const path = await upload(file, type, n => { const b = form.querySelector('[data-up-state] b'); if (b) b.textContent = n + '%'; }, box);
            Object.assign(y, { poster: '' }, info, { file: path });
          } finally { say(''); box.xhr = null; }
        }
        await change(lv, l => l.some(z => z.id === y.id) ? l.map(z => z.id === y.id ? y : z) : [...l, y]); toast('تم حفظ الشرح');
      } });
  };
  draw();
  p.onclick = async e => {
    const b = e.target.closest('button'), lv = b?.closest('[data-lv]')?.dataset.lv; if (!lv) return; const id = b.closest('[data-id]')?.dataset.id;
    try {
      if (b.matches('[data-add]')) form(lv);
      else if (b.matches('[data-edit]')) form(lv, all[lv].find(x => x.id === id));
      else if (b.matches('[data-del]')) { if (await confirmDialog('حذف هذا الشرح؟ يختفي من صفحة الطالبات.', { danger: true, confirmText: 'حذف' })) { await change(lv, l => l.filter(x => x.id !== id)); toast('تم الحذف'); } }
      else if (b.matches('[data-up]')) await change(lv, l => { const i = l.findIndex(x => x.id === id); if (i > 0) [l[i - 1], l[i]] = [l[i], l[i - 1]]; return l; });
    } catch (err) { toastError(err); }
  };
}
