-- =====================================================================
--  تحديث 008: إعدادات التقرير الأسبوعي العامة + أسابيع التحدي
--  • إعدادات التقرير الأسبوعي صارت واحدة لكل المجموعات، وتُعدَّل من صفحة
--    «إعدادات التقرير الأسبوعي» (للمديرة والمشرفة العامة)، وتُحفظ في app_settings
--    بالمفتاح sup_report_settings.
--  • تحديد أسابيع التحدي لكل مجموعة (challenge_weeks، فارغ = كل الأسابيع).
--  • زر «أنجزت التحدي» يظهر مع إنجاز البطاقة، ومن لا تنجزه يسقط عنها التميز
--    حتى لو أنجزت المطلوب (أعلى رمز في كل اللقاءات + التحدي).
--  يُنفَّذ بعد 007 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ ولا يحذف بيانات.
-- =====================================================================

do $$
begin
  if to_regclass('public.sup_groups') is null then
    raise exception 'نفّذي ملف 004_supervisors.sql أولًا';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sup_groups' and column_name = 'report_settings') then
    raise exception 'نفّذي ملف 007_supervisors_course_students.sql أولًا';
  end if;
end $$;

-- 1) أسابيع التحدي
alter table public.sup_groups add column if not exists challenge_weeks int[];
comment on column public.sup_groups.challenge_weeks is 'الأسابيع التي يُفعَّل فيها التحدي (فارغ = كل الأسابيع)';

-- 2) التحدي يظهر مع إنجاز البطاقة، والتميز = أعلى رمز في كل اللقاءات + إنجاز التحدي
update public.sup_groups set challenge_kind = 'btq' where challenge_kind <> 'btq';
update public.sup_groups set excellence_rule = 'both' where excellence_rule <> 'both';
alter table public.sup_groups alter column challenge_kind set default 'btq';
alter table public.sup_groups alter column excellence_rule set default 'both';

-- 3) إعدادات التقرير العامة: تبدأ من آخر إعدادات عُدّلت في أي مجموعة (بدون المقدمة والخاتمة وعنوان الفعالية)
insert into public.app_settings(key, value, description)
select 'sup_report_settings',
       coalesce((select (g.report_settings - 'intro' - 'footer' - 'act_title') from public.sup_groups g
                 where g.report_settings is not null and g.report_settings <> '{}'::jsonb
                 order by g.updated_at desc nulls last limit 1), '{}'::jsonb),
       'إعدادات التقرير الأسبوعي لكل مجموعات المشرفات'
on conflict (key) do nothing;

-- 4) النسخ من مجموعة سابقة يشمل أسابيع التحدي
create or replace function public.sup_copy_setup(p_from uuid, p_to uuid, p_teachers boolean default true)
returns void language plpgsql set search_path = public as $$
begin
  if not (public.sup_can_write(p_to) and public.sup_can_read(p_from)) then
    raise exception 'ليست لديك صلاحية على هذه المجموعة' using errcode = '42501';
  end if;
  if exists (select 1 from public.sup_marks where group_id = p_to) then
    raise exception 'لا يمكن النسخ إلى مجموعة بدأت متابعتها' using errcode = '42501';
  end if;
  delete from public.sup_symbols where group_id = p_to;
  insert into public.sup_symbols(group_id, kind, emoji, label, meaning, exclude_from_report, is_basic, linked_option_id, sort_order)
    select p_to, kind, emoji, label, meaning, exclude_from_report, is_basic, linked_option_id, sort_order from public.sup_symbols where group_id = p_from;
  update public.sup_groups d set total_weeks = s.total_weeks, sessions_per_week = s.sessions_per_week,
         excellence_emoji = s.excellence_emoji, excellence_label = s.excellence_label, daily_template = s.daily_template,
         challenge_enabled = s.challenge_enabled, challenge_day = s.challenge_day, challenge_kind = s.challenge_kind,
         excellence_rule = s.excellence_rule, challenge_weeks = s.challenge_weeks, report_settings = s.report_settings
    from public.sup_groups s where s.id = p_from and d.id = p_to;
end $$;
grant execute on function public.sup_copy_setup(uuid, uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
