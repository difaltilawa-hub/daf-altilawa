// «دورات جديدة» (تحديث 034، للمديرة والمشرفة العامة): تُختار الدورة أولًا، ثم قوائم تُفتح وتُقفل بالضغط:
// إعدادات الدورة (الأسابيع)، رموز المشرفات، التميز والتحدي، التقرير الأسبوعي، قوائم المعلمات — كلها خاصة بالدورة المختارة.
// الدورة التي لم تُبدأ إعداداتها تبقى على «الإعدادات العامة».
import { sb, run, rpc, getSettings, getFieldOptions, getCourses, getCourseSetups, optionsForCourse, invalidate } from '../db.js';
import { esc, toast, toastError, confirmDialog, emptyState, fmtDate, courseBadge } from '../ui.js';
import { icon } from '../icons.js';
import { RS_KEY, RS_DEFAULT, rsMerge } from '../supreport.js';
import { teacherFieldsPane } from './teacher-fields.js';
import { courseLevelsBox } from './simple-list.js';
import { openCourseForm } from './courses.js';

export const SECTIONS = [['course', '📚', 'إعدادات الدورة', 'عدد الأسابيع، المزهرية، التواريخ، الحالة، والصورة'], ['symbols', '⭐', 'رموز المشرفات', 'لقاء التلاوة، إنجاز البطاقة، الفعاليات'], ['challenge', '🏆', 'التميز والتحدي', 'رمز التميز، رمز التحدي، ويومه وأسابيعه'],
  ['report', '📊', 'التقرير الأسبوعي', 'نصوص التقرير والتقارير الإضافية'], ['teacherFields', '👩‍🏫', 'قوائم المعلمات', 'خيارات القائمتين، علامة النسخ، والمستويات']];
const KINDS = [['tilawa', 'رموز لقاء التلاوة'], ['bataqa', 'رموز إنجاز البطاقة'], ['activity', 'رموز الفعاليات']];
const MEANINGS = { normal: 'عادي', absence: 'يُحسب غيابًا', incomplete: 'إنجاز ناقص' };
const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع'];
const FIELDS = [
  ['title', 'عنوان التقرير', '', true],
  ['row', 'سطر كل طالبة', 'استخدمي {الرقم} {الاسم} {الرموز}'],
  ['empty_slot', 'رمز اللقاء الفارغ'],
  ['followup', 'رمز الغياب التابع'],
  ['followup_label', 'اسم الغياب التابع في «رموز الدورة»'],
  ['first_meeting', 'رمز أول لقاء مع المعلمة', 'اتركيه فارغًا ليُحذف من سطر الطالبة'],
  ['exc_title', 'عنوان المتميزات', '', true],
  ['exc_empty', 'نص عند عدم وجود متميزات'],
  ['legend_title', 'عنوان «رموز الدورة»'],
  ['act_empty', 'نص قائمة الفعالية عندما لا توجد طالبات'],
];
const uid = () => Math.random().toString(36).slice(2, 10);

const gName = g => `${g.name}${g.courses?.name ? ' — ' + g.courses.name : ''}`;
const normalGroups = async () => (await run(sb.from('sup_groups').select('*, courses(name)').order('created_at'))).filter(g => g.kind !== 'absence');
// يُعاد إنشاء الحاوية في كل رسم حتى لا تتكرر المستمعات
const fresh = p => { const d = document.createElement('div'); p.innerHTML = ''; p.appendChild(d); return d; };

/** query: course = الدورة، group = مجموعة برموز خاصة، open = القائمة التي تُفتح مباشرة */
export async function courseSetupPane(el, query = {}) {
  invalidate('courses', 'course_setups', 'settings', 'field_options');
  const root = fresh(el);
  let courses, setups, owns;
  const loadBase = async () => { invalidate('course_setups'); [courses, setups, owns] = await Promise.all([getCourses(), getCourseSetups(), normalGroups().then(l => l.filter(g => g.own_symbols))]); };
  try { await run(sb.from('course_setups').select('course_id').limit(1)); } catch { root.innerHTML = '<div class="alert warn">نفّذي ملف <b>034_course_setups.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.</div>'; return; }
  await loadBase();
  const setupOf = id => setups.find(s => s.course_id === id);
  // T = ما يُعدَّل الآن: gen الإعدادات العامة | course دورة (setup) | group مجموعة برموز خاصة
  let T = null, SAVED = '', SCOPE = '', turn = 0;
  const mine = q => T.course ? q.eq('course_id', T.course) : q.is('course_id', null);
  const saveSetup = async patch => { await run(sb.from('course_setups').update(patch).eq('course_id', T.course).select().single()); Object.assign(T.setup, patch); invalidate('course_setups'); };

  root.innerHTML = `<div class="card cs-pick"><label for="cs-tgt">📚 اختاري الدورة اللي بتعدّلين عليها</label><select id="cs-tgt"></select></div><div id="cs-body"></div>`;
  const sel = root.querySelector('#cs-tgt'), bodyEl = root.querySelector('#cs-body');
  const drawSelect = v => {
    const byNew = [...courses].reverse(), op = (val, label) => `<option value="${val}" ${val === v ? 'selected' : ''}>${label}</option>`;
    sel.innerHTML = op('', '— اختاري الدورة —')
      + `<optgroup label="الدورات">${byNew.map(c => op('c:' + c.id, `${setupOf(c.id) ? '✅ ' : ''}${esc(c.name)}${setupOf(c.id) ? '' : ' (على الإعدادات العامة)'}`)).join('')}</optgroup>`
      + `<optgroup label="غير ذلك">${op('gen', '🌐 الإعدادات العامة (لكل دورة ما لها إعدادات خاصة)')}</optgroup>`
      + (owns.length ? `<optgroup label="مجموعات برموز خاصة">${owns.map(g => op('g:' + g.id, '🔐 ' + esc(gName(g)))).join('')}</optgroup>` : '');
  };
  sel.addEventListener('change', () => pick(sel.value).catch(toastError));

  async function pick(v, open = null) {
    const my = ++turn;
    if (!v.startsWith('c:') || !setupOf(v.slice(2))) await loadBase();
    if (my !== turn) return;
    const id = v.slice(2), c = v.startsWith('c:') && courses.find(x => x.id === id), g = v.startsWith('g:') && owns.find(x => x.id === id);
    if (v !== 'gen' && !c && !g) v = '';
    drawSelect(v);
    const url = new URLSearchParams({ tab: 'courseSetup' }); if (c) url.set('course', id); else if (g) url.set('group', id); else if (v) url.set('course', 'general');
    if (location.hash.startsWith('#/settings')) history.replaceState(null, '', '#/settings?' + url);
    if (!v) { T = null; bodyEl.innerHTML = '<div class="muted cs-hint">بعد اختيار الدورة تطلع لك قوائمها: إعدادات الدورة، رموز المشرفات، التميز والتحدي، التقرير الأسبوعي، وقوائم المعلمات.</div>'; return; }
    if (c && !setupOf(id)) { T = null; return start(c, my); }
    T = c ? { kind: 'course', course: id, info: c, setup: { ...setupOf(id) } } : g ? { kind: 'group', course: null, group: g } : { kind: 'gen', course: null };
    SAVED = c ? 'تم الحفظ — يُطبَّق على كل مجموعات الدورة' : g ? 'تم الحفظ' : 'تم الحفظ — يُطبَّق على كل المجموعات العامة';
    SCOPE = c ? ' من كل مجموعات الدورة' : g ? '' : ' من كل المجموعات العامة';
    const secs = SECTIONS.filter(s => !g || ['symbols', 'challenge'].includes(s[0]));
    bodyEl.innerHTML = `<div class="alert ${c || g ? 'ok' : ''}">${c ? `إعدادات «${esc(c.name)}» فقط. أي مجموعة مشرفات أو معلمة في هذه الدورة تأخذ هذه الإعدادات تلقائيًا، وما تأثر على أي دورة ثانية.`
      : g ? `رموز خاصة بـ«${esc(gName(g))}» فقط، ما تتأثر بغيرها ولا تؤثر عليه.` : 'الإعدادات العامة: تُستخدم لكل دورة ما بدأتِ لها إعدادات خاصة، ومنها دوراتك السابقة.'}</div>
      ${secs.map(([k, ic, l, sub]) => `<details class="cs-acc card" data-acc="${k}"><summary><span class="cs-ic">${ic}</span><span><b>${l}</b><small>${sub}</small></span></summary><div class="cs-in"></div></details>`).join('')}
      ${c ? '<div style="margin-top:1rem"><button class="btn sm ghost" id="cs-del">حذف إعدادات هذه الدورة وإرجاعها للعامة</button></div>' : ''}`;
    bodyEl.querySelectorAll('.cs-acc').forEach(a => a.addEventListener('toggle', () => { if (a.open) paintSec(a); else a.querySelector('.cs-in').innerHTML = ''; }));
    bodyEl.querySelector('#cs-del')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`حذف كل إعدادات «${c.name}» الخاصة (الرموز والتقرير والقوائم) وإرجاعها للإعدادات العامة؟`, { danger: true, confirmText: 'حذف' }))) return;
      try { await rpc('delete_course_setup', { p_course: id }); invalidate('course_setups', 'field_options'); await loadBase(); toast('رجعت الدورة للإعدادات العامة'); await pick('c:' + id); } catch (e) { toastError(e); }
    });
    if (open) { const a = bodyEl.querySelector(`[data-acc="${open}"]`); if (a) a.open = true; }
  }
  async function paintSec(a) {
    const p = a.querySelector('.cs-in'), was = T; p.innerHTML = '<div class="loader"></div>';
    // يُرسم في حاوية جانبية ثم يُعرض، حتى لا يختلط بدورة أخرى إذا تغيّر الاختيار أثناء التحميل
    const box = document.createElement('div');
    try { await ({ course, symbols, challenge, report, teacherFields })[a.dataset.acc](box); } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
    if (T === was && a.open) { p.innerHTML = ''; p.appendChild(box); }
  }
  // قائمة مفتوحة تعتمد على ما تغيّر الآن: يُعاد رسمها
  const touch = k => { const a = bodyEl.querySelector(`.cs-acc[data-acc="${k}"]`); if (a?.open) paintSec(a); };

  // ------------------------------------------------ المزهرية: بعد كم غياب بطاقة (تحديث 043)
  // المفتاح vase_after هو الافتراضي، و vase_after:<الدورة> لدورة بعينها، فيعمل حتى للدورة التي على الإعدادات العامة. يقرؤه sgroup.js
  async function vaseBox(box, c) {
    invalidate('settings'); const s = await getSettings(), key = c ? 'vase_after:' + c.id : 'vase_after', now = +s[key] || +s.vase_after || 3;
    box.innerHTML = `<div class="cs-weeks cs-vase"><label for="cs-v">🏺 بعد كم غياب بطاقة تصير الطالبة مزهرية${c ? ' في هذه الدورة' : '؟ (لكل دورة ما حددتِ لها رقمًا)'}${c ? '؟' : ''}</label>
        <div>${[2, 3].map(n => `<button type="button" class="btn sm ${n === now ? '' : 'secondary'}" data-v="${n}">${n === 2 ? 'غيابين' : '3 غيابات'}</button>`).join('')}<input id="cs-v" type="number" min="1" max="50" required value="${now}" aria-label="عدد غيابات البطاقة"><button type="button" class="btn" data-vsave>حفظ المزهرية</button></div>
        <div class="muted">بعد هذا العدد، إذا ما أنجزت البطاقة لا تدخل في التقرير اليومي ولا تنقص النسبة، ويبقى اسمها في «الناقص اليوم». الغياب المعوَّض محسوب، والغياب التابع غير محسوب.</div></div>`;
    const i = box.querySelector('#cs-v');
    const mark = () => box.querySelectorAll('[data-v]').forEach(x => x.classList.toggle('secondary', x.dataset.v !== i.value));
    i.addEventListener('input', mark);
    box.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.v) { i.value = b.dataset.v; return mark(); }
      if (!i.reportValidity()) return;
      b.disabled = true;
      try { await run(sb.from('app_settings').upsert({ key, value: +i.value, description: 'عدد غيابات البطاقة التي تصير بعدها الطالبة مزهرية', updated_at: new Date().toISOString() }, { onConflict: 'key' })); invalidate('settings'); toast('تم الحفظ — يُطبَّق على كل مجموعات المشرفات' + (c ? ' في الدورة' : '')); } catch (err) { toastError(err); }
      b.disabled = false;
    });
  }

  // ------------------------------------------------ بدء إعدادات دورة
  async function start(c, my) {
    bodyEl.innerHTML = '<div class="loader"></div>';
    const has = await rpc('course_has_marks', { p_course: c.id }); if (my !== turn) return;
    const others = courses.filter(x => setupOf(x.id));
    bodyEl.innerHTML = `<div class="card cs-start"><h2>«${esc(c.name)}» ما لها إعدادات خاصة بعد</h2>
      ${has ? '<div class="alert warn">في هذه الدورة متابعة أو تقييمات مسجّلة، فتبدأ بنسخة من الإعدادات العامة حتى ما يضيع شيء، وبعدها تعدّلين عليها براحتك.</div>' : '<p class="muted">كيف تبغين تبدأ؟</p>'}
      <label class="cs-opt"><input type="radio" name="cs-mode" value="empty" ${has ? 'disabled' : 'checked'}> <span><b>فاضية بنفس التقسيم</b><small>نفس الأقسام السابقة بدون رموز ولا خيارات، وتضيفينها بنفسك. نصوص التقرير ورمز التميز ورمز التحدي تجي جاهزة وتعدّلينها.</small></span></label>
      <label class="cs-opt"><input type="radio" name="cs-mode" value="general" ${has ? 'checked' : ''}> <span><b>نسخة من الإعدادات العامة</b><small>رموزك وقوائمك الحالية كما هي، وتعدّلين عليها لهذه الدورة فقط.</small></span></label>
      ${others.length ? `<label class="cs-opt"><input type="radio" name="cs-mode" value="course" ${has ? 'disabled' : ''}> <span><b>نسخة من دورة ثانية</b><select id="cs-from" ${has ? 'disabled' : ''}>${others.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></span></label>` : ''}
      <button class="btn" id="cs-go">ابدئي إعدادات الدورة</button></div><div class="card" id="cs-vase-box" style="margin-top:1.2rem"></div><div id="clv-card" style="margin-top:1.2rem"></div>`;
    vaseBox(bodyEl.querySelector('#cs-vase-box'), c).catch(toastError); // متاحة قبل بدء الإعدادات الخاصة
    courseLevelsBox(bodyEl.querySelector('#clv-card'), c).catch(toastError);
    bodyEl.querySelector('#cs-go').addEventListener('click', async e => {
      const mode = bodyEl.querySelector('[name=cs-mode]:checked').value; e.target.disabled = true;
      try {
        await rpc('create_course_setup', { p_course: c.id, p_mode: mode, p_from: mode === 'course' ? bodyEl.querySelector('#cs-from').value : null });
        invalidate('field_options'); await loadBase(); toast('جاهزة — افتحي أي قائمة وعدّلي عليها'); await pick('c:' + c.id);
      } catch (err) { toastError(err); e.target.disabled = false; }
    });
  }

  // ------------------------------------------------ إعدادات الدورة: عدد الأسابيع وبقية بياناتها
  async function course(p) {
    const d = fresh(p);
    if (!T.course) {
      invalidate('settings'); const w0 = +(await getSettings()).weeks_count || 5;
      d.innerHTML = `<form class="cs-weeks"><label for="cs-w">عدد أسابيع أي دورة جديدة (الافتراضي)</label><div><input id="cs-w" type="number" min="1" max="52" required value="${w0}"><button class="btn">حفظ</button></div>
        <div class="muted">لتغيير أسابيع دورة موجودة اختاريها من القائمة فوق.</div></form><div id="cs-vase-box" style="margin-top:1.2rem"></div>`;
      await vaseBox(d.querySelector('#cs-vase-box'), null);
      d.querySelector('form').addEventListener('submit', async e => { e.preventDefault();
        try { await run(sb.from('app_settings').upsert({ key: 'weeks_count', value: +d.querySelector('#cs-w').value, description: 'عدد أسابيع الدورة الافتراضي' })); invalidate('settings'); toast('تم الحفظ'); } catch (err) { toastError(err); } });
      return;
    }
    invalidate('courses');
    const [cs, all] = await Promise.all([getCourses(), run(sb.from('sup_groups').select('id, name, total_weeks').eq('course_id', T.course))]);
    const c = cs.find(x => x.id === T.course), diff = all.filter(g => g.total_weeks !== c.weeks_count); T.info = c;
    d.innerHTML = `<form class="cs-weeks"><label for="cs-w">كم أسبوع هذه الدورة؟</label>
        <div>${[4, 5].map(n => `<button type="button" class="btn sm ${n === c.weeks_count ? '' : 'secondary'}" data-w="${n}">${n} أسابيع</button>`).join('')}<input id="cs-w" type="number" min="1" max="52" required value="${c.weeks_count}" aria-label="عدد الأسابيع"><button class="btn">حفظ الأسابيع</button></div>
        <div class="muted">يُطبَّق على صفحات المعلمات والحضور وكل مجموعات المشرفات في هذه الدورة.</div>
        ${diff.length ? `<div class="alert warn">مجموعات بعدد أسابيع مختلف: ${diff.map(g => `${esc(g.name)} (${g.total_weeks})`).join('، ')}. اضغطي «حفظ الأسابيع» لتوحيدها على ${c.weeks_count}.</div>` : ''}</form>
      <div id="cs-vase-box" style="margin-top:1.2rem"></div>
      <div class="cs-info"><dl class="kv"><dt>البداية</dt><dd>${esc(fmtDate(c.start_date))}</dd><dt>النهاية</dt><dd>${esc(fmtDate(c.end_date))}</dd><dt>الحالة</dt><dd>${courseBadge(c.status)}</dd></dl>
        <button class="btn sm secondary" id="cs-edit">${icon('edit')} تعديل الاسم والتواريخ والحالة والصورة</button></div>`;
    await vaseBox(d.querySelector('#cs-vase-box'), c);
    const again = async () => { await loadBase(); drawSelect('c:' + T.course); touch('course'); touch('challenge'); };
    d.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) { d.querySelector('#cs-w').value = b.dataset.w; d.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('secondary', x !== b)); } });
    d.querySelector('#cs-edit').addEventListener('click', () => openCourseForm(c, () => again().catch(toastError)));
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); const w = +d.querySelector('#cs-w').value;
      try {
        // أسابيع مسجّل فيها شيء بعد العدد الجديد: لا تُحذف، لكنها لا تظهر
        const cnt = async q => { const { count, error } = await q; if (error) throw error; return count || 0; };
        const ids = all.map(g => g.id), late = (ids.length ? await cnt(sb.from('sup_marks').select('id', { count: 'exact', head: true }).in('group_id', ids).gt('week_no', w)) : 0)
          + await cnt(sb.from('teacher_week_evals').select('id', { count: 'exact', head: true }).eq('course_id', c.id).gt('week_no', w));
        if (late && !(await confirmDialog(`فيه متابعة أو تقييمات مسجّلة بعد الأسبوع ${w}. ما راح تنحذف، لكنها ما تظهر إلا إذا رجعتِ عدد الأسابيع. متابعة؟`, { confirmText: 'نعم' }))) return;
        await run(sb.from('courses').update({ weeks_count: w }).eq('id', c.id).select().single());
        if (w > c.weeks_count) await rpc('generate_course_requirements', { p_course: c.id });
        if (ids.length) await run(sb.from('sup_groups').update({ total_weeks: w }).in('id', ids));
        toast('تم الحفظ — عدد الأسابيع لكل صفحات الدورة'); await again();
      } catch (err) { toastError(err); }
    });
  }

  // ------------------------------------------------ التقرير الأسبوعي
  async function report(p) {
    invalidate('settings');
    let S = rsMerge(T.setup ? T.setup.report_settings : (await getSettings())[RS_KEY]);
    const acts = await run(mine(sb.from('sup_master_symbols').select('emoji, label').eq('kind', 'activity')).order('sort_order'));
    const save = async (patch, msg = SAVED) => {
      const next = { ...S, ...patch };
      if (T.setup) await saveSetup({ report_settings: next });
      else await run(sb.from('app_settings').upsert({ key: RS_KEY, value: next, description: 'إعدادات التقرير الأسبوعي لكل مجموعات المشرفات', updated_at: new Date().toISOString() }, { onConflict: 'key' }));
      S = next; invalidate('settings'); toast(msg);
    };
    const field = ([k, label, hint, area]) => `<div class="field"><label>${label}</label>${hint ? `<div class="muted" style="font-size:.8rem">${hint}</div>` : ''}
      ${area ? `<textarea data-rs="${k}" rows="2">${esc(S[k])}</textarea>` : `<input data-rs="${k}" value="${esc(S[k])}">`}</div>`;
    const actOptions = cur => `<option value="">— اختاري الفعالية —</option>${acts.map(a => `<option value="${esc(a.label)}" ${a.label === cur ? 'selected' : ''}>${esc(a.emoji)} ${esc(a.label)}</option>`).join('')}
      ${cur && !acts.some(a => a.label === cur) ? `<option value="${esc(cur)}" selected>${esc(cur)} (غير موجودة حاليًا)</option>` : ''}`;
    const extraRow = (x, i) => `<div class="card rs-extra" data-x="${esc(x.id)}" style="margin:0 0 .8rem;padding:1rem">
      <div class="card-head"><h3>📌 تقرير إضافي ${i + 1}</h3><button class="btn sm danger" data-xdel>${icon('trash')} حذف</button></div>
      <div class="grid-2" style="gap:.2rem 1.2rem">
        <div class="field"><label>مربوط برمز الفعالية</label><select data-xf="activity">${actOptions(x.activity)}</select></div>
        <div class="field"><label>نص عند عدم وجود طالبات</label><input data-xf="empty" value="${esc(x.empty || '')}" placeholder="${esc(S.act_empty)}"></div>
        <div class="field" style="grid-column:1/-1"><label>عنوان التقرير</label><div class="muted" style="font-size:.8rem">يمكن استخدام {الأسبوع} {الفعالية} {رمز الفعالية} {المجموعة}. تحته تظهر أسماء الطالبات اللاتي عندهن هذه الفعالية في الأسبوع.</div>
          <textarea data-xf="title" rows="2">${esc(x.title || '')}</textarea></div>
      </div></div>`;
    const d = fresh(p);
    const paint = () => {
      d.innerHTML = `<div class="card"><div class="card-head"><h2>نصوص التقرير</h2><button class="btn sm ghost" id="rs-reset">استعادة الافتراضي</button></div>
          <div class="muted" style="margin-bottom:.6rem">يمكن استخدام: {الأسبوع} {رقم الأسبوع} {المجموعة} {الدورة} {اسم التميز} {رمز التميز}. التقرير بدون مقدمة ولا خاتمة، وقوائم الفعاليات تظهر بالأسماء فقط بدون عنوان. يُحفظ عند الخروج من الخانة.</div>
          <div class="grid-2" style="gap:.2rem 1.2rem">${FIELDS.map(field).join('')}
            <div class="field"><label><input type="checkbox" data-rs="ar_digits" ${S.ar_digits ? 'checked' : ''}> ترقيم الطالبات بالأرقام العربية (١، ٢، ٣)</label></div></div></div>
        <div class="card" style="margin-top:1.2rem"><div class="card-head"><h2>📌 تقارير إضافية مربوطة برمز فعالية</h2><button class="btn sm" id="x-add">${icon('plus')} إضافة تقرير</button></div>
          <div class="muted" style="margin-bottom:.8rem">كل تقرير يُربط برمز من رموز الفعاليات، ويظهر في تبويب «التقرير الأسبوعي» لكل مجموعة، ومعه أسماء الطالبات المفعّلة لهن هذه الفعالية في الأسبوع.${acts.length ? '' : ' <b>لا توجد فعاليات بعد — أضيفيها من «رموز المشرفات» أولًا.</b>'}</div>
          <div id="x-list">${S.extra.map(extraRow).join('') || '<div class="muted">لا توجد تقارير إضافية بعد.</div>'}</div></div>`;
    };
    d.addEventListener('change', async e => {
      const t = e.target;
      try {
        if (t.dataset.rs) return await save({ [t.dataset.rs]: t.type === 'checkbox' ? t.checked : t.value });
        if (t.dataset.xf) { const xid = t.closest('[data-x]').dataset.x; return await save({ extra: S.extra.map(x => x.id === xid ? { ...x, [t.dataset.xf]: t.value } : x) }); }
      } catch (err) { toastError(err); }
    });
    d.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.id === 'x-add') { await save({ extra: [...S.extra, { id: uid(), title: '*{الفعالية} {رمز الفعالية}*', activity: acts[0]?.label || '', empty: '' }] }, 'أُضيف التقرير'); return paint(); }
        if (b.hasAttribute('data-xdel')) {
          if (!(await confirmDialog('حذف هذا التقرير الإضافي؟', { danger: true, confirmText: 'حذف' }))) return;
          const xid = b.closest('[data-x]').dataset.x; await save({ extra: S.extra.filter(x => x.id !== xid) }, 'تم الحذف'); return paint();
        }
        if (b.id === 'rs-reset') {
          if (!(await confirmDialog('استعادة نصوص التقرير الافتراضية؟ (التقارير الإضافية تبقى كما هي)'))) return;
          await save({ ...RS_DEFAULT, extra: S.extra }, 'تمت الاستعادة'); return paint();
        }
      } catch (err) { toastError(err); }
    });
    paint();
  }

  // ------------------------------------------------ رموز المشرفات الموحدة
  async function symbols(p) {
    invalidate('field_options');
    const gid = T.group?.id, TB = gid ? 'sup_symbols' : 'sup_master_symbols';
    const q0 = gid ? sb.from(TB).select('*').eq('group_id', gid) : mine(sb.from(TB).select('*'));
    let [list, allF, plain] = await Promise.all([run(gid ? q0.order('sort_order') : q0.order('sort_order').order('created_at')), getFieldOptions(),
      T.kind === 'gen' ? normalGroups().then(l => l.filter(g => !g.own_symbols && !g.symbols_course_id)) : []]);
    const fopts = optionsForCourse(allF, setups, gid ? T.group.course_id : T.course);
    const d = fresh(p);
    // تحويل مجموعة واحدة إلى رموز خاصة بها (للدورات القديمة) — من الإعدادات العامة فقط
    const ownBox = () => plain.length ? `<details class="cs-own"><summary>🔐 مجموعة واحدة برموز خاصة بها (للتقارير القديمة)</summary><div class="filters" style="align-items:flex-end;margin-top:.6rem">
        <div class="grow"><label>المجموعة</label><select id="own-g">${plain.map(g => `<option value="${g.id}">${esc(gName(g))}</option>`).join('')}</select></div>
        <div><button class="btn sm secondary" id="own-empty">تبدأ فاضية</button> <button class="btn sm ghost" id="own-copy">نسخ الرموز الحالية</button></div></div>
        <div class="muted" style="font-size:.82rem">بعدها تلقينها في قائمة الاختيار أعلى الصفحة تحت «مجموعات برموز خاصة».</div></details>` : '';
    const rows = (kind, basic) => {
      const l = list.filter(s => s.kind === kind && s.is_basic === basic);
      return l.map((s, i) => `<div class="sg-sym" data-ms="${s.id}">
        <input class="sg-emoji" data-f="emoji" value="${esc(s.emoji)}" maxlength="8" aria-label="الرمز">
        <input data-f="label" value="${esc(s.label)}" maxlength="60" aria-label="الدلالة">
        ${kind === 'tilawa' ? `<select data-f="linked_option_id" title="ربط بخيار القائمة 1 لدى المعلمة"><option value="">— بدون ربط بالمعلمة —</option>${fopts.filter(o => o.field_no === 1).map(o => `<option value="${o.id}" ${s.linked_option_id === o.id ? 'selected' : ''}>👩‍🏫 ${esc(o.label)}</option>`).join('')}</select>` : ''}
        ${kind === 'activity' ? '' : `<select data-f="meaning">${Object.entries(MEANINGS).map(([k, lb]) => `<option value="${k}" ${s.meaning === k ? 'selected' : ''}>${lb}</option>`).join('')}</select>`}
        <button class="btn sm ghost" data-up ${i ? '' : 'disabled'} title="تقديم">↑</button><button class="btn sm ghost" data-move>${basic ? '⬇ غير أساسي' : '⬆ أساسي'}</button><button class="btn sm danger" data-del title="حذف">${icon('trash')}</button></div>`).join('') || '<div class="muted">لا توجد رموز</div>';
    };
    const paint = () => {
      const unl = list.filter(x => x.kind === 'tilawa' && x.is_basic && x.meaning === 'normal' && !x.linked_option_id);
      d.innerHTML = (unl.length && fopts.some(o => o.field_no === 1) ? `<div class="alert warn">⚠️ رموز تلاوة غير مربوطة بخيار المعلمة: ${unl.map(x => esc(x.emoji + ' ' + x.label)).join('، ')}. اختاري لكل رمز خيار المعلمة المقابل من القائمة «بدون ربط بالمعلمة» حتى ينتقل تقييم المعلمة تلقائيًا للمشرفة.</div>` : '') + `
        <div class="card sg-basic"><h2>⭐ الرموز الأساسية <small class="muted">(تدخل في التقرير)</small></h2>
          <div class="muted" style="margin-bottom:.6rem">أول رمز أساسي في كل قائمة هو أعلى تقييم (يُستخدم للتميز). اختاري «يُحسب غيابًا» لرموز الغياب، و«إنجاز ناقص» للإنجاز غير المكتمل. رموز التلاوة يمكن ربطها بخيار من القائمة المنسدلة 1 لدى المعلمات ليظهر الرمز تلقائيًا.</div>
          <div class="grid-2">${KINDS.map(([k, l]) => `<div><h3>${l}</h3><div data-kindlist="${k}">${rows(k, true)}</div><button class="btn sm secondary" data-add="${k}" data-basic="1">+ إضافة ${k === 'activity' ? 'فعالية' : 'رمز'}</button></div>`).join('')}</div></div>
        <div class="card sg-nonbasic" style="margin-top:1.2rem"><h2>الرموز غير الأساسية <small class="muted">(للمتابعة فقط، لا تظهر في التقرير)</small></h2>
          <div class="grid-2">${KINDS.map(([k, l]) => `<div><h3>${l}</h3><div data-kindlist-nb="${k}">${rows(k, false)}</div><button class="btn sm secondary" data-add="${k}" data-basic="0">+ إضافة ${k === 'activity' ? 'فعالية' : 'رمز'}</button></div>`).join('')}</div></div>` + ownBox();
    };
    d.addEventListener('change', async e => {
      const t = e.target, r = t.closest('[data-ms]'); if (!r || !t.dataset.f) return;
      try {
        let v = t.value.trim(); if (t.dataset.f === 'linked_option_id' && !v) v = null;
        if (!v && t.dataset.f === 'emoji') return toast('الرمز لا يكون فارغًا', 'warn');
        await run(sb.from(TB).update({ [t.dataset.f]: v }).eq('id', r.dataset.ms));
        list.find(x => x.id === r.dataset.ms)[t.dataset.f] = v; toast(SAVED); touch('report');
      } catch (err) { toastError(err); }
    });
    d.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.id === 'own-empty' || b.id === 'own-copy') {
          const id = d.querySelector('#own-g').value, g = plain.find(x => x.id === id), empty = b.id === 'own-empty';
          if (!(await confirmDialog(`ستصير رموز «${gName(g)}» خاصة بها${empty ? '، وتبدأ فاضية (تُحذف الرموز غير المستخدمة)، وتضيفين رموزها بنفسك' : '، مع نسخة من الرموز الحالية'}. متابعة؟`, { confirmText: 'نعم' }))) return;
          await run(sb.rpc('sup_make_own_symbols', { p_group: id, p_empty: empty }));
          toast('صارت رموز المجموعة خاصة بها'); return pick('g:' + id, 'symbols');
        }
        if (b.dataset.add) {
          const kind = b.dataset.add, basic = b.dataset.basic === '1'; const same = list.filter(s => s.kind === kind);
          const row = { kind, emoji: '⭐', label: kind === 'activity' ? 'فعالية جديدة' : 'رمز جديد', is_basic: basic, sort_order: Math.max(0, ...same.map(s => s.sort_order)) + 1 };
          if (gid) Object.assign(row, { group_id: gid, exclude_from_report: !basic }); else row.course_id = T.course;
          list.push(await run(sb.from(TB).insert(row).select().single()));
          toast('أُضيف الرمز — عدّلي الإيموجي والاسم'); touch('report'); return paint();
        }
        const r = b.closest('[data-ms]'); if (!r) return; const s = list.find(x => x.id === r.dataset.ms);
        if (b.hasAttribute('data-up')) {
          const l = list.filter(x => x.kind === s.kind && x.is_basic === s.is_basic); const i = l.indexOf(s); if (i < 1) return;
          const a = l[i - 1]; let so = a.sort_order; if (so === s.sort_order) so = s.sort_order - 1;
          await run(sb.from(TB).update({ sort_order: s.sort_order }).eq('id', a.id)); await run(sb.from(TB).update({ sort_order: so }).eq('id', s.id));
          a.sort_order = s.sort_order; s.sort_order = so; list.sort((x, y) => x.sort_order - y.sort_order); return paint();
        }
        if (b.hasAttribute('data-move')) {
          await run(sb.from(TB).update(gid ? { is_basic: !s.is_basic, exclude_from_report: s.is_basic } : { is_basic: !s.is_basic }).eq('id', s.id)); s.is_basic = !s.is_basic;
          toast(s.is_basic ? 'نُقل إلى الرموز الأساسية' : 'نُقل إلى الرموز غير الأساسية'); return paint();
        }
        if (b.hasAttribute('data-del')) {
          const ids = gid ? [s.id] : (await run(sb.from('sup_symbols').select('id').eq('master_id', s.id))).map(x => x.id);
          let used = 0;
          for (let i = 0; i < ids.length; i += 100) {
            const part = ids.slice(i, i + 100);
            const q = s.kind === 'activity' ? sb.from('sup_activity_marks').select('id', { count: 'exact', head: true }).in('activity_id', part) : sb.from('sup_marks').select('id', { count: 'exact', head: true }).in('symbol_id', part);
            const { count } = await q; used += count || 0;
          }
          if (!(await confirmDialog(`حذف الرمز «${s.emoji} ${s.label}»${SCOPE}؟${used ? ` استُخدم ${used} مرة في المتابعة، وسيُحذف من المتابعة أيضًا.` : ''}`, { danger: true, confirmText: 'حذف', requireText: used ? 'حذف' : null }))) return;
          await run(sb.from(TB).delete().eq('id', s.id)); list = list.filter(x => x.id !== s.id); toast('تم الحذف'); touch('report'); return paint();
        }
      } catch (err) { toastError(err); }
    });
    paint();
  }

  // ------------------------------------------------ التميز والتحدي
  async function challenge(p) {
    invalidate('settings');
    const TB = T.group ? 'sup_symbols' : 'sup_master_symbols';
    const [sets, ch, all] = await Promise.all([getSettings(),
      run((T.group ? sb.from(TB).select('*').eq('group_id', T.group.id) : mine(sb.from(TB).select('*'))).eq('kind', 'challenge').order('sort_order')), normalGroups()]);
    // العامة: المجموعات التي على الرموز العامة. الدورة: كل مجموعاتها بإعداد واحد. المجموعة الخاصة: هي وحدها
    const groups = all.filter(g => T.group ? g.id === T.group.id : T.setup ? g.symbols_course_id === T.course : !g.own_symbols && !g.symbols_course_id);
    const src = T.group ? groups[0] : T.setup;
    const exc = src ? { emoji: src.excellence_emoji, label: src.excellence_label } : sets.sup_excellence || { emoji: groups[0]?.excellence_emoji || '⭐', label: groups[0]?.excellence_label || 'طالبة متميزة' };
    const C = ch[0];
    const d = fresh(p);
    // إعداد التحدي لدورة: صف واحد لكل مجموعاتها
    const one = T.setup && { ...T.setup, id: 'course', name: 'كل مجموعات الدورة', total_weeks: T.info?.weeks_count || Math.max(5, ...groups.map(g => g.total_weeks)), sessions_per_week: Math.max(2, ...groups.map(g => g.sessions_per_week)) };
    const lines = one ? [one] : groups;
    const chKey = g => JSON.stringify([g.challenge_enabled, g.challenge_day, g.challenge_weeks]);
    const weeksOf = g => (g.challenge_weeks || []).filter(n => n >= 1 && n <= g.total_weeks);
    const paint = () => {
      d.innerHTML = `<div class="grid-2">
        <div class="card"><h2>رمز التميز</h2><div class="muted" style="font-size:.85rem;margin-bottom:.5rem">يظهر أمام اسم الطالبة في التقرير الأسبوعي إذا حصلت على أعلى رمز في كل لقاءات الأسبوع، وفي أسابيع التحدي يلزم معه إنجاز التحدي.</div>
          <div class="sg-sym"><input class="sg-emoji" data-exc="emoji" value="${esc(exc.emoji)}" maxlength="8"><input data-exc="label" value="${esc(exc.label)}" maxlength="60"></div></div>
        <div class="card"><h2>🏆 رمز التحدي</h2><div class="muted" style="font-size:.85rem;margin-bottom:.5rem">يظهر ضمن رموز إنجاز البطاقة في يوم التحدي. من لا تنجزه يسقط عنها التميز حتى لو أنجزت المطلوب.</div>
          ${C ? `<div class="sg-sym" data-ms="${C.id}"><input class="sg-emoji" data-f="emoji" value="${esc(C.emoji)}" maxlength="8"><input data-f="label" value="${esc(C.label)}" maxlength="60"></div>` : '<div class="alert warn">لا يوجد رمز تحدٍّ.</div>'}</div></div>
        <div class="card" style="margin-top:1.2rem"><h2>${one ? 'التحدي في هذه الدورة' : 'التحدي في كل مجموعة'}</h2>
          <div class="muted" style="margin-bottom:.6rem">فعّلي التحدي ${one ? 'للدورة، ويُطبَّق على كل مجموعاتها، ' : 'لكل مجموعة '}وحددي يومه وأسابيعه (بدون تحديد أسابيع = كل الأسابيع).</div>${one && groups.some(g => chKey(g) !== chKey(one)) ? '<div class="alert warn">إعداد التحدي مختلف حاليًا بين مجموعات هذه الدورة. أي تعديل هنا يوحّده لكل مجموعاتها.</div>' : ''}
          ${lines.length ? `<div class="table-wrap"><table><thead><tr><th>المجموعة</th><th>التحدي</th><th>اليوم</th><th>الأسابيع</th></tr></thead><tbody>
          ${lines.map(g => `<tr data-g="${g.id}"><td>${one ? esc(g.name) : `<a href="#/sgroup/${g.id}">${esc(g.name)}</a>`}</td>
            <td><label class="sg-switch"><input type="checkbox" data-gc="challenge_enabled" ${g.challenge_enabled ? 'checked' : ''}> مفعّل</label></td>
            <td><select data-gc="challenge_day">${Array.from({ length: g.sessions_per_week || 1 }, (_, i) => `<option value="${i + 1}" ${g.challenge_day === i + 1 ? 'selected' : ''}>اليوم ${ORD[i] || i + 1}</option>`).join('')}${g.challenge_day > (g.sessions_per_week || 1) ? `<option selected value="${g.challenge_day}">اليوم ${ORD[g.challenge_day - 1] || g.challenge_day} (غير موجود)</option>` : ''}</select></td>
            <td><div class="sg-weeks">${Array.from({ length: g.total_weeks || 1 }, (_, i) => `<label class="sg-chip ${weeksOf(g).includes(i + 1) ? 'active' : ''}"><input type="checkbox" hidden data-chlweek="${i + 1}" ${weeksOf(g).includes(i + 1) ? 'checked' : ''}> ${i + 1}</label>`).join('')}</div></td></tr>`).join('')}
          </tbody></table></div>` : emptyState('لا توجد مجموعات بعد', 'flower')}</div>`;
    };
    d.addEventListener('change', async e => {
      const t = e.target;
      try {
        if (t.dataset.exc) {
          const v = t.value.trim(); if (!v) return toast('لا يكون فارغًا', 'warn');
          exc[t.dataset.exc] = v;
          const vals = { excellence_emoji: exc.emoji, excellence_label: exc.label };
          if (T.setup) await saveSetup(vals);
          else if (T.group) await run(sb.from('sup_groups').update(vals).eq('id', T.group.id));
          else {
            await run(sb.from('app_settings').upsert({ key: 'sup_excellence', value: { emoji: exc.emoji, label: exc.label }, description: 'رمز التميز واسمه لمجموعات المشرفات على الإعدادات العامة', updated_at: new Date().toISOString() }, { onConflict: 'key' }));
            await run(sb.from('sup_groups').update(vals).is('symbols_course_id', null).eq('own_symbols', false));
          }
          invalidate('settings'); return toast(SAVED);
        }
        const r = t.closest('[data-ms]');
        if (r && t.dataset.f) {
          const v = t.value.trim(); if (!v) return toast('لا يكون فارغًا', 'warn');
          await run(sb.from(TB).update({ [t.dataset.f]: v }).eq('id', r.dataset.ms)); C[t.dataset.f] = v; return toast(SAVED);
        }
        const tr = t.closest('tr[data-g]'); if (!tr) return; const g = lines.find(x => x.id === tr.dataset.g);
        let patch;
        if (t.dataset.gc === 'challenge_enabled') patch = { challenge_enabled: t.checked };
        else if (t.dataset.gc === 'challenge_day') patch = { challenge_day: +t.value };
        else if (t.dataset.chlweek) { const wk = [...tr.querySelectorAll('[data-chlweek]')].filter(x => x.checked).map(x => +x.dataset.chlweek); patch = { challenge_weeks: wk.length ? wk : null }; }
        if (!patch) return;
        if (one) { await saveSetup(patch); groups.forEach(x => Object.assign(x, { challenge_enabled: g.challenge_enabled, challenge_day: g.challenge_day, challenge_weeks: g.challenge_weeks }, patch)); }
        else await run(sb.from('sup_groups').update(patch).eq('id', g.id));
        Object.assign(g, patch); toast(one ? SAVED : 'تم الحفظ'); paint();
      } catch (err) { toastError(err); }
    });
    paint();
  }

  // ------------------------------------------------ قوائم المعلمات المنسدلة
  async function teacherFields(p) {
    const draw = () => teacherFieldsPane(fresh(p), { admin: true, setup: T.setup, course: T.info, saveSetup, redraw: () => { touch('symbols'); return draw().catch(toastError); } });
    await draw();
  }

  await pick(query.group ? 'g:' + query.group : query.course && query.course !== 'general' ? 'c:' + query.course : query.course === 'general' || query.open ? 'gen' : '', query.open);
}
