// A barrel's end collapsing into a ball of whitewater (wave.js BARREL_END; the user, 2026-11-30: from barrel to more crumbly "it
// looks like the lip goes in reverse"). On Haleiwa the barrel at the peak gives way to the steep section ~20-32 m down the reef.
//  - Where it ends, the water just behind the curl has already landed (no shrinking half-barrel lips tucking back into the wave).
//  - The whitewater there stands nearly as tall as the lip at the curl (a ball, not a shelf a metre down).
//  - Riders aren't punished for it: none of the pump bots is caught there, and the tube spits you out rather than pinching you.
//   node test/barrel-end.mjs
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const cp = new Float64Array(W.NP * 2), dt = 1 / 60;
const tall = (x) => { W.controlPoints(W.phaseAt(x), cp, undefined, x); let m = -9; for (let q = 0; q < W.NP; q++) m = Math.max(m, cp[q * 2 + 1]); return m - cp[W.I.TROUGH * 2 + 1]; };

R.useWave('haleiwa'); S.seedSea(1); S.nextWave();
const ends = [], balls = [];
for (let t = 0; t < 8; t += dt) {
  S.stepSea(dt);
  const g = W.barrelEnd(-1.5);
  if (g > 0.5) ends.push(W.phaseAt(-1.5)); // (1.5 m behind the curl, where the barrel has mostly gone)
  if (t > 5 && t < 6.5) { let lo = Infinity; for (let x = -8; x <= -2; x += 0.5) lo = Math.min(lo, tall(x)); balls.push(lo / tall(0)); }
}
console.log(`1.5 m behind the curl where the barrel ends: phase ${Math.min(...ends).toFixed(2)}-${Math.max(...ends).toFixed(2)} (its lip lands by ~1.3)`);
check(ends.length > 10 && ends.every((s) => s >= 1.0), 'where a barrel ends, its lip has come down just behind the curl (no half-barrel lips there)');
console.log(`2-8 m behind the curl just past it: the whitewater at least ${(Math.min(...balls) * 100).toFixed(0)}% of the curl's height (before: ~78-83%)`);
check(balls.length > 10 && Math.min(...balls) >= 0.86, 'it collapses into a ball of whitewater nearly as tall as the lip (at least 86%)');

// (pump bots, test/face-lips.mjs's: none caught where the barrel ends; before, three of five were, the lip landing in the pocket)
const caught = [];
for (const [lo, hi] of [[0.15, 0.8], [0.3, 0.95], [0.05, 0.6], [0.4, 0.75], [0.2, 0.9]]) {
  R.useWave('haleiwa'); S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  let up = false;
  for (let i = 0; i < 12 / dt; i++) {
    S.stepSea(dt);
    if (up && r.height > hi) up = false; if (!up && r.height < lo) up = true;
    const inp = Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
    R.stepRider(r, inp, dt);
    if (r.mode === 'wipe') { if (W.barrelEnd(r.xs) > 0) caught.push(r.wipeReason); break; }
  }
}
check(caught.length === 0, `riders aren't caught by the collapse (${caught.join('; ') || 'none'})`);
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
