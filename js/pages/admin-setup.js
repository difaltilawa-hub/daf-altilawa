// إعدادات الإدارة (للمديرة والمشرفة العامة فقط): الصفحة الرئيسية والأيقونة، و«دورات جديدة» (course-setup.js)
import { sb, run, getSettings, invalidate, isAdmin, session } from '../db.js';
import { esc, toast, toastError, confirmDialog, modal } from '../ui.js';
import { icon } from '../icons.js';
import { avatarHtml, iconPicker, shrinkImage, trimImage } from '../imagepick.js';
import { HOME_SECTIONS, PUBLIC_SECTIONS, announcementsHtml } from './dashboard.js';
import { TOTAL_NUMS, COURSE_NUMS } from '../home.js';
import { applyBranding, applyNameImage, nameImage } from '../app.js';
import { rich, plain, mountRich } from '../rich.js';
import { greeting, positionOf, setGreet, GREET } from '../staff.js';
import { READY_FONTS, EXTRA_FONTS, useFont, fontStack, loadThemes } from '../theme.js';
import '../eventlook.js'; // شكل أزرار الخطوط
import { courseSetupPane } from './course-setup.js';

// الصفحة القديمة #/settings تفتح الآن صفحة «الإعدادات» الموحّدة
export async function render(el, { query }) {
  const q = new URLSearchParams(query); if (!q.get('tab') && location.hash.includes('report-settings')) q.set('tab', 'report'); if (!q.get('tab')) q.set('tab', 'home');
  history.replaceState(null, '', '#/settings?' + q.toString());
  const m = await import('./settings.js'); return m.render(el, { query: Object.fromEntries(q) });
}
// تُرسم تبويبات الإدارة داخل صفحة «الإعدادات» (el = مكان المحتوى)
export async function adminPane(el, tabKey, query = {}) {
  if (!isAdmin()) { el.innerHTML = `<div class="alert err">هذا التبويب للمديرة والمشرفة العامة فقط.</div>`; return; }
  if (tabKey === 'courseSetup') return courseSetupPane(el, query);
  if (tabKey === 'training') return (await import('./training-setup.js')).trainingPane(el);
  if (tabKey === 'look') return (await import('./look-setup.js')).lookPane(el);
  if (tabKey === 'fonts') return (await import('./fonts-setup.js')).fontsPane(el);
  el.innerHTML = '<div id="as-pane"></div>';
  const P = () => el.querySelector('#as-pane');
  async function draw() {
    const p = P(); p.innerHTML = '<div class="loader"></div>';
    try { await home(p); } catch (e) { p.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
  }
  // يُعاد إنشاء الحاوية في كل رسم حتى لا تتكرر المستمعات
  const fresh = p => { const d = document.createElement('div'); p.innerHTML = ''; p.appendChild(d); return d; };

  // ------------------------------------------------ الصفحة الرئيسية وأيقونة الموقع
  async function home(p) {
    invalidate('settings');
    const sets = await getSettings();
    let logo = sets.site_branding?.logo || null, tagline = sets.site_branding?.tagline || '', nameImg = sets.site_branding?.name_image, greet = sets.site_branding?.greeting || '';
    let L = Object.assign(Object.fromEntries(HOME_SECTIONS.map(([k]) => [k, true])), sets.home_layout || {});
    let PUB = Object.assign(Object.fromEntries(PUBLIC_SECTIONS.map(([k]) => [k, true])), L.public || {});
    let NV = { ...(sets.home_public_numbers || {}) };
    let anns = await run(sb.from('home_announcements').select('*').order('sort_order').order('created_at', { ascending: false }));
    const saveSetting = (key, value, description) => run(sb.from('app_settings').upsert({ key, value, description, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    // الأيقونة والعبارة في إعداد واحد: نقرأ المحفوظ أولًا حتى لا يمسح حفظ إحداهما الأخرى
    const saveBranding = async patch => {
      const [cur] = await run(sb.from('app_settings').select('value').eq('key', 'site_branding'));
      await saveSetting('site_branding', { ...(cur?.value || {}), ...patch }, 'أيقونة الموقع والعبارة تحت الاسم'); invalidate('settings');
    };
    // خط عبارة الترحيب (تحديث 118): خطوط الإدارة ثم الجاهزة. فارغ = مثل العناوين الرئيسية
    const [type, ownFonts] = await Promise.all([run(sb.from('site_type').select('*').single()).catch(() => ({})), run(sb.from('site_fonts').select('id, name').order('created_at')).catch(() => [])]);
    const greetFonts = 'greet_font' in type ? [['', 'مثل العناوين'], ...ownFonts.map(f => [f.id, f.name]), ['plain', 'خط الموقع الأصلي'], ...READY_FONTS, ...EXTRA_FONTS] : null; let greetFont = type.greet_font || '';
    const fontCss = id => id ? `font-family:${esc(fontStack(id))}` : '';
    const d = fresh(p);
    const paint = () => {
      d.innerHTML = `<div class="grid-2">
        <div class="card"><div class="card-head"><h2>أيقونة الموقع</h2><button class="btn sm" id="logo-edit">${icon('edit')} تغيير الأيقونة</button></div>
          <div style="display:flex;gap:1rem;align-items:center">${avatarHtml(logo || '📖', '', 72)}<div class="muted" style="font-size:.9rem">تظهر في أعلى القائمة الجانبية، وفي صفحة الدخول، وفي تبويب المتصفح. يمكن اختيار إيموجي أو رفع صورة (يفضَّل مربعة).</div></div>
          <form id="tag-form" style="margin-top:1.1rem"><div class="field" style="margin-bottom:.5rem"><label for="tag-in">العبارة تحت اسم «دفء التلاوة»</label><input id="tag-in" maxlength="300" value="${esc(tagline)}" placeholder="اكتبي عبارتكم القصيرة هنا"></div>
            <div class="muted" style="font-size:.85rem;margin-bottom:.6rem">تظهر تحت الاسم في كل الموقع: القائمة الجانبية وصفحة الدخول وصفحة الزوار والطالبات. إذا تركتيها فاضية ما يظهر شي تحت الاسم.</div>
            <button class="btn sm" type="submit">${icon('check')} حفظ العبارة</button></form>
          <div style="margin-top:1.1rem"><b>«دفء التلاوة» أعلى الجوال</b>
            ${nameImage(nameImg) ? `<div style="margin:.5rem 0;padding:.6rem;text-align:center;background:#fff;border:1px solid var(--rose-200);border-radius:12px"><img id="nimg" src="${esc(nameImage(nameImg))}" alt="" style="height:42px;max-width:100%;object-fit:contain"></div>` : ''}
            <div class="muted" style="font-size:.85rem;margin:.3rem 0 .6rem">رسمة الاسم، أو صورة ترفعينها (يفضَّل PNG بخلفية شفافة)، أو الكلمة بالخط المختار من «خطوط الموقع».</div>
            <label class="btn sm secondary" style="cursor:pointer">رفع صورة<input type="file" id="nimg-file" accept="image/*" hidden></label>
            ${nameImg !== '' ? '<button type="button" class="btn sm ghost" data-nimg="">استخدام الكلمة</button>' : ''}
            ${nameImg != null ? '<button type="button" class="btn sm ghost" data-nimg="art">استخدام رسمة الاسم</button>' : ''}</div></div>
        <form class="card" id="gr-form"><h2>عبارة الترحيب</h2>
          <div class="field" style="margin-bottom:.5rem"><label for="gr-in">العبارة أعلى الصفحة الرئيسية</label><input id="gr-in" maxlength="60" value="${esc(greet || GREET)}"></div>
          <div class="muted" style="font-size:.85rem;margin-bottom:.6rem">تظهر لكل الطاقم، واسم كل واحدة يضاف بعدها تلقائيًا. إذا تركتيها فاضية ترجع «${GREET}».</div>
          <div class="one-font" id="gr-pv" style="padding:1rem;margin-bottom:.8rem;background:var(--rose-50);border:1px solid var(--rose-200);border-radius:12px;overflow-wrap:anywhere"><h1 class="greet" style="margin:0;${fontCss(greetFont) || 'font-family:var(--hf,inherit)'}">${esc(greeting(session.profile.full_name, greet))}</h1><div class="sub muted">${esc(positionOf(session.profile))}</div></div>
          ${greetFonts ? `<div class="el" style="margin:0 0 .8rem"><div class="el-k">خط العبارة</div><div class="el-fonts">${greetFonts.map(([id, n]) => { useFont(id); return `<button type="button" data-gfont="${id}" aria-pressed="${id === greetFont}" style="${fontCss(id) || 'font-family:var(--hf,inherit)'}">${esc(n)}</button>`; }).join('')}</div></div>` : '<div class="alert warn">خط العبارة يحتاج تنفيذ ملف <b>118_greeting_font.sql</b> في Supabase.</div>'}
          <button class="btn sm" type="submit">${icon('check')} حفظ العبارة والخط</button> <button class="btn sm ghost" type="button" id="gr-plain">حذف التشكيل</button></form>
        <div class="card"><h2>الأرقام الظاهرة للعامة والطالبات</h2>
          <div class="muted" style="font-size:.85rem;margin-bottom:.5rem">الإدارة والمعلمات والمشرفات يشوفون كل الأرقام دايمًا. الرقم المخفي يطلع لكم عليه 🔒.</div>
          <div class="table-wrap"><table><thead><tr><th>الرقم</th><th>يظهر للعامة والطالبات</th></tr></thead><tbody>
          <tr><td colspan="2"><b>✨ دفء التلاوة بالأرقام</b></td></tr>
          ${TOTAL_NUMS.map(([k, l]) => `<tr><td>${l}</td><td><input type="checkbox" data-hnum="${k}" ${NV[k] !== false ? 'checked' : ''} aria-label="${l}"></td></tr>`).join('')}
          <tr><td colspan="2"><b>📖 أرقام كل دورة</b></td></tr>
          ${COURSE_NUMS.map(([k, l]) => `<tr><td>${l}</td><td><input type="checkbox" data-hnum="${k}" ${NV[k] !== false ? 'checked' : ''} aria-label="${l}"></td></tr>`).join('')}
          </tbody></table></div></div></div>
        <div class="card" style="margin-top:1.2rem"><div class="card-head"><h2>📣 الإعلانات والصور</h2><button class="btn sm" id="ann-add">${icon('plus')} إضافة إعلان</button></div>
          <div class="muted" style="margin-bottom:.4rem">صورة (مثل إعلان أو تصميم) مع عنوان ونص ورابط اختياري. تظهر أعلى الصفحة الرئيسية حسب الترتيب.</div>
          ${anns.map(a => `<div class="ann-admin" data-ann="${a.id}"><div class="thumb">${a.image ? `<img src="${a.image}" alt="">` : 'بدون صورة'}</div>
            <div><b>${rich(a.title) || '(بدون عنوان)'}</b> ${a.is_active ? '<span class="badge ok">ظاهر</span>' : '<span class="badge grey">مخفي</span>'} ${a.show_public ? '<span class="badge">يظهر للزوار</span>' : ''} ${a.show_to_supervisors ? '<span class="badge">يظهر للمشرفات</span>' : ''}
              ${a.body ? `<div class="muted" style="font-size:.85rem;white-space:pre-line">${a.body.length > 400 ? esc(plain(a.body).slice(0, 160)) + '…' : rich(a.body)}</div>` : ''}<small class="muted">الترتيب: ${a.sort_order}</small></div>
            <div style="white-space:nowrap"><button class="btn sm ghost" data-aedit>${icon('edit')}</button><button class="btn sm ghost" data-ahide>${a.is_active ? 'إخفاء' : 'إظهار'}</button><button class="btn sm danger" data-adel>${icon('trash')}</button></div></div>`).join('') || '<div class="muted">لا توجد إعلانات بعد.</div>'}</div>
        ${anns.some(a => a.is_active) ? `<div class="card" style="margin-top:1.2rem"><h2>معاينة</h2>${announcementsHtml(anns.filter(a => a.is_active))}</div>` : ''}`;
      mountRich(d.querySelector('#tag-in'));
    };
    const annForm = a => {
      let img = a?.image || null;
      const m = modal({ title: a ? 'تعديل الإعلان' : 'إعلان جديد', wide: true, body: `
        <div class="field"><label>العنوان</label><input id="an-title" maxlength="400" value="${esc(a?.title || '')}"></div>
        <div class="field"><label>النص (اختياري)</label><textarea id="an-body" rows="3">${esc(a?.body || '')}</textarea></div>
        <div class="field"><label>رابط (اختياري، يبدأ بـ https://)</label><input id="an-link" dir="ltr" value="${esc(a?.link || '')}"></div>
        <div class="field"><label>الصورة</label><div id="an-prev" style="margin-bottom:.4rem">${img ? `<img src="${img}" style="max-width:100%;max-height:220px;border-radius:12px">` : '<span class="muted">لا توجد صورة</span>'}</div>
          <input type="file" id="an-file" accept="image/*"> ${img ? '<button type="button" class="btn sm ghost" id="an-noimg">إزالة الصورة</button>' : ''}</div>
        <div class="grid-2"><div class="field"><label>الترتيب</label><input type="number" id="an-sort" value="${a?.sort_order ?? anns.length + 1}"></div>
          <div class="field"><label>&nbsp;</label><label><input type="checkbox" id="an-pub" ${a ? (a.show_public !== false ? 'checked' : '') : 'checked'}> يظهر للزوار في الصفحة الرئيسية العامة</label>
          <label><input type="checkbox" id="an-sup" ${a ? (a.show_to_supervisors ? 'checked' : '') : 'checked'}> يظهر للمشرفات في «مجموعاتي»</label>
          <label><input type="checkbox" id="an-active" ${a ? (a.is_active ? 'checked' : '') : 'checked'}> ظاهر</label></div></div>`,
        foot: `<button class="btn" id="an-save">${icon('check')} حفظ</button><button class="btn ghost" data-close>إلغاء</button>` });
      const q = s2 => m.el.querySelector(s2);
      mountRich(q('#an-title')); mountRich(q('#an-body'));
      const prev = () => { q('#an-prev').innerHTML = img ? `<img src="${img}" style="max-width:100%;max-height:220px;border-radius:12px">` : '<span class="muted">لا توجد صورة</span>'; };
      q('#an-file').addEventListener('change', async e => { try { img = await shrinkImage(e.target.files[0], 1200, 0.82); prev(); } catch (err) { toast(err.message, 'warn'); } });
      q('#an-noimg')?.addEventListener('click', () => { img = null; prev(); });
      q('#an-save').addEventListener('click', async () => {
        const link = q('#an-link').value.trim();
        if (link && !/^https?:\/\//i.test(link)) return toast('الرابط يجب أن يبدأ بـ https://', 'warn');
        const row = { title: q('#an-title').value.trim(), body: q('#an-body').value.trim() || null, link: link || null, image: img,
          sort_order: +q('#an-sort').value || 0, show_to_supervisors: q('#an-sup').checked, show_public: q('#an-pub').checked, is_active: q('#an-active').checked };
        if (!row.title && !row.body && !row.image) return toast('أضيفي عنوانًا أو نصًا أو صورة', 'warn');
        try {
          if (a) await run(sb.from('home_announcements').update(row).eq('id', a.id)); else await run(sb.from('home_announcements').insert(row));
          m.close(); toast('تم حفظ الإعلان'); anns = await run(sb.from('home_announcements').select('*').order('sort_order').order('created_at', { ascending: false })); paint();
        } catch (err) { toastError(err); }
      });
    };
    d.addEventListener('change', async e => {
      const t = e.target;
      if (t.id === 'nimg-file') {
        if (t.files[0]) try { const v = await trimImage(await shrinkImage(t.files[0], 512)); await saveBranding({ name_image: v }); nameImg = v; applyNameImage(v); toast('تم حفظ الصورة'); paint(); } catch (err) { toastError(err); }
        return;
      }
      if (t.dataset.hnum) { try { NV = { ...NV, [t.dataset.hnum]: t.checked }; await saveSetting('home_public_numbers', NV, 'الأرقام الظاهرة للعامة والطالبات في الصفحة الرئيسية'); invalidate('settings'); toast('تم الحفظ'); } catch (err) { toastError(err); } return; }
      if (!t.dataset.sec && !t.dataset.pub) return;
      try { if (t.dataset.pub) PUB = { ...PUB, [t.dataset.pub]: t.checked }; else L = { ...L, [t.dataset.sec]: t.checked }; L = { ...L, public: PUB }; await saveSetting('home_layout', L, 'الأقسام الظاهرة في الصفحة الرئيسية'); invalidate('settings'); toast('تم الحفظ'); } catch (err) { toastError(err); }
    });
    const clean = v => v.replace(/\s+/g, ' ').trim();
    d.addEventListener('input', e => { if (e.target.id === 'gr-in') d.querySelector('#gr-pv h1').textContent = greeting(session.profile.full_name, clean(e.target.value)); });
    d.addEventListener('submit', async e => {
      if (e.target.id === 'gr-form') {
        e.preventDefault(); const inp = e.target.querySelector('#gr-in'), b = e.target.querySelector('[type=submit]'), v = clean(inp.value); b.disabled = true;
        try { await saveBranding({ greeting: v }); greet = v; setGreet(v); inp.value = v || GREET;
          if (greetFonts && greetFont !== (type.greet_font || '')) { await run(sb.from('site_type').update({ greet_font: greetFont || null }).eq('id', true).select().single()); type.greet_font = greetFont; await loadThemes(); }
          toast('تم الحفظ'); } catch (err) { toastError(err); }
        b.disabled = false; return;
      }
      if (e.target.id !== 'tag-form') return; e.preventDefault();
      const inp = e.target.querySelector('#tag-in'), b = e.target.querySelector('button'), v = inp.value.replace(/\s+/g, ' ').trim(); b.disabled = true;
      try { await saveBranding({ tagline: v }); tagline = v; applyBranding(undefined, v); toast(v ? 'تم حفظ العبارة' : 'تم إخفاء العبارة'); } catch (err) { toastError(err); }
      b.disabled = false;
    });
    d.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.id === 'logo-edit') return iconPicker({ title: 'أيقونة الموقع', current: logo, max: 256, onSave: async v => {
          await saveBranding({ logo: v }); logo = v; applyBranding(v); toast('تم حفظ أيقونة الموقع'); paint();
        } });
        if ('gfont' in b.dataset) { greetFont = b.dataset.gfont; b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); d.querySelector('#gr-pv h1').style.fontFamily = greetFont ? fontStack(greetFont) : 'var(--hf, inherit)'; return; }
        if (b.id === 'gr-plain') { const i = d.querySelector('#gr-in'); i.value = i.value.replace(/[\u064B-\u0652\u0670]/g, ''); i.dispatchEvent(new Event('input', { bubbles: true })); return; }
        if ('nimg' in b.dataset) { const v = b.dataset.nimg ? null : ''; await saveBranding({ name_image: v }); nameImg = v; applyNameImage(v); toast('تم الحفظ'); return paint(); }
        if (b.id === 'ann-add') return annForm(null);
        const r = b.closest('[data-ann]'); if (!r) return; const a = anns.find(x => x.id === r.dataset.ann);
        if (b.hasAttribute('data-aedit')) return annForm(a);
        if (b.hasAttribute('data-ahide')) { await run(sb.from('home_announcements').update({ is_active: !a.is_active }).eq('id', a.id)); a.is_active = !a.is_active; toast('تم التحديث'); return paint(); }
        if (b.hasAttribute('data-adel')) {
          if (!(await confirmDialog(`حذف الإعلان «${a.title || 'بدون عنوان'}»؟`, { danger: true, confirmText: 'حذف' }))) return;
          await run(sb.from('home_announcements').delete().eq('id', a.id)); anns = anns.filter(x => x.id !== a.id); toast('تم الحذف'); return paint();
        }
      } catch (err) { toastError(err); }
    });
    paint();
  }

  draw();
}
