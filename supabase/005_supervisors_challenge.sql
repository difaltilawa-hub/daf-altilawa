-- =====================================================================
--  تحديث 005: الرموز الأساسية وغير الأساسية + رمز التحدي (قسم المشرفات)
--  يُنفَّذ بعد 004 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ ولا يحذف بيانات.
-- =====================================================================

-- 1) رمز أساسي (يظهر في التقرير) أو غير أساسي
alter table public.sup_symbols add column if not exists is_basic boolean not null default true;
-- الفعاليات التي كانت «بدون قائمة في التقرير» تصبح غير أساسية
update public.sup_symbols set is_basic = false where kind = 'activity' and exclude_from_report and is_basic;

-- 2) السماح بنوع رمز «التحدي» وتسجيله
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.sup_symbols'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%'
  loop execute format('alter table public.sup_symbols drop constraint %I', c); end loop;
  for c in select conname from pg_constraint where conrelid = 'public.sup_marks'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%'
  loop execute format('alter table public.sup_marks drop constraint %I', c); end loop;
end $$;
alter table public.sup_symbols add constraint sup_symbols_kind_check check (kind in ('tilawa','bataqa','activity','challenge'));
alter table public.sup_marks add constraint sup_marks_kind_check check (kind in ('lqa','btq','chl'));
comment on table public.sup_marks is 'رمز كل طالبة في كل لقاء: lqa لقاء التلاوة، btq إنجاز البطاقة، chl إنجاز التحدي';

-- 3) إعدادات التحدي لكل مجموعة
alter table public.sup_groups add column if not exists challenge_enabled boolean not null default false;
alter table public.sup_groups add column if not exists challenge_day int not null default 2 check (challenge_day between 1 and 7);
alter table public.sup_groups add column if not exists challenge_kind text not null default 'lqa' check (challenge_kind in ('lqa','btq'));
alter table public.sup_groups add column if not exists excellence_rule text not null default 'challenge' check (excellence_rule in ('challenge','both'));
comment on column public.sup_groups.excellence_rule is 'عند تفعيل التحدي: challenge = من تنجز التحدي تأخذ التميز ومن لا تنجزه يسقط عنها؛ both = يلزم أعلى رمز في كل اللقاءات + إنجاز التحدي';

-- 4) رمز التحدي لكل مجموعة (موجودة أو جديدة)
insert into public.sup_symbols(group_id, kind, emoji, label, sort_order)
  select g.id, 'challenge', '🏆', 'أنجزت التحدي', 1 from public.sup_groups g
  where not exists (select 1 from public.sup_symbols s where s.group_id = g.id and s.kind = 'challenge');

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
    (new.id, 'bataqa', '🟣', 'بدون عذر', 'absence', 3),
    (new.id, 'challenge', '🏆', 'أنجزت التحدي', 'normal', 1);
  return new;
end $$;

-- 5) النسخ من مجموعة سابقة يشمل التصنيف وإعدادات التحدي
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
  insert into public.sup_symbols(group_id, kind, emoji, label, meaning, exclude_from_report, is_basic, sort_order)
    select p_to, kind, emoji, label, meaning, exclude_from_report, is_basic, sort_order from public.sup_symbols where group_id = p_from;
  update public.sup_groups d set total_weeks = s.total_weeks, sessions_per_week = s.sessions_per_week,
         excellence_emoji = s.excellence_emoji, excellence_label = s.excellence_label, daily_template = s.daily_template,
         challenge_enabled = s.challenge_enabled, challenge_day = s.challenge_day, challenge_kind = s.challenge_kind, excellence_rule = s.excellence_rule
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
grant execute on function public.sup_copy_setup(uuid, uuid, boolean) to authenticated;
