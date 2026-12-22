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
  const seen = new Set(), log = [], last = new Map(); let maxD = 0, maxAhead = -Infinity, gpuOk = true, stops = 0, firstD = [];
  const slices = slicePhases();
  for (let t = 0; t < 30 && !W.RIDE.done; t += dt) {
    S.stepSea(dt);
    for (let xs = -3; xs <= 25; xs += 0.5) {
      const d = W.faceLipAt(xs); if (!(d > 0)) continue;
      maxD = Math.max(maxD, d); maxAhead = Math.max(maxAhead, xs);
      seen.add(Math.floor((W.RIDGE.c + xs) / (W.FACE_LIP.cell * (W.WAVE.sizeK || 1))));
    }
    // (the same spots of reef, frame to frame: once broken out, the water keeps coming down until the curl's whitewater
    // reaches it, never stopping or drawing back up)
    for (let X = Math.ceil(W.RIDGE.c); X <= W.RIDGE.c + 20; X += 1) {
      const xs = X - W.RIDGE.c, s = W.phaseAt(xs), d = W.faceLipAt(xs, s), p = last.get(X);
      if (s < 0.1 && d > 0 && p != null && p.s < 0.1 && d < p.d - 1e-9) stops++;
      if (d > 0 && p == null) firstD.push(d);
      last.set(X, { d, s });
    }
    if (Math.round(t / dt) % 20 === 0) {
      slicePhases(slices);
      for (let i = 0; i < slices.length / N; i++) { const x = slices[i * N], d = W.faceLipAt(x); if (Math.abs(slices[i * N + 7] - d) > 1e-5) gpuOk = false; }
      log.push(W.RIDGE.c.toFixed(1));
    }
  }
  return { seen: [...seen].sort((a, b) => a - b), maxD, maxAhead, gpuOk, stops, log: log.join() };
}
const a = survey(), b = survey();
const k = W.WAVE.sizeK || 1;
console.log(`Haleiwa: face lips at ${a.seen.length} spots along the reef (cells ${a.seen.join(', ')}), the water down to ${(a.maxD * 100).toFixed(0)}% of the face, as far as ${a.maxAhead.toFixed(1)} m ahead of the curl`);
check(a.seen.length >= 4, 'some along the ride');
check(a.maxD > 0.8 && a.maxD <= 1, 'then keeps coming down the face, to near the bottom');
check(a.stops === 0, `never stops part way or draws back up before the curl gets there (${a.stops} frames where one did)`);
check(a.maxAhead <= (W.FACE_LIP.lead[1] + W.FACE_LIP.width[1] / 2 + W.FACE_LIP.ends) * k + 0.5, 'only just ahead of the curl (its lead and half its width at most)');
check(a.gpuOk, 'drawn: the GPU\'s slice data carries the same face lips');
check(JSON.stringify(a) === JSON.stringify(b), 'the same every time (held to the reef, seeded: a replay is the same wave)');

// the bulge under them: 8-12 inches (doubled, the user, 2026-12-22; was 4-6), ridden as drawn (wave.js surface and slice push the face out by it; the GPU's the same formula)
{
  const inch = (m) => m / 0.0254, K = 1;
  const peak = (D) => { let m = 0; for (let f = 0; f <= 1; f += 0.002) m = Math.max(m, W.faceLipBulge(f, D)); return m; };
  console.log(`bulge: just broken out (0.3 down) ${inch(peak(0.3) * K).toFixed(1)} in, half way ${inch(peak(0.5) * K).toFixed(1)} in, at the bottom ${inch(peak(1) * K).toFixed(1)} in; under the white behind its front ${inch(W.faceLipBulge(0.1, 0.8)).toFixed(1)} in; none below it ${W.faceLipBulge(0.95, 0.8)}`);
  check(inch(peak(0.3)) >= 6 && inch(peak(1)) <= 13 && inch(peak(1)) >= 10, 'about 6-8 inches as it breaks out, building to 10-13 at its front');
  check(W.faceLipBulge(0.95, 0.8) === 0 && W.faceLipBulge(0.1, 0.8) > 0, 'only under the white water');
  // (on Haleiwa, at a face lip: the rider's surface (slice) stands out from the plain face by the bulge, and surface() agrees)
  applyBuilt(RIDE); R.useWave('built'); S.seedSea(1); S.nextWave();
  let found = null;
  for (let t = 0; t < 30 && !found; t += dt) { S.stepSea(dt); for (let xs = 0; xs <= 8 && !found; xs += 0.5) { const d = W.faceLipAt(xs); if (d > 0.5) found = { xs, d }; } }
  check(!!found, 'a face lip half way down on Haleiwa to look at');
  if (found) {
    const sl = W.slice(found.xs), on = W.FACE_LIP.on; W.FACE_LIP.on = 0; const plain = W.slice(found.xs); W.FACE_LIP.on = on;
    let most = 0; for (let i = 0; i < sl.count; i++) most = Math.max(most, Math.hypot(sl.z[i] - plain.z[i], sl.y[i] - plain.y[i]));
    const i0 = sl.t.findIndex((t) => t >= 9), sp = W.surface(found.xs, sl.t[i0]);
    console.log(`  at ${found.xs} m ahead, ${(found.d * 100).toFixed(0)}% down: the ridden face stands out up to ${inch(most).toFixed(1)} in`);
    check(most > 0.14 && most < 0.34, 'the face you ride stands out by the bulge (the board rides up onto it)');
    check(Math.abs(sp[1] - sl.y[i0]) < 0.01 && Math.abs(sp[2] - sl.z[i0]) < 0.01, 'surface() and slice() agree on it');
    const slices = slicePhases(); let kOk = true; for (let i = 0; i < slices.length / N; i += 9) { const x = slices[i * N], s = W.phaseAt(x), [D, a] = W.faceLipBulgeOf(x, s); if (Math.abs(slices[i * N + 8] - W.faceLipBulgeAt(s) * a) > 1e-5 || Math.abs(slices[i * N + 9] - D) > 1e-5) kOk = false; } // (8: its size, shrinking at a patch's ends; 9: the depth its water has come down to)
    check(kOk, 'the GPU gets the same size for it');
  }
}

// riding through them (the user, 2026-11-30: a check, and the board riding up onto the bulge): a pumping rider. Each frame it is in
// one, a copy of it takes the same step with no face lips, so the difference is the face lip's own (a whole ride, with or without,
// takes a different line from the first bump on, and a bot's ride is too chaotic to compare: 23 vs 18.7 mph either way).
// (several riding styles, pumping between different heights: one bot's line is chance, and a change anywhere on the wave can
// take it past every face lip)
{
  // (how far the board is from a cross-section: the nearest point of it, measured square to the face (on a steep face a vertical
  // line crosses a bulge 6 inches out far higher up))
  const distTo = (sl, z, y) => { let m = Infinity; for (let k = 1; k < sl.count; k++) { const az = sl.z[k - 1], ay = sl.y[k - 1], dz = sl.z[k] - az, dy = sl.y[k] - ay, L2 = dz * dz + dy * dy || 1e-9; const f = Math.min(1, Math.max(0, ((z - az) * dz + (y - ay) * dy) / L2)); m = Math.min(m, Math.hypot(z - az - f * dz, y - ay - f * dy)); } return m; };
  let inLip = 0, wipedNear = false, extra = [], sits = [], i = 0, rides = [];
  for (const [lo, hi] of [[0.15, 0.8], [0.3, 0.95], [0.05, 0.6], [0.4, 0.75]]) {
  applyBuilt(RIDE); R.useWave('built'); S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  let up = false, lastLip = -Infinity; i = 0;
  for (; i < 40 / dt; i++) {
    S.stepSea(dt);
    if (up && r.height > hi) up = false; if (!up && r.height < lo) up = true;
    const inp = Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
    const twin = W.faceLipAt(r.xs) > 0 ? structuredClone(r) : null;
    if (twin) { W.FACE_LIP.on = 0; R.stepRider(twin, inp, dt); W.FACE_LIP.on = 1; }
    R.stepRider(r, inp, dt);
    if (r.faceLip > 0.3) {
      inLip += dt; lastLip = i * dt;
      if (twin) extra.push((twin.speed - r.speed) / dt * 2.237);
      if (r.mode === 'surf' && !r.tube) { const sb = W.slice(r.xs); W.FACE_LIP.on = 0; const sp = W.slice(r.xs); W.FACE_LIP.on = 1; const onB = distTo(sb, r.pos[2], r.pos[1]), onP = distTo(sp, r.pos[2], r.pos[1]); if (onP > 0.04) sits.push(onB); }
    }
    // (a fall: not the ride ending at the end of the wave, a step off or dive whatever's under you then)
    if (r.mode === 'wipe' && !r.events.some((e) => e.type === 'wipe' && e.ended) && !/end of the wave|closed out/.test(r.wipeReason) && i * dt - lastLip < 1) wipedNear = true;
    if (r.mode === 'wipe' || r.stepOff) break;
  }
  rides.push(`${(i * dt).toFixed(0)} s`);
  }
  extra.sort((a, b) => a - b);
  const p90 = extra[Math.floor(extra.length * 0.9)] ?? 0, off = sits.length ? Math.max(...sits) : NaN;
  console.log(`pump bots (${rides.join(', ')}): ${inLip.toFixed(2)} s in face lips; their own slowing ${p90.toFixed(1)} mph/s (p90 of ${extra.length} frames), at most ${(extra.at(-1) ?? 0).toFixed(1)}; on the bulge in ${sits.length} frames, the board within ${(off / 0.0254).toFixed(2)} in of it`);
  check(inLip > 0, 'the rider rides through some');
  check(!wipedNear, 'never the face lips that take you (no wipeout in one or within a second of it)');
  check(p90 < 3 && (extra.at(-1) ?? 0) < 8, 'a check: a few mph a second while you\'re in one');
  check(sits.length > 0 && off < 0.3 * 0.0254, 'the board rides up onto the bulge (sits on it, not through it)');
}

// a v1 payload: none
applyBuilt({ v: 1, mode: 'full', side: 'right', length: 200, base: 7.6, H: 2.4, c: 5, profile: [0, 50, 100, 150, 200].map((s) => ({ s, peel: 7.6, k: 0, H: 2.4, c: 5, u: 1 })) });
R.useWave('built'); S.seedSea(1); S.nextWave();
for (let t = 0; t < 3; t += dt) S.stepSea(dt);
check([0, 2, 5, 10].every((xs) => W.faceLipAt(xs) === 0), 'a v1 payload (older links, replays): none');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
