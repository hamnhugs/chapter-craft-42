-- The front door: what a stranger needs before they trust the app with a book.
--   1. The admin list says WHETHER a key is saved, never what it is.
--   2. Anyone can delete their own account and everything in it.
--   3. A contact form that needs no account and publishes nobody's address.
--   4. The first questions are on the house, under a hard monthly cap.
-- See docs/front-door/README.md. Safe to run more than once.

-- ---------------------------------------------------------------------
-- 1. Admin list without keys. The columns change, so it is dropped first.
-- ---------------------------------------------------------------------
drop function if exists public.admin_list_users();
create function public.admin_list_users()
returns table(
  id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz,
  selected_model text, deep_research_model text, voice_model text, wiki_model text,
  has_openrouter_key boolean, has_inworld_key boolean, has_burplexity_token boolean,
  is_admin boolean, visits_total bigint, visits_today bigint, last_seen timestamptz,
  plan text, subscribed boolean, granted_by_admin_id uuid, subscription_end timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  select u.id, u.email::text, u.created_at, u.last_sign_in_at,
    s.selected_model, s.deep_research_model, s.voice_model, s.wiki_model,
    coalesce(s.openrouter_api_key, '') <> '',
    coalesce(s.inworld_api_key, '') <> '',
    coalesce(s.burplexity_api_token, '') <> '',
    public.has_role(u.id, 'admin'::public.app_role),
    coalesce(a.visits_total, 0), coalesce(a.visits_today, 0), a.last_seen,
    coalesce(sub.plan, 'free'), coalesce(sub.subscribed, false),
    sub.granted_by_admin_id, sub.subscription_end
  from auth.users u
  left join public.user_settings s on s.user_id = u.id
  left join lateral (
    select count(*) as visits_total,
           count(*) filter (where e.created_at >= date_trunc('day', now())) as visits_today,
           max(e.created_at) as last_seen
    from public.activity_events e where e.user_id = u.id
  ) a on true
  left join lateral (
    select s2.plan, s2.subscribed, s2.granted_by_admin_id, s2.subscription_end
    from public.subscribers s2
    where s2.user_id = u.id or s2.email = u.email
    order by s2.updated_at desc limit 1
  ) sub on true
  order by u.created_at desc;
end; $$;
revoke all on function public.admin_list_users() from public, anon;
grant execute on function public.admin_list_users() to authenticated;

-- ---------------------------------------------------------------------
-- 2. The first questions, paid by the house.
-- ---------------------------------------------------------------------
create table if not exists public.starter_settings (
  id             boolean primary key default true check (id),
  enabled        boolean not null default true,
  model          text    not null default 'google/gemini-3-flash-preview',
  -- US dollars per million tokens for `model`. Change them together.
  price_in       numeric not null default 0.5,
  price_out      numeric not null default 3,
  questions_each integer not null default 20  check (questions_each between 0 and 500),
  requests_each  integer not null default 200,
  usd_each       numeric not null default 0.75,
  usd_month      numeric not null default 10  check (usd_month between 0 and 1000)
);
insert into public.starter_settings (id) values (true) on conflict (id) do nothing;
alter table public.starter_settings enable row level security;   -- no policies: functions only
revoke all on public.starter_settings from public, anon, authenticated;

create table if not exists public.starter_usage (
  id         uuid primary key default gen_random_uuid(),
  -- Kept without a name when an account goes, so the month still adds up.
  user_id    uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  question   boolean not null default false,
  -- The most it could cost while it runs; what it did cost once it is done.
  usd        numeric not null default 0
);
create index if not exists starter_usage_user on public.starter_usage (user_id);
create index if not exists starter_usage_time on public.starter_usage (created_at);
alter table public.starter_usage enable row level security;      -- no policies: functions only
revoke all on public.starter_usage from public, anon, authenticated;

/** What one person has left. Shared by the two functions below. */
create or replace function public.starter_left(_user_id uuid)
returns table(is_open boolean, questions_left integer, questions_each integer)
language sql stable security definer set search_path = ''
as $$
  with s as (select * from public.starter_settings where id),
  mine as (
    select count(*) filter (where question) as q, count(*) as r, coalesce(sum(usd), 0) as usd
    from public.starter_usage where user_id = _user_id
  ),
  month as (
    select coalesce(sum(usd), 0) as usd from public.starter_usage where created_at >= date_trunc('month', now())
  )
  select s.enabled and month.usd < s.usd_month and mine.r < s.requests_each and mine.usd < s.usd_each,
         greatest(0, s.questions_each - mine.q)::integer, s.questions_each
  from s, mine, month;
$$;
revoke all on function public.starter_left(uuid) from public, anon, authenticated;

create or replace function public.starter_status()
returns table(is_open boolean, questions_left integer, questions_each integer)
language sql stable security definer set search_path = ''
as $$ select * from public.starter_left(auth.uid()) where auth.uid() is not null; $$;
revoke all on function public.starter_status() from public, anon;
grant execute on function public.starter_status() to authenticated;

/** Set the money aside BEFORE the request goes out. One at a time, so many at
 *  once can never add up to more than the cap. */
create or replace function public.starter_begin(_user_id uuid, _question boolean, _usd numeric)
returns table(usage_id uuid, why text)
language plpgsql security definer set search_path = ''
as $$
declare s public.starter_settings; l record; spent numeric; mine numeric; new_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('starter_usage'));
  select * into s from public.starter_settings where id;
  select * into l from public.starter_left(_user_id);
  if not s.enabled then return query select null::uuid, 'closed'::text; return; end if;
  select coalesce(sum(u.usd), 0) into spent from public.starter_usage u where u.created_at >= date_trunc('month', now());
  if spent + _usd > s.usd_month then return query select null::uuid, 'month'::text; return; end if;
  select coalesce(sum(u.usd), 0) into mine from public.starter_usage u where u.user_id = _user_id;
  if not l.is_open or mine + _usd > s.usd_each or (_question and l.questions_left <= 0) then
    return query select null::uuid, 'used'::text; return;
  end if;
  insert into public.starter_usage (user_id, question, usd) values (_user_id, _question, _usd) returning id into new_id;
  return query select new_id, null::text;
end; $$;

/** What it really cost. A request that failed costs nothing and is not a question. */
create or replace function public.starter_settle(_usage_id uuid, _usd numeric, _failed boolean default false)
returns void language sql security definer set search_path = ''
as $$
  update public.starter_usage
  set usd = case when _failed then 0 else greatest(0, _usd) end, question = question and not _failed
  where id = _usage_id;
$$;
create or replace function public.starter_model()
returns table(model text, price_in numeric, price_out numeric)
language sql stable security definer set search_path = ''
as $$ select model, price_in, price_out from public.starter_settings where id; $$;
-- The starter-chat function calls these with the service key. Nobody else may.
revoke all on function public.starter_begin(uuid, boolean, numeric) from public, anon, authenticated;
revoke all on function public.starter_settle(uuid, numeric, boolean) from public, anon, authenticated;
revoke all on function public.starter_model() from public, anon, authenticated;
grant execute on function public.starter_begin(uuid, boolean, numeric) to service_role;
grant execute on function public.starter_settle(uuid, numeric, boolean) to service_role;
grant execute on function public.starter_model() to service_role;

create or replace function public.admin_starter()
returns table(enabled boolean, questions_each integer, usd_month numeric, spent_month numeric, people bigint, questions bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  select s.enabled, s.questions_each, s.usd_month,
    (select coalesce(sum(u.usd), 0) from public.starter_usage u where u.created_at >= date_trunc('month', now())),
    (select count(distinct u.user_id) from public.starter_usage u where u.created_at >= date_trunc('month', now())),
    (select count(*) from public.starter_usage u where u.question and u.created_at >= date_trunc('month', now()))
  from public.starter_settings s where s.id;
end; $$;
create or replace function public.admin_starter_save(_enabled boolean, _questions_each integer, _usd_month numeric)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  update public.starter_settings set enabled = _enabled, questions_each = _questions_each, usd_month = _usd_month where id;
end; $$;
revoke all on function public.admin_starter() from public, anon;
revoke all on function public.admin_starter_save(boolean, integer, numeric) from public, anon;
grant execute on function public.admin_starter() to authenticated;
grant execute on function public.admin_starter_save(boolean, integer, numeric) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Contact form.
-- ---------------------------------------------------------------------
create table if not exists public.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id    uuid references auth.users(id) on delete cascade,
  email      text not null,
  message    text not null,
  done       boolean not null default false
);
create index if not exists contact_messages_time on public.contact_messages (created_at);
alter table public.contact_messages enable row level security;   -- no policies: functions only
revoke all on public.contact_messages from public, anon, authenticated;

create or replace function public.send_contact_message(_email text, _message text)
returns void language plpgsql security definer set search_path = ''
as $$
declare e text := lower(trim(_email)); m text := trim(_message);
begin
  if e is null or length(e) > 200 or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please check your email address.' using errcode = '22023'; end if;
  if m is null or length(m) < 3 or length(m) > 4000 then raise exception 'Please write a message of up to 4000 letters.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('contact_messages'));
  if (select count(*) from public.contact_messages c where c.email = e and c.created_at > now() - interval '1 day') >= 5
     or (select count(*) from public.contact_messages c where c.created_at > now() - interval '1 day') >= 200 then
    raise exception 'Too many messages today. Please try again tomorrow.' using errcode = '54000';
  end if;
  insert into public.contact_messages (user_id, email, message) values (auth.uid(), e, m);
end; $$;
revoke all on function public.send_contact_message(text, text) from public;
grant execute on function public.send_contact_message(text, text) to anon, authenticated;

create or replace function public.admin_contact_messages()
returns table(id uuid, created_at timestamptz, email text, message text, done boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query select c.id, c.created_at, c.email, c.message, c.done
    from public.contact_messages c order by c.done, c.created_at desc limit 200;
end; $$;
create or replace function public.admin_contact_done(_id uuid, _done boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  update public.contact_messages set done = _done where id = _id;
end; $$;
revoke all on function public.admin_contact_messages() from public, anon;
revoke all on function public.admin_contact_done(uuid, boolean) from public, anon;
grant execute on function public.admin_contact_messages() to authenticated;
grant execute on function public.admin_contact_done(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Delete my account. Some older tables hold a user_id with no link to the
--    account, so deleting the account alone would leave rows behind: every
--    table with a user_id is emptied for this person first. Files are removed
--    by the app before it calls this (storage does not allow it from SQL).
-- ---------------------------------------------------------------------
drop function if exists public.delete_my_account();
-- `_check` only asks whether it would be allowed: the app removes the files
-- first, and must not do that for an account that then stays.
create or replace function public.delete_my_account(_check boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare me uuid := auth.uid(); my_email text; t record;
begin
  if me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select u.email::text into my_email from auth.users u where u.id = me;
  if public.has_role(me, 'admin'::public.app_role) then
    raise exception 'An admin account cannot be deleted here.';
  end if;
  if exists (select 1 from public.subscribers s where (s.user_id = me or s.email = my_email) and s.subscribed and s.plan = 'monthly') then
    raise exception 'Please cancel your monthly plan first, so you are not charged again.';
  end if;
  if _check then return; end if;
  for t in
    select c.table_name from information_schema.columns c
    join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'user_id' and c.udt_name = 'uuid' and c.table_name <> 'starter_usage'
  loop
    execute format('delete from public.%I where user_id = $1', t.table_name) using me;
  end loop;
  delete from public.subscribers where email = my_email;
  delete from auth.users where id = me;
end; $$;
revoke all on function public.delete_my_account(boolean) from public, anon;
grant execute on function public.delete_my_account(boolean) to authenticated;
