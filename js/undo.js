// زر «تراجع» (تحديث 067): يرجع آخر ما فعلته صاحبة الحساب كما كان، خطوة خطوة، خلال ٢٤ ساعة.
// السجل والتراجع نفسه في قاعدة البيانات (067_undo.sql). قبل تنفيذ الملف لا يظهر الزر.
import { plain } from './rich.js';
import { sb, session, run, invalidate } from './db.js';
import { esc, modal, toast, toastError, fmtDateTime } from './ui.js';
import { ensureSaved } from './savequeue.js';
import { resetMissing } from './missing.js';

// اسم ما تغيّر: [واحد، جمع]
const N = {
  students: ['طالبة', 'طالبات'], student_aliases: ['اسم آخر لطالبة', 'أسماء أخرى لطالبات'], enrollments: ['بيانات طالبة في الدورة', 'بيانات طالبات في الدورة'], level_changes: ['مستوى طالبة', 'مستويات طالبات'],
  enrollment_notes: ['ملاحظة', 'ملاحظات'], enrollment_tags: ['علامة لطالبة', 'علامات لطالبات'], attendance: ['حضور وإنجاز', 'خانات حضور وإنجاز'], evaluations: ['تقييم', 'تقييمات'],
  juz_progress: ['جزء', 'أجزاء'], juz_tests: ['اختبار جزء', 'اختبارات أجزاء'], juz_exams: ['اختبار جزء', 'اختبارات أجزاء'], certificates: ['شهادة', 'شهادات'], certificate_files: ['ملف شهادة', 'ملفات شهادات'],
  course_reached: ['ما وصلت له الطالبة', 'ما وصلت له الطالبات'], student_actions: ['إجراء لطالبة', 'إجراءات لطالبات'], courses: ['دورة', 'دورات'], course_requirements: ['خانة استحقاق', 'خانات استحقاق'],
  teachers: ['معلمة', 'معلمات'], teacher_periods: ['فترة', 'فترات'], period_students: ['طالبة في فترة', 'طالبات في فترة'], teacher_week_evals: ['تقييم المعلمة', 'تقييمات المعلمة'], tour_done: ['إنجاز في الجولة', 'إنجاز في الجولة لطالبات'], tour_rounds: ['جولة جديدة', 'جولات جديدة'], copy_done: ['إنجاز نسخ', 'إنجاز نسخ لطالبات'], student_uploads: ['مراجعة تعويض أو نسخ', 'مراجعات تعويض أو نسخ'], teacher_student_notes: ['ملاحظة المعلمة', 'ملاحظات المعلمة'],
  teacher_field_options: ['خيار في قوائم المعلمات', 'خيارات في قوائم المعلمات'], teacher_message_templates: ['نص الرسالة', 'نصوص الرسائل'], combined_pages: ['صفحة مجمّعة', 'صفحات مجمّعة'], combined_page_items: ['عنصر في صفحة مجمّعة', 'عناصر في صفحة مجمّعة'],
  sup_groups: ['مجموعة مشرفة', 'مجموعات مشرفات'], sup_members: ['مشرفة على مجموعة', 'مشرفات على مجموعات'], sup_students: ['طالبة في مجموعة', 'طالبات في مجموعة'], sup_marks: ['رمز متابعة', 'رموز متابعة'], sup_activity_marks: ['رمز نشاط', 'رموز أنشطة'],
  sup_symbols: ['رمز', 'رموز'], sup_master_symbols: ['رمز', 'رموز'], admin_messages: ['رسالة', 'رسائل'], message_targets: ['مستلمة رسالة', 'مستلمات رسالة'], message_replies: ['رد على رسالة', 'ردود على رسائل'], message_reactions: ['تفاعل مع رسالة', 'تفاعلات مع رسائل'],
  home_announcements: ['إعلان', 'إعلانات'], levels: ['مستوى', 'مستويات'], tags: ['علامة', 'علامات'], tag_courses: ['دورة لعلامة', 'دورات لعلامة'], note_types: ['نوع ملاحظة', 'أنواع ملاحظات'], requirement_types: ['نوع استحقاق', 'أنواع استحقاق'], profiles: ['حساب', 'حسابات'],
  student_transfers: ['نقل طالبة', 'نقل طالبات'], booking_offers: ['حجز مسبق لطالبة', 'حجز مسبق لطالبات'], booking_rounds: ['فتح الحجز المسبق', 'فتح الحجز المسبق'],
  excellence_manual: ['طالبة متميزة', 'طالبات متميزات'], excellence_messages: ['رسالة المتميزات', 'رسائل المتميزات'], excellence_seen: ['قراءة رسالة التميز', 'قراءات رسالة التميز'],
  course_images: ['صورة دورة', 'صور دورات'], course_marks: ['أيقونة دورة', 'أيقونات دورات'], course_icons: ['أيقونة دورة', 'أيقونات دورات'], course_themes: ['شكل دورة', 'أشكال دورات'], site_fonts: ['خط', 'خطوط'], import_batches: ['استيراد', 'عمليات استيراد'],
};
const SETTINGS = { app_settings: 'إعدادات الموقع', course_setups: 'إعدادات خاصة بدورة', course_student_view: 'ما تراه الطالبة' };
const OP = { I: 'إضافة', U: 'تعديل', D: 'حذف' };
// ما يُقرأ مرة واحدة عند فتح الموقع: يلزم فتحه من جديد حتى يظهر الرجوع
const RELOAD = new Set(['app_settings', 'course_themes', 'site_fonts', 'profiles', 'course_images']);

const count = (n, [one, many]) => n === 1 ? one : n === 2 ? `${many} (2)` : `${many} (${n})`;
export function itemText({ t, op, n, names = [] }) {
  const what = SETTINGS[t] || count(n, N[t] || ['بيانات', 'بيانات']);
  return `${OP[op]} ${what}${names.length ? `: ${names.slice(0, 3).map(plain).join('، ')}${n > names.length && names.length >= 3 ? ' وغيرهن' : ''}` : ''}`;
}
const actionHtml = a => a.items.length ? `<ul class="un-items">${a.items.slice(0, 6).map(i => `<li>${esc(itemText(i))}</li>`).join('')}${a.items.length > 6 ? '<li>وتغييرات أخرى معها</li>' : ''}</ul>` : '<p>تغيير بلا أثر باقٍ</p>';

const CSS = `
.undo-btn { position: fixed; bottom: 4.6rem; left: 1rem; z-index: 90; display: inline-flex; align-items: center; gap: .4rem; padding: .5rem .95rem; border: 1.5px solid var(--rose-300, #e8b4c6); border-radius: 999px; background: #fff; color: var(--rose-800); font: inherit; font-size: .9rem; font-weight: 700; cursor: pointer; box-shadow: 0 4px 14px rgba(61, 43, 51, .16); }
.undo-btn:hover, .undo-btn:focus-visible { background: var(--rose-50, #fdf3f6); }
.undo-btn b { font-size: 1.15rem; line-height: 1; }
.un-items { margin: .5rem 0; padding-inline-start: 1.2rem; }
.un-time { color: var(--muted, #7d6a72); font-size: .85rem; }
body:has(.tp-save) .undo-btn { bottom: 6.5rem; }
@media (max-width: 640px) { body:has(.tp-save) .undo-btn { bottom: 9.8rem; } .undo-btn { padding: .45rem .75rem; font-size: .82rem; } }
@media print { .undo-btn { display: none; } }`;

let route = null, off = false, timer = null, wired = false, signedIn = false;
const list = n => run(sb.rpc('undo_list', { p_limit: n }));

function button(show) {
  let b = document.getElementById('undo-btn');
  if (!show) { b?.remove(); return; }
  if (b) return;
  b = document.createElement('button'); b.id = 'undo-btn'; b.className = 'undo-btn'; b.type = 'button'; b.title = 'التراجع عن آخر شيء فعلتِه';
  b.innerHTML = '<b aria-hidden="true">↶</b> تراجع'; b.addEventListener('click', openUndo); document.body.appendChild(b);
}
async function refresh() {
  if (off || !signedIn || !session.profile) return button(false);
  try { const any = (await list(1)).length > 0; button(any && signedIn); }
  catch (e) { if (['PGRST202', '42883', '42501'].includes(e.raw?.code)) { off = true; button(false); } } // الملف لم يُنفَّذ بعد
}
const later = () => { clearTimeout(timer); timer = setTimeout(refresh, 700); };

export function initUndo(rerender) {
  route = rerender; signedIn = true; button(false);
  if (!wired) {
    wired = true; window.addEventListener('dt-wrote', later);
    // بعد الخروج من حساب الإدارة لا يبقى الزر فوق صفحة الطالبة أو صفحة الزوار (تحديث 124)
    sb.auth.onAuthStateChange((_, s) => { if (!s) { signedIn = false; clearTimeout(timer); button(false); } });
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const said = sessionStorage.getItem('dt_undone'); if (said) { sessionStorage.removeItem('dt_undone'); toast(said); }
  }
  refresh();
}

let opening = false;
async function openUndo() {
  if (opening) return; opening = true;
  try {
    if (!(await ensureSaved({ leaving: false }))) return; // ما زال ينتظر الإرسال
    show(await list(2));
  } catch (e) { toastError(e); } finally { opening = false; }
}

const WHY = {
  changed: 'لا يمكن التراجع عن هذا العمل، لأن البيانات نفسها تغيّرت بعده أو أُضيف عليها شيء جديد. لم يتغير أي شيء. الضغطة التالية على «تراجع» تنتقل للعمل الذي قبله.',
  newer: 'فعلتِ شيئًا أحدث من جهاز أو نافذة أخرى. اضغطي «تراجع» مرة ثانية لترينه.',
  busy: 'الموقع مشغول بحفظ بيانات أخرى الآن. لم يتغير شيء، أعيدي المحاولة بعد لحظات.',
  empty: 'لا يوجد شيء للتراجع عنه.',
};

function show(acts) {
  if (!acts.length) { button(false); return toast(WHY.empty, 'info'); }
  const [a, prev] = acts;
  const m = modal({ title: 'التراجع عن آخر شيء فعلتِه', body: `<div id="un-now">${actionHtml(a)}<div class="un-time">${fmtDateTime(a.at)}</div></div>
      <p>سيرجع كل شيء كما كان قبله.</p>${prev?.items.length ? `<div class="un-time">الذي قبله: ${esc(itemText(prev.items[0]))}</div>` : ''}`,
    foot: '<button class="btn" id="un-go">↶ نعم، تراجعي عنه</button><button class="btn ghost" data-close>إلغاء</button>' });
  m.el.querySelector('#un-go').addEventListener('click', async e => {
    e.target.disabled = true;
    try {
      const r = await run(sb.rpc('undo_last', { p_action: a.action })); m.close();
      if (!r.ok) { toast(WHY[r.reason] || WHY.busy, 'warn', 9000); return refresh(); }
      const said = 'تم التراجع، ورجع كل شيء كما كان قبله';
      if (r.tables.some(t => RELOAD.has(t))) { try { sessionStorage.setItem('dt_undone', said); } catch { /* بدون تخزين */ } return location.reload(); }
      invalidate(); resetMissing(); const y = scrollY; await route(); scrollTo(0, y); toast(said); refresh();
    } catch (err) { toastError(err.raw?.code === '57014' ? new Error('هذا العمل كبير جدًا (آلاف الخانات) ولا يمكن التراجع عنه دفعة واحدة. لم يتغير شيء.') : err); e.target.disabled = false; }
  });
}
