begin;

create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(20);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, created_at, updated_at
) values
  ('00000000-0000-0000-0000-000000000000', '23f99d06-30ff-4767-8c41-21510b7fd5d0', 'authenticated', 'authenticated', 'a@example.test', '', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'd86688b2-0b07-4ddc-955b-655d600312ff', 'authenticated', 'authenticated', 'b@example.test', '', now(), now());
insert into public.user_leagues (owner_id, league_key, team_key, name, status) values
  ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.1', 'League One', 'active'),
  ('d86688b2-0b07-4ddc-955b-655d600312ff', '466.l.2', '466.l.2.t.1', 'League Two', 'active');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated"}', true);

select lives_ok(
  $$insert into public.user_punts (owner_id, league_key, team_key, stat_ids)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.1', '{5,19}')$$,
  'owner A can save punts for their league'
);
select throws_ok(
  $$insert into public.user_punts (owner_id, league_key, team_key, stat_ids)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.1', '{}')$$,
  '23505', null, 'there is one row per user, league and team'
);
select lives_ok(
  $$update public.user_punts set stat_ids = '{}'$$,
  'owner A can choose to punt nothing'
);
select results_eq(
  $$select stat_ids from public.user_punts$$,
  $$values ('{}'::text[])$$,
  'no punts is a saved choice, not a missing row'
);
select throws_ok(
  $$insert into public.user_punts (owner_id, league_key, team_key, stat_ids)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.2', '466.l.2.t.1', '{5}')$$,
  '42501', null, 'owner A cannot save punts for a league they are not in'
);
select throws_ok(
  $$update public.user_punts set league_key = '466.l.2', team_key = '466.l.2.t.1'$$,
  '42501', null, 'owner A cannot move punts to a league they are not in'
);
select throws_ok(
  $$insert into public.user_punts (owner_id, league_key, team_key, stat_ids)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.2.t.1', '{5}')$$,
  '23514', null, 'the team must be in the league'
);
select throws_ok(
  $$insert into public.user_punts (owner_id, league_key, team_key, stat_ids)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.notes', '{5}')$$,
  '23514', null, 'the team must be a team key'
);
select throws_ok($$update public.user_punts set stat_ids = '{FG%}'$$, '23514', null, 'a punt must be a stat id');
select throws_ok($$update public.user_punts set stat_ids = '{5,null}'$$, '23514', null, 'a punt cannot be null');
select throws_ok(
  $$update public.user_punts set stat_ids = array_fill('5'::text, array[41])$$,
  '23514', null, 'the list is capped'
);
select throws_ok($$delete from public.user_punts$$, '42501', null, 'punts are only deleted with the account');

-- An agent token of the same user.
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated","client_id":"9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d"}', true);
select is_empty($$select 1 from public.user_punts$$, 'an agent reads no punts');
select throws_ok(
  $$insert into public.user_punts (owner_id, league_key, team_key, stat_ids)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.2', '{5}')$$,
  '42501', null, 'an agent cannot save punts'
);
select is_empty($$update public.user_punts set stat_ids = '{5}' returning 1$$, 'an agent updates no punts');

-- Another user.
select set_config('request.jwt.claims', '{"sub":"d86688b2-0b07-4ddc-955b-655d600312ff","role":"authenticated"}', true);
select is_empty($$select 1 from public.user_punts$$, 'owner B cannot read owner A''s punts');
select throws_ok(
  $$insert into public.user_punts (owner_id, league_key, team_key, stat_ids)
    values ('23f99d06-30ff-4767-8c41-21510b7fd5d0', '466.l.1', '466.l.1.t.2', '{5}')$$,
  '42501', null, 'owner B cannot save punts for owner A'
);
select is_empty($$update public.user_punts set stat_ids = '{5}' returning 1$$, 'owner B updates none of owner A''s punts');

set local role anon;
select throws_ok($$select 1 from public.user_punts$$, '42501', null, 'anonymous requests cannot read punts');

-- Delete my data.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"23f99d06-30ff-4767-8c41-21510b7fd5d0","role":"authenticated"}', true);
select public.delete_my_account();
reset role;
select is((select count(*)::int from public.user_punts), 0, 'deleting the account deletes its punts');

select * from finish();
rollback;
