import { joinStatus } from '../lapsed.js';
import { sb, run, rpc, fetchAll, getCourses, getLevels, levelsForCourse, lastLevels, currentCourseOf, canEdit } from '../db.js';
import { esc, options, emptyState, toast, toastError, confirmDialog, participationBadge } from '../ui.js';
import { icon } from '../icons.js';
import { PARTICIPATION } from '../constants.js';
import { nameToSave } from '../cleanname.js';
import { parseNameList, rowsToEntries, matchEntries, matchKey } from '../normalize.js';
import { readTableFile } from '../xlsx.js';

const KIND = {
  match: { label: 'مطابقة لسجل سابق', cls: 'ok' },
  new: { label: 'طالبة جديدة', cls: 'info' },
  review: { label: 'تحتاج مراجعة', cls: 'warn' },
  dup: { label: 'مكررة داخل القائمة', cls: 'grey' },
  enrolled: { label: 'مسجلة مسبقًا في الدورة', cls: 'grey' },
};

export async function render(el, { query }) {
  if (!canEdit('courses')) { el.innerHTML = '<div class="alert warn">الاستيراد متاح للمديرة ومن لها إدخال قسم «الدورات والتسجيل».</div>'; return; }
  const [courses, allLevels] = await Promise.all([getCourses(), getLevels()]);
  if (!courses.length) { el.innerHTML = `<div class="alert">أنشئي دورة أولًا من <a href="#/courses">صفحة الدورات</a> ثم عودي لاستيراد القائمة.</div>`; return; }
  const defCourse = courses.find(c => c.id === query.course) || currentCourseOf(courses);
  const levelsOf = cid => levelsForCourse(allLevels, courses.find(c => c.id === cid));
  let fileRows = null;
  let results = [];
  // «تلقائي»: آخر مستوى للطالبة في الدورات التي قبل هذه الدورة، والجديدة على أول مستوى. اختيار مستوى بعينه يُطبَّق على الكل
  const defOptions = cid => options(levelsOf(cid), '', { empty: `تلقائي: آخر مستوى للطالبة، والجديدة ${levelsOf(cid)[0]?.name || ''}` });
  let last = new Map(), defLevel = '';
  const autoLevel = (r, cid) => { if (r.levelSet) return; const lv = levelsOf(cid), p = r.decision === 'existing' && last.get(r.studentId); r.level_id = defLevel || (lv.some(l => l.id === p) ? p : lv[0]?.id); };

  el.innerHTML = `
    <div class="page-head"><div><h1>استيراد قوائم الطالبات</h1><div class="sub">أدخلي الأسماء، راجعي المطابقة، ثم اعتمدي القائمة. لا يُحفظ شيء قبل الاعتماد.</div></div></div>
    <div class="card" id="step1">
      <div class="form-grid">
        <div class="field"><label>الدورة *</label><select id="course">${options([...courses].reverse(), defCourse?.id)}</select></div>
        <div class="field"><label>المستوى الأولي الافتراضي</label><select id="def-level">${defOptions(defCourse?.id)}</select>
          <div class="help">يمكن تعديل مستوى كل طالبة في المعاينة.</div></div>
      </div>
      <div class="tabs" role="tablist"><button class="active" data-tab="paste">نسخ ولصق / كتابة يدوية</button><button data-tab="file">استيراد ملف (Excel / CSV / نص)</button></div>
      <div data-pane="paste">
        <div class="field"><label>الأسماء (اسم في كل سطر — يمكن اللصق مباشرة من Excel أو Word)</label>
          <textarea id="names" rows="10" placeholder="أسماء الجناحي&#10;سارة محمد&#10;..."></textarea>
          <div class="help">تُزال الأرقام التسلسلية وعناوين الأعمدة تلقائيًا. إذا لُصقت أعمدة من Excel يؤخذ عمود الاسم، ويُلتقط رقم التواصل إن وُجد.</div></div>
        <div class="add-note" style="max-width:420px;margin-bottom:1rem"><input id="one-name" placeholder="إضافة اسم واحد..."><button class="btn sm secondary" id="add-one">${icon('plus')} إضافة</button></div>
      </div>
      <div data-pane="file" class="hidden">
        <div class="field"><label>اختاري الملف</label><input type="file" id="file" accept=".xlsx,.csv,.txt,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
          <div class="help">الصيغ المدعومة: xlsx، csv، txt. تُقرأ الورقة الأولى من ملف Excel.</div></div>
        <div id="file-info"></div>
      </div>
      <button class="btn" id="analyze">${icon('search')} تحليل ومطابقة الأسماء</button>
    </div>
    <div id="preview"></div>`;

  el.querySelector('#course').addEventListener('change', e => { // مستويات الدورة المختارة (تحديث 049)
    const sel = el.querySelector('#def-level'), v = sel.value;
    sel.innerHTML = defOptions(e.target.value); if (levelsOf(e.target.value).some(l => l.id === v)) sel.value = v;
  });
  let tab = 'paste';
  el.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    tab = b.dataset.tab;
    el.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('active', x === b));
    el.querySelectorAll('[data-pane]').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== tab));
  }));
  el.querySelector('#add-one').addEventListener('click', () => {
    const i = el.querySelector('#one-name'); const v = i.value.trim(); if (!v) return;
    const ta = el.querySelector('#names'); ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + v; i.value = ''; i.focus();
  });
  el.querySelector('#one-name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.querySelector('#add-one').click(); } });
  el.querySelector('#file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    const info = el.querySelector('#file-info');
    try {
      fileRows = (await readTableFile(f)).filter(r => r.some(c => String(c).trim()));
      const width = Math.max(...fileRows.map(r => r.length));
      const sample = fileRows.slice(0, 5);
      info.innerHTML = `<div class="alert ok">تمت قراءة ${fileRows.length} صف.</div>
        ${width > 1 ? `<div class="field" style="max-width:320px"><label>عمود الاسم</label><select id="name-col"><option value="">تحديد تلقائي</option>${Array.from({ length: width }, (_, i) => `<option value="${i}">العمود ${i + 1}: ${esc(String(sample[0]?.[i] ?? '').slice(0, 25))}</option>`).join('')}</select></div>` : ''}
        <div class="table-wrap" style="max-height:200px"><table><tbody>${sample.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    } catch (err) { fileRows = null; info.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
  });

  el.querySelector('#analyze').addEventListener('click', async ev => {
    let entries;
    if (tab === 'paste') entries = parseNameList(el.querySelector('#names').value);
    else {
      if (!fileRows) return toast('اختاري ملفًا أولًا', 'warn');
      const col = el.querySelector('#name-col')?.value;
      entries = rowsToEntries(fileRows, col === '' || col == null ? null : +col);
    }
    if (!entries.length) return toast('لم يتم العثور على أسماء صالحة', 'warn');
    ev.target.disabled = true;
    try {
      const courseId = el.querySelector('#course').value;
      const [students, aliases, enrolled] = await Promise.all([
        fetchAll(() => sb.from('students').select('id, full_name, student_no').order('student_no')),
        fetchAll(() => sb.from('student_aliases').select('student_id, alias')),
        fetchAll(() => sb.from('enrollments').select('student_id').eq('course_id', courseId)),
      ]);
      const coursesOf = new Map(); // دورات كل طالبة، لحالتها التلقائية (تحديث 050)
      for (const r of await fetchAll(() => sb.from('enrollments').select('id, student_id, course_id').order('id'))) coursesOf.set(r.student_id, [...(coursesOf.get(r.student_id) || []), r.course_id]);
      const statusFor = await joinStatus(courses.find(c => c.id === courseId));
      const enrolledIds = new Set(enrolled.map(r => r.student_id));
      defLevel = el.querySelector('#def-level').value;
      last = await lastLevels(courses.find(c => c.id === courseId));
      results = matchEntries(entries, students, aliases, enrolledIds).map(r => ({
        ...r,
        status: '',
        decision: r.kind === 'match' ? (r.alreadyEnrolled ? 'skip' : 'existing') : r.kind === 'new' ? 'new' : r.kind === 'dup' ? 'skip' : null,
        studentId: r.student?.id || null,
        autoStatus: s => PARTICIPATION[statusFor(coursesOf.get(s) || [])].label,
      }));
      results.forEach(r => autoLevel(r, courseId));
      results.enrolledIds = enrolledIds;
      drawPreview(courseId);
    } catch (err) { toastError(err); }
    finally { ev.target.disabled = false; }
  });

  function counts() {
    const c = { total: results.length, match: 0, new: 0, review: 0, dup: 0, enrolled: 0, unresolved: 0 };
    for (const r of results) {
      if (r.alreadyEnrolled) c.enrolled++;
      else c[r.kind]++;
      if (r.decision == null) c.unresolved++;
    }
    return c;
  }

  function rowDecisionHtml(r) {
    if (r.kind === 'review' && r.decision == null) {
      return `<div class="candidates">${r.candidates.map(c => `<div class="candidate">
          <button class="btn sm secondary" data-same="${c.student.id}">${icon('merge')} نفس الطالبة</button>
          <a href="#/student/${c.student.id}" target="_blank">${esc(c.student.full_name)}</a> <small class="muted">رقم ${c.student.student_no} · تشابه ${Math.round(c.score * 100)}%</small>
          ${results.enrolledIds.has(c.student.id) ? '<span class="badge grey">مسجلة في الدورة</span>' : ''}</div>`).join('')}
        <div><button class="btn sm ghost" data-different>${icon('user')} طالبة مختلفة (سجل جديد)</button></div></div>`;
    }
    let txt = '';
    if (r.decision === 'existing') { const s = r.student || r.candidates.find(c => c.student.id === r.studentId)?.student; txt = `<span class="badge ok">ربط بالسجل</span> <a href="#/student/${s.id}" target="_blank">${esc(s.full_name)}</a> <small>(${s.student_no})</small>`; }
    else if (r.decision === 'new') txt = '<span class="badge info">إنشاء سجل جديد</span>';
    else if (r.decision === 'skip') txt = `<span class="badge grey">لن تُضاف</span>${r.kind === 'dup' ? ` <small>(تكرار للسطر ${r.dupOf + 1})</small>` : r.alreadyEnrolled ? ' <small>(مسجلة مسبقًا)</small>' : ''}`;
    const canUndo = r.kind === 'review' || r.kind === 'dup' || (r.kind === 'match' && !r.alreadyEnrolled);
    return `${txt} ${canUndo ? `<button class="btn sm ghost" data-reset title="تغيير القرار">تغيير</button>` : ''}`;
  }

  function drawPreview(courseId) {
    const c = counts();
    const pv = el.querySelector('#preview');
    const course = courses.find(x => x.id === courseId);
    pv.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>معاينة القائمة قبل الاعتماد — ${esc(course.name)}</h2></div>
        <div class="stats">
          <div class="stat accent"><div class="label">إجمالي الأسماء المستوردة</div><div class="value">${c.total}</div></div>
          <div class="stat ok"><div class="label">مطابقات لسجلات سابقة</div><div class="value">${c.match}</div></div>
          <div class="stat"><div class="label">طالبات جديدات</div><div class="value">${c.new}</div></div>
          <div class="stat warn"><div class="label">تحتاج مراجعة</div><div class="value">${c.review}</div><div class="hint">لم يُحسم منها: ${c.unresolved}</div></div>
          <div class="stat"><div class="label">مكررة داخل القائمة</div><div class="value">${c.dup}</div></div>
          <div class="stat"><div class="label">مسجلة مسبقًا في الدورة</div><div class="value">${c.enrolled}</div></div>
        </div>
        ${c.unresolved ? `<div class="alert warn">يوجد ${c.unresolved} اسم يحتاج قرارك: اختاري «نفس الطالبة» لدمجه مع السجل الموجود، أو «طالبة مختلفة» لإنشاء سجل جديد.</div>` : '<div class="alert ok">تمت مراجعة جميع الأسماء. يمكنك الاعتماد.</div>'}
        <div class="table-wrap"><table>
          <thead><tr><th class="num">#</th><th>الاسم كما ورد</th><th>نتيجة المطابقة</th><th>القرار</th><th>المستوى الأولي</th><th>حالة المشاركة</th></tr></thead>
          <tbody>${results.map(r => `<tr class="import-row ${r.kind === 'review' ? 'review' : ''} ${r.kind === 'dup' ? 'dup' : ''} ${r.decision === 'skip' ? 'skip' : ''}" data-idx="${r.idx}">
            <td class="num">${r.idx + 1}</td><td><b>${esc(r.name)}</b>${r.phone ? `<br><small dir="ltr">${esc(r.phone)}</small>` : ''}</td>
            <td><span class="badge ${KIND[r.alreadyEnrolled ? 'enrolled' : r.kind].cls}">${KIND[r.alreadyEnrolled ? 'enrolled' : r.kind].label}</span></td>
            <td>${rowDecisionHtml(r)}</td>
            <td>${r.decision && r.decision !== 'skip' ? `<select class="inline-input" data-level>${options(levelsOf(courseId), r.level_id)}</select>` : '—'}</td>
            <td>${r.decision && r.decision !== 'skip' ? `<select class="inline-input" data-status><option value="">تلقائي (${r.decision === 'existing' ? r.autoStatus(r.studentId) : 'جديدة'})</option>${Object.entries(PARTICIPATION).filter(([k]) => k !== 'withdrawn').map(([k, v]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>` : '—'}</td>
          </tr>`).join('')}</tbody>
        </table></div>
        <div class="actions" style="margin-top:1rem">
          <button class="btn" id="commit" ${c.unresolved ? 'disabled' : ''}>${icon('check')} اعتماد القائمة وحفظها</button>
          <button class="btn ghost" id="cancel">إلغاء المعاينة</button>
        </div>
      </div>`;
    const body = pv.querySelector('tbody');
    body.addEventListener('click', e => {
      const tr = e.target.closest('tr[data-idx]'); if (!tr) return;
      const r = results[+tr.dataset.idx];
      const same = e.target.closest('[data-same]');
      if (same) {
        if (results.enrolledIds.has(same.dataset.same)) { r.decision = 'skip'; r.studentId = same.dataset.same; r.alreadyEnrolled = true; }
        else { r.decision = 'existing'; r.studentId = same.dataset.same; r.student = r.candidates.find(c => c.student.id === same.dataset.same).student; }
        r.alias = matchKey(r.name) !== matchKey(r.student?.full_name || '');
        if (results.some(o => o !== r && o.decision === 'existing' && o.studentId === r.studentId)) { toast('هذا السجل مختار لاسم آخر في القائمة نفسها؛ سيُتجاهل التكرار.', 'warn'); r.decision = 'skip'; }
      } else if (e.target.closest('[data-different]')) { r.decision = 'new'; r.studentId = null; }
      else if (e.target.closest('[data-reset]')) {
        if (r.kind === 'match') { r.decision = r.decision === 'existing' ? 'new' : 'existing'; r.studentId = r.decision === 'existing' ? r.student.id : null; }
        else if (r.kind === 'dup') r.decision = r.decision === 'skip' ? 'new' : 'skip';
        else { r.decision = null; r.alreadyEnrolled = false; }
      } else return;
      autoLevel(r, courseId);
      drawPreview(courseId);
    });
    body.addEventListener('change', e => {
      const tr = e.target.closest('tr[data-idx]'); const r = results[+tr.dataset.idx];
      if (e.target.matches('[data-level]')) { r.level_id = e.target.value; r.levelSet = true; }
      if (e.target.matches('[data-status]')) r.status = e.target.value;
    });
    pv.querySelector('#cancel').addEventListener('click', () => { results = []; pv.innerHTML = ''; });
    pv.querySelector('#commit').addEventListener('click', async ev => {
      const items = results.map(r => ({ name: r.decision === 'new' ? nameToSave(r.name) : r.name, action: r.decision, student_id: r.decision === 'existing' ? r.studentId : null,
        level_id: r.level_id, status: r.status || null, alias: !!r.alias, phone: r.decision === 'new' && r.phone && /^[0-9+]{5,20}$/.test(r.phone) ? r.phone : null }));
      const n = items.filter(i => i.action !== 'skip').length;
      if (!n) return toast('لا توجد أسماء للحفظ', 'warn');
      if (!(await confirmDialog(`اعتماد القائمة: تسجيل ${n} طالبة في «${course.name}» (منهن ${items.filter(i => i.action === 'new').length} سجل جديد)؟`, { confirmText: 'اعتماد وحفظ' }))) return;
      ev.target.disabled = true;
      try {
        const res = await rpc('commit_import', { p_course: courseId, p_items: items, p_source: tab === 'file' ? 'ملف' : 'لصق/كتابة' });
        pv.innerHTML = `<div class="card"><div class="alert ok">تم اعتماد القائمة بنجاح: ${res.new} سجل جديد، ${res.matched} طالبة مطابقة لسجلات سابقة، ${res.skipped} اسم لم يُضف.</div>
          <a class="btn" href="#/course/${courseId}">فتح صفحة الدورة</a></div>`;
        el.querySelector('#names').value = '';
        toast('تم حفظ القائمة');
      } catch (err) { toastError(err); ev.target.disabled = false; }
    });
  }
}
