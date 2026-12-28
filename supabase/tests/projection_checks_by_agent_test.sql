begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(12);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000', '7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'authenticated', 'authenticated', 'owner@example.test', '', now(), now());

-- Only so the test can call pgTAP as these roles; rolled back with the test.
grant usage on schema extensions to projections_recorder, authenticated, anon, maintenance;

set local role projections_recorder;

select is(
  public.record_projection_check(
    '7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', '2026-12-28T15:00:00Z',
    'fetched', 420, 12, repeat('a', 64), 1, 'Name,Team', '\x1f8b'::bytea, 'agent'
  ),
  'saved',
  'an agent check saves a first file'
);
select is(
  public.record_projection_check(
    '7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', '2026-12-28T15:03:00Z',
    'unavailable', 10000, null, null, null, null, null, 'timer'
  ),
  'unavailable',
  'a failed timer check is recorded with its starter'
);
select is(
  public.record_projection_check(
    '7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', '2026-12-28T15:06:00Z',
    'fetched', 410, 12, repeat('a', 64), 1, 'Name,Team', '\x1f8b'::bytea
  ),
  'unchanged',
  'the old signature still records, for the app version running during the deploy'
);

select ok(
  public.claim_agent_projection_check('7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', 600),
  'the first agent check is claimed'
);
select ok(
  not public.claim_agent_projection_check('7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', 600),
  'a second call within the interval gets no check'
);
select throws_ok(
  $$select public.claim_agent_projection_check('7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', 5)$$,
  'P0001', null, 'an interval under a minute is refused'
);
select throws_ok(
  $$select count(*) from public.projection_check_claims$$,
  '42501', null, 'the recorder cannot read claims directly'
);

reset role;

select is(
  (select array_agg(started_by order by checked_at) from public.projection_checks),
  array['agent', 'timer', null],
  'each check records what started it'
);
select throws_ok(
  $$insert into public.projection_checks (owner_id, source, checked_at, outcome, duration_ms, started_by)
    values ('7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', now(), 'unavailable', 1, 'someone')$$,
  '23514', null, 'an unknown starter is refused'
);

update public.projection_check_claims set claimed_at = now() - interval '11 minutes';
set local role projections_recorder;
select ok(
  public.claim_agent_projection_check('7a2e4c61-5d0f-4b8e-9a3c-1e2f3a4b5c01', 'basketball-monster-daily', 600),
  'once the interval has passed the next agent check is claimed'
);
reset role;

select ok(
  not has_function_privilege('authenticated', 'public.claim_agent_projection_check(uuid, text, integer)', 'execute')
  and not has_function_privilege('anon', 'public.claim_agent_projection_check(uuid, text, integer)', 'execute')
  and not has_function_privilege('maintenance', 'public.claim_agent_projection_check(uuid, text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.record_projection_check(uuid, text, timestamptz, text, integer, integer, text, integer, text, bytea, text)', 'execute'),
  'no API role or maintenance can claim or record checks'
);

set local role maintenance;
select is((select count(*)::integer from public.projection_check_claims), 0, 'maintenance reads no claims');

select * from finish();
rollback;
