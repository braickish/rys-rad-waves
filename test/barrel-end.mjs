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
const ends = [], open = [], balls = [];
for (let t = 0; t < 8; t += dt) {
  S.stepSea(dt);
  // (2026-12-02, the user: time to get out of the barrel before it goes; a barrel's end collapses BARREL_END.delay s after the curl
  // has passed: just behind the curl still open, and 1.5 m past where the curl was `delay` s ago, come down)
  const back = W.BARREL_END.delay * Math.max(1, W.PEEL_SPEED) + 1.5;
  if (W.barrelEnd(-back) > 0.5) ends.push(W.phaseAt(-back));
  if (W.barrelEnd(-1.5) > 0.5) open.push(W.phaseAt(-1.5));
  if (t > 5 && t < 6.5) { let lo = Infinity; for (let x = -8; x <= -2; x += 0.5) lo = Math.min(lo, tall(x)); balls.push(lo / tall(0)); }
}
console.log(`where the barrel ends, ${W.BARREL_END.delay} s after the curl: phase ${Math.min(...ends).toFixed(2)}-${Math.max(...ends).toFixed(2)} (its lip lands by ~1.3); 1.5 m behind the curl: ${Math.min(...open).toFixed(2)}-${Math.max(...open).toFixed(2)}`);
check(ends.length > 10 && ends.every((s) => s >= 1.0), `where a barrel ends, its lip has come down ${W.BARREL_END.delay} s after the curl passed (no half-barrel lips there)`);
check(open.length > 10 && open.every((s) => s < 1.0), 'just behind the curl it is still open: time to get out before it goes');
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
    // (in a barrel, and behind the curl high on the face, they point down the line, as a rider does: pumping up into its roof, or
    // climbing out up the face under a throwing lip, the lip takes you on any barrel. At Haleiwa's x1.25 size, 2026-12-01, the faster
    // curl swallowed these bots into the takeoff barrel and they pumped up into it)
    const inp = r.tube || (r.xs < 0 && r.height > 0.4) ? { aim: [Math.cos(-0.5), Math.sin(-0.5)] } : Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
    R.stepRider(r, inp, dt);
    // (the head into a lip lower than the full crouch clears: knocked off, the user's rule, 2026-12-11; not the collapse catching you)
    if (r.mode === 'wipe') { if (W.barrelEndLeadMax(r.xs) > R.TUNE.barrelEndOut && !r.wipeReason.startsWith('Hit by the lip! (head')) caught.push(r.wipeReason); break; } // (where it's collapsing: its stages run ahead by more than the tube's spit-out line, rider.js; a lip at the curl just inside the stretch isn't the collapse)
  }
}
check(caught.length === 0, `riders aren't caught by the collapse (${caught.join('; ') || 'none'})`);
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
