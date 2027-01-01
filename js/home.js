// الصفحة الرئيسية (تحديث 029): الإعلانات ← «دفء التلاوة بالأرقام» ← بطاقات الدورات
// نفس الصفحة للعامة ولطاقم العمل؛ طاقم العمل يرى كل الأرقام + ملخص الحضور.
import { rich, plain } from './rich.js';
import { esc, pct, fmtDate, courseBadge } from './ui.js';
import { themeAttr } from './theme.js';
import { isUnsetLevel } from './constants.js';
import { countText } from './bycourse.js';
import './countdown.js';

export const TOTAL_NUMS = [['t_students', 'إجمالي الطالبات'], ['t_courses', 'إجمالي الدورات'], ['t_meetings', 'لقاءات التلاوة', 'حضرتها الطالبات في كل الدورات'],
  ['t_juz', 'الأجزاء المنجزة'], ['t_certs', 'الشهادات الصادرة'], ['t_exc', 'التميّز خلال دوراتنا'], ['t_levels', 'طالبات كل مستوى', 'حسب آخر مستوى وصلت له الطالبة']];
export const COURSE_NUMS = [['c_total', 'المشاركات في الدورة'], ['c_new', 'المستجدات'], ['c_continuing', 'المستمرات'], ['c_paused', 'المتوقفات', 'كانت معنا وما سجلت في هذه الدورة'],
  ['c_returned', 'العائدات بعد التوقف'], ['c_withdrawn', 'المنسحبات'],
  ['c_juz', 'أتممن جزءًا أو أكثر'], ['c_certs', 'أخذن الشهادة'], ['c_exc', 'المتميزات'], ['c_levels', 'طالبات كل مستوى']];
// لا يظهر مربعها إلا إذا وُجدت طالبات (تحديث 077)
const ONLY_IF_ANY = ['c_juz', 'c_certs', 'c_exc', 't_exc'];
const CLS = { t_exc: 'accent', c_exc: 'accent', c_juz: 'ok', c_certs: 'ok', c_total: 'accent', c_continuing: 'ok', c_paused: 'warn', c_withdrawn: 'err', t_students: 'accent', t_juz: 'ok', t_meetings: 'ok' };

const fmtN = n => Number(n || 0).toLocaleString('en-US');
const safeLink = u => /^https?:\/\//i.test(u || '') ? u : null;
export function announcementsHtml(list) {
  return (list || []).length ? `<div class="ann-list">${list.map(a => { const l = safeLink(a.link); return `<div class="ann ${a.image ? 'has-img' : ''} wide">
    ${a.image ? (l ? `<a href="${esc(l)}" target="_blank" rel="noopener"><img src="${a.image}" alt="${esc(plain(a.title))}"></a>` : `<img src="${a.image}" alt="${esc(plain(a.title))}">`) : ''}
    ${a.title || a.body || l ? `<div class="ann-body">${a.title ? `<h3>${rich(a.title)}</h3>` : ''}${a.body ? `<p>${rich(a.body)}</p>` : ''}${l ? `<a class="btn sm secondary" href="${esc(l)}" target="_blank" rel="noopener">فتح الرابط</a>` : ''}</div>` : ''}
  </div>`; }).join('')}</div>` : '';
}

// مربع المتميزات بشكل بقية المربعات (تحديث 089): مجموع مرات التميز في كل الدورات، وتحته عدد الطالبات
const excHint = n => `حققته ${countText(n, 'طالبة واحدة', 'طالبتان', 'طالبات', 'طالبة')}`;
/**
 * d = نتيجة home_data()
 * staff: يرى كل الأرقام (المخفية عن العامة عليها 🔒) + ملخص الحضور
 * openCourse: إظهار رابط «فتح الدورة» (للإدارة)
 */
export function homeHtml(d, { staff = false, openCourse = false } = {}) {
  const T = d.totals || {}, vis = d.visible || {};
  const hiddenMark = k => staff && vis[k] === false ? '<span class="hn-lock" title="مخفي عن العامة والطالبات">🔒</span>' : '';
  const box = (k, label, value, hint = '') => `<div class="stat ${CLS[k] || ''}" data-num="${k}"><div class="label">${esc(label)} ${hiddenMark(k)}</div><div class="value">${fmtN(value)}</div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
  const nums = (src, list) => list.filter(([k]) => k in src && (src[k] || !ONLY_IF_ANY.includes(k))).map(([k, l, h]) => k.endsWith('_levels')
    ? (src[k] || []).filter(x => !isUnsetLevel(x.name)).map(x => box(k, `طالبات ${x.name}`, x.count, k === 't_levels' ? h : '')).join('')
    : k === 't_exc' ? box(k, l, src[k].n, excHint(src[k].students)) : box(k, l, src[k], h)).join('');
  const totals = nums(T, TOTAL_NUMS);
  const courses = d.courses || [];
  return `<home-counters></home-counters>${announcementsHtml(d.announcements)}
    ${totals ? `<div class="card home-totals"><h2>✨ دفء التلاوة بالأرقام</h2><div class="stats">${totals}</div></div>` : ''}
    ${courses.length ? `<div class="card"><div class="card-head"><h2>الدورات <small class="muted">(اضغطي على الدورة لعرض أرقامها)</small></h2></div>
      <div class="course-list pc-list home-courses">${courses.map(c => {
        const inner = nums(c, COURSE_NUMS);
        const a = c.attendance; const rec = a ? (a.present || 0) + (a.excused || 0) + (a.unexcused || 0) : 0;
        return `<details class="course-item pc-item" data-hcourse="${c.id}" data-look="${c.id}"${themeAttr(c.id)}>
          <summary>${c.image ? `<img class="pc-cover" src="${esc(c.image)}" alt="">` : `<div class="pc-cover pc-ph"><span>📖</span><small>${esc(c.name)}</small></div>`}<b class="pc-name">${esc(c.name)}</b></summary>
          <div class="course-body">
            <div class="pc-head">${courseBadge(c.status)} <small class="muted">${fmtDate(c.start_date)} — ${fmtDate(c.end_date)}</small>
              ${openCourse ? `<a class="btn sm secondary" href="#/course/${c.id}" style="margin-inline-start:auto">فتح الدورة</a>` : ''}</div>
            ${inner ? `<div class="stats">${inner}</div>` : '<div class="muted">لا توجد أرقام معروضة لهذه الدورة.</div>'}
            ${staff && a ? `<div class="section-title">📋 ملخص الحضور والإنجاز <small class="muted">(لطاقم العمل فقط)</small></div>
              ${rec ? `<dl class="kv"><dt>حاضرة / منجزة</dt><dd>${fmtN(a.present)}</dd><dt>غائبة بعذر</dt><dd>${fmtN(a.excused)}</dd><dt>غائبة دون عذر</dt><dd>${fmtN(a.unexcused)}</dd>
                <dt>نسبة الحضور</dt><dd>${pct(100 * a.present / rec)}</dd><dt>بطاقات الإنجاز المنجزة</dt><dd>${fmtN(a.cards_done)} من ${fmtN(a.cards_eligible)}</dd>
                <dt>استحقاقات لم تُسجَّل بعد</dt><dd>${fmtN((a.eligible || 0) - rec)}</dd></dl>` : '<div class="muted">لم يُسجَّل حضور في هذه الدورة بعد.</div>'}` : ''}
          </div></details>`;
      }).join('')}</div></div>` : ''}`;
}
