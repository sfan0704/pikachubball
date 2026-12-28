-- Owner read access to the Basketball Monster projection history (FAN-194).
-- FAN-191's tables have no policies, so nothing reads them through the Data
-- API. The report tools (FAN-195, FAN-196) read them through these two
-- functions, called by Pikachu's /mcp endpoint with the owner's agent token:
-- the FAN-173 pattern of a function allowed for an agent token, acting only on
-- the caller's own rows, while the token's session is live.
--
-- Agent tokens only: no browser screen reads the history, so a browser
-- session gets nothing either. Each call covers at most 31 days and returns at
-- most 200 snapshots or 5,000 checks, so one call can't pull the whole history.
--
-- Backward compatible: two new functions only.

-- The caller's checks from p_from (included) to p_to (excluded), oldest first.
create function public.read_projection_checks(p_from timestamptz, p_to timestamptz)
returns table (checked_at timestamptz, outcome text, snapshot_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '31 days' then
    raise exception 'range must be in order and at most 31 days' using errcode = '22023';
  end if;
  if (auth.jwt() ->> 'client_id') is null or not public.is_caller_session_live() then
    return;
  end if;

  return query
    select c.checked_at, c.outcome, c.snapshot_id
    from public.projection_checks c
    where c.owner_id = auth.uid() and c.checked_at >= p_from and c.checked_at < p_to
    order by c.checked_at
    limit 5000;
end;
$$;

-- The caller's snapshots fetched from p_from (included) to p_to (excluded),
-- oldest first, at most p_limit (1 to 200). The gzipped file is base64 text,
-- one line, so it travels as JSON without the bytea hex form's doubling.
create function public.read_projection_snapshots(
  p_from timestamptz,
  p_to timestamptz,
  p_limit integer default 200
)
returns table (
  id uuid,
  fetched_at timestamptz,
  sha256 text,
  header text,
  row_count integer,
  body_gzip_base64 text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '31 days' then
    raise exception 'range must be in order and at most 31 days' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 200 then
    raise exception 'limit must be from 1 to 200' using errcode = '22023';
  end if;
  if (auth.jwt() ->> 'client_id') is null or not public.is_caller_session_live() then
    return;
  end if;

  return query
    select s.id, s.fetched_at, s.sha256, s.header, s.row_count,
           translate(encode(s.body_gzip, 'base64'), E'\n', '')
    from public.projection_snapshots s
    where s.owner_id = auth.uid() and s.fetched_at >= p_from and s.fetched_at < p_to
    order by s.fetched_at
    limit p_limit;
end;
$$;

comment on function public.read_projection_checks(timestamptz, timestamptz) is
  'The calling agent''s user''s projection checks in a range of at most 31 days (FAN-194).';
comment on function public.read_projection_snapshots(timestamptz, timestamptz, integer) is
  'The calling agent''s user''s projection snapshots in a range of at most 31 days, at most 200 (FAN-194).';

revoke all on function public.read_projection_checks(timestamptz, timestamptz)
from public, anon, authenticated, service_role, maintenance, projections_recorder;
revoke all on function public.read_projection_snapshots(timestamptz, timestamptz, integer)
from public, anon, authenticated, service_role, maintenance, projections_recorder;
grant execute on function public.read_projection_checks(timestamptz, timestamptz) to authenticated;
grant execute on function public.read_projection_snapshots(timestamptz, timestamptz, integer) to authenticated;
