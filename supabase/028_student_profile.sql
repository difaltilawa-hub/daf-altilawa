-- =====================================================================
-- تحديث 028: صفحة الطالبة الشخصية (للطالبة بعد الدخول) + صورة لكل دورة
-- يحتاج قبله: 026 (دخول الطالبات)
-- الطالبة ما عندها حساب في Supabase؛ كل قراءتها عبر دوال security definer
-- تتحقق من رمز الجلسة، وتُرجع بياناتها هي فقط وبدون الملاحظات الداخلية.
-- =====================================================================

do $$ begin
  if to_regclass('public.student_sessions') is null then
    raise exception 'نفّذي ملف التحديث 026_messages_v2.sql أولًا';
  end if;
end $$;

-- ---------------------------------------------------------------- صورة الدورة
create table if not exists public.course_images (
  course_id  uuid primary key references public.courses(id) on delete cascade,
  image      text not null check (image like 'data:image/%' and length(image) <= 3000000),
  updated_at timestamptz not null default now()
);
alter table public.course_images enable row level security;
drop policy if exists course_images_select on public.course_images;
create policy course_images_select on public.course_images for select to authenticated using (true);
drop policy if exists course_images_write on public.course_images;
create policy course_images_write on public.course_images for all to authenticated using (public.can_edit()) with check (public.can_edit());
grant select, insert, update, delete on public.course_images to authenticated;

-- ---------------------------------------------------------------- ملف الطالبة
create or replace function public.student_profile(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public._student_of(p_token);
begin
  if sid is null then raise exception 'انتهت الجلسة — سجّلي الدخول مرة أخرى'; end if;
  return jsonb_build_object(
    'student', (select jsonb_build_object('id', s.id, 'student_no', s.student_no, 'full_name', s.full_name, 'phone', s.phone,
                  'registered_on', s.registered_on, 'general_status', s.general_status) from public.students s where s.id = sid),
    'levels', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name)) from public.levels l), '[]'),
    'enrollments', coalesce((select jsonb_agg(jsonb_build_object(
        'course_id', e.course_id, 'course_name', e.course_name, 'course_no', e.course_no, 'start_date', e.start_date, 'end_date', e.end_date,
        'course_status', e.course_status, 'participation_status', e.participation_status, 'enrolled_on', e.enrolled_on, 'withdrawn_on', e.withdrawn_on,
        'current_level_id', e.current_level_id, 'current_level_name', e.current_level_name, 'start_level_id', e.start_level_id, 'end_level_id', e.end_level_id,
        'image', (select i.image from public.course_images i where i.course_id = e.course_id)))
      from public.v_enrollments e where e.student_id = sid), '[]'),
    'juz_progress', coalesce((select jsonb_agg(jsonb_build_object('course_id', j.course_id, 'juz_no', j.juz_no, 'completed', j.completed, 'completed_on', j.completed_on))
      from public.juz_progress j where j.student_id = sid), '[]'),
    'juz_tests', coalesce((select jsonb_agg(jsonb_build_object('course_id', t.course_id, 'juz_no', t.juz_no, 'result', t.result, 'tested_on', t.tested_on, 'score', t.score))
      from public.juz_tests t where t.student_id = sid), '[]'),
    'certificates', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'course_id', c.course_id, 'juz_no', c.juz_no, 'issued', c.issued, 'issued_on', c.issued_on))
      from public.certificates c where c.student_id = sid), '[]'),
    'cert_files', coalesce((select jsonb_agg(jsonb_build_object('certificate_id', f.certificate_id, 'file_name', f.file_name))
      from public.certificate_files f where f.student_id = sid), '[]'),
    'attendance', coalesce((select jsonb_agg(to_jsonb(a)) from public.v_attendance_summary a where a.student_id = sid), '[]'));
end $$;

-- تفاصيل دورة واحدة للطالبة (عند الضغط على الدورة)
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
    'field_names', jsonb_build_object('f1', (select value from public.app_settings where key = 'teacher_field1_name'),
                                      'f2', (select value from public.app_settings where key = 'teacher_field2_name')),
    'requirements', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'week_no', q.week_no, 'title', q.title, 'due_date', q.due_date) order by q.week_no, q.sort_order)
      from public.course_requirements q where q.course_id = p_course), '[]'),
    'attendance', coalesce((select jsonb_agg(jsonb_build_object('requirement_id', a.requirement_id, 'status', a.status, 'excuse', a.excuse, 'note', case when a.note = 'إنجاز ناقص' then a.note end))
      from public.attendance a where a.student_id = sid and a.course_id = p_course), '[]'));
end $$;

-- ملف شهادة الطالبة
create or replace function public.student_cert_file(p_token uuid, p_cert uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public._student_of(p_token);
begin
  if sid is null then raise exception 'انتهت الجلسة — سجّلي الدخول مرة أخرى'; end if;
  return (select jsonb_build_object('data', f.data, 'file_name', f.file_name, 'file_type', f.file_type)
          from public.certificate_files f where f.certificate_id = p_cert and f.student_id = sid);
end $$;

grant execute on function public.student_profile(uuid), public.student_course(uuid, uuid), public.student_cert_file(uuid, uuid) to anon, authenticated;
