// تنسيق جزء من النص مثل الوورد: عريض، اقتباس، سطر تحته، لون، تظليل (تحديث 119 ثم 120). للنصوص التي تُكتب وتظهر في الموقع
// المحفوظ نص عادي، والجزء المنسق فيه ⟦b,u,a23b5f|الكلمة⟧: b عريض، u سطر تحته، q اقتباس (للسطر كامل)، ثم اللون، و hfff176 تظليل. و d من تحديث 119 = عريض
import { esc, toast } from './ui.js';

const RE = /⟦((?:[dbuq]|h?[0-9a-f]{6})(?:,(?:[dbuq]|h?[0-9a-f]{6}))*)\|([^⟦⟧]*)⟧/g;
const COLORS = [['a23b5f', 'وردي'], ['8a2f2f', 'عنابي'], ['8a5a14', 'ذهبي'], ['2f6b45', 'أخضر'], ['1f5f7a', 'أزرق'], ['5b3f8c', 'بنفسجي']];
const MARKS = [['fff176', 'أصفر'], ['ffc9dc', 'وردي'], ['c8f0c0', 'أخضر'], ['bfe3ff', 'أزرق'], ['ffd9a8', 'برتقالي'], ['e3d0ff', 'بنفسجي']];
// التنسيق نص مرتب: 'b,u,q,لون,تظليل'، والفارغ بدون تنسيق
const has = (k, x) => k.split(',').includes(x), colorOf = k => k.split(',').find(x => x.length === 6) || '';
const markOf = k => k.split(',').find(x => x.length === 7)?.slice(1) || '';
const kind = x => x.length === 6 ? 'c' : x.length === 7 ? 'h' : x, ORDER = 'buqch';
const join = l => l.filter(Boolean).sort((a, b) => ORDER.indexOf(kind(a)) - ORDER.indexOf(kind(b))).join(',');
/** k مع تغيير واحد: b أو u أو q (نعم/لا)، أو c لون، أو h تظليل */
const put = (k, x, on) => join([...k.split(',').filter(y => kind(y) !== x), on && (x === 'c' ? on : x === 'h' ? 'h' + on : x)]);
const norm = k => join([...new Set(k.split(',').map(x => x === 'd' ? 'b' : x))]);

// كل حرف ومعه تنسيقه
const parse = s => { const out = [], add = (t, k) => { for (const c of t) if (c !== '⟦' && c !== '⟧') out.push([c, k]); }; let at = 0;
  for (const m of s.matchAll(RE)) { add(s.slice(at, m.index), ''); add(m[2], norm(m[1])); at = m.index + m[0].length; } add(s.slice(at), ''); return out; };
const group = (l, f) => { const r = []; for (const x of l) { const k = f(x), z = r.at(-1); if (z && z[0] === k) z[1].push(x); else r.push([k, [x]]); } return r; };
const text = l => l.map(x => x[0]).join('');
const write = l => group(lines(l), x => x[1]).map(([k, t]) => k && text(t).trim() ? `⟦${k}|${text(t)}⟧` : text(t)).join('');
// الاقتباس للسطر كامل مع نهايته، فيُعرض مربعًا وحده بدون أسطر فارغة حوله
function lines(l) { let q = false, start = true; return l.map(([c, k]) => { if (start) q = has(k, 'q'); start = c === '\n'; return [c, put(k, 'q', q)]; }); }
const piece = ([k, t]) => { const s = esc(text(t)), c = colorOf(k), h = markOf(k), css = [c && `color:#${c}`, h && `background:#${h}`].filter(Boolean).join(';'); return !put(k, 'q', false) ? s : `<span class="${[has(k, 'b') && 'rt-b', has(k, 'u') && 'rt-u', h && 'rt-h'].filter(Boolean).join(' ')}" data-k="${put(k, 'q', false)}"${css ? ` style="${css}"` : ''}>${s}</span>`; };
const html = l => group(l, x => has(x[1], 'q')).map(([q, t]) => { const s = group(t, x => x[1]).map(piece).join(''); return q ? `<span class="rt-q" data-q>${s}</span>` : s; }).join('');
/** للعرض: HTML آمن */
export const rich = s => s ? html(lines(parse(String(s)))) : '';
/** النص وحده بدون علامات التنسيق */
export const plain = s => String(s || '').replace(RE, '$2').replace(/⟦[dbuqh0-9a-f,]*\|?|⟧/g, ''); // والعلامة المقطوعة من نص مختصر

/** خانة input أو textarea تصير محررًا فيه زر «عريض» وأخواته والألوان. القيمة تبقى في الخانة نفسها فيقرؤها النموذج كالعادة */
export function mountRich(src) {
  const many = src.tagName === 'TEXTAREA', max = src.maxLength > 0 ? src.maxLength : 0, label = src.labels?.[0] || src.closest('.field')?.querySelector('label');
  const box = document.createElement('div'); box.className = `rt${many ? ' many' : ''}`;
  box.innerHTML = `<div class="rt-in" contenteditable="true" role="textbox" aria-multiline="${many}" dir="auto" data-ph="${esc(src.placeholder || '')}" aria-label="${esc(label?.textContent || '')}"></div>
    <div class="rt-bar" role="group" aria-label="تنسيق جزء من النص">${[['b', '<span class="rt-b">ع</span>', 'عريض'], ...(many ? [['q', '<span aria-hidden="true">❞</span>', 'اقتباس']] : []), ['u', '<span class="rt-u">ع</span>', 'سطر تحته']].map(([k, i, n]) => `<button type="button" data-f="${k}" aria-pressed="false">${i} ${n}</button>`).join('')}<button type="button" data-open="c" aria-expanded="false"><span class="rt-ci" aria-hidden="true">ع</span> لون</button><button type="button" data-open="h" aria-expanded="false"><span class="rt-hi" aria-hidden="true">ع</span> تظليل</button><button type="button" data-clear>بدون تنسيق</button>${[['c', 'لون الكلام', COLORS, '#a23b5f'], ['h', 'لون التظليل', MARKS, '#fff176']].map(([k, t, l, d]) => `<div class="rt-cols" data-pal="${k}" role="group" aria-label="${t}" hidden>${l.map(([c, n]) => `<button type="button" data-${k}="${c}" title="${n}" aria-label="${t} ${n}" aria-pressed="false" style="background:#${c}"></button>`).join('')}<label>لون آخر <input type="color" value="${d}"></label></div>`).join('')}</div>`;
  const help = document.createElement('p'); help.className = 'rt-help'; help.textContent = 'حددي الكلمة أو الجملة، ثم اضغطي الزر. ونفس الزر مرة ثانية يلغيه.';
  src.classList.add('rt-src'); src.after(box, help);
  const ed = box.firstElementChild; src.rt = ed; let L = parse(src.value), sel = [0, 0], composing = false;
  label?.addEventListener('click', e => { e.preventDefault(); ed.focus(); });

  // قراءة ما كتبته من المحرر، مع موضع المؤشر. المتصفح قد يضيف div أو br
  function read() {
    const s = getSelection(), rg = s.rangeCount && ed.contains(s.anchorNode) && ed.contains(s.focusNode) ? s.getRangeAt(0) : null, out = [], pos = [null, null];
    const mark = (n, i) => { if (!rg) return; if (rg.startContainer === n && rg.startOffset === i) pos[0] = out.length; if (rg.endContainer === n && rg.endOffset === i) pos[1] = out.length; };
    const walk = (n, k) => {
      if (n.nodeType === 3) { let i = 0; mark(n, 0); for (const c of n.data) { if (c !== '⟦' && c !== '⟧') out.push([c === '\u00a0' ? ' ' : c, k]); i += c.length; mark(n, i); } return; }
      if (n.nodeName === 'BR') { if (!('end' in n.dataset) && n.nextSibling) out.push(['\n', k]); return; }
      if (n !== ed && /^(DIV|P)$/.test(n.nodeName) && out.length && n.previousSibling) out.push(['\n', k]);
      const kk = n.dataset && 'q' in n.dataset ? put(k, 'q', true) : n.dataset?.k != null ? put(n.dataset.k, 'q', has(k, 'q')) : k; n.childNodes.forEach((c, i) => { mark(n, i); walk(c, kk); }); mark(n, n.childNodes.length);
    };
    walk(ed, ''); L = out; if (pos[0] != null && pos[1] != null) sel = pos;
  }
  // بعد نهاية السطر يكون المؤشر في بداية الذي بعده، فلا يبقى داخل مربع الاقتباس
  const point = i => { let left = i; const w = document.createTreeWalker(ed, 4); let n, last = null;
    while ((n = w.nextNode())) { const cs = [...n.data]; if (left < cs.length || (left === cs.length && cs.at(-1) !== '\n')) return [n, cs.slice(0, left).join('').length]; left -= cs.length; last = n; }
    return last && !last.data.endsWith('\n') ? [last, last.data.length] : [ed, Math.max(0, ed.childNodes.length - (ed.lastChild?.nodeName === 'BR' ? 1 : 0))]; };
  const out = () => { src.value = write(L); src.dispatchEvent(new Event('input', { bubbles: true })); };
  const draw = focus => { L = lines(L); ed.innerHTML = html(L) + (L.at(-1)?.[0] === '\n' ? '<br data-end>' : ''); if (focus) { ed.focus(); const a = point(sel[0]), b = point(sel[1]); getSelection().setBaseAndExtent(...a, ...b); } bar(); };
  const bar = () => { const part = sel[0] < sel[1] ? L.slice(...sel) : L.slice(Math.max(0, sel[0] - 1), sel[0]), all = f => !!part.length && part.every(x => f(x[1]));
    box.querySelectorAll('[data-f]').forEach(b => b.setAttribute('aria-pressed', all(k => has(k, b.dataset.f)))); box.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', all(k => colorOf(k) === b.dataset.c))); box.querySelectorAll('[data-h]').forEach(b => b.setAttribute('aria-pressed', all(k => markOf(k) === b.dataset.h)));
    box.querySelectorAll('[data-open]').forEach(b => b.classList.toggle('on', all(k => b.dataset.open === 'c' ? colorOf(k) : markOf(k)))); };
  const insert = t => { const at = sel[0] && L[sel[0] - 1][0] !== '\n' ? L[sel[0] - 1][1] : L[sel[1]]?.[1] || '', add = [...(many ? t.replace(/\r\n?/g, '\n') : t.replace(/\s*[\r\n]+\s*/g, ' '))].filter(c => c !== '⟦' && c !== '⟧').map(c => [c, at]); if (t === '\n' && has(at, 'q') && L[sel[1]]?.[0] === '\n') L[sel[1]] = ['\n', '']; /* Enter في آخر الاقتباس يخرج منه */ L.splice(sel[0], sel[1] - sel[0], ...add); sel = [sel[0] + add.length, sel[0] + add.length]; draw(true); out(); };
  /** بدون تحديد: الكلمة التي عندها المؤشر */
  const range = () => { if (sel[0] < sel[1]) return sel; let [a] = sel, b = a; const w = i => L[i] && !/\s/.test(L[i][0]); while (w(a - 1)) a--; while (w(b)) b++; return [a, b]; };
  /** f: b أو u أو q أو c (لون) أو h (تظليل) أو x (بدون تنسيق) */
  function paint(f, color, toggle = true) {
    let [a, b] = range(); if (a === b) return toast('حددي الكلمة أول، ثم اختاري', 'info'); const keep = [a, b];
    if (f === 'q') { while (a > 0 && L[a - 1][0] !== '\n') a--; while (b < L.length && L[b - 1][0] !== '\n') b++; }
    const on = k => f === 'c' ? colorOf(k) === color : f === 'h' ? markOf(k) === color : has(k, f), same = toggle && L.slice(a, b).every(x => on(x[1]));
    for (let i = a; i < b; i++) L[i] = [L[i][0], f === 'x' ? '' : put(L[i][1], f, f === 'c' || f === 'h' ? (same ? '' : color) : !same)];
    if (f === 'x') { let i = a; while (i > 0 && L[i - 1][0] !== '\n') L[--i][1] = put(L[i][1], 'q', false); }
    sel = keep; draw(true); out();
  }
  const bar0 = box.querySelector('.rt-bar');
  bar0.addEventListener('pointerdown', e => { if (e.target.closest('button')) e.preventDefault(); }); bar0.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); // التحديد يبقى عند الضغط
  bar0.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.open) { box.querySelectorAll('[data-pal]').forEach(p => { p.hidden = p.dataset.pal !== b.dataset.open || !p.hidden; }); box.querySelectorAll('[data-open]').forEach(x => x.setAttribute('aria-expanded', !box.querySelector(`[data-pal=${x.dataset.open}]`).hidden)); } else { if (!composing) read(); b.dataset.f ? paint(b.dataset.f) : b.dataset.c ? paint('c', b.dataset.c) : b.dataset.h ? paint('h', b.dataset.h) : paint('x'); } });
  box.querySelectorAll('input').forEach(i => i.addEventListener('change', () => paint(i.closest('[data-pal]').dataset.pal, i.value.slice(1).toLowerCase(), false)));
  ed.addEventListener('beforeinput', e => {
    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') { e.preventDefault(); read(); if (many) insert('\n'); else src.form?.requestSubmit(); }
    else if (e.inputType.startsWith('format')) e.preventDefault();
  });
  ed.addEventListener('paste', e => { e.preventDefault(); read(); insert(e.clipboardData.getData('text/plain')); });
  ed.addEventListener('drop', e => e.preventDefault());
  ed.addEventListener('compositionstart', () => { composing = true; }); ed.addEventListener('compositionend', () => { composing = false; read(); out(); });
  ed.addEventListener('input', e => { e.stopPropagation(); read(); if (!L.length && ed.innerHTML) ed.innerHTML = ''; out(); });
  const onSel = () => { if (!box.isConnected) return document.removeEventListener('selectionchange', onSel); if (document.activeElement === ed && !composing) { read(); bar(); } };
  document.addEventListener('selectionchange', onSel);
  // الخانة مخفية، فنمنع الحفظ إن زاد النص عن الحد بدل أن يُقصّ
  const fit = () => src.setCustomValidity(max && src.value.length > max ? 'النص طويل، اختصريه قليلًا' : '');
  src.addEventListener('input', fit); src.addEventListener('invalid', () => toast(src.validity.valueMissing ? `اكتبي ${label?.textContent || 'النص'}` : src.validationMessage, 'warn'));
  draw(false);
}
