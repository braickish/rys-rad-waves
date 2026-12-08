// The takeoff (rider.js TAKEOFF; the user, 2026-12-07, from a Pipe sequence: standing up at the peak as it goes vertical, a near
// free fall with the lip pitching behind you, then rail set and into the barrel). Pipe takes off deep: you start at the very top
// just ahead of the curl, the water lets go and you free-fall to the bottom. Steering in the fall angles the landing; no spins or
// flips there. Each line: what the player does over the first second, then how the ride goes for 3 s.
//   node test/takeoff.mjs [wave=reef]
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120, wave = process.argv[2] || 'reef';
const d = () => W.waveDir(); // (main.js hands the keys over turned by the wave's direction)
const plays = {
  'no input': () => ({}),
  'angle along the line in the fall': (t) => (t < 0.3 ? { turn: d() } : {}),
  'angle back toward the curl in the fall': (t) => (t < 0.3 ? { turn: -d() } : {}),
  'straight down, bottom turn on landing': (t) => (t > 0.6 && t < 1.1 ? { turn: d() } : {}),
  'angled a little, then trim along': (t) => (t < 0.15 || (t > 0.6 && t < 0.9) ? { turn: d() } : {}),
};
function ride(play) {
  R.useWave(wave); S.seedSea(3); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = [];
  const start = { xs: r.xs, h: r.height, phase: W.phaseAt(r.xs), phi: r.phi * 57.3 };
  const out = { start, drop: null, land: null, flips: 0, spins: 0, wipe: null, end: null };
  for (let i = 0; i < 3 / dt; i++) {
    const t = i * dt;
    S.stepSea(dt); R.stepRider(r, play(t), dt);
    out.flips = Math.max(out.flips, Math.abs(r.airFlip || 0)); out.spins = Math.max(out.spins, Math.abs(r.airSpin || 0));
    for (const e of r.events.splice(0)) {
      if (e.type === 'drop' && !out.drop) out.drop = t;
      if (e.type === 'dropLand' && !out.land) out.land = { t, takeoff: e.takeoff, airTime: e.airTime, phi: r.phi * 57.3 };
    }
    if (r.mode === 'wipe') { out.wipe = `${r.wipeReason} @${t.toFixed(2)}s`; break; }
  }
  out.end = { mode: r.mode, xs: r.xs, speed: r.speed * 2.237, tube: !!r.tube };
  return out;
}
let made = 0;
for (const [name, play] of Object.entries(plays)) {
  const o = ride(play), s = o.start;
  if (name === 'no input') console.log(`start: ${s.xs.toFixed(2)} m ahead of the curl (stage ${s.phase.toFixed(2)}), heading ${s.phi.toFixed(0)} deg`);
  console.log(`${name.padEnd(44)} drop ${o.drop?.toFixed(2) ?? '-'}s, land ${o.land ? `${o.land.t.toFixed(2)}s (${o.land.airTime.toFixed(2)}s falling, riding ${o.land.phi.toFixed(0)} deg)` : '-'}`
    + ` -> ${o.wipe ? 'WIPE ' + o.wipe : `${o.end.mode}${o.end.tube ? ' (in the tube)' : ''} at ${o.end.xs.toFixed(1)} m, ${o.end.speed.toFixed(0)} mph`}`);
  if (!o.wipe) made++;
  if (wave === 'reef') {
    check(o.drop != null && o.drop < 0.3, '  the water lets go straight away: a free fall');
    check(o.land && o.land.takeoff && o.land.airTime > 0.25, '  ... landed at the bottom (the takeoff drop)');
    check(o.flips < 0.05 && o.spins < 0.05, '  no flips or spins in the fall');
  }
}
check(made >= 3, `most takeoffs are makeable (${made} of ${Object.keys(plays).length})`);
// A ride from the builder carries its Takeoff (ridePayload's `takeoff`): your break takes off where you picked; without it, as before.
{
  const { applyBuilt } = await import('../src/waves/built.js');
  const { RIDE: pipeRide } = await import('../src/waves/pipe-ride.js');
  const startOf = (takeoff) => { applyBuilt({ ...pipeRide, scale: 1, ...(takeoff ? { takeoff } : {}) }); R.useWave('built'); S.seedSea(3); S.nextWave(); const r = R.createRider(); R.resetRider(r); return { t: R.TUNE.takeoff, phase: W.phaseAt(r.xs), h: r.height ?? 0 }; };
  const sh = startOf(null), pk = startOf('peak'), dp = startOf('deep');
  console.log(`your break: shoulder stage ${sh.phase.toFixed(2)} height ${sh.h.toFixed(2)}, peak ${pk.phase.toFixed(2)} / ${pk.h.toFixed(2)}, deep ${dp.phase.toFixed(2)} / ${dp.h.toFixed(2)}`);
  check(sh.t === 'shoulder' && pk.t === 'peak' && dp.t === 'deep', 'your break takes off as the builder says (shoulder without it)');
  check(sh.phase < pk.phase && pk.phase < dp.phase && dp.phase < 0, '... deep closest to the curl, then the peak, then the shoulder');
}
for (const w of ['point', 'queens', 'haleiwa']) { R.useWave(w); check((R.TUNE.takeoff || 'shoulder') === 'shoulder', `${w}: takes off on the shoulder as before`); }
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
