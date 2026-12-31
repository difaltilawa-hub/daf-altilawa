// التعويض وصور النسخ (تحديث 098): ما تشترك فيه صفحة الطالبة وصفحات من يراجعه
import { esc, modal, toast, formModal } from './ui.js';
import { shrinkImage } from './imagepick.js';

const DAY = ['', 'الأول', 'الثاني', 'الثالث', 'الرابع'];
export const meetText = (w, d) => `الأسبوع ${w} · اللقاء ${DAY[d] || d}`;
export const MAX_PICS = 6, NEED_SQL = 'نفّذي ملف التحديث <b>098_student_area.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.';
export const noSql = e => ['PGRST202', '42883'].includes(e?.raw?.code || e?.code);

/** اليوم والساعة بتوقيت مكة أيًا كان توقيت الجهاز (تحديث 102) */
export const makkahTime = t => new Date(t).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
/** وقت الإرسال من ساعة الموقع، ومعه آخر إرسال إذا أعادت الرفع */
export const sentHtml = (x, verb = 'أرسلتها') => { if (!x.sent_at) return ''; const a = makkahTime(x.first_at || x.sent_at), b = makkahTime(x.sent_at);
  return `<span class="up-time">🕐 ${a === b ? `${verb} ${a}` : `أول إرسال: ${a}<br>آخر إرسال: ${b}`} <span class="muted">(توقيت مكة)</span></span>`; };

/** ما يُنسخ: كما كتبته المعلمة بجانب 📝، أو الكلمات من الملاحظة القديمة إذا اتضحت. فارغ = لم يتضح */
export const wordsHtml = x => x.text ? `<p class="up-w">${esc(x.text)}</p>` : x.sure && x.words?.length ? `<p class="up-w">${x.words.map(w => `«${esc(w)}»`).join('، ')}</p>` : '';

const CSS = `<style id="up-css">
.up-w{white-space:pre-line;overflow-wrap:anywhere;font-size:1.08rem;font-weight:600;color:var(--rose-800);margin:.3rem 0}
.up-copy{background:#fff;border:1px solid var(--rose-200);border-inline-start:4px solid var(--rose-500);border-radius:12px;padding:.65rem .85rem;margin-bottom:.6rem}.up-copy small{display:block;color:var(--muted)}
.up-pics{display:flex;gap:.6rem;flex-wrap:wrap;margin:.4rem 0}.up-pic{position:relative;width:96px;height:118px;border-radius:10px;overflow:hidden;border:1px solid var(--rose-200);background:var(--rose-50);padding:0;cursor:zoom-in}.up-pic img{width:100%;height:100%;object-fit:cover;display:block}
.up-pw{position:relative}.up-pw .up-x{position:absolute;top:-8px;inset-inline-start:-8px;width:32px;height:32px;border-radius:50%;border:2px solid #fff;background:var(--err);color:#fff;font-size:1rem;line-height:1;cursor:pointer}
.up-add{width:96px;height:118px;border:2px dashed var(--rose-400);border-radius:10px;background:#fff;color:var(--rose-700);display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;font:inherit;font-size:1.5rem;line-height:1.2;text-align:center;margin:0}.up-add small{font-size:.75rem;padding:0 .3rem}.up-add:focus-within{outline:3px solid var(--rose-400)}.up-add input{position:absolute;opacity:0;width:1px;height:1px}
.up-view{display:block;max-width:100%;max-height:75vh;margin:auto}
.up-why{display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:.7rem}.up-why button{border:1.5px solid var(--rose-200);background:#fff;border-radius:99px;padding:.4rem .9rem;font:inherit;color:var(--text);cursor:pointer}.up-why button[aria-pressed=true]{background:var(--rose-600);border-color:var(--rose-600);color:#fff}
</style>`;
if (!document.getElementById('up-css')) document.head.insertAdjacentHTML('beforeend', CSS);

/** صور معروضة تُفتح بالضغط. x: زر إزالة */
export const picsHtml = (list, { x = false, name = 'صورة' } = {}) => list.map((p, i) => `<span class="up-pw"><button type="button" class="up-pic" data-pic="${esc(p.key || p.id)}" aria-label="تكبير ${name} ${i + 1}"><img src="${esc(p.data)}" alt="${name} ${i + 1}"></button>${x ? `<button type="button" class="up-x" data-unpic="${esc(p.key || p.id)}" aria-label="إزالة ${name} ${i + 1}">×</button>` : ''}</span>`).join('');
export const viewPic = data => modal({ title: 'الصورة', wide: true, body: `<img class="up-view" src="${esc(data)}" alt="الصورة">`, foot: '<button class="btn ghost" data-close>إغلاق</button>' });

/** يصغّر الصور المختارة قبل رفعها */
export async function readPics(files) {
  const out = [];
  for (const f of files) {
    let d = await shrinkImage(f, 1500, .8); if (d.length > 1400000) d = await shrinkImage(f, 1000, .7);
    out.push(d);
  }
  return out;
}

const WHY = { card: ['ما سمعتِ للقارئ', 'الصورة غير واضحة', 'البطاقة ناقصة', 'صورة النسخ ناقصة'], copy: ['النسخ ناقص', 'الصورة غير واضحة', 'في كلمة ما انكتبت'] };
/** نافذة «تحتاج إعادة»: سبب يصل للطالبة */
export function askRedo({ name, kind, onSend }) {
  formModal({ title: `📷 ${name}: تحتاج إعادة`, submitText: 'إرسال للطالبة',
    fields: `<label for="up-note">السبب (يوصل للطالبة)</label><div class="up-why">${WHY[kind].map(w => `<button type="button" data-why="${w}" aria-pressed="false">${w}</button>`).join('')}</div><textarea id="up-note" name="note" rows="3" maxlength="500" placeholder="اختاري سببًا أو اكتبيه"></textarea>`,
    onOpen: f => f.addEventListener('click', e => { const b = e.target.closest('[data-why]'); if (!b) return; const t = f.querySelector('#up-note'), l = t.value.split('\n').map(s => s.trim()).filter(Boolean), on = !l.includes(b.dataset.why);
      t.value = (on ? [...l, b.dataset.why] : l.filter(s => s !== b.dataset.why)).join('\n'); b.setAttribute('aria-pressed', on); }),
    onSubmit: async d => { if (!d.note.trim()) throw new Error('اكتبي للطالبة سبب الإعادة'); await onSend(d.note.trim()); toast('وصل السبب للطالبة'); } });
}
