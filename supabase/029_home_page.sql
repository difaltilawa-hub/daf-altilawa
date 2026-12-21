-- =====================================================================
-- تحديث 029: الصفحة الرئيسية الجديدة
-- الإعلانات ← «دفء التلاوة بالأرقام» ← بطاقات الدورات (بأرقام كل دورة)
-- الإدارة والمعلمات والمشرفات يرون كل الأرقام؛ الزوار والطالبات يرون ما تختاره المديرة فقط
-- يحتاج قبله: 028 (صور الدورات)
-- =====================================================================

do $$ begin
  if to_regclass('public.course_images') is null then
    raise exception 'نفّذي ملف التحديث 028_student_profile.sql أولًا';
  end if;
end $$;

-- الأرقام الظاهرة للعامة (المفتاح غير الموجود = ظاهر)
insert into public.app_settings(key, value, description)
values ('home_public_numbers', '{}'::jsonb, 'الأرقام الظاهرة للعامة والطالبات في الصفحة الرئيسية')
on conflict (key) do nothing;

-- هل المستخدمة الحالية من طاقم العمل (إدارة، مُدخلة بيانات، مشرفة، معلمة)؟
create or replace function public._home_full()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active
                 and p.role in ('admin', 'general_supervisor', 'editor', 'viewer', 'supervisor', 'teacher'))
$$;

create or replace function public.home_data()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare is_full boolean := public._home_full(); vis jsonb; res jsonb; tot jsonb; crs jsonb;
begin
  vis := coalesce((select value from public.app_settings where key = 'home_public_numbers'), '{}'::jsonb);

  -- «دفء التلاوة بالأرقام» — المستوى = آخر مستوى للطالبة في آخر دورة شاركت فيها
  tot := jsonb_build_object(
    't_students', (select count(*) from public.students),
    't_courses',  (select count(*) from public.courses),
    't_meetings', (select count(*) from public.attendance a join public.course_requirements r on r.id = a.requirement_id
                    where r.kind = 'meeting' and a.status = 'present'),
    't_juz',      (select count(*) from (select distinct student_id, juz_no from public.juz_progress where completed) x),
    't_certs',    (select count(*) from (select distinct student_id, juz_no from public.certificates where issued) x),
    't_levels',   coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'count', coalesce(n.cnt, 0)) order by l.sort_order)
                    from public.levels l
                    left join (select last.lvl, count(*) cnt from (
                        select distinct on (e.student_id) e.current_level_id lvl
                        from public.enrollments e join public.courses c on c.id = e.course_id
                        order by e.student_id, coalesce(c.start_date, e.enrolled_on) desc nulls last, c.course_no desc) last
                      group by last.lvl) n on n.lvl = l.id
                    where l.is_active), '[]'::jsonb));

  crs := coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'course_no', s.course_no, 'status', s.status, 'start_date', s.start_date, 'end_date', s.end_date,
      'image', (select i.image from public.course_images i where i.course_id = s.id),
      'c_total', s.total_enrolled, 'c_new', s.new_count, 'c_continuing', s.continuing_count, 'c_paused', s.paused_count,
      'c_returned', s.returned_count, 'c_withdrawn', s.withdrawn_count,
      'c_levels', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'count',
            (select count(*) from public.enrollments e where e.course_id = s.id and e.current_level_id = l.id and e.participation_status <> 'withdrawn')) order by l.sort_order)
          from public.levels l where l.is_active), '[]'::jsonb),
      'attendance', case when is_full then (select jsonb_build_object(
            'present', coalesce(sum(present), 0), 'excused', coalesce(sum(absent_excused), 0), 'unexcused', coalesce(sum(absent_unexcused), 0),
            'cards_done', coalesce(sum(cards_done), 0), 'cards_eligible', coalesce(sum(cards_eligible), 0), 'eligible', coalesce(sum(eligible), 0))
          from public.v_attendance_summary where course_id = s.id) end)
    order by coalesce(s.start_date, '1900-01-01'::date) desc, s.course_no desc)
    from public.v_course_stats s), '[]'::jsonb);

  -- للعامة: حذف الأرقام المخفية من البيانات نفسها (ليس فقط من الواجهة)
  if not is_full then
    tot := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(tot) t(k, v) where coalesce((vis->>k)::boolean, true));
    crs := coalesce((select jsonb_agg((select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(c) t(k, v)
                       where not (k like 'c\_%') or coalesce((vis->>k)::boolean, true)) order by ord)
                     from jsonb_array_elements(crs) with ordinality x(c, ord)), '[]'::jsonb);
  end if;

  res := jsonb_build_object(
    'full', is_full,
    'visible', case when is_full then vis else '{}'::jsonb end,
    'branding', coalesce((select value from public.app_settings where key = 'site_branding'), '{}'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'image', a.image, 'link', a.link)
        order by a.sort_order, a.created_at desc) from public.home_announcements a
        where a.is_active and (a.show_public or (is_full and (a.show_to_supervisors or not public.is_supervisor() and not public.is_teacher())))), '[]'::jsonb),
    'totals', tot,
    'courses', crs);
  return res;
end $$;

revoke all on function public.home_data() from public;
grant execute on function public.home_data() to anon, authenticated;
grant execute on function public._home_full() to anon, authenticated;
