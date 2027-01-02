-- Background jobs on free models: chapters, summaries, tags, shelves and the
-- rest run on the house's own free accounts, and a job nobody could answer is
-- kept and tried again until somebody does.
--   background_settings  the switch, the picker, and the daily limits
--   background_models    today's free models, best first (chosen by itself)
--   background_runs      every job: who for, which model, how it went
-- Off until the admin switches it on (Admin → Background jobs); until then
-- every job runs the way it always did. See docs/background-jobs/README.md.
-- Safe to run more than once.

create table if not exists public.background_settings (
  id           boolean primary key default true check (id),
  enabled      boolean not null default false,
  -- An OpenRouter id that ranks the free models once a day. It may cost
  -- money (a fraction of a cent). Empty: the smartest free one ranks them.
  picker_model text not null default '',
  per_person   integer not null default 200 check (per_person between 1 and 5000),
  per_day      integer not null default 900 check (per_day between 1 and 50000),
  picked_at    timestamptz,
  pick_notes   text not null default '',
  ticked_at    timestamptz,
  -- What the five-minute heartbeat shows to be let in. Made here, so there is
  -- no secret to copy by hand.
  tick_token   text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);
insert into public.background_settings (id) values (true) on conflict (id) do nothing;
alter table public.background_settings enable row level security;   -- no policies: functions only
revoke all on public.background_settings from public, anon, authenticated;
grant all on public.background_settings to service_role;

create table if not exists public.background_models (
  provider      text not null check (provider in ('openrouter', 'gemini', 'nvidia')),
  model         text not null,
  label         text not null default '',
  rank          integer not null default 0,
  score         numeric,
  vision        boolean not null default false,
  resting_until timestamptz,
  last_ok_at    timestamptz,
  last_error    text,
  primary key (provider, model)
);
alter table public.background_models enable row level security;
revoke all on public.background_models from public, anon, authenticated;
grant all on public.background_models to service_role;

create table if not exists public.background_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  job         text not null,
  -- running · done · waiting (nobody could answer yet) · ready (answered
  -- while the app was away, waiting to be picked up) · failed (two weeks)
  status      text not null default 'running' check (status in ('running', 'done', 'waiting', 'ready', 'failed')),
  model       text,
  attempts    integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  next_try_at timestamptz,
  error       text,
  -- The same question asked again finds its own answer.
  hash        text not null,
  -- The question, only while it waits; the answer, only until it is fetched.
  payload     jsonb,
  result      text
);
create unique index if not exists background_runs_open on public.background_runs (user_id, hash) where status in ('waiting', 'ready');
create index if not exists background_runs_job on public.background_runs (job, created_at desc);
create index if not exists background_runs_user on public.background_runs (user_id, created_at desc);
create index if not exists background_runs_due on public.background_runs (next_try_at) where status = 'waiting';
alter table public.background_runs enable row level security;
revoke all on public.background_runs from public, anon, authenticated;
grant all on public.background_runs to service_role;

/** For the app: do background jobs run on the house? */
create or replace function public.background_on()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select enabled from public.background_settings where id), false); $$;
revoke all on function public.background_on() from public, anon;
grant execute on function public.background_on() to authenticated;

/** Start a job, or find what became of it. state: off · go · waiting ·
 *  ready (with the answer) · day (this person's share is used) · full. */
create or replace function public.background_begin(_user_id uuid, _job text, _hash text)
returns table(state text, run_id uuid, result text, model text)
language plpgsql security definer set search_path = ''
as $$
declare s public.background_settings; r public.background_runs; new_id uuid;
begin
  select * into s from public.background_settings where id;
  if s is null or not s.enabled then return query select 'off'::text, null::uuid, null::text, null::text; return; end if;
  perform pg_advisory_xact_lock(hashtext('background:' || _user_id::text));
  select * into r from public.background_runs b
    where b.user_id = _user_id and b.hash = _hash and b.status in ('waiting', 'ready') for update;
  if r.id is not null and r.status = 'ready' then
    update public.background_runs b set status = 'done', result = null, updated_at = now() where b.id = r.id;
    return query select 'ready'::text, r.id, r.result, r.model; return;
  end if;
  if r.id is not null and r.next_try_at > now() then return query select 'waiting'::text, r.id, null::text, null::text; return; end if;
  if (select count(*) from public.background_runs b where b.user_id = _user_id and b.created_at >= date_trunc('day', now())) >= s.per_person then
    return query select 'day'::text, null::uuid, null::text, null::text; return;
  end if;
  if (select coalesce(sum(b.attempts), 0) from public.background_runs b where b.updated_at >= date_trunc('day', now())) >= s.per_day then
    return query select 'full'::text, null::uuid, null::text, null::text; return;
  end if;
  if r.id is not null then
    update public.background_runs b set status = 'running', attempts = b.attempts + 1, updated_at = now() where b.id = r.id;
    return query select 'go'::text, r.id, null::text, null::text; return;
  end if;
  insert into public.background_runs (user_id, job, hash) values (_user_id, _job, _hash) returning id into new_id;
  return query select 'go'::text, new_id, null::text, null::text;
end; $$;

/** How it went. Not answered: it waits 5, 10, 20, 40, then 60 minutes. */
create or replace function public.background_settle(_run_id uuid, _ok boolean, _model text, _error text, _payload jsonb, _result text)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.background_runs;
begin
  select * into r from public.background_runs b where b.id = _run_id for update;
  if r.id is null then return; end if;
  if _ok then
    -- An earlier copy of the same answer, if two tabs asked at once.
    if _result is not null then
      delete from public.background_runs b where b.user_id = r.user_id and b.hash = r.hash and b.status in ('waiting', 'ready') and b.id <> r.id;
    end if;
    update public.background_runs b set status = case when _result is null then 'done' else 'ready' end,
      model = _model, error = null, payload = null, result = _result, next_try_at = null, updated_at = now() where b.id = r.id;
  elsif r.created_at < now() - interval '14 days' then
    update public.background_runs b set status = 'failed', error = _error, payload = null, next_try_at = null, updated_at = now() where b.id = r.id;
  else
    delete from public.background_runs b where b.user_id = r.user_id and b.hash = r.hash and b.status in ('waiting', 'ready') and b.id <> r.id;
    update public.background_runs b set status = 'waiting', error = _error, payload = coalesce(_payload, b.payload),
      next_try_at = now() + make_interval(mins => least(60, 5 * power(2, least(b.attempts, 8) - 1))::integer), updated_at = now() where b.id = r.id;
  end if;
end; $$;

/** The next waiting job that is due, taken by whoever asks first. One that
 *  was running when its function was cut off counts as due too. */
create or replace function public.background_take()
returns table(run_id uuid, payload jsonb)
language plpgsql security definer set search_path = ''
as $$
declare r public.background_runs;
begin
  -- Cut off in the middle, with nothing kept to try again with: the app asks.
  update public.background_runs b set status = 'failed', error = coalesce(b.error, 'cut off'), updated_at = now()
    where b.status = 'running' and b.payload is null and b.updated_at < now() - interval '10 minutes';
  select * into r from public.background_runs b
    where b.payload is not null and ((b.status = 'waiting' and b.next_try_at <= now()) or (b.status = 'running' and b.updated_at < now() - interval '10 minutes'))
    order by b.next_try_at limit 1 for update skip locked;
  if r.id is null then return; end if;
  update public.background_runs b set status = 'running', attempts = b.attempts + 1, updated_at = now() where b.id = r.id;
  return query select r.id, r.payload;
end; $$;

create or replace function public.background_model_ok(_provider text, _model text)
returns void language sql security definer set search_path = ''
as $$ update public.background_models set last_ok_at = now(), resting_until = null, last_error = null where provider = _provider and model = _model; $$;
/** `_model` null: the whole company rests. */
create or replace function public.background_model_rest(_provider text, _model text, _seconds integer, _error text)
returns void language sql security definer set search_path = ''
as $$
  update public.background_models set resting_until = now() + make_interval(secs => greatest(10, _seconds)), last_error = _error
  where provider = _provider and (_model is null or model = _model);
$$;
/** Today's choice replaces yesterday's, one company at a time: a list that
 *  could not be read leaves what was there. */
create or replace function public.background_models_save(_models jsonb, _notes text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.background_models m
    where m.provider in (select x->>'provider' from jsonb_array_elements(_models) x)
      and not exists (select 1 from jsonb_array_elements(_models) x where x->>'provider' = m.provider and x->>'model' = m.model);
  insert into public.background_models (provider, model, label, rank, score, vision)
    select x->>'provider', x->>'model', coalesce(x->>'label', ''), (x->>'rank')::integer, (x->>'score')::numeric, coalesce((x->>'vision')::boolean, false)
    from jsonb_array_elements(_models) x
  on conflict (provider, model) do update set label = excluded.label, rank = excluded.rank, score = excluded.score, vision = excluded.vision;
  update public.background_settings set picked_at = now(), pick_notes = coalesce(_notes, '') where id;
end; $$;
/** The heartbeat was here; old rows go. */
create or replace function public.background_ticked()
returns void language sql security definer set search_path = ''
as $$
  update public.background_settings set ticked_at = now() where id;
  delete from public.background_runs where (status in ('done', 'failed') and updated_at < now() - interval '30 days')
    or (status = 'ready' and updated_at < now() - interval '7 days') or created_at < now() - interval '60 days';
$$;

revoke all on function public.background_begin(uuid, text, text) from public, anon, authenticated;
revoke all on function public.background_settle(uuid, boolean, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.background_take() from public, anon, authenticated;
revoke all on function public.background_model_ok(text, text) from public, anon, authenticated;
revoke all on function public.background_model_rest(text, text, integer, text) from public, anon, authenticated;
revoke all on function public.background_models_save(jsonb, text) from public, anon, authenticated;
revoke all on function public.background_ticked() from public, anon, authenticated;
grant execute on function public.background_begin(uuid, text, text) to service_role;
grant execute on function public.background_settle(uuid, boolean, text, text, jsonb, text) to service_role;
grant execute on function public.background_take() to service_role;
grant execute on function public.background_model_ok(text, text) to service_role;
grant execute on function public.background_model_rest(text, text, integer, text) to service_role;
grant execute on function public.background_models_save(jsonb, text) to service_role;
grant execute on function public.background_ticked() to service_role;

-- ---------------------------------------------------------------------
-- The admin's page.
-- ---------------------------------------------------------------------
create or replace function public.admin_background()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'tick_token' - 'id' from public.background_settings s where s.id),
    'models', coalesce((select jsonb_agg(to_jsonb(m) order by m.rank) from public.background_models m), '[]'::jsonb),
    -- Never what a job read or wrote, and never for whom: only how it went.
    'jobs', coalesce((select jsonb_object_agg(j.job, jsonb_build_object(
        'today', j.today, 'waiting', j.waiting,
        'last_at', ok.updated_at, 'last_model', ok.model,
        'failed_at', bad.updated_at, 'failed_why', bad.error, 'failed_status', bad.status, 'next_try_at', bad.next_try_at))
      from (select r.job, count(*) filter (where r.created_at >= date_trunc('day', now())) as today,
                   count(*) filter (where r.status = 'waiting') as waiting
            from public.background_runs r group by r.job) j
      left join lateral (select r.updated_at, r.model from public.background_runs r
        where r.job = j.job and r.status in ('done', 'ready') order by r.updated_at desc limit 1) ok on true
      left join lateral (select r.updated_at, r.error, r.status, r.next_try_at from public.background_runs r
        where r.job = j.job and r.error is not null order by r.updated_at desc limit 1) bad on true), '{}'::jsonb));
end; $$;
create or replace function public.admin_background_save(_enabled boolean, _picker_model text, _per_person integer, _per_day integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if coalesce(_picker_model, '') <> '' and _picker_model !~* '^[a-z0-9~][a-z0-9._-]*/[a-z0-9._:-]+$' then
    raise exception 'Not an OpenRouter model id: %', _picker_model using errcode = '22023';
  end if;
  update public.background_settings set enabled = _enabled, picker_model = coalesce(_picker_model, ''), per_person = _per_person, per_day = _per_day where id;
end; $$;
revoke all on function public.admin_background() from public, anon;
revoke all on function public.admin_background_save(boolean, text, integer, integer) from public, anon;
grant execute on function public.admin_background() to authenticated;
grant execute on function public.admin_background_save(boolean, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- The heartbeat: every five minutes, background-tick tries what waits, and
-- once a day it chooses the models again. Needs pg_cron and pg_net; where a
-- database has neither, this part is skipped and says so.
-- ---------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  perform cron.unschedule(jobid) from cron.job where jobname = 'background-tick';
  perform cron.schedule('background-tick', '*/5 * * * *', $job$
    select net.http_post(
      url := 'https://ktzaysdkdkocqhewwtnn.supabase.co/functions/v1/background-tick',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-tick-token', s.tick_token),
      body := '{}'::jsonb)
    from public.background_settings s where s.id and s.enabled;
  $job$);
exception when others then
  raise notice 'background-tick is not scheduled: %', sqlerrm;
end $$;
