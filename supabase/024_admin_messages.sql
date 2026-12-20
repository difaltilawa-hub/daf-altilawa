-- تحديث 024: رسائل المديرة للمشرفات والمعلمات والطالبات (نص + صورة + ملف)
--  • audience: students (كل الطالبات — تظهر في الصفحة الرئيسية العامة) | supervisors | teachers
--  • target_user: مشرفة محددة (profiles.id) — target_teacher: معلمة محددة (teachers.id). فارغ = الكل.
--  • message_reads: من قرأت الرسالة ومتى.
--  • المرفقات تُحفظ داخل قاعدة البيانات (صورة مصغّرة + ملف حتى ~4 ميجا) بدون Storage.
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'my_teacher_id') then raise exception 'نفّذي ملف 013 أولًا'; end if;
end $$;

create table if not exists public.admin_messages (
  id             uuid primary key default gen_random_uuid(),
  title          text check (title is null or length(title) <= 200),
  body           text check (body is null or length(body) <= 10000),
  image          text check (image is null or length(image) <= 3000000),
  file_name      text,
  file_type      text,
  file_data      text check (file_data is null or length(file_data) <= 5600000),
  audience       text not null check (audience in ('students', 'supervisors', 'teachers')),
  target_user    uuid references public.profiles(id) on delete cascade,
  target_teacher uuid references public.teachers(id) on delete cascade,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (coalesce(btrim(title), '') <> '' or coalesce(btrim(body), '') <> '' or image is not null or file_data is not null),
  check (target_user is null or audience = 'supervisors'),
  check (target_teacher is null or audience = 'teachers')
);
create index if not exists admin_messages_created_idx on public.admin_messages (created_at desc);
comment on table public.admin_messages is 'رسائل المديرة: لكل الطالبات (عامة) أو للمشرفات/المعلمات (الكل أو واحدة)';

create table if not exists public.message_reads (
  message_id uuid not null references public.admin_messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (message_id, user_id)
);

alter table public.admin_messages enable row level security;
alter table public.message_reads enable row level security;

-- هل الرسالة موجّهة للمستخدمة الحالية؟
create or replace function public.message_for_me(m public.admin_messages)
returns boolean language sql stable security definer set search_path = public as $$
  select case m.audience
    when 'supervisors' then public.is_supervisor() and (m.target_user is null or m.target_user = auth.uid())
    when 'teachers' then public.is_teacher() and (m.target_teacher is null or m.target_teacher = public.my_teacher_id())
    else false end
$$;

drop policy if exists admin_messages_admin on public.admin_messages;
create policy admin_messages_admin on public.admin_messages for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists admin_messages_read on public.admin_messages;
create policy admin_messages_read on public.admin_messages for select to authenticated using (public.message_for_me(admin_messages));

drop policy if exists message_reads_own on public.message_reads;
create policy message_reads_own on public.message_reads for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists message_reads_insert on public.message_reads;
create policy message_reads_insert on public.message_reads for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.admin_messages m where m.id = message_id and public.message_for_me(m)));

grant select, insert, update, delete on public.admin_messages to authenticated;
grant select, insert on public.message_reads to authenticated;

create or replace function public.admin_messages_touch()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_admin_messages_touch on public.admin_messages;
create trigger trg_admin_messages_touch before update on public.admin_messages for each row execute function public.admin_messages_touch();

-- رسائل الطالبات (عامة): تظهر لأي زائرة للموقع
create or replace function public.public_messages()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'title', title, 'body', body, 'image', image, 'file_name', file_name,
                            'file_type', file_type, 'file_data', file_data, 'created_at', created_at)
  from public.admin_messages where audience = 'students' order by created_at desc limit 20
$$;
grant execute on function public.public_messages() to anon, authenticated;

-- للمديرة: المستلمات المحتملات + من قرأت
create or replace function public.message_recipients()
returns table (kind text, id uuid, name text) language sql stable security definer set search_path = public as $$
  select 'supervisor', p.id, coalesce(nullif(btrim(p.full_name), ''), p.email) from public.profiles p
    where public.is_admin() and p.role = 'supervisor' and p.is_active
  union all
  select 'teacher', t.id, t.full_name from public.teachers t where public.is_admin() and t.is_active
  order by 1, 3
$$;
grant execute on function public.message_recipients() to authenticated;

create or replace function public.message_readers(p_message uuid)
returns table (name text, read_at timestamptz) language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(p.full_name), ''), p.email), r.read_at
  from public.message_reads r join public.profiles p on p.id = r.user_id
  where public.is_admin() and r.message_id = p_message order by r.read_at
$$;
grant execute on function public.message_readers(uuid) to authenticated;
