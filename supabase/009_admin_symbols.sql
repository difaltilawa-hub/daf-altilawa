-- =====================================================================
--  تحديث 009: الرموز الموحدة في «إعدادات الإدارة»
--  • رموز المشرفات (التلاوة، البطاقة، الفعاليات، التحدي) صارت قائمة واحدة
--    للإدارة (المديرة والمشرفة العامة) تُطبَّق تلقائيًا على كل المجموعات.
--  • المشرفة تستخدم الرموز فقط ولا تستطيع تعديلها، ولا تعديل التميز والتحدي.
--  • خيارات قوائم المعلمات المنسدلة تبقى للإدارة فقط (كما هي في قاعدة البيانات).
--  يُنفَّذ بعد 008 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ ولا يحذف بيانات متابعة.
-- =====================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sup_groups' and column_name = 'challenge_weeks') then
    raise exception 'نفّذي ملف 008_report_settings_challenge.sql أولًا';
  end if;
end $$;

-- 1) جدول الرموز الموحدة
create table if not exists public.sup_master_symbols (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('tilawa','bataqa','activity','challenge')),
  emoji      text not null default '⭐',
  label      text not null default '',
  meaning    text not null default 'normal' check (meaning in ('normal','absence','incomplete')),
  is_basic   boolean not null default true,
  linked_option_id uuid references public.teacher_field_options(id) on delete set null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.sup_master_symbols is 'رموز المشرفات الموحدة (تعدّلها الإدارة فقط) وتُنسخ تلقائيًا إلى كل المجموعات';

alter table public.sup_symbols add column if not exists master_id uuid references public.sup_master_symbols(id) on delete cascade;
create unique index if not exists sup_symbols_group_master on public.sup_symbols(group_id, master_id) where master_id is not null;

alter table public.sup_master_symbols enable row level security;
drop policy if exists "read" on public.sup_master_symbols;
drop policy if exists "admin write" on public.sup_master_symbols;
create policy "read" on public.sup_master_symbols for select to authenticated using (public.is_staff() or public.is_supervisor());
create policy "admin write" on public.sup_master_symbols for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.sup_master_symbols to authenticated;
revoke all on public.sup_master_symbols from anon;

-- 2) رموز المجموعات: القراءة كما هي، والتعديل للإدارة فقط
drop policy if exists "sup write" on public.sup_symbols;
drop policy if exists "admin write" on public.sup_symbols;
create policy "admin write" on public.sup_symbols for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 3) أول تشغيل: بناء القائمة الموحدة من المجموعة الأكثر استخدامًا، ثم ربط كل المجموعات بها
do $$
declare src uuid; g record; s record; m uuid;
begin
  if exists (select 1 from public.sup_master_symbols) then return; end if;
  select gr.id into src from public.sup_groups gr
    order by (select count(*) from public.sup_marks k where k.group_id = gr.id) desc, gr.created_at limit 1;
  if src is not null then
    insert into public.sup_master_symbols(kind, emoji, label, meaning, is_basic, linked_option_id, sort_order)
      select kind, emoji, btrim(label), meaning, coalesce(is_basic, true), linked_option_id, sort_order from public.sup_symbols where group_id = src order by kind, sort_order;
  else
    insert into public.sup_master_symbols(kind, emoji, label, meaning, sort_order) values
      ('tilawa', '🌱', 'ممتازة', 'normal', 1), ('tilawa', '🍂', 'جيدة', 'normal', 2),
      ('tilawa', '⚪', 'غياب بعذر', 'absence', 3), ('tilawa', '🟣', 'بدون عذر', 'absence', 4),
      ('bataqa', '🩷', 'أنجزت المطلوب', 'normal', 1), ('bataqa', '⚪', 'غياب بعذر', 'absence', 2),
      ('bataqa', '🟣', 'بدون عذر', 'absence', 3), ('challenge', '🏆', 'أنجزت التحدي', 'normal', 1);
  end if;
  if not exists (select 1 from public.sup_master_symbols where kind = 'challenge') then
    insert into public.sup_master_symbols(kind, emoji, label, sort_order) values ('challenge', '🏆', 'أنجزت التحدي', 1);
  end if;
  -- ربط رموز كل مجموعة بالموحدة حسب النوع والاسم
  for g in select id from public.sup_groups loop
    for s in select * from public.sup_symbols where group_id = g.id and master_id is null order by sort_order loop
      select ms.id into m from public.sup_master_symbols ms
        where ms.kind = s.kind and btrim(ms.label) = btrim(s.label)
          and not exists (select 1 from public.sup_symbols x where x.group_id = g.id and x.master_id = ms.id)
        order by ms.sort_order limit 1;
      if m is not null then update public.sup_symbols set master_id = m where id = s.id; end if;
    end loop;
    -- الرموز القديمة غير الموحدة: تُحذف إن لم تُستخدم، وتبقى (مخفية من الأزرار) إن كانت مستخدمة
    delete from public.sup_symbols y where y.group_id = g.id and y.master_id is null
      and not exists (select 1 from public.sup_marks k where k.symbol_id = y.id)
      and not exists (select 1 from public.sup_activity_marks a where a.activity_id = y.id);
  end loop;
end $$;

-- 4) المزامنة التلقائية: أي تعديل في الرموز الموحدة يُطبَّق على كل المجموعات
create or replace function public.sup_master_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.sup_symbols(group_id, kind, emoji, label, meaning, is_basic, exclude_from_report, linked_option_id, sort_order, master_id)
      select g.id, new.kind, new.emoji, new.label, new.meaning, new.is_basic, not new.is_basic, new.linked_option_id, new.sort_order, new.id
      from public.sup_groups g
      where not exists (select 1 from public.sup_symbols x where x.group_id = g.id and x.master_id = new.id);
  elsif tg_op = 'UPDATE' then
    update public.sup_symbols set kind = new.kind, emoji = new.emoji, label = new.label, meaning = new.meaning, is_basic = new.is_basic,
           exclude_from_report = not new.is_basic, linked_option_id = new.linked_option_id, sort_order = new.sort_order
      where master_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists trg_sup_master_sync on public.sup_master_symbols;
create trigger trg_sup_master_sync after insert or update on public.sup_master_symbols for each row execute function public.sup_master_sync();

-- مزامنة أولى (لإكمال أي رمز ناقص في أي مجموعة، ولتوحيد الشكل)
insert into public.sup_symbols(group_id, kind, emoji, label, meaning, is_basic, exclude_from_report, linked_option_id, sort_order, master_id)
  select g.id, ms.kind, ms.emoji, ms.label, ms.meaning, ms.is_basic, not ms.is_basic, ms.linked_option_id, ms.sort_order, ms.id
  from public.sup_groups g cross join public.sup_master_symbols ms
  where not exists (select 1 from public.sup_symbols x where x.group_id = g.id and x.master_id = ms.id);
update public.sup_symbols s set kind = ms.kind, emoji = ms.emoji, label = ms.label, meaning = ms.meaning, is_basic = ms.is_basic,
       exclude_from_report = not ms.is_basic, linked_option_id = ms.linked_option_id, sort_order = ms.sort_order
  from public.sup_master_symbols ms where s.master_id = ms.id;

-- 5) المجموعة الجديدة تأخذ الرموز الموحدة، والتميز من إعدادات الإدارة
create or replace function public.sup_default_symbols()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.sup_symbols(group_id, kind, emoji, label, meaning, is_basic, exclude_from_report, linked_option_id, sort_order, master_id)
    select new.id, kind, emoji, label, meaning, is_basic, not is_basic, linked_option_id, sort_order, id from public.sup_master_symbols;
  return new;
end $$;

create or replace function public.sup_groups_excellence_default()
returns trigger language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  select value into v from public.app_settings where key = 'sup_excellence';
  if v is not null then
    new.excellence_emoji := coalesce(nullif(v->>'emoji', ''), new.excellence_emoji);
    new.excellence_label := coalesce(nullif(v->>'label', ''), new.excellence_label);
  end if;
  return new;
end $$;
drop trigger if exists trg_sup_groups_exc_default on public.sup_groups;
create trigger trg_sup_groups_exc_default before insert on public.sup_groups for each row execute function public.sup_groups_excellence_default();

insert into public.app_settings(key, value, description)
select 'sup_excellence', jsonb_build_object('emoji', g.excellence_emoji, 'label', g.excellence_label), 'رمز التميز واسمه لكل مجموعات المشرفات'
  from public.sup_groups g order by g.created_at limit 1
on conflict (key) do nothing;

-- 6) المشرفة لا تعدّل التميز ولا التحدي (للإدارة فقط)
create or replace function public.sup_groups_admin_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if not public.is_admin() and (
       new.excellence_emoji is distinct from old.excellence_emoji or new.excellence_label is distinct from old.excellence_label
    or new.challenge_enabled is distinct from old.challenge_enabled or new.challenge_day is distinct from old.challenge_day
    or new.challenge_weeks is distinct from old.challenge_weeks or new.challenge_kind is distinct from old.challenge_kind
    or new.excellence_rule is distinct from old.excellence_rule) then
    raise exception 'الرموز والتميز والتحدي تعدّلها الإدارة فقط' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_sup_groups_admin_guard on public.sup_groups;
create trigger trg_sup_groups_admin_guard before update on public.sup_groups for each row execute function public.sup_groups_admin_guard();

-- 7) النسخ من مجموعة سابقة: الرموز صارت موحدة، فيُنسخ الإعداد فقط
create or replace function public.sup_copy_setup(p_from uuid, p_to uuid, p_teachers boolean default true)
returns void language plpgsql set search_path = public as $$
begin
  if not (public.sup_can_write(p_to) and public.sup_can_read(p_from)) then
    raise exception 'ليست لديك صلاحية على هذه المجموعة' using errcode = '42501';
  end if;
  update public.sup_groups d set total_weeks = s.total_weeks, sessions_per_week = s.sessions_per_week, daily_template = s.daily_template
    from public.sup_groups s where s.id = p_from and d.id = p_to;
end $$;
grant execute on function public.sup_copy_setup(uuid, uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
