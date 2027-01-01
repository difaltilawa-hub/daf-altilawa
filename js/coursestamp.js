// طابع الدورة: لون خاص لكل دورة، يُختار داخل نافذة «تعديل الدورة» (تحديث 081، بدل صفحة «شكل الدورة» من تحديث 061)
import { sb, run } from './db.js';
import { esc, toastError } from './ui.js';
import { shrinkImage } from './imagepick.js';
import { themeCss, softBg, lchHex, rgb2lab, loadThemes } from './theme.js';

/** ألوان جاهزة: الاسم، الأساسي، المساند */
export const PRESETS = [['بحري', '#2b6489', '#9cc5d8'], ['سماوي', '#2f87a8', '#bfe0ec'], ['أخضر', '#4f7a52', '#c9d8a8'], ['بنفسجي', '#75609b', '#d9c6ec'], ['ذهبي', '#94702a', '#ecd9a8'], ['وردي', '#9a4f69', '#d7a9b8']];

// ------------------------------------------------ أبرز ألوان الصورة
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('تعذّر فتح الصورة')); i.src = src; });
const weight = c => Math.sqrt(c.n) * (Math.min(c.C, .16) + .01) * (1 - Math.abs(c.L - .5) * .9);
export async function imageColors(src) {
  const n = 72, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); g.drawImage(await loadImg(src), 0, 0, n, n);
  const d = g.getImageData(0, 0, n, n).data, px = [];
  for (let i = 0; i < d.length; i += 4) px.push(rgb2lab([d[i], d[i + 1], d[i + 2]]));
  const dist = (a, b) => (a[0] - b[0]) ** 2 * .6 + (a[1] - b[1]) ** 2 * 2.5 + (a[2] - b[2]) ** 2 * 2.5;
  // تجميع الألوان المتقاربة: البداية من أبعد الألوان عن بعضها حتى لا يضيع لون صغير مميز
  const mid = [px[0]];
  while (mid.length < 7) { let far = 0, pick = null; for (const p of px) { const q = Math.min(...mid.map(k => dist(p, k))); if (q > far) { far = q; pick = p; } } if (far < .0006) break; mid.push(pick); }
  let share = [];
  for (let t = 0; t < 10; t++) {
    const sum = mid.map(() => [0, 0, 0, 0]);
    for (const p of px) { let j = 0, best = Infinity; mid.forEach((k, i) => { const q = dist(p, k); if (q < best) { best = q; j = i; } }); const s = sum[j]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; }
    sum.forEach((s, i) => { if (s[3]) mid[i] = s.slice(0, 3).map(v => v / s[3]); }); share = sum.map(s => s[3] / px.length);
  }
  const all = mid.map((k, i) => ({ L: k[0], C: Math.hypot(k[1], k[2]), H: Math.atan2(k[2], k[1]), n: share[i] })).filter(c => c.n > .004).sort((a, b) => b.n - a.n);
  const vivid = all.filter(c => c.L > .22 && c.L < .93 && c.C > .025);
  const main = [...(vivid.length ? vivid : all)].sort((a, b) => weight(b) - weight(a))[0];
  const turn = c => { const q = Math.abs(c.H - main.H); return Math.min(q, 2 * Math.PI - q); }, away = c => (turn(c) + 1) * Math.sqrt(c.n) * (c.C + .02);
  const side = vivid.filter(c => c !== main).sort((a, b) => away(b) - away(a))[0], hx = c => lchHex(c.L, c.C, c.H), m = hx(main);
  return { sw: all.map(hx), main: m, side: side ? hx(side) : lchHex(.78, Math.min(main.C, .1) * .7, main.H), bg: softBg(m) };
}

// ------------------------------------------------ الخانة داخل نافذة الدورة
export const stampHtml = '<details class="tb" id="tb"><summary>🎨 طابع الدورة <small class="muted" id="tb-now"></small></summary><div id="tb-body"><div class="loader"></div></div></details>';

/** course = الدورة أو null لدورة جديدة، courseImage() = صورة الدورة المعروضة الآن. ترجع دالة الحفظ save(courseId) */
export async function bindStamp(form, course, courseImage) {
  const box = form.querySelector('#tb'), body = box.querySelector('#tb-body'), now = box.querySelector('#tb-now');
  let S = { main: null, image: null, site: false }, saved = null, other = null, changed = false;
  try {
    const all = await run(sb.from('course_themes').select('course_id, scope, image, colors, courses(name)'));
    saved = all.find(t => t.course_id === course?.id) || null; other = all.find(t => t.scope === 'site' && t !== saved)?.courses?.name || null;
    if (saved) S = { ...saved.colors, image: saved.image, site: saved.scope === 'site' };
  } catch { body.innerHTML = '<div class="alert warn">نفّذي ملف <b>061_course_themes.sql</b> في Supabase أولًا.</div>'; return async () => {}; }

  function draw() {
    const hasImg = !!courseImage();
    now.textContent = !S.main ? 'بدون طابع، بلون الموقع' : S.site ? 'لها لون خاص، ومطبّق على الموقع كله' : 'لها لون خاص';
    body.innerHTML = `<p class="muted">اللي يضغط على هذه الدورة تطلع له الصفحة بلونها.</p>
      <div class="tb-colors"><button type="button" data-none aria-pressed="${!S.main}">بدون طابع</button>${PRESETS.map(([l, m, s]) => `<button type="button" data-preset="${m}" data-side="${s}" aria-pressed="${S.main === m}"><i style="background:${m}"></i>${l}</button>`).join('')}</div>
      <div class="tb-img">${hasImg ? '<button type="button" class="btn sm secondary" id="tb-own">خذي الألوان من صورة الدورة</button>' : ''}<label class="btn sm secondary tb-up">${hasImg ? 'من صورة ثانية' : 'خذي الألوان من صورة'}<input type="file" id="tb-file" accept="image/*"></label></div>
      ${S.main ? `${S.sw?.length ? `<p class="muted">ألوان الصورة، اضغطي اللي يعجبك:</p><div class="tb-sw">${S.sw.map(c => `<button type="button" data-sw="${c}" style="background:${c}" aria-label="اللون ${c}" aria-pressed="${S.main === c}"></button>`).join('')}</div>` : ''}
        <div class="tb-cols">${[['main', 'الأساسي'], ['side', 'المساند'], ['bg', 'الخلفية']].map(([k, l]) => `<div><label for="tb-${k}">${l}</label><input type="color" id="tb-${k}" data-col="${k}" value="${S[k]}"></div>`).join('')}</div>
        <div class="tb-pv" data-th><b>${esc(form.elements.name?.value || 'اسم الدورة')}</b><div class="stat accent"><div class="label">المشاركات</div><div class="value">20</div></div><span class="btn sm">زر</span></div>
        <label class="check tb-site"><input type="checkbox" id="tb-site" ${S.site ? 'checked' : ''}> <span><b>طبّقيه على الموقع كله</b><small>صفحة الدخول والصفحة الرئيسية وكل الصفحات.${other ? ` الموقع الآن بلون «${esc(other)}»، وترجع هي بلونها داخل صفحاتها.` : ''} بدون علامة يبقى الموقع بطابعه من الإعدادات ← «شكل الموقع».</small></span></label>` : ''}`;
    paint();
  }
  const paint = () => { const pv = body.querySelector('.tb-pv'); if (pv) pv.style.cssText = themeCss(S); };
  const set = o => { Object.assign(S, o); changed = true; draw(); };
  const fromImage = async src => { const image = await shrinkImage(src, 900, .82); set({ image, ...await imageColors(image) }); };

  body.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('none' in b.dataset) set({ main: null, sw: [], image: null, site: false });
    else if (b.dataset.preset) set({ main: b.dataset.preset, side: b.dataset.side, bg: softBg(b.dataset.preset), sw: [], image: null });
    else if (b.dataset.sw) set({ main: b.dataset.sw, bg: softBg(b.dataset.sw) });
    else if (b.id === 'tb-own') try { set(await imageColors(courseImage())); } catch (err) { toastError(err); }
  });
  body.addEventListener('change', async e => {
    if (e.target.id === 'tb-site') set({ site: e.target.checked });
    else if (e.target.dataset.col) draw();
    else if (e.target.id === 'tb-file' && e.target.files[0]) try { await fromImage(e.target.files[0]); } catch (err) { toastError(err); }
  });
  // أثناء تحريك منتقي اللون لا نعيد الرسم حتى لا يُغلق
  body.addEventListener('input', e => { const k = e.target.dataset.col; if (!k) return; S[k] = e.target.value.toLowerCase(); if (k === 'main') S.bg = softBg(S.main); changed = true; paint(); });
  box.addEventListener('toggle', () => { if (box.open) draw(); }); // صورة الدورة قد تكون تغيّرت
  draw();

  return async id => {
    if (!changed || !id) return;
    const { main, side, bg, sw = [] } = S;
    if (main) await run(sb.from('course_themes').upsert({ course_id: id, scope: S.site ? 'site' : 'course', image: S.image, colors: { main, side, bg, sw } }, { onConflict: 'course_id' }));
    else if (saved) await run(sb.from('course_themes').delete().eq('course_id', id));
    await loadThemes();
  };
}
