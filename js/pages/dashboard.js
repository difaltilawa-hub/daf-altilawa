import { sb, run, rpc, getCourses, currentCourseOf } from '../db.js';
import { esc, options, pct, courseBadge, fmtDate, emptyState } from '../ui.js';
import { icon } from '../icons.js';

const stat = (label, value, cls = '', hint = '') =>
  `<div class="stat ${cls}"><div class="label">${esc(label)}</div><div class="value">${esc(value ?? 0)}</div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;

export async function render(el, { query }) {
  const courses = await getCourses();
  const cur = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  const [d, stats] = await Promise.all([
    rpc('dashboard_stats', { p_course: cur?.id || null }),
    run(sb.from('v_course_stats').select('*').order('course_no', { ascending: false })),
  ]);
  const c = d.course || {};
  const a = d.attendance || {};
  const recorded = (a.present || 0) + (a.excused || 0) + (a.unexcused || 0);
  el.innerHTML = `
    <div class="page-head">
      <div><h1>لوحة التحكم</h1><div class="sub">إحصائيات محدثة مباشرة من قاعدة البيانات</div></div>
      <div class="actions">
        ${courses.length ? `<label class="muted" style="margin:0">الدورة:</label><select id="course-sel" style="width:auto">${options([...courses].reverse(), cur?.id, { label: 'name' })}</select>` : ''}
      </div>
    </div>
    ${!courses.length ? `<div class="alert">لا توجد دورات بعد. ابدئي بـ <a href="#/courses">إنشاء دورة</a> ثم <a href="#/import">استيراد قائمة الطالبات</a>.</div>` : ''}
    <div class="stats">
      ${stat('إجمالي الطالبات في قاعدة البيانات', d.total_students, 'accent')}
      ${stat('المشاركات في الدورة', c.total_enrolled, 'accent', cur ? cur.name : '')}
      ${stat('الجديدات', c.new_count)}
      ${stat('المستمرات', c.continuing_count, 'ok')}
      ${stat('المتوقفات', c.paused_count, 'warn')}
      ${stat('العائدات بعد التوقف', c.returned_count)}
      ${stat('المنسحبات', c.withdrawn_count, 'err')}
      ${(d.levels || []).map(l => stat(`طالبات ${l.name}`, l.count, '', 'المستوى الحالي في الدورة')).join('')}
      ${stat('الأجزاء المنجزة', d.juz_completed_total, 'ok', 'دون تكرار الجزء للطالبة نفسها')}
      ${stat('اجتزن اختبارات الأجزاء', d.students_passed_tests, 'ok', 'عدد الطالبات')}
      ${stat('شهادات صادرة', d.certificates_issued)}
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h2>ملخص الحضور والإنجاز ${cur ? `<small>— ${esc(cur.name)}</small>` : ''}</h2>
          ${cur ? `<a class="btn sm secondary" href="#/attendance?course=${cur.id}">${icon('checklist')} فتح الجدول</a>` : ''}</div>
        ${recorded ? `<dl class="kv">
          <dt>حاضرة / منجزة</dt><dd>${a.present}</dd>
          <dt>غائبة بعذر</dt><dd>${a.excused}</dd>
          <dt>غائبة دون عذر</dt><dd>${a.unexcused}</dd>
          <dt>نسبة الحضور</dt><dd>${pct(recorded ? (100 * a.present / recorded) : null)}</dd>
          <dt>بطاقات الإنجاز المنجزة</dt><dd>${a.cards_done} من ${a.cards_eligible}</dd>
          <dt>استحقاقات لم تُسجَّل بعد</dt><dd>${(a.eligible || 0) - recorded}</dd>
        </dl>` : emptyState('لم يُسجَّل حضور في هذه الدورة بعد', 'checklist')}
      </div>
      <div class="card">
        <div class="card-head"><h2>بيانات الدورة</h2>${cur ? `<a class="btn sm secondary" href="#/course/${cur.id}">فتح الدورة</a>` : ''}</div>
        ${cur ? `<dl class="kv">
          <dt>الدورة</dt><dd>${esc(cur.name)} (رقم ${cur.course_no})</dd>
          <dt>الحالة</dt><dd>${courseBadge(cur.status)}</dd>
          <dt>البداية</dt><dd>${fmtDate(cur.start_date)}</dd>
          <dt>النهاية</dt><dd>${fmtDate(cur.end_date)}</dd>
          <dt>عدد الأسابيع</dt><dd>${cur.weeks_count}</dd>
        </dl>` : emptyState('لا توجد دورة')}
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h2>إحصائيات كل دورة</h2></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الدورة</th><th>الحالة</th><th class="num">المشاركات</th><th class="num">جديدات</th><th class="num">مستمرات</th><th class="num">متوقفات</th><th class="num">عائدات</th><th class="num">منسحبات</th></tr></thead>
        <tbody>${stats.length ? stats.map(s => `<tr>
          <td><a href="#/course/${s.id}">${esc(s.name)}</a> <small>(${s.course_no})</small></td><td>${courseBadge(s.status)}</td>
          <td class="num"><b>${s.total_enrolled}</b></td><td class="num">${s.new_count}</td><td class="num">${s.continuing_count}</td>
          <td class="num">${s.paused_count}</td><td class="num">${s.returned_count}</td><td class="num">${s.withdrawn_count}</td></tr>`).join('')
          : `<tr><td colspan="8">${emptyState('لا توجد دورات')}</td></tr>`}</tbody>
      </table></div>
    </div>`;
  el.querySelector('#course-sel')?.addEventListener('change', e => { location.hash = `#/?course=${e.target.value}`; });
}
