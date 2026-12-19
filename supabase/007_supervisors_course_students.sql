-- =====================================================================
--  تحديث 007: قسم المشرفات
--  • المشرفة تختار طالباتها من طالبات الدورة.
--  • ربط رموز «لقاء التلاوة» بخيارات القائمة المنسدلة 1 لدى المعلمات (يظهر الرمز تلقائيًا).
--  • إعدادات نص التقرير الأسبوعي لكل مجموعة.
--  يُنفَّذ بعد 003 و004 و005 و006 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ ولا يحذف بيانات.
-- =====================================================================

do $$
begin
  if to_regclass('public.sup_groups') is null then
    raise exception 'نفّذي ملف 004_supervisors.sql أولًا';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'period_students' and column_name = 'm1_opt1_id') then
    raise exception 'نفّذي ملف 003_teachers_meetings.sql أولًا (قسم المعلمات بلقاءين)';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sup_symbols' and column_name = 'is_basic') then
    raise exception 'نفّذي ملف 005_supervisors_challenge.sql أولًا';
  end if;
  if to_regprocedure('public.sup_my_student(uuid)') is null then
    raise exception 'نفّذي ملف 006_roles.sql أولًا';
  end if;
end $$;

-- 1) الأعمدة الجديدة
alter table public.sup_symbols add column if not exists linked_option_id uuid references public.teacher_field_options(id) on delete set null;
comment on column public.sup_symbols.linked_option_id is 'رمز لقاء التلاوة المرتبط بخيار من القائمة المنسدلة 1 لدى المعلمة';
alter table public.sup_marks add column if not exists source text not null default 'manual';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sup_marks_source_check') then
    alter table public.sup_marks add constraint sup_marks_source_check check (source in ('manual','teacher'));
  end if;
end $$;
alter table public.sup_groups add column if not exists report_settings jsonb not null default '{}'::jsonb;
comment on column public.sup_groups.report_settings is 'نصوص التقرير الأسبوعي (المقدمة، العناوين، الإيموجي)';

-- 2) أسماء طالبات دورة المجموعة مع المجموعات الأخرى التي تضمها
drop function if exists public.sup_course_roster(uuid);
create function public.sup_course_roster(p_group uuid)
returns table (student_id uuid, full_name text, student_no bigint, participation_status text, other_groups text)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, s.student_no, e.participation_status,
         (select string_agg(g2.name, '، ') from public.sup_students x join public.sup_groups g2 on g2.id = x.group_id
           where x.student_id = s.id and x.group_id <> g.id and g2.course_id = g.course_id)
  from public.sup_groups g join public.enrollments e on e.course_id = g.course_id join public.students s on s.id = e.student_id
  where g.id = p_group and public.sup_can_read(p_group)
  order by s.full_name
$$;
grant execute on function public.sup_course_roster(uuid) to authenticated;

-- 3) الأسبوع الحالي للدورة حسب تاريخ بدايتها
create or replace function public.sup_week_now(p_course uuid, p_total int)
returns int language sql stable security definer set search_path = public as $$
  select greatest(1, least(coalesce(p_total, 1),
    coalesce((select ((current_date - c.start_date) / 7) + 1 from public.courses c where c.id = p_course and c.start_date is not null), 1)))
$$;

-- 4) عند اختيار المعلمة خيارًا من القائمة 1 يُسجَّل رمز التلاوة المرتبط به عند المشرفة تلقائيًا
--    اللقاء الأول لدى المعلمة = اليوم الأول، واللقاء الثاني = اليوم الثاني، في الأسبوع الحالي للدورة.
create or replace function public.sup_sync_from_teacher()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_opt uuid; v_day int; v_sym uuid; v_week int;
begin
  for v_day in 1..2 loop
    v_opt := case when v_day = 1 then new.m1_opt1_id else new.m2_opt1_id end;
    if tg_op = 'UPDATE' and v_opt is not distinct from (case when v_day = 1 then old.m1_opt1_id else old.m2_opt1_id end) then
      continue;
    end if;
    for r in select ss.id as ssid, g.id as gid, g.total_weeks, g.sessions_per_week
             from public.sup_students ss join public.sup_groups g on g.id = ss.group_id
             where ss.student_id = new.student_id and g.course_id = new.course_id and g.is_active
    loop
      if v_day > r.sessions_per_week then continue; end if;
      v_week := public.sup_week_now(new.course_id, r.total_weeks);
      v_sym := null;
      if v_opt is not null then
        select id into v_sym from public.sup_symbols where group_id = r.gid and kind = 'tilawa' and linked_option_id = v_opt order by sort_order limit 1;
      end if;
      if v_sym is not null then
        insert into public.sup_marks(group_id, sup_student_id, week_no, day_no, kind, symbol_id, source)
        values (r.gid, r.ssid, v_week, v_day, 'lqa', v_sym, 'teacher')
        on conflict (sup_student_id, week_no, day_no, kind) do update set symbol_id = excluded.symbol_id, source = 'teacher', updated_at = now();
      else
        delete from public.sup_marks where sup_student_id = r.ssid and week_no = v_week and day_no = v_day and kind = 'lqa' and source = 'teacher';
      end if;
    end loop;
  end loop;
  return new;
end $$;
drop trigger if exists trg_sup_sync_from_teacher on public.period_students;
create trigger trg_sup_sync_from_teacher after insert or update of m1_opt1_id, m2_opt1_id on public.period_students
  for each row execute function public.sup_sync_from_teacher();

-- 5) النسخ من مجموعة سابقة يشمل الربط وإعدادات التقرير (دون الطالبات)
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
         excellence_rule = s.excellence_rule, report_settings = s.report_settings
    from public.sup_groups s where s.id = p_from and d.id = p_to;
end $$;
grant execute on function public.sup_copy_setup(uuid, uuid, boolean) to authenticated;

-- 6) تطبيق إعدادات التقرير على كل المجموعات (للمديرة ومُدخلة البيانات)
create or replace function public.sup_apply_report_settings(p_from uuid)
returns int language plpgsql set search_path = public as $$
declare n int;
begin
  if not public.can_edit() then raise exception 'ليست لديك صلاحية' using errcode = '42501'; end if;
  update public.sup_groups d set report_settings = s.report_settings from public.sup_groups s where s.id = p_from and d.id <> p_from;
  get diagnostics n = row_count; return n;
end $$;
grant execute on function public.sup_apply_report_settings(uuid) to authenticated;
