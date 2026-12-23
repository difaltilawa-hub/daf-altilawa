// رسالة نهاية الفترة (تحديث 052): تُبنى من قالب المعلمة وتقييمات اللقاء، تعدّلها وتنسخها
import { sb, run, rpc } from './db.js';
import { esc, modal, options, toast, toastError, arCompare, confirmDialog } from './ui.js';
import { icon } from './icons.js';

export const NO_ANSWER = '📵';
// نموذج المديرة: «> » اقتباس و«*» خط عريض في واتساب
export const DEFAULT_TEMPLATE = { body: '> *تقرير {الفترة}.......*.\n\n{القائمة}', line: '    {الرقم}.{الاسم} {الرمز}' };
const arNum = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
/** «الثانية» و«الفترة الثانية» يُكتبان «الفترة الثانية» */
const periodName = n => /فتر/.test(n) ? n : `الفترة ${n}`;
const BODY_TAGS = ['القائمة', 'المعلمة', 'الفترة', 'الوقت', 'الدورة', 'الأسبوع', 'اللقاء', 'التاريخ'], LINE_TAGS = ['الرقم', 'الاسم', 'الرمز', 'التقييم'];
const EMOJI = /(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/gu;

export const fill = (text, vals) => text.replace(/\{([^{}\n]+)\}/g, (all, k) => k.trim() in vals ? String(vals[k.trim()] ?? '') : all);

/** معنى خيار المعلمة في الرسالة: ما ردّت 📵، أو غياب (لا تُكتب)، أو تقييم برمزه */
export function readOption(o, sym) {
  if (!o) return null;
  const label = o.label.trim(), emoji = (label.match(EMOJI) || []).join('');
  if (label.includes(NO_ANSWER) || /(ما|لم|لا)\s*(ردت|ردّت|ترد|رد)(?=$|[^\p{L}])|عدم (ال)?رد/u.test(label)) return { kind: 'silent', symbol: NO_ANSWER, label: label.replace(EMOJI, '').trim() || 'ما ردّت' };
  if (sym?.absent || /غياب|غائب|غايب/.test(label)) return { kind: 'absent' };
  return { kind: 'done', symbol: emoji || sym?.emoji || label, label: label.replace(EMOJI, '').trim() };
}

/** يوزّع طالبات الفترة: list تُكتب في الرسالة، وabsent وempty تُعرضان للمعلمة خارجها. students: [{ name, o1, o2 }] */
export function sortStudents(students, syms) {
  const out = { list: [], absent: [], empty: [] };
  for (const s of [...students].sort((a, b) => arCompare(a.name, b.name))) {
    const a = readOption(s.o1, syms.get(s.o1?.id)), b = readOption(s.o2), k = [a, b].map(x => x?.kind);
    if (k.includes('absent')) out.absent.push(s.name);
    else if (k.includes('silent')) out.list.push({ name: s.name, ...[a, b].find(x => x?.kind === 'silent') });
    else if (a) out.list.push({ name: s.name, ...a });
    else out.empty.push(s.name);
  }
  return out;
}

export const buildMessage = (tpl, list, vals) => fill(tpl.body, { ...vals, 'القائمة': list.map((x, i) => fill(tpl.line, { 'الرقم': arNum(i + 1), 'الاسم': x.name, 'الرمز': x.symbol, 'التقييم': x.label })).join('\n') });

/** ctx: { teacher, course, periods, period, week, weeks, canSave, students(periodId, week, 'm1'|'m2') } */
export async function openPeriodMessage(ctx) {
  const { teacher, course, periods, weeks, canSave } = ctx;
  let saved = null, syms = new Map(), ready = true;
  try {
    const [t, s] = await Promise.all([run(sb.from('teacher_message_templates').select('body, line').eq('teacher_id', teacher.id)), rpc('teacher_option_symbols', { p_course: course.id })]);
    saved = t[0] || null; syms = new Map(s.map(x => [x.option_id, x]));
  } catch (e) { if (!['42P01', 'PGRST205', 'PGRST202'].includes(e.raw?.code)) return toastError(e); ready = false; }
  if (!ready) return toast('لتفعيل رسالة نهاية الفترة: نفّذي ملف 052_period_message.sql في Supabase.', 'warn', 7000);
  let tpl = saved || { ...DEFAULT_TEMPLATE };
  const st = { period: ctx.period, week: ctx.week, m: 'm1' };
  const has = m => ctx.students(st.period, st.week, m).some(s => s.o1 || s.o2);
  if (has('m2')) st.m = 'm2'; // آخر لقاء مسجّل في الأسبوع
  const tags = (list, to) => `<div class="pm-tags">${list.map(t => `<button type="button" class="btn sm ghost" data-tag="{${t}}" data-to="${to}">${t}</button>`).join('')}</div>`;
  const m = modal({
    title: '💌 رسالة نهاية الفترة', wide: true,
    body: `<div class="form-grid">
        <div class="field"><label>الفترة</label><select id="pm-p">${options(periods, st.period)}</select></div>
        <div class="field"><label>الأسبوع</label><select id="pm-w">${options(Array.from({ length: weeks }, (_, i) => i + 1), st.week)}</select></div>
        <div class="field"><label>اللقاء</label><select id="pm-m">${options([{ id: 'm1', name: 'اللقاء الأول' }, { id: 'm2', name: 'اللقاء الثاني' }], st.m)}</select></div></div>
      <div id="pm-info"></div>
      <div class="field"><label for="pm-text">الرسالة — تقدرين تعدّلين عليها قبل النسخ</label><textarea id="pm-text" rows="12"></textarea></div>
      ${canSave ? `<details id="pm-tpl"><summary>✏️ تعديل القالب الثابت</summary>
        <p class="muted">اكتبي كلامك مرة واحدة ويثبت لكل الفترات. الكلمات بين القوسين { } تتعبّى وحدها، واضغطي على أي كلمة لإضافتها.</p>
        <div class="field"><label for="pm-body">نص الرسالة</label><textarea id="pm-body" rows="7" maxlength="4000">${esc(tpl.body)}</textarea>${tags(BODY_TAGS, 'pm-body')}</div>
        <div class="field"><label for="pm-line">سطر كل طالبة</label><input id="pm-line" maxlength="300" value="${esc(tpl.line)}">${tags(LINE_TAGS, 'pm-line')}</div>
        <button type="button" class="btn sm" id="pm-save">${icon('check')} حفظ القالب</button> <button type="button" class="btn sm ghost" id="pm-reset">رجوع للقالب الأصلي</button></details>` : ''}`,
    foot: `<button class="btn" id="pm-copy">📋 نسخ الرسالة</button><button class="btn ghost" data-close>إغلاق</button>`,
  });
  const $ = s => m.el.querySelector(s), text = $('#pm-text');
  let built = '';
  const names = l => l.map(esc).join('، ');
  function draw() {
    const p = periods.find(x => x.id === st.period), r = sortStudents(ctx.students(st.period, st.week, st.m), syms);
    built = buildMessage(tpl, r.list, { 'المعلمة': teacher.full_name, 'الفترة': periodName(p.name), 'الوقت': p.time_text || '', 'الدورة': course.name, 'الأسبوع': arNum(st.week), 'اللقاء': st.m === 'm1' ? 'الأول' : 'الثاني',
      'التاريخ': new Date().toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }) });
    text.value = built;
    $('#pm-info').innerHTML = `${r.list.length ? '' : '<div class="alert warn">ما فيه تقييمات مسجّلة لهذا اللقاء بعد.</div>'}
      ${r.empty.length && r.list.length ? `<div class="alert warn" data-empty>بدون تقييم، وما انكتبت في الرسالة (${r.empty.length}): ${names(r.empty)}</div>` : ''}
      ${r.absent.length ? `<div class="muted" data-absent style="margin-bottom:.6rem">غائبات، وما تنكتب أسماؤهن في الرسالة (${r.absent.length}): ${names(r.absent)}</div>` : ''}`;
  }
  /** تعديل كتبته في الرسالة نفسها لا يضيع بدون سؤال */
  const redraw = async () => { if (text.value === built || await confirmDialog('عدّلتِ على نص الرسالة. تحديثها يرجّع النص من القالب ويلغي تعديلك.', { confirmText: 'تحديث الرسالة' })) { draw(); return true; } return false; };
  draw();
  for (const [sel, key] of [['#pm-p', 'period'], ['#pm-w', 'week'], ['#pm-m', 'm']]) $(sel).addEventListener('change', async e => {
    const old = st[key]; st[key] = key === 'week' ? +e.target.value : e.target.value;
    if (!(await redraw())) { st[key] = old; e.target.value = old; }
  });
  m.el.addEventListener('click', e => {
    const b = e.target.closest('[data-tag]'); if (!b) return;
    const f = $('#' + b.dataset.to); f.focus(); f.setRangeText(b.dataset.tag, f.selectionStart, f.selectionEnd, 'end');
  });
  $('#pm-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text.value); } catch { text.focus(); text.select(); if (!document.execCommand('copy')) return toast('تعذّر النسخ. حدّدي النص وانسخيه بيدك.', 'warn'); }
    toast('تم نسخ الرسالة ✅');
  });
  const store = async (btn, next) => {
    btn.disabled = true;
    try {
      if (next) await run(sb.from('teacher_message_templates').upsert({ teacher_id: teacher.id, ...next, updated_at: new Date().toISOString() }, { onConflict: 'teacher_id' }));
      else await run(sb.from('teacher_message_templates').delete().eq('teacher_id', teacher.id));
      tpl = next || { ...DEFAULT_TEMPLATE }; $('#pm-body').value = tpl.body; $('#pm-line').value = tpl.line;
      toast('تم حفظ القالب'); await redraw();
    } catch (err) { toastError(err); } finally { btn.disabled = false; }
  };
  $('#pm-save')?.addEventListener('click', e => {
    const next = { body: $('#pm-body').value.trim(), line: $('#pm-line').value.trimEnd() };
    if (!next.body.includes('{القائمة}')) return toast('أضيفي {القائمة} في نص الرسالة، لأنها مكان أسماء الطالبات', 'warn');
    if (!next.line.includes('{الاسم}')) return toast('أضيفي {الاسم} في سطر الطالبة', 'warn');
    store(e.currentTarget, next);
  });
  $('#pm-reset')?.addEventListener('click', e => store(e.currentTarget, null));
}
