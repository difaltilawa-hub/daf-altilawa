-- تحديث 025: المعلمة تغيّر مستوى طالباتها (من صفحتها)
--  • المسموح: المديرة/المُدخلة كما كان، والمعلمة لطالبة في إحدى فتراتها في نفس الدورة فقط.
--  • يُحفظ الانتقال في سجل المستويات وسجل الطالبة كما في السابق.
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'my_teacher_id') then raise exception 'نفّذي ملف 013 أولًا'; end if;
end $$;

create or replace function public.change_level(
  p_student uuid, p_course uuid, p_level uuid, p_date date default current_date, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare prev uuid; lid uuid; fromname text; toname text;
begin
  if not (public.can_edit() or (public.is_teacher() and exists (
      select 1 from public.period_students ps join public.teacher_periods p on p.id = ps.period_id
      where ps.student_id = p_student and p.course_id = p_course and p.teacher_id = public.my_teacher_id()))) then
    raise exception 'ليست لديك صلاحية تغيير مستوى هذه الطالبة' using errcode = '42501';
  end if;
  if not exists (select 1 from public.enrollments where student_id = p_student and course_id = p_course) then
    raise exception 'الطالبة غير مسجلة في هذه الدورة';
  end if;
  if not exists (select 1 from public.levels where id = p_level) then raise exception 'المستوى غير موجود'; end if;
  prev := public.level_at(p_student, p_course, coalesce(p_date, current_date));
  if prev = p_level then raise exception 'المستوى المختار هو نفس مستوى الطالبة في هذا التاريخ'; end if;
  insert into public.level_changes(student_id, course_id, from_level_id, to_level_id, changed_on, note)
  values (p_student, p_course, prev, p_level, coalesce(p_date, current_date), p_note)
  returning id into lid;
  select name into fromname from public.levels where id = prev;
  select name into toname from public.levels where id = p_level;
  insert into public.student_actions(student_id, course_id, action_type, action_date, details, note)
  values (p_student, p_course, 'level_change', coalesce(p_date, current_date),
          coalesce(fromname,'—') || ' ← ' || toname
            || case when public.is_teacher() and not public.can_edit() then ' (المعلمة)' else '' end, p_note);
  return lid;
end $$;
grant execute on function public.change_level(uuid, uuid, uuid, date, text) to authenticated;
