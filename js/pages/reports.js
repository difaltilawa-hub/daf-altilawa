import { noteOf } from '../copytext.js';
import { generalChecker, isAbsentStatus, GENERAL_ALL } from '../lapsed.js';
import { sb, run, rpc, fetchAll, getCourses, getLevels, levelsForCourse, getTags, getFieldOptions, getSettings, getSettingsFor, currentCourseOf } from '../db.js';
import { esc, options, mapOptions, emptyState, fmtDate, toast, toastError, arCompare, today } from '../ui.js';
import { icon } from '../icons.js';
import { PARTICIPATION, TEST_RESULTS, ACTION_TYPES, juzLabel, weekLabel, isUnsetLevel } from '../constants.js';
import { normalizeName } from '../normalize.js';
import { exportCSV, exportXlsx } from '../xlsx.js';
import { juzOptions } from '../components.js';

const P = k => PARTICIPATION[k]?.label || k;
const yesno = b => b ? 'نعم' : 'لا';

const REPORTS = {
  students: { label: 'جميع الطالبات', filters: ['gstatus', 'q'] },
  enrollments: { label: 'الطالبات المشاركات في دورة (حسب الحالة/المستوى/العلامة)', filters: ['course', 'status', 'level', 'tag', 'q'] },
  transitions: { label: 'الطالبات اللاتي انتقلن بين المستويات', filters: ['courseAll', 'direction', 'q'] },
  levels_date: { label: 'مستوى الطالبات في تاريخ محدد (مع بداية ونهاية الدورة)', filters: ['course', 'date', 'level'] },
  tags: { label: 'حاملات علامة معينة (مقعد مجاني، اختبار، شهادة...)', filters: ['courseAll', 'tagReq', 'q'] },
  attendance: { label: 'تقرير الحضور والغياب', filters: ['course', 'status', 'level', 'q'] },
  cards: { label: 'تقرير بطاقات الإنجاز', filters: ['course', 'status', 'level', 'q'] },
  juz: { label: 'تقرير إنجاز الأجزاء', filters: ['courseAll', 'juz', 'completion', 'level', 'q'] },
  tests: { label: 'تقرير اختبارات الأجزاء', filters: ['courseAll', 'juz', 'testResult', 'level', 'q'] },
  certificates: { label: 'الطالبات اللاتي اجتزن وأخذن الشهادة', filters: ['courseAll', 'juz', 'q'] },
  year_juz: { label: 'الأجزاء التي أنجزتها كل طالبة خلال عام', filters: ['year', 'q'] },
  teachers: { label: 'طالبات المعلمات حسب الفترة', filters: ['courseAll', 'teacher', 'q'] },
  compare: { label: 'مقارنة نتائج الدورات', filters: [] },
  journey: { label: 'تقرير شامل لمسيرة طالبة', filters: ['student'] },
};

export async function render(el, { query }) {
  const [courses, levels, tags] = await Promise.all([getCourses(), getLevels(true), getTags()]);
  const cur = currentCourseOf(courses);
  const coursesDesc = [...courses].reverse();
  let students = null, teachersList = null;
  const f = { type: query.type || 'enrollments', course: query.course || cur?.id || '', status: '', level: '', tag: '', direction: '', date: today(),
    juz: '', completion: '', testResult: '', gstatus: '', q: '', year: String(new Date().getFullYear()), student: query.student || '', teacher: '' };
  let result = null;

  el.innerHTML = `
    <div class="page-head no-print"><div><h1>التقارير والإحصائيات</h1><div class="sub">استخراج وتصدير التقارير إلى Excel أو CSV وطباعتها</div></div></div>
    <div class="card no-print">
      <div class="field" style="max-width:560px"><label>نوع التقرير</label><select id="type">${Object.entries(REPORTS).map(([k, v]) => `<option value="${k}" ${k === f.type ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
      <div class="filters" id="filters"></div>
      <div class="actions"><button class="btn" id="run">${icon('chart')} عرض التقرير</button>
        <button class="btn secondary" id="xlsx" disabled>${icon('download')} Excel</button><button class="btn secondary" id="csv" disabled>${icon('download')} CSV</button>
        <button class="btn ghost" id="print" disabled>${icon('printer')} طباعة</button></div>
    </div>
    <div id="out"></div>`;

  async function drawFilters() {
    const defs = REPORTS[f.type].filters;
    if (defs.includes('teacher') && !teachersList) teachersList = (await run(sb.from('teachers').select('id, full_name'))).sort((a, b) => arCompare(a.full_name, b.full_name));
    if (defs.includes('student') && !students) students = (await fetchAll(() => sb.from('students').select('id, full_name, student_no'))).sort((a, b) => arCompare(a.full_name, b.full_name));
    const H = {
      course: () => `<div><label>الدورة</label><select data-f="course">${options(coursesDesc, f.course)}</select></div>`,
      courseAll: () => `<div><label>الدورة</label><select data-f="course">${options(coursesDesc, f.course, { empty: 'كل الدورات' })}</select></div>`,
      status: () => `<div><label>حالة المشاركة</label><select data-f="status">${mapOptions(PARTICIPATION, f.status, 'الكل')}</select></div>`,
      gstatus: () => `<div><label>الحالة العامة</label><select data-f="gstatus">${mapOptions(GENERAL_ALL, f.gstatus, 'الكل')}</select></div>`,
      level: () => `<div><label>المستوى الحالي</label><select data-f="level">${options(levels, f.level, { empty: 'الكل' })}</select></div>`,
      tag: () => `<div><label>العلامة</label><select data-f="tag">${options(tags.filter(t => t.value_type !== 'text' || true), f.tag, { empty: 'الكل' })}</select></div>`,
      tagReq: () => `<div><label>العلامة *</label><select data-f="tag">${options(tags, f.tag || tags[0]?.id)}</select></div>`,
      direction: () => `<div><label>اتجاه الانتقال</label><select data-f="direction"><option value="">الكل</option><option value="up" ${f.direction === 'up' ? 'selected' : ''}>من الأدنى إلى الأعلى (مثل الأول ← الثاني)</option><option value="down" ${f.direction === 'down' ? 'selected' : ''}>من الأعلى إلى الأدنى (مثل الثاني ← الأول)</option></select></div>`,
      date: () => `<div><label>التاريخ</label><input type="date" data-f="date" value="${f.date}"></div>`,
      juz: () => `<div class="grow"><label>الجزء</label><select data-f="juz">${juzOptions(f.juz, 'كل الأجزاء')}</select></div>`,
      completion: () => `<div><label>الإتمام</label><select data-f="completion"><option value="">الكل</option><option value="done" ${f.completion === 'done' ? 'selected' : ''}>أنهت الجزء</option><option value="notdone" ${f.completion === 'notdone' ? 'selected' : ''}>لم تُنهِ</option><option value="done_notpassed" ${f.completion === 'done_notpassed' ? 'selected' : ''}>أنهت ولم تجتز الاختبار</option></select></div>`,
      testResult: () => `<div><label>حالة الاختبار</label><select data-f="testResult">${mapOptions(TEST_RESULTS, f.testResult, 'الكل')}</select></div>`,
      year: () => `<div><label>العام</label><input type="number" data-f="year" min="2000" max="2100" value="${f.year}"></div>`,
      student: () => `<div class="grow"><label>الطالبة</label><select data-f="student">${options(students.map(s => ({ id: s.id, name: `${s.full_name} — ${s.student_no}` })), f.student, { empty: 'اختاري الطالبة' })}</select></div>`,
      teacher: () => `<div><label>المعلمة</label><select data-f="teacher">${options(teachersList.map(t => ({ id: t.id, name: t.full_name })), f.teacher, { empty: 'كل المعلمات' })}</select></div>`,
      q: () => `<div class="grow"><label>بحث باسم الطالبة</label><input type="search" data-f="q" value="${esc(f.q)}"></div>`,
    };
    el.querySelector('#filters').innerHTML = defs.map(d => H[d]()).join('');
    if (defs.includes('tagReq') && !f.tag) f.tag = tags[0]?.id || '';
  }
  await drawFilters();

  el.querySelector('#type').addEventListener('change', async e => { f.type = e.target.value; result = null; el.querySelector('#out').innerHTML = ''; setBtns(); await drawFilters(); });
  el.querySelector('#filters').addEventListener('change', e => { const k = e.target.dataset.f; if (k) f[k] = e.target.value; });
  el.querySelector('#filters').addEventListener('input', e => { const k = e.target.dataset.f; if (k) f[k] = e.target.value; });
  const setBtns = () => ['xlsx', 'csv', 'print'].forEach(id => { el.querySelector('#' + id).disabled = !result; });

  el.querySelector('#run').addEventListener('click', async ev => {
    ev.target.disabled = true; el.querySelector('#out').innerHTML = '<div class="loader"></div>';
    try { result = await build(); drawResult(); } catch (err) { toastError(err); el.querySelector('#out').innerHTML = ''; result = null; }
    ev.target.disabled = false; setBtns();
  });
  const fileName = () => `${REPORTS[f.type].label.split('(')[0].trim()} - ${today()}`;
  el.querySelector('#xlsx').addEventListener('click', () => result && exportXlsx([result.columns, ...result.rows], fileName(), 'تقرير'));
  el.querySelector('#csv').addEventListener('click', () => result && exportCSV([result.columns, ...result.rows], fileName()));
  el.querySelector('#print').addEventListener('click', () => window.print());

  const qMatch = name => !f.q || normalizeName(name).includes(normalizeName(f.q));
  const courseName = id => courses.find(c => c.id === id)?.name || '';
  const levelName = id => levels.find(l => l.id === id)?.name || '';
  const needCourse = () => { if (!f.course) throw new Error('اختاري الدورة'); };
  const enrMap = async (courseId) => {
    const rows = await fetchAll(() => { let q = sb.from('v_enrollments').select('*'); if (courseId) q = q.eq('course_id', courseId); return q; });
    return new Map(rows.map(r => [r.student_id + '|' + r.course_id, r]));
  };
  const levelOk = e => !f.level || e?.current_level_id === f.level;

  async function build() {
    const t = f.type;
    if (t === 'students') {
      const rows = await fetchAll(() => sb.from('students').select('student_no, full_name, phone, registered_on, general_status, enrollments(course_id)').order('student_no'));
      const check = await generalChecker(), stOf = r => check((r.enrollments || []).map(e => e.course_id), r.general_status).key;
      return { columns: ['الرقم', 'اسم الطالبة', 'رقم التواصل', 'تاريخ التسجيل', 'الحالة العامة', 'عدد الدورات'],
        rows: rows.filter(r => (!f.gstatus || stOf(r) === f.gstatus) && qMatch(r.full_name)).sort((a, b) => arCompare(a.full_name, b.full_name))
          .map(r => [r.student_no, r.full_name, r.phone || '', r.registered_on, GENERAL_ALL[stOf(r)].label, (r.enrollments || []).length]) };
    }
    if (t === 'enrollments') {
      needCourse();
      const [enr, tv] = await Promise.all([fetchAll(() => sb.from('v_enrollments').select('*').eq('course_id', f.course)), fetchAll(() => sb.from('enrollment_tags').select('*').eq('course_id', f.course))]);
      const visTags = tags.filter(x => !x.is_hidden);
      const tval = (sid, tg) => { const v = tv.find(x => x.student_id === sid && x.tag_id === tg.id); return tg.value_type === 'check' ? (v?.value_bool ? '✓' : '') : (v?.value_text || ''); };
      const list = enr.filter(e => (!f.status || e.participation_status === f.status) && levelOk(e) && qMatch(e.full_name)
        && (!f.tag || tv.some(x => x.student_id === e.student_id && x.tag_id === f.tag && (x.value_bool || x.value_text)))).sort((a, b) => arCompare(a.full_name, b.full_name));
      return { title: courseName(f.course), columns: ['الرقم', 'اسم الطالبة', 'حالة المشاركة', 'المستوى الحالي', 'مستوى البداية', 'مستوى النهاية', 'تاريخ الالتحاق', 'تاريخ الانسحاب', ...visTags.map(x => x.name)],
        rows: list.map(e => [e.student_no, e.full_name, P(e.participation_status), e.current_level_name || '', levelName(e.start_level_id), levelName(e.end_level_id), e.enrolled_on, e.withdrawn_on || '', ...visTags.map(tg => tval(e.student_id, tg))]) };
    }
    if (t === 'transitions') {
      const rows = await fetchAll(() => { let q = sb.from('v_level_transitions').select('*').order('changed_on'); if (f.course) q = q.eq('course_id', f.course); if (f.direction) q = q.eq('direction', f.direction); return q; });
      // تصنيف طالبة لم يتحدد مستواها ليس انتقالًا للأعلى ولا للأدنى (تحديث 076)
      const placed = r => isUnsetLevel(r.from_level_name) || isUnsetLevel(r.to_level_name);
      const list = rows.filter(r => qMatch(r.full_name) && !(f.direction && placed(r)));
      const up = list.filter(r => r.direction === 'up' && !placed(r)).length, down = list.filter(r => r.direction === 'down' && !placed(r)).length;
      return { summary: `عدد الانتقالات: ${list.length} — من الأدنى إلى الأعلى: ${up} — من الأعلى إلى الأدنى: ${down} — عدد الطالبات: ${new Set(list.map(r => r.student_id + r.course_id)).size}`,
        columns: ['الرقم', 'اسم الطالبة', 'الدورة', 'من مستوى', 'إلى مستوى', 'أسبوع الانتقال', 'ملاحظة'],
        rows: list.map(r => [r.student_no, r.full_name, r.course_name, r.from_level_name, r.to_level_name, r.week_no ? weekLabel(r.week_no) : 'غير محدد', r.note || '']) };
    }
    if (t === 'levels_date') {
      needCourse();
      const rows = await rpc('levels_on_date', { p_course: f.course, p_date: f.date });
      const list = rows.filter(r => !f.level || r.level_id === f.level);
      const counts = levelsForCourse(levels, courses.find(c => c.id === f.course), rows.map(r => r.level_id)).filter(l => !isUnsetLevel(l.name)).map(l => `${l.name}: ${rows.filter(r => r.level_id === l.id).length}`).join(' — ');
      return { title: `${courseName(f.course)} — بتاريخ ${f.date}`, summary: counts,
        columns: ['الرقم', 'اسم الطالبة', 'حالة المشاركة الآن', `المستوى في ${f.date}`, 'مستوى بداية الدورة', 'مستوى نهاية الدورة'],
        rows: list.map(r => [r.student_no, r.full_name, P(r.participation_status), r.level_name || '', r.start_level_name || '', r.end_level_name || '']) };
    }
    if (t === 'tags') {
      if (!f.tag) throw new Error('اختاري العلامة');
      const tg = tags.find(x => x.id === f.tag);
      const [tv, em] = await Promise.all([fetchAll(() => { let q = sb.from('enrollment_tags').select('*').eq('tag_id', f.tag); if (f.course) q = q.eq('course_id', f.course); return q; }), enrMap(f.course)]);
      const list = tv.filter(v => v.value_bool || v.value_text).map(v => ({ v, e: em.get(v.student_id + '|' + v.course_id) })).filter(x => x.e && qMatch(x.e.full_name))
        .sort((a, b) => a.e.course_no - b.e.course_no || arCompare(a.e.full_name, b.e.full_name));
      return { title: tg.name, summary: `عدد الطالبات اللاتي يحملن «${tg.name}»: ${new Set(list.map(x => x.e.student_id)).size}`,
        columns: ['الرقم', 'اسم الطالبة', 'الدورة', 'المستوى', 'حالة المشاركة', 'القيمة', 'آخر تحديث'],
        rows: list.map(({ v, e }) => [e.student_no, e.full_name, e.course_name, e.current_level_name || '', P(e.participation_status), v.value_bool ? '✓' : v.value_text, (v.updated_at || '').slice(0, 10)]) };
    }
    if (t === 'attendance' || t === 'cards') {
      needCourse();
      const [sum, em] = await Promise.all([fetchAll(() => sb.from('v_attendance_summary').select('*').eq('course_id', f.course)), enrMap(f.course)]);
      const list = sum.map(s => ({ s, e: em.get(s.student_id + '|' + s.course_id) })).filter(x => x.e && (!f.status || x.e.participation_status === f.status) && levelOk(x.e) && qMatch(x.e.full_name))
        .sort((a, b) => arCompare(a.e.full_name, b.e.full_name));
      if (t === 'cards') {
        const tot = list.reduce((a, x) => a + x.s.cards_done, 0), el2 = list.reduce((a, x) => a + x.s.cards_eligible, 0);
        return { title: courseName(f.course), summary: `بطاقات منجزة: ${tot} من ${el2}`, columns: ['الرقم', 'اسم الطالبة', 'المستوى', 'حالة المشاركة', 'بطاقات منجزة', 'بطاقات مستحقة', 'نسبة الإنجاز %'],
          rows: list.map(({ s, e }) => [e.student_no, e.full_name, e.current_level_name || '', P(e.participation_status), s.cards_done, s.cards_eligible, s.cards_eligible ? Math.round(1000 * s.cards_done / s.cards_eligible) / 10 : '']) };
      }
      const p = list.reduce((a, x) => a + x.s.present, 0), ex = list.reduce((a, x) => a + x.s.absent_excused, 0), un = list.reduce((a, x) => a + x.s.absent_unexcused, 0);
      return { title: courseName(f.course), summary: `حضور: ${p} — غياب بعذر: ${ex} — غياب دون عذر: ${un} — نسبة الحضور: ${p + ex + un ? Math.round(1000 * p / (p + ex + un)) / 10 : 0}%`,
        columns: ['الرقم', 'اسم الطالبة', 'المستوى', 'حالة المشاركة', 'الاستحقاقات المحتسبة', 'حاضرة/منجزة', 'غياب بعذر', 'غياب دون عذر', 'غير مسجل', 'لقاءات التلاوة', 'نسبة الحضور %'],
        rows: list.map(({ s, e }) => [e.student_no, e.full_name, e.current_level_name || '', P(e.participation_status), s.eligible, s.present, s.absent_excused, s.absent_unexcused, s.unrecorded, `${s.meetings_present}/${s.meetings_eligible}`, s.attendance_rate ?? '']) };
    }
    if (t === 'juz' || t === 'tests' || t === 'certificates') {
      const sel = tb => { let q = sb.from(tb).select('*'); if (f.course) q = q.eq('course_id', f.course); if (f.juz) q = q.eq('juz_no', +f.juz); return q; };
      const [prog, tests, certs, em] = await Promise.all([fetchAll(() => sel('juz_progress')), fetchAll(() => sel('juz_tests')), fetchAll(() => sel('certificates')), enrMap(f.course)]);
      const key = x => x.student_id + '|' + x.course_id + '|' + x.juz_no;
      const T = new Map(tests.map(x => [key(x), x])), C = new Map(certs.map(x => [key(x), x])), Pm = new Map(prog.map(x => [key(x), x]));
      // الاجتياز والشهادة شيء واحد (تحديث 072)
      const issued = certs.filter(c => c.issued), res = r => r.c?.issued ? 'passed' : r.t?.result || 'not_tested', noTest = issued.filter(c => !T.has(key(c)));
      const base = t === 'juz' ? prog : t === 'tests' ? [...tests, ...noTest] : [...tests.filter(x => x.result === 'passed' || C.get(key(x))?.issued), ...noTest];
      let list = base.map(x => ({ x, e: em.get(x.student_id + '|' + x.course_id), p: Pm.get(key(x)), t: T.get(key(x)), c: C.get(key(x)) }))
        .filter(r => r.e && qMatch(r.e.full_name) && levelOk(r.e));
      if (t === 'juz' && f.completion) list = list.filter(r => f.completion === 'done' ? r.p?.completed : f.completion === 'notdone' ? !r.p?.completed : (r.p?.completed && res(r) !== 'passed'));
      if (t === 'tests' && f.testResult) list = list.filter(r => res(r) === f.testResult);
      list.sort((a, b) => a.x.juz_no - b.x.juz_no || arCompare(a.e.full_name, b.e.full_name));
      const distinctDone = new Set(list.filter(r => r.p?.completed).map(r => r.x.student_id + '|' + r.x.juz_no)).size;
      const summary = t === 'juz' ? `السجلات: ${list.length} — أجزاء منجزة (دون تكرار للطالبة نفسها): ${distinctDone} — عدد الطالبات: ${new Set(list.map(r => r.x.student_id)).size}`
        : t === 'tests' ? `اجتزن: ${list.filter(r => res(r) === 'passed').length} — لم يجتزن: ${list.filter(r => res(r) === 'failed').length}`
        : `اجتزن وأخذن الشهادة: ${list.length}`;
      return { summary, columns: ['الرقم', 'اسم الطالبة', 'الدورة', 'المستوى', 'الجزء', 'أتمّت الجزء', 'تاريخ الإتمام', 'الاختبار والشهادة', 'ملاحظات الاختبار'],
        rows: list.map(r => [r.e.student_no, r.e.full_name, r.e.course_name, r.e.current_level_name || '', juzLabel(r.x.juz_no), r.p ? (r.p.completed ? 'نعم' : 'لا') : '—', r.p?.completed_on || '',
          TEST_RESULTS[res(r)].label, r.t?.score || '']) };
    }
    if (t === 'year_juz') {
      const y = parseInt(f.year, 10); if (!y) throw new Error('حددي العام');
      const prog = await fetchAll(() => sb.from('juz_progress').select('student_id, juz_no, completed_on').eq('completed', true).gte('completed_on', `${y}-01-01`).lte('completed_on', `${y}-12-31`));
      const stIds = [...new Set(prog.map(p => p.student_id))];
      const stRows = stIds.length ? await fetchAll(() => sb.from('students').select('id, full_name, student_no').in('id', stIds)) : [];
      const stMap = new Map(stRows.map(s => [s.id, s]));
      prog.forEach(p => { p.students = stMap.get(p.student_id) || { full_name: '', student_no: '' }; });
      const tests = await fetchAll(() => sb.from('juz_tests').select('student_id, juz_no').eq('result', 'passed').gte('tested_on', `${y}-01-01`).lte('tested_on', `${y}-12-31`));
      const by = new Map();
      for (const p of prog) { if (!by.has(p.student_id)) by.set(p.student_id, { s: p.students, juz: new Set(), passed: new Set() }); by.get(p.student_id).juz.add(p.juz_no); }
      for (const tt of tests) by.get(tt.student_id)?.passed.add(tt.juz_no);
      const list = [...by.values()].filter(x => qMatch(x.s.full_name)).sort((a, b) => b.juz.size - a.juz.size || arCompare(a.s.full_name, b.s.full_name));
      return { title: `العام ${y}`, summary: `إجمالي الأجزاء المنجزة (دون تكرار): ${list.reduce((a, x) => a + x.juz.size, 0)}`,
        columns: ['الرقم', 'اسم الطالبة', 'عدد الأجزاء المنجزة', 'الأجزاء', 'اجتازت اختبار'], rows: list.map(x => [x.s.student_no, x.s.full_name, x.juz.size, [...x.juz].sort((a, b) => a - b).join('، '), [...x.passed].sort((a, b) => a - b).join('، ')]) };
    }
    if (t === 'teachers') {
      const [fo, st] = await Promise.all([getFieldOptions(), getSettingsFor(f.course)]);
      const lbl = oid => fo.find(o => o.id === oid)?.label || '';
      const rows = await fetchAll(() => { let q = sb.from('period_students').select('*, teacher_periods!inner(name, time_text, teacher_id, teachers(full_name))'); if (f.course) q = q.eq('course_id', f.course); if (f.teacher) q = q.eq('teacher_periods.teacher_id', f.teacher); return q; });
      const em = await enrMap(f.course);
      const twe = await fetchAll(() => { let q = sb.from('teacher_week_evals').select('*'); if (f.course) q = q.eq('course_id', f.course); return q; }).catch(() => []);
      const byPs = new Map(); for (const w of twe) { if (!byPs.has(w.period_student_id)) byPs.set(w.period_student_id, []); byPs.get(w.period_student_id).push(w); }
      const list = rows.map(r => ({ r, e: em.get(r.student_id + '|' + r.course_id) })).filter(x => x.e && qMatch(x.e.full_name))
        .sort((a, b) => arCompare(a.r.teacher_periods.teachers?.full_name, b.r.teacher_periods.teachers?.full_name) || arCompare(a.r.teacher_periods.name, b.r.teacher_periods.name) || arCompare(a.e.full_name, b.e.full_name));
      const f1 = st.teacher_field1_name || 'القائمة 1', f2 = st.teacher_field2_name || 'القائمة 2';
      const cols = []; for (const l of ['اللقاء 1', 'اللقاء 2']) cols.push(`${l}: ${f1}`, `${l}: ${f2}`, `${l}: مقدار المقرر`, `${l}: ملاحظات`, `${l}: نسخ`);
      // صف لكل طالبة في كل أسبوع فيه تقييم (تحديث 013)
      return { summary: `عدد الطالبات: ${list.length}`, columns: ['المعلمة', 'الفترة', 'الدورة', 'الرقم', 'اسم الطالبة', 'المستوى', 'الأسبوع', ...cols],
        rows: list.flatMap(({ r, e }) => { const ws = (byPs.get(r.id) || []).sort((a, b) => a.week_no - b.week_no); return (ws.length ? ws : [null]).map(w => [r.teacher_periods.teachers?.full_name, r.teacher_periods.name, e.course_name, e.student_no, e.full_name, e.current_level_name || '', w ? w.week_no : '',
          ...['m1', 'm2'].flatMap(m => [lbl(w?.[m + '_opt1_id']), lbl(w?.[m + '_opt2_id']), w?.[m + '_amount'] || '', noteOf(w, m), w?.[m + '_copy'] ? 'نعم' : ''])]); }) };
    }
    if (t === 'compare') {
      const [stats, att, lv, prog, tests, certs] = await Promise.all([
        run(sb.from('v_course_stats').select('*').order('course_no')), fetchAll(() => sb.from('v_attendance_summary').select('*')),
        fetchAll(() => sb.from('enrollments').select('course_id, current_level_id, participation_status')), fetchAll(() => sb.from('juz_progress').select('course_id, student_id, juz_no').eq('completed', true)),
        fetchAll(() => sb.from('juz_tests').select('course_id, student_id, juz_no').eq('result', 'passed')), fetchAll(() => sb.from('certificates').select('course_id, student_id, juz_no').eq('issued', true))]);
      const transitions = (await fetchAll(() => sb.from('v_level_transitions').select('course_id, direction, from_level_name, to_level_name'))).filter(x => !isUnsetLevel(x.from_level_name) && !isUnsetLevel(x.to_level_name));
      const shownLevels = levels.filter(l => !isUnsetLevel(l.name)); // «غير محدد» لا يدخل في الإحصائيات (تحديث 076)
      // المتوقفات: المسجّلات متوقفات في الدورة + من كانت معنا وما سجلت فيها (تحديث 050)
      const away = new Map(await Promise.all(stats.map(async s => [s.id, (await rpc('course_absent', { p_course: s.id }).catch(() => [])).filter(r => isAbsentStatus(r.missed) === 'paused').length])));
      return { columns: ['الدورة', 'المشاركات', 'جديدات', 'مستمرات', 'متوقفات', 'عائدات', 'منسحبات', ...shownLevels.map(l => l.name), 'انتقالات للأعلى', 'انتقالات للأدنى', 'نسبة الحضور %', 'بطاقات منجزة', 'أجزاء منجزة', 'اجتياز وشهادات'],
        rows: stats.map(s => { const a = att.filter(x => x.course_id === s.id); const p = a.reduce((m, x) => m + x.present, 0), r = a.reduce((m, x) => m + x.present + x.absent_excused + x.absent_unexcused, 0);
          return [s.name, s.total_enrolled, s.new_count, s.continuing_count, s.paused_count + away.get(s.id), s.returned_count, s.withdrawn_count,
            // مستوى ليس من مستويات الدورة ولا طالبات فيه: «—» وليس صفرًا (تحديث 049)
            ...shownLevels.map(l => lv.filter(x => x.course_id === s.id && x.current_level_id === l.id && x.participation_status !== 'withdrawn').length
              || (levelsForCourse(levels, courses.find(c => c.id === s.id)).includes(l) ? 0 : '—')),
            transitions.filter(x => x.course_id === s.id && x.direction === 'up').length, transitions.filter(x => x.course_id === s.id && x.direction === 'down').length,
            r ? Math.round(1000 * p / r) / 10 : '', a.reduce((m, x) => m + x.cards_done, 0), new Set(prog.filter(x => x.course_id === s.id).map(x => x.student_id + '|' + x.juz_no)).size,
            new Set([...tests, ...certs].filter(x => x.course_id === s.id).map(x => x.student_id + '|' + x.juz_no)).size]; }) };
    }
    if (t === 'journey') {
      if (!f.student) throw new Error('اختاري الطالبة');
      const sid = f.student;
      const [st, enr, att, rch, prog, tests, certs, acts, notes, tv, lcs] = await Promise.all([
        run(sb.from('students').select('*').eq('id', sid).single()), run(sb.from('v_enrollments').select('*').eq('student_id', sid)),
        run(sb.from('v_attendance_summary').select('*').eq('student_id', sid)), run(sb.from('course_reached').select('course_id, reached').eq('student_id', sid)),
        run(sb.from('juz_progress').select('*').eq('student_id', sid)), run(sb.from('juz_tests').select('*').eq('student_id', sid)), run(sb.from('certificates').select('*').eq('student_id', sid)),
        run(sb.from('student_actions').select('*, courses(name)').eq('student_id', sid).order('action_date')), run(sb.from('enrollment_notes').select('*').eq('student_id', sid).order('note_date')),
        run(sb.from('enrollment_tags').select('*').eq('student_id', sid)), run(sb.from('level_changes').select('*').eq('student_id', sid).order('changed_on').order('created_at'))]);
      enr.sort((a, b) => (a.start_date || '').localeCompare(b.start_date || '') || a.course_no - b.course_no);
      const passedIn = f => [...new Set([...tests.filter(x => x.result === 'passed'), ...certs.filter(x => x.issued)].filter(f).map(x => x.juz_no))].sort((a, b) => a - b);
      const rows = enr.map(e => { const a = att.find(x => x.course_id === e.course_id) || {};
        const tg = tv.filter(x => x.course_id === e.course_id && (x.value_bool || x.value_text)).map(x => { const tt = tags.find(y => y.id === x.tag_id); return tt ? (x.value_bool ? tt.name : `${tt.name}: ${x.value_text}`) : ''; }).join('، ');
        const lvl = lcs.filter(x => x.course_id === e.course_id).map(x => `${x.from_level_id ? levelName(x.from_level_id) + ' ← ' : ''}${levelName(x.to_level_id)}${x.week_no ? ` (${weekLabel(x.week_no)})` : ''}`).join(' | ');
        return [e.course_name, P(e.participation_status), levelName(e.start_level_id), e.current_level_name || '', lvl, rch.find(x => x.course_id === e.course_id)?.reached || '',
          a.attendance_rate ?? '', `${a.cards_done ?? 0}/${a.cards_eligible ?? 0}`,
          prog.filter(x => x.course_id === e.course_id && x.completed).map(x => x.juz_no).join('، '), passedIn(x => x.course_id === e.course_id).join('، '), tg, notes.filter(n => n.course_id === e.course_id).map(n => n.body).join(' | ')]; });
      const done = new Set(prog.filter(x => x.completed).map(x => x.juz_no));
      return { title: `مسيرة الطالبة: ${st.full_name} (${st.student_no})`,
        summary: `عدد الدورات: ${enr.length} — الأجزاء المنجزة: ${done.size} — اجتازتها وأخذت شهادتها: ${passedIn(() => true).length}`,
        extra: acts.length ? `<h3>سجل الإجراءات</h3><ul class="timeline">${acts.map(a => `<li><b>${esc(ACTION_TYPES[a.action_type])}</b> ${a.courses ? '— ' + esc(a.courses.name) : ''} ${a.details ? `<small>(${esc(a.details)})</small>` : ''}<div class="t-date">${a.action_type === 'level_change' ? '' : fmtDate(a.action_date)} ${a.note ? '· ' + esc(a.note) : ''}</div></li>`).join('')}</ul>` : '',
        columns: ['الدورة', 'المشاركة', 'مستوى البداية', 'المستوى الحالي/النهائي', 'انتقالات المستوى', 'أين وصلت', 'نسبة الحضور %', 'بطاقات الإنجاز', 'أجزاء أتمتها', 'اجتازت وأخذت الشهادة', 'العلامات', 'الملاحظات'], rows };
    }
    throw new Error('نوع تقرير غير معروف');
  }

  function drawResult() {
    const r = result;
    el.querySelector('#out').innerHTML = `<div class="card">
      <div class="print-title" style="display:block"><h2>${esc(REPORTS[f.type].label)}${r.title ? ' — ' + esc(r.title) : ''}</h2><small class="muted">دفء التلاوة · ${today()}</small></div>
      ${r.summary ? `<div class="alert">${esc(r.summary)}</div>` : ''}
      <div class="muted" style="margin-bottom:.5rem">عدد الصفوف: ${r.rows.length}</div>
      <div class="table-wrap"><table><thead><tr>${r.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${r.rows.length ? r.rows.map(row => `<tr>${row.map(c => `<td>${esc(c ?? '')}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${r.columns.length}">${emptyState('لا توجد بيانات مطابقة')}</td></tr>`}</tbody></table></div>
      ${r.extra ? `<div style="margin-top:1rem">${r.extra}</div>` : ''}
    </div>`;
  }

  if (query.type) el.querySelector('#run').click();
}
