-- تحديث 023: في الدورات اليدوية، غياب التلاوة يجعل بطاقة نفس اليوم «غياب تابع» تلقائيًا (لا يُحتسب)
--  • تلاوة اليوم 1 ← بطاقة اليوم 1، تلاوة اليوم 2 ← بطاقة اليوم 2 (نفس الأسبوع).
--  • إذا رجعت التلاوة حاضرة أو مُسحت، يُمسح «غياب تابع» من البطاقة.
--  • الدورات التلقائية (022) تعمل كما هي من رموز المشرفات.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'courses' and column_name = 'auto_attendance') then
    raise exception 'نفّذي ملف 022 أولًا';
  end if;
end $$;

create or replace function public.trg_attendance_manual_followup()
returns trigger language plpgsql security definer set search_path = public as $$
declare r_req record; card uuid; v_sid uuid; v_cid uuid; v_abs boolean;
begin
  v_sid := coalesce(new.student_id, old.student_id); v_cid := coalesce(new.course_id, old.course_id);
  if exists (select 1 from public.courses where id = v_cid and auto_attendance) then return null; end if;
  select r.id, r.week_no, r.kind, r.course_id into r_req from public.course_requirements r where r.id = coalesce(new.requirement_id, old.requirement_id);
  if r_req.kind <> 'meeting' then return null; end if;
  -- البطاقة المقابلة: نفس ترتيب اللقاء داخل الأسبوع
  select c.id into card from (
      select id, row_number() over (order by sort_order) n from public.course_requirements
      where course_id = r_req.course_id and week_no = r_req.week_no and kind = 'card') c
    join (select id, row_number() over (order by sort_order) n from public.course_requirements
      where course_id = r_req.course_id and week_no = r_req.week_no and kind = 'meeting') m on m.n = c.n
    where m.id = r_req.id;
  if card is null then return null; end if;
  v_abs := tg_op <> 'DELETE' and new.status = 'absent';
  if v_abs then
    insert into public.attendance(student_id, course_id, requirement_id, status, excuse, note, source)
    values (v_sid, v_cid, card, 'followup', null, 'غياب تابع', 'manual')
    on conflict (student_id, requirement_id) do update set status = 'followup', excuse = null, note = 'غياب تابع', recorded_at = now();
  else
    delete from public.attendance where student_id = v_sid and requirement_id = card and status = 'followup';
  end if;
  return null;
end $$;
drop trigger if exists trg_attendance_manual_followup on public.attendance;
create trigger trg_attendance_manual_followup after insert or update of status or delete on public.attendance
  for each row execute function public.trg_attendance_manual_followup();

-- تطبيقه على ما سُجّل سابقًا في الدورات اليدوية
insert into public.attendance(student_id, course_id, requirement_id, status, excuse, note, source)
select a.student_id, a.course_id, c.id, 'followup', null, 'غياب تابع', 'manual'
from public.attendance a
join public.courses co on co.id = a.course_id and not co.auto_attendance
join (select id, course_id, week_no, row_number() over (partition by course_id, week_no order by sort_order) n from public.course_requirements where kind = 'meeting') m on m.id = a.requirement_id
join (select id, course_id, week_no, row_number() over (partition by course_id, week_no order by sort_order) n from public.course_requirements where kind = 'card') c
  on c.course_id = m.course_id and c.week_no = m.week_no and c.n = m.n
where a.status = 'absent'
on conflict (student_id, requirement_id) do update set status = 'followup', excuse = null, note = 'غياب تابع'
  where public.attendance.status <> 'present';  -- لا نغيّر بطاقة مسجلة «منجزة» سابقًا
