import { sb, run, fetchAll, getCourses, getFieldOptions, getSettings, currentCourseOf, canEdit, isAdmin } from '../db.js';
import { esc, options, emptyState, formModal, modal, toast, toastError, confirmDialog, arCompare, debounce, participationBadge } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';
import { openTeacherForm } from './teachers.js';

/** قائمة منسدلة ملونة حسب الخيار المختار */
export function colorSelect(opts, selected, attrs = '', disabled = false) {
  const cur = opts.find(o => o.id === selected);
  const style = cur ? `style="background:${cur.color}22;border-color:${cur.color};color:${cur.color};font-weight:600"` : '';
  return `<select class="inline-input" ${attrs} ${style} ${disabled ? 'disabled' : ''}><option value="">—</option>${opts.filter(o => o.is_active || o.id === selected)
    .map(o => `<option value="${o.id}" ${o.id === selected ? 'selected' : ''} style="color:${o.color};font-weight:600">${esc(o.label)}</option>`).join('')}</select>`;
}
export const optionChip = o => o ? `<span class="badge" style="background:${o.color}22;color:${o.color};border:1px solid ${o.color}55">${esc(o.label)}</span>` : '—';

export async function render(el, { id, query }) {
  const [tRows, courses, allOpts, settings] = await Promise.all([run(sb.from('teachers').select('*').eq('id', id)), getCourses(), getFieldOptions(), getSettings()]);
  const teacher = tRows[0];
  if (!teacher) { el.innerHTML = '<div class="alert err">المعلمة غير موجودة</div>'; return; }
  if (!courses.length) { el.innerHTML = `<div class="alert">لا توجد دورات بعد. <a href="#/courses">أنشئي دورة</a> أولًا.</div>`; return; }
  const course = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  const f1 = settings.teacher_field1_name || 'الخانة الأولى', f2 = settings.teacher_field2_name || 'الخانة الثانية';
  const opts1 = allOpts.filter(o => o.field_no === 1), opts2 = allOpts.filter(o => o.field_no === 2);
  const ro = !canEdit();
  let periods = [], rows = [], enr = [];
  const state = { period: query.period || '', q: '', o1: '', o2: '' };

  async function load() {
    [periods, enr] = await Promise.all([
      run(sb.from('teacher_periods').select('*').eq('teacher_id', id).eq('course_id', course.id).order('sort_order').order('name')),
      fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status').eq('course_id', course.id)),
    ]);
    const pids = periods.map(p => p.id);
    rows = pids.length ? await fetchAll(() => sb.from('period_students').select('*').in('period_id', pids)) : [];
    if (state.period && !periods.some(p => p.id === state.period)) state.period = '';
    if (!state.period && periods.length) state.period = periods[0].id;
  }
  await load();
  const enrOf = sid => enr.find(e => e.student_id === sid) || {};

  function visibleRows() {
    const q = normalizeName(state.q);
    return rows.filter(r => (state.period === 'all' || r.period_id === state.period)
      && (!q || normalizeName(enrOf(r.student_id).full_name).includes(q))
      && (!state.o1 || r.field1_option_id === state.o1) && (!state.o2 || r.field2_option_id === state.o2))
      .sort((a, b) => arCompare(enrOf(a.student_id).full_name, enrOf(b.student_id).full_name));
  }

  function drawPeriods() {
    el.querySelector('#periods').innerHTML = periods.length ? `<div class="tabs" style="margin-bottom:0">${periods.map(p => {
      const n = rows.filter(r => r.period_id === p.id).length;
      return `<button data-period="${p.id}" class="${state.period === p.id ? 'active' : ''}">${esc(p.name)}${p.time_text ? ` <small>(${esc(p.time_text)})</small>` : ''} <span class="badge grey">${n}</span></button>`;
    }).join('')}<button data-period="all" class="${state.period === 'all' ? 'active' : ''}">كل الفترات <span class="badge grey">${rows.length}</span></button></div>`
      : `<div class="alert">لا توجد فترات لهذه المعلمة في «${esc(course.name)}». ${ro ? '' : 'اضغطي «إضافة فترة» للبدء.'}</div>`;
  }

  function drawTable() {
    const box = el.querySelector('#table');
    if (!periods.length) { box.innerHTML = ''; return; }
    const p = periods.find(x => x.id === state.period);
    const list = visibleRows();
    const all = state.period === 'all';
    box.innerHTML = `
      <div class="card-head" style="margin-top:1rem">
        <h3>${all ? 'كل الفترات' : esc(p.name)}${!all && p.time_text ? ` <small class="muted">${esc(p.time_text)}</small>` : ''} <small class="muted">— ${list.length} طالبة</small></h3>
        <div class="actions">${!all && !ro ? `<button class="btn sm" id="add-st">${icon('plus')} إضافة طالبات للفترة</button>
          <button class="btn sm ghost" id="edit-p">${icon('edit')} تعديل الفترة</button>
          <button class="btn sm danger" id="del-p">${icon('trash')} حذف الفترة</button>` : ''}</div>
      </div>
      ${!all && p.notes ? `<div class="alert">${esc(p.notes)}</div>` : ''}
      ${!opts1.length && !opts2.length ? `<div class="alert warn">لم تُحدَّد خيارات الخانتين المنسدلتين بعد. ${isAdmin() ? 'أضيفيها من <a href="#/settings?tab=teacherFields">الإعدادات ← خانات المعلمات</a>.' : ''}</div>` : ''}
      <div class="table-wrap"><table>
        <thead><tr><th class="num">#</th><th>الطالبة</th>${all ? '<th>الفترة</th>' : ''}<th>${esc(f1)}</th><th>ملاحظات ${esc(f1)}</th><th>${esc(f2)}</th><th>ملاحظات ${esc(f2)}</th>${ro ? '' : '<th></th>'}</tr></thead>
        <tbody>${list.length ? list.map((r, i) => { const e = enrOf(r.student_id); return `<tr data-row="${r.id}">
          <td class="num muted">${i + 1}</td>
          <td style="min-width:150px"><a href="#/student/${r.student_id}">${esc(e.full_name)}</a>${e.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : ''}</td>
          ${all ? `<td>${esc(periods.find(x => x.id === r.period_id)?.name)}</td>` : ''}
          <td>${colorSelect(opts1, r.field1_option_id, 'data-f="field1_option_id"', ro)}</td>
          <td><textarea class="inline-input" data-f="field1_note" rows="1" style="min-height:34px;min-width:170px" maxlength="2000" ${ro ? 'disabled' : ''}>${esc(r.field1_note)}</textarea></td>
          <td>${colorSelect(opts2, r.field2_option_id, 'data-f="field2_option_id"', ro)}</td>
          <td><textarea class="inline-input" data-f="field2_note" rows="1" style="min-height:34px;min-width:170px" maxlength="2000" ${ro ? 'disabled' : ''}>${esc(r.field2_note)}</textarea></td>
          ${ro ? '' : `<td><button class="btn sm danger icon" data-remove title="إزالة من الفترة">${icon('x')}</button></td>`}</tr>`; }).join('')
          : `<tr><td colspan="8">${emptyState(rows.length ? 'لا توجد نتائج مطابقة' : 'لم تُضف طالبات لهذه الفترة بعد', 'users')}</td></tr>`}</tbody>
      </table></div>`;
    box.querySelector('#add-st')?.addEventListener('click', () => openAddStudents(p));
    box.querySelector('#edit-p')?.addEventListener('click', () => periodForm(p));
    box.querySelector('#del-p')?.addEventListener('click', async () => {
      const n = rows.filter(r => r.period_id === p.id).length;
      if (!(await confirmDialog(`حذف «${p.name}»${n ? ` وإزالة ${n} طالبة منها مع خاناتهن وملاحظاتهن في هذه الفترة` : ''}؟ لا يؤثر ذلك على سجل الطالبات في الدورة.`, { danger: true, confirmText: 'حذف الفترة', requireText: n ? 'حذف' : null }))) return;
      try { await run(sb.from('teacher_periods').delete().eq('id', p.id)); toast('تم حذف الفترة'); state.period = ''; await refresh(); } catch (err) { toastError(err); }
    });
  }

  const refresh = async () => { await load(); drawPeriods(); drawTable(); };

  el.innerHTML = `
    <div class="page-head"><div><h1>${esc(teacher.full_name)} ${teacher.is_active ? '' : '<span class="badge grey">موقوفة</span>'}</h1>
      <div class="sub">صفحة المعلمة — اختاري الدورة ثم الفترة لعرض طالباتها</div></div>
      <div class="actions"><select id="course" style="width:auto">${options([...courses].reverse(), course.id)}</select>
        ${ro ? '' : `<button class="btn" id="add-p">${icon('plus')} إضافة فترة</button><button class="btn ghost" id="edit-t">${icon('edit')} بيانات المعلمة</button>`}
        <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>${esc(teacher.full_name)} — ${esc(course.name)}</h2></div>
    <div class="card">
      <div id="periods"></div>
      <div class="filters no-print" style="margin-top:1rem">
        <div class="grow"><label>بحث</label><input type="search" id="q" placeholder="اسم الطالبة"></div>
        <div><label>${esc(f1)}</label><select id="o1">${options(opts1.map(o => ({ id: o.id, name: o.label })), '', { empty: 'الكل' })}</select></div>
        <div><label>${esc(f2)}</label><select id="o2">${options(opts2.map(o => ({ id: o.id, name: o.label })), '', { empty: 'الكل' })}</select></div>
      </div>
      <div id="table"></div>
    </div>`;
  drawPeriods(); drawTable();

  el.querySelector('#course').addEventListener('change', e => { location.hash = `#/teacher/${id}?course=${e.target.value}`; });
  el.querySelector('#periods').addEventListener('click', e => { const b = e.target.closest('[data-period]'); if (!b) return; state.period = b.dataset.period; drawPeriods(); drawTable(); });
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; drawTable(); }));
  el.querySelector('#o1').addEventListener('change', e => { state.o1 = e.target.value; drawTable(); });
  el.querySelector('#o2').addEventListener('change', e => { state.o2 = e.target.value; drawTable(); });
  el.querySelector('#add-p')?.addEventListener('click', () => periodForm(null));
  el.querySelector('#edit-t')?.addEventListener('click', () => openTeacherForm(teacher, () => render(el, { id, query })));

  // حفظ فوري للخانات
  const table = el.querySelector('#table');
  async function saveField(inp) {
    const tr = inp.closest('tr[data-row]'); const r = rows.find(x => x.id === tr.dataset.row);
    const f = inp.dataset.f; const val = inp.value.trim() || null;
    if ((r[f] || null) === val) return;
    inp.classList.add('saving');
    try {
      const row = await run(sb.from('period_students').update({ [f]: val }).eq('id', r.id).select().single());
      Object.assign(r, row); toast('تم الحفظ', 'success', 1500);
      if (inp.tagName === 'SELECT') { const o = allOpts.find(x => x.id === val); inp.style.cssText = o ? `background:${o.color}22;border-color:${o.color};color:${o.color};font-weight:600` : ''; }
    } catch (err) { toastError(err); inp.value = r[f] || ''; }
    inp.classList.remove('saving');
  }
  table.addEventListener('change', e => { const inp = e.target.closest('[data-f]'); if (inp) saveField(inp); });
  table.addEventListener('click', async e => {
    if (!e.target.closest('[data-remove]')) return;
    const r = rows.find(x => x.id === e.target.closest('tr').dataset.row);
    if (!(await confirmDialog(`إزالة «${enrOf(r.student_id).full_name}» من هذه الفترة؟ ستُحذف خاناتها وملاحظاتها في هذه الفترة فقط.`, { danger: true, confirmText: 'إزالة' }))) return;
    try { await run(sb.from('period_students').delete().eq('id', r.id)); toast('تمت الإزالة'); await refresh(); } catch (err) { toastError(err); }
  });

  function periodForm(p) {
    formModal({
      title: p ? `تعديل الفترة: ${p.name}` : `فترة جديدة — ${course.name}`,
      fields: `<div class="form-grid"><div class="field"><label>اسم الفترة *</label><input name="name" required maxlength="80" value="${esc(p?.name)}" placeholder="مثال: الفترة الصباحية"></div>
        <div class="field"><label>الوقت (اختياري)</label><input name="time_text" maxlength="80" value="${esc(p?.time_text)}" placeholder="مثال: 4 - 6 مساءً"></div>
        <div class="field"><label>الترتيب</label><input type="number" name="sort_order" value="${p?.sort_order ?? periods.length + 1}"></div></div>
        <div class="field"><label>ملاحظات</label><textarea name="notes" maxlength="1000">${esc(p?.notes)}</textarea></div>`,
      onSubmit: async d => {
        const payload = { name: d.name.trim(), time_text: d.time_text.trim() || null, notes: d.notes.trim() || null, sort_order: +d.sort_order || 0 };
        const row = p ? await run(sb.from('teacher_periods').update(payload).eq('id', p.id).select().single())
          : await run(sb.from('teacher_periods').insert({ ...payload, teacher_id: id, course_id: course.id }).select().single());
        toast('تم حفظ الفترة'); state.period = row.id; await refresh();
      },
    });
  }

  async function openAddStudents(p) {
    const inThis = new Set(rows.filter(r => r.period_id === p.id).map(r => r.student_id));
    const otherAssign = await fetchAll(() => sb.from('period_students').select('student_id, teacher_periods(name, teachers(full_name))').eq('course_id', course.id));
    const where = sid => otherAssign.filter(a => a.student_id === sid).map(a => `${a.teacher_periods?.teachers?.full_name} / ${a.teacher_periods?.name}`);
    const cands = enr.filter(e => !inThis.has(e.student_id)).sort((a, b) => arCompare(a.full_name, b.full_name));
    const m = modal({
      title: `إضافة طالبات إلى ${p.name}`, wide: true,
      body: cands.length ? `<div class="filters"><div class="grow"><label>بحث</label><input type="search" id="s-q"></div>
          <div style="flex:0;align-self:flex-end"><label class="check"><input type="checkbox" id="s-free"> غير الموزعات فقط</label></div></div>
        <div class="muted" style="margin-bottom:.4rem">الطالبات المسجلات في «${esc(course.name)}». لإضافة طالبة غير مسجلة سجّليها في الدورة أولًا.</div>
        <div class="table-wrap" style="max-height:55vh"><table><thead><tr><th><input type="checkbox" id="s-all" aria-label="تحديد الكل"></th><th>الطالبة</th><th>المشاركة</th><th>موزعة حاليًا على</th></tr></thead><tbody>
        ${cands.map(e => { const w = where(e.student_id); return `<tr data-sid="${e.student_id}" data-name="${esc(normalizeName(e.full_name))}" data-free="${w.length ? 0 : 1}"><td><input type="checkbox" data-pick></td>
          <td>${esc(e.full_name)} <small class="muted">${e.student_no}</small></td><td>${participationBadge(e.participation_status)}</td><td><small>${w.map(esc).join('، ') || '—'}</small></td></tr>`; }).join('')}
        </tbody></table></div>` : emptyState('كل الطالبات المسجلات في الدورة موجودات في هذه الفترة، أو لا توجد طالبات مسجلات'),
      foot: `<button class="btn" id="s-go">${icon('check')} إضافة المحددات</button><button class="btn ghost" data-close>إلغاء</button>`,
    });
    const filt = () => { const q = normalizeName(m.el.querySelector('#s-q')?.value || ''); const free = m.el.querySelector('#s-free')?.checked;
      m.el.querySelectorAll('tr[data-sid]').forEach(tr => { tr.hidden = (q && !tr.dataset.name.includes(q)) || (free && tr.dataset.free === '0'); }); };
    m.el.querySelector('#s-q')?.addEventListener('input', filt);
    m.el.querySelector('#s-free')?.addEventListener('change', filt);
    m.el.querySelector('#s-all')?.addEventListener('change', e => m.el.querySelectorAll('tr[data-sid]:not([hidden]) [data-pick]').forEach(cb => { cb.checked = e.target.checked; }));
    m.el.querySelector('#s-go').addEventListener('click', async ev => {
      const ids = [...m.el.querySelectorAll('tr[data-sid]')].filter(tr => tr.querySelector('[data-pick]').checked).map(tr => tr.dataset.sid);
      if (!ids.length) return toast('لم تحددي أي طالبة', 'warn');
      ev.target.disabled = true;
      try {
        await run(sb.from('period_students').insert(ids.map(sid => ({ period_id: p.id, student_id: sid, course_id: course.id }))));
        toast(`تمت إضافة ${ids.length} طالبة إلى ${p.name}`); m.close(); await refresh();
      } catch (err) { toastError(err); ev.target.disabled = false; }
    });
  }

  el.querySelector('#exp').addEventListener('click', () => {
    const optLabel = oid => allOpts.find(o => o.id === oid)?.label || '';
    const list = state.period ? visibleRows() : [];
    exportXlsx([['الرقم', 'الطالبة', 'الفترة', f1, `ملاحظات ${f1}`, f2, `ملاحظات ${f2}`],
      ...list.map(r => [enrOf(r.student_id).student_no, enrOf(r.student_id).full_name, periods.find(x => x.id === r.period_id)?.name, optLabel(r.field1_option_id), r.field1_note || '', optLabel(r.field2_option_id), r.field2_note || ''])],
      `${teacher.full_name} - ${course.name}`, teacher.full_name);
  });
}
