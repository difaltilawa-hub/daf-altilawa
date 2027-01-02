import { sb, run, rpc, fetchAll, getCourses, getLevels, levelsForCourse, canEdit, isAdmin } from '../db.js';
import { generalChecker, courseSequence, missedText, stateBadge, GENERAL_ALL } from '../lapsed.js';
import { esc, options, fmtDate, emptyState, loader, today, arCompare, debounce, confirmDialog, modal, toast, toastError } from '../ui.js';
import { icon } from '../icons.js';
import { normalizeName, plainName } from '../normalize.js';
import { isUnsetLevel, PARTICIPATION } from '../constants.js';
import { openStudentForm, courseWeekNow, need065 } from '../components.js';
import { exportXlsx } from '../xlsx.js';
import { absentOptions, metInWeek, prevReachedHtml } from '../reached.js';
import { openContactsPaste } from '../contactspaste.js';
import { loadStaffExcellence, starList } from '../excellence.js';
import { loadLevelUp, isFirstLevel } from '../levelup.js';
import { openNameClean, openTwoNames } from '../names.js';
import { studentsText } from '../bycourse.js';

// خيارات الصفحة (تحديث 071): كل خيار يعرض من يخصه ببياناته الكاملة. الأجزاء لها صفحتها
const STATES = { '': ['كل الطالبات', '👩‍🎓'], active: ['نشطة', '🌸'], paused: ['متوقفة', '⏸️'], lapsed: ['منقطعة', '🍂'], withdrawn: ['منسحبة', '👋'], star: ['متميزات', '🌟'], archived: ['مؤرشفة', '🗂️'] };
const GAPS = { reached: ['ما عندهن «أين وصلت»', '🏁'], phone: ['بدون رقم تواصل', '📱'], teacher: ['بدون معلمة في الدورة', '🌷'], level: ['ما تحدد مستواها', '📶'] };
// المرشحات للمستوى الثاني (تحديث 091)
const UP = { up: ['مرشحات للمستوى الثاني', '⬆️'] };
const UP_STATUS = { up: ['مرشحة', 'ok'], gap: ['تقييمها ناقص', 'warn'], copy: ['عندها نسخ', 'info'], few: ['ما أكملت دورتين', 'grey'] };
const PAGE = 300;
const meetings = n => n === 1 ? 'لقاءً واحدًا' : n === 2 ? 'لقاءين' : n <= 10 ? `${n} لقاءات` : `${n} لقاءً`;
const inChunks = async (ids, get) => { const parts = []; for (let i = 0; i < ids.length; i += 100) parts.push(fetchAll(() => get(ids.slice(i, i + 100)))); return (await Promise.all(parts)).flat(); };

/** لقاءات التلاوة التي حضرتها كل منسحبة: Map «طالبة|دورة» ← العدد. من متابعة المشرفة وتقييم المعلمة وصفحة الحضور */
async function attendedMeetings(ids) {
  if (!ids.length) return new Map();
  const [groups, syms, masters, opts, sup, evals, att] = await Promise.all([
    fetchAll(() => sb.from('sup_groups').select('id, course_id').order('id')),
    fetchAll(() => sb.from('sup_symbols').select('id, meaning, linked_option_id').order('id')),
    fetchAll(() => sb.from('sup_master_symbols').select('id, meaning, linked_option_id').order('id')),
    fetchAll(() => sb.from('teacher_field_options').select('id, label').order('id')),
    inChunks(ids, x => sb.from('sup_students').select('id, group_id, student_id').in('student_id', x).order('id')),
    inChunks(ids, x => sb.from('teacher_week_evals').select('id, student_id, course_id, week_no, m1_opt1_id, m1_opt2_id, m2_opt1_id, m2_opt2_id').in('student_id', x).order('id')),
    inChunks(ids, x => sb.from('attendance').select('id, student_id, course_id, course_requirements!inner(kind)').eq('status', 'present').eq('course_requirements.kind', 'meeting').in('student_id', x).order('id')),
  ]);
  const marks = await inChunks(sup.map(x => x.id), x => sb.from('sup_marks').select('id, sup_student_id, week_no, day_no, kind, symbol_id').in('kind', ['lqa', 'btq']).in('sup_student_id', x).order('id'));
  const courseOf = new Map(groups.map(g => [g.id, g.course_id])), keyOf = new Map(sup.map(x => [x.id, `${x.student_id}|${courseOf.get(x.group_id)}`]));
  const absSym = new Set(syms.filter(x => x.meaning === 'absence').map(x => x.id)), absOpt = new Set([...[...syms, ...masters].filter(x => x.meaning === 'absence' && x.linked_option_id).map(x => x.linked_option_id), ...absentOptions(opts)]);
  const days = new Map(), put = (k, w, d) => { if (!days.has(k)) days.set(k, new Set()); days.get(k).add(`${w}|${d}`); };
  const away = new Set(marks.filter(m => m.kind === 'lqa' && absSym.has(m.symbol_id)).map(m => `${m.sup_student_id}|${m.week_no}|${m.day_no}`));
  // أول لقاء مع المعلمة بلا رمز تلاوة، فالبطاقة المسجّلة بعده تعني أنها حضرته
  for (const m of marks) if (!away.has(`${m.sup_student_id}|${m.week_no}|${m.day_no}`)) put(keyOf.get(m.sup_student_id), m.week_no, m.day_no);
  for (const e of evals) metInWeek(e, absOpt).forEach(i => put(`${e.student_id}|${e.course_id}`, e.week_no, i));
  const out = new Map([...days].map(([k, x]) => [k, x.size])), present = new Map();
  for (const a of att) { const k = `${a.student_id}|${a.course_id}`; present.set(k, (present.get(k) || 0) + 1); }
  for (const [k, n] of present) out.set(k, Math.max(n, out.get(k) || 0));
  return out;
}
const loadStudents = () => fetchAll(() => sb.from('students').select('id, student_no, full_name, phone, registered_on, general_status, enrollments(course_id, participation_status, withdrawn_on, current_level_id)').order('student_no'));

/** رموز الدخول لطالبات دورة واحدة أو للكل، ومن لم تفعّل حسابها منهن (تحديث 123). «فعّلت» = أنشأت كلمة سر */
async function openCodes(courses) {
  const [rows, on] = await Promise.all([
    fetchAll(() => sb.from('students').select('id, student_no, full_name, login_code, phone, general_status, enrollments(course_id, participation_status)').order('student_no')),
    rpc('student_active_accounts').then(x => new Set(x || []), () => null), // null: ملف 123 لم يُنفَّذ بعد
  ]);
  const all = rows.filter(s => s.general_status !== 'archived');
  const list = [...courses].sort((a, b) => b.course_no - a.course_no), has = c => all.some(s => s.enrollments.some(e => e.course_id === c.id));
  const first = list.find(c => c.status === 'running' && has(c)) || list.find(c => c.status === 'finished' && has(c)) || list.find(has);
  const m = modal({
    title: '🔑 رموز الدخول',
    body: `<div class="field"><label for="cd-course">الدورة</label><select id="cd-course">${list.map(c => `<option value="${esc(c.id)}"${c === first ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="">كل الطالبات</option></select></div>
      <div class="field"><label for="cd-who">الطالبات</label><select id="cd-who"${on ? '' : ' disabled'}></select>${on ? '' : '<div class="help">لمعرفة من فعّلت حسابها نفّذي ملف 123_active_accounts.sql في Supabase.</div>'}</div>
      <label id="cd-left-box" style="display:flex;gap:.5rem;align-items:center"><input type="checkbox" id="cd-left" style="width:auto"> <span></span></label>
      <p id="cd-n" style="font-weight:700;margin:.8rem 0 .1rem"></p><p id="cd-kinds" class="muted" style="margin:0 0 .5rem"></p>
      <div class="help">الحساب المفعّل: دخلت الطالبة وأنشأت كلمة سر، فصارت تدخل بها بدل الرمز.</div>`,
    foot: `<button class="btn" id="cd-get">${icon('download')} تنزيل الملف</button><button class="btn ghost" data-close>إغلاق</button>`,
  });
  const $ = s => m.el.querySelector(s), cid = () => $('#cd-course').value, who = () => $('#cd-who').value;
  const partOf = s => s.enrollments.find(e => e.course_id === cid())?.participation_status;
  const group = () => cid() ? all.filter(s => partOf(s) && ($('#cd-left').checked || partOf(s) !== 'withdrawn')).sort((a, b) => arCompare(a.full_name, b.full_name)) : all;
  const picked = () => group().filter(s => !who() || on.has(s.id) === (who() === 'on'));
  const show = () => {
    const g = group(), yes = on ? g.filter(s => on.has(s.id)).length : 0, keep = who(), out = cid() ? all.filter(s => partOf(s) === 'withdrawn').length : 0;
    $('#cd-who').innerHTML = `<option value="">الكل (${g.length})</option>${on ? `<option value="off">لم تُفعَّل حساباتهن (${g.length - yes})</option><option value="on">حساباتهن مفعّلة (${yes})</option>` : ''}`; $('#cd-who').value = keep;
    $('#cd-left-box').style.display = out ? 'flex' : 'none'; $('#cd-left-box span').textContent = `مع المنسحبات من الدورة (${out})`;
    const p = picked(), n = k => p.filter(s => partOf(s) === k).length;
    $('#cd-n').textContent = p.length ? `في الملف: ${studentsText(p.length)}` : !g.length ? 'لا توجد طالبات في هذه الدورة' : who() === 'off' ? 'كل الحسابات مفعّلة 🌸' : 'لا يوجد حساب مفعّل بعد';
    $('#cd-kinds').textContent = cid() ? [['new', 'جديدات'], ['returned', 'عائدات'], ['continuing', 'مستمرات'], ['paused', 'متوقفات'], ['withdrawn', 'منسحبات']].filter(([k]) => n(k)).map(([k, x]) => `${x}: ${n(k)}`).join(' · ') : '';
    $('#cd-get').disabled = !p.length;
  };
  $('#cd-course').addEventListener('change', () => { $('#cd-left').checked = false; show(); }); $('#cd-who').addEventListener('change', show); $('#cd-left').addEventListener('change', show); show();
  $('#cd-get').addEventListener('click', () => {
    const c = courses.find(x => x.id === cid()), cols = [
      ['رقم الطالبة', s => s.student_no], ['الاسم', s => s.full_name], ['رمز الدخول', s => s.login_code || ''], ['آخر 4 أرقام من الجوال', s => (s.phone || '').replace(/\D/g, '').slice(-4)],
      ...(c ? [['حالتها في الدورة', s => PARTICIPATION[partOf(s)]?.label || '']] : []), ...(on ? [['الحساب', s => on.has(s.id) ? 'مفعّل' : 'لم يُفعَّل']] : [])];
    exportXlsx([cols.map(x => x[0]), ...picked().map(s => cols.map(x => x[1](s)))], `رموز الدخول - ${c ? c.name : 'كل الطالبات'}${who() === 'off' ? ' - لم تُفعَّل' : who() === 'on' ? ' - مفعّلة' : ''}`, 'الرموز');
    m.close();
  });
}

export async function render(el, { query }) {
  let students = await loadStudents(), check = await generalChecker(), info = null; // info: المعلمات وأين وصلت، تُحمَّل بعد ظهور القائمة
  const levels = await getLevels(true), unset = new Set(levels.filter(l => isUnsetLevel(l.name)).map(l => l.id));
  const courses = await getCourses(), cById = new Map(courses.map(c => [c.id, c]));
  const seq = await courseSequence(), rn = new Map(seq.map(s => [s.course_id, s.rn])), at = id => rn.get(id) ?? 1000 + (cById.get(id)?.course_no || 0);
  const cName = id => cById.get(id)?.name || 'دورة', over = c => !!c && (c.status === 'finished' || (!!c.end_date && c.end_date < today()));
  const cntOf = s => (s.enrollments || []).length;
  const stateOf = s => check((s.enrollments || []).map(e => e.course_id), s.general_status);
  const state = { q: query.q || '', view: query.view in GAPS || query.view in UP ? query.view : query.status in STATES ? query.status : '', sort: 'name', course: '', teacher: '', show: 'no', up: 'next', limit: PAGE };

  const enrOf = s => [...(s.enrollments || [])].sort((a, b) => at(b.course_id) - at(a.course_id));
  const left = s => enrOf(s).filter(e => e.participation_status === 'withdrawn');
  const key = (sid, cid) => `${sid}|${cid}`;
  const reachedIn = (s, cid) => info?.reached.get(key(s.id, cid)) || '';
  const teacherIn = (s, cid) => info?.teacher.get(key(s.id, cid)) || null;
  const stopped = s => { const e = enrOf(s).find(e => reachedIn(s, e.course_id)); return e ? { text: reachedIn(s, e.course_id), course: e.course_id } : null; };
  const counted = s => !['withdrawn', 'archived'].includes(s.general_status); // المنسحبات والمؤرشفات لا تُحسب ناقصة
  // انسحبت من الدورة، أو مسجلة منسحبة في ملفها والدورة منتهية (تحديث 083)
  const isLeft = (s, e) => s.general_status !== 'archived' && (e.participation_status === 'withdrawn' || (s.general_status === 'withdrawn' && over(cById.get(e.course_id))));
  // الدورات التي تميزت فيها كل طالبة (تحديث 089)
  let stars = new Map(); const starsOf = s => stars.get(s.id) || [];
  const loadStars = async () => { const m = new Map(); for (const x of await loadStaffExcellence()) m.set(x.student_id, [...(m.get(x.student_id) || []), x]); for (const l of m.values()) l.sort((a, b) => at(b.course_id) - at(a.course_id)); stars = m; };
  const inView = (s, v) => !v || (v === 'star' ? starsOf(s).length > 0 : v === 'withdrawn' ? s.general_status === 'withdrawn' || left(s).length > 0 : stateOf(s).key === v);

  // المرشحات: آخر دورتين حضرتهما كل طالبة وانتهتا. والأساس المسجلات في الدورة القادمة (تحديث 092)
  // الدورة القادمة = أحدث دورة ما انتهت وفيها طالبات، سواء حالتها «قادمة» أو «جارية»، لأنها قد تُفعَّل قبل بدايتها
  const nextCourse = () => {
    const open = courses.filter(c => !over(c)).sort((a, b) => at(b.id) - at(a.id)), used = new Set(students.flatMap(s => enrOf(s).filter(e => e.participation_status !== 'withdrawn').map(e => e.course_id)));
    return open.find(c => used.has(c.id)) || open.at(-1) || null;
  };
  let nextNow; const inNext = s => { const c = nextNow; return (c && enrOf(s).find(e => e.course_id === c.id && e.participation_status !== 'withdrawn')) || null; };
  const firstLv = new Set(levels.filter(l => isFirstLevel(l.name)).map(l => l.id)), upLv = id => !!id && !unset.has(id) && !firstLv.has(id);
  let ups = null, jumped = new Set(); // jumped: انتقلن داخل الدورة القادمة نفسها
  const loadUps = async () => { const c = nextNow = nextCourse(); const [x, ch] = await Promise.all([loadLevelUp(students.filter(counted).map(s => ({ id: s.id, path: enrOf(s).map(e => ({ course_id: e.course_id, level: e.current_level_id, withdrawn: e.participation_status === 'withdrawn', over: over(cById.get(e.course_id)) })) })), courses, levels), c ? fetchAll(() => sb.from('level_changes').select('id, student_id, from_level_id, to_level_id').eq('course_id', c.id).not('from_level_id', 'is', null).order('id')) : []]); ups = x; jumped = new Set(ch.filter(x => firstLv.has(x.from_level_id) && upLv(x.to_level_id)).map(x => x.student_id)); };
  // مستواها في الدورة القادمة أعلى من الأول، وكانت في الأول قبلها أو في بدايتها
  const movedRows = () => students.filter(counted).flatMap(s => { const e = inNext(s); if (!e || !upLv(e.current_level_id)) return []; const old = enrOf(s).find(x => at(x.course_id) < at(e.course_id) && x.participation_status !== 'withdrawn' && x.current_level_id && !unset.has(x.current_level_id)); return jumped.has(s.id) || (old && firstLv.has(old.current_level_id)) ? [{ s, cid: e.course_id }] : []; });
  const upRows = k => !ups ? [] : k === 'moved' ? movedRows() : students.filter(s => ups.has(s.id)).map(s => ({ s, cid: (inNext(s) || enrOf(s)[0]).course_id, on: !!inNext(s), up: ups.get(s.id) }))
    .filter(({ on, up }) => k === 'all' || (k === 'next' ? on && up.status === 'up' : k === 'others' ? !on && up.status === 'up' : up.status === k && (on || !students.some(inNext))));

  async function loadInfo() {
    const [periods, links, reached, teachers, met] = await Promise.all([
      fetchAll(() => sb.from('teacher_periods').select('id, teacher_id, course_id, name, sort_order').order('id')),
      fetchAll(() => sb.from('period_students').select('id, student_id, course_id, period_id').order('id')),
      fetchAll(() => sb.from('course_reached').select('student_id, course_id, reached').order('student_id').order('course_id')),
      fetchAll(() => sb.from('teachers').select('id, full_name').order('id')),
      attendedMeetings(students.filter(s => (s.enrollments || []).some(e => isLeft(s, e))).map(s => s.id)),
    ]);
    const pos = new Map(periods.map(p => [p.id, p])), tName = new Map(teachers.map(t => [t.id, plainName(t.full_name)])), lastP = new Map();
    for (const l of links) { const k = key(l.student_id, l.course_id), p = pos.get(l.period_id), cur = lastP.get(k); if (p && (!cur || (p.sort_order || 0) >= (cur.sort_order || 0))) lastP.set(k, p); } // صاحبة آخر فترة لها في الدورة
    info = { periods, tName, met, teacher: new Map([...lastP].map(([k, p]) => [k, { id: p.teacher_id, period: p.id, name: tName.get(p.teacher_id) || 'معلمة' }])), reached: new Map(reached.map(r => [key(r.student_id, r.course_id), r.reached])) };
  }

  // صفوف الناقص: طالبة ودورتها
  const withTeachers = () => new Set(info.periods.map(p => p.course_id));
  const reachedDue = () => students.filter(counted).flatMap(s => enrOf(s).filter(e => e.participation_status !== 'withdrawn' && over(cById.get(e.course_id)) && !reachedIn(s, e.course_id)).map(e => ({ s, cid: e.course_id })));
  // المنسحبة التي حضرت لقاء تلاوة لازم تُكتب لها أين وصلت. ومن لم تحضر لا تُحسب ناقصة، ويظهر آخر مكان لها من دورة سابقة (تحديث 087)
  const leftRow = (s, e) => ({ s, cid: e.course_id, left: e, met: info.met.get(key(s.id, e.course_id)) || 0 });
  const leftEmpty = () => students.flatMap(s => enrOf(s).filter(e => isLeft(s, e) && !reachedIn(s, e.course_id)).map(e => leftRow(s, e)));
  const before = (s, cid) => { const e = enrOf(s).find(e => at(e.course_id) < at(cid) && reachedIn(s, e.course_id)); return e ? { text: reachedIn(s, e.course_id), course: e.course_id } : null; };
  const gapRows = v => {
    if (v === 'phone') return students.filter(s => counted(s) && !s.phone).map(s => ({ s }));
    // حسب آخر دورة لها، شغالة أو قادمة أو منتهية: مستواها فيها فارغ أو «غير محدد» (تحديث 076)
    if (v === 'level') return students.filter(counted).map(s => ({ s, e: enrOf(s)[0] })).filter(({ e }) => e && e.participation_status !== 'withdrawn' && (!e.current_level_id || unset.has(e.current_level_id))).map(({ s, e }) => ({ s, cid: e.course_id }));
    if (!info) return [];
    if (v === 'reached') return [...reachedDue(), ...leftEmpty().filter(r => r.met)];
    const has = withTeachers();
    return students.filter(counted).flatMap(s => enrOf(s).filter(e => e.participation_status !== 'withdrawn' && has.has(e.course_id) && !teacherIn(s, e.course_id)).map(e => ({ s, cid: e.course_id })));
  };
  const reachedRows = () => {
    if (!info || state.show === 'no') return gapRows('reached');
    if (state.show === 'left') return leftEmpty().filter(r => r.met);
    if (state.show === 'never') return leftEmpty().filter(r => !r.met);
    const has = students.flatMap(s => enrOf(s).filter(e => reachedIn(s, e.course_id)).map(e => isLeft(s, e) ? leftRow(s, e) : { s, cid: e.course_id }));
    return state.show === 'yes' ? has : [...has, ...reachedDue(), ...leftEmpty()];
  };

  // أول دورة للطالبة: دائرة بأيقونة الدورة بجانب الاسم، للإدارة فقط، ولا تدخل في التصدير ولا النسخ (تحديث 085)
  let marks = new Map();
  const isImg = v => /^data:image\//.test(v || '');
  const firstMark = s => {
    const e = isAdmin() && enrOf(s).at(-1), c = e && cById.get(e.course_id); if (!c) return '';
    const v = marks.get(c.id), t = `بدأت معنا في ${c.name}${c.start_date ? `، ${fmtDate(c.start_date)}` : ''}`;
    return `<button type="button" class="fc${isImg(v) ? ` fc-${c.id}` : v ? ' fc-e' : ''}" data-first title="${esc(t)}" aria-label="${esc(t)}">${isImg(v) ? '' : `<span aria-hidden="true">${esc(v || c.course_no)}</span>`}</button>`;
  };
  // الصورة مرة واحدة لكل دورة بدل تكرارها مع كل اسم
  const firstCss = () => { el.querySelector('#fc-css').textContent = `
    .fc-n { display: inline-flex; align-items: center; gap: .45rem; }
    .fc { flex: 0 0 auto; width: 28px; height: 28px; padding: 0; border: 1.5px solid var(--rose-200); border-radius: 50%; background: var(--rose-50) center / cover no-repeat; color: var(--rose-800); font: inherit; font-size: .78rem; font-weight: 700; line-height: 1; cursor: pointer; user-select: none; -webkit-user-select: none; display: inline-flex; align-items: center; justify-content: center; }
    .fc-e { font-size: 1rem; } .fc:focus-visible { outline: 2px solid var(--rose-600); outline-offset: 2px; }
    ${[...marks].filter(([, v]) => isImg(v)).map(([id, v]) => `.fc-${id} { background-image: url("${v}"); }`).join('\n')}
    @media print { .fc { display: none; } }`; };

  el.innerHTML = `<style id="fc-css"></style>
    <div class="page-head">
      <div><h1>الطالبات</h1><div class="sub">السجل الرئيسي الموحد لجميع الطالبات</div></div>
      <div class="actions">
        ${canEdit('students') ? `<button class="btn" id="contacts">📱 لصق جهات الاتصال</button><button class="btn secondary" id="add">${icon('plus')} إضافة طالبة</button>` : ''}
        ${isAdmin() ? `<button class="btn secondary" id="names">🧹 تنظيف الأسماء</button><button class="btn secondary" id="merge">👯 طالبة باسمين</button>` : ''}
        <button class="btn ghost" id="exp">${icon('download')} تصدير Excel</button>
        ${canEdit('students') ? '<button class="btn ghost" id="codes">🔑 رموز الدخول</button>' : ''}
      </div>
    </div>
    <div class="st-boxes" id="boxes"></div>
    <div class="card">
      <div class="filters">
        <div class="grow"><label>بحث بالاسم أو الرقم التعريفي</label><input id="q" type="search" value="${esc(state.q)}" placeholder="مثال: أسماء أو 1005"></div>
        <div><label>الحالة العامة</label><select id="status"><optgroup label="الحالة">${Object.entries(STATES).map(([k, x]) => `<option value="${k}">${k ? x[0] : 'الكل'}</option>`).join('')}<option value="up">${UP.up[0]}</option></optgroup><optgroup label="بيانات ناقصة">${Object.entries(GAPS).map(([k, x]) => `<option value="${k}">${x[0]}</option>`).join('')}</optgroup></select></div>
        <div data-for="reached"><label>العرض</label><select id="show"><option value="no">الناقصات فقط</option><option value="left">المنسحبات الناقصات</option><option value="never">منسحبات ما حضرن</option><option value="yes">المكتوب لهن</option><option value="all">الكل</option></select></div>
        <div data-for="up" style="min-width:235px"><label>العرض</label><select id="up-show"></select></div>
        <div data-for="reached teacher level"><label>الدورة</label><select id="f-course"></select></div>
        <div data-for="reached up"><label>المعلمة</label><select id="f-teacher"></select></div>
        <div data-for="up"><label>&nbsp;</label><button type="button" class="btn secondary" id="up-copy">📋 نسخ الأسماء</button></div>
        <div data-for="states"><label>الترتيب</label><select id="sort"><option value="name">أبجديًا</option><option value="no">الرقم التعريفي</option><option value="reg">الأحدث تسجيلًا</option><option value="courses">عدد الدورات</option><option value="star">الأكثر تميزًا</option></select></div>
      </div>
      <div id="count" class="muted" style="margin-bottom:.5rem"></div>
      <div class="table-wrap"><table class="st-table"><thead id="head"></thead><tbody id="rows"></tbody></table></div>
      <div id="more" style="text-align:center;margin-top:.8rem"></div>
    </div>`;
  const $ = s => el.querySelector(s), wait = '<span class="muted">…</span>', none = '<span class="muted">—</span>';

  // الأعمدة: [العنوان، خلية الصفحة، نص التصدير]
  const courseDate = id => { const c = cById.get(id); return c?.end_date || c?.start_date || null; };
  const lastEnr = s => enrOf(s)[0];
  const C = {
    no: ['الرقم', r => `<b>${r.s.student_no}</b>`, r => r.s.student_no],
    name: ['اسم الطالبة', r => `<span class="fc-n">${firstMark(r.s)}<a href="#/student/${r.s.id}">${esc(r.s.full_name)}</a></span>`, r => r.s.full_name],
    phone: ['رقم التواصل', r => `<span dir="ltr">${esc(r.s.phone || '—')}</span>`, r => r.s.phone || ''],
    reg: ['تاريخ التسجيل', r => fmtDate(r.s.registered_on), r => r.s.registered_on],
    state: ['الحالة العامة', r => stateBadge(stateOf(r.s)), r => GENERAL_ALL[stateOf(r.s).key].label],
    star: ['تميزت في', r => starsOf(r.s).length ? starList(starsOf(r.s), cName) : none, r => starsOf(r.s).map(x => cName(x.course_id)).join('، ')],
    starN: ['عدد مرات التميز', r => `<b>${starsOf(r.s).length}</b>`, r => starsOf(r.s).length],
    cnt: ['الدورات', r => cntOf(r.s), r => cntOf(r.s)],
    last: ['آخر دورة', r => { const e = lastEnr(r.s); return e ? `${esc(cName(e.course_id))}${e.participation_status === 'withdrawn' ? ' <span class="badge err">انسحبت منها</span>' : ''}` : none; }, r => { const e = lastEnr(r.s); return e ? cName(e.course_id) + (e.participation_status === 'withdrawn' ? ' (انسحبت منها)' : '') : ''; }],
    since: ['من متى', r => { const e = lastEnr(r.s), d = e && (e.withdrawn_on || courseDate(e.course_id)), n = stateOf(r.s).missed; return e ? `${d ? `منذ ${fmtDate(d)}` : 'تاريخ دورتها غير مكتوب'}${n ? `<br><small class="muted">${missedText(n)}</small>` : ''}` : none; }, r => { const e = lastEnr(r.s), n = stateOf(r.s).missed; return e ? [e.withdrawn_on || courseDate(e.course_id) || '', n ? missedText(n) : ''].filter(Boolean).join(' · ') : ''; }],
    teacher: ['معلمتها', r => { if (!info) return wait; const e = lastEnr(r.s), t = e && teacherIn(r.s, e.course_id); return t ? esc(t.name) : none; }, r => { const e = lastEnr(r.s); return (e && teacherIn(r.s, e.course_id)?.name) || ''; }],
    stop: ['أين وصلت', r => { if (!info) return wait; const x = stopped(r.s); return x ? `🏁 ${esc(x.text)}${x.course !== lastEnr(r.s)?.course_id ? `<br><small class="muted">في ${esc(cName(x.course))}</small>` : ''}` : none; }, r => { const x = stopped(r.s); return x ? x.text + (x.course !== lastEnr(r.s)?.course_id ? ` (${cName(x.course)})` : '') : ''; }],
    left: ['الدورات التي انسحبت منها', r => { const l = left(r.s); return l.length ? `${l.length > 1 ? `<span class="badge err">${l.length}</span>` : ''}${l.map(e => `<div class="st-left"><b>${esc(cName(e.course_id))}</b> <small class="muted">${e.withdrawn_on ? fmtDate(e.withdrawn_on) : ''}</small>${reachedIn(r.s, e.course_id) ? ` <small>🏁 ${esc(reachedIn(r.s, e.course_id))}</small>` : ''}</div>`).join('')}` : '<span class="muted">مسجلة منسحبة في ملفها، بدون دورة محددة</span>'; }, r => left(r.s).map(e => cName(e.course_id) + (e.withdrawn_on ? ` (${e.withdrawn_on})` : '')).join('، ')],
    course: ['الدورة', r => esc(cName(r.cid)), r => cName(r.cid)],
    rName: ['اسم الطالبة', r => `${C.name[1](r)}${r.left ? ' <span class="badge err">منسحبة</span>' : ''}`, r => r.s.full_name + (r.left ? ' (منسحبة)' : '')],
    rCourse: ['الدورة', r => `${esc(cName(r.cid))}${r.left ? `<br><small class="muted">${[r.left.withdrawn_on && `انسحبت ${fmtDate(r.left.withdrawn_on)}`, r.met ? `حضرت ${meetings(r.met)}` : 'ما حضرت أي لقاء'].filter(Boolean).join(' · ')}</small>` : ''}`, r => cName(r.cid)],
    cTeacher: ['المعلمة', r => { const t = teacherIn(r.s, r.cid); return t ? esc(t.name) : none; }, r => teacherIn(r.s, r.cid)?.name || ''],
    editReached: ['أين وصلت', r => {
      const v = reachedIn(r.s, r.cid), p = r.left && !r.met && !v ? before(r.s, r.cid) : null, old = prevReachedHtml(p && { reached: p.text, course_name: cName(p.course) });
      return (canEdit('teacher_evals') ? `<input class="inline-input" style="width:calc(100% - 5rem)" data-reached maxlength="300" placeholder="${r.left && !r.met ? 'اختياري' : 'مثال: البقرة آية ٢٠٠'}" aria-label="أين وصلت ${esc(r.s.full_name)}" value="${esc(v)}"><span class="st-ok" aria-live="polite"></span>` : esc(v) || (old ? '' : none)) + old;
    }, r => { const v = reachedIn(r.s, r.cid), p = r.left && !r.met && !v ? before(r.s, r.cid) : null; return v || (p ? `السابق (${cName(p.course)}): ${p.text}` : ''); }],
    editPhone: ['رقم التواصل', r => canEdit('students') ? `<input class="inline-input" style="width:calc(100% - 5rem)" data-phone dir="ltr" inputmode="tel" maxlength="20" placeholder="05xxxxxxxx" aria-label="رقم ${esc(r.s.full_name)}" value="${esc(r.s.phone)}"><span class="st-ok" aria-live="polite"></span>` : none, r => r.s.phone || ''],
    editTeacher: ['إضافتها عند', r => canEdit('teachers') ? `<select class="inline-input" data-period aria-label="معلمة ${esc(r.s.full_name)}"><option value="">— اختاري المعلمة والفترة —</option>${periodOptions(r.cid)}</select><span class="st-ok" aria-live="polite"></span>` : none, () => ''],
    editLevel: ['مستواها', r => canEdit('courses') ? `<select class="inline-input" data-setlevel aria-label="مستوى ${esc(r.s.full_name)}"><option value="">— اختاري المستوى —</option>${options(levelsForCourse(levels.filter(l => l.is_active), cById.get(r.cid)).filter(l => !unset.has(l.id)), '')}</select><span class="st-ok" aria-live="polite"></span>` : none, () => ''],
    upStatus: ['النتيجة', r => { const [l, c] = UP_STATUS[r.up.status]; return `<span class="badge ${c}">${l}</span>${stateOf(r.s).key !== 'active' ? ` ${stateBadge(stateOf(r.s))}` : ''}`; }, r => UP_STATUS[r.up.status][0]],
    upTeacher: ['معلمتها', r => { const t = teacherIn(r.s, r.cid), c = !t && r.up?.courses.at(-1), o = c && teacherIn(r.s, c.id); return t ? `${esc(t.name)}<br><small class="muted">${esc(periodName(t.period))}</small>` : o ? `${esc(o.name)}<br><small class="muted">في ${esc(cName(c.id))}</small>` : none; }, r => { const t = teacherIn(r.s, r.cid), c = !t && r.up?.courses.at(-1), o = c && teacherIn(r.s, c.id); return t ? `${t.name} - ${periodName(t.period)}` : o ? `${o.name} (${cName(c.id)})` : ''; }],
    upLevel: ['مستواها الآن', r => { const e = inNext(r.s), l = levels.find(x => x.id === e?.current_level_id); return `<span class="badge ok">${esc(l?.name || '—')}</span> <small class="muted">في ${esc(cName(r.cid))}</small>`; }, r => levels.find(x => x.id === inNext(r.s)?.current_level_id)?.name || ''],
    upCourses: ['آخر دورتين حضرتهما', r => r.up.courses.map(c => `<div class="up-c"><b>${esc(cName(c.id))}</b> ${upParts(c).map(([x, k]) => `<span class="badge ${k}">${x}</span>`).join(' ')}${c.miss.length ? `<br><small class="muted">بدون تقييم: ${missText(r.s, c)}</small>` : ''}</div>`).join('') + (r.up.nowCopy ? '<small class="muted">وعندها نسخ في الدورة الحالية</small>' : '') || none, r => r.up.courses.map(c => `${cName(c.id)}: ${upParts(c).map(x => x[0]).join('، ')}`).join(' | ')],
    upMove: ['نقلها', r => !canEdit('courses') ? none : !r.on ? '<small class="muted">بعد تسجيلها في الدورة القادمة</small>' : `<select class="inline-input" data-setlevel aria-label="نقل ${esc(r.s.full_name)}"><option value="">— اختاري المستوى —</option>${options(levels.filter(l => l.is_active && !unset.has(l.id) && !isFirstLevel(l.name)), '')}</select><span class="st-ok" aria-live="polite"></span><br><small class="muted">يُسجَّل في ${esc(cName(r.cid))}</small>`, null],
    act: ['', r => `<a class="btn sm secondary" href="#/student/${r.s.id}">الملف</a>
        ${canEdit('students') ? `<button class="btn sm ghost" data-edit aria-label="تعديل">${icon('edit')}</button>` : ''}
        ${isAdmin() && !cntOf(r.s) ? `<button class="btn sm danger" data-del title="حذف">${icon('trash')}</button>` : ''}`, null],
  };
  const upParts = c => [c.copy && [`نسخ ${c.copy}`, 'info'], [`تسجيل فقط ${c.rec}`, 'ok'], c.absent && [`غياب ${c.absent}`, 'grey'], c.miss.length && [`ناقص ${c.miss.length}`, 'warn']].filter(Boolean);
  const missText = (s, c) => { const t = teacherIn(s, c.id), by = new Map(); for (const x of c.miss) by.set(x.w, [...(by.get(x.w) || []), x.m === 1 ? 'الأول' : 'الثاني']);
    return [...by].map(([w, l]) => { const x = `الأسبوع ${w} (${l.join(' و')})`; return t ? `<a href="#/teacher/${t.id}?course=${c.id}&period=${t.period}&week=${w}">${x}</a>` : x; }).join('، '); };
  const periodName = id => info?.periods.find(p => p.id === id)?.name || '';
  const COLS = { moved: 'no name upLevel upTeacher act', up: 'no name upStatus upTeacher upCourses upMove act', '': 'no name phone reg state last cnt star act', active: 'no name phone last teacher stop cnt star act', star: 'no name starN star cnt last act', paused: 'no name phone last since teacher stop cnt act', lapsed: 'no name phone last since teacher stop cnt act',
    withdrawn: 'no name phone state left last stop act', archived: 'no name phone last teacher stop cnt act', reached: 'no rName rCourse cTeacher editReached', phone: 'no name editPhone state last act', teacher: 'no name course editTeacher', level: 'no name course cTeacher editLevel' };
  const cols = () => COLS[state.view === 'up' && state.up === 'moved' ? 'moved' : state.view].split(' ').map(k => C[k]);
  const periodHtml = new Map();
  const periodOptions = cid => { if (!periodHtml.has(cid)) periodHtml.set(cid, info.periods.filter(p => p.course_id === cid).map(p => [p.id, `${info.tName.get(p.teacher_id) || 'معلمة'} — ${p.name}`]).sort((a, b) => arCompare(a[1], b[1])).map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('')); return periodHtml.get(cid); };

  const base = () => state.view === 'up' ? upRows(state.up) : state.view === 'reached' ? reachedRows() : state.view in GAPS ? gapRows(state.view) : students.filter(s => inView(s, state.view)).map(s => ({ s }));
  const filtered = () => {
    const q = normalizeName(state.q), cnt = r => cntOf(r.s);
    let list = base().filter(r => !q || normalizeName(r.s.full_name).includes(q) || String(r.s.student_no).includes(q));
    if (['reached', 'teacher', 'level'].includes(state.view) && state.course) list = list.filter(r => r.cid === state.course);
    if (['reached', 'up'].includes(state.view) && state.teacher) list = list.filter(r => (teacherIn(r.s, r.cid)?.id || 'none') === state.teacher);
    const byName = (a, b) => arCompare(a.s.full_name, b.s.full_name);
    if (state.view in GAPS) return list.sort((a, b) => (a.cid && a.cid !== b.cid ? at(b.cid) - at(a.cid) : 0) || byName(a, b));
    return list.sort(state.sort === 'no' ? (a, b) => a.s.student_no - b.s.student_no
      : state.sort === 'reg' ? (a, b) => (b.s.registered_on || '').localeCompare(a.s.registered_on || '')
      : state.sort === 'star' || (state.view === 'star' && state.sort === 'name') ? (a, b) => starsOf(b.s).length - starsOf(a.s).length || byName(a, b)
      : state.sort === 'courses' ? (a, b) => cnt(b) - cnt(a) : byName);
  };
  const people = l => new Set(l.map(r => r.s.id)).size;
  const boxes = () => {
    const box = (k, [label, ic], n, cls = '') => `<button type="button" class="st-box ${cls}${state.view === k ? ' on' : ''}" data-view="${k}" aria-pressed="${state.view === k}"><span class="st-ic">${ic}</span><span class="st-n">${n}</span><span class="st-l">${label}</span></button>`;
    $('#boxes').innerHTML = `<div class="st-group">${Object.entries(STATES).map(([k, x]) => { const n = students.filter(s => inView(s, k)).length; return ['archived', 'star'].includes(k) && !n && state.view !== k ? '' : box(k, x, n); }).join('')}${box('up', UP.up, ups ? upRows('next').length : '…')}</div>
      <div class="st-title">بيانات ناقصة</div><div class="st-group">${Object.entries(GAPS).map(([k, x]) => { const n = ['phone', 'level'].includes(k) || info ? people(gapRows(k)) : '…'; return box(k, x, n, n ? 'gap' : 'gap full'); }).join('')}</div>`;
  };
  const fillFilters = () => {
    el.querySelectorAll('[data-for]').forEach(d => { d.hidden = !d.dataset.for.split(' ').includes(state.view in GAPS || state.view in UP ? state.view : 'states'); });
    if (state.view === 'up') {
      const c = nextNow, n = k => ups ? ` (${upRows(k).length})` : '', inC = c ? `في ${c.name}` : 'في الدورة القادمة';
      $('#up-show').innerHTML = options([['next', `مسجلات ${inC}`], ['others', 'مؤهلات ما سجلن للحين'], ['gap', 'تقييمهن ناقص'], ['moved', `انتقلن ${inC}`], ['all', 'كل طالبات المستوى الأول']].map(([id, x]) => ({ id, name: x + n(id) })), state.up);
      $('#up-copy').hidden = !['next', 'others', 'moved'].includes(state.up);
    }
    if (!info || !['reached', 'teacher', 'level', 'up'].includes(state.view)) return;
    const rows = base(), cs = [...new Set(rows.map(r => r.cid))].sort((a, b) => at(b) - at(a)); if (state.course && !cs.includes(state.course)) cs.push(state.course);
    $('#f-course').innerHTML = options(cs.map(id => ({ id, name: cName(id) })), state.course, { empty: 'كل الدورات' });
    const ts = new Map(rows.filter(r => !state.course || r.cid === state.course).map(r => teacherIn(r.s, r.cid)).filter(Boolean).map(t => [t.id, t.name])); if (state.teacher && state.teacher !== 'none' && !ts.has(state.teacher)) ts.set(state.teacher, info.tName.get(state.teacher));
    $('#f-teacher').innerHTML = options([...[...ts].map(([id, name]) => ({ id, name })).sort((a, b) => arCompare(a.name, b.name)), { id: 'none', name: 'بدون معلمة' }], state.teacher, { empty: 'كل المعلمات' });
  };
  const NOTE = { up: 'في المستوى الأول، وآخر دورتين حضرتهما وانتهتا ما أخذت فيهما «نسخ وتسجيل» ولا مرة. الدورة التي ما سجلت فيها تُتجاوز. إذا انتقلت ينشال اسمها، وإذا رجعت للمستوى الأول فالدورة التي رجعت فيها لا تُحسب، ويبدأ العد من التي بعدها.',
    level: 'حسب آخر دورة لكل طالبة، والمنسحبات لا تُحسب. اختاري المستوى فيُحفظ مباشرة.', reached: 'اكتبي المكان ثم اضغطي خارج الخانة فيُحفظ. تظهر هنا الدورات المنتهية، والمنسحبات اللاتي حضرن لقاء تلاوة. من انسحبت بدون أي لقاء لا تُحسب ناقصة، وتجدينها في العرض: «منسحبات ما حضرن».', phone: 'اكتبي الرقم ثم اضغطي خارج الخانة فيُحفظ. المنسحبات لا تُحسب.', withdrawn: 'كل من انسحبت من أي دورة، حتى لو سجلت بعدها في دورة أخرى.' };
  const draw = () => {
    const gap = state.view in GAPS, waiting = state.view === 'up' ? !ups : gap && !['phone', 'level'].includes(state.view) && !info, list = waiting ? [] : filtered(), cs = cols(), n = people(list);
    $('#status').value = state.view;
    let note = NOTE[state.view] || '';
    if (state.view === 'teacher' && info) { const has = withTeachers(), no = courses.filter(c => !has.has(c.id) && students.some(s => s.enrollments.some(e => e.course_id === c.id))); if (no.length) note = `لا تدخل هنا دورات لم تُضف لها أي معلمة: ${no.map(c => c.name).join('، ')}.`; }
    if (state.view === 'up' && ups) {
      const c = nextNow, g = upRows('gap').length, o = upRows('others').length;
      if (state.up === 'next') note = !c ? `ما في دورة قادمة الآن. أول ما تضيفينها وتسجلين الطالبات تظهر المرشحات هنا.${o ? ` المؤهلات من قبل: ${o}، تجدينهن في «العرض».` : ''}` : `مسجلات في ${c.name}. ${note}${g ? ` تقييمهن ناقص ولا نقدر نحكم عليهن: ${g}، تجدينهن في «العرض».` : ''}`;
      if (state.up === 'others') note = 'مؤهلات، لكن أسماءهن ليست في الدورة القادمة. من تسجل فيها تنتقل للقائمة الأولى.';
      if (state.up === 'moved') note = 'كانت في المستوى الأول، ومستواها في هذه الدورة أعلى. انسخي الأسماء للمعلمات.';
      if (state.up === 'gap') note = 'ما ظهر لهن نسخ، لكن بعض اللقاءات بدون تقييم، فقد يكون فيها نسخ. اضغطي على الأسبوع لفتح صفحة المعلمة وإكماله.';
    }
    $('#count').textContent = `عدد النتائج: ${n} من ${students.length}${gap && list.length !== n ? ` (${list.length} تسجيل في الدورات)` : ''}${['no', 'all'].includes(state.show) && list.some(r => r.left) ? `، منهن منسحبات: ${people(list.filter(r => r.left))}` : ''}${note ? ` — ${note}` : ''}`;
    $('#head').innerHTML = `<tr>${cs.map(c => `<th>${c[0]}</th>`).join('')}</tr>`;
    $('#rows').innerHTML = list.length ? list.slice(0, state.limit).map(r => `<tr data-id="${r.s.id}" ${r.cid ? `data-c="${r.cid}"` : ''}>${cs.map(c => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${cs.length}">${waiting ? loader() : emptyState(!students.length ? 'لا توجد طالبات بعد. أضيفي طالبة أو الصقي جهات الاتصال.' : gap && !state.q && !state.course && !state.teacher && state.show === 'no' ? 'لا يوجد ناقص هنا 🌸' : state.view === 'up' && !state.q ? 'لا توجد طالبات هنا الآن' : 'لا توجد نتائج مطابقة', 'users')}</td></tr>`;
    $('#more').innerHTML = list.length > state.limit ? `<button type="button" class="btn secondary" id="more-btn">عرض المزيد (باقي ${list.length - state.limit})</button>` : '';
  };
  firstCss();
  const all = () => { boxes(); fillFilters(); draw(); };
  const setView = v => {
    Object.assign(state, { view: v, course: '', teacher: '', show: 'no', up: 'next', limit: PAGE }); $('#show').value = 'no'; all();
    history.replaceState(history.state, '', `#/students${v ? `?${v in GAPS || v in UP ? 'view' : 'status'}=${v}` : ''}`); // الرجوع من ملف الطالبة يعيد الخيار نفسه
  };
  const loadRest = () => Promise.all([loadInfo(), loadStars(), loadUps()]).then(() => { periodHtml.clear(); if (el.isConnected && el.querySelector('#boxes')) all(); }).catch(toastError);
  const reload = async () => { students = await loadStudents(); check = await generalChecker(); all(); await loadRest(); };
  all(); loadRest();

  $('#boxes').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (!b) return; setView(b.dataset.view); if (innerWidth <= 640) $('#count').closest('.card').scrollIntoView({ behavior: 'smooth' }); }); // في الجوال القائمة تحت المربعات
  $('#status').addEventListener('change', e => setView(e.target.value));
  $('#q').addEventListener('input', debounce(e => { state.q = e.target.value; state.limit = PAGE; draw(); }, 200));
  $('#sort').addEventListener('change', e => { state.sort = e.target.value; draw(); });
  $('#show').addEventListener('change', e => { state.show = e.target.value; state.limit = PAGE; fillFilters(); draw(); });
  $('#up-show').addEventListener('change', e => { state.up = e.target.value; state.teacher = ''; state.limit = PAGE; fillFilters(); draw(); });
  // رسالة بالأسماء مرتبة حسب المعلمة والفترة، تُعدَّل قبل النسخ (تحديث 092)
  $('#up-copy').addEventListener('click', () => {
    const list = filtered(), by = new Map(), c = nextNow, where = c ? ` في ${c.name}` : ''; if (!list.length) return toast('لا توجد أسماء في هذه القائمة', 'warn');
    for (const r of list) { const x = teacherIn(r.s, r.cid), k = x && (r.on || state.up === 'moved') ? `🌷 ${x.name} - ${periodName(x.period)}` : ''; by.set(k, [...(by.get(k) || []), plainName(r.s.full_name)]); }
    const title = { next: `طالبات مرشحات للانتقال إلى المستوى الثاني${where}:`, others: 'طالبات مؤهلات للمستوى الثاني، ولم يسجلن في الدورة القادمة:', moved: `طالبات انتقلن إلى المستوى الثاني${where}:` }[state.up];
    const text = [title, ...[...by].sort((a, b) => !a[0] - !b[0] || arCompare(a[0], b[0])).map(([k, l]) => [k || (by.size > 1 ? 'بدون معلمة للحين' : ''), ...l.map((n, i) => `${i + 1}. ${n}`)].filter(Boolean).join('\n'))].join('\n\n');
    const m = modal({ title: '📋 نسخ الأسماء', body: '<div class="field"><label for="up-text">تقدرين تعدّلين عليها قبل النسخ</label><textarea id="up-text" rows="14"></textarea></div>', foot: '<button class="btn" id="up-do">📋 نسخ</button><button class="btn ghost" data-close>إغلاق</button>' }), box = m.el.querySelector('#up-text'); box.value = text;
    m.el.querySelector('#up-do').addEventListener('click', async () => { try { await navigator.clipboard.writeText(box.value); } catch { box.focus(); box.select(); if (!document.execCommand('copy')) return toast('تعذّر النسخ. حدّدي النص وانسخيه بيدك.', 'warn'); } toast('تم نسخ الأسماء ✅'); });
  });
  $('#f-course').addEventListener('change', e => { state.course = e.target.value; state.limit = PAGE; fillFilters(); draw(); });
  $('#f-teacher').addEventListener('change', e => { state.teacher = e.target.value; state.limit = PAGE; draw(); });
  $('#more').addEventListener('click', e => { if (e.target.closest('#more-btn')) { state.limit += PAGE; draw(); } });
  // الكتابة في مكانها: يبقى السطر ظاهرًا بعد الحفظ وبجانبه ✓، ويتغير العدد فوق
  $('#rows').addEventListener('change', async e => {
    const t = e.target, tr = t.closest('tr[data-id]'), s = tr && students.find(x => x.id === tr.dataset.id), cid = tr?.dataset.c; if (!s || !t.matches('[data-reached], [data-phone], [data-period], [data-setlevel]')) return;
    const mark = t.parentElement.querySelector('.st-ok'), v = t.value.trim(); mark.className = 'st-ok'; mark.textContent = '…';
    try {
      if (t.matches('[data-reached]')) {
        if (v) await run(sb.from('course_reached').upsert({ student_id: s.id, course_id: cid, reached: v, teacher_id: teacherIn(s, cid)?.id || null }, { onConflict: 'student_id,course_id' }));
        else await run(sb.from('course_reached').delete().eq('student_id', s.id).eq('course_id', cid));
        if (v) info.reached.set(key(s.id, cid), v); else info.reached.delete(key(s.id, cid));
      } else if (t.matches('[data-phone]')) {
        const p = v.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660); if (p && !/^[0-9+()\- ]{5,20}$/.test(p)) throw new Error('رقم التواصل غير صالح: استخدمي الأرقام فقط (5 إلى 20 خانة)');
        await run(sb.from('students').update({ phone: p || null }).eq('id', s.id)); s.phone = p || null; t.value = p;
      } else if (t.matches('[data-setlevel]')) {
        if (!v) { mark.textContent = ''; return; }
        t.disabled = true;
        try { await rpc('change_level', { p_student: s.id, p_course: cid, p_level: v, p_week: courseWeekNow(cById.get(cid)), p_note: null }); } catch (err) { throw need065(err); }
        s.enrollments.find(x => x.course_id === cid).current_level_id = v; if (state.view === 'up') { ups.delete(s.id); if (cid === nextNow?.id) jumped.add(s.id); fillFilters(); }
      } else {
        if (!v) { mark.textContent = ''; return; }
        const p = info.periods.find(x => x.id === v); t.disabled = true;
        await run(sb.from('period_students').insert({ period_id: v, student_id: s.id, course_id: cid }));
        info.teacher.set(key(s.id, cid), { id: p.teacher_id, period: p.id, name: info.tName.get(p.teacher_id) || 'معلمة' });
      }
      mark.classList.add('ok'); mark.textContent = '✓ انحفظ'; boxes();
    } catch (err) { t.disabled = false; mark.classList.add('err'); mark.textContent = 'لم يُحفظ'; toastError(err); }
  });
  $('#contacts')?.addEventListener('click', () => openContactsPaste({ onSaved: reload }).catch(toastError));
  el.querySelector('#add')?.addEventListener('click', () => openStudentForm(null, reload));
  el.querySelector('#codes')?.addEventListener('click', () => openCodes(courses).catch(toastError));
  el.querySelector('#exp').addEventListener('click', () => {
    const cs = cols().filter(c => c[2]), rows = [cs.map(c => c[0]), ...filtered().map(r => cs.map(c => c[2](r)))], title = state.view === 'up' && state.up === 'moved' ? 'انتقلن للمستوى الثاني' : (STATES[state.view] || GAPS[state.view] || UP[state.view])[0];
    exportXlsx(rows, state.view ? `الطالبات - ${title.replace(/[«»]/g, '')}` : 'الطالبات', 'الطالبات');
  });
  el.querySelector('#rows').addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const s = students.find(x => x.id === tr.dataset.id);
    if (e.target.closest('[data-edit]')) {
      const full = await run(sb.from('students').select('*').eq('id', s.id).single());
      openStudentForm(full, reload);
    }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmDialog(`حذف سجل «${s.full_name}» نهائيًا؟ (متاح فقط للسجلات غير المرتبطة بأي دورة)`, { danger: true, confirmText: 'حذف', requireText: 'حذف' }))) return;
      try { await run(sb.from('students').delete().eq('id', s.id)); toast('تم حذف السجل'); reload(); } catch (err) { toastError(err); }
    }
  });
  $('#names')?.addEventListener('click', () => openNameClean({ onSaved: reload }).catch(toastError));
  $('#merge')?.addEventListener('click', () => openTwoNames({ onSaved: reload }).catch(toastError));
  // دائرة أول دورة: الضغط عليها يعرض اسم الدورة وتاريخها
  $('#rows').addEventListener('click', e => { const b = e.target.closest('[data-first]'); if (b) toast(b.title, 'info', 5000); });
  if (isAdmin()) fetchAll(() => sb.from('course_marks').select('course_id, icon, thumb').order('course_id')).then(l => { marks = new Map(l.map(x => [x.course_id, x.icon || x.thumb])); if (el.isConnected && el.querySelector('#rows')) { firstCss(); draw(); } }).catch(() => { /* قبل تنفيذ 039: يبقى رقم الدورة */ });
}
