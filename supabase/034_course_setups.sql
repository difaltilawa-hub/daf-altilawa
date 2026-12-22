-- =====================================================================
--  تحديث 034: «دورات جديدة» — إعدادات خاصة بكل دورة
--  يُنفَّذ من SQL Editor بعد 032. إعادة تنفيذه لا تضر، ولا يحذف أي بيانات ولا يغيّر أي دورة حالية.
--  لكل دورة (عند بدء إعداداتها): رموز المشرفات + التميز والتحدي + التقرير الأسبوعي + قوائم المعلمات.
--  الدورة التي لم تُبدأ إعداداتها تبقى على «الإعدادات العامة» كما هي.
--  • course_setups: صف لكل دورة لها إعدادات خاصة
--  • sup_master_symbols.course_id و teacher_field_options.course_id: فارغ = الإعدادات العامة
--  • sup_groups.symbols_course_id: الدورة التي تتبع المجموعة رموزها (يُحدَّد تلقائيًا)
-- =====================================================================
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sup_groups' and column_name = 'absence_list') then
    raise exception 'نفّذي ملف 032_absence_groups.sql أولًا';
  end if;
end $$;

-- 1) الجداول والأعمدة
create table if not exists public.course_setups (
  course_id         uuid primary key references public.courses(id) on delete cascade,
  excellence_emoji  text not null default '⭐',
  excellence_label  text not null default 'طالبة متميزة',
  challenge_enabled boolean not null default false,
  challenge_day     int not null default 2 check (challenge_day between 1 and 7),
  challenge_weeks   int[],
  report_settings   jsonb not null default '{}'::jsonb,
  field1_name       text not null default 'القائمة 1',
  field2_name       text not null default 'القائمة 2',
  copy_level_ids    jsonb,
  created_at        timestamptz not null default now()
);
comment on table public.course_setups is 'إعدادات خاصة بدورة: التميز والتحدي والتقرير الأسبوعي وأسماء قوائم المعلمات (الرموز والخيارات في جدوليها بعمود course_id)';
alter table public.course_setups enable row level security;
drop policy if exists "read" on public.course_setups;
drop policy if exists "admin update" on public.course_setups;
create policy "read" on public.course_setups for select to authenticated using (public.is_staff() or public.is_supervisor() or public.is_teacher());
create policy "admin update" on public.course_setups for update to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.course_setups from anon, authenticated;
grant select, update on public.course_setups to authenticated;

alter table public.sup_master_symbols add column if not exists course_id uuid references public.course_setups(course_id) on delete cascade;
create index if not exists sup_master_symbols_course on public.sup_master_symbols(course_id);
alter table public.teacher_field_options add column if not exists course_id uuid references public.course_setups(course_id) on delete cascade;
alter table public.teacher_field_options drop constraint if exists teacher_field_options_field_no_label_key;
create unique index if not exists teacher_field_options_course_label
  on public.teacher_field_options (coalesce(course_id, '00000000-0000-0000-0000-000000000000'::uuid), field_no, label);
alter table public.sup_groups add column if not exists symbols_course_id uuid references public.course_setups(course_id) on delete set null;

-- 2) المجموعة تتبع رموز دورتها تلقائيًا
create or replace function public.sup_groups_course_setup()
returns trigger language plpgsql security definer set search_path = public as $$
declare s public.course_setups; v jsonb; prev uuid;
begin
  if tg_op = 'UPDATE' then prev := old.symbols_course_id; end if;
  if new.own_symbols then new.symbols_course_id := null;
  elsif tg_op = 'INSERT' or new.course_id is distinct from old.course_id or new.own_symbols is distinct from old.own_symbols then
    -- مجموعة أُزيلت دورتها تبقى على رموزها الحالية
    if tg_op = 'INSERT' or new.course_id is not null then
      new.symbols_course_id := (select c.course_id from public.course_setups c where c.course_id = new.course_id);
    end if;
  elsif new.symbols_course_id is distinct from old.symbols_course_id and not public.is_admin() then
    raise exception 'رموز المجموعة تحددها الإدارة فقط' using errcode = '42501';
  end if;
  if new.symbols_course_id is distinct from prev and coalesce(current_setting('daf.setup_init', true), '') <> '1' then
    if new.symbols_course_id is not null then
      select * into s from public.course_setups where course_id = new.symbols_course_id;
      new.excellence_emoji := s.excellence_emoji; new.excellence_label := s.excellence_label;
      new.challenge_enabled := s.challenge_enabled; new.challenge_day := s.challenge_day; new.challenge_weeks := s.challenge_weeks;
    elsif not new.own_symbols then
      select value into v from public.app_settings where key = 'sup_excellence';
      new.excellence_emoji := coalesce(nullif(v->>'emoji', ''), new.excellence_emoji);
      new.excellence_label := coalesce(nullif(v->>'label', ''), new.excellence_label);
    end if;
  end if;
  return new;
end $$;
-- الاسم يبدأ بـ z ليعمل بعد مشغلات الحماية (المشغلات تعمل بالترتيب الأبجدي)
drop trigger if exists trg_sup_groups_z_course_setup on public.sup_groups;
create trigger trg_sup_groups_z_course_setup before insert or update on public.sup_groups for each row execute function public.sup_groups_course_setup();

-- نقل مجموعة إلى قائمة رموز أخرى دون فقد أي متابعة: الرمز بنفس الاسم يبقى نفسه،
-- والرمز المستخدم الذي لا مقابل له يبقى لعرض ما سُجّل به فقط
create or replace function public._sup_relink_symbols(p_group uuid, p_course uuid)
returns void language plpgsql security definer set search_path = public as $$
declare ms record; v uuid;
begin
  for ms in select * from public.sup_master_symbols where course_id is not distinct from p_course order by kind, sort_order, created_at loop
    select y.id into v from public.sup_symbols y left join public.sup_master_symbols o on o.id = y.master_id
      where y.group_id = p_group and y.kind = ms.kind and (o.id is null or o.course_id is distinct from p_course)
        and (ms.kind = 'challenge' or btrim(y.label) = btrim(ms.label))
      order by (y.master_id is null), (y.emoji <> ms.emoji), (y.meaning <> ms.meaning), (y.is_basic <> ms.is_basic), y.sort_order limit 1;
    if v is not null then
      update public.sup_symbols set master_id = ms.id, emoji = ms.emoji, label = ms.label, meaning = ms.meaning, is_basic = ms.is_basic,
             exclude_from_report = not ms.is_basic, linked_option_id = ms.linked_option_id, sort_order = ms.sort_order where id = v;
    else
      insert into public.sup_symbols(group_id, kind, emoji, label, meaning, is_basic, exclude_from_report, linked_option_id, sort_order, master_id)
        values (p_group, ms.kind, ms.emoji, ms.label, ms.meaning, ms.is_basic, not ms.is_basic, ms.linked_option_id, ms.sort_order, ms.id);
    end if;
  end loop;
  update public.sup_symbols y set master_id = null, linked_option_id = null where y.group_id = p_group
    and not exists (select 1 from public.sup_master_symbols o where o.id = y.master_id and o.course_id is not distinct from p_course);
  delete from public.sup_symbols y where y.group_id = p_group and y.master_id is null
    and not exists (select 1 from public.sup_marks k where k.symbol_id = y.id)
    and not exists (select 1 from public.sup_activity_marks a where a.activity_id = y.id);
end $$;
revoke all on function public._sup_relink_symbols(uuid, uuid) from public, anon, authenticated;

create or replace function public.sup_groups_course_relink()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.own_symbols and (new.symbols_course_id is distinct from old.symbols_course_id or old.own_symbols) then
    perform public._sup_relink_symbols(new.id, new.symbols_course_id);
  end if;
  return null;
end $$;
drop trigger if exists trg_sup_groups_z_course_relink on public.sup_groups;
create trigger trg_sup_groups_z_course_relink after update on public.sup_groups for each row execute function public.sup_groups_course_relink();

-- المجموعة الجديدة تأخذ رموز دورتها، أو الرموز العامة إن لم يكن للدورة إعدادات
create or replace function public.sup_default_symbols()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.sup_symbols(group_id, kind, emoji, label, meaning, is_basic, exclude_from_report, linked_option_id, sort_order, master_id)
    select new.id, kind, emoji, label, meaning, is_basic, not is_basic, linked_option_id, sort_order, id
    from public.sup_master_symbols where course_id is not distinct from new.symbols_course_id;
  return new;
end $$;

-- تعديل رمز يصل لمجموعات قائمته فقط
create or replace function public.sup_master_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.sup_symbols(group_id, kind, emoji, label, meaning, is_basic, exclude_from_report, linked_option_id, sort_order, master_id)
      select g.id, new.kind, new.emoji, new.label, new.meaning, new.is_basic, not new.is_basic, new.linked_option_id, new.sort_order, new.id
      from public.sup_groups g
      where not g.own_symbols and g.symbols_course_id is not distinct from new.course_id
        and not exists (select 1 from public.sup_symbols x where x.group_id = g.id and x.master_id = new.id);
  else
    update public.sup_symbols s set kind = new.kind, emoji = new.emoji, label = new.label, meaning = new.meaning, is_basic = new.is_basic,
           exclude_from_report = not new.is_basic, linked_option_id = new.linked_option_id, sort_order = new.sort_order
      where master_id = new.id;
  end if;
  return new;
end $$;

-- تعديل التميز أو التحدي للدورة يُطبَّق على كل مجموعاتها
create or replace function public.course_setups_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.excellence_emoji, new.excellence_label) is distinct from (old.excellence_emoji, old.excellence_label) then
    update public.sup_groups set excellence_emoji = new.excellence_emoji, excellence_label = new.excellence_label where symbols_course_id = new.course_id;
  end if;
  if (new.challenge_enabled, new.challenge_day, new.challenge_weeks) is distinct from (old.challenge_enabled, old.challenge_day, old.challenge_weeks) then
    update public.sup_groups set challenge_enabled = new.challenge_enabled, challenge_day = new.challenge_day, challenge_weeks = new.challenge_weeks where symbols_course_id = new.course_id;
  end if;
  return null;
end $$;
drop trigger if exists trg_course_setups_sync on public.course_setups;
create trigger trg_course_setups_sync after update on public.course_setups for each row execute function public.course_setups_sync();

-- حماية: عند حذف الدورة نفسها لا تُحذف متابعة مجموعاتها، بل تبقى رموزها خاصة بها
create or replace function public.course_setups_before_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare g record;
begin
  for g in select x.id from public.sup_groups x where x.symbols_course_id = old.course_id
      and (exists (select 1 from public.sup_marks m where m.group_id = x.id) or exists (select 1 from public.sup_activity_marks a where a.group_id = x.id)) loop
    update public.sup_symbols set master_id = null where group_id = g.id;
    update public.sup_groups set own_symbols = true where id = g.id;
  end loop;
  return old;
end $$;
drop trigger if exists trg_course_setups_before_delete on public.course_setups;
create trigger trg_course_setups_before_delete before delete on public.course_setups for each row execute function public.course_setups_before_delete();

-- 3) خيارات المعلمات: تقييم الدورة يستخدم خيارات الدورة نفسها (يُحوَّل الخيار بنفس الاسم تلقائيًا)
create or replace function public._field_option_for_course(p_opt uuid, p_course uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select n.id from public.teacher_field_options o join public.teacher_field_options n on n.field_no = o.field_no and n.label = o.label
    where o.id = p_opt and n.course_id is not distinct from (select s.course_id from public.course_setups s where s.course_id = p_course) limit 1), p_opt)
$$;
revoke all on function public._field_option_for_course(uuid, uuid) from public, anon, authenticated;

create or replace function public.teacher_week_evals_map_options()
returns trigger language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  select ps.course_id into c from public.period_students ps where ps.id = new.period_student_id;
  if c is null then return new; end if;
  if new.m1_opt1_id is not null then new.m1_opt1_id := public._field_option_for_course(new.m1_opt1_id, c); end if;
  if new.m1_opt2_id is not null then new.m1_opt2_id := public._field_option_for_course(new.m1_opt2_id, c); end if;
  if new.m2_opt1_id is not null then new.m2_opt1_id := public._field_option_for_course(new.m2_opt1_id, c); end if;
  if new.m2_opt2_id is not null then new.m2_opt2_id := public._field_option_for_course(new.m2_opt2_id, c); end if;
  return new;
end $$;
drop trigger if exists trg_teacher_week_evals_0_map on public.teacher_week_evals;
create trigger trg_teacher_week_evals_0_map before insert or update on public.teacher_week_evals for each row execute function public.teacher_week_evals_map_options();

-- أثناء نقل دورة قائمة لإعداداتها الخاصة فقط: لا يُعاد ختم وقت التقييم ولا تُمَس رموز المشرفات
drop trigger if exists trg_teacher_week_evals_a_fill on public.teacher_week_evals;
create trigger trg_teacher_week_evals_a_fill before insert or update on public.teacher_week_evals for each row
  when (current_setting('daf.setup_init', true) is distinct from '1') execute function public.teacher_week_evals_fill();
drop trigger if exists trg_teacher_week_evals_card_guard on public.teacher_week_evals;
create trigger trg_teacher_week_evals_card_guard before insert or update on public.teacher_week_evals for each row
  when (current_setting('daf.setup_init', true) is distinct from '1') execute function public.teacher_week_evals_card_guard();
drop trigger if exists trg_sup_sync_from_teacher_week on public.teacher_week_evals;
create trigger trg_sup_sync_from_teacher_week after insert or update or delete on public.teacher_week_evals for each row
  when (current_setting('daf.setup_init', true) is distinct from '1') execute function public.sup_sync_from_teacher_week();

-- 4) بدء إعدادات دورة
-- هل في الدورة متابعة أو تقييم مسجّل؟ (إن وُجد فالبداية تكون نسخة من الإعدادات العامة حتى لا يضيع شيء)
create or replace function public.course_has_marks(p_course uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.is_staff() or public.is_admin()) and (
    exists (select 1 from public.teacher_week_evals e where e.course_id = p_course and coalesce(e.m1_opt1_id, e.m1_opt2_id, e.m2_opt1_id, e.m2_opt2_id) is not null)
    or exists (select 1 from public.sup_groups g where g.course_id = p_course and not g.own_symbols
      and (exists (select 1 from public.sup_marks m where m.group_id = g.id) or exists (select 1 from public.sup_activity_marks a where a.group_id = g.id))))
$$;
revoke all on function public.course_has_marks(uuid) from public, anon;
grant execute on function public.course_has_marks(uuid) to authenticated;

-- p_mode: empty (نفس التقسيم وتضيفين رموزك) | general (نسخة من العامة) | course (نسخة من إعدادات p_from)
create or replace function public.create_course_setup(p_course uuid, p_mode text default 'empty', p_from uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare src uuid; s public.course_setups; st jsonb; g public.sup_groups; has boolean;
begin
  if not public.is_admin() then raise exception 'هذه العملية للإدارة فقط' using errcode = '42501'; end if;
  if p_mode is null or p_mode not in ('empty', 'general', 'course') then raise exception 'طريقة بدء غير معروفة'; end if;
  if not exists (select 1 from public.courses where id = p_course) then raise exception 'الدورة غير موجودة'; end if;
  if exists (select 1 from public.course_setups where course_id = p_course) then raise exception 'هذه الدورة لها إعدادات خاصة من قبل'; end if;
  has := public.course_has_marks(p_course);
  if has and p_mode <> 'general' then
    raise exception 'في هذه الدورة متابعة أو تقييمات مسجّلة، فابدئي بنسخة من الإعدادات العامة حتى لا يضيع شيء، ثم عدّلي عليها';
  end if;
  if p_mode = 'course' then
    select * into s from public.course_setups where course_id = p_from;
    if s.course_id is null then raise exception 'الدورة المنسوخ منها ليس لها إعدادات خاصة'; end if;
    src := p_from; s.course_id := p_course; s.created_at := now();
    insert into public.course_setups select s.*;
  else
    select coalesce(jsonb_object_agg(key, value), '{}') into st from public.app_settings
      where key in ('sup_excellence', 'sup_report_settings', 'teacher_field1_name', 'teacher_field2_name', 'copy_level_ids');
    if has then -- التحدي كما هو في مجموعات الدورة الآن
      select * into g from public.sup_groups x where x.course_id = p_course and not x.own_symbols and x.kind = 'normal'
        order by (select count(*) from public.sup_marks m where m.group_id = x.id) desc, x.created_at limit 1;
    end if;
    insert into public.course_setups(course_id, excellence_emoji, excellence_label, challenge_enabled, challenge_day, challenge_weeks, report_settings, field1_name, field2_name, copy_level_ids)
    values (p_course, coalesce(nullif(st#>>'{sup_excellence,emoji}', ''), '⭐'), coalesce(nullif(st#>>'{sup_excellence,label}', ''), 'طالبة متميزة'),
      coalesce(g.challenge_enabled, false), coalesce(g.challenge_day, 2), g.challenge_weeks,
      coalesce(st->'sup_report_settings', '{}'::jsonb) || case when p_mode = 'empty' then '{"extra": []}'::jsonb else '{}'::jsonb end,
      coalesce(nullif(st->>'teacher_field1_name', ''), 'القائمة 1'), coalesce(nullif(st->>'teacher_field2_name', ''), 'القائمة 2'), st->'copy_level_ids');
  end if;

  if p_mode <> 'empty' then
    insert into public.teacher_field_options(field_no, label, color, sort_order, is_active, course_id)
      select field_no, label, color, sort_order, is_active, p_course from public.teacher_field_options where course_id is not distinct from src;
  end if;
  insert into public.sup_master_symbols(kind, emoji, label, meaning, is_basic, linked_option_id, sort_order, created_at, course_id)
    select kind, emoji, label, meaning, is_basic,
           (select n.id from public.teacher_field_options o join public.teacher_field_options n on n.course_id = p_course and n.field_no = o.field_no and n.label = o.label where o.id = m.linked_option_id),
           sort_order, created_at, p_course
    from public.sup_master_symbols m where course_id is not distinct from src and (p_mode <> 'empty' or kind = 'challenge');
  if not exists (select 1 from public.sup_master_symbols where course_id = p_course and kind = 'challenge') then
    insert into public.sup_master_symbols(kind, emoji, label, sort_order, course_id) values ('challenge', '🏆', 'أنجزت التحدي', 1, p_course);
  end if;

  -- مجموعات الدورة وتقييماتها الموجودة تنتقل لإعداداتها الخاصة، وما سُجّل يبقى كما هو
  if has then perform set_config('daf.setup_init', '1', true); end if;
  update public.teacher_week_evals set week_no = week_no where course_id = p_course; -- المشغّل يحوّل الخيارات لنسخة الدورة
  update public.sup_symbols y set linked_option_id = public._field_option_for_course(y.linked_option_id, p_course)
    from public.sup_groups x where x.id = y.group_id and x.course_id = p_course and x.own_symbols and y.linked_option_id is not null;
  update public.sup_groups set symbols_course_id = p_course where course_id = p_course and not own_symbols;
  perform set_config('daf.setup_init', '', true);
end $$;
revoke all on function public.create_course_setup(uuid, text, uuid) from public, anon;
grant execute on function public.create_course_setup(uuid, text, uuid) to authenticated;

-- التراجع عن إعدادات دورة لم يُسجَّل فيها شيء بعد (ترجع للإعدادات العامة)
create or replace function public.delete_course_setup(p_course uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'هذه العملية للإدارة فقط' using errcode = '42501'; end if;
  if public.course_has_marks(p_course) then raise exception 'سُجّلت متابعة أو تقييمات بهذه الإعدادات، فلا يمكن حذفها. عدّلي عليها بدلًا من ذلك.'; end if;
  delete from public.course_setups where course_id = p_course;
end $$;
revoke all on function public.delete_course_setup(uuid) from public, anon;
grant execute on function public.delete_course_setup(uuid) to authenticated;

-- 5) حصر الغياب: رموز الدورة أولًا ثم العامة
create or replace function public.sup_absence_data(p_group uuid)
returns table (student_id uuid, full_name text, student_no bigint, participation_status text, cells jsonb)
language sql stable security definer set search_path = public as $$
  with g as (
    select x.id, x.course_id from public.sup_groups x
    where x.id = p_group and x.kind = 'absence' and public.sup_can_read(p_group)
  ), tv as ( -- تقييم المعلمة: لقاءان كل أسبوع
    select e.student_id, e.week_no, v.day_no, v.o1, v.o2, e.updated_at
    from g join public.teacher_week_evals e on e.course_id = g.course_id
    cross join lateral (values (1, e.m1_opt1_id, e.m1_opt2_id), (2, e.m2_opt1_id, e.m2_opt2_id)) v(day_no, o1, o2)
    where v.o1 is not null or v.o2 is not null
  ), tc as (
    -- الخيار المربوط برمز يأخذ معنى الرمز، وغير المربوط يُعرف من نصه (غياب / بعذر / بدون عذر)
    select tv.student_id, tv.week_no, tv.day_no, tv.updated_at,
           coalesce(ls.meaning, case when ab.label is not null then 'absence' else 'normal' end) as meaning,
           coalesce(ls.emoji, case when ab.label is null then '' else coalesce(ms.emoji, case when ab.excused then '⚪' else '⚫' end) end) as emoji,
           coalesce(ls.label, ab.label, '') as label
    from tv
    left join lateral (
      select y.meaning, y.emoji, y.label from public.sup_master_symbols y
      where y.kind = 'tilawa' and y.linked_option_id = tv.o1 and (y.course_id is null or y.course_id = (select g.course_id from g)) order by (y.course_id is null), y.sort_order limit 1) ls on true
    left join lateral (
      select o.label, (o.label ~ 'بعذر' and o.label !~ 'بدون') as excused from public.teacher_field_options o
      where o.id in (tv.o1, tv.o2) and o.label ~ '(غياب|غائب|غايب|غابت|بعذر|بدون عذر|لم تحضر)'
      order by (o.id = tv.o1) desc limit 1) ab on true
    left join lateral (
      select y.emoji from public.sup_master_symbols y
      where y.kind = 'tilawa' and y.meaning = 'absence' and (y.label ~ 'بعذر' and y.label !~ 'بدون') = ab.excused
        and (y.course_id is null or y.course_id = (select g.course_id from g)) order by (y.course_id is null), y.sort_order limit 1) ms on ab.label is not null
  ), allc as (
    -- ما سجّلته المشرفة بيدها (أو من تقرير قديم) أولًا، ثم تقييم المعلمة، ثم الرمز المنقول منها
    select s.student_id, m.week_no, m.day_no, m.kind, y.meaning, y.emoji, y.label, m.updated_at,
           case when m.source = 'teacher' then 3 else 1 end as rnk
    from g join public.sup_groups g2 on g2.course_id = g.course_id and g2.kind = 'normal'
    join public.sup_students s on s.group_id = g2.id and s.student_id is not null
    join public.sup_marks m on m.sup_student_id = s.id and m.kind in ('lqa', 'btq')
    join public.sup_symbols y on y.id = m.symbol_id
    union all
    select tc.student_id, tc.week_no, tc.day_no, 'lqa', tc.meaning, tc.emoji, tc.label, tc.updated_at, 2 from tc
  ), best as (
    select distinct on (a.student_id, a.week_no, a.day_no, a.kind) a.*
    from allc a order by a.student_id, a.week_no, a.day_no, a.kind, a.rnk, a.updated_at desc
  )
  select s.id, s.full_name, s.student_no, en.participation_status,
         coalesce((select jsonb_agg(jsonb_build_object('w', b.week_no, 'd', b.day_no, 'k', b.kind, 'm', b.meaning, 'e', b.emoji, 'l', b.label)
                                    order by b.week_no, b.day_no, b.kind) from best b where b.student_id = s.id), '[]'::jsonb)
  from g join public.enrollments en on en.course_id = g.course_id join public.students s on s.id = en.student_id
  order by s.full_name
$$;
revoke all on function public.sup_absence_data(uuid) from public, anon;
grant execute on function public.sup_absence_data(uuid) to authenticated;

-- 6) صفحة الطالبة: أسماء القوائم حسب الدورة
create or replace function public.student_course(p_token uuid, p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public._student_of(p_token);
begin
  if sid is null then raise exception 'انتهت الجلسة — سجّلي الدخول مرة أخرى'; end if;
  if not exists (select 1 from public.enrollments where student_id = sid and course_id = p_course) then raise exception 'الدورة غير متاحة'; end if;
  return jsonb_build_object(
    'level_changes', coalesce((select jsonb_agg(jsonb_build_object('from_level_id', x.from_level_id, 'to_level_id', x.to_level_id, 'changed_on', x.changed_on) order by x.changed_on, x.created_at)
      from public.level_changes x where x.student_id = sid and x.course_id = p_course), '[]'),
    'evaluation', (select jsonb_build_object('level_id', v.level_id, 'recitation_status', v.recitation_status, 'clear_errors', v.clear_errors,
        'error_type', v.error_type, 'error_positions', v.error_positions, 'recommendation', v.recommendation, 'evaluated_on', v.evaluated_on)
      from public.evaluations v where v.student_id = sid and v.course_id = p_course),
    'reached', (select jsonb_build_object('reached', r.reached, 'updated_at', r.updated_at, 'teacher', (select full_name from public.teachers where id = r.teacher_id))
      from public.course_reached r where r.student_id = sid and r.course_id = p_course),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('id', ps.id, 'period', tp.name, 'time_text', tp.time_text, 'teacher', t.full_name))
      from public.period_students ps join public.teacher_periods tp on tp.id = ps.period_id left join public.teachers t on t.id = tp.teacher_id
      where ps.student_id = sid and ps.course_id = p_course), '[]'),
    'week_evals', coalesce((select jsonb_agg(jsonb_build_object('period_student_id', w.period_student_id, 'week_no', w.week_no,
        'm1_opt1_id', w.m1_opt1_id, 'm1_opt2_id', w.m1_opt2_id, 'm2_opt1_id', w.m2_opt1_id, 'm2_opt2_id', w.m2_opt2_id) order by w.week_no)
      from public.teacher_week_evals w where w.student_id = sid and w.course_id = p_course), '[]'),
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'color', o.color, 'field_no', o.field_no)) from public.teacher_field_options o), '[]'),
    'field_names', jsonb_build_object('f1', coalesce((select to_jsonb(cs.field1_name) from public.course_setups cs where cs.course_id = p_course), (select value from public.app_settings where key = 'teacher_field1_name')),
                                      'f2', coalesce((select to_jsonb(cs.field2_name) from public.course_setups cs where cs.course_id = p_course), (select value from public.app_settings where key = 'teacher_field2_name'))),
    'requirements', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'week_no', q.week_no, 'title', q.title, 'due_date', q.due_date) order by q.week_no, q.sort_order)
      from public.course_requirements q where q.course_id = p_course), '[]'),
    'attendance', coalesce((select jsonb_agg(jsonb_build_object('requirement_id', a.requirement_id, 'status', a.status, 'excuse', a.excuse, 'note', case when a.note = 'إنجاز ناقص' then a.note end))
      from public.attendance a where a.student_id = sid and a.course_id = p_course), '[]'));
end $$;

notify pgrst, 'reload schema';
