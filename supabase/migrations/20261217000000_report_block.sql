-- Report and Block (App Store Guideline 1.2: apps with content from other players need a way to report it and to block
-- abusive players; the user, 2026-12-17). What players write that others see is names: handles, display names, cities,
-- break names, contest names and guests' nicknames (all through private.text_blocked already).
--
-- * public.blocks            who you've blocked. Theirs disappear for you (src/safety.js: their profile, breaks and
--                            results; their name in contests reads "Blocked surfer"), and they can't invite you.
-- * public.my_blocked_entrants(contest)  the entrants in a contest you've blocked (to hide their names)
-- * public.reports           what's been reported; only the service role reads it. Each one is emailed to us (the
--                            report Edge Function) to act on within a day (app/README.md "Reports").
-- * public.report(...)       you report a surfer, a break or a contest (20 a day at most)

-- ---- blocks ----
create table public.blocks (
  blocker uuid not null default auth.uid() references auth.users (id) on delete cascade,
  blocked uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  constraint not_yourself check (blocker <> blocked)
);
alter table public.blocks enable row level security;
create policy "your blocks" on public.blocks for select to authenticated using (blocker = (select auth.uid()));
create policy "you block" on public.blocks for insert to authenticated with check (blocker = (select auth.uid()));
create policy "you unblock" on public.blocks for delete to authenticated using (blocker = (select auth.uid()));
revoke all on public.blocks from public, anon, authenticated;
grant select, insert, delete on public.blocks to authenticated;

-- (at most 1000 each: plenty, and the table can't be filled)
create function private.blocks_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.blocks b where b.blocker = new.blocker) >= 1000 then perform private.fail('too_many_blocks', '23514'); end if;
  return new;
end;
$$;
create trigger blocks_limit before insert on public.blocks for each row execute function private.blocks_limit();

create function public.my_blocked_entrants(contest_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.entrants e join public.blocks b on b.blocked = e.user_id
   where e.contest_id = my_blocked_entrants.contest_id and b.blocker = auth.uid();
$$;
revoke all on function public.my_blocked_entrants(uuid) from public;
grant execute on function public.my_blocked_entrants(uuid) to anon, authenticated;

-- Someone who's blocked a contest's host isn't invited to it, by username or by email (the host is told only that they
-- can't be invited)
create function private.invites_blocked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  host uuid;
  who uuid := new.user_id;
begin
  select c.host into host from public.contests c where c.id = new.contest_id;
  if who is null and new.email is not null then select u.id into who from auth.users u where lower(u.email) = lower(new.email) limit 1; end if;
  if who is not null and exists (select 1 from public.blocks b where b.blocker = who and b.blocked = host) then
    perform private.fail('cant_invite', '42501');
  end if;
  return new;
end;
$$;
create trigger invites_blocked before insert on public.invites for each row execute function private.invites_blocked();

-- ---- reports ----
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('surfer', 'break', 'contest')),
  target_user uuid references auth.users (id) on delete set null, -- (the surfer; a break's owner; a contest's host)
  break_id uuid references public.breaks (id) on delete set null,
  contest_id uuid references public.contests (id) on delete set null,
  reason text not null check (reason in ('name', 'harassment', 'cheating', 'other')),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  emailed_at timestamptz,
  handled_at timestamptz,
  handled_note text
);
create index reports_open on public.reports (created_at) where handled_at is null;
create index reports_by on public.reports (reporter, created_at);
alter table public.reports enable row level security;
revoke all on public.reports from public, anon, authenticated;

create function public.report(kind text, target_user uuid default null, break_id uuid default null, contest_id uuid default null,
  reason text default 'other', note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  who uuid := report.target_user;
  new_id uuid;
begin
  if me is null then perform private.fail('sign_in', '42501'); end if;
  if (select count(*) from public.reports r where r.reporter = me and r.created_at > now() - interval '1 day') >= 20 then
    perform private.fail('too_many_reports', '23514');
  end if;
  if report.reason not in ('name', 'harassment', 'cheating', 'other') then perform private.fail('bad_reason', '22023'); end if;
  if report.kind = 'surfer' then
    if who is null or not exists (select 1 from auth.users u where u.id = who) then perform private.fail('nothing_to_report', 'P0002'); end if;
  elsif report.kind = 'break' then
    select b.owner into who from public.breaks b where b.id = report.break_id and b.visibility <> 'private';
    if who is null then perform private.fail('nothing_to_report', 'P0002'); end if;
  elsif report.kind = 'contest' then
    select c.host into who from public.contests c where c.id = report.contest_id;
    if not found then perform private.fail('nothing_to_report', 'P0002'); end if;
  else
    perform private.fail('bad_kind', '22023');
  end if;
  if who = me then perform private.fail('your_own', '22023'); end if;
  insert into public.reports (reporter, kind, target_user, break_id, contest_id, reason, note)
  values (me, report.kind, who, case when report.kind = 'break' then report.break_id end,
    case when report.kind = 'contest' then report.contest_id end, report.reason, nullif(left(btrim(coalesce(report.note, '')), 500), ''))
  returning reports.id into new_id;
  return new_id;
end;
$$;
revoke all on function public.report(text, uuid, uuid, uuid, text, text) from public;
grant execute on function public.report(text, uuid, uuid, uuid, text, text) to authenticated;
