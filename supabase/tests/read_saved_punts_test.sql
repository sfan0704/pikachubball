-- FAN-241: read_saved_punts gives a signed-in user, or their agent, their own
-- saved punts for a league of theirs, and refuses everyone else with an error,
-- so a refusal can't be read as "never chose".
begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(12);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', '23f99d06-30ff-4767-8c41-21510b7fd5d0', 'authenticated', 'authenticated', 'a@example.test', '', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'd86688b2-0b07-4ddc-955b-655d600312ff', 'authenticated', 'authenticated', 'b@example.test', '', now(), now());
-- A's browser session, A's agent session, B's agent session.
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('5161f00d-25bf-4cd8-92c6-0f3c325af11b', '23f99d06-30ff-4767-8c41-21510b7fd5d0', now(), now()),
  ('a1a1a1a1-0000-4000-8000-000000000001', '23f99d06-30ff-4767-8c41-21510b7fd5d0', now(), now()),
  ('b2b2b2b2-0000-4000-8000-000000000002', 'd86688b2-0b07-4ddc-955b-655d600312ff', now(), now());
-- Both are in league 1; A saved nothing for league 3 and has left league 4.
insert into public.user_leagues (owner_id, league_key, team_key, name, status) values
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.1', 'League One', 'active'),
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.2', '466.l.2.t.1', 'League Two', 'active'),
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.3', '466.l.3.t.1', 'League Three', 'active'),
  ('d86688b2-0b07-4ddc-955b-655d600312ff', '466.l.1', '466.l.1.t.2', 'League One', 'active');
insert into public.user_punts (owner_id, league_key, team_key, stat_ids) values
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.1', '{5,19}'),
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.2', '466.l.2.t.1', '{}'),
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.4', '466.l.4.t.1', '{5}');

-- A's agent.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is(public.read_saved_punts('466.l.1', '466.l.1.t.1'), '{5,19}'::text[], 'an agent reads its user''s punts');
select is(public.read_saved_punts('466.l.2', '466.l.2.t.1'), '{}'::text[], 'no punts is an empty list');
select is(public.read_saved_punts('466.l.3', '466.l.3.t.1'), null, 'never chosen is null');
select throws_ok(
  $$select public.read_saved_punts('466.l.4', '466.l.4.t.1')$$,
  '42501', null, 'a league the user is no longer in is refused, even with a saved row'
);
select throws_ok($$select public.read_saved_punts(null, null)$$, '42501', null, 'no league is refused');
select is_empty($$select 1 from public.user_punts$$, 'the table stays closed to an agent');

-- B's agent, in the same league.
select set_config('request.jwt.claims', '{"sub":"d86688b2-0b07-4ddc-955b-655d600312ff","role":"authenticated","session_id":"b2b2b2b2-0000-4000-8000-000000000002","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is(public.read_saved_punts('466.l.1', '466.l.1.t.1'), null, 'a league mate''s agent never sees A''s punts');
select throws_ok(
  $$select public.read_saved_punts('466.l.2', '466.l.2.t.1')$$,
  '42501', null, 'another user''s league is refused'
);

-- A's browser.
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated","session_id":"5161f00d-25bf-4cd8-92c6-0f3c325af11b"}', true);
select is(public.read_saved_punts('466.l.1', '466.l.1.t.1'), '{5,19}'::text[], 'the browser reads the same punts');

set local role anon;
select throws_ok($$select public.read_saved_punts('466.l.1', '466.l.1.t.1')$$, '42501', null, 'anonymous requests are refused');

-- A disconnected agent's unexpired token.
reset role;
delete from auth.sessions where id = 'a1a1a1a1-0000-4000-8000-000000000001';
select ok(
  not has_function_privilege('maintenance', 'public.read_saved_punts(text, text)', 'execute'),
  'the maintenance role cannot call it'
);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select throws_ok(
  $$select public.read_saved_punts('466.l.1', '466.l.1.t.1')$$,
  '42501', null, 'a disconnected agent is refused'
);

reset role;
select * from finish();
rollback;
