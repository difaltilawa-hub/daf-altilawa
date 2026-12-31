// التعويضات (تحديث 098): ما رفعته الطالبات من بطاقات، يقبله أول من يراجعه. المعلمة والمشرفة ترى طالباتها، والإدارة ترى الكل.
// القبول و«تم التعويض» يسجلان علامة التعويض نفسها التي في متابعة المشرفة (sup_marks.compensated_at).
import { rpc, isAdmin } from '../db.js';
import { esc, toast, toastError, emptyState, options, arCompare, debounce, modal } from '../ui.js';
import { normalizeName, plainName } from '../normalize.js';
import { resetMissing } from '../missing.js';
import { refreshBell } from '../alerts.js';
import { sentHtml, makkahTime, meetText, wordsHtml, picsHtml, viewPic, askRedo, noSql, NEED_SQL } from '../uploads.js';

const CSS = `<style>
#mu-cs:empty{display:none}
.mu-c .top{display:flex;justify-content:space-between;align-items:flex-start;gap:.6rem;flex-wrap:wrap}.mu-c h2{margin:0;font-size:1.15rem}.mu-in{display:flex;gap:1.2rem;flex-wrap:wrap;margin:.8rem 0;align-items:flex-start}.mu-in>div{min-width:0}.mu-in .up-copy{flex:1 1 240px;margin:0}
.mu-row{display:flex;justify-content:space-between;align-items:center;gap:.7rem;flex-wrap:wrap;border:1px solid var(--grey-pink-light);border-radius:12px;padding:.6rem .85rem;margin-bottom:.5rem;background:#fff}.mu-row small,.mu-c small{display:block;color:var(--muted)}.mu-why{white-space:pre-line;overflow-wrap:anywhere;margin:.3rem 0 0}
.mu-act{display:flex;gap:.6rem;flex-wrap:wrap}.mu-act .btn{min-height:42px}.mu-note{white-space:pre-line;overflow-wrap:anywhere;margin:.2rem 0 0}</style>`;

export async function render(el) {
  let list;
  const load = async () => { list = (await rpc('my_makeups')).map(x => ({ ...x, name: plainName(x.name), key: `${x.sid}|${x.cid}|${x.w}|${x.d}` })); };
  try { await load(); } catch (e) { if (!noSql(e)) throw e; el.innerHTML = `<div class="alert warn" id="mu-sql">${isAdmin() ? NEED_SQL : 'هذه الصفحة لم تُجهّز بعد.'}</div>`; return; }
  const st = { q: '', c: '' }, pics = new Map(), busy = new Set(); let okOpen = false;
  el.innerHTML = `${CSS}<div class="page-head"><div><h1>🔁 التعويضات</h1><div class="sub">${isAdmin() ? 'كل الطالبات اللاتي عليهن بطاقات' : 'طالباتك اللاتي عليهن بطاقات. قبول واحدة منكن يكفي'}</div></div></div>
    <div class="stats" id="mu-stats"></div><div class="filters no-print"><div id="mu-cs"></div><div class="grow"><label for="mu-q">بحث</label><input type="search" id="mu-q" placeholder="اسم الطالبة"></div></div><div id="mu-body"></div>`;
  const $ = s => el.querySelector(s), who = x => [x.level, x.teacher && `المعلمة ${x.teacher}`, x.group].filter(Boolean).map(esc).join(' · ');
  const link = x => `<a href="#/student/${x.sid}">${esc(x.name)}</a>`, many = () => new Set(list.map(x => x.cid)).size > 1, at = x => meetText(x.w, x.d) + (many() ? ` · ${esc(x.course)}` : '');
  const manual = x => `<button type="button" class="btn sm secondary" data-manual="${x.key}" ${busy.has(x.key) ? 'disabled' : ''}>🔁 تم التعويض</button>`;

  function draw() {
    const cs = [...new Map(list.map(x => [x.cid, { id: x.cid, name: x.course, no: x.course_no }])).values()].sort((a, b) => b.no - a.no);
    if (!cs.some(c => c.id === st.c)) st.c = '';
    $('#mu-cs').innerHTML = cs.length > 1 ? `<label for="mu-c">الدورة</label><select id="mu-c">${options(cs, st.c, { empty: 'كل الدورات' })}</select>` : '';
    const q = normalizeName(st.q), l = list.filter(x => (!st.c || x.cid === st.c) && (!q || normalizeName(x.name).includes(q))), of = s => l.filter(x => x.state === s);
    const byName = (a, b) => arCompare(a.name, b.name) || a.w - b.w || a.d - b.d, wait = of('waiting'), redo = of('redo').sort(byName), due = of('due').sort(byName), ok = of('accepted').sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    const stat = (t, n, c, h) => `<div class="stat ${c}"><div class="label">${t}</div><div class="value">${n}</div><div class="hint">${h}</div></div>`;
    $('#mu-stats').innerHTML = stat('بانتظار المراجعة', wait.length, 'warn', 'رفعتها الطالبة') + stat('تحتاج إعادة', redo.length, '', 'بانتظار الطالبة') + stat('ما رفعت تعويضها', due.length, 'err', 'بطاقات لم تُعوَّض');
    $('#mu-body').innerHTML = (wait.map(x => { const n = x.need, f = pics.get(x.id), of_ = p => (f || []).filter(y => y.part === p);
      return `<div class="card mu-c" data-key="${x.key}"><div class="top"><div><h2>${link(x)}</h2><small>${who(x)}</small></div><span class="badge warn">${at(x)}</span></div>
        <div class="mu-in" data-pics="${x.id}">${!f ? '<div class="loader"></div>' : `<div><b>البطاقة</b><div class="up-pics">${picsHtml(of_('card'), { name: 'صورة البطاقة' }) || '<span class="muted">لا توجد صورة</span>'}</div></div>${of_('copy').length ? `<div><b>النسخ</b><div class="up-pics">${picsHtml(of_('copy'), { name: 'صورة النسخ' })}</div></div>` : ''}`}
          ${n ? `<div class="up-copy"><b>✍️ المطلوب نسخه</b><small>${meetText(n.w, n.d)}</small>${wordsHtml(n) || `<p class="muted" style="margin:.3rem 0">${n.note ? 'الكلمات غير واضحة في الملاحظة' : 'ما كتبت المعلمة الكلمات'}</p>`}${n.note ? `<small style="white-space:pre-line">ملاحظة المعلمة: ${esc(n.note)}</small>` : ''}${n.with_w ? `<small>صورة النسخ مرفقة مع تعويض ${meetText(n.with_w, n.with_d)}</small>` : ''}<button type="button" class="btn sm ghost" data-words="${x.key}">✏️ ${n.text ? 'تعديل' : 'كتابة'} النسخ</button></div>` : ''}</div>
        ${x.note ? `<p class="mu-note"><b>ملاحظة الطالبة:</b> ${esc(x.note)}</p>` : ''}<div style="margin:.3rem 0 .7rem">${sentHtml(x)}</div>
        <div class="mu-act"><button type="button" class="btn" data-ok="${x.key}" ${busy.has(x.key) || !f ? 'disabled' : ''}>✅ قبول</button><button type="button" class="btn secondary" data-redo="${x.key}" ${busy.has(x.key) || !f ? 'disabled' : ''}>📷 تحتاج إعادة</button></div></div>`; }).join('')
      || (list.length ? '<div class="card" id="mu-none">ما في صور تنتظر المراجعة الآن</div>' : `<div class="card">${emptyState('ما في طالبات عليهن تعويض', 'checkCircle')}</div>`))
      + (redo.length ? `<div class="card"><h2>تنتظر إعادة الطالبة</h2>${redo.map(x => `<div class="mu-row" data-key="${x.key}"><div><b>${link(x)}</b><small>${at(x)}</small><small>${sentHtml(x)}</small><p class="mu-why">${esc(x.staff_note || '')}</p><small>${esc(x.by || '')}</small></div>${manual(x)}</div>`).join('')}</div>` : '')
      + (due.length ? `<div class="card"><h2>ما رفعت تعويضها</h2><p class="muted">إذا أرسلته لك في الواتساب اضغطي «تم التعويض».</p>${due.map(x => `<div class="mu-row" data-key="${x.key}"><div><b>${link(x)}</b><small>${at(x)}${x.inc ? ' (ناقصة)' : ''}</small><small>${who(x)}</small></div>${manual(x)}</div>`).join('')}</div>` : '')
      + (ok.length ? `<details class="card" id="mu-ok" ${okOpen ? 'open' : ''}><summary><b>✅ عوّضت خلال أسبوعين</b> <span class="badge ok">${ok.length}</span></summary><div style="margin-top:.7rem">${ok.map(x => `<div class="mu-row"><div><b>${link(x)}</b><small>${at(x)}</small>${x.sent_at ? `<small>${sentHtml(x)}</small>` : ''}</div><small>${x.by ? `${esc(x.by)} · ` : ''}${x.at ? `قُبلت ${makkahTime(x.at)}` : ''}</small></div>`).join('')}</div></details>` : '');
    $('#mu-ok')?.addEventListener('toggle', e => { okOpen = e.target.open; });
    watch();
  }
  // الصور تُحمَّل لما توصل لها الشاشة
  const seen = new IntersectionObserver(es => es.forEach(async e => { if (!e.isIntersecting) return; seen.unobserve(e.target); const id = e.target.dataset.pics; if (pics.has(id)) return;
    try { pics.set(id, await rpc('my_upload_files', { p_upload: id })); if (el.contains($('#mu-body'))) draw(); } catch (err) { toastError(err); } }), { rootMargin: '300px' });
  const watch = () => { seen.disconnect(); el.querySelectorAll('[data-pics]').forEach(b => { if (!pics.has(b.dataset.pics)) seen.observe(b); }); };
  draw();

  const again = async () => { pics.clear(); await load(); if ($('#mu-body')) draw(); }, find = k => list.find(x => x.key === k);
  async function act(x, f, msg) {
    if (busy.has(x.key)) return; busy.add(x.key); draw();
    try { await f(); if (msg) toast(msg); resetMissing(); refreshBell(true).catch(() => {}); } finally { busy.delete(x.key); await again().catch(toastError); }
  }
  el.addEventListener('change', e => { if (e.target.id === 'mu-c') { st.c = e.target.value; draw(); } });
  $('#mu-q').addEventListener('input', debounce(e => { st.q = e.target.value; draw(); }));
  $('#mu-body').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.pic) { const p = [...pics.values()].flat().find(y => y.id === d.pic); return p && viewPic(p.data); }
    const x = find(d.ok || d.redo || d.manual || d.words); if (!x) return;
    if (d.ok) return act(x, () => rpc('review_upload', { p_upload: x.id, p_sent_at: x.sent_at, p_accept: true, p_note: null, p_lahn: null }), `${x.name}: انقبل تعويضها`).catch(toastError);
    if (d.manual) return act(x, () => rpc('make_up_card', { p_student: x.sid, p_course: x.cid, p_week: x.w, p_day: x.d }), `${x.name}: تم التعويض`).catch(toastError);
    if (d.redo) return askRedo({ name: x.name, kind: 'card', onSend: note => act(x, () => rpc('review_upload', { p_upload: x.id, p_sent_at: x.sent_at, p_accept: false, p_note: note, p_lahn: null })) });
    if (d.words) editWords({ ...x.need, m: x.need.d }, x.name, again);
  });
}

/** كتابة سطر 📝 نيابة عن المعلمة. n = { eval, m, note, text, words } */
export function editWords(n, name, onSaved) {
  const m = modal({ title: `📝 نسخ ${name}`, body: `${n.note ? `<div class="alert" style="white-space:pre-line">${esc(n.note)}</div>` : ''}<label for="ew-t">المطلوب نسخه (تراه الطالبة)</label><textarea id="ew-t" rows="4" maxlength="1000" placeholder="كل كلمة في سطر">${esc(n.text || (n.words || []).join('\n'))}</textarea><div class="help">يظهر أيضًا في صفحة المعلمة بجانب 📝.</div>`, foot: '<button class="btn" id="ew-ok">حفظ</button><button class="btn ghost" data-close>إلغاء</button>' });
  m.el.querySelector('#ew-ok').onclick = async e => { e.target.disabled = true; try { await rpc('save_copy_words', { p_eval: n.eval, p_meeting: n.m, p_words: m.el.querySelector('#ew-t').value }); m.close(); toast('تم الحفظ'); await onSaved(); } catch (err) { toastError(err); e.target.disabled = false; } };
}
