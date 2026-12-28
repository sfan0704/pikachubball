-- FAN-192: the owner's agent can also start a projections check, through the
-- check_basketball_monster_projections tool, on its own schedule (the owner's Muse, every 30
-- minutes). If a week of both shows the agent's checks missed no change, the
-- database timer and its web-request feature (FAN-178 N1) can go. Each check
-- records what started it, so the two can be compared:
--   timer - the Supabase timer (FAN-191)
--   agent - the owner's agent, through check_basketball_monster_projections
-- Checks recorded before this (timer and GitHub workflow runs) have none.
--
-- Backward compatible: a nullable column, a new table and new functions; the
-- old 10-argument record_projection_check keeps working for the app version
-- still running while this migrates, and records no starter. It is dropped
-- once nothing calls it.

alter table public.projection_checks
  add column started_by text,
  add constraint projection_checks_started_by_known
    check (started_by is null or started_by in ('timer', 'agent'));

-- Records one check and what started it. For a fetched file (p_outcome
-- 'fetched'), saves a new snapshot only when its hash differs from the
-- owner's latest one, and returns 'saved' or 'unchanged'. Any other outcome is
-- a failed fetch, recorded as is.
create function public.record_projection_check(
  p_owner_id uuid,
  p_source text,
  p_checked_at timestamptz,
  p_outcome text,
  p_duration_ms integer,
  p_byte_size integer,
  p_sha256 text,
  p_row_count integer,
  p_header text,
  p_body_gzip bytea,
  p_started_by text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  latest public.projection_snapshots%rowtype;
  matched_id uuid;
  result text;
begin
  if p_outcome <> 'fetched' then
    insert into public.projection_checks (owner_id, source, checked_at, outcome, duration_ms, byte_size, started_by)
    values (p_owner_id, p_source, p_checked_at, p_outcome, p_duration_ms, p_byte_size, p_started_by);
    return p_outcome;
  end if;

  -- Two overlapping checks must not both save the same new file.
  perform pg_advisory_xact_lock(hashtextextended('projection_snapshots:' || p_owner_id || ':' || p_source, 0));

  select * into latest
  from public.projection_snapshots
  where owner_id = p_owner_id and source = p_source
  order by fetched_at desc
  limit 1;

  if found and latest.sha256 = p_sha256 then
    matched_id := latest.id;
    result := 'unchanged';
  else
    insert into public.projection_snapshots (
      owner_id, source, fetched_at, sha256, byte_size, row_count, header, body_gzip
    ) values (
      p_owner_id, p_source, p_checked_at, p_sha256, p_byte_size, p_row_count, p_header, p_body_gzip
    )
    returning id into matched_id;
    result := 'saved';
  end if;

  insert into public.projection_checks (
    owner_id, source, checked_at, outcome, snapshot_id, duration_ms, byte_size, started_by
  ) values (
    p_owner_id, p_source, p_checked_at, result, matched_id, p_duration_ms, p_byte_size, p_started_by
  );
  return result;
end;
$$;

comment on function public.record_projection_check(uuid, text, timestamptz, text, integer, integer, text, integer, text, bytea, text) is
  'Records one projections check and what started it, saving the file only when it changed (FAN-191, FAN-192).';

-- The old signature now records through the new one, with no starter.
create or replace function public.record_projection_check(
  p_owner_id uuid,
  p_source text,
  p_checked_at timestamptz,
  p_outcome text,
  p_duration_ms integer,
  p_byte_size integer,
  p_sha256 text,
  p_row_count integer,
  p_header text,
  p_body_gzip bytea
)
returns text
language sql
security definer
set search_path = ''
as $$
  select public.record_projection_check(
    p_owner_id, p_source, p_checked_at, p_outcome, p_duration_ms, p_byte_size,
    p_sha256, p_row_count, p_header, p_body_gzip, null
  );
$$;

-- When each owner's agent last claimed a check. Server instances share
-- nothing, so this row is what stops two calls at once, on two instances,
-- from both fetching the file, and keeps repeated calls off the download link.
create table public.projection_check_claims (
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null,
  claimed_at timestamptz not null,
  primary key (owner_id, source),
  constraint projection_check_claims_source_known check (source in ('basketball-monster-daily'))
);

alter table public.projection_check_claims enable row level security;
alter table public.projection_check_claims force row level security;

-- True when the owner's agent may run a check now: none was claimed in the
-- last p_min_interval_seconds. Claiming and testing are one
-- statement, so only one of two simultaneous callers gets true.
create function public.claim_agent_projection_check(
  p_owner_id uuid,
  p_source text,
  p_min_interval_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimed boolean;
begin
  if p_min_interval_seconds is null or p_min_interval_seconds not between 60 and 86400 then
    raise exception 'p_min_interval_seconds must be between 60 and 86400';
  end if;
  insert into public.projection_check_claims as claim (owner_id, source, claimed_at)
  values (p_owner_id, p_source, now())
  on conflict (owner_id, source) do update
    set claimed_at = excluded.claimed_at
    where claim.claimed_at <= excluded.claimed_at - make_interval(secs => p_min_interval_seconds)
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

comment on function public.claim_agent_projection_check(uuid, text, integer) is
  'Claims the next agent-started projections check, at most one per interval across all server instances (FAN-192).';

revoke all on table public.projection_check_claims
from public, anon, authenticated, service_role, maintenance, projections_recorder;
-- The schema dump's locks need SELECT; forced RLS means it reads nothing.
grant select on table public.projection_check_claims to maintenance;

revoke all on function
  public.record_projection_check(uuid, text, timestamptz, text, integer, integer, text, integer, text, bytea, text),
  public.claim_agent_projection_check(uuid, text, integer)
from public, anon, authenticated, service_role, maintenance, projections_recorder;
grant execute on function
  public.record_projection_check(uuid, text, timestamptz, text, integer, integer, text, integer, text, bytea, text),
  public.claim_agent_projection_check(uuid, text, integer)
to projections_recorder;
