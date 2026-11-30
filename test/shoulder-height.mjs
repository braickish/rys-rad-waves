// The shoulder's real height (wave.js approachRatio; plans/2026-11-30-builder-wave-detail.md step 3a): ahead of the curl the
// wall is drawn as tall as the builder's height model has the wave on its way in, that far out (the payload's a0-a4). On the
// game's Haleiwa: the payload carries it; the wall ahead stands as tall as it says (against the breaker there); it stays tall
// down the line (the old taper had it under 1 m by 160 m ahead), with no steps along it; it eases down past the end of the
// stretch; v1 payloads keep the old taper.
//   node test/shoulder-height.mjs
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
import { RIDE } from '../src/waves/haleiwa-ride.js';
import hw from '../src/waves/haleiwa.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const cp = new Float64Array(W.NP * 2), dt = 1 / 60;
const tall = (x) => { W.controlPoints(W.phaseAt(x), cp, undefined, x); let m = -9; for (let q = 0; q < W.NP; q++) m = Math.max(m, cp[q * 2 + 1]); return m - cp[W.I.TROUGH * 2 + 1]; };

check(RIDE.v === 2 && RIDE.profile.every((p) => [0, 1, 2, 3, 4].every((k) => p['a' + k] > 0.2 && p['a' + k] <= 1.2)), 'Haleiwa\'s payload carries the wave on its way in (a0-a4, 10-160 m out)');

function survey(profile) {
  hw.applyBuilt({ ...RIDE, profile }); R.useWave('haleiwa'); S.seedSea(1); S.nextWave();
  let step = 0; const far = [], past = [];
  for (let t = 0; t < 34; t += dt) {
    S.stepSea(dt);
    for (let x = 1; x < 200; x += 1) step = Math.max(step, Math.abs(tall(x + 1) - tall(x)));
    if (Math.round(t / dt) % 120 === 0) {
      far.push(tall(160));
      const L = W.WAVE.ridges.length, xEnd = L - W.RIDGE.c; if (xEnd > 0 && xEnd + 200 < 300) past.push([tall(xEnd), tall(xEnd + 200)]);
    }
  }
  return { step, far: far.reduce((a, b) => a + b, 0) / far.length, past };
}
const v2 = survey(RIDE.profile);
const v1 = survey(RIDE.profile.map((p) => { const q = { ...p }; for (let k = 0; k < 5; k++) delete q['a' + k]; return q; }));
console.log(`160 m ahead, on average: ${v2.far.toFixed(2)} m from the height model, ${v1.far.toFixed(2)} m with the old taper; steepest step along the wall ahead ${v2.step.toFixed(3)} m/m (old ${v1.step.toFixed(3)})`);
check(v2.far > 1.8 && v2.far > 1.8 * v1.far, 'down the line the wall stays as tall as the incoming wave (not the old taper\'s fall-off)');
check(v2.step < 0.2, 'no steps along the wall ahead (under 0.2 m per m)');
const pk = v2.past.map(([a, b]) => b / a);
console.log(`past the end of the stretch: 200 m beyond it the wall is ${pk.map((k) => (k * 100).toFixed(0) + '%').join(', ')} of its height at the end`);
check(pk.length > 0 && pk.every((k) => k < 0.75), 'past the end of the stretch it backs off (eases down)');

// (as drawn, it follows the data: at spots ahead, the stage drawn stands about the share the payload gives of that spot's own
// breaker; the soft hold near the curl and the shapes' own stages are close to it, not exact)
hw.applyBuilt(RIDE); R.useWave('haleiwa'); S.seedSea(1); S.nextWave();
let worst = 0, n = 0;
for (let t = 0; t < 30; t += dt) {
  S.stepSea(dt);
  if (Math.round(t / dt) % 60) continue;
  for (const x of [30, 60, 100, 140]) {
    const want = W.approachRatio(x), crest0 = (() => { W.controlPoints(0, cp, undefined, x); let m = -9; for (let q = 0; q < W.NP; q++) m = Math.max(m, cp[q * 2 + 1]); return m - cp[W.I.TROUGH * 2 + 1]; })();
    const got = tall(x) / crest0; worst = Math.max(worst, Math.abs(got - want)); n++;
  }
}
console.log(`drawn against the data at ${n} spots 30-140 m ahead: within ${(worst * 100).toFixed(0)}% of the breaker's height`);
check(worst < 0.12, 'the wall ahead stands as tall as the data says (within 12% of the breaker)');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
