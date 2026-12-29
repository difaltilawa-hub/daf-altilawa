// رفع تقارير المعلمات للدورات السابقة: يقرأ رموز النسخ والتسجيل ويعبّي القائمة المنسدلة الثانية لكل فترات المعلمة مرة واحدة (تحديث 090)
// لا يلمس القائمة الأولى (تأتي من تقارير المشرفات)، ولا الملاحظات، ولا علامة «عليها نسخ».
import { sb, run, rpc, fetchAll, getCourses, getFieldOptions, getCourseSetups, getSettings, settingsWith, optionsForCourse, canEdit, isAdmin, invalidate } from '../db.js';
import { esc, options, toast, toastError, confirmDialog, arCompare } from '../ui.js';
import { plainName } from '../normalize.js';
import { ORDINALS } from '../constants.js';
import { periodOrder, studentsText, periodsText } from '../bycourse.js';
import { isWithdrawn } from '../withdrawn.js';
import { parseTeacherReport, splitPeriods, guessMeaning, resolveTokens, matchRows, periodTitle } from '../teacherreport.js';

const SAVED = 'dt_teacher_report_symbols'; // معاني الرموز التي اختارتها، بنص الخيار لأن لكل دورة نسختها من الخيارات
const remembered = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };
const need090 = e => /PGRST202|42883/.test(e.raw?.code || '') ? new Error('نفّذي ملف التحديث 090_teacher_reports.sql في Supabase أولًا، ثم احفظي مرة ثانية. ما لصقتِه باقٍ هنا.') : e;
const optional = q => q.catch(() => []);

export async function render(el, { query }) {
  if (!canEdit('teacher_evals')) { el.innerHTML = '<div class="alert err">رفع تقارير المعلمات ليس ضمن صلاحيات حسابك.</div>'; return; }
  invalidate('courses', 'field_options', 'settings', 'course_setups');
  const [courses, allOpts, setups, settings, allPeriods, aliases] = await Promise.all([getCourses(), getFieldOptions(), getCourseSetups(), getSettings(),
    fetchAll(() => sb.from('teacher_periods').select('id, name, time_text, sort_order, course_id, teacher_id, teachers(full_name)').order('id')),
    optional(fetchAll(() => sb.from('student_aliases').select('id, student_id, alias').order('id')))]);
  const canAdd = canEdit('teachers'); // إضافة طالبة للفترة من نفس الصفحة
  const st = { course: courses.some(c => c.id === query.course) ? query.course : '', teacher: query.teacher || '', meet: 1 };
  let periods = [], opts = [], f2 = '', roster = [], ps = [], evals = new Map(), texts = new Map(), parsed = null, meaning = new Map(), picks = new Map(), vals = new Map(), done = null;

  el.innerHTML = `
    <div class="page-head"><div><h1>📥 رفع تقارير المعلمات السابقة</h1><div class="sub">الصقي تقارير لقاء واحد لكل فترات المعلمة، فيعبّي الموقع القائمة المنسدلة الثانية من رمز النسخ ورمز المايك</div></div>
      <div class="actions"><a class="btn ghost" href="#/teachers">المعلمات</a>${canEdit('old_reports') ? '<a class="btn ghost" href="#/import-reports">تقارير المشرفات القديمة</a>' : ''}</div></div>
    <div class="card"><div class="filters" style="margin-bottom:0">
      <div><label for="it-course">الدورة</label><select id="it-course">${options([...courses].reverse(), st.course, { empty: '— اختاري الدورة —' })}</select></div>
      <div class="grow"><label for="it-teacher">المعلمة</label><select id="it-teacher"></select></div>
      <div><label for="it-meet">اللقاء</label><select id="it-meet"></select></div></div></div>
    <div id="it-work"></div>`;
  const $ = s => el.querySelector(s), work = $('#it-work');
  const course = () => courses.find(c => c.id === st.course), weeks = () => Math.max(1, course()?.weeks_count || 5), total = () => weeks() * 2;
  const slot = n => ({ week: Math.ceil(n / 2), m: n % 2 ? 1 : 2 });
  const meetName = n => `اللقاء ${ORDINALS[n - 1] || n}`;
  const optOf = id => allOpts.find(o => o.id === id), nameOf = sid => roster.find(e => e.student_id === sid)?.full_name || '';
  const savedOpt = (p, n = st.meet) => { const { week, m } = slot(n); return evals.get(`${p?.id}|${week}`)?.[`m${m}_opt2_id`] || ''; };
  const filled = n => ps.some(p => savedOpt(p, n));
  const dirty = () => [...texts.values()].some(t => t.trim()) && !done;

  function drawTeachers() {
    const by = new Map(); for (const p of allPeriods) if (p.course_id === st.course) by.set(p.teacher_id, p.teachers?.full_name || '');
    const list = [...by].map(([id, name]) => ({ id, name })).sort((a, b) => arCompare(a.name, b.name));
    if (!by.has(st.teacher)) st.teacher = list.length === 1 ? list[0].id : '';
    $('#it-teacher').innerHTML = !st.course ? '<option value="">اختاري الدورة أولًا</option>' : list.length ? options(list, st.teacher, { empty: '— اختاري المعلمة —' }) : '<option value="">لا توجد فترات في هذه الدورة</option>';
    return list.length;
  }
  function drawMeets() {
    const N = total(); if (st.meet >= N) st.meet = 1;
    $('#it-meet').innerHTML = !periods.length ? '' : Array.from({ length: N }, (_, i) => i + 1).map(n => { const s = slot(n);
      return `<option value="${n}" ${n === st.meet ? 'selected' : ''} ${n === N && N > 1 ? 'disabled' : ''}>${meetName(n)} — الأسبوع ${s.week}${n === N && N > 1 ? ' (الأخير: القائمة الأولى فقط)' : filled(n) ? ' ✓' : ''}</option>`; }).join('');
  }
  const reset = () => { texts = new Map(); parsed = null; picks = new Map(); vals = new Map(); done = null; };

  let turn = 0;
  async function load() {
    const mine = ++turn, any = drawTeachers(); reset(); periods = []; drawMeets();
    if (!st.course) { work.innerHTML = ''; return; }
    if (!st.teacher) { work.innerHTML = any ? '' : `<div class="alert warn">لا توجد فترات للمعلمات في «${esc(course().name)}». أضيفي المعلمة وفتراتها وطالباتها أولًا من <a href="#/teachers">صفحة المعلمات</a>، ثم ارجعي هنا.</div>`; return; }
    work.innerHTML = '<div class="loader"></div>';
    const list = allPeriods.filter(p => p.course_id === st.course && p.teacher_id === st.teacher).sort(periodOrder);
    const [r, rows] = await Promise.all([
      fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status').eq('course_id', st.course).order('student_id')), loadRows(list)]);
    if (mine !== turn) return; // اختارت غيرها أثناء التحميل
    periods = list; roster = r.map(e => ({ ...e, full_name: plainName(e.full_name) })).sort((a, b) => arCompare(a.full_name, b.full_name)); ({ ps, evals } = rows);
    opts = optionsForCourse(allOpts, setups, st.course).filter(o => o.field_no === 2 && o.is_active); f2 = settingsWith(settings, setups, st.course).teacher_field2_name || 'القائمة 2';
    drawMeets(); draw();
  }
  async function loadRows(list) {
    const rows = await fetchAll(() => sb.from('period_students').select('id, student_id, period_id').in('period_id', list.map(p => p.id)).order('id')), map = new Map();
    for (let i = 0; i < rows.length; i += 150) for (const w of await fetchAll(() => sb.from('teacher_week_evals').select('id, period_student_id, week_no, m1_opt2_id, m2_opt2_id').in('period_student_id', rows.slice(i, i + 150).map(x => x.id)).order('id'))) map.set(`${w.period_student_id}|${w.week_no}`, w);
    return { ps: rows, evals: map };
  }

  function draw() {
    if (!opts.length) { work.innerHTML = `<div class="alert warn">القائمة المنسدلة الثانية ليس فيها خيارات لهذه الدورة. ${isAdmin() ? `أضيفيها من <a href="#/settings?tab=teacherFields${setups.some(x => x.course_id === st.course) ? '&course=' + st.course : ''}">الإعدادات ← قوائم المعلمات</a>، ثم ارجعي هنا.` : 'اطلبي من المديرة إضافتها.'}</div>`; return; }
    work.innerHTML = `<div class="card"><div class="card-head"><h2>${meetName(st.meet)} <small class="muted">— الأسبوع ${slot(st.meet).week}، ${periodsText(periods.length)}</small></h2></div>
      <div class="muted" style="margin-bottom:.8rem">الصقي تقرير كل فترة في مربعها كما هو. وإذا كانت كل الفترات في رسالة واحدة وفوق كل فترة عنوانها (الفترة الأولى، الفترة الثانية…)، فالصقيها كلها في أي مربع ويوزّعها الموقع.</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:.9rem">${periods.map(p => `<div class="field" style="margin:0"><label for="it-t-${p.id}">${esc(p.name)}${p.time_text ? ` <small class="muted">${esc(p.time_text)}</small>` : ''} <span class="badge grey">${studentsText(ps.filter(x => x.period_id === p.id && !gone(x.student_id)).length)}</span></label>
        <textarea id="it-t-${p.id}" data-text="${p.id}" rows="8" placeholder="1. اسم الطالبة 📝🎤">${esc(texts.get(p.id) || '')}</textarea></div>`).join('')}</div>
      <button type="button" class="btn" id="it-read" style="margin-top:.8rem">قراءة التقارير</button></div><div id="it-res"></div>`;
    if (parsed) drawResult();
  }
  const gone = sid => { const e = roster.find(x => x.student_id === sid); return !e || isWithdrawn(e); };

  function read() {
    for (const [id, t] of [...texts]) {
      const parts = splitPeriods(t, periods); if (!parts) continue;
      const clash = [...parts.keys()].some(k => k !== id && texts.get(k)?.trim());
      if (clash) { toast('في أحد المربعات أكثر من فترة، ومربع فترة منها مكتوب فيه أيضًا. خلّي كل فترة في مكان واحد.', 'warn', 7000); return; }
      texts.delete(id); for (const [k, v] of parts) texts.set(k, v);
    }
    picks = new Map(); vals = new Map(); done = null; parsed = [];
    const pool = l => l.map(e => ({ id: e.student_id, full_name: e.full_name, student_no: e.student_no }));
    for (const p of periods) {
      const t = texts.get(p.id); if (!t?.trim()) continue;
      const r = parseTeacherReport(t), here = new Set(ps.filter(x => x.period_id === p.id).map(x => x.student_id)), m = matchRows(r.rows, pool(roster.filter(e => here.has(e.student_id))), pool(roster), aliases);
      const rows = [], unread = [...r.unread];
      r.rows.forEach((x, i) => { if (m[i].kind === 'new' && !x.numbered && !x.tokens.length) return unread.push(x.name); rows.push({ ...x, kind: m[i].kind, key: `${p.id}|${i}`, p }); picks.set(`${p.id}|${i}`, m[i].sid); });
      const titles = t.split('\n').map(periodTitle).filter(Boolean);
      parsed.push({ p, rows, unread, titles });
    }
    if (!parsed.length) { parsed = null; toast('الصقي تقرير فترة واحدة على الأقل', 'warn'); return; }
    const syms = new Set(parsed.flatMap(x => x.rows.flatMap(r => r.tokens))), mem = remembered();
    meaning = new Map([...syms].map(s => { const l = mem[s], o = l && opts.find(x => x.label === l); return [s, l === '' ? '' : o ? o.id : guessMeaning(s, opts)]; }));
    draw(); $('#it-res').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  /** ما سيُحفظ لسطر: { sid, place: سجلها في الفترة, add: تُضاف للفترة, opt, clash, was } */
  function plan(r) {
    const sid = picks.get(r.key) || '', mine = ps.filter(x => x.student_id === sid), place = mine.find(x => x.period_id === r.p.id) || mine[0] || null;
    const { opt, clash } = resolveTokens(r.tokens, meaning, opts), hand = vals.get(r.key);
    return { sid, place, add: !!sid && !place, opt: hand ?? opt, hand: hand !== undefined, clash: hand === undefined && clash, was: place ? savedOpt(place) : '' };
  }
  const chip = o => o ? `<span class="badge" style="background:${o.color}22;color:${o.color};border:1px solid ${o.color}55">${esc(o.label)}</span>` : '';

  function drawResult() {
    const box = $('#it-res'), all = parsed.flatMap(x => x.rows), count = new Map(), plans = new Map(all.map(r => [r.key, plan(r)]));
    for (const r of all) for (const t of new Set(r.tokens)) count.set(t, (count.get(t) || 0) + 1);
    const times = new Map(); for (const x of plans.values()) if (x.sid) times.set(x.sid, (times.get(x.sid) || 0) + 1);
    const twice = [...times].filter(([, n]) => n > 1).map(([s]) => s), ask = [...meaning].filter(([, v]) => v === null).map(([s]) => s);
    const ready = all.filter(r => { const x = plans.get(r.key); return x.sid && x.opt && (x.place || canAdd); }), adding = ready.filter(r => plans.get(r.key).add);
    const change = ready.filter(r => { const x = plans.get(r.key); return x.was && x.was !== x.opt; });
    const syms = [...count].sort((a, b) => (meaning.get(a[0]) === '' ? 1 : 0) - (meaning.get(b[0]) === '' ? 1 : 0) || b[1] - a[1]);
    const rowHtml = (r, i) => { const x = plans.get(r.key), here = new Set(ps.filter(y => y.period_id === r.p.id).map(y => y.student_id));
      const o = e => `<option value="${e.student_id}" ${e.student_id === x.sid ? 'selected' : ''}>${esc(e.full_name)}</option>`, note = [];
      if (twice.includes(x.sid)) note.push('<span class="badge err">مختارة في أكثر من سطر</span>');
      if (r.kind === 'dup' && !x.sid) note.push('<span class="badge err">الاسم مكرر في التقرير</span>');
      else if (!x.sid) note.push('<span class="badge err">ما لقيت اسمها</span>');
      else if (r.kind === 'review') note.push('<span class="badge warn" data-check>تأكدي من الاسم</span>');
      if (x.place && x.place.period_id !== r.p.id) note.push(`<span class="badge warn">مسجّلة في ${esc(periods.find(p => p.id === x.place.period_id).name)}، ويُحفظ لها هناك</span>`);
      if (x.add) note.push(`<span class="badge warn">${canAdd ? 'ليست في فترات المعلمة، وتُضاف لهذه الفترة عند الحفظ' : 'ليست في فترات المعلمة، ولن يُحفظ لها'}</span>`);
      if (x.sid && gone(x.sid)) note.push('<span class="badge grey">منسحبة</span>');
      if (x.clash) note.push('<span class="badge warn">رموزها لها معنيان، اختاري لها</span>');
      if (x.was && x.was !== x.opt) note.push(`<small class="muted">${x.opt ? 'كان' : 'محفوظ من قبل ويبقى'}: ${esc(optOf(x.was)?.label || '')}</small>`);
      const c = optOf(x.opt);
      return `<tr data-key="${r.key}" class="${x.sid ? '' : 'ir-skip'}"><td class="num muted">${i + 1}</td><td>${esc(r.name)}</td>
        <td><select data-pick aria-label="${esc('الطالبة: ' + r.name)}"><option value="">— تجاهل هذا السطر —</option><optgroup label="${esc(r.p.name)}">${roster.filter(e => here.has(e.student_id)).map(o).join('')}</optgroup><optgroup label="باقي طالبات الدورة">${roster.filter(e => !here.has(e.student_id)).map(o).join('')}</optgroup></select></td>
        <td style="font-size:1.15rem;white-space:nowrap">${esc(r.tokens.join(' ')) || '—'}</td>
        <td><select data-val aria-label="${esc(f2 + ': ' + r.name)}" ${c ? `style="background:${c.color}22;border-color:${c.color};color:${c.color};font-weight:600"` : ''}><option value="">— فارغة —</option>${opts.map(y => `<option value="${y.id}" ${y.id === x.opt ? 'selected' : ''}>${esc(y.label)}</option>`).join('')}</select></td>
        <td style="text-align:start">${note.join(' ')}</td></tr>`; };
    const missing = p => { const got = new Set([...plans.values()].map(x => x.sid)); return ps.filter(x => x.period_id === p.id && !got.has(x.student_id) && !gone(x.student_id)).map(x => nameOf(x.student_id)).sort(arCompare); };
    box.innerHTML = `<div class="card" style="margin-top:1rem">
      <h3>معنى كل رمز</h3><div class="muted" style="margin-bottom:.5rem">اختاري لكل رمز ما يقابله في «${esc(f2)}». من عندها رمز النسخ مع المايك أو بدونه تُحسب على النسخ. اختيارك يبقى محفوظًا للقاءات القادمة.</div>
      ${syms.length ? `<div class="ir-legend" id="it-syms" style="gap:.6rem">${syms.map(([s, n]) => `<label style="display:inline-flex;align-items:center;gap:.4rem;border:1px ${meaning.get(s) === null ? 'dashed var(--rose-600)' : 'solid var(--rose-200)'};border-radius:12px;padding:.3rem .6rem;${meaning.get(s) === '' ? 'opacity:.75' : ''}"><span style="font-size:1.4rem">${esc(s)}</span><small class="muted">${n}</small>
        <select data-sym="${esc(s)}" style="width:auto">${meaning.get(s) === null ? '<option value="?" selected disabled>— اختاري —</option>' : ''}<option value="" ${meaning.get(s) === '' ? 'selected' : ''}>يُتجاهل</option>${opts.map(o => `<option value="${o.id}" ${meaning.get(s) === o.id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`).join('')}</div>` : '<div class="alert warn">ما لقيت رموزًا بجانب الأسماء.</div>'}
      ${parsed.map(({ p, rows, unread, titles }) => { const m = missing(p), n = [...new Set(rows.map(r => plans.get(r.key).opt).filter(Boolean))].map(id => `${chip(optOf(id))} ${rows.filter(r => plans.get(r.key).opt === id && plans.get(r.key).sid).length}`);
        const empty = rows.filter(r => plans.get(r.key).sid && !plans.get(r.key).opt), blank = empty.length, other = titles.length === 1 ? splitTo(titles[0], p) : null;
        return `<section data-period="${p.id}"><h3 style="margin:1.4rem 0 .4rem">${esc(p.name)} <small class="muted">— ${studentsText(rows.length)} في التقرير</small></h3>
          ${other ? `<div class="alert warn">عنوان التقرير «الفترة ${esc(titles[0])}»، وهذا مربع «${esc(p.name)}». تأكدي أنه في مكانه الصحيح.</div>` : ''}
          <div style="margin-bottom:.4rem">${[...n, blank ? `<span class="badge grey">فارغة</span> ${blank}` : ''].filter(Boolean).join(' · ')}</div>
          <div class="table-wrap"><table class="ir-prev"><thead><tr><th class="num">#</th><th>الاسم في التقرير</th><th>الطالبة</th><th>الرموز</th><th>${esc(f2)}</th><th></th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>
          ${blank ? `<div class="alert warn" data-blank style="margin-top:.6rem"><b>ما عندها رمز نسخ ولا مايك، وتبقى خانتها فارغة (${blank}):</b> ${empty.map(r => `${esc(nameOf(plans.get(r.key).sid))} ${esc(r.tokens.join(''))}`).join('، ')}. إذا كانت حضرت، فاختاري لها من سطرها.</div>` : ''}
          ${m.length ? `<div class="alert" data-missing style="margin-top:.6rem"><b>من طالبات الفترة وليست في التقرير (${m.length}):</b> ${m.map(esc).join('، ')}</div>` : ''}
          ${unread.length ? `<div class="muted" style="margin-top:.4rem">أسطر لم تُحسب أسماء: ${unread.map(esc).join('، ')}</div>` : ''}</section>`; }).join('')}
      <div style="margin-top:1rem;display:flex;gap:.6rem;align-items:center;flex-wrap:wrap"><button type="button" class="btn" id="it-save" ${!ready.length || ask.length || twice.length ? 'disabled' : ''}>💾 حفظ ${meetName(st.meet)} (${studentsText(ready.length)})</button>
        <span class="muted">${ask.length ? `اختاري معنى ${ask.map(esc).join(' ')} أولًا.` : twice.length ? `صحّحي الأسماء المكررة أولًا: ${twice.map(s => esc(nameOf(s))).join('، ')}.` : 'الخانات الفارغة لا تغيّر شيئًا محفوظًا، والقائمة الأولى لا تتأثر.'}</span></div>
      <div id="it-done"></div></div>`;
    if (done) $('#it-done').innerHTML = doneHtml();
    box.querySelector('#it-save').addEventListener('click', e => save(e.currentTarget, ready.map(r => ({ r, x: plans.get(r.key) })), adding.length, change.length));
  }
  /** العنوان يخص فترة أخرى من فترات المعلمة؟ */
  const splitTo = (title, p) => { const fake = splitPeriods(`الفترة ${title}\nالفترة ${title === '99' ? '98' : '99'}`, [...periods, ...Array(99 - periods.length).fill(0).map((_, i) => ({ id: 'x' + i, name: '-' + i }))]); const id = fake && [...fake.keys()][0]; return id && id !== p.id && periods.some(x => x.id === id) ? id : null; };
  const doneHtml = () => { const next = st.meet + 1 < total() ? st.meet + 1 : 0;
    return `<div class="alert ok" style="margin-top:.8rem">تم حفظ ${meetName(st.meet)} لـ ${studentsText(done)} ✅ <a href="#/teacher/${st.teacher}?course=${st.course}&week=${slot(st.meet).week}">فتح صفحة المعلمة للتأكد</a>${next ? ` <button type="button" class="btn sm" id="it-next">الانتقال إلى ${meetName(next)}</button>` : '<br>انتهت لقاءات هذه المعلمة. اللقاء الأخير للقائمة الأولى فقط.'}</div>`; };

  async function save(btn, list, adding, change) {
    const msg = [adding ? `تُضاف ${studentsText(adding)} إلى فترات المعلمة.` : '', change ? `${studentsText(change)} لها اختيار محفوظ مختلف، وسيُستبدل.` : ''].filter(Boolean).join(' ');
    if (msg && !(await confirmDialog(`${msg} متابعة؟`, { confirmText: 'حفظ' }))) return;
    btn.disabled = true; const { week, m } = slot(st.meet);
    try {
      const add = list.filter(({ x }) => x.add);
      if (add.length) for (const row of await run(sb.from('period_students').insert(add.map(({ r, x }) => ({ period_id: r.p.id, student_id: x.sid, course_id: st.course }))).select('id, student_id, period_id'))) { ps.push(row); }
      const rows = list.map(({ r, x }) => ({ ps: (x.place || ps.find(y => y.student_id === x.sid && y.period_id === r.p.id)).id, opt: x.opt }));
      const n = await rpc('teacher_import_list2', { p_course: st.course, p_week: week, p_meeting: m, p_rows: rows }).catch(e => { throw need090(e); });
      for (const x of rows) { const k = `${x.ps}|${week}`; evals.set(k, { ...evals.get(k), [`m${m}_opt2_id`]: x.opt }); }
      done = n; toast(`تم حفظ ${meetName(st.meet)}`); drawMeets(); drawResult(); $('#it-done').scrollIntoView({ block: 'nearest' });
    } catch (err) { toastError(err); drawResult(); }
  }

  const leave = async () => !dirty() || confirmDialog('ما حفظتِ التقارير التي لصقتِها. تبغين تتركينها؟', { confirmText: 'نعم، اتركيها' });
  $('#it-course').addEventListener('change', async e => { if (!(await leave())) { e.target.value = st.course; return; } st.course = e.target.value; st.teacher = ''; st.meet = 1; load().catch(fail); });
  $('#it-teacher').addEventListener('change', async e => { if (!(await leave())) { e.target.value = st.teacher; return; } st.teacher = e.target.value; load().catch(fail); });
  // تغيير اللقاء قبل الحفظ يُبقي ما لصقته، فقد تختار اللقاء بعد اللصق
  $('#it-meet').addEventListener('change', e => { st.meet = +e.target.value; if (done) reset(); draw(); });
  const fail = err => { work.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; };
  work.addEventListener('input', e => { const id = e.target.dataset.text; if (id) { texts.set(id, e.target.value); done = null; } });
  work.addEventListener('change', e => {
    const t = e.target, key = t.closest('[data-key]')?.dataset.key, at = t.matches('[data-sym]') ? `[data-sym="${t.dataset.sym}"]` : key ? `[data-key="${key}"] [${t.matches('[data-pick]') ? 'data-pick' : 'data-val'}]` : '';
    if (!at) return; done = null;
    if (t.matches('[data-sym]')) { meaning.set(t.dataset.sym, t.value); try { localStorage.setItem(SAVED, JSON.stringify({ ...remembered(), [t.dataset.sym]: optOf(t.value)?.label || '' })); } catch { /* تخزين المتصفح مقفل */ } }
    else if (t.matches('[data-pick]')) { picks.set(key, t.value); const r = parsed.flatMap(x => x.rows).find(x => x.key === key); r.kind = 'match'; }
    else vals.set(key, t.value);
    drawResult(); $(at)?.focus({ preventScroll: true });
  });
  work.addEventListener('click', e => {
    if (e.target.closest('#it-read')) read();
    if (e.target.closest('#it-next')) { st.meet++; reset(); drawMeets(); draw(); el.scrollIntoView(); $('[data-text]')?.focus({ preventScroll: true }); }
  });
  await load();
}
