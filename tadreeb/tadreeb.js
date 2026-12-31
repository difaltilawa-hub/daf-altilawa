// تدريب المعلمات (تحديث 084): يشغّل الموقع نفسه على بيانات الأمثلة، ويشرح جلسة التصحيح خطوة خطوة، ويفتح المصحف من خانة الملاحظات.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../js/config.js';
import { kindsOf, periodsOf } from '../js/training.js';
const { T, box } = window.tadreeb, $ = s => document.querySelector(s);
await window.tadreeb.start(SUPABASE_URL, SUPABASE_ANON_KEY, { kindsOf, periodsOf });
const g = box.guide ||= { on: true, step: 0 };
if (!/^#\/./.test(location.hash)) history.replaceState(null, '', '#/teacher/' + T);
const row = s => `tr[data-row="ps-${s}"]`, inWeek = n => +$('.tp-weeks .active')?.dataset.week === n, setting = k => box.db.app_settings.find(x => x.key === k).value;
const weeks = box.db.courses.at(-1).weeks_count, lastWeek = weeks, nowWeek = 3, evalWrote = (d, f, s) => d.table === 'teacher_week_evals' && d.rows.some(r => f in r && r[f] && r.period_student_id === 'ps-' + s);

// كل خطوة: العنوان، الشرح، المكان المطلوب، ومتى تنتهي (d = ما حُفظ، أو { click } لما ضُغط). لكل فترة طالباتها، والخطوات واحدة
const name = id => box.db.students.find(s => s.id === id).full_name.split(' ')[0];
// تنتهي الخطوة بعد الحفظ وإغلاق النافذة، أيهما جاء آخرًا
const after = (d, t) => { if (d.table === t) { g[t] = true; return !$('.modal-backdrop'); } return d.closed && g[t]; };
const stepsOf = p => { const [A, B, C] = p === 'p2' ? ['s4', 's5', 's6'] : ['s1', 's2', 's3'], a = name(A), b = name(B), c = name(C); return [
  ['افتحي فترتك', 'هذه صفحتك كما تعرفينها، لكن الطالبات أمثلة. اضغطي «فتح» عند الفترة التي باسمك.', '#by-course', () => false],
  [`اختاري «${setting('teacher_field1_name')}» لـ${a}`, `${a} دخلت عندك في اللقاء الأول. اختاري لها من القائمة.`, `${row(A)} [data-f="m1_opt1_id"]`, d => evalWrote(d, 'm1_opt1_id', A)],
  [`اختاري «${setting('teacher_field2_name')}»`, 'القائمة التي بجانبها، لنفس اللقاء.', `${row(A)} [data-f="m1_opt2_id"]`, d => evalWrote(d, 'm1_opt2_id', A)],
  ['حددي مقدار المقرر', `كم مقرر ${a} في هذا اللقاء بالتقريب؟ وإذا لم تجديه في القائمة اختاري «غير ذلك» واكتبيه. يظهر للمشرفة ولا يظهر للطالبة.`, `${row(A)} [data-f="m1_amount"]`, d => evalWrote(d, 'm1_amount', A)],
  ['اضغطي خانة الملاحظات', 'يفتح لك المصحف وتحددين الخطأ باللمس. المصحف جديد وتحت التجربة، وفي صفحتك الحالية تكتبين الملاحظة كتابة.', `${row(A)} [data-f="m1_note"]`, d => d.mushaf],
  [`علّمي النسخ لـ${b}`, 'إذا كان على الطالبة نسخ اضغطي «نسخ». يظهر الزر لمستويات محددة فقط. والكلمات تكتبينها في خانة الملاحظات بجانب 📝، وتقرؤها الطالبة.', `${row(B)} [data-copy="m1"]`, d => evalWrote(d, 'm1_copy', B)],
  [`${c} موقوفة عن التصحيح`, 'لم تنجز بطاقتها، فخاناتها مقفلة حتى تعوّض عند المشرفة. لا تحتاجين شيئًا هنا.', `${row(C)} .tp-block`, null],
  [`اكتبي ملاحظة عامة عن ${a}`, 'اضغطي «ملاحظة» تحت اسمها. فيها خانة تقرؤها الطالبة وخانة للإدارة فقط، ثم «حفظ وإغلاق».', `${row(A)} [data-tnote]`, d => d.table === 'teacher_student_notes'],
  [`غيّري مستوى ${b}`, 'اختاري مستوى آخر من القائمة، ثم أكدي في النافذة.', `${row(B)} [data-level]`, d => d.table === 'level_changes'],
  ['افتحي رسالة نهاية الفترة', 'تتجهز لك من تقييماتك لتنسخيها. اقرئيها ثم أغلقي النافذة.', '#tp-msg', d => d.closed && d.closed.includes('رسالة نهاية الفترة')],
  ['اضغطي «حفظ الفترة»', 'خاناتك تُحفظ وحدها، وهذا الزر يؤكد لك أن كل شيء وصل.', '#tp-save-btn', d => d.click?.closest('#tp-save-btn')],
  ['سجّلي إنجاز جزء', 'إذا أنهت طالبة جزءًا: اضغطي «إنجاز جزء»، اختاري الطالبة والجزء، ثم «حفظ».', '#juz-done', d => d.table === 'juz_progress'],
  [`انتقلي للأسبوع ${lastWeek}`, 'زر الاختبار يظهر في آخر أسبوع من الدورة.', `.tp-weeks [data-week="${lastWeek}"]`, d => d.click?.closest(`[data-week="${lastWeek}"]`)],
  ['اختبري الطالبة المستحقة', 'اضغطي «اختبار» في سطرها، وفي كل سؤال اضغطي العلامة المناسبة، ثم «حفظ وإغلاق».', '#table [data-exam]', d => after(d, 'juz_exams')],
  ['اكتبي أين وصلت الطالبات', 'في نهاية الدورة: اكتبي بجانب كل طالبة أين وصلت، ثم «حفظ».', '#reached', d => after(d, 'course_reached')],
]; };
const shared = !!box.code, watch = box.who === 'admin';
g.p ||= 'p1'; if (watch) g.on = false;
let STEPS = stepsOf(g.p);
const coach = document.createElement('section'); coach.id = 'tdr'; coach.setAttribute('aria-label', 'شرح التدريب'); document.body.prepend(coach);
const save = () => { window.tadreeb.flush(); };

// ---------- آخر التغييرات: من كتب، ولمن، وماذا
let logOpen = watch;
const WHO = { admin: 'الإدارة', p1: box.db.teacher_periods[0].name, p2: box.db.teacher_periods[1].name };
const label = (t, id) => box.db[t].find(x => x.id === id)?.[t === 'levels' ? 'name' : 'label'] || 'خيار محذوف';
/** سطر بالكلام العادي لما كُتب، أو فارغ لما لا يهم المتابعة (تفاصيل المصحف مثلًا تظهر في نص الملاحظة) */
function logText({ tbl, id, data: d }) {
  const r = box.db[tbl]?.find(x => x.id === id) || {}, sid = r.student_id || d?.student_id || String(r.period_student_id || d?.period_student_id || '').replace('ps-', ''), s = box.db.students.find(x => x.id === sid), juz = n => `الجزء ${n}`;
  if (tbl === 'teacher_week_evals') { const said = ['m1', 'm2'].flatMap((m, i) => { const l = [];
      for (const n of [1, 2]) { const k = `${m}_opt${n}_id`; if (d && k in d) l.push(d[k] ? label('teacher_field_options', d[k]) : `مسحت «${setting(`teacher_field${n}_name`)}»`); }
      if (d && m + '_amount' in d) l.push(d[m + '_amount'] ? `المقرر: ${d[m + '_amount']}` : 'مسحت المقرر');
      if (d && m + '_copy' in d && (d[m + '_copy'] || r[m + '_copy'] === false && 'id' in r && !d.created_at)) l.push(d[m + '_copy'] ? 'عليها نسخ' : 'ألغت النسخ');
      if (d && m + '_note' in d) l.push(d[m + '_note'] ? `ملاحظة: ${d[m + '_note'].replaceAll('\n', '، ')}` : 'مسحت الملاحظة');
      if (d && m + '_copy_text' in d) l.push(d[m + '_copy_text'] ? `النسخ: ${d[m + '_copy_text'].replaceAll('\n', '، ')}` : 'مسحت النسخ');
      return l.length ? [`${i ? 'اللقاء الثاني' : 'اللقاء الأول'}: ${l.join('، ')}`] : []; });
    return s && said.length ? [s, `الأسبوع ${r.week_no ?? d.week_no}، ${said.join('، ')}`] : null; }
  if (!s) return null;
  if (tbl === 'period_students') return [s, d ? 'أُضيفت للفترة' : 'أُزيلت من الفترة'];
  if (tbl === 'level_changes') return d && [s, `انتقلت إلى ${label('levels', d.to_level_id)}`];
  if (tbl === 'juz_progress') return d?.completed && [s, `أنجزت ${juz(r.juz_no)}`];
  if (tbl === 'juz_exams') return d && [s, `اختبار ${juz(r.juz_no)}`];
  if (tbl === 'course_reached') return d?.reached && [s, `وصلت: ${d.reached}`];
  if (tbl === 'teacher_student_notes') return d?.body && [s, `${r.kind === 'admin' ? 'ملاحظة للإدارة' : 'ملاحظة للطالبة'}: ${d.body}`];
  return null;
}
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
function logHtml() {
  const list = [...(box.log || [])].reverse().map(x => [x, logText(x)]).filter(x => x[1]).slice(0, 30);
  return `<div class="tdr-log" tabindex="0" role="log" aria-label="آخر التغييرات">${list.map(([x, [s, t]]) => `<div><small>${new Date(x.at).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' })}، ${esc(WHO[x.who])}</small><span><strong>${esc(s.full_name)}</strong>: ${esc(t)}</span></div>`).join('') || '<div>لم تكتب أحد شيئًا بعد.</div>'}</div>`;
}
function draw(scroll = true) {
  const s = STEPS[g.step], n = STEPS.length;
  coach.innerHTML = (!g.on ? `<div class="tdr-row"><b>${watch ? 'متابعة التجربة' : 'صفحة تدريب، الطالبات أمثلة'}</b><span>${watch ? '' : `<button data-g="resume">${s ? 'متابعة الشرح' : 'إعادة التدريب'}</button>`}</span></div>`
    : !s ? `<b>أحسنتِ، هذه جلسة تصحيح كاملة</b><p>جربي الآن على راحتك. لا شيء هنا يصل إلى طالباتك أو إلى فتراتك الحقيقية.</p><div class="tdr-row"><span><button class="main" data-g="hide">أجرب وحدي</button><button data-g="reset">إعادة التدريب</button></span></div>`
    : `<div class="tdr-row"><small>تدريب، الخطوة ${g.step + 1} من ${n}</small><span>${g.step ? '<button data-g="back">السابقة</button>' : ''}<button data-g="hide">إخفاء الشرح</button></span></div><b>${s[0]}</b><p>${s[1]}</p><button class="${s[3] ? 'tdr-skip' : 'main'}" data-g="next">${s[3] ? 'تخطي هذه الخطوة' : 'فهمت'}</button>`) + (shared ? `<div class="tdr-row tdr-more"><span><button data-g="add">＋ إضافة طالبة</button><button data-g="log" aria-expanded="${!!logOpen}">آخر التغييرات</button></span><small role="status">${window.tadreeb.offline ? 'لا يوجد اتصال. ما تكتبينه محفوظ ويصل عند رجوعه' : 'التجربة مشتركة بينكن'}</small></div>${logOpen ? logHtml() : ''}` : '');
  measure(); aim(scroll);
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
  const table = `#/teacher/${T}?course=${box.db.courses.at(-1).id}&period=${g.p}`;
  if (g.step === 0) { if (location.hash !== '#/teacher/' + T) location.hash = '#/teacher/' + T; return; }
  if (g.step >= STEPS.length) return;
  if (!/period=/.test(location.hash)) { location.hash = table; return; }
  const p = $(`[data-period="${g.p}"]`); if (p && !p.classList.contains('active')) p.click();
  const wk = $('.tp-weeks .active') && (g.step < 12 ? nowWeek : g.step === 13 ? lastWeek : null); if (wk && !inWeek(wk)) $(`.tp-weeks [data-week="${wk}"]`)?.click();
}
function event(d) { const s = g.on && STEPS[g.step]; if (s?.[3]?.(d)) setTimeout(() => { if (STEPS[g.step] === s) go(g.step + 1); }, 350); }
coach.addEventListener('click', e => { const b = e.target.closest('[data-g]')?.dataset.g; if (!b) return;
  if (b === 'next') go(g.step + 1); else if (b === 'back') go(g.step - 1);
  else if (b === 'add') addStudent(); else if (b === 'log') { logOpen = !logOpen; draw(); }
  else if (shared && (b === 'reset' || (b === 'resume' && g.step >= STEPS.length))) { delete g.juz_exams; delete g.course_reached; go(0); }
  else if (b === 'reset' || (b === 'resume' && g.step >= STEPS.length)) window.tadreeb.reset();
  else { g.on = b === 'resume'; save(); if (g.on) place(); draw(); } });
addEventListener('tadreeb', e => { if (e.detail.signOut) return note('هذه صفحة تدريب، فلا يوجد حساب تخرجين منه. أغلقي الصفحة متى أردتِ.'); event(e.detail); });
document.addEventListener('click', e => event({ click: e.target }));
let wasOpen = '';
setInterval(() => { // النوافذ وصفحات الموقع يرسمها الموقع نفسه، فنراقبها من هنا
  const open = $('.modal-backdrop:last-of-type .modal-head h3, .modal-backdrop .modal-head h3')?.textContent || '';
  if (wasOpen && !open) event({ closed: wasOpen }); wasOpen = open;
  const at = /period=(p[12])/.exec(location.hash)?.[1];
  if (g.on && g.step === 0 && at && $('#table [data-row]')) { g.p = at; if (!watch) box.who = at; STEPS = stepsOf(at); go(1); }
  aim(false);
}, 250);
const note = t => import('../js/ui.js').then(m => m.toast(t, 'info', 6000));

// ---------- المصحف في خانة الملاحظات
const frame = document.createElement('iframe'); frame.id = 'mushaf'; frame.title = 'المصحف والملاحظات'; frame.hidden = true; frame.src = 'mushaf.html?v=86';
const PAGES = { s1: 22, s2: 50, s3: 582, s4: 22, s5: 50, s6: 582 };
document.addEventListener('mousedown', e => { if (e.target.matches('textarea[data-f$="_note"]:not(:disabled)')) e.preventDefault(); }, true); // بدون لوحة المفاتيح
document.addEventListener('click', e => {
  const t = e.target.closest?.('textarea[data-f$="_note"]:not(:disabled)'); if (!t) return;
  const id = t.closest('tr').dataset.row, sid = id.replace('ps-', ''), m = +t.dataset.f[1], w = +$('.tp-weeks .active').dataset.week, api = frame.contentWindow?.openMushaf;
  if (!api) { t.focus(); return note('المصحف ما زال يُحمَّل. انتظري لحظات ثم اضغطي الخانة مرة ثانية.'); }
  t.blur(); frame.hidden = false; document.documentElement.classList.add('tdr-lock');
  api({ sid, name: box.db.students.find(s => s.id === sid)?.full_name || '', meet: (w - 1) * 2 + m, title: `الأسبوع ${w}، ${m === 1 ? 'اللقاء الأول' : 'اللقاء الثاني'}`, page: PAGES[sid] || 1, text: t.value, guide: g.on && g.step === 4 }, (text, count) => {
    frame.hidden = true; document.documentElement.classList.remove('tdr-lock');
    const now = $(`tr[data-row="${id}"] [data-f="m${m}_note"]`) || t; now.value = text; now.dispatchEvent(new Event('change', { bubbles: true })); now.style.height = 'auto'; now.style.height = Math.min(170, now.scrollHeight + 2) + 'px';
    if (count || text) event({ mushaf: true });
  });
});
await import('../js/app.js');
draw(); document.body.append(frame);

// ---------- التجربة المشتركة: ما كتبته الأخريات يظهر في الصفحة المفتوحة
const ui = await import('../js/ui.js'), app = await import('../js/app.js'), data = await import('../js/db.js');
let pending = [], redrawing = false, lastTouch = 0; ['pointerdown', 'keydown', 'input', 'scroll', 'touchmove'].forEach(e => addEventListener(e, () => { lastTouch = Date.now(); }, { capture: true, passive: true }));
// لا نعيد الرسم والمعلمة تكتب أو تختار أو عندها نافذة مفتوحة
const busy = () => redrawing || !frame.hidden || !!$('.modal-backdrop') || Date.now() - lastTouch < 1500 || document.activeElement?.matches('[data-amt-text]') || (document.activeElement?.matches('#view input, #view textarea') && !!document.activeElement.value);
/** يعيد رسم الصفحة في مكانها: نفس الفترة والأسبوع والتمرير، والقديمة ظاهرة حتى تجهز الجديدة */
async function redraw(rows = []) {
  redrawing = true; const view = $('#view'), y = scrollY, x = view.querySelector('.table-wrap')?.scrollLeft, period = view.querySelector('[data-period].active')?.dataset.period;
  const ghost = view.cloneNode(true), was = view.querySelectorAll('select, input, textarea'); ghost.id = ''; ghost.inert = true; ghost.querySelectorAll('select, input, textarea').forEach((f, i) => { f.value = was[i].value; }); ghost.querySelectorAll('[id]').forEach(f => f.removeAttribute('id'));
  view.before(ghost); view.style.display = 'none';
  try { data.invalidate(); await app.rerender(); const p = period && view.querySelector(`[data-period="${period}"]`); if (p && !p.classList.contains('active')) p.click(); }
  finally { ghost.remove(); view.style.display = ''; redrawing = false; }
  const wrap = view.querySelector('.table-wrap'); if (wrap && x != null) wrap.scrollLeft = x; scrollTo(0, y); aimed = g.step; aim(false);
  for (const { t, id, keys } of rows) { const r = t === 'teacher_week_evals' && box.db[t].find(e => e.id === id); if (!r || !inWeek(r.week_no)) continue; // الخانة التي وصلت الآن تلمع لحظات
    for (const k of keys || []) (view.querySelector(`tr[data-row="${r.period_student_id}"] [data-f="${k}"]`) || view.querySelector(`tr[data-row="${r.period_student_id}"] [data-copy="${k.replace('_copy', '')}"]`))?.classList.add('tdr-new'); }
}
let mustReload = false;
addEventListener('tadreeb-news', e => { pending.push(...e.detail.rows); if (logOpen) { const top = $('.tdr-log')?.scrollTop; draw(false); if (top) $('.tdr-log').scrollTop = top; } if (e.detail.rows.some(r => r.t === 'mushaf')) frame.contentWindow?.mushafNews?.(); });
addEventListener('tadreeb-net', () => draw(false));
addEventListener('tadreeb-stale', () => { mustReload = true; });
setInterval(() => {
  if (busy()) return;
  if (mustReload) { mustReload = false; window.tadreeb.flush(); return location.reload(); } // تغيّرت الإعدادات أو بدأت تجربة جديدة
  if (pending.length) { const rows = pending; pending = []; redraw(rows).catch(console.error); }
}, 500);

function addStudent() {
  const open = $('[data-period].active')?.dataset.period || g.p, sel = (list, on) => list.map(x => `<option value="${esc(x.id)}" ${x.id === on ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  ui.formModal({ title: 'إضافة طالبة للتجربة', submitText: 'إضافة',
    fields: `<div class="field"><label>اسم الطالبة *<input name="name" required maxlength="60"></label><div class="help">اسم للتجربة فقط، لا يُضاف إلى طالبات الموقع.</div></div>
      <div class="field"><label>الفترة<select name="period">${sel(box.db.teacher_periods, open)}</select></label></div><div class="field"><label>المستوى<select name="level">${sel(box.db.levels)}</select></label></div>`,
    onSubmit: async d => { const t = d.name.trim(); if (!t) throw new Error('اكتبي اسم الطالبة'); window.tadreeb.addStudent({ name: t, level: d.level, period: d.period }); ui.toast('أُضيفت الطالبة للتجربة'); setTimeout(() => redraw().catch(console.error), 50); } });
}
