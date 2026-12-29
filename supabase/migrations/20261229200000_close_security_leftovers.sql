-- Low-risk leftovers from the FAN-178 security review (FAN-214).
--
-- L1: a signed-in user could insert, update or delete their own user_leagues
-- rows straight through the Data API and so claim any league key, which
-- load_request_access treats as theirs. replace_user_leagues, which writes
-- exactly the leagues the server just read from Yahoo, becomes the only writer.
--
-- L6: disconnect_yahoo() (unused since FAN-167), replace_fantasy_memberships()
-- and fantasy_memberships (superseded by user_leagues) are dropped.
--
-- Backward compatible in one merge: the running server never calls
-- disconnect_yahoo or replace_fantasy_memberships, never reads or writes
-- fantasy_memberships (production's table is empty), and writes user_leagues
-- only through replace_user_leagues, whose signature and grant are unchanged.

drop function public.disconnect_yahoo();
drop function public.replace_fantasy_memberships(jsonb);
drop table public.fantasy_memberships;

-- Runs with the owner's rights now that signed-in users can't write the table
-- themselves; it still acts only on the caller's own rows and refuses agent tokens.
create or replace function public.replace_user_leagues(p_leagues jsonb)
returns void
language plpgsql
security definer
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

revoke insert, update, delete on table public.user_leagues from authenticated;
drop policy user_leagues_owner_insert on public.user_leagues;
drop policy user_leagues_owner_update on public.user_leagues;
drop policy user_leagues_owner_delete on public.user_leagues;

-- admin_activity is written only by the admin functions, so no Data API role
-- needs its id sequence, whatever the platform's default privileges are (FAN-216).
revoke all on sequence public.admin_activity_id_seq from anon, authenticated, service_role;
