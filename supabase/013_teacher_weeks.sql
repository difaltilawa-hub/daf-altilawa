-- =====================================================================
--  تحديث 013: متابعة المعلمة لكل أسبوع من أسابيع الدورة
--  • لكل طالبة في فترة المعلمة: لكل أسبوع لقاءان (القائمة 1، القائمة 2، ملاحظات).
--  • عدد الأسابيع = «عدد الأسابيع» في بيانات الدورة.
--  • ما كان مسجّلًا سابقًا (أسبوع واحد) يُنقل إلى الأسبوع الحالي للدورة حسب تاريخ بدايتها.
--  • رمز التلاوة المرتبط بخيار المعلمة يُسجَّل عند المشرفة في نفس الأسبوع واللقاء.
--  • الإيقاف عن التصحيح (012): تُقفل لقاءات المعلمة التي بعد البطاقة غير المنجزة فقط.
--  • صلاحية جديدة «معلمة»: حسابها مربوط بسجل معلمة، ترى صفحتها فقط وتقيّم طالباتها.
--  يُنفَّذ بعد 012 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sup_marks' and column_name = 'compensated_at') then
    raise exception 'نفّذي ملف 012_card_block.sql أولًا';
  end if;
end $$;

create table if not exists public.teacher_week_evals (
  id                uuid primary key default gen_random_uuid(),
  period_student_id uuid not null references public.period_students(id) on delete cascade,
  student_id        uuid not null,
  course_id         uuid not null,
  week_no           int  not null check (week_no between 1 and 60),
  m1_opt1_id uuid references public.teacher_field_options(id) on delete set null,
  m1_opt2_id uuid references public.teacher_field_options(id) on delete set null,
  m1_note    text,
  m2_opt1_id uuid references public.teacher_field_options(id) on delete set null,
  m2_opt2_id uuid references public.teacher_field_options(id) on delete set null,
  m2_note    text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (period_student_id, week_no)
);
create index if not exists teacher_week_evals_student on public.teacher_week_evals(student_id, course_id);
comment on table public.teacher_week_evals is 'تقييم المعلمة لكل طالبة في كل أسبوع: لقاءان × (القائمة 1، القائمة 2، ملاحظات)';

-- الطالبة والدورة تُؤخذان دائمًا من سجل الفترة (لا يمكن التلاعب بهما)
create or replace function public.teacher_week_evals_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select ps.student_id, ps.course_id into new.student_id, new.course_id from public.period_students ps where ps.id = new.period_student_id;
  if new.student_id is null then raise exception 'سجل الفترة غير موجود'; end if;
  if (new.m1_opt1_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m1_opt1_id and field_no = 1))
     or (new.m2_opt1_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m2_opt1_id and field_no = 1)) then
    raise exception 'خيار غير صالح للقائمة المنسدلة الأولى';
  end if;
  if (new.m1_opt2_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m1_opt2_id and field_no = 2))
     or (new.m2_opt2_id is not null and not exists (select 1 from public.teacher_field_options where id = new.m2_opt2_id and field_no = 2)) then
    raise exception 'خيار غير صالح للقائمة المنسدلة الثانية';
  end if;
  new.updated_at := now();
  return new;
end $$;
-- الاسم يبدأ بـ a_ ليعمل قبل مشغل الإيقاف (المشغلات تعمل بالترتيب الأبجدي)
drop trigger if exists trg_teacher_week_evals_fill on public.teacher_week_evals;
drop trigger if exists trg_teacher_week_evals_a_fill on public.teacher_week_evals;
create trigger trg_teacher_week_evals_a_fill before insert or update on public.teacher_week_evals for each row execute function public.teacher_week_evals_fill();

alter table public.teacher_week_evals enable row level security;
drop policy if exists "staff read" on public.teacher_week_evals;
drop policy if exists "editor write" on public.teacher_week_evals;
drop policy if exists "supervisor read" on public.teacher_week_evals;
create policy "staff read" on public.teacher_week_evals for select to authenticated using (public.is_staff());
create policy "editor write" on public.teacher_week_evals for all to authenticated using (public.can_edit()) with check (public.can_edit());
create policy "supervisor read" on public.teacher_week_evals for select to authenticated using (public.sup_my_student(student_id));
grant select, insert, update, delete on public.teacher_week_evals to authenticated;
revoke all on public.teacher_week_evals from anon;

-- نقل البيانات السابقة (أسبوع واحد) إلى الأسبوع الحالي للدورة — مرة واحدة فقط
insert into public.teacher_week_evals(period_student_id, student_id, course_id, week_no, m1_opt1_id, m1_opt2_id, m1_note, m2_opt1_id, m2_opt2_id, m2_note)
select ps.id, ps.student_id, ps.course_id, public.sup_week_now(ps.course_id, coalesce(c.weeks_count, 1)),
       ps.m1_opt1_id, ps.m1_opt2_id, ps.m1_note, ps.m2_opt1_id, ps.m2_opt2_id, ps.m2_note
from public.period_students ps join public.courses c on c.id = ps.course_id
where (ps.m1_opt1_id, ps.m1_opt2_id, ps.m1_note, ps.m2_opt1_id, ps.m2_opt2_id, ps.m2_note) is distinct from (null::uuid, null::uuid, null::text, null::uuid, null::uuid, null::text)
  and not exists (select 1 from public.teacher_week_evals w where w.period_student_id = ps.id)
on conflict (period_student_id, week_no) do nothing;

-- الأعمدة القديمة لم تعد تُستخدم: إيقاف مشغلاتها القديمة
drop trigger if exists trg_sup_sync_from_teacher on public.period_students;
drop trigger if exists trg_period_students_card_guard on public.period_students;

-- رمز التلاوة عند المشرفة من خيار المعلمة: نفس الأسبوع، واللقاء 1 = اليوم الأول، واللقاء 2 = اليوم الثاني
create or replace function public.sup_sync_from_teacher_week()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_opt uuid; v_old uuid; v_day int; v_sym uuid; v_week int;
begin
  if tg_op = 'DELETE' then
    for r in select ss.id as ssid from public.sup_students ss join public.sup_groups g on g.id = ss.group_id
             where ss.student_id = old.student_id and g.course_id = old.course_id loop
      delete from public.sup_marks where sup_student_id = r.ssid and week_no = old.week_no and day_no in (1, 2) and kind = 'lqa' and source = 'teacher';
    end loop;
    return old;
  end if;
  for v_day in 1..2 loop
    v_opt := case when v_day = 1 then new.m1_opt1_id else new.m2_opt1_id end;
    if tg_op = 'UPDATE' then
      v_old := case when v_day = 1 then old.m1_opt1_id else old.m2_opt1_id end;
      if v_opt is not distinct from v_old and new.week_no = old.week_no then continue; end if;
    end if;
    for r in select ss.id as ssid, g.id as gid, g.total_weeks, g.sessions_per_week
             from public.sup_students ss join public.sup_groups g on g.id = ss.group_id
             where ss.student_id = new.student_id and g.course_id = new.course_id and g.is_active
    loop
      if v_day > r.sessions_per_week or new.week_no > r.total_weeks then continue; end if;
      v_week := new.week_no;
      v_sym := null;
      if v_opt is not null then
        select id into v_sym from public.sup_symbols where group_id = r.gid and kind = 'tilawa' and linked_option_id = v_opt
          order by (master_id is null), sort_order limit 1;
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
drop trigger if exists trg_sup_sync_from_teacher_week on public.teacher_week_evals;
create trigger trg_sup_sync_from_teacher_week after insert or update or delete on public.teacher_week_evals
  for each row execute function public.sup_sync_from_teacher_week();

-- الإيقاف عن التصحيح: أي لقاء بعد البطاقة غير المنجزة (وغير المعوّضة) مقفل
create or replace function public.card_block_from(p_student uuid, p_course uuid)
returns table (week_no int, day_no int) language sql stable security definer set search_path = public as $$
  select m.week_no, m.day_no
  from public.sup_marks m
  join public.sup_symbols y on y.id = m.symbol_id
  join public.sup_students st on st.id = m.sup_student_id
  join public.sup_groups g on g.id = m.group_id
  where m.kind = 'btq' and y.meaning in ('absence', 'incomplete') and m.compensated_at is null
    and g.course_id = p_course and st.student_id = p_student
  order by m.week_no, m.day_no limit 1
$$;

create or replace function public.teacher_week_evals_card_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record; ch1 boolean; ch2 boolean;
begin
  if tg_op = 'UPDATE' then
    ch1 := (new.m1_opt1_id, new.m1_opt2_id, new.m1_note) is distinct from (old.m1_opt1_id, old.m1_opt2_id, old.m1_note);
    ch2 := (new.m2_opt1_id, new.m2_opt2_id, new.m2_note) is distinct from (old.m2_opt1_id, old.m2_opt2_id, old.m2_note);
  else
    ch1 := (new.m1_opt1_id, new.m1_opt2_id, new.m1_note) is distinct from (null::uuid, null::uuid, null::text);
    ch2 := (new.m2_opt1_id, new.m2_opt2_id, new.m2_note) is distinct from (null::uuid, null::uuid, null::text);
  end if;
  if not (ch1 or ch2) then return new; end if;
  select * into b from public.card_block_from(new.student_id, new.course_id);
  if found and ((ch1 and (new.week_no, 1) > (b.week_no, b.day_no)) or (ch2 and (new.week_no, 2) > (b.week_no, b.day_no))) then
    raise exception 'الطالبة موقوفة عن التصحيح: لم تنجز بطاقة الأسبوع % اللقاء %، وتحتاج تعويضًا من المشرفة', b.week_no, b.day_no using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_teacher_week_evals_card_guard on public.teacher_week_evals;
create trigger trg_teacher_week_evals_card_guard before insert or update on public.teacher_week_evals
  for each row execute function public.teacher_week_evals_card_guard();

-- =====================================================================
-- صلاحية «معلمة» (teacher)
-- =====================================================================
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop execute format('alter table public.profiles drop constraint %I', c); end loop;
end $$;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin','general_supervisor','editor','viewer','supervisor','teacher'));
alter table public.profiles add column if not exists teacher_id uuid references public.teachers(id) on delete set null;
comment on column public.profiles.teacher_id is 'سجل المعلمة المربوط بحساب صلاحيته «معلمة»';

create or replace function public.my_teacher_id()
returns uuid language sql stable security definer set search_path = public as $$
  select teacher_id from public.profiles where id = auth.uid() and is_active and role = 'teacher'
$$;
create or replace function public.is_teacher()
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_teacher_id() is not null
$$;
-- هل الطالبة في إحدى فترات المعلمة؟
create or replace function public.teacher_my_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.period_students ps join public.teacher_periods p on p.id = ps.period_id
                 where ps.student_id = p_student and p.teacher_id = public.my_teacher_id())
$$;
create or replace function public.teacher_my_ps(p_ps uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.period_students ps join public.teacher_periods p on p.id = ps.period_id
                 where ps.id = p_ps and p.teacher_id = public.my_teacher_id())
$$;
grant execute on function public.my_teacher_id(), public.is_teacher(), public.teacher_my_student(uuid), public.teacher_my_ps(uuid) to authenticated;

do $$
declare t text;
begin
  -- قراءة عامة لازمة لصفحة المعلمة
  foreach t in array array['courses','levels','app_settings','teacher_field_options'] loop
    execute format('drop policy if exists "teacher read" on public.%I', t);
    execute format('create policy "teacher read" on public.%I for select to authenticated using (public.is_teacher())', t);
  end loop;
  -- بيانات طالباتها فقط
  foreach t in array array['enrollments','level_changes'] loop
    execute format('drop policy if exists "teacher read" on public.%I', t);
    execute format('create policy "teacher read" on public.%I for select to authenticated using (public.teacher_my_student(student_id))', t);
  end loop;
end $$;
drop policy if exists "teacher read" on public.students;
create policy "teacher read" on public.students for select to authenticated using (public.teacher_my_student(id));
drop policy if exists "teacher read" on public.teachers;
create policy "teacher read" on public.teachers for select to authenticated using (id = public.my_teacher_id());
drop policy if exists "teacher read" on public.teacher_periods;
create policy "teacher read" on public.teacher_periods for select to authenticated using (teacher_id = public.my_teacher_id());
drop policy if exists "teacher read" on public.period_students;
create policy "teacher read" on public.period_students for select to authenticated using (public.teacher_my_ps(id));
-- التقييم الأسبوعي: تقرأ وتعدّل تقييم طالباتها في فتراتها فقط
drop policy if exists "teacher read" on public.teacher_week_evals;
drop policy if exists "teacher write" on public.teacher_week_evals;
create policy "teacher read" on public.teacher_week_evals for select to authenticated using (public.teacher_my_ps(period_student_id));
create policy "teacher write" on public.teacher_week_evals for all to authenticated
  using (public.teacher_my_ps(period_student_id)) with check (public.teacher_my_ps(period_student_id));

-- الإيقاف عن التصحيح يظهر للمعلمة أيضًا لطالباتها
create or replace function public.card_blocks(p_course uuid)
returns table (student_id uuid, group_name text, week_no int, day_no int, emoji text, label text)
language sql stable security definer set search_path = public as $$
  select st.student_id, g.name, m.week_no, m.day_no, y.emoji, y.label
  from public.sup_marks m
  join public.sup_symbols y on y.id = m.symbol_id
  join public.sup_students st on st.id = m.sup_student_id
  join public.sup_groups g on g.id = m.group_id
  where m.kind = 'btq' and y.meaning in ('absence', 'incomplete') and m.compensated_at is null
    and g.course_id = p_course and st.student_id is not null
    and (public.is_staff() or public.sup_my_student(st.student_id) or public.teacher_my_student(st.student_id))
  order by m.week_no, m.day_no
$$;

notify pgrst, 'reload schema';
