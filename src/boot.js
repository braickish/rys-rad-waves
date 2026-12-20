// The game page's entry. `index.html?break=<id>` (accounts plan task 7) surfs a saved break: its ride is fetched first and
// handed to the game the way the builder's DROP IN does (?wave=built&play#built=...). Every other link starts the game at
// once (supabase-js is only loaded here for a break link). `&pick` (Free surf's list of your breaks) loads it without
// dropping in.
import { resumeIfUpdated, updateNow } from './native.js';
if (resumeIfUpdated()) await new Promise(() => {}); // (the iOS app, back from updating before a heat: to where it was)
const q = new URLSearchParams(location.search), id = q.get('break');
let note = null;
if (id && !/built=/.test(location.hash)) {
  try {
    const [{ getBreak }, { encodeBuilt }] = await Promise.all([import('./breaks.js'), import('./waves/built.js')]);
    const b = await getBreak(id);
    if (b?.ride) {
      q.set('wave', 'built');
      if (q.has('pick')) q.delete('pick'); else q.set('play', ''); // (?pick: picked from Free surf's list, so it waits for DROP IN)
      history.replaceState(null, '', `${location.pathname}?${q.toString().replace(/play=(&|$)/, 'play$1')}#built=${await encodeBuilt(b.ride)}`);
    } else note = b ? `“${b.name}” doesn't make a wave you can ride yet.` : "That break is private, or it's gone.";
  } catch (e) { console.warn('break', e); note = "Couldn't load that break. Check your connection."; }
}
// `index.html?contest=<code>&go` (accounts plan tasks 11-12): the lobby's countdown ended; the heat is set up from the
// contest (its wave or its break's ride, its length, the heat's seed, your jersey, no bots) and drops in, live
// (window.__contestHeat: the heat, your entry, everyone in it, for src/live-heat.js). A reload in the heat
// (`?contest=<code>&heat=...`) rejoins it. Not in it, not started, or over: back to the lobby, which says why.
// An Open heat (plans/2026-11-27-open-contests.md): dropping in is your one try (start_my_heat starts your clock, or
// gives back the start you already made), the clock runs from your own start, and nobody else is on your board.
const code = q.get('contest');
if (code && (q.has('go') || q.has('heat'))) {
  await updateNow((t) => { // (the iOS app on an older game: update first, so the heat runs today's physics)
    const el = Object.assign(document.createElement('div'), { textContent: t });
    el.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;z-index:99;background:#0b2a3acc;color:#fff;font:700 20px Rubik,sans-serif';
    document.body.append(el);
  });
  q.delete('go');
  let hash = location.hash, live = false;
  try {
    const [acct, { contestByCode, readContest, heatParam, startMyHeat, heatSeconds }, { encodeBuilt }] = await Promise.all([import('./account.js'), import('./contests.js'), import('./waves/built.js')]);
    await acct.initAccount();
    const p = await contestByCode(code), r = p && acct.currentUser() ? await readContest(p.id) : null;
    const mine = r?.entrants.find((e) => e.user_id === acct.currentUser().id);
    const open = r?.contest.mode === 'open';
    let mineStart = null; // (Open: your own start)
    if (open && r?.heat && mine && r.heat.state === 'live') {
      const entry = r.heat.heat_entries.find((x) => x.entrant_id === mine.id);
      const on = (t) => Date.now() < Date.parse(t) + (heatSeconds(r.contest) - 5) * 1000; // (before your horn, with a moment to catch a wave)
      if (!entry.finished_at && (entry.started_at ? on(entry.started_at) : Date.parse(r.heat.window_ends_at) > Date.now())) {
        mineStart = (await startMyHeat(r.heat.id).catch((e) => { console.warn('start', e); return null; }))?.started_at || null;
        if (mineStart && !on(mineStart)) mineStart = null;
      }
    }
    const liveOn = !open && Date.now() < Date.parse(r?.heat?.ends_at) - 5000; // (a Live heat: only before its horn, never one left on: the lobby closes it)
    if (r?.heat && mine && r.heat.state === 'live' && (open ? mineStart : liveOn)) {
      const spot = r.contest.spot, entries = r.heat.heat_entries || [];
      q.set('heat', heatParam(r.contest)); q.set('seed', String(r.heat.seed)); q.set('bots', '0'); q.set('judge', '');
      const jersey = entries.find((x) => x.entrant_id === mine.id)?.jersey;
      if (jersey) q.set('jersey', jersey);
      if (spot.wave) { q.set('wave', spot.wave); acct.allowWave(spot.wave); }
      else { q.set('wave', 'built'); hash = `#built=${await encodeBuilt(spot.ride)}`; }
      q.set('play', '');
      live = true;
      const { rulesFor } = await import('./judging.js');
      window.__contestHeat = {
        rules: rulesFor(r.contest.created_at), // (the judging rules of when the contest was made, start to finish: judging.js)
        code, contestId: r.contest.id, heatId: r.heat.id, entrantId: mine.id, name: mine.name, open,
        startsAt: open ? mineStart : r.heat.starts_at, endsAt: open ? new Date(Date.parse(mineStart) + heatSeconds(r.contest) * 1000).toISOString() : r.heat.ends_at,
        bracket: r.contest.format === 'bracket', round: r.heat.round, heatNo: r.heat.number, final: r.final,
        condensed: r.condensed, rounds: r.rounds, // (Condensed: this round's session, step 7)
        entrants: entries.filter((x) => !open || x.entrant_id === mine.id).map((x) => ({ id: x.entrant_id, jersey: x.jersey, name: r.entrants.find((e) => e.id === x.entrant_id)?.name || '?' })),
        // your waves already scored in it (a reload mid-heat): you carry on from the next wave of the set, not the first
        ridden: r.rides.filter((x) => x.heat_id === r.heat.id && x.entrant_id === mine.id).map((x) => ({ n: x.wave_no, score: Number(x.score), at: (Date.parse(x.caught_at) - Date.parse(open ? mineStart : r.heat.starts_at)) / 1000 })),
      };
    }
  } catch (e) { console.warn('contest', e); }
  if (!live) { for (const k of ['heat', 'seed', 'bots', 'judge', 'jersey', 'play']) q.delete(k); hash = ''; } // (to the lobby)
  history.replaceState(null, '', `${location.pathname}?${q.toString().replace(/(play|judge)=(&|$)/g, '$1$2')}${hash}`);
}
// (a packed built-wave link, #built=z...: unpacked here, before the game loads, as gzip is async; built.js readBuilt takes it)
{ const m = location.hash.match(/built=(z[^&]+)/); if (m) { const { decodeLink } = await import('./waves/built-link.js'); globalThis.__builtFromLink = await decodeLink(m[1]); } }
import('./landing.js'); // (the landing page's scrolling and sections: on the title screen's home view, src/landing.js)
await import('./main.js');
if (note) { const el = document.getElementById('lock-note'); if (el) { el.textContent = note; el.hidden = false; } }
