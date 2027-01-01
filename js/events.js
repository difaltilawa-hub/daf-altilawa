// الفعاليات (تحديث 110): ما تشترك فيه صفحة الطالبات (بالرابط) وصفحات الإدارة والمشرفة
import { esc, modal, toast } from './ui.js';
import { shrinkImage } from './imagepick.js';
import { countdownHtml } from './countdown.js';

export const NEED_SQL = 'نفّذي ملف التحديث <b>110_events.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.';
export const noSql = e => ['PGRST202', '42883'].includes(e?.raw?.code || e?.code);
export const STAGES = { prep: ['⏳ تجهيز', 'grey'], collect: ['📷 استقبال الصور', 'info'], vote: ['❤️ التصويت مفتوح', 'ok'], ended: ['🏁 انتهت', 'warn'] };
export const stageText = e => e.stage === 'vote' && e.view !== 'likes' ? ['🖼️ معروضة', 'ok'] : STAGES[e.stage];
export const pageUrl = token => `${location.origin}${location.pathname}#/e/${token}`;
/** رمز الفعالية من الرابط، أو null */
export const tokenOf = hash => /^#\/?e\/([\w-]{10,40})/.exec(hash)?.[1] || null;
export const likesText = n => n === 1 ? 'إعجاب واحد' : n === 2 ? 'إعجابان' : n > 2 && n < 11 ? `${n} إعجابات` : `${n} إعجابًا`;
export const untilHtml = (e, label) => countdownHtml(e.until, e.now, label);

/** ترتيب الصور: الأكثر إعجابًا أولًا، والمتساوية حسب وقت إضافتها. rank: المركز، والمتساويتان في المركز نفسه */
export function ranked(list) {
  const l = [...list].sort((a, b) => (b.likes || 0) - (a.likes || 0) || a.no - b.no); let r = 0;
  return l.map((x, i) => { if (!i || x.likes !== l[i - 1].likes) r = i + 1; return { ...x, rank: x.likes ? r : 0 }; });
}
export const MEDAL = ['', '🥇', '🥈', '🥉'];

/**
 * تحميل الصور المصغّرة على دفعات، وحفظها في الجهاز حتى لا تُحمَّل كل مرة.
 * fetchPics(ids, full) ← { id: data }
 */
export function picLoader(fetchPics) {
  const have = new Map(), asked = new Set(), disk = 'caches' in window ? caches.open('daf-events').catch(() => null) : Promise.resolve(null), key = id => `${location.origin}/daf-event-pic/${id}`;
  const put = (root, id) => root.querySelectorAll(`img[data-pic="${id}"]`).forEach(i => { if (!i.src) { i.src = have.get(id); i.closest('.ev-ph')?.classList.remove('ev-ph'); } });
  async function fill(root) {
    const ids = [...new Set([...root.querySelectorAll('img[data-pic]:not([src])')].map(i => i.dataset.pic))], need = [], c = await disk;
    for (const id of ids) {
      if (!have.has(id) && !asked.has(id) && c) { const r = await c.match(key(id)).catch(() => null); if (r) have.set(id, await r.text()); }
      if (have.has(id)) put(root, id); else if (!asked.has(id)) need.push(id);
    }
    for (let i = 0; i < need.length; i += 8) {
      const part = need.slice(i, i + 8); part.forEach(x => asked.add(x));
      try { for (const [id, d] of Object.entries(await fetchPics(part, false))) { have.set(id, d); put(root, id); c?.put(key(id), new Response(d)).catch(() => {}); } }
      finally { part.forEach(x => asked.delete(x)); }
    }
  }
  return { fill, full: async id => (await fetchPics([id], true))[id] };
}
export const picImg = (id, name) => `<span class="ev-img ev-ph"><img data-pic="${id}" alt="صورة ${esc(name)}"></span>`;

/** تجهيز الصورة المختارة: صورة واضحة وأخرى مصغّرة */
export async function readPic(file) {
  let data; for (const [max, q] of [[1800, .88], [1500, .8], [1200, .75]]) { data = await shrinkImage(file, max, q); if (data.length < 2800000) break; }
  return { data, thumb: await shrinkImage(file, 640, .8) };
}

/** عرض الصورة كاملة. foot: أزرار أسفلها، nav: التنقل بين الصور */
export function viewer({ list, id, load, foot = () => '', onFoot, title = x => x.name }) {
  let i = Math.max(0, list().findIndex(x => x.id === id)), cur = id;
  const m = modal({ title: ' ', wide: true, body: '<div class="ev-view"></div>', foot: '' }), box = m.el.querySelector('.ev-view'), ft = m.el.querySelector('.modal-foot');
  const at = () => { const l = list(), k = l.findIndex(x => x.id === cur); if (k >= 0) i = k; return l[k >= 0 ? k : Math.min(i, l.length - 1)]; };
  const bar = () => { const x = at(); if (!x) return m.close(); m.el.querySelector('.modal-head h3').textContent = title(x); const n = list().length;
    ft.innerHTML = `${foot(x)}${n > 1 ? `<span class="ev-nav"><button type="button" class="btn ghost" data-go="-1" aria-label="السابقة">→</button><button type="button" class="btn ghost" data-go="1" aria-label="التالية">←</button></span>` : ''}`; };
  const draw = async () => { const x = at(); if (!x) return m.close(); cur = x.id; bar(); box.innerHTML = '<div class="loader"></div>';
    try { const d = await load(x.id); if (cur !== x.id) return; if (!d) throw new Error('هذه الصورة لم تعد موجودة'); box.innerHTML = `<img alt="${esc(title(x))}">${x.note ? `<p>${esc(x.note)}</p>` : ''}`; box.querySelector('img').src = d; } catch (e) { if (cur === x.id) box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; } };
  ft.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (!g) return onFoot?.(e, at(), { redraw: bar, close: m.close });
    const l = list(); cur = l[(i + +g.dataset.go + l.length) % l.length].id; draw(); });
  draw(); return { ...m, bar };
}
export async function copyText(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch { modal({ title: 'انسخي النص', body: `<textarea rows="5" style="width:100%" dir="auto">${esc(text)}</textarea>` }); } }

if (!document.getElementById('ev-css')) document.head.insertAdjacentHTML('beforeend', `<style id="ev-css">
.ev-img{display:block;position:relative;aspect-ratio:3/4;border-radius:12px;overflow:hidden;background:var(--rose-50)}.ev-img img{width:100%;height:100%;object-fit:cover;display:block}.ev-img img:not([src]){visibility:hidden}.ev-ph{animation:ev-p 1.2s ease-in-out infinite alternate}@keyframes ev-p{to{background:var(--rose-100)}}
.ev-open{display:block;width:100%;padding:0;border:0;background:none;cursor:zoom-in;font:inherit;border-radius:12px}.ev-open:focus-visible{outline:3px solid var(--rose-400);outline-offset:2px}
.ev-view{text-align:center}.ev-view img{max-width:100%;max-height:66vh;border-radius:12px}.ev-view p{white-space:pre-line;overflow-wrap:anywhere}.ev-nav{display:inline-flex;gap:.4rem;margin-inline-start:auto}
.ev-wrap{max-width:860px;margin:0 auto}.ev-head{text-align:center}.ev-head h1{margin:0 0 .2rem;overflow-wrap:anywhere}.ev-head p{white-space:pre-line;overflow-wrap:anywhere;margin:.5rem 0 0}.ev-g{display:inline-block;background:var(--rose-100);color:var(--rose-800);border-radius:999px;padding:.15rem .9rem;font-weight:700}
.ev-wall{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-start;gap:1rem 3%}.ev-it{width:31.3%;min-width:0;text-align:center}.ev-it b{display:block;overflow-wrap:anywhere;line-height:1.5;margin-top:.35rem}
.ev-wall.top .p1{width:60%;margin:0 15%}.ev-wall.top .p2{width:49%}.ev-wall.top .p3{width:40%;align-self:flex-end}.p1 .ev-img{box-shadow:0 0 0 3px var(--rose-500)}.p1 b{font-size:1.15rem}
.ev-medal{position:absolute;top:.35rem;inset-inline-start:.35rem;background:#fff;border-radius:999px;padding:.05rem .4rem;font-size:1.15rem;line-height:1.6;z-index:1}
.ev-like{display:inline-flex;align-items:center;justify-content:center;gap:.35rem;min-height:44px;min-width:72px;padding:.3rem .9rem;margin-top:.3rem;border:1.5px solid var(--rose-200);border-radius:999px;background:#fff;color:var(--rose-700);font:inherit;font-weight:700;cursor:pointer}.ev-like svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8}.ev-like[aria-pressed=true]{background:var(--rose-600);border-color:var(--rose-600);color:#fff}.ev-like[aria-pressed=true] svg{fill:currentColor}.ev-like:focus-visible{outline:3px solid var(--rose-400);outline-offset:1px}.ev-like:disabled{cursor:default}span.ev-like{cursor:default;min-height:36px}
.ev-mine{display:flex;gap:.8rem;align-items:center;border-top:1px solid var(--grey-pink-light);padding:.6rem 0}.ev-mine .ev-img{width:64px;flex:none}.ev-mine>div{flex:1;min-width:0;overflow-wrap:anywhere}
.ev-pick{display:grid;gap:.8rem}.ev-pick>div{display:flex;gap:.8rem;align-items:flex-start}.ev-pick img{width:90px;height:120px;object-fit:cover;border-radius:10px;flex:none}.ev-pick .field{flex:1;min-width:0;margin:0}
.ev-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:.9rem}.ev-grid .ev-it{width:auto}.ev-row{display:flex;flex-wrap:wrap;gap:.4rem;justify-content:center;margin-top:.35rem}.ev-row .btn{min-height:38px}
.ev-link{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;margin-bottom:1rem}.ev-st{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center}
@media(min-width:700px){.ev-wall{gap:1.4rem 2%}.ev-it{width:23%}.ev-wall.top .p1{width:38%;margin:0}.ev-wall.top .p2{width:31%;align-self:flex-end}.ev-wall.top .p3{width:25%}}
</style>`);
export const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/></svg>';
