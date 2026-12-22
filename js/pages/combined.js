// الصفحات المجمّعة (تحديث 031): طالبات عدة معلمات أو فترات في مكان واحد — للإدارة فقط، للاطلاع والتصنيف
import { sb, run, rpc, fetchAll, getCourses, getFieldOptions, getSettings, getLevels, currentCourseOf, isAdmin, invalidate } from '../db.js';
import { esc, options, emptyState, formModal, toast, toastError, confirmDialog, arCompare, debounce } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName, plainName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';
import { optionChip } from './teacher.js';

const MEET = [['m1', 'اللقاء الأول'], ['m2', 'اللقاء الثاني']];
const periodName = p => p.name + (p.time_text ? ` (${p.time_text})` : '');
const COPY = '<span class="badge cb-copy">✍️ عليها نسخ</span>';

/** نافذة إنشاء/تعديل صفحة مجمّعة */
export async function openCombinedForm(cp, onSaved) {
  invalidate('courses');
  const [courses, teachers, periods] = await Promise.all([getCourses(),
    run(sb.from('teachers').select('id, full_name, is_active')),
    fetchAll(() => sb.from('teacher_periods').select('id, teacher_id, course_id, name, time_text, sort_order, period_students(count)').order('sort_order').order('name').order('id'))]);
  if (!courses.length) return toast('أنشئي دورة أولًا', 'warn');
  const items = cp?.combined_page_items || [];
  const selT = new Set(items.map(i => i.teacher_id).filter(Boolean)), selP = new Set(items.map(i => i.period_id).filter(Boolean));
  const count = p => p.period_students?.[0]?.count || 0;
  const picker = cid => {
    const list = teachers.map(t => ({ t, ps: periods.filter(p => p.course_id === cid && p.teacher_id === t.id) }))
      .filter(x => x.ps.length).sort((a, b) => arCompare(a.t.full_name, b.t.full_name));
    return list.length ? list.map(({ t, ps }) => `<div class="cb-pick" data-t="${t.id}">
        <label class="cb-all"><input type="checkbox" data-all ${selT.has(t.id) ? 'checked' : ''}> <b>${esc(t.full_name)}</b> <small class="muted">— كل فتراتها، وأي فترة تنضاف لها بعدين</small></label>
        <div class="cb-ps">${ps.map(p => `<label><input type="checkbox" data-p="${p.id}" ${selT.has(t.id) || selP.has(p.id) ? 'checked' : ''} ${selT.has(t.id) ? 'disabled' : ''}> ${esc(periodName(p))} <span class="badge grey">${count(p)} طالبة</span></label>`).join('')}</div></div>`).join('')
      : '<div class="alert warn">لا توجد فترات للمعلمات في هذه الدورة. اختاري دورة ثانية، أو أضيفي الفترات من صفحة المعلمة.</div>';
  };
  formModal({
    title: cp ? 'تعديل الصفحة المجمّعة' : 'إنشاء صفحة مجمّعة', wide: true,
    fields: `<div class="form-grid"><div class="field"><label>اسم الصفحة *</label><input name="name" required maxlength="120" value="${esc(cp?.name)}" placeholder="مثال: كل طالبات الدورة"></div>
      <div class="field"><label>الدورة</label><select name="course">${options([...courses].reverse(), cp?.course_id || currentCourseOf(courses).id)}</select></div></div>
      <div class="field"><label>المعلمات والفترات *</label><div id="cb-picks">${picker(cp?.course_id || currentCourseOf(courses).id)}</div></div>`,
    onOpen: form => {
      form.course.addEventListener('change', () => { form.querySelector('#cb-picks').innerHTML = picker(form.course.value); });
      form.addEventListener('change', e => {
        if (!e.target.matches('[data-all]')) return;
        e.target.closest('.cb-pick').querySelectorAll('[data-p]').forEach(c => { c.checked = e.target.checked; c.disabled = e.target.checked; });
      });
    },
    onSubmit: async (d, form) => {
      if (!d.name.trim()) throw new Error('اكتبي اسم الصفحة');
      const ts = [...form.querySelectorAll('[data-all]:checked')].map(c => c.closest('.cb-pick').dataset.t);
      const ps = [...form.querySelectorAll('[data-p]:checked:not(:disabled)')].map(c => c.dataset.p);
      if (!ts.length && !ps.length) throw new Error('اختاري معلمة أو فترة واحدة على الأقل');
      const id = await rpc('save_combined_page', { p_id: cp?.id || null, p_name: d.name.trim(), p_course: d.course, p_teachers: ts, p_periods: ps });
      toast(cp ? 'تم حفظ الصفحة' : 'تم إنشاء الصفحة');
      onSaved && onSaved(id);
    },
  });
}

/** بطاقة الصفحات المجمّعة أعلى قسم المعلمات */
export async function mountCombinedList(box) {
  let list;
  try { list = await run(sb.from('combined_pages').select('*, courses(name), combined_page_items(teacher_id, period_id, teachers(full_name), teacher_periods(name, teachers(full_name)))').order('created_at', { ascending: false })); }
  catch (e) {
    const missing = ['42P01', 'PGRST205', 'PGRST200'].includes(e.raw?.code);
    box.innerHTML = `<div class="alert warn">${missing ? 'لتفعيل «الصفحات المجمّعة» نفّذي ملف التحديث <b>031_combined_pages.sql</b> في Supabase.' : esc(e.message)}</div>`; return;
  }
  if (!box.isConnected) return;
  const desc = cp => cp.combined_page_items.map(i => i.teachers ? i.teachers.full_name : `${i.teacher_periods?.teachers?.full_name || ''} / ${i.teacher_periods?.name || ''}`).sort(arCompare).join('، ');
  box.innerHTML = `<div class="card" id="cb-card"><div class="card-head"><h3>📋 الصفحات المجمّعة <small class="muted">— للإدارة فقط</small></h3><div class="actions"><button class="btn" id="cb-new">${icon('plus')} إنشاء صفحة مجمّعة</button></div></div>
    ${list.length ? `<div class="cb-list">${list.map(cp => `<a class="cb-item" href="#/combined/${cp.id}"><b>${esc(cp.name)}</b><small class="muted">${esc(cp.courses?.name)}</small><small>${esc(desc(cp)) || 'لا توجد فترات'}</small></a>`).join('')}</div>`
      : '<div class="muted">اجمعي طالبات أكثر من معلمة أو فترة في صفحة وحدة، وصنّفيهن حسب المستوى والتقييم.</div>'}</div>`;
  box.querySelector('#cb-new').addEventListener('click', () => openCombinedForm(null, id => { location.hash = `#/combined/${id}`; }).catch(toastError));
}

export async function render(el, { id, query = {} }) {
  if (!isAdmin()) { el.innerHTML = '<div class="alert err">هذه الصفحة للإدارة فقط</div>'; return; }
  invalidate('courses');
  const [found, courses, allOpts, settings, levels] = await Promise.all([
    run(sb.from('combined_pages').select('*, combined_page_items(teacher_id, period_id)').eq('id', id)), getCourses(), getFieldOptions(), getSettings(), getLevels(true)]);
  const cp = found[0];
  if (!cp) { el.innerHTML = '<div class="alert err">الصفحة المجمّعة غير موجودة. <a href="#/teachers">العودة للمعلمات</a></div>'; return; }
  const course = courses.find(c => c.id === cp.course_id);
  const f1 = settings.teacher_field1_name || 'القائمة 1', f2 = settings.teacher_field2_name || 'القائمة 2';
  const optOf = new Map(allOpts.map(o => [o.id, o]));
  const opts = n => allOpts.filter(o => o.field_no === n).map(o => ({ id: o.id, name: o.label }));

  const itT = new Set(cp.combined_page_items.map(i => i.teacher_id).filter(Boolean)), itP = new Set(cp.combined_page_items.map(i => i.period_id).filter(Boolean));
  const [coursePeriods, enr] = await Promise.all([
    run(sb.from('teacher_periods').select('id, teacher_id, name, time_text, teachers(full_name)').eq('course_id', cp.course_id).order('sort_order').order('name')),
    fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status, current_level_id, current_level_name').eq('course_id', cp.course_id).order('student_id')),
  ]);
  const periods = coursePeriods.filter(p => itT.has(p.teacher_id) || itP.has(p.id));
  const pOf = new Map(periods.map(p => [p.id, p])), eOf = new Map(enr.map(e => [e.student_id, { ...e, full_name: plainName(e.full_name) }]));
  const pids = periods.map(p => p.id);
  const [ps, evs] = pids.length ? await Promise.all([
    fetchAll(() => sb.from('period_students').select('id, student_id, period_id').in('period_id', pids).order('id')),
    fetchAll(() => sb.from('teacher_week_evals').select('*').eq('course_id', cp.course_id).order('id')),
  ]) : [[], []];
  const evals = new Map(evs.map(w => [`${w.period_student_id}|${w.week_no}`, w]));
  const rows = ps.map(r => ({ ...r, e: eOf.get(r.student_id) || {}, p: pOf.get(r.period_id), norm: normalizeName(eOf.get(r.student_id)?.full_name || '') }))
    .sort((a, b) => arCompare(a.e.full_name, b.e.full_name) || arCompare(a.p.teachers?.full_name, b.p.teachers?.full_name));
  const psIds = new Set(ps.map(r => r.id));
  const WEEKS = Math.max(1, course?.weeks_count || 5, ...evs.filter(w => psIds.has(w.period_student_id)).map(w => w.week_no));
  const teachers = [...new Map(periods.map(p => [p.teacher_id, { id: p.teacher_id, name: p.teachers?.full_name || '—' }])).values()].sort((a, b) => arCompare(a.name, b.name));

  // التصنيف يبقى محفوظًا عند فتح ملف طالبة ثم الرجوع
  const KEY = `cb_f_${id}`, BLANK = { q: '', level: '', teacher: '', period: '', o1: '', o2: '', copy: '', week: '' };
  let state = { ...BLANK };
  try { state = { ...BLANK, ...JSON.parse(sessionStorage.getItem(KEY) || '{}') }; } catch { /* تجاهل */ }
  const valid = { level: levels, teacher: teachers, period: periods, o1: opts(1), o2: opts(2) };
  for (const k in valid) if (state[k] && !valid[k].some(x => x.id === state[k])) state[k] = '';
  if (+state.week > WEEKS) state.week = '';

  const marking = () => !!(state.o1 || state.o2 || state.copy);
  const has = (v, m) => !!v && !!(v[m + '_opt1_id'] || v[m + '_opt2_id'] || v[m + '_copy'] || (v[m + '_note'] || '').trim());
  /** هل اللقاء نفسه يحقق كل خيارات التقييم المختارة؟ */
  const hit = (v, m) => !!v && (!state.o1 || v[m + '_opt1_id'] === state.o1) && (!state.o2 || v[m + '_opt2_id'] === state.o2) && (!state.copy || !!v[m + '_copy']);
  /** اللقاءات المعروضة لكل طالبة: المطابقة للتصنيف، أو كل المسجّل إذا لم يُختر تقييم */
  const entriesOf = r => {
    const out = [];
    for (const w of state.week ? [+state.week] : Array.from({ length: WEEKS }, (_, i) => i + 1)) {
      const v = evals.get(`${r.id}|${w}`);
      for (const [m, l] of MEET) if (marking() ? hit(v, m) : has(v, m)) out.push({ w, m, l, v });
    }
    return out;
  };
  function visible() {
    const q = normalizeName(state.q);
    return rows.filter(r => (!q || r.norm.includes(q)) && (!state.level || r.e.current_level_id === state.level)
        && (!state.teacher || r.p.teacher_id === state.teacher) && (!state.period || r.period_id === state.period))
      .map(r => ({ r, list: entriesOf(r) })).filter(x => !marking() || x.list.length);
  }
  const chips = (v, m) => [v[m + '_opt1_id'] && optionChip(optOf.get(v[m + '_opt1_id'])), v[m + '_opt2_id'] && optionChip(optOf.get(v[m + '_opt2_id'])), v[m + '_copy'] && COPY].filter(Boolean).join(' ');
  const nameOf = (l, v) => l.find(x => x.id === v)?.name || '';
  const filterText = () => [state.level && nameOf(levels, state.level), state.teacher && 'المعلمة ' + nameOf(teachers, state.teacher), state.period && nameOf(periods, state.period),
    state.o1 && nameOf(opts(1), state.o1), state.o2 && nameOf(opts(2), state.o2), state.copy && 'عليها نسخ', state.q && `بحث: ${state.q}`].filter(Boolean);

  function draw() {
    sessionStorage.setItem(KEY, JSON.stringify(state));
    const list = visible(), n = new Set(list.map(x => x.r.student_id)).size, wk = +state.week, ft = filterText();
    el.querySelector('#cb-weeks').innerHTML = `<span class="muted">الأسبوع</span><button class="sg-chip cb-allw ${wk ? '' : 'active'}" data-week="">كل الأسابيع</button>${Array.from({ length: WEEKS }, (_, i) => `<button class="sg-chip ${i + 1 === wk ? 'active' : ''}" data-week="${i + 1}">${i + 1}</button>`).join('')}`;
    el.querySelector('#cb-sum').innerHTML = `<h3>${n} طالبة <small class="muted">— ${wk ? `الأسبوع ${wk}` : 'كل الأسابيع'}${ft.length ? ' — ' + esc(ft.join(' + ')) : ''}</small></h3>${ft.length ? '<button class="btn sm ghost no-print" id="cb-clear">إلغاء التصنيف</button>' : ''}`;
    const who = ({ r, list: es }, i) => `<td class="num muted">${i + 1}</td>
      <td style="min-width:130px"><a href="#/student/${r.student_id}">${esc(r.e.full_name || '—')}</a>${r.e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : ''}</td>
      <td style="min-width:120px"><a href="#/teacher/${r.p.teacher_id}?course=${cp.course_id}&period=${r.period_id}&week=${wk || es[0]?.w || 1}" title="فتح صفحة المعلمة"><b>${esc(r.p.teachers?.full_name || '—')}</b></a><br><small class="muted">${esc(periodName(r.p))}</small></td>
      <td>${esc(r.e.current_level_name || '—')}</td>`;
    const empty = c => `<tr><td colspan="${c}">${emptyState(rows.length ? 'لا توجد طالبات مطابقات لهذا التصنيف' : 'لا توجد طالبات في الفترات المختارة بعد', 'users')}</td></tr>`;
    const bs = 'border-inline-start:2px solid var(--rose-200)';
    el.querySelector('#cb-table').innerHTML = wk
      ? `<table class="tp-table"><thead><tr><th class="num" rowspan="2">#</th><th rowspan="2">الطالبة</th><th rowspan="2">المعلمة</th><th rowspan="2">المستوى</th>${MEET.map(([, l]) => `<th colspan="3" style="text-align:center;${bs}">${l}</th>`).join('')}</tr>
          <tr>${MEET.map(() => `<th style="${bs}">${esc(f1)}</th><th>${esc(f2)}</th><th>ملاحظات</th>`).join('')}</tr></thead>
          <tbody>${list.length ? list.map((x, i) => { const v = evals.get(`${x.r.id}|${wk}`) || {}; return `<tr data-ps="${x.r.id}">${who(x, i)}${MEET.map(([m]) => { const c = marking() && hit(v, m) ? 'class="cb-hit"' : '';
            return `<td ${c} style="${bs}">${optionChip(optOf.get(v[m + '_opt1_id']))}${v[m + '_copy'] ? `<br>${COPY}` : ''}</td><td ${c}>${optionChip(optOf.get(v[m + '_opt2_id']))}</td><td ${c}>${esc(v[m + '_note'])}</td>`; }).join('')}</tr>`; }).join('') : empty(10)}</tbody></table>`
      : `<table class="tp-table"><thead><tr><th class="num">#</th><th>الطالبة</th><th>المعلمة</th><th>المستوى</th><th>${marking() ? 'متى كانت؟' : 'التقييمات'}</th>${marking() ? '<th class="num">عدد المرات</th>' : ''}</tr></thead>
          <tbody>${list.length ? list.map((x, i) => `<tr data-ps="${x.r.id}">${who(x, i)}<td>${x.list.map(({ w, m, l, v }) => `<div class="cb-line"><span class="cb-when">الأسبوع ${w} · ${l}</span> ${chips(v, m)}${v[m + '_note'] ? ` <small>${esc(v[m + '_note'])}</small>` : ''}</div>`).join('') || '<span class="muted">لم تُقيَّم بعد</span>'}</td>${marking() ? `<td class="num"><b>${x.list.length}</b></td>` : ''}</tr>`).join('') : empty(marking() ? 6 : 5)}</tbody></table>`;
  }

  const sel = (k, label, list) => `<div><label>${esc(label)}</label><select data-k="${k}">${options(list, state[k], { empty: 'الكل' })}</select></div>`;
  const periodOpts = () => periods.filter(p => !state.teacher || p.teacher_id === state.teacher).map(p => ({ id: p.id, name: state.teacher ? periodName(p) : `${p.teachers?.full_name || ''} / ${periodName(p)}` }));
  const drawFilters = () => {
    el.querySelector('#cb-filters').innerHTML = `<div class="grow"><label>بحث</label><input type="search" id="cb-q" placeholder="اسم الطالبة" value="${esc(state.q)}"></div>
      ${sel('level', 'المستوى', levels)}${sel('teacher', 'المعلمة', teachers)}${sel('period', 'الفترة', periodOpts())}${sel('o1', f1, opts(1))}${sel('o2', f2, opts(2))}${sel('copy', '✍️ النسخ', [{ id: '1', name: 'عليها نسخ' }])}`;
  };
  el.innerHTML = `
    <div class="page-head"><div><h1>📋 ${esc(cp.name)}</h1><div class="sub">${esc(course?.name)} — صفحة مجمّعة للاطلاع، والتعديل من صفحة المعلمة. <a href="#/teachers">العودة للمعلمات</a></div></div>
      <div class="actions"><button class="btn ghost" id="cb-edit">${icon('edit')} تعديل الصفحة</button><button class="btn ghost" id="cb-exp">${icon('download')} تصدير</button>
        <button class="btn ghost" id="cb-print">${icon('printer')} طباعة</button><button class="btn danger" id="cb-del">${icon('trash')} حذف</button></div></div>
    <div class="print-title"><h2>${esc(cp.name)} — ${esc(course?.name)}</h2></div>
    <div class="card"><div class="filters no-print" id="cb-filters"></div>
      <div class="sg-weeks tp-weeks no-print" id="cb-weeks"></div>
      <div class="card-head" id="cb-sum" style="margin-top:.6rem"></div>
      <div class="table-wrap" id="cb-table"></div></div>`;
  drawFilters(); draw();

  const F = el.querySelector('#cb-filters');
  F.addEventListener('change', e => {
    const k = e.target.dataset.k; if (!k) return;
    state[k] = e.target.value;
    if (k === 'teacher') { if (state.period && state.teacher && pOf.get(state.period)?.teacher_id !== state.teacher) state.period = ''; drawFilters(); }
    draw();
  });
  const onQ = debounce(() => { const i = F.querySelector('#cb-q'); if (!i) return; state.q = i.value; draw(); });
  F.addEventListener('input', e => { if (e.target.id === 'cb-q') onQ(); });
  el.querySelector('#cb-weeks').addEventListener('click', e => { const b = e.target.closest('[data-week]'); if (b) { state.week = b.dataset.week; draw(); } });
  el.querySelector('#cb-sum').addEventListener('click', e => { if (e.target.closest('#cb-clear')) { state = { ...BLANK, week: state.week }; drawFilters(); draw(); } });
  el.querySelector('#cb-print').addEventListener('click', () => window.print());
  el.querySelector('#cb-edit').addEventListener('click', () => openCombinedForm(cp, () => render(el, { id, query })).catch(toastError));
  el.querySelector('#cb-del').addEventListener('click', async () => {
    if (!(await confirmDialog(`حذف الصفحة المجمّعة «${cp.name}»؟ الطالبات وتقييماتهن في صفحات المعلمات ما يتأثرون.`, { danger: true, confirmText: 'حذف الصفحة' }))) return;
    try { await run(sb.from('combined_pages').delete().eq('id', id)); toast('تم حذف الصفحة'); location.hash = '#/teachers'; } catch (err) { toastError(err); }
  });
  el.querySelector('#cb-exp').addEventListener('click', () => {
    const lab = oid => optOf.get(oid)?.label || '';
    const base = r => [r.e.student_no, r.e.full_name, r.e.current_level_name || '', r.p.teachers?.full_name || '', periodName(r.p)];
    exportXlsx([['الرقم', 'الطالبة', 'المستوى', 'المعلمة', 'الفترة', 'الأسبوع', 'اللقاء', f1, f2, 'نسخ', 'ملاحظات'],
      ...visible().flatMap(({ r, list }) => list.length ? list.map(({ w, m, l, v }) => [...base(r), w, l, lab(v[m + '_opt1_id']), lab(v[m + '_opt2_id']), v[m + '_copy'] ? 'نعم' : '', v[m + '_note'] || '']) : [[...base(r), '', '', '', '', '', '']])],
      `${cp.name} - ${course?.name || ''}`, cp.name);
  });
}
