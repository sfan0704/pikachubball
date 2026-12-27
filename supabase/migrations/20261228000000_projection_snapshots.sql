-- Basketball Monster projection snapshots (FAN-191, discovery FAN-192). A
-- scheduled check fetches the owner's daily projections file; every check is
-- recorded, and the file itself only when its content changed since the last
-- saved snapshot. The data is the owner's personal copy: no other user, agent
-- token or the Data API reads it, and no user can write it.
--
-- Writes come only from the `projections_recorder` role, which can run
-- record_projection_check() and nothing else: it reads no table directly. It
-- can't sign in until it is given a password (docs/runbooks/projection-snapshots.md).
--
-- Backward compatible: new tables, role and function only.

do $$
begin
  if not exists (select from pg_roles where rolname = 'projections_recorder') then
    create role projections_recorder nologin noinherit;
  end if;
end
$$;

-- The database owner can act as it (the access-rule tests use this).
grant projections_recorder to postgres;
grant usage on schema public to projections_recorder;

create table public.projection_snapshots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null,
  fetched_at timestamptz not null,
  sha256 text not null,
  byte_size integer not null,
  row_count integer not null,
  header text not null,
  body_gzip bytea not null,
  constraint projection_snapshots_source_known check (source in ('basketball-monster-daily')),
  constraint projection_snapshots_sha256_hex check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint projection_snapshots_byte_size check (byte_size between 1 and 5242880),
  constraint projection_snapshots_row_count check (row_count >= 0),
  constraint projection_snapshots_header_length check (length(header) between 1 and 8000),
  constraint projection_snapshots_body_size check (octet_length(body_gzip) between 1 and 5242880)
);

create index projection_snapshots_latest
  on public.projection_snapshots (owner_id, source, fetched_at desc);

create table public.projection_checks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null,
  checked_at timestamptz not null,
  outcome text not null,
  snapshot_id uuid references public.projection_snapshots(id) on delete cascade,
  duration_ms integer not null,
  byte_size integer,
  constraint projection_checks_source_known check (source in ('basketball-monster-daily')),
  constraint projection_checks_outcome_known check (
    outcome in ('saved', 'unchanged', 'link_rejected', 'unavailable', 'format_rejected')
  ),
  -- A fetched file always points at the snapshot it matched or created; a
  -- failed fetch points at nothing.
  constraint projection_checks_snapshot_matches_outcome check (
    (outcome in ('saved', 'unchanged')) = (snapshot_id is not null)
  ),
  constraint projection_checks_duration check (duration_ms between 0 and 600000),
  constraint projection_checks_byte_size check (byte_size is null or byte_size between 0 and 5242880)
);

create index projection_checks_by_time
  on public.projection_checks (owner_id, source, checked_at desc);
create index projection_checks_snapshot on public.projection_checks (snapshot_id);

-- No policies: no signed-in user or agent reads or writes these rows through
-- the Data API. Forced so maintenance's SELECT (needed for the schema dump's
-- locks) reads nothing either.
alter table public.projection_snapshots enable row level security;
alter table public.projection_snapshots force row level security;
alter table public.projection_checks enable row level security;
alter table public.projection_checks force row level security;

-- Records one check. For a fetched file (p_outcome 'fetched'), saves a new
-- snapshot only when its hash differs from the owner's latest one, and returns
-- 'saved' or 'unchanged'. Any other outcome is a failed fetch, recorded as is.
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
  p_body_gzip bytea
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
    insert into public.projection_checks (owner_id, source, checked_at, outcome, duration_ms, byte_size)
    values (p_owner_id, p_source, p_checked_at, p_outcome, p_duration_ms, p_byte_size);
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
    owner_id, source, checked_at, outcome, snapshot_id, duration_ms, byte_size
  ) values (
    p_owner_id, p_source, p_checked_at, result, matched_id, p_duration_ms, p_byte_size
  );
  return result;
end;
$$;

comment on function public.record_projection_check(uuid, text, timestamptz, text, integer, integer, text, integer, text, bytea) is
  'Records one scheduled projections check, saving the file only when it changed (FAN-191).';

-- Privileges: nothing by default, then exactly what each role needs.

revoke all on table public.projection_snapshots, public.projection_checks
from public, anon, authenticated, service_role, maintenance, projections_recorder;
grant select on table public.projection_snapshots, public.projection_checks to maintenance;

revoke all on function
  public.record_projection_check(uuid, text, timestamptz, text, integer, integer, text, integer, text, bytea)
from public, anon, authenticated, service_role, maintenance, projections_recorder;
grant execute on function
  public.record_projection_check(uuid, text, timestamptz, text, integer, integer, text, integer, text, bytea)
to projections_recorder;
