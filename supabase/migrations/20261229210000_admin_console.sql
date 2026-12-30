-- What the admin console needs from the database (FAN-210).
--
-- 1. admin_list_people() returns each account's stored leagues with its team
--    (`leagues`, [{league_key, team_key}]) instead of league keys alone, so the
--    console can put each person's fantasy nickname, read live from Yahoo, next
--    to their name. Team keys are Yahoo ids, no names; nothing new is stored.
-- 2. is_app_admin(): whether the caller may use the admin functions, so the
--    Account menu shows Admin only to the admin. It answers for the caller
--    only, with the same three conditions as require_app_admin().
--
-- Backward compatible: no running code calls admin_list_people (FAN-209 added
-- it for this console), and is_app_admin is new.

drop function public.admin_list_people();

-- Every account, newest first: profile name and email live from the account,
-- the person's grants, how many agents they have connected (Supabase Auth's
-- own consent records, auth.oauth_consents) and their stored leagues with
-- their team in each, for the console's league filter and nicknames. No
-- tokens, no league names.
create function public.admin_list_people()
returns table (
  user_id uuid,
  profile_name text,
  email text,
  signed_up_at timestamptz,
  access jsonb,
  connected_agents integer,
  leagues jsonb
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
        select jsonb_agg(jsonb_build_object(
          'league_key', league.league_key,
          'team_key', league.team_key
        ) order by league.league_key)
        from public.user_leagues league
        where league.owner_id = account.id
      ), '[]'::jsonb)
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

-- True when the caller's session is live, it is a browser session (no
-- client_id) and the caller is in app_admins; false otherwise. Never raises,
-- and says nothing about anyone else.
create function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_caller_session_live()
     and (auth.jwt() ->> 'client_id') is null
     and exists (select 1 from public.app_admins admin where admin.user_id = auth.uid());
$$;

revoke all on function public.admin_list_people(), public.is_app_admin()
from public, anon, authenticated, service_role, maintenance;
grant execute on function public.admin_list_people(), public.is_app_admin() to authenticated;
