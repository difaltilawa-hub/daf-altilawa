-- =====================================================================
--  تحديث 015: ربط المعلمة بإيميلها + سجل الطالبة للمعلمة + «أين وصلت الطالبة»
--  • teachers.email: عند إضافة المعلمة بإيميلها يُربط حسابها تلقائيًا (الآن أو عند تسجيلها لاحقًا)،
--    فتصير صلاحيته «معلمة» ويُفعَّل، ما لم يكن الحساب مديرة/مشرفة/مُدخلة.
--  • المعلمة تفتح سجل طالباتها فقط (اطلاع).
--  • course_reached: المقرر الذي وصلت إليه الطالبة في نهاية الدورة، تكتبه المعلمة ويظهر في ملف الطالبة.
--  يُنفَّذ بعد 014 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if to_regclass('public.certificate_files') is null then
    raise exception 'نفّذي ملف 014_juz_teacher_certs.sql أولًا';
  end if;
end $$;

-- 1) إيميل المعلمة
alter table public.teachers add column if not exists email text;
create unique index if not exists teachers_email_uq on public.teachers (lower(email)) where email is not null;
comment on column public.teachers.email is 'إيميل حساب المعلمة في الموقع: يُربط به الحساب تلقائيًا';

-- يربط حسابًا بمعلمة إذا تطابق الإيميل (لا يمسّ حسابات الإدارة أو المشرفات أو المُدخلات)
create or replace function public.link_teacher_account(p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t_id uuid;
begin
  select t.id into t_id from public.teachers t join public.profiles p on lower(p.email) = lower(t.email)
   where p.id = p_profile and t.email is not null;
  if t_id is null then return; end if;
  update public.profiles set teacher_id = t_id, role = 'teacher', is_active = true
   where id = p_profile and role in ('viewer', 'teacher');
end $$;
revoke all on function public.link_teacher_account(uuid) from public, anon, authenticated;

create or replace function public.profiles_link_teacher()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.link_teacher_account(new.id);
  return new;
end $$;
drop trigger if exists trg_profiles_link_teacher on public.profiles;
create trigger trg_profiles_link_teacher after insert on public.profiles
  for each row execute function public.profiles_link_teacher();

create or replace function public.teachers_link_account()
returns trigger language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if tg_op = 'UPDATE' and lower(coalesce(old.email, '')) is distinct from lower(coalesce(new.email, '')) then
    -- تغيّر الإيميل: فكّ ربط الحساب القديم
    update public.profiles set teacher_id = null where teacher_id = new.id and lower(email) is distinct from lower(coalesce(new.email, ''));
  end if;
  if new.email is not null then
    for p in select id from public.profiles where lower(email) = lower(new.email) loop
      perform public.link_teacher_account(p.id);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists trg_teachers_link_account on public.teachers;
create trigger trg_teachers_link_account after insert or update of email on public.teachers
  for each row execute function public.teachers_link_account();

create or replace function public.teachers_email_norm()
returns trigger language plpgsql as $$
begin
  new.email := nullif(lower(btrim(new.email)), '');
  if new.email is not null and new.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'الإيميل غير صحيح'; end if;
  return new;
end $$;
drop trigger if exists trg_teachers_email_norm on public.teachers;
create trigger trg_teachers_email_norm before insert or update of email on public.teachers
  for each row execute function public.teachers_email_norm();

-- ربط ما هو موجود الآن (إن وُجدت إيميلات)
do $$ declare p record; begin
  for p in select pr.id from public.profiles pr join public.teachers t on lower(t.email) = lower(pr.email) loop
    perform public.link_teacher_account(p.id);
  end loop;
end $$;

-- 2) المعلمة تطّلع على سجل طالباتها
do $$
declare t text;
begin
  foreach t in array array['juz_tests','certificates','certificate_files','student_actions','attendance','evaluations',
                           'enrollment_tags','tag_history','enrollment_notes','student_aliases']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "teacher read" on public.%I', t);
      execute format('create policy "teacher read" on public.%I for select to authenticated using (public.teacher_my_student(student_id))', t);
    end if;
  end loop;
  foreach t in array array['tags','tag_courses','note_types','requirement_types','course_requirements']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "teacher read" on public.%I', t);
      execute format('create policy "teacher read" on public.%I for select to authenticated using (public.is_teacher())', t);
    end if;
  end loop;
end $$;

-- 3) أين وصلت الطالبة في نهاية الدورة
create table if not exists public.course_reached (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null,
  course_id   uuid not null,
  reached     text not null check (length(btrim(reached)) between 1 and 300),
  teacher_id  uuid references public.teachers(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (student_id, course_id),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
comment on table public.course_reached is 'المقرر/الموضع الذي وصلت إليه الطالبة في نهاية الدورة (تكتبه المعلمة)';

create or replace function public.course_reached_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.reached := btrim(new.reached);
  new.updated_at := now();
  if public.is_teacher() and not public.can_edit() then new.teacher_id := public.my_teacher_id(); end if;
  return new;
end $$;
drop trigger if exists trg_course_reached_fill on public.course_reached;
create trigger trg_course_reached_fill before insert or update on public.course_reached
  for each row execute function public.course_reached_fill();

alter table public.course_reached enable row level security;
drop policy if exists "staff read" on public.course_reached;
create policy "staff read" on public.course_reached for select to authenticated using (public.is_staff());
drop policy if exists "editor write" on public.course_reached;
create policy "editor write" on public.course_reached for all to authenticated using (public.can_edit()) with check (public.can_edit());
drop policy if exists "supervisor read" on public.course_reached;
create policy "supervisor read" on public.course_reached for select to authenticated using (public.sup_my_student(student_id));
drop policy if exists "teacher read" on public.course_reached;
create policy "teacher read" on public.course_reached for select to authenticated using (public.teacher_my_student(student_id));
drop policy if exists "teacher write" on public.course_reached;
create policy "teacher write" on public.course_reached for all to authenticated
  using (public.teacher_my_student(student_id)) with check (public.teacher_my_student(student_id));
grant select, insert, update, delete on public.course_reached to authenticated;
revoke all on public.course_reached from anon;

notify pgrst, 'reload schema';
