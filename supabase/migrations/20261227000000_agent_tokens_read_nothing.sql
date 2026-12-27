-- Agent sign-in (FAN-173). Supabase Auth's OAuth 2.1 server issues each agent
-- a token for its user, and such a token otherwise has a browser session's
-- rights in the Data API. Every OAuth-issued token carries a `client_id` claim
-- and browser sessions carry none, so every table policy and every function a
-- signed-in user can call now also requires `client_id` to be absent. An agent
-- token taken straight to the Data API reads and writes nothing.
--
-- The two exceptions are what Pikachu's own /mcp endpoint does with an agent
-- token: load_request_access (the request's session check, league check and
-- encrypted tokens) and rotate_yahoo_tokens (saving a Yahoo refresh). Both act
-- only on the caller's own row.
--
-- Backward compatible: browser sessions keep exactly the rights they had, and
-- every function keeps its signature and grants.

-- Table policies: the owner, and only from a browser session.

alter policy yahoo_connections_owner_select on public.yahoo_connections
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy yahoo_connections_owner_insert on public.yahoo_connections
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy yahoo_connections_owner_update on public.yahoo_connections
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy yahoo_connections_owner_delete on public.yahoo_connections
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);

alter policy fantasy_memberships_owner_select on public.fantasy_memberships
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy fantasy_memberships_owner_insert on public.fantasy_memberships
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy fantasy_memberships_owner_update on public.fantasy_memberships
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy fantasy_memberships_owner_delete on public.fantasy_memberships
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);

alter policy user_leagues_owner_select on public.user_leagues
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy user_leagues_owner_insert on public.user_leagues
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy user_leagues_owner_update on public.user_leagues
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy user_leagues_owner_delete on public.user_leagues
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);

alter policy user_preferences_owner_select on public.user_preferences
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy user_preferences_owner_insert on public.user_preferences
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy user_preferences_owner_update on public.user_preferences
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);
alter policy user_preferences_owner_delete on public.user_preferences
  using ((select auth.uid()) = owner_id and (select auth.jwt() ->> 'client_id') is null);

-- Functions a browser session calls: refused for agent tokens.

create or replace function public.upsert_yahoo_connection(
  p_yahoo_guid text,
  p_display_name text,
  p_email text,
  p_access_token_ciphertext text,
  p_refresh_token_ciphertext text,
  p_token_expires_at bigint,
  p_encryption_key_version smallint
) returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  next_version bigint;
begin
  if auth.uid() is null or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  insert into public.yahoo_connections (
    owner_id, yahoo_guid, display_name, email,
    access_token_ciphertext, refresh_token_ciphertext,
    token_expires_at, encryption_key_version
  ) values (
    auth.uid(), p_yahoo_guid, p_display_name, p_email,
    p_access_token_ciphertext, p_refresh_token_ciphertext,
    p_token_expires_at, p_encryption_key_version
  )
  on conflict (owner_id) do update set
    yahoo_guid = excluded.yahoo_guid,
    display_name = excluded.display_name,
    email = excluded.email,
    access_token_ciphertext = excluded.access_token_ciphertext,
    refresh_token_ciphertext = excluded.refresh_token_ciphertext,
    token_expires_at = excluded.token_expires_at,
    token_version = public.yahoo_connections.token_version + 1,
    encryption_key_version = excluded.encryption_key_version,
    updated_at = now()
  returning token_version into next_version;

  return next_version;
end;
$$;

create or replace function public.replace_fantasy_memberships(p_memberships jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or (auth.jwt() ->> 'client_id') is not null
     or jsonb_typeof(p_memberships) <> 'array' then
    raise exception 'invalid membership replacement' using errcode = '42501';
  end if;

  delete from public.fantasy_memberships where owner_id = auth.uid();
  insert into public.fantasy_memberships (owner_id, league_key, team_key)
  select auth.uid(), item->>'league_key', item->>'team_key'
  from jsonb_array_elements(p_memberships) item;
end;
$$;

create or replace function public.replace_user_leagues(p_leagues jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or (auth.jwt() ->> 'client_id') is not null
     or jsonb_typeof(p_leagues) <> 'array' then
    raise exception 'invalid league replacement' using errcode = '42501';
  end if;

  delete from public.user_leagues where owner_id = auth.uid();
  insert into public.user_leagues (owner_id, league_key, team_key, season, name, status, is_finished)
  select
    auth.uid(),
    item->>'league_key',
    item->>'team_key',
    (item->>'season')::integer,
    item->>'name',
    league.status,
    league.status = 'finished'
  from jsonb_array_elements(p_leagues) item
  cross join lateral (
    select coalesce(
      item->>'status',
      case when coalesce((item->>'is_finished')::boolean, false) then 'finished' else 'active' end
    ) as status
  ) league;
end;
$$;

create or replace function public.disconnect_yahoo()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  delete from public.yahoo_connections where owner_id = auth.uid();
  delete from public.fantasy_memberships where owner_id = auth.uid();
  delete from public.user_leagues where owner_id = auth.uid();
end;
$$;

-- An agent token must never delete its user: only the browser's Delete my data does.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  delete from auth.users where id = auth.uid();
end;
$$;

-- The browser's session check. An agent token is never a browser session.
create or replace function public.is_current_session_active()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  session_claim text := auth.jwt() ->> 'session_id';
begin
  if caller_id is null or session_claim is null or (auth.jwt() ->> 'client_id') is not null
     or session_claim !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  -- auth.sessions.id is the primary key; this does not scan other users' sessions.
  return exists (
    select 1 from auth.sessions
    where id = session_claim::uuid and user_id = caller_id
  );
end;
$$;

-- The two functions an agent token may use.

-- Whether the caller's signed session_id names a live session of theirs, browser
-- or agent alike. Supabase keeps an auth.sessions row per agent sign-in and
-- deletes it when the user disconnects the agent. Only the two functions below
-- call it; no role may call it directly.
create function public.is_caller_session_live()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  session_claim text := auth.jwt() ->> 'session_id';
begin
  if caller_id is null or session_claim is null
     or session_claim !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (
    select 1 from auth.sessions
    where id = session_claim::uuid and user_id = caller_id
  );
end;
$$;

revoke all on function public.is_caller_session_live()
from public, anon, authenticated, service_role, maintenance;

-- Now runs with the owner's rights, because the table's policies refuse agent
-- tokens. It still writes only the caller's own row, and only when the version
-- it read is current, as before; and now only from a live session, so a
-- disconnected agent's unexpired token can't overwrite the stored tokens.
create or replace function public.rotate_yahoo_tokens(
  p_expected_version bigint,
  p_access_token_ciphertext text,
  p_refresh_token_ciphertext text,
  p_token_expires_at bigint,
  p_encryption_key_version smallint
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_caller_session_live() then
    return false;
  end if;

  update public.yahoo_connections set
    access_token_ciphertext = p_access_token_ciphertext,
    refresh_token_ciphertext = p_refresh_token_ciphertext,
    token_expires_at = p_token_expires_at,
    token_version = token_version + 1,
    encryption_key_version = p_encryption_key_version,
    updated_at = now()
  where owner_id = auth.uid() and token_version = p_expected_version;
  return found;
end;
$$;

-- Unchanged for browser sessions. For an agent token it checks the token's
-- own session the same way, instead of through is_current_session_active,
-- which now refuses agent tokens.
create or replace function public.load_request_access(p_league_key text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  identity_row record;
  connection_row record;
begin
  if not public.is_caller_session_live() then
    return jsonb_build_object('active', false);
  end if;

  -- Mirrors enforce_verified_yahoo_guid: the custom:yahoo identity Yahoo issued.
  select identity.identity_data->>'sub' as yahoo_guid,
         identity.identity_data->>'name' as display_name
    into identity_row
    from auth.identities identity
   where identity.user_id = caller_id
     and identity.provider = 'custom:yahoo'
     and identity.identity_data->>'iss' = 'https://api.login.yahoo.com'
   order by identity.created_at
   limit 1;

  select connection.access_token_ciphertext,
         connection.refresh_token_ciphertext,
         connection.token_expires_at,
         connection.token_version
    into connection_row
    from public.yahoo_connections connection
   where connection.owner_id = caller_id;

  return jsonb_build_object(
    'active', true,
    'yahoo_guid', identity_row.yahoo_guid,
    'display_name', identity_row.display_name,
    'owns_league', case
      when p_league_key is null then null
      else exists (
        select 1 from public.user_leagues league
         where league.owner_id = caller_id and league.league_key = p_league_key
      )
    end,
    'connection', case
      when connection_row.token_version is null then null
      else jsonb_build_object(
        'access_token_ciphertext', connection_row.access_token_ciphertext,
        'refresh_token_ciphertext', connection_row.refresh_token_ciphertext,
        'token_expires_at', connection_row.token_expires_at,
        'token_version', connection_row.token_version
      )
    end
  );
end;
$$;
