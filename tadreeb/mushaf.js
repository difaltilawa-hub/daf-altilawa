// المصحف في خانة ملاحظات المعلمة، داخل صفحة التدريب (تحديث 084). تفتحه tadreeb.js بالدالة openMushaf، ويبقى كل شيء في هذا الجهاز.
// نص الآيات يُقرأ من quran.json كما هو، ولا يُكتب منه شيء هنا. imlai.json: الكلمات بالرسم الإملائي، لنص الملاحظة فقط.
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'daf_mushaf_train_1';
const KIND = { jali: 'لحن جلي', khafi: 'لحن خفي' };
const TYPES = { jali: ['تغيير حركة', 'حذف حركة', 'حذف حرف', 'زيادة حرف', 'إبدال حرف'], khafi: ['غنة', 'مد', 'تفخيم أو ترقيق', 'مخرج', 'قلقلة'] };


let P, SURAS, IML, st, cur = null, sel = null, toastT;
const fresh = () => ({ types: TYPES, notes: [], text: {}, last: {}, big: false, seq: 1 });
let G = { on: false }; // خطوات الشرح داخل المصحف
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const notesOf = (sid, meet) => st.notes.filter(n => n.s === sid && n.meet === meet);
const kindClass = list => list.some(n => n.kind === 'jali') ? 'm-jali' : list.length ? 'm-khafi' : '';

// ---------- المصحف ----------
const pageOf = i => { let a = 0, b = P.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (P[m].o <= i) a = m; else b = m - 1; } return P[a]; };
const word = i => { const p = pageOf(i); return p.w[i - p.o]; };
/** الآية التي فيها الكلمة: [السورة، الآية، بدايتها، نهايتها] بترقيم المصحف كله */
function ayahAt(i) { const p = pageOf(i), k = p.a.findLastIndex(a => a[2] <= i - p.o), a = p.a[k]; return [a[0], a[1], p.o + a[2], p.o + (p.a[k + 1]?.[2] ?? p.w.length)]; }
function ayahPos(s, n) { for (const p of P) for (const a of p.a) if (a[0] === s && a[1] === n) return ayahAt(p.o + a[2]); return null; }
const AR = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const sura = n => SURAS[n - 1][0];
const plain = w => w.replace(/^۞ /, '').replace(/[\u06D6-\u06DB\u06DE\u06E9]+$/u, '');
const where = n => { const [s, a] = ayahAt(n.i); return `${sura(s)} ${a}`; };
const noteHtml = n => `<span class="nt">${esc(where(n))}: ${n.ay ? 'الآية كاملة' : `<q>${esc(plain(word(n.i)))}</q>`} <span class="chip ${n.kind}">${esc(n.type)}${n.letter ? `، ${esc(n.letter)}` : ''}</span></span>`;

/** كلمات من موضع إلى موضع، سطرًا سطرًا كما في المصحف */
function pagesHtml(from, to, { notes = [], old = [], view = false } = {}) {
  let out = '';
  for (let p = pageOf(from); p && p.o < to; p = P[p.p]) {
    let h = '';
    p.l.forEach((ls, li) => {
      const le = p.l[li + 1] ?? p.w.length, a = Math.max(ls, from - p.o), b = Math.min(le, to - p.o); if (a >= b) return;
      const starts = p.a.find(x => x[2] === ls && x[1] === 1);
      if (starts && a === ls) h += `<span class="sura">سورة ${esc(sura(starts[0]))}</span>${SURAS[starts[0] - 1][2] && starts[0] !== 1 ? `<span class="bsm">${esc(P[0].w.slice(0, 4).join(' '))}</span>` : ''}`;
      const ws = [];
      for (let k = a; k < b; k++) {
        const i = p.o + k, mine = notes.filter(n => n.i === i && !n.ay), was = old.some(n => n.i === i && !n.ay);
        ws.push(`<span class="w ${kindClass(mine)} ${was ? 'old' : ''}" data-w="${i}" ${view ? '' : 'role="button" tabindex="0"'}>${esc(p.w[k])}</span>`);
        const nx = p.a.findIndex(x => x[2] === k + 1), end = nx > 0 || k === p.w.length - 1;
        if (end) { const y = ayahAt(i), m2 = notes.filter(n => n.ay && n.i === y[2]);
          ws.push(`<span class="an ${kindClass(m2)} ${old.some(n => n.ay && n.i === y[2]) ? 'old' : ''}" data-a="${y[2]}" ${view ? '' : `role="button" tabindex="0" aria-label="الآية ${y[1]} كاملة"`}>۝${AR(y[1])}</span>`); }
      }
      h += `<div class="ln">${ws.join(' ')}</div> `;
    });
    out += `<div class="page ${st.big ? 'big' : ''} ${view ? 'view' : ''}" data-page="${p.p}">${h}<div class="pno">الوجه ${p.p} · الجزء ${p.j}</div></div>`;
  }
  return out;
}
/** يكبّر خط الوجه إلى أكبر حجم تتسع له أسطره */
function fit(root) {
  root.querySelectorAll('.page:not(.big)').forEach(pg => {
    const lines = [...pg.querySelectorAll('.ln')], cs = getComputedStyle(pg), room = pg.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    pg.style.fontSize = '40px'; lines.forEach(l => { l.classList.remove('full'); l.style.width = 'max-content'; });
    const ws = lines.map(l => l.getBoundingClientRect().width), max = Math.max(...ws, 1), size = Math.min(34, 40 * room / max * .985);
    pg.style.fontSize = size + 'px';
    lines.forEach((l, i) => { l.style.width = ''; l.classList.toggle('full', ws[i] > max * .72 && lines.length > 1); });
  });
}
const letterName = seg => {
  const c = seg[0], N = { 'ا': 'الألف', 'ٱ': 'همزة الوصل', 'أ': 'الهمزة', 'إ': 'الهمزة', 'ء': 'الهمزة', 'ؤ': 'الهمزة', 'ئ': 'الهمزة', 'آ': 'الألف', 'ب': 'الباء', 'ت': 'التاء', 'ث': 'الثاء', 'ج': 'الجيم', 'ح': 'الحاء', 'خ': 'الخاء', 'د': 'الدال', 'ذ': 'الذال', 'ر': 'الراء', 'ز': 'الزاي', 'س': 'السين', 'ش': 'الشين', 'ص': 'الصاد', 'ض': 'الضاد', 'ط': 'الطاء', 'ظ': 'الظاء', 'ع': 'العين', 'غ': 'الغين', 'ف': 'الفاء', 'ق': 'القاف', 'ك': 'الكاف', 'ل': 'اللام', 'م': 'الميم', 'ن': 'النون', 'ه': 'الهاء', 'ة': 'التاء المربوطة', 'و': 'الواو', 'ي': 'الياء', 'ى': 'الألف المقصورة', 'ۥ': 'الواو الصغيرة', 'ۦ': 'الياء الصغيرة' };
  if (c === 'ـ') return seg.includes('ٔ') ? 'الهمزة' : seg.includes('ٰ') ? 'الألف الصغيرة' : 'الحرف الصغير';
  return N[c] ? (c === 'ٱ' ? N[c] : 'حرف ' + N[c]) : 'الحرف ' + c;
};
const letters = w => plain(w).match(/\P{M}\p{M}*/gu) || [];

// ---------- نافذة الطالبة ----------
/** o = { sid, name, meet, title, page, text, guide }. meet: رقم اللقاء في الدورة. done(نص الخانة، عدد الملاحظات) */
const openMushaf = (o, done) => {
  const { sid, meet } = o, before = st.notes.filter(n => n.s === sid && n.meet < meet).map(n => n.meet), at = before.length ? Math.max(...before) : 0, prev = at ? notesOf(sid, at) : [], last = st.last[sid + '|' + meet];
  // ما كُتب في الخانة باليد قبل فتح المصحف يبقى كما هو
  if (o.text !== st.text[sid + '|' + meet + '|sent']) st.text[sid + '|' + meet] = [...new Set(o.text.split('\n'))].filter(l => l.trim() && !notesOf(sid, meet).some(n => noteText(n) === l)).join('\n');
  const base = prev.length ? Math.max(...prev.map(n => pageOf(n.i).p)) : 0, open = n => !n.done && !n.again;
  cur = { sid, meet, done, prev, view: prev.some(open) ? 'prev' : 'new', whole: false, find: false, page: last?.page || (base ? Math.min(604, base + 1) : o.page), from: last?.from, to: last?.to, t: Date.now() };
  G = { on: !!o.guide, rev: !prev.some(open), note: false };
  $('#sh-name').textContent = o.name; $('#sh-meet').textContent = o.title; $('#sheet').hidden = false; drawSheet(true); $('#sh-close').focus({ preventScroll: true });
};
/** سطر الملاحظة في الخانة: «البقرة 142: يشاء، مد» */
const noteText = n => { const p = pageOf(n.i), w = n.ay ? 'الآية كاملة' : IML?.[p.p - 1]?.[n.i - p.o]; return `${where(n).normalize('NFC').replace(/[\u064B-\u0652]/g, '')}: ${[w, n.type, n.letter].filter(Boolean).join('، ')}`; };
function closeSheet() {
  closePick(); const { sid, meet, done } = cur, key = sid + '|' + meet, list = notesOf(sid, meet), text = [...list.map(noteText), (st.text[key] || '').trim()].filter(Boolean).join('\n').slice(0, 2000);
  st.text[key + '|sent'] = text; cur = null; save(); $('#toast').hidden = true; $('#sheet').hidden = true; done(text, list.length);
}
function drawSheet(top) {
  const b = $('#sh-body'), y = b.scrollTop, seg = $('#sh-seg'), left = cur.prev.filter(n => !n.done && !n.again).length;
  seg.hidden = !cur.prev.length;
  seg.innerHTML = `<button data-view="prev" class="${cur.view === 'prev' ? 'on' : ''}">مراجعة السابق (${left})</button><button data-view="new" class="${cur.view === 'new' ? 'on' : ''}">الوجه الجديد</button>`;
  b.innerHTML = cur.view === 'prev' ? prevHtml() : newHtml();
  guide(); fit(b); b.scrollTop = top ? 0 : y; save();
}
function prevHtml() {
  const now = notesOf(cur.sid, cur.meet), groups = new Map();
  for (const n of cur.prev) { const a = ayahAt(n.i); groups.set(a[2], [...(groups.get(a[2]) || []), n]); }
  const pages = [...new Set(cur.prev.map(n => pageOf(n.i).p))].sort((a, b) => a - b);
  return `<div class="tools"><button class="btn lite" data-whole>${cur.whole ? 'الآيات التي عليها ملاحظات فقط' : 'اعرضي الوجه السابق كامل'}</button>${cur.whole ? bigBtn() : ''}</div>
    ${cur.whole ? pages.map(p => pagesHtml(P[p - 1].o, P[p - 1].o + P[p - 1].w.length, { notes: now, old: cur.prev.filter(n => !n.done) })).join('')
      : [...groups].sort((a, b) => a[0] - b[0]).map(([i, list]) => { const [s, n, from, to] = ayahAt(i), open = list.filter(x => !x.done);
        const ws = []; for (let k = from; k < to; k++) ws.push(`<span class="w ${kindClass(open.filter(x => x.i === k && !x.ay))}" data-w="${k}" role="button" tabindex="0">${esc(word(k))}</span>`);
        return `<article class="rev"><small>${esc(sura(s))} ${n}</small><div class="ayah">${ws.join(' ')} <span class="an ${kindClass(open.filter(x => x.ay))}" data-a="${from}" role="button" tabindex="0" aria-label="الآية ${n} كاملة">۝${AR(n)}</span></div>
          ${list.map(x => `<div class="item">${noteHtml(x)}${x.done ? `<span class="chip okc" style="flex:none">أتقنتها</span><button class="btn lite" data-undone="${x.id}">تراجع</button>` : x.again ? `<span class="chip khafi" style="flex:none">باقية معها</span><button class="btn lite" data-undone="${x.id}">تراجع</button>` : `<button class="btn" data-done="${x.id}">أتقنتها</button><button class="btn lite" data-again="${x.id}">باقية</button>`}</div>`).join('')}</article>`; }).join('')}
    ${listHtml()}`;
}
const bigBtn = () => `<button class="btn lite" data-big>${st.big ? 'شكل المصحف' : 'خط أكبر'}</button>`;
function newHtml() {
  const p = P[cur.page - 1], range = cur.from != null, from = range ? cur.from : p.o, to = range ? cur.to : p.o + p.w.length, a = ayahAt(from), z = ayahAt(to - 1);
  const title = range ? `${sura(a[0])}، ${a[1] === z[1] ? 'الآية ' + a[1] : `من ${a[1]} إلى ${z[1]}`}` : `الوجه ${p.p}<br><small>${esc(sura(a[0]))} ${a[1]}</small>`;
  return `<div class="bar"><button class="btn lite" data-go="-1" ${range || p.p === 1 ? 'disabled' : ''}>السابق</button><div class="where">${title}</div><button class="btn lite" data-go="1" ${range || p.p === 604 ? 'disabled' : ''}>التالي</button></div>
    <div class="tools"><button class="btn lite" data-find aria-expanded="${cur.find}">اختيار السورة أو الوجه</button>${bigBtn()}</div>
    ${cur.find ? findHtml(a, z) : ''}
    ${pagesHtml(from, to, { notes: notesOf(cur.sid, cur.meet) })}${listHtml()}`;
}
function findHtml(a, z) {
  return `<div class="find"><form id="f-ayah" class="row"><label>السورة<select id="f-s">${SURAS.map((s, i) => `<option value="${i + 1}" ${i + 1 === a[0] ? 'selected' : ''}>${i + 1}. ${esc(s[0])}</option>`).join('')}</select></label>
      <label>من آية<input id="f-a" type="number" inputmode="numeric" min="1" value="${a[1]}"></label><label>إلى آية<input id="f-z" type="number" inputmode="numeric" min="1" value="${z[0] === a[0] ? z[1] : a[1]}"></label>
      <button class="btn">عرض الآيات</button><button class="btn lite" type="button" data-whole-page>الوجه كامل</button></form>
    <form id="f-page" class="row"><label>أو رقم الوجه<input id="f-p" type="number" inputmode="numeric" min="1" max="604" value="${cur.page}"></label><button class="btn lite">عرض الوجه</button></form></div>`;
}
const listHtml = () => { const l = notesOf(cur.sid, cur.meet); return `<div class="list"><h3>ملاحظات هذا اللقاء (${l.length})</h3>${l.length ? l.map(n => `<div class="li">${noteHtml(n)}<button class="x" data-del="${n.id}">حذف</button></div>`).join('') : '<small>المسي الكلمة التي فيها الخطأ، أو رقم الآية لملاحظة على الآية كاملة.</small>'}</div>
  <label for="free">ملاحظة مكتوبة (اختيارية)<textarea id="free" rows="2" maxlength="2000">${esc(st.text[cur.sid + '|' + cur.meet])}</textarea></label>`; };
function remember() { st.last[cur.sid + '|' + cur.meet] = { page: cur.page, from: cur.from, to: cur.to }; }

// ---------- اختيار الخطأ ----------
function openPick(i, ay) {
  sel = { i, ay, letter: null }; drawPick();
  document.querySelectorAll('.sel').forEach(e => e.classList.remove('sel'));
  const el = $('#sh-body').querySelector(ay ? `[data-a="${i}"]` : `[data-w="${i}"]`); if (!el) return;
  el.classList.add('sel'); const b = $('#sh-body'), over = el.getBoundingClientRect().bottom + 16 - $('#pick').getBoundingClientRect().top;
  b.style.paddingBottom = $('#pick').offsetHeight + 40 + 'px'; if (over > 0) b.scrollTop += over;
}
function drawPick() {
  const [s, n] = ayahAt(sel.i), had = notesOf(cur.sid, cur.meet).filter(x => x.i === sel.i && !!x.ay === !!sel.ay), segs = sel.ay ? [] : letters(word(sel.i));
  $('#pick').innerHTML = `<div class="pk-top"><div>${sel.ay ? '<b>الآية كاملة</b>' : `<span class="pk-w">${esc(plain(word(sel.i)))}</span>`} <small>${esc(sura(s))} ${n}</small></div><button class="x" id="pk-x">إغلاق</button></div>
    ${segs.length > 1 ? `<small>الحرف (اختياري)</small><div class="letters">${segs.map((x, k) => `<button data-letter="${k}" class="${sel.letter === k ? 'on' : ''}" aria-pressed="${sel.letter === k}">${esc(x)}</button>`).join('')}</div>` : ''}
    <div class="types">${Object.keys(KIND).map(k => `<div><h3>${KIND[k]}</h3><div class="g">${st.types[k].map((t, x) => `<button class="${k}" data-type="${k}|${x}">${esc(t)}</button>`).join('')}</div></div>`).join('')}</div>
    ${had.length ? `<div class="had">${had.map(x => `<div class="li">${noteHtml(x)}<button class="x" data-del="${x.id}">حذف</button></div>`).join('')}</div>` : ''}`;
  $('#pick').hidden = false; guide();
}
function closePick() { const was = sel; sel = null; $('#pick').hidden = true; $('#sh-body').style.paddingBottom = ''; document.querySelectorAll('.sel').forEach(e => e.classList.remove('sel')); if (was) guide(); }
function addNote(kind, type) {
  const letter = sel.letter == null ? null : letterName(letters(word(sel.i))[sel.letter]);
  const n = { id: st.seq++, s: cur.sid, meet: cur.meet, i: sel.i, ay: sel.ay ? 1 : 0, kind, type, letter };
  st.notes.push(n); G.note = true; if (cur.view === 'new') remember(); closePick(); drawSheet(); toast(`انكتبت: ${type}${letter ? '، ' + letter : ''}`, () => { delNote(n.id); });
}
function delNote(id) { st.notes = st.notes.filter(n => n.id !== id); st.notes.forEach(n => { if (n.again === id) delete n.again; }); if (sel) closePick(); drawSheet(); save(); }
function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>تراجع</button>' : ''}`; t.hidden = false;
  if (undo) t.querySelector('button').onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 4500);
}

// ---------- خطوات التدريب ----------
const STEPS = {
  2: ['راجعي ملاحظات اللقاء السابق', 'تقرأ لك الطالبة هذه الآية فقط. إذا ضبطتها اضغطي «أتقنتها»، وإذا بقي الخطأ اضغطي «باقية».', '.rev .item'],
  3: ['اضغطي «الوجه الجديد»', 'خلصتِ من السابق، والآن تقرأ وجهها الجديد.', '[data-view="new"]'],
  4: ['المسي كلمة فيها خطأ', 'اختاري أي كلمة للتجربة، كأن الطالبة أخطأت فيها.', '.page'],
  5: ['اختاري نوع الخطأ', 'ضغطة واحدة وتنكتب الملاحظة. وإذا تبين تحديد الحرف، المسيه أولًا.', '.types'],
  6: ['اضغطي «حفظ وإغلاق»', 'انكتبت الملاحظة، وتنزل في خانتها بعد الإغلاق. تقدرين تلمسين كلمات أكثر، وإذا انتهت القراءة أغلقي الصفحة.', '#sh-close'],
};
const coach = document.createElement('div'); coach.id = 'coach'; coach.className = 'coach'; coach.setAttribute('role', 'status');
const stepNow = () => !G.on || !cur ? 0 : sel ? 5 : G.note ? 6 : cur.view === 'new' ? 4 : G.rev ? 3 : 2;
/** يعرض الخطوة الحالية بجانب المكان المطلوب ضغطه، ويحيطه بإطار */
function guide() {
  document.querySelectorAll('.hint').forEach(e => e.classList.remove('hint')); coach.remove();
  const n = stepNow(); if (!n) return;
  coach.innerHTML = `<small>المصحف، ${n - 1} من 5</small><b>${STEPS[n][0]}</b><p>${STEPS[n][1]}</p><button class="x" data-skip>إخفاء الشرح</button>`;
  if (sel) $('#pick').prepend(coach); else $('#sheet .sh-head').after(coach);
  document.querySelector(STEPS[n][2])?.classList.add('hint');
}

// ---------- الضغطات ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button, [data-w], [data-a]'); if (!b || !P) return; const d = b.dataset;
  if ('skip' in d) { G.on = false; guide(); }
  else if (d.del) delNote(+d.del);
  else if (!cur) return;
  else if (b.id === 'sh-close') closeSheet();
  else if (b.id === 'pk-x') closePick();
  else if (d.view) { closePick(); cur.view = d.view; drawSheet(true); }
  else if ('whole' in d) { closePick(); cur.whole = !cur.whole; drawSheet(true); }
  else if ('big' in d) { closePick(); st.big = !st.big; drawSheet(); }
  else if ('find' in d) { cur.find = !cur.find; drawSheet(); }
  else if ('wholePage' in d) { const a = ayahPos(+$('#f-s').value, clampAyah('#f-a')); show(pageOf(a[2]).p); }
  else if (d.go) { closePick(); show(cur.page + +d.go); }
  else if (d.done) { cur.prev.find(n => n.id === +d.done).done = true; G.rev = true; drawSheet(); }
  else if (d.again) { const n = cur.prev.find(x => x.id === +d.again), c = { ...n, id: st.seq++, meet: cur.meet, done: undefined, again: undefined }; st.notes.push(c); n.again = c.id; G.rev = true; drawSheet(); }
  else if (d.undone) { const n = cur.prev.find(x => x.id === +d.undone); if (n.again) delNote(n.again); n.done = false; drawSheet(); }
  else if (d.letter) { sel.letter = sel.letter === +d.letter ? null : +d.letter; drawPick(); }
  else if (d.type) { const [k, i] = d.type.split('|'); addNote(k, st.types[k][+i]); }
  else if (d.w && !b.closest('.view')) openPick(+d.w, false);
  else if (d.a && !b.closest('.view')) openPick(+d.a, true);
});
const clampAyah = q => Math.min(SURAS[+$('#f-s').value - 1][1], Math.max(1, Math.round(+$(q).value) || 1));
function show(page, from, to) { cur.page = Math.min(604, Math.max(1, page)); cur.from = from; cur.to = to; cur.find = false; remember(); drawSheet(true); }
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'f-page') show(Math.round(+$('#f-p').value) || 1);
  if (f.id === 'f-ayah') { const s = +$('#f-s').value, x = clampAyah('#f-a'), y = clampAyah('#f-z'), a = ayahPos(s, Math.min(x, y)), z = ayahPos(s, Math.max(x, y));
    if (pageOf(z[2]).p - pageOf(a[2]).p > 9) return toast('اختاري 10 أوجه أو أقل'); show(pageOf(a[2]).p, a[2], z[3]); }
});
document.addEventListener('input', e => { if (e.target.id === 'free') { st.text[cur.sid + '|' + cur.meet] = e.target.value; save(); } });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && cur) sel ? closePick() : closeSheet();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.w[role], .an[role]')) { e.preventDefault(); e.target.click(); }
});
let wide = innerWidth; addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; fit(document); } });

/** ملاحظات مثال لأمل على كلمات من الوجه 22 في لقائها السابق (الأسبوع 2، اللقاء الثاني)، تُختار من النص نفسه */
function seed() {
  const s = fresh(), p = P[21], at = re => p.o + p.w.findIndex(w => re.test(plain(w).replace(/[\p{M}ـ]/gu, ''))), put = (i, kind, type, letter = null) => { if (i >= p.o) s.notes.push({ id: s.seq++, s: 's1', meet: 4, i, ay: 0, kind, type, letter }); };
  put(at(/ش[اآ]ء$/), 'khafi', 'مد'); put(at(/^إن$/), 'khafi', 'غنة'); put(at(/^قبلة$/), 'jali', 'تغيير حركة'); return s;
}
async function start() {
  try {
    const r = await fetch('quran.json'); if (!r.ok) throw 0; P = await r.json(); [SURAS, IML] = await Promise.all(['suras.json', 'imlai.json'].map(f => fetch(f).then(r => r.json())));
    await document.fonts.load('30px Hafs', 'ٱ');
  } catch (e) { console.warn('mushaf', e); return; } // الخانة تبقى للكتابة العادية
  try { st = JSON.parse(localStorage.getItem(KEY)); } catch {}
  st = st?.notes ? { ...fresh(), ...st, types: TYPES } : seed(); save(); window.openMushaf = openMushaf;
}
start();
}
