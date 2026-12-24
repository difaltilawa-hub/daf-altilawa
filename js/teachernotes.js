// ملاحظتا المعلمة عن الطالبة في الدورة (تحديث 064): واحدة تظهر في ملف الطالبة، وواحدة للإدارة فقط.
// من يقرأ كل نوع تحدده قاعدة البيانات (teacher_student_notes)، فالممنوع لا يصل إلى الجهاز أصلًا.
import { sb, fetchAll, isAdmin } from './db.js';
import { esc, fmtDate, modal, toast } from './ui.js';
import { save, typing, pendingOps, ensureSaved } from './savequeue.js';

const TABLE = 'teacher_student_notes', ON = 'student_id,course_id,teacher_id,kind';
/** الملاحظات المسموح بقراءتها حسب الشروط، أو null قبل تنفيذ ملف 064 */
export const loadNotes = match => fetchAll(() => sb.from(TABLE).select('*, teachers(full_name)').match(match).order('created_at').order('id'))
  .catch(e => { if (['42P01', 'PGRST205', 'PGRST200'].includes(e.raw?.code)) return null; throw e; });

/** ملاحظات معلمة في دورة: Map من «الطالبة|النوع» إلى النص، ومعها ما لم يصل للخادم بعد */
export async function loadTeacherNotes(courseId, teacherId) {
  const waiting = pendingOps(TABLE), list = await loadNotes({ course_id: courseId, teacher_id: teacherId });
  if (!list) return null;
  const map = new Map(list.map(n => [`${n.student_id}|${n.kind}`, n.body]));
  for (const o of [...waiting, ...pendingOps(TABLE)]) { const x = o.row || o.match; if (x.course_id !== courseId || x.teacher_id !== teacherId) continue;
    const k = `${x.student_id}|${x.kind}`; if (o.row) map.set(k, o.row.body); else map.delete(k); }
  return map;
}

export function noteButton(notes, sid) {
  const has = notes.has(sid + '|student') || notes.has(sid + '|admin');
  return `<div class="no-print" style="margin-top:.25rem"><button type="button" class="btn sm ${has ? 'secondary' : 'ghost'}" data-tnote>${has ? '💬 ملاحظة ✓' : '💬 ملاحظة'}</button></div>`;
}

/** نافذة الملاحظتين. تُحفظ عند الإغلاق بأي طريقة، ولا تصل للطالبة وهي نصف مكتوبة */
export function openNotes({ s, courseId, teacherId, notes, own, onClose }) {
  const field = (kind, title, help) => `<div class="field"><label for="tn-${kind}">${title}</label><textarea id="tn-${kind}" data-kind="${kind}" rows="4" maxlength="2000">${esc(notes.get(`${s.student_id}|${kind}`) || '')}</textarea><div class="help">${help}</div></div>`;
  const m = modal({ title: s.full_name,
    body: field('student', '💬 ملاحظة تظهر في ملف الطالبة', 'اختيارية. الطالبة تقرأها في صفحتها.')
      + (own || isAdmin() ? field('admin', '🔒 ملاحظة للإدارة فقط', 'اختيارية. لا تظهر للطالبة ولا للمشرفات.') : ''),
    foot: '<button type="button" class="btn" id="tn-save">حفظ وإغلاق</button>',
    onClose: () => { sync(); typing.delete(sync); onClose?.(); } });
  const sync = () => m.el.querySelectorAll('[data-kind]').forEach(i => {
    const kind = i.dataset.kind, k = `${s.student_id}|${kind}`, body = i.value.trim(); if (body === (notes.get(k) || '')) return;
    if (body) notes.set(k, body); else notes.delete(k);
    const match = { student_id: s.student_id, course_id: courseId, teacher_id: teacherId, kind };
    const base = { table: TABLE, key: Object.values(match).join('|'), hold: true, label: `${s.full_name} · ${kind === 'admin' ? 'ملاحظة للإدارة' : 'ملاحظة في ملفها'}` };
    save(body ? { ...base, action: 'upsert', row: { ...match, body }, onConflict: ON } : { ...base, action: 'delete', match });
  });
  typing.add(sync);
  m.el.querySelector('#tn-save').addEventListener('click', async e => {
    e.target.disabled = true; sync();
    if (await ensureSaved({ leaving: false })) { toast('تم الحفظ'); m.close(); } else e.target.disabled = false;
  });
}

/** عرض ملاحظات: { body, updated_at, teacher, course? } */
export const notesHtml = list => list.map(n => `<div class="note-item"><div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(n.body)}</div>
  <div class="meta"><span>${[n.course, n.teacher].filter(Boolean).map(esc).concat(fmtDate(String(n.updated_at).slice(0, 10))).join(' · ')}</span></div></div>`).join('');
export const asNote = n => ({ body: n.body, updated_at: n.updated_at, teacher: n.teachers?.full_name });
