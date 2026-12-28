// تدريب المعلمات (تحديث 084): يشغّل الموقع نفسه على بيانات الأمثلة، ويشرح جلسة التصحيح خطوة خطوة، ويفتح المصحف من خانة الملاحظات.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../js/config.js';
const { T, box } = window.tadreeb, $ = s => document.querySelector(s);
await window.tadreeb.start(SUPABASE_URL, SUPABASE_ANON_KEY);
const g = box.guide ||= { on: true, step: 0 };
if (!/^#\/./.test(location.hash)) history.replaceState(null, '', '#/teacher/' + T);
const row = s => `tr[data-row="ps-${s}"]`, inWeek = n => +$('.tp-weeks .active')?.dataset.week === n, setting = k => box.db.app_settings.find(x => x.key === k).value;
const weeks = box.db.courses.at(-1).weeks_count, lastWeek = weeks, nowWeek = 3, evalWrote = (d, f, s) => d.table === 'teacher_week_evals' && d.rows.some(r => f in r && r[f] && r.period_student_id === 'ps-' + s);

// كل خطوة: العنوان، الشرح، المكان المطلوب، ومتى تنتهي (d = ما حُفظ، أو { click } لما ضُغط)
const STEPS = [
  ['افتحي فترتك', 'هذه صفحتك كما تعرفينها، لكن الطالبات أمثلة. اضغطي «فتح» عند الفترة الأولى.', '.bc-card', () => false],
  [`اختاري «${setting('teacher_field1_name')}» لأمل`, 'أمل دخلت عندك في اللقاء الأول. اختاري لها من القائمة.', `${row('s1')} [data-f="m1_opt1_id"]`, d => evalWrote(d, 'm1_opt1_id', 's1')],
  [`اختاري «${setting('teacher_field2_name')}»`, 'القائمة التي بجانبها، لنفس اللقاء.', `${row('s1')} [data-f="m1_opt2_id"]`, d => evalWrote(d, 'm1_opt2_id', 's1')],
  ['اضغطي خانة الملاحظات', 'يفتح لك المصحف وتحددين الخطأ باللمس. المصحف جديد وتحت التجربة، وفي صفحتك الحالية تكتبين الملاحظة كتابة.', `${row('s1')} [data-f="m1_note"]`, d => d.mushaf],
  ['علّمي النسخ لبشرى', 'إذا كان على الطالبة نسخ اضغطي «نسخ». يظهر الزر لمستويات محددة فقط.', `${row('s2')} [data-copy="m1"]`, d => evalWrote(d, 'm1_copy', 's2')],
  ['جنى موقوفة عن التصحيح', 'لم تنجز بطاقتها، فخاناتها مقفلة حتى تعوّض عند المشرفة. لا تحتاجين شيئًا هنا.', `${row('s3')} .tp-block`, null],
  ['اكتبي ملاحظة عامة عن أمل', 'اضغطي «ملاحظة» تحت اسمها. فيها خانة تقرؤها الطالبة وخانة للإدارة فقط، ثم «حفظ وإغلاق».', `${row('s1')} [data-tnote]`, d => d.table === 'teacher_student_notes'],
  ['غيّري مستوى دانة', 'اختاري مستوى آخر من القائمة، ثم أكدي في النافذة.', `${row('s4')} [data-level]`, d => d.table === 'level_changes'],
  ['افتحي رسالة نهاية الفترة', 'تتجهز لك من تقييماتك لتنسخيها. اقرئيها ثم أغلقي النافذة.', '#tp-msg', d => d.closed && d.closed.includes('رسالة نهاية الفترة')],
  ['اضغطي «حفظ الفترة»', 'خاناتك تُحفظ وحدها، وهذا الزر يؤكد لك أن كل شيء وصل.', '#tp-save-btn', d => d.click?.closest('#tp-save-btn')],
  ['سجّلي إنجاز جزء', 'إذا أنهت طالبة جزءًا: اضغطي «إنجاز جزء»، اختاري الطالبة والجزء، ثم «حفظ».', '#juz-done', d => d.table === 'juz_progress'],
  [`انتقلي للأسبوع ${lastWeek}`, 'زر الاختبار يظهر في آخر أسبوع من الدورة.', `.tp-weeks [data-week="${lastWeek}"]`, d => d.click?.closest(`[data-week="${lastWeek}"]`)],
  ['اختبري دانة', 'اضغطي «اختبار» في سطرها، وفي كل سؤال اضغطي العلامة المناسبة، ثم «حفظ وإغلاق».', `${row('s4')} [data-exam]`, d => d.closed && box.db.juz_exams?.length],
  ['اكتبي أين وصلت الطالبات', 'في نهاية الدورة: اكتبي بجانب كل طالبة أين وصلت، ثم «حفظ».', '#reached', d => d.closed && box.db.course_reached.some(r => r.course_id !== 'c-prev')],
];
const coach = document.createElement('section'); coach.id = 'tdr'; coach.setAttribute('aria-label', 'شرح التدريب'); document.body.prepend(coach);
const save = () => { window.tadreeb.flush(); };
function draw() {
  const s = STEPS[g.step], n = STEPS.length;
  coach.innerHTML = !g.on ? `<div class="tdr-row"><b>صفحة تدريب، الطالبات أمثلة</b><span><button data-g="resume">${s ? 'متابعة الشرح' : 'إعادة التدريب'}</button></span></div>`
    : !s ? `<b>أحسنتِ، هذه جلسة تصحيح كاملة</b><p>جربي الآن على راحتك. لا شيء هنا يصل إلى طالباتك أو إلى الموقع.</p><div class="tdr-row"><span><button class="main" data-g="hide">أجرب وحدي</button><button data-g="reset">إعادة التدريب</button></span></div>`
    : `<div class="tdr-row"><small>تدريب، الخطوة ${g.step + 1} من ${n}</small><span>${g.step ? '<button data-g="back">السابقة</button>' : ''}<button data-g="hide">إخفاء الشرح</button></span></div><b>${s[0]}</b><p>${s[1]}</p><button class="${s[3] ? 'tdr-skip' : 'main'}" data-g="next">${s[3] ? 'تخطي هذه الخطوة' : 'فهمت'}</button>`;
  measure(); aim(true);
}
const measure = () => document.documentElement.style.setProperty('--tdr', coach.offsetHeight + 'px');
new ResizeObserver(measure).observe(coach);
let aimed = null;
/** يحيط المكان المطلوب بإطار. الجدول يُعاد رسمه بعد كل حفظ، فنعيد الإطار كلما اختفى */
function aim(scroll) {
  const s = g.on && STEPS[g.step], el = s ? $(s[2]) : null;
  document.querySelectorAll('.tdr-hint').forEach(e => e !== el && e.classList.remove('tdr-hint'));
  if (!el) { aimed = null; return; }
  el.classList.add('tdr-hint');
  if ((scroll || aimed !== g.step) && !$('.modal-backdrop')) { aimed = g.step; el.scrollIntoView({ block: 'center', inline: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
}
const go = n => { g.step = Math.max(0, n); g.on = true; save(); place(); draw(); };
/** يجهّز الصفحة للخطوة إذا كانت المعلمة في مكان آخر: القائمة لخطوة الفتح، وجدول الفترة الأولى لغيرها */
function place() {
  const table = `#/teacher/${T}?course=${box.db.courses.at(-1).id}&period=p1`;
  if (g.step === 0) { if (location.hash !== '#/teacher/' + T) location.hash = '#/teacher/' + T; return; }
  if (g.step >= STEPS.length) return;
  if (!/period=/.test(location.hash)) { location.hash = table; return; }
  const p = $('[data-period="p1"]'); if (p && !p.classList.contains('active')) p.click();
  const wk = $('.tp-weeks .active') && (g.step < 11 ? nowWeek : g.step === 12 ? lastWeek : null); if (wk && !inWeek(wk)) $(`.tp-weeks [data-week="${wk}"]`)?.click();
}
function event(d) { const s = g.on && STEPS[g.step]; if (s?.[3]?.(d)) setTimeout(() => { if (STEPS[g.step] === s) go(g.step + 1); }, 350); }
coach.addEventListener('click', e => { const b = e.target.closest('[data-g]')?.dataset.g; if (!b) return;
  if (b === 'next') go(g.step + 1); else if (b === 'back') go(g.step - 1);
  else if (b === 'reset' || (b === 'resume' && g.step >= STEPS.length)) window.tadreeb.reset();
  else { g.on = b === 'resume'; save(); if (g.on) place(); draw(); } });
addEventListener('tadreeb', e => { if (e.detail.signOut) return note('هذه صفحة تدريب، فلا يوجد حساب تخرجين منه. أغلقي الصفحة متى أردتِ.'); event(e.detail); });
document.addEventListener('click', e => event({ click: e.target }));
let wasOpen = '';
setInterval(() => { // النوافذ وصفحات الموقع يرسمها الموقع نفسه، فنراقبها من هنا
  const open = $('.modal-backdrop:last-of-type .modal-head h3, .modal-backdrop .modal-head h3')?.textContent || '';
  if (wasOpen && !open) event({ closed: wasOpen }); wasOpen = open;
  if (g.on && g.step === 0 && /period=/.test(location.hash) && $('#table [data-row]')) go(1);
  aim(false);
}, 250);
const note = t => import('../js/ui.js').then(m => m.toast(t, 'info', 6000));

// ---------- المصحف في خانة الملاحظات
const frame = document.createElement('iframe'); frame.id = 'mushaf'; frame.title = 'المصحف والملاحظات'; frame.hidden = true; frame.src = 'mushaf.html?v=84';
const PAGES = { s1: 22, s2: 50, s3: 582, s4: 582, s5: 77, s6: 2 };
document.addEventListener('mousedown', e => { if (e.target.matches('textarea[data-f$="_note"]:not(:disabled)')) e.preventDefault(); }, true); // بدون لوحة المفاتيح
document.addEventListener('click', e => {
  const t = e.target.closest?.('textarea[data-f$="_note"]:not(:disabled)'); if (!t) return;
  const id = t.closest('tr').dataset.row, sid = id.replace('ps-', ''), m = +t.dataset.f[1], w = +$('.tp-weeks .active').dataset.week, api = frame.contentWindow?.openMushaf;
  if (!api) { t.focus(); return note('المصحف ما زال يُحمَّل. انتظري لحظات ثم اضغطي الخانة مرة ثانية.'); }
  t.blur(); frame.hidden = false; document.documentElement.classList.add('tdr-lock');
  api({ sid, name: box.db.students.find(s => s.id === sid)?.full_name || '', meet: (w - 1) * 2 + m, title: `الأسبوع ${w}، ${m === 1 ? 'اللقاء الأول' : 'اللقاء الثاني'}`, page: PAGES[sid] || 1, text: t.value, guide: g.on && g.step === 3 }, (text, count) => {
    frame.hidden = true; document.documentElement.classList.remove('tdr-lock');
    const now = $(`tr[data-row="${id}"] [data-f="m${m}_note"]`) || t; now.value = text; now.dispatchEvent(new Event('change', { bubbles: true })); now.style.height = 'auto'; now.style.height = Math.min(170, now.scrollHeight + 2) + 'px';
    if (count || text) event({ mushaf: true });
  });
});
await import('../js/app.js');
draw(); document.body.append(frame);
