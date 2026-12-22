// أيقونة المعلمة أو المشرفة في كل دورة، منفصلة عن صورتها الشخصية (تحديث 038)
import { sb, run, isAdmin } from './db.js';
import { esc, toast } from './ui.js';
import { avatarHtml, iconPicker } from './imagepick.js';

/** kind: teacher أو user. قبل تنفيذ ملف 038 في Supabase: on = false فتظهر الصور الشخصية كما كانت */
export async function loadCourseIcons(filter = {}) {
  const map = new Map();
  let on = true;
  try {
    let q = sb.from('course_icons').select('course_id, teacher_id, user_id, icon');
    for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
    for (const r of await run(q)) map.set(r.teacher_id ? `teacher|${r.course_id}|${r.teacher_id}` : `user|${r.course_id}|${r.user_id}`, r.icon);
  } catch { on = false; }
  return { on, get: (kind, courseId, ref) => map.get(`${kind}|${courseId}|${ref}`) || null };
}

/**
 * أيقونة الدورة، وإن لم تُحدَّد فالصورة الشخصية. للإدارة: زر يفتح اختيار الأيقونة.
 * p = { kind, ref, course, name, avatar }، label = نص داخل الزر بجانب الأيقونة
 */
export function courseIconHtml(icons, p, size, label = '') {
  const img = avatarHtml(icons.get(p.kind, p.course?.id, p.ref) || p.avatar, p.name, size) + (label ? `<span>${esc(label)}</span>` : '');
  if (!icons.on || !p.course || !isAdmin()) return label ? `<span class="ci-who">${img}</span>` : img;
  const t = `أيقونة ${p.name} في ${p.course.name}`;
  return `<button type="button" class="ci-btn ${label ? 'ci-who' : ''}" data-ci="${p.kind}" data-ref="${p.ref}" data-course="${p.course.id}" data-t="${esc(t)}" data-name="${esc(p.name)}" title="${esc(t)}" aria-label="${esc(t)}">${img}</button>`;
}

/** زر الأيقونة داخل box يفتح نافذة الاختيار، ثم onSaved لإعادة الرسم */
export function bindCourseIcons(box, getIcons, onSaved) {
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-ci]'); if (!b) return;
    const { ci: kind, ref, course, t, name } = b.dataset;
    iconPicker({ title: t, name, current: getIcons().get(kind, course, ref), max: 128, onSave: async v => {
      const col = kind === 'teacher' ? 'teacher_id' : 'user_id';
      if (v) await run(sb.from('course_icons').upsert({ course_id: course, [col]: ref, icon: v, updated_at: new Date().toISOString() }, { onConflict: `course_id,${col}` }));
      else await run(sb.from('course_icons').delete().eq('course_id', course).eq(col, ref));
      toast(v ? 'تم حفظ أيقونة الدورة' : 'أزيلت أيقونة الدورة');
      await onSaved();
    } });
  });
}
