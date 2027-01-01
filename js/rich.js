// تمييز جزء من النص: أغمق أو بلون (تحديث 119). للنصوص التي تكتبها الإدارة وتظهر في الموقع، وليس رسائل الطالبات
// المحفوظ نص عادي، والجزء المميز فيه ⟦d|الكلمة⟧ للأغمق أو ⟦a23b5f|الكلمة⟧ للون
import { esc, toast } from './ui.js';

const RE = /⟦(d|[0-9a-f]{6})\|([^⟦⟧]*)⟧/g;
const COLORS = [['a23b5f', 'وردي'], ['8a2f2f', 'عنابي'], ['8a5a14', 'ذهبي'], ['2f6b45', 'أخضر'], ['1f5f7a', 'أزرق'], ['5b3f8c', 'بنفسجي']];
const tag = (k, t) => k === 'd' ? `<span class="rt-d" data-k="d">${t}</span>` : `<span class="rt-c" data-k="${k}" style="color:#${k}">${t}</span>`;
/** للعرض: HTML آمن */
export const rich = s => esc(s || '').replace(RE, (_, k, t) => tag(k, t));
/** النص وحده بدون علامات التمييز */
export const plain = s => String(s || '').replace(RE, '$2');

// النموذج داخل المحرر: كل حرف ومعه تمييزه
const parse = s => { const out = [], add = (t, k) => { for (const c of t) if (c !== '⟦' && c !== '⟧') out.push([c, k]); }; let at = 0;
  for (const m of s.matchAll(RE)) { add(s.slice(at, m.index), ''); add(m[2], m[1]); at = m.index + m[0].length; } add(s.slice(at), ''); return out; };
const runs = l => { const r = []; for (const [c, k] of l) { const z = r.at(-1); if (z && z[0] === k) z[1] += c; else r.push([k, c]); } return r; };
const write = l => runs(l).map(([k, t]) => k && t.trim() ? `⟦${k}|${t}⟧` : t).join('');
const html = l => runs(l).map(([k, t]) => k ? tag(k, esc(t)) : esc(t)).join('') + (l.at(-1)?.[0] === '\n' ? '<br data-end>' : '');

/** خانة input أو textarea تصير محررًا فيه زر «أغمق» والألوان. القيمة تبقى في الخانة نفسها فيقرؤها النموذج كالعادة */
export function mountRich(src) {
  const many = src.tagName === 'TEXTAREA', max = src.maxLength > 0 ? src.maxLength : 0, label = src.labels?.[0] || src.closest('.field')?.querySelector('label');
  const box = document.createElement('div'); box.className = `rt${many ? ' many' : ''}`;
  box.innerHTML = `<div class="rt-in" contenteditable="true" role="textbox" aria-multiline="${many}" dir="auto" data-ph="${esc(src.placeholder || '')}" aria-label="${esc(label?.textContent || '')}"></div>
    <div class="rt-bar" role="group" aria-label="تمييز جزء من النص"><button type="button" data-k="d"><span class="rt-d">أغمق</span></button>${COLORS.map(([c, n]) => `<button type="button" data-k="${c}" data-c title="${n}" aria-label="لون ${n}" style="background:#${c}"></button>`).join('')}<label>لون آخر <input type="color" value="#a23b5f"></label><button type="button" data-k="">بدون تمييز</button></div>`;
  const help = document.createElement('p'); help.className = 'rt-help'; help.textContent = 'حددي الكلمة أو الجملة، ثم اضغطي «أغمق» أو لونًا.';
  src.classList.add('rt-src'); src.after(box, help);
  const ed = box.firstElementChild, pick = box.querySelector('input'); src.rt = ed; let L = parse(src.value), sel = [0, 0], composing = false;
  label?.addEventListener('click', e => { e.preventDefault(); ed.focus(); });

  // قراءة ما كتبته من المحرر، مع موضع المؤشر. المتصفح قد يضيف div أو br
  function read() {
    const s = getSelection(), rg = s.rangeCount && ed.contains(s.anchorNode) && ed.contains(s.focusNode) ? s.getRangeAt(0) : null, out = [], pos = [null, null];
    const mark = (n, i) => { if (!rg) return; if (rg.startContainer === n && rg.startOffset === i) pos[0] = out.length; if (rg.endContainer === n && rg.endOffset === i) pos[1] = out.length; };
    const walk = (n, k) => {
      if (n.nodeType === 3) { let i = 0; mark(n, 0); for (const c of n.data) { if (c !== '⟦' && c !== '⟧') out.push([c === '\u00a0' ? ' ' : c, k]); i += c.length; mark(n, i); } return; }
      if (n.nodeName === 'BR') { if (!('end' in n.dataset) && n.nextSibling) out.push(['\n', k]); return; }
      if (n !== ed && /^(DIV|P)$/.test(n.nodeName) && out.length && n.previousSibling) out.push(['\n', k]);
      const kk = n.dataset?.k ?? k; n.childNodes.forEach((c, i) => { mark(n, i); walk(c, kk); }); mark(n, n.childNodes.length);
    };
    walk(ed, ''); L = out; if (pos[0] != null && pos[1] != null) sel = pos;
  }
  const point = i => { let left = i; const w = document.createTreeWalker(ed, 4); let n, last = null;
    while ((n = w.nextNode())) { const cs = [...n.data]; if (left <= cs.length) return [n, cs.slice(0, left).join('').length]; left -= cs.length; last = n; } return last ? [last, last.data.length] : [ed, 0]; };
  const out = () => { src.value = write(L); src.dispatchEvent(new Event('input', { bubbles: true })); };
  const draw = focus => { ed.innerHTML = html(L); if (focus) { ed.focus(); const a = point(sel[0]), b = point(sel[1]); getSelection().setBaseAndExtent(...a, ...b); } bar(); };
  const bar = () => { const part = sel[0] < sel[1] ? L.slice(...sel) : L.slice(Math.max(0, sel[0] - 1), sel[0]), k = part.length && part.every(x => x[1] === part[0][1]) ? part[0][1] : null;
    box.querySelectorAll('button[data-k]').forEach(b => b.dataset.k && b.setAttribute('aria-pressed', b.dataset.k === k)); };
  const insert = t => { const at = L[sel[0] - 1]?.[1] || '', add = [...(many ? t.replace(/\r\n?/g, '\n') : t.replace(/\s*[\r\n]+\s*/g, ' '))].filter(c => c !== '⟦' && c !== '⟧').map(c => [c, at]); L.splice(sel[0], sel[1] - sel[0], ...add); sel = [sel[0] + add.length, sel[0] + add.length]; draw(true); out(); };
  /** بدون تحديد: الكلمة التي عندها المؤشر */
  const range = () => { if (sel[0] < sel[1]) return sel; let [a] = sel, b = a; const w = i => L[i] && !/\s/.test(L[i][0]); while (w(a - 1)) a--; while (w(b)) b++; return [a, b]; };
  function paint(k, toggle = true) {
    const [a, b] = range(); if (a === b) return toast('حددي الكلمة أول، ثم اختاري', 'info');
    const same = toggle && L.slice(a, b).every(x => x[1] === k); for (let i = a; i < b; i++) L[i] = [L[i][0], same ? '' : k]; sel = [a, b]; draw(true); out();
  }
  const bar0 = box.querySelector('.rt-bar');
  bar0.addEventListener('pointerdown', e => { if (e.target.closest('button')) e.preventDefault(); }); bar0.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); // التحديد يبقى عند الضغط
  bar0.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { if (!composing) read(); paint(b.dataset.k); } });
  pick.addEventListener('change', () => paint(pick.value.slice(1).toLowerCase(), false));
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
  src.addEventListener('input', fit); src.addEventListener('invalid', () => toast(src.validationMessage, 'warn'));
  draw(false);
}
