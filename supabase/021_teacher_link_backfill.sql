-- تحديث 021: ربط تقييم المعلمة برمز التلاوة عند المشرفة بأثر رجعي
--  • قبل هذا التحديث، رمز التلاوة ينكتب عند المشرفة فقط لحظة تغيير المعلمة للتقييم.
--    فإذا رُبط الرمز بخيار المعلمة بعدها، أو أُضيفت الطالبة لمجموعة المشرفة بعدها، يبقى اللقاء فاضيًا.
--  • الآن يُكمَّل تلقائيًا:
--      - عند ربط رمز تلاوة بخيار المعلمة (أو تغيير الربط)،
--      - وعند إضافة طالبة للمجموعة أو ربطها بسجلها،
--      - ومرة الآن لكل المجموعات.
--    ولا يُغيَّر أي رمز سجّلته المشرفة بيدها.
--  • دالة sup_backfill_teacher(p_group) تُستدعى أيضًا من زر «🔄 جلب تقييمات المعلمات» في صفحة المجموعة.
do $$ begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'teacher_week_evals') then
    raise exception 'نفّذي ملف 013 أولًا';
  end if;
end $$;

create or replace function public._sup_backfill_teacher(p_group uuid, p_sstudent uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.sup_marks(group_id, sup_student_id, week_no, day_no, kind, symbol_id, source)
  select g.id, ss.id, e.week_no, d.day_no, 'lqa', sym.id, 'teacher'
  from public.teacher_week_evals e
  join public.sup_students ss on ss.student_id = e.student_id
  join public.sup_groups g on g.id = ss.group_id and g.course_id = e.course_id and g.is_active
  cross join (values (1), (2)) d(day_no)
  cross join lateral (
    select y.id from public.sup_symbols y
    where y.group_id = g.id and y.kind = 'tilawa'
      and y.linked_option_id = case d.day_no when 1 then e.m1_opt1_id else e.m2_opt1_id end
    order by (y.master_id is null), y.sort_order limit 1) sym
  where (p_group is null or g.id = p_group) and (p_sstudent is null or ss.id = p_sstudent)
    and d.day_no <= coalesce(g.sessions_per_week, 2) and e.week_no <= coalesce(g.total_weeks, 60)
  on conflict (sup_student_id, week_no, day_no, kind) do update
    set symbol_id = excluded.symbol_id, updated_at = now()
    where public.sup_marks.source = 'teacher' and public.sup_marks.symbol_id is distinct from excluded.symbol_id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._sup_backfill_teacher(uuid, uuid) from public, anon, authenticated;

-- للواجهة: المديرة/المشرفة العامة أو مشرفة المجموعة
create or replace function public.sup_backfill_teacher(p_group uuid)
returns int language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.sup_can_write(p_group)) then raise exception 'غير مسموح'; end if;
  return public._sup_backfill_teacher(p_group, null);
end $$;
grant execute on function public.sup_backfill_teacher(uuid) to authenticated;

-- عند ربط رمز تلاوة بخيار المعلمة أو تغيير الربط
create or replace function public.trg_sup_symbol_link_backfill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'tilawa' and new.linked_option_id is not null
     and (tg_op = 'INSERT' or new.linked_option_id is distinct from old.linked_option_id) then
    perform public._sup_backfill_teacher(new.group_id, null);
  end if;
  return new;
end $$;
drop trigger if exists trg_sup_symbol_link_backfill on public.sup_symbols;
create trigger trg_sup_symbol_link_backfill after insert or update of linked_option_id on public.sup_symbols
  for each row execute function public.trg_sup_symbol_link_backfill();

-- عند إضافة طالبة للمجموعة أو ربطها بسجلها
create or replace function public.trg_sup_student_backfill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.student_id is not null and (tg_op = 'INSERT' or new.student_id is distinct from old.student_id) then
    perform public._sup_backfill_teacher(new.group_id, new.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_sup_student_backfill on public.sup_students;
create trigger trg_sup_student_backfill after insert or update of student_id on public.sup_students
  for each row execute function public.trg_sup_student_backfill();

-- مرة الآن لكل المجموعات
select public._sup_backfill_teacher(null, null);
