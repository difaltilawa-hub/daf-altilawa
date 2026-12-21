import { sb, run, rpc, fetchAll, canEdit, isAdmin, getCourses } from '../db.js';
import { lapsedChecker, LAPSED_BADGE, LAPSED_LABEL } from '../lapsed.js';
import { esc, mapOptions, generalBadge, fmtDate, emptyState, arCompare, debounce, confirmDialog, toast, toastError, formModal } from '../ui.js';
import { icon } from '../icons.js';
import { GENERAL_STATUS } from '../constants.js';
import { normalizeName } from '../normalize.js';
import { openStudentForm } from '../components.js';
import { exportCSV, exportXlsx } from '../xlsx.js';

export async function render(el, { query }) {
  let students = await fetchAll(() => sb.from('students').select('id, student_no, full_name, phone, registered_on, general_status, enrollments(course_id)').order('student_no'));
  const isLapsed = lapsedChecker(await getCourses());
  const cntOf = s => (s.enrollments || []).length;
  const lapsed = s => isLapsed((s.enrollments || []).map(e => e.course_id), s.general_status);
  const state = { q: query.q || '', status: query.status || '', sort: 'name' };

  el.innerHTML = `
    <div class="page-head">
      <div><h1>الطالبات</h1><div class="sub">السجل الرئيسي الموحد لجميع الطالبات</div></div>
      <div class="actions">
        ${canEdit() ? `<button class="btn" id="add">${icon('plus')} إضافة طالبة</button>` : ''}
        ${isAdmin() ? `<button class="btn secondary" id="merge">${icon('merge')} دمج سجلين مكررين</button>` : ''}
        <a class="btn ghost" href="#/actions">${icon('history')} سجل الإجراءات</a>
        <button class="btn ghost" id="exp">${icon('download')} تصدير Excel</button>
        ${canEdit() ? '<button class="btn ghost" id="codes">🔑 رموز الدخول</button>' : ''}
      </div>
    </div>
    <div class="card">
      <div class="filters">
        <div class="grow"><label>بحث بالاسم أو الرقم التعريفي</label><input id="q" type="search" value="${esc(state.q)}" placeholder="مثال: أسماء أو 1005"></div>
        <div><label>الحالة العامة</label><select id="status">${mapOptions(GENERAL_STATUS, state.status, 'الكل')}<option value="lapsed" ${state.status === 'lapsed' ? 'selected' : ''}>⏸️ منقطعة (لم تسجّل في آخر دورتين)</option></select></div>
        <div><label>الترتيب</label><select id="sort"><option value="name">أبجديًا</option><option value="no">الرقم التعريفي</option><option value="reg">الأحدث تسجيلًا</option><option value="courses">عدد الدورات</option></select></div>
      </div>
      <div id="count" class="muted" style="margin-bottom:.5rem"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الرقم</th><th>اسم الطالبة</th><th>رقم التواصل</th><th>تاريخ التسجيل</th><th>الحالة العامة</th><th class="num">الدورات</th><th></th></tr></thead>
        <tbody id="rows"></tbody>
      </table></div>
    </div>`;

  const filtered = () => {
    const q = normalizeName(state.q);
    let list = students.filter(s => (!state.status || (state.status === 'lapsed' ? lapsed(s) : s.general_status === state.status))
      && (!q || normalizeName(s.full_name).includes(q) || String(s.student_no).includes(q)));
    const cnt = cntOf;
    list.sort(state.sort === 'no' ? (a, b) => a.student_no - b.student_no
      : state.sort === 'reg' ? (a, b) => (b.registered_on || '').localeCompare(a.registered_on || '')
      : state.sort === 'courses' ? (a, b) => cnt(b) - cnt(a) : (a, b) => arCompare(a.full_name, b.full_name));
    return list;
  };
  const draw = () => {
    const list = filtered();
    el.querySelector('#count').textContent = `عدد النتائج: ${list.length} من ${students.length}`;
    el.querySelector('#rows').innerHTML = list.length ? list.map(s => `<tr data-id="${s.id}">
      <td><b>${s.student_no}</b></td>
      <td><a href="#/student/${s.id}">${esc(s.full_name)}</a></td>
      <td dir="ltr" style="text-align:end">${esc(s.phone || '—')}</td>
      <td>${fmtDate(s.registered_on)}</td>
      <td>${generalBadge(s.general_status)}${lapsed(s) ? ' ' + LAPSED_BADGE : ''}</td>
      <td class="num">${cntOf(s)}</td>
      <td style="white-space:nowrap"><a class="btn sm secondary" href="#/student/${s.id}">الملف</a>
        ${canEdit() ? `<button class="btn sm ghost" data-edit>${icon('edit')}</button>` : ''}
        ${isAdmin() && !cntOf(s) ? `<button class="btn sm danger" data-del title="حذف">${icon('trash')}</button>` : ''}</td>
    </tr>`).join('') : `<tr><td colspan="7">${emptyState(students.length ? 'لا توجد نتائج مطابقة' : 'لا توجد طالبات بعد. أضيفي طالبة أو استوردي قائمة.', 'users')}</td></tr>`;
  };
  const reload = async () => {
    students = await fetchAll(() => sb.from('students').select('id, student_no, full_name, phone, registered_on, general_status, enrollments(course_id)').order('student_no'));
    draw();
  };
  draw();

  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; draw(); }, 200));
  el.querySelector('#status').addEventListener('change', e => { state.status = e.target.value; draw(); });
  el.querySelector('#sort').addEventListener('change', e => { state.sort = e.target.value; draw(); });
  el.querySelector('#add')?.addEventListener('click', () => openStudentForm(null, reload));
  el.querySelector('#codes')?.addEventListener('click', async () => {
    try {
      const all = await fetchAll(() => sb.from('students').select('student_no, full_name, login_code, phone, general_status').order('student_no'));
      exportXlsx([['رقم الطالبة', 'الاسم', 'رمز الدخول', 'آخر 4 أرقام من الجوال'], ...all.filter(x => x.general_status !== 'archived').map(x => [x.student_no, x.full_name, x.login_code || '', (x.phone || '').replace(/\D/g, '').slice(-4)])], 'رموز دخول الطالبات', 'الرموز');
    } catch (e) { toastError(e); }
  });
  el.querySelector('#exp').addEventListener('click', () => {
    const rows = [['الرقم التعريفي', 'اسم الطالبة', 'رقم التواصل', 'تاريخ التسجيل', 'الحالة العامة', 'عدد الدورات'],
      ...filtered().map(s => [s.student_no, s.full_name, s.phone || '', s.registered_on, GENERAL_STATUS[s.general_status]?.label + (lapsed(s) ? ' — ' + LAPSED_LABEL : ''), cntOf(s)])];
    exportXlsx(rows, 'الطالبات', 'الطالبات');
  });
  el.querySelector('#rows').addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const s = students.find(x => x.id === tr.dataset.id);
    if (e.target.closest('[data-edit]')) {
      const full = await run(sb.from('students').select('*').eq('id', s.id).single());
      openStudentForm(full, reload);
    }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmDialog(`حذف سجل «${s.full_name}» نهائيًا؟ (متاح فقط للسجلات غير المرتبطة بأي دورة)`, { danger: true, confirmText: 'حذف', requireText: 'حذف' }))) return;
      try { await run(sb.from('students').delete().eq('id', s.id)); toast('تم حذف السجل'); reload(); } catch (err) { toastError(err); }
    }
  });
  el.querySelector('#merge')?.addEventListener('click', () => {
    const opts = [...students].sort((a, b) => arCompare(a.full_name, b.full_name)).map(s => `<option value="${s.id}">${esc(s.full_name)} — ${s.student_no}</option>`).join('');
    formModal({
      title: 'دمج سجلين لنفس الطالبة',
      fields: `<div class="alert warn">استخدمي الدمج عندما تكون الطالبة مسجلة بسجلين مختلفين. تنتقل جميع المشاركات والبيانات إلى السجل المُبقى عليه، ويُحفظ الاسم الآخر كصيغة بديلة للمطابقة مستقبلًا.</div>
        <div class="field"><label>السجل الذي سيبقى *</label><select name="keep" required><option value="">—</option>${opts}</select></div>
        <div class="field"><label>السجل المكرر الذي سيُدمج ويُزال *</label><select name="remove" required><option value="">—</option>${opts}</select></div>`,
      submitText: 'دمج السجلين',
      onSubmit: async d => {
        if (d.keep === d.remove) throw new Error('اختاري سجلين مختلفين');
        const k = students.find(s => s.id === d.keep), r = students.find(s => s.id === d.remove);
        if (!(await confirmDialog(`دمج «${r.full_name} (${r.student_no})» داخل «${k.full_name} (${k.student_no})»؟ لا يمكن التراجع عن هذه العملية.`, { danger: true, confirmText: 'دمج' }))) return false;
        await rpc('merge_students', { p_keep: d.keep, p_remove: d.remove });
        toast('تم دمج السجلين'); reload();
      },
    });
  });
}
