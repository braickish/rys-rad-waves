// The shoulder's curve (wave.js BEND / updateBend / bendPoint; plans/2026-11-30-builder-wave-detail.md step 3b): the drawn wave
// bends as the builder's real crest does around the curl (rays.js, the payload's c0-c5), straight at the curl, within its limits;
// the GPU's copy uses the same range; riding is untouched (the bend is drawing only, so replays stay the same).
//   node test/shoulder-curve.mjs
import fs from 'node:fs';
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
import { RIDE } from '../src/waves/haleiwa-ride.js';
import { CREST_AT } from '../src/builder/rays.js';
import { CREST_NONE } from '../src/builder/loop.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 60;

const vals = RIDE.profile.flatMap((p) => [0, 1, 2, 3, 4, 5].map((k) => p['c' + k])).filter((v) => v !== CREST_NONE);
check(vals.length > RIDE.profile.length * 3 && vals.every((v) => Math.abs(v) < 200), `Haleiwa's payload carries the crest's shape (c0-c5 at ${CREST_AT.join(' / ')} m), within reason`);
check(JSON.stringify(W.CREST_X) === JSON.stringify(CREST_AT), 'the game reads the readings where the builder took them');
const src = fs.readFileSync(new URL('../src/shaders.js', import.meta.url), 'utf8');
const g = (n) => Number(src.match(new RegExp(`const ${n} = (-?[0-9.]+)`))?.[1]);
check(g('BEND_X0') === W.BEND.x0 && g('BEND_X1') === W.BEND.x1 && g('BEND_ZB') === W.BEND.zb, 'the GPU bends the same way (the same range and band)');

// along Haleiwa's ride: the drawn bend against the crest's readings
R.useWave('haleiwa'); S.seedSea(1); S.nextWave();
let agree = 0, strong = 0, maxPhi = 0, maxCurv = 0, nearCurl = 0, n = 0;
const rows = [];
for (let t = 0; t < 34; t += dt) {
  S.stepSea(dt);
  if (Math.round(t / dt) % 30) continue;
  W.updateBend(); n++;
  for (let x = W.BEND.x0; x <= W.BEND.x1; x += 5) { maxPhi = Math.max(maxPhi, Math.abs(W.bendPhi(x))); maxCurv = Math.max(maxCurv, Math.abs(W.bendPhi(x + 0.5) - W.bendPhi(x - 0.5))); }
  nearCurl = Math.max(nearCurl, Math.abs(W.bendPoint([5, 0, 0])[2]), Math.abs(W.bendPoint([-5, 0, 0])[2]));
  const k = CREST_AT.indexOf(100), d = W.WAVE.ridges.profile, i = Math.min(d.length - 1, Math.round(W.RIDGE.c / 4));
  const data = d[i]['c' + k], drawn = W.bendPoint([100, 0, 0])[2];
  if (data !== CREST_NONE && Math.abs(data) > 8) { strong++; if (Math.sign(drawn) === Math.sign(data)) agree++; }
  if (n % 8 === 0) rows.push(`curl ${W.RIDGE.c.toFixed(0)} m: 100 m ahead the crest ${data === CREST_NONE ? '?' : data.toFixed(0)} m, drawn ${drawn.toFixed(1)} m`);
}
console.log(rows.join('\n'));
console.log(`the drawn crest bends the crest's way 100 m ahead ${agree}/${strong} times (where it bends over 8 m); the most it turns ${(maxPhi * 57.3).toFixed(0)} deg, tightest ${(1 / Math.max(1e-9, maxCurv)).toFixed(0)} m radius; within 5 m of the curl it moves ${(nearCurl * 100).toFixed(1)} cm`);
check(strong > 5 && agree / strong >= 0.8, 'it bends the way the real crest does (toward the shore or out to sea)');
check(maxPhi <= W.BEND.max + 1e-6 && 1 / maxCurv >= W.BEND.rMin - 1, `within its limits (at most ${(W.BEND.max * 57.3).toFixed(0)} deg, no tighter than ${W.BEND.rMin} m)`);
check(nearCurl < 0.05, 'straight at the curl (the rider\'s bit of wave is as ridden)');

// riding is untouched: a pumping rider, bending every frame or never
function ride(bend) {
  W.BEND.on = bend; R.useWave('haleiwa'); S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  let up = false, i = 0; const trace = [];
  for (; i < 30 / dt; i++) {
    S.stepSea(dt); if (bend) W.updateBend();
    if (up && r.height > 0.8) up = false; if (!up && r.height < 0.15) up = true;
    const inp = Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
    R.stepRider(r, inp, dt);
    if (i % 60 === 0) trace.push(r.pos.map((v) => v.toFixed(6)).join(','), r.speed.toFixed(6));
    if (r.mode === 'wipe' || r.stepOff) break;
  }
  W.BEND.on = 1;
  return trace.join(';');
}
check(ride(1) === ride(0), 'riding is untouched (the same ride, bent or not: replays stay the same)');

// a wave with no crest readings (an older link): straight
W.WAVE.ridges.profile.forEach((p) => { for (let k = 0; k < 6; k++) delete p['c' + k]; });
W.updateBend();
check(W.BEND.k.every((v) => v === 0), 'a payload without the crest\'s shape: straight, as before');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
