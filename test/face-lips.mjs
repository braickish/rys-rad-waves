// Face lips (wave.js faceLipAt; plans/2026-11-30-builder-wave-detail.md step 2; Haleiwa photos haleiwa-section-1/5.jpg): short
// pieces of the upper face breaking out a little ahead of the curl, a quarter to half way down. On Haleiwa's ride (v2): some, held
// to the reef, the same every time; none where the wave is crumbly or a barrel; only just ahead of the curl; drawn (the GPU's
// slice data) as ridden; riding through one is a check, never a wipeout; none on a v1 payload.
//   node test/face-lips.mjs
import { applyBuilt } from '../src/waves/built.js';
import { RIDE } from '../src/waves/haleiwa-ride.js';
import { slicePhases, SLICE_STRIDE as N } from '../src/mesh.js';
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 60;

// the reef's chance of them, by how it breaks
const withXi = (xi) => { W.WAVE.ridges.profile.forEach((p) => { p.xi = xi; }); return W.faceLipChance(50); };
applyBuilt(RIDE); R.useWave('built'); S.seedSea(1); S.nextWave();
const ch = { crumbly: withXi(0.4), wall: withXi(1.1), barrel: withXi(2.2) };
console.log(`chance (even reef): crumbly ${ch.crumbly.toFixed(2)}, steep wall ${ch.wall.toFixed(2)}, barrel ${ch.barrel.toFixed(2)}`);
check(ch.crumbly === 0 && ch.barrel === 0 && ch.wall > 0.3, 'on a thick, steep wave; not a crumbly one or a barrel');

// along Haleiwa's ride
function survey() {
  applyBuilt(RIDE); R.useWave('built'); S.seedSea(1); S.nextWave();
  const seen = new Set(), log = []; let maxD = 0, maxAhead = -Infinity, gpuOk = true;
  const slices = slicePhases();
  for (let t = 0; t < 30 && !W.RIDE.done; t += dt) {
    S.stepSea(dt);
    for (let xs = -3; xs <= 25; xs += 0.5) {
      const d = W.phaseAt(xs) < 0.6 ? W.faceLipAt(xs) : 0; if (!(d > 0)) continue;
      maxD = Math.max(maxD, d); maxAhead = Math.max(maxAhead, xs);
      seen.add(Math.floor((W.RIDGE.c + xs) / (W.FACE_LIP.cell * (W.WAVE.sizeK || 1))));
    }
    if (Math.round(t / dt) % 20 === 0) {
      slicePhases(slices);
      for (let i = 0; i < slices.length / N; i++) { const x = slices[i * N], s = W.phaseAt(x), d = s < 0.6 ? W.faceLipAt(x) : 0; if (Math.abs(slices[i * N + 7] - d) > 1e-5) gpuOk = false; }
      log.push(W.RIDGE.c.toFixed(1));
    }
  }
  return { seen: [...seen].sort((a, b) => a - b), maxD, maxAhead, gpuOk, log: log.join() };
}
const a = survey(), b = survey();
const k = W.WAVE.sizeK || 1;
console.log(`Haleiwa: face lips at ${a.seen.length} spots along the reef (cells ${a.seen.join(', ')}), down to ${(a.maxD * 100).toFixed(0)}% of the face, as far as ${a.maxAhead.toFixed(1)} m ahead of the curl`);
check(a.seen.length >= 4, 'some along the ride');
check(a.maxD <= W.FACE_LIP.depth[1] + 1e-9 && a.maxD >= 0.3, `a quarter to half way down the face (at most ${W.FACE_LIP.depth[1]})`);
check(a.maxAhead <= (W.FACE_LIP.lead[1] + W.FACE_LIP.width[1] / 2 + W.FACE_LIP.ends) * k + 0.5, 'only just ahead of the curl (its lead and half its width at most)');
check(a.gpuOk, 'drawn: the GPU\'s slice data carries the same face lips');
check(JSON.stringify(a) === JSON.stringify(b), 'the same every time (held to the reef, seeded: a replay is the same wave)');

// riding through them: a pumping rider, with and without
function ride(on) {
  W.FACE_LIP.on = on;
  applyBuilt(RIDE); R.useWave('built'); S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  let up = false, i = 0, inLip = 0, sum = 0, n = 0;
  for (; i < 40 / dt; i++) {
    S.stepSea(dt);
    if (up && r.height > 0.8) up = false; if (!up && r.height < 0.15) up = true;
    const inp = Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
    R.stepRider(r, inp, dt);
    if (r.faceLip > 0.5) inLip += dt;
    if (r.mode === 'surf') { sum += r.speed; n++; }
    if (r.mode === 'wipe' || r.stepOff) break;
  }
  W.FACE_LIP.on = 1;
  return { t: i * dt, inLip, avg: sum / Math.max(1, n) * 2.237, how: r.stepOff ? 'stepped off: ' + r.wipeReason : r.mode === 'wipe' ? 'wiped: ' + r.wipeReason : 'still riding' };
}
const on = ride(1), off = ride(0);
console.log(`pump bot: with face lips ${on.t.toFixed(1)} s, ${on.inLip.toFixed(2)} s in them, avg ${on.avg.toFixed(1)} mph, ${on.how}; without ${off.t.toFixed(1)} s, avg ${off.avg.toFixed(1)} mph, ${off.how}`);
check(on.inLip > 0, 'the rider rides through some');
check(!/lip|whitewater/i.test(on.how) || /whitewater/i.test(off.how), 'never the face lips that take you');
check(on.avg > off.avg - 2 && on.avg <= off.avg + 0.5, 'a check: a little slower at most (within 2 mph on average)');

// the crest's feathering (wave.js featherAt): every built wave by how it breaks; the GPU gets it per slice
{
  applyBuilt(RIDE); R.useWave('built'); S.seedSea(1); S.nextWave();
  for (let t = 0; t < 8; t += dt) S.stepSea(dt);
  const slices = slicePhases(); let gpu = true;
  for (let i = 0; i < slices.length / N; i++) if (Math.abs(slices[i * N + 8] - W.featherAt(slices[i * N])) > 1e-5) gpu = false;
  const P = W.WAVE.ridges.profile, keep = P.map((p) => p.xi);
  const at = (xi) => { P.forEach((p) => { p.xi = xi; }); return W.featherAt(5); };
  const f = { spill: at(0.4), wall: at(1.1), barrel: at(2.2) }; P.forEach((p, i) => { p.xi = keep[i]; });
  console.log(`feathering (Your break's default, x1): spilling ${f.spill.toFixed(2)}, wall ${f.wall.toFixed(2)}, barrel ${f.barrel.toFixed(2)}`);
  check(f.spill > f.wall && f.wall > f.barrel && f.barrel > 0 && f.spill <= 1.4 && Math.abs(f.wall - 1) < 0.1, 'feathering: most where it spills, least on a barrel, a wall about the wave\'s own');
  check(gpu, 'feathering: the GPU\'s slice data carries it');
}

// a v1 payload: none
applyBuilt({ v: 1, mode: 'full', side: 'right', length: 200, base: 7.6, H: 2.4, c: 5, profile: [0, 50, 100, 150, 200].map((s) => ({ s, peel: 7.6, k: 0, H: 2.4, c: 5, u: 1 })) });
R.useWave('built'); S.seedSea(1); S.nextWave();
for (let t = 0; t < 3; t += dt) S.stepSea(dt);
check([0, 2, 5, 10].every((xs) => W.faceLipAt(xs) === 0), 'a v1 payload (older links, replays): none');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
