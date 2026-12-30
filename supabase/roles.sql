-- Default privileges for what migrations create in public, matching the
-- hosted production project (FAN-216). Hosted Supabase projects now give the
-- Data API roles nothing on new sequences and functions, and only
-- truncate/references/trigger/maintain on new tables; the local stack still
-- starts with the old wide defaults. The Supabase CLI runs this file before the
-- migrations on every `db reset`, so local stacks and the release drift replay
-- create objects exactly as production does. The schema fingerprint covers
-- these defaults, so a later change in production fails the drift check.
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from anon, authenticated, service_role;
