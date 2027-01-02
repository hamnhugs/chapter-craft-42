-- Free mode paid by sponsors: the house key answers for everyone, every day.
--   1. starter_settings learns a daily allowance per person, the models the
--      admin picked (OpenRouter ids, best first) and which key pays.
--      With `ongoing` off, nothing changes: the first questions end as before.
--   2. Sponsors: local businesses the admin signs up, shown to free users,
--      with views and taps counted per day for the sponsor.
-- See docs/free-mode/README.md. Safe to run more than once.

-- ---------------------------------------------------------------------
-- 1. Free every day, within a daily allowance.
-- ---------------------------------------------------------------------
alter table public.starter_settings add column if not exists ongoing boolean not null default false;
alter table public.starter_settings add column if not exists questions_day integer not null default 30 check (questions_day between 0 and 1000);
alter table public.starter_settings add column if not exists usd_day_each numeric not null default 0.05 check (usd_day_each between 0 and 10);
-- 'gateway' = the gateway the first questions always used (LOVABLE_API_KEY);
-- 'openrouter' = the house's own OpenRouter key (OPENROUTER_HOUSE_KEY).
alter table public.starter_settings add column if not exists upstream text not null default 'gateway' check (upstream in ('gateway', 'openrouter'));
-- OpenRouter ids, best first; the rest answer when the first can't.
alter table public.starter_settings add column if not exists models text[] not null default '{}';

create or replace function public.starter_left(_user_id uuid)
returns table(is_open boolean, questions_left integer, questions_each integer)
language sql stable security definer set search_path = ''
as $$
  with s as (select * from public.starter_settings where id),
  mine as (
    select count(*) filter (where question) as q, count(*) as r, coalesce(sum(usd), 0) as usd,
           count(*) filter (where question and created_at >= date_trunc('day', now())) as q_day,
           count(*) filter (where created_at >= date_trunc('day', now())) as r_day,
           coalesce(sum(usd) filter (where created_at >= date_trunc('day', now())), 0) as usd_day
    from public.starter_usage where user_id = _user_id
  ),
  month as (
    select coalesce(sum(usd), 0) as usd from public.starter_usage where created_at >= date_trunc('month', now())
  )
  select
    case when s.ongoing
      then s.enabled and month.usd < s.usd_month and mine.q_day < s.questions_day and mine.r_day < s.questions_day * 10 and mine.usd_day < s.usd_day_each
      else s.enabled and month.usd < s.usd_month and mine.r < s.requests_each and mine.usd < s.usd_each end,
    case when s.ongoing
      then greatest(0, s.questions_day - mine.q_day)::integer
      else greatest(0, s.questions_each - mine.q)::integer end,
    case when s.ongoing then s.questions_day else s.questions_each end
  from s, mine, month;
$$;
revoke all on function public.starter_left(uuid) from public, anon, authenticated;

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
  if s.ongoing then
    select coalesce(sum(u.usd), 0) into mine from public.starter_usage u
      where u.user_id = _user_id and u.created_at >= date_trunc('day', now());
    if not l.is_open or mine + _usd > s.usd_day_each or (_question and l.questions_left <= 0) then
      return query select null::uuid, 'day'::text; return;
    end if;
  else
    select coalesce(sum(u.usd), 0) into mine from public.starter_usage u where u.user_id = _user_id;
    if not l.is_open or mine + _usd > s.usd_each or (_question and l.questions_left <= 0) then
      return query select null::uuid, 'used'::text; return;
    end if;
  end if;
  insert into public.starter_usage (user_id, question, usd) values (_user_id, _question, _usd) returning id into new_id;
  return query select new_id, null::text;
end; $$;
revoke all on function public.starter_begin(uuid, boolean, numeric) from public, anon, authenticated;
grant execute on function public.starter_begin(uuid, boolean, numeric) to service_role;

-- Which key pays and which models answer. The return type grows, so it is
-- dropped first; only the starter-chat function (service role) calls it.
drop function if exists public.starter_model();
create function public.starter_model()
returns table(model text, price_in numeric, price_out numeric, upstream text, models text[])
language sql stable security definer set search_path = ''
as $$ select model, price_in, price_out, upstream, models from public.starter_settings where id; $$;
revoke all on function public.starter_model() from public, anon, authenticated;
grant execute on function public.starter_model() to service_role;

/** Free mode's settings and today's use, for the admin page. */
create or replace function public.admin_free_mode()
returns table(ongoing boolean, questions_day integer, usd_day_each numeric, upstream text, models text[],
              price_in numeric, price_out numeric, spent_today numeric, people_today bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  select s.ongoing, s.questions_day, s.usd_day_each, s.upstream, s.models, s.price_in, s.price_out,
    (select coalesce(sum(u.usd), 0) from public.starter_usage u where u.created_at >= date_trunc('day', now())),
    (select count(distinct u.user_id) from public.starter_usage u where u.created_at >= date_trunc('day', now()))
  from public.starter_settings s where s.id;
end; $$;

create or replace function public.admin_free_mode_save(
  _ongoing boolean, _questions_day integer, _usd_day_each numeric, _upstream text, _models text[],
  _price_in numeric, _price_out numeric)
returns void language plpgsql security definer set search_path = ''
as $$
declare m text;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if coalesce(array_length(_models, 1), 0) > 8 then raise exception 'Eight models at most.' using errcode = '22023'; end if;
  foreach m in array coalesce(_models, '{}') loop
    if m !~ '^[a-z0-9][a-z0-9._-]*/[a-z0-9._:-]+$' then raise exception 'Not an OpenRouter model id: %', m using errcode = '22023'; end if;
  end loop;
  if _upstream = 'openrouter' and coalesce(array_length(_models, 1), 0) = 0 then
    raise exception 'Pick at least one model for your OpenRouter key.' using errcode = '22023';
  end if;
  if _price_in is null or _price_out is null or _price_in < 0 or _price_out < 0 or _price_in > 100 or _price_out > 200 then
    raise exception 'Prices are US dollars per million tokens.' using errcode = '22023';
  end if;
  update public.starter_settings set
    ongoing = _ongoing, questions_day = _questions_day, usd_day_each = _usd_day_each,
    upstream = _upstream, models = coalesce(_models, '{}'),
    -- The first pick is also the model of record (and the gateway's model).
    model = case when _upstream = 'openrouter' then _models[1] else model end,
    price_in = _price_in, price_out = _price_out
  where id;
end; $$;
revoke all on function public.admin_free_mode() from public, anon;
revoke all on function public.admin_free_mode_save(boolean, integer, numeric, text, text[], numeric, numeric) from public, anon;
grant execute on function public.admin_free_mode() to authenticated;
grant execute on function public.admin_free_mode_save(boolean, integer, numeric, text, text[], numeric, numeric) to authenticated;

/** For the app: is free mode the everyday kind (so no "first questions" talk)? */
create or replace function public.free_mode_ongoing()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select ongoing and enabled from public.starter_settings where id), false); $$;
grant execute on function public.free_mode_ongoing() to authenticated, anon;

-- ---------------------------------------------------------------------
-- 2. Sponsors.
-- ---------------------------------------------------------------------
create table if not exists public.sponsors (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  business_name text not null check (length(business_name) between 1 and 80),
  headline      text not null default '' check (length(headline) <= 120),
  body          text not null default '' check (length(body) <= 240),
  -- In the public "sponsors" bucket of this project: the only images the
  -- app's content policy loads.
  image_path    text check (image_path is null or (image_path ~ '^[A-Za-z0-9_-][A-Za-z0-9/_.-]*$' and image_path !~ '\.\.')),
  link_url      text check (link_url is null or link_url like 'https://%'),
  active        boolean not null default true,
  weight        integer not null default 1 check (weight between 1 and 10),
  starts_on     date,
  ends_on       date
);
alter table public.sponsors enable row level security;
drop policy if exists "sponsors shown to everyone" on public.sponsors;
create policy "sponsors shown to everyone" on public.sponsors for select
  using (active and (starts_on is null or starts_on <= current_date) and (ends_on is null or ends_on >= current_date));
drop policy if exists "admins run sponsors" on public.sponsors;
create policy "admins run sponsors" on public.sponsors for all using (public.is_admin()) with check (public.is_admin());
grant select on public.sponsors to anon, authenticated;
grant insert, update, delete on public.sponsors to authenticated;  -- the policy lets admins only

create table if not exists public.sponsor_days (
  sponsor_id uuid not null references public.sponsors(id) on delete cascade,
  day        date not null default current_date,
  views      integer not null default 0,
  taps       integer not null default 0,
  primary key (sponsor_id, day)
);
alter table public.sponsor_days enable row level security;   -- no policies: functions only
revoke all on public.sponsor_days from public, anon, authenticated;

/** Count a view or a tap. Anyone may; a burst from one page is the page's
 *  problem (the app counts a view once per showing). */
create or replace function public.sponsor_seen(_sponsor_id uuid, _tap boolean default false)
returns void language sql security definer set search_path = ''
as $$
  insert into public.sponsor_days (sponsor_id, day, views, taps)
  select s.id, current_date, case when _tap then 0 else 1 end, case when _tap then 1 else 0 end
  from public.sponsors s where s.id = _sponsor_id and s.active
  on conflict (sponsor_id, day) do update
    set views = public.sponsor_days.views + excluded.views, taps = public.sponsor_days.taps + excluded.taps;
$$;
grant execute on function public.sponsor_seen(uuid, boolean) to anon, authenticated;

/** Per sponsor: views and taps over the last `_days` days, for the admin. */
create or replace function public.admin_sponsor_stats(_days integer default 30)
returns table(sponsor_id uuid, views bigint, taps bigint, views_today bigint, taps_today bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
  select d.sponsor_id, sum(d.views)::bigint, sum(d.taps)::bigint,
    coalesce(sum(d.views) filter (where d.day = current_date), 0)::bigint,
    coalesce(sum(d.taps) filter (where d.day = current_date), 0)::bigint
  from public.sponsor_days d
  where d.day > current_date - greatest(1, least(_days, 366))
  group by d.sponsor_id;
end; $$;
grant execute on function public.admin_sponsor_stats(integer) to authenticated;

-- Sponsor pictures: anyone may look, only admins may put one there.
insert into storage.buckets (id, name, public) values ('sponsors', 'sponsors', true) on conflict (id) do nothing;
drop policy if exists "sponsor pictures are public" on storage.objects;
create policy "sponsor pictures are public" on storage.objects for select using (bucket_id = 'sponsors');
drop policy if exists "admins add sponsor pictures" on storage.objects;
create policy "admins add sponsor pictures" on storage.objects for insert with check (bucket_id = 'sponsors' and public.is_admin());
drop policy if exists "admins change sponsor pictures" on storage.objects;
create policy "admins change sponsor pictures" on storage.objects for update using (bucket_id = 'sponsors' and public.is_admin());
drop policy if exists "admins remove sponsor pictures" on storage.objects;
create policy "admins remove sponsor pictures" on storage.objects for delete using (bucket_id = 'sponsors' and public.is_admin());
