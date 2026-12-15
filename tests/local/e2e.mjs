import { chromium } from 'playwright';
const B = 'http://localhost:8080/';
const log = (...a) => console.log('✔', ...a);
import fs from 'node:fs';
fs.mkdirSync('shots', { recursive: true });
{ const m = await import('../../js/xlsx.js'); const b = m.buildXlsx([['م', 'الاسم', 'الجوال'], [1, 'هند سالم', '0551112222'], [2, 'ريم الحربي', '0553334444'], [3, 'أسماء الجناحى', '']], 'قائمة'); fs.writeFileSync('shots/test-import.xlsx', Buffer.from(await b.arrayBuffer())); }
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ locale: 'ar', viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
const shot = n => page.screenshot({ path: `shots/${n}.png`, fullPage: false });
const toastText = async () => { await page.waitForSelector('.toast', { timeout: 8000 }); const t = await page.locator('.toast').last().innerText(); return t; };
const clearToasts = () => page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove()));
const modalSubmit = async () => { await page.click('.modal [data-submit], .modal [data-ok]'); };
const expectToast = async (re) => {
  for (let i = 0; i < 50; i++) { const all = await page.locator('.toast').allInnerTexts(); const hit = all.find(t => re.test(t)); if (hit) { await clearToasts(); return hit; }
    const err = all.find(t => /خطأ|لا يمكن|تعذّر|ليست|غير/.test(t)); if (err && i > 5) throw new Error('error toast: ' + err); await page.waitForTimeout(150); }
  throw new Error('toast not found ' + re + ' got: ' + (await page.locator('.toast').allInnerTexts()));
};
const openModal = async sel => { await page.click(sel); await page.waitForSelector('.modal'); await page.waitForTimeout(120); };
const go = async h => { await page.goto(B + h); await page.waitForTimeout(400); await page.waitForSelector('.loader', { state: 'detached', timeout: 10000 }).catch(() => {}); };

// ---- sign up first admin
await page.goto(B);
await page.fill('#email', 'admin@test.local'); await page.fill('#password', 'secret123');
await page.click('#signup');
await page.waitForSelector('#nav', { timeout: 10000 });
log('signup → first user is admin, dashboard visible');
await shot('01-dashboard-empty');

// ---- 5) create courses 1
await go('#/courses');
await openModal('#add');
await page.fill('.modal [name=start_date]', '2026-01-04'); await page.fill('.modal [name=end_date]', '2026-02-07');
await page.selectOption('.modal [name=status]', 'finished');
await modalSubmit(); await expectToast(/تم إنشاء الدورة/);
await page.waitForSelector('text=الدورة الأولى');
log('scenario 5: course created');

// ---- 1) add student manually
await go('#/students');
await openModal('#add');
await page.fill('.modal [name=full_name]', 'أسماء الجناحي');
await page.fill('.modal [name=phone]', '0500000001');
await modalSubmit(); const t1 = await expectToast(/رقم تعريفي 1001/);
log('scenario 1: student added →', t1);

// ---- 2,3) import list into course 1 (with match + duplicate in list + tashkeel variant)
await go('#/import');
await page.fill('#names', '1- أَسْمَاء الجناحي\nسارة الجناحي\nسارة  الجناحى\nنورة العتيبي\tنشطة\t0551234567\nالاسم\n');
await page.click('#analyze');
await page.waitForSelector('#commit');
const stats = await page.locator('#preview .stat .value').allInnerTexts();
log('import preview stats [total, match, new, review, dupInList, enrolled] =', stats.join(','));
if (stats.join(',') !== '4,1,2,0,1,0') throw new Error('unexpected preview stats ' + stats);
await shot('02-import-preview');
await page.click('#commit'); await page.click('.modal [data-ok]');
await page.waitForSelector('text=تم اعتماد القائمة بنجاح');
log('scenario 2,3: list committed; existing student matched, no duplicate record');

// ---- create course 2 and import with similar name needing review
await go('#/courses'); await openModal('#add');
await page.fill('.modal [name=start_date]', '2026-03-01'); await page.fill('.modal [name=end_date]', '2026-04-04');
await page.selectOption('.modal [name=status]', 'running');
await modalSubmit(); await expectToast(/تم إنشاء الدورة/);
await go('#/import');
await page.fill('#names', 'أسماء محمد الجناحي\nنوره العتيبى\nهند سالم');
await page.click('#analyze'); await page.waitForSelector('#commit');
const s2 = await page.locator('#preview .stat .value').allInnerTexts();
log('course 2 preview stats =', s2.join(','));
if (await page.isEnabled('#commit')) throw new Error('commit should be disabled while review pending');
await shot('03-import-review');
// review: same student for first
await page.locator('tr.import-row.review [data-same]').first().click();
await page.waitForTimeout(200);
if (!(await page.isEnabled('#commit'))) throw new Error('commit should be enabled after review');
await page.click('#commit'); await page.click('.modal [data-ok]');
await page.waitForSelector('text=تم اعتماد القائمة بنجاح');
log('scenario 4: similar name reviewed & merged into existing record (alias saved)');

import pg from 'pg';
const db = new pg.Pool({ host: '127.0.0.1', port: 54329, user: 'postgres', database: 'dt' });
const one = async (q, p = []) => (await db.query(q, p)).rows;
const c2 = (await one("select id from courses where course_no=2"))[0].id;
const asmaa = (await one("select id from students where student_no=1001"))[0].id;
const rowSel = name => `#rows tr:has-text("${name}")`;

// ---- 9) custom tag in settings
await go('#/settings');
await openModal('#add');
await page.fill('.modal [name=name]', 'حفظ متقن');
await page.fill('.modal [name=category]', 'تميز');
await page.click('.modal [data-icon=crown]');
await page.click('.modal [data-color="#7a6fb0"]');
await modalSubmit(); await expectToast(/تم حفظ العلامة/);
log('scenario 9: custom tag created from settings');

// ---- course 2 page
await go('#/course/' + c2);
await shot('04-course-page');
// 12) initial level displayed
const lvl0 = await page.locator(rowSel('أسماء الجناحي') + ' select[data-level]').evaluate(s => s.selectedOptions[0].textContent);
log('scenario 12: initial level =', lvl0);
// 7,8,9) toggle tags
for (const t of ['المقعد المجاني', 'الاختبار', 'حفظ متقن']) {
  await page.locator(rowSel('أسماء الجناحي') + ` button.tag-btn:has-text("${t}")`).click();
  await page.waitForSelector(rowSel('أسماء الجناحي') + ` button.tag-btn.on:has-text("${t}")`);
}
const tagsDb = await one("select t.name from enrollment_tags et join tags t on t.id=et.tag_id where et.student_id=$1 and et.course_id=$2 and value_bool order by 1", [asmaa, c2]);
log('scenarios 7,8,9: tags active in course 2 =', tagsDb.map(r => r.name).join('، '));
const tagsC1 = await one("select count(*)::int n from enrollment_tags where student_id=$1 and course_id<>$2", [asmaa, c2]);
if (tagsC1[0].n !== 0) throw new Error('tag leaked to other course');
log('   tags independent per course (course 1 has none) ✓; history rows =', (await one("select count(*)::int n from tag_history where student_id=$1", [asmaa]))[0].n);
// 10) note
await page.fill(rowSel('أسماء الجناحي') + ' form[data-note-add] input', 'اختبرت في هذه الدورة');
await page.click(rowSel('أسماء الجناحي') + ' form[data-note-add] button');
await expectToast(/تمت إضافة الملاحظة/);
await page.waitForSelector(rowSel('أسماء الجناحي') + ' .note-item:has-text("اختبرت في هذه الدورة")');
log('scenario 10: note added inside course page');
// 13) level 1 -> 2
const l2 = (await one("select id from levels where sort_order=2"))[0].id, l1 = (await one("select id from levels where sort_order=1"))[0].id;
await page.selectOption(rowSel('أسماء الجناحي') + ' select[data-level]', l2);
await page.waitForSelector('.modal'); await page.waitForTimeout(120);
await page.fill('.modal [name=date]', '2026-03-15'); await page.fill('.modal [name=note]', 'منتصف الدورة');
await modalSubmit(); await expectToast(/تم تسجيل انتقال المستوى/);
await page.waitForTimeout(600);
log('scenario 13: moved to level 2 → current =', (await one("select l.name from enrollments e join levels l on l.id=e.current_level_id where student_id=$1 and course_id=$2", [asmaa, c2]))[0].name);
// 15) back to level 1
await page.selectOption(rowSel('أسماء الجناحي') + ' select[data-level]', l1);
await page.waitForSelector('.modal'); await page.waitForTimeout(120);
await page.fill('.modal [name=date]', '2026-03-25');
await modalSubmit(); await expectToast(/تم تسجيل انتقال المستوى/);
await page.waitForTimeout(600);
const hist = await one("select coalesce(fl.name,'—') f, tl.name t, changed_on::text d from level_changes lc left join levels fl on fl.id=lc.from_level_id join levels tl on tl.id=lc.to_level_id where student_id=$1 and course_id=$2 order by lc.changed_on, lc.created_at", [asmaa, c2]);
log('scenarios 14,15: level history kept =', hist.map(h => `${h.d}: ${h.f}→${h.t}`).join(' | '));
const lvlOn = await one("select l.name from levels l where l.id = level_at($1,$2,'2026-03-20')", [asmaa, c2]);
log('   level on 2026-03-20 (by transition date) =', lvlOn[0].name, '; course 1 level unchanged =', (await one("select current_level_name from v_enrollments where student_id=$1 and course_no=1", [asmaa]))[0].current_level_name);

// ---- 11) profile shows the note under course 2 only
await go('#/student/' + asmaa);
await page.click('details.course-item[data-course="' + c2 + '"] > summary');
await page.waitForSelector('details.course-item[data-course="' + c2 + '"] .note-item:has-text("اختبرت في هذه الدورة")');
const c1id = (await one("select id from courses where course_no=1"))[0].id;
await page.click('details.course-item[data-course="' + c1id + '"] > summary');
await page.waitForTimeout(800);
const leak = await page.locator('details.course-item[data-course="' + c1id + '"] .note-item').count();
if (leak) throw new Error('note leaked into course 1');
await shot('05-profile');
log('scenario 11: note appears in profile under course 2 only; level timeline visible =', await page.locator('details.course-item[data-course="' + c2 + '"] .timeline li').count(), 'entries');

// ---- 16) attendance
await go('#/attendance?course=' + c2);
const cells = page.locator('tr:has(a:text-is("أسماء الجناحي")) button.att-cell[data-req]');
await cells.nth(0).click(); await page.waitForTimeout(400);
await cells.nth(1).click(); await page.waitForTimeout(400); await cells.nth(1).click(); await page.waitForTimeout(400);
await cells.nth(2).click(); await page.waitForTimeout(400); await cells.nth(2).click(); await page.waitForTimeout(400); await cells.nth(2).click(); await page.waitForTimeout(500);
const att = await one("select status, excuse from attendance a join course_requirements r on r.id=a.requirement_id where student_id=$1 order by r.week_no, r.sort_order", [asmaa]);
log('scenario 16: attendance saved =', att.map(a => a.status + (a.excuse ? '/' + a.excuse : '')).join(', '));
await shot('06-attendance');
// mark-all for one requirement
page.once('dialog', d => d.accept());
await page.locator('[data-all]').nth(3).click(); await page.waitForSelector('.modal [data-ok]'); await page.click('.modal [data-ok]');
await expectToast(/تم التسجيل/);
log('   bulk "✓ للكل" works; summary row:', (await page.locator('#stats .stat .value').allInnerTexts()).join(','));

// ---- 17) evaluation
await go('#/evaluations?course=' + c2);
await openModal('tr[data-sid="' + asmaa + '"] [data-edit]');
await page.fill('.modal [name=curriculum]', 'جزء عم'); await page.fill('.modal [name=recitation_status]', 'جيدة جدًا');
await page.fill('.modal [name=clear_errors]', 'لا يوجد'); await page.fill('.modal [name=recommendation]', 'الانتقال للمستوى الثاني');
await modalSubmit(); await expectToast(/تم حفظ التقييم/);
log('scenario 17: evaluation saved =', JSON.stringify((await one("select curriculum, recitation_status from evaluations where student_id=$1", [asmaa]))[0]));

// ---- 18,19) juz
await go('#/juz?course=' + c2);
await page.fill('#juz-q', 'عم'); await page.waitForTimeout(300);
const juzSel = await page.inputValue('#juz');
const r = 'tr[data-sid="' + asmaa + '"]';
await page.waitForSelector(r + ' [name=completed]');
await page.selectOption(r + ' [name=completed]', '1');
await page.selectOption(r + ' [name=result]', 'passed');
await page.fill(r + ' [name=score]', 'ممتاز');
await page.click(r + ' [data-save]'); await expectToast(/تم الحفظ/);
const jz = await one("select p.juz_no, p.completed, t.result, (select count(*) from certificates c where c.student_id=p.student_id)::int certs from juz_progress p left join juz_tests t using(student_id, course_id, juz_no) where p.student_id=$1", [asmaa]);
log('scenarios 18,19: juz search "عم" selected juz', juzSel, '→', JSON.stringify(jz[0]), '(certificate stays separate)');

// ---- 21) withdrawal of هند سالم
await go('#/course/' + c2);
await page.click(rowSel('هند سالم') + ' [data-status]');
await page.waitForSelector('.modal'); await page.waitForTimeout(120);
await page.selectOption('.modal [name=status]', 'withdrawn'); await page.fill('.modal [name=date]', '2026-03-10');
await page.fill('.modal [name=note]', 'ظروف خاصة');
await modalSubmit(); await page.waitForSelector('.modal [data-ok]'); await page.click('.modal [data-ok]');
await expectToast(/تم تحديث حالة المشاركة/);
await go('#/attendance?course=' + c2);
const hindRow = 'tr:has(a:text-is("هند سالم"))';
const locked = await page.locator(hindRow + ' button.att-cell.locked').count();
const open = await page.locator(hindRow + ' button.att-cell[data-req]:not(.locked)').count();
const hind = (await one("select id from students where full_name='هند سالم'"))[0].id;
const sum = (await one("select eligible::int, present::int from v_attendance_summary where student_id=$1", [hind]))[0];
log('scenario 21: after withdrawal on 2026-03-10 → locked cells =', locked, ', open cells =', open, ', eligible counted =', sum.eligible, '(of 20)');
await shot('07-withdrawn');
const actionsH = await one("select action_type, action_date::text from student_actions where student_id=$1 order by created_at", [hind]);
log('   actions log =', actionsH.map(a => a.action_type + '@' + a.action_date).join(', '));

// ---- 20) new course keeps old data
await go('#/courses'); await openModal('#add');
await modalSubmit(); await expectToast(/تم إنشاء الدورة/);
const keep = await one("select (select count(*) from enrollment_notes where course_id=$1)::int notes, (select count(*) from level_changes where course_id=$1)::int lc, (select count(*) from attendance where course_id=$1)::int att, (select count(*) from students)::int students", [c2]);
log('scenario 20: course 3 created; course 2 data intact =', JSON.stringify(keep));

// ---- transfer from course 2 into course 3
const c3 = (await one("select id from courses where course_no=3"))[0].id;
await go('#/course/' + c3);
await page.click('#transfer'); await page.waitForSelector('.modal [data-pick]');
await page.click('.modal #go'); await page.waitForSelector('.modal [data-ok]'); await page.click('.modal [data-ok]');
await expectToast(/تم تسجيل/);
const c3e = await one("select s.full_name, e.participation_status from enrollments e join students s on s.id=e.student_id where course_id=$1 order by 1", [c3]);
log('   transfer course 2 → 3 (withdrawn excluded by default):', c3e.map(x => x.full_name + '/' + x.participation_status).join('، '));

// ---- 6) enroll single student into course 1 (هند)
const c1 = c1id;
await go('#/course/' + c1); await openModal('#enroll');
await page.fill('.modal [name=student_label]', 'هند سالم — ' + (await one("select student_no from students where id=$1", [hind]))[0].student_no);
await modalSubmit(); await expectToast(/تم تسجيل الطالبة/);
log('scenario 6: student enrolled in a course from course page');

// ---- dashboard + reports
await go('#/?course=' + c2);
log('dashboard stats (course 2):', (await page.locator('.stats .stat').allInnerTexts()).map(s => s.replace(/\n/g, ':')).join(' | '));
await shot('08-dashboard');
await go('#/reports');
const types = await page.locator('#type option').evaluateAll(o => o.map(x => x.value));
for (const t of types) {
  await page.selectOption('#type', t); await page.waitForTimeout(300);
  if (t === 'journey') await page.selectOption('[data-f=student]', asmaa);
  if (await page.locator('[data-f=course]').count()) { const req = !(await page.locator('[data-f=course] option[value=""]').count()); await page.selectOption('[data-f=course]', c2); }
  await clearToasts();
  await page.click('#run'); await page.waitForTimeout(900);
  const errs = (await page.locator('.toast.error').allInnerTexts());
  const rows = await page.locator('#out tbody tr').count();
  if (errs.length) throw new Error('report ' + t + ' failed: ' + errs);
  log('report', t, '→ rows', rows, '|', (await page.locator('#out .alert').allInnerTexts()).join(' '));
}
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#xlsx')]);
await dl.saveAs('shots/report.xlsx');
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#csv')]);
await dl2.saveAs('shots/report.csv');
log('exports downloaded:', dl.suggestedFilename(), dl2.suggestedFilename());
await page.selectOption('#type', 'transitions'); await page.waitForTimeout(200); await page.click('#run'); await page.waitForTimeout(800);
await shot('09-report');

// ---- mobile layout
await page.setViewportSize({ width: 390, height: 844 });
await go('#/course/' + c2); await shot('10-mobile-course');
await page.click('#menu-btn'); await page.waitForTimeout(300); await shot('11-mobile-menu');
await page.setViewportSize({ width: 1400, height: 900 });

// ---- import from xlsx file (generated by app's own writer) 
await go('#/import?course=' + c3);
await page.click('[data-tab=file]');
await page.setInputFiles('#file', 'shots/test-import.xlsx');
await page.waitForSelector('#file-info .alert');
log('xlsx read:', await page.locator('#file-info .alert').innerText());
await page.click('#analyze'); await page.waitForSelector('#preview .stat');
log('xlsx import preview stats =', (await page.locator('#preview .stat .value').allInnerTexts()).join(','));

// ---- second user is pending & sees nothing
await page.click('#logout'); await page.waitForSelector('#login-form');
await page.fill('#email', 'helper@test.local'); await page.fill('#password', 'secret123');
await page.click('#signup'); await page.waitForSelector('text=بانتظار تفعيل المديرة');
log('second account is pending until admin activates it');
const visible = await page.evaluate(async () => { const db = await import('/js/db.js'); const r = await db.sb.from('students').select('id'); return r.data?.length; });
log('   pending user can read students rows =', visible);

console.log('ERRORS:', errors.filter(e => !/ERR_FAILED/.test(e)));
await browser.close(); await db.end();
