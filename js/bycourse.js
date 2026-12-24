// تقسيم المعلمات والمشرفات حسب الدورة (تحديث 037)
import { esc, courseBadge, toast } from './ui.js';
import { avatarHtml, iconPicker, scaleImage } from './imagepick.js';
import { sb, run, canEdit } from './db.js';
import { themeAttr } from './theme.js';

/** العدد مع التمييز الصحيح: واحدة، اثنتان، 3–10 جمع، وما بعدها مفرد */
export const countText = (n, one, two, few, many) => n === 0 ? `0 ${many}` : n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`;
export const studentsText = n => countText(n, 'طالبة واحدة', 'طالبتان', 'طالبات', 'طالبة');
export const periodsText = n => countText(n, 'فترة واحدة', 'فترتان', 'فترات', 'فترة');
export const teachersText = n => countText(n, 'معلمة واحدة', 'معلمتان', 'معلمات', 'معلمة');
export const groupsText = n => countText(n, 'مجموعة واحدة', 'مجموعتان', 'مجموعات', 'مجموعة');

/** عدد طالبات الفترة من استعلام period_students(count) */
export const periodCount = p => p.period_students?.[0]?.count || 0;
export const periodOrder = (a, b) => a.sort_order - b.sort_order || String(a.name).localeCompare(String(b.name), 'ar');

/**
 * توزيع العناصر على الدورات، الأحدث أولًا. العنصر قد يظهر في أكثر من دورة.
 * courseIds(item) = أرقام دورات العنصر؛ بدون دورات ← قسم «بدون دورة» في الآخر.
 * keep(course) = دورات تظهر حتى لو كانت فارغة.
 */
export function groupByCourse(courses, items, courseIds, keep = () => false) {
  const map = new Map(), none = [];
  const known = new Set(courses.map(c => c.id));
  for (const it of items) {
    const ids = [...new Set(courseIds(it))].filter(id => known.has(id));
    if (!ids.length) none.push(it);
    for (const id of ids) { if (!map.has(id)) map.set(id, []); map.get(id).push(it); }
  }
  const out = [...courses].sort((a, b) => b.course_no - a.course_no).filter(c => map.has(c.id) || keep(c)).map(course => ({ course, items: map.get(course.id) || [] }));
  if (none.length) out.push({ course: null, items: none });
  return out;
}

// الدائرة الصغيرة بجانب اسم الدورة: أيقونة مختارة للدورة، وإلا صورتها، وإلا 📖 (تحديث 039)
let marks = new Map(), marksOn = false;
const markOf = id => { const m = marks.get(id); return m?.icon || m?.thumb || '📖'; };
const circle = id => avatarHtml(markOf(id), '', 40);
// داخل العنصر نفسه حتى يبقى الشكل مضبوطًا ولو كان ملف التنسيق المحفوظ في المتصفح قديمًا
const plain = 'padding:0;border:0;background:none;cursor:pointer;flex-shrink:0;line-height:0;position:relative';
const markHtml = c => canEdit('courses') ? `<button type="button" class="ci-btn bc-img" style="${plain}" data-cimg="${c.id}" data-name="${esc(c.name)}" title="أيقونة ${esc(c.name)}" aria-label="أيقونة ${esc(c.name)}">${circle(c.id)}</button>`
  : `<span class="bc-img" data-cimg="${c.id}" aria-hidden="true">${circle(c.id)}</span>`;

/** نسخة مربعة واضحة من وسط صورة الدورة */
const squareThumb = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.onerror = () => reject(new Error('تعذّر فتح الصورة'));
  img.onload = () => { const s = Math.min(img.width, img.height);
    resolve(scaleImage(img, 160, 160, { x: (img.width - s) / 2, y: (img.height - s) / 2, w: s, h: s }).toDataURL('image/jpeg', 0.92)); };
  img.src = src;
});
const paintMarks = box => box.querySelectorAll('[data-cimg]').forEach(s => { const h = circle(s.dataset.cimg); if (s.innerHTML !== h) s.innerHTML = h; });

/** تعبئة الدوائر بعد رسم الصفحة. صورة الدورة تُصغَّر مرة واحدة وتُحفظ (من حساب الإدارة) */
async function fillMarks(box) {
  try {
    const rows = await run(sb.from('course_marks').select('course_id, icon, thumb'));
    marks = new Map(rows.map(r => [r.course_id, r])); marksOn = true;
    paintMarks(box);
    if (!canEdit('courses')) return;
    for (const { course_id } of await run(sb.from('course_images').select('course_id'))) {
      if (marks.get(course_id)?.thumb) continue;
      try {
        const [r] = await run(sb.from('course_images').select('image').eq('course_id', course_id));
        if (!r) continue;
        const thumb = await squareThumb(r.image);
        await run(sb.from('course_marks').upsert({ course_id, thumb }, { onConflict: 'course_id' }));
        marks.set(course_id, { ...marks.get(course_id), course_id, thumb }); paintMarks(box);
      } catch { /* صورة تالفة: يبقى الرمز */ }
    }
  } catch { marksOn = false; /* قبل تنفيذ ملف 039: يبقى الرمز */ }
}
function pickMark(b, box) {
  const id = b.dataset.cimg;
  if (!marksOn) return toast('لتفعيل أيقونة الدورة نفّذي ملف التحديث 039_course_marks.sql في Supabase', 'warn');
  iconPicker({ title: `أيقونة ${b.dataset.name}`, name: b.dataset.name, current: marks.get(id)?.icon || null, max: 192, onSave: async icon => {
    await run(sb.from('course_marks').upsert({ course_id: id, icon }, { onConflict: 'course_id' }));
    marks.set(id, { ...marks.get(id), course_id: id, icon }); paintMarks(box);
    toast(icon ? 'تم حفظ أيقونة الدورة' : 'رجعت صورة الدورة');
  } });
}

// ما فتحته المستخدمة أو أقفلته يبقى كما هو أثناء التنقل بين الصفحات
const opened = new Map();

/** قائمة الدورات القابلة للفتح والإقفال: الدورة الجارية الأحدث مفتوحة والباقي مقفل */
export function coursesHtml(key, groups, { sub, body, mark = () => '' }) {
  const first = groups.find(g => g.course?.status === 'running') || groups[0];
  return groups.map(g => {
    const id = g.course?.id || 'none', k = `${key}:${id}`, open = opened.has(k) ? opened.get(k) : g === first;
    return `<details class="card bc" data-bc="${id}" ${open ? 'open' : ''}${themeAttr(g.course?.id)}><summary><span class="bc-no">${g.course ? g.course.course_no : '—'}</span>
      ${g.course ? markHtml(g.course) : ''}<span class="bc-t"><b>${esc(g.course ? g.course.name : 'بدون دورة')} ${g.course ? courseBadge(g.course.status) : ''}${mark(g)}</b><small>${sub(g)}</small></span></summary>
      <div class="bc-in">${body(g)}</div></details>`;
  }).join('');
}
export function bindCourses(box, key) {
  fillMarks(box);
  // الضغط على الدائرة يفتح اختيار الأيقونة ولا يفتح أو يقفل الدورة
  box.addEventListener('click', e => { const b = e.target.closest('button[data-cimg]'); if (b) { e.preventDefault(); pickMark(b, box); } });
  box.querySelectorAll('details[data-bc]').forEach(d => d.addEventListener('toggle', () => opened.set(`${key}:${d.dataset.bc}`, d.open)));
}
