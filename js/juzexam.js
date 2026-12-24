// اختبار الأجزاء (تحديث 063)
//  • المعلمة: زر «اختبار» في آخر لقاء، ونافذة فيها ثلاثة أسئلة، وكل ضغطة تضيف علامة (juz_exams).
//  • الإدارة: نافذة الموافقات في «إنجاز الأجزاء»: اجتازت أو لم تجتز، والشهادة وتواريخها (juz_tests + certificates).
// من لا نتيجة لها لا يُسجَّل عليها شيء، ويرجع اسمها وحده في أي دورة تالية تسجّل فيها (duetests.js).
import { sb, run, fetchAll } from './db.js';
import { esc, modal, toast, toastError, today, debounce } from './ui.js';
import { juzLabel } from './constants.js';
import { save, typing, pendingOps, ensureSaved } from './savequeue.js';
import { saveCertificate } from './juzpick.js';
import { loadDue, byTeacher } from './duetests.js';

const MARKS = { ok: ['✓', 'بدون توقف', 'ok'], al: ['-', 'تنبيه', 'warn'], x: ['x', 'خطأ', 'err'] }, QS = ['q1', 'q2', 'q3'], AR = ['١', '٢', '٣'];
export const examKey = x => `${x.student_id}|${x.juz_no}`;
export const isTested = x => !!x && QS.some(q => (x[q] || []).length);
const chip = k => `<span class="jx-m ${MARKS[k][2]}" title="${MARKS[k][1]}">${MARKS[k][0]}</span>`;
export const marksHtml = x => QS.map((q, i) => `<span class="jx-l">سـ${AR[i]} ${(x[q] || []).map(chip).join('') || '<small>لم يُسجَّل</small>'}</span>`).join('');

// التنسيق هنا لا في style.css حتى لا يعتمد التحديث على رقم نسخة الملف في index.html
if (!document.getElementById('jx-css')) document.head.insertAdjacentHTML('beforeend', `<style id="jx-css">
.jx-m{display:inline-grid;place-items:center;min-width:28px;height:28px;border-radius:8px;font-weight:700;line-height:1}.jx-m.ok,.jx-k.ok{background:var(--ok-bg);color:#3f7257}.jx-m.warn,.jx-k.warn{background:var(--warn-bg);color:#8a5f1f}.jx-m.err,.jx-k.err{background:var(--err-bg);color:var(--err)}
.jx-q{background:var(--rose-50);border-radius:14px;padding:.7rem .8rem;margin-top:.7rem}.jx-top{display:flex;align-items:center;gap:.6rem;min-height:36px}.jx-got{flex:1;display:flex;flex-wrap:wrap;gap:.25rem}
.jx-keys{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.4rem;margin-top:.5rem}.jx-k{border:0;border-radius:10px;padding:.35rem;min-height:52px;font:inherit;font-size:.85rem;font-weight:600;cursor:pointer;line-height:1.3}.jx-k b{display:block;font-size:1.25rem}.jx-k:focus-visible{outline:3px solid var(--rose-400);outline-offset:1px}
.jx-l{display:inline-flex;align-items:center;gap:.2rem;font-size:.85rem;color:var(--muted)}.jx-ls{display:flex;flex-wrap:wrap;gap:.35rem 1rem;margin-top:.35rem}
.tp-table .jx-col{position:sticky;inset-inline-end:0;z-index:1;background:#fff;border-inline-start:2px solid var(--rose-200);box-shadow:4px 0 8px rgba(122,61,85,.12);text-align:center;min-width:96px}.tp-table th.jx-col{background:var(--rose-100);z-index:2}
.jx-col .btn{width:100%;justify-content:center}.jx-col .btn+.btn,.jx-col .btn+.badge{margin-top:.3rem}.jx-col .btn small{color:inherit;display:block;font-weight:400}.btn.jx-done{background:var(--ok-bg);color:#3f7257;border-color:transparent}
.jx-ask{border:1px solid var(--grey-pink-light);border-radius:14px;padding:.8rem;margin-top:.6rem}.jx-pick{display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-top:.7rem}.jx-pick .jx-k{min-height:44px;font-size:.95rem}.jx-pick .ok[aria-pressed=true]{background:#3f7257;color:#fff}.jx-pick .err[aria-pressed=true]{background:var(--err);color:#fff}
.jx-banner{display:flex;flex-wrap:wrap;gap:.3rem .8rem;align-items:center;width:100%;text-align:start;font:inherit;cursor:pointer;background:var(--warn-bg);border:2px solid #e3bd80;color:#6d4a14;border-radius:14px;padding:.8rem 1rem;margin-bottom:1rem}.jx-banner.calm{background:#fff;border:1px solid var(--grey-pink-light);color:var(--rose-700)}.jx-banner .btn{margin-inline-start:auto}
@media print{.jx-col,.jx-banner{display:none!important}}
</style>`);

const missing = e => ['42P01', 'PGRST205'].includes(e.raw?.code);
/** علامات دورة: Map(طالبة|جزء ← الصف)، أو null قبل تنفيذ 063_juz_exams.sql */
export async function loadExams(courseId) {
  let rows;
  try { rows = await fetchAll(() => sb.from('juz_exams').select('*').eq('course_id', courseId).order('id')); } catch (e) { if (missing(e)) return null; throw e; }
  const map = new Map(rows.map(x => [examKey(x), x]));
  for (const { row } of pendingOps('juz_exams')) if (row.course_id === courseId) map.set(examKey(row), { ...map.get(examKey(row)), ...row }); // لم يصل للخادم بعد
  return map;
}

/** نافذة الأسئلة عند المعلمة. s: { student_id, full_name, level }. تُحفظ العلامات أثناء الضغط، فلا تضيع بإغلاق النافذة */
export function openExam({ s, juz, courseId, teacherId, exam, onChange, onClose }) {
  const st = Object.fromEntries(QS.map(q => [q, [...(exam?.[q] || [])]])), snap = () => JSON.stringify(st);
  let sent = snap();
  const m = modal({ title: s.full_name, body: '<div id="jx-body"></div>', foot: '<button class="btn" id="jx-save">حفظ وإغلاق</button>',
    onClose: () => { sync(); typing.delete(sync); onClose?.(); } });
  const sync = () => {
    if (snap() === sent) return; sent = snap();
    const row = { student_id: s.student_id, course_id: courseId, juz_no: juz, teacher_id: teacherId, ...JSON.parse(sent) };
    onChange(row);
    save({ table: 'juz_exams', action: 'upsert', row, onConflict: 'student_id,course_id,juz_no', key: `${courseId}|${s.student_id}|${juz}`, hold: true, label: `${s.full_name} · اختبار ${juzLabel(juz)}` });
  };
  const later = debounce(sync, 700), box = m.el.querySelector('#jx-body');
  const draw = () => { box.innerHTML = `<div><span class="badge grey">${esc(s.level || 'بدون مستوى')}</span> <span class="badge info">${esc(juzLabel(juz))}</span></div>
    ${QS.map((q, i) => `<div class="jx-q" data-q="${q}"><div class="jx-top"><b>سـ${AR[i]}</b><div class="jx-got" aria-live="polite">${st[q].map(chip).join('') || '<small>اضغطي العلامة</small>'}</div>${st[q].length ? '<button type="button" class="btn sm ghost" data-undo title="مسح آخر علامة">مسح</button>' : ''}</div>
      <div class="jx-keys">${Object.entries(MARKS).map(([k, [c, t, cl]]) => `<button type="button" class="jx-k ${cl}" data-mark="${k}"><b>${c}</b>${t}</button>`).join('')}</div></div>`).join('')}`; };
  draw(); typing.add(sync);
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-mark], [data-undo]'); if (!b) return;
    const q = b.closest('[data-q]').dataset.q, k = b.dataset.mark;
    if (!k) st[q].pop(); else if (st[q].length >= 30) return; else st[q].push(k);
    draw(); (k ? box.querySelector(`[data-q="${q}"] [data-mark="${k}"]`) : box.querySelector(`[data-q="${q}"] [data-mark]`)).focus({ preventScroll: true }); later();
  });
  m.el.querySelector('#jx-save').addEventListener('click', async e => {
    e.target.disabled = true; sync();
    if (await ensureSaved({ leaving: false })) { toast('تم الحفظ'); m.close(); } else e.target.disabled = false;
  });
}

/** نص نتائج الاختبار بنموذج المديرة. groups: [{ period, items: [{ name, juz, exam }] }] */
export const examMessage = groups => ['اختبار الطالبات ✨', ...groups.map(g => `\n> ${/فتر/.test(g.period) ? g.period : `الفترة ${g.period}`}:\n${g.items.map(x => `*•${x.name}  (${juzLabel(x.juz)})*\n${QS.map((q, i) => `• سـ${AR[i]} ${(x.exam[q] || []).map(k => MARKS[k][0]).join(' ')}`.trimEnd()).join('\n')}`).join('\n\n')}`),
  '\n\n> *معاني الرموز:*\n\n• *قراءة بدون توقف: ✓*\n• *تنبيه: -*\n• *خطأ: x*'].join('\n');
export function openExamMessage(groups) {
  if (!groups.length) return toast('لم تُسجَّل علامات اختبار بعد', 'warn');
  const m = modal({ title: '📝 رسالة نتائج الاختبار', body: '<div class="field"><label for="jx-text">الرسالة — تقدرين تعدّلين عليها قبل النسخ</label><textarea id="jx-text" rows="14"></textarea></div>', foot: '<button class="btn" id="jx-copy">📋 نسخ الرسالة</button><button class="btn ghost" data-close>إغلاق</button>' });
  const t = m.el.querySelector('#jx-text'); t.value = examMessage(groups);
  m.el.querySelector('#jx-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(t.value); } catch { t.focus(); t.select(); if (!document.execCommand('copy')) return toast('تعذّر النسخ. حدّدي النص وانسخيه بيدك.', 'warn'); }
    toast('تم نسخ الرسالة ✅');
  });
}

// ------------------------------------------------------------ الموافقات عند الإدارة
/** { ready, asked, rest, teachers }: asked اختُبرن وينتظرن النتيجة، rest مستحقات لم يُسجَّل لهن اختبار. عنصر = { s, n, exam } */
export async function loadApprovals(course) {
  const [exams, { due, teachers }] = await Promise.all([loadExams(course.id), loadDue(course)]);
  const all = due.flatMap(x => x.juz.map(j => ({ s: x.s, n: j.n, exam: exams?.get(`${x.s.student_id}|${j.n}`) })));
  return { ready: !!exams, asked: all.filter(x => isTested(x.exam)), rest: all.filter(x => !isTested(x.exam)), teachers };
}
export const bannerHtml = a => !a.asked.length && !a.rest.length ? '' : `<button type="button" class="jx-banner no-print ${a.asked.length ? '' : 'calm'}" id="jx-open"><b>📝 ${a.asked.length ? `اختبارات بانتظار موافقتك (${a.asked.length})` : 'المستحقات للاختبار'}</b>${a.rest.length ? `<span>${a.rest.length} لم يُسجَّل لهن اختبار</span>` : ''}<span class="btn sm">فتح</span></button>`;

/** نافذة الموافقات. onClose(changed) */
export function openApprovals({ course, data, onClose }) {
  let a = data, pick = null, undo = null, changed = false, restOpen = !data.asked.length;
  const m = modal({ title: '📝 الموافقة على الاختبارات', wide: true, body: '<div id="ja-body"></div>', foot: '<button class="btn ghost" data-close>إغلاق</button>', onClose: () => onClose?.(changed) });
  const box = m.el.querySelector('#ja-body'), key = x => `${x.s.student_id}|${x.n}`, find = k => [...a.asked, ...a.rest].find(x => key(x) === k);
  const day = x => x.exam?.updated_at ? new Date(x.exam.updated_at).toLocaleDateString('en-CA') : today();
  const row = x => { const p = pick?.k === key(x) ? pick.r : '';
    return `<div class="jx-ask" data-k="${key(x)}"><div><b>${esc(x.s.full_name)}</b> <span class="badge info">${esc(juzLabel(x.n))}</span> <span class="badge grey">${esc(x.s.current_level_name || 'بدون مستوى')}</span></div>
      ${isTested(x.exam) ? `<div class="jx-ls">${marksHtml(x.exam)}</div>` : ''}
      <div class="jx-pick"><button type="button" class="jx-k ok" data-r="passed" aria-pressed="${p === 'passed'}">اجتازت</button><button type="button" class="jx-k err" data-r="failed" aria-pressed="${p === 'failed'}">لم تجتز</button></div>
      ${p ? `<div class="form-grid" style="margin-top:.7rem"><div class="field"><label>تاريخ الاختبار</label><input type="date" id="ja-day" value="${day(x)}"></div>
        ${p === 'passed' ? `<div class="field"><label>ملف الشهادة (اختياري، صورة أو PDF)</label><input type="file" id="ja-file" accept="image/*,application/pdf"></div><div class="field"><label>تاريخ إصدار الشهادة</label><input type="date" id="ja-issued" value="${today()}"></div>` : ''}
        <div class="field"><label>ملاحظات (اختياري)</label><input id="ja-note" maxlength="300"></div></div><button type="button" class="btn" data-ok style="width:100%;justify-content:center">اعتماد: ${p === 'passed' ? 'اجتازت' : 'لم تجتز'}</button>` : ''}</div>`; };
  const groups = l => byTeacher(l, a.teachers, x => x.exam?.teacher_id).map(g => `<section data-teacher="${g.id}"><h4 style="margin:1rem 0 0">👩‍🏫 ${g.id ? `طالبات المعلمة ${esc(g.name)}` : 'بدون معلمة في هذه الدورة'}</h4>${g.items.map(row).join('')}</section>`).join('');
  const draw = () => { box.innerHTML = `${a.ready ? '' : '<div class="alert warn">لتسجيل علامات المعلمات نفّذي ملف 063_juz_exams.sql في Supabase.</div>'}
    ${undo ? `<div class="alert" id="ja-undo" role="status">تم اعتماد ${esc(undo.name)}: ${undo.r === 'passed' ? 'اجتازت' : 'لم تجتز'} <button type="button" class="btn sm ghost" data-undo>تراجع</button></div>` : ''}
    ${a.asked.length ? groups(a.asked) : '<div class="muted">لا توجد اختبارات بانتظار موافقتك.</div>'}
    ${a.rest.length ? `<details id="ja-rest" ${restOpen ? 'open' : ''} style="margin-top:1.1rem"><summary style="cursor:pointer"><b>لم يُسجَّل لهن اختبار (${a.rest.length})</b></summary><div class="muted" style="margin-top:.3rem">إذا ما اختبرن ما تحتاجين تسوين شي، وأسماؤهن ترجع في أي دورة قادمة يسجلن فيها.</div>${groups(a.rest)}</details>` : ''}`;
    box.querySelector('#ja-rest')?.addEventListener('toggle', e => { restOpen = e.target.open; }); };
  const reload = async () => { a = await loadApprovals(course); pick = null; draw(); };

  async function approve(x) {
    const $ = s => box.querySelector(s), r = pick.r, base = { student_id: x.s.student_id, course_id: course.id, juz_no: x.n }, file = $('#ja-file')?.files[0], issued = $('#ja-issued')?.value || today();
    if (!$('#ja-day').value) return toast('حددي تاريخ الاختبار', 'warn');
    await run(sb.from('juz_tests').upsert({ ...base, result: r, tested_on: $('#ja-day').value, score: $('#ja-note').value.trim() || null }, { onConflict: 'student_id,course_id,juz_no' }));
    changed = true; undo = { base, r, name: x.s.full_name, cert: null };
    if (file) try { undo.cert = await saveCertificate({ base, file, issuedOn: issued }); } catch (e) { toast(`سُجّل الاجتياز، لكن لم تُرفع الشهادة: ${e.message} ارفعيها من «📎 رفع شهادة» في الجدول.`, 'warn', 9000); }
    await reload();
  }
  async function revert() {
    if (undo.cert) { await run(sb.from('certificate_files').delete().eq('certificate_id', undo.cert)); await run(sb.from('certificates').update({ issued: false, issued_on: null }).eq('id', undo.cert)); }
    let q = sb.from('juz_tests').update({ result: 'not_tested', tested_on: null, score: null }); for (const [k, v] of Object.entries(undo.base)) q = q.eq(k, v);
    await run(q); undo = null; await reload();
  }
  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-r], [data-ok], [data-undo]'); if (!b) return;
    const k = b.closest('[data-k]')?.dataset.k;
    if (b.dataset.r) { pick = { k, r: b.dataset.r }; undo = null; draw(); return box.querySelector(`[data-k="${k}"] [data-r="${pick.r}"]`).focus({ preventScroll: true }); }
    b.disabled = true;
    try { await ('ok' in b.dataset ? approve(find(k)) : revert()); } catch (err) { toastError(err); }
    b.disabled = false;
  });
  draw();
}
