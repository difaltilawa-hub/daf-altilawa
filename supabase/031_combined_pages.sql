-- =====================================================================
--  تحديث 031: الصفحات المجمّعة في قسم المعلمات (للإدارة فقط)
--  • صفحة باسم تختارينه تجمع طالبات عدة معلمات أو عدة فترات من نفس الدورة.
--  • لا تُنسخ أي تقييمات: الصفحة تقرأ من صفحات المعلمات نفسها، وحذفها لا يحذف شيئًا منها.
--  يحتاج قبله: 013 (أسابيع المعلمات) و030 (علامة النسخ). آمن عند إعادة التنفيذ.
-- =====================================================================

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'teacher_week_evals' and column_name = 'm1_copy') then
    raise exception 'نفّذي ملف التحديث 030_copy_mark.sql أولًا';
  end if;
end $$;

create table if not exists public.combined_pages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 120),
  course_id  uuid not null references public.courses(id) on delete cascade,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.combined_pages is 'صفحات مجمّعة لطالبات عدة معلمات/فترات (للإدارة فقط)';

-- كل سطر: معلمة كاملة (كل فتراتها في الدورة، حتى التي تُضاف لاحقًا) أو فترة محددة
create table if not exists public.combined_page_items (
  id         uuid primary key default gen_random_uuid(),
  page_id    uuid not null references public.combined_pages(id) on delete cascade,
  teacher_id uuid references public.teachers(id) on delete cascade,
  period_id  uuid references public.teacher_periods(id) on delete cascade,
  check (num_nonnulls(teacher_id, period_id) = 1),
  unique (page_id, teacher_id),
  unique (page_id, period_id)
);

do $$
declare t text;
begin
  foreach t in array array['combined_pages','combined_page_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "admin all" on public.%I', t);
    execute format('create policy "admin all" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

drop trigger if exists trg_combined_pages_touch on public.combined_pages;
create trigger trg_combined_pages_touch before update on public.combined_pages
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_audit on public.combined_pages;
create trigger trg_audit after insert or update or delete on public.combined_pages
  for each row execute function public.audit_trigger();

-- إنشاء أو تعديل صفحة مع اختياراتها دفعة واحدة
create or replace function public.save_combined_page(p_id uuid, p_name text, p_course uuid, p_teachers uuid[], p_periods uuid[])
returns uuid language plpgsql set search_path = public as $$
declare v_id uuid := p_id;
begin
  if not public.is_admin() then raise exception 'هذه الصفحات للإدارة فقط' using errcode = '42501'; end if;
  if v_id is null then
    insert into public.combined_pages(name, course_id) values (btrim(p_name), p_course) returning id into v_id;
  else
    update public.combined_pages set name = btrim(p_name), course_id = p_course where id = v_id;
    if not found then raise exception 'الصفحة المجمّعة غير موجودة'; end if;
    delete from public.combined_page_items where page_id = v_id;
  end if;
  insert into public.combined_page_items(page_id, teacher_id)
    select v_id, t.id from public.teachers t where t.id = any(coalesce(p_teachers, '{}'));
  insert into public.combined_page_items(page_id, period_id)
    select v_id, p.id from public.teacher_periods p
    where p.id = any(coalesce(p_periods, '{}')) and p.course_id = p_course and not p.teacher_id = any(coalesce(p_teachers, '{}'));
  if not exists (select 1 from public.combined_page_items where page_id = v_id) then
    raise exception 'اختاري معلمة أو فترة واحدة على الأقل';
  end if;
  return v_id;
end $$;
revoke all on function public.save_combined_page(uuid, text, uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.save_combined_page(uuid, text, uuid, uuid[], uuid[]) to authenticated;

notify pgrst, 'reload schema';
