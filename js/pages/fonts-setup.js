// الإعدادات ← خطوط الموقع: تضيف الإدارة الخط وتحدد لأي كتابة هو، ويُطبَّق على كل الموقع (تحديث 081)
import { sb, run } from '../db.js';
import { esc, toast, toastError, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { READY_FONTS, addFont, useFont, fontStack, fontsCss, loadThemes } from '../theme.js';

const MAX_FONT = 3 * 1024 * 1024;
const BRAND = ['brand_font', 'كلمة «دفء التلاوة»', 'اسم الموقع أعلى الصفحة وفي القائمة'];
export const USES = [['head_font', 'العناوين الرئيسية', 'عنوان كل صفحة'], ['sub_font', 'العناوين الفرعية', 'عناوين الأقسام والبطاقات والأزرار'],
  ['name_font', 'الأسماء', 'الطالبات والمعلمات، وأسماء الدورات على بطاقاتها'], ['body_font', 'باقي النصوص', 'الكتابة العادية والجداول والأرقام']];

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
  home: ['الصفحة الرئيسية', (s, name) => `<div class="one-font"><div class="public-top">${brand()}<span class="btn">${icon('lock')} تسجيل الدخول</span></div><div class="content">
    <div class="card home-totals"><h2>✨ دفء التلاوة بالأرقام</h2><div class="stats">${stat('إجمالي الطالبات', 120, 'accent')}${stat('إجمالي الدورات', 10)}${stat('الأجزاء المنجزة', 45, 'ok')}</div></div>
    <div class="course-item pc-item">${s.image ? `<img class="pc-cover" src="${s.image}" alt="">` : ''}<div class="pc-name"><b>${esc(name)}</b> <span class="badge ok">جارية</span></div></div></div></div>`],
  work: ['صفحات العمل', (s, name) => `<div class="content"><div class="page-head" style="margin:0"><div><h1>مجموعة أ</h1><div class="sub">${esc(name)}</div></div><span class="btn secondary">التقرير اليومي</span></div>
    <div class="sg-weeks">الأسبوع ${[1, 2, 3, 4].map(i => `<span class="sg-chip ${i === 2 ? 'active' : ''}">${i}</span>`).join('')}<span class="sg-day active">اليوم الأول</span></div><h3>قائمة الطالبات</h3>
    <div class="sg-list">${[1, 2, 3].map(i => `<div class="sg-row"><div class="sg-head"><span><span class="sg-idx">${i}</span> <span class="sg-name">اسم الطالبة ${i}</span></span><i class="sg-caret"></i></div>${i === 1 ? '<div class="sg-opts"><span class="sg-k">التلاوة</span><span class="sg-btn sel">متقنة</span><span class="sg-btn">جيدة</span></div>' : ''}</div>`).join('')}</div></div>`],
};

export async function fontsPane(el) {
  const root = document.createElement('div'); el.innerHTML = ''; el.append(root);
  let uses = USES, fonts, S, dirty = false, view = 'home', fresh = null, error = '';
  const load = async () => {
    const [type, list] = await Promise.all([run(sb.from('site_type').select('*').single()), run(sb.from('site_fonts').select('id, name').order('created_at'))]);
    fonts = list; if ('brand_font' in type) uses = [BRAND, ...USES]; return type; // العمود من ملف 116
  };
  try { S = await load(); } catch { root.innerHTML = '<div class="alert warn">نفّذي ملف <b>081_site_fonts.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.</div>'; return; }

  // اسم الموقع بدون اختيار يتبع العناوين الرئيسية، فالخط الأصلي له قيمة صريحة
  const valOf = (k, id) => k === 'brand_font' && !id ? 'plain' : id;
  const card = (id, name, note, own) => `<div class="ft-card ${fresh && fresh === id ? 'new' : ''}" data-font="${id || ''}"><div class="ft-top"><b>${esc(name)}</b><small class="muted">${note}</small>
      ${own ? `<button type="button" class="btn sm danger" data-del title="حذف الخط من الموقع" aria-label="حذف الخط ${esc(name)}">${icon('trash')}</button>` : ''}</div>
    <div class="ft-sample" style="font-family:${esc(fontStack(id))}">دفء التلاوة، أسماء الطالبات 123</div>
    <div class="ft-uses"><span>هذا الخط لـ:</span>${uses.map(([k, l]) => { const on = S[k] === valOf(k, id); return `<button type="button" data-use="${k}" aria-pressed="${on}">${on ? '✓ ' : ''}${l}</button>`; }).join('')}</div></div>`;

  function draw() {
    fonts.forEach(f => useFont(f.id)); READY_FONTS.forEach(f => useFont(f[0]));
    root.innerHTML = `<div class="card"><h2>🔤 خطوط الموقع</h2><p class="muted">أضيفي الخط، ثم اضغطي تحته لأي كتابة هو. يتغير في الموقع كله، وألوان الدورات تبقى كما هي.</p>
        <label class="th-up">➕ إضافة خط<input type="file" id="ft-file"></label><p class="muted" style="font-size:.84rem;margin:.4rem 0 0">ملف TTF أو OTF أو WOFF أو WOFF2، حتى 3 ميجابايت.</p>
        <div class="th-err" id="ft-err" role="alert" ${error ? '' : 'hidden'}>${esc(error)}</div></div>
      <div class="ft-grid"><div>
        ${[...fonts].reverse().map(f => card(f.id, f.name, 'خط أضفتيه', true)).join('')}
        ${card(null, 'خط الموقع الأصلي', '')}${READY_FONTS.map(f => card(f[0], f[1], 'خط جاهز')).join('')}</div>
      <div class="ft-side"><div class="card"><dl class="ft-sum">${uses.map(([k, l, hint]) => { const same = k === 'brand_font' && !S[k]; return `<dt>${l}<small>${hint}</small></dt><dd style="font-family:${esc(fontStack(same ? S.head_font : S[k]))}">${same ? 'مثل العناوين الرئيسية' : esc(nameOf(S[k]))}</dd>`; }).join('')}</dl>${uses === USES ? '<div class="alert warn">خط كلمة «دفء التلاوة» يحتاج تنفيذ ملف <b>117_side_buttons.sql</b> في Supabase.</div>' : ''}
          <label for="ft-size">حجم العناوين <span id="ft-sizev">${S.size}%</span></label><input type="range" id="ft-size" min="85" max="150" step="5" value="${S.size}">
          <label class="check" style="margin-top:.8rem"><input type="checkbox" id="ft-home" ${S.one_home ? 'checked' : ''}> الصفحة الرئيسية كلها بخط واحد، هو خط العناوين الرئيسية</label>
          <div class="th-save"><button type="button" class="btn" id="ft-save" ${dirty ? '' : 'disabled'}>حفظ وتطبيق على الموقع</button></div>${dirty ? '<p class="muted" style="margin:.5rem 0 0">عندك تغيير ما انحفظ. الموقع ما يتغير إلا بعد الحفظ.</p>' : ''}</div>
        <div class="th-seg">${['home', 'work'].map(k => `<button type="button" data-view="${k}" aria-pressed="${k === view}">${VIEWS[k][0]}</button>`).join('')}</div>
        <div class="th-pv" id="ft-pv"></div><p class="muted" style="font-size:.84rem">معاينة بأسماء وأرقام للعرض فقط.</p></div></div>`;
    preview();
  }
  const nameOf = id => !id ? 'خط الموقع الأصلي' : fonts.find(f => f.id === id)?.name || READY_FONTS.find(f => f[0] === id)?.[1] || 'خط الموقع الأصلي';
  function preview() {
    const pv = root.querySelector('#ft-pv'); pv.innerHTML = VIEWS[view][1]({}, 'الدورة الجديدة');
    pv.style.cssText = fontsCss(S, true); pv.toggleAttribute('data-one-home', S.one_home);
    if (!S.one_home) pv.querySelectorAll('.one-font').forEach(e => e.classList.remove('one-font'));
  }
  const change = () => { dirty = true; draw(); };

  async function upload(file, box) {
    error = ''; box.classList.add('busy');
    try {
      if (file.size > MAX_FONT) throw new Error('حجم الخط أكبر من 3 ميجابايت. جربي نسخة WOFF2 من نفس الخط.');
      const test = 'x' + Date.now();
      try { await addFont(test, await file.arrayBuffer()); } catch { throw new Error('ما قدرت أقرأ هذا الملف. الخط لازم يكون TTF أو OTF أو WOFF2 (وليس ملف مضغوط ZIP).'); }
      const name = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 120) || 'خط';
      const f = await run(sb.from('site_fonts').insert({ name, data: await toB64(file) }).select('id, name').single());
      await addFont(f.id, await file.arrayBuffer());
      fonts.push(f); fresh = f.id;
      if (!hasArabic(test)) error = 'هذا الخط ما فيه حروف عربية، فالكتابة العربية تبقى بخط الموقع.';
      toast(`تمت إضافة الخط «${name}». اختاري الآن هو لأي كتابة.`);
    } catch (e) { error = e.message; }
    draw();
  }

  root.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'ft-file' && t.files[0]) await upload(t.files[0], t.parentNode);
    else if (t.id === 'ft-home') { S.one_home = t.checked; change(); }
    else if (t.id === 'ft-size') { S.size = +t.value; change(); }
  });
  root.addEventListener('input', e => { if (e.target.id === 'ft-size') { S.size = +e.target.value; root.querySelector('#ft-sizev').textContent = S.size + '%'; preview(); } });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.closest('[data-font]')?.dataset.font || null;
    if (b.dataset.view) { view = b.dataset.view; return draw(); }
    // الضغط مرة ثانية على نفس الاختيار يلغيه
    if (b.dataset.use) { const k = b.dataset.use, v = valOf(k, id); S[k] = S[k] === v ? null : v; return change(); }
    try {
      if ('del' in b.dataset) {
        const used = uses.filter(([k]) => S[k] === id).map(u => u[1]); if (S.greet_font === id) used.push('عبارة الترحيب');
        if (!(await confirmDialog(`حذف الخط «${nameOf(id)}» من الموقع؟${used.length ? ` مستخدم في: ${used.join('، ')}، وترجع لخط الموقع الأصلي.` : ''}`, { danger: true, confirmText: 'حذف' }))) return;
        await run(sb.from('site_fonts').delete().eq('id', id)); for (const [k] of uses) if (S[k] === id) S[k] = null;
        fonts = fonts.filter(f => f.id !== id); await loadThemes(); toast('تم حذف الخط'); draw();
      } else if (b.id === 'ft-save') {
        b.disabled = true;
        await run(sb.from('site_type').update({ ...Object.fromEntries(uses.map(([k]) => [k, S[k]])), size: S.size, one_home: S.one_home }).eq('id', true).select().single());
        await loadThemes(); dirty = false; fresh = null; draw(); toast('تم الحفظ، والموقع الآن بهذه الخطوط');
      }
    } catch (err) { b.disabled = false; toastError(err); }
  });
  draw();
}
