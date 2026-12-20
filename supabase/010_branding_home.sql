-- =====================================================================
--  تحديث 010: أيقونة الموقع + أيقونات المجموعات والمشرفات والمعلمات + التحكم في الصفحة الرئيسية
--  • أيقونة الموقع وشكل الصفحة الرئيسية والإعلانات: للمديرة والمشرفة العامة فقط.
--  • أيقونة المجموعة: المشرفة (لمجموعاتها) والإدارة. أيقونة الحساب: كل مستخدمة لنفسها.
--  • صورة المعلمة: المديرة والمشرفة العامة ومُدخلة البيانات.
--  الصور تُصغَّر في المتصفح وتُحفظ داخل قاعدة البيانات (لا يحتاج إعداد Storage).
--  يُنفَّذ بعد 009 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if to_regclass('public.sup_master_symbols') is null then
    raise exception 'نفّذي ملف 009_admin_symbols.sql أولًا';
  end if;
end $$;

-- 1) أعمدة الأيقونات (إيموجي أو صورة مصغّرة)
alter table public.profiles   add column if not exists avatar text;
alter table public.teachers   add column if not exists avatar text;
alter table public.sup_groups add column if not exists icon text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_size') then
    alter table public.profiles add constraint profiles_avatar_size check (avatar is null or length(avatar) <= 300000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'teachers_avatar_size') then
    alter table public.teachers add constraint teachers_avatar_size check (avatar is null or length(avatar) <= 300000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sup_groups_icon_size') then
    alter table public.sup_groups add constraint sup_groups_icon_size check (icon is null or length(icon) <= 300000);
  end if;
end $$;

-- كل مستخدمة تغيّر أيقونة حسابها فقط
create or replace function public.set_my_avatar(p_avatar text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'سجّلي الدخول أولًا' using errcode = '42501'; end if;
  if p_avatar is not null and length(p_avatar) > 300000 then raise exception 'الصورة كبيرة جدًا'; end if;
  update public.profiles set avatar = nullif(p_avatar, '') where id = auth.uid();
end $$;
revoke all on function public.set_my_avatar(text) from public, anon;
grant execute on function public.set_my_avatar(text) to authenticated;

-- 2) أيقونة الموقع: تُقرأ حتى قبل تسجيل الدخول (لصفحة الدخول وأيقونة المتصفح) — لا تحتوي بيانات خاصة
create or replace function public.get_site_branding()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.app_settings where key = 'site_branding'), '{}'::jsonb)
$$;
revoke all on function public.get_site_branding() from public;
grant execute on function public.get_site_branding() to anon, authenticated;

-- 3) إعلانات الصفحة الرئيسية
create table if not exists public.home_announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null default '',
  body        text,
  image       text check (image is null or length(image) <= 2000000),
  link        text,
  show_to_supervisors boolean not null default true,
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
comment on table public.home_announcements is 'إعلانات وصور الصفحة الرئيسية (تضيفها المديرة والمشرفة العامة)';
alter table public.home_announcements enable row level security;
drop policy if exists "read" on public.home_announcements;
drop policy if exists "admin write" on public.home_announcements;
create policy "read" on public.home_announcements for select to authenticated
  using (public.is_staff() or (public.is_supervisor() and show_to_supervisors and is_active));
create policy "admin write" on public.home_announcements for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.home_announcements to authenticated;
revoke all on public.home_announcements from anon;

-- 4) أقسام الصفحة الرئيسية الظاهرة (الافتراضي: كلها ظاهرة)
insert into public.app_settings(key, value, description) values
  ('home_layout', '{"announcements":true,"stats":true,"quick_links":true,"attendance":true,"course":true,"per_course":true}'::jsonb, 'الأقسام الظاهرة في الصفحة الرئيسية'),
  ('site_branding', '{}'::jsonb, 'أيقونة الموقع')
on conflict (key) do nothing;

-- 5) إصلاح: عدد طالبات المجموعة في «مجموعاتي» يُحسب من الطالبات المختارات (بعد تحديث 007)
create or replace function public.sup_my_groups()
returns table (id uuid, name text, course_id uuid, course_name text, total_weeks int, sessions_per_week int, is_active boolean,
               students_count bigint, members text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.course_id, c.name, g.total_weeks, g.sessions_per_week, g.is_active,
         (select count(*) from public.sup_students s where s.group_id = g.id),
         (select string_agg(coalesce(nullif(p.full_name, ''), p.email), '، ') from public.sup_members m join public.profiles p on p.id = m.user_id where m.group_id = g.id)
  from public.sup_groups g left join public.courses c on c.id = g.course_id
  where public.sup_can_read(g.id)
  order by g.is_active desc, g.created_at desc
$$;
grant execute on function public.sup_my_groups() to authenticated;

notify pgrst, 'reload schema';
