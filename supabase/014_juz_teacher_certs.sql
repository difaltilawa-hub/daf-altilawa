-- =====================================================================
--  تحديث 014: إنجاز الأجزاء من المعلمة + ملفات الشهادات
--  • المعلمة تسجّل «أنهت الجزء» لطالباتها فقط (لا تحذف، ولا تسجّل اختبارًا أو شهادة).
--  • juz_progress.teacher_id: المعلمة التي سجّلت الإنجاز.
--  • certificate_files: ملف الشهادة (صورة أو PDF) مرفوع من صفحة إنجاز الأجزاء، يظهر في صفحة الطالبة.
--  يُنفَّذ بعد 013 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if to_regclass('public.teacher_week_evals') is null then
    raise exception 'نفّذي ملف 013_teacher_weeks.sql أولًا';
  end if;
end $$;

-- 1) من سجّلت الإنجاز
alter table public.juz_progress add column if not exists teacher_id uuid references public.teachers(id) on delete set null;
comment on column public.juz_progress.teacher_id is 'المعلمة التي سجّلت إتمام الجزء (إن سجّلته معلمة)';

create or replace function public.juz_progress_teacher_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_teacher() and not public.can_edit() then
    -- المعلمة: تسجّل الإتمام فقط، باسمها
    if not new.completed then raise exception 'المعلمة تسجّل إتمام الجزء فقط'; end if;
    if tg_op = 'UPDATE' and old.completed then return old; end if; -- لا تغيّر ما سُجّل مسبقًا
    new.teacher_id := public.my_teacher_id();
    new.completed_on := coalesce(new.completed_on, current_date);
  end if;
  return new;
end $$;
drop trigger if exists trg_juz_progress_teacher_guard on public.juz_progress;
create trigger trg_juz_progress_teacher_guard before insert or update on public.juz_progress
  for each row execute function public.juz_progress_teacher_guard();

drop policy if exists "teacher read" on public.juz_progress;
create policy "teacher read" on public.juz_progress for select to authenticated using (public.teacher_my_student(student_id));
drop policy if exists "teacher add" on public.juz_progress;
create policy "teacher add" on public.juz_progress for insert to authenticated with check (public.teacher_my_student(student_id) and completed);
drop policy if exists "teacher update" on public.juz_progress;
create policy "teacher update" on public.juz_progress for update to authenticated
  using (public.teacher_my_student(student_id)) with check (public.teacher_my_student(student_id) and completed);

-- 2) ملفات الشهادات (جدول مستقل حتى لا تُنسخ الملفات الكبيرة في سجل التعديلات)
create table if not exists public.certificate_files (
  certificate_id uuid primary key references public.certificates(id) on delete cascade,
  student_id     uuid not null,
  file_name      text not null default 'شهادة',
  file_type      text,
  data           text not null check (data like 'data:%' and length(data) <= 4000000),
  uploaded_at    timestamptz not null default now()
);
comment on table public.certificate_files is 'ملف الشهادة (صورة أو PDF، حتى 3 ميجابايت تقريبًا)';

create or replace function public.certificate_files_fill()
returns trigger language plpgsql as $$
begin
  select student_id into new.student_id from public.certificates where id = new.certificate_id;
  if new.student_id is null then raise exception 'الشهادة غير موجودة'; end if;
  new.uploaded_at := now();
  return new;
end $$;
drop trigger if exists trg_certificate_files_fill on public.certificate_files;
create trigger trg_certificate_files_fill before insert or update on public.certificate_files
  for each row execute function public.certificate_files_fill();

alter table public.certificate_files enable row level security;
drop policy if exists "staff read" on public.certificate_files;
create policy "staff read" on public.certificate_files for select to authenticated using (public.is_staff());
drop policy if exists "editor write" on public.certificate_files;
create policy "editor write" on public.certificate_files for all to authenticated using (public.can_edit()) with check (public.can_edit());
drop policy if exists "supervisor read" on public.certificate_files;
create policy "supervisor read" on public.certificate_files for select to authenticated using (public.sup_my_student(student_id));
grant select, insert, update, delete on public.certificate_files to authenticated;
revoke all on public.certificate_files from anon;

notify pgrst, 'reload schema';
