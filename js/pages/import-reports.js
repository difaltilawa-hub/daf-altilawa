// إدراج تقارير الدورات القديمة كنصوص: يقرأ الأسماء والرموز ويملأ خانات المتابعة لأسبوع محدد
import { sb, run, fetchAll, getCourses, isAdmin } from '../db.js';
import { esc, options, toast, toastError, confirmDialog, arCompare } from '../ui.js';
import { matchKey, plainName, matchEntries } from '../normalize.js';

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
  let week = null; const rows = [];
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    if (/^\*|تقرير|:\*?$/.test(l) && !/^[\d٠-٩]+\s*[.)]/.test(l)) { // سطر العنوان
      const hit = ORD.map((o, k) => [o, k]).sort((a, b) => b[0].length - a[0].length).find(([o]) => l.includes('الأسبوع ' + o) || l.includes('الاسبوع ' + o));
      if (hit) week = hit[1] + 1; else { const n = l.match(/الأسبوع\s*([\d٠-٩]+)/); if (n) week = +n[1].replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }
      continue;
    }
    const r = parseLine(l); if (r) rows.push(r);
  }
  return { week, rows };
}

export async function render(el, { query }) {
  if (!isAdmin()) { el.innerHTML = '<div class="alert err">هذه الصفحة للمديرة والمشرفة العامة فقط.</div>'; return; }
  const courses = await getCourses();
  const groups = (await run(sb.from('sup_groups').select('*').order('created_at'))).filter(g => g.kind !== 'absence');
  const st = { course: query.course || '', group: query.group || '', week: 1, text: '', parsed: null };
  let G = null, syms = [], supSt = [], roster = [], layout = null, picks = new Map();

  el.innerHTML = `
    <div class="page-head"><div><h1>📥 إدراج تقارير الدورات القديمة</h1><div class="sub">الصقي نص التقرير الأسبوعي كما هو، فيقرأ الموقع الأسماء والرموز ويملأ خانات المتابعة لذلك الأسبوع</div></div>
      <div class="actions"><a class="btn ghost" href="#/settings?tab=courseSetup">⚙️ الإعدادات</a></div></div>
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

  const drawGroups = () => {
    const gs = groups.filter(g => g.course_id === st.course);
    if (!gs.some(g => g.id === st.group)) st.group = gs[0]?.id || '';
    $('#ir-group').innerHTML = gs.length ? options(gs, st.group) : '<option value="">لا توجد مجموعات لهذه الدورة</option>';
  };
  async function loadGroup() {
    G = groups.find(g => g.id === st.group) || null; picks = new Map();
    if (!G) { $('#ir-week').innerHTML = ''; $('#ir-setup').innerHTML = st.course ? `<div class="alert warn" style="margin-top:.8rem">لا توجد مجموعة متابعة لهذه الدورة. أنشئيها أولًا من <a href="#/supervision">المشرفات والمتابعة</a> (اختاري الدورة نفسها وعدد الأسابيع)، ثم ارجعي هنا.</div>` : ''; $('#ir-work').innerHTML = ''; return; }
    [syms, supSt, roster] = await Promise.all([
      run(sb.from('sup_symbols').select('*').eq('group_id', G.id).order('sort_order')),
      run(sb.from('sup_students').select('*').eq('group_id', G.id)),
      fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no').eq('course_id', G.course_id)),
    ]);
    roster.sort((a, b) => arCompare(a.full_name, b.full_name));
    const L = G.import_layout || {};
    const defSlots = []; for (let d = 1; d <= (G.sessions_per_week || 2); d++) defSlots.push({ k: 'lqa', d }, { k: 'btq', d });
    layout = { slots: L.slots?.length ? L.slots : defSlots, rules: L.rules || {}, alias: L.alias || {} };
    $('#ir-week').innerHTML = Array.from({ length: G.total_weeks || 5 }, (_, i) => `<option value="${i + 1}" ${i + 1 === st.week ? 'selected' : ''}>الأسبوع ${i + 1}</option>`).join('');
    drawSetup(); drawWork();
  }
  const liveSyms = () => syms.some(s => s.master_id) ? syms.filter(s => s.master_id) : syms;

  function drawSetup() {
    const opts = [];
    for (let d = 1; d <= Math.max(G.sessions_per_week || 2, 3); d++) for (const k of ['lqa', 'btq']) opts.push({ id: k + d, name: `${KIND_LABEL[k]} — اللقاء ${d}` });
    opts.push({ id: 'chl' + (G.challenge_day || 2), name: 'تحدي' });
    $('#ir-setup').innerHTML = `
      <div class="ir-box">
        <div><b>رموز هذه المجموعة:</b> ${G.own_symbols ? `<span class="badge ok">رموز خاصة بهذه الدورة</span> لا تتأثر برموز الإدارة ولا تؤثر على الدورات الأخرى. <a class="btn sm ghost" href="#/settings?tab=symbols&group=${G.id}">✏️ تعديل رموزها</a>` : `<span class="badge info">${G.symbols_course_id ? 'رموز الدورة' : 'الرموز العامة'}</span> <button class="btn sm secondary" id="ir-own">جعل رموز هذه الدورة خاصة بها</button> <button class="btn sm ghost" id="ir-own-empty">خاصة وتبدأ فاضية</button> <small class="muted">(للدورات القديمة التي كانت لها رموز مختلفة)</small>`}</div>
        <div class="ir-legend">${liveSyms().filter(s => s.kind !== 'activity').map(s => `<span class="badge grey" title="${esc(s.label)}">${esc(s.emoji)} ${esc(s.label)} <small>(${s.kind === 'tilawa' ? 'تلاوة' : s.kind === 'bataqa' ? 'بطاقة' : 'تحدي'})</small></span>`).join(' ')}</div>
      </div>
      <div class="ir-box"><b>ترتيب الخانات في سطر التقرير</b> <small class="muted">(من اليمين بعد الاسم)</small>
        <div class="ir-slots">${layout.slots.map((s, i) => `<span class="ir-slot"><small>${i + 1}</small><select data-slot="${i}">${options(opts, s.k + s.d)}</select></span>`).join('')}
          <button class="btn sm ghost" id="ir-add-slot">＋ خانة</button>${layout.slots.length > 1 ? '<button class="btn sm ghost" id="ir-del-slot">－ خانة</button>' : ''}</div>
        <div class="muted" style="font-size:.82rem">مثال: «💧💕💧⛲️» = تلاوة 1، بطاقة 1، تلاوة 2، والرمز ⛲️ (متميزة) اجعليه «يُتجاهل».</div></div>`;
    const makeOwn = async empty => {
      if (!(await confirmDialog(`ستصير رموز «${G.name}» خاصة بها${empty ? '، وتبدأ فاضية (تُحذف الرموز غير المستخدمة)، وتضيفين رموزها بنفسك' : ': تبقى نسخة من الرموز الحالية، وتضيفين عليها رموز الدورة القديمة'}. تعديل رموز الإدارة لاحقًا لن يغيّرها. متابعة؟`, { confirmText: 'نعم' }))) return;
      try { await run(sb.rpc('sup_make_own_symbols', { p_group: G.id, p_empty: empty })); G.own_symbols = true; syms = await run(sb.from('sup_symbols').select('*').eq('group_id', G.id).order('sort_order')); toast('صارت رموز هذه الدورة خاصة بها'); drawSetup(); drawWork(); } catch (err) { toastError(err); }
    };
    $('#ir-own')?.addEventListener('click', () => makeOwn(false));
    $('#ir-own-empty')?.addEventListener('click', () => makeOwn(true));
    $('#ir-setup').querySelectorAll('[data-slot]').forEach(x => x.addEventListener('change', () => { const v = x.value; layout.slots[+x.dataset.slot] = { k: v.slice(0, 3), d: +v.slice(3) }; drawWork(); }));
    $('#ir-add-slot').onclick = () => { layout.slots.push({ k: 'lqa', d: 1 }); drawSetup(); drawWork(); };
    $('#ir-del-slot')?.addEventListener('click', () => { layout.slots.pop(); drawSetup(); drawWork(); });
  }

  // يحدد معنى رمز في خانة: رمز مسجّل | خانة فارغة | يُتجاهل | غير معروف
  const resolve = (tok, slot) => {
    const key = tokKey(tok);
    if (EMPTY_TOKENS.has(tok)) return { type: 'empty' };
    const rule = layout.rules[key];
    if (rule === 'ignore') return { type: 'ignore' };
    if (rule === 'empty') return { type: 'empty' };
    if (!slot) return { type: 'extra' };
    const al = layout.alias[slot.k + '|' + key]; const bySym = al && syms.find(s => s.id === al);
    if (bySym) return { type: 'sym', sym: bySym };
    const s = liveSyms().find(x => x.kind === KIND_SYM[slot.k] && tokKey(x.emoji) === key) || syms.find(x => x.kind === KIND_SYM[slot.k] && tokKey(x.emoji) === key);
    return s ? { type: 'sym', sym: s } : { type: 'unknown', key, tok, kind: slot.k };
  };
  // آخر لقاء في الدورة بدون بطاقة: تُحذف خانة بطاقة آخر يوم في آخر أسبوع
  const activeSlots = () => st.week === (G.total_weeks || 0) ? layout.slots.filter(x => !(x.k === 'btq' && x.d === (G.sessions_per_week || 2))) : layout.slots;
  const assign = tokens => {
    const out = []; let i = 0; const extra = []; const SL = activeSlots();
    for (const t of tokens) {
      const pre = resolve(t, null); if (pre.type === 'ignore') continue;
      const slot = SL[i]; if (!slot) { extra.push(t); continue; }
      out.push({ slot, tok: t, r: resolve(t, slot) }); i++;
    }
    return { cells: out, extra };
  };

  function drawWork() {
    if (!G) return;
    const p = st.parsed;
    $('#ir-work').innerHTML = `<div class="card">
      <div class="field"><label>نص التقرير</label><textarea id="ir-text" rows="10" placeholder="الصقي هنا نص التقرير الأسبوعي كما هو">${esc(st.text)}</textarea></div>
      <button class="btn" id="ir-parse">قراءة التقرير</button>${p?.week ? ` <span class="muted">قرأت من العنوان: الأسبوع ${p.week}</span>` : ''}
      <div id="ir-res"></div></div>`;
    $('#ir-parse').onclick = () => { st.text = $('#ir-text').value; st.parsed = parseReport(st.text); if (st.parsed.week && st.parsed.week <= (G.total_weeks || 52)) { st.week = st.parsed.week; $('#ir-week').value = st.week; } picks = new Map(); drawWork(); };
    if (p) drawResult();
  }

  function drawResult() {
    const p = st.parsed; const box = $('#ir-res');
    if (!p.rows.length) { box.innerHTML = '<div class="alert warn" style="margin-top:.8rem">لم أجد أسطرًا فيها اسم ورموز.</div>'; return; }
    const pool = roster.map(r => ({ id: r.student_id, full_name: cleanName(r.full_name), raw: r.full_name }));
    const m = matchEntries(p.rows.map(r => ({ name: r.name })), pool);
    const rows = p.rows.map((r, i) => {
      const a = assign(r.tokens); const mm = m[i];
      if (!picks.has(i)) picks.set(i, mm.kind === 'match' ? mm.student.id : mm.kind === 'review' ? mm.candidates[0].student.id : '');
      return { ...r, ...a, mm, i };
    });
    // الرموز غير المعروفة (مرة لكل رمز ونوع)
    const unk = new Map(); rows.forEach(r => r.cells.forEach(c => { if (c.r.type === 'unknown') { const k = c.r.kind + '|' + c.r.key; if (!unk.has(k)) unk.set(k, { ...c.r, n: 0 }); unk.get(k).n++; } }));
    // رموز زائدة عن عدد الخانات (مثل علامة التميز في آخر السطر)
    rows.forEach(r => r.extra.forEach(t => { const key = tokKey(t), k = 'extra|' + key; if (!unk.has(k)) unk.set(k, { kind: 'extra', key, tok: t, n: 0 }); unk.get(k).n++; }));
    const symOpts = k => liveSyms().filter(s => s.kind === KIND_SYM[k]).map(s => `<option value="sym:${s.id}">${esc(s.emoji)} ${esc(s.label)}</option>`).join('');
    const okRows = rows.filter(r => picks.get(r.i)).length;
    box.innerHTML = `
      ${unk.size ? `<div class="alert warn" style="margin-top:.8rem"><b>رموز لم أتعرّف عليها (${unk.size})</b> — حدّدي معنى كل رمز مرة واحدة، ويُحفظ لهذه المجموعة:</div>
        <div class="table-wrap"><table class="ir-unk"><thead><tr><th>الرمز</th><th>في خانة</th><th>تكرر</th><th>معناه</th><th>اسم الرمز الجديد</th><th>نوعه</th></tr></thead><tbody>
        ${[...unk.values()].map(u => `<tr data-unk="${esc(u.kind + '|' + u.key)}"><td style="font-size:1.4rem">${esc(u.tok)}</td><td>${u.kind === 'extra' ? 'زائد بعد آخر خانة' : KIND_LABEL[u.kind]}</td><td class="num">${u.n}</td>
          <td><select data-act>${u.kind === 'extra' ? '<option value="ignore">يُتجاهل (مثل علامة التميز)</option><option value="empty">خانة فارغة</option>' : `${G.own_symbols ? '<option value="new">➕ رمز جديد لهذه الدورة</option>' : ''}${symOpts(u.kind)}<option value="empty">خانة فارغة (مثل غياب تابع)</option><option value="ignore">يُتجاهل (لا يأخذ خانة، مثل علامة التميز)</option>`}</select></td>
          <td><input data-label maxlength="60" placeholder="مثال: أنجزت" ${G.own_symbols && u.kind !== 'extra' ? '' : 'disabled'}></td>
          <td><select data-meaning ${G.own_symbols && u.kind !== 'extra' ? '' : 'disabled'}>${Object.entries(MEANINGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></td></tr>`).join('')}
        </tbody></table></div>
        ${G.own_symbols ? '' : '<div class="muted" style="font-size:.82rem">لإضافة رموز الدورة القديمة كرموز جديدة، اضغطي أولًا «جعل رموز هذه الدورة خاصة بها» بالأعلى.</div>'}
        <button class="btn secondary" id="ir-apply-unk">اعتماد معاني الرموز</button>` : ''}
      <h3 style="margin:1rem 0 .4rem">المعاينة — الأسبوع ${st.week} — ${okRows} من ${rows.length} طالبة مطابقة</h3>
      <div class="table-wrap"><table class="ir-prev"><thead><tr><th class="num">#</th><th>الاسم في التقرير</th><th>الطالبة في الدورة</th>${activeSlots().map(s => `<th>${slotLabel(s)}</th>`).join('')}<th></th></tr></thead><tbody>
      ${rows.map(r => { const sel = picks.get(r.i);
        return `<tr data-i="${r.i}" class="${sel ? '' : 'ir-skip'}"><td class="num muted">${r.i + 1}</td><td>${esc(r.name)}</td>
          <td><select data-pick><option value="">— تجاهل هذا السطر —</option>${roster.map(x => `<option value="${x.student_id}" ${x.student_id === sel ? 'selected' : ''}>${esc(x.full_name)}</option>`).join('')}</select>
            ${r.mm.kind === 'review' ? '<br><span class="badge warn">تأكدي من الاسم</span>' : r.mm.kind === 'new' ? '<br><span class="badge err">غير موجودة في الدورة</span>' : r.mm.kind === 'dup' ? '<br><span class="badge err">مكررة في التقرير</span>' : ''}</td>
          ${activeSlots().map((s, si) => { const c = r.cells[si]; if (!c) return '<td class="muted">—</td>';
            return `<td>${c.r.type === 'sym' ? `<span title="${esc(c.r.sym.label)}">${esc(c.r.sym.emoji)}</span>` : c.r.type === 'empty' ? '<span class="muted" title="خانة فارغة">▫</span>' : `<span class="badge err" title="رمز غير معروف">${esc(c.tok)} ?</span>`}</td>`; }).join('')}
          <td>${r.extra.length ? `<span class="badge warn" title="رموز زائدة عن الخانات">زائد: ${esc(r.extra.join(''))}</span>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>
      <div style="margin-top:.8rem;display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">${st.week === (G.total_weeks || 0) && activeSlots().length < layout.slots.length ? '<div class="muted" style="width:100%">🏁 هذا آخر أسبوع: اللقاء الأخير تلاوة فقط، فلا توجد خانة بطاقة له.</div>' : ''}<button class="btn" id="ir-save" ${unk.size ? 'disabled title="حدّدي معاني الرموز غير المعروفة أولًا"' : ''}>💾 حفظ الأسبوع ${st.week}</button>
        <span class="muted" style="font-size:.85rem">يستبدل خانات هذا الأسبوع للطالبات المطابقات فقط. الطالبة غير الموجودة في الدورة: استورديها أولًا من «استيراد القوائم».</span></div>`;

    box.querySelectorAll('[data-pick]').forEach(s => s.addEventListener('change', () => { picks.set(+s.closest('tr').dataset.i, s.value); s.closest('tr').classList.toggle('ir-skip', !s.value); }));
    box.querySelectorAll('.ir-unk [data-act]').forEach(s => s.addEventListener('change', () => { const tr = s.closest('tr'); const nw = s.value === 'new'; tr.querySelector('[data-label]').disabled = !nw; tr.querySelector('[data-meaning]').disabled = !nw; }));
    $('#ir-apply-unk')?.addEventListener('click', async e => {
      e.target.disabled = true;
      try {
        for (const tr of box.querySelectorAll('.ir-unk tr[data-unk]')) {
          const [kind, key] = tr.dataset.unk.split('|'); const act = tr.querySelector('[data-act]').value; const u = unk.get(tr.dataset.unk);
          if (act === 'empty' || act === 'ignore') layout.rules[key] = act;
          else if (act.startsWith('sym:')) layout.alias[kind + '|' + key] = act.slice(4);
          else {
            const label = tr.querySelector('[data-label]').value.trim(); if (!label) throw new Error(`اكتبي اسمًا للرمز ${u.tok}`);
            const row = await run(sb.from('sup_symbols').insert({ group_id: G.id, kind: KIND_SYM[kind], emoji: u.tok, label, meaning: tr.querySelector('[data-meaning]').value, is_basic: true, exclude_from_report: false, sort_order: 100 + syms.length }).select().single());
            syms.push(row);
          }
        }
        await saveLayout(); toast('تم اعتماد معاني الرموز'); drawSetup(); drawResult();
      } catch (err) { e.target.disabled = false; toastError(err); }
    });
    $('#ir-save').onclick = e => save(rows, e.target);
  }

  async function saveLayout() {
    const v = { slots: layout.slots, rules: layout.rules, alias: layout.alias };
    await run(sb.from('sup_groups').update({ import_layout: v }).eq('id', G.id)); G.import_layout = v;
  }

  async function save(rows, btn) {
    const chosen = rows.filter(r => picks.get(r.i));
    const ids = chosen.map(r => picks.get(r.i));
    if (new Set(ids).size !== ids.length) return toast('نفس الطالبة مختارة لأكثر من سطر. صحّحي الاختيار.', 'warn');
    if (!chosen.length) return toast('لا توجد طالبات مطابقة للحفظ', 'warn');
    const W = st.week;
    const existing = await run(sb.from('sup_marks').select('id').eq('group_id', G.id).eq('week_no', W));
    if (existing.length && !(await confirmDialog(`الأسبوع ${W} فيه ${existing.length} خانة مسجّلة. الحفظ يستبدل خانات الطالبات الموجودات في التقرير. متابعة؟`, { confirmText: 'حفظ' }))) return;
    btn.disabled = true;
    try {
      // 1) طالبات المجموعة: ربط أو إضافة
      const bySid = new Map(supSt.filter(s => s.student_id).map(s => [s.student_id, s])); const byNorm = new Map(supSt.map(s => [s.norm_name, s]));
      for (const sid of ids) {
        if (bySid.has(sid)) continue;
        const en = roster.find(x => x.student_id === sid); const k = matchKey(plainName(en.full_name)); const old = byNorm.get(k);
        if (old && !old.student_id) { await run(sb.from('sup_students').update({ student_id: sid }).eq('id', old.id)); old.student_id = sid; bySid.set(sid, old); }
        else { const row = await run(sb.from('sup_students').insert({ group_id: G.id, full_name: plainName(en.full_name), norm_name: old ? k + '#' + en.student_no : k, student_id: sid }).select().single()); supSt.push(row); bySid.set(sid, row); byNorm.set(row.norm_name, row); }
      }
      // 2) الخانات
      const ups = [], dels = [];
      for (const r of chosen) {
        const ss = bySid.get(picks.get(r.i));
        activeSlots().forEach((slot, si) => {
          const c = r.cells[si];
          if (c?.r.type === 'sym') ups.push({ group_id: G.id, sup_student_id: ss.id, week_no: W, day_no: slot.d, kind: slot.k, symbol_id: c.r.sym.id, source: 'import' });
          else dels.push({ ss: ss.id, d: slot.d, k: slot.k });
        });
      }
      for (let i = 0; i < ups.length; i += 200) await run(sb.from('sup_marks').upsert(ups.slice(i, i + 200), { onConflict: 'sup_student_id,week_no,day_no,kind' }));
      for (const x of dels) await run(sb.from('sup_marks').delete().eq('sup_student_id', x.ss).eq('week_no', W).eq('day_no', x.d).eq('kind', x.k));
      await saveLayout();
      toast(`تم حفظ الأسبوع ${W}: ${chosen.length} طالبة، ${ups.length} خانة ✅`, 'success', 5000);
      $('#ir-res').insertAdjacentHTML('beforeend', `<div class="alert ok" style="margin-top:.6rem">تم الحفظ. افتحي <a href="#/sgroup/${G.id}?tab=track">متابعة المجموعة</a> للتأكد، أو الصقي تقرير الأسبوع التالي.</div>`);
    } catch (err) { toastError(err); }
    btn.disabled = false;
  }

  $('#ir-course').addEventListener('change', e => { st.course = e.target.value; drawGroups(); loadGroup(); });
  $('#ir-group').addEventListener('change', e => { st.group = e.target.value; loadGroup(); });
  $('#ir-week').addEventListener('change', e => { st.week = +e.target.value; if (st.parsed) drawResult(); });
  if (st.course) { drawGroups(); await loadGroup(); } else $('#ir-group').innerHTML = '<option value="">اختاري الدورة أولًا</option>';
}
