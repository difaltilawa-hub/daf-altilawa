// قائمة بسيطة قابلة للتعديل (المستويات، أنواع الملاحظات، أنواع الاستحقاقات) — تُستخدم في الإعدادات وفي «دورات جديدة»
import { sb, run, getLevels, invalidate } from '../db.js';
import { esc, formModal, toast, toastError } from '../ui.js';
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
export const levelsList = (p, o) => simpleList(p, { ...o, table: 'levels', title: '📶 المستويات', cacheKey: 'levels', load: () => getLevels(true),
  help: 'المستويات مشتركة بين كل الدورات لأن سجل الطالبات مربوط بها: تغيير اسم مستوى يظهر في كل الدورات، والإيقاف يخفيه من الاختيارات الجديدة فقط ويبقى في السجلات السابقة. الترتيب يحدد اتجاه الانتقال: الأعلى ترتيبًا هو «للأعلى».' });
