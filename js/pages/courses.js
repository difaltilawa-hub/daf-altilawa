import { sb, run, rpc, canEdit, isAdmin, invalidate, getSettings } from '../db.js';
import { esc, mapOptions, courseBadge, fmtDate, emptyState, formModal, toast, confirmDialog, toastError } from '../ui.js';
import { icon } from '../icons.js';
import { COURSE_STATUS, ORDINALS_F } from '../constants.js';
import { shrinkImage } from '../imagepick.js';
import { stampHtml, bindStamp } from '../coursestamp.js';

export async function openCourseForm(course, onSaved, nextNo = 1, defaultWeeks = 5) {
  const c = course || {};
  // صورة الدورة (تحديث 028) — تظهر للطالبة في صفحتها
  let img = null, imgChanged = false, saveStamp = null;
  if (course) try { img = (await run(sb.from('course_images').select('image').eq('course_id', c.id)))[0]?.image || null; } catch { /* قبل 028 */ }
  formModal({
    title: course ? `تعديل: ${c.name}` : 'إنشاء دورة جديدة',
    fields: `
      <div class="form-grid">
        <div class="field"><label>رقم الدورة *</label><input type="number" name="course_no" min="1" required value="${esc(c.course_no ?? nextNo)}"></div>
        <div class="field"><label>اسم الدورة *</label><input name="name" required maxlength="120" value="${esc(c.name ?? `الدورة ${ORDINALS_F[nextNo - 1] || nextNo}`)}"></div>
        <div class="field"><label>تاريخ البداية</label><input type="date" name="start_date" value="${esc(c.start_date)}"></div>
        <div class="field"><label>تاريخ النهاية</label><input type="date" name="end_date" value="${esc(c.end_date)}"></div>
        <div class="field"><label>حالة الدورة</label><select name="status">${mapOptions(COURSE_STATUS, c.status || 'upcoming')}</select></div>
        <div class="field"><label>عدد الأسابيع</label><input type="number" name="weeks_count" min="1" max="52" required value="${esc(c.weeks_count ?? defaultWeeks)}">
          <div class="help">تُنشأ الاستحقاقات (لقاءات التلاوة وبطاقات الإنجاز) تلقائيًا لكل أسبوع.</div></div>
      </div>
      <div class="field"><label>تعبئة «الحضور والإنجاز» تلقائيًا من متابعة المشرفات</label><select name="auto_attendance"><option value="1" ${c.auto_attendance !== false ? 'selected' : ''}>نعم — تتعبأ من رموز المشرفات (للعرض فقط)</option><option value="0" ${c.auto_attendance === false ? 'selected' : ''}>لا — أعبّئها بيدي (للدورات السابقة)</option></select></div>
      <div class="field"><label>🖼️ صورة الدورة (تظهر للطالبة في صفحتها)</label>
        <div class="course-img-pick"><div id="ci-prev">${img ? `<img src="${esc(img)}" alt="">` : '<span class="muted">لا توجد صورة</span>'}</div>
          <div><input type="file" id="ci-file" accept="image/*"> ${img ? '<button type="button" class="btn sm ghost" id="ci-rm">إزالة الصورة</button>' : ''}
          <div class="help">المقاس المناسب: <b>1280 × 720</b> بكسل (عرضية 16:9). الصورة الأكبر تُصغَّر تلقائيًا.</div></div></div></div>
      ${isAdmin() ? stampHtml : ''}
      <div class="field"><label>ملاحظات</label><textarea name="notes" maxlength="2000">${esc(c.notes)}</textarea></div>`,
    onOpen: form => {
      const stampRefresh = () => form.querySelector('#tb')?.dispatchEvent(new Event('toggle')); // زر «من صورة الدورة» يتبع الصورة الجديدة
      if (isAdmin()) bindStamp(form, course, () => img).then(f => { saveStamp = f; }).catch(toastError);
      form.querySelector('#ci-file').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return;
        try { img = await shrinkImage(f, 1280, 0.85); imgChanged = true; form.querySelector('#ci-prev').innerHTML = `<img src="${img}" alt="">`; stampRefresh(); } catch (err) { toastError(err); e.target.value = ''; } });
      form.querySelector('#ci-rm')?.addEventListener('click', () => { img = null; imgChanged = true; form.querySelector('#ci-prev').innerHTML = '<span class="muted">ستُزال الصورة عند الحفظ</span>'; stampRefresh(); });
    },
    onSubmit: async d => {
      if (d.start_date && d.end_date && d.end_date < d.start_date) throw new Error('تاريخ النهاية يجب أن يكون بعد تاريخ البداية');
      const weeks = parseInt(d.weeks_count, 10);
      if (course) {
        await run(sb.from('courses').update({ course_no: +d.course_no, name: d.name.trim(), start_date: d.start_date || null, end_date: d.end_date || null,
          status: d.status, weeks_count: weeks, notes: d.notes.trim() || null, auto_attendance: d.auto_attendance !== '0' }).eq('id', c.id));
        if (weeks > c.weeks_count) await rpc('generate_course_requirements', { p_course: c.id });
        if (d.start_date && d.start_date !== c.start_date) {
          // تحديث تواريخ الاستحقاقات حسب تاريخ البداية الجديد
          const reqs = await run(sb.from('course_requirements').select('id, week_no').eq('course_id', c.id));
          const base = new Date(d.start_date + 'T00:00:00');
          for (const r of reqs) {
            const due = new Date(base); due.setDate(due.getDate() + r.week_no * 7 - 1);
            await run(sb.from('course_requirements').update({ due_date: due.toISOString().slice(0, 10) }).eq('id', r.id));
          }
        }
        if (weeks < c.weeks_count) toast('لم تُحذف استحقاقات الأسابيع الزائدة تلقائيًا؛ يمكنك حذفها من صفحة الدورة إن لم يُسجَّل لها حضور.', 'info', 7000);
        toast('تم حفظ الدورة');
      } else {
        await rpc('create_course', { p_name: d.name.trim(), p_course_no: +d.course_no, p_start: d.start_date || null, p_end: d.end_date || null,
          p_status: d.status, p_notes: d.notes.trim() || null, p_weeks: weeks });
        if (d.auto_attendance === '0') await run(sb.from('courses').update({ auto_attendance: false }).eq('course_no', +d.course_no));
        toast('تم إنشاء الدورة. لم تتأثر بيانات الدورات السابقة.');
      }
      const cid = c.id || (await run(sb.from('courses').select('id').eq('course_no', +d.course_no)))[0]?.id;
      await saveStamp?.(cid);
      if (imgChanged) {
        if (cid) { if (img) await run(sb.from('course_images').upsert({ course_id: cid, image: img, updated_at: new Date().toISOString() }));
          else await run(sb.from('course_images').delete().eq('course_id', cid)); }
      }
      invalidate('courses');
      onSaved && onSaved();
    },
  });
}

export async function render(el) {
  const settings = await getSettings();
  const load = () => run(sb.from('v_course_stats').select('*').order('course_no', { ascending: false }));
  let courses = await load();
  const draw = () => {
    el.innerHTML = `
      <div class="page-head">
        <div><h1>الدورات</h1><div class="sub">إدارة الدورات السابقة والحالية والقادمة</div></div>
        <div class="actions">${canEdit('courses') ? `<button class="btn" id="add">${icon('plus')} دورة جديدة</button><a class="btn secondary" href="#/import">${icon('upload')} استيراد القوائم</a>` : ''}</div>
      </div>
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th>الرقم</th><th>اسم الدورة</th><th>البداية</th><th>النهاية</th><th>الحالة</th><th class="num">المشاركات</th><th class="num">جديدات</th><th class="num">مستمرات</th><th class="num">منسحبات</th><th></th></tr></thead>
        <tbody>${courses.length ? courses.map(c => `<tr data-id="${c.id}">
          <td><b>${c.course_no}</b></td><td><a href="#/course/${c.id}">${esc(c.name)}</a>${c.notes ? `<br><small>${esc(c.notes)}</small>` : ''}</td>
          <td>${fmtDate(c.start_date)}</td><td>${fmtDate(c.end_date)}</td><td>${courseBadge(c.status)}</td>
          <td class="num"><b>${c.total_enrolled}</b></td><td class="num">${c.new_count}</td><td class="num">${c.continuing_count}</td><td class="num">${c.withdrawn_count}</td>
          <td style="white-space:nowrap"><a class="btn sm secondary" href="#/course/${c.id}">فتح</a>
            ${canEdit('courses') ? `<button class="btn sm ghost" data-edit title="تعديل">${icon('edit')}</button>` : ''}
            ${isAdmin() && !c.total_enrolled ? `<button class="btn sm danger" data-del title="حذف">${icon('trash')}</button>` : ''}</td>
        </tr>`).join('') : `<tr><td colspan="10">${emptyState('لا توجد دورات بعد', 'calendar')}</td></tr>`}</tbody>
      </table></div></div>`;
    const nextNo = Math.max(0, ...courses.map(c => c.course_no)) + 1;
    el.querySelector('#add')?.addEventListener('click', () => openCourseForm(null, refresh, nextNo, settings.weeks_count || 5));
    el.querySelector('tbody').addEventListener('click', async e => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return;
      const c = courses.find(x => x.id === tr.dataset.id);
      if (e.target.closest('[data-edit]')) openCourseForm(c, refresh);
      if (e.target.closest('[data-del]')) {
        if (!(await confirmDialog(`حذف «${c.name}»؟ متاح فقط للدورات التي لا تحتوي على مشاركات.`, { danger: true, confirmText: 'حذف', requireText: 'حذف' }))) return;
        try { await run(sb.from('courses').delete().eq('id', c.id)); invalidate('courses'); toast('تم حذف الدورة'); refresh(); } catch (err) { toastError(err); }
      }
    });
  };
  const refresh = async () => { courses = await load(); draw(); };
  draw();
}
