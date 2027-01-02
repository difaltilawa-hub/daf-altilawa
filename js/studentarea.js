// صفحة الطالبة (تحديث 098): الرئيسية، مسيرتي، متابعة إنجازي، الرسائل. ومن تحديث 099: قائمة جانبية في الجوال والكمبيوتر، والرئيسية هي رئيسية الموقع، و«حسابي».
// «مسيرتي» هي ملف الطالبة نفسه (renderStudentProfile) بدون تغيير.
import { sb } from './db.js';
import { plain } from './rich.js';
import { esc, fmtDate, modal, toast, toastError, loader, confirmDialog } from './ui.js';
import { icon } from './icons.js';
import { themeAttr } from './theme.js';
import { studentMoveAlerts } from './transfer.js';
import { bookingWaits, bookingPage, whenText } from './booking.js';
import { meetText, sentHtml, wordsHtml, picsHtml, viewPic, readPics, MAX_PICS, noSql } from './uploads.js';

const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const NAV = [['home', 'الرئيسية', '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'], ['profile', 'مسيرتي', '<path d="M5 20V5a1 1 0 0 1 1-1h11l-2.5 4L17 12H5"/>'],
  ['track', 'متابعة إنجازي', '<path d="M8 6h12M8 12h12M8 18h12"/><path d="M3.5 6l.8.8L6 5M3.5 12l.8.8L6 11M3.5 18l.8.8L6 17"/>'], ['guides', 'الشروحات', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.2v5.6l4.8-2.8z"/>'], ['msgs', 'الرسائل', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'],
  ['account', 'حسابي', '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>']];
const BELL = I('<path d="M6 9.5a6 6 0 0 1 12 0c0 5.5 2 7 2 7H4s2-1.5 2-7"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>');
export const TABS = NAV.map(n => n[0]);

if (!document.getElementById('sa-css')) document.head.insertAdjacentHTML('beforeend', `<style id="sa-css">
.sa{display:grid;grid-template-columns:210px minmax(0,1fr);gap:1.4rem;align-items:start}.sa-nav{position:sticky;top:84px;display:grid;gap:.3rem;background:#fff;border:1px solid var(--grey-pink-light);border-radius:16px;padding:.6rem}
.sa-nav a{display:flex;align-items:center;gap:.7rem;padding:.65rem .8rem;border-radius:11px;color:var(--text);font-weight:600;text-decoration:none;position:relative}.sa-nav a:hover{background:var(--rose-50)}.sa-nav a.active{background:var(--rose-100);color:var(--rose-700)}.sa-nav svg{width:22px;height:22px;flex:none}.sa-nav a[hidden],.sa-nav .badge[hidden]{display:none}.sa-nav .badge{margin-inline-start:auto;font-size:.72rem}
.sa-nav .st-count{position:static;margin-inline-start:auto;background:var(--err);color:#fff;border-radius:99px;min-width:20px;padding:0 .3rem;font:700 .75rem/20px sans-serif;text-align:center}.sa-dot{width:10px;height:10px;border-radius:50%;background:var(--err);margin-inline-start:auto}
.sa-bell{position:relative;border:0;background:none;color:var(--rose-700);padding:.5rem;cursor:pointer;border-radius:10px}.sa-bell svg{width:26px;height:26px;display:block}.sa-bell i{position:absolute;top:0;inset-inline-start:0;background:var(--err);color:#fff;border-radius:99px;min-width:20px;padding:0 .3rem;font:700 .75rem/20px sans-serif;text-align:center}
.sa-hi{display:flex;align-items:center;gap:.8rem;margin:0 0 1rem}.sa-hi h1{margin:0;font-size:1.45rem}.sa .brand-logo{flex:none}
.sa-need{background:var(--warn-bg);border:1px solid var(--warn);border-radius:14px;padding:.8rem .95rem;margin-bottom:.8rem}.sa-need p{margin:.3rem 0 .6rem;white-space:pre-line;overflow-wrap:anywhere}.sa .btn.w{width:100%;justify-content:center;min-height:44px}
.sa-crs{display:flex;align-items:center;gap:.8rem;background:var(--rose-100);border-radius:14px;padding:.7rem .9rem;margin-bottom:.9rem}.sa-crs>span:first-child{font-size:1.6rem}.sa-crs div{flex:1;min-width:0}.sa-crs b{color:var(--rose-800)}.sa-crs small{display:block;color:var(--muted)}
.sa .stats.two{grid-template-columns:1fr 1fr}.sa-st{border:1px solid var(--grey-pink-light);background:#fff;border-radius:14px;padding:.75rem .9rem;margin-bottom:.6rem}.sa-st.due,.sa-st.redo{background:var(--warn-bg);border-color:var(--warn)}.sa-st .top{display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap}.sa-st small{color:var(--muted)}.sa-st .why{white-space:pre-line;overflow-wrap:anywhere;margin:.4rem 0}.sa-st .btn{margin-top:.5rem}
.sa-ok{background:var(--ok-bg);border-radius:12px;padding:.65rem .9rem}.sa-empty{text-align:center;padding:2.5rem 1rem}.sa-empty .brand-logo{width:84px;height:84px;border-radius:22px;margin:0 auto 1rem}.sa-empty .brand-logo svg{width:44px;height:44px}.sa-empty .emo-logo{font-size:2.8rem}
.sa-al{display:flex;gap:.7rem;align-items:center;width:100%;text-align:start;font:inherit;color:var(--text);border:1px solid var(--grey-pink-light);background:#fff;border-radius:12px;padding:.6rem .8rem;margin-top:.5rem;cursor:pointer}.sa-al.new{background:var(--rose-50);border-color:var(--rose-400)}.sa-al small{display:block;color:var(--muted);white-space:pre-line}
.sa-menu{display:none;border:0;background:none;color:var(--rose-700);padding:.5rem;cursor:pointer;border-radius:10px}.sa-menu svg{width:26px;height:26px;display:block}.sa-acct{max-width:520px}.sa-acct .btn{min-height:44px}.sa-track .pc-head{display:none}.sa-last{white-space:pre-line;overflow-wrap:anywhere;margin:.4rem 0 0}
.sa textarea{width:100%}.sa-back{margin-bottom:.8rem}.sa-send{margin-top:.8rem}.sa-hint{text-align:center;margin-top:.4rem}
@media(max-width:760px){.sa{display:block}.sa-nav{position:fixed;inset-block:0;inset-inline-start:0;z-index:90;width:min(78vw,270px);align-content:start;border-radius:0;border-width:0;padding:1.2rem .8rem;overflow:auto;transform:translateX(100%);visibility:hidden;transition:transform .25s,visibility .25s;box-shadow:var(--shadow-lg)}.sa-nav.open{transform:none;visibility:visible}
.sa-nav a{min-height:48px}.sa-menu{display:block}}
@media print{.sa-nav,.sa-bell,.sa-menu,.sa-acct{display:none}.sa{display:block}}
</style>`);

const topOf = root => root.closest('.public-wrap')?.querySelector('.public-top > div:last-child');
/** روابط أعلى الصفحة ترجع كما كانت عند تسجيل الخروج */
export function resetTop(root) { const t = topOf(root); if (t && t._links != null) { t.innerHTML = t._links; delete t._links; const h = t.parentElement.querySelector('a[href="#/"]'); if (h) h.onclick = null; t.parentElement.querySelector('#sa-menu')?.remove(); } }

export const loadArea = async token => { const r = await sb.rpc('student_area', { p_token: token }); if (!r.error) return r.data; if (noSql(r.error)) return null; throw r.error; }; // null قبل ملف 098
export const loadGuides = token => sb.rpc('student_guides', { p_token: token }).then(r => r.error ? null : r.data, () => null); // «الشروحات» (تحديث 100)

const key = (x, kind) => `${kind}|${x.id || ''}|${x.w}|${x.d}|${x.state}|${x.at || ''}`;
/** تنبيهات الطالبة: ما عليها أولًا، ثم ما انقبل، ثم الرسائل */
function alertsOf(area, unread) {
  if (!area?.course) return unread ? [{ ic: '✉️', t: unread === 1 ? 'رسالة جديدة' : `${unread} رسائل جديدة`, tab: 'msgs', must: true }] : [];
  const from = (list, kind) => list.flatMap(x => {
    const s = meetText(x.w, x.d), base = { k: key(x, kind), go: { kind, w: x.w, d: x.d } };
    if (x.state === 'due') return [{ ...base, must: true, ic: kind === 'card' ? '🔁' : '✍️', t: kind === 'card' ? 'عليك تعويض بطاقة' : 'عندك نسخ', s }];
    if (x.state === 'redo') return [{ ...base, must: true, ic: '📷', t: kind === 'card' ? 'تعويضك يحتاج إعادة' : 'صورة النسخ تحتاج إعادة', s: `${s}\n${x.staff_note || ''}` }];
    if (x.state === 'accepted' && x.at && Date.now() - new Date(x.at) < 14 * 864e5) return [{ ...base, go: null, ic: '✅', t: kind === 'card' ? 'انقبل تعويضك' : 'انقبل نسخك', s }];
    return []; });
  const l = [...from(area.cards, 'card'), ...from(area.copies, 'copy')];
  return [...l.filter(x => x.must), ...(unread ? [{ ic: '✉️', t: unread === 1 ? 'رسالة جديدة' : `${unread} رسائل جديدة`, tab: 'msgs', must: true }] : []), ...l.filter(x => !x.must)];
}

const weekOf = c => c.start_date ? Math.min(c.weeks || 5, Math.max(1, Math.floor((Date.now() - new Date(c.start_date + 'T00:00:00')) / 6048e5) + 1)) : null;
const courseCard = c => `<div class="sa-crs"><span aria-hidden="true">📖</span><div><b>${esc(c.name)}</b><small>${c.status === 'running' ? (weekOf(c) ? `الأسبوع ${weekOf(c)} من ${c.weeks || 5}` : '') : c.start_date ? `تبدأ ${fmtDate(c.start_date)}` : ''}</small></div><span class="badge ${c.status === 'running' ? 'ok' : 'info'}">${c.status === 'running' ? 'جارية' : 'قادمة'}</span></div>`;
const STATE = { due: ['warn', 'باقي عليك'], waiting: ['info', '⏳ بانتظار المراجعة'], redo: ['warn', '📷 تحتاج إعادة'], accepted: ['ok', '✅ مقبول'] };
const stateBadge = s => `<span class="badge ${STATE[s][0]}">${STATE[s][1]}</span>`;
const askTeacher = '<p>اسألي معلمتك عن الكلمات المطلوبة.</p>';
const section = t => `<div class="section-title">${t}</div>`;

/** هيكل صفحة الطالبة. d من student_messages، وarea من student_area، وmessages(box) ترسم الرسائل */
export function renderArea(root, token, d, area, { tab, guides, booking, moved, unread, go, messages, account, push }) {
  const seenKey = 'dt_seen_al_' + (d.id || d.name), seen = new Set(JSON.parse(localStorage.getItem(seenKey) || '[]'));
  if (tab === 'guides' && !guides?.any) tab = 'home';
  const lv = guides?.change, alerts = alertsOf(area, unread), more = !!guides?.items.length;
  if (lv) alerts.unshift({ k: 'lv|' + lv.id, ic: '📶', t: `${lv.first ? 'تم تحديد مستواكِ:' : 'تم تغيير مستواكِ إلى'} ${esc(lv.name)}`, s: more ? 'راجعي طريقة الإنجاز' : '', tab: more ? 'guides' : 'profile' });
  alerts.unshift(...studentMoveAlerts(moved)); // نقلها إلى فترة أو معلمة ثانية (تحديث 108)
  for (const o of bookingWaits(booking)) alerts.unshift({ must: true, ic: o.kind === 'fix' ? '🔄' : '🎖', t: o.kind === 'fix' ? esc(plain(booking.ask)) : 'حجز المتميزات مفتوح لك', s: o.kind === 'fix' ? `المعلمة ${o.period?.teacher || ''} · ${whenText(o.period || {})}` : 'اختاري الفترة اللي تناسبك', tab: 'msgs' }); // تحديث 103
  const fresh = alerts.filter(a => a.must || !seen.has(a.k)), owes = alerts.some(a => a.must && a.go);
  const logo = root.closest('.public-wrap')?.querySelector('.public-top .brand-logo')?.innerHTML || icon('book');
  const top = topOf(root); if (top) { top._links ??= top.innerHTML; top.innerHTML = `<button type="button" class="sa-bell" id="sa-bell" aria-label="${fresh.length ? `التنبيهات: ${fresh.length}` : 'التنبيهات'}">${BELL}${fresh.length ? `<i>${fresh.length}</i>` : ''}</button>`; }
  root.innerHTML = `<div class="sa"><nav class="sa-nav" aria-label="القائمة">${NAV.filter(n => n[0] !== 'guides' || guides?.any).map(([k, t, p]) => `<a href="#" data-sttab="${k}" class="${k === tab ? 'active' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${I(p)}<span>${t}</span>${k === 'msgs' && unread && tab !== 'msgs' ? `<span class="nav-count st-count">${unread}</span>` : (k === 'track' && owes) || (k === 'msgs' && !unread && bookingWaits(booking).length) ? '<span class="sa-dot" title="عليك شيء هنا"></span>' : ''}</a>`).join('').replace('<a href="#" data-sttab="account"', `<a href="#" id="sa-pn" hidden>${BELL}<span>الإشعارات</span><span class="badge"></span></a>$&`)}</nav><div class="sidebar-backdrop" id="sa-shade" hidden></div>
    <div class="sa-main"><div class="st-tabs"></div><div id="st-body"></div></div></div>`;
  const body = root.querySelector('#st-body');
  const nav = root.querySelector('.sa-nav'), shade = root.querySelector('#sa-shade'), menu = on => { nav.classList.toggle('open', on); shade.hidden = !on; };
  shade.onclick = () => menu(false); nav.addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
  root.querySelectorAll('[data-sttab]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); menu(false); go(a.dataset.sttab); }));
  if (top) {
    if (!top.parentElement.querySelector('#sa-menu')) top.parentElement.insertAdjacentHTML('afterbegin', `<button type="button" class="sa-menu" id="sa-menu" aria-label="القائمة">${icon('menu')}</button>`);
    top.parentElement.querySelector('#sa-menu').onclick = () => menu(true);
    const brand = top.parentElement.querySelector('a[href="#/"]'); if (brand) brand.onclick = e => { e.preventDefault(); go('home'); }; // الشعار يفتح رئيسيتها
  }
  const open = g => { body.replaceChildren(); uploadForm(body, token, area, g, () => go('track')); scrollTo(0, 0); root.querySelectorAll('[data-sttab]').forEach(a => a.classList.toggle('active', a.dataset.sttab === 'track')); };
  if (top) top.querySelector('#sa-bell').onclick = () => {
    const m = modal({ title: '🔔 التنبيهات', body: alerts.length ? alerts.map((a, i) => `<button type="button" class="sa-al ${fresh.includes(a) ? 'new' : ''}" data-al="${i}"><span aria-hidden="true">${a.ic}</span><span><b>${a.t}</b>${a.s ? `<small>${esc(a.s)}</small>` : ''}</span></button>`).join('') : '<div class="empty">ما عندك تنبيهات</div>', foot: '<button class="btn ghost" data-close>إغلاق</button>' });
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-al]'); if (!b) return; const a = alerts[+b.dataset.al]; m.close(); a.go ? open(a.go) : go(a.tab || 'track'); });
    localStorage.setItem(seenKey, JSON.stringify(alerts.filter(a => a.k && !a.must).map(a => a.k)));
    const n = fresh.filter(a => a.must).length, i = top.querySelector('.sa-bell i'); if (i) { if (n) i.textContent = n; else i.remove(); }
  };
  body.addEventListener('click', e => { const b = e.target.closest('[data-up]'); if (b) { const [kind, w, dd] = b.dataset.up.split('|'); open({ kind, w: +w, d: +dd }); } const t = e.target.closest('[data-tab]'); if (t) go(t.dataset.tab); });

  if (tab !== 'home' && tab !== 'account') push(); // الرئيسية: بعد رسم مكان الشريط
  if (tab === 'msgs') {
    if (!booking) return messages(body);
    body.innerHTML = '<div id="sa-book"></div><div id="sa-msgs"></div>'; // سؤال الحجز للدورة القادمة فوق الرسائل (تحديث 103)
    bookingPage(body.querySelector('#sa-book'), token, booking, () => go('msgs')); return messages(body.querySelector('#sa-msgs'));
  }
  if (tab === 'profile') return import('./pages/profile.js').then(m => m.renderStudentProfile(body, token)).catch(toastError);
  if (tab === 'track') return track(body, token, area, logo);

  if (tab === 'account') { account(body); return push(); }
  if (tab === 'guides') return import('./guides.js').then(m => m.guidesPage(body, guides)).catch(toastError);

  // ---- الرئيسية: نفس رئيسية الموقع التي يراها الزوار وطاقم العمل (تحديث 099)
  body.innerHTML = `<div class="one-font"><div class="sa-hi"><h1>أهلا ${esc(d.name)}</h1></div><div id="sa-strip"></div><div id="sa-home">${loader()}</div></div>`;
  push();
  return homeInto(body.querySelector('#sa-home'));
}
async function homeInto(box) {
  try {
    const [r, { homeHtml }] = await Promise.all([sb.rpc('home_data'), import('./home.js')]); if (r.error) throw r.error;
    box.innerHTML = homeHtml(r.data || {}, { staff: false });
  } catch (e) { console.warn('student home', e); box.innerHTML = '<div class="alert err">تعذّر فتح الصفحة. تأكدي من الإنترنت ثم أعيدي المحاولة.</div>'; }
}

// ------------------------------------------------ متابعة إنجازي
async function track(body, token, area, logo) {
  const c = area?.course;
  if (!c) {
    body.innerHTML = area ? `<div class="sa-empty"><div class="brand-logo">${logo}</div><h2>ننتظرك في دوراتنا القادمة</h2><p>لما تسجلين معنا في دورة، تلقين هنا تقييمك وتعويضاتك وحضورك.</p><button type="button" class="btn secondary" data-tab="profile">شوفي مسيرتي</button></div>` : '<div class="alert">هذه الصفحة تجهز قريبًا. تلقين بياناتك في «مسيرتي».</div>';
    return;
  }
  const row = (x, kind) => `<div class="sa-st ${x.state}" data-item="${kind}|${x.w}|${x.d}"><div class="top"><b>${meetText(x.w, x.d)}</b>${kind === 'copy' && x.state === 'accepted' ? '<span class="badge ok">✅ أنجزتِ</span>' : stateBadge(x.state)}</div>
      ${kind === 'card' ? x.state === 'accepted' ? '' : `<small>${x.inc ? 'بطاقة ناقصة' : 'ما وصلت البطاقة'}</small>` : `<small>${x.teacher ? `تقييم المعلمة ${esc(x.teacher)}: ` : ''}</small>${(x.opts || []).map(o => `<span class="badge" style="background:${esc(o.color)}22;color:${esc(o.color)};border:1px solid ${esc(o.color)}55">${esc(o.label)}</span>`).join(' ')}${wordsHtml(x) ? `<div class="up-copy" style="margin:.5rem 0 0"><small>📝 المطلوب نسخه</small>${wordsHtml(x)}</div>` : x.state === 'accepted' ? '' : askTeacher}`}
      ${x.sent_at ? `<small style="display:block;margin-top:.3rem">${sentHtml(x, 'أرسلتِها')}</small>` : ''}
      ${x.state === 'redo' && x.staff_note ? `<p class="why"><b>السبب:</b> ${esc(x.staff_note)}</p>` : ''}
      ${x.state === 'waiting' ? `<small style="display:block">${kind === 'card' ? 'وصل لمعلمتك ومشرفتك والإدارة' : 'وصل للإدارة'}</small>` : x.state === 'accepted' && x.by ? `<small style="display:block">قبلته ${esc(x.by)}</small>` : ''}
      ${x.state === 'accepted' ? '' : `<button type="button" class="btn ${x.state === 'waiting' ? 'sm ghost' : 'w'}" data-up="${kind}|${x.w}|${x.d}">${x.state === 'waiting' ? 'إضافة صورة' : x.state === 'redo' ? 'الرفع من جديد' : kind === 'card' ? 'إرفاق التعويض' : 'إرفاق صورة النسخ'}</button>`}</div>`;
  body.innerHTML = `<div class="sa-track"${themeAttr(c.id)}>${courseCard(c)}
    ${area.copies.length ? section('✍️ النسخ عليّ') + `<div id="sa-copies">${area.copies.map(x => row(x, 'copy')).join('')}</div>` : ''}
    ${section('🔁 تعويضاتي')}<div id="sa-cards">${area.cards.length ? area.cards.map(x => row(x, 'card')).join('') : '<div class="sa-ok">ما عليك تعويض</div>'}</div>
    <div id="sa-course">${loader()}</div></div>`;
  const box = body.querySelector('#sa-course');
  try { await (await import('./pages/profile.js')).renderStudentCourse(box, token, c.id); if (box.querySelector('.loader')) box.innerHTML = ''; }
  catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}

// ------------------------------------------------ رفع التعويض أو صورة النسخ
async function uploadForm(body, token, area, { kind, w, d }, done) {
  const x = area[kind === 'card' ? 'cards' : 'copies'].find(y => y.w === w && y.d === d); if (!x) return done();
  body.innerHTML = loader();
  const pics = { card: [], copy: [] }, drop = []; let n = 0, note = x.note || '', busy = false;
  if (x.id) { const r = await sb.rpc('student_upload_files', { p_token: token, p_upload: x.id }); if (r.error) toast(r.error.message, 'error'); for (const f of r.data || []) pics[f.part].push(f); }
  const needCopy = kind === 'copy' || x.copy, parts = [...(kind === 'card' ? ['card'] : []), ...(needCopy || pics.copy.length ? ['copy'] : [])];
  const T = { card: '📷 صورة البطاقة', copy: '✍️ صورة النسخ' }, need = kind === 'card' ? area.need : x;
  const missing = () => kind === 'card' && !pics.card.length ? 'أضيفي صورة البطاقة' : needCopy && !pics.copy.length ? 'يفتح زر الإرسال بعد صورة النسخ' : ![...pics.card, ...pics.copy].some(p => p.key) ? 'أضيفي صورة جديدة' : '';
  const draw = () => {
    if (body.querySelector('#sa-note')) note = body.querySelector('#sa-note').value;
    body.innerHTML = `<div id="sa-form"><button type="button" class="btn sm ghost sa-back" id="sa-back">${icon('arrowRight')} رجوع</button>
      <h2 style="margin:0">${kind === 'card' ? 'إرفاق التعويض' : 'إرفاق صورة النسخ'}</h2><small class="muted">${meetText(w, d)}</small>
      ${x.state === 'redo' && x.staff_note ? `<div class="sa-need" style="margin-top:.8rem"><b>📷 تحتاج إعادة</b><p>${esc(x.staff_note)}</p></div>` : ''}
      ${parts.map(p => `${section(`${T[p]}${p === 'copy' && needCopy && !pics.copy.length ? ' <span class="badge warn">مطلوبة</span>' : ''}`)}
        ${p === 'copy' && need ? `<div class="up-copy"><b>المطلوب نسخه</b><small>${meetText(need.w, need.d)}${need.teacher ? ` · المعلمة ${esc(need.teacher)}` : ''}</small>${wordsHtml(need) || askTeacher}${kind === 'card' ? '<small>كل كلمة 10 مرات</small>' : ''}</div>` : ''}
        <div class="up-pics" data-part="${p}">${picsHtml(pics[p], { x: true, name: p === 'card' ? 'صورة البطاقة' : 'صورة النسخ' })}${pics[p].length < MAX_PICS ? `<label class="up-add">+<small>${pics[p].length ? 'صورة ثانية' : 'أضيفي صورة'}</small><input type="file" accept="image/*" multiple data-file="${p}"></label>` : ''}</div>`).join('')}
      <label for="sa-note" style="margin-top:.8rem">ملاحظة (اختياري)</label><textarea id="sa-note" rows="2" maxlength="500">${esc(note)}</textarea>
      <button type="button" class="btn w sa-send" id="sa-send" ${busy || missing() ? 'disabled' : ''}>${busy ? 'جاري الإرسال…' : 'إرسال'}</button><div class="muted sa-hint" id="sa-hint">${busy ? '' : missing()}</div></div>`;
  };
  draw();
  const form = body;
  form.onchange = async e => { const p = e.target.dataset?.file; if (!p) return; const files = [...e.target.files].slice(0, MAX_PICS - pics[p].length);
    if (e.target.files.length > files.length) toast(`أكثر عدد للصور ${MAX_PICS}`, 'warn');
    try { for (const data of await readPics(files)) pics[p].push({ key: 'n' + n++, data }); } catch (err) { toastError(err); } if (body.querySelector('#sa-form')) draw(); };
  form.onclick = async e => {
    if (!body.querySelector('#sa-form') || busy) return;
    const v = e.target.closest('[data-pic]'), u = e.target.closest('[data-unpic]'), all = [...pics.card, ...pics.copy], by = k => all.find(p => (p.key || p.id) === k);
    if (u) { const p = by(u.dataset.unpic); if (p.id) drop.push(p.id); for (const k of ['card', 'copy']) pics[k] = pics[k].filter(q => q !== p); return draw(); }
    if (v) return viewPic(by(v.dataset.pic).data);
    if (e.target.closest('#sa-back')) { if (all.some(p => p.key) && !(await confirmDialog('الصور ما انرسلت. تخرجين بدون إرسال؟', { confirmText: 'خروج' }))) return; return done(); }
    if (!e.target.closest('#sa-send') || missing()) return;
    note = body.querySelector('#sa-note').value; busy = true; draw();
    const fresh = k => pics[k].filter(p => p.key).map(p => p.data);
    let r; try { r = await sb.rpc('student_send_upload', { p_token: token, p_kind: kind, p_week: w, p_day: d, p_card: fresh('card'), p_copy: fresh('copy'), p_note: note.trim() || null, p_drop: drop }); } catch (err) { r = { error: err }; }
    busy = false;
    if (r.error) { toast(r.error.code === 'P0001' ? r.error.message : 'ما وصلت الصور. تأكدي من الإنترنت واضغطي إرسال مرة ثانية.', 'error', 6000); return draw(); }
    toast('وصل تعويضك، وبنخبرك لما يُراجع'.replace('تعويضك', kind === 'card' ? 'تعويضك' : 'نسخك')); done();
  };
}
