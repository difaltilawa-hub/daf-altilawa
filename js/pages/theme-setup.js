// الإعدادات ← شكل الدورة: صورة تؤخذ منها الألوان، وخطوط مرفوعة، ومكان التطبيق (تحديث 061)
import { sb, run, getCourses, currentCourseOf, invalidate } from '../db.js';
import { esc, toast, toastError, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { shrinkImage } from '../imagepick.js';
import { READY_FONTS, addFont, useFont, themeCss, baseCss, palette, softBg, lchHex, rgb2lab, loadThemes } from '../theme.js';

const MAX_FONT = 3 * 1024 * 1024;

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

/** هل في الخط حروف عربية؟ يُرسم نص عربي بالخط وبدونه ويُقارن */
function hasArabic(id) {
  const draw = f => { const c = document.createElement('canvas'); c.width = 300; c.height = 70; const g = c.getContext('2d'); g.font = `40px ${f}`; g.fillText('أبجد هوز', 290, 45); return c.toDataURL(); };
  return draw(`"daf-${id}", monospace`) !== draw('monospace');
}
const toB64 = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(new Error('تعذّرت قراءة الملف')); r.readAsDataURL(file); });

// ------------------------------------------------ المعاينة (أسماء وأرقام للعرض فقط)
const stat = (l, v, c = '') => `<div class="stat ${c}"><div class="label">${l}</div><div class="value">${v}</div></div>`;
const brand = () => document.querySelector('.sidebar .brand')?.outerHTML || '';
const VIEWS = {
  home: ['الصفحة الرئيسية', (s, name) => `<div class="public-top">${brand()}<span class="btn">${icon('lock')} تسجيل الدخول</span></div><div class="content">
    <div class="card home-totals"><h2>✨ دفء التلاوة بالأرقام</h2><div class="stats">${stat('إجمالي الطالبات', 120, 'accent')}${stat('إجمالي الدورات', 10)}${stat('الأجزاء المنجزة', 45, 'ok')}</div></div>
    <div class="course-item pc-item">${s.image ? `<img class="pc-cover" src="${s.image}" alt="">` : ''}<div class="pc-name"><b>${esc(name)}</b> <span class="badge ok">جارية</span></div></div></div>`],
  work: ['صفحات العمل', (s, name) => `<div class="content"><div class="page-head" style="margin:0"><div><h1>مجموعة أ</h1><div class="sub">${esc(name)}</div></div><span class="btn secondary">التقرير اليومي</span></div>
    <div class="sg-weeks">الأسبوع ${[1, 2, 3, 4].map(i => `<span class="sg-chip ${i === 2 ? 'active' : ''}">${i}</span>`).join('')}<span class="sg-day active">اليوم الأول</span></div>
    <div class="sg-list">${[1, 2, 3].map(i => `<div class="sg-row"><div class="sg-head"><span><span class="sg-idx">${i}</span> <span class="sg-name">اسم الطالبة ${i}</span></span><i class="sg-caret"></i></div>${i === 1 ? '<div class="sg-opts"><span class="sg-k">التلاوة</span><span class="sg-btn sel">متقنة</span><span class="sg-btn">جيدة</span></div>' : ''}</div>`).join('')}</div></div>`],
  login: ['تسجيل الدخول', () => `<div class="auth-wrap"><div class="auth-card">${brand()}<div class="field"><label>البريد الإلكتروني</label><input disabled aria-label="مثال"></div><div class="field"><label>كلمة المرور</label><input disabled aria-label="مثال"></div><span class="btn" style="width:100%">${icon('lock')} تسجيل الدخول</span></div></div>`],
};

export async function themePane(el, query = {}) {
  invalidate('courses');
  const root = document.createElement('div'); el.innerHTML = ''; el.append(root);
  let courses, themes, fonts;
  const load = async () => { [themes, fonts] = await Promise.all([run(sb.from('course_themes').select('*')), run(sb.from('site_fonts').select('id, name').order('created_at'))]); };
  try { await load(); } catch { root.innerHTML = '<div class="alert warn">نفّذي ملف <b>061_course_themes.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.</div>'; return; }
  courses = await getCourses();
  if (!courses.length) { root.innerHTML = '<div class="alert">لا توجد دورات بعد. أنشئي الدورة أولًا.</div>'; return; }
  const nameOf = id => courses.find(c => c.id === id)?.name || '';
  let cid = (courses.find(c => c.id === query.course) || currentCourseOf(courses)).id, S, saved, dirty = false, view = 'home', before = false;
  const siteOther = () => themes.find(t => t.scope === 'site' && t.course_id !== cid);

  function start() {
    const t = saved = themes.find(x => x.course_id === cid) || null; dirty = false; before = false;
    S = t ? { image: t.image, ...t.colors, head_font: t.head_font, body_font: t.body_font, size: t.font_size, scope: t.scope, cover: false }
      : { image: null, main: null, head_font: null, body_font: null, size: 100, scope: courses.find(c => c.id === cid)?.status === 'finished' ? 'course' : 'site', cover: false };
    draw();
  }
  const change = () => { dirty = true; before = false; };

  function draw() {
    root.innerHTML = `<div class="card th-pick"><label for="th-course">🖌️ شكل أي دورة؟</label><select id="th-course">${[...courses].reverse().map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${themes.some(t => t.course_id === c.id) ? '✅ ' : ''}${esc(c.name)}</option>`).join('')}</select></div>
      <div class="th-grid"><div class="card th-ctl">
        <section><h3>1. صورة الثيم</h3><p>الموقع يأخذ الألوان منها.</p>${S.image ? `<img class="th-img" src="${S.image}" alt="صورة الثيم">` : ''}
          <label class="th-up">${S.image ? 'تغيير الصورة' : 'رفع صورة الثيم'}<input type="file" id="th-file" accept="image/*"></label>
          ${S.image ? `<label class="check" style="margin-top:.6rem"><input type="checkbox" id="th-cover" ${S.cover ? 'checked' : ''}> اجعليها أيضًا صورة الدورة في بطاقتها</label>` : ''}</section>
        ${S.main ? `<section><h3>2. الألوان</h3><p>اضغطي أي لون ليصير هو الأساسي، أو عدّليه بنفسك.</p><div class="th-sw">${(S.sw || []).map(c => `<button type="button" data-sw="${c}" style="background:${c}" aria-label="اللون ${c}"></button>`).join('')}</div>
          <div class="th-cols">${[['main', 'الأساسي'], ['side', 'المساند'], ['bg', 'الخلفية']].map(([k, l]) => `<div><label for="th-${k}">${l}</label><input type="color" id="th-${k}" data-col="${k}"></div>`).join('')}</div>
          <p id="th-dark" style="margin:.5rem 0 0">اللون فاتح، فغمّقناه قليلًا في الأزرار حتى تبقى الكتابة واضحة.</p></section>
        <section><h3>3. الخطوط</h3><p>ملف الخط: TTF أو OTF أو WOFF أو WOFF2، حتى 3 ميجابايت. الخط اللي ترفعينه يبقى في القائمة لكل الدورات.</p>
          ${[['head_font', 'خط العناوين والأسماء'], ['body_font', 'خط باقي النصوص']].map(([k, l]) => `<div class="th-font"><label for="th-${k}">${l}</label><div><select id="th-${k}" data-font="${k}"><option value="">خط الموقع الحالي</option>
            ${fonts.length ? `<optgroup label="خطوطك">${fonts.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</optgroup>` : ''}<optgroup label="خطوط جاهزة">${READY_FONTS.map(f => `<option value="${f[0]}">${f[1]}</option>`).join('')}</optgroup></select>
            <button type="button" class="btn sm danger" data-fdel="${k}" title="حذف الخط من الموقع" ${fonts.some(f => f.id === S[k]) ? '' : 'hidden'}>${icon('trash')}</button></div>
            <label class="th-up">رفع خط<input type="file" data-fup="${k}"></label><div class="th-err" data-ferr="${k}" role="alert" hidden></div></div>`).join('')}
          <label for="th-size">حجم العناوين <span id="th-sizev"></span></label><input type="range" id="th-size" min="85" max="150" step="5"></section>
        <section><h3>4. أين يظهر هذا الشكل؟</h3>
          <label class="cs-opt"><input type="radio" name="th-scope" value="site"> <span><b>الموقع كامل</b><small>صفحة الدخول والصفحة الرئيسية، وصفحات الطالبات والمعلمات والمشرفات والإدارة. الدورات السابقة تبقى بشكلها هي.</small></span></label>
          <label class="cs-opt"><input type="radio" name="th-scope" value="course"> <span><b>هذه الدورة وصفحاتها فقط</b><small>صفحة الدورة، وصفحات المشرفات والمعلمات والإدارة في هذه الدورة، وبطاقتها عند الطالبات. صفحة الدخول وباقي الموقع ما تتغير.</small></span></label>
          <div class="alert" id="th-other" style="margin:0"></div></section>
        <div class="th-save"><button type="button" class="btn" id="th-save">حفظ وتطبيق</button>${saved ? '<button type="button" class="btn ghost" id="th-del">إزالة شكل الدورة</button>' : ''}</div>` : ''}
      </div><div>${S.main ? `<div class="th-seg">${Object.entries(VIEWS).map(([k, v]) => `<button type="button" data-view="${k}">${v[0]}</button>`).join('')}<span class="th-ba"><button type="button" data-ba="1">قبل</button><button type="button" data-ba="">بعد</button></span></div>
        <div class="th-pv" id="th-pv" data-th></div><p class="muted" style="font-size:.84rem">معاينة بأسماء وأرقام للعرض فقط. ألوان التنبيه ثابتة (مثل الأحمر للغياب)، والجداول والأرقام تبقى بالخط الحالي لتبقى واضحة.</p>` : '<div class="card muted" style="text-align:center">ارفعي صورة الثيم وتظهر لك هنا معاينة الموقع بألوانها.</div>'}</div></div>`;
    if (S.main) { root.querySelector(`[name=th-scope][value=${S.scope}]`).checked = true; root.querySelector('#th-size').value = S.size; for (const k of ['head_font', 'body_font']) root.querySelector(`[data-font=${k}]`).value = S[k] || ''; preview(); }
  }
  function preview() {
    const pv = root.querySelector('#th-pv'), o = siteOther(), other = root.querySelector('#th-other');
    pv.innerHTML = VIEWS[view][1](S, nameOf(cid)); pv.style.cssText = before ? baseCss() : themeCss(S);
    pv.querySelectorAll('input').forEach(i => { i.style.background = '#fff'; });
    root.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
    root.querySelectorAll('[data-ba]').forEach(b => b.setAttribute('aria-pressed', !!b.dataset.ba === before));
    root.querySelectorAll('[data-sw]').forEach(b => b.setAttribute('aria-pressed', b.dataset.sw === S.main));
    root.querySelectorAll('[data-col]').forEach(i => { i.value = S[i.dataset.col]; });
    root.querySelector('#th-dark').hidden = !palette(S).darker; root.querySelector('#th-sizev').textContent = S.size + '%';
    other.hidden = !(o && S.scope === 'site'); if (o) other.textContent = `الموقع الآن بشكل «${nameOf(o.course_id)}». بعد الحفظ يصير بشكل «${nameOf(cid)}»، والسابقة يبقى شكلها داخل صفحاتها.`;
  }
  const fontErr = (k, t) => { const e = root.querySelector(`[data-ferr=${k}]`); if (e) { e.textContent = t || ''; e.hidden = !t; } };

  async function uploadFont(k, file, box) {
    fontErr(k); box.classList.add('busy');
    try {
      if (file.size > MAX_FONT) throw new Error('حجم الخط أكبر من 3 ميجابايت. جربي نسخة WOFF2 من نفس الخط.');
      const test = 'x' + Date.now();
      try { await addFont(test, await file.arrayBuffer()); } catch { throw new Error('ما قدرت أقرأ هذا الملف. الخط لازم يكون TTF أو OTF أو WOFF2 (وليس ملف مضغوط ZIP).'); }
      const arabic = hasArabic(test), name = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 120) || 'خط';
      const f = await run(sb.from('site_fonts').insert({ name, data: await toB64(file) }).select('id, name').single());
      await addFont(f.id, await file.arrayBuffer());
      fonts.push(f); S[k] = f.id; change(); draw();
      if (!arabic) fontErr(k, 'هذا الخط ما فيه حروف عربية، فالكتابة العربية تبقى بخط الموقع.');
      toast(`تم رفع الخط «${name}». اضغطي «حفظ وتطبيق» ليظهر في الموقع.`);
    } catch (e) { fontErr(k, e.message); }
    box.classList.remove('busy');
  }

  root.addEventListener('change', async e => {
    const t = e.target;
    try {
      if (t.id === 'th-course') {
        if (dirty && !(await confirmDialog('عندك تعديلات ما حفظتيها. تنتقلين لدورة ثانية بدون حفظ؟', { confirmText: 'انتقال بدون حفظ' }))) { t.value = cid; return; }
        cid = t.value; history.replaceState(null, '', '#/settings?tab=theme&course=' + cid); start();
      } else if (t.id === 'th-file') {
        const f = t.files[0]; if (!f) return;
        const image = await shrinkImage(f, 900, .82), c = await imageColors(image);
        Object.assign(S, { image }, c); change(); draw();
      } else if (t.dataset.fup) { const f = t.files[0], box = t.parentNode; t.value = ''; if (f) await uploadFont(t.dataset.fup, f, box); }
      else if (t.dataset.font) { S[t.dataset.font] = t.value || null; await useFont(S[t.dataset.font]); change(); draw(); }
      else if (t.name === 'th-scope') { S.scope = t.value; change(); preview(); }
      else if (t.id === 'th-cover') { S.cover = t.checked; dirty = true; }
    } catch (err) { toastError(err); }
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'th-size') { S.size = +t.value; change(); preview(); }
    if (t.dataset.col) { S[t.dataset.col] = t.value.toLowerCase(); if (t.dataset.col === 'main') S.bg = softBg(S.main); change(); preview(); }
  });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sw) { S.main = b.dataset.sw; S.bg = softBg(S.main); change(); return preview(); }
    if (b.dataset.view) { view = b.dataset.view; return preview(); }
    if ('ba' in b.dataset) { before = !!b.dataset.ba; return preview(); }
    try {
      if (b.dataset.fdel) {
        const f = fonts.find(x => x.id === S[b.dataset.fdel]); if (!f) return;
        const used = themes.filter(t => t.head_font === f.id || t.body_font === f.id).map(t => nameOf(t.course_id));
        if (!(await confirmDialog(`حذف الخط «${f.name}» من الموقع؟${used.length ? ` مستخدم في: ${used.join('، ')}، وترجع لخط الموقع الحالي.` : ''}`, { danger: true, confirmText: 'حذف' }))) return;
        await run(sb.from('site_fonts').delete().eq('id', f.id)); for (const k of ['head_font', 'body_font']) if (S[k] === f.id) S[k] = null;
        await load(); await loadThemes(); toast('تم حذف الخط'); draw();
      } else if (b.id === 'th-save') {
        b.disabled = true;
        const { main, side, bg, sw = [] } = S;
        await run(sb.from('course_themes').upsert({ course_id: cid, scope: S.scope, image: S.image, colors: { main, side, bg, sw }, head_font: S.head_font, body_font: S.body_font, font_size: S.size }, { onConflict: 'course_id' }));
        if (S.cover) await run(sb.from('course_images').upsert({ course_id: cid, image: S.image, updated_at: new Date().toISOString() }));
        await load(); await loadThemes(); start(); toast(S.scope === 'site' ? 'تم الحفظ، والموقع الآن بهذا الشكل' : 'تم الحفظ، وصفحات الدورة الآن بهذا الشكل');
      } else if (b.id === 'th-del') {
        if (!(await confirmDialog(`إزالة شكل «${nameOf(cid)}»؟ ترجع لألوان الموقع الأصلية وخطه.`, { danger: true, confirmText: 'إزالة' }))) return;
        await run(sb.from('course_themes').delete().eq('course_id', cid)); await load(); await loadThemes(); start(); toast('رجع الشكل الأصلي');
      }
    } catch (err) { b.disabled = false; toastError(err); }
  });
  start();
}
