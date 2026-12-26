// أدوات مشتركة لإنجاز الأجزاء: قائمة منسدلة متعددة الاختيار، شرائح الأجزاء، ملفات الشهادات
import { sb, run } from './db.js';
import { esc, modal, toast, toastError, today } from './ui.js';
import { ORDINALS, JUZ_NAMES, juzLabel } from './constants.js';
import { normalizeName } from './normalize.js';
import { shrinkImage } from './imagepick.js';

export const juzShort = n => ORDINALS[n - 1] || String(n);
const sortN = a => [...a].sort((x, y) => x - y);

/** شرائح الأجزاء المختارة (الأول، الثاني...) */
export function juzChips(nums, cls = '', extra = () => '') {
  const a = sortN(nums);
  return a.length ? a.map(n => `<span class="badge ${cls} jz-chip" title="${esc(juzLabel(n))}">${esc(juzShort(n))}${extra(n)}</span>`).join(' ') : '<span class="muted">—</span>';
}

/** شبكة الأجزاء الثلاثين بخانات اختيار */
export function juzGrid(selected, { name = 'juz', locked = new Set(), lockTitle = '' } = {}) {
  return `<div class="jz-grid">${Array.from({ length: 30 }, (_, i) => i + 1).map(n => `<label class="jz-cell ${locked.has(n) ? 'locked' : ''}" title="${esc(juzLabel(n))}${locked.has(n) && lockTitle ? ' — ' + esc(lockTitle) : ''}">
    <input type="checkbox" name="${name}" value="${n}" ${selected.has(n) || locked.has(n) ? 'checked' : ''} ${locked.has(n) ? 'disabled' : ''}>
    <span><b>${n}</b> ${esc(juzShort(n))}<small>${esc(JUZ_NAMES[n - 1] || '')}</small></span></label>`).join('')}</div>`;
}

/** قائمة منسدلة متعددة الاختيار: تعرض المختار دائمًا، وتفتح شبكة الأجزاء للاختيار */
export function juzMulti(kind, selected, { cls = '', disabled = false, label = '' } = {}) {
  const chips = juzChips(selected, cls);
  if (disabled) return `<div class="jz-ms ro">${chips}</div>`;
  return `<details class="jz-ms" data-k="${kind}"><summary title="اضغطي للاختيار">${chips}<span class="jz-caret">▾</span></summary>
    <div class="jz-pop"><div class="jz-pop-head">${esc(label)}</div>${juzGrid(new Set(selected), { name: 'jz-' + kind })}
    <div class="jz-pop-foot"><button type="button" class="btn sm" data-msave>حفظ</button><button type="button" class="btn sm ghost" data-mclose>إلغاء</button></div></div></details>`;
}
export const checkedJuz = (root, name) => new Set([...root.querySelectorAll(`input[name="${name}"]:checked:not([disabled])`)].map(i => +i.value));

/** يغلق القوائم المفتوحة الأخرى عند فتح واحدة، ويغلقها عند الضغط خارجها */
export function bindJuzMulti(root) {
  root.addEventListener('toggle', e => {
    const d = e.target; if (!d.matches?.('details.jz-ms') || !d.open) return;
    root.querySelectorAll('details.jz-ms[open]').forEach(x => { if (x !== d) x.open = false; });
    // تظهر القائمة فوق الجدول ولا يقصّها إطاره
    const pop = d.querySelector('.jz-pop'), r = d.querySelector('summary').getBoundingClientRect();
    const w = Math.min(560, innerWidth - 16), below = innerHeight - r.bottom - 12, above = r.top - 12;
    pop.style.position = 'fixed'; pop.style.width = w + 'px'; pop.style.right = 'auto';
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
    if (below >= 320 || below >= above) { pop.style.top = (r.bottom + 4) + 'px'; pop.style.bottom = 'auto'; pop.style.maxHeight = Math.max(220, below) + 'px'; }
    else { pop.style.top = 'auto'; pop.style.bottom = (innerHeight - r.top + 4) + 'px'; pop.style.maxHeight = above + 'px'; }
  }, true);
  addEventListener('scroll', () => root.querySelectorAll('details.jz-ms[open]').forEach(x => { x.open = false; }), { passive: true, once: false });
  const out = e => { if (!root.isConnected) return document.removeEventListener('click', out); if (!e.target.closest('details.jz-ms')) root.querySelectorAll('details.jz-ms[open]').forEach(x => { x.open = false; }); };
  document.addEventListener('click', out);
  root.addEventListener('click', e => { if (e.target.closest('[data-mclose]')) e.target.closest('details').open = false; });
}

// ------------------------------------------------------------ ملفات الشهادات
const MAX_FILE = 2900000; // حجم الملف الأصلي (PDF) تقريبًا 2.1 ميجابايت بعد الترميز
const readDataUrl = file => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('تعذّرت قراءة الملف')); fr.readAsDataURL(file); });

/** يفتح ملف الشهادة في نافذة جديدة */
export async function openCertFile(certId) {
  const w = window.open('', '_blank');
  try {
    const [f] = await run(sb.from('certificate_files').select('data, file_name, file_type').eq('certificate_id', certId));
    if (!f) { w?.close(); return toast('لا يوجد ملف لهذه الشهادة', 'warn'); }
    const blob = await (await fetch(f.data)).blob();
    const url = URL.createObjectURL(blob);
    if (w) w.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) { w?.close(); toastError(err); }
}

/**
 * الاجتياز والشهادة شيء واحد مربوط بالدورة (تحديث 072): يسجّل الاجتياز وشهادته معًا، ومعهما ملف الشهادة إن وُجد. يرجع رقم الشهادة.
 * base: { student_id, course_id, juz_no }. date: تاريخ داخلي تشترطه القاعدة، لا يُطلب ولا يُعرض. test و cert: السجلان السابقان، ويبقى تاريخهما كما هو.
 */
export async function savePassed({ base, date, score, file, test, cert }) {
  let data;
  if (file) { // الملف أولًا، فلا يُسجَّل شيء إن كان غير صالح
    if (file.type.startsWith('image/')) data = await shrinkImage(file, 1600, 0.85);
    else if (file.type === 'application/pdf') { data = await readDataUrl(file); if (data.length > MAX_FILE) throw new Error('ملف PDF كبير. الحد الأقصى 2 ميجابايت تقريبًا. جرّبي ضغطه أو ارفعيه صورة.'); }
    else throw new Error('نوع الملف غير مدعوم. اختاري صورة أو PDF');
  }
  const on = { onConflict: 'student_id,course_id,juz_no' };
  await run(sb.from('juz_tests').upsert({ ...base, result: 'passed', tested_on: test?.tested_on || date, ...(score === undefined ? {} : { score }) }, on));
  const [c] = await run(sb.from('certificates').upsert({ ...base, issued: true, issued_on: cert?.issued_on || date }, on).select());
  if (data) await run(sb.from('certificate_files').upsert({ certificate_id: c.id, student_id: base.student_id, file_name: file.name.slice(0, 200), file_type: data.slice(5, data.indexOf(';')), data }, { onConflict: 'certificate_id' }));
  return c.id;
}

/** نافذة رفع شهادة لطالبة: تختار الجزء والملف. ويُسجَّل اجتياز الجزء معها. date كما في savePassed */
export function uploadCertModal({ student, courseId, tests, certs, files, date, onSaved }) {
  const issued = certs.filter(c => c.issued);
  const firstNoFile = issued.find(c => !files.has(c.id))?.juz_no || '';
  const m = modal({
    title: `رفع شهادة — ${student.full_name}`,
    body: `<div class="field"><label>الجزء</label><select id="cf-juz">${Array.from({ length: 30 }, (_, i) => i + 1).map(n => { const c = certs.find(x => x.juz_no === n); return `<option value="${n}" ${n === firstNoFile ? 'selected' : ''}>${n} — ${esc(juzLabel(n))}${c && files.has(c.id) ? ' 📄 (يوجد ملف، سيُستبدل)' : c?.issued ? ' ★' : ''}</option>`; }).join('')}</select></div>
      <div class="field"><label>ملف الشهادة (صورة أو PDF)</label><input type="file" id="cf-file" accept="image/*,application/pdf"></div>
      <div class="muted" style="font-size:.85rem">الصور تُصغَّر تلقائيًا. ملف PDF حتى 2 ميجابايت تقريبًا. بعد الرفع يُسجَّل اجتياز الجزء في هذه الدورة، وتظهر الشهادة في صفحة الطالبة.</div>`,
    foot: `<button class="btn" id="cf-save">رفع وحفظ</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  m.el.querySelector('#cf-save').addEventListener('click', async e => {
    const file = m.el.querySelector('#cf-file').files[0]; const j = +m.el.querySelector('#cf-juz').value;
    if (!file) return toast('اختاري ملف الشهادة', 'warn');
    e.target.disabled = true;
    try {
      await savePassed({ base: { student_id: student.student_id, course_id: courseId, juz_no: j }, file, date, test: tests.find(t => t.juz_no === j), cert: certs.find(c => c.juz_no === j) });
      toast('تم رفع الشهادة'); m.close(); onSaved && onSaved();
    } catch (err) { e.target.disabled = false; toastError(err); }
  });
  return m;
}

/** تاريخ الإنجاز المقترح: اليوم للدورة الجارية، وآخر يوم في الدورة إن كانت منتهية (تحديث 057) */
export async function juzDate(course) {
  const now = today(), end = course.end_date;
  if (end ? end >= now && course.status !== 'finished' : course.status !== 'finished') return { date: now, old: false };
  let d = end;
  if (!d) { // بدون تاريخ نهاية: آخر لقاء مسجّل في جدول الدورة، وإلا آخر يوم في أسابيعها
    const due = await run(sb.from('course_requirements').select('due_date').eq('course_id', course.id).eq('kind', 'meeting').not('due_date', 'is', null).order('due_date', { ascending: false }).limit(1)).catch(() => []);
    d = due[0]?.due_date;
    if (!d && course.start_date) { const x = new Date(course.start_date + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + (course.weeks_count || 1) * 7 - 1); d = x.toISOString().slice(0, 10); }
  }
  return d ? { date: d < now ? d : now, old: true } : { date: now, old: false };
}

const studentsWord = n => n === 1 ? 'طالبة واحدة' : n === 2 ? 'طالبتان' : n <= 10 ? `${n} طالبات` : `${n} طالبة`;

/** نافذة «إنجاز جزء»: بحث بالاسم، واختيار طالبة أو أكثر، والأجزاء التي أنهينها (تحديث 057) */
export async function juzDoneModal({ students, course, teacherId = null, progress, onSaved }) {
  const { date, old } = await juzDate(course);
  const done = new Set(progress.filter(p => p.completed).map(p => `${p.student_id}|${p.juz_no}`));
  const picked = new Set(), nameOf = new Map(students.map(s => [s.student_id, s.full_name]));
  const m = modal({
    title: '📖 إنجاز جزء', wide: true,
    body: `<div class="field"><label>الطالبات (يمكن اختيار أكثر من طالبة)</label>
        <input type="search" id="jd-q" placeholder="ابحثي باسم الطالبة" autocomplete="off">
        <div id="jd-picked" style="display:flex;flex-wrap:wrap;gap:.3rem;align-items:center;margin:.5rem 0;min-height:1.8rem"></div>
        <div id="jd-list" class="jz-grid" style="grid-template-columns:repeat(auto-fill,minmax(min(210px,100%),1fr));max-height:200px">${students.map(s => `<label class="jz-cell" data-name="${esc(normalizeName(s.full_name))}"><input type="checkbox" name="jd-st" value="${s.student_id}"><span>${esc(s.full_name)}${s.withdrawn ? ' <span class="badge err">منسحبة</span>' : ''}</span></label>`).join('')}</div>
        <div class="muted" id="jd-none" style="display:none">لا توجد طالبة بهذا الاسم</div></div>
      <div class="field" style="max-width:330px"><label>تاريخ الإنجاز</label><input type="date" id="jd-date" value="${date}">${old ? '<div class="help">الدورة منتهية، فوُضع تاريخ آخر يوم فيها. يمكنك تغييره.</div>' : ''}</div>
      <div class="field"><label>الأجزاء المنجزة (يمكن اختيار أكثر من جزء)</label><div id="jd-grid"></div></div>
      <div class="muted" style="font-size:.85rem">الجزء المسجّل سابقًا لا يتغير تاريخه من هنا. الاختبار والشهادة تسجّلهما الإدارة.</div>`,
    foot: `<button class="btn" id="jd-save">حفظ</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  const $ = s => m.el.querySelector(s), haveOf = n => [...picked].filter(sid => done.has(`${sid}|${n}`)).length;
  const draw = () => {
    $('#jd-picked').innerHTML = picked.size ? `<b>المختارات: ${picked.size}</b> ${[...picked].map(sid => `<button type="button" class="badge clickable" data-unpick="${sid}" title="إزالة">${esc(nameOf.get(sid))} ✕</button>`).join('')}` : '<span class="muted">لم تختاري أي طالبة بعد</span>';
    if (!picked.size) { $('#jd-grid').innerHTML = '<div class="muted">اختاري الطالبات أولًا</div>'; return; }
    const keep = checkedJuz(m.el, 'jd'), top = $('#jd-grid .jz-grid')?.scrollTop || 0;
    const nums = Array.from({ length: 30 }, (_, i) => i + 1);
    // يُقفل الجزء إذا كان مسجّلًا لكل المختارات، وإن كان لبعضهن فقط يُسجَّل للباقيات
    $('#jd-grid').innerHTML = juzGrid(keep, { name: 'jd', locked: new Set(nums.filter(n => haveOf(n) === picked.size)), lockTitle: 'مسجّل سابقًا' });
    for (const n of nums) { const h = haveOf(n); if (h && h < picked.size) $(`#jd-grid input[value="${n}"]`).nextElementSibling.insertAdjacentHTML('beforeend', `<small data-part>مسجّل لـ ${h} من ${picked.size}</small>`); }
    $('#jd-grid .jz-grid').scrollTop = top;
  };
  $('#jd-q').addEventListener('input', () => {
    const q = normalizeName($('#jd-q').value); let n = 0;
    m.el.querySelectorAll('#jd-list .jz-cell').forEach(c => { const ok = !q || c.dataset.name.includes(q); c.style.display = ok ? '' : 'none'; if (ok) n++; });
    $('#jd-none').style.display = n ? 'none' : '';
  });
  $('#jd-list').addEventListener('change', e => { e.target.checked ? picked.add(e.target.value) : picked.delete(e.target.value); draw(); });
  $('#jd-picked').addEventListener('click', e => { const b = e.target.closest('[data-unpick]'); if (!b) return; picked.delete(b.dataset.unpick); $(`#jd-list input[value="${b.dataset.unpick}"]`).checked = false; draw(); });
  draw();
  $('#jd-save').addEventListener('click', async e => {
    if (!picked.size) return toast('اختاري طالبة واحدة على الأقل', 'warn');
    const sel = sortN(checkedJuz(m.el, 'jd')); if (!sel.length) return toast('اختاري جزءًا واحدًا على الأقل', 'warn');
    const d = $('#jd-date').value; if (!d) return toast('حددي تاريخ الإنجاز', 'warn');
    const list = [...picked].flatMap(sid => sel.filter(n => !done.has(`${sid}|${n}`)).map(n => ({ student_id: sid, course_id: course.id, juz_no: n, completed: true, completed_on: d, ...(teacherId ? { teacher_id: teacherId } : {}) })));
    e.target.disabled = true;
    try {
      await run(sb.from('juz_progress').upsert(list, { onConflict: 'student_id,course_id,juz_no' }));
      toast(`تم تسجيل ${sel.length === 1 ? 'إنجاز الجزء ' + juzShort(sel[0]) : sel.length === 2 ? 'إنجاز جزأين' : `إنجاز ${sel.length} ${sel.length <= 10 ? 'أجزاء' : 'جزءًا'}`} — ${studentsWord(new Set(list.map(r => r.student_id)).size)}`); m.close(); onSaved && onSaved();
    } catch (err) { e.target.disabled = false; toastError(err); }
  });
  return m;
}
