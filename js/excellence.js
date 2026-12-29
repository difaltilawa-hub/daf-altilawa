// المتميزة في الدورة كاملة (تحديث 089): من ممتاز في كل لقاء، وكل بطاقة منجزة في وقتها بلا تعويض، بلا أي غياب، ومعها كل التحديات.
// الحساب في قاعدة البيانات (089_excellence.sql) وهو نفس excellentAll في marklogic.js. «طالبة متميزة» تظهر وحدها بعد انتهاء الدورة، والرسالة تُرسل من صفحة الدورة.
import { sb, run, rpc, isAdmin } from './db.js';
import { esc, arCompare, confirmDialog, fmtDateTime, modal, toast, toastError } from './ui.js';
import { plainName } from './normalize.js';
import { countText } from './bycourse.js';
import { themeAttr } from './theme.js';

// التنسيق هنا لا في style.css حتى لا يعتمد التحديث على رقم نسخة الملف في index.html
if (!document.getElementById('exc-css')) document.head.insertAdjacentHTML('beforeend', `<style id="exc-css">
.exc-card{position:relative;border:1.5px solid var(--rose-200);border-radius:20px;background:linear-gradient(160deg,var(--rose-50),#fff);padding:1.3rem 1.2rem;margin-bottom:1rem;text-align:center}
.exc-em{font-size:2.6rem;line-height:1.2}.exc-card h2{margin:.3rem 0 .5rem;color:var(--rose-800)}.exc-body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.9;max-width:560px;margin:0 auto}
.exc-line{display:flex;gap:.8rem;align-items:center;border:1.5px solid var(--rose-200);border-radius:16px;background:var(--rose-50);padding:.75rem 1rem;margin-bottom:1rem}
.exc-line .exc-em{font-size:2rem;flex:none}.exc-line .exc-body{margin:.25rem 0 0;font-size:.92rem;line-height:1.75}.exc-line b{color:var(--rose-800);font-size:1.05rem}
.exc-cover{align-self:center;margin:0 .6rem .6rem;font-size:.8rem;font-weight:700;color:var(--rose-800);background:var(--rose-50);border:1px solid var(--rose-200);border-radius:999px;padding:.15rem .7rem}.pc-item[open] .exc-cover{margin-bottom:0}
.exc-chips{display:flex;flex-wrap:wrap;gap:.45rem;margin:.6rem 0}.exc-chip{display:inline-flex;align-items:center;gap:.35rem;border:1px solid var(--rose-200);border-radius:999px;background:var(--rose-50);padding:.2rem .7rem;font-size:.9rem}
.exc-chip button{border:0;background:none;color:var(--rose-800);cursor:pointer;font:inherit;padding:.1rem .25rem;line-height:1}.exc-add{display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.8rem}.exc-add select{flex:1;min-width:180px;max-width:360px}
</style>`);

const missing = e => ['PGRST202', '42883', 'PGRST205', '42P01'].includes(e?.raw?.code || e?.code);
export const DEFAULT_BODY = 'مبارك تميزك يا {الاسم} {الرمز}\nكنتِ من المتميزات في {الدورة}: حضور كامل، وتلاوة ممتازة، وبطاقات منجزة في وقتها.\nنفخر بك، ونتمنى لك دوام التميز 🌷';
const fillBody = (body, name, course, emoji) => String(body ?? '').replace(/\{(الاسم|الدورة|الرمز)\}/g, (m, k) => ({ 'الاسم': plainName(name), 'الدورة': course, 'الرمز': emoji })[k]);
const times = n => countText(n, 'دورة واحدة', 'دورتين', 'دورات', 'دورة');

/** دورات التميز لطاقم العمل: كل الطالبات، أو طالبة واحدة. قبل تنفيذ ملف 089 قائمة فارغة */
export const loadStaffExcellence = (student = null) => rpc('student_excellence_staff', { p_student: student }).catch(e => { if (!missing(e)) console.warn('excellence', e); return []; });
const starOf = (P, cid) => (P.stars || []).find(x => x.course_id === cid);

// ------------------------------------------------ ملف الطالبة
/** بطاقة التهنئة أعلى صفحتها، حتى تضغط «شكرًا»، وتبقى الرسالة داخل الدورة */
export const excellenceCards = P => (P.stars || []).filter(x => x.body && !x.seen).map(x => {
  const e = P.enr.find(y => y.course_id === x.course_id); if (!e) return '';
  return `<div class="exc-card" data-exc-card="${x.course_id}"${themeAttr(x.course_id)}><div class="exc-em" aria-hidden="true">${esc(x.emoji)}</div><h2>طالبة متميزة في ${esc(e.course_name)}</h2>
    <div class="exc-body">${esc(fillBody(x.body, P.st.full_name, e.course_name, x.emoji))}</div><button type="button" class="btn sm" style="margin-top:1rem" data-exc-seen>شكرًا 🌸</button></div>`; }).join('');
export function bindExcellenceCards(root, token) {
  root.querySelectorAll('[data-exc-seen]').forEach(b => b.addEventListener('click', async () => {
    const c = b.closest('[data-exc-card]'); b.disabled = true;
    const r = await sb.rpc('student_excellence_seen', { p_token: token, p_course: c.dataset.excCard });
    if (r.error) { b.disabled = false; return toast(r.error.message, 'error'); }
    c.remove(); toast('تلقينها دائمًا داخل الدورة نفسها');
  }));
}
export const coverStar = (P, e) => { const x = starOf(P, e.course_id); return x ? `<span class="exc-cover" data-exc-cover>${esc(x.emoji)} متميزة</span>` : ''; };
export const courseStarHtml = (P, e, staff) => { const x = starOf(P, e.course_id); if (!x) return '';
  return `<div class="exc-line" data-exc-line><span class="exc-em" aria-hidden="true">${esc(x.emoji)}</span><div style="min-width:0"><b>${staff ? 'طالبة متميزة في هذه الدورة' : 'مبارك تميزك! أنتِ طالبة متميزة في هذه الدورة'}</b>
    ${x.body ? `<div class="exc-body">${esc(fillBody(x.body, P.st.full_name, e.course_name, x.emoji))}</div>` : ''}</div></div>`; };
export const starSummary = (P, staff) => { const l = P.enr.map(e => ({ e, x: starOf(P, e.course_id) })).filter(y => y.x); if (!l.length) return '';
  return `<div data-exc-sum style="margin-bottom:.8rem"><b>🌟 ${staff ? 'تميزت' : 'تميزتِ'} في ${times(l.length)}:</b> ${l.map(({ e, x }) => `<span class="badge info">${esc(x.emoji)} ${esc(e.course_name)}</span>`).join(' ')}</div>`; };
/** خلية صفحة «الطالبات» */
export const starList = (l, cName) => `<span data-star="${l.length}"><b>🌟 ${times(l.length)}</b><br><small class="muted">${l.map(x => `${esc(cName(x.course_id))} ${esc(x.emoji)}`).join('، ')}</small></span>`;

// ------------------------------------------------ صفحة الدورة: المتميزات ورسالتهن (للإدارة)
const kept = new WeakMap(); // المفتوح وما كُتب ولم يُحفظ يبقى عند إعادة الرسم
export async function mountExcellence(box, course, onChange = () => {}) {
  if (!box || !isAdmin()) return;
  const S = kept.get(box) || { open: false, text: null }; kept.set(box, S);
  let d; try { d = await rpc('course_excellence', { p_course: course.id }); }
  catch (e) { box.innerHTML = missing(e) ? '' : `<div class="alert err">${esc(e.message)}</div>`; return; }
  const by = (a, b) => arCompare(a.name, b.name), all = d.students.sort(by), auto = s => s.bad === 0 && s.gaps === 0, is = s => s.manual ?? auto(s);
  const list = all.filter(is), removed = all.filter(s => s.manual === false && auto(s));
  // لا مخالفة عندها، وينقصها تسجيل فقط: لا تُحسب حتى تكتمل أو تضيفها الإدارة
  const near = d.ended || list.length ? all.filter(s => !is(s) && s.manual == null && s.bad === 0 && s.gaps > 0) : [];
  const rest = all.filter(s => !is(s)), sent = d.message?.sent_at, saved = d.message?.body ?? DEFAULT_BODY, text = S.text ?? saved, seen = list.filter(s => s.seen).length;
  const chip = (s, act, label, t = '') => `<span class="exc-chip" data-s="${s.id}">${esc(plainName(s.name))}${t}<button type="button" data-act="${act}" aria-label="${label} ${esc(plainName(s.name))}" title="${label}">${label === 'إزالة' ? '✕' : act === 'on' ? '＋' : '↩'}</button></span>`;
  box.innerHTML = `<details class="card" data-exc ${S.open ? 'open' : ''}><summary style="cursor:pointer"><b>${esc(d.emoji)} متميزات الدورة (${list.length})</b> <small class="muted">${sent ? `أُرسلت الرسالة ${fmtDateTime(sent)} · قرأتها ${seen} من ${list.length}` : 'ورسالة المتميزات'}</small></summary>
    <div style="margin-top:.9rem">
    <div class="alert">${d.ended ? `${sent ? '' : 'الدورة منتهية، فعبارة «طالبة متميزة» ظاهرة في صفحة كل وحدة منهن بدون إرسال. الرسالة ما توصل إلا إذا أرسلتيها.'}` || '«طالبة متميزة» والرسالة ظاهرتان في صفحة كل وحدة منهن.' : sent ? '«طالبة متميزة» والرسالة ظاهرتان في صفحة كل وحدة منهن.' : 'الدورة ما انتهت بعد. عبارة «طالبة متميزة» تظهر لهن لحالها بعد انتهائها، أو أول ما ترسلين الرسالة.'}</div>
    ${list.length ? `<div class="exc-chips" data-list>${list.map(s => chip(s, s.manual === true && !auto(s) ? 'clear' : 'off', 'إزالة', s.manual === true && !auto(s) ? ' <small class="muted">أضفتيها</small>' : '')).join('')}</div>` : '<div class="muted" style="margin:.6rem 0">ما فيه متميزات إلى الآن. تظهر الأسماء لما تكتمل كل خانات الدورة في متابعة المشرفات.</div>'}
    ${rest.length ? `<div class="exc-add"><select data-pick aria-label="إضافة متميزة"><option value="">إضافة متميزة بيدك…</option>${rest.map(s => `<option value="${s.id}">${esc(plainName(s.name))}</option>`).join('')}</select><button type="button" class="btn sm secondary" data-add>إضافة</button></div>` : ''}
    ${near.length ? `<details data-near style="margin-bottom:.8rem"><summary style="cursor:pointer"><b>ناقصهن تسجيل فقط (${near.length})</b> <small class="muted">كل المسجّل لهن ممتاز، وفيه خانات فاضية</small></summary><div class="exc-chips">${near.map(s => chip(s, 'on', 'إضافة', ` <small class="muted">${countText(s.gaps, 'خانة فاضية', 'خانتان فاضيتان', 'خانات فاضية', 'خانة فاضية')}</small>`)).join('')}</div></details>` : ''}
    ${removed.length ? `<div class="muted">شلتيهن بيدك:</div><div class="exc-chips" data-removed>${removed.map(s => chip(s, 'clear', 'إرجاع')).join('')}</div>` : ''}
    <div class="field"><label for="exc-text">💌 رسالة المتميزات في هذه الدورة</label><textarea id="exc-text" maxlength="2000" rows="6">${esc(text)}</textarea>
      <small class="muted">{الاسم} اسم الطالبة، {الدورة} اسم الدورة، {الرمز} رمز التميز ${esc(d.emoji)}</small></div>
    <div class="actions" style="margin-top:.7rem">${sent ? '<button type="button" class="btn" data-save>حفظ التعديل</button>' : `<button type="button" class="btn" data-send ${list.length ? '' : 'disabled'}>إرسال للمتميزات (${list.length})</button><button type="button" class="btn secondary" data-save>حفظ بدون إرسال</button>`}
      <button type="button" class="btn ghost" data-preview>👁️ معاينة</button>${sent ? '<button type="button" class="btn ghost" data-stop>إيقاف الرسالة</button>' : ''}</div></div></details>`;
  const root = box.firstElementChild, ta = root.querySelector('#exc-text'), again = () => { onChange(); return mountExcellence(box, course, onChange); };
  root.addEventListener('toggle', e => { if (e.target === root) S.open = root.open; });
  ta.addEventListener('input', () => { S.text = ta.value; });
  const manual = (id, v) => v == null ? run(sb.from('excellence_manual').delete().eq('course_id', course.id).eq('student_id', id)) : run(sb.from('excellence_manual').upsert({ course_id: course.id, student_id: id, excellent: v, updated_at: new Date().toISOString() }, { onConflict: 'course_id,student_id' }));
  const save = async (sent_at, msg) => { const body = ta.value.trim(); if (!body) return toast('اكتبي الرسالة أولًا', 'warn');
    await run(sb.from('excellence_messages').upsert({ course_id: course.id, body, sent_at, updated_at: new Date().toISOString() }, { onConflict: 'course_id' })); S.text = null; toast(msg); await again(); };
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.matches('[data-preview]')) { const s = list[0]; return void modal({ title: '👁️ كما تراها الطالبة', foot: null, body: `<div class="exc-card" style="margin:0"><div class="exc-em">${esc(d.emoji)}</div><h2>طالبة متميزة في ${esc(course.name)}</h2><div class="exc-body">${esc(fillBody(ta.value, s?.name || 'اسم الطالبة', course.name, d.emoji))}</div></div>` }); }
      if (b.matches('[data-send]') && !await confirmDialog(`${d.ended ? '' : 'الدورة ما انتهت بعد. '}تُرسل الرسالة إلى ${countText(list.length, 'طالبة واحدة', 'طالبتين', 'طالبات', 'طالبة')}: ${list.map(s => plainName(s.name)).join('، ')}`, { title: 'إرسال رسالة المتميزات', confirmText: 'إرسال' })) return;
      if (b.matches('[data-stop]') && !await confirmDialog('تختفي الرسالة من صفحات المتميزات، ويبقى نصها محفوظًا هنا.', { title: 'إيقاف الرسالة', confirmText: 'إيقاف' })) return;
      b.disabled = true;
      if (b.matches('[data-send]')) await save(new Date().toISOString(), 'أُرسلت الرسالة للمتميزات');
      else if (b.matches('[data-save]')) await save(sent || null, 'تم الحفظ');
      else if (b.matches('[data-stop]')) { await run(sb.from('excellence_messages').update({ sent_at: null, updated_at: new Date().toISOString() }).eq('course_id', course.id)); toast('توقفت الرسالة'); await again(); }
      else if (b.matches('[data-add]')) { const v = root.querySelector('[data-pick]').value; if (v) { await manual(v, true); await again(); } }
      else if (b.dataset.act) { await manual(b.closest('[data-s]').dataset.s, { on: true, off: false, clear: null }[b.dataset.act]); await again(); }
      b.disabled = false;
    } catch (err) { toastError(err); b.disabled = false; }
  });
}
