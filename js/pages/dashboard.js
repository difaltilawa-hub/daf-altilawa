import { sb, run, rpc, getCourses, currentCourseOf, getSettings, invalidate, isAdmin, isSupervisor, isTeacher, session } from '../db.js';
import { esc, options, pct, courseBadge, fmtDate, emptyState } from '../ui.js';
import { icon } from '../icons.js';

// أقسام الصفحة الرئيسية (تتحكم فيها المديرة والمشرفة العامة من «إعدادات الإدارة»)
export const HOME_SECTIONS = [['announcements', 'الإعلانات والصور'], ['stats', 'بطاقات الإحصائيات'], ['quick_links', 'روابط سريعة (التقارير والصفحات)'],
  ['attendance', 'ملخص الحضور والإنجاز'], ['course', 'بيانات الدورة'], ['per_course', 'جدول إحصائيات كل دورة']];
const QUICK = [['reports', 'chart', 'التقارير'], ['students', 'users', 'الطالبات'], ['attendance', 'checklist', 'الحضور والإنجاز'], ['teachers', 'user', 'المعلمات'], ['supervision', 'flower', 'المشرفات والمتابعة']];
/** عرض الإعلانات (يُستخدم أيضًا في صفحة «مجموعاتي» للمشرفة) */
export function announcementsHtml(list) {
  const safeLink = u => /^https?:\/\//i.test(u || '') ? u : null;
  return list.length ? `<div class="ann-list">${list.map(a => { const l = safeLink(a.link); return `<div class="ann ${a.image ? 'has-img' : ''} wide">
    ${a.image ? (l ? `<a href="${esc(l)}" target="_blank" rel="noopener"><img src="${a.image}" alt="${esc(a.title)}"></a>` : `<img src="${a.image}" alt="${esc(a.title)}">`) : ''}
    ${a.title || a.body || l ? `<div class="ann-body">${a.title ? `<h3>${esc(a.title)}</h3>` : ''}${a.body ? `<p>${esc(a.body)}</p>` : ''}${l ? `<a class="btn sm secondary" href="${esc(l)}" target="_blank" rel="noopener">فتح الرابط</a>` : ''}</div>` : ''}</div>`; }).join('')}</div>` : '';
}
export async function loadAnnouncements() {
  try { return await run(sb.from('home_announcements').select('*').eq('is_active', true).order('sort_order').order('created_at', { ascending: false })); } catch { return []; }
}

const stat = (label, value, cls = '', hint = '') =>
  `<div class="stat ${cls}"><div class="label">${esc(label)}</div><div class="value">${esc(value ?? 0)}</div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;

// أقسام الصفحة الرئيسية التي يمكن إظهارها للزوار (بدون تسجيل دخول)
export const PUBLIC_SECTIONS = HOME_SECTIONS.filter(([k]) => k !== 'quick_links');

/** الصفحة الرئيسية العامة (للزوار والمشرفات): أرقام إجمالية فقط من الدالة public_home */
export function publicHomeHtml(d) {
  const S = d.sections || {}, st = d.stats || {}, c = d.course || null, a = d.attendance || {};
  const recorded = (a.present || 0) + (a.excused || 0) + (a.unexcused || 0);
  return `${S.announcements ? announcementsHtml(d.announcements || []) : ''}
    ${S.stats ? `<div class="stats">
      ${stat('إجمالي الطالبات', st.total_students, 'accent')}
      ${c ? stat('المشاركات في الدورة', c.total_enrolled, 'accent', c.name) : ''}
      ${c ? stat('الجديدات', c.new_count) : ''}${c ? stat('المستمرات', c.continuing_count, 'ok') : ''}
      ${(st.levels || []).map(l => stat(`طالبات ${l.name}`, l.count, '', 'في الدورة الحالية')).join('')}
      ${stat('الأجزاء المنجزة', st.juz_completed_total, 'ok')}
      ${stat('اجتزن اختبارات الأجزاء', st.students_passed_tests, 'ok')}
      ${stat('شهادات صادرة', st.certificates_issued)}</div>` : ''}
    ${(S.attendance && recorded) || (S.course && c) ? `<div class="grid-2">
      ${S.attendance && recorded ? `<div class="card"><h2>الحضور والإنجاز ${c ? `<small>— ${esc(c.name)}</small>` : ''}</h2><dl class="kv">
        <dt>نسبة الحضور</dt><dd>${pct(100 * a.present / recorded)}</dd><dt>بطاقات الإنجاز المنجزة</dt><dd>${a.cards_done} من ${a.cards_eligible}</dd></dl></div>` : ''}
      ${S.course && c ? `<div class="card"><h2>الدورة الحالية</h2><dl class="kv"><dt>الدورة</dt><dd>${esc(c.name)}</dd><dt>الحالة</dt><dd>${courseBadge(c.status)}</dd>
        <dt>البداية</dt><dd>${fmtDate(c.start_date)}</dd><dt>النهاية</dt><dd>${fmtDate(c.end_date)}</dd><dt>عدد الأسابيع</dt><dd>${c.weeks_count}</dd></dl></div>` : ''}</div>` : ''}
    ${S.per_course && (d.per_course || []).length ? `<div class="card"><h2>إحصائيات الدورات</h2><div class="table-wrap"><table>
      <thead><tr><th>الدورة</th><th>الحالة</th><th class="num">المشاركات</th><th class="num">جديدات</th><th class="num">مستمرات</th></tr></thead>
      <tbody>${d.per_course.map(s => `<tr><td>${esc(s.name)}</td><td>${courseBadge(s.status)}</td><td class="num"><b>${s.total_enrolled}</b></td><td class="num">${s.new_count}</td><td class="num">${s.continuing_count}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
}

export async function render(el, { query }) {
  if (isSupervisor() || isTeacher()) {
    const d = await rpc('public_home');
    const tid = session.profile?.teacher_id;
    el.innerHTML = `<div class="page-head"><div><h1>الصفحة الرئيسية</h1><div class="sub">أهلًا بك في دفء التلاوة</div></div>
      <div class="actions">${isSupervisor() ? `<a class="btn" href="#/supervision">${icon('flower')} مجموعاتي</a>` : tid ? `<a class="btn" href="#/teacher/${tid}">${icon('user')} صفحتي</a>` : ''}</div></div>
      ${isTeacher() && !tid ? '<div class="alert warn">لم يُربط حسابك بسجل معلمة بعد. تواصلي مع الإدارة.</div>' : ''}<div id="inbox"></div><div id="pubmsg"></div>${publicHomeHtml(d)}`;
    const M = await import('../messages.js');
    await M.mountInbox(el.querySelector('#inbox'));
    el.querySelector('#pubmsg').innerHTML = await M.publicMessagesHtml();
    return;
  }
  const courses = await getCourses();
  const cur = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  invalidate('settings');
  const [d, stats, sets, anns] = await Promise.all([
    rpc('dashboard_stats', { p_course: cur?.id || null }),
    run(sb.from('v_course_stats').select('*').order('course_no', { ascending: false })),
    getSettings(), loadAnnouncements(),
  ]);
  const L = Object.assign(Object.fromEntries(HOME_SECTIONS.map(([k]) => [k, true])), sets.home_layout || {});
  const on = k => L[k] !== false;
  const c = d.course || {};
  const a = d.attendance || {};
  const recorded = (a.present || 0) + (a.excused || 0) + (a.unexcused || 0);
  el.innerHTML = `
    <div class="page-head">
      <div><h1>الصفحة الرئيسية</h1><div class="sub">${on('stats') ? 'إحصائيات محدثة مباشرة من قاعدة البيانات' : 'أهلًا بك في دفء التلاوة'}</div></div>
      <div class="actions">${isAdmin() ? `<a class="btn ghost sm" href="#/settings?tab=home">${icon('settings')} تخصيص الصفحة</a>` : ''}
        ${courses.length ? `<label class="muted" style="margin:0">الدورة:</label><select id="course-sel" style="width:auto">${options([...courses].reverse(), cur?.id, { label: 'name' })}</select>` : ''}
      </div>
    </div>
    ${!courses.length ? `<div class="alert">لا توجد دورات بعد. ابدئي بـ <a href="#/courses">إنشاء دورة</a> ثم <a href="#/import">استيراد قائمة الطالبات</a>.</div>` : ''}
    ${isAdmin() ? '<div id="msg-box"></div>' : ''}
    ${on('announcements') ? announcementsHtml(anns) : ''}
    ${on('quick_links') ? `<div class="quick-links">${QUICK.map(([h, ic, l]) => `<a class="btn secondary" href="#/${h}">${icon(ic)} ${l}</a>`).join('')}</div>` : ''}
    ${on('stats') ? `<div class="stats">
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
    </div>` : ''}
    ${on('attendance') || on('course') ? `<div class="grid-2">
      ${on('attendance') ? `<div class="card">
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
      </div>` : ''}
      ${on('course') ? `<div class="card">
        <div class="card-head"><h2>بيانات الدورة</h2>${cur ? `<a class="btn sm secondary" href="#/course/${cur.id}">فتح الدورة</a>` : ''}</div>
        ${cur ? `<dl class="kv">
          <dt>الدورة</dt><dd>${esc(cur.name)} (رقم ${cur.course_no})</dd>
          <dt>الحالة</dt><dd>${courseBadge(cur.status)}</dd>
          <dt>البداية</dt><dd>${fmtDate(cur.start_date)}</dd>
          <dt>النهاية</dt><dd>${fmtDate(cur.end_date)}</dd>
          <dt>عدد الأسابيع</dt><dd>${cur.weeks_count}</dd>
        </dl>` : emptyState('لا توجد دورة')}
      </div>` : ''}
    </div>` : ''}
    ${on('per_course') ? `<div class="card">
      <div class="card-head"><h2>إحصائيات كل دورة</h2></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الدورة</th><th>الحالة</th><th class="num">المشاركات</th><th class="num">جديدات</th><th class="num">مستمرات</th><th class="num">متوقفات</th><th class="num">عائدات</th><th class="num">منسحبات</th></tr></thead>
        <tbody>${stats.length ? stats.map(s => `<tr>
          <td><a href="#/course/${s.id}">${esc(s.name)}</a> <small>(${s.course_no})</small></td><td>${courseBadge(s.status)}</td>
          <td class="num"><b>${s.total_enrolled}</b></td><td class="num">${s.new_count}</td><td class="num">${s.continuing_count}</td>
          <td class="num">${s.paused_count}</td><td class="num">${s.returned_count}</td><td class="num">${s.withdrawn_count}</td></tr>`).join('')
          : `<tr><td colspan="8">${emptyState('لا توجد دورات')}</td></tr>`}</tbody>
      </table></div>
    </div>` : ''}`;
  el.querySelector('#course-sel')?.addEventListener('change', e => { location.hash = `#/?course=${e.target.value}`; });
  if (isAdmin()) (await import('../messages.js')).mountAdminMessages(el.querySelector('#msg-box'));
}
