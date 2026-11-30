// The end of a built wave (the user, 2026-11-30: "still some glitching at the end of the wave on Haleiwa"): past the end of its
// stretch the curl slows to a stop over 30 m (wave.js profileAt). Every value but the curl's speed and a section's lead holds
// its last reading there; dropping them to 0 stopped Haleiwa's curl dead at the end for ~1 s (its inside breaks ~1.4 s ahead)
// and then lurched it on, the water jumping 0.36 m in a frame. On the game's Haleiwa: no stop and start, and no frame where the
// water at a spot of the reef jumps more than a few centimetres.
//   node test/built-end.mjs
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
R.useWave('haleiwa'); S.seedSea(1); S.nextWave();
const dt = 1 / 60, XS = []; for (let x = -40; x <= 60; x += 0.5) XS.push(x);
const cp = new Float64Array(W.NP * 2);
const crest = () => XS.map((x) => { W.controlPoints(W.phaseAt(x), cp, undefined, x); let m = -1e9; for (let q = 0; q < W.NP; q++) m = Math.max(m, cp[q * 2 + 1]); return m; });
const at = (arr, x) => { const f = (x + 40) / 0.5, i = Math.floor(f); return i < 0 || i >= XS.length - 1 ? NaN : arr[i] + (arr[i + 1] - arr[i]) * (f - i); };
const L = W.WAVE.ridges.length;
let prev = null, prevC = 0, worst = 0, worstAt = '', stalls = 0, restarts = 0, slow = false;
for (let t = 0; t < 70; t += dt) {
  S.stepSea(dt);
  const X = W.RIDGE.c;
  if (X < L - 30) continue; // (from 30 m before the end)
  const c = crest();
  if (prev) {
    for (let i = 0; i < XS.length; i++) { const p = at(prev, XS[i] + X - prevC); if (isFinite(p) && Math.abs(c[i] - p) > worst) { worst = Math.abs(c[i] - p); worstAt = `curl ${X.toFixed(1)} m, xs ${XS[i]}`; } }
    if (W.PEEL_SPEED < 0.5 && X < L + 25) { if (!slow) stalls++; slow = true; } else if (slow && W.PEEL_SPEED > 2) { restarts++; slow = false; }
  }
  prev = c; prevC = X;
  if (W.RIDE.done && t > W.RIDE.done.time + 8) break;
}
console.log(`Haleiwa's end (${L} m): worst frame-to-frame change at a spot of reef ${worst.toFixed(3)} m (${worstAt}); the curl stalled ${stalls}x before the end of its 30 m wind-down, restarted ${restarts}x`);
check(worst < 0.05, 'no jolt: the water at any spot changes at most 5 cm in a frame (was 0.36 m)');
check(restarts === 0, 'the curl never stops and lurches on again at the end');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
