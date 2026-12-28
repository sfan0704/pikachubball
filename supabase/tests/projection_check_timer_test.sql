begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(8);

select is(
  (select schedule from cron.job where jobname = 'projections-check'),
  '3-59/10 * * * *',
  'the timer runs every 10 minutes'
);
select is(
  (select command from cron.job where jobname = 'projections-check'),
  'select public.request_projection_check()',
  'the timer only requests a projections check'
);

select ok(
  not has_function_privilege('anon', 'public.request_projection_check()', 'execute')
  and not has_function_privilege('authenticated', 'public.request_projection_check()', 'execute')
  and not has_function_privilege('service_role', 'public.request_projection_check()', 'execute'),
  'no API role can start a check'
);
select ok(
  not has_function_privilege('projections_recorder', 'public.request_projection_check()', 'execute')
  and not has_function_privilege('maintenance', 'public.request_projection_check()', 'execute'),
  'neither the recorder nor maintenance can start a check'
);

select throws_ok(
  'select public.request_projection_check()',
  'P0001',
  'projections timer is not configured: Vault needs projections_app_origin and projections_trigger_secret',
  'without its Vault secrets the timer fails loudly and sends nothing'
);
select is(
  (select count(*)::int from net.http_request_queue),
  0,
  'nothing was queued'
);

select vault.create_secret('https://app.example.test', 'projections_app_origin');
select vault.create_secret('made-up-trigger-secret-0123456789abcdef', 'projections_trigger_secret');
select public.request_projection_check();

select is(
  (select url from net.http_request_queue),
  'https://app.example.test/api/internal/projections/check',
  'the request goes to the check endpoint at the configured origin'
);
select is(
  (select headers from net.http_request_queue),
  jsonb_build_object(
    'Authorization', 'Bearer made-up-trigger-secret-0123456789abcdef',
    'Origin', 'https://app.example.test',
    'Content-Type', 'application/json'
  ),
  'it carries the secret and the app origin'
);

select * from finish();
rollback;
