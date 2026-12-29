# Admin access

Use this to make an account the app's admin, to give the admin their own agent access, or to remove either. The admin is the only account the admin functions (and the admin console, FAN-210) accept. The design is in the [target state](../target-state.md#feature-access) (FAN-208, FAN-209).

No migration, function or server route can add an admin: `app_admins` is written only by SQL in the Supabase dashboard, as the database owner. This keeps the admin's account id out of this public repository, and means a server bug can't make anyone an admin.

The admin can't revoke their own agent access from the console, so one wrong click can't lock them out; that also goes through this runbook.

## 1. Find the account id

The admin must have signed in to Pikachu at least once. In the production SQL editor (`supabase.com/dashboard` → project → SQL Editor):

```sql
select account.id, account.email, account.created_at
from auth.users account
where account.email = '<the admin''s Yahoo email>';
```

Check it is exactly one row and the right person. Copy the `id`.

## 2. Add the admin and their own grant

```sql
begin;
insert into public.app_admins (user_id) values ('<id>');
insert into public.feature_access (user_id, feature, source, ends_at, granted_by, note)
values ('<id>', 'agent_connector', 'admin', null, '<id>', 'Owner, by runbook')
on conflict (user_id, feature) do update set ends_at = null;
commit;
```

The owner's grant has no end date. Runbook changes don't write `admin_activity`: that log is for changes made through the admin functions.

## 3. Check it worked

```sql
select
  (select count(*) from public.app_admins) as admins,
  (select count(*) from public.feature_access where user_id = '<id>') as owner_grants;
```

Expect `1` and `1`. **Admin** then appears in the admin's Account menu (sign out and in again if the page was already open).

## Remove

Remove the admin (the console closes for them; their grants to others stay):

```sql
delete from public.app_admins where user_id = '<id>';
```

Remove the admin's own agent access:

```sql
delete from public.feature_access where user_id = '<id>' and feature = 'agent_connector';
```

Deleting the account (Delete my data) removes both rows by itself; follow sections 1 and 2 again after signing in once more, with the new account id.
