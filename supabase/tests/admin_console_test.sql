-- FAN-210: is_app_admin answers true only for the admin's live browser
-- session, and false (never an error) for everyone else; anonymous callers
-- can't call it at all. admin_list_people's leagues are in feature_access_test.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(7);

-- H is the admin, A a user.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'h@example.test', '', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'a@example.test', '', now(), now());
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('1a1a1a1a-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', now(), now()),
  ('1b1b1b1b-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', now(), now()),
  ('a1a1a1a1-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', now(), now());
insert into public.app_admins (user_id) values ('11111111-1111-4111-8111-111111111111');

select ok(
  not has_function_privilege('anon', 'public.is_app_admin()', 'execute')
  and not has_function_privilege('service_role', 'public.is_app_admin()', 'execute')
  and not has_function_privilege('maintenance', 'public.is_app_admin()', 'execute'),
  'only signed-in users may ask'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1a1a1a1a-0000-4000-8000-000000000001"}', true);
select is(public.is_app_admin(), true, 'the admin''s live browser session is the admin');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1b1b1b1b-0000-4000-8000-000000000002","client_id":"c1c1c1c1-0000-4000-8000-000000000001"}', true);
select is(public.is_app_admin(), false, 'the admin''s agent token is not');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1c1c1c1c-0000-4000-8000-00000000dead"}', true);
select is(public.is_app_admin(), false, 'the admin after sign-out is not');

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000003"}', true);
select is(public.is_app_admin(), false, 'a user is not');

reset role;
delete from public.app_admins;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"1a1a1a1a-0000-4000-8000-000000000001"}', true);
select is(public.is_app_admin(), false, 'a removed admin is not');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select public.is_app_admin()$$, '42501', null, 'an anonymous caller cannot ask');

select * from finish();
rollback;
