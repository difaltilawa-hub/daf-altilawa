-- =====================================================================
--  تحديث 004: قسم المشرفات (متابعة يومية للطالبات بالرموز)
--  يُنفَّذ مرة واحدة في Supabase ← SQL Editor بعد schema.sql (وبعد 003 إن وُجد).
--  آمن عند إعادة التنفيذ، ولا يحذف ولا يغيّر أي بيانات سابقة.
--  كل مشرفة ترى مجموعاتها فقط، والمديرة ومُدخلة البيانات تريان كل المجموعات.
-- =====================================================================

-- 1) صلاحية جديدة: مشرفة
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop execute format('alter table public.profiles drop constraint %I', c); end loop;
end $$;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','editor','viewer','supervisor'));
comment on table public.profiles is 'المستخدمون وصلاحياتهم: admin مديرة، editor مُدخلة بيانات، viewer اطلاع فقط، supervisor مشرفة (ترى مجموعاتها فقط)';

-- 2) الجداول
create table if not exists public.sup_groups (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) between 1 and 120),
  course_id         uuid references public.courses(id) on delete set null,
  total_weeks       int not null default 5 check (total_weeks between 1 and 52),
  sessions_per_week int not null default 2 check (sessions_per_week between 1 and 7),
  excellence_emoji  text not null default '⭐',
  excellence_label  text not null default 'طالبة متميزة',
  daily_template    text not null default E'تحضير المجموعة:\n\nالطالبات: {الكلي}\nالغائبات: {الغائبات}\nإنجاز غير مكتمل: {الناقص}\n\nنسبة الإنجاز: {النسبة}%',
  notes             text,
  is_active         boolean not null default true,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
comment on table public.sup_groups is 'مجموعات المشرفات: لكل مجموعة طالباتها ورموزها ومتابعتها';

create table if not exists public.sup_members (
  group_id uuid not null references public.sup_groups(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  primary key (group_id, user_id)
);
comment on table public.sup_members is 'المشرفات المسؤولات عن كل مجموعة';

create table if not exists public.sup_symbols (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.sup_groups(id) on delete cascade,
  kind       text not null check (kind in ('tilawa','bataqa','activity')),
  emoji      text not null default '⭐',
  label      text not null default '',
  meaning    text not null default 'normal' check (meaning in ('normal','absence','incomplete')),
  exclude_from_report boolean not null default false,
  sort_order int not null default 0,
  unique (id, group_id)
);
comment on table public.sup_symbols is 'رموز لقاء التلاوة، ورموز إنجاز البطاقة، ورموز الفعاليات لكل مجموعة. meaning: غياب أو إنجاز ناقص';

create table if not exists public.sup_teachers (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.sup_groups(id) on delete cascade,
  name       text not null default '',
  sort_order int not null default 0,
  unique (id, group_id)
);
create table if not exists public.sup_periods (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null,
  teacher_id uuid not null,
  sort_order int not null default 0,
  unique (id, group_id),
  foreign key (teacher_id, group_id) references public.sup_teachers(id, group_id) on delete cascade
);
create table if not exists public.sup_students (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.sup_groups(id) on delete cascade,
  full_name  text not null,
  norm_name  text not null,
  seat_flag  boolean not null default false,
  student_id uuid references public.students(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (group_id, norm_name),
  unique (id, group_id)
);
comment on table public.sup_students is 'طالبات مجموعة المشرفة (بالاسم)، ويمكن ربط كل اسم بسجل الطالبة الموحد';
create table if not exists public.sup_period_members (
  group_id       uuid not null,
  period_id      uuid not null,
  sup_student_id uuid not null,
  primary key (period_id, sup_student_id),
  foreign key (period_id, group_id) references public.sup_periods(id, group_id) on delete cascade,
  foreign key (sup_student_id, group_id) references public.sup_students(id, group_id) on delete cascade
);
create table if not exists public.sup_marks (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null,
  sup_student_id uuid not null,
  week_no        int not null check (week_no between 1 and 52),
  day_no         int not null check (day_no between 1 and 7),
  kind           text not null check (kind in ('lqa','btq')),
  symbol_id      uuid not null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid default auth.uid(),
  unique (sup_student_id, week_no, day_no, kind),
  foreign key (sup_student_id, group_id) references public.sup_students(id, group_id) on delete cascade,
  foreign key (symbol_id, group_id) references public.sup_symbols(id, group_id) on delete cascade
);
comment on table public.sup_marks is 'رمز كل طالبة في كل لقاء: lqa لقاء التلاوة، btq إنجاز البطاقة';
create table if not exists public.sup_activity_marks (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null,
  sup_student_id uuid not null,
  activity_id    uuid not null,
  week_no        int not null check (week_no between 1 and 52),
  is_on          boolean not null,
  unique (sup_student_id, activity_id, week_no),
  foreign key (sup_student_id, group_id) references public.sup_students(id, group_id) on delete cascade,
  foreign key (activity_id, group_id) references public.sup_symbols(id, group_id) on delete cascade
);
comment on table public.sup_activity_marks is 'نقاط تفعيل/إيقاف الفعاليات: القيمة تستمر للأسابيع التالية حتى تتغير';

create index if not exists sup_marks_group_idx on public.sup_marks (group_id);
create index if not exists sup_act_group_idx on public.sup_activity_marks (group_id);
create index if not exists sup_students_group_idx on public.sup_students (group_id);
create index if not exists sup_members_user_idx on public.sup_members (user_id);

drop trigger if exists trg_sup_groups_touch on public.sup_groups;
create trigger trg_sup_groups_touch before update on public.sup_groups for each row execute function public.touch_updated_at();

-- 3) رموز افتراضية لكل مجموعة جديدة (يمكن تعديلها من صفحة المجموعة)
create or replace function public.sup_default_symbols()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.sup_symbols(group_id, kind, emoji, label, meaning, sort_order) values
    (new.id, 'tilawa', '🌱', 'ممتازة', 'normal', 1),
    (new.id, 'tilawa', '🍂', 'جيدة', 'normal', 2),
    (new.id, 'tilawa', '⚪', 'غياب بعذر', 'absence', 3),
    (new.id, 'tilawa', '🟣', 'بدون عذر', 'absence', 4),
    (new.id, 'bataqa', '🩷', 'أنجزت المطلوب', 'normal', 1),
    (new.id, 'bataqa', '⚪', 'غياب بعذر', 'absence', 2),
    (new.id, 'bataqa', '🟣', 'بدون عذر', 'absence', 3);
  return new;
end $$;
drop trigger if exists trg_sup_groups_defaults on public.sup_groups;
create trigger trg_sup_groups_defaults after insert on public.sup_groups for each row execute function public.sup_default_symbols();

-- 4) الصلاحيات
create or replace function public.sup_is_member(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sup_members m join public.profiles p on p.id = m.user_id
                 where m.group_id = gid and m.user_id = auth.uid() and p.is_active)
$$;
create or replace function public.sup_can_read(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() or public.sup_is_member(gid)
$$;
create or replace function public.sup_can_write(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_edit() or public.sup_is_member(gid)
$$;

alter table public.sup_groups enable row level security;
alter table public.sup_members enable row level security;
alter table public.sup_symbols enable row level security;
alter table public.sup_teachers enable row level security;
alter table public.sup_periods enable row level security;
alter table public.sup_students enable row level security;
alter table public.sup_period_members enable row level security;
alter table public.sup_marks enable row level security;
alter table public.sup_activity_marks enable row level security;

drop policy if exists "sup read" on public.sup_groups;
drop policy if exists "sup insert" on public.sup_groups;
drop policy if exists "sup update" on public.sup_groups;
drop policy if exists "sup delete" on public.sup_groups;
create policy "sup read" on public.sup_groups for select to authenticated using (public.sup_can_read(id));
create policy "sup insert" on public.sup_groups for insert to authenticated with check (public.can_edit());
create policy "sup update" on public.sup_groups for update to authenticated using (public.sup_can_write(id)) with check (public.sup_can_write(id));
create policy "sup delete" on public.sup_groups for delete to authenticated using (public.is_admin());

drop policy if exists "sup read" on public.sup_members;
drop policy if exists "sup write" on public.sup_members;
create policy "sup read" on public.sup_members for select to authenticated using (public.sup_can_read(group_id));
create policy "sup write" on public.sup_members for all to authenticated using (public.can_edit()) with check (public.can_edit());

do $$
declare t text;
begin
  foreach t in array array['sup_symbols','sup_teachers','sup_periods','sup_students','sup_period_members','sup_marks','sup_activity_marks']
  loop
    execute format('drop policy if exists "sup read" on public.%I', t);
    execute format('drop policy if exists "sup write" on public.%I', t);
    execute format('create policy "sup read" on public.%I for select to authenticated using (public.sup_can_read(group_id))', t);
    execute format('create policy "sup write" on public.%I for all to authenticated using (public.sup_can_write(group_id)) with check (public.sup_can_write(group_id))', t);
  end loop;
end $$;

-- المشرفة تحتاج رؤية أسماء زميلاتها في المجموعة فقط (لا ترى بقية الحسابات)
drop policy if exists "group members visible" on public.profiles;
create policy "group members visible" on public.profiles for select to authenticated
  using (exists (select 1 from public.sup_members a join public.sup_members b on a.group_id = b.group_id
                 where a.user_id = auth.uid() and b.user_id = profiles.id));

-- 5) سجل التدقيق للجداول الأساسية في القسم
do $$
declare t text;
begin
  foreach t in array array['sup_groups','sup_members','sup_students','sup_teachers']
  loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- 6) قائمة مجموعات المستخدمة مع اسم الدورة (المشرفة لا ترى جدول الدورات)
create or replace function public.sup_my_groups()
returns table (id uuid, name text, course_id uuid, course_name text, total_weeks int, sessions_per_week int, is_active boolean,
               students_count bigint, members text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.course_id, c.name, g.total_weeks, g.sessions_per_week, g.is_active,
         (select count(distinct pm.sup_student_id) from public.sup_period_members pm where pm.group_id = g.id),
         (select string_agg(coalesce(nullif(p.full_name, ''), p.email), '، ') from public.sup_members m join public.profiles p on p.id = m.user_id where m.group_id = g.id)
  from public.sup_groups g left join public.courses c on c.id = g.course_id
  where public.sup_can_read(g.id)
  order by g.is_active desc, g.created_at desc
$$;

-- 7) نسخ الرموز والإعدادات (والمعلمات وفتراتهن دون الطالبات) من مجموعة سابقة لمجموعة جديدة
create or replace function public.sup_copy_setup(p_from uuid, p_to uuid, p_teachers boolean default true)
returns void language plpgsql set search_path = public as $$
declare t record; nt uuid; p record;
begin
  if not (public.sup_can_write(p_to) and public.sup_can_read(p_from)) then
    raise exception 'ليست لديك صلاحية على هذه المجموعة' using errcode = '42501';
  end if;
  if exists (select 1 from public.sup_marks where group_id = p_to) then
    raise exception 'لا يمكن النسخ إلى مجموعة بدأت متابعتها' using errcode = '42501';
  end if;
  delete from public.sup_symbols where group_id = p_to;
  insert into public.sup_symbols(group_id, kind, emoji, label, meaning, exclude_from_report, sort_order)
    select p_to, kind, emoji, label, meaning, exclude_from_report, sort_order from public.sup_symbols where group_id = p_from;
  update public.sup_groups d set total_weeks = s.total_weeks, sessions_per_week = s.sessions_per_week,
         excellence_emoji = s.excellence_emoji, excellence_label = s.excellence_label, daily_template = s.daily_template
    from public.sup_groups s where s.id = p_from and d.id = p_to;
  if p_teachers and not exists (select 1 from public.sup_teachers where group_id = p_to) then
    for t in select * from public.sup_teachers where group_id = p_from order by sort_order loop
      insert into public.sup_teachers(group_id, name, sort_order) values (p_to, t.name, t.sort_order) returning id into nt;
      for p in select * from public.sup_periods where teacher_id = t.id order by sort_order loop
        insert into public.sup_periods(group_id, teacher_id, sort_order) values (p_to, nt, p.sort_order);
      end loop;
    end loop;
  end if;
end $$;

grant select, insert, update, delete on public.sup_groups, public.sup_members, public.sup_symbols, public.sup_teachers, public.sup_periods,
  public.sup_students, public.sup_period_members, public.sup_marks, public.sup_activity_marks to authenticated;
revoke all on public.sup_groups, public.sup_members, public.sup_symbols, public.sup_teachers, public.sup_periods,
  public.sup_students, public.sup_period_members, public.sup_marks, public.sup_activity_marks from anon;
grant execute on function public.sup_my_groups() to authenticated;
grant execute on function public.sup_copy_setup(uuid, uuid, boolean) to authenticated;
