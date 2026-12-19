// صفحة مجموعة المشرفة: المتابعة اليومية بالرموز + التقارير (الأسبوعي، الغيابات، نهاية الدورة، اليومي، الناقص) + الإعداد
import { sb, run, rpc, fetchAll, canEdit, isSupervisor, getFieldOptions, getSettings } from '../db.js';
import { optionChip } from './teacher.js';
import { esc, modal, toast, toastError, confirmDialog, arCompare, emptyState, debounce, participationBadge } from '../ui.js';
import { icon } from '../icons.js';
import { matchKey, matchEntries } from '../normalize.js';

const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const toAr = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const ordName = n => ORD[n - 1] || 'رقم ' + toAr(n);
const stripNum = s => String(s).replace(/^[\s]*[\d٠-٩]+[\s]*[.\-)ـ:،]?[\s]*/, '').replace(/\s+/g, ' ').trim();
const MEANINGS = { normal: 'عادي', absence: 'يُحسب غيابًا', incomplete: 'إنجاز ناقص' };
// نصوص التقرير الأسبوعي الافتراضية (تُعدَّل من الإعداد ← إعدادات التقرير الأسبوعي)
const RS_DEFAULT = {
  title: '*تقرير الأسبوع {الأسبوع}✨:*', intro: '', row: '{الرقم}. {الاسم} : {الرموز}', footer: '',
  empty_slot: '—', followup: '▫️', first_meeting: '', ar_digits: false,
  exc_title: '*{اسم التميز} {رمز التميز}✨:*\n> للأسبوع {الأسبوع} {رمز التميز}', exc_empty: 'لا توجد طالبات متميزات هذا الأسبوع',
  legend_title: '*رموز الدورة:*', followup_label: 'غياب تابع', act_title: '*{الفعالية} 💐{رمز الفعالية}*', act_empty: 'لا توجد طالبات مفعّلة لهذه الفعالية',
};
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
  const ro = !(canEdit() || isSupervisor());
  const LS = 'sg_nav_' + id;
  const nav = Object.assign({ week: 1, day: 1, view: 'periods', tid: null, pid: null, tab: 'track' }, JSON.parse(localStorage.getItem(LS) || '{}'));
  if (query.tab) nav.tab = query.tab;
  const saveNav = () => localStorage.setItem(LS, JSON.stringify(nav));

  let G, courseName = '', syms = [], students = [], marks = [], acts = [], tps = [], pss = [], fopts = [], fieldNames = ['القائمة 1', 'القائمة 2'];
  let markMap, actMap, psBySt, stById, symById;
  const T = () => syms.filter(s => s.kind === 'tilawa'), B = () => syms.filter(s => s.kind === 'bataqa'), A = () => syms.filter(s => s.kind === 'activity');
  const C = () => syms.find(s => s.kind === 'challenge') || null; // رمز التحدي
  const chlOn = () => !!(G.challenge_enabled && C());
  const rs = () => Object.assign({}, RS_DEFAULT, G.report_settings || {});

  async function load() {
    const rows = await run(sb.from('sup_groups').select('*').eq('id', id));
    G = rows[0]; if (!G) throw new Error('المجموعة غير موجودة أو ليست لديك صلاحية عليها.');
    const q = t => fetchAll(() => sb.from(t).select('*').eq('group_id', id).order('id'));
    [syms, students, marks, acts] = await Promise.all(['sup_symbols', 'sup_students', 'sup_marks', 'sup_activity_marks'].map(q));
    if (G.course_id) courseName = isSupervisor() ? ((await rpc('sup_my_groups')).find(x => x.id === id)?.course_name || '')
      : (await run(sb.from('courses').select('name').eq('id', G.course_id)))[0]?.name || '';
    await loadTeacher();
    build();
  }
  // بيانات المعلمات لطالبات المجموعة (اطلاع فقط): الفترة، القائمتان، الملاحظات
  async function loadTeacher() {
    tps = []; pss = [];
    const sids = students.map(s => s.student_id).filter(Boolean);
    if (!G.course_id) return;
    try {
      const [opts, sets] = await Promise.all([getFieldOptions(), getSettings()]);
      fopts = opts; fieldNames = [sets.teacher_field1_name || 'القائمة 1', sets.teacher_field2_name || 'القائمة 2'];
      tps = await run(sb.from('teacher_periods').select('id, name, time_text, teacher_id, sort_order, teachers(full_name)').eq('course_id', G.course_id).order('sort_order'));
      for (let i = 0; i < sids.length; i += 150) pss.push(...await run(sb.from('period_students').select('*').eq('course_id', G.course_id).in('student_id', sids.slice(i, i + 150))));
    } catch (e) { console.warn('teacher data', e); tps = []; pss = []; }
  }
  function build() {
    syms.sort((a, b) => a.sort_order - b.sort_order);
    markMap = new Map(marks.map(m => [`${m.sup_student_id}|${m.week_no}|${m.day_no}|${m.kind}`, m]));
    actMap = new Map(); for (const a of acts) { const k = a.sup_student_id + '|' + a.activity_id; if (!actMap.has(k)) actMap.set(k, []); actMap.get(k).push(a); }
    stById = new Map(students.map(s => [s.id, s])); symById = new Map(syms.map(s => [s.id, s]));
    psBySt = new Map(); for (const r of pss) { if (!psBySt.has(r.student_id)) psBySt.set(r.student_id, []); psBySt.get(r.student_id).push(r); }
  }
  const roster = () => [...students].sort((a, b) => arCompare(a.full_name, b.full_name));
  const psOf = sid => psBySt.get(stById.get(sid)?.student_id) || [];
  const periodLabel = r => { const p = tps.find(x => x.id === r.period_id); return `${p?.teachers?.full_name || 'معلمة'} / ${p?.name || ''}`; };
  const chip = oid => optionChip(fopts.find(o => o.id === oid));

  // ------------------------------------------------ منطق الرموز (منقول من ملف المتابعة)
  const spw = () => G.sessions_per_week || 1;
  const sessionKeys = () => { const k = []; for (let d = 1; d <= spw(); d++) k.push({ kind: 'lqa', d }, { kind: 'btq', d }); return k; };
  const val = (w, kind, d, sid) => { const m = markMap.get(`${sid}|${w}|${d}|${kind}`); return m ? symById.get(m.symbol_id) || null : null; };
  const isAbs = s => s?.meaning === 'absence';
  const isInc = s => s?.meaning === 'incomplete';
  const followup = (w, d, sid) => isAbs(val(w, 'lqa', d, sid)); // غياب التلاوة = غياب تابع في البطاقة
  const actVal = (w, sid, aid) => { let best = -1, v = false; for (const a of actMap.get(sid + '|' + aid) || []) if (a.week_no <= w && a.week_no > best) { best = a.week_no; v = a.is_on; } return v; };
  // أول لقاء تحضره الطالبة مع المعلمة (أول لقاء تلاوة غير مسجّل كغياب) لا يكون له رمز
  const firstMeeting = sid => { for (let w = 1; w <= (G.total_weeks || 1); w++) for (let d = 1; d <= spw(); d++) if (!isAbs(val(w, 'lqa', d, sid))) return { w, d }; return null; };
  const isFirst = (w, d, sid) => { const f = firstMeeting(sid); return !!f && f.w === w && f.d === d; };
  const allTop = (w, sid) => sessionKeys().every(s => {
    if (s.kind === 'lqa' && isFirst(w, s.d, sid) && !val(w, 'lqa', s.d, sid)) return true; // أول لقاء بلا رمز لا يُسقط التميز
    const top = (s.kind === 'lqa' ? T() : B()).find(x => x.is_basic !== false); if (!top) return false; // أعلى رمز = أول رمز أساسي
    if (s.kind === 'btq' && followup(w, s.d, sid)) return false;
    return val(w, s.kind, s.d, sid)?.id === top.id;
  });
  // إنجاز التحدي في الأسبوع (في يوم التحدي المحدد)
  const chlDone = (w, sid) => { for (let d = 1; d <= 7; d++) if (markMap.has(`${sid}|${w}|${d}|chl`)) return true; return false; };
  // التميز: إذا كان التحدي مفعّلًا فمن تنجزه تأخذ التميز ومن لا تنجزه يسقط عنها (أو يلزم معه أعلى رمز حسب الإعداد)
  const isExcellent = (w, sid) => !chlOn() ? allTop(w, sid) : G.excellence_rule === 'both' ? allTop(w, sid) && chlDone(w, sid) : chlDone(w, sid);

  async function setAct(sid, aid, w, on) {
    const row = await run(sb.from('sup_activity_marks').upsert({ group_id: id, sup_student_id: sid, activity_id: aid, week_no: w, is_on: on }, { onConflict: 'sup_student_id,activity_id,week_no' }).select().single());
    const k = sid + '|' + aid; const arr = (actMap.get(k) || []).filter(a => a.week_no !== w); arr.push(row); actMap.set(k, arr);
    acts = acts.filter(a => !(a.sup_student_id === sid && a.activity_id === aid && a.week_no === w)); acts.push(row);
  }
  async function setMark(sid, w, d, kind, symId) {
    const k = `${sid}|${w}|${d}|${kind}`; const ex = markMap.get(k);
    if (ex && ex.symbol_id === symId) { // الضغط على نفس الرمز يلغيه
      await run(sb.from('sup_marks').delete().eq('id', ex.id)); markMap.delete(k); marks = marks.filter(m => m.id !== ex.id); return;
    }
    const row = await run(sb.from('sup_marks').upsert({ group_id: id, sup_student_id: sid, week_no: w, day_no: d, kind, symbol_id: symId, source: 'manual' }, { onConflict: 'sup_student_id,week_no,day_no,kind' }).select().single());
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
    root.innerHTML = `<div class="page-head"><div><h1>${esc(G.name)}</h1><div class="sub">${courseName ? esc(courseName) + ' · ' : ''}${roster().length} طالبة · ${W} أسابيع × ${spw()} لقاء${ro ? ' · عرض فقط' : ''}</div></div>
        <div class="actions"><button class="btn secondary" id="daily">📄 التقرير اليومي</button><button class="btn secondary" id="incomplete">⏸️ الناقص اليوم</button>
        <a class="btn ghost" href="#/supervision">${isSupervisor() ? 'مجموعاتي' : 'كل المجموعات'}</a></div></div>
      <div class="sg-bar"><div class="sg-weeks"><span class="muted">الأسبوع</span>${Array.from({ length: W }, (_, i) => `<button class="sg-chip ${i + 1 === nav.week ? 'active' : ''}" data-week="${i + 1}">${i + 1}</button>`).join('')}</div>
        <div class="sg-days">${Array.from({ length: spw() }, (_, i) => `<button class="sg-day ${i + 1 === nav.day ? 'active' : ''}" data-day="${i + 1}">اليوم ${ordName(i + 1)}</button>`).join('')}</div></div>
      <div class="tabs" id="sg-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === nav.tab ? 'active' : ''}">${l}</button>`).join('')}</div>
      <div id="sg-pane"></div>`;
    drawPane();
  }
  const pane = () => root.querySelector('#sg-pane');
  function drawPane() {
    ({ track: drawTrack, weekly: drawWeekly, absence: drawAbsence, final: drawFinal, setup: drawSetup })[nav.tab]?.();
  }

  // ------------------------------------------------ المتابعة
  function rowHtml(sid, idx) {
    const s = stById.get(sid), w = nav.week, d = nav.day;
    const cur = { lqa: val(w, 'lqa', d, sid), btq: val(w, 'btq', d, sid) };
    const curM = { lqa: markMap.get(`${sid}|${w}|${d}|lqa`) };
    const btns = (list, kind) => list.map(x => `<button class="sg-btn ${cur[kind]?.id === x.id ? 'sel' : ''} ${x.is_basic === false ? 'nb' : ''}" data-sym="${x.id}" data-kind="${kind}" ${ro ? 'disabled' : ''}>${esc(x.emoji)} ${esc(x.label)}${kind === 'lqa' && cur.lqa?.id === x.id && curM.lqa?.source === 'teacher' ? ' 👩‍🏫' : ''}</button>`).join('');
    const ps = psOf(sid), dup = ps.length > 1;
    const first = isFirst(w, d, sid);
    // في أول لقاء: تظهر رموز الغياب فقط (ولو سُجّل رمز آخر يظهر أيضًا)
    const lqaList = first ? T().filter(x => isAbs(x) || cur.lqa?.id === x.id) : T();
    const m = d <= 2 ? 'm' + d : null;
    const tInfo = ps.map(r => { const bits = m ? [r[m + '_opt1_id'] ? chip(r[m + '_opt1_id']) : '', r[m + '_opt2_id'] ? chip(r[m + '_opt2_id']) : '', r[m + '_note'] ? `<span class="muted">«${esc(r[m + '_note'])}»</span>` : ''].filter(Boolean) : [];
      return `<span class="sg-tinfo">👩‍🏫 ${esc(periodLabel(r))}${bits.length ? ' — ' + bits.join(' ') : ''}</span>`; }).join('');
    return `<div class="sg-row" data-sid="${sid}">
      <div class="sg-row-top"><span class="sg-name"><span class="sg-idx">${idx}</span>${esc(s.full_name)}${s.seat_flag ? ' 🪑' : ''}${dup ? ` <span class="badge warn" title="${esc(ps.map(periodLabel).join(' + '))}">⚠ في أكثر من فترة</span>` : ''}${s.student_id ? '' : ' <span class="badge grey">غير مربوطة بسجل الدورة</span>'}</span>
        <span class="sg-acts">${A().map(a => `<button class="sg-btn act ${actVal(w, sid, a.id) ? 'sel' : ''}" data-act="${a.id}" title="${esc(a.label)}" ${ro ? 'disabled' : ''}>${esc(a.emoji)}</button>`).join('')}</span></div>
      ${tInfo ? `<div class="sg-tline">${tInfo}</div>` : ''}
      <div class="sg-opts"><span class="sg-k">تلاوة</span>${first ? '<span class="sg-btn ghost">🆕 أول لقاء مع المعلمة — بدون رمز</span>' : ''}${btns(lqaList, 'lqa')}</div>${G.challenge_kind === 'lqa' ? chlRow(sid, w, d) : ''}
      <div class="sg-opts"><span class="sg-k">بطاقة</span>${followup(w, d, sid) ? '<span class="sg-btn ghost">▫️ غياب تابع</span>' : btns(B(), 'btq')}</div>${G.challenge_kind !== 'lqa' ? chlRow(sid, w, d) : ''}</div>`;
  }
  function chlRow(sid, w, d) {
    if (!chlOn() || d !== G.challenge_day) return '';
    const c = C(), done = markMap.has(`${sid}|${w}|${d}|chl`);
    return `<div class="sg-opts sg-chl"><span class="sg-k">التحدي</span><button class="sg-btn ${done ? 'sel' : ''}" data-sym="${c.id}" data-kind="chl" ${ro ? 'disabled' : ''}>${esc(c.emoji)} ${esc(c.label)}</button>${done ? '' : '<small class="muted">لم تُسجَّل — يسقط التميز</small>'}</div>`;
  }
  function drawTrack() {
    const P = pane();
    if (!T().length || !B().length) { P.innerHTML = emptyState('لا توجد رموز تقييم بعد — أضيفيها من تبويب ⚙️ الإعداد ← الرموز', 'star'); return; }
    let head = `<div class="sg-toggle"><button data-view="periods" class="${nav.view === 'periods' ? 'active' : ''}">حسب المعلمة والفترة</button><button data-view="card" class="${nav.view === 'card' ? 'active' : ''}">عرض بطاقة (كل الطالبات)</button></div>`;
    let ids = [];
    if (nav.view === 'periods') {
      // الفترات الفعلية من قسم المعلمات في الدورة
      const R = roster(), byPeriod = new Map(), none = [];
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
      ids = roster().map(s => s.id);
      if (!ids.length) { P.innerHTML = head + emptyState('لا توجد طالبات بعد — اختاريهن من تبويب ⚙️ الإعداد', 'users'); return; }
    }
    P.innerHTML = head + `<div class="sg-list">${ids.map((sid, i) => rowHtml(sid, i + 1)).join('')}</div>`;
  }

  // ------------------------------------------------ التقرير الأسبوعي
  function drawWeekly() {
    const w = nav.week, wName = ordName(w), keys = sessionKeys(), R = roster(), S = rs();
    const num = n => S.ar_digits ? toAr(n) : String(n);
    const base = { 'الأسبوع': wName, 'رقم الأسبوع': num(w), 'اسم التميز': G.excellence_label, 'رمز التميز': G.excellence_emoji, 'المجموعة': G.name, 'الدورة': courseName };
    const exc = [];
    const rowsT = R.map((s, i) => {
      const slots = [];
      for (const k of keys) {
        if (k.kind === 'lqa' && isFirst(w, k.d, s.id) && !val(w, 'lqa', k.d, s.id)) { if (S.first_meeting) slots.push(S.first_meeting); continue; } // أول لقاء بلا رمز
        if (k.kind === 'btq' && followup(w, k.d, s.id)) { slots.push(S.followup); continue; }
        const v = val(w, k.kind, k.d, s.id); slots.push(v && v.is_basic !== false ? v.emoji : S.empty_slot);
      }
      if (chlOn() && C().is_basic !== false && chlDone(w, s.id)) slots.push(C().emoji);
      if (isExcellent(w, s.id)) { slots.push(G.excellence_emoji); exc.push(s.full_name); }
      return fill(S.row, { ...base, 'الرقم': num(i + 1), 'الاسم': s.full_name, 'الرموز': slots.join(' ') });
    });
    const general = [fill(S.title, base), S.intro ? fill(S.intro, base) : null, '', ...rowsT, S.footer ? '\n' + fill(S.footer, base) : null].filter(x => x !== null).join('\n') + '\n';
    const excT = fill(S.exc_title, base) + '\n\n' + (exc.length ? exc.map((n, i) => `${num(i + 1)}. ${n}`).join('\n') : S.exc_empty) + '\n';
    const symT = fill(S.legend_title, base) + '\n\n' + [...T(), ...B()].filter(s => s.is_basic !== false).map(s => `${s.emoji} : ${s.label}`).join('\n') + `\n${S.followup} : ${S.followup_label}`
      + (S.first_meeting ? `\n${S.first_meeting} : أول لقاء مع المعلمة` : '') + (chlOn() && C().is_basic !== false ? `\n${C().emoji} : ${C().label}` : '') + `\n${G.excellence_emoji} : ${G.excellence_label}`;
    const actBoxes = A().filter(a => a.is_basic !== false).map(a => {
      const names = R.filter(s => actVal(w, s.id, a.id)).map(s => s.full_name);
      return outBox(a.label, fill(S.act_title, { ...base, 'الفعالية': a.label, 'رمز الفعالية': a.emoji }) + '\n\n' + (names.length ? names.map((n, i) => `${toAr(i + 1)}. ${n}`).join('\n') : S.act_empty), 100);
    }).join('');
    pane().innerHTML = `<div class="muted" style="margin-bottom:.6rem">تقرير الأسبوع ${wName} — يتحدّث تلقائيًا حسب الأسبوع المختار. لتعديل المقدمة والعناوين والإيموجي: ⚙️ الإعداد ← إعدادات التقرير الأسبوعي. (القائمة 2 وملاحظات المعلمة لا تدخل في التقرير.)</div>
      ${outBox('📋 التقرير الأسبوعي', general, 200)}${outBox('المتميزات', excT, 110)}${outBox('رموز الدورة', symT, 150)}${actBoxes}`;
  }

  // ------------------------------------------------ الغيابات
  const plural = (c, t) => c <= 0 ? null : c === 1 ? `غياب ${t}` : c === 2 ? `غيابين ${t}` : `${c} غيابات ${t}`;
  function weekAbsence(w, sid) {
    let tc = 0, bc = 0, fc = 0; const keys = sessionKeys();
    keys.forEach(k => {
      if (k.kind === 'lqa') { if (isAbs(val(w, 'lqa', k.d, sid))) tc++; }
      else if (followup(w, k.d, sid)) fc++; else if (isAbs(val(w, 'btq', k.d, sid))) bc++;
    });
    if (!tc && !bc) return null;
    if (tc + bc + fc === keys.length) return 'غياب كامل الأسبوع';
    return [plural(tc, 'تلاوة'), plural(bc, 'بطاقة')].filter(Boolean).join(' / ');
  }
  function drawAbsence() {
    const W = nav.week, last = W === G.total_weeks;
    let body = '';
    roster().forEach(s => {
      const en = []; for (let w = 1; w <= W; w++) { const d = weekAbsence(w, s.id); if (d) en.push({ w, d }); }
      if (!en.length || (!last && !en.some(e => e.w === W))) return;
      body += `• ${s.full_name}${s.seat_flag ? ' 🪑' : ''}\n` + en.map(e => `> ${toAr(e.w)}: ${e.d}`).join('\n') + '\n\n';
    });
    pane().innerHTML = outBox('تقرير متكررات الغياب', `*تقرير متكررات الغياب الأسبوع ${ordName(W)} ⛔️*\n\n${body || 'لا توجد غيابات متكررة حتى هذا الأسبوع ✅\n'}`, 240)
      + '<div class="muted">تظهر الطالبة إذا كان عندها غياب في الأسبوع المختار، مع كل غياباتها السابقة. في آخر أسبوع تظهر كل من غابت. علامة 🪑 تُفعَّل من الإعداد ← الطالبات.</div>';
  }

  // ------------------------------------------------ نهاية الدورة
  function drawFinal() {
    const TW = G.total_weeks || nav.week, R = roster();
    const full = R.filter(s => { for (let w = 1; w <= TW; w++) if (!isExcellent(w, s.id)) return false; return true; });
    const tot = R.map(s => { let t = 0; for (let w = 1; w <= TW; w++) sessionKeys().forEach(k => { if (k.kind === 'lqa') { if (isAbs(val(w, 'lqa', k.d, s.id))) t++; } else if (!followup(w, k.d, s.id) && isAbs(val(w, 'btq', k.d, s.id))) t++; }); return { s, t }; })
      .filter(x => x.t >= 2).sort((a, b) => b.t - a.t);
    pane().innerHTML = (nav.week < TW ? `<div class="alert warn">الدورة لم تنتهِ بعد (الأسبوع المختار ${nav.week} من ${TW}). التقرير يحسب كل أسابيع الدورة.</div>` : '')
      + outBox('متميزات الدورة كاملةً', `*متميزات الدورة كاملةً*\n\n` + (full.length ? full.map((s, i) => `${i + 1}. ${s.full_name}`).join('\n') + '\n' : 'لا توجد طالبات متميزات بكل أسابيع الدورة بعد\n'), 140)
      + outBox('متكررات الغياب (إجمالي الدورة)', `*متكررات الغياب (إجمالي الدورة)*\n\n` + (tot.length ? tot.map((x, i) => `${i + 1}. ${x.s.full_name}${x.s.seat_flag ? ' 🪑' : ''} — ${x.t} غيابات`).join('\n') + '\n' : 'لا توجد طالبات بغيابين أو أكثر 🌸\n'), 160);
  }

  // ------------------------------------------------ التقرير اليومي والناقص
  const btqStatus = (sid, w, d) => { if (followup(w, d, sid)) return 'absent'; const v = val(w, 'btq', d, sid); if (!v) return 'nodata'; return isAbs(v) ? 'absent' : 'present'; };
  function excludedByHistory(sid, tw, td) { // آلية الاستبعاد التراكمية للبطاقة
    let st = 'normal', ab = 0;
    outer: for (let w = 1; w <= tw; w++) for (let d = 1; d <= (w === tw ? td : spw()); d++) {
      const s = btqStatus(sid, w, d); if (s === 'nodata') continue;
      if (st === 'excluded_permanent') break outer;
      if (st === 'normal') { if (s === 'absent' && ++ab >= 2) st = 'excluded_recoverable'; }
      else if (st === 'excluded_recoverable') { if (s === 'present') st = 'sensitive'; }
      else if (st === 'sensitive') { if (s === 'absent') st = 'excluded_permanent'; }
    }
    return st === 'excluded_recoverable' || st === 'excluded_permanent';
  }
  function dailyStats() {
    const w = nav.week, d = nav.day; let total = 0, absent = 0, inc = 0;
    roster().forEach(s => {
      if (isAbs(val(w, 'lqa', d, s.id))) return;
      if (excludedByHistory(s.id, w, d)) return;
      total++;
      if (btqStatus(s.id, w, d) === 'absent') { absent++; return; }
      if (isInc(val(w, 'btq', d, s.id))) inc++;
    });
    const pctV = total ? ((total - absent - inc) / total) * 100 : 0;
    return { total, absent, inc, pct: Math.round(pctV * 10) / 10 };
  }
  function openDaily() {
    const m = modal({ title: `📄 التقرير اليومي — الأسبوع ${ordName(nav.week)}، اليوم ${ordName(nav.day)}`, wide: true,
      body: `<div class="field"><label>قالب التقرير</label><div class="muted" style="font-size:.85rem;margin-bottom:.3rem">اكتبي القالب بحريتك، واستخدمي هذه الرموز مكان الأرقام: {الكلي} — {الغائبات} — {الناقص} — {النسبة}</div>
        <textarea id="tpl" style="min-height:170px" ${ro ? 'disabled' : ''}>${esc(G.daily_template)}</textarea></div>
        <button class="btn" id="gen">✨ توليد التقرير</button><div id="res" style="margin-top:1rem"></div>`, foot: null });
    const tpl = m.el.querySelector('#tpl');
    const save = debounce(async () => { try { await run(sb.from('sup_groups').update({ daily_template: tpl.value }).eq('id', id)); G.daily_template = tpl.value; } catch (e) { toastError(e); } }, 600);
    tpl.addEventListener('input', save);
    m.el.querySelector('#gen').addEventListener('click', () => {
      const s = dailyStats();
      const txt = tpl.value.replace(/\{الكلي\}/g, s.total).replace(/\{الغائبات\}/g, s.absent).replace(/\{الناقص\}/g, s.inc).replace(/\{النسبة\}/g, s.pct);
      m.el.querySelector('#res').innerHTML = outBox('التقرير جاهز', txt, 170);
    });
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b) copyText(b.closest('.sg-out').querySelector('textarea').value); });
  }
  function openIncomplete() {
    const w = nav.week, d = nav.day, lines = [];
    roster().forEach(s => {
      const te = !val(w, 'lqa', d, s.id) && !isFirst(w, d, s.id), be = !followup(w, d, s.id) && !val(w, 'btq', d, s.id);
      let r = te && be ? 'ما سُجّل شيء (تلاوة وبطاقة فارغة)' : te ? 'التلاوة فارغة' : be ? 'البطاقة فارغة' : isInc(val(w, 'btq', d, s.id)) ? 'إنجاز ناقص' : null;
      if (r) lines.push(`${s.full_name} — ${r}`);
    });
    const m = modal({ title: '⏸️ الناقص اليوم', wide: true, body: outBox('الناقص', `*الناقص اليوم*\n> الأسبوع ${ordName(w)} — اليوم ${ordName(d)}\n\n` + (lines.length ? lines.join('\n') : 'لا يوجد أي ناقص اليوم ✅'), 240), foot: null });
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b) copyText(b.closest('.sg-out').querySelector('textarea').value); });
  }

  // ------------------------------------------------ الإعداد
  function symRows(kind, basic) {
    const list = syms.filter(s => s.kind === kind && (s.is_basic !== false) === basic);
    return list.map((s, i) => `<div class="sg-sym" data-symrow="${s.id}">
      <input class="sg-emoji" data-f="emoji" value="${esc(s.emoji)}" maxlength="8" aria-label="الرمز" ${ro ? 'disabled' : ''}>
      <input data-f="label" value="${esc(s.label)}" maxlength="60" aria-label="الدلالة" ${ro ? 'disabled' : ''}>
      ${kind === 'tilawa' ? `<select data-f="linked_option_id" title="ربط بخيار القائمة 1 لدى المعلمة" ${ro ? 'disabled' : ''}><option value="">— بدون ربط بالمعلمة —</option>${fopts.filter(o => o.field_no === 1).map(o => `<option value="${o.id}" ${s.linked_option_id === o.id ? 'selected' : ''}>👩‍🏫 ${esc(o.label)}</option>`).join('')}</select>` : ''}
      ${kind === 'activity' ? ''
        : `<select data-f="meaning" ${ro ? 'disabled' : ''}>${Object.entries(MEANINGS).map(([k, l]) => `<option value="${k}" ${s.meaning === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
      ${ro ? '' : `<button class="btn sm ghost" data-up ${i ? '' : 'disabled'} title="تقديم">↑</button><button class="btn sm ghost" data-move title="${basic ? 'نقل إلى غير الأساسية' : 'نقل إلى الأساسية'}">${basic ? '⬇ غير أساسي' : '⬆ أساسي'}</button><button class="btn sm danger" data-symdel title="حذف">${icon('trash')}</button>`}</div>`).join('') || '<div class="muted">لا توجد رموز</div>';
  }
  function drawSetup() {
    const R = roster();
    const S = rs(), unlinked = R.filter(x => !x.student_id).length;
    const rsField = (k, label, hint = '', area = false) => `<div class="field"><label>${label}</label>${hint ? `<div class="muted" style="font-size:.8rem">${hint}</div>` : ''}
      ${area ? `<textarea data-rs="${k}" rows="2" ${ro ? 'disabled' : ''}>${esc(S[k])}</textarea>` : `<input data-rs="${k}" value="${esc(S[k])}" ${ro ? 'disabled' : ''}>`}</div>`;
    pane().innerHTML = `
      <div class="grid-2">
        <div class="card"><div class="card-head"><h2>الطالبات (${R.length})</h2>${!ro && G.course_id ? `<button class="btn sm" id="pick">${icon('users')} اختيار الطالبات من الدورة</button>` : ''}</div>
          ${G.course_id ? `<div class="muted" style="margin-bottom:.5rem">اختاري طالباتك من الطالبات المسجلات في ${esc(courseName || 'الدورة')}. فعّلي 🪑 للطالبة التي تريدين علامة مميزة بجانب اسمها في تقرير الغياب. زر «البيانات» يعرض بيانات الطالبة وتقييمها عند المعلمة.</div>`
            : '<div class="alert warn">لم تُحدَّد دورة لهذه المجموعة. حدّديها من صفحة «المشرفات والمتابعة» ← تعديل.</div>'}
          ${unlinked && !ro && G.course_id ? `<div class="alert">يوجد ${unlinked} اسم قديم غير مربوط بسجل الدورة. <button class="btn sm secondary" id="link">${icon('link')} ربط الأسماء القديمة</button></div>` : ''}
          <div class="sg-roster">${R.map(s => `<label data-seat="${s.id}"><input type="checkbox" ${s.seat_flag ? 'checked' : ''} ${ro ? 'disabled' : ''}> 🪑 <span>${esc(s.full_name)}</span>
            ${psOf(s.id).length ? `<small class="muted">· ${esc(psOf(s.id).map(periodLabel).join(' + '))}</small>` : ''}
            ${s.student_id ? ` <button class="btn sm ghost" data-info="${s.student_id}" title="بيانات الطالبة وتقييمها عند المعلمة">${icon('user')} البيانات</button>` : ' <span class="badge grey">غير مربوطة</span>'}
            ${!ro && !s.student_id ? `<button class="btn sm ghost" data-unpick="${s.id}" title="إزالة">${icon('x')}</button>` : ''}</label>`).join('') || '<span class="muted">لم تُختر طالبات بعد</span>'}</div></div>
        <div class="card"><h2>الدورة</h2>
          <div class="field"><label>عدد أسابيع الدورة</label><input type="number" min="1" max="52" data-g="total_weeks" value="${G.total_weeks}" ${ro ? 'disabled' : ''}></div>
          <div class="field"><label>عدد لقاءات (أيام) كل أسبوع</label><input type="number" min="1" max="7" data-g="sessions_per_week" value="${G.sessions_per_week}" ${ro ? 'disabled' : ''}></div>
          <div class="muted" style="font-size:.85rem">كل يوم فيه «لقاء تلاوة» يتبعه «إنجاز بطاقة». اللقاء الأول لدى المعلمة = اليوم الأول، واللقاء الثاني = اليوم الثاني. أول لقاء تحضره الطالبة لا يكون له رمز، وما قبله يُسجَّل غيابًا.</div></div>
      </div>
      <div class="card" style="margin-top:1.2rem"><div class="card-head"><h2>📊 إعدادات التقرير الأسبوعي</h2>
        ${ro ? '' : `<div><button class="btn sm ghost" id="rs-reset">استعادة الافتراضي</button>${canEdit() ? ' <button class="btn sm secondary" id="rs-all">تطبيق على كل المجموعات</button>' : ''}</div>`}</div>
        <div class="muted" style="margin-bottom:.6rem">عدّلي النصوص كما تحبين. يمكن استخدام: {الأسبوع} {رقم الأسبوع} {المجموعة} {الدورة} {اسم التميز} {رمز التميز}، وفي سطر الطالبة: {الرقم} {الاسم} {الرموز}. يُحفظ عند الخروج من الخانة.</div>
        <div class="grid-2" style="gap:.2rem 1.2rem">
          ${rsField('title', 'عنوان التقرير')}${rsField('intro', 'مقدمة (تظهر تحت العنوان)', 'اتركيها فارغة إن لم تحتاجيها', true)}
          ${rsField('row', 'سطر كل طالبة')}${rsField('footer', 'خاتمة التقرير', 'اختياري', true)}
          ${rsField('empty_slot', 'رمز اللقاء الفارغ')}${rsField('followup', 'رمز الغياب التابع')}
          ${rsField('followup_label', 'اسم الغياب التابع في «رموز الدورة»')}${rsField('first_meeting', 'رمز أول لقاء مع المعلمة', 'اتركيه فارغًا ليُحذف من سطر الطالبة')}
          ${rsField('exc_title', 'عنوان المتميزات', '', true)}${rsField('exc_empty', 'نص عند عدم وجود متميزات')}
          ${rsField('legend_title', 'عنوان «رموز الدورة»')}${rsField('act_title', 'عنوان قائمة كل فعالية', 'يمكن استخدام {الفعالية} {رمز الفعالية}')}
          <div class="field"><label><input type="checkbox" data-rs="ar_digits" ${S.ar_digits ? 'checked' : ''} ${ro ? 'disabled' : ''}> ترقيم الطالبات بالأرقام العربية (١، ٢، ٣)</label></div>
        </div></div>
      <div class="card sg-basic" style="margin-top:1.2rem"><h2>⭐ الرموز الأساسية <small class="muted">(تدخل في التقرير)</small></h2>
        <div class="alert" style="margin-bottom:.6rem">👩‍🏫 يمكنك ربط كل رمز من رموز لقاء التلاوة بخيار من القائمة المنسدلة 1 لدى المعلمات: عندما تختار المعلمة هذا الخيار يظهر الرمز تلقائيًا هنا وفي التقرير (اللقاء الأول = اليوم الأول، واللقاء الثاني = اليوم الثاني، في الأسبوع الحالي للدورة حسب تاريخ بدايتها).</div>
        <div class="muted" style="margin-bottom:.6rem">تظهر في التقرير الأسبوعي وفي «رموز الدورة». أول رمز أساسي في كل قائمة هو أعلى تقييم (يُستخدم للتميز). اختاري «يُحسب غيابًا» لرموز الغياب، و«إنجاز ناقص» لرمز الإنجاز غير المكتمل.</div>
        <div class="grid-2">
          <div><h3>رموز لقاء التلاوة</h3><div data-kindlist="tilawa">${symRows('tilawa', true)}</div>${ro ? '' : '<button class="btn sm secondary" data-addsym="tilawa" data-basic="1">+ إضافة رمز</button>'}</div>
          <div><h3>رموز إنجاز البطاقة</h3><div data-kindlist="bataqa">${symRows('bataqa', true)}</div>${ro ? '' : '<button class="btn sm secondary" data-addsym="bataqa" data-basic="1">+ إضافة رمز</button>'}</div>
          <div><h3>رموز الفعاليات</h3><div class="muted" style="font-size:.85rem">تظهر بجانب اسم الطالبة وتستمر للأسابيع التالية حتى تُلغى، ولها قائمة في التقرير الأسبوعي. أي غياب يلغيها لذلك الأسبوع.</div><div data-kindlist="activity">${symRows('activity', true)}</div>${ro ? '' : '<button class="btn sm secondary" data-addsym="activity" data-basic="1">+ إضافة فعالية</button>'}</div>
          <div><h3>رمز التميز</h3><div class="muted" style="font-size:.85rem">يظهر أمام اسم الطالبة في التقرير الأسبوعي إذا حصلت على أعلى رمز في كل لقاءات الأسبوع${chlOn() ? ' (وحاليًا حسب التحدي)' : ''}.</div>
            <div class="sg-sym"><input class="sg-emoji" data-g="excellence_emoji" value="${esc(G.excellence_emoji)}" maxlength="8" ${ro ? 'disabled' : ''}><input data-g="excellence_label" value="${esc(G.excellence_label)}" maxlength="60" ${ro ? 'disabled' : ''}></div></div>
        </div>
        ${C() ? `<div class="sg-chl-box"><h3>🏆 رمز التحدي</h3>
          <label class="sg-switch"><input type="checkbox" data-g="challenge_enabled" ${G.challenge_enabled ? 'checked' : ''} ${ro ? 'disabled' : ''}> <b>تفعيل التحدي</b></label>
          <div class="sg-sym" data-symrow="${C().id}"><input class="sg-emoji" data-f="emoji" value="${esc(C().emoji)}" maxlength="8" ${ro ? 'disabled' : ''}><input data-f="label" value="${esc(C().label)}" maxlength="60" ${ro ? 'disabled' : ''}></div>
          <div class="sg-sym"><label>يظهر في:</label><select data-g="challenge_day" ${ro ? 'disabled' : ''}>${Array.from({ length: spw() }, (_, i) => `<option value="${i + 1}" ${G.challenge_day === i + 1 ? 'selected' : ''}>اليوم ${ordName(i + 1)}</option>`).join('')}${G.challenge_day > spw() ? `<option selected value="${G.challenge_day}">اليوم ${ordName(G.challenge_day)} (غير موجود)</option>` : ''}</select>
            <select data-g="challenge_kind" ${ro ? 'disabled' : ''}><option value="lqa" ${G.challenge_kind === 'lqa' ? 'selected' : ''}>مع لقاء التلاوة</option><option value="btq" ${G.challenge_kind === 'btq' ? 'selected' : ''}>مع إنجاز البطاقة (التقييم)</option></select></div>
          <div class="field" style="margin:.4rem 0 0"><label>التميز عند تفعيل التحدي</label><select data-g="excellence_rule" ${ro ? 'disabled' : ''}>
            <option value="challenge" ${G.excellence_rule !== 'both' ? 'selected' : ''}>من تنجز التحدي تأخذ التميز، ومن لا تنجزه يسقط عنها</option>
            <option value="both" ${G.excellence_rule === 'both' ? 'selected' : ''}>يلزم أعلى رمز في كل اللقاءات + إنجاز التحدي</option></select></div>
          <div class="muted" style="font-size:.85rem">عند التفعيل يظهر زر «${esc(C().label)}» لكل طالبة في اليوم المحدد من كل أسبوع.</div></div>` : ''}
      </div>
      <div class="card sg-nonbasic" style="margin-top:1.2rem"><h2>الرموز غير الأساسية <small class="muted">(للمتابعة فقط، لا تظهر في التقرير)</small></h2>
        <div class="muted" style="margin-bottom:.6rem">تظهر في صفحة المتابعة بإطار منقّط، ولا تظهر في التقرير الأسبوعي ولا في «رموز الدورة» (يظهر مكانها «—»). رموز الغياب منها تبقى محسوبة في تقرير الغيابات.</div>
        <div class="grid-2">
          <div><h3>لقاء التلاوة</h3><div data-kindlist-nb="tilawa">${symRows('tilawa', false)}</div>${ro ? '' : '<button class="btn sm secondary" data-addsym="tilawa" data-basic="0">+ إضافة رمز</button>'}</div>
          <div><h3>إنجاز البطاقة</h3><div data-kindlist-nb="bataqa">${symRows('bataqa', false)}</div>${ro ? '' : '<button class="btn sm secondary" data-addsym="bataqa" data-basic="0">+ إضافة رمز</button>'}</div>
          <div><h3>الفعاليات</h3><div data-kindlist-nb="activity">${symRows('activity', false)}</div>${ro ? '' : '<button class="btn sm secondary" data-addsym="activity" data-basic="0">+ إضافة فعالية</button>'}</div>
        </div></div>`;
  }

  async function openPicker() {
    const list = await rpc('sup_course_roster', { p_group: id });
    const inGroup = new Map(students.filter(s => s.student_id).map(s => [s.student_id, s]));
    const m = modal({ title: `اختيار الطالبات — ${courseName || 'الدورة'}`, wide: true, body: `
      <div class="filters"><div class="grow"><label>بحث</label><input type="search" id="pk-q" placeholder="اسم الطالبة"></div>
        <div><label>&nbsp;</label><label style="font-weight:500"><input type="checkbox" id="pk-all"> تحديد الظاهرات</label></div></div>
      <div class="table-wrap" style="max-height:55vh"><table><thead><tr><th></th><th>الطالبة</th><th>الرقم</th><th>المشاركة</th><th>تنبيه</th></tr></thead><tbody>
      ${list.map(r => `<tr data-pk="${r.student_id}" data-name="${esc(r.full_name)}"><td><input type="checkbox" data-pkc ${inGroup.has(r.student_id) ? 'checked' : ''}></td><td>${esc(r.full_name)}</td><td>${r.student_no}</td>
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
      getFieldOptions().catch(() => []), getSettings()]);
    if (!st) return toast('لا يمكن عرض بيانات هذه الطالبة', 'warn');
    const f1 = sets.teacher_field1_name || 'القائمة 1', f2 = sets.teacher_field2_name || 'القائمة 2';
    const chip = oid => optionChip(fopts.find(o => o.id === oid));
    const canWrite = canEdit() || isSupervisor();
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
      ${ev ? `<div class="section-title">${icon('star')} التقييم</div><dl class="kv"><dt>المقرر</dt><dd>${esc(ev.curriculum || '—')}</dd><dt>حالة التلاوة</dt><dd>${esc(ev.recitation_status || '—')}</dd>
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
    const R = roster(); const res = matchEntries(R.map(s => ({ name: s.full_name })), enr.map(e => ({ id: e.student_id, full_name: e.full_name })), [], new Set(), { threshold: 0.85 });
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
      if (b.dataset.week) { nav.week = +b.dataset.week; saveNav(); return draw(); }
      if (b.dataset.day) { nav.day = +b.dataset.day; saveNav(); return draw(); }
      if (b.dataset.tab) { nav.tab = b.dataset.tab; saveNav(); root.querySelectorAll('#sg-tabs [data-tab]').forEach(x => x.classList.toggle('active', x === b)); return drawPane(); }
      if (b.dataset.view) { nav.view = b.dataset.view; saveNav(); return drawTrack(); }
      if (b.dataset.tid && b.closest('.sg-ttabs')) { nav.tid = b.dataset.tid; nav.pid = null; saveNav(); return drawTrack(); }
      if (b.dataset.pid && b.closest('.sg-ptabs')) { nav.pid = b.dataset.pid; saveNav(); return drawTrack(); }
      if (b.id === 'daily') return openDaily();
      if (b.id === 'incomplete') return openIncomplete();
      if (b.hasAttribute('data-copy')) return copyText(b.closest('.sg-out').querySelector('textarea').value);
      const row = b.closest('.sg-row');
      if (row && (b.dataset.sym || b.dataset.act)) {
        const sid = row.dataset.sid; row.classList.add('busy');
        if (b.dataset.sym) await setMark(sid, nav.week, nav.day, b.dataset.kind, b.dataset.sym); else await toggleAct(sid, b.dataset.act, nav.week);
        const idx = row.querySelector('.sg-idx').textContent; row.outerHTML = rowHtml(sid, idx); return;
      }
      // الإعداد
      if (b.id === 'pick') return await openPicker();
      if (b.dataset.unpick) {
        const st = stById.get(b.dataset.unpick); const used = marks.filter(m => m.sup_student_id === st.id).length;
        if (!(await confirmDialog(`إزالة «${st.full_name}» من المجموعة${used ? ` مع ${used} رمز في متابعتها` : ''}؟`, { danger: true, confirmText: 'إزالة' }))) return;
        await run(sb.from('sup_students').delete().eq('id', st.id)); students = students.filter(x => x.id !== st.id); marks = marks.filter(m => m.sup_student_id !== st.id); build(); toast('تمت الإزالة'); return drawSetup();
      }
      if (b.id === 'rs-reset') {
        if (!(await confirmDialog('استعادة نصوص التقرير الافتراضية لهذه المجموعة؟'))) return;
        await run(sb.from('sup_groups').update({ report_settings: {} }).eq('id', id)); G.report_settings = {}; toast('تمت الاستعادة'); return drawSetup();
      }
      if (b.id === 'rs-all') {
        if (!(await confirmDialog('تطبيق إعدادات التقرير الأسبوعي لهذه المجموعة على كل المجموعات الأخرى؟'))) return;
        const n = await rpc('sup_apply_report_settings', { p_from: id }); return toast(`طُبّقت على ${n} مجموعة`);
      }
      if (b.dataset.addsym) {
        const kind = b.dataset.addsym, basic = b.dataset.basic !== '0'; const list = syms.filter(s => s.kind === kind);
        syms.push(await run(sb.from('sup_symbols').insert({ group_id: id, kind, emoji: '⭐', label: kind === 'activity' ? 'فعالية جديدة' : 'رمز جديد', is_basic: basic, exclude_from_report: !basic, sort_order: (list.at(-1)?.sort_order || 0) + 1 }).select().single()));
        build(); return drawSetup();
      }
      const sEl = b.closest('[data-symrow]');
      if (sEl && b.hasAttribute('data-up')) {
        const s = symById.get(sEl.dataset.symrow); const list = syms.filter(x => x.kind === s.kind && (x.is_basic !== false) === (s.is_basic !== false)); const i = list.indexOf(s); if (i < 1) return;
        const a = list[i - 1]; let so = a.sort_order; if (so === s.sort_order) so = s.sort_order - 1;
        await run(sb.from('sup_symbols').update({ sort_order: s.sort_order }).eq('id', a.id)); await run(sb.from('sup_symbols').update({ sort_order: so }).eq('id', s.id));
        a.sort_order = s.sort_order; s.sort_order = so; build(); return drawSetup();
      }
      if (sEl && b.hasAttribute('data-move')) {
        const s = symById.get(sEl.dataset.symrow); const nb = s.is_basic === false;
        await run(sb.from('sup_symbols').update({ is_basic: nb, exclude_from_report: !nb }).eq('id', s.id)); s.is_basic = nb; s.exclude_from_report = !nb;
        toast(nb ? 'نُقل إلى الرموز الأساسية' : 'نُقل إلى الرموز غير الأساسية'); return drawSetup();
      }
      if (sEl && b.hasAttribute('data-symdel')) {
        const s = symById.get(sEl.dataset.symrow);
        const used = s.kind === 'activity' ? acts.filter(a => a.activity_id === s.id).length : marks.filter(m => m.symbol_id === s.id).length;
        if (!(await confirmDialog(`حذف الرمز «${s.emoji} ${s.label}»؟${used ? ` استُخدم ${used} مرة، وسيُحذف من المتابعة أيضًا.` : ''}`, { danger: true, confirmText: 'حذف', requireText: used ? 'حذف' : null }))) return;
        await run(sb.from('sup_symbols').delete().eq('id', s.id));
        syms = syms.filter(x => x.id !== s.id); marks = marks.filter(m => m.symbol_id !== s.id); acts = acts.filter(a => a.activity_id !== s.id); build(); toast('تم الحذف'); return drawSetup();
      }
      if (b.id === 'link') { b.disabled = true; return await linkStudents(); }
      if (b.dataset.info) { e.preventDefault(); return await openStudentInfo(b.dataset.info); }
    } catch (err) { toastError(err); try { await load(); drawPane(); } catch {} }
  });

  root.addEventListener('change', async e => {
    const t = e.target;
    try {
      if (t.dataset.rs) {
        const next = { ...(G.report_settings || {}), [t.dataset.rs]: t.type === 'checkbox' ? t.checked : t.value };
        await run(sb.from('sup_groups').update({ report_settings: next }).eq('id', id)); G.report_settings = next; return toast('تم الحفظ');
      }
      if (t.closest('[data-seat]')) { const sid = t.closest('[data-seat]').dataset.seat; await run(sb.from('sup_students').update({ seat_flag: t.checked }).eq('id', sid)); stById.get(sid).seat_flag = t.checked; return toast('تم الحفظ'); }
      const sEl = t.closest('[data-symrow]');
      if (sEl && t.dataset.f) {
        let v = t.type === 'checkbox' ? t.checked : t.value.trim(); if (t.dataset.f === 'linked_option_id' && !v) v = null;
        if (v === '' && t.dataset.f === 'emoji') return toast('الرمز لا يكون فارغًا', 'warn');
        await run(sb.from('sup_symbols').update({ [t.dataset.f]: v }).eq('id', sEl.dataset.symrow)); symById.get(sEl.dataset.symrow)[t.dataset.f] = v; return toast('تم الحفظ');
      }
      if (t.dataset.g) {
        let v = t.type === 'checkbox' ? t.checked : t.value.trim();
        if (t.dataset.g === 'challenge_day') v = +v;
        if (t.type === 'number') { v = parseInt(String(v).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10); if (!(v >= +t.min && v <= +t.max)) return toast(`أدخلي رقمًا بين ${t.min} و${t.max}`, 'warn'); }
        await run(sb.from('sup_groups').update({ [t.dataset.g]: v }).eq('id', id)); G[t.dataset.g] = v; toast('تم الحفظ');
        if (t.type === 'number') draw();
        else if (t.dataset.g.startsWith('challenge') || t.dataset.g === 'excellence_rule') drawSetup();
      }
    } catch (err) { toastError(err); }
  });

  await load();
  draw();
}
