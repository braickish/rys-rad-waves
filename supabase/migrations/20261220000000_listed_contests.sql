-- Listing an Open contest under Compete's "Open to join" is its own setting (the user, 2026-12-20: "I could see using those
-- in ways you wanted the link for anyone but only wanted to send that link to friends"). Until now a public Open contest
-- anyone could enter was listed; now only one its host chose to list.
--
-- * contests.listed  shown under Open to join (src/contest-list.js) while sign-up is on: Open contests anyone with the link
--                    can enter only. Anyone can read a listed contest (as a public one), so strangers can find it.
-- * create_contest   takes listed (false by default, so older app bundles make unlisted ones)
-- The public Open contests that were being listed stay listed.

alter table public.contests add column listed boolean not null default false,
  add constraint listed_open check (not listed or (mode = 'open' and entry = 'open'));
update public.contests set listed = true where visibility = 'public' and mode = 'open' and entry = 'open';
create index contests_listed on public.contests (signup_ends_at) where listed and state = 'lobby';

create or replace function private.can_see_contest(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.contests c
    where c.id = cid
      and (c.visibility = 'public' or c.listed or c.host = auth.uid()
           or exists (select 1 from public.entrants e where e.contest_id = c.id and e.user_id = auth.uid())
           or private.invited_me(c.id))
  )
$$;

-- ---- create_contest: and whether it's listed ----
drop function public.create_contest(text, text, uuid, numeric, int, int, text, text, text, numeric[], text, numeric);
create function public.create_contest(
  name text, wave text default null, break_id uuid default null,
  end_minutes numeric default null, end_waves int default null,
  max_entrants int default 8, visibility text default 'unlisted',
  mode text default 'live', open_format text default 'rounds', round_hours numeric[] default '{24}',
  entry text default 'invite', signup_hours numeric default 24, listed boolean default false
)
returns public.contests
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  b record;
  s jsonb;
  c public.contests;
  open boolean := create_contest.mode = 'open';
begin
  if not private.is_member(uid) then perform private.fail('sign_in', '42501'); end if;
  if not private.user_has_entitlement(uid, 'pro') then perform private.fail('pro_needed', '42501'); end if;
  if (select count(*) from public.contests x where x.host = uid and x.state in ('lobby', 'running')) >= 3 then
    perform private.fail('too_many_contests', '23514');
  end if;
  name := btrim(coalesce(name, ''));
  if private.text_blocked(name) then perform private.fail('contest_name_blocked', '23514'); end if;
  if (wave is null) = (break_id is null) then perform private.fail('one_spot', '22023'); end if;
  if wave is not null then
    if not private.contest_wave(wave) then perform private.fail('no_such_wave', '22023'); end if;
    s := jsonb_build_object('wave', wave);
  else
    select br.id, br.name, br.ride into b from public.breaks br
      where br.id = create_contest.break_id and (br.owner = uid or br.visibility <> 'private');
    if not found then perform private.fail('no_such_break', '22023'); end if;
    if b.ride is null then perform private.fail('break_not_rideable', '22023'); end if;
    s := jsonb_build_object('break_id', b.id, 'name', b.name, 'ride', b.ride);
  end if;
  if create_contest.mode not in ('live', 'open') then perform private.fail('bad_mode', '22023'); end if;
  if open then
    if create_contest.open_format is null or create_contest.open_format not in ('rounds', 'condensed') then perform private.fail('bad_format', '22023'); end if;
    if create_contest.entry not in ('invite', 'open') or create_contest.entry is null then perform private.fail('bad_entry', '22023'); end if;
    if create_contest.round_hours is null or cardinality(create_contest.round_hours) not between 1 and 5
       or not (1 <= all (create_contest.round_hours) and 168 >= all (create_contest.round_hours))
       or (create_contest.open_format = 'condensed' and cardinality(create_contest.round_hours) <> 1) then -- (Condensed: one window)
      perform private.fail('bad_round_hours', '22023');
    end if;
    if create_contest.signup_hours is null or create_contest.signup_hours not between 1 and 168 then
      perform private.fail('bad_signup_hours', '22023');
    end if;
  end if;
  insert into public.contests (code, host, name, spot, seed, end_minutes, end_waves, max_entrants, visibility, format, heat_size, advance,
                               mode, open_format, round_hours, entry, signup_ends_at, listed)
  values (private.contest_code(), uid, name, s, floor(random() * 2147483647)::int, create_contest.end_minutes,
          create_contest.end_waves, create_contest.max_entrants, create_contest.visibility,
          'bracket', 4, 2,
          create_contest.mode,
          case when open then create_contest.open_format end,
          case when open then create_contest.round_hours end,
          case when open then create_contest.entry end,
          case when open then now() + create_contest.signup_hours * interval '1 hour' end,
          open and create_contest.entry = 'open' and coalesce(create_contest.listed, false))
  returning * into c;
  return c;
end;
$$;

revoke all on function public.create_contest(text, text, uuid, numeric, int, int, text, text, text, numeric[], text, numeric, boolean) from public;
grant execute on function public.create_contest(text, text, uuid, numeric, int, int, text, text, text, numeric[], text, numeric, boolean) to authenticated;
