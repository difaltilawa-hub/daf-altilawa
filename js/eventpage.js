// صفحة المجموعة في الفعالية (تحديث 110): تُفتح بالرابط الخاص بلا دخول، وليس فيها أي رابط لباقي الموقع أو المجموعات.
// الإعجاب بدون حساب: الجهاز يُعرف برمز عشوائي محفوظ فيه.
import { rich, plain } from './rich.js';
import { rpc } from './db.js';
import { esc, toast, toastError, confirmDialog, formModal, loader } from './ui.js';
import { setPageCourse } from './theme.js';
import { lookAttr } from './eventlook.js';
import { ranked, MEDAL, HEART, picLoader, picImg, readPic, viewer, untilHtml, likesText, noSql } from './events.js';

const KEY = 'daf_device', NAME = 'daf_event_name';
let memo = null;
function deviceId() {
  if (memo) return memo;
  try { memo = localStorage.getItem(KEY); } catch { /* بدون تخزين */ }
  if (!/^[0-9a-f-]{36}$/.test(memo || '')) { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; memo = [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem(KEY, memo); } catch { /* بدون تخزين */ } }
  return memo;
}
const STATUS = { waiting: ['بانتظار قبول مشرفتك', 'warn'], ok: ['تم قبولها', 'ok'], no: ['لم تُقبل. تواصلي مع مشرفتك', 'err'] };

export async function renderEvent(root, token, brand) {
  const dev = deviceId(), args = { p_token: token, p_device: dev };
  root.innerHTML = `<div class="public-wrap one-font"><header class="public-top">${brand}</header><main class="content public-content"><div class="ev-wrap" id="ev">${loader()}</div></main></div>`;
  const el = root.querySelector('#ev'), pics = picLoader((ids, full) => rpc('event_pics', { ...args, p_ids: ids, p_full: full }));
  let d = null, order = [], busy = new Set(), timer = null, view = null, shape = '', turn = 0;
  const load = async () => { const t = ++turn, r = await rpc('event_page', args); if (t !== turn) return false; // رد قديم وصل بعد إعجاب جديد
    d = r; return true; };
  const gone = () => { el.innerHTML = '<div class="card" style="text-align:center"><h2>الرابط غير صحيح أو انتهت الفعالية</h2><p class="muted">اطلبي الرابط من مشرفتك.</p></div>'; };
  try { await load(); } catch (e) { el.innerHTML = `<div class="card" style="text-align:center"><p>${esc(noSql(e) ? 'هذه الصفحة لم تُجهّز بعد.' : e.message)}</p><button class="btn" onclick="location.reload()">إعادة المحاولة</button></div>`; return; }
  if (!d) return gone();
  setPageCourse(d.course_id); document.title = plain(d.title);

  const likeBtn = x => d.view !== 'likes' ? '' : d.stage === 'vote'
    ? `<button type="button" class="ev-like" data-like="${x.id}" aria-pressed="${!!x.liked}" aria-label="إعجاب بصورة ${esc(x.name)}، ${likesText(x.likes)}">${HEART}<span>${x.likes}</span></button>` : `<span class="ev-like" title="${likesText(x.likes)}">${HEART}<span>${x.likes}</span></span>`;
  const medal = x => d.view === 'likes' && x.rank && x.rank < 4 ? `<span class="ev-medal">${MEDAL[x.rank]}</span>` : '';
  const item = x => `<article class="ev-it" data-id="${x.id}"><button type="button" class="ev-open" data-open="${x.id}" aria-label="تكبير صورة ${esc(x.name)}"><span style="position:relative;display:block"><span data-medal></span>${picImg(x.id, x.name)}</span></button><b>${esc(x.name)}</b><span data-lk></span></article>`;
  const sorted = () => { const l = d.view === 'likes' ? ranked(d.entries) : d.entries; return d.winner ? [...l].sort((a, b) => (b.id === d.winner) - (a.id === d.winner)) : l; };

  /** ترتيب الصور من جديد مع حركة هادئة بدل القفز */
  function wall() {
    const w = el.querySelector('#ev-wall'); if (!w) return;
    const l = sorted(), old = new Map([...w.children].map(n => [n.dataset.id, n])), was = new Map([...old].map(([id, n]) => [id, n.getBoundingClientRect()]));
    w.classList.toggle('top', d.view === 'likes' && l.length > 3 && l.some(x => x.likes));
    const keep = new Set(l.map(x => x.id)); old.forEach((n, id) => { if (!keep.has(id)) n.remove(); });
    l.forEach((x, i) => { let n = old.get(x.id); if (!n) { const t = document.createElement('div'); t.innerHTML = item(x); n = t.firstElementChild; }
      n.className = `ev-it${i < 3 ? ` p${i + 1}` : ''}`; if (w.children[i] !== n) w.insertBefore(n, w.children[i] || null); });
    order = l.map(x => x.id); marks();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) for (const n of w.children) { const a = was.get(n.dataset.id); if (!a || !a.width) continue; const b = n.getBoundingClientRect(), x = a.left - b.left, y = a.top - b.top, s = a.width / b.width;
      if (Math.abs(x) > 2 || Math.abs(y) > 2 || Math.abs(s - 1) > .02) n.animate([{ transformOrigin: '0 0', transform: `translate(${x}px,${y}px) scale(${s})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 450, easing: 'ease' }); }
    pics.fill(el).catch(toastError);
  }
  /** الأعداد والميداليات فقط، بلا تغيير للترتيب */
  function marks() { const at = new Map(sorted().map(x => [x.id, x])); el.querySelectorAll('#ev-wall .ev-it').forEach(n => { const x = at.get(n.dataset.id); if (!x) return; const lk = n.querySelector('[data-lk]'), b = lk.querySelector('button.ev-like');
    n.querySelector('[data-medal]').innerHTML = medal(x);
    if (b && d.stage === 'vote') { b.setAttribute('aria-pressed', !!x.liked); b.setAttribute('aria-label', `إعجاب بصورة ${x.name}، ${likesText(x.likes)}`); b.querySelector('span').textContent = x.likes; } else lk.innerHTML = likeBtn(x); }); }
  const soon = () => { clearTimeout(timer); timer = setTimeout(wall, 900); };

  /** الأعلى تصويتًا، أو التي اختارتها الإدارة عند التعادل */
  const best = () => { const t = ranked(d.entries).filter(x => x.rank === 1); return d.entries.find(x => x.id === d.winner) || (t.length === 1 ? t[0] : null); };
  const sig = () => JSON.stringify([d.stage, d.adding, d.title, d.about, d.look, d.until, d.mine, d.name, d.view, !!d.entries.length, d.stage === 'ended' && best()?.id]);
  function draw() {
    const st = d.stage, vote = d.view === 'likes', one = best();
    shape = sig();
    const line = st === 'vote' ? (vote ? 'اضغطي على القلب في كل صورة تعجبك. تقدرين تختارين أكثر من صورة.' : '') : st === 'ended' ? (vote ? 'انتهى التصويت. شكرًا لمشاركتكن 🌸' : 'انتهت الفعالية. شكرًا لمشاركتكن 🌸')
      : d.adding ? (d.view === 'none' ? 'أرسلي صورتك من هنا.' : `أرسلي صورتك من هنا. تظهر الصور للجميع ${vote ? 'عند بدء التصويت' : 'بعد انتهاء الإرسال'}.`) : st === 'collect' ? `انتهى وقت إرسال الصور.${vote ? ' انتظري بدء التصويت 🌸' : ''}` : 'نجهّز الفعالية، وتبدأ قريبًا 🌸';
    const mine = d.adding || d.mine.length ? `<div class="card" id="ev-add"><div class="card-head"><h2>صوري</h2>${d.adding && d.mine.length < 3 ? '<button type="button" class="btn" id="ev-send">📷 إضافة صورة</button>' : ''}</div>${d.mine.length ? d.mine.map(x => `<div class="ev-mine">${picImg(x.id, x.name)}<div><b>${esc(x.name)}</b><br><span class="badge ${STATUS[x.status][1]}">${STATUS[x.status][0]}</span></div>${d.adding ? `<button type="button" class="btn sm ghost" data-unsend="${x.id}">حذف</button>` : ''}</div>`).join('') : '<p class="muted" style="margin:0">ما أرسلتِ صورة بعد.</p>'}</div>` : '';
    el.innerHTML = `<div class="card ev-head"><h1${lookAttr(d.look, 'title')}>${rich(d.title)}</h1><span class="ev-g">${esc(d.name)}</span>${d.about ? `<p class="ev-about"${lookAttr(d.look, 'about')}>${rich(d.about)}</p>` : ''}${line ? `<p class="muted" id="ev-line"${lookAttr({ about: { font: d.look?.about?.font } }, 'about')}>${line}</p>` : ''}${d.until ? `<div style="margin-top:1rem">${untilHtml(d, st === 'vote' ? (vote ? 'ينتهي التصويت بعد' : 'تنتهي الفعالية بعد') : 'ينتهي إرسال الصور بعد')}</div>` : ''}</div>
      ${st === 'ended' && vote && one ? `<div class="card ev-head" id="ev-win"><h2 style="margin:0">🏆 الأعلى تصويتًا: ${esc(one.name)}</h2>${one.likes ? `<div class="muted">${likesText(one.likes)}</div>` : ''}</div>` : ''}
      ${d.entries.length ? '' : mine}
      ${d.entries.length ? '<div class="ev-wall" id="ev-wall"></div>' : ['vote', 'ended'].includes(st) && d.view !== 'none' ? '<div class="card" style="text-align:center">لا توجد صور بعد</div>' : ''}
      ${d.entries.length ? `<div style="margin-top:1.4rem">${mine}</div>` : ''}`;
    wall(); pics.fill(el).catch(toastError);
  }
  const refresh = async () => { if (busy.size || document.hidden || !el.isConnected) return; const before = shape;
    if (!(await load()) || busy.size) return; if (!d) return gone();
    if (sig() !== before) draw(); else if (order.join() !== sorted().map(x => x.id).join()) wall(); else marks();
    view?.bar(); };

  async function like(id) {
    const x = d.entries.find(y => y.id === id); if (!x || busy.has(id) || d.stage !== 'vote') return;
    const on = !x.liked; busy.add(id); turn++; x.liked = on; x.likes += on ? 1 : -1; marks(); view?.bar(); // turn: تجاهل تحديثًا بدأ قبل الضغط
    try { const n = await rpc('event_like', { ...args, p_entry: id, p_on: on }); const y = d.entries.find(z => z.id === id); if (y) { y.likes = n; y.liked = on; } busy.delete(id); marks(); view?.bar(); soon(); }
    catch (e) { x.liked = !on; x.likes += on ? -1 : 1; busy.delete(id); marks(); view?.bar(); toastError(e); refresh().catch(() => {}); }
  }
  function send() {
    let pic = null, name = ''; try { name = localStorage.getItem(NAME) || ''; } catch { /* بدون تخزين */ }
    formModal({ title: '📷 إضافة صورة', submitText: 'إرسال', fields: `<div class="field"><label for="es-n">اسمك</label><input id="es-n" name="name" maxlength="80" required value="${esc(name)}"><div class="help">${d.view === 'none' ? 'يظهر لمشرفتك مع الصورة.' : 'يظهر تحت صورتك.'}</div></div>
      <div class="field"><label for="es-f">الصورة</label><input type="file" id="es-f" accept="image/*"><div id="es-p" style="margin-top:.6rem"></div></div><div class="field"><label for="es-t">وصف قصير (اختياري)</label><input id="es-t" name="note" maxlength="300"></div>`,
      onOpen: form => form.querySelector('#es-f').addEventListener('change', async e => { const f = e.target.files[0], p = form.querySelector('#es-p'); pic = null; if (!f) { p.innerHTML = ''; return; } p.innerHTML = loader();
        try { const r = await readPic(f); if (e.target.files[0] !== f) return; pic = r; p.innerHTML = '<img alt="الصورة التي اخترتها" style="max-width:100%;max-height:260px;border-radius:12px">'; p.firstChild.src = pic.thumb; } catch (err) { p.innerHTML = ''; e.target.value = ''; toast(err.message, 'warn'); } }),
      onSubmit: async f => { if (f.name.trim().length < 2) { toast('اكتبي اسمك', 'warn'); return false; } if (!pic) { toast('اختاري الصورة أولًا', 'warn'); return false; }
        const s = await rpc('event_send', { ...args, p_name: f.name.trim(), p_note: f.note.trim() || null, p_thumb: pic.thumb, p_data: pic.data });
        try { localStorage.setItem(NAME, f.name.trim()); } catch { /* بدون تخزين */ } toast(s === 'waiting' ? 'وصلت صورتك، وبانتظار قبول مشرفتك 🌸' : 'وصلت صورتك 🌸'); await load(); draw(); } });
  }
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-like], [data-open], [data-unsend], #ev-send'); if (!b) return;
    if (b.dataset.like) return like(b.dataset.like);
    if (b.id === 'ev-send') return send();
    if (b.dataset.open) { view = viewer({ id: b.dataset.open, list: () => order.map(id => d.entries.find(x => x.id === id)).filter(Boolean), load: pics.full, foot: likeBtn, onFoot: ev => { const k = ev.target.closest('[data-like]'); if (k) like(k.dataset.like); } }); return; }
    if (!(await confirmDialog('حذف صورتك من الفعالية؟', { danger: true, confirmText: 'حذف' }))) return;
    try { await rpc('event_unsend', { ...args, p_entry: b.dataset.unsend }); toast('تم الحذف'); } catch (err) { toastError(err); } await load().catch(() => {}); draw();
  });
  el.addEventListener('cd-end', () => setTimeout(() => refresh().catch(() => {}), 1200));
  draw();
  const poll = setInterval(() => { if (!el.isConnected) return clearInterval(poll); refresh().catch(() => {}); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh().catch(() => {}); });
}
