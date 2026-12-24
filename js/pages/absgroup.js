// تحديث 032: مجموعة «حصر متكررات الغياب» — سطران لكل طالبة (التلاوة والإنجاز)، والأسابيع مفصولة بـ |
// لا يُسجَّل هنا شيء: الغيابات تُقرأ من مجموعات المشرفات وتقييم المعلمات في نفس الدورة.
import { sb, run, rpc, groupAccess, getCourses, getSettingsFor } from '../db.js';
import { setPageCourse } from '../theme.js';
import { RS_KEY, rsMerge } from '../supreport.js';
import { avatarHtml } from '../imagepick.js';
import { esc, toast, toastError, arCompare, emptyState } from '../ui.js';
import { matchKey, plainName } from '../normalize.js';
import { ORDINALS } from '../constants.js';
import { isWithdrawn, withdrawnMap, withdrawnHtml } from '../withdrawn.js';

const toAr = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const NONE = '—', OK = '✔️';

export async function render(root, G) {
  const { ro, back, label } = await groupAccess(G.id);
  setPageCourse(G.course_id);
  const TW = G.total_weeks || 1, D = G.sessions_per_week || 1;
  let list = [], gone = [], since = new Map(), course = null, follow = '▫️', week = null, q = '';

  async function load() {
    const [out, rows, courses, sets] = await Promise.all([withdrawnMap(G.course_id).catch(() => new Map()), rpc('sup_absence_data', { p_group: G.id }), getCourses().catch(() => []), getSettingsFor(G.course_id).catch(() => ({}))]);
    course = courses.find(c => c.id === G.course_id) || null;
    follow = rsMerge(sets[RS_KEY]).followup;
    const all = rows.map(r => ({ id: r.student_id, name: plainName(r.full_name), participation_status: r.participation_status, cells: new Map(r.cells.map(c => [`${c.w}|${c.d}|${c.k}`, c])) }))
      .sort((a, b) => arCompare(a.name, b.name));
    // المنسحبات خارج الحصر، وتظهر غياباتهن في سطر «المنسحبات» آخر الصفحة (تحديث 040)
    list = all.filter(s => !isWithdrawn(s)); gone = all.filter(isWithdrawn); since = out;
  }

  // ------------------------------------------------ الحساب
  const days = Array.from({ length: D }, (_, i) => i + 1);
  const cell = (s, w, d, k) => s.cells.get(`${w}|${d}|${k}`);
  const absent = (s, w, d, k) => cell(s, w, d, k)?.m === 'absence';
  const noCard = (w, d) => w === TW && d === D; // آخر لقاء في الدورة: تلاوة بدون بطاقة
  const lastWeek = () => Math.min(TW, Math.max(1, ...list.flatMap(s => [...s.cells.values()].map(c => c.w))));
  const cardAbsent = (s, w, d) => !noCard(w, d) && !absent(s, w, d, 'lqa') && absent(s, w, d, 'btq');
  // عدد الغيابات: تلاوة + بطاقة، بدون الغياب التابع
  const total = (s, W) => { let t = 0; for (let w = 1; w <= W; w++) for (const d of days) t += absent(s, w, d, 'lqa') || cardAbsent(s, w, d) ? 1 : 0; return t; };
  function weekCells(s, w) {
    const off = days.filter(d => absent(s, w, d, 'lqa'));
    const L = off.map(d => cell(s, w, d, 'lqa').e).join('');
    const C = days.filter(d => !noCard(w, d)).map(d => off.includes(d) ? ` ${follow} ` : cardAbsent(s, w, d) ? cell(s, w, d, 'btq').e : '').join('');
    const hasL = days.some(d => cell(s, w, d, 'lqa')), hasC = days.some(d => cell(s, w, d, 'btq'));
    // تسجيل بطاقة يعني أنها حضرت (أول لقاء مع المعلمة ليس له رمز تلاوة)
    return [L || (hasL || hasC ? OK : NONE), C || (off.some(d => noCard(w, d)) ? '   ' : hasC ? OK : NONE)];
  }
  const data = () => (G.absence_list && typeof G.absence_list === 'object' ? G.absence_list : {});
  const manual = () => Array.isArray(data().ids);
  const defTitle = () => `*متكـررات الغيـاب المستمرات في دفء التـلاوة${course?.course_no != null ? ` (${toAr(course.course_no)})` : ''}*`;
  const picked = W => list.filter(s => manual() ? data().ids.includes(s.id) : total(s, W) > 0);
  const text = (sel, W) => `${data().title || defTitle()}\n\n` + sel.map(s => {
    const c = Array.from({ length: W }, (_, i) => weekCells(s, i + 1));
    return `- ${s.name}\nالتلاوة: ${c.map(x => x[0]).join('|')}\nالإنجاز: ${c.map(x => x[1]).join('|').trimEnd()}`;
  }).join('\n\n') + '\n';

  let saving = Promise.resolve();
  function save(patch) {
    const next = { ...data(), ...patch }; for (const k of Object.keys(next)) if (next[k] == null) delete next[k];
    G.absence_list = next; // يظهر فورًا، والحفظ بالترتيب خلفه
    saving = saving.catch(() => {}).then(() => run(sb.from('sup_groups').update({ absence_list: next }).eq('id', G.id)));
    return saving;
  }

  // ------------------------------------------------ العرض
  function draw() {
    if (!week || week > TW) week = lastWeek();
    const top = root.querySelector('.al-list')?.scrollTop || 0;
    const W = week, sel = picked(W), on = new Set(sel.map(s => s.id));
    const missed = manual() ? list.filter(s => !on.has(s.id) && total(s, W) > 0).length : 0;
    const legend = new Map(); for (const s of sel) for (const c of s.cells.values()) if (c.m === 'absence' && c.e && !legend.has(c.e)) legend.set(c.e, c.l);
    root.innerHTML = `<div class="page-head"><div><h1>${avatarHtml(G.icon || '🗂️', G.name, 40)} ${esc(G.name)}</h1><div class="sub">حصر متكررات الغياب${course ? ' · ' + esc(course.name) : ''} · ${TW} أسابيع × ${D} لقاء${ro ? ' · عرض فقط' : ''}</div></div>
        <div class="actions"><button class="btn secondary" id="al-refresh">🔄 تحديث الغيابات</button><a class="btn ghost" href="${back}">${label}</a></div></div>
      ${!G.course_id ? '<div class="alert warn">لم تُحدَّد دورة لهذه المجموعة. تحددها الإدارة من «المشرفات والمتابعة» ← تعديل.</div>' : !list.length ? emptyState('لا توجد طالبات مسجلات في هذه الدورة بعد', 'users') : `
      <div class="al-grid"><div class="card"><div class="card-head"><h2>الطالبات (${sel.length})</h2>
          <label class="al-week">حتى الأسبوع <select id="al-week">${Array.from({ length: TW }, (_, i) => `<option value="${i + 1}" ${i + 1 === W ? 'selected' : ''}>${ORDINALS[i] || i + 1}</option>`).join('')}</select></label></div>
        <div class="muted">${manual() ? 'القائمة حسب اختيارك.' : 'الآن تظهر كل من عندها غياب. ضعي العلامة أو أزيليها لتحديد من تريدين.'}</div>
        ${missed ? `<div class="alert" style="margin:.5rem 0">طالبات عندهن غياب وغير محددات: ${missed}</div>` : ''}
        ${ro ? '' : '<div class="al-quick"><button class="btn sm secondary" data-al="auto">كل من عندها غياب</button><button class="btn sm secondary" data-al="two">غيابان فأكثر</button><button class="btn sm ghost" data-al="none">إلغاء التحديد</button></div>'}
        <input type="search" id="al-q" placeholder="بحث باسم الطالبة" value="${esc(q)}">
        <div class="al-list">${list.map(s => { const n = total(s, W); return `<label data-alname="${esc(matchKey(s.name))}"><input type="checkbox" data-alid="${s.id}" ${on.has(s.id) ? 'checked' : ''} ${ro ? 'disabled' : ''}> <span>${esc(s.name)}</span> ${n ? `<span class="badge warn">${n}</span>` : ''}</label>`; }).join('')}</div>
        <div class="muted" style="margin-top:.4rem">الرقم بجانب الاسم = عدد الغيابات (تلاوة + بطاقة، بدون الغياب التابع).</div></div>
      <div>${ro ? '' : `<div class="field"><label>عنوان القائمة</label><input id="al-title" maxlength="300" value="${esc(data().title || defTitle())}"></div>`}
        <div class="sg-out"><div class="sg-out-head"><b>🗂️ حصر متكررات الغياب</b><button class="btn sm secondary" id="al-copy" ${sel.length ? '' : 'disabled'}>نسخ 📋</button></div>
          <textarea readonly style="min-height:420px">${esc(sel.length ? text(sel, W) : manual() ? 'لم تُحدَّد أي طالبة' : 'لا توجد غيابات حتى هذا الأسبوع')}</textarea></div>
        <div class="muted">${[...legend].map(([e, l]) => `${esc(e)} ${esc(l)} · `).join('')}${esc(follow)} غياب تابع · ${OK} ما عندها غياب · ${NONE} لم يُسجَّل بعد</div>
        <div class="muted">تُعبَّأ تلقائيًا من تقييم المعلمات ومجموعات المشرفات في نفس الدورة. لتعديل غياب، يُعدَّل من هناك.</div></div></div>`}${withdrawnBox()}`;
    filter();
    const l = root.querySelector('.al-list'); if (l) l.scrollTop = top;
  }
  function withdrawnBox() {
    return withdrawnHtml('absence:' + G.id, gone.map(s => { const c = Array.from({ length: TW }, (_, i) => weekCells(s, i + 1));
      return { name: esc(s.name), since: since.get(s.id), sub: `الغيابات: ${total(s, TW)}`, body: `<div class="cb-line">التلاوة: ${esc(c.map(x => x[0]).join('|'))}</div><div class="cb-line">الإنجاز: ${esc(c.map(x => x[1]).join('|'))}</div>` }; }));
  }
  function filter() { const k = matchKey(q); root.querySelectorAll('[data-alname]').forEach(l => { l.hidden = !!k && !l.dataset.alname.includes(k); }); }

  root.addEventListener('input', e => { if (e.target.id === 'al-q') { q = e.target.value; filter(); } });
  const failed = async err => { toastError(err); try { G.absence_list = (await run(sb.from('sup_groups').select('absence_list').eq('id', G.id)))[0].absence_list; draw(); } catch { /* بدون اتصال */ } };
  root.addEventListener('change', async e => {
    const t = e.target;
    try {
      if (t.id === 'al-week') { week = +t.value; draw(); }
      else if (t.id === 'al-title') { const v = t.value.trim(); const p = save({ title: v && v !== defTitle() ? v : null }); draw(); await p; toast('تم حفظ العنوان'); }
      else if (t.dataset.alid) { const ids = new Set(manual() ? data().ids : picked(week).map(s => s.id)); // اختيار المنسحبة محفوظ لو رجعت
         t.checked ? ids.add(t.dataset.alid) : ids.delete(t.dataset.alid); const p = save({ ids: [...ids] }); draw(); await p; }
    } catch (err) { failed(err); }
  });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.id === 'al-refresh') { b.disabled = true; await load(); draw(); toast('تم تحديث الغيابات'); }
      else if (b.id === 'al-copy') {
        const ta = root.querySelector('.sg-out textarea');
        try { await navigator.clipboard.writeText(ta.value); } catch { ta.select(); document.execCommand('copy'); }
        toast('تم النسخ ✅');
      } else if (b.dataset.al) { const p = save({ ids: b.dataset.al === 'auto' ? null : b.dataset.al === 'two' ? list.filter(s => total(s, week) >= 2).map(s => s.id) : [] }); draw(); await p; }
    } catch (err) { b.disabled = false; failed(err); }
  });

  await load();
  draw();
}
