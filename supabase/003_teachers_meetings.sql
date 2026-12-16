-- =====================================================================
--  دفء التلاوة — تحديث 003: قسم المعلمات (خانات اللقاء الأول والثاني)
--  يُنفَّذ في Supabase → SQL Editor بعد ملف schema.sql.
--  يعمل سواء نُفّذ التحديث 002 من قبل أم لا، ويحافظ على أي بيانات مدخلة.
--  آمن لإعادة التنفيذ.
-- =====================================================================
set client_min_messages = warning;

-- المعلمات
create table if not exists public.teachers (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null unique check (length(btrim(full_name)) >= 2),
  phone       text,
  notes       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
drop trigger if exists trg_teachers_touch on public.teachers;
create trigger trg_teachers_touch before update on public.teachers
  for each row execute function public.touch_updated_at();

-- فترات المعلمة في كل دورة
create table if not exists public.teacher_periods (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.teachers(id) on delete restrict,
  course_id   uuid not null references public.courses(id) on delete restrict,
  name        text not null check (length(btrim(name)) > 0),
  time_text   text,                 -- وقت الفترة (اختياري) مثل: 4 - 6 مساءً
  notes       text,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  unique (teacher_id, course_id, name)
);
create index if not exists teacher_periods_course_idx on public.teacher_periods (course_id, teacher_id);

-- خيارات الخانتين المنسدلتين (النص واللون تحددهما المديرة)
create table if not exists public.teacher_field_options (
  id          uuid primary key default gen_random_uuid(),
  field_no    int  not null check (field_no in (1, 2)),
  label       text not null check (length(btrim(label)) > 0),
  color       text not null default '#b5577a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order  int  not null default 0,
  is_active   boolean not null default true,
  unique (field_no, label)
);

-- طالبات كل فترة + خانات اللقاءين: لكل لقاء منسدلتان وملاحظات
create table if not exists public.period_students (
  id            uuid primary key default gen_random_uuid(),
  period_id     uuid not null references public.teacher_periods(id) on delete cascade,
  student_id    uuid not null,
  course_id     uuid not null,
  m1_opt1_id    uuid references public.teacher_field_options(id) on delete set null,
  m1_opt2_id    uuid references public.teacher_field_options(id) on delete set null,
  m1_note       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid(),
  unique (period_id, student_id),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);

-- ترحيل بيانات التحديث 002 إن وُجدت: (منسدلة1، منسدلة2، ملاحظات) ← اللقاء الأول
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='period_students' and column_name='field1_option_id') then
    drop trigger if exists trg_period_students_check on public.period_students;
    alter table public.period_students rename column field1_option_id to m1_opt1_id;
    alter table public.period_students rename column field2_option_id to m1_opt2_id;
    alter table public.period_students rename column field1_note to m1_note;
    update public.period_students set m1_note = concat_ws(' | ', nullif(m1_note, ''), nullif(field2_note, ''))
     where nullif(field2_note, '') is not null;
    alter table public.period_students drop column field2_note;
  end if;
end $$;
alter table public.period_students add column if not exists m2_opt1_id uuid references public.teacher_field_options(id) on delete set null;
alter table public.period_students add column if not exists m2_opt2_id uuid references public.teacher_field_options(id) on delete set null;
alter table public.period_students add column if not exists m2_note text;
create index if not exists period_students_student_idx on public.period_students (student_id, course_id);
drop trigger if exists trg_period_students_touch on public.period_students;
create trigger trg_period_students_touch before update on public.period_students
  for each row execute function public.touch_updated_at();

-- التأكد أن الطالبة تُضاف لفترة من نفس دورتها، وأن الخيار يتبع الخانة الصحيحة
create or replace function public.check_period_student()
returns trigger language plpgsql set search_path = public as $$
declare pc uuid;
begin
  select course_id into pc from public.teacher_periods where id = new.period_id;
  if pc is distinct from new.course_id then
    raise exception 'الفترة لا تتبع دورة هذه الطالبة';
  end if;
  if (new.m1_opt1_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m1_opt1_id and field_no = 1))
     or (new.m2_opt1_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m2_opt1_id and field_no = 1)) then
    raise exception 'خيار غير صالح للقائمة المنسدلة الأولى';
  end if;
  if (new.m1_opt2_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m1_opt2_id and field_no = 2))
     or (new.m2_opt2_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m2_opt2_id and field_no = 2)) then
    raise exception 'خيار غير صالح للقائمة المنسدلة الثانية';
  end if;
  return new;
end $$;
drop trigger if exists trg_period_students_check on public.period_students;
create trigger trg_period_students_check before insert or update on public.period_students
  for each row execute function public.check_period_student();

-- سجل التدقيق
do $$
declare t text;
begin
  foreach t in array array['teachers','teacher_periods','teacher_field_options','period_students'] loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- أمن الصفوف: القراءة لكل المستخدمات المفعّلات، الإدخال للمديرة ومدخلة البيانات، الخيارات للمديرة
do $$
declare t text;
begin
  foreach t in array array['teachers','teacher_periods','teacher_field_options','period_students'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;
  foreach t in array array['teachers','teacher_periods','period_students'] loop
    execute format('drop policy if exists "editor write" on public.%I', t);
    execute format('create policy "editor write" on public.%I for all to authenticated using (public.can_edit()) with check (public.can_edit())', t);
  end loop;
  execute 'drop policy if exists "admin write" on public.teacher_field_options';
  execute 'create policy "admin write" on public.teacher_field_options for all to authenticated using (public.is_admin()) with check (public.is_admin())';
end $$;

revoke all on public.teachers, public.teacher_periods, public.teacher_field_options, public.period_students from anon;
grant select, insert, update, delete on public.teachers, public.teacher_periods, public.teacher_field_options, public.period_students to authenticated;
revoke all on function public.check_period_student() from anon, public;

-- أسماء الخانتين المنسدلتين (قابلة للتعديل من الإعدادات)
insert into public.app_settings(key, value, description) values
  ('teacher_field1_name', '"القائمة 1"', 'اسم القائمة المنسدلة الأولى في كل لقاء بصفحة المعلمة'),
  ('teacher_field2_name', '"القائمة 2"', 'اسم القائمة المنسدلة الثانية في كل لقاء بصفحة المعلمة')
on conflict (key) do nothing;
