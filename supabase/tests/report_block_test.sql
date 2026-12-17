-- npm run test:db: Report and Block (App Store Guideline 1.2; migration 20261217000000_report_block.sql). Blocks are
-- yours alone; a blocked surfer's entrant shows in my_blocked_entrants; someone who's blocked a host can't be invited
-- by them (by username or email); reports are checked, capped at 20 a day, and nobody but the service role reads them.
begin;
select plan(22);

insert into auth.users (id, email, aud, role, is_anonymous) values
  ('c6000000-0000-0000-0000-000000000001', 'rhost@example.com', 'authenticated', 'authenticated', false),
  ('c6000000-0000-0000-0000-000000000002', 'rfriend@example.com', 'authenticated', 'authenticated', false),
  ('c6000000-0000-0000-0000-000000000003', 'rother@example.com', 'authenticated', 'authenticated', false);
insert into public.profiles (id, handle) values ('c6000000-0000-0000-0000-000000000001', 'rhost'), ('c6000000-0000-0000-0000-000000000002', 'rfriend'),
  ('c6000000-0000-0000-0000-000000000003', 'rother');
select private.grant_entitlement('rhost@example.com', 'pro', interval '30 days');
create function pg_temp.as_user(i int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'c6000000-0000-0000-0000-' || lpad(i::text, 12, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(i int) returns uuid language sql as $$ select ('c6000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid $$;
create temp table t (k text primary key, v text);
grant all on t to authenticated;

-- blocks: yours alone
select pg_temp.as_user(2);
set local role authenticated;
select lives_ok($$ insert into public.blocks (blocked) values (pg_temp.uid(1)) $$, 'rfriend blocks rhost');
select throws_ok($$ insert into public.blocks (blocked) values (pg_temp.uid(2)) $$, '23514', null, 'not yourself');
select throws_ok($$ insert into public.blocks (blocker, blocked) values (pg_temp.uid(3), pg_temp.uid(1)) $$, '42501', null, 'not for someone else');
select is((select count(*)::int from public.blocks), 1, 'you see your block');
reset role;
select pg_temp.as_user(3);
set local role authenticated;
select is((select count(*)::int from public.blocks), 0, 'someone else doesn''t');
reset role;

-- invites: rhost can't invite rfriend, who's blocked them (by username or email); rother still can be
select pg_temp.as_user(1);
insert into t select 'c', (public.create_contest('Block Comp', wave => 'point', end_minutes => 10, mode => 'open')).id;
select throws_ok($$ select public.invite_to_contest((select v::uuid from t where k = 'c'), 'rfriend') $$, '42501', 'cant_invite', 'blocked: not by username');
select throws_ok($$ select public.invite_by_email((select v::uuid from t where k = 'c'), 'RFriend@example.com') $$, '42501', 'cant_invite', '... nor by email');
select lives_ok($$ select public.invite_to_contest((select v::uuid from t where k = 'c'), 'rother') $$, 'someone else is invited');

-- my_blocked_entrants: rhost joins their own contest; rfriend sees them as blocked, rother doesn't
select public.join_contest((select code from public.contests where id = (select v::uuid from t where k = 'c')));
select pg_temp.as_user(2);
select is((select count(*)::int from public.my_blocked_entrants((select v::uuid from t where k = 'c'))), 1, 'rfriend: rhost''s entry is blocked');
select pg_temp.as_user(3);
select is((select count(*)::int from public.my_blocked_entrants((select v::uuid from t where k = 'c'))), 0, 'rother: nobody blocked');

-- unblock
select pg_temp.as_user(2);
set local role authenticated;
delete from public.blocks where blocked = pg_temp.uid(1);
select is((select count(*)::int from public.blocks), 0, 'unblocked');
reset role;

-- reports
select pg_temp.as_user(2);
select isnt(public.report('surfer', target_user => pg_temp.uid(1), reason => 'name', note => '  rude name  '), null, 'report a surfer');
select is((select note from public.reports where reporter = pg_temp.uid(2) order by created_at desc limit 1), 'rude name', '... the note trimmed');
select is((select target_user from public.reports where kind = 'contest' and reporter = pg_temp.uid(2)), null, 'no contest report yet');
select isnt(public.report('contest', contest_id => (select v::uuid from t where k = 'c'), reason => 'other'), null, 'report a contest');
select is((select target_user from public.reports where kind = 'contest' and reporter = pg_temp.uid(2)), pg_temp.uid(1), '... its host is who it''s about');
select throws_ok($$ select public.report('surfer', target_user => pg_temp.uid(2)) $$, '22023', 'your_own', 'not yourself');
select throws_ok($$ select public.report('break', break_id => gen_random_uuid()) $$, 'P0002', 'nothing_to_report', 'a break that isn''t there (or is private)');
select throws_ok($$ select public.report('surfer', target_user => pg_temp.uid(1), reason => 'boring') $$, '22023', 'bad_reason', 'a known reason');
set local role authenticated;
select throws_ok($$ select count(*) from public.reports $$, '42501', null, 'players can''t read reports');
reset role;
insert into public.reports (reporter, kind, target_user, reason) select pg_temp.uid(2), 'surfer', pg_temp.uid(1), 'other' from generate_series(1, 18);
select throws_ok($$ select public.report('surfer', target_user => pg_temp.uid(1)) $$, '23514', 'too_many_reports', '20 a day');
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.report('surfer', target_user => pg_temp.uid(1)) $$, '42501', 'sign_in', 'signed out: no');

select * from finish();
rollback;
