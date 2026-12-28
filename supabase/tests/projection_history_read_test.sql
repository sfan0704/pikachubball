-- FAN-194: the owner's agent token reads the owner's projection checks and
-- snapshots through two functions, for a range of at most 31 days and at most
-- 200 snapshots; nobody else reads anything.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(24);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'authenticated', 'authenticated', 'owner@example.test', '', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02', 'authenticated', 'authenticated', 'other@example.test', '', now(), now());
-- The owner's agent session, the owner's browser session, the other user's agent and browser sessions.
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('a1a1a1a1-0000-4000-8000-000000000001', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', now(), now()),
  ('a1a1a1a1-0000-4000-8000-000000000002', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', now(), now()),
  ('b2b2b2b2-0000-4000-8000-000000000001', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02', now(), now()),
  ('b2b2b2b2-0000-4000-8000-000000000002', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02', now(), now());

-- Made-up history: the owner has three snapshots and five checks; the other
-- user has one of each, which nobody but them must ever see.
insert into public.projection_snapshots (id, owner_id, source, fetched_at, sha256, byte_size, row_count, header, body_gzip) values
  ('c0000000-0000-4000-8000-000000000001', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-01T15:00:00Z', repeat('a', 64), 10, 1, 'id,team', '\x1f8b0001'::bytea),
  ('c0000000-0000-4000-8000-000000000002', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-01T18:00:00Z', repeat('b', 64), 10, 1, 'id,team', '\x1f8b0002'::bytea),
  ('c0000000-0000-4000-8000-000000000003', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-20T15:00:00Z', repeat('c', 64), 10, 1, 'id,team', '\x1f8b0003'::bytea),
  ('d0000000-0000-4000-8000-000000000001', '6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02', 'basketball-monster-daily', '2026-12-01T16:00:00Z', repeat('d', 64), 10, 1, 'id,team', '\x1f8b0004'::bytea);
insert into public.projection_checks (owner_id, source, checked_at, outcome, snapshot_id, duration_ms, byte_size) values
  ('6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-01T15:00:00Z', 'saved', 'c0000000-0000-4000-8000-000000000001', 400, 10),
  ('6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-01T16:00:00Z', 'unchanged', 'c0000000-0000-4000-8000-000000000001', 400, 10),
  ('6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-01T17:00:00Z', 'unavailable', null, 10000, null),
  ('6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-01T18:00:00Z', 'saved', 'c0000000-0000-4000-8000-000000000002', 400, 10),
  ('6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01', 'basketball-monster-daily', '2026-12-20T15:00:00Z', 'saved', 'c0000000-0000-4000-8000-000000000003', 400, 10),
  ('6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02', 'basketball-monster-daily', '2026-12-01T16:00:00Z', 'saved', 'd0000000-0000-4000-8000-000000000001', 400, 10);

select ok(
  not has_function_privilege('anon', 'public.read_projection_checks(timestamptz, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.read_projection_snapshots(timestamptz, timestamptz, integer)', 'execute'),
  'anon cannot call the history functions'
);
select ok(
  not has_function_privilege('service_role', 'public.read_projection_checks(timestamptz, timestamptz)', 'execute')
  and not has_function_privilege('service_role', 'public.read_projection_snapshots(timestamptz, timestamptz, integer)', 'execute'),
  'the service role cannot call the history functions'
);
select ok(
  not has_function_privilege('maintenance', 'public.read_projection_checks(timestamptz, timestamptz)', 'execute')
  and not has_function_privilege('maintenance', 'public.read_projection_snapshots(timestamptz, timestamptz, integer)', 'execute'),
  'maintenance cannot call the history functions'
);
select ok(
  not has_function_privilege('projections_recorder', 'public.read_projection_checks(timestamptz, timestamptz)', 'execute')
  and not has_function_privilege('projections_recorder', 'public.read_projection_snapshots(timestamptz, timestamptz, integer)', 'execute'),
  'the recorder cannot call the history functions'
);

-- Only so the test can call pgTAP as these roles; rolled back with the test.
grant usage on schema extensions to authenticated, anon, maintenance;

-- The owner's agent token.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);

select is(
  (select array_agg(outcome order by checked_at) from public.read_projection_checks('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z')),
  array['saved', 'unchanged', 'unavailable', 'saved'],
  'the owner''s agent reads the owner''s checks in the range, oldest first'
);
select is(
  (select snapshot_id from public.read_projection_checks('2026-12-01T16:00:00Z', '2026-12-01T17:00:00Z')),
  'c0000000-0000-4000-8000-000000000001'::uuid,
  'an unchanged check names the snapshot it matched; the end of the range is excluded'
);
select is(
  (select array_agg(id order by fetched_at) from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')),
  array['c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003']::uuid[],
  'the owner''s agent reads only the owner''s snapshots, oldest first'
);
select is(
  (select row(sha256, header, row_count, decode(body_gzip_base64, 'base64'))::text
     from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-01T16:00:00Z')),
  row(repeat('a', 64), 'id,team', 1, '\x1f8b0001'::bytea)::text,
  'a snapshot comes with its hash, header, row count and the gzipped file as base64'
);
select is(
  (select array_agg(id) from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z', 1)),
  array['c0000000-0000-4000-8000-000000000001']::uuid[],
  'the limit caps how many snapshots come back'
);
select throws_ok(
  $$select * from public.read_projection_checks('2026-11-01T00:00:00Z', '2026-12-02T00:00:01Z')$$,
  '22023', null, 'a range longer than 31 days is refused'
);
select throws_ok(
  $$select * from public.read_projection_snapshots('2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z')$$,
  '22023', null, 'a range out of order is refused'
);
select throws_ok(
  $$select * from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', 201)$$,
  '22023', null, 'more than 200 snapshots in one call is refused'
);
select throws_ok(
  $$select 1 from public.projection_snapshots$$,
  '42501', null, 'the agent still reads no table directly'
);

-- The other user's agent token: their own rows only, never the owner's.
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02","role":"authenticated","session_id":"b2b2b2b2-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is(
  (select array_agg(id) from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')),
  array['d0000000-0000-4000-8000-000000000001']::uuid[],
  'another user''s agent reads none of the owner''s snapshots'
);
select is(
  (select count(*)::integer from public.read_projection_checks('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')),
  1,
  'another user''s agent reads none of the owner''s checks'
);

-- Browser sessions read nothing, the owner's included: no screen shows the history.
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a02","role":"authenticated","session_id":"b2b2b2b2-0000-4000-8000-000000000002"}', true);
select is_empty(
  $$select 1 from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')$$,
  'another user''s browser session reads no snapshots'
);
select is_empty(
  $$select 1 from public.read_projection_checks('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')$$,
  'another user''s browser session reads no checks'
);
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000002"}', true);
select is_empty(
  $$select 1 from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')$$,
  'the owner''s browser session reads no snapshots'
);

-- A forged token naming the owner with someone else's session reads nothing.
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01","role":"authenticated","session_id":"b2b2b2b2-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is_empty(
  $$select 1 from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')$$,
  'a token whose session isn''t its user''s reads nothing'
);
reset role;

-- A disconnected agent: its session is gone, its unexpired token reads nothing.
delete from auth.sessions where id = 'a1a1a1a1-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"6d1f6a52-1b8e-4f41-9c3a-2f1f0d7c1a01","role":"authenticated","session_id":"a1a1a1a1-0000-4000-8000-000000000001","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is_empty(
  $$select 1 from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')$$,
  'a disconnected agent reads no snapshots'
);
select is_empty(
  $$select 1 from public.read_projection_checks('2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')$$,
  'a disconnected agent reads no checks'
);
reset role;

set local role anon;
select throws_ok(
  $$select * from public.read_projection_snapshots('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z')$$,
  '42501', null, 'anon cannot read snapshots'
);
reset role;

set local role maintenance;
select throws_ok(
  $$select * from public.read_projection_checks('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z')$$,
  '42501', null, 'maintenance cannot read checks'
);
select is((select count(*)::integer from public.projection_snapshots), 0, 'maintenance still reads no snapshot rows');
reset role;

select * from finish();
rollback;
