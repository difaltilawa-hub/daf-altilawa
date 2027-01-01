// الأقسام المنسدلة في صفحة الدورة (تحديث 104): مغلقة أول مرة، وما تفتحه يبقى مفتوحًا لهذه الدورة إلى أن تغلق الموقع.
const KEY = 'daf_fold';
let open; try { open = new Set(JSON.parse(sessionStorage.getItem(KEY)) || []); } catch { open = new Set(); }
let printing = false;

/** سمات details: المفتاح وحالة الفتح المحفوظة */
export const foldAttr = (courseId, key) => `data-fold="${courseId}:${key}"${open.has(`${courseId}:${key}`) ? ' open' : ''}`;
/** محتوى القسم: رأس يظهر دائمًا وفيه العدد، وتحته ما يُفتح. title وsmall جاهزان (HTML) */
export const foldBody = (title, small, inner) => `<summary><span class="bc-t"><h3 style="margin:0">${title}</h3>${small ? `<small class="muted">${small}</small>` : ''}</span></summary><div class="bc-in">${inner}</div>`;

document.addEventListener('toggle', e => { // toggle لا يصعد، فنلتقطه نزولًا
  const k = e.target.dataset?.fold; if (!k || printing || !e.target.isConnected) return;
  if (e.target.open) open.add(k); else open.delete(k);
  try { sessionStorage.setItem(KEY, JSON.stringify([...open])); } catch { /* بدون تخزين */ }
}, true);

// الطباعة: القسم المغلق يُطبع بمحتواه، ثم يعود كما كان
let shut = [];
window.addEventListener('beforeprint', () => { printing = true; shut = [...document.querySelectorAll('details[data-fold]:not([open])')].filter(d => !d.closest('.no-print')); shut.forEach(d => { d.open = true; }); });
window.addEventListener('afterprint', () => { shut.forEach(d => { d.open = false; }); shut = []; setTimeout(() => { printing = false; }, 300); });
