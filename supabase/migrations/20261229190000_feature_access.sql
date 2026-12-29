-- Invite-only feature access and the owner's admin functions (FAN-209, design
-- FAN-208). Three tables that no role reads or writes through the Data API (no
-- policies), the admin guard, five admin functions, and `features` in
-- load_request_access.
--
-- Nothing changes who can use the agent tools yet: /mcp starts checking
-- `features` in FAN-211, after the console (FAN-210) is live and the owner has
-- granted the people already connected.
--
-- No migration names the admin: app_admins is written only by SQL in the
-- Supabase dashboard (docs/runbooks/admin-access.md), so neither this public
-- repository nor the server can make anyone an admin.
--
-- Backward compatible: new tables and functions, and one new key in
-- load_request_access's answer, which the running server's schema ignores.

-- Tables.

create table public.feature_access (
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null check (feature in ('agent_connector')),
  source text not null default 'admin' check (source in ('admin')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  note text check (char_length(note) <= 200),
  primary key (user_id, feature)
);

comment on table public.feature_access is
  'One row per person per feature they may use; ends_at null means no end (FAN-208).';

create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

comment on table public.app_admins is
  'The accounts allowed to use the admin functions; written only by the admin-access runbook.';

-- Either id becomes null when that account is deleted (Delete my data), so the
-- log keeps only dates and actions for it.
create table public.admin_activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (action in ('grant', 'change_end', 'revoke')),
  user_id uuid references auth.users (id) on delete set null,
  feature text not null,
  ends_at timestamptz
);

create index admin_activity_at_idx on public.admin_activity (at desc, id desc);
create index admin_activity_actor_id_idx on public.admin_activity (actor_id);
create index admin_activity_user_id_idx on public.admin_activity (user_id);
create index feature_access_granted_by_idx on public.feature_access (granted_by);

comment on table public.admin_activity is
  'Append-only record of every admin change, written in the same transaction as the change.';

-- Append-only: the only change allowed is nulling the id of an account that
-- has been deleted, which the foreign keys' on delete set null does.
create function public.admin_activity_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.id = old.id and new.at = old.at and new.action = old.action
     and new.feature = old.feature and new.ends_at is not distinct from old.ends_at
     and (new.actor_id is not distinct from old.actor_id
          or (new.actor_id is null and not exists (select 1 from auth.users account where account.id = old.actor_id)))
     and (new.user_id is not distinct from old.user_id
          or (new.user_id is null and not exists (select 1 from auth.users account where account.id = old.user_id))) then
    return new;
  end if;
  raise exception 'admin_activity is append-only' using errcode = '42501';
end;
$$;

create trigger admin_activity_append_only
before update or delete on public.admin_activity
for each row execute function public.admin_activity_append_only();

create function public.admin_activity_no_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'admin_activity is append-only' using errcode = '42501';
end;
$$;

create trigger admin_activity_no_truncate
before truncate on public.admin_activity
for each statement execute function public.admin_activity_no_truncate();

alter table public.feature_access enable row level security;
alter table public.feature_access force row level security;
alter table public.app_admins enable row level security;
alter table public.app_admins force row level security;
alter table public.admin_activity enable row level security;
alter table public.admin_activity force row level security;

-- The guard every admin function starts with.

-- Raises 42501 unless the caller's session is live, it is a browser session
-- (an agent token carries client_id) and the caller is in app_admins.
create function public.require_app_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_caller_session_live()
     or (auth.jwt() ->> 'client_id') is not null
     or not exists (select 1 from public.app_admins admin where admin.user_id = auth.uid()) then
    raise exception 'admin only' using errcode = '42501';
  end if;
end;
$$;

-- Admin functions.

-- Every account, newest first: profile name and email live from the account,
-- the person's grants, how many agents they have connected (Supabase Auth's
-- own consent records, auth.oauth_consents) and their stored league keys for
-- the console's league filter. No tokens, no league names.
create function public.admin_list_people()
returns table (
  user_id uuid,
  profile_name text,
  email text,
  signed_up_at timestamptz,
  access jsonb,
  connected_agents integer,
  league_keys text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();

  return query
    select
      account.id,
      identity.identity_data ->> 'name',
      account.email::text,
      account.created_at,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'feature', grant_row.feature,
          'source', grant_row.source,
          'starts_at', grant_row.starts_at,
          'ends_at', grant_row.ends_at,
          'granted_at', grant_row.granted_at,
          'note', grant_row.note
        ) order by grant_row.feature)
        from public.feature_access grant_row
        where grant_row.user_id = account.id
      ), '[]'::jsonb),
      (
        select count(distinct consent.client_id)::integer
        from auth.oauth_consents consent
        where consent.user_id = account.id and consent.revoked_at is null
      ),
      coalesce((
        select array_agg(league.league_key order by league.league_key)
        from public.user_leagues league
        where league.owner_id = account.id
      ), array[]::text[])
    from auth.users account
    left join lateral (
      select candidate.identity_data
      from auth.identities candidate
      where candidate.user_id = account.id
        and candidate.provider = 'custom:yahoo'
        and candidate.identity_data ->> 'iss' = 'https://api.login.yahoo.com'
      order by candidate.created_at
      limit 1
    ) identity on true
    order by account.created_at desc, account.id;
end;
$$;

-- Grants a feature to 1 to 30 existing accounts, or updates their end date and
-- note when they already have it. One activity row per account. Returns how
-- many accounts it covered.
create function public.admin_grant_access(
  p_feature text,
  p_user_ids uuid[],
  p_ends_at timestamptz,
  p_note text
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_count integer := coalesce(cardinality(p_user_ids), 0);
begin
  perform public.require_app_admin();

  if p_feature is distinct from 'agent_connector' then
    raise exception 'unknown feature' using errcode = '22023';
  end if;
  if account_count not between 1 and 30
     or array_position(p_user_ids, null) is not null
     or (select count(distinct id) from unnest(p_user_ids) id) <> account_count then
    raise exception 'grant 1 to 30 different accounts' using errcode = '22023';
  end if;
  if p_ends_at is not null and p_ends_at <= now() then
    raise exception 'end date must be in the future' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 200 then
    raise exception 'note is at most 200 characters' using errcode = '22023';
  end if;
  if (select count(*) from auth.users account where account.id = any(p_user_ids)) <> account_count then
    raise exception 'only signed-in accounts can be granted' using errcode = '22023';
  end if;

  insert into public.feature_access (user_id, feature, source, ends_at, granted_by, note)
  select id, p_feature, 'admin', p_ends_at, auth.uid(), nullif(p_note, '')
  from unnest(p_user_ids) id
  on conflict (user_id, feature) do update set
    ends_at = excluded.ends_at,
    granted_by = excluded.granted_by,
    granted_at = now(),
    note = excluded.note;

  insert into public.admin_activity (actor_id, action, user_id, feature, ends_at)
  select auth.uid(), 'grant', id, p_feature, p_ends_at
  from unnest(p_user_ids) id;

  return account_count;
end;
$$;

-- Changes when one person's grant ends (null = no end). One activity row.
create function public.admin_change_access_end(
  p_feature text,
  p_user_id uuid,
  p_ends_at timestamptz
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();

  if p_ends_at is not null and p_ends_at <= now() then
    raise exception 'end date must be in the future' using errcode = '22023';
  end if;

  update public.feature_access set ends_at = p_ends_at
  where user_id = p_user_id and feature = p_feature;
  if not found then
    raise exception 'no such grant' using errcode = 'P0002';
  end if;

  insert into public.admin_activity (actor_id, action, user_id, feature, ends_at)
  values (auth.uid(), 'change_end', p_user_id, p_feature, p_ends_at);
end;
$$;

-- Removes one person's grant. Refuses the caller's own, so one wrong click
-- can't lock the admin out; that goes through the runbook. One activity row.
create function public.admin_revoke_access(p_feature text, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();

  if p_user_id = auth.uid() then
    raise exception 'revoke your own access with the runbook' using errcode = '22023';
  end if;

  delete from public.feature_access where user_id = p_user_id and feature = p_feature;
  if not found then
    raise exception 'no such grant' using errcode = 'P0002';
  end if;

  insert into public.admin_activity (actor_id, action, user_id, feature, ends_at)
  values (auth.uid(), 'revoke', p_user_id, p_feature, null);
end;
$$;

-- The latest admin changes, newest first, at most 100.
create function public.admin_list_activity(p_limit integer default 100)
returns table (
  at timestamptz,
  action text,
  actor_id uuid,
  user_id uuid,
  feature text,
  ends_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();

  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'limit must be from 1 to 100' using errcode = '22023';
  end if;

  return query
    select entry.at, entry.action, entry.actor_id, entry.user_id, entry.feature, entry.ends_at
    from public.admin_activity entry
    order by entry.at desc, entry.id desc
    limit p_limit;
end;
$$;

-- load_request_access, as in 20261227000000, plus `features`: the features the
-- caller has right now (started, and not ended), for the caller only.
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
    end,
    'features', coalesce((
      select jsonb_agg(access.feature order by access.feature)
        from public.feature_access access
       where access.user_id = caller_id
         and access.starts_at <= now()
         and (access.ends_at is null or access.ends_at > now())
    ), '[]'::jsonb)
  );
end;
$$;

-- Privileges: nothing by default, then exactly what each role needs.

revoke all on table public.feature_access, public.app_admins, public.admin_activity
from public, anon, authenticated, service_role, maintenance;
-- The weekly schema dump locks every table; row security still shows it no rows.
grant select on table public.feature_access, public.app_admins, public.admin_activity to maintenance;

revoke all on function public.require_app_admin()
from public, anon, authenticated, service_role, maintenance;
revoke all on function public.admin_activity_append_only()
from public, anon, authenticated, service_role, maintenance;
revoke all on function public.admin_activity_no_truncate()
from public, anon, authenticated, service_role, maintenance;

revoke all on function
  public.admin_list_people(),
  public.admin_grant_access(text, uuid[], timestamptz, text),
  public.admin_change_access_end(text, uuid, timestamptz),
  public.admin_revoke_access(text, uuid),
  public.admin_list_activity(integer)
from public, anon, authenticated, service_role, maintenance;
grant execute on function
  public.admin_list_people(),
  public.admin_grant_access(text, uuid[], timestamptz, text),
  public.admin_change_access_end(text, uuid, timestamptz),
  public.admin_revoke_access(text, uuid),
  public.admin_list_activity(integer)
to authenticated;
