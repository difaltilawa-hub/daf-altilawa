// الإعدادات ← شكل الموقع ← طابع الموقع (تحديث 119): ألوان الموقع نفسه، وتظهر ما دام لا توجد دورة مطبّقة على الموقع كله
import { sb, run } from '../db.js';
import { esc, toast, toastError, confirmDialog } from '../ui.js';
import { siteVars, siteCss, boldCss, softBg, darker, lum, loadThemes } from '../theme.js';
import { PRESETS } from '../coursestamp.js';

const HEX = /^#[0-9a-f]{6}$/, MAIN = '#9a4f69';
// [المفتاح، الاسم، الشرح، المتغير الذي يعطي اللون التلقائي، كتابة؟]
const ROWS = [['main', 'لون الموقع', 'الأزرار والمربعات والحدود', 'rose-600'], ['bg', 'الخلفية', 'لون فاتح خلف الصفحات', 'ivory'],
  ['head', 'العناوين الرئيسية', 'عنوان الصفحة وعبارة الترحيب', 'rose-800', true], ['sub', 'العناوين الفرعية', 'عناوين الأقسام والبطاقات', 'rose-800', true], ['text', 'باقي النصوص', 'الكتابة العادية', 'text', true]];
const BOLD = { head: 'headBold', sub: 'subBold' }; // تحديث 120
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
const PREVIEW = `<div class="content one-font"><h1>أهلا بك</h1><div class="muted" style="margin:-.3rem 0 .9rem">المنصب تحت الاسم</div>
  <div class="card"><h2>عنوان فرعي</h2><p style="margin:.2rem 0 .8rem">هذا شكل باقي النصوص في الموقع.</p><div class="stats"><div class="stat accent"><div class="label">الطالبات</div><div class="value">120</div></div><div class="stat"><div class="label">الدورات</div><div class="value">10</div></div></div>
  <div style="display:flex;gap:.5rem;margin-top:.9rem"><span class="btn">زر</span><span class="btn secondary">زر آخر</span></div></div></div>`;

export async function lookPane(el) {
  const root = document.createElement('div'); el.innerHTML = ''; el.append(root);
  let S, course, dirty = false;
  const load = async () => {
    const [type, on] = await Promise.all([run(sb.from('site_type').select('*').single()), run(sb.from('course_themes').select('course_id, courses(name)').eq('scope', 'site'))]);
    if (!('look' in type)) throw new Error('119'); S = { ...(type.look || {}) }; course = on[0] || null;
  };
  try { await load(); } catch { root.innerHTML = '<div class="alert warn">نفّذي ملف <b>119_site_look.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.</div>'; return; }

  const auto = k => k === 'main' ? MAIN : siteVars({ ...S, [k]: null })[ROWS.find(r => r[0] === k)[3]];
  const now = k => S[k] || auto(k);
  const worst = k => Math.min(contrast(now(k), siteVars(S).ivory), contrast(now(k), '#ffffff'));
  const note = ([k, , , , text]) => { if (!text || !S[k]) return ''; const c = worst(k); return c < 3 ? '<p class="lk-warn err">هذا اللون فاتح جدًا والكتابة ما تنقرأ. اختاري أغمق منه.</p>' : c < 4.5 ? '<p class="lk-warn">هذا اللون فاتح شوي، وقد تصعب قراءته.</p>' : ''; };
  const preset = () => !S.main ? '' : PRESETS.find(p => p[1] === S.main)?.[1];

  function draw() {
    root.innerHTML = `${course ? `<div class="alert warn" id="lk-on"><b>الموقع الآن بلون «${esc(course.courses?.name || 'الدورة')}»</b>، لأنها مطبّقة على الموقع كله من «تعديل الدورة». طابع الموقع يظهر إذا أوقفتيها، وتبقى هي بلونها داخل صفحاتها.<div style="margin-top:.6rem"><button type="button" class="btn sm" id="lk-off">إيقاف لون الدورة عن الموقع</button></div></div>` : ''}
      <div class="ft-grid" style="margin-top:0"><div class="card"><h2>🎨 طابع الموقع</h2><p class="muted">ألوان الموقع نفسه. كل دورة لها طابع تبقى بلونها داخل صفحاتها.</p>
        <div class="tb-colors"><button type="button" data-preset="" aria-pressed="${preset() === ''}"><i style="background:${MAIN}"></i>الأصلي</button>${PRESETS.map(([l, m, s]) => `<button type="button" data-preset="${m}" data-side="${s}" aria-pressed="${preset() === m}"><i style="background:${m}"></i>${l}</button>`).join('')}</div>
        <div style="margin-top:1rem">${ROWS.map(r => `<div class="lk-row" data-k="${r[0]}"><span><b>${r[1]}</b><small class="muted">${S[r[0]] ? r[2] : `${r[2]} · تلقائي`}</small></span>${S[r[0]] ? '<button type="button" class="btn sm ghost" data-auto>تلقائي</button>' : ''}${BOLD[r[0]] ? `<button type="button" class="btn sm secondary" data-bold="${BOLD[r[0]]}" aria-pressed="${!!S[BOLD[r[0]]]}">عريض</button>` : ''}${r[4] ? '<button type="button" class="btn sm secondary" data-dark>أغمق</button>' : ''}<input type="color" value="${now(r[0])}" aria-label="${r[1]}"></div><div data-note="${r[0]}">${note(r)}</div>`).join('')}</div></div>
      <div class="ft-side"><div class="th-pv lk-pv" id="lk-pv" data-th>${PREVIEW}</div><div class="th-save"><button type="button" class="btn" id="lk-save" ${dirty ? '' : 'disabled'}>حفظ طابع الموقع</button></div><p class="muted" id="lk-dirty" style="margin:.5rem 0 0" ${dirty ? '' : 'hidden'}>عندك تغيير ما انحفظ. الموقع ما يتغير إلا بعد الحفظ.</p></div></div>`;
    paint();
  }
  const paint = () => { root.querySelector('#lk-pv').style.cssText = [siteCss(S), boldCss(S)].filter(Boolean).join(';') + (S.headBold ? '' : ';--hb:0') + (S.subBold ? '' : ';--sb:0'); };
  const touch = () => { dirty = true; root.querySelector('#lk-save').disabled = false; root.querySelector('#lk-dirty').hidden = false; };
  const set = o => { Object.assign(S, o); dirty = true; draw(); };

  root.addEventListener('input', e => { // أثناء تحريك منتقي اللون لا نعيد الرسم حتى لا يُغلق
    const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
    S[k] = e.target.value.toLowerCase(); if (k === 'main') { S.side = null; S.bg = null; } touch(); paint(); ROWS.forEach(r => { root.querySelector(`[data-note=${r[0]}]`).innerHTML = note(r); });
  });
  root.addEventListener('change', e => { if (e.target.closest('[data-k]')) draw(); });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const k = b.closest('[data-k]')?.dataset.k;
    if ('auto' in b.dataset) return set(k === 'main' ? { main: null, side: null } : { [k]: null });
    if (b.dataset.bold) return set({ [b.dataset.bold]: !S[b.dataset.bold] });
    if ('dark' in b.dataset) return set({ [k]: darker(now(k)) });
    if ('preset' in b.dataset) return set(b.dataset.preset ? { main: b.dataset.preset, side: b.dataset.side, bg: softBg(b.dataset.preset), head: null, sub: null, text: null } : { main: null, side: null, bg: null, head: null, sub: null, text: null });
    try {
      if (b.id === 'lk-off') {
        if (!(await confirmDialog(`يرجع الموقع لطابعه، وتبقى «${course.courses?.name || 'الدورة'}» بلونها داخل صفحاتها. وتقدرين ترجعين تطبيقها من «تعديل الدورة» ← «طابع الدورة».`, { title: 'إيقاف لون الدورة عن الموقع', confirmText: 'إيقاف' }))) return;
        await run(sb.from('course_themes').update({ scope: 'course' }).eq('course_id', course.course_id)); course = null; await loadThemes(); draw(); toast('الموقع الآن بطابعه');
      } else if (b.id === 'lk-save') {
        const bad = ROWS.find(r => r[4] && S[r[0]] && worst(r[0]) < 3); if (bad) return toast(`لون «${bad[1]}» فاتح جدًا والكتابة ما تنقرأ. اختاري أغمق منه`, 'warn', 6000);
        b.disabled = true; const look = Object.fromEntries(['main', 'side', 'bg', 'head', 'sub', 'text'].filter(x => HEX.test(S[x] || '')).map(x => [x, S[x]])); Object.values(BOLD).forEach(x => { if (S[x]) look[x] = true; });
        await run(sb.from('site_type').update({ look: Object.keys(look).length ? look : null }).eq('id', true).select().single());
        await loadThemes(); dirty = false; draw(); toast(course ? 'تم الحفظ. يظهر بعد إيقاف لون الدورة عن الموقع' : 'تم الحفظ، والموقع الآن بهذا الطابع', 'success', course ? 6000 : 3800);
      }
    } catch (err) { b.disabled = false; toastError(err); }
  });
  draw();
}
