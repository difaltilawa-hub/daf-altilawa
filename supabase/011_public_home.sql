-- =====================================================================
--  تحديث 011: الصفحة الرئيسية ظاهرة للجميع (حتى قبل تسجيل الدخول)
--  • الزائر يرى الصفحة الرئيسية (الإعلانات والأرقام الإجمالية فقط — بلا أسماء ولا بيانات طالبات).
--  • ما يظهر للزوار تحدده المديرة والمشرفة العامة من «إعدادات الإدارة».
--  • زر «تسجيل الدخول» في أعلى الصفحة للمشرفات والإدارة.
--  يُنفَّذ بعد 010 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if to_regclass('public.home_announcements') is null then
    raise exception 'نفّذي ملف 010_branding_home.sql أولًا';
  end if;
end $$;

alter table public.home_announcements add column if not exists show_public boolean not null default true;
comment on column public.home_announcements.show_public is 'يظهر للزوار في الصفحة الرئيسية العامة';

-- الصفحة الرئيسية العامة: أرقام إجمالية فقط، والأقسام حسب إعداد الإدارة (home_layout.public)
create or replace function public.public_home()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare L jsonb; P jsonb; cid uuid; res jsonb;
begin
  L := coalesce((select value from public.app_settings where key = 'home_layout'), '{}'::jsonb);
  P := coalesce(L->'public', '{}'::jsonb);
  -- القسم يظهر للزوار إذا لم يُخفَ صراحة
  res := jsonb_build_object(
    'branding', coalesce((select value from public.app_settings where key = 'site_branding'), '{}'::jsonb),
    'sections', jsonb_build_object(
      'announcements', coalesce((P->>'announcements')::boolean, true),
      'stats',         coalesce((P->>'stats')::boolean, true),
      'attendance',    coalesce((P->>'attendance')::boolean, true),
      'course',        coalesce((P->>'course')::boolean, true),
      'per_course',    coalesce((P->>'per_course')::boolean, true)));

  if (res->'sections'->>'announcements')::boolean then
    res := res || jsonb_build_object('announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'image', a.image, 'link', a.link)
              order by a.sort_order, a.created_at desc) from public.home_announcements a where a.is_active and a.show_public), '[]'::jsonb));
  end if;

  cid := coalesce((select id from public.courses where status = 'running' order by course_no desc limit 1),
                  (select id from public.courses order by course_no desc limit 1));

  if (res->'sections'->>'stats')::boolean then
    res := res || jsonb_build_object('stats', jsonb_build_object(
      'total_students', (select count(*) from public.students),
      'juz_completed_total', (select count(*) from (select distinct student_id, juz_no from public.juz_progress where completed) x),
      'students_passed_tests', (select count(distinct student_id) from public.juz_tests where result = 'passed'),
      'certificates_issued', (select count(*) from (select distinct student_id, juz_no from public.certificates where issued) x),
      'levels', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'count',
                 (select count(*) from public.enrollments e where e.course_id = cid and e.current_level_id = l.id and e.participation_status <> 'withdrawn')) order by l.sort_order)
               from public.levels l where l.is_active), '[]'::jsonb)));
  end if;

  if (res->'sections'->>'stats')::boolean or (res->'sections'->>'course')::boolean then
    res := res || jsonb_build_object('course', (select jsonb_build_object('name', s.name, 'course_no', s.course_no, 'status', s.status,
              'start_date', s.start_date, 'end_date', s.end_date, 'weeks_count', s.weeks_count,
              'total_enrolled', s.total_enrolled, 'new_count', s.new_count, 'continuing_count', s.continuing_count,
              'paused_count', s.paused_count, 'returned_count', s.returned_count, 'withdrawn_count', s.withdrawn_count)
            from public.v_course_stats s where s.id = cid));
  end if;

  if (res->'sections'->>'attendance')::boolean then
    res := res || jsonb_build_object('attendance', (select jsonb_build_object(
              'present', coalesce(sum(present),0), 'excused', coalesce(sum(absent_excused),0),
              'unexcused', coalesce(sum(absent_unexcused),0), 'cards_done', coalesce(sum(cards_done),0), 'cards_eligible', coalesce(sum(cards_eligible),0))
            from public.v_attendance_summary where course_id = cid));
  end if;

  if (res->'sections'->>'per_course')::boolean then
    res := res || jsonb_build_object('per_course', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'course_no', s.course_no, 'status', s.status,
              'total_enrolled', s.total_enrolled, 'new_count', s.new_count, 'continuing_count', s.continuing_count,
              'paused_count', s.paused_count, 'returned_count', s.returned_count, 'withdrawn_count', s.withdrawn_count) order by s.course_no desc)
            from public.v_course_stats s), '[]'::jsonb));
  end if;
  return res;
end $$;
revoke all on function public.public_home() from public;
grant execute on function public.public_home() to anon, authenticated;

notify pgrst, 'reload schema';
