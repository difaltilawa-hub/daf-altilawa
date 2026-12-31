// صفحة الطالبة (تحديث 098): الرئيسية، مسيرتي، متابعة إنجازي، الرسائل. القائمة تحت في الجوال وعلى الجنب في الكمبيوتر.
// «مسيرتي» هي ملف الطالبة نفسه (renderStudentProfile) بدون تغيير.
import { sb } from './db.js';
import { esc, fmtDate, modal, toast, toastError, loader, confirmDialog } from './ui.js';
import { icon } from './icons.js';
import { themeAttr } from './theme.js';
import { meetText, wordsHtml, picsHtml, viewPic, readPics, MAX_PICS, noSql } from './uploads.js';

const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const NAV = [['home', 'الرئيسية', '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'], ['profile', 'مسيرتي', '<path d="M5 20V5a1 1 0 0 1 1-1h11l-2.5 4L17 12H5"/>'],
  ['track', 'متابعة إنجازي', '<path d="M8 6h12M8 12h12M8 18h12"/><path d="M3.5 6l.8.8L6 5M3.5 12l.8.8L6 11M3.5 18l.8.8L6 17"/>'], ['msgs', 'الرسائل', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>']];
const BELL = I('<path d="M6 9.5a6 6 0 0 1 12 0c0 5.5 2 7 2 7H4s2-1.5 2-7"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>');
export const TABS = NAV.map(n => n[0]);

if (!document.getElementById('sa-css')) document.head.insertAdjacentHTML('beforeend', `<style id="sa-css">
.sa{display:grid;grid-template-columns:210px minmax(0,1fr);gap:1.4rem;align-items:start}.sa-nav{position:sticky;top:84px;display:grid;gap:.3rem;background:#fff;border:1px solid var(--grey-pink-light);border-radius:16px;padding:.6rem}
.sa-nav a{display:flex;align-items:center;gap:.7rem;padding:.65rem .8rem;border-radius:11px;color:var(--text);font-weight:600;text-decoration:none;position:relative}.sa-nav a:hover{background:var(--rose-50)}.sa-nav a.active{background:var(--rose-100);color:var(--rose-700)}.sa-nav svg{width:22px;height:22px;flex:none}
.sa-nav .st-count{position:static;margin-inline-start:auto;background:var(--err);color:#fff;border-radius:99px;min-width:20px;padding:0 .3rem;font:700 .75rem/20px sans-serif;text-align:center}.sa-dot{width:10px;height:10px;border-radius:50%;background:var(--err);margin-inline-start:auto}
.sa-bell{position:relative;border:0;background:none;color:var(--rose-700);padding:.5rem;cursor:pointer;border-radius:10px}.sa-bell svg{width:26px;height:26px;display:block}.sa-bell i{position:absolute;top:0;inset-inline-start:0;background:var(--err);color:#fff;border-radius:99px;min-width:20px;padding:0 .3rem;font:700 .75rem/20px sans-serif;text-align:center}
.sa-hi{display:flex;align-items:center;gap:.8rem;margin:0 0 1rem}.sa-hi h1{margin:0;font-size:1.45rem}.sa .brand-logo{flex:none}
.sa-need{background:var(--warn-bg);border:1px solid var(--warn);border-radius:14px;padding:.8rem .95rem;margin-bottom:.8rem}.sa-need p{margin:.3rem 0 .6rem;white-space:pre-line;overflow-wrap:anywhere}.sa .btn.w{width:100%;justify-content:center;min-height:44px}
.sa-crs{display:flex;align-items:center;gap:.8rem;background:var(--rose-100);border-radius:14px;padding:.7rem .9rem;margin-bottom:.9rem}.sa-crs>span:first-child{font-size:1.6rem}.sa-crs div{flex:1;min-width:0}.sa-crs b{color:var(--rose-800)}.sa-crs small{display:block;color:var(--muted)}
.sa .stats.two{grid-template-columns:1fr 1fr}.sa-st{border:1px solid var(--grey-pink-light);background:#fff;border-radius:14px;padding:.75rem .9rem;margin-bottom:.6rem}.sa-st.due,.sa-st.redo{background:var(--warn-bg);border-color:var(--warn)}.sa-st .top{display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap}.sa-st small{color:var(--muted)}.sa-st .why{white-space:pre-line;overflow-wrap:anywhere;margin:.4rem 0}.sa-st .btn{margin-top:.5rem}
.sa-ok{background:var(--ok-bg);border-radius:12px;padding:.65rem .9rem}.sa-empty{text-align:center;padding:2.5rem 1rem}.sa-empty .brand-logo{width:84px;height:84px;border-radius:22px;margin:0 auto 1rem}.sa-empty .brand-logo svg{width:44px;height:44px}.sa-empty .emo-logo{font-size:2.8rem}
.sa-al{display:flex;gap:.7rem;align-items:center;width:100%;text-align:start;font:inherit;color:var(--text);border:1px solid var(--grey-pink-light);background:#fff;border-radius:12px;padding:.6rem .8rem;margin-top:.5rem;cursor:pointer}.sa-al.new{background:var(--rose-50);border-color:var(--rose-400)}.sa-al small{display:block;color:var(--muted);white-space:pre-line}
.sa-acct{margin-top:1.4rem}.sa-acct h2{font-size:1rem}.sa-track .pc-head{display:none}.sa-last{white-space:pre-line;overflow-wrap:anywhere;margin:.4rem 0 0}
.sa textarea{width:100%}.sa-back{margin-bottom:.8rem}.sa-send{margin-top:.8rem}.sa-hint{text-align:center;margin-top:.4rem}
@media(max-width:760px){.sa{display:block;padding-bottom:86px}.sa-nav{position:fixed;inset:auto 0 0 0;z-index:40;grid-template-columns:repeat(4,1fr);gap:0;border-radius:0;border-width:1px 0 0;padding:.35rem .2rem calc(.4rem + env(safe-area-inset-bottom))}
.sa-nav a{flex-direction:column;gap:.1rem;padding:.35rem .1rem;font-size:.8rem;text-align:center;color:var(--muted)}.sa-nav a.active{background:none}.sa-nav .st-count,.sa-nav .sa-dot{position:absolute;top:2px;inset-inline-end:calc(50% - 24px);margin:0}
body:has(.sa-nav) .toasts{bottom:92px}}
@media print{.sa-nav,.sa-bell,.sa-acct{display:none}.sa{display:block}}
</style>`);

const topOf = root => root.closest('.public-wrap')?.querySelector('.public-top > div:last-child');
/** روابط أعلى الصفحة ترجع كما كانت عند تسجيل الخروج */
export function resetTop(root) { const t = topOf(root); if (t && t._links != null) { t.innerHTML = t._links; delete t._links; } }

export const loadArea = async token => { const r = await sb.rpc('student_area', { p_token: token }); if (!r.error) return r.data; if (noSql(r.error)) return null; throw r.error; }; // null قبل ملف 098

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
export function renderArea(root, token, d, area, { tab, unread, go, messages, account, push }) {
  const seenKey = 'dt_seen_al_' + (d.id || d.name), seen = new Set(JSON.parse(localStorage.getItem(seenKey) || '[]'));
  const alerts = alertsOf(area, unread), fresh = alerts.filter(a => a.must || !seen.has(a.k)), owes = alerts.some(a => a.must && a.go);
  const logo = root.closest('.public-wrap')?.querySelector('.public-top .brand-logo')?.innerHTML || icon('book');
  const top = topOf(root); if (top) { top._links ??= top.innerHTML; top.innerHTML = `<button type="button" class="sa-bell" id="sa-bell" aria-label="${fresh.length ? `التنبيهات: ${fresh.length}` : 'التنبيهات'}">${BELL}${fresh.length ? `<i>${fresh.length}</i>` : ''}</button>`; }
  root.innerHTML = `<div class="sa"><nav class="sa-nav" aria-label="القائمة">${NAV.map(([k, t, p]) => `<a href="#" data-sttab="${k}" class="${k === tab ? 'active' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${I(p)}<span>${t}</span>${k === 'msgs' && unread && tab !== 'msgs' ? `<span class="nav-count st-count">${unread}</span>` : k === 'track' && owes ? '<span class="sa-dot" title="عليك شيء هنا"></span>' : ''}</a>`).join('')}</nav>
    <div class="sa-main"><div class="st-tabs"></div><div id="st-body"></div></div></div>`;
  const body = root.querySelector('#st-body');
  root.querySelectorAll('[data-sttab]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go(a.dataset.sttab); }));
  const open = g => { body.replaceChildren(); uploadForm(body, token, area, g, () => go('track')); scrollTo(0, 0); root.querySelectorAll('[data-sttab]').forEach(a => a.classList.toggle('active', a.dataset.sttab === 'track')); };
  if (top) top.querySelector('#sa-bell').onclick = () => {
    const m = modal({ title: '🔔 التنبيهات', body: alerts.length ? alerts.map((a, i) => `<button type="button" class="sa-al ${fresh.includes(a) ? 'new' : ''}" data-al="${i}"><span aria-hidden="true">${a.ic}</span><span><b>${a.t}</b>${a.s ? `<small>${esc(a.s)}</small>` : ''}</span></button>`).join('') : '<div class="empty">ما عندك تنبيهات</div>', foot: '<button class="btn ghost" data-close>إغلاق</button>' });
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-al]'); if (!b) return; const a = alerts[+b.dataset.al]; m.close(); a.go ? open(a.go) : go(a.tab || 'track'); });
    localStorage.setItem(seenKey, JSON.stringify(alerts.filter(a => a.k && !a.must).map(a => a.k)));
    const n = fresh.filter(a => a.must).length, i = top.querySelector('.sa-bell i'); if (i) { if (n) i.textContent = n; else i.remove(); }
  };
  body.addEventListener('click', e => { const b = e.target.closest('[data-up]'); if (b) { const [kind, w, dd] = b.dataset.up.split('|'); open({ kind, w: +w, d: +dd }); } const t = e.target.closest('[data-tab]'); if (t) go(t.dataset.tab); });

  if (tab === 'msgs') return messages(body);
  if (tab === 'profile') return import('./pages/profile.js').then(m => m.renderStudentProfile(body, token)).catch(toastError);
  if (tab === 'track') return track(body, token, area, logo);

  // ---- الرئيسية
  const c = area?.course, need = (list, kind) => { const l = list.filter(x => ['due', 'redo'].includes(x.state)); if (!l.length) return '';
    const redo = l.find(x => x.state === 'redo'), x = redo || l[0], one = l.length === 1;
    return `<div class="sa-need" data-need="${kind}"><b>${redo ? (kind === 'card' ? '📷 تعويضك يحتاج إعادة' : '📷 صورة النسخ تحتاج إعادة') : kind === 'card' ? `🔁 عليك تعويض ${one ? 'بطاقة' : l.length === 2 ? 'بطاقتين' : `${l.length} بطاقات`}` : `✍️ عندك نسخ${one ? '' : ` في ${l.length === 2 ? 'لقائين' : `${l.length} لقاءات`}`}`}</b>
      <p>${redo ? `${meetText(x.w, x.d)}\n${esc(x.staff_note || '')}` : l.map(y => meetText(y.w, y.d)).join('، ') + (kind === 'card' ? '\nارفعي البطاقة عشان ينفتح لك التصحيح.' : '\nارفعي صورته بعد ما تخلصين.')}</p>
      ${one || redo ? `<button type="button" class="btn w" data-up="${kind}|${x.w}|${x.d}">${redo ? 'الرفع من جديد' : kind === 'card' ? 'إرفاق التعويض' : 'فتح النسخ'}</button>` : '<button type="button" class="btn w" data-tab="track">فتحها</button>'}</div>`; };
  const at = area?.att, met = at ? at.present + at.absent : 0, last = d.messages[0];
  body.innerHTML = `<div class="sa-hi"><div class="brand-logo">${logo}</div><h1>أهلًا ${esc(d.name)}</h1></div>
    ${c ? need(area.cards, 'card') + need(area.copies, 'copy') + courseCard(c) : area ? '<div class="sa-ok" id="sa-wait" style="margin-bottom:.9rem">ننتظرك في دوراتنا القادمة</div>' : ''}
    ${c && (met || at?.cards) ? `<div class="stats two">${met ? `<div class="stat ok"><div class="label">الحضور</div><div class="value">${at.present}</div><div class="hint">من ${met}</div></div>` : ''}${at.cards ? `<div class="stat"><div class="label">البطاقات</div><div class="value">${at.done}</div><div class="hint">من ${at.cards}</div></div>` : ''}</div>` : ''}
    ${last ? `<div class="card" id="sa-msg"><div class="card-head"><h2>✉️ آخر رسالة</h2><button type="button" class="btn sm ghost" data-tab="msgs">كل الرسائل</button></div><b>${esc(last.title || '')}</b>${last.body ? `<p class="sa-last">${esc(last.body.length > 220 ? last.body.slice(0, 220) + '…' : last.body)}</p>` : last.title ? '' : '<p class="sa-last">فيها صورة أو ملف</p>'}</div>` : ''}
    <div class="page-head sa-acct"><h2>حسابي</h2><div class="actions"><button class="btn ghost" id="st-pw">🔒 كلمة السر والجوال</button><button class="btn ghost" id="st-out">تسجيل الخروج</button></div></div>`;
  account(body); push();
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
