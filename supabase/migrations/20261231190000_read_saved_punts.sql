-- Agents read the punts their user saved in Pikachu (FAN-241). An agent token
-- can read no table, so this is a function, the FAN-173 pattern: the caller's
-- own row only, and only while the caller's session is live. The server reads
-- through it for browsers too, so there is one read. Saving stays a browser
-- write to the table, which agent tokens are refused.
--
-- A refusal is an error, never null: null means the user never chose, and an
-- empty list that they punt nothing.
--
-- Backward compatible: one new function; the table and its policies are unchanged.

create function public.read_saved_punts(p_league_key text, p_team_key text)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_caller_session_live()
     or not exists (
       select 1 from public.user_leagues league
        where league.owner_id = auth.uid() and league.league_key = p_league_key
     ) then
    raise exception 'not a league of a signed-in user' using errcode = '42501';
  end if;

  return (
    select punts.stat_ids from public.user_punts punts
     where punts.owner_id = auth.uid()
       and punts.league_key = p_league_key
       and punts.team_key = p_team_key
  );
end;
$$;

comment on function public.read_saved_punts(text, text) is
  'The stat ids the caller punts for a team in a league of theirs; null when they never chose (FAN-241).';

revoke all on function public.read_saved_punts(text, text)
from public, anon, authenticated, service_role, maintenance;
grant execute on function public.read_saved_punts(text, text) to authenticated;
