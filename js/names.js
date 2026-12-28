// أسماء الطالبات (تحديث 085): تنظيفها من الإيموجي والنقاط، واعتماد اسم واحد لمن سُجّلت باسمين. للإدارة فقط
import { sb, run, rpc, fetchAll, getCourses } from './db.js';
import { esc, modal, toast, toastError, confirmDialog, arCompare } from './ui.js';
import { matchKey, levenshtein } from './normalize.js';
import { bareName, samePhone } from './contactsparse.js';
import { cleanStudentName, nameToSave } from './cleanname.js';

const need085 = e => /PGRST202|42883/.test(e.raw?.code || e.code || '') ? new Error('نفّذي ملف التحديث 085_one_name.sql في Supabase أولًا') : e;
const women = n => n === 1 ? 'طالبة واحدة' : n === 2 ? 'طالبتين' : n <= 10 ? `${n} طالبات` : `${n} طالبة`;
const loadNames = () => Promise.all([
  fetchAll(() => sb.from('students').select('id, student_no, full_name, phone, general_status, enrollments(course_id, participation_status)').order('student_no')),
  fetchAll(() => sb.from('sup_students').select('id, group_id, student_id, full_name, norm_name').order('id')),
]);

// ------------------------------------------------------------ تنظيف الأسماء
export async function openNameClean({ onSaved } = {}) {
  const [students, sup] = await loadNames();
  const rows = students.map(s => ({ s, name: nameToSave(s.full_name) })).map(r => ({ ...r, dirty: r.name !== r.s.full_name, odd: cleanStudentName(r.s.full_name).length < 2 || /[\p{Nd}()]/u.test(r.name) }))
    .filter(r => r.dirty || r.odd).sort((a, b) => arCompare(a.name, b.name));
  rows.forEach((r, i) => { r.i = i; r.on = r.dirty; });
  const line = r => `<tr data-i="${r.i}"><td><input type="checkbox" data-on ${r.on ? 'checked' : ''} aria-label="تنظيف ${esc(r.s.full_name)}"></td><td>${esc(r.s.full_name)}<br><small class="muted">${r.s.student_no}</small></td><td><input class="inline-input" data-name maxlength="150" value="${esc(r.name)}" aria-label="الاسم بعد التنظيف" style="width:100%;min-width:150px"></td></tr>`;
  const table = l => `<div class="table-wrap"><table><thead><tr><th></th><th>الاسم الآن</th><th>يصير</th></tr></thead><tbody>${l.map(line).join('')}</tbody></table></div>`;
  const main = rows.filter(r => r.dirty), odd = rows.filter(r => !r.dirty);
  const supDirty = sup.some(x => nameToSave(x.full_name) !== x.full_name);
  if (!rows.length && !supDirty) return toast('كل الأسماء صافية 🌸');
  const m = modal({ title: '🧹 تنظيف الأسماء', wide: true, body: `<div id="nc">
    ${main.length ? `<div class="alert">تُشال الإيموجيات والنقاط من ${women(main.length)}. راجعي القائمة، وعدّلي أي اسم أو شيلي علامة ✓ عن اسم لا تريدين تغييره.</div>${table(main)}` : supDirty && !odd.length ? '<div class="alert">أسماء الطالبات صافية، وبقيت إيموجيات أو نقاط في أسماء مجموعات المشرفات. اضغطي «اعتماد» لتنظيفها.</div>' : ''}
    ${odd.length ? `<h4 style="margin:1.2rem 0 .35rem">أسماء فيها أرقام أو أقواس (${odd.length})</h4><div class="muted">لا تتغير إلا إذا عدّلتِها.</div>${table(odd)}` : ''}
    <div id="nc-dup"></div></div>`, foot: '<button class="btn" id="nc-save"></button><button class="btn ghost" data-close>إلغاء</button>' });
  const box = m.el.querySelector('#nc'), btn = m.el.querySelector('#nc-save');
  const picked = () => rows.filter(r => r.on && r.name.trim() && r.name.trim() !== r.s.full_name);
  const totals = () => {
    const l = picked(), now = new Map(l.map(r => [r.s.id, r.name])), by = new Map();
    for (const s of students) { const n = now.get(s.id) ?? s.full_name, k = matchKey(nameToSave(n)); by.set(k, [...(by.get(k) || []), { n, s }]); }
    const dup = [...by.values()].filter(g => g.length > 1 && g.some(x => now.has(x.s.id)));
    box.querySelector('#nc-dup').innerHTML = dup.length ? `<div class="alert warn" style="margin-top:.8rem">أسماء متطابقة بعد التنظيف: ${dup.slice(0, 10).map(g => `${esc(g[0].n)} (${g.map(x => x.s.student_no).join('، ')})`).join('، ')}${dup.length > 10 ? ' وغيرها' : ''}. لا يُدمج شيء هنا، وتجدينها في «طالبة باسمين».</div>` : '';
    btn.textContent = l.length ? `اعتماد وتنظيف (${l.length})` : 'اعتماد'; btn.disabled = !l.length && !supDirty;
  };
  box.addEventListener('input', e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const r = rows[+tr.dataset.i];
    if (e.target.matches('[data-name]')) { r.name = e.target.value; r.on = true; tr.querySelector('[data-on]').checked = true; } else r.on = e.target.checked; });
  box.addEventListener('change', totals);
  btn.addEventListener('click', async () => {
    const l = picked(); if (l.some(r => r.name.trim().length < 2)) return toast('اكتبي اسم الطالبة', 'warn');
    const now = new Map(l.map(r => [r.s.id, r.name.trim().replace(/\s+/g, ' ')])), byId = new Map(students.map(s => [s.id, s])), byKey = new Map();
    for (const s of students) { const k = matchKey(s.full_name); byKey.set(k, [...(byKey.get(k) || []), s]); }
    const p_sup = [];
    for (const x of sup) { // الاسم المنسوخ في مجموعات المشرفات يتبع اسم الطالبة نفسه
      const own = x.student_id ? byId.get(x.student_id) : byKey.get(x.norm_name)?.length === 1 ? byKey.get(x.norm_name)[0] : null;
      const follows = own && now.has(own.id) && matchKey(own.full_name) === matchKey(x.full_name), name = follows ? now.get(own.id) : nameToSave(x.full_name);
      if (name !== x.full_name) p_sup.push({ id: x.id, name, norm: follows && !x.student_id ? matchKey(name) : null });
    }
    btn.disabled = true; btn.textContent = 'جارٍ الحفظ…';
    try { await rpc('clean_student_names', { p_items: [...now].map(([id, name]) => ({ id, name })), p_sup }); toast(now.size ? `تم تنظيف أسماء ${women(now.size)}` : 'تم تنظيف الأسماء'); m.close(); onSaved?.(); }
    catch (e) { toastError(need085(e)); totals(); }
  });
  totals();
}

// ------------------------------------------------------------ طالبة باسمين
const SKIP_WORDS = new Set(['بن', 'بنت', 'ابن', 'ابنه']);
const DISTINCT = new Set(['محمد', 'احمد', 'حمد', 'محمود', 'حامد', 'حمود', 'حمدان', 'سعد', 'سعيد', 'سعود', 'مسعد', 'مسعود', 'سالم', 'سليم', 'سلمان', 'سليمان', 'صالح', 'صلاح', 'خالد', 'خلف', 'ناصر', 'نصر', 'علي', 'عالي', 'حسن', 'حسين', 'حسان', 'فهد', 'فهيد', 'عمر', 'عمرو', 'عامر', 'راشد', 'رشيد', 'رشاد', 'جابر', 'جبر', 'عبدالله', 'عبيدالله', 'سمير', 'امير', 'كريم', 'اكرم', 'ماجد', 'مجيد', 'عبدالعزيز', 'عبدالرحمن', 'عبدالرحيم']); // أسماء متقاربة الحروف لكنها مختلفة
const words = name => bareName(name).split(' ').filter(w => w && !SKIP_WORDS.has(w)).map(w => w.length >= 5 && w.startsWith('ال') ? w.slice(2) : w);
const near = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && Math.abs(a.length - b.length) <= 1 && !(DISTINCT.has(a) && DISTINCT.has(b)) && levenshtein(a, b) <= 1);
const PAIR = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;

/** [{a, b, why, rank}] سجلان قد يكونان لطالبة واحدة. notSame: ما قالت الإدارة إنهما مختلفتان */
export function findPairs(students, notSame = new Set()) {
  const list = students.map(s => { const w = words(s.full_name); return { s, w, key: w.join('') }; }).filter(x => x.key.length >= 2), out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j]; let why = '', rank = 9;
    if (!near(a.w[0], b.w[0]) && a.key !== b.key) continue;
    const [x, y] = a.w.length <= b.w.length ? [a.w, b.w] : [b.w, a.w];
    if (a.key === b.key) { rank = 0; why = 'الاسم نفسه بكتابة مختلفة'; }
    else if (a.s.phone && b.s.phone && samePhone(a.s.phone, b.s.phone)) { rank = 1; why = 'رقم التواصل نفسه'; }
    else if (x.length >= 2 && x.length < y.length && x[0] === y[0] && x.every(w => y.includes(w))) { rank = x.at(-1) === y.at(-1) ? 2 : 4; why = 'اسم مختصر من الآخر'; }
    else if (x.length >= 2 && x.length === y.length && x.filter((w, k) => w !== y[k]).length === 1 && x.every((w, k) => near(w, y[k]))) { rank = 3; why = 'فرق حرف واحد'; }
    if (rank < 9 && !notSame.has(PAIR(a.s.id, b.s.id))) out.push({ a: a.s, b: b.s, why, rank });
  }
  return out.sort((p, q) => p.rank - q.rank || arCompare(p.a.full_name, q.a.full_name));
}

const NOT_SAME = 'not_same_students';
const loadNotSame = async () => { const v = (await run(sb.from('app_settings').select('value').eq('key', NOT_SAME)))[0]?.value; return new Set((Array.isArray(v) ? v : []).map(x => PAIR(...x.split('|')))); };
const TBL = { attendance: 'الحضور والإنجاز', evaluations: 'التقييم', juz_progress: 'الأجزاء', juz_tests: 'اختبارات الأجزاء', juz_exams: 'علامات اختبار الأجزاء', certificates: 'الشهادات', course_reached: 'أين وصلت', teacher_student_notes: 'ملاحظات المعلمة', enrollment_tags: 'العلامات', level_changes: 'المستوى', enrollments: 'الانسحاب', teacher_week_evals: 'تقييم المعلمة', sup_marks: 'رموز المشرفة' };

export async function openTwoNames({ onSaved } = {}) {
  const m = modal({ title: '👯 طالبة باسمين', wide: true, body: '<div id="tn"><div class="loader"></div></div>', foot: '<button class="btn ghost" data-close>إغلاق</button>' }), box = m.el.querySelector('#tn');
  let students, sup, groups, courses, byId, pairs, copies, manual = null;
  const cName = id => courses.get(id)?.name || 'دورة', nice = s => nameToSave(s.full_name);
  const coursesOf = s => [...(s.enrollments || [])].map(e => courses.get(e.course_id)).filter(Boolean).sort((a, b) => a.course_no - b.course_no);
  async function load() {
    const [[st, sp], gr, cs, no] = await Promise.all([loadNames(), fetchAll(() => sb.from('sup_groups').select('id, name, course_id, kind').order('id')), getCourses(), loadNotSame()]);
    students = st; sup = sp; groups = new Map(gr.map(g => [g.id, g])); courses = new Map(cs.map(c => [c.id, c])); byId = new Map(st.map(s => [s.id, s]));
    pairs = findPairs(st, no);
    const by = new Map(); // سجل واحد والاسم مكتوب بشكل آخر في مجموعة مشرفة
    for (const x of sp) { const s = byId.get(x.student_id); if (!s || bareName(x.full_name) === bareName(s.full_name)) continue;
      if (!by.has(s.id)) by.set(s.id, { s, names: new Map() }); const n = nameToSave(x.full_name), l = by.get(s.id).names; l.set(n, [...(l.get(n) || []), groups.get(x.group_id)]); }
    copies = [...by.values()].sort((a, b) => arCompare(a.s.full_name, b.s.full_name));
  }
  const card = 'border:1.5px solid var(--grey-pink-light);border-radius:16px;padding:.8rem;margin-bottom:.8rem', two = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:.7rem';
  const side = (s, k) => `<div style="background:var(--rose-50);border-radius:12px;padding:.7rem"><b>${esc(nice(s))}</b><div class="muted" style="font-size:.85rem;margin:.25rem 0 .55rem">رقم ${s.student_no}${s.phone ? ` · <span dir="ltr">${esc(s.phone)}</span>` : ''}<br>${coursesOf(s).map(c => esc(c.name)).join('، ') || 'بدون دورات'}</div><button type="button" class="btn sm" data-take="${k}">اعتمدي هذا الاسم</button></div>`;
  const pairHtml = (p, k) => { const both = coursesOf(p.a).filter(c => coursesOf(p.b).includes(c));
    return `<div style="${card}" data-pair="${k}"><div style="margin-bottom:.5rem"><span class="badge warn">${p.why}</span>${both.length ? ` <span class="badge info">بالاسمين في: ${both.map(c => esc(c.name)).join('، ')}</span>` : ''}</div><div style="${two}">${side(p.a, 'a')}${side(p.b, 'b')}</div>
      <button type="button" class="btn sm ghost" data-diff style="margin-top:.6rem">لا، طالبتان مختلفتان</button></div>`; };
  const copyHtml = (c, k) => `<div style="${card}" data-copy="${k}"><div style="${two}">${[[nice(c.s), null], ...c.names].map(([n, gs]) => `<div style="background:var(--rose-50);border-radius:12px;padding:.7rem"><b>${esc(n)}</b><div class="muted" style="font-size:.85rem;margin:.25rem 0 .55rem">${gs ? `في مجموعة ${[...new Set(gs.map(g => `${g?.name || ''}${g?.course_id ? ` (${cName(g.course_id)})` : ''}`))].map(esc).join('، ')}` : `في سجلها، رقم ${c.s.student_no}`}</div><button type="button" class="btn sm" data-one="${esc(n)}">اعتمدي هذا الاسم</button></div>`).join('')}</div></div>`;
  const draw = () => {
    const opts = sel => `<option value="">— اختاري —</option>${[...students].sort((a, b) => arCompare(a.full_name, b.full_name)).map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(nice(s))} — ${s.student_no}</option>`).join('')}`;
    box.innerHTML = `<div class="alert">اضغطي الاسم الصحيح، فيصير هو اسمها الوحيد في كل الصفحات، وتُجمع دوراتها في سجل واحد.</div>
      ${pairs.length ? `<h4>أسماء متشابهة (${pairs.length})</h4>${pairs.slice(0, 60).map(pairHtml).join('')}${pairs.length > 60 ? `<div class="muted">يظهر الباقي (${pairs.length - 60}) بعد الانتهاء من هذه.</div>` : ''}` : '<p class="muted">لا توجد أسماء متشابهة 🌸</p>'}
      ${copies.length ? `<h4 style="margin-top:1.4rem">اسمها في مجموعة المشرفة مختلف عن سجلها (${copies.length})</h4>${copies.length > 1 ? `<button type="button" class="btn sm secondary" id="tn-all" style="margin-bottom:.7rem">اعتمدي اسم السجل لكلهن</button>` : ''}${copies.slice(0, 60).map(copyHtml).join('')}` : ''}
      <details id="tn-manual" style="margin-top:1.2rem" ${manual ? 'open' : ''}><summary style="cursor:pointer;font-weight:600">لم أجدها هنا، أختار الاسمين بنفسي</summary><div class="form-grid" style="margin-top:.6rem"><div class="field"><label>الاسم الأول</label><select data-m="a">${opts(manual?.a)}</select></div><div class="field"><label>الاسم الثاني</label><select data-m="b">${opts(manual?.b)}</select></div></div><div id="tn-m"></div></details>`;
    drawManual();
  };
  const manualPair = () => manual?.a && manual?.b && manual.a !== manual.b ? { a: byId.get(manual.a), b: byId.get(manual.b), why: 'اخترتِهما بنفسك' } : null;
  const drawManual = () => { const p = manualPair(); box.querySelector('#tn-m').innerHTML = p ? pairHtml(p, 'm').replace(/<button[^>]*data-diff[^]*?<\/button>/, '') : ''; };
  const refresh = async () => { const top = m.el.querySelector('.modal')?.scrollTop, b = m.body.scrollTop; await load(); draw(); if (top) m.el.querySelector('.modal').scrollTop = top; m.body.scrollTop = b; };

  async function merge(p, which) {
    const name = nice(p[which]), [keep, gone] = p.a.student_no < p.b.student_no ? [p.a, p.b] : [p.b, p.a]; // السجل الأقدم يبقى برقمه
    const both = coursesOf(keep).filter(c => coursesOf(gone).includes(c)); let more = '';
    if (both.length) {
      const diff = await rpc('student_merge_preview', { p_keep: keep.id, p_remove: gone.id });
      more = ` هي مسجلة بالاسمين في: ${both.map(c => c.name).join('، ')}، فتُجمع بياناتها هناك.${diff.length ? ` واختلف الاسمان في: ${diff.map(d => `${TBL[d.tbl] || 'بيانات'} (${d.n}) في ${cName(d.course)}`).join('، ')}. يبقى الأحدث، والجزء المكتمل والشهادة يبقيان دائمًا.` : ''}`;
      const g = sup.filter(x => [keep.id, gone.id].includes(x.student_id)).map(x => groups.get(x.group_id)).filter(g => g?.kind === 'normal'), twice = both.map(c => [...new Set(g.filter(x => x.course_id === c.id))]).filter(l => l.length > 1);
      if (twice.length) more += ` وسيكون اسمها في أكثر من مجموعة في الدورة نفسها (${twice.flat().map(x => x.name).join('، ')})، فاحذفيها بعد ذلك من الزائدة.`;
    }
    if (!(await confirmDialog(`«${nice(keep)}» و«${nice(gone)}» طالبة واحدة؟ يصير لها سجل واحد رقمه ${keep.student_no} باسم «${name}»، وتنتقل إليه كل بياناتها.${more} ودخولها للموقع يكون بالرقم ${keep.student_no}. يمكنك الرجوع عنه بزر «تراجع» خلال ٢٤ ساعة.`, { title: 'اعتماد اسم واحد', confirmText: 'نعم، هي نفسها' }))) return false;
    await rpc('merge_students', { p_keep: keep.id, p_remove: gone.id, p_name: name });
    toast(`صار اسمها «${name}» في كل الصفحات`); return true;
  }
  let busy = false;
  box.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || busy) return; const pe = b.closest('[data-pair]'), p = pe && (pe.dataset.pair === 'm' ? manualPair() : pairs[+pe.dataset.pair]), ce = b.closest('[data-copy]');
    busy = true; b.disabled = true;
    try {
      let done = false;
      if (b.dataset.take) { done = await merge(p, b.dataset.take); if (done) manual = null; }
      else if ('diff' in b.dataset) { const set = await loadNotSame(); set.add(PAIR(p.a.id, p.b.id)); await run(sb.from('app_settings').upsert({ key: NOT_SAME, value: [...set], description: 'أسماء متشابهة لطالبات مختلفات' })); pairs = pairs.filter(x => x !== p); draw(); }
      else if (b.dataset.one) { await rpc('set_student_names', { p_items: [{ id: copies[+ce.dataset.copy].s.id, name: b.dataset.one }] }); toast(`صار اسمها «${b.dataset.one}» في كل الصفحات`); done = true; }
      else if (b.id === 'tn-all') { if (await confirmDialog(`يصير اسم ${women(copies.length)} في مجموعات المشرفات مثل اسمها في السجل؟`, { title: 'اعتماد اسم السجل', confirmText: 'اعتماد' })) { await rpc('set_student_names', { p_items: copies.map(c => ({ id: c.s.id, name: nice(c.s) })) }); toast('تم اعتماد أسماء السجل'); done = true; } }
      if (done) { await refresh(); onSaved?.(); }
    } catch (err) { toastError(need085(err)); }
    finally { busy = false; b.disabled = false; }
  });
  box.addEventListener('change', e => { const k = e.target.dataset.m; if (!k) return; manual = { ...manual, [k]: e.target.value }; drawManual(); });
  try { await load(); draw(); } catch (e) { m.close(); throw e; }
}
