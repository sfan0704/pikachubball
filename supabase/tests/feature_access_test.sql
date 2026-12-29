-- FAN-209: feature access and the admin functions. The three tables are out of
-- reach of every Data API role, the admin included; each admin function
-- refuses everyone but the admin from a live browser session; every admin
-- change writes exactly one activity row, which can't be changed or removed;
-- load_request_access lists only the caller's current features; deleting an
-- account removes its grant and leaves the log without its id.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(80);

-- H is the admin, A and B are users.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'h@example.test', '', now() - interval '3 days', now()),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'a@example.test', '', now() - interval '2 days', now()),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'b@example.test', '', now() - interval '1 day', now());
insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at) values
  ('guid-h', '11111111-1111-4111-8111-111111111111', '{"sub":"guid-h","iss":"https://api.login.yahoo.com","name":"Owner H"}', 'custom:yahoo', now(), now()),
  ('guid-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{"sub":"guid-a","iss":"https://api.login.yahoo.com","name":"Manager A"}', 'custom:yahoo', now(), now());
-- H's browser session, H's agent session, A's browser session, B's browser session.
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('1a1a1a1a-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', now(), now()),
  ('1b1b1b1b-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', now(), now()),
  ('a1a1a1a1-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', now(), now()),
  ('b1b1b1b1-0000-4000-8000-000000000004', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', now(), now());
insert into public.user_leagues (owner_id, league_key, team_key, name, status) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '466.l.1', '466.l.1.t.2', 'League One', 'active');
-- A has one agent connected and one disconnected.
insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method) values
  ('c1c1c1c1-0000-4000-8000-000000000001', 'dynamic', 'https://agent.example.test/cb', 'authorization_code', 'Agent One', 'public', 'none'),
  ('c2c2c2c2-0000-4000-8000-000000000002', 'dynamic', 'https://agent.example.test/cb', 'authorization_code', 'Agent Two', 'public', 'none');
insert into auth.oauth_consents (id, user_id, client_id, scopes, granted_at, revoked_at) values
  (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c1c1c1c1-0000-4000-8000-000000000001', 'openid', now(), null),
  (gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c2c2c2c2-0000-4000-8000-000000000002', 'openid', now(), now());
-- The runbook's row.
insert into public.app_admins (user_id) values ('11111111-1111-4111-8111-111111111111');

-- Privileges.

select is_empty(
  $$select grantee, table_name, privilege_type from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name in ('feature_access', 'app_admins', 'admin_activity')
       and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')$$,
  'no Data API role has any right on the three tables'
);
select is_empty(
  $$select policyname from pg_policies
     where schemaname = 'public' and tablename in ('feature_access', 'app_admins', 'admin_activity')$$,
  'the three tables have no policies'
);
select ok(
  not has_function_privilege('authenticated', 'public.require_app_admin()', 'execute'),
  'the admin guard is not callable on its own'
);
select ok(
  not has_function_privilege('anon', 'public.admin_list_people()', 'execute')
  and not has_function_privilege('service_role', 'public.admin_list_people()', 'execute')
  and not has_function_privilege('maintenance', 'public.admin_list_people()', 'execute'),
  'only signed-in users may call the admin functions at all'
);

-- The admin, from a browser session, through the Data API: nothing.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1a1a1a1a-0000-4000-8000-000000000001"}', true);
select throws_ok($$select 1 from public.feature_access$$, '42501', null, 'the admin cannot read feature_access directly');
select throws_ok($$select 1 from public.app_admins$$, '42501', null, 'the admin cannot read app_admins directly');
select throws_ok($$select 1 from public.admin_activity$$, '42501', null, 'the admin cannot read admin_activity directly');
select throws_ok(
  $$insert into public.feature_access (user_id, feature) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'agent_connector')$$,
  '42501', null, 'the admin cannot write feature_access directly'
);
select throws_ok(
  $$insert into public.app_admins (user_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$,
  '42501', null, 'the admin cannot add an admin'
);
select throws_ok(
  $$insert into public.admin_activity (action, feature) values ('grant', 'agent_connector')$$,
  '42501', null, 'the admin cannot write admin_activity directly'
);
select throws_ok($$delete from public.app_admins$$, '42501', null, 'the admin cannot remove admins directly');

-- A user, through the Data API: nothing, not even their own grant or a self-made admin row.
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000003"}', true);
select throws_ok($$select 1 from public.feature_access$$, '42501', null, 'a user cannot read feature_access');
select throws_ok(
  $$insert into public.feature_access (user_id, feature) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'agent_connector')$$,
  '42501', null, 'a user cannot grant themselves'
);
select throws_ok(
  $$insert into public.app_admins (user_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$,
  '42501', null, 'a user cannot make themselves admin'
);

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select 1 from public.feature_access$$, '42501', null, 'anonymous cannot read feature_access');
select throws_ok($$select 1 from public.app_admins$$, '42501', null, 'anonymous cannot read app_admins');
select throws_ok($$select 1 from public.admin_activity$$, '42501', null, 'anonymous cannot read admin_activity');
reset role;

-- Each admin function refuses a non-admin, the admin's agent token, the admin
-- after sign-out and an anonymous caller.
create temporary table callers (label text, role text, claims text);
insert into callers values
  ('a non-admin', 'authenticated', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000003"}'),
  ('the admin''s agent token', 'authenticated', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1b1b1b1b-0000-4000-8000-000000000002","client_id":"c1c1c1c1-0000-4000-8000-000000000001"}'),
  ('the admin after sign-out', 'authenticated', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1c1c1c1c-0000-4000-8000-00000000dead"}'),
  ('an anonymous caller', 'anon', '{"role":"anon"}');
create temporary table admin_calls (label text, call text);
insert into admin_calls values
  ('admin_list_people', $$select public.admin_list_people()$$),
  ('admin_grant_access', $$select public.admin_grant_access('agent_connector', array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']::uuid[], null, null)$$),
  ('admin_change_access_end', $$select public.admin_change_access_end('agent_connector', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', null)$$),
  ('admin_revoke_access', $$select public.admin_revoke_access('agent_connector', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$$),
  ('admin_list_activity', $$select public.admin_list_activity(10)$$);

create function pg_temp.refused_for(p_role text, p_claims text, p_call text) returns boolean
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', p_claims, true);
  execute format('set local role %I', p_role);
  begin
    execute p_call;
  exception when insufficient_privilege then
    reset role;
    return true;
  end;
  reset role;
  return false;
end;
$$;

select ok(pg_temp.refused_for(c.role, c.claims, f.call), f.label || ' refuses ' || c.label)
from callers c cross join admin_calls f
order by f.label, c.label;

reset role;
select is((select count(*)::integer from public.admin_activity), 0, 'refused calls wrote no activity');
select is((select count(*)::integer from public.feature_access), 0, 'refused calls granted nothing');

-- The admin, from a live browser session.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1a1a1a1a-0000-4000-8000-000000000001"}', true);

select results_eq(
  $$select user_id, profile_name, email, access, connected_agents, leagues from public.admin_list_people()$$,
  $$values
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid, null::text, 'b@example.test'::text, '[]'::jsonb, 0, '[]'::jsonb),
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Manager A', 'a@example.test', '[]'::jsonb, 1, '[{"league_key":"466.l.1","team_key":"466.l.1.t.2"}]'::jsonb),
    ('11111111-1111-4111-8111-111111111111'::uuid, 'Owner H', 'h@example.test', '[]'::jsonb, 0, '[]'::jsonb)$$,
  'the admin lists every account, newest first, with live connected agents and their team in each league'
);

select throws_ok(
  $$select public.admin_grant_access('everything', array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']::uuid[], null, null)$$,
  '22023', null, 'an unknown feature is refused'
);
select throws_ok(
  $$select public.admin_grant_access('agent_connector', array[]::uuid[], null, null)$$,
  '22023', null, 'granting nobody is refused'
);
select throws_ok(
  $$select public.admin_grant_access('agent_connector', array(select gen_random_uuid() from generate_series(1, 31)), null, null)$$,
  '22023', null, 'more than 30 accounts is refused'
);
select throws_ok(
  $$select public.admin_grant_access('agent_connector', array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']::uuid[], null, null)$$,
  '22023', null, 'the same account twice is refused'
);
select throws_ok(
  $$select public.admin_grant_access('agent_connector', array['99999999-9999-4999-8999-999999999999']::uuid[], null, null)$$,
  '22023', null, 'an account that never signed in is refused'
);
select throws_ok(
  $$select public.admin_grant_access('agent_connector', array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']::uuid[], now() - interval '1 day', null)$$,
  '22023', null, 'an end date in the past is refused'
);
select throws_ok(
  $$select public.admin_grant_access('agent_connector', array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']::uuid[], null, repeat('x', 201))$$,
  '22023', null, 'a note over 200 characters is refused'
);

select is(
  public.admin_grant_access(
    'agent_connector',
    array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']::uuid[],
    '2027-04-30T00:00:00Z', 'league mates'
  ),
  2,
  'the admin grants two accounts'
);
select is(
  (select count(*)::integer from public.admin_list_activity(100)),
  2,
  'a grant to two accounts writes exactly two activity rows'
);
select is(
  (select access -> 0 ->> 'ends_at' from public.admin_list_people() where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  '2027-04-30T00:00:00+00:00',
  'the person list shows the grant'
);

select is(
  public.admin_grant_access('agent_connector', array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']::uuid[], null, null),
  1,
  'granting again updates the grant'
);
select is(
  (select count(*)::integer from public.admin_list_activity(100)),
  3,
  'granting again writes one activity row'
);

select lives_ok(
  $$select public.admin_change_access_end('agent_connector', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2027-05-31T00:00:00Z')$$,
  'the admin changes an end date'
);
select is(
  (select action || ' ' || ends_at::date from public.admin_list_activity(1)),
  'change_end 2027-05-31',
  'changing an end date writes one activity row with the new date'
);
select throws_ok(
  $$select public.admin_change_access_end('agent_connector', '11111111-1111-4111-8111-111111111111', null)$$,
  'P0002', null, 'changing a grant that does not exist is refused'
);
select throws_ok(
  $$select public.admin_change_access_end('agent_connector', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', now() - interval '1 day')$$,
  '22023', null, 'an end date in the past is refused'
);
select throws_ok(
  $$select public.admin_list_activity(101)$$,
  '22023', null, 'the activity list is at most 100 rows'
);
select is((select count(*)::integer from public.admin_list_activity(100)), 4, 'refused changes wrote no activity');

-- The admin's own grant comes from the runbook and can't be revoked here.
reset role;
insert into public.feature_access (user_id, feature) values ('11111111-1111-4111-8111-111111111111', 'agent_connector');
set local role authenticated;
select throws_ok(
  $$select public.admin_revoke_access('agent_connector', '11111111-1111-4111-8111-111111111111')$$,
  '22023', null, 'the admin cannot revoke their own access'
);

-- features: the caller's current features only.
select is(
  public.load_request_access(null) -> 'features',
  '["agent_connector"]'::jsonb,
  'the admin sees their own grant'
);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000003"}', true);
select is(public.load_request_access(null) -> 'features', '["agent_connector"]'::jsonb, 'a current grant lists the feature');

reset role;
update public.feature_access set starts_at = now() + interval '1 day' where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
select is(public.load_request_access(null) -> 'features', '[]'::jsonb, 'a grant not yet started lists nothing');

reset role;
update public.feature_access set starts_at = now() - interval '2 days', ends_at = now() - interval '1 day'
 where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
select is(public.load_request_access(null) -> 'features', '[]'::jsonb, 'an ended grant lists nothing');

reset role;
update public.feature_access set ends_at = now() where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
select is(public.load_request_access(null) -> 'features', '[]'::jsonb, 'a grant ends at its end time');

-- B's grant is current; A still sees only A's.
select is(public.load_request_access(null) -> 'features', '[]'::jsonb, 'another user''s grant never shows');

select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated","session_id":"b1b1b1b1-0000-4000-8000-000000000004"}', true);
select is(public.load_request_access(null) -> 'features', '["agent_connector"]'::jsonb, 'B sees B''s grant');

-- The admin's agent token sees its own features, as /mcp will check them.
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1b1b1b1b-0000-4000-8000-000000000002","client_id":"c1c1c1c1-0000-4000-8000-000000000001"}', true);
select is(public.load_request_access(null) -> 'features', '["agent_connector"]'::jsonb, 'an agent token gets its user''s features');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1a1a1a1a-0000-4000-8000-000000000001"}', true);
select lives_ok(
  $$select public.admin_revoke_access('agent_connector', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$$,
  'the admin revokes a grant'
);
select is(
  (select action from public.admin_list_activity(1)),
  'revoke',
  'revoking writes one activity row'
);
select is((select count(*)::integer from public.admin_list_activity(100)), 5, 'five changes, five activity rows');
select throws_ok(
  $$select public.admin_revoke_access('agent_connector', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$$,
  'P0002', null, 'revoking a grant that does not exist is refused'
);

select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated","session_id":"b1b1b1b1-0000-4000-8000-000000000004"}', true);
select is(public.load_request_access(null) -> 'features', '[]'::jsonb, 'a revoked grant lists nothing');

-- The log is append-only, even for the table's owner.
reset role;
select throws_ok($$update public.admin_activity set action = 'grant'$$, '42501', null, 'activity rows cannot be changed');
select throws_ok($$update public.admin_activity set user_id = null$$, '42501', null, 'activity ids cannot be cleared by hand while the account exists');
select throws_ok($$delete from public.admin_activity$$, '42501', null, 'activity rows cannot be deleted');
select throws_ok($$truncate public.admin_activity$$, '42501', null, 'the activity log cannot be truncated');

-- Deleting an account (Delete my data) removes its grant and its id from the log.
select is(
  (select count(*)::integer from public.admin_activity where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  2,
  'A has two activity rows before deletion'
);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000003"}', true);
select public.delete_my_account();
reset role;
select is_empty(
  $$select 1 from public.feature_access where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  'deleting an account removes its grant'
);
select is_empty(
  $$select 1 from public.admin_activity where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  'deleting an account removes its id from the log'
);
select is((select count(*)::integer from public.admin_activity), 5, 'the log keeps every action of a deleted account');

select * from finish();
rollback;
