// Getting back to your contests (the user, 2026-12-20: "hard to get back to it unless it is your own contest"):
//   Compete (and Join, for players without Pro), under the buttons and the code box:
//     Your contests   the ones you host, entered or were invited to that haven't finished, each with where it's at;
//                     what needs you now first (your heat open, a heat on, an invite), then what waits on someone else
//                     or a later round (soonest first), then the ones you're done with
//     Open to join    Open contests their host listed (contests.listed: anyone with the link can enter), still taking
//                     sign-ups and not full, soonest to close first
//   The home screen: one line above the three ways in, only while something needs you now: the most urgent, and
//   "+N more" to Compete when others do too.
// A tap opens the contest's lobby (src/lobby.js), where Surf your heat says its one try first.
import { initAccount, currentUser, onAccount } from './account.js';
import { myContests, readContest, spotName, timeLeft, myOpenHeat } from './contests.js';

const $ = (id) => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const k of kids) if (k != null) e.append(k); return e; };
const FRESH_MS = 30000; // (read again on showing, at most this often)

let open = () => {}, toCompete = () => {};
let mine = [], joinable = [], readAt = 0, reading = null, who;

// onOpen(code): open that contest's lobby; onMore(): show the Compete step with the lists.
export function initContestList({ onOpen, onMore }) {
  open = onOpen; toCompete = onMore;
  $('home-contest').addEventListener('click', (e) => e.stopPropagation());
  $('home-contest-go').addEventListener('click', (e) => { e.stopPropagation(); const k = mine.find((x) => x.now); if (k) open(k.code); });
  $('home-contest-more').addEventListener('click', (e) => { e.stopPropagation(); toCompete(); });
  onAccount((s) => { const id = s?.user?.id || null; if (id !== who) { who = id; readAt = 0; refreshContests(); } });
  setInterval(() => { if (!document.hidden) refreshContests(); }, 60000); // (a window opening or closing changes what needs you)
}

// Read again (when a step shows; at most every FRESH_MS unless forced) and draw.
export function refreshContests(force = false) {
  if (reading) return reading;
  if (!force && Date.now() - readAt < FRESH_MS) { draw(); return Promise.resolve(); }
  reading = (async () => {
    try {
      await initAccount();
      [mine, joinable] = await Promise.all([yourContests().catch((e) => { console.warn('your contests', e); return mine; }),
        openToJoin().catch((e) => { console.warn('open contests', e); return joinable; })]);
      readAt = Date.now();
    } finally { reading = null; }
    draw();
  })();
  return reading;
}

// ---- Your contests ----
// Each: { code, name, spot, line, now, tier, at, go }. tier 0 needs you now, 1 waits (by `at`), 2 nothing left for you.
async function yourContests() {
  const uid = currentUser()?.id;
  if (!uid) return [];
  const c = await initAccount();
  const [list, { data: inv }] = await Promise.all([myContests(), c.from('invites').select('contest_id, user_id, email').is('accepted_at', null)]);
  const email = currentUser()?.email?.toLowerCase();
  const asked = (inv || []).filter((i) => i.user_id === uid || (email && i.email === email)).map((i) => i.contest_id);
  const live = list.filter((k) => k.state === 'lobby' || k.state === 'running');
  const known = new Set(list.map((k) => k.id));
  const ids = [...live.map((k) => k.id), ...asked.filter((id) => !known.has(id))].slice(0, 16);
  const reads = await Promise.all(ids.map((id) => readContest(id).catch(() => null)));
  return reads.filter((d) => d && (d.contest.state === 'lobby' || d.contest.state === 'running')).map((d) => statusOf(d, uid))
    .sort((a, b) => a.tier - b.tier || a.at - b.at);
}

function statusOf(d, uid) {
  const c = d.contest, me = d.entrants.find((e) => e.user_id === uid), hosting = c.host === uid;
  const base = { code: c.code, name: c.name, spot: spotName(c) };
  const left = (t) => timeLeft(Date.parse(t) - Date.now());
  const s = (tier, line, at = Infinity, go = 'Open') => ({ ...base, tier, now: tier === 0, line, at, go });
  if (!me && !hosting) return c.state === 'lobby' ? s(0, c.signup_ends_at ? `Invited · sign-up closes in ${left(c.signup_ends_at)}` : 'Invited', Date.parse(c.signup_ends_at) || Infinity, 'Join') : s(2, 'On now');
  if (c.state === 'lobby') {
    if (c.mode !== 'open') return s(1, hosting ? 'In the lobby · hosting' : 'In the lobby', Date.parse(c.created_at));
    const at = Date.parse(c.signup_ends_at);
    return s(1, at > Date.now() ? `Signing up · round 1 opens in ${left(c.signup_ends_at)}` : 'Round 1 opens in a few minutes', at);
  }
  // running
  const my = d.heat, entry = me && my?.heat_entries.find((x) => x.entrant_id === me.id);
  if (c.mode !== 'open') {
    if (my?.state === 'live' && entry && !entry.finished_at) {
      if (Date.now() < Date.parse(my.starts_at)) return s(0, 'Your heat is about to start', 0, 'Go');
      if (Date.now() < Date.parse(my.ends_at) - 5000) return s(0, 'Your heat is on', 0, 'Back in');
      return s(1, 'Heat over · results soon', 0); // (left on past its horn: the lobby or the 5-minute tick closes it)
    }
    return s(1, 'On now', 0);
  }
  if (!me) { // hosting, not surfing
    const round = Math.max(0, ...d.heats.filter((x) => x.state === 'live').map((x) => x.round));
    const ends = d.heats.filter((x) => x.round === round && x.window_ends_at).map((x) => Date.parse(x.window_ends_at));
    return s(1, round && ends.length ? `Hosting · round ${round} closes in ${timeLeft(Math.max(...ends) - Date.now())}` : 'Hosting · on now', ends.length ? Math.max(...ends) : 0);
  }
  const where = !my ? 'Your heat' : d.final ? (d.rounds > 1 ? 'The final' : 'Your heat') : `Round ${my.round}`;
  if (!d.condensed && my?.state === 'done') return entry?.advanced ? s(1, `Through to round ${my.round + 1} · it opens soon`, 0) : s(2, "You're out · the bracket goes on");
  const st = myOpenHeat(my, entry, c);
  if (st === 'ready') return s(0, `${where} is open · ${left(my.window_ends_at)} left`, Date.parse(my.window_ends_at), 'Surf now');
  if (st === 'on') return s(0, `${where} is on`, 0, 'Back in');
  if (st === 'done') return s(1, `Surfed · results in ${left(my.window_ends_at)} at the latest`, Date.parse(my.window_ends_at));
  return s(2, 'Missed your heat');
}

// ---- Open to join ----
async function openToJoin() {
  const c = await initAccount(), uid = currentUser()?.id;
  const { data, error } = await c.from('contests').select('id, code, name, spot_wave:spot->>wave, spot_name:spot->>name, max_entrants, signup_ends_at')
    .eq('listed', true).eq('state', 'lobby').gt('signup_ends_at', new Date().toISOString())
    .order('signup_ends_at').limit(20);
  if (error) throw error;
  if (!data.length) return [];
  const { data: ents } = await c.from('entrants').select('contest_id, user_id').in('contest_id', data.map((k) => k.id));
  return data.map((k) => {
    const its = (ents || []).filter((e) => e.contest_id === k.id);
    return { code: k.code, name: k.name, spot: spotName(k), n: its.length, max: k.max_entrants, ends: k.signup_ends_at, in: !!uid && its.some((e) => e.user_id === uid) };
  }).filter((k) => !k.in && k.n < k.max);
}

// ---- Drawing ----
function row(name, sub, go, code) {
  const b = h('button', { type: 'button', className: 'clist-row' },
    h('span', { className: 'clist-what' }, h('b', { textContent: name }), h('small', { textContent: sub })),
    h('span', { className: 'clist-go', textContent: go }));
  b.addEventListener('click', (e) => { e.stopPropagation(); open(code); });
  return b;
}
function draw() {
  const yours = $('your-contests'), others = $('open-contests');
  yours.replaceChildren(...mine.map((k) => row(k.name, `${k.spot} · ${k.line}`, k.go, k.code)));
  others.replaceChildren(...joinable.map((k) => row(k.name, `${k.spot} · ${k.n} of ${k.max} in · sign-up closes in ${timeLeft(Date.parse(k.ends) - Date.now())}`, 'Join', k.code)));
  $('your-contests-wrap').hidden = !mine.length;
  $('open-contests-wrap').hidden = !joinable.length;
  // the home screen: the most urgent, if anything needs you now
  const now = mine.filter((k) => k.now), top = now[0];
  $('home-contest').hidden = !top;
  if (!top) return;
  $('home-contest-what').replaceChildren(h('b', { textContent: top.name }), ` · ${top.line}`);
  $('home-contest-go').textContent = top.go;
  $('home-contest-more').hidden = now.length < 2;
  $('home-contest-more').textContent = `+${now.length - 1} more`;
}
