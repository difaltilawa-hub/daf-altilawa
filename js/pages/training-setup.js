// «تجربة المعلمات» في الإعدادات (تحديث 086، للإدارة فقط): القوائم وأنواع الأخطاء التي تراها المعلمة في صفحة التدريب.
// تُحفظ في app_settings بالمفتاح teacher_training، وتقرؤها صفحة التدريب بالدالة training_setup. لا تغيّر قوائم الدورات الحقيقية.
import { sb, run, rpc, getSettings, getFieldOptions, getCourses, getCourseSetups, settingsWith, optionsForCourse, currentCourseOf, invalidate } from '../db.js';
import { esc, toast, toastError, confirmDialog } from '../ui.js';
import { icon } from '../icons.js';
import { TAG_COLORS } from '../constants.js';
import { kindsOf, periodsOf } from '../training.js';

const KEY = 'teacher_training', MAX = 40;
export async function trainingPane(el) {
  invalidate('settings', 'field_options', 'courses', 'course_setups');
  let code; try { code = await rpc('training_link'); } catch { el.innerHTML = '<div class="alert warn">نفّذي ملف <b>086_training_setup.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.</div>'; return; }
  const [sets, opts, courses, setups] = await Promise.all([getSettings(), getFieldOptions(), getCourses(), getCourseSetups()]);
  const saved = sets[KEY] || {}, now = currentCourseOf(courses), url = new URL('tadreeb/?k=' + code, location.href.split('#')[0]).href;
  const S = { course: courses.some(c => c.id === saved.course) ? saved.course : null, lists: Array.isArray(saved.lists) ? structuredClone(saved.lists) : null, kinds: kindsOf(saved.kinds), periods: periodsOf(saved.periods) };
  let dirty = false;

  /** قوائم الدورة كما في صفحة المعلمة. دورة لم تكتمل قوائمها الخاصة تأخذ العامة، مثل training_setup */
  const courseLists = () => {
    const id = S.course || now?.id, own = optionsForCourse(opts, setups, id).filter(o => o.is_active), full = [1, 2].every(n => own.some(o => o.field_no === n));
    const s = full ? settingsWith(sets, setups, id) : sets, list = full ? own : opts.filter(o => !o.course_id && o.is_active);
    return [1, 2].map(n => ({ name: s[`teacher_field${n}_name`] || `القائمة ${n}`, items: list.filter(o => o.field_no === n).map(o => ({ label: o.label, color: o.color })) }));
  };
  // مكان كل قائمة في S: «l0» و«l1» القائمتان المنسدلتان، و«jali» و«khafi» أنواع الأخطاء
  const listOf = k => k[0] === 'l' ? S.lists[+k[1]] : S.kinds[k], colored = k => k[0] === 'l';

  const chip = o => `<span class="badge" style="background:${esc(o.color)}22;color:${esc(o.color)};border:1px solid ${esc(o.color)}55">${esc(o.label)}</span>`;
  const editor = (k, title) => { const L = listOf(k), c = colored(k); return `<div class="card" data-list="${k}"><h2>${title}</h2>
    <div class="field"><label>الاسم الذي يظهر للمعلمة<input data-name maxlength="60" value="${esc(L.name)}"></label></div>
    ${L.items.map((o, i) => `<div class="add-note" data-i="${i}" style="align-items:center;margin-bottom:.45rem">
      ${c ? `<input type="color" data-color value="${esc(o.color)}" aria-label="لون الخيار ${i + 1}" style="flex:none;width:44px">` : ''}
      <input data-label maxlength="60" value="${esc(c ? o.label : o)}" aria-label="الخيار ${i + 1}" style="flex:1;min-width:0;font-size:1rem">
      <button type="button" class="btn sm ghost" data-up ${i ? '' : 'disabled'} title="تقديم" aria-label="تقديم الخيار ${i + 1}">↑</button>
      <button type="button" class="btn sm danger" data-del title="حذف" aria-label="حذف الخيار ${i + 1}">${icon('trash')}</button></div>`).join('')}
    <button type="button" class="btn sm secondary" data-add>${icon('plus')} إضافة</button></div>`; };
  const preview = (L, n) => `<div class="card"><h2>القائمة ${n ? 'الثانية' : 'الأولى'}: ${esc(L.name)}</h2><div style="display:flex;flex-wrap:wrap;gap:.4rem">${L.items.map(chip).join('') || '<span class="muted">لا توجد خيارات</span>'}</div></div>`;

  function draw() {
    const cid = S.course || now?.id;
    el.innerHTML = `<div class="card"><h2>🎓 تجربة المعلمات</h2>
        <p class="muted">أرسلي هذا الرابط للمعلمات. يفتح من أي جوال بدون تسجيل دخول، والتجربة فيه مشتركة بينكن: ما تكتبه واحدة يظهر عند الباقيات خلال ثوانٍ. ولا يغيّر شيئًا في الفترات والطالبات الحقيقيات.</p>
        <div class="add-note" style="align-items:center;flex-wrap:wrap"><input id="tr-url" readonly dir="ltr" value="${esc(url)}" aria-label="رابط التدريب" style="flex:1 1 220px;min-width:0"><button type="button" class="btn sm" id="tr-copy">نسخ الرابط</button><a class="btn sm secondary" href="${esc(url)}" target="_blank" rel="noopener">فتح كمعلمة</a></div>
        <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.8rem"><a class="btn" href="${esc(url)}&watch=1" target="_blank" rel="noopener">👁️ متابعة المعلمات</a><button type="button" class="btn ghost" id="tr-reset">بدء تجربة جديدة</button></div>
        <div class="help">«متابعة المعلمات» تفتح لك صفحة التدريب نفسها ومعها آخر ما كتبته كل معلمة، وتقدرين تكتبين معهن.</div></div>
      <div class="card" style="margin-top:1rem"><h2>الفترات</h2><div class="form-grid">${S.periods.map((p, i) => `<div class="field"><label>الفترة ${i ? 'الثانية' : 'الأولى'}<input data-period="${i}" maxlength="60" value="${esc(p)}"></label></div>`).join('')}</div><p class="muted" style="margin:0">في كل فترة ثلاث طالبات أمثلة، وتقدر المعلمة تضيف طالبة من زر «إضافة طالبة».</p></div>
      <div class="card" style="margin-top:1rem"><h2>القوائم المنسدلة</h2>
        <div class="field"><label>الدورة التي تتدرّب عليها المعلمات<select id="tr-course"><option value="">الدورة الحالية تلقائيًا${now ? ` (${esc(now.name)})` : ''}</option>${[...courses].reverse().map(c => `<option value="${c.id}" ${c.id === S.course ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
          <div class="help">منها تأتي القوائم والمستويات وعدد الأسابيع وألوان الصفحة.</div></div>
        <div class="alert ${S.lists ? 'warn' : 'ok'}">${S.lists ? 'هذه قوائم خاصة بالتدريب. إذا تغيّرت قوائم الدورة لا تتغيّر هنا.' : 'هذه قوائم الدورة نفسها. إذا عدّلتِ قوائم الدورة تتعدّل في التدريب وحدها.'}</div>
        ${S.lists ? '<button type="button" class="btn sm secondary" id="tr-back">الرجوع لقوائم الدورة</button>'
          : `<button type="button" class="btn sm" id="tr-own">${icon('edit')} تعديلها للتدريب فقط</button> ${cid ? `<a class="btn sm secondary" href="#/settings?tab=teacherFields&course=${cid}">تعديل قوائم الدورة نفسها</a>` : ''}`}</div>
      <div class="grid-2" style="margin-top:1rem">${S.lists ? editor('l0', 'القائمة الأولى') + editor('l1', 'القائمة الثانية') : courseLists().map(preview).join('')}</div>
      <div class="card" style="margin-top:1rem"><h2>أنواع الأخطاء في المصحف</h2><p class="muted" style="margin:0">تظهر للمعلمة عندما تلمس كلمة في المصحف، وتختار منها.</p></div>
      <div class="grid-2" style="margin-top:1rem">${editor('jali', 'اللحن الجلي')}${editor('khafi', 'الملاحظات التجويدية')}</div>
      <div class="card" style="margin-top:1rem;position:sticky;bottom:.5rem;z-index:5;display:flex;gap:.8rem;align-items:center;flex-wrap:wrap;padding:.8rem 1rem"><button type="button" class="btn" id="tr-save">${icon('check')} حفظ</button><span class="muted" id="tr-state" role="status"></span></div>`;
    state();
  }
  const state = () => { el.querySelector('#tr-state').textContent = dirty ? 'فيه تعديلات لم تُحفظ بعد' : 'كل شيء محفوظ'; };
  const touch = redraw => { dirty = true; redraw ? draw() : state(); };

  /** ينظّف قائمة قبل الحفظ، ويوقف الحفظ إذا كانت فاضية أو فيها تكرار */
  function clean(k, title) {
    const L = listOf(k), text = o => (colored(k) ? o.label : o).trim(), items = L.items.filter(text).map(o => colored(k) ? { label: text(o), color: o.color } : text(o)), names = items.map(text);
    if (!L.name.trim()) throw new Error(`اكتبي اسم «${title}»`);
    if (!items.length) throw new Error(`أضيفي خيارًا واحدًا على الأقل في «${title}»`);
    const twice = names.find((x, i) => names.indexOf(x) !== i); if (twice) throw new Error(`«${twice}» مكرر في «${title}»`);
    return { name: L.name.trim(), items };
  }
  async function save(btn) {
    btn.disabled = true;
    try {
      const periods = S.periods.map(p => p.trim()); if (periods.some(p => !p)) throw new Error('اكتبي اسم كل فترة'); if (periods[0] === periods[1]) throw new Error('اسما الفترتين متشابهان');
      const value = { periods, course: S.course, lists: S.lists && [clean('l0', 'القائمة الأولى'), clean('l1', 'القائمة الثانية')], kinds: { jali: clean('jali', 'اللحن الجلي'), khafi: clean('khafi', 'الملاحظات التجويدية') } };
      await run(sb.from('app_settings').upsert({ key: KEY, value, description: 'إعدادات صفحة تدريب المعلمات', updated_at: new Date().toISOString() }, { onConflict: 'key' }));
      invalidate('settings'); S.lists = structuredClone(value.lists); S.kinds = structuredClone(value.kinds); S.periods = [...periods]; dirty = false; draw(); toast('تم الحفظ. يظهر عند المعلمات خلال ثوانٍ');
    } catch (e) { toastError(e); btn.disabled = false; }
  }

  // حاوية جديدة في كل فتح حتى لا تتكرر المستمعات
  const box = document.createElement('div'); el.innerHTML = ''; el.append(box); el = box; draw();
  el.addEventListener('input', e => {
    if ('period' in e.target.dataset) { S.periods[+e.target.dataset.period] = e.target.value; return touch(); }
    const card = e.target.closest('[data-list]'); if (!card) return; const L = listOf(card.dataset.list), i = +e.target.closest('[data-i]')?.dataset.i;
    if ('name' in e.target.dataset) L.name = e.target.value;
    else if ('color' in e.target.dataset) L.items[i].color = e.target.value;
    else if (colored(card.dataset.list)) L.items[i].label = e.target.value; else L.items[i] = e.target.value;
    touch();
  });
  el.addEventListener('change', e => { if (e.target.id === 'tr-course') { S.course = e.target.value || null; touch(true); } });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && 'label' in e.target.dataset) { e.preventDefault(); e.target.closest('[data-list]').querySelector('[data-add]').click(); } });
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'tr-copy') { try { await navigator.clipboard.writeText(url); toast('تم نسخ الرابط'); } catch { el.querySelector('#tr-url').select(); toast('انسخي الرابط المحدد', 'info'); } return; }
    if (b.id === 'tr-save') return save(b);
    if (b.id === 'tr-reset') { if (await confirmDialog('يُمسح كل ما كُتب في التجربة والطالبات المضافات فيها، وترجع عند الجميع كأول مرة. الطالبات والفترات الحقيقية لا تتأثر. متابعة؟', { danger: true, confirmText: 'نعم، من جديد' })) { try { await rpc('training_reset'); toast('بدأت تجربة جديدة'); } catch (err) { toastError(err); } } return; }
    if (b.id === 'tr-own') { S.lists = courseLists(); return touch(true); }
    if (b.id === 'tr-back') { if (await confirmDialog('تُحذف القوائم الخاصة بالتدريب، وترجع قوائم الدورة. متابعة؟', { confirmText: 'نعم' })) { S.lists = null; touch(true); } return; }
    const k = b.closest('[data-list]')?.dataset.list; if (!k) return; const items = listOf(k).items, i = +b.closest('[data-i]')?.dataset.i;
    if ('add' in b.dataset) {
      if (items.length >= MAX) return toast(`الحد ${MAX} خيارًا`, 'warn');
      items.push(colored(k) ? { label: '', color: TAG_COLORS[items.length % TAG_COLORS.length] } : ''); touch(true);
      return el.querySelector(`[data-list="${k}"] [data-i="${items.length - 1}"] [data-label]`).focus();
    }
    if ('up' in b.dataset) [items[i - 1], items[i]] = [items[i], items[i - 1]]; else if ('del' in b.dataset) items.splice(i, 1); else return;
    touch(true);
  });
}
