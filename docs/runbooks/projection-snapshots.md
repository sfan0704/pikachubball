# Projection snapshots (Basketball Monster)

Use this to switch the scheduled Basketball Monster check on, to check it, to pause it, or to delete what it saved. It keeps the owner's personal history of the Basketball Monster daily projections file for the discovery questions in FAN-192 (does the file change during the day, and when; how accurate it is). The design is in the [target state](../target-state.md#projection-snapshots) (FAN-191).

The data is the owner's personal copy, for personal use only. It never goes in the repository, a job log, an artifact, a ticket or chat. The link is a credential: it lives only in Vercel production.

## What runs

- **Supabase timer**: the `pg_cron` job `projections-check` runs `public.request_projection_check()` every 10 minutes. The function sends `POST /api/internal/projections/check` through `pg_net`, with the secret and the app address it reads from Vault. Its answers are kept for a while in `net._http_response`.
- **Projections** workflow (`.github/workflows/projections.yml`), for manual runs only (it has no schedule: GitHub ran almost none of its scheduled runs). It holds no secret. It asks GitHub for an OIDC token whose audience is the app, and calls `POST /api/internal/projections/check`. The job log shows only the check time and outcome.
- **Pikachu** accepts only a token GitHub minted for that workflow file on `main` of this repository, reads the file with the owner's link (the same reader as the agent tools), and calls `record_projection_check()` as the `projections_recorder` database role. Every check adds a row to `projection_checks`; the file is saved to `projection_snapshots` (gzipped, with its SHA-256, header line and row count) only when its hash differs from the latest snapshot.
- **Reading it back**: only the owner's agent token, through `read_projection_checks(from, to)` and `read_projection_snapshots(from, to, limit)`, at most 31 days and 200 snapshots a call (FAN-194). A browser session, another user or any other role gets nothing. To look at the data yourself, use the SQL editor as below.
- Outcomes: `saved`, `unchanged`, `link_rejected`, `unavailable` (recorded; the job only warns), `format_rejected`. A rejected link or format fails the job, so GitHub emails the owner.

## 1. Switch it on

Vercel production variables (`vercel.com` → project → Settings → Environment Variables), Production only:

| Variable | Value | Type |
| --- | --- | --- |
| `BBM_PROJECTIONS_URL` | The owner's Daily Projections CSV link from the Basketball Monster account page (also used by the agent tools) | Sensitive; the owner pastes it |
| `BBM_OWNER_USER_ID` | The owner's Pikachu (Supabase) user id | Plain |
| `PROJECTIONS_TRIGGER_SECRET` | A new random value of at least 32 letters, digits, `-` or `_` (for example `openssl rand -hex 32`), used nowhere else | Sensitive |
| `PROJECTIONS_RECORDER_DATABASE_URL` | `postgresql://projections_recorder.<project-ref>:<password>@<pooler-host>:6543/postgres?sslmode=require` (the transaction pooler) | Sensitive |

The server checks the database certificate against the Supabase Root 2021 CA kept in `server/storage/supabase-root-ca.ts` (valid until 2031-04-26; replace it before then, or when Supabase changes its CA), whatever `sslmode` the URL names.

Give the role its password once, in the production SQL editor, with a long random value used nowhere else, and put the same value in `PROJECTIONS_RECORDER_DATABASE_URL`:

```sql
alter role projections_recorder with login password '<new random password>';
```

Put the same trigger secret, and the app's address, in Supabase Vault (production SQL editor, as `postgres`):

```sql
select vault.create_secret('<the PROJECTIONS_TRIGGER_SECRET value>', 'projections_trigger_secret');
select vault.create_secret('https://pikachubball.vercel.app', 'projections_app_origin');
```

To rotate the secret, set the new value in Vercel and redeploy, then `select vault.update_secret((select id from vault.secrets where name = 'projections_trigger_secret'), '<new value>');`. Checks between the two steps are refused (401).

Then start a fresh Deploy run (a redeploy picks up changed variables) and run **Actions → Projections → Run workflow** from `main`. The Supabase timer then checks every 10 minutes on its own.

## 2. Check it

1. The manual run passes and its log shows `"outcome":"saved"` (the first check always saves).
2. In the production SQL editor (as `postgres`):

   ```sql
   select checked_at, outcome, byte_size from public.projection_checks order by checked_at desc limit 5;
   select fetched_at, row_count, byte_size, octet_length(body_gzip) from public.projection_snapshots order by fetched_at desc limit 5;
   ```

3. A second manual run soon after shows `unchanged`, unless the file changed in between.
4. The timer's runs and the app's answers:

   ```sql
   select start_time, status, return_message from cron.job_run_details
   where jobid = (select jobid from cron.job where jobname = 'projections-check')
   order by start_time desc limit 5;
   select created, status_code, content from net._http_response order by created desc limit 5;
   ```

Postgres can't decompress `body_gzip`: to read a saved file, export it (for example `select encode(body_gzip, 'base64') ...`), decompress it on your own machine, and keep it out of the repository.

## 3. Pause it

Pause the timer with `select cron.alter_job((select jobid from cron.job where jobname = 'projections-check'), active := false);` (`active := true` resumes it). Or remove `PROJECTIONS_RECORDER_DATABASE_URL` from Vercel and redeploy: the endpoint then answers 404 and the job fails until it is set again. To stop the database accepting writes at once: `alter role projections_recorder with nologin;`.

## 4. Delete the data

The rows belong to the owner's user and go with **Delete my data**. To delete only the history, as `postgres`:

```sql
delete from public.projection_checks;
delete from public.projection_snapshots;
```

## If the link leaks

Reset it on the Basketball Monster account page if it offers that, paste the new link into `BBM_PROJECTIONS_URL`, and redeploy. Checks between the leak and the reset record `link_rejected` once the old link stops working.
