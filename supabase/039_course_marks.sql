-- =====================================================================
--  تحديث 039: صورة الدورة دائرة صغيرة واضحة، أو أيقونة تختارينها للدورة
--  • course_marks.thumb: نسخة مربعة واضحة من صورة الدورة، ينشئها الموقع تلقائيًا ويجددها إذا تغيّرت الصورة.
--  • course_marks.icon: أيقونة خاصة بالدورة (إيموجي أو صورة)، وإن وُجدت تظهر بدل الصورة.
--  لا يغيّر صور الدورات الأصلية ولا أي بيانات. يُنفَّذ بعد 038 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if to_regclass('public.course_images') is null or to_regclass('public.course_icons') is null then
    raise exception 'نفّذي ملف التحديث 038_course_icons.sql أولًا';
  end if;
end $$;

create table if not exists public.course_marks (
  course_id uuid primary key references public.courses(id) on delete cascade,
  icon  text check (icon is null or length(icon) between 1 and 600000),
  thumb text check (thumb is null or (thumb like 'data:image/%' and length(thumb) <= 100000))
);
comment on table public.course_marks is 'الدائرة الصغيرة بجانب اسم الدورة: أيقونة مختارة، أو نسخة صغيرة من صورتها';
alter table public.course_marks enable row level security;
revoke all on public.course_marks from anon;
grant select, insert, update, delete on public.course_marks to authenticated;
drop policy if exists "read" on public.course_marks;
drop policy if exists "write" on public.course_marks;
create policy "read" on public.course_marks for select to authenticated using (true);
create policy "write" on public.course_marks for all to authenticated using (public.can_edit()) with check (public.can_edit());

-- تغيير صورة الدورة أو إزالتها يمسح النسخة الصغيرة، والأيقونة المختارة تبقى
create or replace function public.course_mark_reset()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.image is not distinct from old.image then return null; end if;
  update public.course_marks set thumb = null where course_id = case when tg_op = 'DELETE' then old.course_id else new.course_id end;
  return null;
end $$;
revoke all on function public.course_mark_reset() from public, anon, authenticated;
drop trigger if exists trg_course_mark_reset on public.course_images;
create trigger trg_course_mark_reset after insert or update or delete on public.course_images
  for each row execute function public.course_mark_reset();

notify pgrst, 'reload schema';
