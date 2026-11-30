// How steep the face stands within its shape (wave.js leanAt; plans/2026-11-30-builder-wave-detail.md step 1b), and the
// breaker's height on its own slope (loop.js breakerK). On Haleiwa's ride (v2, Fun): the face narrower where the reef breaks
// harder than its shape stands for and wider where softer, within its limits; none on a barrel; drawn (the GPU's slice data)
// as ridden (controlPoints); the same height; nothing on a v1 payload. The breaker height up a little on steep reef, never down.
//   node test/lean.mjs
import { applyBuilt } from '../src/waves/built.js';
import { RIDE } from '../src/waves/haleiwa-ride.js';
import { breakerK, BREAKER_MAX } from '../src/builder/loop.js';
import { slicePhases, SLICE_STRIDE as N } from '../src/mesh.js';
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const lo = Math.exp(-W.LEAN.k * W.LEAN.max), hi = Math.exp(W.LEAN.k * W.LEAN.max);

// the breaker's height
const sw = RIDE.swell;
const kSteep = breakerK(1.8, 2.3, sw), kWall = breakerK(1.1, 2.3, sw), kCrumbly = breakerK(0.45, 2.3, sw), kFlat = breakerK(0.1, 2.3, sw);
console.log(`breaker height on Haleiwa's swell: hollow (xi 1.8) x${kSteep.toFixed(3)}, wall (1.1) x${kWall.toFixed(3)}, crumbly (0.45) x${kCrumbly.toFixed(3)}, flat (0.1) x${kFlat.toFixed(3)}`);
check(kSteep > kWall && kWall > kCrumbly && kCrumbly >= kFlat && kFlat >= 1, 'taller the steeper the reef, never lower than the model\'s');
check(kSteep <= BREAKER_MAX && kSteep > 1.05, `a little: up to x${BREAKER_MAX}`);
check(breakerK(NaN, 2, sw) === 1 && breakerK(1, 2, {}) === 1, 'no xi or no swell: as the model has it');

// the lean along Haleiwa's ride
applyBuilt(RIDE); R.useWave('built'); S.seedSea(1); S.nextWave();
const leans = [], barrel = [];
let cpOk = true, gpuOk = true, heightOk = true;
const cp = new Float64Array(W.NP * 2), cp0 = new Float64Array(W.NP * 2), slices = slicePhases();
const dt = 1 / 60;
for (let t = 0; t < 30 && !W.RIDE.done; t += dt) {
  S.stepSea(dt);
  if (Math.round(t / dt) % 30) continue;
  for (const xs of [-2, 0, 5, 10, 20]) {
    const s = W.phaseAt(xs), k = W.leanAt(xs, s), u = W.shapeU(xs);
    leans.push(k); if (u >= 2.8) barrel.push(k);
    // (as ridden, against the same spot with no lean: z narrower by k, the heights the same)
    W.controlPoints(s, cp, undefined, xs);
    const P = W.WAVE.ridges.profile, xi0 = P[0].xi; delete P[0].xi; W.controlPoints(s, cp0, undefined, xs); P[0].xi = xi0;
    for (let q = 0; q < W.NP; q++) {
      if (Math.abs(cp[q * 2] - cp0[q * 2] * k) > 1e-9) cpOk = false;
      if (Math.abs(cp[q * 2 + 1] - cp0[q * 2 + 1]) > 1e-9) heightOk = false;
    }
  }
  // (as drawn: the GPU's slice data carries the same lean, slice by slice)
  slicePhases(slices);
  for (let i = 0; i < slices.length / N; i += 7) { const x = slices[i * N], k = W.leanAt(x, W.phaseAt(x)); if (Math.abs(slices[i * N + 6] - k) > 1e-5) gpuOk = false; }
}
const pct = (k) => `${Math.abs((1 / k - 1) * 100).toFixed(1)}%`;
console.log(`Haleiwa (Fun): ${leans.length} spots, the face up to ${pct(Math.max(...leans))} softer and ${pct(Math.min(...leans))} steeper; ${leans.filter((k) => Math.abs(k - 1) > 0.02).length} spots more than 2% off; on the barrel ${barrel.length} spots`);
check(leans.every((k) => k >= lo - 1e-9 && k <= hi + 1e-9), `within its limits (x${lo.toFixed(3)} - x${hi.toFixed(3)} across the wave)`);
check(leans.some((k) => Math.abs(k - 1) > 0.02), 'it does something on Haleiwa (some spots more than 2% steeper or softer)');
check(barrel.length > 0 && barrel.every((k) => k === 1), 'none on a barrel (its tube has to fit you)');
check(cpOk && heightOk, 'ridden: the cross-section narrower by the lean, the same height');
check(gpuOk, 'drawn: the GPU\'s slice data carries the same lean');

// a v1 payload: no xi, no lean
applyBuilt({ v: 1, mode: 'full', side: 'right', length: 200, base: 7.6, H: 2.4, c: 5, profile: [0, 50, 100, 150, 200].map((s) => ({ s, peel: 7.6, k: 0, H: 2.4, c: 5, u: 1 })) });
R.useWave('built'); S.seedSea(1); S.nextWave();
for (let t = 0; t < 2; t += dt) S.stepSea(dt);
check([0, 5, 10, 20].every((xs) => W.leanAt(xs, W.phaseAt(xs)) === 1), 'a v1 payload (older links, replays): no lean');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
