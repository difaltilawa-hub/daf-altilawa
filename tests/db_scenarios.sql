-- اختبارات سيناريوهات قاعدة البيانات (تُشغَّل على قاعدة اختبار محلية فقط)
\set ON_ERROR_STOP 1
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','admin@test.local');
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000b','viewer@test.local');
select role, is_active from public.profiles order by email;

set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}',false);

-- 1,5) طالبة + دورة
insert into students(full_name) values ('أسماء الجناحي') ;
select create_course('الدورة الأولى',1,'2026-01-01','2026-02-04','finished',null,null) as c1 \gset
select count(*) as reqs_c1 from course_requirements where course_id = :'c1';
select id as l1 from levels where sort_order=1 \gset
select id as l2 from levels where sort_order=2 \gset
select id as s1 from students where full_name='أسماء الجناحي' \gset
-- 6,12) تسجيل بمستوى أولي
select enroll_student(:'s1', :'c1', :'l1', null, '2026-01-01', null);
-- 13,15) انتقالات
select change_level(:'s1', :'c1', :'l2', '2026-01-15', 'منتصف الدورة');
select change_level(:'s1', :'c1', :'l1', '2026-01-28', null);
select current_level_name, start_level_id = :'l1' as start_l1, level_moves from v_enrollments where student_id=:'s1';
select (level_at(:'s1', :'c1', '2026-01-20') = :'l2') as level_on_20_is_l2;
-- 7,8,9) العلامات
insert into enrollment_tags(student_id,course_id,tag_id,value_bool) select :'s1',:'c1',id,true from tags where name='المقعد المجاني';
insert into tags(name,icon,color,value_type) values ('علامة جديدة','star','#aa5588','check');
select count(*) as tag_hist from tag_history;
-- 10) ملاحظة
insert into enrollment_notes(student_id,course_id,body) values (:'s1',:'c1','اختبرت في هذه الدورة');
-- 16) حضور
insert into attendance(student_id,course_id,requirement_id,status) select :'s1',:'c1',id,'present' from course_requirements where course_id=:'c1' and week_no=1;
insert into attendance(student_id,course_id,requirement_id,status,excuse) select :'s1',:'c1',id,'absent','excused' from course_requirements where course_id=:'c1' and week_no=2 and kind='meeting';
-- 17) تقييم ; 18,19) جزء
insert into evaluations(student_id,course_id,level_id,curriculum,recitation_status) values (:'s1',:'c1',:'l1','جزء عم','جيدة');
insert into juz_progress(student_id,course_id,juz_no,completed,completed_on) values (:'s1',:'c1',30,true,'2026-02-01');
insert into juz_tests(student_id,course_id,juz_no,result,tested_on) values (:'s1',:'c1',30,'passed','2026-02-03');
-- 2,3) استيراد دورة ثانية: أسماء موجودة + جديدة
select create_course('الدورة الثانية',2,'2026-03-01','2026-04-04','running',null,null) as c2 \gset
select commit_import(:'c2', jsonb_build_array(
  jsonb_build_object('name','اسماء الجناحى','action','existing','student_id',:'s1','level_id',:'l2','alias',true),
  jsonb_build_object('name','سارة الجناحي','action','new','level_id',:'l1')), 'test');
select full_name, participation_status from v_enrollments where course_id=:'c2' order by full_name;
-- 20) بقاء بيانات الدورة الأولى
select count(*) as c1_notes from enrollment_notes where course_id=:'c1';
select current_level_name as c1_level_unchanged from v_enrollments where course_id=:'c1';
select count(*) as tags_in_c2 from enrollment_tags where course_id=:'c2';
-- 21) انسحاب
select id as s2 from students where full_name='سارة الجناحي' \gset
insert into attendance(student_id,course_id,requirement_id,status) select :'s2',:'c2',id,'present' from course_requirements where course_id=:'c2' and week_no in (1,2);
select change_participation(:'s2', :'c2', 'withdrawn', '2026-03-10', 'ظروف');
select eligible, present, attendance_rate from v_attendance_summary where student_id=:'s2' and course_id=:'c2';
\set ON_ERROR_STOP 0
-- يجب أن يفشل: تسجيل حضور بعد الانسحاب
insert into attendance(student_id,course_id,requirement_id,status) select :'s2',:'c2',id,'present' from course_requirements where course_id=:'c2' and week_no=4 limit 1;
-- يجب أن يفشل: تسجيل مكرر
select enroll_student(:'s1', :'c2', :'l1');
\set ON_ERROR_STOP 1
select action_type, action_date from student_actions where student_id=:'s2' order by created_at;
select dashboard_stats(null)->'course'->>'total_enrolled' as c2_total, dashboard_stats(null)->>'juz_completed_total' as juz;
select * from levels_on_date(:'c1','2026-01-20');
-- صلاحيات: المستخدمة غير المفعّلة لا ترى شيئًا ولا تعدّل
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}',false);
select count(*) as viewer_sees_students from students;
\set ON_ERROR_STOP 0
insert into students(full_name) values ('محاولة غير مصرحة');
\set ON_ERROR_STOP 1
reset role;
set role anon;
\set ON_ERROR_STOP 0
select count(*) from students;
\set ON_ERROR_STOP 1
reset role;
select count(*) as audit_rows from audit_log;
