-- =====================================================================
--  تحديث 032: مجموعة «حصر متكررات الغياب»
--  يُنفَّذ من SQL Editor بعد 031، وإعادة تنفيذه لا تضر. لا يحذف أي بيانات.
--  • sup_groups.kind: normal (مجموعة متابعة عادية) | absence (حصر الغياب)
--  • sup_groups.absence_list: { "ids": [الطالبات المختارات], "title": "عنوان القائمة" } — بدون ids = كل من عندها غياب
--  • sup_absence_data(p_group): غيابات طالبات الدورة، تُقرأ تلقائيًا من مجموعات المشرفات وتقييم المعلمات
-- =====================================================================
do $$ begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'teacher_week_evals') then
    raise exception 'نفّذي التحديثات السابقة (013 إلى 031) أولًا';
  end if;
end $$;

alter table public.sup_groups add column if not exists kind text not null default 'normal';
alter table public.sup_groups add column if not exists absence_list jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sup_groups_kind_check') then
    alter table public.sup_groups add constraint sup_groups_kind_check check (kind in ('normal', 'absence'));
  end if;
end $$;

-- الخانات: [{ w: الأسبوع, d: اللقاء, k: lqa|btq, m: normal|absence|incomplete, e: الرمز, l: اسمه }]
-- المشرفة المسؤولة عن مجموعة الحصر ترى غيابات طالبات الدورة كلها من هنا فقط، حتى لو كن في مجموعات غيرها.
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
      where y.kind = 'tilawa' and y.linked_option_id = tv.o1 order by y.sort_order limit 1) ls on true
    left join lateral (
      select o.label, (o.label ~ 'بعذر' and o.label !~ 'بدون') as excused from public.teacher_field_options o
      where o.id in (tv.o1, tv.o2) and o.label ~ '(غياب|غائب|غايب|غابت|بعذر|بدون عذر|لم تحضر)'
      order by (o.id = tv.o1) desc limit 1) ab on true
    left join lateral (
      select y.emoji from public.sup_master_symbols y
      where y.kind = 'tilawa' and y.meaning = 'absence' and (y.label ~ 'بعذر' and y.label !~ 'بدون') = ab.excused
      order by y.sort_order limit 1) ms on ab.label is not null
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

-- مجموعة الحصر ليس فيها طالبات تُراسَل، فلا تظهر في جهات إرسال الرسائل
create or replace function public.msg_my_target_options()
returns table (kind text, id uuid, name text) language sql stable security definer set search_path = public as $$
  select 'supervisor', p.id, coalesce(nullif(btrim(p.full_name), ''), p.email) from public.profiles p
    where public.is_admin() and p.role = 'supervisor' and p.is_active
  union all
  select 'teacher', t.id, t.full_name from public.teachers t where public.is_admin() and t.is_active
  union all
  select 'students_course', c.id, c.name from public.courses c where public.is_admin()
  union all
  select 'students_period', p.id, c.name || ' — ' || t.full_name || ' / ' || p.name
    from public.teacher_periods p join public.teachers t on t.id = p.teacher_id join public.courses c on c.id = p.course_id
    where public.is_admin() or (public.is_teacher() and p.teacher_id = public.my_teacher_id())
  union all
  select 'students_group', g.id, g.name || coalesce(' — ' || c.name, '')
    from public.sup_groups g left join public.courses c on c.id = g.course_id
    where g.is_active and g.kind = 'normal' and (public.is_admin() or (public.is_supervisor() and public.sup_is_member(g.id)))
  order by 1, 3
$$;

notify pgrst, 'reload schema';
