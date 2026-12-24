import { sb, run, rpc, getCourses, currentCourseOf, getSettings, invalidate, isAdmin, isSupervisor, isTeacher, canEdit, canOpen, session } from '../db.js';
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

export async function render(el) {
  // تحديث 029: نفس ترتيب الصفحة العامة، مع كل الأرقام لطاقم العمل
  let d;
  try { d = await rpc('home_data'); }
  catch (e) { el.innerHTML = `<div class="alert warn">الصفحة الرئيسية الجديدة تحتاج تنفيذ ملف التحديث <b>029_home_page.sql</b> في Supabase.</div>`; return; }
  const { homeHtml } = await import('../home.js');
  // المستخدمة انتقلت لصفحة ثانية أثناء التحميل: لا نكتب فوقها
  if (location.hash.replace(/^#\/?/, '').split('?')[0] !== '') return;
  const tid = session.profile?.teacher_id;
  el.innerHTML = `<div class="page-head"><div><h1>الصفحة الرئيسية</h1><div class="sub">أهلًا بك في دفء التلاوة</div></div>
      <div class="actions">${isAdmin() ? `<a class="btn ghost sm" href="#/settings?tab=home">${icon('settings')} تخصيص الصفحة</a>` : ''}
        ${isSupervisor() ? `<a class="btn" href="#/supervision">${icon('flower')} مجموعاتي</a>` : ''}${isTeacher() && tid ? `<a class="btn" href="#/teacher/${tid}">${icon('user')} صفحتي</a>` : ''}</div></div>
    ${isTeacher() && !tid ? '<div class="alert warn">لم يُربط حسابك بسجل معلمة بعد. تواصلي مع الإدارة.</div>' : ''}
    ${canEdit('courses') && !(d.courses || []).length ? `<div class="alert">لا توجد دورات بعد. ابدئي بـ <a href="#/courses">إنشاء دورة</a> ثم <a href="#/import">استيراد قائمة الطالبات</a>.</div>` : ''}
    <div id="msg-box"></div><div id="due-box"></div><div id="miss-box"></div>
    ${homeHtml(d, { staff: true, openCourse: canOpen('course') })}`;
  (await import('../messages.js')).newMsgNotice(el.querySelector('#msg-box'));
  if (canOpen('juz')) (await import('../duetests.js')).dueNotice(el.querySelector('#due-box')); // المستحقات للاختبار (تحديث 058)
  if (isAdmin() || isSupervisor()) (await import('../missing.js')).missingNotice(el.querySelector('#miss-box')); // بيانات ناقصة (تحديث 044)
}
