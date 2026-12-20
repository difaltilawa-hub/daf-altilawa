-- =====================================================================
--  تحديث 017: إدراج تقارير الدورات القديمة كنصوص + رموز خاصة لكل دورة قديمة
--  • sup_groups.own_symbols: مجموعة لها رموزها الخاصة (لا تتأثر برموز الإدارة الموحدة ولا تؤثر عليها).
--  • sup_groups.import_layout: ترتيب الخانات في نص التقرير + الرموز المتجاهلة/الفارغة (تحفظها شاشة الإدراج).
--  • sup_marks.source يقبل 'import'.
--  يُنفَّذ بعد 016 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'bio') then
    raise exception 'نفّذي ملف 016_my_account.sql أولًا';
  end if;
end $$;

alter table public.sup_groups add column if not exists own_symbols boolean not null default false;
alter table public.sup_groups add column if not exists import_layout jsonb not null default '{}'::jsonb;
comment on column public.sup_groups.own_symbols is 'رموز خاصة بهذه المجموعة (دورة قديمة) — لا تُزامَن مع رموز الإدارة';

alter table public.sup_marks drop constraint if exists sup_marks_source_check;
alter table public.sup_marks add constraint sup_marks_source_check check (source in ('manual', 'teacher', 'import'));

-- المزامنة من رموز الإدارة تتخطى المجموعات ذات الرموز الخاصة
create or replace function public.sup_master_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.sup_symbols(group_id, kind, emoji, label, meaning, is_basic, exclude_from_report, linked_option_id, sort_order, master_id)
      select g.id, new.kind, new.emoji, new.label, new.meaning, new.is_basic, not new.is_basic, new.linked_option_id, new.sort_order, new.id
      from public.sup_groups g
      where not g.own_symbols
        and not exists (select 1 from public.sup_symbols x where x.group_id = g.id and x.master_id = new.id);
  else
    update public.sup_symbols s set kind = new.kind, emoji = new.emoji, label = new.label, meaning = new.meaning, is_basic = new.is_basic,
           exclude_from_report = not new.is_basic, linked_option_id = new.linked_option_id, sort_order = new.sort_order
      where master_id = new.id;
  end if;
  return new;
end $$;

-- تحويل مجموعة إلى «رموز خاصة»: تُفصل رموزها عن رموز الإدارة (تبقى نسخة منها، وتُضاف الرموز القديمة عليها)
create or replace function public.sup_make_own_symbols(p_group uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;
  update public.sup_groups set own_symbols = true where id = p_group;
  update public.sup_symbols set master_id = null where group_id = p_group;
end $$;
revoke all on function public.sup_make_own_symbols(uuid) from public, anon;
grant execute on function public.sup_make_own_symbols(uuid) to authenticated;

-- حماية: غير الإدارة لا تغيّر own_symbols أو import_layout
create or replace function public.sup_groups_import_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and (new.own_symbols is distinct from old.own_symbols or new.import_layout is distinct from old.import_layout) then
    raise exception 'هذه الإعدادات للإدارة فقط';
  end if;
  return new;
end $$;
drop trigger if exists trg_sup_groups_import_guard on public.sup_groups;
create trigger trg_sup_groups_import_guard before update on public.sup_groups
  for each row execute function public.sup_groups_import_guard();

notify pgrst, 'reload schema';
