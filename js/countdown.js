// العداد التنازلي (تحديث 110): يُستعمل في الفعاليات وفي الصفحة الرئيسية.
//   <count-down until="وقت الانتهاء" now="ساعة الخادم" label="النص فوقه">   ويطلق cd-end عند الوصول للصفر
//   <home-counters>   عدادات الصفحة الرئيسية كما في «الإعدادات ← العداد»، ويختفي كل عداد وحده عند انتهائه
// ساعة الجهاز قد تكون خاطئة، فنحسب من ساعة الخادم.
import { sb } from './db.js';
import { esc } from './ui.js';
import { rich } from './rich.js';

const UNITS = [[86400, 'يوم'], [3600, 'ساعة'], [60, 'دقيقة'], [1, 'ثانية']];
/** حقل التاريخ والساعة بتوقيت مكة ← → الوقت المحفوظ */
export const toMakkah = iso => iso ? new Date(new Date(iso).getTime() + 3 * 3600e3).toISOString().slice(0, 16) : '';
export const fromMakkah = v => v ? new Date(`${v}:00+03:00`).toISOString() : null;
export const countdownHtml = (until, now, label) => until ? `<count-down until="${esc(until)}" now="${esc(now || new Date().toISOString())}" label="${esc(label || '')}"></count-down>` : '';

class CountDown extends HTMLElement {
  connectedCallback() {
    this.skew ??= new Date(this.getAttribute('now')).getTime() - Date.now(); this.end = new Date(this.getAttribute('until')).getTime();
    const label = this.getAttribute('label');
    this.innerHTML = `${label ? `<div class="cd-l">${rich(label)}</div>` : ''}<div class="cd-b" role="timer">${UNITS.map(([, n]) => `<span><b>0</b><small>${n}</small></span>`).join('')}</div>`;
    this.nums = [...this.querySelectorAll('b')]; this.tick(); this.t = setInterval(() => this.tick(), 1000);
  }
  disconnectedCallback() { clearInterval(this.t); }
  tick() {
    let left = Math.max(0, Math.ceil((this.end - Date.now() - this.skew) / 1000)); const over = !left;
    UNITS.forEach(([s], i) => { const n = Math.floor(left / s); left -= n * s; this.nums[i].textContent = i ? String(n).padStart(2, '0') : n; });
    if (over) { clearInterval(this.t); setTimeout(() => this.dispatchEvent(new CustomEvent('cd-end', { bubbles: true })), 0); }
  }
}
class HomeCounters extends HTMLElement {
  async connectedCallback() {
    const { data } = await sb.rpc('home_counters').then(r => r, () => ({})); // قبل ملف 110 لا يظهر شيء
    if (!this.isConnected || !data?.list?.length) return;
    this.innerHTML = data.list.map(x => `<div class="card cd-card">${countdownHtml(x.until, data.now, x.title)}</div>`).join('');
    this.addEventListener('cd-end', e => e.target.closest('.cd-card')?.remove());
  }
}
if (!customElements.get('count-down')) { customElements.define('count-down', CountDown); customElements.define('home-counters', HomeCounters); }
if (!document.getElementById('cd-css')) document.head.insertAdjacentHTML('beforeend', `<style id="cd-css">
count-down,home-counters{display:block}.cd-l{text-align:center;font-weight:700;color:var(--sc,var(--rose-800));margin-bottom:.5rem;overflow-wrap:anywhere;font-family:var(--sf,inherit)}
.cd-b{display:flex;justify-content:center;gap:.5rem}.cd-b span{flex:0 1 76px;min-width:0;background:var(--rose-50);border:1px solid var(--rose-200);border-radius:12px;padding:.45rem .2rem;text-align:center}.cd-b b{display:block;font-size:1.45rem;line-height:1.3;color:var(--rose-700);font-variant-numeric:tabular-nums}.cd-b small{color:var(--muted)}
home-counters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:0 1rem}.cd-card{text-align:center}
</style>`);
