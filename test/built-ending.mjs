// A Fun ride's two endings on Pipe (the user, 2026-12-08: "an ending to the wave that breaks from the wave model ... two options:
// closeout or shoulder"; fun.js step 10, wave.js endBackoff). Shoulder: once the end has collapsed the wave ahead of the stopped
// curl only gets lower along the wave out to the channel (it dipped and rose again into a rounded hump ~45 m on, and stood ~5.5 m
// tall for 20 m beside the collapse), and lower than it was. Closeout: past the end a stretch breaks all at once as the curl gets
// there, the countdown says closeout, and the wave past it doesn't stand on at full height.
//   node test/built-ending.mjs
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
import pipe, { PIPE_SCALE } from '../src/waves/pipe-reef.js';
import { RIDE } from '../src/waves/pipe-ride.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const cp = new Float64Array(W.NP * 2);
const crest = (x) => { W.controlPoints(W.phaseAt(x), cp, undefined, x); let m = -1e9; for (let q = 0; q < W.NP; q++) m = Math.max(m, cp[q * 2 + 1]); return m; };
const start = (end) => { pipe.applyBuilt({ ...RIDE, scale: PIPE_SCALE, takeoff: 'deep', end }); R.useWave('reef'); S.seedSea(3); S.nextWave(); };
const runTo = (t) => { while (W.RIDE.time < t) S.stepSea(1 / 60); };

// the shoulder
start('shoulder');
check(W.waveEnd()?.kind === 'shoulder', `Pipe's own ending: shoulder (${W.waveEnd()?.kind})`);
runTo(30); // (well past the end)
check(!!W.RIDE.endBall, 'the end collapsed');
const t0 = W.RIDE.endBall ? W.RIDE.endBall.time : 0;
let rise = 0, at = '';
for (const dt of [1, 2, 3.5]) {
  start('shoulder'); runTo(t0 + dt);
  let prev = Infinity;
  for (let x = 10; x <= 90; x += 2.5) { const h = crest(x); if (h - prev > rise) { rise = h - prev; at = `${dt} s after, ${x} m ahead`; } prev = Math.min(prev, h); }
}
check(rise < 0.15, `the wave ahead only gets lower toward the channel from 10 m past the mouth (rises at most ${rise.toFixed(2)} m${at ? `, ${at}` : ''})`);
start('shoulder'); runTo(t0 + 3.5);
const near = Math.max(...[5, 10, 15, 20].map(crest));
check(near < 4.8, `and settles: 5-20 m ahead at most ${near.toFixed(1)} m once it has backed off (was ~5.5 m)`);

// the closeout
start('closeout');
const B = W.WAVE.built;
check(B.closeAt != null && W.WAVE.ridges.length > B.closeAt + 15, `a closing stretch past the end (${B.closeAt} -> ${W.WAVE.ridges.length} m)`);
check(W.waveEnd()?.kind === 'closeout', 'the countdown says closeout');
const span = W.WAVE.ridges.length - B.closeAt, first = [];
// (when each spot of the stretch's first 60% (full height) breaks: by its phase reaching 0)
const xs = []; for (let f = 0.05; f <= 0.6; f += 0.1) xs.push(B.closeAt + f * span);
for (let t = 0; t < 20 && first.filter((v) => v != null).length < xs.length; t += 1 / 60) {
  S.stepSea(1 / 60);
  xs.forEach((X, i) => { if (first[i] == null && W.phaseAt(X - W.RIDGE.c) >= 0) first[i] = W.RIDE.time; });
}
const spread = Math.max(...first) - Math.min(...first);
check(first.filter((v) => v != null).length === xs.length && spread < 0.6, `the stretch breaks all at once (within ${spread.toFixed(2)} s over ${(0.55 * span).toFixed(0)} m)`);
runTo(W.waveEnd().at - 1);
const past = Math.max(...[10, 20, 30, 40].map((d) => crest(W.WAVE.ridges.length + d - W.RIDGE.c)));
check(past < 3, `past it the wave is small (${past.toFixed(1)} m), not a full-height wall beside the closeout`);
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
