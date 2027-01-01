import { noteOf, noteBox, hasCopyText } from '../copytext.js';
import { juzChips, juzShort, juzDoneModal } from '../juzpick.js';
import { save, typing, pendingOps, saveInfo, ensureSaved, problemText, changesText } from '../savequeue.js';
import { prevReachedMap, prevReachedHtml, absentOptions, metInWeek } from '../reached.js';
import { openReachedPaste } from '../reachedpaste.js';
import { sb, run, fetchAll, getCourses, getFieldOptions, getSettings, getCourseSetups, settingsWith, optionsForCourse, getLevels, levelsForCourse, currentCourseOf, canEdit, canOpen, isAdmin, isStaff, isMyTeacherPage, invalidate } from '../db.js';
import { setPageCourse } from '../theme.js';
import { openLevelChange } from '../components.js';
import { esc, options, emptyState, formModal, modal, toast, toastError, confirmDialog, arCompare, debounce, participationBadge } from '../ui.js';
import { icon } from '../icons.js';
import { juzLabel } from '../constants.js';
import { normalizeName, parseNameList, matchEntries, similarity, plainName } from '../normalize.js';
import { exportXlsx } from '../xlsx.js';
import { loadDue, waitAttr } from '../duetests.js';
import { loadExams, isTested, openExam, openExamMessage } from '../juzexam.js';
import { loadTeacherNotes, noteButton, openNotes } from '../teachernotes.js';
import { openPeriodMessage } from '../periodmsg.js';
import { openTeacherForm } from './teachers.js';
import { avatarHtml, iconPicker } from '../imagepick.js';
import { loadCourseIcons, courseIconHtml, bindCourseIcons } from '../courseicons.js';
import { groupByCourse, coursesHtml, bindCourses, periodCount, periodOrder, studentsText, periodsText } from '../bycourse.js';
import { isWithdrawn, withdrawnHtml, activePeriodCounts } from '../withdrawn.js';
import { loadMoves, movesByPs, lastPlaceHtml, beforeMove, formerHtml, saveLast } from '../transfer.js';
import { amountsOf, amountField, amountChip, readAmount } from '../amounts.js';

/** مستويات علامة النسخ: من الإعدادات، وإن لم تُحدَّد فالمستوى الذي في اسمه «الثاني» */
export function copyLevelIds(settings, levels) {
  const ids = settings.copy_level_ids;
  if (Array.isArray(ids)) return new Set(ids);
  return new Set(levels.filter(l => /الثاني|ثاني/.test(l.name) || /(^|\D)2(\D|$)/.test(l.name)).map(l => l.id));
}
const copyBtn = (m, on, dis) => `<button type="button" class="tp-copy ${on ? 'on' : ''}" data-copy="${m}" aria-pressed="${on}" title="${on ? 'على الطالبة نسخ — اضغطي للإلغاء' : 'اضغطي إذا كان على الطالبة نسخ'}" ${dis ? 'disabled' : ''}>✍️ ${on ? 'عليها نسخ' : 'نسخ'}</button>`;

/** قائمة منسدلة ملونة حسب الخيار المختار */
export function colorSelect(opts, selected, attrs = '', disabled = false) {
  const cur = opts.find(o => o.id === selected);
  const style = cur ? `style="background:${cur.color}22;border-color:${cur.color};color:${cur.color};font-weight:600"` : '';
  return `<select class="inline-input" ${attrs} ${style} ${disabled ? 'disabled' : ''}><option value="">—</option>${opts.filter(o => o.is_active || o.id === selected)
    .map(o => `<option value="${o.id}" ${o.id === selected ? 'selected' : ''} style="color:${o.color};font-weight:600">${esc(o.label)}</option>`).join('')}</select>`;
}
export const optionChip = o => o ? `<span class="badge" style="background:${o.color}22;color:${o.color};border:1px solid ${o.color}55">${esc(o.label)}</span>` : '—';

/** قراءة قسم قد لا يكون مفعّلًا في قاعدة البيانات. غير ذلك من الأخطاء يظهر للمستخدمة ولا يُعرض كأنه «لا توجد بيانات» (تحديث 042) */
const optional = q => q.catch(e => { if (['42P01', 'PGRST205'].includes(e.raw?.code)) return []; throw e; });

/** أسماء ملصوقة لفترة أُنشئت في دورة أخرى، تُراجع بعد الانتقال إلى صفحتها */
let pendingNames = null;

/** الدورة التي تفتح عليها صفحة المعلمة: دورتها المختارة، وإلا أحدث دورة لها فيها فترات، وإلا الدورة الحالية (تحديث 036) */
async function homeCourse(teacher, courses) {
  const own = courses.find(c => c.id === teacher.course_id);
  if (own) return own;
  const has = new Set((await run(sb.from('teacher_periods').select('course_id').eq('teacher_id', teacher.id))).map(p => p.course_id));
  return courses.filter(c => has.has(c.id)).sort((a, b) => b.course_no - a.course_no)[0] || currentCourseOf(courses);
}

/** حساب المعلمة: دوراتها وتحت كل دورة فتراتها، والفترة تفتح جدول طالباتها (تحديث 037) */
async function renderMyCourses(el, id) {
  const [icons, tRows, courses, periods] = await Promise.all([loadCourseIcons({ teacher_id: id }), run(sb.from('teachers').select('*').eq('id', id)), getCourses(),
    run(sb.from('teacher_periods').select('id, name, time_text, sort_order, course_id, period_students(count)').eq('teacher_id', id)).then(l => activePeriodCounts(l))]);
  const teacher = tRows[0];
  if (!teacher) { el.innerHTML = '<div class="alert err">المعلمة غير موجودة</div>'; return; }
  const groups = groupByCourse(courses, [...periods].sort(periodOrder), p => [p.course_id]);
  el.innerHTML = `<div class="page-head"><div><h1>${avatarHtml(teacher.avatar, teacher.full_name, 44)} ${esc(teacher.full_name)}</h1><div class="sub">دوراتي — اختاري الفترة لفتح طالباتك</div></div></div>
    <div id="by-course">${groups.length ? coursesHtml('mine', groups, {
      mark: g => { const ic = g.course && icons.get('teacher', g.course.id, id); return ic ? `<span class="ci-course">${avatarHtml(ic, teacher.full_name, 28)}</span>` : ''; },
      sub: g => `${periodsText(g.items.length)} · ${studentsText(g.items.reduce((a, p) => a + periodCount(p), 0))}`,
      body: g => `<div class="bc-grid">${g.items.map(p => `<a class="bc-card" href="#/teacher/${id}?course=${p.course_id}&period=${p.id}"><div class="bc-top">${avatarHtml('🕊️', p.name, 36)}<div><b>${esc(p.name)}</b><small>${p.time_text ? esc(p.time_text) + ' · ' : ''}${studentsText(periodCount(p))}</small></div><span class="btn sm secondary">فتح</span></div></a>`).join('')}</div>`,
    }) : `<div class="card">${emptyState('لم تُضَف لك فترات بعد. تواصلي مع المديرة.', 'user')}</div>`}</div>`;
  bindCourses(el.querySelector('#by-course'), 'mine');
}

export async function render(el, { id, query }) {
  invalidate('courses'); // تاريخ بداية الدورة يحدد الأسبوع الحالي
  const own = isMyTeacherPage(id); // المعلمة في صفحتها هي
  if (own && !query.course && !query.period) return renderMyCourses(el, id);
  const [tRows, courses, allOpts, settings0, levels, setups] = await Promise.all([run(sb.from('teachers').select('*').eq('id', id)), getCourses(), getFieldOptions(), getSettings(), getLevels(), getCourseSetups()]);
  const teacher = tRows[0];
  if (!teacher) { el.innerHTML = '<div class="alert err">المعلمة غير موجودة</div>'; return; }
  if (!courses.length) { el.innerHTML = `<div class="alert">لا توجد دورات بعد. <a href="#/courses">أنشئي دورة</a> أولًا.</div>`; return; }
  const course = courses.find(c => c.id === query.course) || await homeCourse(teacher, courses);
  setPageCourse(course.id);
  // القوائم وأسماؤها حسب إعدادات الدورة (تحديث 034)
  const settings = settingsWith(settings0, setups, course.id), courseOpts = optionsForCourse(allOpts, setups, course.id);
  const f1 = settings.teacher_field1_name || 'القائمة 1', f2 = settings.teacher_field2_name || 'القائمة 2';
  const M = [['m1', 'اللقاء الأول'], ['m2', 'اللقاء الثاني']];
  const opts1 = courseOpts.filter(o => o.field_no === 1), opts2 = courseOpts.filter(o => o.field_no === 2);
  // علامة النسخ: لطالبات المستويات المحددة في الإعدادات (الافتراضي: المستوى الثاني) — تحديث 030
  const copyLv = copyLevelIds(settings, levels);
  const amounts = amountsOf(settings), openOther = new Set(); // مقدار المقرر، وما اختير فيه «غير ذلك» ولم يُكتب بعد (تحديث 088)
  const askCopyText = hasCopyText(), autoCopy = new Set(); let copyText = true; // سطر 📝 داخل خانة الملاحظات (تحديث 098)
  const ro = !canEdit('teachers');
  const canEval = canEdit('teacher_evals') || own; // المعلمة تقيّم طالباتها فقط، ولا تدير الفترات
  const canLevel = canEdit('courses') || own, canJuz = canEdit('juz') || own, canExam = own || canEdit('juz') || canEdit('teacher_evals'), linked = isStaff() || own; // linked: يفتح اسم الطالبة ملفها
  let periods = [], rows = [], enr = [], courseAssign = [], blocks = new Map(), evals = new Map(), edits = [], juzP = [], dueJuz = new Map(), lockJuz = new Map(), exams = null, tnotes = null, reached = new Map(), prevR = new Map(), moves = [], mvOf = new Map();
  // أسابيع الدورة: لكل أسبوع لقاءان. الأسبوع الافتراضي = الأسبوع الحالي حسب تاريخ بداية الدورة
  const WEEKS = Math.max(1, course.weeks_count || 5);
  const weekNow = () => { if (!course.start_date) return 1; const d = Math.floor((Date.now() - new Date(course.start_date + 'T00:00:00').getTime()) / 864e5); return Math.min(WEEKS, Math.max(1, Math.floor(d / 7) + 1)); };
  const WK_KEY = `tp_week_${id}_${course.id}`;
  const state = { period: query.period || '', q: '', o1: '', o2: '', level: '', week: Math.min(WEEKS, +(query.week || sessionStorage.getItem(WK_KEY) || weekNow())) };
  const ev = r => evals.get(`${r.id}|${state.week}`) || {};
  const setEval = row => { const k = `${row.period_student_id}|${row.week_no}`; evals.set(k, { ...(evals.get(k) || {}), ...row }); };
  const setReached = (sid, v) => v ? reached.set(sid, v) : reached.delete(sid);
  // اللقاء مقفل إذا جاء بعد بطاقة غير منجزة لم تُعوَّض (mi = 1 أو 2)
  const withOther = (r, mi) => beforeMove(mvOf.get(r.id), id, state.week, mi); // لقاء كان مع معلمتها السابقة (تحديث 108)
  const lockedMeeting = (r, mi) => { const b = blocks.get(r.student_id); return !!b && (state.week > b.week_no || (state.week === b.week_no && mi > b.day_no)); };

  async function load() {
    [periods, enr] = await Promise.all([
      run(sb.from('teacher_periods').select('*').eq('teacher_id', id).eq('course_id', course.id).order('sort_order').order('name')),
      fetchAll(() => sb.from('v_enrollments').select('student_id, course_id, full_name, student_no, participation_status, enrolled_on, withdrawn_on, current_level_id, current_level_name').eq('course_id', course.id)),
    ]);
    enr = enr.map(e => ({ ...e, full_name: plainName(e.full_name) })); // أسماء الطالبات عند المعلمات بدون إيموجي
    moves = await loadMoves(course.id); mvOf = movesByPs(moves);
    const pids = periods.map(p => p.id);
    const since = Date.now(), waiting = pendingOps('teacher_week_evals');
    rows = pids.length ? await fetchAll(() => sb.from('period_students').select('*').in('period_id', pids).order('id')) : [];
    const saved = new Map();
    const psIds = rows.map(r => r.id);
    for (let i = 0; i < psIds.length; i += 150) {
      const part = await optional(fetchAll(() => sb.from('teacher_week_evals').select('*').in('period_student_id', psIds.slice(i, i + 150)).order('id')));
      for (const w of part) saved.set(`${w.period_student_id}|${w.week_no}`, w);
    }
    // ما لم يصل للخادم بعد، وما أُدخل أثناء هذا التحميل، يظهر في خانته ولا تبدو فارغة
    evals = saved; edits = edits.filter(x => x.at >= since);
    for (const { row } of [...waiting, ...edits, ...pendingOps('teacher_week_evals')]) setEval(row);
    // الطالبات الموقوفات عن التصحيح (بطاقة غير منجزة لم تُعوَّض عند المشرفة)
    blocks = new Map();
    try { for (const b of await run(sb.rpc('card_blocks', { p_course: course.id }))) if (!blocks.has(b.student_id)) blocks.set(b.student_id, b); } catch { /* قبل تحديث 012 */ }
    // الأجزاء المنجزة لطالبات الدورة (تحديث 014)
    prevR = await prevReachedMap(courses, course, rows.map(r => r.student_id));
    reached = new Map((await optional(fetchAll(() => sb.from('course_reached').select('student_id, reached').eq('course_id', course.id)))).map(r => [r.student_id, r.reached]));
    for (const o of pendingOps('course_reached')) { const x = o.row || o.match; if (x.course_id === course.id) setReached(x.student_id, o.row?.reached); }
    juzP = await optional(fetchAll(() => sb.from('juz_progress').select('student_id, juz_no, completed, teacher_id').eq('course_id', course.id)));
    // المستحقات للاختبار من طالبات المعلمة، وعلاماتهن (تحديث 063)
    if (canExam || canOpen('juz')) {
      const [d, x] = await Promise.all([loadDue(course, id), loadExams(course.id)]);
      dueJuz = new Map(d.due.map(y => [y.s.student_id, y.juz.map(j => j.n)])); lockJuz = d.locked; exams = x;
    }
    if (canEval) tnotes = await loadTeacherNotes(course.id, id); // ملاحظتا المعلمة عن الطالبة (تحديث 064)
    courseAssign = await fetchAll(() => sb.from('period_students').select('id, student_id, period_id, teacher_periods(name, teacher_id, teachers(full_name))').eq('course_id', course.id));
    if (state.period && !periods.some(p => p.id === state.period)) state.period = '';
    if (!state.period && periods.length) state.period = periods[0].id;
  }
  await load(); copyText = await askCopyText;
  const enrOf = sid => enr.find(e => e.student_id === sid) || {};
  // المنسحبة تخرج من الجدول والأعداد والتصدير، وتظهر في سطر «المنسحبات» آخر الصفحة (تحديث 040)
  const isOut = r => isWithdrawn(enrOf(r.student_id));
  const label = a => `${a.teacher_periods?.teacher_id === id ? 'هذه المعلمة' : 'المعلمة ' + (a.teacher_periods?.teachers?.full_name || '')} / ${a.teacher_periods?.name || ''}`;
  /** أماكن توزيع الطالبة الأخرى في نفس الدورة (غير الفترة المحددة) */
  const otherPlaces = (sid, exceptPeriod) => courseAssign.filter(a => a.student_id === sid && a.period_id !== exceptPeriod);
  const dupNote = r => { const o = otherPlaces(r.student_id, r.period_id); return o.length ? `<br><span class="badge warn" title="${esc(o.map(label).join('، '))}">⚠ مكررة: ${esc(o.map(label).join('، '))}</span>` : ''; };

  // زر «اختبار» في آخر لقاء. ما اعتمدت الإدارة نتيجته يبقى للعلم فقط
  const lastWeek = () => state.week === WEEKS && canExam && !!exams;
  const examCell = r => { const due = dueJuz.get(r.student_id) || [], done = [...exams.values()].filter(x => x.student_id === r.student_id && isTested(x) && !due.includes(x.juz_no)), lock = (lockJuz.get(r.student_id) || []).filter(x => x.old && !done.some(y => y.juz_no === x.n)), many = due.length + done.length + lock.length > 1, j = n => many ? `<small>${esc(juzShort(n))}</small>` : '';
    return due.map(n => { const t = isTested(exams.get(`${r.student_id}|${n}`)); return `<button type="button" class="btn sm ${t ? 'jx-done' : ''}" data-exam="${n}" title="اختبار ${esc(juzLabel(n))}"><span>${t ? '✓ اختُبرت' : 'اختبار'}${j(n)}</span></button>`; }).join('')
      + done.map(x => `<span class="badge ok" title="${esc(juzLabel(x.juz_no))}">✓ اختُبرت${j(x.juz_no)}</span>`).join('')
      + lock.map(x => `<button type="button" class="btn sm jw" ${waitAttr(x)}><span>🔒 اختبار${j(x.n)}</span></button>`).join(''); };

  function visibleRows() {
    const q = normalizeName(state.q);
    return rows.filter(r => !isOut(r) && (state.period === 'all' || r.period_id === state.period)
      && (!q || normalizeName(enrOf(r.student_id).full_name).includes(q))
      && (!state.o1 || ev(r).m1_opt1_id === state.o1 || ev(r).m2_opt1_id === state.o1) && (!state.o2 || ev(r).m1_opt2_id === state.o2 || ev(r).m2_opt2_id === state.o2)
      && (!state.level || enrOf(r.student_id).current_level_id === state.level))
      .sort((a, b) => arCompare(enrOf(a.student_id).full_name, enrOf(b.student_id).full_name));
  }

  // «أين وصلت» للمنسحبة: لازمة لمن حضرت مع المعلمة، واختيارية لمن لا لقاء لها (تحديث 087)
  const absent = absentOptions(allOpts);
  const metWithMe = sid => { const ids = new Set(rows.filter(r => r.student_id === sid).map(r => r.id)); return [...evals.values()].some(v => ids.has(v.period_student_id) && metInWeek(v, absent).length > 0); };
  const saveReached = (sid, v) => {
    setReached(sid, v);
    const base = { table: 'course_reached', key: `${course.id}|${sid}`, hold: true, label: `${enrOf(sid).full_name} · أين وصلت` };
    save(v ? { ...base, action: 'upsert', row: { student_id: sid, course_id: course.id, reached: v, teacher_id: id }, onConflict: 'student_id,course_id' }
      : { ...base, action: 'delete', match: { student_id: sid, course_id: course.id } });
  };
  const goneReached = i => { const v = i.value.trim(), sid = i.dataset.gone; if (v === (reached.get(sid) || '')) return; saveReached(sid, v); goneMarks(); };
  /** عدد المنسحبات في الفترة المعروضة اللاتي حضرن ولم تُكتب لهن أين وصلت */
  const goneDue = () => { const n = new Set(rows.filter(r => isOut(r) && (state.period === 'all' || r.period_id === state.period) && !reached.has(r.student_id) && metWithMe(r.student_id)).map(r => r.student_id)).size; return n ? `باقي «أين وصلت»: ${studentsText(n)}` : ''; };
  // يتغير التنبيه مع الكتابة دون إعادة رسم الخانات
  function goneMarks() {
    table.querySelectorAll('[data-gone-due]').forEach(b => { b.style.display = reached.has(b.dataset.goneDue) ? 'none' : ''; });
    const text = goneDue(), sum = table.querySelector('.wd summary'); let b = sum?.querySelector('[data-wd-due]'); if (!sum) return;
    if (!b) { sum.insertAdjacentHTML('beforeend', ' <span class="badge warn" data-wd-due></span>'); b = sum.querySelector('[data-wd-due]'); }
    b.textContent = text; b.style.display = text ? '' : 'none';
  }
  const goneField = (sid, met) => { const p = prevR.get(sid), has = reached.has(sid);
    return `<div class="cb-line no-print" style="margin-top:.45rem"><label for="gone-${sid}"><b>🏁 أين وصلت</b> ${met ? `<span class="badge warn" data-gone-due="${sid}"${has ? ' style="display:none"' : ''}>باقي تُكتب</span>` : '<small class="muted">ما لها لقاء مسجّل معك، فالكتابة اختيارية</small>'}</label>
      <div style="display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;margin-top:.3rem"><input class="inline-input" id="gone-${sid}" data-gone="${sid}" maxlength="300" style="flex:1 1 180px;max-width:380px" value="${esc(reached.get(sid) || '')}" placeholder="مثال: سورة البقرة آية 50"><button type="button" class="btn sm" data-gone-save>حفظ</button></div>${!has && p ? prevReachedHtml(p) : ''}</div>`; };

  /** المنسحبات في الفترة المعروضة مع كل ما سُجّل لهن، ومعها خانة «أين وصلت» */
  function withdrawnBox() {
    const name = e => !linked ? esc(e.full_name) : `<a href="#/student/${e.student_id}">${esc(e.full_name)}</a>`, opt = oid => oid ? optionChip(allOpts.find(o => o.id === oid)) : '';
    const list = rows.filter(r => isOut(r) && (state.period === 'all' || r.period_id === state.period)).map(r => ({ r, e: enrOf(r.student_id) })).sort((a, b) => arCompare(a.e.full_name, b.e.full_name));
    const shown = new Set();
    return withdrawnHtml(`teacher:${id}:${course.id}`, list.map(({ r, e }) => {
      const lines = Array.from({ length: WEEKS }, (_, i) => i + 1).flatMap(w => { const v = evals.get(`${r.id}|${w}`) || {};
        return M.map(([m, l]) => { const bits = [opt(v[m + '_opt1_id']), opt(v[m + '_opt2_id']), amountChip(v[m + '_amount']), v[m + '_copy'] ? '<span class="badge warn">✍️ عليها نسخ</span>' : '', noteOf(v, m) ? `<small>${esc(noteOf(v, m))}</small>` : ''].filter(Boolean);
          return bits.length ? `<div class="cb-line"><span class="cb-when">الأسبوع ${w} · ${l}</span> ${bits.join(' ')}</div>` : ''; }); });
      if (canEval && !shown.has(r.student_id)) { shown.add(r.student_id); lines.push(`${lines.some(Boolean) ? '' : '<div class="muted">ما لها تقييم مسجّل</div>'}${goneField(r.student_id, metWithMe(r.student_id))}`); }
      else if (reached.has(r.student_id)) lines.push(`<div class="cb-line">🏁 ${esc(reached.get(r.student_id))}</div>`);
      return { name: name(e), since: e.withdrawn_on, sub: [state.period === 'all' && periods.find(p => p.id === r.period_id)?.name, e.current_level_name].filter(Boolean).join(' · '), body: lines.join('') };
    }), canEval ? { due: goneDue(), note: 'لا تدخل المنسحبات في المتابعة ولا التقارير. من حضرت معك اكتبي أين وصلت.' } : {});
  }

  /** الأسابيع التي سُجّل فيها شيء للفترة المعروضة */
  const filledWeeks = () => { const ids = new Set(rows.filter(r => !isOut(r) && (state.period === 'all' || r.period_id === state.period)).map(r => r.id));
    return new Set([...evals.values()].filter(v => ids.has(v.period_student_id) && v.week_no <= WEEKS && M.some(([m]) => v[m + '_opt1_id'] || v[m + '_opt2_id'] || noteOf(v, m) || v[m + '_copy'] || v[m + '_amount'])).map(v => v.week_no)); };

  /** حالة الحفظ بجانب زر «حفظ الفترة»، وتمييز الخانات التي لم تُقبل */
  function drawSave() {
    const out = el.querySelector('#tp-save-text'); if (!out) return;
    const { total, rejected, lastSaved } = saveInfo(), t = lastSaved?.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
    out.className = rejected.length ? 'bad' : total ? 'wait' : 'ok';
    out.textContent = rejected.length ? `✖ لم يُقبل ${changesText(rejected.length)} — اضغطي «حفظ الفترة» للتفاصيل` : total ? (problemText() ? `⚠️ ${problemText()} — ${changesText(total)} بانتظار الحفظ` : '⏳ جاري الحفظ…') : `✅ كل ما أدخلتِه محفوظ${t ? ` (آخر حفظ ${t})` : ''}`;
    const bad = new Map(rejected.map(o => [o.key, o.error]));
    el.querySelectorAll('tr[data-row] [data-f]').forEach(i => { const e = bad.get(`${i.closest('tr').dataset.row}|${state.week}|${i.dataset.f}`); i.classList.toggle('tp-bad', !!e); if (e) i.title = e; else i.removeAttribute('title'); });
  }

  function drawPeriods() {
    el.querySelector('#moved').innerHTML = formerHtml(moves, id);
    el.querySelector('#periods').innerHTML = periods.length ? `<div class="tabs" style="margin-bottom:0">${periods.map(p => {
      const n = rows.filter(r => r.period_id === p.id && !isOut(r)).length;
      return `<button data-period="${p.id}" class="${state.period === p.id ? 'active' : ''}">${esc(p.name)}${p.time_text ? ` <small>(${esc(p.time_text)})</small>` : ''} <span class="badge grey">${n}</span></button>`;
    }).join('')}<button data-period="all" class="${state.period === 'all' ? 'active' : ''}">كل الفترات <span class="badge grey">${rows.filter(r => !isOut(r)).length}</span></button></div>`
      : `<div class="alert">لا توجد فترات لهذه المعلمة في «${esc(course.name)}». ${ro ? '' : 'اضغطي «إضافة فترة» للبدء.'}</div>`;
  }

  function drawTable() {
    const box = el.querySelector('#table');
    if (!periods.length) { box.innerHTML = ''; return; }
    const p = periods.find(x => x.id === state.period);
    const list = visibleRows();
    const all = state.period === 'all';
    const filled = filledWeeks(), lastFilled = Math.max(0, ...filled), scroll = box.querySelector('.table-wrap')?.scrollLeft || 0;
    box.innerHTML = `
      <div class="card-head" style="margin-top:1rem">
        <h3>${all ? 'كل الفترات' : esc(p.name)}${!all && p.time_text ? ` <small class="muted">${esc(p.time_text)}</small>` : ''} <small class="muted">— ${list.length} طالبة</small></h3>
        <div class="actions">${canEval && list.length ? '<button type="button" class="btn sm secondary" id="tp-msg">💌 رسالة نهاية الفترة</button>' : ''}${lastWeek() && [...exams.values()].some(isTested) ? '<button type="button" class="btn sm secondary" id="tp-exmsg">📝 رسالة نتائج الاختبار</button>' : ''}${!all && !ro ? `<button class="btn sm" id="add-st">${icon('plus')} إضافة طالبات للفترة</button>
          <button class="btn sm secondary" id="paste-st">📋 لصق أسماء الطالبات</button>
          <button class="btn sm ghost" id="edit-p">${icon('edit')} تعديل الفترة</button>
          <button class="btn sm danger" id="del-p">${icon('trash')} حذف الفترة</button>` : ''}</div>
      </div>
      <div class="sg-weeks tp-weeks"><span class="muted">الأسبوع</span>${Array.from({ length: WEEKS }, (_, i) => `<button class="sg-chip ${i + 1 === state.week ? 'active' : ''}" data-week="${i + 1}" ${filled.has(i + 1) ? 'data-has title="فيه تقييمات مسجّلة"' : ''}>${i + 1}</button>`).join('')}<small class="muted">— لكل أسبوع لقاءان${filled.size ? '، والنقطة تعني أن الأسبوع فيه تقييمات مسجّلة' : ''}</small></div>
      ${lastFilled && !filled.has(state.week) ? `<div class="alert tp-other">لا توجد تقييمات في الأسبوع ${state.week} بعد. آخر ما سُجّل موجود في الأسبوع ${lastFilled}. <button type="button" class="btn sm secondary" data-week="${lastFilled}">فتح الأسبوع ${lastFilled}</button></div>` : ''}
      ${!all && p.notes ? `<div class="alert">${esc(p.notes)}</div>` : ''}
      ${!opts1.length && !opts2.length ? `<div class="alert warn">لم تُحدَّد خيارات الخانتين المنسدلتين بعد. ${isAdmin() ? `أضيفيها من <a href="#/settings?tab=teacherFields${setups.some(x => x.course_id === course.id) ? '&course=' + course.id : ''}">الإعدادات ← دورات جديدة ← قوائم المعلمات</a>.` : ''}</div>` : ''}
      ${(n => n ? `<div class="alert no-print" id="tp-due">📝 المستحقات للاختبار: ${studentsText(n)}. ${state.week === WEEKS ? 'إذا بتختبر الطالبة، اضغطي «اختبار» في يسار سطرها.' : `زر الاختبار يظهر في آخر لقاء (الأسبوع ${WEEKS}).`}</div>` : '')(canExam && exams ? new Set(list.filter(r => dueJuz.has(r.student_id)).map(r => r.student_id)).size : 0)}
      <div class="table-wrap"><table class="tp-table">
        <thead><tr><th class="num" rowspan="2">#</th><th rowspan="2">الطالبة</th>${all ? '<th rowspan="2">الفترة</th>' : ''}<th rowspan="2">المستوى</th>
          ${M.map(([, l]) => `<th colspan="3" style="text-align:center;border-inline-start:2px solid var(--rose-200)">${l} <small class="muted">— الأسبوع ${state.week}</small></th>`).join('')}${lastWeek() ? '<th rowspan="2" class="jx-col">الاختبار</th>' : ''}${ro ? '' : '<th rowspan="2"></th>'}</tr>
          <tr>${M.map(() => `<th style="border-inline-start:2px solid var(--rose-200)">${esc(f1)}</th><th>${esc(f2)}</th><th>ملاحظات</th>`).join('')}</tr></thead>
        <tbody>${list.length ? list.map((r, i) => { const e = enrOf(r.student_id); return `<tr data-row="${r.id}">
          <td class="num muted">${i + 1}</td>
          <td style="min-width:115px">${!linked ? `<b class="nm">${esc(e.full_name)}</b>` : `<a href="#/student/${r.student_id}">${esc(e.full_name)}</a>`}${lastPlaceHtml(mvOf.get(r.id))}${prevReachedHtml(prevR.get(r.student_id))}${dupNote(r)}${reached.has(r.student_id) ? `<div class="tp-juz" title="أين وصلت في نهاية الدورة">🏁 ${esc(reached.get(r.student_id))}</div>` : ''}${canExam && exams && dueJuz.has(r.student_id) ? `<div class="tp-juz" data-due title="مستحقة للاختبار">📝 ${dueJuz.get(r.student_id).map(n => `<span class="badge info">${esc(juzShort(n))}</span>`).join('')}</div>` : ''}${(d => d.length ? `<div class="tp-juz" title="الأجزاء المنجزة">📖 ${juzChips(d)}</div>` : '')(juzP.filter(j => j.student_id === r.student_id && j.completed).map(j => j.juz_no))}${(b => b && (lockedMeeting(r, 1) || lockedMeeting(r, 2)) ? `<div class="badge err tp-block" title="${esc(b.group_name)}">🚫 لا تدخل التصحيح — لم تنجز بطاقة الأسبوع ${b.week_no} اللقاء ${b.day_no} (${esc(b.emoji)} ${esc(b.label)}) حتى تعوّض</div>` : '')(blocks.get(r.student_id))}${tnotes ? noteButton(tnotes, r.student_id) : ''}</td>
          ${all ? `<td>${esc(periods.find(x => x.id === r.period_id)?.name)}</td>` : ''}
          <td>${!canLevel ? esc(e.current_level_name || '—') : `<select class="inline-input" data-level>${options(levelsForCourse(levels, course, [e.current_level_id]), e.current_level_id, { empty: e.current_level_id ? null : '—' })}</select>`}</td>
          ${M.map(([m], mi) => { const other = withOther(r, mi + 1), lk = !canEval || lockedMeeting(r, mi + 1) || (own && !!other), v = ev(r); return `<td style="border-inline-start:2px solid var(--rose-100)" ${lockedMeeting(r, mi + 1) ? 'class="tp-locked" title="مقفل حتى تعوّض البطاقة"' : ''}>${other ? `<small class="muted" data-other style="display:block">مع أ. ${esc(other)}</small>` : ''}${colorSelect(opts1, v[m + '_opt1_id'], `data-f="${m}_opt1_id"`, lk)}${copyLv.has(e.current_level_id) || v[m + '_copy'] ? copyBtn(m, !!v[m + '_copy'], lk) : ''}${amountField(m, v[m + '_amount'], amounts, { disabled: lk, open: openOther.has(`${r.id}|${state.week}|${m}`) })}</td>
            <td ${lockedMeeting(r, mi + 1) ? 'class="tp-locked"' : ''}>${colorSelect(opts2, v[m + '_opt2_id'], `data-f="${m}_opt2_id"`, lk)}</td>
            <td ${lockedMeeting(r, mi + 1) ? 'class="tp-locked"' : ''}>${copyText ? noteBox(m, v, lk) : `<textarea class="inline-input" data-f="${m}_note" rows="1" style="min-height:34px" maxlength="2000" ${lk ? 'disabled' : ''}>${esc(v[m + '_note'])}</textarea>`}</td>`; }).join('')}
          ${lastWeek() ? `<td class="jx-col">${examCell(r)}</td>` : ''}${ro ? '' : `<td><button class="btn sm danger icon" data-remove title="إزالة من الفترة">${icon('x')}</button></td>`}</tr>`; }).join('')
          : `<tr><td colspan="13">${emptyState(rows.some(r => !isOut(r) && (all || r.period_id === state.period)) ? 'لا توجد نتائج مطابقة' : 'لم تُضف طالبات لهذه الفترة بعد', 'users')}</td></tr>`}</tbody>
      </table></div>${canEval && list.length ? `<div class="tp-save no-print"><span id="tp-save-text" role="status"></span><button type="button" class="btn" id="tp-save-btn">${icon('check')} حفظ الفترة</button></div>` : ''}${withdrawnBox()}`;
    box.querySelector('.table-wrap').scrollLeft = scroll;
    drawSave();
    box.querySelector('#add-st')?.addEventListener('click', () => openAddStudents(p));
    box.querySelector('#paste-st')?.addEventListener('click', () => openAddStudents(p, 'paste'));
    box.querySelector('#edit-p')?.addEventListener('click', () => periodForm(p));
    box.querySelector('#del-p')?.addEventListener('click', async () => {
      const n = rows.filter(r => r.period_id === p.id).length;
      if (!(await confirmDialog(`حذف «${p.name}»${n ? ` وإزالة ${n} طالبة منها مع خاناتهن وملاحظاتهن في هذه الفترة` : ''}${rows.some(r => r.period_id === p.id && mvOf.has(r.id)) ? '، ومنهن من انتقلت إليها أثناء الدورة وستُحذف تقييماتها مع معلمتها السابقة أيضًا' : ''}؟ لا يؤثر ذلك على سجل الطالبات في الدورة.`, { danger: true, confirmText: 'حذف الفترة', requireText: n ? 'حذف' : null }))) return;
      try { await run(sb.from('teacher_periods').delete().eq('id', p.id)); toast('تم حذف الفترة'); state.period = ''; await refresh(); } catch (err) { toastError(err); }
    });
  }

  const refresh = async () => { await load(); drawPeriods(); drawTable(); };

  el.innerHTML = `
    <div class="page-head"><div><h1>${canEdit('teachers') ? `<button class="av-btn" id="t-av" title="تغيير صورة المعلمة" style="background:none;border:0;padding:0;cursor:pointer">${avatarHtml(teacher.avatar, teacher.full_name, 44)}</button>` : avatarHtml(teacher.avatar, teacher.full_name, 44)} ${esc(teacher.full_name)} ${teacher.is_active ? '' : '<span class="badge grey">موقوفة</span>'}<span class="ci-course" id="t-ci"></span></h1>
      <div class="sub">صفحة المعلمة — اختاري الدورة ثم الفترة لعرض طالباتها</div></div>
      <div class="actions">${own ? `<a class="btn ghost" href="#/teacher/${id}">${icon('arrowRight')} دوراتي</a>` : ''}<select id="course" style="width:auto">${options([...courses].reverse(), course.id)}</select>
        ${ro ? '' : `<button class="btn" id="add-p">${icon('plus')} إضافة فترة</button><button class="btn ghost" id="edit-t">${icon('edit')} بيانات المعلمة</button>`}
        ${canJuz ? '<button class="btn" id="juz-done">📖 إنجاز جزء</button>' : ''}${canEval ? `<button class="btn secondary" id="reached">🏁 أين وصلت الطالبات</button>` : ''}
        <button class="btn ghost" id="exp">${icon('download')} تصدير</button><button class="btn ghost" onclick="window.print()">${icon('printer')} طباعة</button></div></div>
    <div class="print-title"><h2>${esc(teacher.full_name)} — ${esc(course.name)}</h2></div>
    <div id="moved"></div>
    <div class="card">
      <div id="periods"></div>
      <div class="filters no-print" style="margin-top:1rem">
        <div class="grow"><label>بحث</label><input type="search" id="q" placeholder="اسم الطالبة"></div>
        <div><label>${esc(f1)}</label><select id="o1">${options(opts1.map(o => ({ id: o.id, name: o.label })), '', { empty: 'الكل' })}</select></div>
        <div><label>المستوى</label><select id="lv">${options(levelsForCourse(levels, course, enr.map(e => e.current_level_id)), '', { empty: 'الكل' })}</select></div>
        <div><label>${esc(f2)}</label><select id="o2">${options(opts2.map(o => ({ id: o.id, name: o.label })), '', { empty: 'الكل' })}</select></div>
      </div>
      <div id="table"></div>
    </div>`;
  drawPeriods(); drawTable();
  // أيقونة المعلمة في هذه الدورة، بجانب الاسم ومنفصلة عن صورتها الشخصية (تحديث 038)
  let icons;
  const ciBox = el.querySelector('#t-ci');
  const drawIcon = async () => {
    icons = await loadCourseIcons({ teacher_id: id, course_id: course.id });
    const has = icons.get('teacher', course.id, id), show = has || (icons.on && isAdmin());
    ciBox.innerHTML = show ? courseIconHtml(icons, { kind: 'teacher', ref: id, course, name: teacher.full_name, avatar: has ? null : '➕' }, 32) : '';
  };
  bindCourseIcons(ciBox, () => icons, drawIcon);
  drawIcon().catch(() => {});

  // نهاية الدورة: قائمة الطالبات وبجانب كل اسم أين وصلت (تحديث 015)
  el.querySelector('#reached')?.addEventListener('click', () => {
    const sids = [...new Set(rows.filter(r => !isOut(r) && (state.period === 'all' || r.period_id === state.period)).map(r => r.student_id))];
    const studs = sids.map(sid => ({ sid, name: enrOf(sid).full_name || '—' })).sort((a, b) => arCompare(a.name, b.name));
    if (!studs.length) return toast('لا توجد طالبات في هذه الفترة', 'warn');
    const per = periods.find(x => x.id === state.period);
    const m = modal({
      title: `🏁 أين وصلت الطالبات — ${course.name}${per ? ' — ' + per.name : ''}`, wide: true,
      body: `<div class="muted" style="margin-bottom:.6rem">اكتبي بجانب كل طالبة المقرر الذي وصلت إليه في نهاية الدورة (مثل: سورة الملك، أو الجزء الثاني صفحة 30). يُحفظ تلقائيًا في ملف الطالبة.</div>
        <div class="table-wrap"><table><thead><tr><th class="num">#</th><th>الطالبة</th><th>أين وصلت</th></tr></thead><tbody>
        ${studs.map((x, i) => `<tr><td class="num muted">${i + 1}</td><td><b>${esc(x.name)}</b></td><td><input class="inline-input" data-reach="${x.sid}" maxlength="300" value="${esc(reached.get(x.sid) || '')}" placeholder="مثال: سورة البقرة آية 50"></td></tr>`).join('')}
        </tbody></table></div>`,
      foot: `<button class="btn" id="rc-save">حفظ</button><button class="btn secondary" id="rc-paste">📋 لصق قائمة</button><button class="btn ghost" data-close>إغلاق</button>`,
      onClose: () => { sync(); typing.delete(sync); drawTable(); },
    });
    // تُحفظ أثناء الكتابة مثل خانات التقييم، فلا يضيع شيء بإغلاق النافذة
    const sync = () => m.el.querySelectorAll('[data-reach]').forEach(i => {
      const v = i.value.trim(), sid = i.dataset.reach; if (v === (reached.get(sid) || '')) return;
      saveReached(sid, v);
    });
    typing.add(sync); m.el.addEventListener('input', debounce(sync, 800));
    // لصق القائمة دفعة واحدة بعد حفظ ما كُتب باليد (تحديث 069)
    m.el.querySelector('#rc-paste').addEventListener('click', async ev => {
      ev.target.disabled = true; sync();
      if (!(await ensureSaved({ leaving: false }))) { ev.target.disabled = false; return; }
      m.close();
      openReachedPaste({ course, students: sids.map(enrOf).filter(e => e.student_id), reached, teacherOf: () => id, scope: per ? per.name : teacher.full_name, courseWide: false, onSaved: refresh }).catch(toastError);
    });
    m.el.querySelector('#rc-save').addEventListener('click', async ev => {
      ev.target.disabled = true; sync();
      if (await ensureSaved({ leaving: false })) { toast('تم الحفظ'); m.close(); } else ev.target.disabled = false;
    });
  });
  el.querySelector('#juz-done')?.addEventListener('click', () => {
    const sids = [...new Set(rows.filter(r => !isOut(r)).map(r => r.student_id))];
    const students = sids.map(sid => ({ student_id: sid, full_name: enrOf(sid).full_name || '—' })).sort((a, b) => arCompare(a.full_name, b.full_name));
    if (!students.length) return toast('لا توجد طالبات في فترات هذه المعلمة', 'warn');
    juzDoneModal({ students, course, teacherId: id, progress: juzP, onSaved: refresh }).catch(toastError);
  });
  el.querySelector('#course').addEventListener('change', e => { const to = e.target.value; e.target.value = course.id; location.hash = `#/teacher/${id}?course=${to}`; });
  el.querySelector('#periods').addEventListener('click', e => { const b = e.target.closest('[data-period]'); if (!b) return; state.period = b.dataset.period; drawPeriods(); drawTable(); });
  // آخر مقرر لمن انتقلت من عند هذه المعلمة (تحديث 108)
  const movedBox = el.querySelector('#moved');
  movedBox.addEventListener('click', async e => { const b = e.target.closest('[data-last-save]'); if (!b) return;
    const x = moves.find(y => y.id === b.dataset.lastSave), i = b.parentElement.querySelector('[data-last]'); if (!i.value.trim() && !x.reached) return toast('اكتبي آخر مقرر أولًا', 'warn'); b.disabled = true;
    const typedNow = new Map([...movedBox.querySelectorAll('[data-last]')].map(y => [y.dataset.last, y.value]));
    try { await saveLast(x.id, i.value); x.reached = i.value.trim() || null; toast('تم الحفظ'); movedBox.innerHTML = formerHtml(moves, id); movedBox.querySelectorAll('[data-last]').forEach(y => { y.value = typedNow.get(y.dataset.last) ?? y.value; }); }
    catch (err) { toastError(err); b.disabled = false; } });
  movedBox.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-last]')) { e.preventDefault(); e.target.parentElement.querySelector('[data-last-save]').click(); } });
  el.querySelector('#q').addEventListener('input', debounce(e => { state.q = e.target.value; drawTable(); }));
  el.querySelector('#o1').addEventListener('change', e => { state.o1 = e.target.value; drawTable(); });
  el.querySelector('#o2').addEventListener('change', e => { state.o2 = e.target.value; drawTable(); });
  el.querySelector('#lv').addEventListener('change', e => { state.level = e.target.value; drawTable(); });
  el.querySelector('#add-p')?.addEventListener('click', () => periodForm(null));
  el.querySelector('#t-av')?.addEventListener('click', () => iconPicker({ title: 'صورة / أيقونة المعلمة', current: teacher.avatar, name: teacher.full_name, onSave: async v => {
    await run(sb.from('teachers').update({ avatar: v }).eq('id', teacher.id)); teacher.avatar = v; el.querySelector('#t-av').innerHTML = avatarHtml(v, teacher.full_name, 44); toast('تم الحفظ');
  } }));
  el.querySelector('#edit-t')?.addEventListener('click', () => openTeacherForm(teacher, row => {
    if (row.course_id && row.course_id !== teacher.course_id && row.course_id !== course.id) location.hash = `#/teacher/${id}?course=${row.course_id}`; // تغيّرت دورتها: ننتقل إليها
    else render(el, { id, query: { ...query, course: course.id, period: state.period === 'all' ? '' : state.period } });
  }));

  // حفظ فوري للخانات: كل خانة تغيير مستقل، وتظهر قيمتها فورًا وتبقى حتى يؤكدها الخادم (تحديث 042)
  const table = el.querySelector('#table');
  const CELL = { opt1_id: f1, opt2_id: f2, note: 'ملاحظات', copy_text: '📝 النسخ', copy: 'نسخ', amount: 'مقدار المقرر' };
  function saveCell(r, f, val) {
    const wk = state.week, [m, ...kind] = f.split('_'), row = { period_student_id: r.id, week_no: wk, [f]: val };
    setEval(row); edits.push({ row, at: Date.now() });
    return save({ table: 'teacher_week_evals', action: 'upsert', row, onConflict: 'period_student_id,week_no', key: `${r.id}|${wk}|${f}`, hold: true,
      label: `${enrOf(r.student_id).full_name} · الأسبوع ${wk} · ${M.find(x => x[0] === m)[1]} · ${CELL[kind.join('_')]}` });
  }
  function saveField(inp) {
    const r = rows.find(x => x.id === inp.closest('tr[data-row]').dataset.row), f = inp.dataset.f, val = inp.value.trim() || null;
    if ((ev(r)[f] || null) === val) return;
    if (inp.tagName === 'SELECT') { const o = allOpts.find(x => x.id === val); inp.style.cssText = o ? `background:${o.color}22;border-color:${o.color};color:${o.color};font-weight:600` : ''; }
    saveCell(r, f, val);
    // كتابة النسخ لطالبة لها زر «نسخ» تضغط الزر وحدها، ومسح ما كُتب الآن يلغيه
    if (f.endsWith('_copy_text')) { const m = f.slice(0, 2), k = `${r.id}|${state.week}|${m}`, btn = inp.closest('tr').querySelector(`[data-copy="${m}"]`), on = !!ev(r)[m + '_copy'];
      if (btn && val && !on) { autoCopy.add(k); saveCopy(btn); } else if (btn && !val && on && autoCopy.has(k)) { autoCopy.delete(k); saveCopy(btn); } }
  }
  function saveAmount(inp) {
    const box = inp.closest('[data-amt]'), m = box.dataset.amt, r = rows.find(x => x.id === box.closest('tr[data-row]').dataset.row), text = box.querySelector('[data-amt-text]'), k = `${r.id}|${state.week}|${m}`, other = readAmount(box).other;
    openOther[other ? 'add' : 'delete'](k);
    if (inp.tagName === 'SELECT') { text.classList.toggle('hidden', !other); text.value = ''; if (other) text.focus(); }
    const { value } = readAmount(box);
    if ((ev(r)[m + '_amount'] || null) !== value) saveCell(r, m + '_amount', value);
  }
  function saveCopy(btn) {
    const r = rows.find(x => x.id === btn.closest('tr[data-row]').dataset.row), f = btn.dataset.copy + '_copy', val = !ev(r)[f];
    btn.outerHTML = copyBtn(btn.dataset.copy, val, false);
    saveCell(r, f, val);
  }
  // الملاحظات تُحفظ أثناء الكتابة، ولا تنتظر الخروج من الخانة
  const typed = () => { if (table.isConnected) { table.querySelectorAll('textarea[data-f]:not(:disabled)').forEach(i => saveField(i)); table.querySelectorAll('[data-amt-text]:not(.hidden, :disabled)').forEach(saveAmount); table.querySelectorAll('[data-gone]').forEach(goneReached); } };
  typing.clear(); typing.add(typed); // صفحة المعلمة وحدها تستخدمها
  table.addEventListener('input', debounce(e => { if (!e.target.isConnected) return; if (e.target.matches('textarea[data-f]')) saveField(e.target); if (e.target.matches('[data-amt-text]:not(.hidden)')) saveAmount(e.target); if (e.target.matches('[data-gone]')) goneReached(e.target); }, 800));
  table.addEventListener('change', e => { if (e.target.matches('[data-gone]')) goneReached(e.target); });
  table.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-gone]')) { e.preventDefault(); e.target.parentElement.querySelector('[data-gone-save]').click(); } });
  table.addEventListener('click', async e => {
    const b = e.target.closest('[data-gone-save]'); if (!b) return;
    const i = b.parentElement.querySelector('[data-gone]'); goneReached(i); b.disabled = true;
    const ok = await ensureSaved({ leaving: false }); b.disabled = false;
    if (!ok) return; toast(reached.has(i.dataset.gone) ? 'تم حفظ أين وصلت' : 'تم الحفظ، والخانة فارغة');
  });
  const live = fn => { const h = () => table.isConnected ? fn() : ['dt-save-state', 'dt-save-discard'].forEach(n => window.removeEventListener(n, h)); return h; };
  window.addEventListener('dt-save-state', live(drawSave));
  window.addEventListener('dt-save-discard', live(() => refresh().catch(toastError))); // الخانة الملغاة ترجع لما في قاعدة البيانات
  /** رسالة نهاية الفترة من تقييمات اللقاء المعروضة، والمنسحبات خارجها (تحديث 052) */
  async function openMessage(btn) {
    const opt = oid => allOpts.find(o => o.id === oid) || null;
    btn.disabled = true;
    try {
      await openPeriodMessage({ teacher, course, periods, weeks: WEEKS, week: state.week, period: state.period === 'all' ? periods[0].id : state.period, canSave: own || canEdit('teachers'),
        students: (pid, w, m) => rows.filter(r => r.period_id === pid && !isOut(r)).map(r => { const v = evals.get(`${r.id}|${w}`) || {}; return { name: enrOf(r.student_id).full_name, o1: opt(v[m + '_opt1_id']), o2: opt(v[m + '_opt2_id']) }; }) });
    } finally { btn.disabled = false; }
  }
  async function savePeriod(btn) {
    btn.disabled = true;
    try {
      if (!(await ensureSaved({ leaving: false }))) return;
      await refresh(); // ما يظهر بعد الحفظ مقروء من قاعدة البيانات نفسها
      toast('تم حفظ الفترة، وكل ما في الصفحة الآن مقروء من قاعدة البيانات ✓');
    } catch (err) { toast('حُفظت البيانات، لكن تعذّر تحديث الصفحة للتأكد: ' + err.message, 'warn', 7000); }
    finally { btn.disabled = false; }
  }
  table.addEventListener('change', e => {
    const lv = e.target.closest('select[data-level]');
    if (lv) {
      const en = enrOf(lv.closest('tr').dataset.sid || rows.find(x => x.id === lv.closest('tr').dataset.row).student_id);
      openLevelChange({ enrollment: en, newLevelId: lv.value, onSaved: refresh, onCancel: () => { lv.value = en.current_level_id || ''; } });
      return;
    }
    if (e.target.closest('[data-amt]')) return saveAmount(e.target);
    const inp = e.target.closest('[data-f]'); if (inp) saveField(inp);
  });
  table.addEventListener('click', async e => {
    const wb = e.target.closest('[data-week]');
    if (wb) { state.week = +wb.dataset.week; sessionStorage.setItem(WK_KEY, state.week); return drawTable(); }
    const saveBtn = e.target.closest('#tp-save-btn');
    if (saveBtn) return savePeriod(saveBtn);
    if (e.target.closest('#tp-msg')) return openMessage(e.target.closest('#tp-msg'));
    const xb = e.target.closest('[data-exam]');
    if (xb) { const r = rows.find(x => x.id === xb.closest('tr').dataset.row), en = enrOf(r.student_id), n = +xb.dataset.exam, k = `${r.student_id}|${n}`;
      return openExam({ s: { student_id: r.student_id, full_name: en.full_name, level: en.current_level_name }, juz: n, courseId: course.id, teacherId: id, exam: exams.get(k), onChange: x => exams.set(k, { ...exams.get(k), ...x }), onClose: () => { if (table.isConnected) { drawTable(); table.querySelector(`tr[data-row="${r.id}"] [data-exam="${n}"]`)?.focus({ preventScroll: true }); } } }); }
    if (e.target.closest('#tp-exmsg')) { // الفترة المعروضة، أو كل الفترات
      const shown = periods.filter(p => state.period === 'all' || p.id === state.period);
      return openExamMessage(shown.map(p => ({ period: p.name, items: rows.filter(r => r.period_id === p.id && !isOut(r)).flatMap(r => [...exams.values()].filter(x => x.student_id === r.student_id && isTested(x)).sort((a, b) => a.juz_no - b.juz_no).map(x => ({ name: enrOf(r.student_id).full_name, juz: x.juz_no, exam: x }))).sort((a, b) => arCompare(a.name, b.name)) })).filter(g => g.items.length)); }
    if (e.target.closest('[data-tnote]')) { const rid = e.target.closest('tr').dataset.row, sid = rows.find(x => x.id === rid).student_id;
      return openNotes({ s: { student_id: sid, full_name: enrOf(sid).full_name }, courseId: course.id, teacherId: id, notes: tnotes, own,
        onClose: () => { if (table.isConnected) { drawTable(); table.querySelector(`tr[data-row="${rid}"] [data-tnote]`)?.focus({ preventScroll: true }); } } }); }
    const cb = e.target.closest('[data-copy]');
    if (cb) return saveCopy(cb);
    if (!e.target.closest('[data-remove]')) return;
    const r = rows.find(x => x.id === e.target.closest('tr').dataset.row);
    if (!(await confirmDialog(`إزالة «${enrOf(r.student_id).full_name}» من هذه الفترة؟ ${mvOf.has(r.id) ? 'هذه الطالبة انتقلت أثناء الدورة، فستُحذف تقييماتها مع معلمتها السابقة أيضًا. لتغيير فترتها استخدمي «نقل طالبة» من صفحة الحجز المسبق.' : 'ستُحذف خاناتها وملاحظاتها في هذه الفترة فقط.'}`, { danger: true, confirmText: 'إزالة' }))) return;
    try { await run(sb.from('period_students').delete().eq('id', r.id)); toast('تمت الإزالة'); await refresh(); } catch (err) { toastError(err); }
  });

  const NAMES_FIELD = `<div class="field"><label>أسماء الطالبات (اختياري) — اسم في كل سطر، يمكن اللصق من Excel أو Word</label>
    <textarea name="names" rows="7" placeholder="أسماء الجناحي&#10;سارة محمد"></textarea>
    <div class="help">تُطابق الأسماء مع الطالبات المسجلات في «${esc(course.name)}»، وتُعرض عليك قبل الحفظ مع تنبيه إن كانت الطالبة في فترة أخرى أو عند معلمة أخرى.</div></div>`;

  /** قائمة طالبات الدورة مع خانات اختيار — مشتركة بين «فترة جديدة» و«إضافة طالبات للفترة» (تحديث 035) */
  const pickerHtml = (cands, where, courseName) => cands.length ? `<div class="filters"><div class="grow"><label>بحث</label><input type="search" id="s-q"></div>
      <div style="flex:0;align-self:flex-end"><label class="check" style="white-space:nowrap"><input type="checkbox" id="s-free"> غير الموزعات فقط</label></div></div>
    <div class="muted" style="margin-bottom:.4rem">الطالبات المسجلات في «${esc(courseName)}» — المحددات: <b id="s-n">0</b> من ${cands.length}. لإضافة طالبة غير مسجلة سجّليها في الدورة أولًا.</div>
    <div class="table-wrap" style="max-height:45vh"><table><thead><tr><th><input type="checkbox" id="s-all" aria-label="تحديد الكل" title="تحديد كل الظاهرات (ما عدا المنسحبات)"></th><th>الطالبة</th><th>المستوى</th><th>المشاركة</th><th>موزعة حاليًا على</th></tr></thead><tbody>
    ${cands.map(e => { const w = where(e.student_id); return `<tr data-sid="${e.student_id}" data-name="${esc(normalizeName(e.full_name))}" data-free="${w.length ? 0 : 1}" data-out="${e.participation_status === 'withdrawn' ? 1 : 0}"><td><input type="checkbox" data-pick aria-label="${esc(e.full_name)}"></td>
      <td>${esc(e.full_name)} <small class="muted">${e.student_no}</small></td><td>${esc(e.current_level_name || '—')}</td><td>${participationBadge(e.participation_status)}</td><td>${w.length ? `<span class="badge warn">⚠ ${esc(w.join('، '))}</span>` : '—'}</td></tr>`; }).join('')}
    </tbody></table></div>` : emptyState('لا توجد طالبات مسجلات في هذه الدورة، أو كلهن موجودات في هذه الفترة');
  function bindPicker(box) {
    const trs = [...box.querySelectorAll('tr[data-sid]')], q = box.querySelector('#s-q'), free = box.querySelector('#s-free'), all = box.querySelector('#s-all');
    if (!trs.length) return;
    const count = () => { box.querySelector('#s-n').textContent = trs.filter(tr => tr.querySelector('[data-pick]').checked).length; };
    const filt = () => { const t = normalizeName(q.value); trs.forEach(tr => { tr.hidden = (t && !tr.dataset.name.includes(t)) || (free.checked && tr.dataset.free === '0'); }); all.checked = false; };
    q.addEventListener('input', filt); free.addEventListener('change', filt);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); }); // البحث لا يحفظ النموذج
    all.addEventListener('change', () => { trs.filter(tr => !tr.hidden && tr.dataset.out === '0').forEach(tr => { tr.querySelector('[data-pick]').checked = all.checked; }); count(); });
    trs.forEach(tr => tr.querySelector('[data-pick]').addEventListener('change', count));
  }
  const pickedIds = box => [...box.querySelectorAll('tr[data-sid]')].filter(tr => tr.querySelector('[data-pick]').checked).map(tr => tr.dataset.sid);
  const byName = (a, b) => arCompare(a.full_name, b.full_name);
  const conflictText = (list, periodName) => `تنبيه: ${list.length} من الطالبات المحددات موجودات في فترة أخرى في نفس الدورة:\n${list.map(c => `• ${c.name}: ${c.where.join('، ')}`).join('\n')}\n\nهل تريدين إضافتهن إلى «${periodName}» أيضًا؟`;

  const periodFields = p => `<div class="form-grid"><div class="field"><label>اسم الفترة *</label><input name="name" required maxlength="80" value="${esc(p?.name)}" placeholder="مثال: الفترة الصباحية"></div>
        <div class="field"><label>الوقت (اختياري)</label><input name="time_text" maxlength="80" value="${esc(p?.time_text)}" placeholder="مثال: 4 - 6 مساءً"></div>
        <div class="field"><label>الترتيب</label><input type="number" name="sort_order" value="${p?.sort_order ?? periods.length + 1}"></div></div>`;
  const notesField = p => `<div class="field"><label>ملاحظات</label><textarea name="notes" maxlength="1000" style="min-height:60px">${esc(p?.notes)}</textarea></div>`;
  const periodPayload = d => ({ name: d.name.trim(), time_text: d.time_text.trim() || null, notes: d.notes.trim() || null, sort_order: +d.sort_order || 0 });

  /** حفظ الفترة، مع رسالة واضحة إذا كان للمعلمة فترة بنفس الاسم في الدورة (تحديث 056) */
  async function savePeriodRow(query, name) {
    try { return await run(query); } catch (err) {
      if (err.raw?.code === '23505') throw new Error(`عند هذه المعلمة فترة اسمها «${name}» في نفس الدورة. اكتبي اسمًا مختلفًا، مثل «${name} 2»، أو أضيفي الطالبات للفترة الموجودة.`);
      throw err;
    }
  }

  function periodForm(p) {
    if (!p) return newPeriodForm();
    formModal({
      title: `تعديل الفترة: ${p.name}`, fields: periodFields(p) + notesField(p),
      onSubmit: async d => {
        await savePeriodRow(sb.from('teacher_periods').update(periodPayload(d)).eq('id', p.id).select().single(), d.name.trim());
        toast('تم حفظ الفترة'); state.period = p.id; await refresh();
      },
    });
  }

  /** فترة جديدة: الأسماء من طالبات الدورة المختارة أو باللصق (تحديث 035) */
  function newPeriodForm() {
    let mode = 'list', cid = course.id, roster = null, seq = 0, saved = null;
    formModal({
      title: 'فترة جديدة', wide: true,
      fields: `${periodFields(null)}
        <div class="field"><label>الدورة</label><select id="np-course">${options([...courses].reverse(), cid)}</select></div>
        <div class="field"><label>أسماء الطالبات (اختياري)</label>
          <div class="tabs" style="margin-bottom:.6rem"><button type="button" class="active" data-t="list">جلب الأسماء من الدورة</button><button type="button" data-t="paste">كتابة / لصق الأسماء</button></div>
          <div data-pane="list" id="np-list"></div>
          <div data-pane="paste" class="hidden"><textarea name="names" rows="7" aria-label="أسماء الطالبات" placeholder="أسماء الجناحي&#10;سارة محمد"></textarea>
            <div class="help">اسم في كل سطر، ويمكن اللصق من Excel أو Word. تُطابق الأسماء مع طالبات الدورة المختارة وتُعرض عليك للمراجعة قبل إضافتها.</div></div></div>
        ${notesField(null)}`,
      onOpen: form => {
        const box = form.querySelector('#np-list'), sel = form.querySelector('#np-course');
        const loadRoster = async () => {
          const my = ++seq; roster = null; cid = sel.value; box.innerHTML = '<div class="loader"></div>';
          try {
            const [list, assign] = await Promise.all([
              fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status, current_level_name').eq('course_id', cid).order('student_id')),
              fetchAll(() => sb.from('period_students').select('id, student_id, period_id, teacher_periods(name, teacher_id, teachers(full_name))').eq('course_id', cid).order('id'))]);
            if (my !== seq) return; // تغيّرت الدورة أثناء التحميل
            const where = sid => assign.filter(a => a.student_id === sid).map(label);
            roster = { list: list.map(e => ({ ...e, full_name: plainName(e.full_name) })).sort(byName), where };
            box.innerHTML = pickerHtml(roster.list, where, courses.find(c => c.id === cid).name); bindPicker(box);
          } catch (err) { if (my === seq) { box.innerHTML = '<div class="alert err">تعذّر جلب أسماء الدورة. اختاري الدورة مرة أخرى للمحاولة.</div>'; toastError(err); } }
        };
        sel.addEventListener('change', loadRoster);
        form.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.t;
          form.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('active', x === b)); form.querySelectorAll('[data-pane]').forEach(x => x.classList.toggle('hidden', x.dataset.pane !== mode)); }));
        loadRoster();
      },
      onSubmit: async (d, form) => {
        if (mode === 'list' && !roster) { toast('انتظري اكتمال تحميل أسماء الدورة', 'warn'); return false; }
        const target = cid, ids = mode === 'list' ? pickedIds(form.querySelector('#np-list')) : [], names = mode === 'paste' ? d.names.trim() : '';
        if (names && !parseNameList(names).length) { toast('لم يتم العثور على أسماء صالحة', 'warn'); return false; }
        // التنبيه قبل إنشاء الفترة: التراجع لا يترك فترة فارغة
        const conflicts = ids.map(sid => ({ name: roster.list.find(e => e.student_id === sid).full_name, where: roster.where(sid) })).filter(c => c.where.length);
        if (conflicts.length && !(await confirmDialog(conflictText(conflicts, d.name.trim()), { title: 'طالبات مكررات', confirmText: 'نعم، أضيفيهن' }))) return false;
        // إن فشلت إضافة الطالبات بعد إنشاء الفترة فإعادة الحفظ تكمل على نفس الفترة ولا تكررها
        const payload = { ...periodPayload(d), course_id: target };
        saved = saved ? await savePeriodRow(sb.from('teacher_periods').update(payload).eq('id', saved.id).select().single(), payload.name)
          : await savePeriodRow(sb.from('teacher_periods').insert({ ...payload, teacher_id: id }).select().single(), payload.name);
        if (ids.length) await run(sb.from('period_students').insert(ids.map(sid => ({ period_id: saved.id, student_id: sid, course_id: target }))));
        toast(ids.length ? `تم حفظ الفترة وإضافة ${ids.length} طالبة` : 'تم حفظ الفترة');
        if (target !== course.id) { // الفترة في دورة أخرى: ننتقل إليها، ومراجعة الأسماء الملصوقة تُفتح هناك
          pendingNames = names ? { period: saved.id, names } : null;
          location.hash = `#/teacher/${id}?course=${target}&period=${saved.id}`; return;
        }
        state.period = saved.id; await refresh();
        if (names) reviewNames(saved, names);
      },
    });
  }

  /** مطابقة الأسماء الملصوقة مع طالبات الدورة ثم عرضها للمراجعة */
  function reviewNames(p, text) {
    const entries = parseNameList(text);
    if (!entries.length) return toast('لم يتم العثور على أسماء صالحة', 'warn');
    const students = enr.map(e => ({ id: e.student_id, full_name: e.full_name, student_no: e.student_no }));
    const inThis = new Set(rows.filter(r => r.period_id === p.id).map(r => r.student_id));
    const res = matchEntries(entries, students, [], inThis, { threshold: 0.75 });
    // كل طالبات الدورة للاختيار منها عند اختلاف الاسم، والأقرب للاسم المكتوب أولًا (تحديث 056)
    const roster = enr.filter(e => !inThis.has(e.student_id)).sort(byName);
    const first = n => normalizeName(n).split(' ')[0];
    const choose = r => {
      const near = new Map((r.candidates || []).map(c => [c.student.id, c.score]));
      const same = roster.filter(e => !near.has(e.student_id) && first(e.full_name) === first(r.name)).map(e => ({ e, s: similarity(r.name, e.full_name) })).sort((a, b) => b.s - a.s);
      const top = [...r.candidates.filter(c => !inThis.has(c.student.id)).map(c => enrOf(c.student.id)), ...same.map(x => x.e)], used = new Set(top.map(e => e.student_id));
      const opt = e => `<option value="${e.student_id}">${esc(e.full_name)} — ${e.student_no}${isWithdrawn(e) ? ' (منسحبة)' : ''}</option>`;
      const rest = roster.filter(e => !used.has(e.student_id));
      return `<select class="inline-input" data-choose aria-label="الطالبة في الدورة: ${esc(r.name)}"><option value="">— اختاري الطالبة من أسماء الدورة —</option>${top.length ? `<optgroup label="الأقرب لهذا الاسم">${top.map(opt).join('')}</optgroup>` : ''}${rest.length ? `<optgroup label="${top.length ? 'بقية' : 'كل'} طالبات الدورة">${rest.map(opt).join('')}</optgroup>` : ''}</select>`;
    };
    const canChoose = r => (r.kind === 'review' || r.kind === 'new') && roster.length > 0;
    const NOT_FOUND = '<span class="badge warn">الاسم غير مطابق — اختاريها من القائمة</span>';
    const m = modal({
      title: `مراجعة الأسماء — ${p.name}`, wide: true,
      body: `<div class="alert">راجعي النتيجة ثم اضغطي «إضافة المحددات». الاسم المختلف عن المسجل في الدورة (اسم الأب أو العائلة مثلًا): اختاري الطالبة نفسها من القائمة التي أمامه. وإن لم تكن في أسماء الدورة فسجّليها فيها أولًا.</div>
        <div class="table-wrap" style="max-height:55vh"><table><thead><tr><th></th><th>الاسم كما كُتب</th><th>الطالبة في الدورة</th><th>تنبيه</th></tr></thead><tbody>
        ${res.map((r, i) => {
          let sel = '', pick = '', warn = '';
          if (r.kind === 'dup') warn = '<span class="badge grey">مكرر داخل القائمة</span>';
          else if (r.kind === 'match') { sel = `<b>${esc(r.student.full_name)}</b> <small class="muted">${r.student.student_no}</small>`; pick = r.alreadyEnrolled ? '' : r.student.id; }
          else if (canChoose(r)) { sel = choose(r); warn = NOT_FOUND; }
          else warn = '<span class="badge err">غير مسجلة في هذه الدورة</span>';
          if (r.alreadyEnrolled) warn = '<span class="badge grey">موجودة في هذه الفترة</span>';
          const sid = pick || '';
          const others = sid ? otherPlaces(sid, p.id) : [];
          if (others.length) warn = `<span class="badge warn">⚠ موجودة عند: ${esc(others.map(label).join('، '))}</span>`;
          return `<tr data-i="${i}" data-sid="${sid}"><td><input type="checkbox" data-pick ${sid && !others.length ? 'checked' : ''} ${sid ? '' : 'disabled'}></td>
            <td>${esc(r.name)}</td><td>${sel || '—'}</td><td data-warn>${warn}</td></tr>`; }).join('')}
        </tbody></table></div>`,
      foot: `<button class="btn" id="n-go">${icon('check')} إضافة المحددات</button><button class="btn ghost" data-close>إلغاء</button>`,
    });
    m.el.addEventListener('change', e => {
      const ch = e.target.closest('[data-choose]'); if (!ch) return;
      const tr = ch.closest('tr'), sid = ch.value, box = tr.querySelector('[data-pick]'); tr.dataset.sid = sid;
      const twin = sid && [...m.el.querySelectorAll('tr[data-i]')].find(x => x !== tr && x.dataset.sid === sid);
      const others = sid ? otherPlaces(sid, p.id) : [];
      tr.querySelector('[data-warn]').innerHTML = !sid ? NOT_FOUND : twin ? `<span class="badge warn">⚠ مختارة أيضًا لاسم «${esc(res[+twin.dataset.i].name)}»</span>`
        : others.length ? `<span class="badge warn">⚠ موجودة عند: ${esc(others.map(label).join('، '))}</span>` : '<span class="badge ok">تم اختيارها</span>';
      box.disabled = !sid; box.checked = !!sid && !twin;
    });
    m.el.querySelector('#n-go').addEventListener('click', async ev => {
      const ids = [...new Set([...m.el.querySelectorAll('tr[data-i]')].filter(tr => tr.querySelector('[data-pick]').checked && tr.dataset.sid && !inThis.has(tr.dataset.sid)).map(tr => tr.dataset.sid))];
      ev.target.disabled = true;
      if (await insertStudents(p, ids)) m.close(); else ev.target.disabled = false;
    });
  }

  /** إضافة طالبات لفترة مع تأكيد عند وجودهن في فترة أخرى أو عند معلمة أخرى */
  async function insertStudents(p, ids) {
    if (!ids.length) { toast('لم تحددي أي طالبة', 'warn'); return false; }
    const conflicts = ids.map(sid => ({ name: enrOf(sid).full_name, where: otherPlaces(sid, p.id).map(label) })).filter(c => c.where.length);
    if (conflicts.length && !(await confirmDialog(conflictText(conflicts, p.name), { title: 'طالبات مكررات', confirmText: 'نعم، أضيفيهن' }))) return false;
    try {
      await run(sb.from('period_students').insert(ids.map(sid => ({ period_id: p.id, student_id: sid, course_id: course.id }))));
      toast(`تمت إضافة ${ids.length} طالبة إلى ${p.name}`); await refresh(); return true;
    } catch (err) { toastError(err); return false; }
  }

  async function openAddStudents(p, tab = 'list') {
    const inThis = new Set(rows.filter(r => r.period_id === p.id).map(r => r.student_id));
    const where = sid => otherPlaces(sid, p.id).map(label);
    const cands = enr.filter(e => !inThis.has(e.student_id)).sort(byName);
    const m = modal({
      title: `إضافة طالبات إلى ${p.name}`, wide: true,
      body: `<div class="tabs"><button class="active" data-t="list">جلب الأسماء من الدورة</button><button data-t="paste">كتابة / لصق الأسماء</button></div>
        <div data-pane="list">${pickerHtml(cands, where, course.name)}</div>
        <div data-pane="paste" class="hidden">${NAMES_FIELD}</div>`,
      foot: `<button class="btn" id="s-go">${icon('check')} متابعة</button><button class="btn ghost" data-close>إلغاء</button>`,
    });
    bindPicker(m.el.querySelector('[data-pane=list]'));
    const show = t => { tab = t; m.el.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('active', x.dataset.t === t)); m.el.querySelectorAll('[data-pane]').forEach(x => x.classList.toggle('hidden', x.dataset.pane !== t)); };
    m.el.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => show(b.dataset.t)));
    if (tab === 'paste') { show('paste'); setTimeout(() => m.el.querySelector('[name=names]').focus(), 60); }
    m.el.querySelector('#s-go').addEventListener('click', async ev => {
      if (tab === 'paste') { const t = m.el.querySelector('[name=names]').value; if (!t.trim()) return toast('اكتبي الأسماء أولًا', 'warn'); m.close(); reviewNames(p, t); return; }
      const ids = pickedIds(m.el);
      ev.target.disabled = true;
      if (await insertStudents(p, ids)) m.close(); else ev.target.disabled = false;
    });
  }

  el.querySelector('#exp').addEventListener('click', () => {
    const optLabel = oid => allOpts.find(o => o.id === oid)?.label || '';
    const list = state.period ? visibleRows() : [];
    // التصدير يشمل كل أسابيع الدورة
    exportXlsx([['الرقم', 'الطالبة', 'الفترة', 'المستوى', 'الأسبوع', ...M.flatMap(([, l]) => [`${l} - ${f1}`, `${l} - ${f2}`, `${l} - مقدار المقرر`, `${l} - ملاحظات`])],
      ...list.flatMap(r => Array.from({ length: WEEKS }, (_, i) => { const v = evals.get(`${r.id}|${i + 1}`) || {};
        return [enrOf(r.student_id).student_no, enrOf(r.student_id).full_name, periods.find(x => x.id === r.period_id)?.name, enrOf(r.student_id).current_level_name || '', i + 1,
          ...M.flatMap(([mm]) => [optLabel(v[mm + '_opt1_id']), optLabel(v[mm + '_opt2_id']), v[mm + '_amount'] || '', noteOf(v, mm)])]; }))],
      `${teacher.full_name} - ${course.name}`, teacher.full_name);
  });

  if (pendingNames) { const { period, names } = pendingNames, p = periods.find(x => x.id === period); pendingNames = null; if (p) reviewNames(p, names); }
  // رابط «+ فترة» من خانة المعلمات أو صفحة الدورة يفتح نموذج الفترة مباشرة، وتحديث الصفحة لا يعيده
  if (query.new && !ro) { history.replaceState(null, '', `#/teacher/${id}?course=${course.id}`); newPeriodForm(); }
}
