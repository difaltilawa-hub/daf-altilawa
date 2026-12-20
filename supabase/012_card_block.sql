-- =====================================================================
--  تحديث 012: إيقاف الطالبة عن التصحيح حتى تعوّض البطاقة
--  • إذا سجّلت المشرفة للطالبة في «إنجاز البطاقة» رمزًا معناه «يُحسب غيابًا» أو «إنجاز ناقص»
--    (غياب بعذر، بدون عذر، ناقص) تُوقَف الطالبة عن التصحيح لدى المعلمة: تُقفل خاناتها.
--  • زر «تعويض» عند المشرفة يرفع الإيقاف (ولا يظهر في التقرير الأسبوعي).
--  • «غياب تابع» (غياب التلاوة) لا يوقف.
--  يُنفَّذ بعد 011 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.public_home()') is null then
    raise exception 'نفّذي ملف 011_public_home.sql أولًا';
  end if;
end $$;

alter table public.sup_marks add column if not exists compensated_at timestamptz;
comment on column public.sup_marks.compensated_at is 'وقت تعويض البطاقة غير المنجزة (يرفع إيقاف الطالبة عن التصحيح)';

-- البطاقات غير المنجزة وغير المعوّضة لطالبات دورة معينة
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
    and (public.is_staff() or public.sup_my_student(st.student_id))
  order by m.week_no, m.day_no
$$;
revoke all on function public.card_blocks(uuid) from public, anon;
grant execute on function public.card_blocks(uuid) to authenticated;

-- حماية: لا تُعدَّل خانات تقييم المعلمة لطالبة موقوفة
create or replace function public.period_students_card_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b record;
begin
  if (new.m1_opt1_id, new.m1_opt2_id, new.m1_note, new.m2_opt1_id, new.m2_opt2_id, new.m2_note)
     is not distinct from (old.m1_opt1_id, old.m1_opt2_id, old.m1_note, old.m2_opt1_id, old.m2_opt2_id, old.m2_note) then
    return new;
  end if;
  select m.week_no, m.day_no into b
  from public.sup_marks m
  join public.sup_symbols y on y.id = m.symbol_id
  join public.sup_students st on st.id = m.sup_student_id
  join public.sup_groups g on g.id = m.group_id
  where m.kind = 'btq' and y.meaning in ('absence', 'incomplete') and m.compensated_at is null
    and g.course_id = new.course_id and st.student_id = new.student_id
  order by m.week_no, m.day_no limit 1;
  if found then
    raise exception 'الطالبة موقوفة عن التصحيح: لم تنجز بطاقة الأسبوع % اللقاء %، وتحتاج تعويضًا من المشرفة', b.week_no, b.day_no using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_period_students_card_guard on public.period_students;
create trigger trg_period_students_card_guard before update of m1_opt1_id, m1_opt2_id, m1_note, m2_opt1_id, m2_opt2_id, m2_note
  on public.period_students for each row execute function public.period_students_card_guard();

notify pgrst, 'reload schema';
