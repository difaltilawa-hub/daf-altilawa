// قائمة بسيطة قابلة للتعديل (المستويات، أنواع الملاحظات، أنواع الاستحقاقات) — تُستخدم في الإعدادات وفي «دورات جديدة»
import { sb, run, rpc, fetchAll, getLevels, invalidate } from '../db.js';
import { esc, formModal, toast, toastError, options } from '../ui.js';
import { icon } from '../icons.js';

export async function simpleList(p, { admin, draw, table, title, load, cacheKey, extra = null, help = '' }) {
  invalidate(cacheKey);
  const list = await load();
  p.innerHTML = `<div class="card"><div class="card-head"><h2>${title}</h2>${admin ? `<button class="btn" id="add">${icon('plus')} إضافة</button>` : ''}</div>
    ${help ? `<div class="alert">${help}</div>` : ''}
    <div class="table-wrap"><table><thead><tr><th>الاسم</th>${extra ? `<th>${extra.label}</th>` : ''}<th class="num">الترتيب</th><th>الحالة</th>${admin ? '<th></th>' : ''}</tr></thead><tbody>
    ${list.map(x => `<tr data-id="${x.id}"><td><b>${esc(x.name)}</b></td>${extra ? `<td>${esc(extra.show(x))}</td>` : ''}<td class="num">${x.sort_order}</td>
      <td>${x.is_active ? '<span class="badge ok">مفعّل</span>' : '<span class="badge grey">موقوف</span>'}</td>
      ${admin ? `<td><button class="btn sm ghost" data-edit>${icon('edit')}</button><button class="btn sm ghost" data-toggle>${x.is_active ? 'إيقاف' : 'تفعيل'}</button></td>` : ''}</tr>`).join('')}</tbody></table></div></div>`;
  const form = x => formModal({
    title: x ? `تعديل: ${x.name}` : 'إضافة', fields: `<div class="field"><label>الاسم *</label><input name="name" required maxlength="80" value="${esc(x?.name)}"></div>
      ${extra ? `<div class="field"><label>${extra.label}</label>${extra.input(x)}</div>` : ''}
      <div class="field"><label>الترتيب</label><input type="number" name="sort_order" value="${x?.sort_order ?? list.length + 1}"></div>`,
    onSubmit: async d => {
      const payload = { name: d.name.trim(), sort_order: +d.sort_order || 0, ...(extra ? extra.read(d) : {}) };
      if (x) await run(sb.from(table).update(payload).eq('id', x.id)); else await run(sb.from(table).insert(payload));
      invalidate(cacheKey); toast('تم الحفظ'); draw();
    },
  });
  p.querySelector('#add')?.addEventListener('click', () => form(null));
  p.querySelector('tbody').addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return; const x = list.find(i => i.id === tr.dataset.id);
    if (e.target.closest('[data-edit]')) form(x);
    if (e.target.closest('[data-toggle]')) { try { await run(sb.from(table).update({ is_active: !x.is_active }).eq('id', x.id)); invalidate(cacheKey); toast('تم التحديث'); draw(); } catch (err) { toastError(err); } }
  });
}

// المستويات واحدة لكل الدورات لأن سجل انتقال الطالبات بينها مرتبط بها
export const levelsList = (p, o) => simpleList(p, { ...o, table: 'levels', title: '📶 قائمة المستويات (لكل الدورات)', cacheKey: 'levels', load: () => getLevels(true),
  help: 'المستويات مشتركة بين كل الدورات لأن سجل الطالبات مربوط بها: تغيير اسم مستوى يظهر في كل الدورات، والإيقاف يخفيه من الاختيارات الجديدة فقط ويبقى في السجلات السابقة. لإلغاء مستوى من دورة واحدة لا توقفيه من هنا، بل اختاري الدورة وحددي مستوياتها. الترتيب يحدد اتجاه الانتقال: الأعلى ترتيبًا هو «للأعلى».' });

/** مستويات دورة واحدة (تحديث 049): تُحفظ في courses.level_ids، و null = كل المستويات. لا تغيّر مستوى أي طالبة */
export async function courseLevelsBox(p, course) {
  const [[c], levels, enr] = await Promise.all([run(sb.from('courses').select('*').eq('id', course.id)), getLevels(),
    fetchAll(() => sb.from('enrollments').select('id, current_level_id').eq('course_id', course.id).neq('participation_status', 'withdrawn').order('id'))]);
  const head = '<div class="card-head"><h2>📶 مستويات هذه الدورة</h2></div>';
  if (!('level_ids' in c)) { p.innerHTML = `<div class="card">${head}<div class="alert warn">نفّذي ملف <b>049_course_levels.sql</b> في Supabase أولًا، ثم حدّثي الصفحة.</div></div>`; return; }
  const count = id => enr.filter(e => e.current_level_id === id).length, on = l => !c.level_ids || c.level_ids.includes(l.id);
  p.innerHTML = `<div class="card">${head}
    <div class="muted" style="margin-bottom:.6rem">اتركي العلامة على المستويات الموجودة في «${esc(c.name)}» فقط. الباقي يختفي من اختيارات هذه الدورة وأرقامها وبطاقتها، ولا يتأثر في أي دورة ثانية.</div>
    <div style="display:flex;flex-wrap:wrap;gap:.6rem 1.4rem">${levels.map(l => `<label style="display:flex;gap:.35rem;align-items:center"><input type="checkbox" data-clv="${l.id}" ${on(l) ? 'checked' : ''}> ${esc(l.name)}${count(l.id) ? ` <small class="muted">(طالباته الآن: ${count(l.id)})</small>` : ''}</label>`).join('') || '<span class="muted">لا توجد مستويات</span>'}</div>
    ${levels.length ? '<button class="btn sm" id="clv-save" style="margin-top:.8rem">حفظ مستويات الدورة</button>' : ''}</div>`;
  p.querySelector('#clv-save')?.addEventListener('click', async e => {
    const btn = e.target, off = levels.filter(l => !p.querySelector(`[data-clv="${l.id}"]`).checked), ids = levels.filter(l => !off.includes(l)).map(l => l.id);
    if (!ids.length) return toast('لازم يبقى مستوى واحد على الأقل', 'warn');
    const save = async moveTo => {
      await run(sb.from('courses').update({ level_ids: off.length ? ids : null }).eq('id', c.id).select().single()); invalidate('courses');
      const n = moveTo ? await rpc('move_course_levels', { p_course: c.id, p_from: off.map(l => l.id), p_to: moveTo }) : 0;
      toast(n ? `تم حفظ مستويات الدورة، وانتقلت ${n} طالبة` : 'تم حفظ مستويات الدورة'); await courseLevelsBox(p, course);
    };
    const busy = off.filter(l => count(l.id));
    // مستوى أُلغي وفيه طالبات: تُخبَر الإدارة وتختار، ولا تختفي طالبة من الأرقام بصمت
    if (busy.length) return formModal({
      title: 'فيه طالبات في مستوى ألغيتيه', submitText: 'حفظ',
      fields: `<div class="alert warn">في «${esc(c.name)}» طالبات الآن على: <b>${busy.map(l => `${esc(l.name)} (${count(l.id)})`).join('، ')}</b></div>
        <div class="field"><label>وش تبغين نسوي بمستواهن في هذه الدورة؟</label><select name="to">${options(levels.filter(l => ids.includes(l.id)).map(l => ({ id: l.id, name: `انقليهن إلى ${l.name}` })), '', { empty: 'يبقين كما هن، ويبقى المستوى ظاهرًا في الدورة' })}</select>
        <div class="help">النقل يغيّر مستواهن في هذه الدورة فقط، ويُحفظ في سجل الانتقالات.</div></div>`,
      onSubmit: d => save(d.to),
    });
    btn.disabled = true;
    try { await save(); } catch (err) { toastError(err); btn.disabled = false; }
  });
}
