-- =====================================================================
--  تحديث 006: صلاحية «مشرفة عامة» + توسيع صلاحية «مشرفة»
--  يُنفَّذ بعد 004 و005 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ ولا يحذف بيانات.
--  • مشرفة عامة (general_supervisor): كل صلاحيات المديرة.
--  • مشرفة (supervisor): مجموعاتها وطالباتها (تعديل)، وتعديل البيانات الأساسية لطالباتها المربوطات،
--    واطلاع فقط على صفحات المعلمات وتقييم طالباتها عند المعلمة. لا ترى بقية الطالبات.
-- =====================================================================

-- 1) الصلاحية الجديدة
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop execute format('alter table public.profiles drop constraint %I', c); end loop;
end $$;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','general_supervisor','editor','viewer','supervisor'));
comment on table public.profiles is 'المستخدمون: admin مديرة، general_supervisor مشرفة عامة (كل الصلاحيات)، editor مُدخلة بيانات، viewer اطلاع فقط، supervisor مشرفة';

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('admin','general_supervisor','editor','viewer'), false)
$$;
create or replace function public.can_edit()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('admin','general_supervisor','editor'), false)
$$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('admin','general_supervisor'), false)
$$;
create or replace function public.is_supervisor()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() = 'supervisor', false)
$$;

-- 2) هل الطالبة من طالبات المشرفة؟ (مربوطة باسم في إحدى مجموعاتها)
create or replace function public.sup_my_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_supervisor() and exists (
    select 1 from public.sup_students ss join public.sup_members m on m.group_id = ss.group_id
    where ss.student_id = p_student and m.user_id = auth.uid())
$$;

-- 3) القراءة للمشرفة
do $$
declare t text;
begin
  -- جداول مرجعية لعرض صفحات المعلمات
  foreach t in array array['courses','levels','app_settings','teachers','teacher_periods','teacher_field_options']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "supervisor read" on public.%I', t);
      execute format('create policy "supervisor read" on public.%I for select to authenticated using (public.is_supervisor())', t);
    end if;
  end loop;
  -- بيانات الطالبات: طالباتها فقط
  foreach t in array array['enrollments','level_changes','period_students','evaluations']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "supervisor read" on public.%I', t);
      execute format('create policy "supervisor read" on public.%I for select to authenticated using (public.sup_my_student(student_id))', t);
    end if;
  end loop;
end $$;
drop policy if exists "supervisor read" on public.students;
create policy "supervisor read" on public.students for select to authenticated using (public.sup_my_student(id));

-- 4) تعديل المشرفة للبيانات الأساسية لطالباتها (الاسم، الجوال، الملاحظات فقط)
drop policy if exists "supervisor update" on public.students;
create policy "supervisor update" on public.students for update to authenticated
  using (public.sup_my_student(id)) with check (public.sup_my_student(id));
create or replace function public.students_supervisor_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_supervisor() and not public.can_edit() then
    if new.general_status is distinct from old.general_status or new.registered_on is distinct from old.registered_on then
      raise exception 'المشرفة تعدّل الاسم والجوال والملاحظات فقط' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_students_supervisor_guard on public.students;
create trigger trg_students_supervisor_guard before update on public.students
  for each row execute function public.students_supervisor_guard();

-- 5) ربط أسماء المجموعة بسجل الطالبات: أسماء طالبات دورة المجموعة فقط
create or replace function public.sup_course_roster(p_group uuid)
returns table (student_id uuid, full_name text, student_no bigint)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, s.student_no
  from public.sup_groups g join public.enrollments e on e.course_id = g.course_id join public.students s on s.id = e.student_id
  where g.id = p_group and public.sup_can_read(p_group)
$$;
grant execute on function public.sup_course_roster(uuid) to authenticated;

-- لا تربط المشرفة اسمًا إلا بطالبة مسجلة في دورة المجموعة
create or replace function public.sup_students_link_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.student_id is not null and new.student_id is distinct from (case when tg_op = 'UPDATE' then old.student_id end)
     and not public.can_edit() then
    if not exists (select 1 from public.sup_groups g join public.enrollments e on e.course_id = g.course_id
                   where g.id = new.group_id and e.student_id = new.student_id) then
      raise exception 'لا يمكن الربط بطالبة غير مسجلة في دورة المجموعة' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_sup_students_link_guard on public.sup_students;
create trigger trg_sup_students_link_guard before insert or update on public.sup_students
  for each row execute function public.sup_students_link_guard();

grant execute on function public.is_supervisor() to authenticated;
grant execute on function public.sup_my_student(uuid) to authenticated;
