import { sb, run, rpc, fetchAll, getCourses, canEdit } from '../db.js';
import { esc, options, mapOptions, emptyState, fmtDate, formModal, toast, debounce, today, arCompare } from '../ui.js';
import { icon } from '../icons.js';
import { ACTION_TYPES, levelActionWeek } from '../constants.js';
import { normalizeName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';

const STATUS_FOR = { continue: 'continuing', pause: 'paused', return: 'returned', withdraw: 'withdrawn' };

export async function render(el, { query }) {
  const courses = await getCourses();
  const state = { type: query.type || '', course: query.course || '', from: '', to: '', q: '' };
  let rows = [];
  const load = async () => {
    rows = await fetchAll(() => {
      let qb = sb.from('student_actions').select('*, students(full_name, student_no), courses(name)').order('action_date', { ascending: false }).order('created_at', { ascending: false });
      if (state.type) qb = qb.eq('action_type', state.type);
      if (state.course) qb = qb.eq('course_id', state.course);
      if (state.from) qb = qb.gte('action_date', state.from);
      if (state.to) qb = qb.lte('action_date', state.to);
      return qb;
    });
  };
  await load();

  el.innerHTML = `
    <div class="page-head"><div><h1>الإجراءات والمتابعة</h1><div class="sub">سجل تاريخي دائم لكل ما يطرأ على الطالبات — لا تُحذف الإجراءات السابقة</div></div>
      <div class="actions">${canEdit('courses') ? `<button class="btn" id="add">${icon('plus')} تسجيل إجراء</button>` : ''}<button class="btn ghost" id="exp">${icon('download')} تصدير</button></div></div>
    <div class="card">
      <div class="filters">
        <div><label>نوع الإجراء</label><select id="type">${mapOptions(ACTION_TYPES, state.type, 'الكل')}</select></div>
        <div><label>الدورة</label><select id="course">${options([...courses].reverse(), state.course, { empty: 'كل الدورات' })}</select></div>
        <div><label>من تاريخ</label><input type="date" id="from"></div>
        <div><label>إلى تاريخ</label><input type="date" id="to"></div>
        <div class="grow"><label>الطالبة</label><input type="search" id="q" placeholder="الاسم أو الرقم"></div>
      </div>
      <div class="muted" id="count" style="margin-bottom:.5rem"></div>
      <div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الطالبة</th><th>الإجراء</th><th>الدورة</th><th>التفاصيل</th><th>ملاحظات</th></tr></thead><tbody id="rows"></tbody></table></div>
    </div>`;

  const filtered = () => { const q = normalizeName(state.q); return rows.filter(r => !q || normalizeName(r.students?.full_name).includes(q) || String(r.students?.student_no).includes(q)); };
  const draw = () => {
    const list = filtered();
    el.querySelector('#count').textContent = `عدد الإجراءات: ${list.length}`;
    el.querySelector('#rows').innerHTML = list.length ? list.map(r => `<tr><td>${r.action_type === 'level_change' ? levelActionWeek(r) : fmtDate(r.action_date)}</td>
      <td><a href="#/student/${r.student_id}">${esc(r.students?.full_name)}</a> <small>(${r.students?.student_no})</small></td>
      <td><span class="badge ${r.action_type === 'withdraw' ? 'err' : r.action_type === 'pause' ? 'warn' : r.action_type === 'level_change' ? 'info' : ''}">${esc(ACTION_TYPES[r.action_type])}</span></td>
      <td>${r.courses ? `<a href="#/course/${r.course_id}">${esc(r.courses.name)}</a>` : '—'}</td><td>${esc(r.details || '—')}</td><td>${esc(r.note || '—')}</td></tr>`).join('')
      : `<tr><td colspan="6">${emptyState('لا توجد إجراءات مطابقة', 'history')}</td></tr>`;
  };
  draw();
  const reload = async () => { await load(); draw(); };
  ['type', 'course', 'from', 'to'].forEach(k => el.querySelector('#' + k).addEventListener('change', e => { state[k] = e.target.value; reload(); }));
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; draw(); }));
  el.querySelector('#exp').addEventListener('click', () => exportXlsx([['التاريخ', 'الرقم', 'الطالبة', 'الإجراء', 'الدورة', 'التفاصيل', 'ملاحظات'],
    ...filtered().map(r => [r.action_type === 'level_change' ? levelActionWeek(r) : r.action_date, r.students?.student_no, r.students?.full_name, ACTION_TYPES[r.action_type], r.courses?.name || '', r.details || '', r.note || ''])], 'الإجراءات', 'الإجراءات'));

  el.querySelector('#add')?.addEventListener('click', async () => {
    const students = (await fetchAll(() => sb.from('students').select('id, full_name, student_no'))).sort((a, b) => arCompare(a.full_name, b.full_name));
    formModal({
      title: 'تسجيل إجراء',
      fields: `<div class="field"><label>الطالبة *</label><input list="act-st" name="student" required autocomplete="off" placeholder="اكتبي للبحث"><datalist id="act-st">${students.map(s => `<option value="${esc(s.full_name)} — ${s.student_no}">`).join('')}</datalist></div>
        <div class="form-grid">
          <div class="field"><label>نوع الإجراء *</label><select name="type" required>${mapOptions(Object.fromEntries(Object.entries(ACTION_TYPES).filter(([k]) => !['enroll', 'level_change'].includes(k))), 'other')}</select></div>
          <div class="field"><label>الدورة</label><select name="course">${options([...courses].reverse(), '', { empty: '—' })}</select></div>
          <div class="field"><label>التاريخ *</label><input type="date" name="date" required value="${today()}"></div>
        </div>
        <div class="field"><label>ملاحظات</label><textarea name="note" maxlength="1000"></textarea></div>
        <div class="help">إجراءات الاستمرار والتوقف والعودة والانسحاب المرتبطة بدورة تُحدّث حالة مشاركة الطالبة في تلك الدورة تلقائيًا. للالتحاق وانتقال المستوى استخدمي صفحة الدورة.</div>`,
      onSubmit: async d => {
        const no = d.student.split('—').pop().trim();
        const st = students.find(s => String(s.student_no) === no) || students.find(s => normalizeName(s.full_name) === normalizeName(d.student));
        if (!st) throw new Error('اختاري الطالبة من القائمة');
        if (STATUS_FOR[d.type] && d.course) {
          await rpc('change_participation', { p_student: st.id, p_course: d.course, p_status: STATUS_FOR[d.type], p_date: d.date, p_note: d.note || null });
        } else {
          if (STATUS_FOR[d.type] && !d.course) throw new Error('حددي الدورة لهذا النوع من الإجراءات');
          await run(sb.from('student_actions').insert({ student_id: st.id, course_id: d.course || null, action_type: d.type, action_date: d.date, note: d.note || null }));
        }
        toast('تم تسجيل الإجراء'); reload();
      },
    });
  });
}
