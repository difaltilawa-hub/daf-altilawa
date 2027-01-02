// الحجز المسبق (تحديث 103): مطابقة أوقات الفترات، ونص القائمة، وبطاقة الطالبة
import { sb } from './db.js';
import { rich } from './rich.js';
import { esc, toast, confirmDialog, modal } from './ui.js';

// ------------------------------------------------ وقت الفترة
const digits = t => String(t || '').replace(/[٠-٩۰-۹]/g, c => c.charCodeAt(0) & 15).replace(/[\u064B-\u0652\u0640]/g, '');
const AM = /صباح|الفجر|فجرا|الضحى|ضحى|(^|[\s\d])ص(?![ء-ي])/, PM = /مساء|ظهر|عصر|مغرب|عشاء|ليل|(^|[\s\d])م(?![ء-ي])/;
/** «12:30 - 2:00 الظهر» ← [750, 840] بالدقائق. بدون وقتين واضحين: null. بدون «ص» أو «م» يُحسب مساءً */
export function readTime(text) {
  const t = digits(text), m = [...t.matchAll(/(\d{1,2})(?:\s*[:٫.]\s*(\d{2}))?/g)];
  if (m.length !== 2 || m.some(x => +x[1] > 24 || +(x[2] || 0) > 59)) return null;
  const word = s => AM.test(s) ? 'am' : PM.test(s) ? 'pm' : '', a = word(t.slice(m[0].index + m[0][0].length, m[1].index)), b = word(t.slice(m[1].index + m[1][0].length)) || a || 'pm';
  const at = (x, k) => { const h = +x[1]; return (h > 12 ? h : h % 12 + (k === 'pm' ? 12 : 0)) * 60 + +(x[2] || 0); };
  const night = +m[1][1] === 12 && b === 'pm' && /مساء|ليل|عشاء/.test(t) && a !== 'am'; // 9 - 12 مساءً: إلى منتصف الليل
  const end = at(m[1], b) + (night ? 720 : 0); let start = at(m[0], a || b);
  if (start >= end && !a) start -= 720; // 11 - 1 الظهر
  return start >= 0 && start < end ? [start, end] : start >= end ? [start, end + 1440 - (end + 720 > start ? 720 : 0)] : null;
}
export const timeOf = p => readTime(p.time) || readTime(p.name);
const DAYS = ['احد', 'اثنين', 'ثلاثاء', 'اربعاء', 'خميس', 'جمعه', 'سبت'];
const daysOf = t => { const s = digits(t).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه'); return DAYS.filter(d => s.includes(d)); };
/** فترة المعلمة في الدورة الجديدة التي يدخل فيها وقت الفترة القديمة كاملًا: { to, why } */
export function matchPeriod(old, list) {
  const t = timeOf(old), d = daysOf(old.days), same = p => String(p.name).trim() === String(old.name).trim();
  if (!list.length) return { to: '', why: 'none' };
  const dayOk = p => { const x = daysOf(p.days); return !d.length || !x.length || d.every(y => x.includes(y)); };
  if (!t) { const p = list.find(x => same(x) && dayOk(x)); return p ? { to: p.id, why: 'name' } : { to: '', why: 'notime' }; }
  const fit = list.map(p => ({ p, x: timeOf(p) })).filter(({ p, x }) => x && dayOk(p) && x[0] <= t[0] && x[1] >= t[1]).sort((a, b) => (a.x[1] - a.x[0]) - (b.x[1] - b.x[0]) || same(b.p) - same(a.p));
  if (fit.length) return { to: fit[0].p.id, why: 'time' };
  const blank = list.find(p => !timeOf(p) && same(p) && dayOk(p));
  return blank ? { to: blank.id, why: 'name' } : { to: '', why: 'diff' };
}

// ------------------------------------------------ نص القائمة، بنفس شكل تقريرهن
const ar = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
export const HEAD_PRE = 'الحجز المسبق 📌', HEAD_REST = 'حجز الطالبات';
export const whenText = p => [p.days, p.time || p.name].map(x => (x || '').trim()).filter(Boolean).join(' · ');
/** pre: من ثبّتن حجزهن والمتميزات، rest: باقي الطالبات. الترقيم متصل، والمقاعد الباقية أرقام فارغة تكملها المشرفة */
export function listText(p, pre, rest) {
  let n = 0; const line = s => `${ar(++n)}. ${s}`.trimEnd(), time = (p.time || '').trim();
  const blanks = p.seats ? Math.max(0, p.seats - pre.length - rest.length) : 0;
  return [`*• ${(p.days || '').trim() || p.name} :*`, time ? `> ${/ساعة/.test(time) ? '' : 'الساعة '}${time}` : p.days ? `> ${p.name}` : '', '', `* ${HEAD_PRE}:`, ...pre.map(line), '', `* ${HEAD_REST} :`, ...rest.map(line), ...Array.from({ length: blanks }, () => line(''))]
    .filter((x, i) => x || i !== 1).join('\n');
}

/** القائمة بعد أن تكتمل في الواتساب ← [{ days, time, title, names }] */
export function readLists(text) {
  const out = []; let b = null; const open = () => { b = { days: '', time: '', title: '', names: [] }; out.push(b); };
  for (const raw of String(text || '').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').split(/\r?\n/)) {
    const line = raw.replace(/[*_~`]/g, '').trim(); if (!line) continue;
    const num = /^[^\d٠-٩۰-۹ء-ي]{0,3}[\d٠-٩۰-۹]{1,3}\s*[.\-)–،]+\s*(?![\d٠-٩۰-۹])/, isNum = num.test(line), plain = line.replace(/^[>•\s]+/, '').replace(/[:\s]+$/, '');
    if (!isNum) {
      if (/^(حجز|الحجز|قائمة|المستوى|المعلمة|الأستاذة|أ\.)/.test(plain)) continue;
      if (daysOf(plain).length && /[/\\،]|يوم|^ال/.test(plain)) { if (!b || b.names.length || b.days) open(); b.days = plain; if (readTime(plain)) b.time = plain; continue; }
      if (readTime(plain) || /الساعة/.test(plain)) { if (!b || b.names.length || b.time) open(); b.time = plain; continue; }
      if (/^(ال)?فتر/.test(plain)) { if (!b || b.names.length || b.title) open(); b.title = plain; continue; }
    }
    const name = isNum ? line.replace(num, '').trim() : plain;
    if (!/[ء-ي]{2}/.test(name)) continue; // رقم فارغ
    if (!b) open(); b.names.push(name);
  }
  return out.filter(x => x.names.length);
}
/** فترة هذا الجزء من القائمة، أو '' إذا لم تتضح */
export function periodFor(b, list) {
  if (list.length === 1) return list[0].id;
  const t = readTime(b.time), d = daysOf(b.days), same = (x, y) => x.length === y.length && x.every(z => y.includes(z));
  const ok = list.filter(p => { const x = timeOf(p), y = daysOf(p.days), ttl = b.title && (p.name.includes(b.title) || b.title.includes(p.name)) || (b.days && b.days === p.name);
    return (!t || !x || (x[0] === t[0] && x[1] === t[1])) && (!d.length || !y.length || same(d, y)) && (!b.title || ttl) && ((t && x) || (d.length && y.length) || ttl); });
  return ok.length === 1 ? ok[0].id : '';
}

/** تأكيد إلغاء حجز. زر الرجوع «رجوع» حتى لا يلتبس بالإلغاء نفسه */
export const askCancel = (html, go) => new Promise(res => { let ok = false; const m = modal({ title: 'إلغاء الحجز', body: `<p style="margin:0">${html}</p>`, foot: `<button class="btn danger" data-ok>${go}</button><button class="btn ghost" data-close>رجوع</button>`, onClose: () => res(ok) });
  m.el.querySelector('[data-ok]').onclick = () => { ok = true; m.close(); }; });
// ------------------------------------------------ صفحة الطالبة
export const loadBooking = token => sb.rpc('student_booking', { p_token: token }).then(r => r.error ? null : r.data, () => null);
export const bookingWaits = b => (b?.offers || []).filter(o => o.open && o.status === 'waiting');
const css = `<style>.bk-when{font-size:1.1rem;font-weight:700;color:var(--rose-800);margin:.15rem 0}.bk-c{border:1px solid var(--rose-200);border-radius:16px;background:#fff;padding:1.1rem;margin-bottom:1rem}.bk-c h2{margin:0 0 .5rem}.bk-c .btn{min-height:46px;width:100%;justify-content:center;margin-top:.6rem}
.bk-box{background:var(--rose-50);border-radius:12px;padding:.75rem .9rem;margin:.6rem 0}.bk-t{margin:1rem 0 .4rem;font-weight:700}.bk-o{display:flex;align-items:center;gap:.7rem;border:1.5px solid var(--grey-pink-light);border-radius:12px;padding:.7rem .85rem;margin-bottom:.5rem;cursor:pointer;min-height:48px}.bk-o:has(:checked){border-color:var(--rose-600);background:var(--rose-50)}.bk-o input{width:20px;height:20px;flex:none;accent-color:var(--rose-600)}.bk-o b,.bk-o small{display:block}.bk-o small{color:var(--muted)}</style>`;
const box = p => `<div class="bk-box"><b>المعلمة ${esc(p.teacher)}</b><div class="bk-when">${esc(whenText(p))}</div>${p.time ? `<small class="muted">${esc(p.name)}</small>` : ''}</div>`;
export function bookingPage(body, token, b, again) {
  const head = `${css}<div class="section-title">📌 الحجز المسبق: ${esc(b.course.name)}</div>`;
  const ts = [...new Map(b.periods.map(p => [p.tid, p.teacher]))], choices = () => ts.map(([id, t]) => `<div class="bk-t">المعلمة ${esc(t)}</div>${b.periods.filter(p => p.tid === id).map(p => `<label class="bk-o"><input type="radio" name="bk" value="${p.id}"><span><b>${esc(whenText(p))}</b>${p.time ? `<small>${esc(p.name)}</small>` : ''}</span></label>`).join('')}`).join('');
  // محجوزة: المتميزة تغيّر فترتها، واللي ثبّتت تغيّر ردها، ما دام الحجز مفتوحًا (تحديث 106)
  const mine = () => `<div class="bk-c" data-mine ${b.edit ? `data-offer="${b.edit.id}"` : ''}><h2>✅ مكانك محجوز</h2>${box(b.mine)}${!b.edit ? '<p class="muted" style="margin:0">للتغيير تواصلي مع مشرفتك.</p>'
    : b.edit.kind === 'fix' ? '<button type="button" class="btn ghost" data-no>ما عاد يناسبني هذا الوقت</button>'
    : b.periods.length ? `<button type="button" class="btn secondary" data-more>تغيير الفترة</button><div data-list hidden>${choices()}<button type="button" class="btn" data-yes disabled>الانتقال إلى هذه الفترة</button></div>` : '<p class="muted" style="margin:0">ما فيه فترات ثانية متاحة الآن.</p>'}</div>`;
  const card = o => {
    const closed = o.open ? '' : `<p>${o.full ? 'اكتمل العدد في هذه الفترة.' : 'انتهى وقت الحجز.'} تواصلي مع مشرفتك.</p>`;
    if (o.kind === 'fix') return !o.period ? '' : `<div class="bk-c" data-offer="${o.id}"><h2>🔄 ${rich(b.ask)}</h2>${box(o.period)}${o.was && o.was !== o.period.time ? `<p class="muted" style="margin:0" data-was>وقتك معها في الدورة السابقة: ${esc(o.was)}</p>` : ''}${closed || (o.status === 'no' ? '<p>وصل ردك: ما يناسبك هذا الوقت.</p><button type="button" class="btn secondary" data-yes>غيّرت رأيي، أبغى أستمر</button>'
      : '<button type="button" class="btn" data-yes>نعم، أبغى أستمر</button><button type="button" class="btn ghost" data-no>ما يناسبني هذا الوقت</button>')}</div>`;
    return `<div class="bk-c" data-offer="${o.id}"><h2>🎖 أنتِ من المتميزات، اختاري فترتك قبل الجميع</h2>${closed || (b.periods.length ? `${o.status === 'no' ? '<p>وصل ردك: ما يناسبك شيء منها. تقدرين تختارين الآن إذا غيّرتِ رأيك.</p>' : ''}${choices()}
      <button type="button" class="btn" data-yes disabled>حجز هذه الفترة</button>${o.status === 'no' ? '' : '<button type="button" class="btn ghost" data-no>ما يناسبني شيء منها</button>'}` : '<p>اكتملت كل الفترات. تواصلي مع مشرفتك.</p>')}</div>`;
  };
  // من وصلها الاثنان ترى المفتوح منهما فقط
  body.innerHTML = head + (b.mine ? mine() : b.offers.filter(o => o.open || !b.offers.some(x => x.open)).map(card).join(''));
  body.onchange = e => { if (e.target.name === 'bk') e.target.closest('[data-offer]').querySelector('[data-yes]').disabled = false; };
  body.onclick = async e => {
    const more = e.target.closest('[data-more]'); if (more) { more.nextElementSibling.hidden = false; more.remove(); return; }
    const btn = e.target.closest('[data-yes],[data-no]'); if (!btn || !btn.closest('[data-offer]')) return;
    const c = btn.closest('[data-offer]'), yes = btn.matches('[data-yes]'), pick = c.querySelector('[name=bk]:checked'), p = b.periods.find(x => x.id === pick?.value);
    if (yes && p && !await confirmDialog(`${b.mine ? 'تنتقلين إلى' : 'تحجزين عند'} المعلمة ${p.teacher}، ${whenText(p)}؟${b.mine ? ' ومكانك الأول يصير متاحًا لغيرك.' : ''}`, { title: b.mine ? 'تغيير الفترة' : 'تأكيد الحجز', confirmText: b.mine ? 'انتقال' : 'حجز' })) return;
    if (!yes && b.mine && !await askCancel(`ينلغي مكانك عند المعلمة ${esc(b.mine.teacher)}، ${esc(whenText(b.mine))}.`, 'إلغاء حجزي')) return;
    c.querySelectorAll('button').forEach(x => { x.disabled = true; });
    let r; try { r = await sb.rpc('student_book', { p_token: token, p_offer: c.dataset.offer, p_yes: yes, p_period: p?.id || null }); } catch (x) { r = { error: x }; }
    if (r.error) toast(r.error.code === 'P0001' ? r.error.message : 'ما وصل ردك. تأكدي من الإنترنت وحاولي مرة ثانية.', 'error', 6000); else toast(yes ? (b.mine ? 'تم تغيير فترتك 🌸' : 'تم حجز مكانك 🌸') : 'وصل ردك');
    again();
  };
}
