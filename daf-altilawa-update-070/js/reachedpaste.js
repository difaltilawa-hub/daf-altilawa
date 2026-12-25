// لصق قائمة «أين وصلت الطالبات» دفعة واحدة، من صفحة الدورة أو صفحة المعلمة (تحديث 069)
import { sb, run, fetchAll, getCourses } from './db.js';
import { esc, modal, toast, toastError, confirmDialog, debounce, arCompare } from './ui.js';
import { icon } from './icons.js';
import { normalizeName, plainName } from './normalize.js';
import { prevReachedMap } from './reached.js';
import { readTableFile } from './xlsx.js';
import { parseReached, placeProblem } from './reachedparse.js';

const drafts = new Map(); // ما لُصق ولم يُحفظ يبقى إن أُغلقت النافذة بالخطأ
const optional = q => q.catch(() => []);
const women = n => n === 1 ? 'طالبة واحدة' : n === 2 ? 'طالبتان' : n >= 3 && n <= 10 ? `${n} طالبات` : `${n} طالبة`;

/** كل طالبات الدورة (للإدارة) */
export async function openCourseReached(course, onSaved) {
  const [enr, periods, reached] = await Promise.all([
    fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, student_no, participation_status').eq('course_id', course.id).order('student_id')),
    fetchAll(() => sb.from('teacher_periods').select('id, teacher_id, sort_order').eq('course_id', course.id).order('id')),
    fetchAll(() => sb.from('course_reached').select('student_id, reached').eq('course_id', course.id).order('student_id')),
  ]);
  if (!enr.length) return toast('لا توجد طالبات مسجلات في هذه الدورة بعد', 'warn');
  // معلمة كل طالبة: صاحبة آخر فترة لها في الدورة
  const teacherOf = new Map(), pos = new Map(periods.map(p => [p.id, p])), ids = periods.map(p => p.id);
  for (let i = 0; i < ids.length; i += 100) for (const r of await fetchAll(() => sb.from('period_students').select('id, student_id, period_id').in('period_id', ids.slice(i, i + 100)).order('id'))) {
    const p = pos.get(r.period_id), cur = teacherOf.get(r.student_id); if (!cur || (p.sort_order || 0) >= (cur.sort_order || 0)) teacherOf.set(r.student_id, p);
  }
  return openReachedPaste({ course, students: enr, reached: new Map(reached.map(r => [r.student_id, r.reached])), teacherOf: sid => teacherOf.get(sid)?.teacher_id || null, onSaved });
}

/** students: [{student_id, full_name, student_no, participation_status}]، reached: Map(student_id → المكتوب الآن) */
export async function openReachedPaste({ course, students, reached, teacherOf, onSaved, scope = '', courseWide = true }) {
  const list = students.map(s => ({ ...s, full_name: plainName(s.full_name) })).sort((a, b) => arCompare(a.full_name, b.full_name));
  const byId = new Map(list.map(s => [s.student_id, s])), key = `${course.id}|${scope}`;
  const [courses, aliases] = await Promise.all([getCourses(), optional(fetchAll(() => sb.from('student_aliases').select('id, student_id, alias').order('id')))]);
  const prev = await prevReachedMap(courses, course, list.map(s => s.student_id));
  const m = modal({ title: `🏁 أين وصلت الطالبات — ${course.name}${scope ? ' — ' + scope : ''}`, wide: true, body: '<div id="rp"></div>', foot: '<span id="rp-foot" style="display:contents"></span><button class="btn ghost" data-close>إغلاق</button>' });
  const box = m.el.querySelector('#rp'), foot = m.el.querySelector('#rp-foot');

  // تعديل المكتوب بعد الحفظ: كل طالبات الدورة وخانة لكل واحدة
  const tabs = on => !courseWide ? '' : `<div class="tabs"><button type="button" class="${on === 'paste' ? 'active' : ''}" data-tab="paste">لصق قائمة</button><button type="button" class="${on === 'edit' ? 'active' : ''}" data-tab="edit">تعديل المكتوب</button></div>`;
  const bindTabs = () => box.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', async () => {
    if (b.classList.contains('active')) return;
    if (b.dataset.tab === 'paste' && edited.size && !(await confirmDialog(`${women(edited.size)} عدّلتِ لها ولم تحفظي. ترك التعديل؟`, { confirmText: 'نعم، اتركيه' }))) return;
    edited.clear(); (b.dataset.tab === 'edit' ? edit : write)();
  }));
  const edited = new Map(); // student_id → النص الجديد
  function edit() {
    box.innerHTML = `${tabs('edit')}<div class="filters"><div class="grow"><label>بحث</label><input type="search" id="re-q" placeholder="اسم الطالبة"></div>
      <div><label>العرض</label><select id="re-f"><option value="">كل الطالبات</option><option value="no">لم يُكتب لها</option><option value="yes">مكتوب لها</option></select></div></div>
      <div class="table-wrap"><table><thead><tr><th>الطالبة</th><th>أين وصلت</th></tr></thead><tbody id="re-rows">${list.map(s => `<tr data-sid="${s.student_id}"><td><b>${esc(s.full_name)}</b>${s.participation_status === 'withdrawn' ? ' <span class="badge err">منسحبة</span>' : ''}</td><td><input class="inline-input" data-edit maxlength="300" style="min-width:170px" aria-label="أين وصلت ${esc(s.full_name)}" value="${esc(reached.get(s.student_id) || '')}"></td></tr>`).join('')}</tbody></table></div>`;
    foot.innerHTML = `<button class="btn" id="re-save"></button>`; bindTabs();
    const count = () => { const b = foot.querySelector('#re-save'); b.innerHTML = `${icon('check')} حفظ التعديل (${edited.size})`; b.disabled = !edited.size; }; count();
    const show = () => { const q = normalizeName(box.querySelector('#re-q').value), f = box.querySelector('#re-f').value;
      box.querySelectorAll('#re-rows tr').forEach(t => { const s = byId.get(t.dataset.sid), h = reached.has(s.student_id); t.hidden = !((!q || normalizeName(s.full_name).includes(q)) && (!f || (f === 'yes') === h)); }); };
    box.querySelector('#re-q').addEventListener('input', debounce(show, 200)); box.querySelector('#re-f').addEventListener('change', show);
    box.querySelector('#re-rows').addEventListener('input', e => { const sid = e.target.closest('tr').dataset.sid, v = e.target.value.trim(); if (v === (reached.get(sid) || '')) edited.delete(sid); else edited.set(sid, v); count(); });
    foot.querySelector('#re-save').addEventListener('click', async ev => {
      const n = edited.size; ev.target.closest('button').disabled = true;
      try { await store([...edited]); edited.clear(); toast(`تم حفظ التعديل: ${women(n)}`); onSaved?.(); } catch (err) { toastError(err); }
      count();
    });
  }
  /** changes: [[student_id, النص]]، والنص الفارغ يحذف المكتوب */
  async function store(changes) {
    const set = changes.filter(x => x[1]).map(([sid, v]) => ({ student_id: sid, course_id: course.id, reached: v, teacher_id: teacherOf(sid) })), del = changes.filter(x => !x[1]).map(x => x[0]);
    for (let i = 0; i < set.length; i += 200) { const part = set.slice(i, i + 200); await run(sb.from('course_reached').upsert(part, { onConflict: 'student_id,course_id' })); part.forEach(x => reached.set(x.student_id, x.reached)); }
    for (let i = 0; i < del.length; i += 100) { const part = del.slice(i, i + 100); await run(sb.from('course_reached').delete().eq('course_id', course.id).in('student_id', part)); part.forEach(x => reached.delete(x)); }
  }

  function write() {
    box.innerHTML = `${tabs('paste')}<div class="alert">الصقي القائمة كما هي من الواتساب: كل طالبة في سطر، وبعد اسمها أين وصلت. لا يُحفظ شيء قبل أن تراجعيه.</div>
      <textarea id="rp-text" rows="12" style="width:100%" placeholder="١. اسم الطالبة: البقرة آية (٢٠٠)&#10;٢. اسم الطالبة: سورة التين آية ٥">${esc(drafts.get(key) || '')}</textarea>
      <div class="field" style="margin-top:.8rem"><label>أو أرفقي ملفًا (Excel أو CSV أو نص)</label><input type="file" id="rp-file" accept=".xlsx,.csv,.txt,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>
      <small class="muted">المسجل الآن: ${list.filter(s => reached.has(s.student_id)).length} من ${list.length}</small>`;
    foot.innerHTML = `<button class="btn" id="rp-go">${icon('search')} مراجعة القائمة</button>`;
    bindTabs();
    const ta = box.querySelector('#rp-text');
    ta.addEventListener('input', () => drafts.set(key, ta.value));
    box.querySelector('#rp-file').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const text = /\.txt$/i.test(f.name) ? await f.text() : (await readTableFile(f)).filter(r => r.some(c => String(c ?? '').trim())).map(r => r.map(c => String(c ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
        ta.value = (ta.value.trim() ? ta.value.trimEnd() + '\n' : '') + text; drafts.set(key, ta.value); toast('تمت قراءة الملف، اضغطي «مراجعة القائمة»');
      } catch (err) { toastError(err); }
      e.target.value = '';
    });
    foot.querySelector('#rp-go').addEventListener('click', () => {
      const res = parseReached(ta.value, list, aliases);
      if (!res.rows.length) return toast('لم أجد أسماء طالبات في النص', 'warn');
      review(res);
    });
  }

  function review({ rows, unread, headNo }) {
    // من لم يُكتب لها مكان: تختار الإدارة أن تأخذ آخر مكان من دورة سابقة أو تتركها فارغة، ولا يُؤخذ شيء تلقائيًا
    const fill = r => { r.from = ''; r.value = r.place; r.bad = r.place ? placeProblem(r.place) : ''; r.on = !!(r.sid && r.place && !r.bad); };
    const canPrev = r => !!r.sid && !r.value.trim() && prev.has(r.sid);
    const takePrev = r => { const p = prev.get(r.sid); r.value = p.reached; r.from = p.course_name; r.bad = ''; r.on = true; settle(r); return [r, ...twins(r)]; };
    rows.forEach((r, i) => { r.i = i; r.asked = !r.sid; fill(r); });
    // الاسم نفسه مرتين: المكان نفسه يُحفظ مرة، والمكان المختلف تختار منه
    const twins = r => r.sid ? rows.filter(x => x !== r && x.sid === r.sid) : [];
    const settle = r => { const t = twins(r); if (!t.length || !r.on) return; if (t.some(x => x.value !== r.value && x.value)) { r.on = false; t.forEach(x => { x.on = false; }); } else t.forEach(x => { x.on = false; }); };
    rows.forEach(settle);

    const opt = s => `<option value="${s.student_id}">${esc(s.full_name)} — ${s.student_no}${s.participation_status === 'withdrawn' ? ' (منسحبة)' : ''}</option>`;
    const choose = r => `<select class="inline-input" data-choose aria-label="الطالبة المقصودة: ${esc(r.name)}"><option value="">— اختاري الطالبة —</option>${r.near.length ? `<optgroup label="الأقرب لهذا الاسم">${r.near.map(x => opt(byId.get(x))).join('')}</optgroup>` : ''}</select>`;
    // بقية الأسماء تُضاف عند ظهور السطر، حتى لا تثقل الصفحة مع القوائم الكبيرة
    const fillSelect = sel => { const r = rows[+sel.closest('tr').dataset.i], near = new Set(r.near), rest = list.filter(s => !near.has(s.student_id)); sel.insertAdjacentHTML('beforeend', `<optgroup label="${near.size ? 'بقية' : 'كل'} الطالبات">${rest.map(opt).join('')}</optgroup>`); };
    const warn = r => {
      const b = (c, t) => `<span class="badge ${c}">${t}</span>`, out = [], old = r.sid && reached.get(r.sid);
      if (!r.sid) out.push(b('warn', r.sure ? `هل هي: ${esc(byId.get(r.near[0]).full_name)}؟` : r.near.length ? 'اختاري الطالبة' : 'الاسم غير موجود — اختاريها إن كانت مسجلة'));
      const t = twins(r); if (t.length) out.push(b('warn', t.every(x => x.value === r.value) ? 'مكررة في القائمة' : '⚠ مكتوبة مرتين، حددي الصحيح'));
      if (r.note) out.push(b(r.out ? 'err' : 'grey', esc(r.note)));
      if (r.bad) out.push(b('warn', `⚠ ${esc(r.bad)}`));
      if (r.from) out.push(b('info', `من ${esc(r.from)}`));
      if (canPrev(r)) { const p = prev.get(r.sid); out.push(`<button type="button" class="btn sm ghost" data-prev style="white-space:normal;text-align:start">أخذ آخر مكان لها: ${esc(p.reached)} (${esc(p.course_name)})</button>`); }
      else if (r.sid && !r.value.trim()) out.push(b('grey', 'ليس لها مكان في دورة سابقة'));
      if (old && r.value) out.push(old === r.value ? b('ok', 'محفوظة من قبل') : `<small>المكتوب الآن: ${esc(old)}</small>`);
      return out.join(' ');
    };
    const rowHtml = r => `<tr data-i="${r.i}"><td><input type="checkbox" data-pick aria-label="حفظ ${esc(r.name)}"></td>
      <td>${r.asked ? `${esc(r.name)}<br>${choose(r)}` : `<b>${esc(byId.get(r.sid).full_name)}</b>`}</td>
      <td><input class="inline-input" data-place maxlength="300" aria-label="أين وصلت" style="min-width:150px"></td><td data-warn></td></tr>`;
    const table = l => `<div class="table-wrap"><table><thead><tr><th></th><th>الطالبة</th><th>أين وصلت</th><th></th></tr></thead><tbody>${l.map(rowHtml).join('')}</tbody></table></div>`;
    const ask = rows.filter(r => r.asked), sure = ask.filter(r => r.sure), empty = rows.filter(r => !r.asked && !r.place), unclear = rows.filter(r => !r.asked && r.bad), check = rows.filter(r => !r.asked && r.place && !r.bad && !r.on), ready = rows.filter(r => !r.asked && r.on);
    const section = (id, title, body) => `<h4 id="${id}" style="margin:1.1rem 0 .5rem">${title}</h4>${body}`;
    box.innerHTML = `${headNo && courseWide && headNo !== course.course_no ? `<div class="alert err">⚠ عنوان القائمة فيه رقم ${headNo}، وأنتِ الآن في ${esc(course.name)} (رقم ${course.course_no}). تأكدي أنها الدورة الصحيحة.</div>` : ''}
      <div id="rp-sum" class="alert ok"></div>
      ${ask.length ? section('rp-ask', `أسماء تحتاج اختيارك (${ask.length})`, (sure.length ? `<button class="btn sm secondary" id="rp-sure" style="margin-bottom:.6rem">${icon('check')} اعتماد الأسماء القريبة المقترحة (${sure.length})</button>` : '') + table(ask)) : ''}
      ${unclear.length ? section('rp-bad', `أين وصلت غير واضح (${unclear.length})`, `<div class="muted" style="margin-bottom:.6rem">عدّلي المكان في خانته، أو ضعي علامة ✓ أمامها إذا كان صحيحًا.</div>` + table(unclear)) : ''}
      ${empty.length ? section('rp-empty', `لم يُكتب أين وصلت (${empty.length})`, `<div class="muted" style="margin-bottom:.6rem">اختاري لكل طالبة: أخذ آخر مكان وصلته في الدورات السابقة، أو كتابته، أو تركه فارغًا.</div>${empty.some(canPrev) ? `<button class="btn sm secondary" id="rp-prev" style="margin-bottom:.6rem">أخذ آخر مكان من الدورات السابقة لهن كلهن (${empty.filter(canPrev).length})</button>` : ''}` + table(empty)) : ''}
      ${check.length ? section('rp-check', `مكتوبة مرتين، حددي الصحيح (${check.length})`, table(check)) : ''}
      ${ready.length ? section('rp-ready', `صحيحة وجاهزة للحفظ (${ready.length})`, table(ready)) : ''}
      ${unread.length ? `<details style="margin-top:1rem"><summary style="cursor:pointer">أسطر لم أتعرف على طالبة فيها (${unread.length})</summary><ul>${unread.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
      <details id="rp-miss" style="margin-top:1rem"></details>`;
    foot.innerHTML = `<button class="btn" id="rp-save"></button><button class="btn secondary" id="rp-back">رجوع للقائمة</button>`;
    m.el.querySelector('.modal-body').scrollTop = 0;

    const trOf = new Map([...box.querySelectorAll('tr[data-i]')].map(t => [+t.dataset.i, t]));
    const drawRow = r => { const tr = trOf.get(r.i), pick = tr.querySelector('[data-pick]'), pl = tr.querySelector('[data-place]'), sel = tr.querySelector('[data-choose]');
      pick.checked = r.on; pick.disabled = !r.sid || !r.value; if (pl.value !== r.value) pl.value = r.value; if (sel && sel.value !== r.sid) sel.value = r.sid; tr.style.background = !r.on && (!r.sid || !r.value.trim() || r.bad || twins(r).length) && !twins(r).some(x => x.on) ? 'var(--warn-bg)' : ''; tr.querySelector('[data-warn]').innerHTML = warn(r); };
    const isNew = r => r.on && reached.get(r.sid) !== r.value;
    const totals = () => {
      const on = rows.filter(isNew), left = [...trOf.values()].filter(t => t.style.background).length, change = on.filter(r => reached.has(r.sid)).length, named = new Set(rows.map(r => r.sid)), miss = list.filter(s => !named.has(s.student_id));
      box.querySelector('#rp-sum').innerHTML = `في القائمة ${women(rows.length)}. سيُحفظ: <b>${on.length}</b>${left ? `، وتحتاج انتباهك: <b>${left}</b> (اللون الأصفر). ما تتركينه منها لا يُحفظ ولا يوقف البقية` : ''}${change ? `، منها ${change} يتغير المكتوب لها سابقًا` : ''}.`;
      const b = foot.querySelector('#rp-save'); b.innerHTML = `${icon('check')} حفظ (${on.length})`; b.disabled = !on.length;
      const d = box.querySelector('#rp-miss'); d.hidden = !miss.length;
      d.innerHTML = `<summary style="cursor:pointer">طالبات لم تُذكر أسماؤهن في القائمة (${miss.length})</summary><div style="display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.6rem">${miss.map(s => `<span class="badge ${reached.has(s.student_id) ? 'ok' : 'grey'}">${esc(s.full_name)}${reached.has(s.student_id) ? ' ✓' : ''}</span>`).join('')}</div>`;
    };
    const redraw = l => { new Set(l).forEach(drawRow); totals(); };
    redraw(rows);
    const lazy = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { lazy.unobserve(e.target); fillSelect(e.target); } }), { root: m.el.querySelector('.modal-body'), rootMargin: '400px' });
    box.querySelectorAll('[data-choose]').forEach(s => lazy.observe(s));

    const pickStudent = (r, sid) => { const before = twins(r); r.sid = sid; fill(r); settle(r); return [r, ...before, ...twins(r)]; };
    box.querySelector('#rp-sure')?.addEventListener('click', e => { redraw(sure.filter(r => !r.sid).flatMap(r => pickStudent(r, r.near[0]))); e.target.closest('button').disabled = true; });
    box.querySelector('#rp-prev')?.addEventListener('click', e => { redraw(empty.filter(canPrev).flatMap(takePrev)); e.target.closest('button').disabled = true; });
    box.onclick = e => { const b = e.target.closest('[data-prev]'); if (b) redraw(takePrev(rows[+b.closest('tr').dataset.i])); };
    const onTable = e => {
      const tr = e.target.closest('tr[data-i]'); if (!tr) return; const r = rows[+tr.dataset.i];
      if (e.target.matches('[data-choose]') && e.type === 'change') redraw(pickStudent(r, e.target.value));
      else if (e.target.matches('[data-pick]') && e.type === 'change') { r.on = e.target.checked; if (r.on) twins(r).forEach(x => { x.on = false; }); redraw([r, ...twins(r)]); }
      else if (e.target.matches('[data-place]') && e.type === 'input') { r.value = e.target.value; r.from = ''; r.bad = r.value.trim() ? placeProblem(r.value) : ''; const v = r.value.trim(); r.on = !!(r.sid && v); if (r.on) twins(r).forEach(x => { x.on = false; }); redraw([r, ...twins(r)]); }
    };
    box.oninput = onTable; box.onchange = onTable;
    foot.querySelector('#rp-back').addEventListener('click', () => { lazy.disconnect(); box.oninput = box.onchange = box.onclick = null; write(); });
    foot.querySelector('#rp-save').addEventListener('click', async ev => {
      const data = rows.filter(isNew).map(r => [r.sid, r.value.trim()]);
      ev.target.closest('button').disabled = true;
      try {
        await store(data);
        drafts.delete(key); toast(`تم حفظ أين وصلت: ${women(data.length)}`); m.close(); onSaved?.();
      } catch (err) { toastError(err); redraw(rows); } // ما حُفظ قبل الخطأ يظهر «محفوظة من قبل»، والبقية تُحفظ بضغطة أخرى
    });
  }
  write();
  return m;
}
