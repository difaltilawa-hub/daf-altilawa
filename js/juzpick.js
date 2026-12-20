// أدوات مشتركة لإنجاز الأجزاء: قائمة منسدلة متعددة الاختيار، شرائح الأجزاء، ملفات الشهادات
import { sb, run } from './db.js';
import { esc, modal, toast, toastError, today } from './ui.js';
import { ORDINALS, JUZ_NAMES, juzLabel } from './constants.js';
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

/** نافذة رفع شهادة لطالبة: تختار الجزء والملف. تُسجَّل الشهادة «صدرت» تلقائيًا. */
export function uploadCertModal({ student, courseId, certs, files, onSaved }) {
  const issued = certs.filter(c => c.issued);
  const firstNoFile = issued.find(c => !files.has(c.id))?.juz_no || '';
  const m = modal({
    title: `رفع شهادة — ${student.full_name}`,
    body: `<div class="field"><label>الجزء</label><select id="cf-juz">${Array.from({ length: 30 }, (_, i) => i + 1).map(n => { const c = certs.find(x => x.juz_no === n); return `<option value="${n}" ${n === firstNoFile ? 'selected' : ''}>${n} — ${esc(juzLabel(n))}${c && files.has(c.id) ? ' 📄 (يوجد ملف، سيُستبدل)' : c?.issued ? ' ★' : ''}</option>`; }).join('')}</select></div>
      <div class="field"><label>ملف الشهادة (صورة أو PDF)</label><input type="file" id="cf-file" accept="image/*,application/pdf"></div>
      <div class="field"><label>تاريخ الإصدار</label><input type="date" id="cf-date" value="${today()}"></div>
      <div class="muted" style="font-size:.85rem">الصور تُصغَّر تلقائيًا. ملف PDF حتى 2 ميجابايت تقريبًا. بعد الرفع تظهر الشهادة في صفحة الطالبة.</div>`,
    foot: `<button class="btn" id="cf-save">رفع وحفظ</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  m.el.querySelector('#cf-save').addEventListener('click', async e => {
    const file = m.el.querySelector('#cf-file').files[0]; const j = +m.el.querySelector('#cf-juz').value;
    if (!file) return toast('اختاري ملف الشهادة', 'warn');
    e.target.disabled = true;
    try {
      let data;
      if (file.type.startsWith('image/')) data = await shrinkImage(file, 1600, 0.85);
      else if (file.type === 'application/pdf') { data = await readDataUrl(file); if (data.length > MAX_FILE) throw new Error('ملف PDF كبير. الحد الأقصى 2 ميجابايت تقريبًا. جرّبي ضغطه أو ارفعيه صورة.'); }
      else throw new Error('نوع الملف غير مدعوم. اختاري صورة أو PDF');
      const old = certs.find(c => c.juz_no === j);
      const [cert] = await run(sb.from('certificates').upsert({ student_id: student.student_id, course_id: courseId, juz_no: j, issued: true, issued_on: old?.issued ? old.issued_on : (m.el.querySelector('#cf-date').value || today()) }, { onConflict: 'student_id,course_id,juz_no' }).select());
      await run(sb.from('certificate_files').upsert({ certificate_id: cert.id, student_id: student.student_id, file_name: file.name.slice(0, 200), file_type: data.slice(5, data.indexOf(';')), data }, { onConflict: 'certificate_id' }));
      toast('تم رفع الشهادة'); m.close(); onSaved && onSaved();
    } catch (err) { e.target.disabled = false; toastError(err); }
  });
  return m;
}

/** نافذة «إنجاز جزء» للمعلمة: تختار الطالبة والأجزاء التي أنهتها */
export function juzDoneModal({ students, courseId, teacherId, progress, onSaved, preselect = '' }) {
  const doneOf = sid => new Set(progress.filter(p => p.student_id === sid && p.completed).map(p => p.juz_no));
  const m = modal({
    title: '📖 إنجاز جزء', wide: true,
    body: `<div class="field"><label>الطالبة</label><select id="jd-st"><option value="">— اختاري الطالبة —</option>${students.map(s => `<option value="${s.student_id}" ${s.student_id === preselect ? 'selected' : ''}>${esc(s.full_name)}</option>`).join('')}</select></div>
      <div class="field"><label>الأجزاء التي أنهتها (يمكن اختيار أكثر من جزء)</label><div id="jd-grid"></div></div>
      <div class="field" style="max-width:220px"><label>تاريخ الإنجاز</label><input type="date" id="jd-date" value="${today()}"></div>
      <div class="muted" style="font-size:.85rem">الأجزاء المسجّلة سابقًا تظهر مختارة ولا يمكن تغييرها من هنا. الاختبار والشهادة تسجّلها الإدارة.</div>`,
    foot: `<button class="btn" id="jd-save">حفظ</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  const grid = () => { const sid = m.el.querySelector('#jd-st').value; m.el.querySelector('#jd-grid').innerHTML = sid ? juzGrid(new Set(), { name: 'jd', locked: doneOf(sid), lockTitle: 'مسجّل سابقًا' }) : '<div class="muted">اختاري الطالبة أولًا</div>'; };
  m.el.querySelector('#jd-st').addEventListener('change', grid); grid();
  m.el.querySelector('#jd-save').addEventListener('click', async e => {
    const sid = m.el.querySelector('#jd-st').value; if (!sid) return toast('اختاري الطالبة', 'warn');
    const sel = sortN(checkedJuz(m.el, 'jd')); if (!sel.length) return toast('اختاري جزءًا واحدًا على الأقل', 'warn');
    e.target.disabled = true;
    try {
      const d = m.el.querySelector('#jd-date').value || today();
      await run(sb.from('juz_progress').upsert(sel.map(n => ({ student_id: sid, course_id: courseId, juz_no: n, completed: true, completed_on: d, teacher_id: teacherId })), { onConflict: 'student_id,course_id,juz_no' }));
      toast(`تم تسجيل ${sel.length === 1 ? 'إنجاز الجزء ' + juzShort(sel[0]) : 'إنجاز ' + sel.length + ' أجزاء'}`); m.close(); onSaved && onSaved();
    } catch (err) { e.target.disabled = false; toastError(err); }
  });
  return m;
}
