-- npm run test:db: push notifications (migration 20261218000000_push.sql). A phone's token is the signed-in user's (and moves
-- with the phone); you see only your own; the host of a live contest calls everyone in (once in 10 minutes, not those who
-- blocked them, not those without a phone or with notifications off); an invite by username queues a push; take_notices
-- says how each goes (no email for the push-only kinds).
begin;
select plan(23);

insert into auth.users (id, email, aud, role, is_anonymous) values
  ('c7000000-0000-0000-0000-000000000001', 'phost@example.com', 'authenticated', 'authenticated', false),
  ('c7000000-0000-0000-0000-000000000002', 'pone@example.com', 'authenticated', 'authenticated', false),
  ('c7000000-0000-0000-0000-000000000003', 'ptwo@example.com', 'authenticated', 'authenticated', false),
  ('c7000000-0000-0000-0000-000000000004', 'pthree@example.com', 'authenticated', 'authenticated', false),
  ('c7000000-0000-0000-0000-000000000005', null, 'authenticated', 'authenticated', true);
insert into public.profiles (id, handle) values ('c7000000-0000-0000-0000-000000000001', 'phost'), ('c7000000-0000-0000-0000-000000000002', 'pone'),
  ('c7000000-0000-0000-0000-000000000003', 'ptwo'), ('c7000000-0000-0000-0000-000000000004', 'pthree');
select private.grant_entitlement('phost@example.com', 'pro', interval '30 days');
create function pg_temp.as_user(i int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'c7000000-0000-0000-0000-' || lpad(i::text, 12, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(i int) returns uuid language sql as $$ select ('c7000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid $$;
create function pg_temp.tok(i int) returns text language sql as $$ select repeat(lpad(i::text, 2, '0'), 32) $$;
create temp table t (k text primary key, v text);
grant all on t to authenticated, service_role;

-- tokens: yours; checked; a phone that changes accounts moves over
select pg_temp.as_user(2);
select lives_ok($$ select public.register_push(pg_temp.tok(2)) $$, 'pone registers their phone');
select throws_ok($$ select public.register_push('not a token') $$, '22023', 'bad_token', 'a token is hex');
select lives_ok($$ select public.register_push(pg_temp.tok(2)) $$, 'registering again is fine');
select pg_temp.as_user(3);
select public.register_push(pg_temp.tok(3));
select public.register_push(pg_temp.tok(9));
select pg_temp.as_user(4);
select public.register_push(pg_temp.tok(9)); -- (ptwo's second phone, now pthree's)
select is((select user_id from public.push_tokens where token = pg_temp.tok(9)), pg_temp.uid(4), 'a phone signed in to another account moves over');
set local role authenticated;
select is((select count(*)::int from public.push_tokens), 1, 'you see only your own phones');
select throws_ok($$ insert into public.push_tokens (token) values (pg_temp.tok(7)) $$, '42501', null, 'not written straight to the table');
reset role;
select pg_temp.as_user(2);
select public.unregister_push(pg_temp.tok(3)); -- (not theirs: nothing)
select is((select count(*)::int from public.push_tokens where token = pg_temp.tok(3)), 1, 'you can''t unregister someone else''s phone');
select pg_temp.as_user(4);
select public.unregister_push(pg_temp.tok(9));
select is((select count(*)::int from public.push_tokens where user_id = pg_temp.uid(4)), 0, 'signing out: the phone is gone');
select pg_temp.as_user(5);
select public.register_push(pg_temp.tok(5)); -- (a guest in the app)
select is((select count(*)::int from public.push_tokens where user_id = pg_temp.uid(5)), 1, 'a guest''s phone too');
select pg_temp.as_user(4);
select public.register_push(pg_temp.tok(4));
update public.profiles set contest_push = false where id = pg_temp.uid(4); -- (pthree turned notifications off)

-- call_in: a live contest; everyone joins
select pg_temp.as_user(1);
insert into t select 'c', (public.create_contest('Push Comp', wave => 'point', end_minutes => 10)).id;
insert into t select 'code', code from public.contests where id = (select v::uuid from t where k = 'c');
select public.join_contest((select v from t where k = 'code'));
select pg_temp.as_user(2); select public.join_contest((select v from t where k = 'code'));
select pg_temp.as_user(3); select public.join_contest((select v from t where k = 'code'));
select pg_temp.as_user(4); select public.join_contest((select v from t where k = 'code'));
select pg_temp.as_user(5); select public.join_contest((select v from t where k = 'code'), 'Guesty');
select pg_temp.as_user(3);
set local role authenticated;
insert into public.blocks (blocked) values (pg_temp.uid(1)); -- (ptwo blocked the host)
reset role;
select throws_ok($$ select public.call_in((select v::uuid from t where k = 'c')) $$, '42501', 'not_host', 'only the host calls everyone in');
select pg_temp.as_user(1);
select is(public.call_in((select v::uuid from t where k = 'c')), 2, 'the host calls in pone and the guest (not ptwo, who blocked them; not pthree, notifications off)');
select is((select array_agg(user_id order by user_id) from private.notices where contest_id = (select v::uuid from t where k = 'c') and kind = 'call_in'),
  array[pg_temp.uid(2), pg_temp.uid(5)], '... queued for those two');
select throws_ok($$ select public.call_in((select v::uuid from t where k = 'c')) $$, '55000', 'called_recently', 'once in 10 minutes');
update private.notices set created_at = now() - interval '11 minutes' where kind = 'call_in';
select is(public.call_in((select v::uuid from t where k = 'c')), 2, 'after 10 minutes, again');

-- take_notices: no email for call_in; the phones; the host's name
select pg_temp.as_user(1);
set local role service_role;
insert into t select 'taken', public.take_notices(50)::text;
reset role;
select is((select count(*)::int from jsonb_array_elements((select v::jsonb from t where k = 'taken')) x where x ->> 'kind' = 'call_in'), 4, 'the call-ins are taken to send');
select is((select count(*)::int from jsonb_array_elements((select v::jsonb from t where k = 'taken')) x where x ->> 'kind' = 'call_in' and x -> 'email' <> 'null'::jsonb), 0, '... none by email');
select is((select x -> 'push' from jsonb_array_elements((select v::jsonb from t where k = 'taken')) x where x ->> 'kind' = 'call_in' limit 1) is not null, true, '... each with its phones');
select is((select x ->> 'host' from jsonb_array_elements((select v::jsonb from t where k = 'taken')) x where x ->> 'kind' = 'call_in' limit 1), 'phost', '... and who''s calling');
select is((select x -> 'heat' from jsonb_array_elements((select v::jsonb from t where k = 'taken')) x where x ->> 'kind' = 'call_in' limit 1), 'null'::jsonb, '... no heat');

-- not in the lobby any more: no call
update public.contests set state = 'running' where id = (select v::uuid from t where k = 'c');
update private.notices set created_at = now() - interval '11 minutes' where kind = 'call_in';
select throws_ok($$ select public.call_in((select v::uuid from t where k = 'c')) $$, '55000', 'not_in_lobby', 'not once it''s started');

-- an invite by username: a push for pone (a phone), none for pthree (notifications off)
insert into t select 'o', (public.create_contest('Push Open', wave => 'point', end_minutes => 10, mode => 'open', entry => 'invite')).id;
select public.invite_to_contest((select v::uuid from t where k = 'o'), 'pone');
select public.invite_to_contest((select v::uuid from t where k = 'o'), 'pthree');
select is((select count(*)::int from private.notices where contest_id = (select v::uuid from t where k = 'o') and kind = 'invite' and user_id = pg_temp.uid(2)), 1, 'an invite by username queues a push');
select is((select count(*)::int from private.notices where contest_id = (select v::uuid from t where k = 'o') and kind = 'invite' and user_id = pg_temp.uid(4)), 0, '... not when notifications are off');

-- the phones' owner deletes their account: the phones go too
delete from auth.users where id = pg_temp.uid(2);
select is((select count(*)::int from public.push_tokens where user_id = pg_temp.uid(2)), 0, 'an account deleted: its phones too');

select * from finish();
rollback;
