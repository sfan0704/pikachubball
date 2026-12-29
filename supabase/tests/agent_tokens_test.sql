-- FAN-173: an agent token (one with a client_id claim, which Supabase's OAuth
-- server adds to every token it issues) reads and writes no table directly and
-- can call only load_request_access and rotate_yahoo_tokens, for its own user,
-- while its session is live. Browser sessions keep their rights.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(41);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', '23f99d06-30ff-4767-8c41-21510b7fd5d0', 'authenticated', 'authenticated', 'a@example.test', '', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'd86688b2-0b07-4ddc-955b-655d600312ff', 'authenticated', 'authenticated', 'b@example.test', '', now(), now());
insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at) values
  ('guid-a', '23f99d06-30ff-4767-8c41-21510b7fd5d0', '{"sub":"guid-a","iss":"https://api.login.yahoo.com","name":"Manager A"}', 'custom:yahoo', now(), now()),
  ('guid-b', 'd86688b2-0b07-4ddc-955b-655d600312ff', '{"sub":"guid-b","iss":"https://api.login.yahoo.com"}', 'custom:yahoo', now(), now());
-- A's browser session, A's agent session, B's agent session.
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('5161f00d-25bf-4cd8-92c6-0f3c325af11b', '23f99d06-30ff-4767-8c41-21510b7fd5d0', now(), now()),
  ('a1a1a1a1-0000-4000-8000-000000000001', '23f99d06-30ff-4767-8c41-21510b7fd5d0', now(), now()),
  ('b2b2b2b2-0000-4000-8000-000000000002', 'd86688b2-0b07-4ddc-955b-655d600312ff', now(), now());

insert into public.yahoo_connections (
  owner_id, yahoo_guid, display_name, email, access_token_ciphertext,
  refresh_token_ciphertext, token_expires_at, token_version, encryption_key_version
) values
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', 'guid-a', 'Manager A', null, 'v1.a.access', 'v1.a.refresh', 1800000000, 3, 1),
  ('d86688b2-0b07-4ddc-955b-655d600312ff', 'guid-b', null, null, 'v1.b.access', 'v1.b.refresh', 1800000000, 1, 1);
insert into public.user_leagues (owner_id, league_key, team_key, name, status) values
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.1', 'League One', 'active'),
  ('d86688b2-0b07-4ddc-955b-655d600312ff', '466.l.2', '466.l.2.t.1', 'League Two', 'active');
insert into public.fantasy_memberships (owner_id, league_key, team_key) values
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.1');
insert into public.user_preferences (owner_id, selected_league_key) values
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1');

select ok(
  not has_function_privilege('authenticated', 'public.is_caller_session_live()', 'execute'),
  'the shared session check is not callable on its own'
);

-- Every policy names client_id, and every function a signed-in user may call
-- is one this file covers, so a new table or function can't be missed silently.
select is_empty(
  $$select policyname from pg_policies
     where schemaname = 'public'
       and coalesce(qual, '') || coalesce(with_check, '') not like '%client_id%'$$,
  'every table policy refuses agent tokens'
);
select set_eq(
  $$select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')$$,
  array[
    'upsert_yahoo_connection', 'rotate_yahoo_tokens', 'replace_fantasy_memberships',
    'replace_user_leagues', 'disconnect_yahoo', 'delete_my_account',
    'is_current_session_active', 'load_request_access',
    'read_projection_checks', 'read_projection_snapshots',
    'admin_list_people', 'admin_grant_access', 'admin_change_access_end',
    'admin_revoke_access', 'admin_list_activity', 'is_app_admin'
  ],
  'signed-in users can call exactly the functions covered here, in projection_history_read_test, feature_access_test and admin_console_test'
);

-- A's agent token.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);

select is_empty($$select 1 from public.yahoo_connections$$, 'an agent reads no Yahoo connection, not even its user''s');
select is_empty($$select 1 from public.user_leagues$$, 'an agent reads no leagues');
select is_empty($$select 1 from public.fantasy_memberships$$, 'an agent reads no memberships');
select is_empty($$select 1 from public.user_preferences$$, 'an agent reads no preferences');

select throws_ok(
  $$insert into public.user_preferences (owner_id) values ('23f99d06-30ff-4767-8c41-21510b7fd5d0')
    on conflict do nothing$$,
  '42501', null, 'an agent cannot insert preferences'
);
select throws_ok(
  $$insert into public.user_leagues (owner_id, league_key, team_key, name, status)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.9', '466.l.9.t.1', 'Forged', 'active')$$,
  '42501', null, 'an agent cannot insert leagues'
);
select throws_ok(
  $$insert into public.fantasy_memberships (owner_id, league_key, team_key)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.9', '466.l.9.t.1')$$,
  '42501', null, 'an agent cannot insert memberships'
);
select throws_ok(
  $$insert into public.yahoo_connections (owner_id, yahoo_guid, access_token_ciphertext,
      refresh_token_ciphertext, token_expires_at, encryption_key_version)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', 'guid-a', 'x', 'x', 1, 1)$$,
  '42501', null, 'an agent cannot insert a Yahoo connection'
);
select is_empty(
  $$update public.yahoo_connections set display_name = 'forged' returning 1$$,
  'an agent updates no Yahoo connection'
);
select is_empty($$update public.user_leagues set name = 'forged' returning 1$$, 'an agent updates no league');
select is_empty($$update public.user_preferences set display = '{}' returning 1$$, 'an agent updates no preferences');
select is_empty($$update public.fantasy_memberships set team_key = '466.l.1.t.9' returning 1$$, 'an agent updates no membership');
select is_empty($$delete from public.yahoo_connections returning 1$$, 'an agent deletes no Yahoo connection');
select is_empty($$delete from public.user_leagues returning 1$$, 'an agent deletes no league');
select is_empty($$delete from public.user_preferences returning 1$$, 'an agent deletes no preferences');
select is_empty($$delete from public.fantasy_memberships returning 1$$, 'an agent deletes no membership');

select throws_ok(
  $$select public.upsert_yahoo_connection('guid-a', null, null, 'x', 'x', 1::bigint, 1::smallint)$$,
  '42501', null, 'an agent cannot replace the Yahoo connection'
);
select throws_ok(
  $$select public.replace_user_leagues('[]'::jsonb)$$,
  '42501', null, 'an agent cannot replace the leagues'
);
select throws_ok(
  $$select public.replace_fantasy_memberships('[]'::jsonb)$$,
  '42501', null, 'an agent cannot replace the memberships'
);
select throws_ok($$select public.disconnect_yahoo()$$, '42501', null, 'an agent cannot disconnect Yahoo');
select throws_ok($$select public.delete_my_account()$$, '42501', null, 'an agent cannot delete its user');
select ok(not public.is_current_session_active(), 'an agent session is never a browser session');
select throws_ok($$select public.is_caller_session_live()$$, '42501', null, 'an agent cannot call the shared session check');

select is(
  public.load_request_access('466.l.1'),
  jsonb_build_object(
    'active', true, 'yahoo_guid', 'guid-a', 'display_name', 'Manager A', 'owns_league', true,
    'connection', jsonb_build_object(
      'access_token_ciphertext', 'v1.a.access', 'refresh_token_ciphertext', 'v1.a.refresh',
      'token_expires_at', 1800000000, 'token_version', 3
    ),
    'features', '[]'::jsonb
  ),
  'an agent gets its own user''s access in one call'
);
select is(public.load_request_access('466.l.2') ->> 'owns_league', 'false', 'an agent does not own another user''s league');
select ok(
  public.rotate_yahoo_tokens(3::bigint, 'v1.a.access2', 'v1.a.refresh2', 1800003600::bigint, 1::smallint),
  'an agent can save its user''s Yahoo refresh'
);
select ok(
  not public.rotate_yahoo_tokens(3::bigint, 'stale', 'stale', 1800007200::bigint, 1::smallint),
  'a stale version still cannot overwrite a rotation'
);

-- B's agent can't reach A's rows, through any path.
select set_config('request.jwt.claims', '{"sub":"d86688b2-0b07-4ddc-955b-655d600312ff","role":"authenticated","session_id":"b2b2b2b2-0000-4000-8000-000000000002","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is(public.load_request_access('466.l.1') ->> 'owns_league', 'false', 'B''s agent does not own A''s league');
select is(
  public.load_request_access(null) #>> '{connection,access_token_ciphertext}',
  'v1.b.access',
  'B''s agent gets only B''s tokens'
);
select ok(
  public.rotate_yahoo_tokens(1::bigint, 'v1.b.access2', 'v1.b.refresh2', 1800003600::bigint, 1::smallint),
  'B''s agent rotates B''s tokens'
);
-- B's agent copying A's agent session id gets nothing: the session isn't B's.
select set_config('request.jwt.claims', '{"sub":"d86688b2-0b07-4ddc-955b-655d600312ff","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is(public.load_request_access(null), '{"active": false}'::jsonb, 'another user''s session id gets nothing');
select ok(
  not public.rotate_yahoo_tokens(4::bigint, 'forged', 'forged', 1800003600::bigint, 1::smallint),
  'another user''s session id rotates nothing'
);

-- Disconnecting the agent deletes its session: its unexpired token then gets nothing.
reset role;
delete from auth.sessions where id = 'a1a1a1a1-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is(public.load_request_access('466.l.1'), '{"active": false}'::jsonb, 'a disconnected agent gets nothing');
select ok(
  not public.rotate_yahoo_tokens(4::bigint, 'late', 'late', 1800003600::bigint, 1::smallint),
  'a disconnected agent cannot overwrite the stored tokens'
);

-- A's browser session keeps every right it had.
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated","session_id":"5161f00d-25bf-4cd8-92c6-0f3c325af11b"}', true);
select results_eq(
  $$select access_token_ciphertext from public.yahoo_connections$$,
  $$values ('v1.a.access2'::text)$$,
  'the browser reads its own connection, with the agent''s refresh in it'
);
select results_eq($$select league_key from public.user_leagues$$, $$values ('466.l.1'::text)$$, 'the browser reads its leagues');
select ok(public.is_current_session_active(), 'the browser session is active');
select lives_ok($$select public.replace_user_leagues('[]'::jsonb)$$, 'the browser can still replace its leagues');

reset role;
select * from finish();
rollback;
