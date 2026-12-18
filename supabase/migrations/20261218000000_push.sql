-- Push notifications on the iOS app (the user, 2026-12-18): the contest reminders the emails send, on the phone too, and two
-- that only make sense as a push: the host calling everyone into a live contest's lobby, and an invite by username.
--
-- * public.push_tokens                 a phone's APNs token, whose it is (the app registers it signed in: register_push)
-- * public.register_push(token)        this phone's token is yours (a phone that changed hands, or accounts, moves over)
-- * public.unregister_push(token)      signing out: this phone stops getting yours
-- * profiles.contest_push              contest notifications on your phones (the account page), as contest_emails is for email
-- * private.notices                    now also by contest (contest_id, no heat) and two push-only kinds:
--     call_in   the host of a live contest, in its lobby, calls everyone entered in (public.call_in, once in 10 minutes)
--     invite    you were invited by username (a trigger on public.invites)
-- * take_notices                       says, for each, the email (when it goes by email) and the phones (when by push)
--
-- The send: the contest-notices Edge Function, as before (an email and/or a push to each phone; Apple's APNs).

create table public.push_tokens (
  token text primary key check (token ~ '^[0-9a-f]{32,200}$'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  platform text not null default 'ios' check (platform in ('ios')),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index push_tokens_user on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from public, anon, authenticated;
grant select on public.push_tokens to authenticated;
create policy "your own phones" on public.push_tokens for select to authenticated using (user_id = (select auth.uid()));

create function public.register_push(token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then perform private.fail('sign_in', '42501'); end if;
  if token is null or token !~ '^[0-9a-f]{32,200}$' then perform private.fail('bad_token', '22023'); end if;
  insert into public.push_tokens (token, user_id) values (token, auth.uid())
  on conflict on constraint push_tokens_pkey do update set user_id = excluded.user_id, seen_at = now();
  -- (ten phones each at most: the oldest go)
  delete from public.push_tokens t where t.user_id = auth.uid() and t.token in (
    select x.token from public.push_tokens x where x.user_id = auth.uid() order by x.seen_at desc offset 10);
end;
$$;

create function public.unregister_push(token text)
returns void
language sql
security definer
set search_path = ''
as $$ delete from public.push_tokens t where t.token = unregister_push.token and t.user_id = auth.uid() $$;

revoke all on function public.register_push(text), public.unregister_push(text) from public, anon;
grant execute on function public.register_push(text), public.unregister_push(text) to authenticated;

alter table public.profiles add column contest_push boolean not null default true;
grant update (contest_push) on public.profiles to authenticated;

-- (who gets a push: phones registered, and notifications not turned off)
create function private.pushable(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.push_tokens t where t.user_id = uid)
     and coalesce((select p.contest_push from public.profiles p where p.id = uid), true)
$$;
revoke all on function private.pushable(uuid) from public;

alter table private.notices alter column heat_id drop not null;
alter table private.notices add column contest_id uuid references public.contests (id) on delete cascade;
alter table private.notices drop constraint notices_kind_check;
alter table private.notices add constraint notices_kind_check
  check (kind in ('round_open', 'closing_soon', 'results', 'call_in', 'invite'));
alter table private.notices add constraint notices_what check ((heat_id is null) <> (contest_id is null));

-- The tick's notices (Open contests), as before (20261128010000_condensed.sql), now for whoever can get them by email or by push.
create or replace function private.queue_notices()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  with who as (
    select h.id as heat_id, h.contest_id, e.user_id, h.state, h.round, h.window_ends_at, h.starts_at, h.closed_at, h.session_of,
           he.started_at, he.finished_at, he.advanced, c.open_format
    from public.heat_entries he
    join public.heats h on h.id = he.heat_id
    join public.contests c on c.id = h.contest_id
    join public.entrants e on e.id = he.entrant_id
    join auth.users u on u.id = e.user_id
    left join public.profiles p on p.id = e.user_id
    where c.mode = 'open' and c.state <> 'cancelled'
      and ((not coalesce(u.is_anonymous, false) and u.email is not null and coalesce(p.contest_emails, true)) or private.pushable(e.user_id))
  ), due as (
    select heat_id, user_id, 'round_open' as kind from who
     where state = 'live' and round = 1 and session_of is null and started_at is null and now() < window_ends_at
    union all
    select heat_id, user_id, 'closing_soon' from who w
     where state = 'live' and started_at is null and finished_at is null and now() < window_ends_at
       and now() >= window_ends_at - least(interval '3 hours', (window_ends_at - starts_at) / 4)
       and (open_format <> 'condensed'
            or (not exists (select 1 from who w2 where w2.contest_id = w.contest_id and w2.user_id = w.user_id and w2.state = 'live'
                            and w2.started_at is null and w2.round < w.round)
                and not exists (select 1 from private.notices k join public.heats y on y.id = k.heat_id
                                where y.contest_id = w.contest_id and k.user_id = w.user_id and k.kind = 'closing_soon')))
    union all
    select heat_id, user_id, 'results' from who
     where state = 'done' and session_of is null and closed_at > now() - interval '1 day'
       and (open_format <> 'condensed' or advanced is not true)
  )
  insert into private.notices (heat_id, user_id, kind) select heat_id, user_id, kind from due
  on conflict (heat_id, user_id, kind) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- What each notice says, as before, and how it goes: `email` (the address: the reminders, to members who get contest emails;
-- the push-only kinds, none) and `push` (the phones' tokens, when contest_push is on). The host's name for call_in and invite.
create or replace function public.take_notices(n int default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare out jsonb;
begin
  with picked as (
    select x.id from private.notices x
    where x.sent_at is null and x.tries < 3
    order by x.created_at
    limit least(greatest(coalesce(n, 20), 1), 50)
    for update skip locked
  ), claimed as (
    update private.notices x set sent_at = now(), tries = x.tries + 1 from picked where x.id = picked.id
    returning x.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id, 'kind', k.kind, 'handle', p.handle,
    'email', case when k.kind in ('round_open', 'closing_soon', 'results') and not coalesce(u.is_anonymous, false)
                   and coalesce(p.contest_emails, true) then u.email end,
    'push', case when coalesce(p.contest_push, true)
                 then (select jsonb_agg(t.token order by t.seen_at desc) from public.push_tokens t where t.user_id = k.user_id) end,
    'host', coalesce((select e.name from public.entrants e where e.contest_id = c.id and e.user_id = c.host limit 1),
                     (select hp.handle from public.profiles hp where hp.id = c.host)),
    'contest', jsonb_build_object('code', c.code, 'name', c.name, 'state', c.state, 'condensed', c.open_format = 'condensed',
      'rounds', (select max(y.round) from public.heats y where y.contest_id = c.id),
      'spot', coalesce(c.spot ->> 'name', c.spot ->> 'wave'), 'end_minutes', c.end_minutes, 'end_waves', c.end_waves),
    'heat', case when h.id is not null then jsonb_build_object('id', h.id, 'round', h.round, 'number', h.number, 'window_ends_at', h.window_ends_at,
      'final', case when h.session_of is null
                    then (select count(*) from public.heats y where y.contest_id = c.id and y.round = h.round and y.session_of is null) = 1
                    else h.round = (select max(y.round) from public.heats y where y.contest_id = c.id) end) end,
    'me', case when h.id is not null then (select jsonb_build_object('place', he.place, 'total', he.total, 'advanced', he.advanced, 'surfed', he.started_at is not null)
           from public.heat_entries he join public.entrants e on e.id = he.entrant_id where he.heat_id = h.id and e.user_id = k.user_id) end,
    'winner', case when h.id is not null then (select e.name from public.heat_entries he join public.entrants e on e.id = he.entrant_id
               where he.heat_id = h.id and he.place = 1 order by he.total desc nulls last limit 1) end,
    'next', case when h.id is not null and c.open_format is distinct from 'condensed' then
            (select jsonb_build_object('round', y.round, 'window_ends_at', y.window_ends_at)
             from public.heats y join public.heat_entries he on he.heat_id = y.id join public.entrants e on e.id = he.entrant_id
             where y.contest_id = c.id and y.round = h.round + 1 and y.session_of is null and e.user_id = k.user_id limit 1) end
  )), '[]'::jsonb) into out
  from claimed k
  join auth.users u on u.id = k.user_id
  left join public.profiles p on p.id = k.user_id
  left join public.heats h on h.id = k.heat_id
  join public.contests c on c.id = coalesce(k.contest_id, h.contest_id);
  return out;
end;
$$;
revoke all on function public.take_notices(int) from public, anon, authenticated;
grant execute on function public.take_notices(int) to service_role;

-- The host of a live contest, in its lobby: everyone entered (but the host, and anyone who blocked them) who can get a push.
-- Once in 10 minutes. Returns how many phones' owners were called.
create function public.call_in(contest_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  n int;
begin
  if auth.uid() is null then perform private.fail('sign_in', '42501'); end if;
  select x.* into c from public.contests x where x.id = call_in.contest_id;
  if c.id is null or c.host is distinct from auth.uid() then perform private.fail('not_host', '42501'); end if;
  if c.mode <> 'live' or c.state <> 'lobby' then perform private.fail('not_in_lobby', '55000'); end if;
  if exists (select 1 from private.notices k where k.contest_id = c.id and k.kind = 'call_in' and k.created_at > now() - interval '10 minutes') then
    perform private.fail('called_recently', '55000');
  end if;
  insert into private.notices (contest_id, user_id, kind)
  select distinct c.id, e.user_id, 'call_in' from public.entrants e
  where e.contest_id = c.id and e.user_id is distinct from c.host and e.user_id is not null and private.pushable(e.user_id)
    and not exists (select 1 from public.blocks b where b.blocker = e.user_id and b.blocked = c.host);
  get diagnostics n = row_count;
  if n > 0 then perform private.call_function('contest-notices'); end if;
  return n;
end;
$$;
revoke all on function public.call_in(uuid) from public, anon;
grant execute on function public.call_in(uuid) to authenticated;

-- An invite by username: a push to the one invited (an email invite has its own email: contest-invite)
create function private.invite_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is not null and private.pushable(new.user_id) then
    insert into private.notices (contest_id, user_id, kind) values (new.contest_id, new.user_id, 'invite');
    perform private.call_function('contest-notices');
  end if;
  return new;
end;
$$;
create trigger invites_push after insert on public.invites for each row execute function private.invite_push();
