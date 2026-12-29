# Runbooks

Step-by-step procedures for operating the app. Each one says when to use it, what to do, and how to check that it worked. Reference material (how things are built, the infrastructure inventory) is in [`../reference/`](../reference/).

| Runbook | Use it when |
| --- | --- |
| [Yahoo sign-in provider setup](yahoo-sign-in-provider.md) | Setting up or repairing production sign-in |
| [Agent sign-in](agent-sign-in.md) | Switching agent sign-in (Supabase's OAuth server) on or off, or checking it |
| [Connect an agent](connect-agents.md) | Connecting Claude, Meta Muse or another agent, checking its answers, or finding out why it fails |
| [Admin access](admin-access.md) | Making an account the admin, giving the admin their own agent access, or removing either |
| [Projection snapshots](projection-snapshots.md) | Switching the scheduled Basketball Monster check on, checking it, pausing it, or deleting what it saved |
| [Yahoo secret exposure](yahoo-secret-exposure.md) | The Yahoo client secret may have leaked |
| [Encryption key rotation](encryption-key-rotation.md) | Replacing the key that encrypts stored Yahoo tokens |
| [Restore and rollback](restore-and-rollback.md) | A deploy is bad, or data or the schema is lost |
| [Release and scheduled jobs](release.md) | Releasing to production, or setting up the release workflows |
| [Production reset](production-reset.md) | Production's database must start over from the migrations (irreversible) |
| [Season rollover check](season-rollover-check.md) | A new fantasy season opens on Yahoo |
| [Firewall request limit](firewall.md) | Changing, pausing or checking the Vercel firewall rule, or a `429` the app didn't send |
| [Yahoo fixture capture](yahoo-fixture-capture.md) | Recording real Yahoo responses as test fixtures, or for the daily-stats research |
