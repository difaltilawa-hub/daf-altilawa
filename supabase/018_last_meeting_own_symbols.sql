-- =====================================================================
--  تحديث 018: آخر لقاء في الدورة بدون بطاقة + الرموز الخاصة تبدأ فاضية
--  • قاعدة الواجهة: في آخر أسبوع من المجموعة، اللقاء الأخير تلاوة فقط (بدون بطاقة).
--    هنا: يُمنع تسجيل بطاقة جديدة في ذلك اللقاء (وأي بطاقة قديمة فيه لا تدخل في الحسابات ولا تُحذف).
--  • sup_make_own_symbols(p_group, p_empty): خيار أن تبدأ رموز المجموعة فاضية.
--  يُنفَّذ بعد 017 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sup_groups' and column_name = 'own_symbols') then
    raise exception 'نفّذي ملف 017_import_reports.sql أولًا';
  end if;
end $$;

drop function if exists public.sup_make_own_symbols(uuid);
create or replace function public.sup_make_own_symbols(p_group uuid, p_empty boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'هذه العملية للإدارة فقط'; end if;
  update public.sup_groups set own_symbols = true where id = p_group;
  update public.sup_symbols set master_id = null where group_id = p_group;
  if p_empty then
    -- تُحذف الرموز غير المستخدمة (عدا رمز التحدي)، وتبقى المستخدمة حتى لا تضيع المتابعة
    delete from public.sup_symbols y where y.group_id = p_group and y.kind <> 'challenge'
      and not exists (select 1 from public.sup_marks m where m.symbol_id = y.id)
      and not exists (select 1 from public.sup_activity_marks a where a.activity_id = y.id);
  end if;
end $$;
revoke all on function public.sup_make_own_symbols(uuid, boolean) from public, anon;
grant execute on function public.sup_make_own_symbols(uuid, boolean) to authenticated;

-- آخر لقاء في آخر أسبوع: لا بطاقة
create or replace function public.sup_marks_last_no_card()
returns trigger language plpgsql as $$
declare g record;
begin
  if new.kind = 'btq' then
    select total_weeks, sessions_per_week into g from public.sup_groups where id = new.group_id;
    if new.week_no = g.total_weeks and new.day_no = g.sessions_per_week then
      raise exception 'آخر لقاء في الدورة بدون بطاقة (تلاوة فقط)';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_sup_marks_last_no_card on public.sup_marks;
create trigger trg_sup_marks_last_no_card before insert or update on public.sup_marks
  for each row execute function public.sup_marks_last_no_card();

notify pgrst, 'reload schema';
