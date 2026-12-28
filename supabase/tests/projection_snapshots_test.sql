begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(19);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'authenticated', 'authenticated', 'owner@example.test', '', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02', 'authenticated', 'authenticated', 'other@example.test', '', now(), now());

select ok(
  not (select rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolcanlogin
       from pg_roles where rolname = 'projections_recorder'),
  'the recorder role has no special powers and cannot sign in until given a password'
);

-- Only so the test can call pgTAP as these roles; rolled back with the test.
grant usage on schema extensions to projections_recorder, authenticated, anon, maintenance;

set local role projections_recorder;

select is(
  public.record_projection_check(
    '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-28T15:00:00Z',
    'fetched', 420, 12, repeat('a', 64), 1, 'Name,Team', '\x1f8b'::bytea
  ),
  'saved',
  'a first file is saved'
);
select is(
  public.record_projection_check(
    '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-28T15:30:00Z',
    'fetched', 410, 12, repeat('a', 64), 1, 'Name,Team', '\x1f8b'::bytea
  ),
  'unchanged',
  'the same file again is not saved twice'
);
select is(
  public.record_projection_check(
    '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-28T16:00:00Z',
    'fetched', 430, 13, repeat('b', 64), 1, 'Name,Team', '\x1f8b01'::bytea
  ),
  'saved',
  'a changed file is saved'
);
select is(
  public.record_projection_check(
    '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-28T16:30:00Z',
    'unavailable', 10000, null, null, null, null, null
  ),
  'unavailable',
  'a failed fetch is recorded as it is'
);

select throws_ok(
  $$select count(*) from public.projection_snapshots$$,
  '42501', null, 'the recorder cannot read snapshots'
);
select throws_ok(
  $$select count(*) from public.projection_checks$$,
  '42501', null, 'the recorder cannot read checks'
);
select throws_ok(
  $$delete from public.projection_checks$$,
  '42501', null, 'the recorder cannot delete checks'
);
select throws_ok(
  $$select public.delete_my_account()$$,
  '42501', null, 'the recorder cannot run the account functions'
);

reset role;

select is((select count(*)::integer from public.projection_snapshots), 2, 'two snapshots were saved');
select is(
  (select array_agg(outcome order by checked_at) from public.projection_checks),
  array['saved', 'unchanged', 'saved', 'unavailable'],
  'every check was recorded in order'
);
select is(
  (select count(distinct snapshot_id)::integer from public.projection_checks where outcome in ('saved', 'unchanged')),
  2,
  'an unchanged check points at the snapshot it matched'
);

-- The owner and every other user: nothing through the Data API.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01","role":"authenticated"}', true);
select throws_ok(
  $$select count(*) from public.projection_snapshots$$,
  '42501', null, 'the owner session cannot read snapshots through the Data API'
);
select throws_ok(
  $$select public.record_projection_check(
      '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', now(),
      'fetched', 1, 1, repeat('c', 64), 1, 'Name', '\x00'::bytea)$$,
  '42501', null, 'a signed-in user cannot record a check'
);
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02","role":"authenticated"}', true);
select throws_ok(
  $$select count(*) from public.projection_checks$$,
  '42501', null, 'another user cannot read checks'
);
reset role;

set local role anon;
select throws_ok(
  $$select count(*) from public.projection_snapshots$$,
  '42501', null, 'anon cannot read snapshots'
);
reset role;

set local role maintenance;
select is((select count(*)::integer from public.projection_snapshots), 0, 'maintenance reads no snapshots');
select lives_ok(
  $$lock table public.projection_snapshots, public.projection_checks in access share mode$$,
  'maintenance can take the locks a schema dump takes'
);
reset role;

delete from auth.users where id = '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01';
select is(
  (select count(*)::integer from public.projection_snapshots) + (select count(*)::integer from public.projection_checks),
  0,
  'deleting the owner deletes every snapshot and check'
);

select * from finish();
rollback;
