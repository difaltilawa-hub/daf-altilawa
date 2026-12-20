// صفحة «إعدادات الإدارة» (للمديرة والمشرفة العامة فقط):
// التقرير الأسبوعي + رموز المشرفات الموحدة + التميز والتحدي + قوائم المعلمات المنسدلة
import { sb, run, getSettings, getFieldOptions, invalidate, isAdmin } from '../db.js';
import { esc, toast, toastError, confirmDialog, emptyState } from '../ui.js';
import { icon } from '../icons.js';
import { RS_KEY, RS_DEFAULT, rsMerge } from '../supreport.js';
import { teacherFieldsPane } from './teacher-fields.js';

const TABS = [['report', '📊 التقرير الأسبوعي'], ['symbols', '⭐ رموز المشرفات'], ['challenge', '🏆 التميز والتحدي'], ['teacherFields', '👩‍🏫 قوائم المعلمات']];
const KINDS = [['tilawa', 'رموز لقاء التلاوة'], ['bataqa', 'رموز إنجاز البطاقة'], ['activity', 'رموز الفعاليات']];
const MEANINGS = { normal: 'عادي', absence: 'يُحسب غيابًا', incomplete: 'إنجاز ناقص' };
const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع'];
const FIELDS = [
  ['title', 'عنوان التقرير', '', true],
  ['row', 'سطر كل طالبة', 'استخدمي {الرقم} {الاسم} {الرموز}'],
  ['empty_slot', 'رمز اللقاء الفارغ'],
  ['followup', 'رمز الغياب التابع'],
  ['followup_label', 'اسم الغياب التابع في «رموز الدورة»'],
  ['first_meeting', 'رمز أول لقاء مع المعلمة', 'اتركيه فارغًا ليُحذف من سطر الطالبة'],
  ['exc_title', 'عنوان المتميزات', '', true],
  ['exc_empty', 'نص عند عدم وجود متميزات'],
  ['legend_title', 'عنوان «رموز الدورة»'],
  ['act_empty', 'نص قائمة الفعالية عندما لا توجد طالبات'],
];
const uid = () => Math.random().toString(36).slice(2, 10);

export async function render(el, { query }) {
  if (!isAdmin()) { el.innerHTML = `<div class="alert err">هذه الصفحة للمديرة والمشرفة العامة فقط.</div>`; return; }
  let tab = TABS.some(t => t[0] === query.tab) ? query.tab : 'report';
  el.innerHTML = `<div class="page-head"><div><h1>🔒 إعدادات الإدارة</h1><div class="sub">للمديرة والمشرفة العامة فقط. ما يُحفظ هنا يُطبَّق تلقائيًا على كل المجموعات، والمشرفات والمعلمات يستخدمنه دون تعديل.</div></div>
      <div class="actions"><a class="btn ghost" href="#/supervision">المشرفات والمتابعة</a></div></div>
    <div class="tabs" id="as-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div><div id="as-pane"></div>`;
  const P = () => el.querySelector('#as-pane');
  el.querySelector('#as-tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab;
    el.querySelectorAll('#as-tabs [data-tab]').forEach(x => x.classList.toggle('active', x === b));
    history.replaceState(null, '', '#/admin-setup?tab=' + tab); draw();
  });
  async function draw() {
    const p = P(); p.innerHTML = '<div class="loader"></div>';
    try { await ({ report, symbols, challenge, teacherFields })[tab](p); } catch (e) { p.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
  }
  // يُعاد إنشاء الحاوية في كل رسم حتى لا تتكرر المستمعات
  const fresh = p => { const d = document.createElement('div'); p.innerHTML = ''; p.appendChild(d); return d; };

  // ------------------------------------------------ التقرير الأسبوعي
  async function report(p) {
    invalidate('settings');
    let S = rsMerge((await getSettings())[RS_KEY]);
    const acts = await run(sb.from('sup_master_symbols').select('emoji, label').eq('kind', 'activity').order('sort_order'));
    const save = async (patch, msg = 'تم الحفظ — يُطبَّق على كل المجموعات') => {
      const next = { ...S, ...patch };
      await run(sb.from('app_settings').upsert({ key: RS_KEY, value: next, description: 'إعدادات التقرير الأسبوعي لكل مجموعات المشرفات', updated_at: new Date().toISOString() }, { onConflict: 'key' }));
      S = next; invalidate('settings'); toast(msg);
    };
    const field = ([k, label, hint, area]) => `<div class="field"><label>${label}</label>${hint ? `<div class="muted" style="font-size:.8rem">${hint}</div>` : ''}
      ${area ? `<textarea data-rs="${k}" rows="2">${esc(S[k])}</textarea>` : `<input data-rs="${k}" value="${esc(S[k])}">`}</div>`;
    const actOptions = cur => `<option value="">— اختاري الفعالية —</option>${acts.map(a => `<option value="${esc(a.label)}" ${a.label === cur ? 'selected' : ''}>${esc(a.emoji)} ${esc(a.label)}</option>`).join('')}
      ${cur && !acts.some(a => a.label === cur) ? `<option value="${esc(cur)}" selected>${esc(cur)} (غير موجودة حاليًا)</option>` : ''}`;
    const extraRow = (x, i) => `<div class="card rs-extra" data-x="${esc(x.id)}" style="margin:0 0 .8rem;padding:1rem">
      <div class="card-head"><h3>📌 تقرير إضافي ${i + 1}</h3><button class="btn sm danger" data-xdel>${icon('trash')} حذف</button></div>
      <div class="grid-2" style="gap:.2rem 1.2rem">
        <div class="field"><label>مربوط برمز الفعالية</label><select data-xf="activity">${actOptions(x.activity)}</select></div>
        <div class="field"><label>نص عند عدم وجود طالبات</label><input data-xf="empty" value="${esc(x.empty || '')}" placeholder="${esc(S.act_empty)}"></div>
        <div class="field" style="grid-column:1/-1"><label>عنوان التقرير</label><div class="muted" style="font-size:.8rem">يمكن استخدام {الأسبوع} {الفعالية} {رمز الفعالية} {المجموعة}. تحته تظهر أسماء الطالبات اللاتي عندهن هذه الفعالية في الأسبوع.</div>
          <textarea data-xf="title" rows="2">${esc(x.title || '')}</textarea></div>
      </div></div>`;
    const d = fresh(p);
    const paint = () => {
      d.innerHTML = `<div class="card"><div class="card-head"><h2>نصوص التقرير</h2><button class="btn sm ghost" id="rs-reset">استعادة الافتراضي</button></div>
          <div class="muted" style="margin-bottom:.6rem">يمكن استخدام: {الأسبوع} {رقم الأسبوع} {المجموعة} {الدورة} {اسم التميز} {رمز التميز}. التقرير بدون مقدمة ولا خاتمة، وقوائم الفعاليات تظهر بالأسماء فقط بدون عنوان. يُحفظ عند الخروج من الخانة.</div>
          <div class="grid-2" style="gap:.2rem 1.2rem">${FIELDS.map(field).join('')}
            <div class="field"><label><input type="checkbox" data-rs="ar_digits" ${S.ar_digits ? 'checked' : ''}> ترقيم الطالبات بالأرقام العربية (١، ٢، ٣)</label></div></div></div>
        <div class="card" style="margin-top:1.2rem"><div class="card-head"><h2>📌 تقارير إضافية مربوطة برمز فعالية</h2><button class="btn sm" id="x-add">${icon('plus')} إضافة تقرير</button></div>
          <div class="muted" style="margin-bottom:.8rem">كل تقرير يُربط برمز من رموز الفعاليات، ويظهر في تبويب «التقرير الأسبوعي» لكل مجموعة، ومعه أسماء الطالبات المفعّلة لهن هذه الفعالية في الأسبوع.${acts.length ? '' : ' <b>لا توجد فعاليات بعد — أضيفيها من تبويب «رموز المشرفات» أولًا.</b>'}</div>
          <div id="x-list">${S.extra.map(extraRow).join('') || '<div class="muted">لا توجد تقارير إضافية بعد.</div>'}</div></div>`;
    };
    d.addEventListener('change', async e => {
      const t = e.target;
      try {
        if (t.dataset.rs) return await save({ [t.dataset.rs]: t.type === 'checkbox' ? t.checked : t.value });
        if (t.dataset.xf) { const xid = t.closest('[data-x]').dataset.x; return await save({ extra: S.extra.map(x => x.id === xid ? { ...x, [t.dataset.xf]: t.value } : x) }); }
      } catch (err) { toastError(err); }
    });
    d.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.id === 'x-add') { await save({ extra: [...S.extra, { id: uid(), title: '*{الفعالية} {رمز الفعالية}*', activity: acts[0]?.label || '', empty: '' }] }, 'أُضيف التقرير'); return paint(); }
        if (b.hasAttribute('data-xdel')) {
          if (!(await confirmDialog('حذف هذا التقرير الإضافي من كل المجموعات؟', { danger: true, confirmText: 'حذف' }))) return;
          const xid = b.closest('[data-x]').dataset.x; await save({ extra: S.extra.filter(x => x.id !== xid) }, 'تم الحذف'); return paint();
        }
        if (b.id === 'rs-reset') {
          if (!(await confirmDialog('استعادة نصوص التقرير الافتراضية؟ (التقارير الإضافية تبقى كما هي)'))) return;
          await save({ ...RS_DEFAULT, extra: S.extra }, 'تمت الاستعادة'); return paint();
        }
      } catch (err) { toastError(err); }
    });
    paint();
  }

  // ------------------------------------------------ رموز المشرفات الموحدة
  async function symbols(p) {
    invalidate('field_options');
    let [list, fopts] = await Promise.all([run(sb.from('sup_master_symbols').select('*').order('sort_order').order('created_at')), getFieldOptions()]);
    const d = fresh(p);
    const rows = (kind, basic) => {
      const l = list.filter(s => s.kind === kind && s.is_basic === basic);
      return l.map((s, i) => `<div class="sg-sym" data-ms="${s.id}">
        <input class="sg-emoji" data-f="emoji" value="${esc(s.emoji)}" maxlength="8" aria-label="الرمز">
        <input data-f="label" value="${esc(s.label)}" maxlength="60" aria-label="الدلالة">
        ${kind === 'tilawa' ? `<select data-f="linked_option_id" title="ربط بخيار القائمة 1 لدى المعلمة"><option value="">— بدون ربط بالمعلمة —</option>${fopts.filter(o => o.field_no === 1).map(o => `<option value="${o.id}" ${s.linked_option_id === o.id ? 'selected' : ''}>👩‍🏫 ${esc(o.label)}</option>`).join('')}</select>` : ''}
        ${kind === 'activity' ? '' : `<select data-f="meaning">${Object.entries(MEANINGS).map(([k, lb]) => `<option value="${k}" ${s.meaning === k ? 'selected' : ''}>${lb}</option>`).join('')}</select>`}
        <button class="btn sm ghost" data-up ${i ? '' : 'disabled'} title="تقديم">↑</button><button class="btn sm ghost" data-move>${basic ? '⬇ غير أساسي' : '⬆ أساسي'}</button><button class="btn sm danger" data-del title="حذف">${icon('trash')}</button></div>`).join('') || '<div class="muted">لا توجد رموز</div>';
    };
    const paint = () => {
      d.innerHTML = `<div class="alert">هذه الرموز واحدة لكل مجموعات المشرفات. أي تعديل هنا (الإيموجي، الاسم، الترتيب، الإضافة، الحذف) يظهر فورًا عند كل المشرفات، وهن يستخدمنها فقط دون تعديل.</div>
        <div class="card sg-basic"><h2>⭐ الرموز الأساسية <small class="muted">(تدخل في التقرير)</small></h2>
          <div class="muted" style="margin-bottom:.6rem">أول رمز أساسي في كل قائمة هو أعلى تقييم (يُستخدم للتميز). اختاري «يُحسب غيابًا» لرموز الغياب، و«إنجاز ناقص» للإنجاز غير المكتمل. رموز التلاوة يمكن ربطها بخيار من القائمة المنسدلة 1 لدى المعلمات ليظهر الرمز تلقائيًا.</div>
          <div class="grid-2">${KINDS.map(([k, l]) => `<div><h3>${l}</h3><div data-kindlist="${k}">${rows(k, true)}</div><button class="btn sm secondary" data-add="${k}" data-basic="1">+ إضافة ${k === 'activity' ? 'فعالية' : 'رمز'}</button></div>`).join('')}</div></div>
        <div class="card sg-nonbasic" style="margin-top:1.2rem"><h2>الرموز غير الأساسية <small class="muted">(للمتابعة فقط، لا تظهر في التقرير)</small></h2>
          <div class="grid-2">${KINDS.map(([k, l]) => `<div><h3>${l}</h3><div data-kindlist-nb="${k}">${rows(k, false)}</div><button class="btn sm secondary" data-add="${k}" data-basic="0">+ إضافة ${k === 'activity' ? 'فعالية' : 'رمز'}</button></div>`).join('')}</div></div>`;
    };
    d.addEventListener('change', async e => {
      const t = e.target, r = t.closest('[data-ms]'); if (!r || !t.dataset.f) return;
      try {
        let v = t.value.trim(); if (t.dataset.f === 'linked_option_id' && !v) v = null;
        if (!v && t.dataset.f === 'emoji') return toast('الرمز لا يكون فارغًا', 'warn');
        await run(sb.from('sup_master_symbols').update({ [t.dataset.f]: v }).eq('id', r.dataset.ms));
        list.find(x => x.id === r.dataset.ms)[t.dataset.f] = v; toast('تم الحفظ — يُطبَّق على كل المجموعات');
      } catch (err) { toastError(err); }
    });
    d.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.dataset.add) {
          const kind = b.dataset.add, basic = b.dataset.basic === '1'; const same = list.filter(s => s.kind === kind);
          list.push(await run(sb.from('sup_master_symbols').insert({ kind, emoji: '⭐', label: kind === 'activity' ? 'فعالية جديدة' : 'رمز جديد', is_basic: basic, sort_order: Math.max(0, ...same.map(s => s.sort_order)) + 1 }).select().single()));
          toast('أُضيف الرمز لكل المجموعات'); return paint();
        }
        const r = b.closest('[data-ms]'); if (!r) return; const s = list.find(x => x.id === r.dataset.ms);
        if (b.hasAttribute('data-up')) {
          const l = list.filter(x => x.kind === s.kind && x.is_basic === s.is_basic); const i = l.indexOf(s); if (i < 1) return;
          const a = l[i - 1]; let so = a.sort_order; if (so === s.sort_order) so = s.sort_order - 1;
          await run(sb.from('sup_master_symbols').update({ sort_order: s.sort_order }).eq('id', a.id)); await run(sb.from('sup_master_symbols').update({ sort_order: so }).eq('id', s.id));
          a.sort_order = s.sort_order; s.sort_order = so; list.sort((x, y) => x.sort_order - y.sort_order); return paint();
        }
        if (b.hasAttribute('data-move')) {
          await run(sb.from('sup_master_symbols').update({ is_basic: !s.is_basic }).eq('id', s.id)); s.is_basic = !s.is_basic;
          toast(s.is_basic ? 'نُقل إلى الرموز الأساسية' : 'نُقل إلى الرموز غير الأساسية'); return paint();
        }
        if (b.hasAttribute('data-del')) {
          const ids = (await run(sb.from('sup_symbols').select('id').eq('master_id', s.id))).map(x => x.id);
          let used = 0;
          for (let i = 0; i < ids.length; i += 100) {
            const part = ids.slice(i, i + 100);
            const q = s.kind === 'activity' ? sb.from('sup_activity_marks').select('id', { count: 'exact', head: true }).in('activity_id', part) : sb.from('sup_marks').select('id', { count: 'exact', head: true }).in('symbol_id', part);
            const { count } = await q; used += count || 0;
          }
          if (!(await confirmDialog(`حذف الرمز «${s.emoji} ${s.label}» من كل المجموعات؟${used ? ` استُخدم ${used} مرة في المتابعة، وسيُحذف من المتابعة أيضًا.` : ''}`, { danger: true, confirmText: 'حذف', requireText: used ? 'حذف' : null }))) return;
          await run(sb.from('sup_master_symbols').delete().eq('id', s.id)); list = list.filter(x => x.id !== s.id); toast('تم الحذف'); return paint();
        }
      } catch (err) { toastError(err); }
    });
    paint();
  }

  // ------------------------------------------------ التميز والتحدي
  async function challenge(p) {
    invalidate('settings');
    const [sets, ch, groups] = await Promise.all([getSettings(),
      run(sb.from('sup_master_symbols').select('*').eq('kind', 'challenge').order('sort_order')),
      run(sb.from('sup_groups').select('id, name, total_weeks, sessions_per_week, challenge_enabled, challenge_day, challenge_weeks, excellence_emoji, excellence_label').order('created_at'))]);
    const exc = sets.sup_excellence || { emoji: groups[0]?.excellence_emoji || '⭐', label: groups[0]?.excellence_label || 'طالبة متميزة' };
    const C = ch[0];
    const d = fresh(p);
    const weeksOf = g => (g.challenge_weeks || []).filter(n => n >= 1 && n <= g.total_weeks);
    const paint = () => {
      d.innerHTML = `<div class="grid-2">
        <div class="card"><h2>رمز التميز</h2><div class="muted" style="font-size:.85rem;margin-bottom:.5rem">يظهر أمام اسم الطالبة في التقرير الأسبوعي إذا حصلت على أعلى رمز في كل لقاءات الأسبوع، وفي أسابيع التحدي يلزم معه إنجاز التحدي. واحد لكل المجموعات.</div>
          <div class="sg-sym"><input class="sg-emoji" data-exc="emoji" value="${esc(exc.emoji)}" maxlength="8"><input data-exc="label" value="${esc(exc.label)}" maxlength="60"></div></div>
        <div class="card"><h2>🏆 رمز التحدي</h2><div class="muted" style="font-size:.85rem;margin-bottom:.5rem">يظهر ضمن رموز إنجاز البطاقة في يوم التحدي. من لا تنجزه يسقط عنها التميز حتى لو أنجزت المطلوب.</div>
          ${C ? `<div class="sg-sym" data-ms="${C.id}"><input class="sg-emoji" data-f="emoji" value="${esc(C.emoji)}" maxlength="8"><input data-f="label" value="${esc(C.label)}" maxlength="60"></div>` : '<div class="alert warn">لا يوجد رمز تحدٍّ.</div>'}</div></div>
        <div class="card" style="margin-top:1.2rem"><h2>التحدي في كل مجموعة</h2>
          <div class="muted" style="margin-bottom:.6rem">فعّلي التحدي لكل مجموعة وحددي يومه وأسابيعه (بدون تحديد أسابيع = كل الأسابيع).</div>
          ${groups.length ? `<div class="table-wrap"><table><thead><tr><th>المجموعة</th><th>التحدي</th><th>اليوم</th><th>الأسابيع</th></tr></thead><tbody>
          ${groups.map(g => `<tr data-g="${g.id}"><td><a href="#/sgroup/${g.id}">${esc(g.name)}</a></td>
            <td><label class="sg-switch"><input type="checkbox" data-gc="challenge_enabled" ${g.challenge_enabled ? 'checked' : ''}> مفعّل</label></td>
            <td><select data-gc="challenge_day">${Array.from({ length: g.sessions_per_week || 1 }, (_, i) => `<option value="${i + 1}" ${g.challenge_day === i + 1 ? 'selected' : ''}>اليوم ${ORD[i] || i + 1}</option>`).join('')}${g.challenge_day > (g.sessions_per_week || 1) ? `<option selected value="${g.challenge_day}">اليوم ${ORD[g.challenge_day - 1] || g.challenge_day} (غير موجود)</option>` : ''}</select></td>
            <td><div class="sg-weeks">${Array.from({ length: g.total_weeks || 1 }, (_, i) => `<label class="sg-chip ${weeksOf(g).includes(i + 1) ? 'active' : ''}"><input type="checkbox" hidden data-chlweek="${i + 1}" ${weeksOf(g).includes(i + 1) ? 'checked' : ''}> ${i + 1}</label>`).join('')}</div></td></tr>`).join('')}
          </tbody></table></div>` : emptyState('لا توجد مجموعات بعد', 'flower')}</div>`;
    };
    d.addEventListener('change', async e => {
      const t = e.target;
      try {
        if (t.dataset.exc) {
          const v = t.value.trim(); if (!v) return toast('لا يكون فارغًا', 'warn');
          exc[t.dataset.exc] = v;
          await run(sb.from('app_settings').upsert({ key: 'sup_excellence', value: { emoji: exc.emoji, label: exc.label }, description: 'رمز التميز واسمه لكل مجموعات المشرفات', updated_at: new Date().toISOString() }, { onConflict: 'key' }));
          if (groups.length) await run(sb.from('sup_groups').update({ excellence_emoji: exc.emoji, excellence_label: exc.label }).not('id', 'is', null));
          invalidate('settings'); return toast('تم الحفظ — يُطبَّق على كل المجموعات');
        }
        const r = t.closest('[data-ms]');
        if (r && t.dataset.f) {
          const v = t.value.trim(); if (!v) return toast('لا يكون فارغًا', 'warn');
          await run(sb.from('sup_master_symbols').update({ [t.dataset.f]: v }).eq('id', r.dataset.ms)); C[t.dataset.f] = v; return toast('تم الحفظ — يُطبَّق على كل المجموعات');
        }
        const tr = t.closest('tr[data-g]'); if (!tr) return; const g = groups.find(x => x.id === tr.dataset.g);
        let patch;
        if (t.dataset.gc === 'challenge_enabled') patch = { challenge_enabled: t.checked };
        else if (t.dataset.gc === 'challenge_day') patch = { challenge_day: +t.value };
        else if (t.dataset.chlweek) { const wk = [...tr.querySelectorAll('[data-chlweek]')].filter(x => x.checked).map(x => +x.dataset.chlweek); patch = { challenge_weeks: wk.length ? wk : null }; }
        if (!patch) return;
        await run(sb.from('sup_groups').update(patch).eq('id', g.id)); Object.assign(g, patch); toast('تم الحفظ'); paint();
      } catch (err) { toastError(err); }
    });
    paint();
  }

  // ------------------------------------------------ قوائم المعلمات المنسدلة
  async function teacherFields(p) { await teacherFieldsPane(fresh(p), { admin: true, redraw: draw }); }

  draw();
}
