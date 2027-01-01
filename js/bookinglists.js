// رفع القوائم المكتملة في الحجز المسبق (تحديث 103): لصق، ثم مراجعة الأسماء، ثم تنضاف كل طالبة في فترتها
import { rpc } from './db.js';
import { esc, arCompare, modal, toast, toastError } from './ui.js';
import { matchEntries, plainName } from './normalize.js';
import { nameToSave } from './cleanname.js';
import { readLists, periodFor, whenText } from './booking.js';
import { countText } from './bycourse.js';

const CSS = `<style>.bl-b{border:1px solid var(--rose-200);border-radius:14px;padding:.8rem .9rem;margin-bottom:.8rem}.bl-b>label{font-weight:700}.bl-b>select{width:100%;margin-bottom:.6rem}.bl-r{display:flex;gap:.6rem;align-items:center;justify-content:space-between;flex-wrap:wrap;border-top:1px solid var(--grey-pink-light);padding:.45rem 0}.bl-r select{width:auto;max-width:100%;min-width:min(240px,100%)}.bl-ok{color:var(--muted)}</style>`;
const names = n => countText(n, 'اسم واحد', 'اسمان', 'أسماء', 'اسمًا');

/** periods: فترات المعلمة، all: كل فترات الدورة بطالباتها (لمعرفة من لها مكان) */
export function openUpload({ course, periods, all, onSaved }) {
  const label = p => [whenText(p), p.time ? p.name : ''].filter(Boolean).join(' · '), at = new Map(all.flatMap(p => p.students.map(s => [s.id, p])));
  const m = modal({ title: `رفع قائمة ${periods[0].teacher}`, wide: true, body: `${CSS}<div data-body></div>`, foot: '<button class="btn" data-go></button><button class="btn ghost" data-close>إلغاء</button>' });
  const body = m.el.querySelector('[data-body]'), go = m.el.querySelector('[data-go]'); let text = '', blocks = null, db, all1 = [];
  const paste = () => { blocks = null; go.textContent = 'مراجعة الأسماء'; go.disabled = false;
    body.innerHTML = `<div class="field"><label for="bl-t">الصقي القائمة بعد ما اكتملت، فترة واحدة أو كل الفترات معًا</label><textarea id="bl-t" rows="14">${esc(text)}</textarea><small class="muted">تنضاف المستمرات فقط، والموجودة من قبل ما تتكرر. وما ينحفظ شيء قبل مراجعتك.</small></div>`; };
  const ready = r => r.pick !== undefined, opts = r => r.pick === 'skip' ? null : r.pick;
  const review = () => {
    const bad = blocks.some(b => !b.to) || blocks.some(b => b.rows.some(r => !ready(r))), adds = blocks.flatMap(b => b.rows.filter(r => r.pick !== 'skip' && ready(r) && at.get(opts(r))?.id !== b.to && (!at.get(opts(r)) || r.move))).length;
    go.textContent = adds || bad ? `إضافة (${adds})` : 'لا توجد أسماء جديدة'; go.disabled = bad || !adds;
    body.innerHTML = `<button type="button" class="btn sm ghost" data-back style="margin-bottom:.7rem">رجوع للقائمة</button>${blocks.map((b, i) => `<div class="bl-b" data-b="${i}"><label for="bl-p${i}">الفترة (${names(b.rows.length)})</label><select id="bl-p${i}" data-p><option value="">اختاري الفترة</option>${periods.map(p => `<option value="${p.id}" ${p.id === b.to ? 'selected' : ''}>${esc(label(p))}</option>`).join('')}</select>
      ${b.rows.map((r, j) => { const cur = at.get(opts(r)), here = cur && cur.id === b.to, other = cur && !here;
        const list = r.kind === 'match' ? '' : `<select data-r="${j}" aria-label="${esc(r.name)}">${r.kind === 'review' ? '<option value="">من هي؟</option>' : ''}<option value="skip" ${r.pick === 'skip' ? 'selected' : ''}>ليست من المستمرات، ما تنضاف</option>${[r.candidates.map(c => c.student), all1.filter(s => !r.candidates.some(c => c.student.id === s.id))].map((l, k) => l.length ? `<optgroup label="${k ? 'كل المستمرات' : 'أسماء قريبة'}">${l.map(s => `<option value="${s.id}" ${r.pick === s.id ? 'selected' : ''}>${esc(plainName(s.full_name))} (${s.student_no})</option>`).join('')}</optgroup>` : '').join('')}</select>`;
        return `<div class="bl-r ${here ? 'bl-ok' : ''}"><span class="nm">${esc(r.name)}</span>${list}${here ? '<span class="badge grey">موجودة في الفترة</span>' : other ? `<select data-m="${j}"><option value="">تبقى عند ${esc(cur.teacher)} · ${esc(whenText(cur))}</option><option value="1" ${r.move ? 'selected' : ''}>انقليها إلى هذه الفترة</option></select>` : r.kind === 'match' ? '<span class="badge ok">مستمرة</span>' : ''}</div>`; }).join('')}</div>`).join('')}`;
  };
  paste();
  m.el.addEventListener('change', e => { const t = e.target, b = blocks?.[t.closest('[data-b]')?.dataset.b]; if (!b) return;
    if (t.matches('[data-p]')) b.to = t.value; else if (t.dataset.r) { b.rows[t.dataset.r].pick = t.value || undefined; b.rows[t.dataset.r].move = false; } else if (t.dataset.m) b.rows[t.dataset.m].move = !!t.value; review(); });
  m.el.addEventListener('click', async e => {
    if (e.target.closest('[data-back]')) return paste();
    if (!e.target.closest('[data-go]')) return;
    go.disabled = true;
    try {
      if (!blocks) {
        text = body.querySelector('#bl-t').value; const l = readLists(text);
        if (!l.length) { go.disabled = false; return toast('ما لقيت أسماء في النص', 'warn'); }
        db ||= await rpc('my_booking_names', { p_course: course }); all1 = [...db.students].sort((a, b) => arCompare(a.full_name, b.full_name));
        // الاسم المكرر في القائمة نفسها يُقرأ مرة واحدة. والمتطابق تمامًا لا يحتاج مراجعة
        const flat = l.flatMap((b, i) => b.names.map(n => ({ name: nameToSave(n), b: i }))), res = matchEntries(flat, db.students, db.aliases);
        blocks = l.map((b, i) => ({ to: periodFor(b, periods), rows: res.filter((r, j) => flat[j].b === i && r.kind !== 'dup').map(r => ({ name: r.name, kind: r.kind, candidates: r.candidates, pick: r.kind === 'match' ? r.student.id : r.kind === 'new' ? 'skip' : undefined, move: false })) })).filter(b => b.rows.length);
        return review();
      }
      const rows = blocks.flatMap(b => b.rows.filter(r => r.pick !== 'skip').map(r => ({ r, cur: at.get(opts(r)), to: b.to })).filter(x => x.cur?.id !== x.to && (!x.cur || x.r.move)).map(x => ({ s: opts(x.r), name: x.r.name, to: x.to, move: x.r.move })));
      if (!rows.length) { go.disabled = false; return toast('لا توجد أسماء تُضاف', 'warn'); }
      const d = await rpc('booking_import', { p_course: course, p_rows: rows }); m.close();
      toast(`أُضيفت ${countText(d.n, 'طالبة واحدة', 'طالبتان', 'طالبات', 'طالبة')}`); await onSaved();
      if (d.bad.length) modal({ title: 'أسماء ما انضافت', body: `<ul>${d.bad.map(x => `<li><b>${esc(x.name)}</b>: ${esc(x.why)}</li>`).join('')}</ul>`, foot: '<button class="btn" data-close>تم</button>' });
    } catch (x) { toastError(x); go.disabled = false; }
  });
}
