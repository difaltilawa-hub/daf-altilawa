// لصق جهات الاتصال وتسجيلهن في دورة، من صفحة «الطالبات» (تحديث 071)
import { sb, run, rpc, fetchAll, getCourses, getLevels, levelsForCourse, lastLevels, canEdit } from './db.js';
import { esc, options, modal, toast, toastError, arCompare } from './ui.js';
import { icon } from './icons.js';
import { readTableFile } from './xlsx.js';
import { nameToSave } from './cleanname.js';
import { parseContacts, matchContacts, samePhone, bareName } from './contactsparse.js';

const women = n => n === 1 ? 'طالبة واحدة' : n === 2 ? 'طالبتان' : n >= 3 && n <= 10 ? `${n} طالبات` : `${n} طالبة`;
const okPhone = p => /^\+?[0-9]{5,19}$/.test(p);
const ONLY = 'none'; // بدون دورة: الأسماء والأرقام فقط
let draft = '', draftCourse = ''; // ما لُصق ولم يُحفظ يبقى إن أُغلقت النافذة بالخطأ

export async function openContactsPaste({ onSaved }) {
  const courses = canEdit('courses') ? await getCourses() : [], levels = await getLevels();
  const m = modal({ title: '📱 إضافة الطالبات من جهات الاتصال', wide: true, body: '<div id="cp"></div>', foot: '<span id="cp-foot" style="display:contents"></span><button class="btn ghost" data-close>إغلاق</button>' });
  const box = m.el.querySelector('#cp'), foot = m.el.querySelector('#cp-foot'), scroller = m.el.querySelector('.modal-body');
  let files = []; // محتوى الملفات المرفقة: نص أو صفوف جدول

  function write() {
    box.onclick = box.onchange = box.oninput = null;
    box.innerHTML = `<div class="field"><label>الدورة التي ستُسجَّل فيها الطالبات *</label><select id="cp-course"><option value="">— اختاري الدورة —</option>${options([...courses].reverse(), draftCourse)}<option value="${ONLY}" ${draftCourse === ONLY ? 'selected' : ''}>بدون دورة: حفظ الأسماء والأرقام فقط</option></select></div>
      <div class="field"><label>الأسماء والأرقام</label><textarea id="cp-text" rows="10" style="width:100%" placeholder="سارة محمد 🌸 0501234567&#10;نورة خالد 🌸&#10;+966 55 123 4567">${esc(draft)}</textarea>
        <div class="help">الصقيها كما هي: الاسم ورقمه في سطر واحد، أو الرقم في السطر الذي بعده. لا يُحفظ شيء قبل أن تراجعيه.</div></div>
      <div class="field"><label>أو أرفقي ملف جهات الاتصال من الجوال (vcf) أو Excel أو CSV</label><input type="file" id="cp-file" multiple accept=".vcf,.xlsx,.csv,.txt,text/vcard,text/x-vcard,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><div id="cp-files" class="help"></div></div>`;
    foot.innerHTML = `<button class="btn" id="cp-go">${icon('search')} مراجعة الأسماء</button>`;
    const ta = box.querySelector('#cp-text'), sel = box.querySelector('#cp-course');
    ta.addEventListener('input', () => { draft = ta.value; });
    sel.addEventListener('change', () => { draftCourse = sel.value; });
    box.querySelector('#cp-file').addEventListener('change', async e => {
      files = []; const notes = [];
      for (const f of e.target.files) {
        try { const x = /\.(vcf|txt)$/i.test(f.name) || /vcard/i.test(f.type) ? await f.text() : await readTableFile(f); files.push(x); notes.push(`✓ ${esc(f.name)}: ${parseContacts(x).entries.length} اسم`); }
        catch (err) { notes.push(`⚠ ${esc(f.name)}: ${esc(err.message)}`); }
      }
      box.querySelector('#cp-files').innerHTML = notes.join('<br>');
    });
    foot.querySelector('#cp-go').addEventListener('click', async ev => {
      if (!sel.value) return toast('اختاري الدورة أولًا', 'warn');
      const all = [ta.value, ...files].map(parseContacts), entries = all.flatMap(x => x.entries), orphans = [...new Set(all.flatMap(x => x.orphans))];
      if (!entries.length) return toast(orphans.length ? 'وجدت أرقامًا بدون أسماء' : 'لم أجد أسماء في النص', 'warn');
      const b = ev.target.closest('button'); b.disabled = true;
      try { await review(entries, orphans, sel.value); } catch (err) { toastError(err); b.disabled = false; }
    });
  }

  async function review(entries, orphans, courseId, before = '') {
    const course = courses.find(c => c.id === courseId) || null;
    const [students, aliases, last] = await Promise.all([
      fetchAll(() => sb.from('students').select('id, full_name, student_no, phone, enrollments(course_id)').order('student_no')),
      fetchAll(() => sb.from('student_aliases').select('id, student_id, alias').order('id')),
      course ? lastLevels(course) : new Map(),
    ]);
    const byId = new Map(students.map(s => [s.id, s])), sorted = [...students].sort((a, b) => arCompare(a.full_name, b.full_name)), cById = new Map((await getCourses()).map(c => [c.id, c]));
    const lv = course ? levelsForCourse(levels, course) : [], here = s => !!course && s.enrollments.some(e => e.course_id === course.id);
    const lastCourse = s => s.enrollments.map(e => cById.get(e.course_id)).filter(Boolean).sort((a, b) => (b.course_no || 0) - (a.course_no || 0))[0]?.name;
    // act: new طالبة جديدة | same طالبة مسجلة (sid) | null لم تُحسم. on: تُحفظ أو تُترك
    const rows = matchContacts(entries, students, aliases).filter(r => r.kind !== 'dup'), dups = entries.length - rows.length;
    rows.forEach((r, i) => { r.i = i; r.on = true; r.first = r.name; r.name = nameToSave(r.name); r.act = r.kind === 'ask' ? null : r.kind === 'match' ? 'same' : 'new'; r.sid = r.s?.id || ''; });
    // سجل واحد لجهتي اتصال: تُسأل عن الثانية
    const used = new Map(); rows.forEach(r => { if (!r.sid) return; if (used.has(r.sid)) { r.kind = 'ask'; r.act = null; r.cands = [{ s: r.s, why: 'اختيرت لاسم آخر في القائمة' }]; r.sid = ''; } else used.set(r.sid, r); });
    rows.forEach(r => { r.sec = r.kind === 'ask' ? 'ask' : r.act === 'new' ? 'new' : here(byId.get(r.sid)) ? 'here' : 'old'; });

    const who = s => `<b>${esc(s.full_name)}</b> <small class="muted">رقم ${s.student_no}${s.phone ? ` · <span dir="ltr">${esc(s.phone)}</span>` : ''}${lastCourse(s) ? ` · آخر دورة: ${esc(lastCourse(s))}` : ''}</small>`;
    const phoneInfo = r => { // رقم الطالبة المسجلة: الفارغ يُكمَّل، والمختلف لا يتغير إلا باختيارها
      const s = byId.get(r.sid); if (!r.phone || !canEdit('students') || samePhone(s.phone, r.phone)) return '';
      return s.phone ? `<label class="check" style="display:flex;gap:.4rem;align-items:center"><input type="checkbox" data-upd ${r.upd ? 'checked' : ''}> <small>تغيير رقمها من <span dir="ltr">${esc(s.phone)}</span> إلى <span dir="ltr">${esc(r.phone)}</span></small></label>` : `<span class="badge info">سيُضاف رقمها <span dir="ltr">${esc(r.phone)}</span></span>`;
    };
    const change = '<button type="button" class="btn sm ghost" data-reset>تغيير</button>';
    const cell = r => {
      if (r.picking) return `<div class="cp-acts"><select class="inline-input" data-choose aria-label="الطالبة المقصودة"><option value="">— اختاري الطالبة —</option>${sorted.map(s => `<option value="${s.id}">${esc(s.full_name)} — ${s.student_no}</option>`).join('')}</select><button type="button" class="btn sm ghost" data-back>رجوع</button></div>`;
      if (!r.act) return `<div class="cp-q">هل هي نفسها؟</div>${r.cands.map(c => `<div class="cp-cand"><button type="button" class="btn sm secondary" data-same="${c.s.id}">${icon('check')} نعم، هي</button><div>${who(c.s)}<br><span class="badge warn">${esc(c.why)}</span>${here(c.s) ? ' <span class="badge grey">مسجلة في الدورة</span>' : ''}</div></div>`).join('')}
        <div class="cp-acts"><button type="button" class="btn sm" data-new>${icon('plus')} لا، طالبة جديدة</button><button type="button" class="btn sm ghost" data-pick>طالبة أخرى من السجل</button></div>`;
      if (r.act === 'new') return `<div class="cp-acts"><input class="inline-input" data-name maxlength="150" value="${esc(r.name)}" aria-label="الاسم"><input class="inline-input" data-phone dir="ltr" inputmode="tel" maxlength="20" value="${esc(r.phone)}" placeholder="بدون رقم" aria-label="رقم التواصل"></div><div class="cp-acts"><span class="badge info">طالبة جديدة</span>${r.sec === 'ask' ? change : '<button type="button" class="btn sm ghost" data-pick>هي مسجلة من قبل</button>'}</div>`;
      const s = byId.get(r.sid); return `<div>${who(s)}</div><div class="cp-acts"><span class="badge ${here(s) ? 'grey' : 'ok'}">${here(s) ? 'مسجلة في الدورة من قبل' : 'هي نفسها'}</span>${phoneInfo(r)}${change}</div>`;
    };
    const rowHtml = r => `<tr data-i="${r.i}" class="${!r.act ? 'cp-open' : ''}${r.on ? '' : ' cp-off'}"><td><input type="checkbox" data-on ${r.on ? 'checked' : ''} aria-label="إضافة ${esc(r.first)}"></td><td class="cp-name"><b>${esc(r.first)}</b>${r.phone ? `<br><small dir="ltr">${esc(r.phone)}</small>` : ''}</td><td>${cell(r)}</td></tr>`;
    const table = l => `<div class="table-wrap"><table class="cp-table"><thead><tr><th></th><th>جهة الاتصال</th><th>في السجل</th></tr></thead><tbody>${l.map(rowHtml).join('')}</tbody></table></div>`;
    const sec = (k, title, hint, fold = false) => { const l = rows.filter(r => r.sec === k); if (!l.length) return ''; return fold ? `<details class="cp-sec" id="cp-${k}"><summary>${title} (${l.length})</summary>${hint ? `<div class="muted">${hint}</div>` : ''}${table(l)}</details>` : `<section class="cp-sec" id="cp-${k}"><h4>${title} (${l.length})</h4>${hint ? `<div class="muted">${hint}</div>` : ''}${table(l)}</section>`; };
    box.innerHTML = `${before}<div class="alert ok" id="cp-sum"></div>
      ${sec('ask', '🤔 أسماء متشابهة تحتاج اختيارك', 'اختلاف الإيموجي لا يُحسب. ما لم تختاري لها لا تُضاف ولا توقف البقية.')}
      ${sec('new', '🌱 طالبات جديدات', 'يُسجَّلن بالاسم صافيًا بدون إيموجي ولا نقاط، ويمكنك تعديله هنا.')}
      ${sec('old', '🌷 طالبات مسجلات من قبل', course ? 'تُسجَّل كل واحدة في الدورة بسجلها السابق، واسمها القديم لا يتغير.' : 'لا يُضاف لهن سجل جديد، ويُكمَّل الرقم الناقص.')}
      ${sec('here', '✓ مسجلات في هذه الدورة من قبل', '', true)}
      ${orphans.length ? `<details class="cp-sec"><summary>أرقام لم أجد لها اسمًا (${orphans.length})</summary><div class="muted">هذه لا تُضاف. اكتبي الاسم بجانب الرقم في القائمة إن كانت طالبة.</div><div dir="ltr" class="cp-nums">${orphans.map(p => `<span class="badge grey">${esc(p)}</span>`).join(' ')}</div></details>` : ''}`;
    foot.innerHTML = `<button class="btn" id="cp-save"></button><button class="btn secondary" id="cp-back">رجوع للقائمة</button>`;
    scroller.scrollTop = 0;

    const fills = r => { const s = byId.get(r.sid); return r.act === 'same' && r.phone && canEdit('students') && okPhone(r.phone) && !samePhone(s.phone, r.phone) && (!s.phone || r.upd); };
    const joins = r => r.act === 'new' || (r.act === 'same' && course && !here(byId.get(r.sid)));
    const ready = () => rows.filter(r => r.on && r.act && (joins(r) || fills(r)));
    const totals = () => {
      const l = ready(), n = l.filter(r => r.act === 'new').length, o = l.filter(r => r.act === 'same' && joins(r)).length, p = l.filter(fills).length, open = rows.filter(r => r.on && !r.act).length;
      box.querySelector('#cp-sum').innerHTML = `${course ? `الدورة: <b>${esc(course.name)}</b><br>` : ''}جديدات: <b>${n}</b>${course ? ` · مسجلات من قبل وستُضاف لهن الدورة: <b>${o}</b>` : ''}${p ? ` · أرقام ستُحفظ لمسجلات: <b>${p}</b>` : ''}${open ? ` · تحتاج اختيارك: <b>${open}</b>` : ''}${dups ? `<br><small>${dups} اسم مكرر في القائمة أُخذ مرة واحدة.</small>` : ''}`;
      const b = foot.querySelector('#cp-save'); b.innerHTML = `${icon('check')} حفظ (${l.length})`; b.disabled = !l.length;
    };
    const redraw = r => { box.querySelector(`tr[data-i="${r.i}"]`).outerHTML = rowHtml(r); totals(); };
    const setSame = (r, sid) => {
      const other = rows.find(x => x !== r && x.act === 'same' && x.sid === sid);
      if (other) return toast(`«${byId.get(sid).full_name}» مختارة لاسم آخر في القائمة: ${other.first}`, 'warn');
      r.act = 'same'; r.sid = sid; r.picking = false; r.upd = false; redraw(r);
    };
    totals();
    box.onclick = e => {
      const tr = e.target.closest('tr[data-i]'), b = e.target.closest('button'); if (!tr || !b) return; const r = rows[+tr.dataset.i];
      if (b.dataset.same) setSame(r, b.dataset.same);
      else if ('new' in b.dataset) { r.act = 'new'; r.sid = ''; redraw(r); }
      else if ('pick' in b.dataset) { r.picking = true; redraw(r); }
      else if ('back' in b.dataset) { r.picking = false; redraw(r); }
      else if ('reset' in b.dataset) { if (!r.cands.length && r.sid) r.cands = [{ s: byId.get(r.sid), why: 'الاسم نفسه' }]; r.sid = ''; r.act = r.cands.length ? null : 'new'; redraw(r); }
    };
    box.onchange = e => {
      const tr = e.target.closest('tr[data-i]'); if (!tr) return; const r = rows[+tr.dataset.i], t = e.target;
      if (t.matches('[data-choose]')) { if (t.value) setSame(r, t.value); if (r.picking) t.value = ''; }
      else if (t.matches('[data-on]')) { r.on = t.checked; tr.classList.toggle('cp-off', !r.on); totals(); }
      else if (t.matches('[data-upd]')) { r.upd = t.checked; totals(); }
    };
    box.oninput = e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const r = rows[+tr.dataset.i]; if (e.target.matches('[data-name]')) r.name = e.target.value; if (e.target.matches('[data-phone]')) r.phone = e.target.value.trim(); };
    foot.querySelector('#cp-back').addEventListener('click', () => { files = []; write(); });
    foot.querySelector('#cp-save').addEventListener('click', async ev => {
      const list = ready(), fresh = list.filter(r => r.act === 'new'), clean = p => String(p || '').replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[\s()\-]/g, '');
      const bad = fresh.find(r => r.name.trim().length < 2 || (r.phone && !okPhone(clean(r.phone))));
      if (bad) { box.querySelector(`tr[data-i="${bad.i}"]`).scrollIntoView({ block: 'center' }); return toast(bad.name.trim().length < 2 ? 'اكتبي اسم الطالبة' : `رقم «${bad.name}» غير صالح`, 'warn'); }
      const b = ev.target.closest('button'); b.disabled = true; b.textContent = 'جارٍ الحفظ…';
      const auto = r => lv.some(l => l.id === last.get(r.sid)) ? last.get(r.sid) : lv[0]?.id;
      const items = list.filter(joins).map(r => ({ name: r.act === 'new' ? nameToSave(r.name) : r.first, action: r.act === 'new' ? 'new' : 'existing', student_id: r.sid || null, level_id: auto(r) || null, status: null,
        alias: r.act === 'same' && bareName(r.first).includes(' ') && bareName(r.first) !== bareName(byId.get(r.sid).full_name), phone: r.act === 'new' ? clean(r.phone) || null : null }));
      try {
        // الأرقام أولًا، ثم التسجيل على دفعات. ما حُفظ قبل أي خطأ يظهر «مسجلة من قبل» عند إعادة المراجعة ولا يتكرر
        const nums = list.filter(fills); for (let i = 0; i < nums.length; i += 8) await Promise.all(nums.slice(i, i + 8).map(r => run(sb.from('students').update({ phone: r.phone }).eq('id', r.sid))));
        for (let i = 0; i < items.length; i += 60) {
          const part = items.slice(i, i + 60);
          if (course) await rpc('commit_import', { p_course: course.id, p_items: part, p_source: 'جهات الاتصال' });
          else await run(sb.from('students').insert(part.map(x => ({ full_name: x.name, phone: x.phone }))));
        }
        const left = rows.filter(r => r.on && !r.act), text = `تم الحفظ: ${items.length ? women(items.length) : ''}${items.length && nums.length ? '، و' : ''}${nums.length ? `أرقام ${women(nums.length)}` : ''}`;
        draft = left.map(r => `${r.first}${r.phone ? ` ${r.phone}` : ''}`).join('\n'); files = []; toast(text); onSaved?.();
        if (left.length) await review(left.map(r => ({ name: r.first, phone: r.phone })), [], courseId, `<div class="alert ok">✓ ${text}. بقي ${left.length} تحتاج اختيارك.</div>`);
        else m.close();
      } catch (err) { toastError(err); await review(rows.filter(r => r.on).map(r => ({ name: r.act === 'new' ? r.name : r.first, phone: r.phone })), orphans, courseId).catch(() => { b.disabled = false; totals(); }); }
    });
  }
  write();
  return m;
}
