-- =====================================================================
--  تحديث 016: صفحة «حسابي» لكل مستخدمة (المشرفة وغيرها)
--  • profiles.phone و profiles.bio (نبذة) — تعدّلها صاحبة الحساب عبر update_my_profile.
--  • تغيير الإيميل يتم من Supabase Auth (رابط تأكيد على الإيميل)، وبعد التأكيد يُحدَّث profiles.email تلقائيًا.
--  يُنفَّذ بعد 015 في Supabase ← SQL Editor. آمن عند إعادة التنفيذ.
-- =====================================================================

do $$
begin
  if to_regclass('public.course_reached') is null then
    raise exception 'نفّذي ملف 015_teacher_email_reached.sql أولًا';
  end if;
end $$;

alter table public.profiles add column if not exists phone text check (phone is null or length(phone) <= 20);
alter table public.profiles add column if not exists bio text check (bio is null or length(bio) <= 1000);

create or replace function public.update_my_profile(p_full_name text, p_phone text, p_bio text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'سجّلي الدخول أولًا'; end if;
  if p_phone is not null and btrim(p_phone) !~ '^[+0-9 ()-]{0,20}$' then raise exception 'رقم الجوال غير صحيح'; end if;
  update public.profiles
     set full_name = nullif(left(btrim(coalesce(p_full_name, '')), 120), ''),
         phone     = nullif(btrim(coalesce(p_phone, '')), ''),
         bio       = nullif(left(btrim(coalesce(p_bio, '')), 1000), '')
   where id = auth.uid();
end $$;
revoke all on function public.update_my_profile(text, text, text) from public, anon;
grant execute on function public.update_my_profile(text, text, text) to authenticated;

-- مزامنة الإيميل بعد تأكيد تغييره في Supabase Auth
create or replace function public.sync_profile_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
    if to_regprocedure('public.link_teacher_account(uuid)') is not null then perform public.link_teacher_account(new.id); end if;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function public.sync_profile_email();

notify pgrst, 'reload schema';
