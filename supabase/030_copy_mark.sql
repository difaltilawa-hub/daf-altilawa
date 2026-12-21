-- =====================================================================
-- تحديث 030: علامة «النسخ» في صفحة المعلمة
-- لطالبات المستوى الثاني فقط: في اللقاء الأول واللقاء الثاني من كل أسبوع
-- تضغط عليها المعلمة إذا كان على الطالبة نسخ
-- يحتاج قبله: 013 (أسابيع المعلمات)
-- =====================================================================

do $$ begin
  if to_regclass('public.teacher_week_evals') is null then
    raise exception 'نفّذي ملف التحديث 013_teacher_weeks.sql أولًا';
  end if;
end $$;

alter table public.teacher_week_evals add column if not exists m1_copy boolean not null default false;
alter table public.teacher_week_evals add column if not exists m2_copy boolean not null default false;
comment on column public.teacher_week_evals.m1_copy is 'على الطالبة نسخ في اللقاء الأول';
comment on column public.teacher_week_evals.m2_copy is 'على الطالبة نسخ في اللقاء الثاني';

-- المستويات التي تظهر لها العلامة (الافتراضي: المستوى الذي في اسمه «الثاني»)
-- تُعدَّل من: الإعدادات ← قوائم المعلمات ← علامة النسخ
insert into public.app_settings(key, value, description)
select 'copy_level_ids', coalesce(jsonb_agg(id), '[]'::jsonb), 'المستويات التي تظهر لطالباتها علامة النسخ في صفحة المعلمة'
from public.levels where name like '%ثاني%'
on conflict (key) do nothing;

notify pgrst, 'reload schema';
