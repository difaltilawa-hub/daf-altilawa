// مزامنة تقييم التلاوة بين المشرفة والمعلمة (تحديث 051): تعمل وحدها عند كل تسجيل، وهذا الزر يكمّل القديم ويوضح ما لم ينتقل وسببه
import { sb, run, rpc, getFieldOptions, getCourseSetups, optionsForCourse, isAdmin } from './db.js';
import { esc, modal, toast, toastError } from './ui.js';
import { matchKey } from './normalize.js';

/** groups: [{ id, name, course_id }]. onDone بعد كل مزامنة لإعادة تحميل الصفحة */
export async function syncTeachers(groups, onDone = null) {
  const once = async () => {
    const out = [];
    for (const g of groups) out.push({ g, r: await rpc('sup_sync_teachers', { p_group: g.id }).catch(e => { throw e.raw?.code === 'PGRST202' ? new Error('لتفعيل المزامنة نفّذي ملف 051_student_view_teacher_sync.sql في Supabase.') : e; }) });
    await onDone?.(); return out;
  };
  let res = await once(), done = { t: 0, s: 0 };
  const [allOpts, setups] = await Promise.all([getFieldOptions(), getCourseSetups()]);
  const m = modal({ title: '🔄 مزامنة تقييم التلاوة مع المعلمات', wide: true, body: '<div id="ts"></div>', foot: '<button class="btn ghost" data-close>إغلاق</button>' }), box = m.el.querySelector('#ts');
  const draw = () => {
    done.t += res.reduce((a, x) => a + x.r.to_teacher, 0); done.s += res.reduce((a, x) => a + x.r.to_sup, 0);
    // الرمز المشترك بين مجموعات الدورة يُسأل عنه مرة واحدة
    const total = res.reduce((a, x) => a + x.r.total, 0), un = new Map(); for (const { g, r } of res) for (const y of r.unlinked) { const k = y.master_id || y.id; un.has(k) ? un.get(k).n += y.n : un.set(k, { ...y, g }); }
    const opts = g => optionsForCourse(allOpts, setups, g.course_id).filter(o => o.field_no === 1 && o.is_active);
    const lone = res.flatMap(x => x.r.no_teacher);
    box.innerHTML = `<div class="alert ok">${done.t || done.s ? [done.t ? `انتقل إلى صفحات المعلمات: <b>${done.t}</b> تقييم` : '', done.s ? `انتقل إلى متابعة المشرفات: <b>${done.s}</b> رمز` : ''].filter(Boolean).join('<br>') : 'لا يوجد جديد للنقل.'}<br>التقييمات الموجودة الآن في صفحات المعلمات من متابعة المشرفات: <b data-total>${total}</b><br><small>ما كتبته المعلمة أو المشرفة بيدها يبقى كما هو.</small></div>
      ${un.size ? `<h3>رموز ما انتقلت لأنها غير مربوطة بقائمة المعلمة</h3>${isAdmin() ? '<div class="muted" style="margin-bottom:.5rem">اختاري لكل رمز ما يقابله عند المعلمة، ثم احفظي.</div>' : '<div class="muted" style="margin-bottom:.5rem">الربط عند المديرة من نفس هذا الزر.</div>'}
        <div class="table-wrap"><table><thead><tr><th>الرمز</th>${groups.length > 1 ? '<th>المجموعة</th>' : ''}<th class="num">مرات</th>${isAdmin() ? '<th>يقابله عند المعلمة</th>' : ''}</tr></thead><tbody>${[...un].map(([k, y]) => { const same = opts(y.g).find(o => matchKey(o.label) === matchKey(y.label));
          return `<tr data-un="${k}" data-t="${y.master_id ? 'sup_master_symbols' : 'sup_symbols'}"><td>${esc(y.emoji)} ${esc(y.label)}</td>${groups.length > 1 ? `<td>${y.master_id ? 'مشترك' : esc(y.g.name)}</td>` : ''}<td class="num">${y.n}</td>${isAdmin() ? `<td><select aria-label="${esc('ما يقابل ' + y.label)}"><option value="">لا يُنقل</option>${opts(y.g).map(o => `<option value="${o.id}" ${same === o ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></td>` : ''}</tr>`; }).join('')}</tbody></table></div>
        ${isAdmin() ? '<button class="btn" data-link style="margin-top:.7rem">حفظ الربط والنقل</button>' : ''}` : ''}
      ${lone.length ? `<details style="margin-top:1rem" ${un.size ? '' : 'open'}><summary style="cursor:pointer"><b>طالبات ما لهن معلمة في هذه الدورة (${lone.length})</b></summary><div class="muted" style="margin:.4rem 0">أضيفيهن إلى فترة معلمتهن من صفحة المعلمة، وينتقل تقييمهن وحده.</div><div>${lone.map(esc).join('، ')}</div></details>` : ''}`;
  };
  draw();
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-link]'); if (!b) return;
    const set = [...box.querySelectorAll('[data-un]')].map(tr => [tr.dataset.t, tr.dataset.un, tr.querySelector('select').value]).filter(x => x[2]);
    if (!set.length) return toast('اختاري مقابل رمز واحد على الأقل', 'warn');
    b.disabled = true;
    try {
      
      for (const [t, id, v] of set) { await run(sb.from(t).update({ linked_option_id: v }).eq('id', id)); }
      res = await once(); toast('تم الربط والنقل'); draw();
    } catch (err) { toastError(err); b.disabled = false; }
  });
}
