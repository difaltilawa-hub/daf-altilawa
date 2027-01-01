// خط ولون عنوان الفعالية ونص الطالبات (تحديث 113): الاختيار تحت كل خانة في إعدادات الفعالية، وعرضه في صفحة الطالبات
import { sb, rpc } from './db.js';
import { esc } from './ui.js';
import { READY_FONTS, useFont, fontStack, rgb2lab } from './theme.js';

// خطوط مجانية واضحة للفعاليات فقط، زيادة على خطوط الموقع
const EXTRA = [['x:tajawal', 'تجوال', 'Tajawal'], ['x:almarai', 'المراعي', 'Almarai'], ['x:cairo', 'القاهرة', 'Cairo'], ['x:baloo', 'بالو', 'Baloo Bhaijaan 2'], ['x:amiri', 'أميري', 'Amiri']];
const COLORS = [['#a23b5f', 'وردي'], ['#8a2f2f', 'عنابي'], ['#8a5a14', 'ذهبي'], ['#2f6b45', 'أخضر'], ['#1f5f7a', 'أزرق'], ['#5b3f8c', 'بنفسجي'], ['#333333', 'أسود']];
const HEX = /^#[0-9a-f]{6}$/, asked = new Set();
const load = f => { const x = EXTRA.find(r => r[0] === f); if (!x) return f && f !== 'plain' && useFont(f); if (asked.has(f)) return; asked.add(f);
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${x[2].replaceAll(' ', '+')}:wght@400;700&display=swap`; document.head.append(l); };
const family = f => { const x = EXTRA.find(r => r[0] === f); return x ? `"${x[2]}", ${fontStack(null)}` : fontStack(f === 'plain' ? null : f); };
// بدون اختيار: العنوان كما كان بخط عناوين الموقع، ونص الطالبات بخط الموقع الأصلي الواضح
const cssOf = (k, { font, color } = {}) => { load(font); return [font || k === 'about' ? `font-family:${family(font)}` : '', HEX.test(color || '') ? `color:${color}` : ''].filter(Boolean).join(';'); };
/** يوضع داخل الوسم. k: title أو about */
export const lookAttr = (look, k) => { const c = cssOf(k, look?.[k] || {}); return c ? ` style="${esc(c)}"` : ''; };

/** خانة الاختيار تحت العنوان (title) أو تحت النص (about) */
export const lookField = (k, look) => { const v = look?.[k] || {}; return `<div class="el" data-el="${k}"><input type="hidden" name="${k}_font" value="${esc(v.font || '')}"><input type="hidden" name="${k}_color" value="${esc(v.color || '')}">
  <div class="el-k">${k === 'title' ? 'خط العنوان' : 'خط النص'}</div><div class="el-fonts" data-fonts></div><div class="el-k">${k === 'title' ? 'لون العنوان' : 'لون النص'}</div>
  <div class="el-cols">${[['', 'تلقائي'], ...COLORS].map(([c, n]) => `<button type="button" data-c="${c}" title="${n}" aria-label="لون ${n}"${c ? ` style="background:${c}"` : ''}>${c ? '' : n}</button>`).join('')}<label class="el-own">لون آخر <input type="color" value="${esc(v.color || '#a23b5f')}"></label></div>
  <div class="help" data-light hidden>هذا اللون فاتح، وقد لا تُقرأ الكتابة به.</div></div>`; };

/** تشغيل الخانتين داخل النموذج، والكتابة نفسها تظهر بالخط واللون المختار */
export function mountLook(form) {
  let mine = []; const boxes = [...form.querySelectorAll('[data-el]')];
  const draw = b => { const k = b.dataset.el, font = form[`${k}_font`], color = form[`${k}_color`], all = [['', 'تلقائي'], ...mine, ...(k === 'title' ? [['plain', 'خط الموقع الأصلي']] : []), ...EXTRA, ...READY_FONTS];
    b.querySelector('[data-fonts]').innerHTML = all.map(([id, n]) => { load(id); return `<button type="button" data-font="${esc(id)}" aria-pressed="${font.value === id}" style="${esc(cssOf(k, { font: id }))}">${esc(n)}</button>`; }).join('');
    b.querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-pressed', x.dataset.c === color.value));
    b.querySelector('.el-own').classList.toggle('on', !!color.value && !COLORS.some(c => c[0] === color.value));
    b.querySelector('[data-light]').hidden = !HEX.test(color.value) || rgb2lab([1, 3, 5].map(i => parseInt(color.value.slice(i, i + 2), 16)))[0] < .68;
    form[k].style.cssText = cssOf(k, { font: font.value, color: color.value }); };
  boxes.forEach(b => {
    b.addEventListener('click', e => { const x = e.target.closest('button'); if (!x) return; const key = 'c' in x.dataset ? 'c' : 'font', at = x.dataset[key]; form[`${b.dataset.el}_${key === 'c' ? 'color' : 'font'}`].value = at; draw(b); b.querySelector(`[data-${key}="${CSS.escape(at)}"]`)?.focus(); });
    b.querySelector('input[type=color]').addEventListener('input', e => { form[`${b.dataset.el}_color`].value = e.target.value.toLowerCase(); draw(b); }); draw(b); });
  // الخطوط التي أضافتها الإدارة في الإعدادات ← خطوط الموقع
  sb.from('site_fonts').select('id, name').order('created_at').then(({ data }) => { if (!data?.length || !form.isConnected) return; mine = data.map(f => [f.id, f.name]); boxes.forEach(draw); });
}
const clean = l => ['title', 'about'].map(k => [l?.[k]?.font || '', l?.[k]?.color || '']);
/** يحفظ الخط واللون إن تغيّرا */
export async function saveLook(id, f, old) {
  const look = Object.fromEntries(['title', 'about'].map(k => [k, { font: f[`${k}_font`] || null, color: f[`${k}_color`] || null }]));
  if (JSON.stringify(clean(look)) !== JSON.stringify(clean(old))) await rpc('event_look', { p_id: id, p_look: look });
}

if (!document.getElementById('el-css')) document.head.insertAdjacentHTML('beforeend', `<style id="el-css">
.el{margin-top:.5rem;padding:.6rem .7rem;border-radius:12px;background:var(--rose-50)}.el-k{font-size:.8rem;font-weight:600;color:var(--rose-800);margin:.1rem 0 .3rem}.el-fonts+.el-k{margin-top:.6rem}
.el-fonts,.el-cols{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}.el button{min-height:40px;border:1.5px solid var(--rose-200);border-radius:10px;background:#fff;color:var(--text);padding:.2rem .8rem;font:inherit;cursor:pointer}.el-fonts button{font-size:1.05rem;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.el button[aria-pressed=true]{border-color:var(--rose-600);box-shadow:0 0 0 2px var(--rose-600)}.el button:focus-visible{outline:3px solid var(--rose-400);outline-offset:2px}.el-cols button:not([data-c=""]){width:40px;padding:0;border-color:#fff}
.el-cols button:not([data-c=""])[aria-pressed=true]{box-shadow:0 0 0 2.5px var(--rose-800)}.el-own{display:inline-flex;align-items:center;gap:.4rem;margin:0;min-height:40px;padding:0 .5rem;border-radius:10px}.el-own.on{box-shadow:0 0 0 2px var(--rose-600)}.el-own input{width:40px;height:34px;padding:2px}
.ev-head .ev-about{font-size:1.08rem;line-height:1.95}
</style>`);
