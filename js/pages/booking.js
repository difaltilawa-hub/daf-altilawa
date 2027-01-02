// الحجز المسبق (تحديث 103): تثبيت الحجز عند المعلمة نفسها، ثم حجز المتميزات، وقائمة كل معلمة للنسخ. من تظهر له الصفحة: من إعداداتها.
import { sb, run, rpc, isAdmin, getCourses, invalidate, session } from '../db.js';
import { mountRich } from '../rich.js';
import { esc, options, emptyState, toast, toastError, arCompare, confirmDialog, formModal, modal } from '../ui.js';
import { icon } from '../icons.js';
import { ROLE_SHORT } from '../constants.js';
import { plainName } from '../normalize.js';
import { setPageCourse } from '../theme.js';
import { countText, studentsText, periodOrder } from '../bycourse.js';
import { matchPeriod, listText, whenText, askCancel } from '../booking.js';
import { openUpload } from '../bookinglists.js';
import { openTransfer } from '../transfer.js';

const CSS = `<style>
.bk-bar{display:flex;gap:.6rem;flex-wrap:wrap;align-items:center;margin-bottom:1rem}.bk-p{margin-bottom:.9rem}.bk-h{display:flex;gap:.8rem;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;margin-bottom:.7rem}.bk-h h2{margin:0;font-size:1.1rem}.bk-h small{color:var(--muted);display:block}
.bk-to{min-width:min(300px,100%)}.bk-to label{font-size:.82rem;color:var(--muted)}.bk-to select{width:100%}.bk-l{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:.5rem}
.bk-s{display:flex;align-items:center;gap:.55rem;min-height:44px;border:1px solid var(--grey-pink-light);border-radius:12px;padding:.4rem .7rem;background:#fff;margin:0;font-weight:400}.bk-s .nm{flex:1;min-width:0;overflow-wrap:anywhere}.bk-s input{width:18px;height:18px;flex:none;accent-color:var(--rose-600)}.bk-s small{display:block;color:var(--muted)}.bk-s:has(.bk-a){flex-wrap:wrap}.bk-a{display:flex;gap:.45rem;flex:1 0 100%}.bk-a .btn{flex:1;justify-content:center;min-height:38px}
.bk-x{display:flex;gap:.7rem;align-items:center;justify-content:space-between;flex-wrap:wrap}.bk-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr));gap:.9rem;align-items:start}.bk-per{border:1px solid var(--rose-200);border-radius:14px;padding:.85rem 1rem;background:#fff}.bk-per .top{display:flex;justify-content:space-between;gap:.5rem;align-items:flex-start}.bk-per h3{margin:0;font-size:1rem}.bk-per ol{margin:.2rem 0 .6rem;padding-inline-start:1.6rem}.bk-per .hd{font-weight:700;color:var(--rose-800);margin-top:.6rem}.bk-per .acts{display:flex;gap:.5rem;flex-wrap:wrap}.bk-per small{color:var(--muted)}
.bk-w{display:grid;grid-template-columns:1fr 84px 84px;align-items:stretch}.bk-w>*{padding:.45rem 0;border-bottom:1px solid var(--grey-pink-light);min-height:44px;display:flex;align-items:center}.bk-w .nm{flex-direction:column;align-items:flex-start;justify-content:center;overflow-wrap:anywhere}.bk-w label{justify-content:center;margin:0}.bk-w .h{font-size:.82rem;color:var(--muted);text-align:center;justify-content:center}.bk-w input{width:20px;height:20px;accent-color:var(--rose-600)}.bk-w small{color:var(--muted)}</style>`;
const by = (a, b) => arCompare(a.name, b.name), noSql = e => ['PGRST202', '42883'].includes(e?.raw?.code);
const WHY = { time: ['ok', 'الوقت متطابق'], name: ['warn', 'الوقت غير مكتوب، تطابق الاسم فقط'], hand: ['info', 'اخترتيها بيدك'], diff: ['grey', 'بدون تثبيت'] };
const TAG = { fix: 'تثبيت', top: 'متميزة' };
const bare = p => whenText(p) === p.name ? p.name : `${p.name} (${whenText(p)})`;
async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch { modal({ title: 'انسخي النص', body: `<textarea rows="14" style="width:100%">${esc(text)}</textarea>`, foot: null }); } }


/** من تظهر لها الصفحة، ومن ترى حجز المتميزات، ونص السؤال. لصاحبة الإعدادات وحدها */
async function openSettings(saved) {
  const d = await rpc('my_booking_settings'), l = d.people.sort(by);
  formModal({ title: 'إعدادات الحجز المسبق', submitText: 'حفظ',
    fields: `<div class="field"><label for="bk-ask">السؤال الذي يصل للطالبة</label><textarea id="bk-ask" name="ask" rows="2" maxlength="400">${esc(d.ask)}</textarea></div>
      <div class="field"><label>من تظهر لها الصفحة</label>${l.length ? `<div class="bk-w"><span class="h"></span><span class="h">تظهر لها الصفحة</span><span class="h">ترى حجز المتميزات</span>
        ${l.map(p => `<span class="nm">${esc(p.name)}<small>${p.roles.map(r => ROLE_SHORT[r]).join(' + ')}</small></span><label><input type="checkbox" data-w="page" value="${p.id}" aria-label="تظهر الصفحة: ${esc(p.name)}" ${p.page ? 'checked' : ''}></label><label><input type="checkbox" data-w="top" value="${p.id}" aria-label="ترى حجز المتميزات: ${esc(p.name)}" ${p.top ? 'checked' : ''} ${p.page ? '' : 'disabled'}></label>`).join('')}</div>` : '<p class="muted">لا توجد حسابات مشرفات مفعّلة بعد.</p>'}
        <small class="muted">أنتِ ترين كل شيء دائمًا. ومن لم تحدديها ما تظهر لها الصفحة في القائمة.</small></div>`,
    onOpen: f => { mountRich(f.ask); f.addEventListener('change', e => { if (e.target.dataset.w !== 'page') return; const t = f.querySelector(`[data-w=top][value="${e.target.value}"]`); t.disabled = !e.target.checked; if (t.disabled) t.checked = false; }); },
    onSubmit: async (v, f) => { const ids = k => [...f.querySelectorAll(`[data-w=${k}]:checked`)].map(x => x.value);
      await rpc('booking_settings_save', { p_ask: v.ask, p_page: ids('page'), p_top: ids('top') }); toast('تم حفظ الإعدادات'); await saved(); } });
}

export async function render(el, { query = {} } = {}) {
  invalidate('courses');
  const adm = isAdmin(), me = session.booking || {}, courses = await getCourses(), list = courses.filter(c => c.status !== 'finished').sort((a, b) => a.course_no - b.course_no);
  const st = { c: (list.find(c => c.id === query.course) || list.find(c => c.status === 'upcoming') || list.at(-1))?.id, tab: 'fix', t: '' };
  let B, off = new Set(), hand = new Map(), busy = false;
  const head = `${CSS}<div class="page-head"><div><h1>📌 الحجز المسبق</h1><div class="sub">${adm ? `تثبيت حجز الطالبات عند معلماتهن${me.top ? '، ثم حجز المتميزات' : ''}` : 'ردود طالباتك على تثبيت الحجز، وقائمة كل معلمة'}</div></div><div class="actions">${me.page && list.length ? '<button type="button" class="btn" data-transfer>🔄 نقل طالبة</button>' : ''}${me.owner ? '<button type="button" class="btn secondary" data-settings>⚙️ الإعدادات</button>' : ''}</div></div>`;
  const old103 = `${head}<div class="alert warn">${adm ? 'نفّذي ملف التحديث <b>103_booking.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.' : 'هذه الصفحة لم تُجهّز بعد.'}</div>`;
  const settings = () => openSettings(async () => { session.booking = await rpc('my_booking_access'); await render(el, { query }); });
  if (!me.page) { // لم تُحفظ الإعدادات بعد: لا يظهر شيء قبل اختيار من يراه
    try { await rpc('my_booking_settings'); } catch (e) { if (!noSql(e)) throw e; el.innerHTML = old103; return; }
    el.innerHTML = `${head}<div class="card"><h2 style="margin-top:0">قبل البداية: من تظهر لها هذه الصفحة؟</h2><p>اختاري المشرفات أو المديرة، ومن ترى حجز المتميزات معك. وبعد الحفظ ما يقدر أحد يغيّر هذه الإعدادات غيرك.</p><button type="button" class="btn" data-settings>⚙️ اختيار الإعدادات</button></div>`;
    el.onchange = null; el.onclick = e => { if (e.target.closest('[data-settings]')) settings().catch(toastError); }; return;
  }
  if (!st.c) { el.onclick = e => { if (e.target.closest('[data-settings]')) settings().catch(toastError); }; el.innerHTML = `${head}<div class="card">${emptyState(adm ? 'أنشئي الدورة القادمة وأضيفي فترات معلماتها، ثم ارجعي هنا' : 'لا توجد دورة قادمة بعد', 'calendar')}</div>`; return; }
  const load = async () => { B = await rpc('my_booking_board', { p_course: st.c }); B.periods.sort((a, b) => arCompare(a.teacher, b.teacher) || periodOrder({ sort_order: a.sort, name: a.name }, { sort_order: b.sort, name: b.name })); B.old?.sort((a, b) => arCompare(a.teacher, b.teacher) || a.sort - b.sort || arCompare(a.name, b.name)); };
  try { await load(); } catch (e) { if (!noSql(e)) throw e; el.innerHTML = old103; return; }
  const per = id => B.periods.find(p => p.id === id), offer = (kind, s) => B.offers.find(o => o.kind === kind && o.s === s);
  const target = o => hand.has(o.id) ? { to: hand.get(o.id), why: hand.get(o.id) ? 'hand' : 'diff' } : matchPeriod(o, B.periods.filter(p => p.tid === o.tid && p.active));
  const where = id => { const p = per(id); return p ? `${p.teacher} · ${whenText(p)}` : ''; };
  // حالة الطالبة: محجوزة الآن، أو ردّها، أو لم يُرسل لها
  const state = (o, placed) => placed ? ['ok', o?.status === 'yes' ? '✅ وافقت' : '✅ لها مكان', where(placed)] : !o ? null : o.status === 'yes' ? ['grey', 'أُزيلت من الفترة', ''] : o.status === 'no' ? ['grey', 'اعتذرت', ''] : ['warn', '⏳ بانتظار ردها', ''];
  // رد الطالبة في الواتساب: تثبيت، أو إلغاء (قبل الحجز أو بعده)
  const acts = (s, o) => { const b = (k, c, t) => `<button type="button" class="btn sm ${c}" data-${k}="${o.id}" aria-label="${t} ${esc(plainName(s.name))}">${t}</button>`;
    const l = !o ? [] : s.placed ? (o.status === 'yes' && o.period === s.placed ? [...(o.kind === 'top' ? [b('yes', 'secondary', 'تغيير الفترة')] : []), b('no', 'ghost', 'إلغاء')] : []) : [b('yes', 'secondary', 'تثبيت'), ...(o.status === 'waiting' ? [b('no', 'ghost', 'إلغاء')] : [])];
    return l.length ? `<span class="bk-a">${l.join('')}</span>` : ''; };
  const can = k => k === 'top' ? me.top : adm; // من ترسل
  const row = (k, s, o, { pick, more = '' } = {}) => { const x = state(o, s.placed), sub = [x?.[2] || more, o?.by && `سجّلته ${o.by}`].filter(Boolean).map(esc).join('<br>');
    return x ? `<div class="bk-s" data-s="${s.id}"><span class="nm">${esc(plainName(s.name))}${sub ? `<small>${sub}</small>` : ''}</span><span class="badge ${x[0]}">${x[1]}</span>${acts(s, o)}</div>`
      : !can(k) ? `<div class="bk-s" data-s="${s.id}"><span class="nm">${esc(plainName(s.name))}</span><span class="badge grey">لم يُرسل لها</span></div>`
      : `<label class="bk-s" data-s="${s.id}"><input type="checkbox" data-pick="${s.id}" ${pick && !off.has(s.id) ? 'checked' : ''} ${pick ? '' : 'disabled'}><span class="nm">${esc(plainName(s.name))}</span></label>`; };
  const stat = (t, n, c = '', h = '') => `<div class="stat ${c}"><div class="label">${t}</div><div class="value">${n}</div>${h ? `<div class="hint">${h}</div>` : ''}</div>`;
  const stats = (kind, left) => { const l = B.offers.filter(o => o.kind === kind), ok = l.filter(o => o.status === 'yes').length, w = l.filter(o => o.status === 'waiting' && !o.placed).length, no = l.filter(o => o.status === 'no' && !o.placed).length;
    return `<div class="stats">${stat('لم يُرسل لهن', left)}${stat('بانتظار الرد', w, 'warn')}${stat(kind === 'fix' ? 'وافقن' : 'حجزن', ok, 'ok')}${stat('اعتذرن', no)}</div>`; };
  const sends = () => { const seen = new Set(), out = [];
    if (st.tab === 'fix') for (const o of B.old) { const { to } = target(o); if (to) for (const s of o.students) if (!s.placed && !offer('fix', s.id) && !seen.has(s.id)) { seen.add(s.id); if (!off.has(s.id)) out.push({ s: s.id, from: o.id, to }); } }
    if (st.tab === 'top') for (const s of B.top) if (!s.placed && !offer('top', s.id) && !off.has(s.id)) out.push({ s: s.id });
    return out; };
  const bar = (kind, n) => { const open = B[kind + '_open'], sent = B.offers.some(o => o.kind === kind);
    return `<div class="bk-bar">${can(kind) ? `<button type="button" class="btn" data-send ${n && !busy ? '' : 'disabled'}>${icon('inbox')} إرسال للمحددات (${n})</button>` : ''}
      ${sent ? `<button type="button" class="btn secondary" data-remind>📋 نسخ تذكير للواتساب</button>${can(kind) ? `<button type="button" class="btn ghost" data-open="${open ? 0 : 1}">${open ? '🔒 إغلاق' : '🔓 فتح'} ${kind === 'fix' ? 'تثبيت الحجز' : 'حجز المتميزات'}</button>` : ''}${open || !(B.fix_open || B.top_open) ? '' : '<span class="badge grey">مغلق، الطالبات ما يقدرن يردّن</span>'}` : ''}</div>`; };

  const fix = () => {
    const old = B.old.filter(o => o.students.length), left = old.reduce((a, o) => a + o.students.filter(s => !s.placed && !offer('fix', s.id) && target(o).to).length, 0);
    if (!old.length) return `<div class="card">${emptyState(adm ? 'لا توجد دورة سابقة فيها طالبات عند المعلمات' : 'لا توجد طالبات في مجموعتك من الدورة السابقة', 'users')}</div>`;
    const fits = old.filter(o => target(o).to || hand.has(o.id) || o.students.some(s => offer('fix', s.id))); // ما ليس لها وقت مطابق لا تظهر
    if (!fits.length) return `<div class="card">${emptyState('ما فيه فترات متطابقة عند المعلمات أنفسهن إلى الآن. تأكدي أن أوقات الفترات مكتوبة في الدورتين', 'clock')}</div>`;
    const card = o => { const t = target(o), mine = B.periods.filter(p => p.tid === o.tid), w = WHY[t.why];
      return `<div class="card bk-p" data-old="${o.id}"><div class="bk-h"><div><h2>${esc(o.teacher)}</h2><small>${esc(B.from.name)}: ${esc(bare(o))}</small></div>
        <div class="bk-to" ${adm ? '' : 'hidden'}><label for="to-${o.id}">فترتها في الدورة الجديدة <span class="badge ${w[0]}">${w[1]}</span></label><select id="to-${o.id}" data-to ${mine.length ? '' : 'disabled'}><option value="">بدون تثبيت</option>${mine.map(p => `<option value="${p.id}" ${p.id === t.to ? 'selected' : ''}>${esc(bare(p))}${p.free == null ? '' : ` · باقي ${Math.max(0, p.free)}`}</option>`).join('')}</select></div></div>
        ${adm && t.to && per(t.to).free != null && o.students.filter(s => !s.placed && !offer('fix', s.id) && !off.has(s.id)).length > per(t.to).free ? `<div class="alert warn">المحددات أكثر من المقاعد الباقية (${Math.max(0, per(t.to).free)}). اللي توافق أول تاخذ المكان.</div>` : ''}
        <div class="bk-l">${[...o.students].sort(by).map(s => row('fix', s, offer('fix', s.id), { pick: !!t.to })).join('')}</div></div>`; };
    return `${stats('fix', left)}${bar('fix', sends().length)}${fits.map(card).join('')}`;
  };
  const top = () => {
    const l = [...B.top].sort(by), left = l.filter(s => !s.placed && !offer('top', s.id)).length, wait = B.fix_open && B.offers.some(o => o.kind === 'fix' && o.status === 'waiting' && !o.placed);
    return `${stats('top', left)}${!l.length ? `<div class="card">${emptyState(B.from ? `ما فيه متميزات في ${esc(B.from.name)} إلى الآن. يظهرن لما تكتمل خانات الدورة، أو تضيفينهن من صفحة الدورة` : 'لا توجد دورة سابقة', 'star')}</div>` : `
      ${wait ? '<div class="alert">تثبيت الحجز ما زال مفتوحًا. مقاعد اللي ما ردّن محفوظة لهن، وما تظهر للمتميزات إلا بعد إغلاق التثبيت.</div>' : ''}${bar('top', sends().length)}<div class="card"><div class="card-head"><h2>متميزات ${esc(B.from.name)} (${l.length})</h2></div><div class="bk-l">${l.map(s => row('top', s, offer('top', s.id), { pick: true })).join('')}</div></div>`}`;
  };
  const split = p => { const s = [...p.students].sort((a, b) => a.at.localeCompare(b.at) || by(a, b)).map(x => ({ ...x, name: plainName(x.name) })); return [s.filter(x => x.kind), s.filter(x => !x.kind)]; };
  const textOf = p => listText(p, ...split(p).map(l => l.map(s => s.name)));
  const lists = () => {
    const ts = [...new Map(B.periods.map(p => [p.tid, p.teacher]))]; if (!ts.length) return `<div class="card">${emptyState('ما أُضيفت فترات المعلمات في هذه الدورة بعد', 'clock')}</div>`;
    if (!ts.some(([id]) => id === st.t)) st.t = '';
    const ol = (l, from) => l.length ? `<ol start="${from}">${l.map(s => `<li>${esc(s.name)}${TAG[s.kind] ? ` <small>${TAG[s.kind]}</small>` : ''}</li>`).join('')}</ol>` : '<small>لا يوجد بعد</small>';
    return `<div class="filters"><div><label for="bk-t">المعلمة</label><select id="bk-t"><option value="">كل المعلمات</option>${ts.map(([id, n]) => `<option value="${id}" ${id === st.t ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div></div>
      ${ts.filter(([id]) => !st.t || id === st.t).map(([id, n]) => { const ps = B.periods.filter(p => p.tid === id);
        return `<div class="card bk-p" data-t="${id}"><div class="card-head"><h2>${esc(n)}</h2><div style="display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="btn" data-copy-t="${id}">📋 نسخ القائمة</button><button type="button" class="btn secondary" data-up="${id}">📥 رفع القائمة المكتملة</button></div></div><div class="bk-list">${ps.map(p => { const [pre, rest] = split(p), all = pre.length + rest.length;
          return `<div class="bk-per" data-per="${p.id}"><div class="top"><div><h3>${esc((p.days || '').trim() || p.name)}</h3><small>${esc([p.time, p.days ? p.name : ''].filter(Boolean).join(' · ')) || 'الوقت غير مكتوب'}</small></div><span class="badge ${p.seats && all >= p.seats ? 'ok' : ''}">${p.seats ? `${all} من ${p.seats}` : studentsText(all)}</span></div>
            <div class="hd">الحجز المسبق 📌</div>${ol(pre, 1)}<div class="hd">حجز الطالبات</div>${ol(rest, pre.length + 1)}
            <div class="acts"><button type="button" class="btn sm secondary" data-copy-p="${p.id}">📋 نسخ الفترة</button>${adm ? `<button type="button" class="btn sm ghost" data-edit="${p.id}">✏️ الأيام والوقت والعدد</button>` : ''}</div></div>`; }).join('')}</div></div>`; }).join('')}`;
  };

  const draw = () => {
    setPageCourse(st.c);
    const tabs = [['fix', '🔄 تثبيت الحجز'], ['top', '🎖 حجز المتميزات'], ['lists', '📋 قوائم المعلمات']].filter(x => x[0] !== 'top' || me.top);
    el.innerHTML = `${head}${list.length > 1 ? `<div class="filters"><div><label for="bk-c">الدورة الجديدة</label><select id="bk-c">${options(list, st.c)}</select></div></div>` : ''}
      <div class="tabs">${tabs.map(([k, t]) => `<button type="button" data-tab="${k}" class="${st.tab === k ? 'active' : ''}">${t}</button>`).join('')}</div>${B.fix_open || B.top_open ? adm ? '<div class="alert bk-x"><span>الحجز مفتوح: المتميزة تقدر تغيّر فترتها، واللي ثبّتت تقدر تغيّر ردها.</span><button type="button" class="btn" data-open="0" data-k="all">🔒 إغلاق الحجز</button></div>' : '' : B.offers.length ? '<div class="alert">🔒 الحجز مغلق: ما تقدر أي طالبة تعدّل حجزها، والتعديل للمشرفات والإدارة فقط.</div>' : ''}<div id="bk-body">${{ fix, top, lists }[st.tab]()}</div>`;
  };
  const refresh = async () => { await load(); if (el.querySelector('#bk-body')) draw(); };
  const answer = async (o, yes, period, msg) => { await rpc('booking_answer', { p_offer: o.id, p_yes: yes, p_period: period }); toast(msg); await refresh(); };
  const choose = o => { const l = B.periods.filter(x => x.active && x.id !== o.placed && (x.free == null || x.free > 0)); if (!l.length) return toast('اكتملت كل الفترات', 'warn');
    formModal({ title: `${o.placed ? 'تغيير فترة' : 'تثبيت'} ${plainName(o.name)}`, submitText: o.placed ? 'تغيير' : 'تثبيت', fields: `<div class="field"><label for="bk-v">الفترة اللي اختارتها</label><select id="bk-v" name="v" required><option value="">اختاري الفترة</option>${l.map(x => `<option value="${x.id}">${esc(where(x.id))}</option>`).join('')}</select></div>`,
      onSubmit: d => answer(o, true, d.v, `${o.placed ? 'تم تغيير فترة' : 'تم تثبيت'} ${plainName(o.name)}`) }); };
  const sure = o => askCancel(`ينلغي حجز <b>${esc(plainName(o.name))}</b> عند المعلمة ${esc(where(o.placed))}، ويرجع المقعد فاضي.`, 'إلغاء حجزها');
  const edit = p => formModal({ title: `${p.teacher} · ${p.name}`, submitText: 'حفظ',
    fields: `<div class="field"><label>الأيام</label><input name="days" maxlength="100" list="bk-days" value="${esc(p.days)}" placeholder="الاثنين / الأربعاء"><datalist id="bk-days">${[...new Set(['الأحد / الثلاثاء', 'الاثنين / الأربعاء', ...B.periods.map(x => x.days).filter(Boolean)])].map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div class="field"><label>الوقت</label><input name="time" maxlength="100" value="${esc(p.time)}" placeholder="12:30 - 2:00 الظهر"></div>
      <div class="field"><label>أقصى عدد للطالبات</label><input name="seats" type="number" min="0" max="500" inputmode="numeric" value="${p.seats ?? ''}"><small class="muted">فارغ = بلا حد. إذا اكتمل العدد تختفي الفترة من خيارات المتميزات.</small></div>`,
    onSubmit: async d => { await run(sb.from('teacher_periods').update({ days: d.days.trim() || null, time_text: d.time.trim() || null, seats: d.seats === '' ? null : +d.seats }).eq('id', p.id)); toast('تم الحفظ'); await refresh(); } });

  draw();
  el.onchange = async e => { const t = e.target;
    if (t.id === 'bk-c') { st.c = t.value; off = new Set(); hand = new Map(); try { await refresh(); } catch (x) { toastError(x); } }
    else if (t.id === 'bk-t') { st.t = t.value; draw(); }
    else if (t.dataset.pick) { t.checked ? off.delete(t.dataset.pick) : off.add(t.dataset.pick); draw(); el.querySelector(`[data-pick="${t.dataset.pick}"]`)?.focus({ preventScroll: true }); }
    else if (t.matches('[data-to]')) { const id = t.closest('[data-old]').dataset.old; hand.set(id, t.value); draw(); el.querySelector(`[data-old="${id}"] [data-to]`)?.focus({ preventScroll: true }); } };
  el.onclick = async e => { const b = e.target.closest('button'); if (!b || !el.contains(b)) return;
    try {
      if (b.matches('[data-transfer]')) await openTransfer({ courses: list, onSaved: refresh });
      else if (b.matches('[data-settings]')) await settings();
      else if (b.dataset.tab) { st.tab = b.dataset.tab; off = new Set(); draw(); await refresh(); }
      else if (b.dataset.up) openUpload({ course: st.c, all: B.periods, periods: B.periods.filter(p => p.tid === b.dataset.up), onSaved: refresh });
      else if (b.dataset.yes) { const o = B.offers.find(x => x.id === b.dataset.yes); if (o.kind === 'top') return choose(o); b.disabled = true; await answer(o, true, null, `تم تثبيت ${plainName(o.name)}`); }
      else if (b.dataset.no) { const o = B.offers.find(x => x.id === b.dataset.no); if (o.placed && !await sure(o)) return; b.disabled = true; await answer(o, false, null, `تم إلغاء ${o.placed ? 'حجز ' : ''}${plainName(o.name)}`); }
      else if (b.dataset.edit) edit(per(b.dataset.edit));
      else if (b.dataset.copyP) await copy(textOf(per(b.dataset.copyP)), 'تم نسخ الفترة ✅');
      else if (b.dataset.copyT) await copy(B.periods.filter(p => p.tid === b.dataset.copyT).map(textOf).join('\n\n\n'), 'تم نسخ القائمة ✅');
      else if (b.matches('[data-remind]')) await copy(`${st.tab === 'fix' ? '📌 بدأ تثبيت الحجز عند معلماتكن للدورة القادمة' : '🎖 بدأ حجز المتميزات للدورة القادمة'}.\nادخلي صفحتك في الموقع، ومن القائمة اختاري «الرسائل»:\n${location.origin + location.pathname}#/student-area?tab=msgs`, 'تم نسخ التذكير ✅');
      else if (b.dataset.open) { const k = b.dataset.k || st.tab; if (k === 'all' && !await confirmDialog('بعد الإغلاق ما تقدر أي طالبة ترد أو تعدّل حجزها، ويبقى التعديل للمشرفات والإدارة فقط.', { title: 'إغلاق الحجز', confirmText: 'إغلاق الحجز' })) return; b.disabled = true; await rpc('booking_open', { p_course: st.c, p_kind: k, p_open: b.dataset.open === '1' }); await refresh(); }
      else if (b.matches('[data-send]')) { const kind = st.tab, rows = sends();
        if (!await confirmDialog(`${kind === 'fix' ? 'يوصل سؤال الاستمرار مع المعلمة' : 'توصل الفترات المتاحة'} إلى ${countText(rows.length, 'طالبة واحدة', 'طالبتين', 'طالبات', 'طالبة')} في صفحاتهن، مع إشعار على جوال اللي مفعّلته.`, { title: 'إرسال الحجز المسبق', confirmText: 'إرسال' })) return;
        busy = true; draw(); let n; try { n = await rpc('booking_send', { p_course: st.c, p_from: B.from.id, p_kind: kind, p_rows: rows }); } finally { busy = false; }
        toast(`أُرسل إلى ${countText(n, 'طالبة واحدة', 'طالبتين', 'طالبات', 'طالبة')}`); await refresh(); }
    } catch (x) { toastError(x); if (!el.querySelector('.modal')) draw(); } };
}
