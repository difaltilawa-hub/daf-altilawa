// نقل طالبة أثناء الدورة إلى فترة ثانية أو معلمة ثانية (تحديث 108).
// سجل الطالبة في الفترة ينتقل كما هو بتقييماته، وجدول student_transfers يحفظ من أي لقاء بدأت مع الجديدة:
// ما قبله باسم المعلمة السابقة، وما بعده باسم الحالية. ما يراه كل حساب تحدده my_moves في 108_transfer.sql.
import { rpc } from './db.js';
import { esc, options, modal, formModal, confirmDialog, toast, toastError, arCompare, fmtDate } from './ui.js';
import { plainName, normalizeName } from './normalize.js';
import { periodOrder } from './bycourse.js';

const noSql = e => ['PGRST202', '42883'].includes(e?.raw?.code);
const MEET = ['الأول', 'الثاني'], meet = (w, d) => `الأسبوع ${w}، اللقاء ${MEET[d - 1]}`;
const slot = (w, d) => w * 2 + d - 2, unslot = n => [Math.ceil(n / 2), n % 2 ? 1 : 2];
const whenOf = p => [p.days, p.time].map(x => (x || '').trim()).filter(Boolean).join(' · ');
const perText = p => [p.name, whenOf(p)].filter(Boolean).join(' · ');
const place = p => `أ. ${p.teacher || '—'} (${perText(p)})`;
const sameTeacher = x => !!x.from.tid && x.from.tid === x.to.tid;

/** كل نقل يخص الحساب، الأقدم أولًا. [] قبل تنفيذ الملف */
export const loadMoves = (course = null) => rpc('my_moves', { p_course: course }).catch(e => { if (noSql(e)) return []; throw e; });

// ------------------------------------------------ تقييمات كل معلمة وحدها
/** لقاءات الطالبة مقسومة على معلماتها بالترتيب: [{ teacher, tid, pid, period, time, has(w, m), move }]. moves لهذه الطالبة في هذه الفترة، وnow = معلمتها الحالية */
export function segments(moves, now) {
  let from = 0; const out = [], part = (who, lo, hi, move) => out.push({ ...who, has: (w, m) => { const n = slot(w, +String(m).replace('m', '')); return n >= lo && n < hi; }, move });
  for (const x of moves) { const at = slot(x.w, x.d); if (at > from) part({ teacher: x.from.teacher, tid: x.from.tid, pid: x.from.pid, period: x.from.name, time: x.from.time }, from, at, x); from = Math.max(from, at); }
  part(now, from, Infinity, null); return out;
}
/** Map: سجل الفترة ← نقلاته */
export const movesByPs = list => { const by = new Map(); for (const x of list) { const k = x.ps; if (!by.has(k)) by.set(k, []); by.get(k).push(x); } return by; };

// ------------------------------------------------ صفحة المعلمة
/** آخر مقرر من المعلمة السابقة، تحت اسم الطالبة عند الجديدة */
export function lastPlaceHtml(moves) {
  const x = (moves || []).filter(y => !sameTeacher(y)).at(-1); if (!x || !x.ask) return '';
  return `<div class="tp-juz" data-moved title="آخر مقرر لها مع معلمتها السابقة">${x.reached ? `🏁 <b>آخر مقرر</b> مع أ. ${esc(x.from.teacher)}: <b>${esc(x.reached)}</b>` : `⏳ بانتظار آخر مقرر من أ. ${esc(x.from.teacher)}`}</div>`;
}
/** معلمة هذا اللقاء إذا كان قبل انتقال الطالبة إلى tid، وإلا فارغ */
export const beforeMove = (moves, tid, w, m) => { const x = (moves || []).find(y => slot(w, m) < slot(y.w, y.d)); return x && x.from.tid !== tid ? x.from.teacher || 'معلمة سابقة' : ''; };
/** عند المعلمة السابقة: من انتقلن من عندها، وخانة آخر مقرر لكل واحدة */
export const formerHtml = (moves, tid) => {
  const l = moves.filter(x => x.from.tid === tid && x.ask && x.live && x.write), due = l.filter(x => !x.reached); if (!l.length) return '';
  const row = x => `<div class="cb-line"><b>${esc(plainName(x.name))}</b> <small class="muted">من ${esc(perText(x.from))} إلى ${esc(place(x.to))}</small>${x.reason ? `<br><small>السبب: ${esc(x.reason)}</small>` : ''}
    <div style="display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;margin-top:.3rem"><input class="inline-input" data-last="${x.id}" maxlength="300" style="flex:1 1 180px;max-width:380px" value="${esc(x.reached || '')}" placeholder="مثال: سورة البقرة آية 25" aria-label="آخر مقرر: ${esc(plainName(x.name))}"><button type="button" class="btn sm" data-last-save="${x.id}">حفظ</button></div></div>`;
  return `<details class="alert ${due.length ? 'warn' : ''} no-print" id="tp-moved" style="margin-top:1rem" ${due.length ? 'open' : ''}><summary style="cursor:pointer"><b>${due.length ? '📖 طالبات انتقلن من عندك: اكتبي آخر مقرر لكل طالبة' : 'طالبات انتقلن من عندك'}</b> (${l.length})</summary>
    <div class="muted" style="margin:.3rem 0">ما تكتبينه يظهر لمعلمتها الجديدة.</div>${[...due, ...l.filter(x => x.reached)].map(row).join('')}</details>`;
};
export const saveLast = async (id, text) => { await rpc('transfer_reached', { p_id: id, p_text: text.trim() }); dispatchEvent(new CustomEvent('dt-moved')); };

// ------------------------------------------------ جرس التنبيهات
const RECENT = 14 * 864e5;
/** للمعلمة السابقة حتى تكتب آخر مقرر، وللجديدة، ولمشرفتها والإدارة ما عدا من نقلتها */
export async function moveAlerts() {
  return (await loadMoves()).filter(x => x.live).reverse().flatMap(x => {
    const same = sameTeacher(x), fresh = Date.now() - new Date(x.at) < RECENT, why = x.reason ? `السبب: ${x.reason}` : '', way = `من ${place(x.from)} إلى ${place(x.to)}`, base = { type: 'move', title: plainName(x.name), sub: x.course };
    const mine = tid => `#/teacher/${tid}?course=${x.cid}`, lines = (...l) => l.filter(Boolean).join('. ');
    if (x.former && !same) return x.ask && !x.reached ? [{ ...base, href: `${mine(x.from.tid)}&period=all`, parts: [{ key: `move|${x.id}|ask`, text: lines(`اكتبي آخر مقرر وصلت له. انتقلت إلى ${place(x.to)}`, why) }] }] : [];
    if (x.current && fresh) return [{ ...base, read: true, href: `${mine(x.to.tid)}&period=${x.to.pid}`, parts: [{ key: `move|${x.id}|${x.reached ? 'r' : 'new'}`, text: lines(same ? `تغيّرت فترتها ${way}` : `انتقلت إليك ${way}`, why, x.reached && `آخر مقرر: ${x.reached}`) }] }];
    if (x.mine || x.former || x.current || !fresh) return [];
    return [{ ...base, read: true, href: '#', open: () => openMove(x), parts: [{ key: `move|${x.id}|info`, text: same ? `تغيّرت فترتها ${way}` : way }] }];
  });
}

/** تفاصيل نقل، ومنها تكتب الإدارة أو المشرفة آخر مقرر إذا تأخرت المعلمة السابقة */
export function openMove(x, onSaved) {
  const ask = x.ask && x.write && x.live;
  const body = `<dl class="kv"><dt>من</dt><dd>${esc(place(x.from))}</dd><dt>إلى</dt><dd>${esc(place(x.to))}</dd><dt>أول لقاء في الفترة الجديدة</dt><dd>${meet(x.w, x.d)}</dd><dt>تاريخ النقل</dt><dd>${fmtDate(String(x.at).slice(0, 10))}</dd>${x.reason ? `<dt>السبب</dt><dd>${esc(x.reason)}</dd>` : ''}</dl>`;
  if (!ask) return modal({ title: `🔄 ${plainName(x.name)}`, body, foot: '<button class="btn ghost" data-close>إغلاق</button>' });
  return formModal({ title: `🔄 ${plainName(x.name)}`, submitText: 'حفظ',
    fields: `${body}<div class="field" style="margin-top:1rem"><label for="mv-last">آخر مقرر وصلت له مع أ. ${esc(x.from.teacher)}</label><input id="mv-last" name="last" maxlength="300" value="${esc(x.reached || '')}" placeholder="مثال: سورة البقرة آية 25"><div class="help">${x.reached ? 'يظهر لمعلمتها الجديدة.' : 'المعلمة السابقة ما كتبته بعد. تقدرين تكتبينه عنها، ويظهر لمعلمتها الجديدة.'}</div></div>`,
    onSubmit: async d => { await saveLast(x.id, d.last); toast('تم الحفظ'); await onSaved?.(); } });
}

// ------------------------------------------------ زر «نقل طالبة»
/** courses: الدورات غير المنتهية */
export async function openTransfer({ courses, course = null, onSaved }) {
  const list = [...courses].sort((a, b) => b.course_no - a.course_no); if (!list.length) return toast('لا توجد دورة جارية أو قادمة', 'warn');
  const first = list.find(c => c.id === course) || list.find(c => c.status === 'running') || list[0];
  let B = null, moves = [], sid = '', c = first, seq = 0;
  const m = modal({ title: '🔄 نقل طالبة', wide: true, body: `<div id="mv">${list.length > 1 ? `<div class="field"><label for="mv-c">الدورة</label><select id="mv-c">${options(list, first.id)}</select></div>` : ''}<div id="mv-b"><div class="loader"></div></div></div>`,
    foot: '<button type="button" class="btn" id="mv-go" disabled>متابعة</button><button type="button" class="btn ghost" data-close>إغلاق</button>' });
  const $ = s => m.el.querySelector(s), box = $('#mv-b'), go = $('#mv-go');
  const per = id => B.periods.find(p => p.id === id), stu = () => B.students.find(s => s.ps === sid), weeks = () => Math.max(1, c.weeks_count || 5);
  const now = () => { if (!c.start_date) return 1; const d = Math.floor((Date.now() - new Date(c.start_date + 'T00:00:00')) / 864e5); return slot(Math.min(weeks(), Math.max(1, Math.floor(d / 7) + 1)), 1); };
  const load = async () => {
    const my = ++seq; B = null; sid = ''; go.disabled = true; box.innerHTML = '<div class="loader"></div>';
    try {
      const [b, l] = await Promise.all([rpc('my_move_board', { p_course: c.id }), loadMoves(c.id)]); if (my !== seq) return;
      B = b; moves = l.filter(x => x.live).reverse(); B.periods.sort((a, z) => arCompare(a.teacher, z.teacher) || periodOrder({ sort_order: a.sort, name: a.name }, { sort_order: z.sort, name: z.name })); B.students.sort((a, z) => arCompare(a.name, z.name)); draw();
    } catch (e) { if (my === seq) box.innerHTML = `<div class="alert ${noSql(e) ? 'warn' : 'err'}">${noSql(e) ? 'نفّذي ملف التحديث <b>108_transfer.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.' : esc(e.message)}</div>`; }
  };
  const draw = () => {
    if (!B.students.length) { box.innerHTML = '<div class="alert">ما فيه طالبات عند المعلمات في هذه الدورة بعد.</div>'; return; }
    const twice = new Map(); for (const s of B.students) twice.set(s.sid, (twice.get(s.sid) || 0) + 1);
    box.innerHTML = `<div class="field"><label for="mv-q">الطالبة</label><input type="search" id="mv-q" placeholder="ابحثي بالاسم" autocomplete="off"><select id="mv-s" size="6" style="margin-top:.4rem;height:auto" aria-label="اختاري الطالبة">${B.students.map(s => `<option value="${s.ps}">${esc(plainName(s.name))}${twice.get(s.sid) > 1 ? ` · ${esc(place(per(s.pid)))}` : ''}</option>`).join('')}</select></div>
      <div id="mv-d"></div>
      ${moves.length ? `<details style="margin-top:1rem" ${moves.some(x => x.ask && !x.reached) ? 'open' : ''}><summary style="cursor:pointer"><b>الطالبات اللي انتقلن في هذه الدورة (${moves.length})</b></summary>${moves.map(x => `<div class="cb-line" style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;justify-content:space-between"><span><b>${esc(plainName(x.name))}</b> <small class="muted">من ${esc(place(x.from))} إلى ${esc(place(x.to))}</small>${!x.ask ? '' : x.reached ? `<br><small>🏁 آخر مقرر: ${esc(x.reached)}</small>` : `<br><span class="badge warn">بانتظار آخر مقرر من أ. ${esc(x.from.teacher)}</span>`}</span><button type="button" class="btn sm ghost" data-mv="${x.id}">${x.ask && x.write && !x.reached ? 'كتابته عنها' : 'التفاصيل'}</button></div>`).join('')}</details>` : ''}`;
  };
  const detail = () => {
    const s = stu(), cur = s && per(s.pid), d = $('#mv-d'); go.disabled = true; if (!s) { d.innerHTML = ''; return; }
    const ts = [...new Map(B.periods.filter(p => p.active && p.id !== s.pid).map(p => [p.tid, p.teacher]))].sort((a, b) => (b[0] === cur.tid) - (a[0] === cur.tid));
    const max = weeks() * 2, from = Math.min(max, Math.max(s.from || 1, s.last ? s.last + 1 : now()));
    d.innerHTML = `<div class="alert">الآن عند <b>${esc(place(cur))}</b></div>
      ${ts.length ? `<div class="field"><label for="mv-to">تنتقل إلى</label><select id="mv-to"><option value="">اختاري المعلمة والفترة</option>${ts.map(([id, n]) => `<optgroup label="${esc(n)}${id === cur.tid ? ' (معلمتها الحالية، تغيير الفترة فقط)' : ''}">${B.periods.filter(p => p.tid === id && p.id !== s.pid).map(p => `<option value="${p.id}">${esc(n)} · ${esc(perText(p))}${p.free == null ? '' : p.free > 0 ? ` · باقي ${p.free}` : ' · مكتملة'}</option>`).join('')}</optgroup>`).join('')}</select></div>
      <div class="field"><label for="mv-at">أول لقاء لها في الفترة الجديدة</label><select id="mv-at">${Array.from({ length: max }, (_, i) => i + 1).filter(n => n >= (s.from || 1)).map(n => `<option value="${n}" ${n === from ? 'selected' : ''}>${meet(...unslot(n))}</option>`).join('')}</select><div class="help">تقييماتها قبل هذا اللقاء تبقى باسم معلمتها الحالية.</div></div>
      <div class="field"><label for="mv-why">سبب النقل (اختياري)</label><textarea id="mv-why" rows="2" maxlength="500" placeholder="مثال: الوقت ما يناسبها"></textarea><div class="help">يوصل للمعلمات فقط.</div></div>` : '<div class="alert warn">ما فيه فترة ثانية في هذه الدورة. أضيفي الفترة من صفحة المعلمة أولًا.</div>'}`;
  };
  m.el.addEventListener('input', e => { if (e.target.id !== 'mv-q') return; const q = normalizeName(e.target.value); const seen = [...$('#mv-s').options].filter(o => { const hit = !q || normalizeName(o.textContent).includes(q); o.hidden = !hit; o.style.display = hit ? '' : 'none'; return hit; });
    const pick = q && seen.length === 1 ? seen[0].value : seen.some(o => o.value === sid) ? sid : ''; if (pick !== sid) { sid = pick; $('#mv-s').value = pick; detail(); } });
  m.el.addEventListener('change', e => { const t = e.target;
    if (t.id === 'mv-c') { c = list.find(x => x.id === t.value); load(); } else if (t.id === 'mv-s') { sid = t.value; detail(); } else if (t.id === 'mv-to') go.disabled = !t.value; });
  m.el.addEventListener('click', e => { const b = e.target.closest('[data-mv]'); if (b) openMove(moves.find(x => x.id === b.dataset.mv), load); });
  go.addEventListener('click', async () => {
    const s = stu(), a = per(s.pid), b = per($('#mv-to').value), [w, d] = unslot(+$('#mv-at').value), why = $('#mv-why').value.trim(), same = a.tid === b.tid, name = plainName(s.name);
    go.disabled = true;
    const asked = confirmDialog(`${name}\nمن: ${place(a)}\nإلى: ${place(b)}\nأول لقاء لها هناك: ${meet(w, d)}${s.last && slot(w, d) <= s.last ? '\n\n⚠️ عندها تقييم في هذا اللقاء أو بعده، وبيظهر باسم المعلمة الجديدة.' : ''}${b.free != null && b.free <= 0 ? '\n\n⚠️ الفترة الجديدة مكتملة العدد.' : ''}\n\n${same ? 'يوصل إشعار للمعلمة' : 'يوصل إشعار للمعلمتين'} والطالبة ومشرفتها والإدارة.`, { title: 'تأكيد النقل', confirmText: 'نعم، انقليها' });
    [...document.querySelectorAll('.modal-body > p')].at(-1).style.whiteSpace = 'pre-line';
    const ok = await asked;
    if (!ok) { go.disabled = false; return; }
    try { await rpc('transfer_student', { p_ps: s.ps, p_from: s.pid, p_to: b.id, p_week: w, p_day: d, p_reason: why || null }); toast(`تم نقل ${name} ✅`); dispatchEvent(new CustomEvent('dt-moved')); await load(); await onSaved?.(); }
    catch (e) { toastError(e); go.disabled = false; }
  });
  await load();
}

// ------------------------------------------------ الطالبة
/** ما يظهر في جرس الطالبة: موعدها الجديد فقط */
export const studentMoveAlerts = list => (list || []).map(x => ({ k: 'mv|' + x.id, ic: '🌷', t: x.teacher && !x.same ? `موعدك الجديد مع المعلمة ${esc(x.teacher)}` : 'موعدك الجديد', s: perText(x), tab: 'track' }));
