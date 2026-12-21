-- تحديث 026: الرسائل كاملة
--  • رسالة واحدة لأكثر من جهة (message_targets):
--      students_all | students_course (دورة) | students_period (فترة معلمة) | students_group (مجموعة مشرفة)
--      supervisors_all | supervisor (مشرفة) | teachers_all | teacher (معلمة)
--  • المعلمة ترسل لطالبات فتراتها، والمشرفة لطالبات مجموعاتها. المديرة لأي جهة.
--  • ردود طاقم العمل (message_replies) تظهر لكل من وصلته الرسالة من الطاقم.
--  • دخول الطالبة برقمها + آخر 4 أرقام من جوالها (student_login) ← ترى رسائلها وتتفاعل بإيموجي.
--  • الإيموجيات من الإعدادات: app_settings.message_reactions
do $$ begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'admin_messages') then
    raise exception 'نفّذي ملف 024 أولًا';
  end if;
end $$;

-- ------------------------------------------------ الجهات
create table if not exists public.message_targets (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.admin_messages(id) on delete cascade,
  kind       text not null check (kind in ('students_all','students_course','students_period','students_group','supervisors_all','supervisor','teachers_all','teacher')),
  ref        uuid,
  check ((kind in ('students_all','supervisors_all','teachers_all')) = (ref is null))
);
create index if not exists message_targets_msg_idx on public.message_targets (message_id);

-- نقل الرسائل السابقة (024) إلى الجهات
insert into public.message_targets(message_id, kind, ref)
select m.id,
  case when m.audience = 'students' then 'students_all'
       when m.audience = 'supervisors' and m.target_user is null then 'supervisors_all'
       when m.audience = 'supervisors' then 'supervisor'
       when m.audience = 'teachers' and m.target_teacher is null then 'teachers_all'
       else 'teacher' end,
  case when m.audience = 'supervisors' then m.target_user when m.audience = 'teachers' then m.target_teacher end
from public.admin_messages m
where m.audience is not null and not exists (select 1 from public.message_targets t where t.message_id = m.id);

-- الأعمدة القديمة لم تعد مطلوبة
alter table public.admin_messages alter column audience drop not null;
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.admin_messages'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) ilike '%audience%' or pg_get_constraintdef(oid) ilike '%target_%') loop
    execute format('alter table public.admin_messages drop constraint %I', c.conname);
  end loop;
end $$;

-- طريقة الرد على الرسالة تختارها المرسِلة
alter table public.admin_messages add column if not exists reply_mode text not null default 'both';
alter table public.admin_messages drop constraint if exists admin_messages_reply_mode_check;
alter table public.admin_messages add constraint admin_messages_reply_mode_check check (reply_mode in ('both', 'reactions', 'text', 'none'));

-- ------------------------------------------------ من يرى الرسالة من الطاقم
create or replace function public.msg_staff_for_me(p_msg uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.message_targets t where t.message_id = p_msg and (
      (t.kind = 'supervisors_all' and public.is_supervisor())
   or (t.kind = 'supervisor' and t.ref = auth.uid() and public.is_supervisor())
   or (t.kind = 'teachers_all' and public.is_teacher())
   or (t.kind = 'teacher' and public.is_teacher() and t.ref = public.my_teacher_id())))
$$;
create or replace function public.msg_visible(p_msg uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.admin_messages m where m.id = p_msg and m.created_by = auth.uid())
      or public.msg_staff_for_me(p_msg)
$$;
-- هل يحق للمرسِلة استخدام هذه الجهة؟
create or replace function public.msg_target_allowed(p_kind text, p_ref uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (p_kind = 'students_period' and public.is_teacher()
          and exists (select 1 from public.teacher_periods p where p.id = p_ref and p.teacher_id = public.my_teacher_id()))
      or (p_kind = 'students_group' and public.is_supervisor() and public.sup_is_member(p_ref))
$$;
grant execute on function public.msg_visible(uuid), public.msg_staff_for_me(uuid), public.msg_target_allowed(text, uuid) to authenticated;

-- ------------------------------------------------ صلاحيات الرسائل
drop policy if exists admin_messages_admin on public.admin_messages;
drop policy if exists admin_messages_read on public.admin_messages;
drop policy if exists admin_messages_select on public.admin_messages;
drop policy if exists admin_messages_insert on public.admin_messages;
drop policy if exists admin_messages_change on public.admin_messages;
drop policy if exists admin_messages_delete on public.admin_messages;
create policy admin_messages_select on public.admin_messages for select to authenticated using (created_by = auth.uid() or public.msg_visible(id));
create policy admin_messages_insert on public.admin_messages for insert to authenticated
  with check (created_by = auth.uid() and (public.is_admin() or public.is_teacher() or public.is_supervisor()));
create policy admin_messages_change on public.admin_messages for update to authenticated
  using (public.is_admin() or created_by = auth.uid()) with check (public.is_admin() or created_by = auth.uid());
create policy admin_messages_delete on public.admin_messages for delete to authenticated using (public.is_admin() or created_by = auth.uid());

alter table public.message_targets enable row level security;
drop policy if exists message_targets_select on public.message_targets;
create policy message_targets_select on public.message_targets for select to authenticated using (public.msg_visible(message_id));
drop policy if exists message_targets_write on public.message_targets;
create policy message_targets_write on public.message_targets for insert to authenticated
  with check (exists (select 1 from public.admin_messages m where m.id = message_id and (public.is_admin() or m.created_by = auth.uid()))
              and public.msg_target_allowed(kind, ref));
drop policy if exists message_targets_delete on public.message_targets;
create policy message_targets_delete on public.message_targets for delete to authenticated
  using (exists (select 1 from public.admin_messages m where m.id = message_id and (public.is_admin() or m.created_by = auth.uid())));
grant select, insert, delete on public.message_targets to authenticated;

drop policy if exists message_reads_insert on public.message_reads;
create policy message_reads_insert on public.message_reads for insert to authenticated
  with check (user_id = auth.uid() and public.msg_visible(message_id));
drop policy if exists message_reads_own on public.message_reads;
create policy message_reads_own on public.message_reads for select to authenticated
  using (user_id = auth.uid() or public.is_admin() or exists (select 1 from public.admin_messages m where m.id = message_id and m.created_by = auth.uid()));

-- ------------------------------------------------ الردود النصية والتفاعلات (طاقم العمل والطالبات)
create table if not exists public.message_replies (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.admin_messages(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  body       text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (student_id is null))
);
create index if not exists message_replies_msg_idx on public.message_replies (message_id, created_at);

create table if not exists public.message_reactions (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.admin_messages(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  student_id uuid references public.students(id) on delete cascade,
  emoji      text not null check (length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (student_id is null))
);
create unique index if not exists message_reactions_student_uq on public.message_reactions (message_id, student_id) where student_id is not null;
create unique index if not exists message_reactions_user_uq on public.message_reactions (message_id, user_id) where user_id is not null;

create or replace function public.msg_mode(p_msg uuid)
returns text language sql stable security definer set search_path = public as $$
  select reply_mode from public.admin_messages where id = p_msg
$$;

alter table public.message_replies enable row level security;
drop policy if exists message_replies_select on public.message_replies;
create policy message_replies_select on public.message_replies for select to authenticated using (public.msg_visible(message_id));
drop policy if exists message_replies_insert on public.message_replies;
create policy message_replies_insert on public.message_replies for insert to authenticated
  with check (user_id = auth.uid() and student_id is null and public.msg_visible(message_id) and public.msg_mode(message_id) in ('text', 'both'));
drop policy if exists message_replies_delete on public.message_replies;
create policy message_replies_delete on public.message_replies for delete to authenticated
  using (user_id = auth.uid() or public.is_admin() or exists (select 1 from public.admin_messages m where m.id = message_id and m.created_by = auth.uid()));
grant select, insert, delete on public.message_replies to authenticated;

alter table public.message_reactions enable row level security;
drop policy if exists message_reactions_select on public.message_reactions;
create policy message_reactions_select on public.message_reactions for select to authenticated using (public.msg_visible(message_id));
grant select on public.message_reactions to authenticated;

insert into public.app_settings(key, value, description)
values ('message_reactions', '["❤️","👍","🤲","🌸"]'::jsonb, 'إيموجيات تفاعل الطالبات مع الرسائل')
on conflict (key) do nothing;

-- ------------------------------------------------ رسائل الطاقم مع الأسماء والجهات (للواجهة)
create or replace function public.msg_sender_name(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when p.role in ('admin', 'general_supervisor') then 'الإدارة'
              else coalesce(nullif(btrim(p.full_name), ''), split_part(p.email, '@', 1)) end
  from public.profiles p where p.id = p_user
$$;

create or replace function public.msg_target_label(p_kind text, p_ref uuid)
returns text language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'students_all' then '🎓 كل الطالبات'
    when 'students_course' then '🎓 طالبات ' || coalesce((select name from public.courses where id = p_ref), 'دورة')
    when 'students_period' then '🎓 طالبات ' || coalesce((select t.full_name || ' / ' || p.name from public.teacher_periods p join public.teachers t on t.id = p.teacher_id where p.id = p_ref), 'فترة')
    when 'students_group' then '🎓 طالبات ' || coalesce((select name from public.sup_groups where id = p_ref), 'مجموعة')
    when 'supervisors_all' then '🌸 كل المشرفات'
    when 'supervisor' then '🌸 ' || coalesce((select coalesce(nullif(btrim(full_name), ''), email) from public.profiles where id = p_ref), 'مشرفة')
    when 'teachers_all' then '👩‍🏫 كل المعلمات'
    when 'teacher' then '👩‍🏫 ' || coalesce((select full_name from public.teachers where id = p_ref), 'معلمة')
  end
$$;

drop function if exists public.my_messages();
create or replace function public.my_messages()
returns table (id uuid, title text, body text, image text, file_name text, created_at timestamptz, created_by uuid,
               sender_name text, mine boolean, to_me boolean, targets jsonb, is_read boolean, reads int, replies int, reactions jsonb,
               reply_mode text, my_reaction text)
language sql stable security definer set search_path = public as $$
  select m.id, m.title, m.body, m.image, m.file_name, m.created_at, m.created_by,
    public.msg_sender_name(m.created_by), m.created_by = auth.uid(), public.msg_staff_for_me(m.id),
    coalesce((select jsonb_agg(jsonb_build_object('kind', t.kind, 'ref', t.ref, 'label', public.msg_target_label(t.kind, t.ref))) from public.message_targets t where t.message_id = m.id), '[]'),
    exists (select 1 from public.message_reads r where r.message_id = m.id and r.user_id = auth.uid()),
    (select count(*)::int from public.message_reads r where r.message_id = m.id),
    (select count(*)::int from public.message_replies r where r.message_id = m.id),
    coalesce((select jsonb_object_agg(x.emoji, x.n) from (select emoji, count(*) n from public.message_reactions where message_id = m.id group by emoji) x), '{}'),
    m.reply_mode, (select emoji from public.message_reactions r where r.message_id = m.id and r.user_id = auth.uid())
  from public.admin_messages m
  where public.msg_visible(m.id)
  order by m.created_at desc
  limit 60
$$;
grant execute on function public.my_messages() to authenticated;

create or replace function public.message_thread(p_message uuid)
returns table (id uuid, user_id uuid, name text, body text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.user_id,
         case when r.user_id is not null then
           coalesce(nullif(btrim(p.full_name), ''), split_part(p.email, '@', 1))
           || case when p.role in ('admin', 'general_supervisor') then ' (الإدارة)' when p.role = 'supervisor' then ' (مشرفة)' when p.role = 'teacher' then ' (معلمة)' else '' end
         else st.full_name || ' (طالبة)' end,
         r.body, r.created_at
  from public.message_replies r left join public.profiles p on p.id = r.user_id left join public.students st on st.id = r.student_id
  where r.message_id = p_message and public.msg_visible(p_message)
  order by r.created_at
$$;
-- تفاعل طاقم العمل بإيموجي
create or replace function public.staff_react(p_message uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.msg_visible(p_message) then raise exception 'الرسالة غير متاحة'; end if;
  if public.msg_mode(p_message) not in ('reactions', 'both') then raise exception 'هذه الرسالة لا تقبل التفاعل'; end if;
  if p_emoji is null or p_emoji = '' or exists (select 1 from public.message_reactions where message_id = p_message and user_id = auth.uid() and emoji = p_emoji) then
    delete from public.message_reactions where message_id = p_message and user_id = auth.uid(); return;
  end if;
  if not (public.reaction_emojis() ? p_emoji) then raise exception 'هذا التفاعل غير متاح'; end if;
  delete from public.message_reactions where message_id = p_message and user_id = auth.uid();
  insert into public.message_reactions(message_id, user_id, emoji) values (p_message, auth.uid(), p_emoji);
end $$;
grant execute on function public.staff_react(uuid, text) to authenticated;
grant execute on function public.message_thread(uuid) to authenticated;

-- جهات الإرسال المتاحة للمرسِلة الحالية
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
    where g.is_active and (public.is_admin() or (public.is_supervisor() and public.sup_is_member(g.id)))
  order by 1, 3
$$;
grant execute on function public.msg_my_target_options() to authenticated;

-- ------------------------------------------------ دخول الطالبة
-- رمز دخول من 4 أرقام لكل طالبة (بديل عن آخر 4 أرقام من الجوال إذا لم يُسجَّل جوالها)
alter table public.students add column if not exists login_code text check (login_code is null or login_code ~ '^[0-9]{4}$');
alter table public.students alter column login_code set default lpad((floor(random() * 10000))::int::text, 4, '0');
update public.students set login_code = lpad((floor(random() * 10000))::int::text, 4, '0') where login_code is null;
create table if not exists public.student_sessions (
  token      uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 days'
);
create table if not exists public.student_login_attempts (
  student_no text not null,
  at         timestamptz not null default now()
);
alter table public.student_sessions enable row level security;
alter table public.student_login_attempts enable row level security;
-- لا سياسات = لا وصول مباشر؛ فقط عبر الدوال أدناه

-- كلمة سر الطالبة (تُنشئها بعد أول دخول بالرمز) — جدول منفصل بلا صلاحيات مباشرة
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create table if not exists public.student_portal (
  student_id uuid primary key references public.students(id) on delete cascade,
  pw_hash    text not null,
  set_at     timestamptz not null default now()
);
alter table public.student_portal enable row level security;

drop function if exists public.student_login(text, text);
create or replace function public.student_login(p_no text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s record; tok uuid; no_ text := btrim(coalesce(p_no, '')); sec text := btrim(coalesce(p_secret, ''));
        ph text := regexp_replace(sec, '\D', '', 'g'); hash text; ok boolean := false;
begin
  if (select count(*) from public.student_login_attempts where student_no = no_ and at > now() - interval '15 minutes') >= 5 then
    raise exception 'محاولات كثيرة — حاولي مرة أخرى بعد ربع ساعة';
  end if;
  select st.id, st.full_name, st.phone, st.login_code into s from public.students st
   where st.student_no::text = no_ and st.general_status <> 'archived';
  if found then
    select pw_hash into hash from public.student_portal where student_id = s.id;
    if hash is not null then
      ok := extensions.crypt(sec, hash) = hash;                       -- بعد إنشاء كلمة السر: كلمة السر فقط
    else
      ok := length(ph) = 4 and length(sec) = 4 and (s.login_code = ph
            or right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 4) = ph);   -- أول دخول: الرمز أو آخر 4 من الجوال
    end if;
  end if;
  if not ok then
    insert into public.student_login_attempts(student_no) values (no_);
    raise exception '%', case when hash is not null then 'رقم الطالبة أو كلمة السر غير صحيحة' else 'رقم الطالبة أو رمز الدخول غير صحيح' end;
  end if;
  delete from public.student_login_attempts where student_no = no_;
  delete from public.student_sessions where expires_at < now();
  insert into public.student_sessions(student_id) values (s.id) returning token into tok;
  return jsonb_build_object('token', tok, 'name', s.full_name, 'has_password', hash is not null);
end $$;

create or replace function public._student_of(p_token uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select student_id from public.student_sessions where token = p_token and expires_at > now()
$$;
revoke all on function public._student_of(uuid) from public, anon, authenticated;

create or replace function public.student_set_password(p_token uuid, p_password text, p_phone text default null)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid := public._student_of(p_token); ph text := btrim(coalesce(p_phone, ''));
begin
  if sid is null then raise exception 'انتهت الجلسة — سجّلي الدخول مرة أخرى'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'كلمة السر لازم تكون 6 أحرف أو أرقام على الأقل'; end if;
  if ph <> '' and ph !~ '^[0-9+()\- ]{5,20}$' then raise exception 'رقم الجوال غير صحيح'; end if;
  insert into public.student_portal(student_id, pw_hash) values (sid, extensions.crypt(p_password, extensions.gen_salt('bf')))
  on conflict (student_id) do update set pw_hash = excluded.pw_hash, set_at = now();
  if ph <> '' then update public.students set phone = ph where id = sid; end if;
end $$;

-- للمديرة/المدخلة: هل أنشأت الطالبة كلمة سر؟ وإعادة تعيينها (ترجع تدخل بالرمز)
create or replace function public.student_portal_status(p_student uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select set_at from public.student_portal where student_id = p_student and public.is_staff()
$$;
create or replace function public.student_reset_password(p_student uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit() then raise exception 'ليست لديك صلاحية' using errcode = '42501'; end if;
  delete from public.student_portal where student_id = p_student;
  delete from public.student_sessions where student_id = p_student;
end $$;
grant execute on function public.student_portal_status(uuid), public.student_reset_password(uuid) to authenticated;

create or replace function public.student_logout(p_token uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.student_sessions where token = p_token
$$;

create or replace function public._msg_for_student(p_msg uuid, p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.message_targets t where t.message_id = p_msg and (
      t.kind = 'students_all'
   or (t.kind = 'students_course' and exists (select 1 from public.enrollments e where e.student_id = p_student and e.course_id = t.ref))
   or (t.kind = 'students_period' and exists (select 1 from public.period_students ps where ps.period_id = t.ref and ps.student_id = p_student))
   or (t.kind = 'students_group' and exists (select 1 from public.sup_students ss where ss.group_id = t.ref and ss.student_id = p_student))))
$$;
revoke all on function public._msg_for_student(uuid, uuid) from public, anon, authenticated;

create or replace function public.reaction_emojis()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.app_settings where key = 'message_reactions'), '["❤️","👍","🤲","🌸"]'::jsonb)
$$;

create or replace function public.student_messages(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public._student_of(p_token); nm text;
begin
  if sid is null then raise exception 'انتهت الجلسة — سجّلي الدخول مرة أخرى'; end if;
  select full_name into nm from public.students where id = sid;
  return jsonb_build_object('id', sid, 'name', nm, 'emojis', public.reaction_emojis(),
    'has_password', exists (select 1 from public.student_portal where student_id = sid),
    'phone', (select phone from public.students where id = sid), 'messages', coalesce((
    select jsonb_agg(x order by x->>'created_at' desc) from (
      select jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'image', m.image, 'file_name', m.file_name,
        'file_data', m.file_data, 'created_at', m.created_at, 'sender', public.msg_sender_name(m.created_by),
        'mine', (select emoji from public.message_reactions r where r.message_id = m.id and r.student_id = sid),
        'reply_mode', m.reply_mode,
        'replies', case when m.reply_mode in ('text', 'both') then coalesce((select jsonb_agg(jsonb_build_object('name',
              case when r.student_id is not null then (select full_name from public.students where id = r.student_id) || case when r.student_id = sid then ' (أنتِ)' else '' end
                   else public.msg_sender_name(r.user_id) end, 'body', r.body, 'created_at', r.created_at) order by r.created_at)
            from public.message_replies r where r.message_id = m.id), '[]') else '[]' end,
        'reactions', coalesce((select jsonb_object_agg(y.emoji, y.n) from (select emoji, count(*) n from public.message_reactions where message_id = m.id group by emoji) y), '{}')) x
      from public.admin_messages m where public._msg_for_student(m.id, sid)
      order by m.created_at desc limit 40) q), '[]'));
end $$;

create or replace function public.student_react(p_token uuid, p_message uuid, p_emoji text)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid := public._student_of(p_token);
begin
  if sid is null then raise exception 'انتهت الجلسة — سجّلي الدخول مرة أخرى'; end if;
  if not public._msg_for_student(p_message, sid) then raise exception 'الرسالة غير متاحة'; end if;
  if public.msg_mode(p_message) not in ('reactions', 'both') then raise exception 'هذه الرسالة لا تقبل التفاعل'; end if;
  if p_emoji is null or p_emoji = '' or exists (select 1 from public.message_reactions where message_id = p_message and student_id = sid and emoji = p_emoji) then
    delete from public.message_reactions where message_id = p_message and student_id = sid; return;
  end if;
  if not (public.reaction_emojis() ? p_emoji) then raise exception 'هذا التفاعل غير متاح'; end if;
  delete from public.message_reactions where message_id = p_message and student_id = sid;
  insert into public.message_reactions(message_id, student_id, emoji) values (p_message, sid, p_emoji);
end $$;

create or replace function public.student_reply(p_token uuid, p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid := public._student_of(p_token);
begin
  if sid is null then raise exception 'انتهت الجلسة — سجّلي الدخول مرة أخرى'; end if;
  if not public._msg_for_student(p_message, sid) then raise exception 'الرسالة غير متاحة'; end if;
  if public.msg_mode(p_message) not in ('text', 'both') then raise exception 'هذه الرسالة لا تقبل الردود'; end if;
  if length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'اكتبي الرد'; end if;
  insert into public.message_replies(message_id, student_id, body) values (p_message, sid, left(btrim(p_body), 4000));
end $$;

grant execute on function public.student_login(text, text), public.student_logout(uuid), public.student_messages(uuid), public.student_set_password(uuid, text, text),
  public.student_react(uuid, uuid, text), public.student_reply(uuid, uuid, text), public.reaction_emojis() to anon, authenticated;

-- الصفحة العامة: رسائل «كل الطالبات» فقط
create or replace function public.public_messages()
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'image', m.image, 'file_name', m.file_name,
                            'file_type', m.file_type, 'file_data', m.file_data, 'created_at', m.created_at,
                            'reactions', coalesce((select jsonb_object_agg(y.emoji, y.n) from (select emoji, count(*) n from public.message_reactions where message_id = m.id group by emoji) y), '{}'))
  from public.admin_messages m
  where exists (select 1 from public.message_targets t where t.message_id = m.id and t.kind = 'students_all')
  order by m.created_at desc limit 20
$$;
grant execute on function public.public_messages() to anon, authenticated;
