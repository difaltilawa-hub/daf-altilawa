// إدراج تقارير الدورات القديمة كنصوص: يقرأ الأسماء والرموز ويملأ خانات المتابعة لأسبوع محدد
import { sb, run, rpc, fetchAll, getCourses, isAdmin, canEdit, canOpen } from '../db.js';
import { esc, options, toast, toastError, confirmDialog, arCompare } from '../ui.js';
import { matchKey, plainName, matchEntries } from '../normalize.js';
import { studentsText } from '../bycourse.js';
import { unhideMissing, resetMissing } from '../missing.js';
import { isHoliday, HOLIDAY } from '../holidays.js';
import { syncTeachers } from '../teachersync.js';
import { isWithdrawn, withdrawStudent } from '../withdrawn.js';

const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر'];
const KIND_SYM = { lqa: 'tilawa', btq: 'bataqa', chl: 'challenge' };
const KIND_LABEL = { lqa: 'تلاوة', btq: 'بطاقة', chl: 'تحدي' };
const MEANINGS = { normal: 'عادي (حضرت)', absence: 'يُحسب غيابًا', incomplete: 'إنجاز ناقص' };
const EMPTY_TOKENS = new Set(['—', '-', '–', '_']);
const SYM_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{So}]/u;
const tokKey = t => t.replace(/[\uFE0E\uFE0F]/g, '');
const cleanName = s => plainName(s).replace(/ـ/g, '').replace(/[*_:•.\-–—]+$/g, '').replace(/\s+/g, ' ').trim();
const slotLabel = s => `${KIND_LABEL[s.k]} ${s.d}`;
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ar', { granularity: 'grapheme' }) : null;
const graphemes = s => seg ? [...seg.segment(s)].map(x => x.segment) : [...s];

/** يقرأ سطرًا: «12. اسم الطالبة💧💕💧⛲️» أو «١. الاسم : 🌸 ⚪ — —» */
export function parseLine(line) {
  let s = line.replace(/^\s*[\d٠-٩]+\s*[.)\-ـ:]*\s*/, '').trim();
  if (!s) return null;
  const g = graphemes(s);
  const start = Math.max(0, g.findIndex(x => /\p{L}/u.test(x))); // إيموجي قبل الاسم يُهمل
  let i = g.findIndex((x, j) => j > start && (SYM_RE.test(x) || EMPTY_TOKENS.has(x)));
  if (i < 0) i = g.length;
  const name = cleanName(g.slice(start, i).join(''));
  const tokens = g.slice(i).filter(x => SYM_RE.test(x) || EMPTY_TOKENS.has(x));
  return name.length >= 2 ? { name, tokens } : null;
}
export function parseReport(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let week = null; const rows = [], weeks = new Set();
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    if (/^\*|تقرير|:\*?$/.test(l) && !/^[\d٠-٩]+\s*[.)]/.test(l)) { // سطر العنوان
      const hit = ORD.map((o, k) => [o, k]).sort((a, b) => b[0].length - a[0].length).find(([o]) => l.includes('الأسبوع ' + o) || l.includes('الاسبوع ' + o));
      if (hit) week = hit[1] + 1; else { const n = l.match(/الأسبوع\s*([\d٠-٩]+)/); if (n) week = +n[1].replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
      if (week) weeks.add(week); continue;
    }
    const r = parseLine(l); if (r) rows.push(r);
  }
  return { week, weeks: [...weeks], rows };
}

const ALL = '*'; // كل مجموعات الدورة: الموقع يوزّع الأسماء على مجموعاتها (تحديث 045)

export async function render(el, { query }) {
  if (!canEdit('old_reports')) { el.innerHTML = '<div class="alert err">إدراج التقارير القديمة ليس ضمن صلاحيات حسابك.</div>'; return; }
  const admin = isAdmin(); // الرموز نفسها تعدّلها الإدارة فقط (تحديث 046)
  const courses = await getCourses();
  const groups = (await run(sb.from('sup_groups').select('*').order('created_at'))).filter(g => g.kind !== 'absence');
  const st = { course: query.course || '', group: query.group || '', week: 1, text: '', parsed: null };
  // X = كل مجموعات الدورة، وCX = المجموعات التي يُدرج فيها الآن (واحدة، أو كلها). لكل مجموعة: { G, syms, supSt, layout }
  let X = [], CX = [], roster = [], picks = new Map(), gpicks = new Map();
  // ما اختارته بيدها في المعاينة: سطر ← { 'lqa1': رمز المجموعة، أو '' = فارغة } (تحديث 047)
  let edits = new Map();
  let leave = new Set(); // من علّمتها «منسحبة» قبل الحفظ (تحديث 048)
  // المحفوظ في المتابعة لهذا الأسبوع: يظهر باهتًا في الخانة التي ليس لها رمز في التقرير، ولا يمسحه الحفظ
  let saved = { key: '', map: new Map() };
  const savedKey = () => `${st.course}|${st.group}|${st.week}`;
  const all = () => st.group === ALL;

  el.innerHTML = `
    <div class="page-head"><div><h1>📥 إدراج تقارير الدورات القديمة</h1><div class="sub">الصقي نص التقرير الأسبوعي كما هو، فيقرأ الموقع الأسماء والرموز ويملأ خانات المتابعة لذلك الأسبوع</div></div>
      ${admin ? '<div class="actions"><a class="btn ghost" href="#/settings?tab=courseSetup">⚙️ الإعدادات</a></div>' : ''}</div>
    <div class="card">
      <div class="filters">
        <div><label>الدورة</label><select id="ir-course">${options([...courses].reverse(), st.course, { empty: '— اختاري الدورة —' })}</select></div>
        <div class="grow"><label>المجموعة</label><select id="ir-group"></select></div>
        <div><label>الأسبوع</label><select id="ir-week"></select></div>
      </div>
      <div id="ir-setup"></div>
    </div>
    <div id="ir-work"></div>`;
  const $ = s => el.querySelector(s);

  const courseGroups = () => groups.filter(g => g.course_id === st.course);
  const drawGroups = () => {
    const gs = courseGroups(), many = gs.length > 1;
    if (!(many && all()) && !gs.some(g => g.id === st.group)) st.group = many ? ALL : gs[0]?.id || '';
    $('#ir-group').innerHTML = gs.length ? (many ? `<option value="${ALL}" ${all() ? 'selected' : ''}>كل المجموعات (الموقع يوزّع الأسماء)</option>` : '') + options(gs, st.group) : '<option value="">لا توجد مجموعات لهذه الدورة</option>';
  };
  let turn = 0;
  async function loadGroup() {
    const mine = ++turn, gs = courseGroups();
    picks = new Map(); gpicks = new Map(); edits = new Map(); leave = new Set(); X = []; CX = [];
    if (!gs.length) { $('#ir-week').innerHTML = ''; $('#ir-setup').innerHTML = st.course ? `<div class="alert warn" style="margin-top:.8rem">لا توجد مجموعة متابعة لهذه الدورة. ${canEdit('groups') ? `أنشئيها أولًا من <a href="#/supervision?all=1">المشرفات والمتابعة</a> (اختاري الدورة نفسها وعدد الأسابيع)، ثم ارجعي هنا.` : 'اطلبي من المديرة إضافتها أولًا، ثم ارجعي هنا.'}</div>` : ''; $('#ir-work').innerHTML = ''; return; }
    const [r, list] = await Promise.all([
      fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status').eq('course_id', st.course)),
      Promise.all(gs.map(async G => {
        const [syms, supSt] = await Promise.all([run(sb.from('sup_symbols').select('*').eq('group_id', G.id).order('sort_order')), fetchAll(() => sb.from('sup_students').select('*').eq('group_id', G.id).order('id'))]);
        const L = G.import_layout || {}, slots = []; for (let d = 1; d <= (G.sessions_per_week || 2); d++) slots.push({ k: 'lqa', d }, { k: 'btq', d });
        return { G, syms, supSt, layout: { slots: L.slots?.length ? L.slots : slots, rules: L.rules || {}, alias: L.alias || {}, pending: L.pending || [] } };
      }))]);
    if (mine !== turn) return; // اختارت دورة أو مجموعة أخرى أثناء التحميل
    roster = r.sort((a, b) => arCompare(a.full_name, b.full_name)); X = list; CX = all() ? X : X.filter(c => c.G.id === st.group);
    const W = Math.min(...CX.map(c => c.G.total_weeks || 5)); if (st.week > W) st.week = 1;
    $('#ir-week').innerHTML = Array.from({ length: W }, (_, i) => `<option value="${i + 1}" ${i + 1 === st.week ? 'selected' : ''}>الأسبوع ${i + 1}</option>`).join('');
    drawSetup(); drawWork();
  }
  const liveSyms = c => c.syms.some(s => s.master_id) ? c.syms.filter(s => s.master_id) : c.syms;
  /** مجموعات الطالبة في هذه الدورة */
  const groupsOf = sid => { if (!sid) return []; const e = roster.find(x => x.student_id === sid), k = e && matchKey(plainName(e.full_name)); return X.filter(c => c.supSt.some(s => s.student_id ? s.student_id === sid : s.norm_name === k)); };

  // المعاني التي اعتُمدت سابقًا للمجموعة، ليمكن تغييرها
  function savedMeanings({ layout, syms }) {
    const T = { ignore: 'يُتجاهل', empty: 'خانة فارغة بدون تنبيه', skip: 'تُترك خاناته فارغة للتعبئة' };
    const item = (from, k, txt) => { const [kind, key] = k.includes('|') ? k.split('|') : ['', k]; return `<span class="badge grey">${esc(key)}${kind ? ` <small>(${KIND_LABEL[kind]})</small>` : ''} ← ${txt} <button type="button" class="btn sm ghost" style="padding:0 .35rem;min-height:0" data-unmean="${from}" data-k="${esc(k)}" title="تغيير المعنى" aria-label="تغيير معنى ${esc(key)}">✕</button></span>`; };
    const list = [...Object.entries(layout.rules).map(([k, v]) => item('rules', k, T[v] || esc(v))),
      ...Object.entries(layout.alias).map(([k, v]) => { const s = syms.find(x => x.id === v); return s ? item('alias', k, `نفس ${esc(s.emoji)} ${esc(s.label)}`) : ''; })].filter(Boolean);
    return list.length ? `<div class="ir-box"><b>معاني اعتمدتِها سابقًا</b> <small class="muted">(اضغطي ✕ ليسألك الموقع عن الرمز من جديد)</small><div class="ir-legend">${list.join(' ')}</div></div>` : '';
  }

  const openSetups = new Set();
  function drawSetup() {
    const box = $('#ir-setup');
    const sync = '<div style="margin:.8rem 0"><button class="btn sm secondary" id="ir-sync">🔄 مزامنة تقييم التلاوة مع صفحات المعلمات</button> <small class="muted">ينتقل وحده عند الحفظ، والزر يوضح ما لم ينتقل وسببه</small></div>';
    box.innerHTML = sync + (all() ? `<div class="muted" style="margin:.8rem 0 .4rem">يوزّع الموقع كل طالبة على مجموعتها المسجّلة في هذه الدورة، ويستخدم رموز مجموعتها وترتيب خاناتها. افتحي المجموعة لمراجعة رموزها وترتيبها:</div>
      ${CX.map(c => `<details class="ir-box" data-setup="${c.G.id}" ${openSetups.has(c.G.id) ? 'open' : ''}><summary style="cursor:pointer"><b>${esc(c.G.name)}</b> <small class="muted">${studentsText(c.supSt.length)}</small></summary><div></div></details>`).join('')}` : `<div data-setup="${CX[0].G.id}"><div></div></div>`);
    box.querySelector('#ir-sync').addEventListener('click', async e => { const b = e.currentTarget; b.disabled = true; try { await syncTeachers(CX.map(c => c.G)); } catch (err) { toastError(err); } b.disabled = false; });
    for (const c of CX) { const d = box.querySelector(`[data-setup="${c.G.id}"]`); setupOne(c, d.querySelector(':scope > div')); d.addEventListener('toggle', () => d.open ? openSetups.add(c.G.id) : openSetups.delete(c.G.id)); }
  }
  function setupOne(c, box) {
    const { G, layout } = c, opts = [];
    for (let d = 1; d <= Math.max(G.sessions_per_week || 2, 3); d++) for (const k of ['lqa', 'btq']) opts.push({ id: k + d, name: `${KIND_LABEL[k]} — اللقاء ${d}` });
    opts.push({ id: 'chl' + (G.challenge_day || 2), name: 'تحدي' });
    const id = x => all() ? `data-b="${x}"` : `data-b="${x}" id="${x}"`;
    box.innerHTML = `
      <div class="ir-box">
        <div><b>رموز هذه المجموعة:</b> ${G.own_symbols ? `<span class="badge ok">رموز خاصة بهذه الدورة</span> لا تتأثر برموز الإدارة ولا تؤثر على الدورات الأخرى.${admin ? ` <a class="btn sm ghost" href="#/settings?tab=symbols&group=${G.id}">✏️ تعديل رموزها</a>` : ''}` : `<span class="badge info">${G.symbols_course_id ? 'رموز الدورة' : 'الرموز العامة'}</span>${!admin ? '' : ` <button class="btn sm secondary" ${id('ir-own')}>جعل رموز هذه الدورة خاصة بها</button> <button class="btn sm ghost" ${id('ir-own-empty')}>خاصة وتبدأ فاضية</button> <small class="muted">(للدورات القديمة التي كانت لها رموز مختلفة)</small>`}`}</div>
        <div class="ir-legend">${liveSyms(c).filter(s => s.kind !== 'activity').map(s => `<span class="badge grey" title="${esc(s.label)}">${esc(s.emoji)} ${esc(s.label)} <small>(${s.kind === 'tilawa' ? 'تلاوة' : s.kind === 'bataqa' ? 'بطاقة' : 'تحدي'})</small></span>`).join(' ')}</div>
      </div>
      <div class="ir-box"><b>ترتيب الخانات في سطر التقرير</b> <small class="muted">(من اليمين بعد الاسم)</small>
        <div class="ir-slots">${layout.slots.map((s, i) => `<span class="ir-slot"><small>${i + 1}</small><select data-slot="${i}">${options(opts, s.k + s.d)}</select></span>`).join('')}
          <button class="btn sm ghost" ${id('ir-add-slot')}>＋ خانة</button>${layout.slots.length > 1 ? `<button class="btn sm ghost" ${id('ir-del-slot')}>－ خانة</button>` : ''}${all() ? ' <button class="btn sm secondary" data-b="ir-same">نفس الترتيب لكل المجموعات</button>' : ''}</div>
        <div class="muted" style="font-size:.82rem">مثال: «💧💕💧⛲️» = تلاوة 1، بطاقة 1، تلاوة 2، والرمز ⛲️ (متميزة) اجعليه «يُتجاهل».</div></div>${savedMeanings(c)}`;
    const on = (x, fn) => box.querySelector(`[data-b="${x}"]`)?.addEventListener('click', fn), redraw = () => { drawSetup(); drawWork(); };
    const makeOwn = async empty => {
      if (!(await confirmDialog(`ستصير رموز «${G.name}» خاصة بها${empty ? '، وتبدأ فاضية (تُحذف الرموز غير المستخدمة)، وتضيفين رموزها بنفسك' : ': تبقى نسخة من الرموز الحالية، وتضيفين عليها رموز الدورة القديمة'}. تعديل رموز الإدارة لاحقًا لن يغيّرها. متابعة؟`, { confirmText: 'نعم' }))) return;
      try { await run(sb.rpc('sup_make_own_symbols', { p_group: G.id, p_empty: empty })); G.own_symbols = true; c.syms = await run(sb.from('sup_symbols').select('*').eq('group_id', G.id).order('sort_order')); toast('صارت رموز هذه الدورة خاصة بها'); redraw(); } catch (err) { toastError(err); }
    };
    on('ir-own', () => makeOwn(false)); on('ir-own-empty', () => makeOwn(true));
    box.querySelectorAll('[data-slot]').forEach(x => x.addEventListener('change', () => { const v = x.value; layout.slots[+x.dataset.slot] = { k: v.slice(0, 3), d: +v.slice(3) }; drawWork(); }));
    on('ir-add-slot', () => { layout.slots.push({ k: 'lqa', d: 1 }); redraw(); });
    on('ir-del-slot', () => { layout.slots.pop(); redraw(); });
    on('ir-same', () => { for (const o of CX) if (o !== c) o.layout.slots = layout.slots.map(s => ({ ...s })); toast('صار الترتيب واحدًا لكل المجموعات'); redraw(); });
    box.querySelectorAll('[data-unmean]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; try { delete layout[b.dataset.unmean][b.dataset.k]; await saveLayout(c); redraw(); } catch (err) { b.disabled = false; toastError(err); } }));
  }

  // يحدد معنى رمز في خانة: رمز مسجّل | خانة فارغة | تُترك للتعبئة لاحقًا | يُتجاهل | غير معروف
  const resolve = (c, tok, slot) => {
    const { layout, syms } = c, key = tokKey(tok);
    if (EMPTY_TOKENS.has(tok)) return { type: 'empty' };
    const rule = layout.rules[key];
    if (rule === 'ignore') return { type: 'ignore' };
    if (rule === 'empty') return { type: 'empty' };
    if (!slot) return { type: 'extra' };
    const al = layout.alias[slot.k + '|' + key]; const bySym = al && syms.find(s => s.id === al);
    if (bySym) return { type: 'sym', sym: bySym };
    const s = liveSyms(c).find(x => x.kind === KIND_SYM[slot.k] && tokKey(x.emoji) === key) || syms.find(x => x.kind === KIND_SYM[slot.k] && tokKey(x.emoji) === key);
    if (!s && layout.rules[slot.k + '|' + key] === 'skip') return { type: 'skip' };
    return s ? { type: 'sym', sym: s } : { type: 'unknown', key, tok, kind: slot.k };
  };
  // آخر لقاء في الدورة بدون بطاقة: تُحذف خانة بطاقة آخر يوم في آخر أسبوع. ولقاء الإجازة الرسمية ليس له خانات (تحديث 054)
  const lastWeek = G => st.week === (G.total_weeks || 0);
  const activeSlots = ({ G, layout }) => layout.slots.filter(x => !isHoliday(G, st.week, x.d) && !(lastWeek(G) && x.k === 'btq' && x.d === (G.sessions_per_week || 2)));
  const assign = (c, tokens) => {
    const out = [], dropped = []; let i = 0; const extra = []; const SL = activeSlots(c);
    for (const t of tokens) {
      const pre = resolve(c, t, null); if (pre.type === 'ignore') { dropped.push(tokKey(t)); continue; }
      const slot = SL[i]; if (!slot) { extra.push(t); continue; }
      out.push({ slot, tok: t, r: resolve(c, t, slot) }); i++;
    }
    return { cells: out, extra, dropped: out.length < SL.length ? dropped : [] }; // dropped: رموز «تُتجاهل» وبقيت بعدها خانات فارغة
  };

  async function loadSaved() {
    const key = savedKey(), rows = await fetchAll(() => sb.from('sup_marks').select('id, sup_student_id, day_no, kind, symbol_id, source').in('group_id', CX.map(c => c.G.id)).eq('week_no', st.week).order('id'));
    if (key === savedKey()) saved = { key, map: new Map(rows.map(m => [`${m.sup_student_id}|${m.kind}${m.day_no}`, m])) };
  }
  /** رمز محفوظ من قبل سيبقى بعد هذا الحفظ */
  function savedSym(r, slot, x) {
    if (saved.key !== savedKey() || (x && x.r.type !== 'skip')) return null;
    const sid = picks.get(r.i), e = roster.find(y => y.student_id === sid); if (!e) return null;
    const ss = r.c.supSt.find(y => y.student_id === sid) || r.c.supSt.find(y => !y.student_id && y.norm_name === matchKey(plainName(e.full_name)));
    const m = ss && saved.map.get(`${ss.id}|${slot.k}${slot.d}`);
    return m && !(x && m.source === 'import') ? r.c.syms.find(y => y.id === m.symbol_id) || null : null;
  }
  /** يضع اختياراتها اليدوية فوق ما قُرئ من التقرير */
  function applyEdits(r) {
    const e = edits.get(r.i); if (!e || !r.c) return r;
    activeSlots(r.c).forEach((slot, si) => {
      const v = e[slot.k + slot.d]; if (v === undefined) return;
      const sym = v && r.c.syms.find(x => x.id === v); if (v && !sym) return;
      r.cells[si] = { slot, tok: r.cells[si]?.tok, edited: true, r: sym ? { type: 'sym', sym } : { type: 'empty' } };
    });
    return r;
  }
  /** خانة في المعاينة: زر يفتح قائمة رموز المجموعة */
  function cellHtml(r, si) {
    const slot = activeSlots(r.c)[si], c = r.cells[si], t = c?.r.type, old = savedSym(r, slot, c);
    const face = old ? `<span style="opacity:.5">${esc(old.emoji)}</span>` : !c ? '—' : t === 'sym' ? esc(c.r.sym.emoji) : t === 'skip' ? `⏳ ${esc(c.tok)}` : t === 'empty' ? '▫' : `${esc(c.tok)} ?`;
    const name = old ? `${old.label} (محفوظ من قبل ويبقى)` : !c ? 'فارغة' : t === 'sym' ? c.r.sym.label : t === 'skip' ? 'تُترك فارغة للتعبئة لاحقًا' : t === 'empty' ? 'خانة فارغة' : 'رمز غير معروف';
    const look = t === 'sym' || old ? `border:1px ${c?.edited ? 'solid var(--rose-600)' : 'solid transparent'};background:none` : t === 'unknown' ? 'border:1px dashed var(--rose-600);background:var(--err-bg)' : t === 'skip' ? 'border:1px dashed var(--rose-200);background:var(--warn-bg)' : 'border:1px dashed var(--rose-200);background:#fff;color:var(--rose-700)';
    return `<button type="button" data-cell="${slot.k + slot.d}" style="min-width:44px;min-height:36px;border-radius:10px;padding:.15rem .45rem;font:inherit;cursor:pointer;${look}" title="${esc(name)}${c?.edited ? ' (اختيارك)' : ''} — اضغطي للاختيار" aria-label="${esc(`${r.name}، ${slotLabel(slot)}: ${name}`)}">${face}</button>`;
  }
  /** قائمة اختيار رمز الخانة مكان الزر */
  function openCell(btn, r) {
    const key = btn.dataset.cell, si = activeSlots(r.c).findIndex(x => x.k + x.d === key), kind = KIND_SYM[key.slice(0, 3)], cur = r.cells[si], list = liveSyms(r.c).filter(x => x.kind === kind);
    if (cur?.r.type === 'sym' && !list.includes(cur.r.sym)) list.push(cur.r.sym);
    const sel = document.createElement('select'); sel.dataset.cellPick = key; sel.style.minWidth = '130px'; sel.setAttribute('aria-label', btn.getAttribute('aria-label'));
    sel.innerHTML = `<option value="" disabled ${cur?.r.type === 'sym' ? '' : 'selected'}>اختاري…</option>${list.map(x => `<option value="${x.id}" ${cur?.r.sym === x ? 'selected' : ''}>${esc(x.emoji)} ${esc(x.label)}</option>`).join('')}<option value="blank">▫ خانة فارغة</option>${cur?.edited ? '<option value="undo">↺ كما في التقرير</option>' : ''}`;
    let done = false; const close = () => { if (done) return; done = true; if (sel.isConnected) sel.replaceWith(btn); };
    sel.addEventListener('change', () => {
      done = true; const e = { ...edits.get(r.i) };
      if (sel.value === 'undo') delete e[key]; else e[key] = sel.value === 'blank' ? '' : sel.value;
      Object.keys(e).length ? edits.set(r.i, e) : edits.delete(r.i);
      drawResult(); $(`.ir-prev tr[data-i="${r.i}"] [data-cell="${key}"]`)?.focus({ preventScroll: true });
    });
    sel.addEventListener('blur', close);
    sel.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); btn.focus(); } });
    btn.replaceWith(sel); sel.focus({ preventScroll: true });
    try { sel.showPicker(); } catch { /* متصفح قديم: تفتح بضغطة ثانية */ }
  }

  const enrolled = sid => roster.find(x => x.student_id === sid);
  /** من أي لقاء تنسحب: بعد آخر لقاء حضرته في السطر، أو من أول الأسبوع إذا لم تحضر شيئًا */
  function leavePoint(r) {
    const last = Math.max(0, ...(r?.cells || []).filter(x => x?.r.type === 'sym' && x.r.sym.meaning !== 'absence').map(x => x.slot.d)), spw = r?.c?.G.sessions_per_week || 2;
    return last >= spw ? { w: st.week + 1, d: 1 } : { w: st.week, d: last + 1 };
  }
  const pointText = p => p.w > st.week ? `بعد الأسبوع ${st.week}` : `من الأسبوع ${p.w}، اليوم ${p.d}`;
  /** طالبات المجموعات التي في التقرير ولم ترد أسماؤهن فيه: [{ sid, name, c }]، ومن ليست في أي مجموعة إذا كان الإدراج لكل المجموعات */
  function missingOf(rows) {
    const here = new Set(rows.map(r => picks.get(r.i)).filter(Boolean)), out = new Map(), used = new Set(all() ? rows.map(r => r.c).filter(Boolean) : CX);
    const byName = new Map(roster.map(e => [matchKey(plainName(e.full_name)), e.student_id])), grouped = new Set();
    for (const c of X) for (const s of c.supSt) {
      const sid = s.student_id || byName.get(s.norm_name), e = sid && enrolled(sid); if (!e) continue;
      grouped.add(sid);
      if (used.has(c) && !here.has(sid) && !isWithdrawn(e) && !out.has(sid)) out.set(sid, { sid, name: plainName(e.full_name), c });
    }
    const list = [...out.values()].sort((a, b) => X.indexOf(a.c) - X.indexOf(b.c) || arCompare(a.name, b.name));
    if (CX.length === X.length) for (const e of roster) if (!grouped.has(e.student_id) && !here.has(e.student_id) && !isWithdrawn(e)) list.push({ sid: e.student_id, name: plainName(e.full_name), c: null });
    return list;
  }
  function missingHtml(list) {
    if (!list.length) return '';
    return `<details class="ir-box" id="ir-absent" ${list.length > 15 ? '' : 'open'} style="margin-top:1rem"><summary style="cursor:pointer"><b>أسماء غير موجودة في التقرير (${list.length})</b></summary>
      <div class="muted" style="margin:.4rem 0">«تجاهل»: يبقى سطرها فارغًا في مجموعة المشرفة، وتعبّينه يدويًا أو تسجّلين انسحابها لاحقًا. «منسحبة»: تنحسب منسحبة من الأسبوع ${st.week}، وما قبله يبقى. إذا كان اسمها مكتوبًا بشكل مختلف، فاختاريها في سطرها بالأعلى.</div>
      <div class="table-wrap"><table><thead><tr><th>الطالبة</th><th>المجموعة</th><th></th></tr></thead><tbody>${list.map(x => `<tr data-gone="${x.sid}"><td>${esc(x.name)}</td><td>${x.c ? esc(x.c.G.name) : '<span class="muted">ليست في أي مجموعة</span>'}</td>
        <td><select data-miss-act aria-label="${esc('ماذا نفعل مع ' + x.name)}"><option value="">تجاهل</option><option value="out" ${leave.has(x.sid) ? 'selected' : ''}>🚪 منسحبة</option></select></td></tr>`).join('')}</tbody></table></div></details>`;
  }

  function drawWork() {
    if (!CX.length) return;
    const p = st.parsed;
    $('#ir-work').innerHTML = `<div class="card">
      <div class="field"><label>نص التقرير</label><textarea id="ir-text" rows="10" placeholder="${all() ? 'الصقي هنا أسماء كل المجموعات مع رموزها لأسبوع واحد' : 'الصقي هنا نص التقرير الأسبوعي كما هو'}">${esc(st.text)}</textarea></div>
      <button class="btn" id="ir-parse">قراءة التقرير</button>${p?.week ? ` <span class="muted">قرأت من العنوان: الأسبوع ${p.week}</span>` : ''}
      <div id="ir-res"></div></div>`;
    $('#ir-text').addEventListener('input', e => { st.text = e.target.value; });
    $('#ir-parse').onclick = () => { st.text = $('#ir-text').value; st.parsed = parseReport(st.text); if (st.parsed.week && st.parsed.week <= $('#ir-week').options.length) { st.week = st.parsed.week; $('#ir-week').value = st.week; } picks = new Map(); gpicks = new Map(); edits = new Map(); leave = new Set(); drawWork(); };
    if (p) drawResult();
  }

  function drawResult() {
    const p = st.parsed; const box = $('#ir-res');
    if (saved.key !== savedKey()) { const k = savedKey(); loadSaved().then(() => { if (k === savedKey() && saved.key === k && st.parsed === p && $('#ir-res')) drawResult(); }).catch(toastError); }
    // ما اختارته لمعاني الرموز ولم تعتمده بعد يبقى عند إعادة الرسم
    const keep = new Map([...box.querySelectorAll('.ir-unk tr[data-unk]')].map(tr => [tr.dataset.unk, ['[data-act]', '[data-label]', '[data-meaning]'].map(q => [q, tr.querySelector(q)?.value])]));
    if (!p.rows.length) { box.innerHTML = '<div class="alert warn" style="margin-top:.8rem">لم أجد أسطرًا فيها اسم ورموز.</div>'; return; }
    if (p.weeks.length > 1) { box.innerHTML = `<div class="alert warn" id="ir-weeks" style="margin-top:.8rem">في النص تقارير لأكثر من أسبوع (${p.weeks.join('، ')}). الصقي كل أسبوع لوحده حتى لا تختلط الرموز.</div>`; return; }
    const pool = roster.map(r => ({ id: r.student_id, full_name: cleanName(r.full_name), raw: r.full_name }));
    const m = matchEntries(p.rows.map(r => ({ name: r.name })), pool);
    const away = []; // مجموعة واحدة مختارة: أسماء مسجّلة في مجموعات أخرى فقط، فلا تُضاف هنا إلا باختيارها
    const rows = p.rows.map((r, i) => {
      const mm = m[i], guess = mm.kind === 'match' ? mm.student.id : mm.kind === 'review' ? mm.candidates[0].student.id : '';
      const other = !all() && guess ? groupsOf(guess) : [], elsewhere = other.length && !other.includes(CX[0]) ? other : null;
      if (elsewhere) away.push(i);
      if (!picks.has(i)) picks.set(i, elsewhere ? '' : guess);
      const sid = picks.get(i), its = all() ? groupsOf(sid) : [];
      const c = !all() ? CX[0] : !sid ? null : CX.find(x => x.G.id === gpicks.get(i)) || (its.length === 1 ? its[0] : null);
      return applyEdits({ ...r, ...(c ? assign(c, r.tokens) : { cells: [], extra: [], dropped: [] }), mm, i, c, its, elsewhere });
    });
    // الرموز غير المعروفة (مرة لكل رمز ونوع، ومعها المجموعات التي لا تعرفه)
    const unk = new Map(), add = (k, u, c) => { if (!unk.has(k)) unk.set(k, { ...u, n: 0, cs: new Set() }); const x = unk.get(k); x.n++; x.cs.add(c); };
    rows.forEach(r => r.cells.forEach(c => { if (c.r.type === 'unknown') add(c.r.kind + '|' + c.r.key, c.r, r.c); }));
    // رموز زائدة عن عدد الخانات (مثل علامة التميز في آخر السطر)
    rows.forEach(r => r.extra.forEach(t => add('extra|' + tokKey(t), { kind: 'extra', key: tokKey(t), tok: t }, r.c)));
    // الرمز المقابل في كل مجموعة يُعرف بنوعه وشكله واسمه، فلا يُعرض إلا ما هو موجود في كل المجموعات المعنية
    const same = (c, s) => liveSyms(c).find(x => x.kind === s.kind && x.emoji === s.emoji && x.label === s.label);
    const symOpts = u => { const [c0, ...more] = u.cs; return liveSyms(c0).filter(s => s.kind === KIND_SYM[u.kind] && more.every(c => same(c, s))).map(s => `<option value="sym:${s.id}">${esc(s.emoji)} ${esc(s.label)}</option>`).join(''); };
    const own = u => admin && u.kind !== 'extra' && [...u.cs].every(c => c.G.own_symbols);
    const okRows = rows.filter(r => picks.get(r.i) && r.c).length, wait = all() ? rows.filter(r => !r.c) : [];
    const absent = missingOf(rows);
    const leaveHtml = (r, sel) => !sel ? '' : isWithdrawn(enrolled(sel)) ? '<span class="badge err">منسحبة</span>' : `<label class="check" style="white-space:nowrap"><input type="checkbox" data-leave ${leave.has(sel) ? 'checked' : ''}> 🚪 منسحبة</label>${leave.has(sel) ? `<br><small class="muted">${pointText(leavePoint(r))}</small>` : ''}`;
    const rowHtml = r => { const sel = picks.get(r.i), SL = r.c ? activeSlots(r.c) : [];
      return `<tr data-i="${r.i}" class="${sel ? '' : 'ir-skip'}"><td class="num muted">${r.i + 1}</td><td>${esc(r.name)}</td>
          <td><select data-pick><option value="">— تجاهل هذا السطر —</option>${roster.map(x => `<option value="${x.student_id}" ${x.student_id === sel ? 'selected' : ''}>${esc(x.full_name)}</option>`).join('')}</select>
            ${r.elsewhere ? `<br><span class="badge warn">في مجموعة ${esc(r.elsewhere.map(c => c.G.name).join('، '))}</span>` : ''}${r.mm.kind === 'review' ? '<br><span class="badge warn">تأكدي من الاسم</span>' : r.mm.kind === 'new' ? '<br><span class="badge err">غير موجودة في الدورة</span>' : r.mm.kind === 'dup' ? '<br><span class="badge err">مكررة في التقرير</span>' : ''}</td>
          ${all() ? `<td>${sel ? `<select data-grp>${r.c ? '' : '<option value="">— اختاري المجموعة —</option>'}${CX.map(c => `<option value="${c.G.id}" ${c === r.c ? 'selected' : ''}>${esc(c.G.name)}</option>`).join('')}</select>${r.its.length > 1 ? `<br><span class="badge warn">في أكثر من مجموعة: ${esc(r.its.map(c => c.G.name).join('، '))}</span>` : !r.its.length ? '<br><span class="badge warn">ليست في أي مجموعة</span>' : ''}` : ''}</td>` : ''}
          ${r.c ? SL.map((_, si) => `<td>${cellHtml(r, si)}</td>`).join('') : `<td>${esc(r.tokens.join(' '))}</td>`}
          <td>${r.extra.length ? `<span class="badge warn" title="رموز زائدة عن الخانات">زائد: ${esc(r.extra.join(''))}</span> ` : ''}${leaveHtml(r, sel)}</td></tr>`; };
    const table = (c, list) => `<div class="table-wrap"><table class="ir-prev" ${c ? `data-prev="${c.G.id}"` : 'data-prev="none"'}><thead><tr><th class="num">#</th><th>الاسم في التقرير</th><th>الطالبة في الدورة</th>${all() ? '<th>المجموعة</th>' : ''}${c ? activeSlots(c).map(s => `<th>${slotLabel(s)}</th>`).join('') : '<th>الرموز</th>'}<th></th></tr></thead><tbody>${list.map(rowHtml).join('')}</tbody></table></div>`;
    // رمز محفوظ بمعنى «يُتجاهل» وترك خانات فارغة أو أزاح ما بعده
    const lost = new Map(); for (const r of rows) if (picks.get(r.i)) for (const k of new Set(r.dropped)) { if (!lost.has(k)) lost.set(k, { names: [], cs: new Set() }); lost.get(k).names.push(r.name); lost.get(k).cs.add(r.c); }
    const last = CX.some(c => lastWeek(c.G) && activeSlots(c).length < c.layout.slots.length);
    const off = CX.filter(c => c.layout.slots.some(s => isHoliday(c.G, st.week, s.d)));
    box.innerHTML = `
      ${away.length ? `<div class="alert warn" id="ir-away" style="margin-top:.8rem">${studentsText(away.length)} في هذا النص من مجموعات أخرى، فتجاهلت أسطرهن حتى لا يُضفن إلى «${esc(CX[0].G.name)}». <button class="btn sm" id="ir-split">توزيع الأسماء على مجموعاتها</button></div>` : ''}
      ${lost.size ? `<div class="alert warn" id="ir-lost" style="margin-top:.8rem"><b>رموز محفوظة بمعنى «يُتجاهل» وبقيت بسببها خانات فارغة:</b>
        ${[...lost].map(([k, x]) => `<div style="margin-top:.4rem"><span style="font-size:1.2rem">${esc(k)}</span> عند ${studentsText(x.names.length)}: ${esc(x.names.slice(0, 5).join('، '))}${x.names.length > 5 ? '…' : ''} <button class="btn sm" data-unlose="${esc(k)}">إلغاء التجاهل</button></div>`).join('')}
        <small>إذا كان الرمز تقييمًا أو غيابًا فألغي تجاهله. وإذا كان علامة زائدة فاتركيه.</small></div>` : ''}
      ${unk.size ? `<div class="alert warn" style="margin-top:.8rem"><b>رموز لم أتعرّف عليها (${unk.size})</b> — حدّدي معنى كل رمز مرة واحدة، ويُحفظ ${all() ? 'لكل مجموعة ورد فيها' : 'لهذه المجموعة'}:</div>
        <div class="table-wrap"><table class="ir-unk"><thead><tr><th>الرمز</th><th>في خانة</th><th>تكرر</th><th>معناه</th>${admin ? '<th>اسم الرمز الجديد</th><th>نوعه</th>' : ''}</tr></thead><tbody>
        ${[...unk.values()].map(u => `<tr data-unk="${esc(u.kind + '|' + u.key)}"><td style="font-size:1.4rem">${esc(u.tok)}</td><td>${u.kind === 'extra' ? 'زائد بعد آخر خانة' : KIND_LABEL[u.kind]}${all() ? `<br><small class="muted">${esc([...u.cs].map(c => c.G.name).join('، '))}</small>` : ''}</td><td class="num">${u.n}</td>
          <td><select data-act>${u.kind === 'extra' ? '<option value="ignore">يُتجاهل (مثل علامة التميز)</option><option value="empty">خانة فارغة</option>' : `${own(u) ? '<option value="new">➕ رمز جديد لهذه الدورة</option>' : ''}<optgroup label="يُعتبر نفس">${symOpts(u)}</optgroup><option value="skip" ${admin ? '' : 'selected'}>⏳ اتركي خاناته فارغة وأعبّيها لاحقًا (مع تنبيه)</option><option value="empty">خانة فارغة بدون تنبيه (مثل غياب تابع)</option><option value="ignore">يُتجاهل (لا يأخذ خانة، مثل علامة التميز)</option>`}</select></td>
          ${admin ? `<td><input data-label maxlength="60" placeholder="مثال: أنجزت" ${own(u) ? '' : 'disabled'}></td>
          <td><select data-meaning ${own(u) ? '' : 'disabled'}>${Object.entries(MEANINGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></td>` : ''}</tr>`).join('')}
        </tbody></table></div>
        ${!admin ? '<div class="muted" style="font-size:.82rem">إذا كان الرمز ليس مثل أي رمز في القائمة، اختاري «اتركي خاناته فارغة»، أو اطلبي من المديرة إضافته قبل الحفظ.</div>' : CX.every(c => c.G.own_symbols) ? '' : `<div class="muted" style="font-size:.82rem">لإضافة رموز الدورة القديمة كرموز جديدة، اضغطي أولًا «جعل رموز هذه الدورة خاصة بها» ${all() ? 'داخل كل مجموعة ' : ''}بالأعلى.</div>`}
        <button class="btn secondary" id="ir-apply-unk">اعتماد معاني الرموز</button>` : ''}
      <h3 style="margin:1rem 0 .4rem">المعاينة — الأسبوع ${st.week} — ${okRows} من ${rows.length} طالبة ${all() ? 'موزّعة على مجموعتها' : 'مطابقة'}</h3>
      ${off.length ? `<div class="alert" id="ir-holiday">${HOLIDAY} في هذا الأسبوع إجازة رسمية${all() ? ` في ${off.map(c => `«${esc(c.G.name)}»`).join('، ')}` : ''}، فخانات لقاء الإجازة غير موجودة هنا.</div>` : ''}
      <div class="muted" style="margin-bottom:.5rem">اضغطي أي خانة لتختاري تقييمها أو تغيّريه قبل الحفظ. والرمز الباهت محفوظ من قبل.</div>
      ${all() ? `${wait.length ? `<h4 style="margin:.8rem 0 .3rem">⚠️ تحتاج مراجعتك (${wait.length}) <small class="muted">لن تُحفظ حتى تحددي الطالبة ومجموعتها</small></h4>${table(null, wait)}` : ''}
        ${CX.map(c => [c, rows.filter(r => r.c === c)]).filter(([, l]) => l.length).map(([c, l]) => `<h4 style="margin:.8rem 0 .3rem">${esc(c.G.name)} — ${studentsText(l.length)}</h4>${table(c, l)}`).join('')}` : table(CX[0], rows)}
      ${missingHtml(absent)}
      <div style="margin-top:.8rem;display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">${last ? '<div class="muted" style="width:100%">🏁 هذا آخر أسبوع: اللقاء الأخير تلاوة فقط، فلا توجد خانة بطاقة له.</div>' : ''}<button class="btn" id="ir-save" ${unk.size ? 'disabled title="حدّدي معاني الرموز غير المعروفة أولًا"' : ''}>💾 حفظ الأسبوع ${st.week}${all() ? ' لكل المجموعات' : ''}</button>
        <span class="muted" style="font-size:.85rem">يستبدل خانات هذا الأسبوع للطالبات المطابقات فقط. الطالبة غير الموجودة في الدورة: ${canEdit('courses') ? 'استورديها أولًا من «<a href="#/import">استيراد القوائم</a>».' : 'اطلبي من المديرة تسجيلها فيها أولًا.'}</span></div>`;

    for (const tr of box.querySelectorAll('.ir-unk tr[data-unk]')) for (const [q, v] of keep.get(tr.dataset.unk) || []) { const x = tr.querySelector(q); if (x && v != null && (x.tagName !== 'SELECT' || [...x.options].some(o => o.value === v))) x.value = v; }
    box.querySelectorAll('[data-cell]').forEach(b => b.addEventListener('click', () => openCell(b, rows.find(r => r.i === +b.closest('tr').dataset.i))));
    box.querySelectorAll('[data-unlose]').forEach(b => b.addEventListener('click', async () => {
      const k = b.dataset.unlose; b.disabled = true;
      try { for (const c of lost.get(k).cs) { delete c.layout.rules[k]; await saveLayout(c); } drawSetup(); drawResult(); } catch (err) { b.disabled = false; toastError(err); }
    }));
    box.querySelectorAll('[data-pick]').forEach(s => s.addEventListener('change', () => { const tr = s.closest('tr'), i = +tr.dataset.i; picks.set(i, s.value); if (all()) { gpicks.delete(i); edits.delete(i); drawResult(); } else drawResult(); }));
    box.querySelectorAll('[data-leave]').forEach(x => x.addEventListener('change', () => { const i = +x.closest('tr').dataset.i, sid = picks.get(i); x.checked ? leave.add(sid) : leave.delete(sid); drawResult(); $(`.ir-prev tr[data-i="${i}"] [data-leave]`)?.focus({ preventScroll: true }); }));
    box.querySelectorAll('[data-miss-act]').forEach(x => x.addEventListener('change', () => { const sid = x.closest('tr').dataset.gone; x.value ? leave.add(sid) : leave.delete(sid); }));
    box.querySelectorAll('[data-grp]').forEach(s => s.addEventListener('change', () => { const i = +s.closest('tr').dataset.i; gpicks.set(i, s.value); edits.delete(i); drawResult(); }));
    $('#ir-split')?.addEventListener('click', () => { st.group = ALL; drawGroups(); loadGroup().catch(toastError); });
    box.querySelectorAll('.ir-unk [data-act]').forEach(s => s.addEventListener('change', () => { if (!admin) return; const tr = s.closest('tr'); const nw = s.value === 'new'; tr.querySelector('[data-label]').disabled = !nw; tr.querySelector('[data-meaning]').disabled = !nw; }));
    $('#ir-apply-unk')?.addEventListener('click', async e => {
      e.target.disabled = true;
      try {
        const todo = [...box.querySelectorAll('.ir-unk tr[data-unk]')].map(tr => ({ u: unk.get(tr.dataset.unk), act: tr.querySelector('[data-act]').value, label: tr.querySelector('[data-label]')?.value.trim(), meaning: tr.querySelector('[data-meaning]')?.value }));
        const noName = todo.find(t => t.act === 'new' && !t.label); if (noName) throw new Error(`اكتبي اسمًا للرمز ${noName.u.tok}`);
        const touched = new Set();
        for (const { u, act, label, meaning } of todo) {
          const { kind, key } = u, s0 = act.startsWith('sym:') && [...u.cs][0].syms.find(s => s.id === act.slice(4));
          for (const c of u.cs) {
            touched.add(c);
            if (act === 'skip') c.layout.rules[kind + '|' + key] = 'skip';
            else if (act === 'empty' || act === 'ignore') c.layout.rules[key] = act;
            else if (s0) c.layout.alias[kind + '|' + key] = same(c, s0).id;
            else c.syms.push(await run(sb.from('sup_symbols').insert({ group_id: c.G.id, kind: KIND_SYM[kind], emoji: u.tok, label, meaning, is_basic: true, exclude_from_report: false, sort_order: 100 + c.syms.length }).select().single()));
          }
        }
        for (const c of touched) await saveLayout(c);
        toast('تم اعتماد معاني الرموز'); drawSetup(); drawResult();
      } catch (err) { e.target.disabled = false; toastError(err); }
    });
    $('#ir-save').onclick = e => save(rows, absent, e.target);
  }

  // خانة يمكن تعبئتها من صفحة المتابعة (التحدي له يوم وأسابيع محددة)
  const fillable = (G, s) => s.d <= (G.sessions_per_week || 2) && (s.k !== 'chl' || (G.challenge_enabled && s.d === G.challenge_day && (!G.challenge_weeks?.length || G.challenge_weeks.includes(st.week))));

  async function saveLayout({ G, layout }) {
    const v = { slots: layout.slots, rules: layout.rules, alias: layout.alias, pending: layout.pending };
    await (admin ? run(sb.from('sup_groups').update({ import_layout: v }).eq('id', G.id)) : rpc('sup_save_import_layout', { p_group: G.id, p_layout: v })); G.import_layout = v;
  }

  async function save(rows, absent, btn) {
    const chosen = rows.filter(r => picks.get(r.i) && r.c), W = st.week;
    const keys = chosen.map(r => picks.get(r.i) + '|' + r.c.G.id);
    if (new Set(keys).size !== keys.length) return toast('نفس الطالبة مختارة لأكثر من سطر. صحّحي الاختيار.', 'warn');
    const leaving = [...rows.filter(r => leave.has(picks.get(r.i))).map(r => ({ sid: picks.get(r.i), p: leavePoint(r) })), ...absent.filter(x => leave.has(x.sid)).map(x => ({ sid: x.sid, p: leavePoint(null) }))]
      .filter((x, i, l) => l.findIndex(y => y.sid === x.sid) === i);
    if (!chosen.length && !leaving.length) return toast('لا توجد طالبات مطابقة للحفظ', 'warn');
    const parts = CX.map(c => ({ c, chosen: chosen.filter(r => r.c === c) })).filter(p => p.chosen.length);
    const noGroup = rows.filter(r => picks.get(r.i) && !r.c).length;
    try {
      const n = !parts.length ? 0 : (await fetchAll(() => sb.from('sup_marks').select('id').in('group_id', parts.map(p => p.c.G.id)).eq('week_no', W).order('id'))).length;
      const ask = [n ? `الأسبوع ${W} فيه ${n} خانة مسجّلة. الحفظ يستبدل خانات الطالبات الموجودات في التقرير.` : '', noGroup ? `${studentsText(noGroup)} بدون مجموعة محددة، ولن يُحفظ لهن شيء.` : '',
        leaving.length ? `يُسجَّل انسحاب: ${leaving.map(x => `${plainName(enrolled(x.sid).full_name)} (${pointText(x.p)})`).join('، ')}.` : ''].filter(Boolean).join(' ');
      if (ask && !(await confirmDialog(`${ask} متابعة؟`, { confirmText: 'حفظ' }))) return;
    } catch (err) { return toastError(err); }
    btn.disabled = true;
    const done = [];
    try {
      for (const p of parts) done.push({ ...p, ...(await saveOne(p.c, p.chosen, W)) });
      const left = []; // الانسحاب بعد الخانات: ما ورد في التقرير يُحفظ أولًا
      try { for (const x of leaving) { await withdrawStudent(x.sid, st.course, x.p.w, x.p.d); enrolled(x.sid).participation_status = 'withdrawn'; leave.delete(x.sid); left.push(x); } }
      catch (err) { resetMissing(); drawResult(); throw Object.assign(new Error(`${done.length ? 'حُفظت خانات التقرير، لكن ' : ''}لم يكتمل تسجيل الانسحاب: ${err.message}`), { whole: true }); }
      if (left.length) resetMissing();
      const cells = done.reduce((a, p) => a + p.n, 0), pend = done.flatMap(p => p.pend);
      await loadSaved().catch(e => console.warn('saved', e)); if (st.parsed && st.week === W) drawResult();
      toast(`تم حفظ الأسبوع ${W}: ${chosen.length} طالبة، ${cells} خانة${left.length ? `، وانسحاب ${studentsText(left.length)}` : ''} ✅`, 'success', 5000);
      $('#ir-res').insertAdjacentHTML('beforeend', `<div class="alert ok" style="margin-top:.6rem">تم الحفظ. ${canOpen('sgroup') && done.length ? `افتحي ${done.map(p => `<a href="#/sgroup/${p.c.G.id}?tab=track&week=${W}">${all() ? `${esc(p.c.G.name)} (${p.chosen.length})` : 'متابعة المجموعة'}</a>`).join('، ')} للتأكد، أو الصقي` : 'الصقي'} تقرير الأسبوع التالي.${pend.length ? `<br>⏳ ${studentsText(new Set(pend.map(p => p.s)).size)} تُركت لهن خانات فارغة. تظهر أسماؤهن في الأسبوع ${W} داخل المتابعة، وفي ${canOpen('missing') ? `<a href="#/missing?course=${st.course}">بيانات ناقصة</a>` : 'بيانات ناقصة'}، إلى أن تُعبّأ.` : ''}</div>`);
    } catch (err) { toastError(done.length && !err.whole ? new Error(`حُفظت ${done.map(p => '«' + p.c.G.name + '»').join('، ')} فقط، ثم توقف الحفظ: ${err.message}. اضغطي حفظ مرة أخرى.`) : err); }
    btn.disabled = false;
  }
  async function saveOne(c, chosen, W) {
    const { G, supSt, layout } = c, ids = chosen.map(r => picks.get(r.i));
    // 1) طالبات المجموعة: ربط أو إضافة
    const bySid = new Map(supSt.filter(s => s.student_id).map(s => [s.student_id, s])); const byNorm = new Map(supSt.map(s => [s.norm_name, s]));
    for (const sid of ids) {
      if (bySid.has(sid)) continue;
      const en = roster.find(x => x.student_id === sid); const k = matchKey(plainName(en.full_name)); const old = byNorm.get(k);
      if (old && !old.student_id) { await run(sb.from('sup_students').update({ student_id: sid }).eq('id', old.id)); old.student_id = sid; bySid.set(sid, old); }
      else { const row = await run(sb.from('sup_students').insert({ group_id: G.id, full_name: plainName(en.full_name), norm_name: old ? k + '#' + en.student_no : k, student_id: sid }).select().single()); supSt.push(row); bySid.set(sid, row); byNorm.set(row.norm_name, row); }
    }
    // 2) الخانات
    const ups = [], dels = [], pend = [];
    for (const r of chosen) {
      const ss = bySid.get(picks.get(r.i));
      activeSlots(c).forEach((slot, si) => {
        const x = r.cells[si];
        if (x?.r.type === 'sym') ups.push({ group_id: G.id, sup_student_id: ss.id, week_no: W, day_no: slot.d, kind: slot.k, symbol_id: x.r.sym.id, source: x.edited && admin ? 'manual' : 'import' }); // صلاحية غير الإدارة: مصدر «إدراج» فقط
        else if (x?.r.type === 'skip') { dels.push({ ss: ss.id, d: slot.d, k: slot.k, imported: true }); if (fillable(G, slot)) pend.push({ w: W, s: ss.id, d: slot.d, k: slot.k, t: x.tok }); } // ما عبّته بيدها لا يُمسح
        else if (x) dels.push({ ss: ss.id, d: slot.d, k: slot.k }); // ما ليس له رمز في التقرير لا يُمسح المحفوظ فيه
      });
    }
    for (let i = 0; i < ups.length; i += 200) await run(sb.from('sup_marks').upsert(ups.slice(i, i + 200), { onConflict: 'sup_student_id,week_no,day_no,kind' }));
    for (const x of dels) { const q = sb.from('sup_marks').delete().eq('sup_student_id', x.ss).eq('week_no', W).eq('day_no', x.d).eq('kind', x.k); await run(x.imported ? q.eq('source', 'import') : q); }
    const did = new Set(ids.map(i => bySid.get(i).id));
    layout.pending = [...layout.pending.filter(p => p.w !== W || !did.has(p.s)), ...pend];
    await saveLayout(c); resetMissing();
    if (pend.length) await unhideMissing([`${G.id}|${W}`, ...pend.map(p => `${G.id}|${W}|${p.s}`)]); // أسبوع أُخفي تنبيهه ثم أُدرج من جديد
    return { n: ups.length, pend };
  }

  $('#ir-course').addEventListener('change', e => { st.course = e.target.value; drawGroups(); loadGroup().catch(toastError); });
  $('#ir-group').addEventListener('change', e => { st.group = e.target.value; loadGroup().catch(toastError); });
  $('#ir-week').addEventListener('change', e => { st.week = +e.target.value; if (st.parsed) drawResult(); });
  if (st.course) { drawGroups(); await loadGroup(); } else $('#ir-group').innerHTML = '<option value="">اختاري الدورة أولًا</option>';
}
