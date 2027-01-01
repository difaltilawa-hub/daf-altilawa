// الفعاليات للإدارة والمشرفات (تحديث 110): #/events قائمة، و#/events/<id> فعالية واحدة بكل صفحات مجموعاتها.
// الإدارة ترى كل المجموعات وتدير الفعالية. المشرفة ترى صفحة مجموعتها: تنسخ الرابط وتقبل الصور وتضيفها.
import { rich, plain, mountRich } from '../rich.js';
import { rpc, isAdmin } from '../db.js';
import { setPageCourse } from '../theme.js';
import { esc, options, formModal, modal, toast, toastError, confirmDialog, emptyState, loader } from '../ui.js';
import { icon } from '../icons.js';
import { makkahTime } from '../uploads.js';
import { refreshBell } from '../alerts.js';
import { toMakkah, fromMakkah } from '../countdown.js';
import { lookField, mountLook, saveLook } from '../eventlook.js';
import { stageText, pageUrl, ranked, MEDAL, HEART, picLoader, picImg, readPic, viewer, copyText, likesText, noSql, NEED_SQL } from '../events.js';

const badge = e => { const [t, c] = stageText(e); return `<span class="badge ${c}">${t}</span>`; };
const ok = p => p.entries.filter(x => x.status === 'ok'), waiting = p => p.entries.filter(x => x.status === 'waiting'), sum = (l, f) => l.reduce((n, x) => n + f(x), 0);
const eventRow = (e, course) => { const w = sum(e.pages || [], p => waiting(p).length);
  return `<div class="bc-row"><span style="font-size:1.5rem" aria-hidden="true">📷</span><div><b>${rich(e.title)}</b> ${badge(e)}<small>${course ? `${esc(e.course)} · ` : ''}الصور: ${sum(e.pages || [], p => ok(p).length)}${w ? ` · بانتظار القبول: ${w}` : ''}</small></div><a class="btn sm ghost" href="#/events/${e.id}">فتح</a></div>`; };

/** زر «الفعاليات» أعلى صفحة الدورة (تحديث 111): يعرض عددها، ويفتح نافذة فيها فعاليات الدورة وإضافة فعالية */
export function mountEvents(btn, course) {
  const get = () => rpc('my_events', { p_course: course.id }), count = l => { btn.textContent = `🎉 الفعاليات${l.length ? ` (${l.length})` : ''}`; };
  get().then(count).catch(() => {}); // الخطأ يظهر داخل النافذة عند فتحها
  btn.addEventListener('click', async () => {
    const m = modal({ title: `🎉 فعاليات ${course.name}`, body: loader() });
    m.body.addEventListener('click', e => { if (e.target.closest('a')) m.close(); });
    try {
      const list = await get(); count(list);
      m.body.innerHTML = `<div class="bc-bar"><button type="button" class="btn sm" data-new>${icon('plus')} إضافة فعالية</button></div>${list.map(e => eventRow(e)).join('') || '<div class="bc-none">ما أضفتِ فعالية لهذه الدورة بعد</div>'}`;
      m.body.querySelector('[data-new]').addEventListener('click', () => { m.close(); eventForm(null, course.id, id => { location.hash = '#/events/' + id; }); });
    } catch (e) { m.body.innerHTML = `<div class="alert ${noSql(e) ? 'warn' : 'err'}" style="margin:0">${noSql(e) ? NEED_SQL : esc(e.message)}</div>`; }
  });
}

/** إعدادات الفعالية */
function eventForm(e, courseId, done) {
  const time = (k, label, help) => `<div class="field" data-f="${k}"><label for="ef-${k}">${label}</label><input type="datetime-local" id="ef-${k}" name="${k}" value="${toMakkah(e?.[k])}"><div class="help">${help}</div></div>`;
  const sw = (k, label, help, on) => `<div class="field" data-f="${k}"><label class="check"><input type="checkbox" name="${k}" ${on ? 'checked' : ''}> ${label}</label><div class="help">${help}</div></div>`;
  formModal({ title: e ? 'إعدادات الفعالية' : 'إضافة فعالية تصوير', submitText: e ? 'حفظ' : 'إنشاء الفعالية', fields: `
    <div class="field"><label for="ef-t">اسم الفعالية</label><input id="ef-t" name="title" required maxlength="300" value="${esc(e?.title || '')}" placeholder="مثال: مسابقة أجمل صورة">${lookField('title', e?.look)}</div>
    <div class="field"><label for="ef-a">نص للطالبات (اختياري)</label><textarea id="ef-a" name="about" rows="3" maxlength="2000" placeholder="فكرة الفعالية وشروطها">${esc(e?.about || '')}</textarea>${lookField('about', e?.look)}</div>
    ${sw('can_add', 'الطالبات يضفن صورهن من الرابط', 'بدونه تضيف الصور الإدارة والمشرفة فقط.', e ? e.can_add : true)}
    ${sw('approve', 'لا تظهر صورة الطالبة إلا بعد القبول', 'تقبلها مشرفتها أو الإدارة.', e ? e.approve : true)}
    <div class="field"><label for="ef-v">ماذا ترى الطالبات؟</label><select id="ef-v" name="view">${options([{ id: 'likes', name: 'الصور مع التصويت' }, { id: 'show', name: 'الصور بدون تصويت' }, { id: 'none', name: 'لا يرين صور بعضهن' }], e?.view || 'likes')}</select></div>
    <div class="field"><label for="ef-w">الصفحات</label><select id="ef-w" name="whole">${options([{ id: '', name: 'صفحة ورابط لكل مجموعة' }, { id: '1', name: 'صفحة واحدة لكل طالبات الدورة' }], e?.whole ? '1' : '')}</select></div>
    ${time('collect_until', 'آخر موعد لإرسال الصور (اختياري)', 'بتوقيت مكة. يظهر للطالبات عداد، ويقفل الإرسال وحده.')}
    ${time('ends_at', 'موعد انتهاء التصويت (اختياري)', 'بتوقيت مكة. يظهر للطالبات عداد، وينتهي التصويت وحده. بدون موعد تنهينه بالزر.')}`,
  onOpen: f => { mountRich(f.title); mountRich(f.about); mountLook(f); const sync = () => { f.querySelector('[data-f=approve]').hidden = f.querySelector('[data-f=collect_until]').hidden = !f.can_add.checked; f.querySelector('[data-f=ends_at] label').textContent = `موعد انتهاء ${f.view.value === 'likes' ? 'التصويت' : 'الفعالية'} (اختياري)`; }; f.addEventListener('change', sync); sync(); },
  onSubmit: async f => {
    const c = f.can_add ? fromMakkah(f.collect_until) : null, v = fromMakkah(f.ends_at);
    if (c && v && c >= v) { toast('موعد انتهاء التصويت لازم يكون بعد آخر موعد لإرسال الصور', 'warn'); return false; }
    if ([[c, e?.collect_until], [v, e?.ends_at]].some(([a, b]) => a && new Date(a) <= new Date() && a !== (b && new Date(b).toISOString()))) { toast('اختاري موعدًا لم يأتِ بعد', 'warn'); return false; }
    const id = await rpc('event_save', { p_id: e?.id || null, p_course: courseId, p_title: f.title, p_about: f.about, p_can_add: f.can_add, p_approve: f.approve, p_view: f.view, p_whole: !!f.whole, p_collect_until: c, p_ends_at: v });
    try { await saveLook(id, f, e?.look); toast(e ? 'تم الحفظ' : 'أُنشئت الفعالية'); }
    catch (err) { toast(noSql(err) ? 'حُفظت الفعالية، أما الخط واللون فيحتاجان تنفيذ ملف 113_event_look.sql في Supabase' : `حُفظت الفعالية، ولم يُحفظ الخط واللون: ${err.message}`, 'warn', 8000); }
    done(id); } });
}

async function list(el) {
  let l; try { l = await rpc('my_events'); } catch (e) { if (!noSql(e)) throw e; el.innerHTML = `<div class="alert warn">${NEED_SQL}</div>`; return; }
  el.innerHTML = `<div class="page-head"><div><h1>🎉 الفعاليات</h1></div></div><div class="card">${l.map(e => eventRow(e, true)).join('') || emptyState('لا توجد فعاليات', 'heart')}</div>`;
}

export async function render(el, { id }) {
  if (!id) return list(el);
  const pics = picLoader((ids, full) => rpc('my_event_pics', { p_ids: ids, p_full: full })), closed = new Set();
  let e, busy = false, view = null;
  const load = async () => { e = (await rpc('my_events', { p_event: id }))[0]; if (e) e.pages ||= []; };
  try { await load(); } catch (err) { if (!noSql(err)) throw err; el.innerHTML = `<div class="alert warn">${NEED_SQL}</div>`; return; }
  if (!e) { el.innerHTML = '<div class="alert err">الفعالية غير موجودة</div>'; return; }
  setPageCourse(e.course_id); const adm = isAdmin();
  const all = () => e.pages.flatMap(p => p.entries), find = k => all().find(x => x.id === k), pageOf = k => e.pages.find(p => p.entries.some(x => x.id === k));
  const votes = () => e.view === 'likes';

  function stageHtml() {
    const s = e.stage, b = (to, t, c = '') => `<button type="button" class="btn ${c}" data-stage="${to}">${t}</button>`, v = votes();
    const start = b('vote', v ? '❤️ بدء التصويت' : '🖼️ عرض الصور للطالبات'), end = b('ended', v ? '🏁 إنهاء التصويت' : '🏁 إنهاء الفعالية');
    const btns = { prep: (e.can_add ? b('collect', '📷 فتح إرسال الصور') : '') + (e.view === 'none' ? '' : start.replace('class="btn', `class="btn${e.can_add ? ' secondary' : ''}`)),
      collect: (e.view === 'none' ? end : start) + b('prep', 'إيقاف الإرسال', 'ghost'), vote: end + b(e.can_add ? 'collect' : 'prep', v ? 'إيقاف التصويت والرجوع' : 'إخفاء الصور والرجوع', 'ghost'), ended: e.view === 'none' ? (e.can_add ? b('collect', 'إعادة فتح الإرسال', 'ghost') : '') : b('vote', v ? 'إعادة فتح التصويت' : 'إعادة العرض', 'ghost') }[s];
    const say = { prep: 'الطالبات يرين «تبدأ قريبًا» إذا فتحن الرابط.', collect: 'الطالبات يرسلن صورهن، ولا يرين صور بعضهن الآن.', vote: v ? 'الطالبات يصوتن الآن، وإرسال الصور مقفل.' : 'الصور ظاهرة للطالبات.', ended: v ? 'التصويت مقفل، والنتيجة ظاهرة للطالبات.' : 'انتهت الفعالية.' }[s];
    const t = s === 'collect' && e.collect_until ? [new Date(e.collect_until) <= new Date(e.now) ? 'انتهى وقت إرسال الصور' : 'يقفل إرسال الصور', e.collect_until] : s === 'vote' && e.ends_at ? ['تنتهي وحدها', e.ends_at] : null;
    return `<div class="card"><div class="ev-st"><h2 style="margin:0">المرحلة</h2>${badge(e)}</div><p class="muted">${say}${t ? ` ${t[0]}: <b>${makkahTime(t[1])}</b> (توقيت مكة).` : ''}</p>${adm ? `<div class="ev-st">${btns}</div>` : ''}</div>`;
  }
  const card = (x, p, n) => `<article class="ev-it" data-id="${x.id}"><button type="button" class="ev-open" data-open="${x.id}" aria-label="تكبير صورة ${esc(x.name)}"><span style="position:relative;display:block">${votes() && x.rank && x.rank < 4 ? `<span class="ev-medal">${MEDAL[x.rank]}</span>` : ''}${picImg(x.id, x.name)}</span></button><b>${esc(x.name)}</b>${n || ''}</article>`;
  function pageHtml(p) {
    const w = waiting(p), no = p.entries.filter(x => x.status === 'no'), l = votes() ? ranked(ok(p)) : ok(p), tops = l.filter(x => x.rank === 1), tie = e.stage === 'ended' && votes() && tops.length > 1, win = p.winner && l.find(x => x.id === p.winner) || (e.stage === 'ended' && tops.length === 1 ? tops[0] : null);
    return `<details class="card bc" data-evp="${p.id}" ${closed.has(p.id) ? '' : 'open'}><summary><span class="bc-t"><h3 style="margin:0">🌸 ${esc(p.name)} (${l.length})</h3>${w.length ? `<small class="muted">بانتظار القبول: ${w.length}</small>` : ''}</span></summary><div class="bc-in">
      <div class="ev-link"><button type="button" class="btn sm" data-copy="${p.token}">${icon('link')} نسخ رابط المجموعة</button><a class="btn sm ghost" href="${esc(pageUrl(p.token))}" target="_blank" rel="noopener">فتح الصفحة كما تراها الطالبات</a><button type="button" class="btn sm secondary" data-addpics="${p.id}">${icon('plus')} إضافة صور</button></div>
      ${win ? `<div class="alert ok" data-win>🏆 الصورة الأعلى تصويتًا: <b>${esc(win.name)}</b>${win.likes ? ` (${likesText(win.likes)})` : ''} <button type="button" class="btn sm secondary" data-down="${win.id}">${icon('download')} تنزيل الصورة</button></div>` : ''}
      ${tie && !win ? `<div class="alert warn" data-tie>تعادلت ${tops.length} صور في المركز الأول.${adm ? ' اختاري واحدة:' : ' الاختيار عند الإدارة.'}${adm ? `<div class="ev-row" style="justify-content:flex-start">${tops.map(x => `<button type="button" class="btn sm" data-winner="${x.id}">${esc(x.name)}</button>`).join('')}</div>` : ''}</div>` : ''}
      ${w.length ? `<h4 style="margin:.2rem 0 .6rem">بانتظار القبول (${w.length})</h4><div class="ev-grid" data-wait>${w.map(x => card(x, p, `<div class="ev-row"><button type="button" class="btn sm" data-ok="${x.id}">✅ قبول</button><button type="button" class="btn sm ghost" data-no="${x.id}">رفض</button></div>`)).join('')}</div><h4 style="margin:1.2rem 0 .6rem">الصور المقبولة (${l.length})</h4>` : ''}
      ${l.length ? `<div class="ev-grid" data-ok-list>${l.map(x => card(x, p, votes() ? `<span class="ev-like">${HEART}<span>${x.likes}</span></span>` : '')).join('')}</div>` : w.length ? '' : '<div class="bc-none">لا توجد صور بعد</div>'}
      ${no.length ? `<details style="margin-top:1rem"><summary class="muted">الصور المرفوضة (${no.length})</summary><div class="ev-grid" style="margin-top:.6rem">${no.map(x => card(x, p, `<div class="ev-row"><button type="button" class="btn sm ghost" data-ok="${x.id}">قبولها</button></div>`)).join('')}</div></details>` : ''}</div></details>`;
  }
  function draw() {
    const stat = (t, n, h, c) => `<div class="stat ${c}"><div class="label">${t}</div><div class="value">${n}</div>${h ? `<div class="hint">${h}</div>` : ''}</div>`;
    el.innerHTML = `<div class="page-head"><div><h1>${rich(e.title)}</h1><div class="sub">${adm ? `<a href="#/course/${e.course_id}">${esc(e.course)}</a>` : esc(e.course)}</div></div>${adm ? `<div class="actions"><button type="button" class="btn secondary" data-edit>${icon('settings')} إعدادات الفعالية</button><button type="button" class="btn danger" data-del>حذف الفعالية</button></div>` : ''}</div>
      <div class="stats">${stat('الصور المقبولة', sum(e.pages, p => ok(p).length), '', 'accent')}${stat('بانتظار القبول', sum(e.pages, p => waiting(p).length), '', 'warn')}${votes() ? stat('الإعجابات', sum(e.pages, p => sum(ok(p), x => x.likes)), '', 'ok') + stat('المشاركات في التصويت', sum(e.pages, p => p.voters), 'محسوبة بعدد الأجهزة', '') : ''}</div>
      ${stageHtml()}${e.pages.map(pageHtml).join('') || '<div class="alert warn">لا توجد مجموعات مشرفات في هذه الدورة بعد. أضيفيها من صفحة الدورة ثم ارجعي هنا، فتظهر صفحاتها.</div>'}`;
    el.querySelectorAll('[data-evp]').forEach(d => d.addEventListener('toggle', () => d.open ? closed.delete(d.dataset.evp) : closed.add(d.dataset.evp)));
    pics.fill(el).catch(toastError);
  }
  const again = async () => { await load(); if (!e) { location.hash = '#/'; return; } draw(); view?.el.isConnected && view.bar(); };
  const act = async (f, msg) => { if (busy) return; busy = true; try { await f(); if (msg) toast(msg); await again(); refreshBell(true).catch(() => {}); } catch (err) { toastError(err); } finally { busy = false; } };

  async function download(k) { const x = find(k), d = await pics.full(k); if (!d) throw new Error('هذه الصورة لم تعد موجودة');
    const u = URL.createObjectURL(await (await fetch(d)).blob()), a = document.createElement('a'); a.href = u; a.download = `${pageOf(k).name} - ${x.name}.jpg`.replace(/[\\/:*?"<>|]/g, ' '); a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); }
  function addPics(p) {
    const picked = []; let sending = false;
    const m = modal({ title: `إضافة صور: ${p.name}`, body: `<div class="field"><label for="ap-f">اختاري صورة أو أكثر</label><input type="file" id="ap-f" accept="image/*" multiple></div><div class="ev-pick" id="ap-l"></div>`, foot: '<button type="button" class="btn" id="ap-go" disabled>إضافة</button><button type="button" class="btn ghost" data-close>إلغاء</button>' }), $ = s => m.el.querySelector(s);
    const paint = () => { $('#ap-go').disabled = sending || !picked.length; $('#ap-go').textContent = picked.length > 1 ? `إضافة الصور (${picked.length})` : 'إضافة'; };
    $('#ap-f').addEventListener('change', async ev => { const files = [...ev.target.files]; ev.target.value = '';
      for (const f of files) try { const r = { ...(await readPic(f)), el: document.createElement('div') }; r.el.innerHTML = '<img alt=""><div class="field"><label>اسم صاحبة الصورة<input maxlength="80" data-n></label><label>وصف قصير (اختياري)<input maxlength="300" data-t></label><button type="button" class="btn sm ghost" style="margin-top:.3rem">إزالة</button></div>';
        r.el.querySelector('img').src = r.thumb; r.el.querySelector('button').onclick = () => { if (sending) return; picked.splice(picked.indexOf(r), 1); r.el.remove(); paint(); }; picked.push(r); $('#ap-l').appendChild(r.el); paint(); } catch (err) { toast(`${f.name}: ${err.message}`, 'warn'); } });
    $('#ap-go').addEventListener('click', async () => {
      const miss = picked.find(r => !r.el.querySelector('[data-n]').value.trim()); if (miss) { toast('اكتبي اسم صاحبة كل صورة', 'warn'); miss.el.querySelector('[data-n]').focus(); return; }
      sending = true; paint(); let n = 0;
      try { while (picked.length) { const r = picked[0]; await rpc('event_staff_add', { p_page: p.id, p_name: r.el.querySelector('[data-n]').value.trim(), p_note: r.el.querySelector('[data-t]').value.trim() || null, p_thumb: r.thumb, p_data: r.data }); picked.shift(); r.el.remove(); n++; } m.close(); toast(n > 1 ? `أُضيفت الصور (${n})` : 'أُضيفت الصورة'); }
      catch (err) { toastError(err); } finally { sending = false; paint(); await again().catch(toastError); } });
  }
  function open(k) {
    const st = find(k).status, p = pageOf(k).id, src = () => { const l = (e.pages.find(x => x.id === p)?.entries || []).filter(x => x.status === st); return votes() && st === 'ok' ? ranked(l) : l; };
    view = viewer({ id: k, list: src, load: pics.full, foot: x => `${x.status !== 'ok' ? `<button type="button" class="btn" data-ok="${x.id}">✅ قبول</button>` : ''}${x.status === 'waiting' ? `<button type="button" class="btn ghost" data-no="${x.id}">رفض</button>` : ''}<button type="button" class="btn secondary" data-down="${x.id}">${icon('download')} تنزيل</button><button type="button" class="btn ghost" data-name="${x.id}">${icon('edit')} الاسم</button><button type="button" class="btn danger" data-rm="${x.id}">حذف</button>`, onFoot: (ev, x, v) => click(ev, v) });
  }
  async function click(ev, v) {
    const b = ev.target.closest('button'); if (!b) return; const s = b.dataset;
    if (s.copy) return copyText(pageUrl(s.copy), 'تم نسخ الرابط');
    if (s.addpics) return addPics(e.pages.find(p => p.id === s.addpics));
    if (s.open) return open(s.open);
    if (s.ok || s.no) { const last = s.ok || s.no; await act(() => rpc('event_review', { p_entry: last, p_ok: !!s.ok }), s.ok ? 'تم القبول' : 'تم الرفض'); v?.close(); return; }
    if (s.down) return download(s.down).catch(toastError);
    if (s.winner) return act(() => rpc('event_winner', { p_entry: s.winner }), 'تم الاختيار');
    if (s.name) { const x = find(s.name); return formModal({ title: 'تعديل الاسم والوصف', fields: `<div class="field"><label for="en-n">اسم صاحبة الصورة</label><input id="en-n" name="name" required maxlength="80" value="${esc(x.name)}"></div><div class="field"><label for="en-t">وصف قصير (اختياري)</label><input id="en-t" name="note" maxlength="300" value="${esc(x.note || '')}"></div>`, onSubmit: async f => { await rpc('event_entry_save', { p_entry: x.id, p_name: f.name, p_note: f.note }); toast('تم الحفظ'); await again(); } }); }
    if (s.rm) { const x = find(s.rm); if (!(await confirmDialog(`حذف صورة «${x.name}» نهائيًا${x.likes ? ` مع ${likesText(x.likes)}` : ''}؟ لا يمكن التراجع.`, { danger: true, confirmText: 'حذف' }))) return; await act(() => rpc('event_entry_delete', { p_entry: x.id }), 'تم الحذف'); v?.close(); return; }
    if ('edit' in s) return eventForm(e, e.course_id, () => again().catch(toastError));
    if ('del' in s) { if (!(await confirmDialog(`حذف الفعالية «${plain(e.title)}» بكل صورها وأصواتها نهائيًا؟ نزّلي الصور التي تحتاجينها أولًا.`, { danger: true, confirmText: 'حذف الفعالية', requireText: 'حذف' }))) return; try { await rpc('event_delete', { p_id: e.id }); toast('حُذفت الفعالية'); location.hash = '#/course/' + e.course_id; } catch (err) { toastError(err); } return; }
    if (s.stage) { const w = sum(e.pages, p => waiting(p).length); let q = null;
      if (s.stage === 'vote' && e.stage !== 'ended') q = `${w ? `باقي ${w} بانتظار القبول، ولن تظهر حتى تُقبل. ` : ''}${votes() ? 'تظهر الصور المقبولة للطالبات ويبدأ التصويت، ويُقفل إرسال الصور.' : 'تظهر الصور المقبولة للطالبات، ويُقفل إرسال الصور.'}`;
      if (s.stage === 'ended') q = votes() ? 'يُقفل التصويت وتظهر النتيجة للطالبات.' : 'تنتهي الفعالية عند الطالبات.';
      if (q && !(await confirmDialog(q, { confirmText: 'متابعة' }))) return; return act(() => rpc('event_stage', { p_id: e.id, p_stage: s.stage }), 'تم التغيير'); }
  }
  el.addEventListener('click', ev => click(ev).catch(toastError));
  draw();
  const timer = setInterval(() => { if (!el.isConnected) return clearInterval(timer); if (busy || document.hidden || document.querySelector('.modal-backdrop')) return; const was = JSON.stringify({ ...e, now: 0 }); load().then(() => { if (!e || !el.isConnected) return; if (JSON.stringify({ ...e, now: 0 }) !== was && !document.querySelector('.modal-backdrop')) draw(); }).catch(() => {}); }, 30000);
}
