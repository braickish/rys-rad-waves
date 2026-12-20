-- Live heats nobody closed (the user, 2026-12-20: "The First Ever", a Live contest from 2026-11-26, still showed its heat
-- as on, and Back in let them surf it again). A Live heat closes when everyone in it has finished, or when someone still
-- in the game calls close_heat after the horn. Leave before either and it stayed live for good, and its contest running.
-- The 5-minute tick (private.tick_open_contests, cron 'open-contests') now closes any Live heat past its horn and grace
-- too: the round goes on as if they'd stayed (the next round, if any, is built and closes the same way), and the contest
-- ends. Waves were never taken after the horn (submit_ride), so no score changes.

create or replace function private.tick_open_contests()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  h record;
  started int := 0;
  cancelled int := 0;
  closed int := 0;
  waiting int := 0;
  queued int := 0;
begin
  -- sign-up over
  for c in select x.id from public.contests x
           where x.mode = 'open' and x.state = 'lobby' and x.signup_ends_at <= now()
           order by x.signup_ends_at for update skip locked loop
    if (select count(*) from public.entrants e where e.contest_id = c.id) >= 2 then
      perform private.open_round_one(c.id); started := started + 1;
    else
      update public.contests x set state = 'cancelled', ended_at = now() where x.id = c.id; cancelled := cancelled + 1;
    end if;
  end loop;
  -- heats over (a round at a time: closing a round's last heat builds the next, which waits for the next tick; in a
  -- Condensed contest it plays out the rest at once)
  for h in select x.id from public.heats x join public.contests y on y.id = x.contest_id
           where y.mode = 'open' and y.state = 'running' and x.state = 'live' and x.session_of is null and x.starts_at <= now()
           order by x.round, x.number loop
    begin
      if private.close_heat_now(h.id, true) then closed := closed + 1;
      elsif exists (select 1 from public.heats x where x.id = h.id and x.state = 'live') then waiting := waiting + 1; end if;
    exception when others then
      raise warning 'tick_open_contests: heat %: %', h.id, sqlerrm;
    end;
  end loop;
  -- Live heats left behind: past the horn and its grace, closed here (a Live heat closes when everyone's finished, or
  -- when someone still in the game asks after the horn; nobody did when everyone left early)
  for h in select x.id from public.heats x join public.contests y on y.id = x.contest_id
           where y.mode = 'live' and y.state = 'running' and x.state = 'live' and now() > x.ends_at + private.ride_grace()
           order by x.round, x.number loop
    begin
      if private.close_heat_now(h.id, true) then closed := closed + 1; end if;
    exception when others then
      raise warning 'tick_open_contests: live heat %: %', h.id, sqlerrm;
    end;
  end loop;
  -- the emails
  begin
    queued := private.queue_notices();
    if exists (select 1 from private.notices x where x.sent_at is null and x.tries < 3) then perform private.call_function('contest-notices'); end if;
  exception when others then
    raise warning 'tick_open_contests: notices: %', sqlerrm;
  end;
  return jsonb_build_object('started', started, 'cancelled', cancelled, 'closed', closed, 'waiting', waiting, 'queued', queued);
end;
$$;
