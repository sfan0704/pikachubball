-- The categories a user punts, per league and team (FAN-229), so the Report
-- screen ranks the same way on every device. No row means the user never
-- chose; an empty list means they chose to punt nothing.
--
-- Backward compatible: a new table that no deployed code reads.

create table public.user_punts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  league_key text not null,
  team_key text not null,
  stat_ids text[] not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, league_key, team_key),
  check (length(league_key) between 3 and 128),
  constraint user_punts_team_in_league check (
    starts_with(team_key, league_key || '.t.')
    and substr(team_key, length(league_key || '.t.') + 1) ~ '^[0-9]{1,3}$'
  ),
  -- Yahoo stat ids. Joined to one text, a null element reads as 'null' and fails.
  constraint user_punts_stat_ids check (
    cardinality(stat_ids) <= 40
    and array_to_string(stat_ids, ',', 'null') ~ '^([0-9]{1,9}(,[0-9]{1,9})*)?$'
  )
);

alter table public.user_punts enable row level security;
alter table public.user_punts force row level security;

-- The owner, only from a browser session, and only for a league they are in,
-- which also bounds how many rows one user can write.
create policy user_punts_owner_select on public.user_punts
  for select to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
create policy user_punts_owner_insert on public.user_punts
  for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and (select auth.jwt() ->> 'client_id') is null
    and exists (
      select 1 from public.user_leagues league
       where league.owner_id = user_punts.owner_id and league.league_key = user_punts.league_key
    )
  );
create policy user_punts_owner_update on public.user_punts
  for update to authenticated
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null)
  with check (
    (select auth.uid()) = owner_id
    and (select auth.jwt() ->> 'client_id') is null
    and exists (
      select 1 from public.user_leagues league
       where league.owner_id = user_punts.owner_id and league.league_key = user_punts.league_key
    )
  );

create trigger user_punts_touch_updated_at
  before update on public.user_punts
  for each row execute function public.touch_updated_at();

-- No delete: rows go with the account.
revoke all on table public.user_punts from public, anon, authenticated, service_role, maintenance;
grant select, insert, update on table public.user_punts to authenticated;
grant select on table public.user_punts to maintenance;
