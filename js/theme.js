// شكل الدورة: الألوان (تحديث 061)، وخطوط الموقع كامل (تحديث 081)، وطابع الموقع نفسه (تحديث 119)
// الشكل كله متغيرات CSS: شكل الموقع على <html>، وشكل صفحة الدورة على <body>، وشكل بطاقة الدورة على البطاقة نفسها
import { sb } from './db.js';

// ------------------------------------------------ الألوان (OKLCH: نفس الإضاءة لأي لون فتبقى الكتابة واضحة)
const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = v => v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055;
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const rgb2lab = c => {
  const [r, g, b] = c.map(v => lin(v / 255));
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
};
const lab2lin = ([L, a, b]) => {
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
};
const lch = h => { const [L, a, b] = rgb2lab(rgbOf(h)); return { L, C: Math.hypot(a, b), H: Math.atan2(b, a) }; };
export const lchHex = (L, C, H) => {
  let r;
  for (;;) { r = lab2lin([L, C * Math.cos(H), C * Math.sin(H)]); if (C < .002 || r.every(v => v > -.001 && v < 1.001)) break; C *= .94; }
  return '#' + r.map(v => Math.round(255 * gam(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, '0')).join('');
};
export const lum = h => { const [r, g, b] = rgbOf(h).map(v => lin(v / 255)); return .2126 * r + .7152 * g + .0722 * b; };
/** خلفية فاتحة جدًا من نفس اللون */
export const softBg = h => { const c = lch(h); return lchHex(.982, Math.min(c.C, .1) * .09, c.H); };

const RAMP = { 50: [.975, .09], 100: [.94, .22], 200: [.885, .42], 300: [.8, .6], 400: [.67, .85], 500: [.585, 1], 700: [.42, .95], 800: [.35, .8] };
/** كل ألوان الموقع من ثلاثة ألوان. darker = اللون الأساسي فاتح فغُمّق للأزرار */
export function palette({ main, side, bg }) {
  const m = lch(main), v = {};
  let L = Math.min(m.L, .56), btn = lchHex(L, m.C, m.H);
  while (1.05 / (lum(btn) + .05) < 4.8 && L > .2) { L -= .01; btn = lchHex(L, m.C, m.H); }
  const down = Math.min(0, L - .5), set = (n, c) => { v['rose-' + n] = c; v['t-' + n] = c; };
  for (const [n, [l, c]] of Object.entries(RAMP)) set(n, lchHex(l < .5 ? l + down : l, Math.min(m.C, .15) * c, m.H));
  set(600, btn);
  const b = lch(bg); v.ivory = b.L < .9 ? lchHex(.95, Math.min(b.C, .05), b.H) : bg; // الخلفية تبقى فاتحة حتى تُقرأ الكتابة
  v.dusty = side;
  v['grey-pink-light'] = v['t-line'] = lchHex(.915, Math.min(m.C, .12) * .17, m.H);
  v['grey-pink'] = v.muted = lchHex(.53, Math.min(m.C, .1) * .25, m.H);
  v.text = lchHex(.29, Math.min(m.C, .1) * .35, m.H);
  const sh = rgbOf(v['rose-800']).join(', ');
  v.hc = v.sc = 'initial'; // لون العناوين المختار للموقع لا يدخل صفحات دورة لها لونها
  v.shadow = `0 2px 10px rgba(${sh}, .07)`; v['shadow-lg'] = `0 12px 40px rgba(${sh}, .18)`;
  return { vars: v, darker: m.L - L > .03 };
}
// الشكل الأصلي للموقع (نفس قيم style.css): للدورات السابقة داخل موقع بشكل دورة أخرى
const BASE = {
  ivory: '#fffaf7', 'rose-50': '#fdf4f6', 'rose-100': '#f8e6ec', 'rose-200': '#efd0db', 'rose-300': 'initial', dusty: '#d7a9b8', 'rose-400': '#c4809a', 'rose-500': '#b0657f',
  'rose-600': '#9a4f69', 'rose-700': '#7f3d55', 'rose-800': '#642f43', 'grey-pink': '#8f7c84', 'grey-pink-light': '#ece2e6', text: '#3d2b33', muted: '#8f7c84', hc: 'initial', sc: 'initial',
  shadow: '0 2px 10px rgba(122, 61, 85, 0.07)', 'shadow-lg': '0 12px 40px rgba(100, 47, 67, 0.18)',
  ...Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 'line'].map(n => ['t-' + n, 'initial'])),
};
const css = v => Object.entries(v).map(([k, x]) => `--${k}:${x}`).join(';');
export const baseCss = () => css(BASE);
/** ألوان طابع الموقع كلها. l = { main, side, bg, head, sub, text } والفارغ تلقائي، وبدون main تبقى ألوان الموقع الأصلية */
export function siteVars(l) {
  const c = l.main && lch(l.main), v = c ? palette({ main: l.main, side: l.side || lchHex(.82, Math.min(c.C, .1) * .6, c.H), bg: l.bg || softBg(l.main) }).vars : { ...BASE, ...(l.bg && { ivory: palette({ main: l.bg, side: l.bg, bg: l.bg }).vars.ivory }) };
  return { ...v, ...(l.head && { hc: l.head }), ...(l.sub && { sc: l.sub }), ...(l.text && { text: l.text }) };
}
export const siteCss = l => css(siteVars(l));
/** العناوين العريضة (تحديث 120): مثل الخطوط، لكل الموقع ولو كانت ألوان دورة هي الظاهرة */
export const boldCss = l => css({ ...(l?.headBold === true && { hb: '.045em' }), ...(l?.subBold === true && { sb: '.045em' }) });
/** نفس اللون أغمق بدرجة */
export const darker = h => { const c = lch(h); return lchHex(Math.max(.12, c.L - .09), c.C, c.H); };

// ------------------------------------------------ الخطوط
const PLAIN = '"IBM Plex Sans Arabic", "Tajawal", "Segoe UI", Tahoma, sans-serif';
/** خطوط جاهزة مجانية من Google Fonts */
export const READY_FONTS = [['g:messiri', 'المسيري', 'El Messiri'], ['g:marhey', 'مرحي', 'Marhey']];
/** خطوط مجانية واضحة للفعاليات وعبارة الترحيب، زيادة على خطوط الموقع */
export const EXTRA_FONTS = [['x:tajawal', 'تجوال', 'Tajawal'], ['x:almarai', 'المراعي', 'Almarai'], ['x:cairo', 'القاهرة', 'Cairo'], ['x:baloo', 'بالو', 'Baloo Bhaijaan 2'], ['x:amiri', 'أميري', 'Amiri']];
const google = f => READY_FONTS.find(r => r[0] === f) || EXTRA_FONTS.find(r => r[0] === f);
const started = new Map();
const familyOf = f => google(f)?.[2] || 'daf-' + f;
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
/** وزن واحد لكل السماكات حتى لا يضيف المتصفح سماكة مصطنعة تشوّه الخط */
export async function addFont(id, buf) { const f = await new FontFace('daf-' + id, buf, { weight: '100 900', display: 'swap' }).load(); document.fonts.add(f); started.set(id, Promise.resolve(true)); }
/** الخط المرفوع يُنزَّل مرة واحدة ثم يبقى محفوظًا في متصفح الزائرة */
async function fetchFont(id) {
  const key = location.origin + '/daf-font/' + id;
  let store = null; try { store = await caches.open('daf-fonts'); const hit = await store.match(key); if (hit) return addFont(id, await hit.arrayBuffer()); } catch { /* متصفح بدون تخزين */ }
  const { data, error } = await sb.rpc('site_font', { p_id: id }); if (error || !data) throw error || new Error('الخط غير موجود');
  const buf = bytes(data); await addFont(id, buf);
  try { await store?.put(key, new Response(buf)); } catch { /* المساحة ممتلئة: يُنزَّل في المرة القادمة */ }
}
export function useFont(f) {
  if (!f || started.has(f)) return started.get(f) || Promise.resolve(true);
  const g = google(f);
  const p = g ? new Promise(ok => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.onload = l.onerror = ok; l.href = `https://fonts.googleapis.com/css2?family=${g[2].replaceAll(' ', '+')}:wght@${f[0] === 'x' ? '400;700' : '400;600;700'}&display=swap`; document.head.append(l); })
    : /^[0-9a-f-]{36}$/.test(f) ? fetchFont(f).catch(e => { console.warn('font', e); started.delete(f); }) : Promise.resolve();
  started.set(f, p); return p;
}

/** قيمة font-family لخط مختار، أو خط الموقع الأصلي */
export const fontStack = f => f ? `"${familyOf(f)}", ${PLAIN}` : PLAIN;
/** متغيرات خطوط الموقع: { brand_font, greet_font, head_font, sub_font, name_font, body_font, size }. بدون أي اختيار لا شيء، فيبقى الموقع كما هو */
export function fontsCss(f, always = false) {
  const used = [f?.head_font, f?.sub_font, f?.name_font, f?.body_font, f?.brand_font, f?.greet_font]; used.forEach(useFont);
  if (!always && !used.some(Boolean) && (f?.size || 100) === 100) return '';
  const [hf, sf, mf, body] = used.map(fontStack), bf = f?.brand_font ? fontStack(f.brand_font) : hf; // «دفء التلاوة»: بدون اختيار مثل العناوين الرئيسية (تحديث 116)
  return css({ font: body, bf, hf, sf, mf, nf: body, hs: (f.size || 100) / 100, ...(f.greet_font && { gf: fontStack(f.greet_font) }) });
}
/** ألوان شكل الدورة: t = { main, side, bg } */
export const themeCss = t => css(palette(t).vars);

// ------------------------------------------------ أشكال الدورات وتطبيقها
const KEY = 'daf_look', HEX = /^#[0-9a-f]{6}$/;
let themes = new Map(), fonts = null, site = null, own = '', page = null, pageSet = false;
const cssCache = new Map();
const cssOf = t => { if (!cssCache.has(t.course_id)) cssCache.set(t.course_id, themeCss(t)); return cssCache.get(t.course_id); };
function setLook(look) {
  const list = look?.themes;
  const ok = (Array.isArray(list) ? list : []).filter(t => t && [t.main, t.side, t.bg].every(c => HEX.test(c)));
  themes = new Map(ok.map(t => [t.course_id, t])); site = ok.find(t => t.scope === 'site') || null; cssCache.clear();
  fonts = look?.fonts || (site ? { ...site, sub_font: site.head_font, name_font: site.head_font, one_home: true } : null); // قبل ملف 081: خطوط شكل الموقع
  const l = Object.fromEntries(Object.entries(look?.fonts?.look || {}).filter(([, c]) => HEX.test(c || ''))); own = Object.keys(l).length ? siteCss(l) : '';
}
/** شكل الدورة كما يظهر الآن، أو '' إن كانت تتبع ما حولها */
const courseCss = id => { const t = id && themes.get(id); return t ? cssOf(t) : id && site ? own || baseCss() : ''; };
/** يوضع داخل وسم بطاقة الدورة: <details ... ${themeAttr(id)}> */
export const themeAttr = id => { const c = courseCss(id); return c ? ` data-th style="${c.replace(/"/g, '&quot;')}"` : ''; };

/** بعد رسم الهيكل أو تغيّر الشكل. القائمة الجانبية تبقى بشكل الموقع ولو كانت الصفحة بشكل دورة */
export function applyTheme() {
  document.documentElement.style.cssText = [site ? cssOf(site) : own, fontsCss(fonts), boldCss(fonts?.look)].filter(Boolean).join(';');
  document.documentElement.toggleAttribute('data-one-home', !!fonts?.one_home);
  const c = page === site?.course_id ? '' : courseCss(page);
  document.body.style.cssText = c;
  document.querySelectorAll('.sidebar, .topbar').forEach(e => { e.style.cssText = c ? (site ? cssOf(site) : own || baseCss()) : ''; e.toggleAttribute('data-th', !!c); });
}
/** الصفحة الحالية تخص هذه الدورة */
export function setPageCourse(id) { pageSet = true; if (page === (id || null)) return; page = id || null; applyTheme(); }
/** حول رسم كل صفحة: صفحة لا تخص دورة ترجع لشكل الموقع */
export function pageStart() { pageSet = false; }
export function pageEnd() { if (!pageSet && page) { page = null; applyTheme(); } }
export function leavePages() { page = null; applyTheme(); }
/** بطاقة دورة عليها data-look: فتحها يعطي الصفحة كلها ألوان الدورة، وإغلاقها يرجّعها (تحديث 081) */
document.addEventListener('toggle', e => {
  const d = e.target; if (!d.dataset?.look || !d.isConnected) return;
  const open = d.open && themes.has(d.dataset.look) ? [d] : [...document.querySelectorAll('details[data-look][open]')].filter(x => themes.has(x.dataset.look));
  setPageCourse(open.at(-1)?.dataset.look);
}, true);

export const siteThemeCourse = () => site?.course_id || null;
export const hasTheme = id => themes.has(id);
/** قبل تنفيذ ملف 061 أو بدون اتصال: يبقى آخر شكل محفوظ */
export async function loadThemes() {
  let { data, error } = await sb.rpc('site_look');
  if (error) { ({ data, error } = await sb.rpc('site_themes')); data = { themes: data }; } // قبل ملف 081
  if (error) return false;
  setLook(data); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* بدون تخزين */ }
  applyTheme(); return true;
}
// آخر شكل معروف يظهر فورًا حتى لا تومض الصفحة بالألوان الأصلية
try { setLook(JSON.parse(localStorage.getItem(KEY) || '{}')); if (site || fonts) applyTheme(); } catch { /* قيمة تالفة */ }
