// The takeoff (rider.js TAKEOFF; the user, 2026-12-07, from a Pipe sequence and a photo: catch it before it kicks over, ~2 s
// before the peak throws, on a face that isn't vertical yet). Pipe takes off deep: the ride starts wave.js TAKEOFF_LEAD s before
// the peak breaks (wave.js peakWidth() m of it at once), just along from where it will throw, high on the face as it stands up. Ride down
// as it steepens and you're in; hang at the top until it throws and the face goes vertical under you: the water lets go and you
// free-fall to the bottom (steering the landing, no spins or flips). Each line: what the player does, then how the ride goes
// for 3.5 s.
//   node test/deep-takeoff.mjs [wave=reef]
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120, wave = process.argv[2] || 'reef';
// (the plays are the rider's own turns, as stepRider takes them: + up the face whichever way the wave peels (main.js turns the keys
// by the wave's direction, so on a right that's the surfer's Right). Was waveDir(), the surfer's Left: on a right (Tunas, 2026-12-10)
// every play turned down the face instead and wiped out)
const d = () => 1;
const lead = W.TAKEOFF_LEAD.deep;
const plays = {
  'no input': () => ({}),
  'straight down, bottom turn': (t) => (t > lead - 0.6 && t < lead ? { turn: d() } : {}),
  'angled a little, then trim along': (t) => (t < 0.15 || (t > lead - 0.6 && t < lead - 0.3) ? { turn: d() } : {}),
  'hang at the top until it throws (late)': (t) => (t < lead + 0.1 ? { aim: [d(), 0.9] } : {}),
};
const makes = ['no input', 'straight down, bottom turn', 'angled a little, then trim along'];
function ride(play) {
  R.useWave(wave); S.seedSea(3); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = [];
  while (r.paddle > 0 && r.mode === 'surf') { S.stepSea(dt); R.stepRider(r, { paddle: true }, dt); } // (paddling in first, rider.js stepPaddle: lying still it passes under you, below)
  const start = { xs: r.xs, phase: W.phaseAt(r.xs), time: W.RIDE.time, phi: r.phi * 57.3 };
  const out = { start, drop: null, land: null, flips: 0, spins: 0, wipe: null, end: null };
  for (let i = 0; i < (lead + 3.5) / dt; i++) {
    const t = i * dt;
    S.stepSea(dt); R.stepRider(r, play(t), dt);
    out.flips = Math.max(out.flips, Math.abs(r.airFlip || 0)); out.spins = Math.max(out.spins, Math.abs(r.airSpin || 0));
    for (const e of r.events.splice(0)) {
      if (e.type === 'drop' && out.drop == null) out.drop = t;
      if (e.type === 'dropLand' && !out.land) out.land = { t, takeoff: e.takeoff, airTime: e.airTime, phi: r.phi * 57.3 };
    }
    if (r.mode === 'wipe') { out.wipe = `${r.wipeReason} @${(t - lead).toFixed(2)}s from the break`; break; }
  }
  out.end = { mode: r.mode, xs: r.xs, speed: r.speed * 2.237, tube: !!r.tube };
  return out;
}
const res = {};
for (const [name, play] of Object.entries(plays)) {
  const o = (res[name] = ride(play)), s = o.start;
  if (name === 'no input') console.log(`start: ${s.time.toFixed(2)} s from the break, ${s.xs.toFixed(2)} m along from the curl (stage ${s.phase.toFixed(2)}), heading ${s.phi.toFixed(0)} deg`);
  console.log(`${name.padEnd(40)} ${o.drop != null ? `let go ${(o.drop - lead).toFixed(2)}s from the break, landed ${o.land ? `after ${o.land.airTime.toFixed(2)}s, riding ${o.land.phi.toFixed(0)} deg` : '-'}` : 'rode down the face'}`
    + ` -> ${o.wipe ? 'WIPE ' + o.wipe : `${o.end.mode}${o.end.tube ? ' (in the tube)' : ''} at ${o.end.xs.toFixed(1)} m, ${o.end.speed.toFixed(0)} mph`}`);
  check(o.flips < 0.05 && o.spins < 0.05, '  no flips or spins');
}
R.useWave(wave);
if (R.TUNE.takeoff === 'deep') { // (Pipe's checks, for every wave taking off deep: Tunas too)
  const s = res['no input'].start;
  check(s.time <= -0.5, `the ride starts before the peak breaks (${s.time.toFixed(2)} s)`);
  check(s.phase <= -0.5, `... on a face still standing up, not about to throw (stage ${s.phase.toFixed(2)})`);
  const made = makes.filter((n) => !res[n].wipe);
  check(made.length >= 2, `committing to the drop makes it (${made.length} of ${makes.length})`);
  check(makes.every((n) => res[n].drop == null || res[n].drop > lead - 0.3), '... riding down the face, no free fall early on');
  const late = res['hang at the top until it throws (late)'];
  // (from under the throwing lip, 2026-12-08: hanging at the top the face goes past vertical under you and lets go, the free fall;
  // it was over the back from out ahead of the lip's edge)
  // (2026-12-09, the swell coming in: caught ~2.7 s before it throws, hanging at the top that long you go over the back, or the
  // water lets go under you as it throws: either way not made)
  check(late.wipe != null || (late.drop != null && late.drop >= lead - 0.3), `late: hanging at the top until it throws, you don't make it (wiped: ${late.wipe || 'no'}; ${late.drop != null ? `${(late.drop - lead).toFixed(2)} s from the break` : late.wipe || 'rode down'})`);
  // (paddling in on the swell, you catch it about halfway up the face (the user, 2026-12-09: "around 50 to 60% up"; whether lying
  // still misses it doesn't matter))
  { R.useWave(wave); S.seedSea(3); S.nextWave(); const r = R.createRider(); R.resetRider(r);
    while (r.paddle > 0 && r.mode === 'surf') { S.stepSea(dt); R.stepRider(r, { paddle: true }, dt); }
    check(r.mode === 'surf' && W.RIDE.time < -0.3 && r.height > 0.4 && r.height < 0.65, `paddling in you catch it about halfway up, before it throws (${(r.height * 100).toFixed(0)}% up, ${W.RIDE.time.toFixed(2)} s from the break)`); }
}
// A ride from the builder carries its Takeoff (ridePayload's `takeoff`): your break takes off where you picked; without it, as before.
{
  const { applyBuilt } = await import('../src/waves/built.js');
  const { RIDE: pipeRide } = await import('../src/waves/pipe-ride.js');
  const startOf = (takeoff) => { applyBuilt({ ...pipeRide, scale: 1, ...(takeoff ? { takeoff } : {}) }); R.useWave('built'); S.seedSea(3); S.nextWave(); const r = R.createRider(); R.resetRider(r); r.events = []; while (r.paddle > 0) { S.stepSea(1 / 120); R.stepRider(r, {}, 1 / 120); } return { t: R.TUNE.takeoff, phase: W.phaseAt(r.xs), time: W.RIDE.time }; };
  const sh = startOf(null), pk = startOf('peak'), dp = startOf('deep');
  console.log(`your break: shoulder stage ${sh.phase.toFixed(2)} at ${sh.time} s, peak ${pk.phase.toFixed(2)} at ${pk.time} s, deep ${dp.phase.toFixed(2)} at ${dp.time} s`);
  check(sh.t === 'shoulder' && pk.t === 'peak' && dp.t === 'deep', 'your break takes off as the builder says (shoulder without it)');
  check(sh.time === 0 && pk.time === 0 && dp.time < 0 && pk.phase < 0 && pk.phase > sh.phase, '... deep before the peak breaks, peak at its top as it throws, the shoulder further along');
}
for (const w of ['point', 'queens', 'haleiwa']) { R.useWave(w); check((R.TUNE.takeoff || 'shoulder') === 'shoulder', `${w}: takes off on the shoulder as before`); }
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
