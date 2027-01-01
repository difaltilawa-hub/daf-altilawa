// اختيار أيقونة (إيموجي أو صورة) وتصغير الصور في المتصفح قبل حفظها
import { esc, modal, toast } from './ui.js';

const isImg = v => typeof v === 'string' && v.startsWith('data:image/');

/** عرض أيقونة: صورة، أو إيموجي، أو الحرف الأول من الاسم */
export function avatarHtml(value, name = '', size = 32, cls = '') {
  const st = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.55)}px`;
  if (isImg(value)) return `<span class="av ${cls}" style="${st}"><img src="${value}" alt=""></span>`;
  const t = value || (String(name || '؟').trim()[0] || '؟');
  return `<span class="av ${value ? 'emo' : ''} ${cls}" style="${st}">${esc(t)}</span>`;
}

/**
 * رسم جزء من الصورة بمقاس أصغر مع الحفاظ على وضوحه: التصغير على مراحل (النصف كل مرة)،
 * لأن التصغير الكبير دفعة واحدة يطلع صورة خشنة (تحديث 039)
 */
export function scaleImage(img, w, h, crop = { x: 0, y: 0, w: img.width, h: img.height }) {
  const layer = (src, sx, sy, sw, sh, cw, ch) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(src, sx, sy, sw, sh, 0, 0, cw, ch); return c; };
  let cw = Math.max(w, Math.round(crop.w)), ch = Math.max(h, Math.round(crop.h));
  let cur = layer(img, crop.x, crop.y, crop.w, crop.h, cw, ch);
  while (cw > w * 2 || ch > h * 2) { const nw = Math.max(w, Math.ceil(cw / 2)), nh = Math.max(h, Math.ceil(ch / 2)); cur = layer(cur, 0, 0, cw, ch, nw, nh); cw = nw; ch = nh; }
  return cw === w && ch === h ? cur : layer(cur, 0, 0, cw, ch, w, h);
}

/** قراءة ملف صورة وتصغيره (أكبر ضلع = max) وإرجاعه كنص data URL */
export function shrinkImage(file, max = 256, quality = 0.85) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) return reject(new Error('اختاري ملف صورة (PNG أو JPG)'));
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('تعذّرت قراءة الصورة'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('تعذّر فتح الصورة'));
      img.onload = () => {
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = scaleImage(img, Math.max(1, Math.round(img.width * r)), Math.max(1, Math.round(img.height * r)));
        // PNG للصور الصغيرة (تحافظ على الشفافية)، وJPEG للصور الكبيرة
        resolve(max <= 512 ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', quality));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

/**
 * نافذة اختيار أيقونة: إيموجي أو رفع صورة أو إزالة.
 * onSave(value) يستقبل: نص الإيموجي، أو صورة data URL، أو null للإزالة.
 */
export function iconPicker({ title = 'اختيار أيقونة', current = null, name = '', onSave, max = 256 }) {
  let val = current;
  const m = modal({ title, body: `
    <div style="display:flex;gap:1rem;align-items:center;margin-bottom:1rem"><div id="ip-prev">${avatarHtml(val, name, 72)}</div>
      <div class="muted" style="font-size:.85rem">اختاري إيموجي، أو ارفعي صورة من جهازك (تُصغَّر تلقائيًا).</div></div>
    <div class="field"><label>إيموجي</label><input id="ip-emoji" maxlength="8" placeholder="مثال: 🌸" value="${isImg(val) ? '' : esc(val || '')}"></div>
    <div class="ip-quick">${['🌸', '🌷', '🌹', '💐', '🌼', '🦋', '⭐', '🌙', '📖', '🕊️', '💎', '🎀'].map(e => `<button type="button" class="btn sm ghost" data-e="${e}">${e}</button>`).join('')}</div>
    <div class="field" style="margin-top:.8rem"><label>أو صورة</label><input type="file" id="ip-file" accept="image/*"></div>`,
    foot: `<button class="btn" id="ip-save">حفظ</button><button class="btn ghost" id="ip-clear">إزالة الأيقونة</button><button class="btn ghost" data-close>إلغاء</button>` });
  const prev = () => { m.el.querySelector('#ip-prev').innerHTML = avatarHtml(val, name, 72); };
  m.el.querySelector('#ip-emoji').addEventListener('input', e => { val = e.target.value.trim() || null; prev(); });
  m.el.addEventListener('click', e => { const b = e.target.closest('[data-e]'); if (b) { val = b.dataset.e; m.el.querySelector('#ip-emoji').value = val; prev(); } });
  m.el.querySelector('#ip-file').addEventListener('change', async e => {
    try { val = await shrinkImage(e.target.files[0], max); m.el.querySelector('#ip-emoji').value = ''; prev(); } catch (err) { toast(err.message, 'warn'); }
  });
  const done = async v => { const b = m.el.querySelector('#ip-save'); b.disabled = true; try { await onSave(v); m.close(); } catch (err) { b.disabled = false; toast(err.message || String(err), 'error'); } };
  m.el.querySelector('#ip-save').addEventListener('click', () => done(val || null));
  m.el.querySelector('#ip-clear').addEventListener('click', () => done(null));
  return m;
}

/** قص الفراغ حول الرسم (شفاف أو بلون الزاوية) حتى تظهر صورة الاسم بحجمها في الشريط الضيق (تحديث 116) */
export function trimImage(url) {
  return new Promise((ok, no) => { const img = new Image(); img.onerror = () => no(new Error('تعذّر فتح الصورة')); img.onload = () => {
    const c = document.createElement('canvas'), w = c.width = img.width, h = c.height = img.height, g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h).data, bg = d.slice(0, 4); let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4;
      if (d[i + 3] < 12 || (bg[3] > 250 && Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) < 30)) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) return no(new Error('الصورة فارغة'));
    const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').drawImage(c, -x0, -y0); ok(o.toDataURL('image/png')); }; img.src = url; });
}
