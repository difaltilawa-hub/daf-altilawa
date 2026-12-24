// صفحة مجموعة المشرفة: المتابعة اليومية بالرموز + التقارير (الأسبوعي، الغيابات، نهاية الدورة، اليومي، الناقص) + الإعداد
import { sb, run, rpc, fetchAll, canEdit, isAdmin, isSupervisor, groupAccess, getFieldOptions, getSettingsFor, getLevels, invalidate } from '../db.js';
import { setPageCourse } from '../theme.js';
import { save } from '../savequeue.js';
import { prevReachedMap, prevReachedHtml } from '../reached.js';
import { getCourses } from '../db.js';
import { RS_KEY, rsMerge, sameActivity } from '../supreport.js';
import { avatarHtml, iconPicker } from '../imagepick.js';
import { optionChip } from './teacher.js';
import { esc, modal, toast, toastError, confirmDialog, arCompare, emptyState, debounce, participationBadge } from '../ui.js';
import { icon } from '../icons.js';
import { matchKey, matchEntries, plainName } from '../normalize.js';
import { withdrawnMap, withdrawnPoints, withdrawnHtml, withdrawStudent, undoWithdraw } from '../withdrawn.js';
import { isHoliday, HOLIDAY } from '../holidays.js';
import { syncTeachers } from '../teachersync.js';
import { groupMissing, groupCards, cardText, cardsTitle, weeksDone, weekText, cellText, loadSkip, resetMissing } from '../missing.js';

const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const toAr = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const ordName = n => ORD[n - 1] || 'رقم ' + toAr(n);
const stripNum = s => String(s).replace(/^[\s]*[\d٠-٩]+[\s]*[.\-)ـ:،]?[\s]*/, '').replace(/\s+/g, ' ').trim();
const MEANINGS = { normal: 'عادي', absence: 'يُحسب غيابًا', incomplete: 'إنجاز ناقص' };
const stripStars = t => String(t).replace(/[*_~>]/g, '').trim();
const fill = (tpl, vars) => String(tpl ?? '').replace(/\{([^{}]+)\}/g, (m, k) => k in vars ? vars[k] : m);
const TABS = [['track', '📋 المتابعة'], ['weekly', '📊 التقرير الأسبوعي'], ['absence', '🚫 الغيابات'], ['final', '🏁 نهاية الدورة'], ['setup', '⚙️ الإعداد']];

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('تم النسخ ✅'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('تم النسخ ✅'); } catch { toast('تعذّر النسخ، انسخي يدويًا', 'warn'); }
    ta.remove();
  }
}
const outBox = (title, text, h = 160) => `<div class="sg-out"><div class="sg-out-head"><b>${esc(title)}</b><button class="btn sm secondary" data-copy>نسخ 📋</button></div>
  <textarea readonly style="min-height:${h}px">${esc(text)}</textarea></div>`;

export async function render(el, { id, query }) {
  const root = document.createElement('div'); el.innerHTML = ''; el.appendChild(root);
  const { ro, back, label } = await groupAccess(id);
  const LS = 'sg_nav_' + id;
  const nav = Object.assign({ week: 1, day: 1, view: 'periods', tid: null, pid: null, tab: 'track' }, JSON.parse(localStorage.getItem(LS) || '{}'));
  if (query.tab) nav.tab = query.tab;
  if (+query.week) nav.week = +query.week;
  if (+query.day) nav.day = +query.day;
  if (query.student) nav.view = 'card';
  const saveNav = () => localStorage.setItem(LS, JSON.stringify(nav));

  let G, GS = {}, vaseN = 3, prevR = new Map(), courseName = '', syms = [], students = [], marks = [], acts = [], out = new Map(), outAt = new Map(), tps = [], pss = [], tevs = new Map(), fopts = [], fieldNames = ['القائمة 1', 'القائمة 2'];
  let levelOf = new Map(); // student_id ← اسم مستواها في هذه الدورة (تحديث 060)
  let openSid = null, listIds = []; // الطالبة المفتوحة في المتابعة، وطالبات القائمة المعروضة (تحديث 059)
  let merge = null; // أسابيع التقرير المدمج [1, 2] (تحديث 054)
  let markMap, actMap, psBySt, stById, symById, course = null, skip = new Set(), pendMap = new Map(); // pendMap: خانات متروكة من تقرير قديم (تحديث 044)
  // الرموز الموحدة من «إعدادات الإدارة» (الرموز القديمة غير الموحدة تبقى لعرض ما سُجّل بها فقط)
  const live = () => syms.some(s => s.master_id) ? syms.filter(s => s.master_id) : syms;
  const T = () => live().filter(s => s.kind === 'tilawa'), B = () => live().filter(s => s.kind === 'bataqa'), A = () => live().filter(s => s.kind === 'activity');
  const C = () => live().find(s => s.kind === 'challenge') || null; // رمز التحدي
  const chlWeeks = () => (G.challenge_weeks || []).filter(n => n >= 1 && n <= (G.total_weeks || 1));
  // التحدي مفعّل في هذا الأسبوع؟ (بدون تحديد أسابيع = كل الأسابيع)
  const chlOn = w => !!(G.challenge_enabled && C()) && (w == null || !chlWeeks().length || chlWeeks().includes(w));
  const rs = () => rsMerge(GS); // إعدادات التقرير العامة لكل المجموعات

  async function load() {
    const rows = await run(sb.from('sup_groups').select('*').eq('id', id));
    G = rows[0]; if (!G) throw new Error('المجموعة غير موجودة أو ليست لديك صلاحية عليها.');
    setPageCourse(G.course_id);
    const q = t => fetchAll(() => sb.from(t).select('*').eq('group_id', id).order('id'));
    [syms, students, marks, acts] = await Promise.all(['sup_symbols', 'sup_students', 'sup_marks', 'sup_activity_marks'].map(q));
    [out, outAt] = await Promise.all([withdrawnMap(G.course_id), withdrawnPoints(G.course_id)]); // المنسحبات من الدورة وتاريخ انسحابهن (تحديث 040)
    if (G.course_id) courseName = isSupervisor() ? ((await rpc('sup_my_groups')).find(x => x.id === id)?.course_name || '')
      : (await run(sb.from('courses').select('name').eq('id', G.course_id)))[0]?.name || '';
    // أين وصلت الطالبة في الدورة السابقة (يظهر بخط صغير بجانب الاسم)
    try { const cs = await getCourses(); const cur = course = cs.find(c => c.id === G.course_id) || null; prevR = cur ? await prevReachedMap(cs, cur, students.map(x => x.student_id).filter(Boolean)) : new Map(); } catch { prevR = new Map(); }
    invalidate('settings', 'course_setups');
    // بعد كم غياب بطاقة تصير الطالبة مزهرية: رقم الدورة، وإلا الافتراضي، وإلا 3 (تحديث 043)
    try { const st = await getSettingsFor(G.course_id); GS = st[RS_KEY] || {}; vaseN = +st['vase_after:' + G.course_id] || +st.vase_after || 3; } catch { GS = {}; vaseN = 3; }
    levelOf = new Map(); // المستوى للعرض فقط: تعذّر تحميله لا يوقف المتابعة
    if (G.course_id) try {
      const [lv, en] = await Promise.all([getLevels(true), fetchAll(() => sb.from('enrollments').select('id, student_id, current_level_id').eq('course_id', G.course_id).order('id'))]);
      const nm = new Map(lv.map(l => [l.id, l.name])); levelOf = new Map(en.map(e => [e.student_id, nm.get(e.current_level_id)]));
    } catch (e) { console.warn('levels', e); }
    skip = await loadSkip().catch(() => new Set());
    await loadTeacher();
    build();
  }
  // بيانات المعلمات لطالبات المجموعة (اطلاع فقط): الفترة، القائمتان، الملاحظات
  async function loadTeacher() {
    tps = []; pss = [];
    const sids = students.map(s => s.student_id).filter(Boolean);
    if (!G.course_id) return;
    try {
      const [opts, sets] = await Promise.all([getFieldOptions(), getSettingsFor(G.course_id)]);
      fopts = opts; fieldNames = [sets.teacher_field1_name || 'القائمة 1', sets.teacher_field2_name || 'القائمة 2'];
      tps = await run(sb.from('teacher_periods').select('id, name, time_text, teacher_id, sort_order, teachers(full_name)').eq('course_id', G.course_id).order('sort_order'));
      for (let i = 0; i < sids.length; i += 150) pss.push(...await run(sb.from('period_students').select('*').eq('course_id', G.course_id).in('student_id', sids.slice(i, i + 150))));
      // تقييم المعلمة لكل أسبوع (تحديث 013)
      tevs = new Map();
      for (let i = 0; i < sids.length; i += 150) {
        try { for (const w of await run(sb.from('teacher_week_evals').select('*').eq('course_id', G.course_id).in('student_id', sids.slice(i, i + 150)))) tevs.set(`${w.period_student_id}|${w.week_no}`, w); } catch { break; }
      }
    } catch (e) { console.warn('teacher data', e); tps = []; pss = []; }
  }
  function build() {
    for (const s of students) s.full_name = plainName(s.full_name); // الأسماء بدون إيموجي في المتابعة والتقارير
    syms.sort((a, b) => a.sort_order - b.sort_order);
    markMap = new Map(marks.map(m => [`${m.sup_student_id}|${m.week_no}|${m.day_no}|${m.kind}`, m]));
    actMap = new Map(); for (const a of acts) { const k = a.sup_student_id + '|' + a.activity_id; if (!actMap.has(k)) actMap.set(k, []); actMap.get(k).push(a); }
    stById = new Map(students.map(s => [s.id, s])); symById = new Map(syms.map(s => [s.id, s]));
    pendMap = new Map((G.import_layout?.pending || []).map(p => [`${p.s}|${p.w}|${p.d}|${p.k}`, p]));
    psBySt = new Map(); for (const r of pss) { if (!psBySt.has(r.student_id)) psBySt.set(r.student_id, []); psBySt.get(r.student_id).push(r); }
  }
  // roster = المتابعة والأعداد وكل التقارير بدون المنسحبات، وfullRoster لإعداد المجموعة (تحديث 040)
  const fullRoster = () => [...students].sort((a, b) => arCompare(a.full_name, b.full_name));
  const roster = () => fullRoster().filter(s => !out.has(s.student_id));
  // من انسحبت من لقاء محدد تبقى في ما قبله: المتابعة واليومي حسب اللقاء، والأسبوعي والغيابات حسب الأسبوع كاملًا (تحديث 048)
  const goneAt = (s, w, d) => { const p = outAt.get(s.student_id); return p ? p.w < w || (p.w === w && p.d <= d) : out.has(s.student_id); };
  const rosterAt = (w, d) => fullRoster().filter(s => !goneAt(s, w, d));
  const rosterWeek = w => rosterAt(w, spw());
  const pointText = p => `من الأسبوع ${ordName(p.w)}، اليوم ${ordName(p.d)}`;
  const psOf = sid => psBySt.get(stById.get(sid)?.student_id) || [];
  const periodLabel = r => { const p = tps.find(x => x.id === r.period_id); return `${p?.teachers?.full_name || 'معلمة'} / ${p?.name || ''}`; };
  const chip = oid => optionChip(fopts.find(o => o.id === oid));

  // ------------------------------------------------ منطق الرموز (منقول من ملف المتابعة)
  const spw = () => G.sessions_per_week || 1;
  // آخر لقاء في الدورة (آخر أسبوع، آخر يوم): تلاوة فقط بدون بطاقة
  const noCard = (w, d) => w === (G.total_weeks || 0) && d === spw();
  // إجازة رسمية: لا خانات لهذا اللقاء، فلا يدخل في التقارير ولا الغياب ولا التميز، وما سُجّل فيه قبلها محفوظ ومخفي (تحديث 054)
  const hol = (w, d) => isHoliday(G, w, d);
  const sessionKeys = (w = 0) => { const k = []; for (let d = 1; d <= spw(); d++) { if (hol(w, d)) continue; k.push({ kind: 'lqa', d }); if (!noCard(w, d)) k.push({ kind: 'btq', d }); } return k; };
  const val = (w, kind, d, sid) => { if (hol(w, d)) return null; const m = markMap.get(`${sid}|${w}|${d}|${kind}`); return m ? symById.get(m.symbol_id) || null : null; };
  const isAbs = s => s?.meaning === 'absence';
  const isInc = s => s?.meaning === 'incomplete';
  const followup = (w, d, sid) => isAbs(val(w, 'lqa', d, sid)); // غياب التلاوة = غياب تابع في البطاقة
  // «مزهرية» 🏺: بلغت غيابات بطاقتها قبل هذا اللقاء العدد المحدد في إعدادات الدورة. الغياب المعوَّض يبقى محسوبًا، والغياب التابع لا يُحسب (تحديث 043)
  const cardAbsBefore = (w, d, sid) => { let n = 0; for (let x = 1; x <= w; x++) for (let y = 1; y <= (x === w ? d - 1 : spw()); y++) if (!noCard(x, y) && !followup(x, y, sid) && isAbs(val(x, 'btq', y, sid))) n++; return n; };
  const isVase = (w, d, sid) => cardAbsBefore(w, d, sid) >= vaseN;
  const actVal = (w, sid, aid) => { let best = -1, v = false; for (const a of actMap.get(sid + '|' + aid) || []) if (a.week_no <= w && a.week_no > best) { best = a.week_no; v = a.is_on; } return v; };
  // أول لقاء تحضره الطالبة مع المعلمة (أول لقاء تلاوة غير مسجّل كغياب) لا يكون له رمز
  const firstMeeting = sid => { for (let w = 1; w <= (G.total_weeks || 1); w++) for (let d = 1; d <= spw(); d++) if (!hol(w, d) && !isAbs(val(w, 'lqa', d, sid))) return { w, d }; return null; };
  // الخانة المتروكة من تقرير قديم لها رمز ينتظر التعبئة، فلا تُعامل كأول لقاء بلا رمز
  const isFirst = (w, d, sid) => { if (pendMap.has(`${sid}|${w}|${d}|lqa`)) return false; const f = firstMeeting(sid); return !!f && f.w === w && f.d === d; };
  const allTop = (w, sid) => sessionKeys(w).length > 0 && sessionKeys(w).every(s => {
    if (s.kind === 'lqa' && isFirst(w, s.d, sid) && !val(w, 'lqa', s.d, sid)) return true; // أول لقاء بلا رمز لا يُسقط التميز
    const top = (s.kind === 'lqa' ? T() : B()).find(x => x.is_basic !== false); if (!top) return false; // أعلى رمز = أول رمز أساسي
    if (s.kind === 'btq' && followup(w, s.d, sid)) return false;
    return val(w, s.kind, s.d, sid)?.id === top.id;
  });
  // إنجاز التحدي في الأسبوع (في يوم التحدي المحدد)
  const chlDone = (w, sid) => { for (let d = 1; d <= 7; d++) if (markMap.has(`${sid}|${w}|${d}|chl`)) return true; return false; };
  // التميز: أعلى رمز في كل اللقاءات، وفي أسابيع التحدي يلزم معه إنجاز التحدي (من لا تنجزه يسقط عنها التميز حتى لو أنجزت المطلوب)
  const isExcellent = (w, sid) => allTop(w, sid) && (!chlOn(w) || hol(w, G.challenge_day) || chlDone(w, sid));
  // متميزة في عدة أسابيع: كل أسبوع فيه لقاءات (أسبوع الإجازة الكامل لا يُحسب عليها)
  const excellentAll = (weeks, sid) => { const l = weeks.filter(w => sessionKeys(w).length); return l.length > 0 && l.every(w => isExcellent(w, sid)); };

  async function setAct(sid, aid, w, on) {
    const data = { group_id: id, sup_student_id: sid, activity_id: aid, week_no: w, is_on: on };
    let row = await save({ table: 'sup_activity_marks', action: 'upsert', row: data, onConflict: 'sup_student_id,activity_id,week_no', key: `${sid}|${aid}|${w}` });
    if (row.queued) row = { ...data, id: 'tmp-' + sid + aid + w };
    const k = sid + '|' + aid; const arr = (actMap.get(k) || []).filter(a => a.week_no !== w); arr.push(row); actMap.set(k, arr);
    acts = acts.filter(a => !(a.sup_student_id === sid && a.activity_id === aid && a.week_no === w)); acts.push(row);
  }
  async function setMark(sid, w, d, kind, symId) {
    const k = `${sid}|${w}|${d}|${kind}`; const ex = markMap.get(k);
    if (ex && ex.symbol_id === symId) { // الضغط على نفس الرمز يلغيه
      await save({ table: 'sup_marks', action: 'delete', match: { sup_student_id: sid, week_no: w, day_no: d, kind }, key: k });
      markMap.delete(k); marks = marks.filter(m => m.id !== ex.id); return;
    }
    const data = { group_id: id, sup_student_id: sid, week_no: w, day_no: d, kind, symbol_id: symId, source: 'manual', compensated_at: null };
    let row = await save({ table: 'sup_marks', action: 'upsert', row: data, onConflict: 'sup_student_id,week_no,day_no,kind', key: k });
    if (row.queued) row = { ...data, id: 'tmp-' + k, created_at: new Date().toISOString() };
    markMap.set(k, row); marks = marks.filter(m => m.id !== row.id && !(m.sup_student_id === sid && m.week_no === w && m.day_no === d && m.kind === kind)); marks.push(row);
    // أي غياب يلغي الفعاليات المفعّلة لهذه الطالبة من هذا الأسبوع
    if (isAbs(symById.get(symId))) for (const a of A()) if (actVal(w, sid, a.id)) await setAct(sid, a.id, w, false);
  }
  async function toggleAct(sid, aid, w) {
    const on = !actVal(w, sid, aid);
    await setAct(sid, aid, w, on);
    if (on) for (const a of A()) if (a.id !== aid && actVal(w, sid, a.id)) await setAct(sid, a.id, w, false); // الفعاليات حصرية
  }

  // ------------------------------------------------ الهيكل
  function draw() {
    const W = G.total_weeks || 1;
    if (nav.week > W || nav.week < 1) nav.week = 1;
    if (nav.day > spw() || nav.day < 1) nav.day = 1;
    root.innerHTML = `<div class="page-head"><div><h1>${ro ? avatarHtml(G.icon || '🌸', G.name, 40) : `<button class="av-btn" id="g-icon" title="تغيير أيقونة المجموعة" style="background:none;border:0;padding:0;cursor:pointer">${avatarHtml(G.icon || '🌸', G.name, 40)}</button>`} ${esc(G.name)}</h1><div class="sub">${courseName ? esc(courseName) + ' · ' : ''}${roster().length} طالبة · ${W} أسابيع × ${spw()} لقاء${ro ? ' · عرض فقط' : ''}</div></div>
        <div class="actions"><button class="btn secondary" id="daily">📄 التقرير اليومي</button><button class="btn secondary" id="incomplete">⏸️ الناقص اليوم</button>
        <a class="btn ghost" href="${back}">${label}</a></div></div>
      <div class="sg-bar"><div class="sg-weeks"><span class="muted">الأسبوع</span>${Array.from({ length: W }, (_, i) => `<button class="sg-chip ${i + 1 === nav.week ? 'active' : ''}" data-week="${i + 1}">${i + 1}</button>`).join('')}</div>
        <div class="sg-days">${Array.from({ length: spw() }, (_, i) => `<button class="sg-day ${i + 1 === nav.day ? 'active' : ''}" data-day="${i + 1}">اليوم ${ordName(i + 1)}${hol(nav.week, i + 1) ? ' ' + HOLIDAY : ''}</button>`).join('')}</div>
        ${ro ? '' : `<button class="btn sm secondary" id="holiday">${HOLIDAY} إجازة رسمية</button>`}</div>
      <div class="tabs" id="sg-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === nav.tab ? 'active' : ''}">${l}</button>`).join('')}</div>
      <div id="sg-cards"></div><div id="sg-miss"></div><div id="sg-pane"></div>`;
    drawMissing(); drawPane();
  }
  /** تنبيه الناقص (تحديث 044): أسماء الأسبوع المفتوح، وأزرار للأسابيع الأخرى */
  function drawMissing() {
    drawCards();
    const box = root.querySelector('#sg-miss'), done = weeksDone(course, G.total_weeks || 1, marks.reduce((a, m) => Math.max(a, m.week_no), 0));
    const weeks = G.course_id && G.is_active !== false ? groupMissing(G, roster(), { done, skip, has: k => markMap.has(k), absent: k => isAbs(symById.get(markMap.get(k)?.symbol_id)) }) : [];
    root.querySelectorAll('.sg-weeks [data-week]').forEach(b => { const x = weeks.find(y => y.w === +b.dataset.week); b.textContent = b.dataset.week + (x ? '⏳' : ''); b.title = x ? weekText(x.w, x.items.length) : ''; });
    const now = weeks.find(x => x.w === nav.week), others = weeks.filter(x => x !== now), wasClosed = box.querySelector('details')?.open === false;
    box.innerHTML = weeks.length ? `<div class="alert warn">${now ? `<details ${now.items.length > 12 || wasClosed ? '' : 'open'}><summary style="cursor:pointer"><b>⏳ ${now.whole ? `الأسبوع ${now.w} فارغ بالكامل` : weekText(now.w, now.items.length)}</b> <small>اضغطي الاسم لتعبئته</small></summary>
      <div style="display:flex;flex-wrap:wrap;gap:.35rem;margin:.5rem 0">${now.items.map(x => `<button class="btn sm secondary" data-go="${x.s.id}" data-gd="${x.cells[0].d}">${esc(x.s.full_name)} <small>${x.all ? 'الأسبوع كامل' : x.cells.map(c => esc(cellText(c))).join('، ')}</small></button>`).join('')}</div></details>` : ''}
      ${others.length ? `<div>${now ? 'ناقص أيضًا: ' : '⏳ بيانات ناقصة: '}${others.map(x => `<button class="btn sm ghost" data-week="${x.w}">الأسبوع ${x.w} (${x.items.length})</button>`).join(' ')}</div>` : ''}</div>` : '';
  }
  /** تذكير التعويض (تحديث 055): كل من عليها بطاقة لم تُعوَّض في أي أسبوع. يبقى حتى التعويض أو الانسحاب، ويكون مطويًا في الدورة المنتهية */
  function drawCards() {
    const box = root.querySelector('#sg-cards'), was = box.querySelector('details')?.open;
    const list = G.is_active === false ? [] : groupCards(G, roster(), k => { const m = markMap.get(k), y = m && symById.get(m.symbol_id); return y && { meaning: y.meaning, comp: m.compensated_at }; });
    box.innerHTML = list.length ? `<div class="alert warn"><details ${was ?? (course?.status !== 'finished' && list.length <= 12) ? 'open' : ''}><summary style="cursor:pointer"><b>${cardsTitle(list.length)}</b> <small>اضغطي الاسم، ثم «🔁 تعويض» بعد أن تنجزها</small></summary>
      <div style="display:flex;flex-wrap:wrap;gap:.35rem;margin:.5rem 0">${list.map(x => `<button class="btn sm secondary" data-go="${x.s.id}" data-gw="${x.cards[0].w}" data-gd="${x.cards[0].d}">${esc(x.s.full_name)} <small>${x.cards.map(c => cardText(c)).join('، ')}</small></button>`).join('')}</div></details></div>` : '';
  }
  const showRow = sid => { openSid = sid; drawList(); const r = root.querySelector(`.sg-row[data-sid="${sid}"]`); if (r) { r.scrollIntoView({ block: 'center' }); r.style.outline = '2px solid var(--rose-600)'; } };
  const pane = () => root.querySelector('#sg-pane');
  function drawPane() {
    ({ track: drawTrack, weekly: drawWeekly, absence: drawAbsence, final: drawFinal, setup: drawSetup })[nav.tab]?.();
  }

  // ------------------------------------------------ المتابعة
  /** انتهت من هذا اللقاء فتنزل أسفل القائمة: أنجزت البطاقة أو عوّضتها، أو غابت عن التلاوة. من بطاقتها غياب أو ناقصة تبقى في الأعلى حتى تعوّض (تحديث 059) */
  function settled(sid) {
    const w = nav.week, d = nav.day; if (hol(w, d)) return false;
    if (followup(w, d, sid)) return true;
    if (noCard(w, d)) return !!val(w, 'lqa', d, sid); // آخر لقاء تلاوة فقط
    return !!val(w, 'btq', d, sid) && (!cardMissed(markMap.get(`${sid}|${w}|${d}|btq`)) || !!markMap.get(`${sid}|${w}|${d}|btq`).compensated_at);
  }
  function listHtml() {
    const top = listIds.filter(x => !settled(x)), end = listIds.filter(settled);
    return top.map((x, i) => rowHtml(x, i + 1)).join('') + (end.length ? `<div class="sg-end">✔️ انتهين من هذا اللقاء (${end.length})</div>` : '') + end.map((x, i) => rowHtml(x, top.length + i + 1)).join('');
  }
  function drawList() { const l = root.querySelector('#sg-pane .sg-list'); if (l) l.innerHTML = listHtml(); }
  /** بعد التسجيل: من انتهت تُقفل وتنزل، إلا إذا بقي زر التحدي فتبقى مفتوحة في مكانها حتى يُضغط أو تُقفل */
  function afterMark(sid, was) {
    if (sid !== openSid) return drawList(); // فُتح اسم آخر أثناء الحفظ
    const now = settled(sid), w = nav.week, d = nav.day;
    if (now && !followup(w, d, sid) && chlOn(w) && d === G.challenge_day && !chlDone(w, sid)) { const row = root.querySelector(`.sg-row[data-sid="${sid}"]`); if (row) row.outerHTML = rowHtml(sid, row.querySelector('.sg-idx').textContent); return; }
    if (now && (!was || chlOn(w) && d === G.challenge_day)) openSid = null;
    drawList();
    if (was && !now) root.querySelector(`.sg-row[data-sid="${sid}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function rowHtml(sid, idx) {
    const s = stById.get(sid), w = nav.week, d = nav.day, isOpen = sid === openSid;
    const head = `<button class="sg-head" data-open="${sid}" aria-expanded="${isOpen}"><span class="sg-name"><span class="sg-idx">${idx}</span>${esc(s.full_name)}${levelOf.get(s.student_id) ? ` <span class="badge grey sg-level">${esc(levelOf.get(s.student_id))}</span>` : ''}</span><span class="sg-caret" aria-hidden="true"></span></button>`;
    if (!isOpen) return `<div class="sg-row shut" data-sid="${sid}">${head}</div>`;
    const cur = { lqa: val(w, 'lqa', d, sid), btq: val(w, 'btq', d, sid) };
    const curM = { lqa: markMap.get(`${sid}|${w}|${d}|lqa`) };
    const btns = (list, kind) => list.map(x => `<button class="sg-btn ${cur[kind]?.id === x.id ? 'sel' : ''} ${x.is_basic === false ? 'nb' : ''}" data-sym="${x.id}" data-kind="${kind}" ${ro ? 'disabled' : ''}>${esc(x.emoji)} ${esc(x.label)}${kind === 'lqa' && cur.lqa?.id === x.id && curM.lqa?.source === 'teacher' ? ' 👩‍🏫' : ''}</button>`).join('');
    const ps = psOf(sid), dup = ps.length > 1;
    const first = isFirst(w, d, sid), off = hol(w, d) ? `<span class="sg-btn ghost">${HOLIDAY} إجازة رسمية</span>` : '';
    // في أول لقاء: تظهر رموز الغياب فقط (ولو سُجّل رمز آخر يظهر أيضًا)
    const lqaList = first ? T().filter(x => isAbs(x) || cur.lqa?.id === x.id) : T();
    const pendNote = k => { const p = pendMap.get(`${sid}|${w}|${d}|${k}`); return p && !markMap.has(`${sid}|${w}|${d}|${k}`) ? `<span class="badge warn">⏳ لم تُعبّأ — رمزها في التقرير ${esc(p.t)}</span>` : ''; };
    const m = d <= 2 ? 'm' + d : null;
    const tInfo = ps.map(r0 => { const r = tevs.get(`${r0.id}|${w}`) || {}; const o1 = m ? r[m + '_opt1_id'] : null, unl = o1 && !syms.some(y => y.kind === 'tilawa' && y.linked_option_id === o1);
      const bits = m ? [o1 ? chip(o1) + (unl ? ' <span class="badge warn" title="اربطي رمز التلاوة بهذا الخيار من «الإعدادات ← رموز المشرفات»">⚠️ غير مربوط برمز</span>' : '') : '', r[m + '_opt2_id'] ? chip(r[m + '_opt2_id']) : '', r[m + '_note'] ? `<span class="muted">«${esc(r[m + '_note'])}»</span>` : '', r[m + '_copy'] ? '<span class="badge warn" title="سجّلت المعلمة أن على الطالبة نسخًا">✍️ نسخ</span>' : ''].filter(Boolean) : [];
      return `<span class="sg-tinfo">👩‍🏫 ${esc(periodLabel(r0))}${bits.length ? ' — ' + bits.join(' ') : ''}</span>`; }).join('');
    return `<div class="sg-row" data-sid="${sid}">${head}
      <div class="sg-row-top"><span class="sg-flags">${s.seat_flag ? ' 🪑' : ''}${outAt.has(s.student_id) ? ` <span class="badge err">انسحبت ${pointText(outAt.get(s.student_id))}</span>` : ''}${isVase(w, d, sid) ? ' <span class="badge warn sg-vase" title="غيابات البطاقة السابقة: ${cardAbsBefore(w, d, sid)} (الحد في هذه الدورة ${vaseN}). إذا لم تنجز بطاقة هذا اللقاء لا تدخل في التقرير اليومي">🏺 مزهرية</span>' : ''}${prevReachedHtml(prevR.get(s.student_id))}${dup ? ` <span class="badge warn" title="${esc(ps.map(periodLabel).join(' + '))}">⚠ في أكثر من فترة</span>` : ''}${s.student_id ? '' : ' <span class="badge grey">غير مربوطة بسجل الدورة</span>'}${(bl => bl ? ` <span class="badge err" title="تُفتح بعد الضغط على «تعويض» في ذلك اللقاء">🚫 موقوفة عن التصحيح — بطاقة الأسبوع ${bl.week_no} اللقاء ${bl.day_no}</span>` : '')(blockOf(sid))}</span>
        <span class="sg-acts">${A().map(a => `<button class="sg-btn act ${actVal(w, sid, a.id) ? 'sel' : ''}" data-act="${a.id}" title="${esc(a.label)}" ${ro ? 'disabled' : ''}>${esc(a.emoji)}</button>`).join('')}${ro || !s.student_id || !G.course_id || out.has(s.student_id) ? '' : `<button class="sg-btn" data-leave="1" title="تنحسب منسحبة من الأسبوع ${w}، اليوم ${d}، وما قبله يبقى">🚪 منسحبة</button>`}</span></div>
      ${tInfo ? `<div class="sg-tline">${tInfo}</div>` : ''}
      <div class="sg-opts"><span class="sg-k">تلاوة</span>${off || `${first ? '<span class="sg-btn ghost">🆕 أول لقاء مع المعلمة — بدون رمز</span>' : ''}${btns(lqaList, 'lqa')}${pendNote('lqa')}`}</div>
      <div class="sg-opts"><span class="sg-k">بطاقة</span>${off || (noCard(w, d) ? '<span class="sg-btn ghost">🏁 آخر لقاء في الدورة — تلاوة فقط، بدون بطاقة</span>' + chlBtn(sid, w, d) : followup(w, d, sid) ? '<span class="sg-btn ghost">▫️ غياب تابع</span>' : btns(B(), 'btq') + pendNote('btq') + chlBtn(sid, w, d) + compBtn(sid, w, d))}</div></div>`;
  }
  // بطاقة غير منجزة (غياب أو ناقص) تُوقف الطالبة عن التصحيح عند المعلمة حتى تُعوَّض
  const cardMissed = m => { const y = m && symById.get(m.symbol_id); return !!y && m.kind === 'btq' && (y.meaning === 'absence' || y.meaning === 'incomplete'); };
  const blockOf = sid => marks.filter(m => m.sup_student_id === sid && cardMissed(m) && !m.compensated_at && !hol(m.week_no, m.day_no)).sort((a, b) => a.week_no - b.week_no || a.day_no - b.day_no)[0] || null;
  function compBtn(sid, w, d) {
    const m = markMap.get(`${sid}|${w}|${d}|btq`); if (!cardMissed(m)) return '';
    return m.compensated_at ? `<button class="sg-btn sel sg-comp" data-comp="1" ${ro ? 'disabled' : ''} title="إلغاء التعويض">✅ عوّضت البطاقة</button>`
      : `<button class="sg-btn sg-comp" data-comp="1" ${ro ? 'disabled' : ''} title="بعد أن تنجز الطالبة البطاقة">🔁 تعويض</button>`;
  }
  // زر «أنجزت التحدي» ضمن رموز إنجاز البطاقة في يوم التحدي من أسابيع التحدي
  function chlBtn(sid, w, d) {
    if (!chlOn(w) || d !== G.challenge_day) return '';
    const c = C(), done = markMap.has(`${sid}|${w}|${d}|chl`);
    return `<button class="sg-btn sg-chlbtn ${done ? 'sel' : ''}" data-sym="${c.id}" data-kind="chl" ${ro ? 'disabled' : ''}>${esc(c.emoji)} ${esc(c.label)}</button>${done ? '' : '<small class="muted">بدون التحدي يسقط التميز</small>'}`;
  }
  /** المنسحبات مع كل ما سُجّل لهن، للاطلاع فقط */
  function withdrawnBox() {
    const sy = x => `${esc(x.emoji)} ${esc(x.label)}`;
    return withdrawnHtml('sgroup:' + id, fullRoster().filter(s => goneAt(s, nav.week, nav.day)).map(s => {
      const p = outAt.get(s.student_id), lines = [];
      for (let w = 1; w <= (G.total_weeks || 1); w++) for (let d = 1; d <= spw(); d++) {
        const l = val(w, 'lqa', d, s.id), b = val(w, 'btq', d, s.id), c = val(w, 'chl', d, s.id);
        const bits = [l && `تلاوة: ${sy(l)}`, b && `بطاقة: ${sy(b)}`, c && sy(c)].filter(Boolean);
        if (bits.length) lines.push(`<div class="cb-line"><span class="cb-when">الأسبوع ${w} · اليوم ${ordName(d)}</span> ${bits.join(' · ')}</div>`);
      }
      return { name: esc(s.full_name), since: out.get(s.student_id), from: p && pointText(p), sub: psOf(s.id).map(periodLabel).join(' + '), body: lines.join(''),
        action: ro ? '' : `<button class="btn sm ghost" data-back="${s.id}">↩️ إرجاعها للمتابعة</button>` };
    }));
  }
  function drawTrack() { drawRows(); pane().insertAdjacentHTML('beforeend', withdrawnBox()); }
  function drawRows() {
    const P = pane();
    if (!T().length || !B().length) { P.innerHTML = emptyState('لا توجد رموز تقييم بعد — تضيفها الإدارة من «الإعدادات» ← رموز المشرفات', 'star'); return; }
    let head = `<div class="sg-toggle"><button data-view="periods" class="${nav.view === 'periods' ? 'active' : ''}">حسب المعلمة والفترة</button><button data-view="card" class="${nav.view === 'card' ? 'active' : ''}">عرض بطاقة (كل الطالبات)</button>${ro ? '' : '<button id="sg-pull" class="sg-pull" title="ينقل تقييم التلاوة بينك وبين المعلمات في الاتجاهين (لا يغيّر ما كُتب باليد)">🔄 مزامنة مع المعلمات</button>'}</div>`;
    let ids = [];
    if (nav.view === 'periods') {
      // الفترات الفعلية من قسم المعلمات في الدورة
      const R = rosterAt(nav.week, nav.day), byPeriod = new Map(), none = [];
      for (const st of R) { const ps = psOf(st.id); if (!ps.length) none.push(st.id); for (const r of ps) { if (!byPeriod.has(r.period_id)) byPeriod.set(r.period_id, []); byPeriod.get(r.period_id).push(st.id); } }
      const usedP = tps.filter(p => byPeriod.has(p.id));
      const tList = [...new Map(usedP.map(p => [p.teacher_id, p.teachers?.full_name || 'معلمة'])).entries()];
      if (none.length) tList.push(['none', 'بدون معلمة']);
      if (!tList.length) { P.innerHTML = head + emptyState('لا توجد طالبات بعد — اختاريهن من تبويب ⚙️ الإعداد', 'users'); return; }
      if (!tList.some(([k]) => k === nav.tid)) nav.tid = tList[0][0];
      const tp = nav.tid === 'none' ? [] : usedP.filter(p => p.teacher_id === nav.tid);
      if (nav.tid !== 'none' && !tp.some(p => p.id === nav.pid)) nav.pid = tp[0]?.id || null;
      head += `<div class="sg-ttabs">${tList.map(([k, n]) => `<button data-tid="${k}" class="${k === nav.tid ? 'active' : ''}">${esc(n)}</button>`).join('')}</div>
        ${tp.length ? `<div class="sg-ptabs">${tp.map(p => `<button data-pid="${p.id}" class="${p.id === nav.pid ? 'active' : ''}">${esc(p.name)} <small>(${byPeriod.get(p.id).length})</small></button>`).join('')}</div>` : ''}`;
      ids = (nav.tid === 'none' ? none : (byPeriod.get(nav.pid) || [])).slice().sort((a, b) => arCompare(stById.get(a).full_name, stById.get(b).full_name));
      if (!ids.length) { P.innerHTML = head + emptyState('لا توجد طالبات هنا', 'users'); return; }
    } else {
      ids = rosterAt(nav.week, nav.day).map(s => s.id);
      if (!ids.length) { P.innerHTML = head + emptyState('لا توجد طالبات بعد — اختاريهن من تبويب ⚙️ الإعداد', 'users'); return; }
    }
    listIds = ids;
    P.innerHTML = head + (hol(nav.week, nav.day) ? `<div class="alert" id="sg-off">${HOLIDAY} هذا اللقاء وبطاقته إجازة رسمية لكل الطالبات. لا يدخل في التقارير ولا الغياب ولا التميز.</div>` : '') + `<div class="sg-list">${listHtml()}</div>`;
  }

  // ------------------------------------------------ التقرير الأسبوعي
  function drawWeekly() {
    // الأسبوع المختار، أو عدة أسابيع في تقرير واحد (دمج التقارير، تحديث 054)
    const W = merge || [nav.week], w = W[W.length - 1], wName = W.map(ordName).join(' والأسبوع '), R = rosterWeek(w), S = rs();
    const offs = W.flatMap(x => Array.from({ length: spw() }, (_, i) => i + 1).filter(d => hol(x, d)).map(d => `${W.length > 1 ? `الأسبوع ${ordName(x)}، ` : ''}اليوم ${ordName(d)}`));
    const top = (G.total_weeks || 1) < 2 ? '' : `<div class="sg-weeks" id="sg-merge" style="margin-bottom:.7rem">${merge ? `<b>🔗 الأسابيع المدموجة:</b>${Array.from({ length: G.total_weeks }, (_, i) => `<button class="sg-chip ${merge.includes(i + 1) ? 'active' : ''}" data-mw="${i + 1}" aria-pressed="${merge.includes(i + 1)}">${i + 1}</button>`).join('')}<button class="btn sm ghost" data-merge="off">إلغاء الدمج</button>${merge.length < 2 ? '<span class="muted">اختاري أسبوعًا آخر</span>' : ''}` : '<button class="btn sm secondary" data-merge="on">🔗 دمج تقرير أسبوعين</button>'}</div>`
      , offNote = offs.length ? `<div class="alert">${HOLIDAY} إجازة رسمية: ${offs.join(' · ')}. لا تظهر في التقرير ولا تؤثر على التميز.</div>` : '';
    if (!W.some(x => sessionKeys(x).length)) { pane().innerHTML = top + offNote + emptyState('كل لقاءات هذا الأسبوع إجازة رسمية، فليس له تقرير', 'calendar'); return; }
    const num = n => S.ar_digits ? toAr(n) : String(n);
    const base = { 'الأسبوع': wName, 'رقم الأسبوع': W.map(num).join(' و'), 'اسم التميز': G.excellence_label, 'رمز التميز': G.excellence_emoji, 'المجموعة': G.name, 'الدورة': courseName };
    const exc = [];
    const rowsT = R.map((s, i) => {
      const slots = [];
      for (const w of W) {
      for (const k of sessionKeys(w)) {
        if (k.kind === 'lqa' && isFirst(w, k.d, s.id) && !val(w, 'lqa', k.d, s.id)) { if (S.first_meeting) slots.push(S.first_meeting); continue; } // أول لقاء بلا رمز
        if (k.kind === 'btq' && followup(w, k.d, s.id)) { slots.push(S.followup); continue; }
        const v = val(w, k.kind, k.d, s.id); slots.push(v && v.is_basic !== false ? v.emoji : S.empty_slot);
      }
      if (chlOn(w) && C().is_basic !== false && chlDone(w, s.id)) slots.push(C().emoji);
      }
      if (excellentAll(W, s.id)) { slots.push(G.excellence_emoji); exc.push(s.full_name); }
      return fill(S.row, { ...base, 'الرقم': num(i + 1), 'الاسم': s.full_name, 'الرموز': slots.join(' ') });
    });
    const general = [fill(S.title, base), '', ...rowsT].join('\n') + '\n';
    const excT = fill(S.exc_title, base) + '\n\n' + (exc.length ? exc.map((n, i) => `${num(i + 1)}. ${n}`).join('\n') : S.exc_empty) + '\n';
    const symT = fill(S.legend_title, base) + '\n\n' + [...T(), ...B()].filter(s => s.is_basic !== false).map(s => `${s.emoji} : ${s.label}`).join('\n') + `\n${S.followup} : ${S.followup_label}`
      + (S.first_meeting ? `\n${S.first_meeting} : أول لقاء مع المعلمة` : '') + (W.some(x => chlOn(x)) && C().is_basic !== false ? `\n${C().emoji} : ${C().label}` : '') + `\n${G.excellence_emoji} : ${G.excellence_label}`;
    const namesOf = a => R.filter(s => W.some(x => actVal(x, s.id, a.id))).map(s => s.full_name);
    const list = (names, empty) => names.length ? names.map((n, i) => `${num(i + 1)}. ${n}`).join('\n') : empty;
    // التقارير الإضافية (من صفحة إعدادات التقرير): كل تقرير مربوط برمز فعالية
    const extra = (S.extra || []).filter(x => x && x.activity);
    const linked = new Set();
    const extraBoxes = extra.map(x => {
      const a = A().find(s => sameActivity(s, x.activity));
      if (!a) return outBox(x.title ? stripStars(x.title) : x.activity, `(لا توجد في هذه المجموعة فعالية باسم «${x.activity}»)`, 60);
      linked.add(a.id);
      const t = fill(x.title || '', { ...base, 'الفعالية': a.label, 'رمز الفعالية': a.emoji });
      return outBox('📌 ' + (stripStars(t).split('\n')[0] || a.label), (t ? t + '\n\n' : '') + list(namesOf(a), x.empty || S.act_empty), 110);
    }).join('');
    // قوائم الفعاليات الأخرى: الأسماء فقط بدون عنوان
    const actBoxes = A().filter(a => a.is_basic !== false && !linked.has(a.id)).map(a => outBox(`${a.emoji} ${a.label}`, list(namesOf(a), S.act_empty), 90)).join('');
    pane().innerHTML = top + offNote + `<div class="muted" style="margin-bottom:.6rem">تقرير الأسبوع ${wName} — ${W.length > 1 ? 'رموز الأسابيع بالترتيب في سطر واحد، ورمز التميز لمن تميزت فيها كلها.' : 'يتحدّث تلقائيًا حسب الأسبوع المختار.'} العناوين والإيموجي والتقارير الإضافية تُعدَّل من «الإعدادات ← دورات جديدة» (للمديرة والمشرفة العامة) وتُطبَّق على كل مجموعات الدورة. (القائمة 2 وملاحظات المعلمة لا تدخل في التقرير.)</div>
      ${outBox(W.length > 1 ? '📋 التقرير المدمج' : '📋 التقرير الأسبوعي', general, 200)}${outBox('المتميزات', excT, 110)}${outBox('رموز الدورة', symT, 150)}${extraBoxes}${actBoxes}`;
  }

  // ------------------------------------------------ الغيابات
  const plural = (c, t) => c <= 0 ? null : c === 1 ? `غياب ${t}` : c === 2 ? `غيابين ${t}` : `${c} غيابات ${t}`;
  // يُكتب بجانب كل غياب رمزه (مثل ⚪ بعذر، 🟣 بدون عذر) — تحديث 020
  function weekAbsence(w, sid) {
    let tc = 0, bc = 0, fc = 0, te = '', be = '', all = ''; const keys = sessionKeys(w);
    keys.forEach(k => {
      if (k.kind === 'lqa') { const v = val(w, 'lqa', k.d, sid); if (isAbs(v)) { tc++; te += v.emoji || ''; all += v.emoji || ''; } }
      else if (followup(w, k.d, sid)) fc++; else { const v = val(w, 'btq', k.d, sid); if (isAbs(v)) { bc++; be += v.emoji || ''; all += v.emoji || ''; } }
    });
    if (!tc && !bc) return null;
    if (tc + bc + fc === keys.length) return `غياب كامل الأسبوع ${all}`.trim();
    return [plural(tc, 'تلاوة') && `${plural(tc, 'تلاوة')} ${te}`.trim(), plural(bc, 'بطاقة') && `${plural(bc, 'بطاقة')} ${be}`.trim()].filter(Boolean).join(' / ');
  }
  // دليل رموز الغياب المستخدمة في التقرير (مثل: ⚪ غياب بعذر · 🟣 بدون عذر)
  const absLegend = txt => { const seen = new Map(); syms.filter(x => isAbs(x) && x.emoji && txt.includes(x.emoji)).forEach(x => { if (!seen.has(x.emoji)) seen.set(x.emoji, x.label); }); return seen.size ? [...seen].map(([e, l]) => `${e} ${l}`).join(' · ') + '\n' : ''; };
  // عدد غيابات الطالبة في أسبوع (التلاوة + البطاقة، بدون «غياب تابع»)
  const weekAbsCount = (w, sid) => sessionKeys(w).reduce((t, k) => t + (k.kind === 'lqa' ? (isAbs(val(w, 'lqa', k.d, sid)) ? 1 : 0) : (!followup(w, k.d, sid) && isAbs(val(w, 'btq', k.d, sid)) ? 1 : 0)), 0);
  function drawAbsence() {
    const W = nav.week, last = W === G.total_weeks;
    let body = '';
    rosterWeek(W).forEach(s => {
      const en = []; for (let w = 1; w <= W; w++) { const d = weekAbsence(w, s.id); if (d) en.push({ w, d }); }
      if (!en.length || (!last && !en.some(e => e.w === W))) return;
      // غياب واحد فقط من بداية الدورة لا يُكتب في التقرير — من غيابين فأكثر
      let total = 0; for (let w = 1; w <= W; w++) total += weekAbsCount(w, s.id);
      if (total < 2) return;
      body += `• ${s.full_name}${s.seat_flag ? ' 🪑' : ''}\n` + en.map(e => `> ${toAr(e.w)}: ${e.d}`).join('\n') + '\n\n';
    });
    pane().innerHTML = outBox('تقرير متكررات الغياب', `*تقرير متكررات الغياب الأسبوع ${ordName(W)} ⛔️*\n\n${body ? body + absLegend(body) : 'لا توجد غيابات متكررة حتى هذا الأسبوع ✅\n'}`, 240)
      + '<div class="muted">تظهر الطالبة إذا كان عندها غياب في الأسبوع المختار، وكان مجموع غياباتها من بداية الدورة غيابين أو أكثر (غياب واحد لا يُكتب)، مع كل غياباتها السابقة. في آخر أسبوع تظهر كل من غابت. علامة 🪑 تُفعَّل من الإعداد ← الطالبات.</div>';
  }

  // ------------------------------------------------ نهاية الدورة
  function drawFinal() {
    const TW = G.total_weeks || nav.week, R = roster();
    const all = Array.from({ length: TW }, (_, i) => i + 1), full = R.filter(s => excellentAll(all, s.id));
    const tot = R.map(s => { let t = 0; for (let w = 1; w <= TW; w++) sessionKeys(w).forEach(k => { if (k.kind === 'lqa') { if (isAbs(val(w, 'lqa', k.d, s.id))) t++; } else if (!followup(w, k.d, s.id) && isAbs(val(w, 'btq', k.d, s.id))) t++; }); return { s, t }; })
      .filter(x => x.t >= 2).sort((a, b) => b.t - a.t);
    pane().innerHTML = (nav.week < TW ? `<div class="alert warn">الدورة لم تنتهِ بعد (الأسبوع المختار ${nav.week} من ${TW}). التقرير يحسب كل أسابيع الدورة.</div>` : '')
      + outBox('متميزات الدورة كاملةً', `*متميزات الدورة كاملةً*\n\n` + (full.length ? full.map((s, i) => `${i + 1}. ${s.full_name}`).join('\n') + '\n' : 'لا توجد طالبات متميزات بكل أسابيع الدورة بعد\n'), 140)
      + outBox('متكررات الغياب (إجمالي الدورة)', `*متكررات الغياب (إجمالي الدورة)*\n\n` + (tot.length ? tot.map((x, i) => `${i + 1}. ${x.s.full_name}${x.s.seat_flag ? ' 🪑' : ''} — ${x.t} غيابات`).join('\n') + '\n' : 'لا توجد طالبات بغيابين أو أكثر 🌸\n'), 160);
  }

  // ------------------------------------------------ التقرير اليومي والناقص
  // الأساس = من حضرن تلاوة هذا اليوم (الغائبة عن التلاوة لا تدخل في أي رقم)، إلا المزهرية التي لم تنجز بطاقتها فتخرج من التقرير كله (تحديث 043)
  // الشعلة = حضرت وأنجزت بطاقتها، والنسبة = الشعلات ÷ الحاضرات. البطاقة غير المسجّلة لا تُحسب شعلة، ويظهر تنبيه باسم صاحبتها
  function dailyStats() {
    const w = nav.week, d = nav.day, last = noCard(w, d), blank = [], vases = []; let total = 0, absent = 0, inc = 0;
    rosterAt(w, d).forEach(s => {
      if (followup(w, d, s.id)) return;
      const v = last ? null : val(w, 'btq', d, s.id);
      if (!last && (!v || isAbs(v) || isInc(v)) && isVase(w, d, s.id)) { vases.push(s.full_name); return; }
      total++;
      if (last) return; // آخر لقاء: تلاوة فقط بدون بطاقة
      if (!v) blank.push(s.full_name); else if (isAbs(v)) absent++; else if (isInc(v)) inc++;
    });
    const done = total - absent - inc - blank.length;
    return { total, done, absent, inc, blank, vases, last, pct: total ? Math.round(done / total * 1000) / 10 : 0 };
  }
  // القوالب المحفوظة قبل 043 كتبت {الكلي} في سطر الشعلات، والمقصود فيه عدد الشعلات
  const flameTpl = t => { t = String(t ?? ''); return t.includes('{الشعلات}') ? t : t.split('\n').map(l => /شعلات/.test(l.replace(/[\u0640\u064B-\u0652]/g, '')) ? l.replaceAll('{الكلي}', '{الشعلات}') : l).join('\n'); };
  const offToday = () => hol(nav.week, nav.day) && !toast(`${HOLIDAY} هذا اليوم إجازة رسمية، فليس له تقرير يومي ولا ناقص`, 'info');
  function openDaily() {
    if (offToday()) return;
    const m = modal({ title: `📄 التقرير اليومي — الأسبوع ${ordName(nav.week)}، اليوم ${ordName(nav.day)}`, wide: true,
      body: `<div class="field"><label>قالب التقرير</label><div class="muted" style="font-size:.85rem;margin-bottom:.3rem">اكتبي القالب بحريتك، واستخدمي هذه الرموز مكان الأرقام:<br>{الشعلات} حضرن التلاوة وأنجزن البطاقة — {الغائبات} حضرن التلاوة وغبن عن البطاقة — {الناقص} إنجاز غير مكتمل — {الكلي} كل من حضرن التلاوة — {النسبة} الشعلات ÷ الكلي</div>
        <textarea id="tpl" style="min-height:170px" ${ro ? 'disabled' : ''}>${esc(flameTpl(G.daily_template))}</textarea></div>
        <button class="btn" id="gen">✨ توليد التقرير</button><div id="res" style="margin-top:1rem"></div>`, foot: null });
    const tpl = m.el.querySelector('#tpl');
    const save = debounce(async () => { try { await run(sb.from('sup_groups').update({ daily_template: tpl.value }).eq('id', id)); G.daily_template = tpl.value; } catch (e) { toastError(e); } }, 600);
    tpl.addEventListener('input', save);
    m.el.querySelector('#gen').addEventListener('click', () => {
      const s = dailyStats();
      const txt = flameTpl(tpl.value).replace(/\{الشعلات\}/g, s.done).replace(/\{الكلي\}/g, s.total).replace(/\{الغائبات\}/g, s.absent).replace(/\{الناقص\}/g, s.inc).replace(/\{النسبة\}/g, s.pct);
      m.el.querySelector('#res').innerHTML = (s.blank.length ? `<div class="alert warn" id="daily-blank">بطاقات لم تُسجّل بعد (${s.blank.length})، ولم تُحسب من الشعلات: ${s.blank.map(esc).join('، ')}</div>` : '')
        + (s.vases.length ? `<div class="alert" id="daily-vases">🏺 لم ينجزن البطاقة ولا يدخلن في التقرير (${s.vases.length}): ${s.vases.map(esc).join('، ')}</div>` : '')
        + (s.last ? '<div class="alert">آخر لقاء في الدورة بدون بطاقة، فكل من حضرت التلاوة محسوبة.</div>' : '') + outBox('التقرير جاهز', txt, 170);
    });
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b) copyText(b.closest('.sg-out').querySelector('textarea').value); });
  }
  function openIncomplete() {
    if (offToday()) return;
    const w = nav.week, d = nav.day, lines = [];
    rosterAt(w, d).forEach(s => {
      const te = !val(w, 'lqa', d, s.id) && !isFirst(w, d, s.id), be = !noCard(w, d) && !followup(w, d, s.id) && !val(w, 'btq', d, s.id);
      let r = te && be ? 'ما سُجّل شيء (تلاوة وبطاقة فارغة)' : te ? 'التلاوة فارغة' : be ? 'البطاقة فارغة' : isInc(val(w, 'btq', d, s.id)) ? 'إنجاز ناقص' : null;
      const vase = isVase(w, d, s.id);
      if (!r && vase && !noCard(w, d) && !followup(w, d, s.id) && isAbs(val(w, 'btq', d, s.id))) r = 'لم تنجز البطاقة'; // تظهر هنا لأنها لا تظهر في التقرير اليومي
      if (r) lines.push(`${s.full_name}${vase ? ' 🏺' : ''} — ${r}`);
    });
    const m = modal({ title: '⏸️ الناقص اليوم', wide: true, body: outBox('الناقص', `*الناقص اليوم*\n> الأسبوع ${ordName(w)} — اليوم ${ordName(d)}\n\n` + (lines.length ? lines.join('\n') : 'لا يوجد أي ناقص اليوم ✅'), 240), foot: null });
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b) copyText(b.closest('.sg-out').querySelector('textarea').value); });
  }

  // ------------------------------------------------ الإجازة الرسمية (تحديث 054)
  function openHolidays() {
    const TW = G.total_weeks || 1, days = Array.from({ length: spw() }, (_, i) => i + 1);
    const m = modal({ title: `${HOLIDAY} إجازة رسمية`, body: `<p>حددي اللقاء الذي كان إجازة. تتعبأ خانة التلاوة وبطاقتها «${HOLIDAY} إجازة رسمية» لكل طالبات المجموعة، ولا تظهر في التقرير ولا تؤثر على التميز أو الغياب.</p>
      <div class="table-wrap"><table><thead><tr><th>الأسبوع</th>${days.map(d => `<th>اللقاء ${ordName(d)} وبطاقته</th>`).join('')}</tr></thead><tbody>
      ${Array.from({ length: TW }, (_, i) => i + 1).map(w => `<tr><td>${ordName(w)}</td>${days.map(d => `<td><label class="check"><input type="checkbox" data-hol="${w}|${d}" ${hol(w, d) ? 'checked' : ''}> إجازة</label></td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
      foot: `<button class="btn" id="hol-go">${icon('check')} حفظ</button><button class="btn ghost" data-close>إلغاء</button>` });
    m.el.querySelector('#hol-go').addEventListener('click', async ev => {
      const next = [...m.el.querySelectorAll('[data-hol]:checked')].map(x => { const [w, d] = x.dataset.hol.split('|').map(Number); return { w, d }; });
      const used = marks.filter(x => next.some(h => h.w === x.week_no && h.d === x.day_no) && !hol(x.week_no, x.day_no)).length;
      if (used && !(await confirmDialog(`في لقاءات الإجازة ${used} رمز مسجّل. لن تُحسب ولن تظهر ما دامت إجازة، وترجع كما هي إذا ألغيتِ الإجازة. متابعة؟`, { confirmText: 'نعم، إجازة' }))) return;
      ev.target.disabled = true;
      try {
        const row = (await run(sb.from('sup_groups').update({ holidays: next }).eq('id', id).select()))[0]; if (!row) throw new Error('ليست لديك صلاحية على هذه المجموعة');
        G.holidays = row.holidays; resetMissing(); m.close(); draw(); toast(next.length ? 'تم حفظ الإجازة الرسمية' : 'لا توجد إجازات في هذه المجموعة');
      } catch (e) { ev.target.disabled = false; toastError(/holidays/.test(`${e.message} ${e.raw?.message || ''}`) ? new Error('لتفعيل الإجازة الرسمية نفّذي ملف 054_holidays.sql في Supabase.') : e); }
    });
  }

  // ------------------------------------------------ الإعداد
  function drawSetup() {
    const R = fullRoster();
    const unlinked = R.filter(x => !x.student_id).length;
    pane().innerHTML = `
      <div class="grid-2">
        <div class="card"><div class="card-head"><h2>الطالبات (${roster().length})${R.length > roster().length ? ` <small class="muted">+ منسحبات ${R.length - roster().length}</small>` : ''}</h2>${!ro && G.course_id ? `<button class="btn sm" id="pick">${icon('users')} اختيار الطالبات من الدورة</button>` : ''}</div>
          ${G.course_id ? `<div class="muted" style="margin-bottom:.5rem">اختاري طالباتك من الطالبات المسجلات في ${esc(courseName || 'الدورة')}. فعّلي 🪑 للطالبة التي تريدين علامة مميزة بجانب اسمها في تقرير الغياب. زر «البيانات» يعرض بيانات الطالبة وتقييمها عند المعلمة.</div>`
            : '<div class="alert warn">لم تُحدَّد دورة لهذه المجموعة. حدّديها من صفحة «المشرفات والمتابعة» ← تعديل.</div>'}
          ${unlinked && !ro && G.course_id ? `<div class="alert">يوجد ${unlinked} اسم قديم غير مربوط بسجل الدورة. <button class="btn sm secondary" id="link">${icon('link')} ربط الأسماء القديمة</button></div>` : ''}
          <div class="sg-roster">${R.map(s => `<label data-seat="${s.id}"><input type="checkbox" ${s.seat_flag ? 'checked' : ''} ${ro ? 'disabled' : ''}> 🪑 <span>${esc(s.full_name)}</span>${out.has(s.student_id) ? ' ' + participationBadge('withdrawn') : ''}
            ${psOf(s.id).length ? `<small class="muted">· ${esc(psOf(s.id).map(periodLabel).join(' + '))}</small>` : ''}
            ${s.student_id ? ` <button class="btn sm ghost" data-info="${s.student_id}" title="بيانات الطالبة وتقييمها عند المعلمة">${icon('user')} البيانات</button>` : ' <span class="badge grey">غير مربوطة</span>'}
            ${!ro && !s.student_id ? `<button class="btn sm ghost" data-unpick="${s.id}" title="إزالة">${icon('x')}</button>` : ''}</label>`).join('') || '<span class="muted">لم تُختر طالبات بعد</span>'}</div></div>
        <div class="card"><h2>الدورة</h2>
          <div class="field"><label>عدد أسابيع الدورة</label><input type="number" min="1" max="52" data-g="total_weeks" value="${G.total_weeks}" ${ro ? 'disabled' : ''}></div>
          <div class="field"><label>عدد لقاءات (أيام) كل أسبوع</label><input type="number" min="1" max="7" data-g="sessions_per_week" value="${G.sessions_per_week}" ${ro ? 'disabled' : ''}></div>
          <div class="muted" style="font-size:.85rem">كل يوم فيه «لقاء تلاوة» يتبعه «إنجاز بطاقة». اللقاء الأول لدى المعلمة = اليوم الأول، واللقاء الثاني = اليوم الثاني. أول لقاء تحضره الطالبة لا يكون له رمز، وما قبله يُسجَّل غيابًا.</div></div>
      </div>
      <div class="alert" style="margin-top:1.2rem">📊 نصوص التقرير الأسبوعي والتقارير الإضافية واحدة لكل مجموعات الدورة، وتُعدَّل من ${isAdmin() ? `<a href="#/settings?tab=report&course=${G.symbols_course_id || ''}">الإعدادات ← دورات جديدة ← التقرير الأسبوعي</a>` : '«الإعدادات» لدى المشرفة العامة'}.</div>
      <div class="card sg-legend" style="margin-top:1.2rem"><div class="card-head"><h2>⭐ الرموز والتميز والتحدي</h2>${isAdmin() ? `<a class="btn sm secondary" href="#/settings?tab=symbols${G.own_symbols ? '&group=' + G.id : '&course=' + (G.symbols_course_id || '')}">⚙️ تعديلها من الإعدادات</a>` : ''}</div>
        <div class="muted" style="margin-bottom:.6rem">${G.own_symbols ? 'رموز خاصة بهذه المجموعة' : G.symbols_course_id ? 'رموز خاصة بهذه الدورة، واحدة لكل مجموعاتها،' : 'الرموز موحدة لكل المجموعات'} وتحددها الإدارة (المديرة والمشرفة العامة)، وهنا للاطلاع فقط.</div>
        <div class="grid-2">
          ${[['tilawa', 'لقاء التلاوة'], ['bataqa', 'إنجاز البطاقة'], ['activity', 'الفعاليات']].map(([k, l]) => `<div><h3>${l}</h3><div class="sg-legend-list">${live().filter(x => x.kind === k).map(x => `<span class="sg-btn ${x.is_basic === false ? 'nb' : ''}" data-legend="${x.id}">${esc(x.emoji)} ${esc(x.label)}</span>`).join('') || '<span class="muted">لا توجد</span>'}</div></div>`).join('')}
          <div><h3>التميز والتحدي</h3><div class="sg-legend-list"><span class="sg-btn">${esc(G.excellence_emoji)} ${esc(G.excellence_label)}</span>${C() ? `<span class="sg-btn">${esc(C().emoji)} ${esc(C().label)}</span>` : ''}</div>
            <div class="muted" style="font-size:.85rem;margin-top:.4rem">${chlOn() ? `التحدي مفعّل في اليوم ${ordName(G.challenge_day)} من ${chlWeeks().length ? 'الأسابيع: ' + chlWeeks().join('، ') : 'كل الأسابيع'}، ومن لا تنجزه يسقط عنها التميز.` : 'التحدي غير مفعّل لهذه المجموعة.'}</div></div>
        </div>        </div></div>`;
  }

  async function openPicker() {
    const list = await rpc('sup_course_roster', { p_group: id });
    const inGroup = new Map(students.filter(s => s.student_id).map(s => [s.student_id, s]));
    const m = modal({ title: `اختيار الطالبات — ${courseName || 'الدورة'}`, wide: true, body: `
      <div class="filters"><div class="grow"><label>بحث</label><input type="search" id="pk-q" placeholder="اسم الطالبة"></div>
        <div><label>&nbsp;</label><label style="font-weight:500"><input type="checkbox" id="pk-all"> تحديد الظاهرات</label></div></div>
      <div class="table-wrap" style="max-height:55vh"><table><thead><tr><th></th><th>الطالبة</th><th>الرقم</th><th>المشاركة</th><th>تنبيه</th></tr></thead><tbody>
      ${list.map(r => `<tr data-pk="${r.student_id}" data-name="${esc(r.full_name)}"><td><input type="checkbox" data-pkc ${inGroup.has(r.student_id) ? 'checked' : ''}></td><td>${esc(plainName(r.full_name))}</td><td>${r.student_no}</td>
        <td>${participationBadge(r.participation_status)}</td><td>${r.other_groups ? `<span class="badge warn">⚠ في: ${esc(r.other_groups)}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">لا توجد طالبات مسجلات في الدورة</td></tr>'}
      </tbody></table></div>`, foot: `<button class="btn" id="pk-go">${icon('check')} حفظ الاختيار</button><button class="btn ghost" data-close>إلغاء</button>` });
    const rowsEl = [...m.el.querySelectorAll('tr[data-pk]')];
    m.el.querySelector('#pk-q').addEventListener('input', e => { const q = matchKey(e.target.value); rowsEl.forEach(tr => { tr.hidden = q && !matchKey(tr.dataset.name).includes(q); }); });
    m.el.querySelector('#pk-all').addEventListener('change', e => rowsEl.filter(tr => !tr.hidden).forEach(tr => { tr.querySelector('[data-pkc]').checked = e.target.checked; }));
    m.el.querySelector('#pk-go').addEventListener('click', async ev => {
      const want = new Set(rowsEl.filter(tr => tr.querySelector('[data-pkc]').checked).map(tr => tr.dataset.pk));
      const add = list.filter(r => want.has(r.student_id) && !inGroup.has(r.student_id));
      const del = [...inGroup.values()].filter(s => !want.has(s.student_id));
      const dupAdd = add.filter(r => r.other_groups);
      if (dupAdd.length && !(await confirmDialog(`تنبيه: ${dupAdd.map(r => `${r.full_name} (في ${r.other_groups})`).join('، ')} موجودة في مجموعة أخرى في نفس الدورة. إضافتها هنا أيضًا؟`, { title: 'طالبات في مجموعة أخرى', confirmText: 'نعم، أضيفيهن' }))) return;
      const usedDel = del.filter(s => marks.some(x => x.sup_student_id === s.id));
      if (del.length && !(await confirmDialog(`إزالة ${del.length} طالبة من المجموعة${usedDel.length ? ` (${usedDel.length} منهن لهن رموز متابعة ستُحذف)` : ''}؟`, { danger: true, confirmText: 'إزالة' }))) return;
      ev.target.disabled = true;
      try {
        const byNorm = new Map(students.map(s => [s.norm_name, s]));
        for (const r of add) {
          const k = matchKey(r.full_name), old = byNorm.get(k);
          if (old && !old.student_id) { await run(sb.from('sup_students').update({ student_id: r.student_id, full_name: r.full_name }).eq('id', old.id)); old.student_id = r.student_id; old.full_name = r.full_name; }
          else { const row = await run(sb.from('sup_students').insert({ group_id: id, full_name: r.full_name, norm_name: old ? k + '#' + r.student_no : k, student_id: r.student_id }).select().single()); students.push(row); }
        }
        if (del.length) { await run(sb.from('sup_students').delete().in('id', del.map(s => s.id))); const ids = new Set(del.map(s => s.id)); students = students.filter(s => !ids.has(s.id)); marks = marks.filter(x => !ids.has(x.sup_student_id)); }
        await loadTeacher(); build(); m.close(); toast(`تم الحفظ: ${add.length} إضافة، ${del.length} إزالة`); draw();
      } catch (e) { toastError(e); ev.target.disabled = false; }
    });
  }

  async function openStudentInfo(sid) {
    const [st, enr, ps, ev, fopts, sets] = await Promise.all([
      run(sb.from('students').select('*').eq('id', sid)).then(r => r[0]),
      G.course_id ? run(sb.from('v_enrollments').select('*').eq('student_id', sid).eq('course_id', G.course_id)).then(r => r[0]) : null,
      G.course_id ? run(sb.from('period_students').select('*, teacher_periods(name, time_text, teacher_id, teachers(full_name))').eq('student_id', sid).eq('course_id', G.course_id)).catch(() => []) : [],
      G.course_id ? run(sb.from('evaluations').select('*').eq('student_id', sid).eq('course_id', G.course_id)).then(r => r[0]).catch(() => null) : null,
      getFieldOptions().catch(() => []), getSettingsFor(G.course_id)]);
    if (!st) return toast('لا يمكن عرض بيانات هذه الطالبة', 'warn');
    const f1 = sets.teacher_field1_name || 'القائمة 1', f2 = sets.teacher_field2_name || 'القائمة 2';
    const chip = oid => optionChip(fopts.find(o => o.id === oid));
    const canWrite = canEdit('students') || (isSupervisor() && !ro && back === '#/supervision');
    const m = modal({ title: `بيانات الطالبة — ${st.full_name}`, wide: true, body: `
      <form id="st-f" class="grid-2" style="gap:.6rem">
        <div class="field"><label>الاسم</label><input name="full_name" required minlength="2" maxlength="120" value="${esc(st.full_name)}" ${canWrite ? '' : 'disabled'}></div>
        <div class="field"><label>الجوال</label><input name="phone" dir="ltr" maxlength="20" value="${esc(st.phone)}" ${canWrite ? '' : 'disabled'}></div>
        <div class="field" style="grid-column:1/-1"><label>ملاحظات</label><textarea name="notes" maxlength="2000" ${canWrite ? '' : 'disabled'}>${esc(st.notes)}</textarea></div>
      </form>
      ${canWrite ? '<button class="btn sm" id="st-save">حفظ بيانات الطالبة</button>' : ''}
      <dl class="kv" style="margin-top:1rem"><dt>رقم الطالبة</dt><dd>${st.student_no}</dd>
        ${enr ? `<dt>المستوى في الدورة</dt><dd>${esc(enr.current_level_name || '—')}</dd><dt>حالة المشاركة</dt><dd>${participationBadge(enr.participation_status)}</dd>` : ''}</dl>
      <div class="section-title">${icon('user')} عند المعلمة (اطلاع فقط)</div>
      ${ps.length ? `<div class="table-wrap"><table><thead><tr><th rowspan="2">المعلمة / الفترة</th><th colspan="3">اللقاء الأول</th><th colspan="3">اللقاء الثاني</th></tr>
        <tr>${[1, 2].map(() => `<th>${esc(f1)}</th><th>${esc(f2)}</th><th>ملاحظات</th>`).join('')}</tr></thead><tbody>
        ${ps.map(x => `<tr><td>${esc(x.teacher_periods?.teachers?.full_name)} / ${esc(x.teacher_periods?.name)}</td>${['m1', 'm2'].map(k => `<td>${chip(x[k + '_opt1_id'])}</td><td>${chip(x[k + '_opt2_id'])}</td><td>${esc(x[k + '_note'] || '—')}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div>` : '<div class="muted">لم تُوزَّع على معلمة في هذه الدورة.</div>'}
      ${ev ? `<div class="section-title">${icon('star')} التقييم</div><dl class="kv">${ev.curriculum ? `<dt>المقرر (قديم)</dt><dd>${esc(ev.curriculum)}</dd>` : ''}<dt>حالة التلاوة</dt><dd>${esc(ev.recitation_status || '—')}</dd>
        <dt>اللحون الجلية</dt><dd>${esc(ev.clear_errors || '—')}</dd><dt>الملاحظات</dt><dd>${esc(ev.notes || '—')}</dd><dt>التوصية</dt><dd>${esc(ev.recommendation || '—')}</dd></dl>` : ''}`, foot: '<button class="btn ghost" data-close>إغلاق</button>' });
    m.el.querySelector('#st-save')?.addEventListener('click', async () => {
      const f = m.el.querySelector('#st-f'); if (!f.reportValidity()) return;
      const phone = f.phone.value.trim();
      if (phone && !/^[0-9+()\- ]{5,20}$/.test(phone)) return toast('رقم الجوال غير صالح', 'warn');
      try { await run(sb.from('students').update({ full_name: f.full_name.value.trim().replace(/\s+/g, ' '), phone: phone || null, notes: f.notes.value.trim() || null }).eq('id', sid)); toast('تم حفظ بيانات الطالبة'); m.close(); }
      catch (e) { toastError(e); }
    });
  }

  async function linkStudents() {
    const enr = await rpc('sup_course_roster', { p_group: id });
    const R = fullRoster(); const res = matchEntries(R.map(s => ({ name: s.full_name })), enr.map(e => ({ id: e.student_id, full_name: e.full_name })), [], new Set(), { threshold: 0.85 });
    let ok = 0; const miss = [];
    for (let i = 0; i < R.length; i++) {
      const r = res[i];
      if (r.kind === 'match') { if (R[i].student_id !== r.student.id) { await run(sb.from('sup_students').update({ student_id: r.student.id }).eq('id', R[i].id)); R[i].student_id = r.student.id; } ok++; }
      else miss.push(R[i].full_name);
    }
    toast(`تم ربط ${ok} من ${R.length} بسجل الطالبات في الدورة`, 'success', 5000);
    if (miss.length) modal({ title: 'أسماء لم تُربط', body: `<p>هذه الأسماء لم تُطابق طالبة مسجلة في الدورة بشكل مؤكد (قد تكون مكتوبة بشكل مختلف أو غير مسجلة):</p><ul>${miss.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`, foot: '<button class="btn" data-close>حسنًا</button>' });
    drawSetup();
  }

  // ------------------------------------------------ الأحداث
  root.addEventListener('click', async e => {
    const t = e.target;
    const b = t.closest('button, [data-copy]'); if (!b || b.disabled) return;
    try {
      if (b.dataset.week) { nav.week = +b.dataset.week; merge = null; openSid = null; saveNav(); return draw(); }
      if (b.dataset.day) { nav.day = +b.dataset.day; openSid = null; saveNav(); return draw(); }
      if (b.dataset.tab) { nav.tab = b.dataset.tab; saveNav(); root.querySelectorAll('#sg-tabs [data-tab]').forEach(x => x.classList.toggle('active', x === b)); return drawPane(); }
      if (b.dataset.view) { nav.view = b.dataset.view; saveNav(); return drawTrack(); }
      if (b.id === 'sg-pull') { b.disabled = true; try { await syncTeachers([G], async () => { resetMissing(); await load(); drawMissing(); drawPane(); }); } finally { b.disabled = false; } return; }
      if (b.dataset.tid && b.closest('.sg-ttabs')) { nav.tid = b.dataset.tid; nav.pid = null; saveNav(); return drawTrack(); }
      if (b.dataset.pid && b.closest('.sg-ptabs')) { nav.pid = b.dataset.pid; saveNav(); return drawTrack(); }
      if (b.id === 'g-icon') return iconPicker({ title: 'أيقونة المجموعة', current: G.icon, name: G.name, onSave: async v => {
        await run(sb.from('sup_groups').update({ icon: v }).eq('id', id)); G.icon = v; b.innerHTML = avatarHtml(v || '🌸', G.name, 40); toast('تم حفظ أيقونة المجموعة');
      } });
      if (b.dataset.go) { if (b.dataset.gw) nav.week = +b.dataset.gw; nav.day = +b.dataset.gd; nav.tab = 'track'; nav.view = 'card'; saveNav(); draw(); return showRow(b.dataset.go); }
      if (b.dataset.merge) { merge = b.dataset.merge === 'on' ? (nav.week > 1 ? [nav.week - 1, nav.week] : [1, 2]) : null; return drawWeekly(); }
      if (b.dataset.mw) { const n = +b.dataset.mw, l = merge.includes(n) ? merge.filter(x => x !== n) : [...merge, n].sort((a, c) => a - c); if (l.length) merge = l; return drawWeekly(); }
      if (b.id === 'holiday') return openHolidays();
      if (b.id === 'daily') return openDaily();
      if (b.id === 'incomplete') return openIncomplete();
      if (b.hasAttribute('data-copy')) return copyText(b.closest('.sg-out').querySelector('textarea').value);
      if (b.dataset.back) {
        const st = stById.get(b.dataset.back); b.disabled = true;
        await undoWithdraw(st.student_id, G.course_id); await load(); resetMissing(); draw(); return toast(`رجعت «${st.full_name}» للمتابعة`);
      }
      if (b.dataset.open) {
        openSid = openSid === b.dataset.open ? null : b.dataset.open; const y = b.getBoundingClientRect().top; drawList();
        const h = root.querySelector(`[data-open="${b.dataset.open}"]`); // يبقى الاسم تحت الإصبع لو انقفل اسم مفتوح فوقه
        if (h) { h.focus({ preventScroll: true }); if (openSid) window.scrollBy(0, h.getBoundingClientRect().top - y); } return;
      }
      const row = b.closest('.sg-row');
      if (row && b.dataset.leave) {
        const st = stById.get(row.dataset.sid), p = { w: nav.week, d: nav.day }; b.disabled = true;
        await withdrawStudent(st.student_id, G.course_id, p.w, p.d); await load(); resetMissing(); draw();
        return toast(`انسحبت «${st.full_name}» ${pointText(p)}. للتراجع: «المنسحبات» آخر الصفحة`, 'success', 6000);
      }
      if (row && b.dataset.comp) {
        const sid = row.dataset.sid, k = `${sid}|${nav.week}|${nav.day}|btq`, m = markMap.get(k); if (!m) return;
        const was = settled(sid), v = m.compensated_at ? null : new Date().toISOString();
        await run(sb.from('sup_marks').update({ compensated_at: v }).eq('id', m.id)); m.compensated_at = v;
        resetMissing(); drawCards();
        toast(v ? 'تم التعويض — تستطيع المعلمة إدخالها التصحيح' : 'أُلغي التعويض');
        return afterMark(sid, was);
      }
      if (row && (b.dataset.sym || b.dataset.act)) {
        const sid = row.dataset.sid, was = settled(sid); row.classList.add('busy');
        if (b.dataset.sym) await setMark(sid, nav.week, nav.day, b.dataset.kind, b.dataset.sym); else await toggleAct(sid, b.dataset.act, nav.week);
        resetMissing(); drawMissing();
        return afterMark(sid, was);
      }
      // الإعداد
      if (b.id === 'pick') return await openPicker();
      if (b.dataset.unpick) {
        const st = stById.get(b.dataset.unpick); const used = marks.filter(m => m.sup_student_id === st.id).length;
        if (!(await confirmDialog(`إزالة «${st.full_name}» من المجموعة${used ? ` مع ${used} رمز في متابعتها` : ''}؟`, { danger: true, confirmText: 'إزالة' }))) return;
        await run(sb.from('sup_students').delete().eq('id', st.id)); students = students.filter(x => x.id !== st.id); marks = marks.filter(m => m.sup_student_id !== st.id); build(); toast('تمت الإزالة'); return drawSetup();
      }
      if (b.id === 'link') { b.disabled = true; return await linkStudents(); }
      if (b.dataset.info) { e.preventDefault(); return await openStudentInfo(b.dataset.info); }
    } catch (err) { toastError(err); try { await load(); drawPane(); } catch {} }
  });

  root.addEventListener('change', async e => {
    const t = e.target;
    try {
      if (t.closest('[data-seat]')) { const sid = t.closest('[data-seat]').dataset.seat; await run(sb.from('sup_students').update({ seat_flag: t.checked }).eq('id', sid)); stById.get(sid).seat_flag = t.checked; return toast('تم الحفظ'); }
      if (t.dataset.g) {
        let v = t.type === 'checkbox' ? t.checked : t.value.trim();
        if (t.type === 'number') { v = parseInt(String(v).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10); if (!(v >= +t.min && v <= +t.max)) return toast(`أدخلي رقمًا بين ${t.min} و${t.max}`, 'warn'); }
        await run(sb.from('sup_groups').update({ [t.dataset.g]: v }).eq('id', id)); G[t.dataset.g] = v; toast('تم الحفظ');
        if (t.type === 'number') draw();
      }
    } catch (err) { toastError(err); }
  });

  // مجموعة «حصر متكررات الغياب» لها صفحة مستقلة (تحديث 032)
  const own = (await run(sb.from('sup_groups').select('*').eq('id', id)))[0];
  if (own?.kind === 'absence') { const box = document.createElement('div'); root.replaceWith(box); return (await import('./absgroup.js')).render(box, own); }
  await load();
  draw();
  if (query.student) showRow(query.student);
}
