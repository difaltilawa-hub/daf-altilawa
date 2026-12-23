// توزيع طالبات الدورة بالتساوي على مجموعات المشرفات حسب الترتيب الأبجدي (تحديث 053).
// للإدارة فقط، ولا يتغير شيء إلا بعد المعاينة والضغط على «اعتماد التوزيع».
import { sb, run, rpc, fetchAll, isAdmin } from './db.js';
import { esc, modal, options, toast, toastError, arCompare, confirmDialog } from './ui.js';
import { icon } from './icons.js';
import { matchKey, plainName } from './normalize.js';
import { isWithdrawn } from './withdrawn.js';
import { resetMissing } from './missing.js';
import { studentsText } from './bycourse.js';

const ORD = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة'];
const usable = (groups, courseId) => groups.filter(g => g.course_id === courseId && g.kind !== 'absence' && g.is_active);

/** أعداد متساوية قدر الإمكان، والزيادة للمجموعات الأولى: (10، 3) ← [4، 3، 3] */
export const evenSizes = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));

/**
 * people: [{ sid, name, now: معرّف مجموعتها الحالية أو null }] مرتبات أبجديًا، order: معرّفات المجموعات بالترتيب.
 * all: الكل من جديد أبجديًا. new: من ليس لها مجموعة فقط، كل واحدة للمجموعة الأقل عددًا.
 * النتيجة: Map(المجموعة ← الطالبات)
 */
export function planGroups(people, order, mode) {
  const out = new Map(order.map(g => [g, []]));
  if (mode === 'new') {
    for (const p of people) if (p.now) { if (!out.has(p.now)) out.set(p.now, []); out.get(p.now).push(p); }
    for (const p of people) if (!p.now) { const g = order.reduce((a, b) => out.get(b).length < out.get(a).length ? b : a); out.get(g).push(p); }
    return out;
  }
  let at = 0; evenSizes(people.length, order.length).forEach((n, i) => { out.set(order[i], people.slice(at, at + n)); at += n; });
  return out;
}

/** زر التوزيع لدورة. يظهر للإدارة فقط، واسمه «إعادة توزيع» بعد أول توزيع */
export const distributeBtn = (groups, courseId, cls = 'btn sm secondary') => { const gs = usable(groups, courseId);
  return !isAdmin() || !gs.length ? '' : `<button class="${cls}" data-distribute="${courseId}">${gs.some(g => g.students_count) ? '🔄 إعادة توزيع الطالبات' : '👥 توزيع الطالبات بالتساوي'}</button>`; };

/** groups من loadGroups، وmembers من loadMembers */
export async function openDistribute(course, groups, members, onDone) {
  if (!isAdmin()) return;
  const gs = usable(groups, course.id).sort((a, b) => arCompare(a.name, b.name)), ids = gs.map(g => g.id);
  const [enr, rows] = await Promise.all([
    fetchAll(() => sb.from('v_enrollments').select('student_id, full_name, participation_status').eq('course_id', course.id).order('student_id')),
    fetchAll(() => sb.from('sup_students').select('id, group_id, student_id, norm_name').in('group_id', ids).order('id'))]);
  const bySid = new Map(), byName = new Map(), twice = new Set(); for (const r of rows) { if (r.student_id && bySid.has(r.student_id)) twice.add(r.student_id); r.student_id ? bySid.set(r.student_id, r.group_id) : byName.set(r.norm_name, r.group_id); }
  const people = enr.filter(e => !isWithdrawn(e)).map(e => { const name = plainName(e.full_name), key = matchKey(name); return { sid: e.student_id, name, key, now: bySid.get(e.student_id) || byName.get(key) || null }; }).sort((a, b) => arCompare(a.name, b.name));
  if (!people.length) return toast('لا توجد طالبات في هذه الدورة بعد. أضيفي الأسماء أولًا، ثم وزّعيهن.', 'warn', 6000);
  const placed = people.filter(p => p.now).length, fresh = people.length - placed;
  // المجموعات التي وُزّعت من قبل تبقى بترتيبها: الأبجدي حسب أول اسم فيها
  const firstAt = id => { const i = people.findIndex(p => p.now === id); return i < 0 ? Infinity : i; };
  const st = { mode: 'all', order: [...ids].sort((a, b) => (firstAt(a) - firstAt(b)) || 0) };
  const label = g => { const m = (members.get(g.id) || []).map(u => u.name).join('، ') || g.members; return `${g.name} — ${m ? 'المشرفة: ' + m : 'بدون مشرفة'}`; };
  const nameOf = id => gs.find(g => g.id === id)?.name || '';
  const m = modal({
    title: `${placed ? '🔄 إعادة توزيع' : '👥 توزيع'} طالبات ${course.name}`, wide: true,
    body: `<div id="ds"></div>`,
    foot: `<button class="btn" id="ds-go">${icon('check')} اعتماد التوزيع</button><button class="btn ghost" data-close>إلغاء</button>`,
  });
  const box = m.el.querySelector('#ds'), go = m.el.querySelector('#ds-go');
  let plan, moving;
  function draw() {
    plan = planGroups(people, st.order, st.mode);
    moving = [...plan].flatMap(([g, l]) => l.filter(p => p.now !== g).map(p => ({ p, g })));
    const moved = moving.filter(x => x.p.now).length;
    box.innerHTML = `<div class="alert">${studentsText(people.length)} في الدورة بدون المنسحبات${placed ? `، منهن <b>${fresh}</b> بدون مجموعة` : ''}. لا يتغير شيء حتى تضغطي «اعتماد التوزيع».</div>
      ${twice.size ? `<div class="alert warn">في أكثر من مجموعة الآن: ${people.filter(p => twice.has(p.sid)).map(p => esc(p.name)).join('، ')}. أزيليهن من المجموعة الزائدة من «الإعداد» داخلها، حتى يكون العدد صحيحًا.</div>` : ''}
      ${placed && fresh ? `<div class="field" role="radiogroup" aria-label="طريقة التوزيع">
        <label class="check"><input type="radio" name="ds-mode" value="all" ${st.mode === 'all' ? 'checked' : ''}> توزيع الكل من جديد أبجديًا</label>
        <label class="check"><input type="radio" name="ds-mode" value="new" ${st.mode === 'new' ? 'checked' : ''}> توزيع الجديدات فقط، والباقيات في مجموعاتهن</label></div>` : ''}
      ${gs.length > 1 ? `<div class="field" style="max-width:260px"><label for="ds-n">عدد المجموعات</label><select id="ds-n">${options(gs.map((_, i) => i + 1), st.order.length)}</select></div>` : ''}
      <div class="ds-list">${st.order.map((id, i) => { const l = plan.get(id) || [];
        return `<div class="ds-g" data-g="${id}"><div class="ds-h"><b>المجموعة ${ORD[i] || i + 1}</b><span class="badge info">${studentsText(l.length)}</span></div>
          <select data-slot="${i}" aria-label="من تكون المجموعة ${ORD[i] || i + 1}">${options(gs.map(g => ({ id: g.id, name: label(g) })), id)}</select>
          ${l.length ? `<small class="muted">${st.mode === 'all' ? `من «${esc(l[0].name)}» إلى «${esc(l.at(-1).name)}»` : `${studentsText(l.filter(p => !p.now).length)} جديدة`}</small>
          <details><summary>عرض الأسماء</summary><ol>${[...l].sort((a, b) => arCompare(a.name, b.name)).map(p => `<li>${esc(p.name)}${p.now && p.now !== id ? ` <small class="badge warn">من ${esc(nameOf(p.now))}</small>` : placed && !p.now ? ' <small class="badge ok">جديدة</small>' : ''}</li>`).join('')}</ol></details>` : ''}</div>`; }).join('')}</div>
      ${moved ? `<div class="alert warn" id="ds-moved">ستنتقل ${studentsText(moved)} من مجموعتها إلى مجموعة أخرى، وتنتقل معها كل رموزها وتقييماتها.</div>` : ''}
      ${!moving.length ? '<div class="alert ok">التوزيع الحالي هو نفسه، فلا يوجد ما يتغير.</div>' : ''}`;
    go.disabled = !moving.length;
  }
  draw();
  box.addEventListener('change', e => {
    const t = e.target;
    if (t.name === 'ds-mode') st.mode = t.value;
    else if (t.id === 'ds-n') { const n = +t.value; st.order = [...st.order, ...ids.filter(x => !st.order.includes(x))].slice(0, n); }
    else if (t.dataset.slot) { const i = +t.dataset.slot, j = st.order.indexOf(t.value); if (j >= 0) st.order[j] = st.order[i]; st.order[i] = t.value; } // اختيار مجموعة مستخدمة يبدّل بينهما
    draw();
  });
  go.addEventListener('click', async () => {
    const moved = moving.filter(x => x.p.now).length;
    if (moved && !(await confirmDialog(`${studentsText(moved)} ستتغير مجموعتها ومشرفتها. اعتماد التوزيع الجديد؟`, { confirmText: 'اعتماد' }))) return;
    go.disabled = true;
    try {
      const r = await rpc('distribute_students', { p_course: course.id, p_plan: moving.map(({ p, g }) => ({ s: p.sid, g, k: p.key, n: p.name })) })
        .catch(e => { throw e.raw?.code === 'PGRST202' ? new Error('لتفعيل التوزيع نفّذي ملف 053_distribute_students.sql في Supabase.') : e; });
      resetMissing(); m.close(); toast('تم اعتماد التوزيع ✅', 'success', 5000);
      if (r.stay.length) modal({ title: 'طالبات بقين في مجموعاتهن', body: `<p>لهن رموز لا يوجد مثلها في المجموعة الجديدة، فتركتهن حتى لا يضيع شيء:</p><ul>${r.stay.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`, foot: '<button class="btn" data-close>حسنًا</button>' });
      await onDone?.();
    } catch (err) { toastError(err); go.disabled = false; }
  });
}
