-- =====================================================================
--  دفء التلاوة — مخطط قاعدة البيانات (Supabase / PostgreSQL 15+)
--  يُنفَّذ مرة واحدة من: Supabase Dashboard → SQL Editor → New query
--  الملف آمن لإعادة التنفيذ على قاعدة فارغة فقط (لا يحذف بيانات).
-- =====================================================================

set check_function_bodies = off;
set client_min_messages = warning;

-- ---------------------------------------------------------------------
-- 0) دوال مساعدة عامة
-- ---------------------------------------------------------------------

-- تطبيع الأسماء العربية: إزالة التشكيل والتطويل، توحيد الألف والتاء المربوطة والياء،
-- ضغط المسافات. تُستخدم نفس القواعد في الواجهة (js/normalize.js).
create or replace function public.normalize_ar_name(p text)
returns text language plpgsql immutable set search_path = public as $$
declare s text;
begin
  if p is null then return null; end if;
  s := p;
  s := regexp_replace(s, '[ً-ٰٟۖ-ۭـ]', '', 'g'); -- تشكيل + تطويل
  s := translate(s, 'أإآٱ', 'اااا');
  s := translate(s, 'ةىؤئ', 'هيوي');
  s := regexp_replace(s, '[^ء-يa-zA-Z0-9 ]', ' ', 'g');            -- رموز وعلامات ترقيم
  s := regexp_replace(s, '\s+', ' ', 'g');
  s := btrim(lower(s));
  s := regexp_replace(s, '(^| )عبد (ال)', '\1عبد\2', 'g');                   -- عبد الله = عبدالله
  return s;
end $$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------------
-- 1) المستخدمون والصلاحيات
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  full_name   text,
  role        text not null default 'viewer' check (role in ('admin','editor','viewer')),
  is_active   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.profiles is 'المستخدمون وصلاحياتهم: admin مديرة، editor مُدخلة بيانات، viewer اطلاع فقط';

create or replace function public.app_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('admin','editor','viewer'), false)
$$;
create or replace function public.can_edit()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('admin','editor'), false)
$$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() = 'admin', false)
$$;

-- أول مستخدم يُنشأ يصبح مديرة مفعّلة، ومن بعده ينتظر تفعيل المديرة.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare has_admin boolean;
begin
  select exists(select 1 from public.profiles where role = 'admin' and is_active) into has_admin;
  insert into public.profiles(id, email, full_name, role, is_active)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''),
          case when has_admin then 'viewer' else 'admin' end,
          not has_admin)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- منع إزالة آخر مديرة مفعّلة
create or replace function public.protect_last_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and old.is_active and (new.role <> 'admin' or not new.is_active) then
    if not exists (select 1 from public.profiles where role='admin' and is_active and id <> old.id) then
      raise exception 'لا يمكن إزالة صلاحية آخر مديرة في النظام';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger trg_profiles_protect before update on public.profiles
  for each row execute function public.protect_last_admin();

-- ---------------------------------------------------------------------
-- 2) إعدادات النظام والقوائم القابلة للتخصيص
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now()
);

create table if not exists public.levels (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(btrim(name)) > 0),
  sort_order  int  not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.note_types (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(btrim(name)) > 0),
  sort_order  int  not null default 0,
  is_active   boolean not null default true
);

-- أنواع الاستحقاقات الأسبوعية (لقاء تلاوة / بطاقة إنجاز ...)
create table if not exists public.requirement_types (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(btrim(name)) > 0),
  kind        text not null default 'meeting' check (kind in ('meeting','card','other')),
  sort_order  int  not null default 0,
  is_active   boolean not null default true
);

-- ---------------------------------------------------------------------
-- 3) الطالبات (سجل رئيسي واحد)
-- ---------------------------------------------------------------------
create table if not exists public.students (
  id              uuid primary key default gen_random_uuid(),
  student_no      bigint generated always as identity (start with 1001) unique,
  full_name       text not null check (length(btrim(full_name)) >= 2),
  normalized_name text generated always as (public.normalize_ar_name(full_name)) stored,
  phone           text check (phone is null or phone ~ '^[0-9+()\- ]{5,20}$'),
  registered_on   date not null default current_date,
  general_status  text not null default 'active' check (general_status in ('active','paused','withdrawn','archived')),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid default auth.uid()
);
create index if not exists students_normalized_idx on public.students (normalized_name);
create index if not exists students_name_idx on public.students (full_name);
create trigger trg_students_touch before update on public.students
  for each row execute function public.touch_updated_at();

-- صيغ كتابة بديلة للاسم (تُضاف عند الدمج) لتحسين المطابقة مستقبلًا
create table if not exists public.student_aliases (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references public.students(id) on delete cascade,
  alias           text not null,
  normalized_alias text generated always as (public.normalize_ar_name(alias)) stored,
  created_at      timestamptz not null default now(),
  unique (student_id, normalized_alias)
);
create index if not exists student_aliases_norm_idx on public.student_aliases (normalized_alias);

-- ---------------------------------------------------------------------
-- 4) الدورات واستحقاقاتها
-- ---------------------------------------------------------------------
create table if not exists public.courses (
  id          uuid primary key default gen_random_uuid(),
  course_no   int  not null unique check (course_no > 0),
  name        text not null check (length(btrim(name)) > 0),
  start_date  date,
  end_date    date,
  status      text not null default 'upcoming' check (status in ('upcoming','running','finished')),
  weeks_count int  not null default 5 check (weeks_count between 1 and 52),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create trigger trg_courses_touch before update on public.courses
  for each row execute function public.touch_updated_at();

create table if not exists public.course_requirements (
  id                  uuid primary key default gen_random_uuid(),
  course_id           uuid not null references public.courses(id) on delete cascade,
  week_no             int  not null check (week_no between 1 and 52),
  requirement_type_id uuid references public.requirement_types(id) on delete set null,
  title               text not null,
  kind                text not null default 'meeting' check (kind in ('meeting','card','other')),
  due_date            date,
  sort_order          int not null default 0,
  created_at          timestamptz not null default now(),
  unique (course_id, week_no, title)
);
create index if not exists course_requirements_course_idx on public.course_requirements (course_id, week_no, sort_order);

-- ---------------------------------------------------------------------
-- 5) تسجيل الطالبات في الدورات (المشاركة)
-- ---------------------------------------------------------------------
create table if not exists public.enrollments (
  id                    uuid primary key default gen_random_uuid(),
  student_id            uuid not null references public.students(id) on delete restrict,
  course_id             uuid not null references public.courses(id) on delete restrict,
  participation_status  text not null default 'new'
                        check (participation_status in ('new','continuing','paused','returned','withdrawn')),
  enrolled_on           date not null default current_date,
  paused_on             date,
  withdrawn_on          date,
  current_level_id      uuid references public.levels(id) on delete restrict,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (student_id, course_id),
  check (participation_status <> 'withdrawn' or withdrawn_on is not null)
);
create index if not exists enrollments_course_idx on public.enrollments (course_id);
create index if not exists enrollments_student_idx on public.enrollments (student_id);
create trigger trg_enrollments_touch before update on public.enrollments
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 6) سجل المستويات وانتقالاتها (لكل طالبة في كل دورة)
-- ---------------------------------------------------------------------
create table if not exists public.level_changes (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null,
  course_id     uuid not null,
  from_level_id uuid references public.levels(id) on delete restrict,
  to_level_id   uuid not null references public.levels(id) on delete restrict,
  changed_on    date not null default current_date,
  note          text,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create index if not exists level_changes_enr_idx on public.level_changes (student_id, course_id, changed_on, created_at);

-- المستوى الحالي = آخر انتقال حسب تاريخ الانتقال (ثم وقت الإدخال)
create or replace function public.refresh_current_level()
returns trigger language plpgsql security definer set search_path = public as $$
declare s uuid; c uuid;
begin
  s := coalesce(new.student_id, old.student_id);
  c := coalesce(new.course_id, old.course_id);
  update public.enrollments e
     set current_level_id = (select lc.to_level_id from public.level_changes lc
                              where lc.student_id = s and lc.course_id = c
                              order by lc.changed_on desc, lc.created_at desc limit 1)
   where e.student_id = s and e.course_id = c;
  return null;
end $$;
create trigger trg_level_changes_refresh after insert or update or delete on public.level_changes
  for each row execute function public.refresh_current_level();

-- مستوى الطالبة في تاريخ محدد (يعتمد على تاريخ الانتقال لا على آخر قيمة فقط)
create or replace function public.level_at(p_student uuid, p_course uuid, p_date date)
returns uuid language sql stable set search_path = public as $$
  select coalesce(
    (select to_level_id from public.level_changes
      where student_id = p_student and course_id = p_course and changed_on <= p_date
      order by changed_on desc, created_at desc limit 1),
    (select to_level_id from public.level_changes          -- قبل أول تسجيل: المستوى الأولي
      where student_id = p_student and course_id = p_course
      order by changed_on asc, created_at asc limit 1))
$$;

-- ---------------------------------------------------------------------
-- 7) العلامات والخانات المخصصة
-- ---------------------------------------------------------------------
create table if not exists public.tags (
  id              uuid primary key default gen_random_uuid(),
  name            text not null unique check (length(btrim(name)) > 0),
  icon            text not null default 'star',
  color           text not null default '#b5577a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  category        text,                                  -- نوع العلامة (تصنيف حر: مالي، اختبارات ...)
  value_type      text not null default 'check' check (value_type in ('check','status','text')),
  status_options  text[] not null default '{}',          -- خيارات الحالة عندما value_type = status
  scope           text not null default 'all' check (scope in ('all','selected')),
  show_in_list    boolean not null default true,
  show_in_profile boolean not null default true,
  is_hidden       boolean not null default false,
  sort_order      int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger trg_tags_touch before update on public.tags
  for each row execute function public.touch_updated_at();

create table if not exists public.tag_courses (
  tag_id    uuid not null references public.tags(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  primary key (tag_id, course_id)
);

-- قيمة العلامة لكل طالبة في كل دورة (مستقلة تمامًا بين الدورات)
create table if not exists public.enrollment_tags (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null,
  course_id   uuid not null,
  tag_id      uuid not null references public.tags(id) on delete cascade,
  value_bool  boolean,
  value_text  text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  unique (student_id, course_id, tag_id),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create index if not exists enrollment_tags_course_idx on public.enrollment_tags (course_id, tag_id);

-- سجل تغييرات العلامات (من فعّل/ألغى ومتى)
create table if not exists public.tag_history (
  id          bigint generated always as identity primary key,
  student_id  uuid not null,
  course_id   uuid not null,
  tag_id      uuid,
  old_bool    boolean,
  new_bool    boolean,
  old_text    text,
  new_text    text,
  changed_at  timestamptz not null default now(),
  changed_by  uuid
);
create index if not exists tag_history_enr_idx on public.tag_history (student_id, course_id, changed_at);

create or replace function public.log_tag_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.tag_history(student_id, course_id, tag_id, old_bool, new_bool, old_text, new_text, changed_by)
    values (old.student_id, old.course_id, old.tag_id, old.value_bool, null, old.value_text, null, auth.uid());
    return old;
  end if;
  if tg_op = 'UPDATE' and new.value_bool is not distinct from old.value_bool
     and new.value_text is not distinct from old.value_text then
    return new;
  end if;
  insert into public.tag_history(student_id, course_id, tag_id, old_bool, new_bool, old_text, new_text, changed_by)
  values (new.student_id, new.course_id, new.tag_id,
          case when tg_op = 'UPDATE' then old.value_bool end, new.value_bool,
          case when tg_op = 'UPDATE' then old.value_text end, new.value_text, auth.uid());
  return new;
end $$;
create trigger trg_enrollment_tags_log after insert or update or delete on public.enrollment_tags
  for each row execute function public.log_tag_change();
create trigger trg_enrollment_tags_touch before update on public.enrollment_tags
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 8) ملاحظات الطالبة داخل كل دورة
-- ---------------------------------------------------------------------
create table if not exists public.enrollment_notes (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null,
  course_id    uuid not null,
  note_type_id uuid references public.note_types(id) on delete set null,
  body         text not null check (length(btrim(body)) > 0),
  note_date    date not null default current_date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create index if not exists enrollment_notes_enr_idx on public.enrollment_notes (student_id, course_id, note_date);
create index if not exists enrollment_notes_course_idx on public.enrollment_notes (course_id);
create trigger trg_notes_touch before update on public.enrollment_notes
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 9) الحضور والغياب / إنجاز البطاقات
-- ---------------------------------------------------------------------
create table if not exists public.attendance (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null,
  course_id       uuid not null,
  requirement_id  uuid not null references public.course_requirements(id) on delete restrict,
  status          text not null check (status in ('present','absent')),
  excuse          text check (excuse in ('excused','unexcused')),
  note            text,
  recorded_at     timestamptz not null default now(),
  recorded_by     uuid default auth.uid(),
  unique (student_id, requirement_id),
  check ((status = 'present' and excuse is null) or (status = 'absent' and excuse is not null)),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create index if not exists attendance_course_idx on public.attendance (course_id, requirement_id);

-- منع تسجيل حضور لاستحقاق يقع بعد تاريخ الانسحاب، أو لاستحقاق من دورة أخرى
create or replace function public.check_attendance()
returns trigger language plpgsql set search_path = public as $$
declare r record; w date;
begin
  select course_id, due_date into r from public.course_requirements where id = new.requirement_id;
  if r.course_id is distinct from new.course_id then
    raise exception 'الاستحقاق لا يتبع هذه الدورة';
  end if;
  select withdrawn_on into w from public.enrollments
   where student_id = new.student_id and course_id = new.course_id and participation_status = 'withdrawn';
  if w is not null and r.due_date is not null and r.due_date > w then
    raise exception 'لا يمكن تسجيل استحقاق بعد تاريخ انسحاب الطالبة (%)', w;
  end if;
  new.recorded_at := now();
  return new;
end $$;
create trigger trg_attendance_check before insert or update on public.attendance
  for each row execute function public.check_attendance();

-- ---------------------------------------------------------------------
-- 10) التقييم والمناهج (تقييم مستقل لكل طالبة في كل دورة)
-- ---------------------------------------------------------------------
create table if not exists public.evaluations (
  id                 uuid primary key default gen_random_uuid(),
  student_id         uuid not null,
  course_id          uuid not null,
  level_id           uuid references public.levels(id) on delete set null,
  curriculum         text,      -- المقرر
  recitation_status  text,      -- حالة التلاوة
  clear_errors       text,      -- اللحون الجلية
  error_type         text,      -- نوع اللحن
  error_positions    text,      -- مواضع اللحن
  notes              text,
  recommendation     text,
  evaluated_on       date not null default current_date,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid default auth.uid(),
  unique (student_id, course_id),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create trigger trg_evaluations_touch before update on public.evaluations
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 11) إنجاز الأجزاء، اختباراتها، شهاداتها (ثلاث حالات مستقلة)
-- ---------------------------------------------------------------------
create table if not exists public.juz_progress (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null,
  course_id     uuid not null,
  juz_no        int not null check (juz_no between 1 and 30),
  completed     boolean not null default false,   -- قرار يدوي: أنهت / لم تنهِ
  completed_on  date,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (student_id, course_id, juz_no),
  check (not completed or completed_on is not null),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create index if not exists juz_progress_juz_idx on public.juz_progress (juz_no, completed);
create trigger trg_juz_progress_touch before update on public.juz_progress
  for each row execute function public.touch_updated_at();

create table if not exists public.juz_tests (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null,
  course_id   uuid not null,
  juz_no      int not null check (juz_no between 1 and 30),
  result      text not null default 'not_tested' check (result in ('not_tested','passed','failed')),
  score       text,          -- النتيجة أو ملاحظات الاختبار
  tested_on   date,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (student_id, course_id, juz_no),
  check (result = 'not_tested' or tested_on is not null),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create trigger trg_juz_tests_touch before update on public.juz_tests
  for each row execute function public.touch_updated_at();

create table if not exists public.certificates (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null,
  course_id       uuid not null,
  juz_no          int not null check (juz_no between 1 and 30),
  issued          boolean not null default false,
  issued_on       date,
  certificate_ref text,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (student_id, course_id, juz_no),
  check (not issued or issued_on is not null),
  foreign key (student_id, course_id) references public.enrollments(student_id, course_id) on delete cascade on update cascade
);
create trigger trg_certificates_touch before update on public.certificates
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 12) الإجراءات التاريخية (التحاق، استمرار، توقف، عودة، انسحاب، انتقال مستوى)
-- ---------------------------------------------------------------------
create table if not exists public.student_actions (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.students(id) on delete cascade,
  course_id    uuid references public.courses(id) on delete set null,
  action_type  text not null check (action_type in ('enroll','continue','pause','return','withdraw','level_change','other')),
  action_date  date not null default current_date,
  details      text,
  note         text,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid()
);
create index if not exists student_actions_student_idx on public.student_actions (student_id, action_date);
create index if not exists student_actions_course_idx on public.student_actions (course_id, action_type);

-- ---------------------------------------------------------------------
-- 13) سجل عمليات الاستيراد + سجل تدقيق عام
-- ---------------------------------------------------------------------
create table if not exists public.import_batches (
  id            uuid primary key default gen_random_uuid(),
  course_id     uuid references public.courses(id) on delete set null,
  source        text,
  total_count   int not null default 0,
  matched_count int not null default 0,
  new_count     int not null default 0,
  skipped_count int not null default 0,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);

create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  row_id      text,
  action      text not null,
  old_data    jsonb,
  new_data    jsonb,
  changed_at  timestamptz not null default now(),
  changed_by  uuid
);
create index if not exists audit_log_table_idx on public.audit_log (table_name, changed_at desc);

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log(table_name, row_id, action, old_data, new_data, changed_by)
  values (tg_table_name,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', ''),
          tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          auth.uid());
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['students','courses','enrollments','level_changes','enrollment_notes',
                           'evaluations','juz_progress','juz_tests','certificates','tags',
                           'student_actions','course_requirements','profiles']
  loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I
                    for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- =====================================================================
-- 14) دوال العمليات (RPC) — تعمل بصلاحيات المستخدم (RLS مطبقة)
-- =====================================================================

create or replace function public.require_editor()
returns void language plpgsql stable set search_path = public as $$
begin
  if not public.can_edit() then
    raise exception 'ليست لديك صلاحية التعديل' using errcode = '42501';
  end if;
end $$;

-- إنشاء دورة مع توليد الاستحقاقات من الإعدادات
create or replace function public.create_course(
  p_name text, p_course_no int, p_start date, p_end date,
  p_status text default 'upcoming', p_notes text default null, p_weeks int default null)
returns uuid language plpgsql set search_path = public as $$
declare cid uuid; w int;
begin
  perform public.require_editor();
  w := coalesce(p_weeks, (select (value)::int from public.app_settings where key = 'weeks_count'), 5);
  insert into public.courses(name, course_no, start_date, end_date, status, notes, weeks_count)
  values (btrim(p_name), p_course_no, p_start, p_end, coalesce(p_status,'upcoming'), p_notes, w)
  returning id into cid;
  perform public.generate_course_requirements(cid);
  return cid;
end $$;

-- يضيف الاستحقاقات الناقصة للدورة حسب عدد أسابيعها وأنواع الاستحقاق المفعّلة (لا يحذف شيئًا)
create or replace function public.generate_course_requirements(p_course uuid)
returns int language plpgsql set search_path = public as $$
declare c record; rt record; wk int; n int := 0; k int;
begin
  perform public.require_editor();
  select * into c from public.courses where id = p_course;
  if not found then raise exception 'الدورة غير موجودة'; end if;
  for wk in 1..c.weeks_count loop
    k := 0;
    for rt in select * from public.requirement_types where is_active order by sort_order, name loop
      k := k + 1;
      insert into public.course_requirements(course_id, week_no, requirement_type_id, title, kind, due_date, sort_order)
      values (p_course, wk, rt.id, rt.name, rt.kind,
              case when c.start_date is not null then c.start_date + (wk * 7 - 1) end,
              wk * 100 + k)
      on conflict (course_id, week_no, title) do nothing;
      if found then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end $$;

-- تسجيل طالبة في دورة مع مستواها الأولي
create or replace function public.enroll_student(
  p_student uuid, p_course uuid, p_level uuid,
  p_status text default null, p_date date default current_date, p_note text default null)
returns uuid language plpgsql set search_path = public as $$
declare eid uuid; st text; had_prev boolean;
begin
  perform public.require_editor();
  if p_level is null then raise exception 'يجب تحديد المستوى الأولي'; end if;
  if exists (select 1 from public.enrollments where student_id = p_student and course_id = p_course) then
    raise exception 'الطالبة مسجلة في هذه الدورة مسبقًا';
  end if;
  select exists (select 1 from public.enrollments where student_id = p_student) into had_prev;
  st := coalesce(p_status, case when had_prev then 'continuing' else 'new' end);
  if st = 'withdrawn' then raise exception 'لا يمكن التسجيل بحالة منسحبة'; end if;
  insert into public.enrollments(student_id, course_id, participation_status, enrolled_on,
                                 paused_on)
  values (p_student, p_course, st, coalesce(p_date, current_date),
          case when st = 'paused' then coalesce(p_date, current_date) end)
  returning id into eid;
  insert into public.level_changes(student_id, course_id, from_level_id, to_level_id, changed_on, note)
  values (p_student, p_course, null, p_level, coalesce(p_date, current_date), 'المستوى الأولي');
  insert into public.student_actions(student_id, course_id, action_type, action_date, details, note)
  values (p_student, p_course, case when st = 'continuing' then 'continue'
                                    when st = 'returned' then 'return' else 'enroll' end,
          coalesce(p_date, current_date), 'تسجيل في الدورة', p_note);
  return eid;
end $$;

-- تغيير المستوى داخل دورة (يحفظ السابق والجديد وتاريخ الانتقال)
create or replace function public.change_level(
  p_student uuid, p_course uuid, p_level uuid, p_date date default current_date, p_note text default null)
returns uuid language plpgsql set search_path = public as $$
declare prev uuid; lid uuid; fromname text; toname text;
begin
  perform public.require_editor();
  if not exists (select 1 from public.enrollments where student_id = p_student and course_id = p_course) then
    raise exception 'الطالبة غير مسجلة في هذه الدورة';
  end if;
  prev := public.level_at(p_student, p_course, coalesce(p_date, current_date));
  if prev = p_level then raise exception 'المستوى المختار هو نفس مستوى الطالبة في هذا التاريخ'; end if;
  insert into public.level_changes(student_id, course_id, from_level_id, to_level_id, changed_on, note)
  values (p_student, p_course, prev, p_level, coalesce(p_date, current_date), p_note)
  returning id into lid;
  select name into fromname from public.levels where id = prev;
  select name into toname from public.levels where id = p_level;
  insert into public.student_actions(student_id, course_id, action_type, action_date, details, note)
  values (p_student, p_course, 'level_change', coalesce(p_date, current_date),
          coalesce(fromname,'—') || ' ← ' || toname, p_note);
  return lid;
end $$;

-- تغيير حالة المشاركة: جديدة/مستمرة/متوقفة/عائدة/منسحبة
create or replace function public.change_participation(
  p_student uuid, p_course uuid, p_status text, p_date date default current_date, p_note text default null)
returns void language plpgsql set search_path = public as $$
declare e record; d date := coalesce(p_date, current_date);
begin
  perform public.require_editor();
  select * into e from public.enrollments where student_id = p_student and course_id = p_course;
  if not found then raise exception 'الطالبة غير مسجلة في هذه الدورة'; end if;
  if e.participation_status = p_status then raise exception 'الحالة المختارة هي الحالة الحالية'; end if;
  update public.enrollments set
    participation_status = p_status,
    withdrawn_on = case when p_status = 'withdrawn' then d else null end,
    paused_on    = case when p_status = 'paused' then d
                        when p_status in ('returned','continuing','new') then null else paused_on end
  where id = e.id;
  insert into public.student_actions(student_id, course_id, action_type, action_date, details, note)
  values (p_student, p_course,
          case p_status when 'withdrawn' then 'withdraw' when 'paused' then 'pause'
                        when 'returned' then 'return' when 'continuing' then 'continue' else 'other' end,
          d, 'تغيير حالة المشاركة', p_note);
end $$;

-- اعتماد قائمة مستوردة بعد المراجعة (عملية واحدة: إما تنجح كلها أو لا يحفظ شيء)
-- p_items: [{ "name": "...", "student_id": uuid|null, "action": "existing"|"new"|"skip",
--             "level_id": uuid, "status": "new"|"continuing"|..., "alias": true|false, "phone": text|null }]
create or replace function public.commit_import(p_course uuid, p_items jsonb, p_source text default null)
returns jsonb language plpgsql set search_path = public as $$
declare it jsonb; sid uuid; n_new int := 0; n_match int := 0; n_skip int := 0; d date;
begin
  perform public.require_editor();
  select coalesce(start_date, current_date) into d from public.courses where id = p_course;
  if not found then raise exception 'الدورة غير موجودة'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if it->>'action' = 'skip' then n_skip := n_skip + 1; continue; end if;
    if it->>'action' = 'new' then
      insert into public.students(full_name, phone) values (btrim(it->>'name'), nullif(it->>'phone', '')) returning id into sid;
      n_new := n_new + 1;
    elsif it->>'action' = 'existing' then
      sid := (it->>'student_id')::uuid;
      if sid is null then raise exception 'سجل مطابق بدون معرّف: %', it->>'name'; end if;
      n_match := n_match + 1;
      if coalesce((it->>'alias')::boolean, false) then
        insert into public.student_aliases(student_id, alias) values (sid, btrim(it->>'name'))
        on conflict do nothing;
      end if;
    else
      raise exception 'إجراء غير معروف للاسم: %', it->>'name';
    end if;
    if exists (select 1 from public.enrollments where student_id = sid and course_id = p_course) then
      n_skip := n_skip + 1; continue;
    end if;
    perform public.enroll_student(sid, p_course, (it->>'level_id')::uuid, nullif(it->>'status',''), d, 'استيراد قائمة');
  end loop;
  insert into public.import_batches(course_id, source, total_count, matched_count, new_count, skipped_count)
  values (p_course, p_source, jsonb_array_length(p_items), n_match, n_new, n_skip);
  return jsonb_build_object('new', n_new, 'matched', n_match, 'skipped', n_skip);
end $$;

-- دمج سجلين لنفس الطالبة (للمديرة فقط). ينقل كل المشاركات والسجلات إلى السجل المُبقى عليه.
create or replace function public.merge_students(p_keep uuid, p_remove uuid)
returns void language plpgsql set search_path = public as $$
declare rname text;
begin
  if not public.is_admin() then raise exception 'الدمج متاح للمديرة فقط' using errcode='42501'; end if;
  if p_keep = p_remove then raise exception 'لا يمكن دمج السجل مع نفسه'; end if;
  if exists (select 1 from public.enrollments a join public.enrollments b on a.course_id = b.course_id
             where a.student_id = p_keep and b.student_id = p_remove) then
    raise exception 'السجلان مسجلان في الدورة نفسها؛ راجعي البيانات يدويًا قبل الدمج';
  end if;
  select full_name into rname from public.students where id = p_remove;
  if rname is null then raise exception 'السجل المراد دمجه غير موجود'; end if;
  -- تحديث المفتاح في المشاركات ينتقل تلقائيًا لكل السجلات التابعة (on update cascade)
  update public.enrollments set student_id = p_keep where student_id = p_remove;
  update public.student_actions set student_id = p_keep where student_id = p_remove;
  update public.student_aliases set student_id = p_keep where student_id = p_remove
    and normalized_alias not in (select normalized_alias from public.student_aliases where student_id = p_keep);
  insert into public.student_aliases(student_id, alias) values (p_keep, rname) on conflict do nothing;
  insert into public.student_actions(student_id, action_type, details)
  values (p_keep, 'other', 'دمج سجل مكرر: ' || rname);
  delete from public.students where id = p_remove;
end $$;

-- إحصائيات لوحة التحكم
create or replace function public.dashboard_stats(p_course uuid default null)
returns jsonb language plpgsql stable set search_path = public as $$
declare cid uuid; res jsonb;
begin
  if not public.is_staff() then raise exception 'غير مصرح' using errcode='42501'; end if;
  cid := coalesce(p_course,
    (select id from public.courses where status = 'running' order by course_no desc limit 1),
    (select id from public.courses order by course_no desc limit 1));
  select jsonb_build_object(
    'course_id', cid,
    'total_students', (select count(*) from public.students),
    'juz_completed_total', (select count(*) from (select distinct student_id, juz_no from public.juz_progress where completed) x),
    'students_passed_tests', (select count(distinct student_id) from public.juz_tests where result = 'passed'),
    'certificates_issued', (select count(*) from (select distinct student_id, juz_no from public.certificates where issued) x),
    'course', (select to_jsonb(s) from public.v_course_stats s where s.id = cid),
    'levels', coalesce((select jsonb_agg(jsonb_build_object('level_id', l.id, 'name', l.name, 'count',
                 (select count(*) from public.enrollments e where e.course_id = cid and e.current_level_id = l.id
                    and e.participation_status <> 'withdrawn')) order by l.sort_order)
               from public.levels l where l.is_active), '[]'::jsonb),
    'attendance', (select jsonb_build_object(
                     'present', coalesce(sum(present),0), 'excused', coalesce(sum(absent_excused),0),
                     'unexcused', coalesce(sum(absent_unexcused),0), 'eligible', coalesce(sum(eligible),0),
                     'cards_done', coalesce(sum(cards_done),0), 'cards_eligible', coalesce(sum(cards_eligible),0))
                   from public.v_attendance_summary where course_id = cid)
  ) into res;
  return res;
end $$;

-- =====================================================================
-- 15) الواجهات (Views) — تحترم RLS عبر security_invoker
-- =====================================================================

create or replace view public.v_attendance_summary with (security_invoker = true) as
select e.student_id, e.course_id,
  count(r.id) filter (where r.kind = 'meeting')                                                as meetings_eligible,
  count(a.id) filter (where r.kind = 'meeting' and a.status = 'present')                      as meetings_present,
  count(r.id) filter (where r.kind = 'card')                                                   as cards_eligible,
  count(a.id) filter (where r.kind = 'card' and a.status = 'present')                         as cards_done,
  count(r.id)                                                                                  as eligible,
  count(a.id) filter (where a.status = 'present')                                             as present,
  count(a.id) filter (where a.status = 'absent' and a.excuse = 'excused')                     as absent_excused,
  count(a.id) filter (where a.status = 'absent' and a.excuse = 'unexcused')                   as absent_unexcused,
  count(r.id) - count(a.id)                                                                    as unrecorded,
  case when count(a.id) = 0 then null
       else round(100.0 * count(a.id) filter (where a.status = 'present') / count(a.id), 1) end as attendance_rate
from public.enrollments e
join public.course_requirements r on r.course_id = e.course_id
  and (e.withdrawn_on is null or r.due_date is null or r.due_date <= e.withdrawn_on)   -- لا يُحتسب ما بعد الانسحاب
left join public.attendance a on a.requirement_id = r.id and a.student_id = e.student_id
group by e.student_id, e.course_id;

create or replace view public.v_enrollments with (security_invoker = true) as
select e.id, e.student_id, e.course_id, e.participation_status, e.enrolled_on, e.paused_on, e.withdrawn_on,
       e.current_level_id, cl.name as current_level_name, cl.sort_order as current_level_order,
       s.full_name, s.student_no, s.phone, s.general_status,
       c.name as course_name, c.course_no, c.start_date, c.end_date, c.status as course_status,
       public.level_at(e.student_id, e.course_id, coalesce(c.start_date, e.enrolled_on)) as start_level_id,
       public.level_at(e.student_id, e.course_id, coalesce(e.withdrawn_on, c.end_date, current_date)) as end_level_id,
       (select count(*) from public.level_changes lc where lc.student_id = e.student_id
          and lc.course_id = e.course_id and lc.from_level_id is not null) as level_moves
from public.enrollments e
join public.students s on s.id = e.student_id
join public.courses c on c.id = e.course_id
left join public.levels cl on cl.id = e.current_level_id;

create or replace view public.v_course_stats with (security_invoker = true) as
select c.*,
  count(e.id)                                                         as total_enrolled,
  count(e.id) filter (where e.participation_status = 'new')           as new_count,
  count(e.id) filter (where e.participation_status = 'continuing')    as continuing_count,
  count(e.id) filter (where e.participation_status = 'paused')        as paused_count,
  count(e.id) filter (where e.participation_status = 'returned')      as returned_count,
  count(e.id) filter (where e.participation_status = 'withdrawn')     as withdrawn_count,
  count(e.id) filter (where e.participation_status <> 'withdrawn')    as active_count
from public.courses c
left join public.enrollments e on e.course_id = c.id
group by c.id;

create or replace view public.v_level_transitions with (security_invoker = true) as
select lc.id, lc.student_id, lc.course_id, lc.changed_on, lc.note,
       lc.from_level_id, fl.name as from_level_name, fl.sort_order as from_order,
       lc.to_level_id, tl.name as to_level_name, tl.sort_order as to_order,
       case when fl.sort_order < tl.sort_order then 'up' when fl.sort_order > tl.sort_order then 'down' else 'same' end as direction,
       s.full_name, s.student_no, c.name as course_name, c.course_no
from public.level_changes lc
join public.levels fl on fl.id = lc.from_level_id
join public.levels tl on tl.id = lc.to_level_id
join public.students s on s.id = lc.student_id
join public.courses c on c.id = lc.course_id;

create or replace view public.v_student_juz with (security_invoker = true) as
select s.id as student_id, s.full_name, s.student_no, j.juz_no,
       bool_or(p.completed) as completed,
       min(p.completed_on) filter (where p.completed) as first_completed_on,
       bool_or(t.result = 'passed') as passed,
       min(t.tested_on) filter (where t.result = 'passed') as passed_on,
       bool_or(ce.issued) as certificate_issued
from public.students s
cross join generate_series(1,30) as j(juz_no)
left join public.juz_progress p on p.student_id = s.id and p.juz_no = j.juz_no
left join public.juz_tests t    on t.student_id = s.id and t.juz_no = j.juz_no
left join public.certificates ce on ce.student_id = s.id and ce.juz_no = j.juz_no
group by s.id, s.full_name, s.student_no, j.juz_no
having bool_or(p.completed) or bool_or(t.result is not null) or bool_or(ce.issued);

-- تقرير المستويات في تاريخ محدد
create or replace function public.levels_on_date(p_course uuid, p_date date)
returns table(student_id uuid, full_name text, student_no bigint, participation_status text,
              level_id uuid, level_name text, start_level_name text, end_level_name text)
language sql stable set search_path = public as $$
  select e.student_id, s.full_name, s.student_no, e.participation_status,
         public.level_at(e.student_id, e.course_id, p_date),
         (select name from public.levels where id = public.level_at(e.student_id, e.course_id, p_date)),
         (select name from public.levels where id = public.level_at(e.student_id, e.course_id, coalesce(c.start_date, e.enrolled_on))),
         (select name from public.levels where id = public.level_at(e.student_id, e.course_id, coalesce(e.withdrawn_on, c.end_date, current_date)))
  from public.enrollments e
  join public.students s on s.id = e.student_id
  join public.courses c on c.id = e.course_id
  where e.course_id = p_course
    and e.enrolled_on <= p_date
    and (e.withdrawn_on is null or e.withdrawn_on >= p_date)
  order by s.full_name
$$;

-- =====================================================================
-- 16) أمن الصفوف (RLS) والصلاحيات
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['app_settings','levels','note_types','requirement_types','students','student_aliases',
                           'courses','course_requirements','enrollments','level_changes','tags','tag_courses',
                           'enrollment_tags','tag_history','enrollment_notes','attendance','evaluations',
                           'juz_progress','juz_tests','certificates','student_actions','import_batches','audit_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;

  -- جداول بيانات يعدلها: المديرة + مدخلة البيانات
  foreach t in array array['students','student_aliases','courses','course_requirements','enrollments','level_changes',
                           'enrollment_tags','enrollment_notes','attendance','evaluations','juz_progress',
                           'juz_tests','certificates','student_actions','import_batches']
  loop
    execute format('drop policy if exists "editor insert" on public.%I', t);
    execute format('drop policy if exists "editor update" on public.%I', t);
    execute format('create policy "editor insert" on public.%I for insert to authenticated with check (public.can_edit())', t);
    execute format('create policy "editor update" on public.%I for update to authenticated using (public.can_edit()) with check (public.can_edit())', t);
  end loop;

  -- حذف محدود: الملاحظات والعلامات والحضور والإنجاز (مدخلة/مديرة). حذف الطالبات/الدورات/المشاركات للمديرة فقط.
  foreach t in array array['enrollment_tags','enrollment_notes','attendance','juz_progress','juz_tests','certificates',
                           'course_requirements','student_aliases']
  loop
    execute format('drop policy if exists "editor delete" on public.%I', t);
    execute format('create policy "editor delete" on public.%I for delete to authenticated using (public.can_edit())', t);
  end loop;
  foreach t in array array['students','courses','enrollments']
  loop
    execute format('drop policy if exists "admin delete" on public.%I', t);
    execute format('create policy "admin delete" on public.%I for delete to authenticated using (public.is_admin())', t);
  end loop;

  -- إعدادات: المديرة فقط
  foreach t in array array['app_settings','levels','note_types','requirement_types','tags','tag_courses']
  loop
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format('create policy "admin write" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;
-- ملاحظة: level_changes و student_actions و tag_history و audit_log لا تُحذف من الواجهة (سجل تاريخي)

alter table public.profiles enable row level security;
create policy "own profile or admin" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy "admin manage profiles" on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- صلاحيات الجداول: لا شيء للزائر المجهول (anon)
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon, public;
revoke all on all sequences in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke insert, update, delete on public.audit_log, public.tag_history from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

-- =====================================================================
-- 17) الإعدادات الأولية للنظام (إعدادات وليست بيانات طالبات)
-- =====================================================================
insert into public.app_settings(key, value, description) values
  ('weeks_count', '5', 'عدد أسابيع الدورة الافتراضي'),
  ('site_name', '"دفء التلاوة"', 'اسم الموقع')
on conflict (key) do nothing;

insert into public.levels(name, sort_order) values ('المستوى الأول', 1), ('المستوى الثاني', 2)
on conflict (name) do nothing;

insert into public.requirement_types(name, kind, sort_order) values
  ('لقاء التلاوة الأول', 'meeting', 1),
  ('لقاء التلاوة الثاني', 'meeting', 2),
  ('بطاقة الإنجاز الأولى', 'card', 3),
  ('بطاقة الإنجاز الثانية', 'card', 4)
on conflict (name) do nothing;

insert into public.note_types(name, sort_order) values ('عامة', 1), ('تلاوة', 2), ('اختبار', 3), ('متابعة', 4)
on conflict (name) do nothing;

insert into public.tags(name, icon, color, category, value_type, sort_order) values
  ('المقعد المجاني', 'seat', '#b5577a', 'مالي', 'check', 1),
  ('الاختبار', 'check', '#7a6fb0', 'اختبارات', 'check', 2),
  ('الشهادة', 'award', '#c9944a', 'شهادات', 'check', 3)
on conflict (name) do nothing;
