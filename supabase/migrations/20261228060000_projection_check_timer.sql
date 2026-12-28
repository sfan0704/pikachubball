-- FAN-191: the database's own timer starts the projections check every 10
-- minutes, because GitHub's schedule skipped nearly every run. The timer
-- calls Pikachu's check endpoint with a shared secret. The secret and the
-- app's address live only in Supabase Vault (and the secret in Vercel), so a
-- local or test database has neither and its timer does nothing but fail
-- loudly in cron.job_run_details. See docs/runbooks/projection-snapshots.md.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function public.request_projection_check()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_origin text;
  v_secret text;
begin
  select decrypted_secret into v_origin
    from vault.decrypted_secrets where name = 'projections_app_origin';
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'projections_trigger_secret';
  if v_origin is null or v_secret is null then
    raise exception 'projections timer is not configured: Vault needs projections_app_origin and projections_trigger_secret';
  end if;
  -- pg_net sends the request after this transaction commits and keeps the
  -- answer in net._http_response; Pikachu records the outcome itself.
  return net.http_post(
    url := v_origin || '/api/internal/projections/check',
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_secret,
      'Origin', v_origin,
      'Content-Type', 'application/json'
    ),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function public.request_projection_check()
from public, anon, authenticated, service_role, maintenance, projections_recorder;

select cron.schedule(
  'projections-check',
  '3-59/10 * * * *',
  'select public.request_projection_check()'
);
