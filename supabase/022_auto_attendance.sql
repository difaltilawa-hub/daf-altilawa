-- تحديث 022: «الحضور والإنجاز» مقسّم مثل صفحات المشرفات + تعبئة تلقائية من رموز المشرفات
--  • ترتيب الخانات بالأيام: تلاوة اليوم الأول ← بطاقة اليوم الأول ← تلاوة اليوم الثاني ← بطاقة اليوم الثاني.
--  • آخر لقاء في الدورة (آخر أسبوع، آخر يوم) بدون بطاقة.
--  • courses.auto_attendance: الدورة تتعبأ تلقائيًا من متابعة المشرفات (للعرض فقط في صفحة الحضور).
--    يُفعَّل للدورة رقم 9 وما بعدها وللدورات الجديدة، ويمكن تغييره من «تعديل الدورة».
--  • التحويل: رمز عادي = حاضرة/أنجزت، رمز غياب = غائبة (بعذر إذا كان اسم الرمز فيه «بعذر» وليس «بدون»)،
--    إنجاز ناقص = أنجزت مع ملاحظة «إنجاز ناقص»، بطاقة بعد غياب التلاوة = «غياب تابع» (لا يُحتسب)،
--    أول لقاء مع المعلمة (بدون رمز) = حاضرة.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sup_groups' and column_name = 'own_symbols') then
    raise exception 'نفّذي ملف 017 أولًا (ثم 018 و021)';
  end if;
end $$;

alter table public.courses add column if not exists auto_attendance boolean not null default true;
alter table public.attendance add column if not exists source text not null default 'manual';
do $$ begin
  if not exists (select 1 from public.courses where auto_attendance is false) then
    update public.courses set auto_attendance = (course_no >= 9);
  end if;
end $$;

-- «غياب تابع» حالة جديدة لا تدخل في الحضور ولا الغياب
alter table public.attendance drop constraint if exists attendance_status_check;
alter table public.attendance add constraint attendance_status_check check (status in ('present', 'absent', 'followup'));
alter table public.attendance drop constraint if exists attendance_check;
alter table public.attendance add constraint attendance_check check ((status in ('present', 'followup') and excuse is null) or (status = 'absent' and excuse is not null));

create or replace view public.v_attendance_summary with (security_invoker = true) as
select e.student_id, e.course_id,
  count(r.id) filter (where r.kind = 'meeting')                                                as meetings_eligible,
  count(a.id) filter (where r.kind = 'meeting' and a.status = 'present')                      as meetings_present,
  count(r.id) filter (where r.kind = 'card' and a.status is distinct from 'followup')          as cards_eligible,
  count(a.id) filter (where r.kind = 'card' and a.status = 'present')                         as cards_done,
  count(r.id) filter (where a.status is distinct from 'followup')                             as eligible,
  count(a.id) filter (where a.status = 'present')                                             as present,
  count(a.id) filter (where a.status = 'absent' and a.excuse = 'excused')                     as absent_excused,
  count(a.id) filter (where a.status = 'absent' and a.excuse = 'unexcused')                   as absent_unexcused,
  count(r.id) - count(a.id)                                                                    as unrecorded,
  case when count(a.id) filter (where a.status <> 'followup') = 0 then null
       else round(100.0 * count(a.id) filter (where a.status = 'present') / count(a.id) filter (where a.status <> 'followup'), 1) end as attendance_rate
from public.enrollments e
join public.course_requirements r on r.course_id = e.course_id
  and (e.withdrawn_on is null or r.due_date is null or r.due_date <= e.withdrawn_on)
left join public.attendance a on a.requirement_id = r.id and a.student_id = e.student_id
group by e.student_id, e.course_id;

-- ترتيب أنواع الاستحقاق بالأيام: لقاء1، بطاقة1، لقاء2، بطاقة2 …
with m as (select id, row_number() over (order by sort_order, name) n from public.requirement_types where kind = 'meeting'),
     c as (select id, row_number() over (order by sort_order, name) n from public.requirement_types where kind = 'card')
update public.requirement_types t set sort_order = x.s
from (select id, n * 2 - 1 s from m union all select id, n * 2 s from c) x where x.id = t.id;
update public.course_requirements r set sort_order = r.week_no * 100 + t.sort_order
from public.requirement_types t where t.id = r.requirement_type_id;

-- إنشاء الاستحقاقات بدون بطاقة آخر لقاء
create or replace function public.generate_course_requirements(p_course uuid)
returns int language plpgsql set search_path = public as $$
declare c record; rt record; wk int; n int := 0; last_card uuid;
begin
  perform public.require_editor();
  select * into c from public.courses where id = p_course;
  if not found then raise exception 'الدورة غير موجودة'; end if;
  select id into last_card from public.requirement_types where is_active and kind = 'card' order by sort_order desc, name desc limit 1;
  for wk in 1..c.weeks_count loop
    for rt in select * from public.requirement_types where is_active order by sort_order, name loop
      if wk = c.weeks_count and rt.id = last_card then continue; end if;
      insert into public.course_requirements(course_id, week_no, requirement_type_id, title, kind, due_date, sort_order)
      values (p_course, wk, rt.id, rt.name, rt.kind,
              case when c.start_date is not null then c.start_date + (wk * 7 - 1) end, wk * 100 + rt.sort_order)
      on conflict (course_id, week_no, title) do nothing;
      if found then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end $$;

-- حذف بطاقة آخر لقاء من الدورات الموجودة (إذا لم يُسجَّل فيها شيء)
delete from public.course_requirements r
using public.courses c
where c.id = r.course_id and r.week_no = c.weeks_count and r.kind = 'card'
  and r.id = (select r2.id from public.course_requirements r2 where r2.course_id = r.course_id and r2.week_no = r.week_no and r2.kind = 'card' order by r2.sort_order desc limit 1)
  and (select count(*) from public.course_requirements r3 where r3.course_id = r.course_id and r3.week_no = r.week_no and r3.kind = 'card') > 1
  and not exists (select 1 from public.attendance a where a.requirement_id = r.id);

-- مزامنة طالبة واحدة في مجموعة مشرفة → جدول الحضور
create or replace function public.attendance_sync_sstudent(p_ss uuid)
returns void language plpgsql security definer set search_path = public as $$
declare ss record; c record; w int; d int; k text; rq uuid; y record; ly record;
        v_status text; v_excuse text; v_note text; first_done boolean := false; has_any boolean;
begin
  select s.id, s.student_id, g.id gid, g.course_id, coalesce(g.sessions_per_week, 2) spw into ss
    from public.sup_students s join public.sup_groups g on g.id = s.group_id where s.id = p_ss;
  if not found or ss.student_id is null or ss.course_id is null then return; end if;
  select * into c from public.courses where id = ss.course_id;
  if not found or not c.auto_attendance then return; end if;
  if not exists (select 1 from public.enrollments where student_id = ss.student_id and course_id = c.id) then return; end if;
  select exists (select 1 from public.sup_marks where sup_student_id = p_ss and kind = 'lqa') into has_any;
  for w in 1..c.weeks_count loop
    for d in 1..ss.spw loop
      foreach k in array array['lqa', 'btq'] loop
        select r.id into rq from public.course_requirements r
          where r.course_id = c.id and r.week_no = w and r.kind = case k when 'lqa' then 'meeting' else 'card' end
          order by r.sort_order offset d - 1 limit 1;
        if rq is null then continue; end if;
        select m.id, s.meaning, s.label into y from public.sup_marks m join public.sup_symbols s on s.id = m.symbol_id
          where m.sup_student_id = p_ss and m.week_no = w and m.day_no = d and m.kind = k;
        v_status := null; v_excuse := null; v_note := null;
        if k = 'lqa' then
          if y.id is not null then
            if y.meaning = 'absence' then v_status := 'absent';
            else v_status := 'present'; first_done := true; end if;
          elsif not first_done and has_any then
            v_status := 'present'; v_note := 'أول لقاء مع المعلمة'; first_done := true;
          end if;
        else
          select s.meaning into ly from public.sup_marks m join public.sup_symbols s on s.id = m.symbol_id
            where m.sup_student_id = p_ss and m.week_no = w and m.day_no = d and m.kind = 'lqa';
          if ly.meaning = 'absence' then v_status := 'followup'; v_note := 'غياب تابع';
          elsif y.id is not null then
            if y.meaning = 'absence' then v_status := 'absent';
            elsif y.meaning = 'incomplete' then v_status := 'present'; v_note := 'إنجاز ناقص';
            else v_status := 'present'; end if;
          end if;
        end if;
        if v_status = 'absent' then
          v_excuse := case when y.label ~ 'بدون' then 'unexcused' when y.label ~ 'بعذر' then 'excused' else 'unexcused' end;
        end if;
        if v_status is null then
          delete from public.attendance where student_id = ss.student_id and requirement_id = rq;
        else
          insert into public.attendance(student_id, course_id, requirement_id, status, excuse, note, source)
          values (ss.student_id, c.id, rq, v_status, v_excuse, v_note, 'auto')
          on conflict (student_id, requirement_id) do update set status = excluded.status, excuse = excluded.excuse,
            note = excluded.note, source = 'auto', recorded_at = now()
          where (public.attendance.status, public.attendance.excuse, public.attendance.note, public.attendance.source)
                is distinct from (excluded.status, excluded.excuse, excluded.note, 'auto');
        end if;
      end loop;
    end loop;
  end loop;
end $$;
revoke all on function public.attendance_sync_sstudent(uuid) from public, anon, authenticated;

create or replace function public.attendance_sync_course(p_course uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select s.id from public.sup_students s join public.sup_groups g on g.id = s.group_id
           where g.course_id = p_course and s.student_id is not null loop
    perform public.attendance_sync_sstudent(r.id);
  end loop;
end $$;
revoke all on function public.attendance_sync_course(uuid) from public, anon, authenticated;

-- كل تغيير في رموز المشرفات (تلاوة/بطاقة) ينعكس على الحضور
create or replace function public.trg_attendance_from_marks()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.kind in ('lqa', 'btq') then perform public.attendance_sync_sstudent(old.sup_student_id); end if;
  if tg_op in ('INSERT', 'UPDATE') and new.kind in ('lqa', 'btq') and (tg_op = 'INSERT' or new.sup_student_id <> old.sup_student_id) then
    perform public.attendance_sync_sstudent(new.sup_student_id);
  end if;
  return null;
end $$;
drop trigger if exists trg_attendance_from_marks on public.sup_marks;
create trigger trg_attendance_from_marks after insert or update or delete on public.sup_marks
  for each row execute function public.trg_attendance_from_marks();

create or replace function public.trg_attendance_from_sstudent()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.student_id is not null and (tg_op = 'INSERT' or new.student_id is distinct from old.student_id) then
    perform public.attendance_sync_sstudent(new.id);
  end if;
  return null;
end $$;
drop trigger if exists trg_attendance_from_sstudent on public.sup_students;
create trigger trg_attendance_from_sstudent after insert or update of student_id on public.sup_students
  for each row execute function public.trg_attendance_from_sstudent();

-- تفعيل التعبئة التلقائية لدورة (أو تغيير أسابيعها) يعيد المزامنة
create or replace function public.trg_attendance_course_auto()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.auto_attendance and (tg_op = 'INSERT' or not old.auto_attendance or new.weeks_count <> old.weeks_count) then
    perform public.attendance_sync_course(new.id);
  end if;
  return null;
end $$;
drop trigger if exists trg_attendance_course_auto on public.courses;
create trigger trg_attendance_course_auto after insert or update of auto_attendance, weeks_count on public.courses
  for each row execute function public.trg_attendance_course_auto();

-- في الدورة التلقائية لا يُعدَّل الحضور يدويًا
create or replace function public.trg_attendance_auto_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.status, new.excuse) is not distinct from (old.status, old.excuse) then return new; end if;
  if coalesce(new.source, 'manual') <> 'auto' and exists (select 1 from public.courses where id = new.course_id and auto_attendance) then
    raise exception 'هذه الدورة تتعبأ تلقائيًا من متابعة المشرفات — عدّلي الرمز من صفحة المشرفة';
  end if;
  return new;
end $$;
drop trigger if exists trg_attendance_auto_guard on public.attendance;
create trigger trg_attendance_auto_guard before insert or update on public.attendance
  for each row execute function public.trg_attendance_auto_guard();

-- مرة الآن لكل الدورات التلقائية
do $$ declare c record; begin
  for c in select id from public.courses where auto_attendance loop perform public.attendance_sync_course(c.id); end loop;
end $$;
