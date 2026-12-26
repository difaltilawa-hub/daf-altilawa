// الإعدادات ← «ما تراه الطالبة» (تحديث 051): لكل دورة، أو لعدة دورات معًا، مع معاينة قبل الحفظ
import { sb, run, rpc, fetchAll, getCourses } from '../db.js';
import { esc, modal, options, toast, toastError, emptyState, courseBadge, arCompare } from '../ui.js';
import { icon } from '../icons.js';
import { TEACHER_VIEW, VIEW_ITEMS, fullView, hiddenNames, loadViews } from '../studentview.js';
import { plainName } from '../normalize.js';
import { studentPreviewHtml } from './profile.js';

export async function studentViewPane(el) {
  const [courses, views] = await Promise.all([getCourses(), loadViews()]);
  const p = document.createElement('div'); el.innerHTML = ''; el.appendChild(p);
  if (!views) { p.innerHTML = '<div class="alert warn">نفّذي ملف <b>051_student_view_teacher_sync.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.</div>'; return; }
  const list = [...courses].reverse(), picked = new Set();
  const rest = v => { const off = VIEW_ITEMS.filter(([k]) => !v[k]).map(x => x[2]); return !off.length ? 'كلها تظهر' : off.length === VIEW_ITEMS.length ? 'كلها مخفية' : 'مخفي: ' + off.join('، '); };
  const cells = v => `<td><span class="badge ${TEACHER_VIEW[v.teacher][3]}">${TEACHER_VIEW[v.teacher][2]}</span></td><td>${v.group ? '<span class="badge ok">تظهر</span>' : '<span class="badge grey">مخفية</span>'}</td><td><small>${rest(v)}</small></td>`;
  const draw = () => {
    p.innerHTML = `<div class="card"><h2>👁️ ما تراه الطالبة في صفحتها</h2>
      <div class="alert">كل الدورات، الجديدة والسابقة، يظهر فيها كل شيء تلقائيًا. وإذا تبغين تخفين شيئًا في دورة اضغطي «تعديل»، أو علّمي أكثر من دورة وعدّليها مرة وحدة.</div>
      ${list.length ? `<div style="display:flex;gap:.6rem;flex-wrap:wrap;margin:.2rem 0 1rem"><button class="btn sm ghost" data-all>${picked.size === list.length ? 'إلغاء التحديد' : 'تحديد كل الدورات'}</button><button class="btn sm" data-many ${picked.size ? '' : 'disabled'}>${icon('edit')} تعديل الدورات المحددة (${picked.size})</button></div>
      <div class="table-wrap"><table id="sv-list"><thead><tr><th></th><th>الدورة</th><th>المعلمة</th><th>المجموعة</th><th>باقي البيانات</th><th></th></tr></thead><tbody>
        ${list.map(c => `<tr data-c="${c.id}"><td><input type="checkbox" data-pick ${picked.has(c.id) ? 'checked' : ''} aria-label="${esc('تحديد ' + c.name)}"></td><td><b>${esc(c.name)}</b> ${courseBadge(c.status)}</td>${cells(fullView(views.get(c.id)))}<td><button class="btn sm secondary" data-edit>${icon('edit')} تعديل</button></td></tr>`).join('')}
        <tr style="background:var(--rose-50)"><td>🆕</td><td><b>أي دورة جديدة</b></td>${cells(fullView())}<td><small class="muted">تلقائي</small></td></tr></tbody></table></div>` : emptyState('لا توجد دورات بعد', 'calendar')}</div>`;
  };
  draw();
  p.addEventListener('change', e => { const x = e.target.closest('[data-pick]'); if (!x) return; const id = x.closest('[data-c]').dataset.c; x.checked ? picked.add(id) : picked.delete(id); draw(); p.querySelector(`[data-c="${id}"] [data-pick]`).focus({ preventScroll: true }); });
  p.addEventListener('click', e => {
    if (e.target.closest('[data-all]')) { const all = picked.size === list.length; picked.clear(); if (!all) list.forEach(c => picked.add(c.id)); return draw(); }
    if (e.target.closest('[data-many]')) return edit(list.filter(c => picked.has(c.id)));
    const b = e.target.closest('[data-edit]'); if (b) edit([list.find(c => c.id === b.closest('[data-c]').dataset.c)]);
  });

  function edit(cs) {
    const v = fullView(views.get(cs[0].id)), many = cs.length > 1, mixed = many && cs.some(c => JSON.stringify(Object.entries(fullView(views.get(c.id))).sort()) !== JSON.stringify(Object.entries(v).sort()));
    const opt = (attrs, t, s) => `<label class="cs-opt" style="margin:0"><input ${attrs}> <span><b>${t}</b><small>${s}</small></span></label>`;
    const m = modal({ title: 'ما تراه الطالبة: ' + (many ? `${cs.length} دورات` : cs[0].name), wide: true,
      body: `<div id="sv-form">
        ${many ? `<div class="alert ${mixed ? 'warn' : ''}">سيُحفظ نفس الاختيار لكل من: <b>${cs.map(c => esc(c.name)).join('، ')}</b>.${mixed ? ' إعداداتها الحالية مختلفة، والمعروض هنا إعداد أولها.' : ''}</div>` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:.6rem;flex-wrap:wrap;margin-bottom:.8rem"><span class="muted">شيلي العلامة عن أي شيء ما تبغينه يظهر للطالبة.</span><button type="button" class="btn sm ghost" data-show-all>إظهار الكل</button></div>
        <h3>🌷 معلمتها في الدورة</h3><div style="display:grid;gap:.55rem;margin-bottom:1.1rem">${Object.entries(TEACHER_VIEW).map(([k, [t, s]]) => opt(`type="radio" name="sv-t" value="${k}" ${v.teacher === k ? 'checked' : ''}`, t, s)).join('')}
          ${opt(`type="checkbox" data-k="wnotes" ${v.wnotes ? 'checked' : ''}`, '✍️ الملاحظات المكتوبة بجانب كل لقاء', 'مخفية تلقائيًا. إذا فعّلتيها تقرأ الطالبة كل ما كتبته المعلمة، حتى القديم')}</div>
        <h3>🌸 مجموعتها</h3><div style="margin-bottom:1.1rem">${opt(`type="checkbox" data-k="group" ${v.group ? 'checked' : ''}`, 'اسم المجموعة', 'تشوف اسم المجموعة اللي كانت فيها')}</div>
        <h3>باقي بيانات الدورة</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:.55rem;margin-bottom:1.1rem">${VIEW_ITEMS.map(([k, ic, t, s]) => opt(`type="checkbox" data-k="${k}" ${v[k] ? 'checked' : ''}`, `${ic} ${t}`, s)).join('')}</div>
        <h3>الخانات اللي ما لها بيانات</h3>${opt(`type="checkbox" data-k="hide_empty" ${v.hide_empty ? 'checked' : ''}`, '🙈 إخفاء الخانات الفارغة تلقائيًا', 'إذا ما عندنا بيانات لطالبة في خانة، ما تظهر لها الخانة بدل ما تطلع فاضية')}
        <div class="alert ok" id="sv-sum" style="margin:1.1rem 0 0"></div></div>`,
      foot: '<button class="btn" data-save>حفظ</button><button class="btn secondary" data-preview>👁️ معاينة صفحة الطالبة</button><button class="btn ghost" data-close>إلغاء</button>' });
    const f = m.el.querySelector('#sv-form');
    const read = () => ({ teacher: f.querySelector('[name=sv-t]:checked').value, ...Object.fromEntries([...f.querySelectorAll('[data-k]')].map(x => [x.dataset.k, x.checked])) });
    const sum = () => { const off = hiddenNames(read()); f.querySelector('#sv-sum').innerHTML = `<b>النتيجة:</b> ${off.length ? `ما يظهر للطالبة: ${off.join('، ')}. والباقي يظهر لها.` : 'يظهر للطالبة كل شيء.'}${read().teacher === 'full' && !read().wnotes ? ' الملاحظات المكتوبة بجانب اللقاءات مخفية.' : ''}`; };
    sum(); f.addEventListener('change', sum);
    f.querySelector('[data-show-all]').onclick = () => { f.querySelector('[value=full]').checked = true; f.querySelectorAll('[data-k]:not([data-k=wnotes])').forEach(x => { x.checked = true; }); sum(); };
    m.el.querySelector('[data-save]').onclick = async e => {
      const b = e.currentTarget, view = read(); b.disabled = true;
      try {
        await run(sb.from('course_student_view').upsert(cs.map(c => ({ course_id: c.id, view, updated_at: new Date().toISOString() })), { onConflict: 'course_id' }));
        cs.forEach(c => views.set(c.id, view)); picked.clear(); m.close(); toast('تم الحفظ، ويظهر للطالبات من الآن'); draw();
      } catch (err) { toastError(err); b.disabled = false; }
    };
    m.el.querySelector('[data-preview]').onclick = () => preview(cs, read()).catch(toastError);
  }

  /** نفس ما يصل للطالبة، بالاختيار الحالي قبل حفظه */
  async function preview(cs, view) {
    const m = modal({ title: '👁️ معاينة صفحة الطالبة', wide: true, foot: null, body: `<div class="filters">${cs.length > 1 ? `<div><label>الدورة</label><select id="pv-c">${options(cs, cs[0].id)}</select></div>` : ''}<div class="grow"><label>الطالبة</label><select id="pv-s"></select></div></div><div id="pv-out"><div class="loader"></div></div>` });
    const cSel = m.el.querySelector('#pv-c'), sSel = m.el.querySelector('#pv-s'), out = m.el.querySelector('#pv-out'); let turn = 0;
    const cid = () => cSel ? cSel.value : cs[0].id;
    const show = async () => {
      const t = ++turn; if (!sSel.value) { out.innerHTML = emptyState('لا توجد طالبات في هذه الدورة', 'users'); return; }
      out.innerHTML = '<div class="loader"></div>';
      try { const d = await rpc('student_view_preview', { p_student: sSel.value, p_course: cid(), p_view: view }); if (t === turn) out.innerHTML = studentPreviewHtml(d, cid()); } catch (e) { if (t === turn) out.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
    };
    const load = async () => { const c = cid(), rows = await fetchAll(() => sb.from('v_enrollments').select('student_id, full_name').eq('course_id', c).order('student_id')); if (c !== cid()) return;
      sSel.innerHTML = rows.sort((a, b) => arCompare(a.full_name, b.full_name)).map(r => `<option value="${r.student_id}">${esc(plainName(r.full_name))}</option>`).join(''); await show(); };
    sSel.onchange = show; if (cSel) cSel.onchange = () => load().catch(toastError);
    await load();
  }
}
