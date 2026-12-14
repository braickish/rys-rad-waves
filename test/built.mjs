// DROP IN from the wave builder (src/waves/built.js; the user, 2026-11-22): Dynamic's reef from the builder's model,
// handed to the game as a loop and as a full ride.
//   loop: the curl peels on forever (many laps), its speed never jumps (the seam crossfades), a pumping rider surfs it
//   full: the curl runs once, the wave backs off past the end, and the ride ends ("the end of the wave")
//   node test/built.mjs
import { buildDepth, makeGrid } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { defaultLoop, bestLoop, wavePayload, takeoffStart, LOOP } from '../src/builder/loop.js';
import { reefComponents, dynamicPreset } from '../src/builder/blocks.js';
import { runPE } from '../src/builder/pewave.js';
import { applyBuilt } from '../src/waves/built.js';
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

const swell = { H: 1.6, T: 15, dir: 0 };
const grid = buildDepth(reefComponents(dynamicPreset()), makeGrid()), Rg = traceRays(grid, swell), A = analyse(Rg, grid, { pe: runPE(grid, swell) }); // (refined, as DROP IN sends it)
const side = A.right, lp = bestLoop(side) || defaultLoop(side);
const payloads = {
  loop: wavePayload(side, 'right', 'loop', lp.a, lp.b, swell),
  full: wavePayload(side, 'right', 'full', takeoffStart(side).a, takeoffStart(side).b, swell),
};
let fails = 0;
// (behind the pocket the bots aim up and along, but level once they're at the top: they kept climbing there and sat at the lip
// losing speed till the whitewater caught them, 25 -> 4.5 mph; whether they did turned on a few degrees at the bottom, 2026-12-14)
// (the pump bots turn back up at the bottom: below 0.15 of the face, or once they've stopped going any lower for 0.3 s, as a
// player would; the water streaming in at the foot of the face can hold you a little above 0.15, 2026-12-13)
const bottomed = (r, dt) => {
  if (r.botLow == null || r.height < r.botLow - 0.005) { r.botLow = r.height; r.botLowAge = 0; } else r.botLowAge += dt;
  return r.height < 0.15 || r.botLowAge > 0.3;
};
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const mph = (v) => (v * 2.237).toFixed(1);

for (const [mode, data] of Object.entries(payloads)) {
  const def = applyBuilt(data);
  console.log(`-- ${mode}: ${data.length} m stretch, base peel ${mph(data.base)} mph, breakers ${data.H.toFixed(1)} m (wave scale ${def.scale.toFixed(2)}), peel ${mph(Math.min(...data.profile.map((p) => p.peel)))}-${mph(Math.max(...data.profile.map((p) => p.peel)))} mph, sections at ${data.profile.filter((p) => p.k).map((p) => p.s).join(',') || '-'} m`);
  R.useWave('built'); S.seedSea(1); S.nextWave();
  check(W.WAVE.id === 'built' && W.WAVE.built.mode === mode, `${mode}: the game reads the builder's wave`);
  // the curl alone
  let maxJump = 0, prev = W.PEEL_SPEED; const dt = 1 / 120;
  for (let i = 0; i < 120 / dt; i++) { S.stepSea(dt); maxJump = Math.max(maxJump, Math.abs(W.PEEL_SPEED - prev) / dt); prev = W.PEEL_SPEED; }
  console.log(`  curl over 120 s: ran ${W.RIDGE.c.toFixed(0)} m (${(W.RIDGE.c / data.length).toFixed(1)} laps), steepest speed change ${mph(maxJump)} mph/s, done ${W.RIDE.done ? 'at ' + W.RIDE.done.c.toFixed(0) + ' m' : 'no'}`);
  if (mode === 'loop') {
    check(W.RIDGE.c > 3 * data.length && !W.RIDE.done, 'loop: the curl peels on for lap after lap (3+ laps in 2 min)');
    check(maxJump < 15, 'loop: its speed never jumps, not even at the seam (< 15 mph/s)');
  } else {
    check(W.RIDE.done && Math.abs(W.RIDE.done.c - data.length) < 5, 'full: the wave is done where the stretch ends');
  }
  // a pumping rider (S-turns in the pocket)
  S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  let up = false, i = 0, sum = 0, n = 0;
  for (; i < 60 / dt; i++) {
    S.stepSea(dt);
    if (up && r.height > 0.8) { up = false; r.botLow = null; } if (!up && bottomed(r, dt)) up = true;
    const inp = Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, r.height > 0.8 ? 0 : 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
    R.stepRider(r, inp, dt);
    if (r.mode === 'surf') { sum += r.speed; n++; }
    if (r.mode === 'wipe' || r.stepOff) break;
  }
  const how = r.stepOff ? 'stepped off: ' + r.wipeReason : r.mode === 'wipe' ? 'wiped: ' + r.wipeReason : 'still riding';
  console.log(`  pump bot: ${(i * dt).toFixed(1)} s, avg ${mph(sum / Math.max(1, n))} mph, ${how}`);
  if (mode === 'loop') check(i * dt > 15, 'loop: a pumping rider surfs it for a good while (> 15 s)');
  else check(!!r.stepOff || r.mode === 'wipe' || i * dt >= 59, 'full: the ride ends (stepping off at the end of the wave, or caught)');
}
// A section that breaks ahead (the user, 2026-11-23: sections must be allowed, not break the wave): Dynamic with a pinnacle by
// its right arm, as DROP IN sends it. The curl never teleports (<= 25 m/s, loop.js CURL_MAX), and a pumping rider gets
// through the section (its whitewater forgiving, as Trestles' sections are: built.js `section`).
{
  const { newBlock } = await import('../src/builder/blocks.js');
  const g2 = buildDepth(reefComponents([...dynamicPreset(), newBlock('pinnacle', 920, 440)]), makeGrid()), A2 = analyse(traceRays(g2, swell), g2, { pe: runPE(g2, swell) });
  const sd = A2.right, ts = takeoffStart(sd), lp2 = bestLoop(sd) || defaultLoop(sd);
  for (const [mode, d] of [['full', wavePayload(sd, 'right', 'full', ts.a, ts.b, swell)], ['loop', lp2 && wavePayload(sd, 'right', 'loop', lp2.a, lp2.b, swell)]]) {
    check(!!d, `section ${mode}: DROP IN has a ${mode} on the side with the section`);
    if (!d) continue;
    applyBuilt(d); R.useWave('built'); S.seedSea(1); S.nextWave();
    const dt = 1 / 120; let vmax = 0;
    for (let i = 0; i < 40 / dt && !W.RIDE.done; i++) { S.stepSea(dt); vmax = Math.max(vmax, W.PEEL_SPEED); }
    S.seedSea(1); S.nextWave();
    const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
    let up = false, i = 0, c0 = W.RIDGE.c, cAt = 0;
    for (; i < 60 / dt; i++) {
      S.stepSea(dt);
      if (up && r.height > 0.8) { up = false; r.botLow = null; } if (!up && bottomed(r, dt)) up = true;
      const inp = Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, r.height > 0.8 ? 0 : 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
      R.stepRider(r, inp, dt); cAt = W.RIDGE.c - c0;
      if (r.mode === 'wipe' || r.stepOff) break;
    }
    const secAt = d.profile.filter((p) => p.e > 1).map((p) => p.s);
    console.log(`-- section ${mode} ${d.length} m (section at ${secAt.join(', ')} m): curl top ${mph(vmax)} mph; pump bot ${(i * dt).toFixed(1)} s, curl ran ${cAt.toFixed(0)} m, ${r.stepOff ? 'stepped off: ' + r.wipeReason : r.mode === 'wipe' ? 'wiped: ' + r.wipeReason : 'still riding'}`);
    check(vmax <= 25 * Math.sqrt(W.SIZE) + 0.01, `section ${mode}: the curl never teleports (top ${mph(vmax)} mph)`);
    // (making a section well, seeing it stand up ahead and riding into it, is the plan's steps 2-3; this bot is often behind the
    // curl anyway (on plain Dynamic's full ride it's caught at ~16 s): here, the section doesn't end the ride outright)
    check(secAt.length && cAt >= Math.max(...secAt) - 5, `section ${mode}: a pumping rider gets through the section (curl ${cAt.toFixed(0)} m)`);
  }
}
// The size override (the surfable-waves plan step 1, 2026-11-24): the swell drives the model, `scale` scales the wave you ride:
// the face x scale, the curl's and the wave's speeds x sqrt(scale); no `scale` (older links) rides exactly as before.
{
  const prof = []; for (let s0 = 0; s0 <= 200; s0 += 10) prof.push({ s: s0, peel: 8, k: 0, H: 2.4, c: 5.5, u: 1 });
  const base = { v: 1, mode: 'loop', side: 'left', length: 200, base: 8, H: 2.4, c: 5.5, profile: prof };
  const measure = (d) => { applyBuilt(d); R.useWave('built'); S.seedSea(1); S.nextWave(); for (let i = 0; i < 120; i++) S.stepSea(1 / 120);
    return { face: W.surface(0.5, R.topOfFace(0.5))[1] - W.surface(0.5, R.TUNE.tBottom)[1], peel: W.PEEL_SPEED, c: W.WAVE_SPEED }; };
  const a = measure(base), b = measure({ ...base, scale: 1.5 }), c = measure({ ...base, scale: 1 });
  console.log(`-- size override: face ${a.face.toFixed(2)} -> ${b.face.toFixed(2)} m at 1.5x, curl ${mph(a.peel)} -> ${mph(b.peel)} mph, wave ${a.c.toFixed(2)} -> ${b.c.toFixed(2)} m/s`);
  check(Math.abs(b.face / a.face - 1.5) < 0.02, 'size override: 1.5x makes the face 1.5x taller');
  check(Math.abs(b.peel / a.peel - Math.sqrt(1.5)) < 0.02 && Math.abs(b.c / a.c - Math.sqrt(1.5)) < 0.02, 'size override: the curl and the wave sqrt(1.5)x faster');
  check(Math.abs(c.face - a.face) < 1e-9 && Math.abs(c.peel - a.peel) < 1e-9, 'size override: 1x (or none) is the wave as before');
}
// Plan step 2 (the user, 2026-11-22): the takeoff speed and the wave's speed come from the builder, and the wave's size follows
// the breakers along the stretch. Takeoff: Dynamic's full right. Size: a made-up loop whose breakers step from 2.0 to 3.0 m
// over 60-80 m and back at the seam.
{
  const d = payloads.full; applyBuilt(d); R.useWave('built'); S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r);
  const want = d.profile[0].peel * Math.sqrt(W.SIZE);
  console.log(`-- takeoff: curl at the stretch's start ${mph(want)} mph, drop-in ${mph(r.speed)} mph; wave speed ${W.WAVE_SPEED.toFixed(2)} m/s (builder c ${d.c.toFixed(2)} x sqrt(size ${W.SIZE}))`);
  check(Math.abs(r.speed - Math.max(R.TUNE.vLow, Math.min(R.TUNE.softMax, want))) < 0.05, 'takeoff: you drop in at the curl\'s speed where the builder\'s stretch starts'); // (a shoulder takeoff; only deep stands up still, the user, 2026-12-08)
  check(Math.abs(W.WAVE_SPEED - d.c * Math.sqrt(W.SIZE)) < 0.01, 'takeoff: the wave moves toward the shore at the builder\'s speed');
}
{
  const prof = []; for (let s0 = 0; s0 <= 200; s0 += 10) prof.push({ s: s0, peel: 8, k: 0, H: s0 < 60 ? 2 : s0 < 80 ? 2 + (s0 - 60) / 20 : 3, c: 5.5 });
  const d = { v: 1, mode: 'loop', side: 'left', length: 200, base: 8, H: 2, c: 5.5, profile: prof };
  applyBuilt(d); R.useWave('built'); S.seedSea(1); S.nextWave();
  const face = () => W.surface(0.5, R.topOfFace(0.5))[1] - W.surface(0.5, R.TUNE.tBottom)[1];
  const dt = 1 / 120; let lo = 1e9, hi = 0, jump = 0, prev = face();
  const at = {}; for (let i = 0; i < 60 / dt; i++) {
    S.stepSea(dt); const f = face(); lo = Math.min(lo, f); hi = Math.max(hi, f); jump = Math.max(jump, Math.abs(f - prev) / dt); prev = f;
    const u = W.RIDGE.c % 200; if (Math.abs(u - 30) < 0.1) at.small = f; if (Math.abs(u - 120) < 0.1) at.big = f;
  }
  console.log(`-- size: face ${at.small?.toFixed(2)} m on the 2 m stretch, ${at.big?.toFixed(2)} m on the 3 m stretch (range ${lo.toFixed(2)}-${hi.toFixed(2)}), fastest change ${jump.toFixed(2)} m/s`);
  check(at.small && at.big && Math.abs(at.big / at.small - 1.5) < 0.05, 'size: the face is 1.5x taller where the breakers are 1.5x bigger');
  check(jump < 1.5, 'size: it grows and shrinks smoothly, the seam included (< 1.5 m/s)');
  // a pumping rider through the size change
  S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  let up = false, i = 0, airs = 0;
  for (; i < 40 / dt; i++) {
    S.stepSea(dt);
    if (up && r.height > 0.8) { up = false; r.botLow = null; } if (!up && bottomed(r, dt)) up = true;
    R.stepRider(r, Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, r.height > 0.8 ? 0 : 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 }, dt);
    for (const e of r.events) if (e.type === 'launch') airs++;
    if (r.mode === 'wipe') break;
  }
  console.log(`  pump bot through it: ${(i * dt).toFixed(1)} s (${(W.RIDGE.c / 200).toFixed(1)} laps), ${r.mode === 'wipe' ? r.wipeReason : 'still riding'}, airs ${airs}`);
  check(i * dt > 15, 'size: a pumping rider rides through the size change (> 15 s)');
}
// Plan step 3: the shape follows how it breaks. The builder places each spot on the scale (u 0 crumbly, 1 Raglan's wall,
// 2 the steep section) from xi; gentle / medium / steep arm slopes move it; the game's face steepens along the scale; riders
// cope at both ends.
{
  const { shapeIndex } = await import('../src/builder/loop.js');
  const { newBlock } = await import('../src/builder/blocks.js');
  const us = {};
  for (const slope of ['1:18', '1:10', '1:6']) {
    const bl = dynamicPreset(); for (const b of bl) if (b.type === 'arm') b.slope = slope;
    const g2 = buildDepth(reefComponents(bl), makeGrid()), A2 = analyse(traceRays(g2, swell), g2, { pe: runPE(g2, swell) }), lp2 = bestLoop(A2.left) || defaultLoop(A2.left);
    const d2 = wavePayload(A2.left, 'left', 'loop', lp2.a, lp2.b, swell), u = d2.profile.map((p) => p.u);
    us[slope] = u.reduce((x, y) => x + y, 0) / u.length;
    console.log(`-- shape: arms ${slope}: xi0 ${A2.left.xi.toFixed(2)} (${A2.left.how}), shape scale ${Math.min(...u).toFixed(2)}-${Math.max(...u).toFixed(2)} (mean ${us[slope].toFixed(2)})`);
  }
  check(us['1:18'] < us['1:10'] && us['1:10'] < us['1:6'], 'shape: gentle arms sit softer on the scale, steep ones harder');
  check(shapeIndex(0.3) === 0 && Math.abs(shapeIndex(0.8) - 1) < 1e-9 && shapeIndex(1.4) === 2 && shapeIndex(2) === 3, 'shape: crumbly at xi <= 0.4, the wall at 0.8, the section at 1.3-1.5, the barrel from 1.9');
  const angAt = (frac) => { // (the face's angle at a height on it, at the curl)
    const top = R.topOfFace(0.5), yT = W.surface(0.5, top)[1], yB = W.surface(0.5, R.TUNE.tBottom)[1], y = yB + frac * (yT - yB);
    let t = R.TUNE.tBottom; for (; t > top; t -= 0.01) if (W.surface(0.5, t)[1] >= y) break;
    const a = W.surface(0.5, t + 0.03), b = W.surface(0.5, t - 0.03); return Math.atan2(b[1] - a[1], Math.abs(b[2] - a[2])) * 57.3;
  };
  const res = {};
  for (const u of [0, 1, 2]) {
    const prof = []; for (let s0 = 0; s0 <= 200; s0 += 10) prof.push({ s: s0, peel: 8, k: 0, H: 2.1, c: 5.2, u });
    applyBuilt({ v: 1, mode: 'loop', side: 'left', length: 200, base: 8, H: 2.1, c: 5.2, profile: prof }); R.useWave('built'); S.seedSea(1); S.nextWave();
    const angles = [0.5, 0.75].map(angAt);
    const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
    let up = false, i = 0; const moves = {}; const dt = 1 / 120;
    for (; i < 40 / dt; i++) {
      S.stepSea(dt);
      if (up && r.height > 0.8) { up = false; r.botLow = null; } if (!up && bottomed(r, dt)) up = true;
      R.stepRider(r, Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, r.height > 0.8 ? 0 : 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 }, dt);
      for (const e of r.events) if (e.type === 'move' && e.move !== 'bottomTurn' || e.type === 'launch') moves[e.move || 'air'] = (moves[e.move || 'air'] || 0) + 1;
      if (r.mode === 'wipe') break;
    }
    res[u] = { angles, t: i * dt };
    console.log(`  u ${u}: face ${angles.map((a) => a.toFixed(0)).join(' / ')} deg at half / 3/4 height; pump bot ${(i * dt).toFixed(1)} s ${r.mode === 'wipe' ? '(' + r.wipeReason + ')' : 'still riding'}, moves ${JSON.stringify(moves)}`);
  }
  check(res[0].angles[0] < res[1].angles[0] && res[1].angles[0] < res[2].angles[0], 'shape: the face steepens along the scale (crumbly < wall < section)');
  check(res[0].t > 15 && res[2].t > 15, 'shape: a pumping rider rides both the crumbly and the steep wave (> 15 s)');
}
// The beach break (plan step 6): a full ride off the sandbar's A-frame starts past its at-once peak, so a rider can follow it.
{
  const { beachPreset } = await import('../src/builder/blocks.js'); const { defaultCoast } = await import('../src/builder/reef.js');
  const sw = { H: 1.6, T: 12, dir: 0 }, c = defaultCoast(); c.face = 20;
  const g = buildDepth(reefComponents(beachPreset()), makeGrid(), c), A2 = analyse(traceRays(g, sw), g, { pe: runPE(g, sw) });
  const st = takeoffStart(A2.left), d = wavePayload(A2.left, 'left', 'full', st.a, st.b, sw);
  applyBuilt(d); R.useWave('built'); S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  const dt = 1 / 120; let up = false, i = 0;
  for (; i < 30 / dt; i++) {
    S.stepSea(dt); if (up && r.height > 0.8) { up = false; r.botLow = null; } if (!up && bottomed(r, dt)) up = true;
    R.stepRider(r, Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, r.height > 0.8 ? 0 : 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 }, dt);
    if (r.mode === 'wipe' || r.stepOff) break;
  }
  console.log(`-- beach: the left off the sandbar from ${st.a} m (of ${st.b}), peel ${mph(d.profile[0].peel)} mph at the takeoff; pump bot ${(i * dt).toFixed(1)} s, ${r.stepOff ? 'stepped off: ' + r.wipeReason : r.mode === 'wipe' ? r.wipeReason : 'still riding'}`);
  check(st.a > LOOP.edge / 2 && d.profile[0].peel < 15, 'beach: the ride starts past the at-once peak, where the curl can be followed');
  check(i * dt > 4, 'beach: a pumping rider rides the sandbar\'s left (> 4 s)');
}
// Plan step 7: barrel sections. A loop that is the wall, then a barrel section (u 3) for 60 m, then the wall again. The tube
// shows only there; the tube rules are on only there; a big enough wave has a tube to fit in, a small one clips you.
{
  const mk = (H) => { const prof = []; for (let s0 = 0; s0 <= 200; s0 += 10) prof.push({ s: s0, peel: 8, k: 0, H, c: 5.5, u: s0 >= 70 && s0 <= 130 ? 3 : 1 }); return { v: 1, mode: 'loop', side: 'left', length: 200, base: 8, H, c: 5.5, profile: prof }; };
  applyBuilt(mk(3.0)); R.useWave('built'); S.seedSea(1); S.nextWave();
  const dt = 1 / 120, tubeAtCurl = [], heights = [];
  for (let i = 0; i < 30 / dt; i++) { S.stepSea(dt); if (i % 60 === 0) { tubeAtCurl.push([W.RIDGE.c % 200, W.tubeAt(-6)]); heights.push([W.RIDGE.c % 200, R.tubeHeight(-6)]); } }
  const inSec = tubeAtCurl.filter(([c]) => c - 6 > 85 && c - 6 < 115), outSec = tubeAtCurl.filter(([c]) => (c - 6 + 200) % 200 < 40 || (c - 6 + 200) % 200 > 170);
  const hIn = heights.filter(([c]) => c - 6 > 85 && c - 6 < 115).map(([, h]) => h);
  console.log(`-- barrel: tube 6 m behind the curl ${Math.min(...inSec.map((q) => q[1])).toFixed(2)}+ in the section, ${Math.max(...outSec.map((q) => q[1])).toFixed(2)} max outside; tube height there ${Math.min(...hIn).toFixed(2)}-${Math.max(...hIn).toFixed(2)} m (3 m breakers)`);
  check(inSec.length && inSec.every((q) => q[1] > 0.9) && outSec.length && outSec.every((q) => q[1] < 0.1), 'barrel: the tube is there in the barrel section and nowhere else');
  check(hIn.length && Math.min(...hIn) > 1.3, 'barrel: on 3 m breakers the tube is tall enough to fit in (> 1.3 m)');
  // a rider who stalls into the barrel section: gets in, and comes out (or is caught) as the section passes
  S.seedSea(1); S.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  let entered = 0, exited = 0, i = 0, inTubeOutside = 0;
  for (; i < 40 / dt; i++) {
    S.stepSea(dt);
    const u = W.shapeU(r.xs);
    // trim mid-face, slowing (back foot) once the barrel section comes, so the curl catches up
    const near = (W.RIDGE.c % 200) > 60 && (W.RIDGE.c % 200) < 140;
    // (low on the face, and level once there while it waits for the curl: the barrel picks up a rider facing along or up the face.
    // Holding 45% up aimed ~20 deg down, it never got in mid-section, only by chance where the barrel ended, the lip hitting it
    // 0.03 s later (2026-11-30, when barrel ends began to collapse into whitewater and that chance went))
    // (2026-12-01, rail drive: the water's uprush lifts you, so holding a line means pointing down by the angle that cancels it,
    // -r.lift / speed, as a surfer does; "level" waiting for the curl is level in the moving water)
    const hold = -(r.lift || 0) / Math.max(r.speed, 1); // (waiting below 35% up, was 45%: 2026-12-11, the head into the lip knocks you off, and at 40% up the curling lip was
    // 0.4 m over the feet, lower than the full barrel stance clears)
    R.stepRider(r, { aim: [1, Math.max(near && r.height < 0.35 ? hold : -0.8, Math.min(0.6, hold + 3 * (0.28 - r.height)))], walk: 0 }, dt);
    if (near && !r.tube && r.xs > -1.2) r.speed *= 0.99; // (0.99, was 0.995: 2026-12-04, the pocket ahead of the curl reaches by time at the curl's pace, so it feeds you a little further ahead and a stall has to scrub a little more; at 0.995 it got in 1x on main, 0x after; until it is in under the lip: stopping 1 m ahead it sat right at the curl, a hair short of the tube, and got in only by chance)
    for (const e of r.events) { if (e.type === 'barrelEnter') entered++; if (e.type === 'barrelExit') exited++; }
    if (r.tube && W.tubeAt(r.xs) < 0.3) inTubeOutside++;
    if (r.mode === 'wipe') break;
  }
  console.log(`  stalling rider: entered the barrel ${entered}x, came out ${exited}x, ${r.mode === 'wipe' ? r.wipeReason : 'still riding'} at ${(i * dt).toFixed(1)} s`);
  check(entered > 0, 'barrel: a rider who lets the curl catch up gets barrelled in the section');
  check(inTubeOutside === 0, 'barrel: never in a tube where the shape has none');
  // the tube grows with the wave: 2 m breakers' tube is 2/3 of 3 m breakers' (the 1.3 m fit-in limit then bites on waves
  // below ~1.2 m, where the game's size floor already sits)
  // (at the same stage of its break: 6 m back on the 3 m wave is 6 x the size ratio back on the 2 m one (lengths along the wave
  // scale with it, built.js sizeK); a fixed 6 m was further into the smaller wave's break, its closing tube, and the tube filling
  // as it collapses (shapes.js withBore, 2026-12-07) rounds the closing tube out: 1.85 m there, 0.71 of the 3 m wave's)
  const k3 = W.WAVE.sizeK || 1;
  applyBuilt(mk(2.0)); R.useWave('built'); S.seedSea(1); S.nextWave();
  const x2 = -6 * (W.WAVE.sizeK || 1) / k3;
  let hs = 1e9; for (let k = 0; k < 20 / dt; k++) { S.stepSea(dt); const c = W.RIDGE.c % 200; if (c + x2 > 85 && c + x2 < 115) hs = Math.min(hs, R.tubeHeight(x2)); }
  console.log(`  2 m breakers: tube ${hs.toFixed(2)} m ${(-x2).toFixed(1)} m back (3 m: ${Math.min(...hIn).toFixed(2)} 6 m back)`);
  check(Math.abs(hs / Math.min(...hIn) - 2 / 3) < 0.03, 'barrel: the tube grows with the wave');
}
// A barrel section too small to fit in (the user hit a crash here, 2026-11-22: the clipped-by-the-lip rule read Trestles'
// `tubeReal`, which a built wave doesn't have). A small, partly formed barrel: a rider caught under its lip is clipped.
{
  const prof = []; for (let s0 = 0; s0 <= 200; s0 += 10) prof.push({ s: s0, peel: 8, k: 0, H: 1.7, c: 5.2, u: s0 >= 40 && s0 <= 160 ? 2.6 : 1 });
  applyBuilt({ v: 1, mode: 'loop', side: 'left', length: 200, base: 8, H: 1.7, c: 5.2, profile: prof }); R.useWave('built'); S.seedSea(1); S.nextWave();
  const dt = 1 / 120; for (let i = 0; i < 10 / dt; i++) S.stepSea(dt); // (the curl into the section)
  let outcome = 'no error', reason = '';
  try {
    const r = R.createRider(); R.resetRider(r); r.events = []; r.xs = -3; r.t = R.topOfFace(-3) + 0.3; r.phi = 0.2; r.speed = 6; R.stepRider(r, {}, 0);
    for (let i = 0; i < 3 / dt && r.mode === 'surf'; i++) { S.stepSea(dt); R.stepRider(r, {}, dt); }
    reason = r.wipeReason;
  } catch (e) { outcome = 'error: ' + e.message; }
  console.log(`-- small barrel (tube ${R.tubeHeight(-6).toFixed(2)} m): ${outcome}; ${reason || 'still riding'}`);
  check(outcome === 'no error', 'small barrel: riding under a lip too small to fit in doesn\'t crash');
}
// No size cap (the user, 2026-11-22): a 10.5 m-breaker wave is 3x a 3.5 m one, and its lengths along the wave and camera with it.
{
  const mk = (H) => { const prof = []; for (let s0 = 0; s0 <= 300; s0 += 10) prof.push({ s: s0, peel: 8, k: 0, H, c: 5.5, u: 1 }); return { v: 1, mode: 'loop', side: 'left', length: 300, base: 8, H, c: 5.5, profile: prof }; };
  const faceOf = (H) => { applyBuilt(mk(H)); R.useWave('built'); S.seedSea(1); S.nextWave(); return { face: W.surface(0.5, R.topOfFace(0.5))[1] - W.surface(0.5, R.TUNE.tBottom)[1], k: W.WAVE.sizeK, curl: R.TUNE.curlZone[1], start: R.TUNE.startXs }; };
  const a = faceOf(3.5), b = faceOf(10.5), c = faceOf(0.9);
  console.log(`-- size: 3.5 / 10.5 / 0.9 m breakers: face ${a.face.toFixed(1)} / ${b.face.toFixed(1)} / ${c.face.toFixed(1)} m, camera x${a.k.toFixed(2)} / x${b.k.toFixed(2)} / x${c.k.toFixed(2)}, curl zone ${a.curl.toFixed(1)} / ${b.curl.toFixed(1)} / ${c.curl.toFixed(1)} m`);
  check(Math.abs(b.face / a.face - 3) < 0.05 && Math.abs(b.k / a.k - 3) < 1e-6 && Math.abs(b.curl / a.curl - 3) < 1e-6, 'size: no cap; the face, camera and lengths along the wave scale together');
  check(c.face < 1.5, 'size: small waves are small too (no floor)');
}
// The gun (the user, 2026-11-22): chosen at DROP IN, a 9'6" board that turns wider and holds more speed, no airs. On a
// 3x wall (10.5 m breakers, the curl at 31 mph) a rider drawing a line at mid-face rides it on either board; pumping up and
// down a 10 m face doesn't work on either (you don't pump a wave that size), the gun lasting a little longer.
{
  const mk = (board) => { const k = 3, peel = 8 * Math.sqrt(k), c = 5.5 * Math.sqrt(k), prof = []; for (let s0 = 0; s0 <= 900; s0 += 10) prof.push({ s: s0, peel, k: 0, H: 10.5, c, u: 1 }); return { v: 1, mode: 'loop', side: 'left', length: 900, base: peel, H: 10.5, c, profile: prof, board }; };
  applyBuilt(mk('gun')); R.useWave('built'); S.seedSea(1); S.nextWave();
  check(W.WAVE.board === 'gun' && R.TUNE.rBottom > 7 && R.TUNE.softMax > 17 && R.TUNE.airs === false, 'gun: the board and its riding come with the wave');
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  const dt = 1 / 120; let i = 0;
  for (; i < 40 / dt; i++) { S.stepSea(dt); R.stepRider(r, { aim: [1, Math.max(-0.6, Math.min(0.6, 3 * (0.55 - r.height) - 0.05 * (r.xs - 9)))] }, dt); if (r.mode === 'wipe') break; }
  console.log(`-- gun on a 3x wall: a line at mid-face ${(i * dt).toFixed(1)} s, ${r.mode === 'wipe' ? r.wipeReason : 'still riding'}`);
  check(i * dt >= 39.9, 'gun: drawing a line, a 10 m wave rides');
  applyBuilt(mk('shortboard')); R.useWave('built');
  check(W.WAVE.board !== 'gun' && R.TUNE.airs !== false, 'gun: a shortboard drop-in is still a shortboard');
}
// Getting back out of the tube (the user, 2026-11-22: hard to make it out, especially in small tubes). A rider placed 30% of
// the way in toward the pinch, at the curl's speed, holding a line a quarter up the face, in a barrel section that runs at the
// wall's pace or faster. It was pinched in all of these (Raglan+'s pocket ended at the curl, so behind it in the tube the wave
// fed you nothing; and the open face's hold left ~0.9x the curl in a fast section); now it holds its place or comes out.
{
  const mkB = (H, ps) => { const prof = []; for (let s0 = 0; s0 <= 300; s0 += 10) { const inS = s0 >= 40 && s0 <= 260; prof.push({ s: s0, peel: inS ? ps : 8, k: 0, H, c: 5.5, u: inS ? 3 : 1 }); } return { v: 1, mode: 'loop', side: 'left', length: 300, base: 8, H, c: 5.5, profile: prof }; };
  const dt = 1 / 120, rows = []; let ok = true;
  for (const H of [2, 3]) for (const ps of [8, 10]) {
    applyBuilt(mkB(H, ps)); R.useWave('built'); S.seedSea(1); S.nextWave();
    while (W.RIDGE.c < 70) S.stepSea(dt);
    const T = R.TUNE, want = T.tubeExit + (T.tubeCollapse - T.tubeExit) * 0.3; let xs = 0; while (W.phaseAt(xs) < want && xs > -40) xs -= 0.05;
    let t = T.tBottom; for (; t > 4; t -= 0.05) { const q = R.createRider(); R.resetRider(q); Object.assign(q, { xs, phi: 0, speed: W.PEEL_SPEED, t }); q.events = []; R.stepRider(q, {}, 0); if (q.height >= 0.25 || q.mode !== 'surf') break; }
    const r = R.createRider(); R.resetRider(r); Object.assign(r, { xs, phi: 0, speed: W.PEEL_SPEED, t }); r.events = []; R.stepRider(r, {}, 0);
    let st = 'still in after 15 s', tIn = 0;
    for (let i = 0; i < 15 / dt; i++) {
      S.stepSea(dt); R.stepRider(r, { aim: [1, Math.max(-0.6, Math.min(0.3, 3 * (0.25 - r.height)))] }, dt);
      if (r.tube) tIn += dt;
      if (r.events.some((e) => e.type === 'barrelExit')) { st = `out after ${tIn.toFixed(1)} s`; break; }
      if (r.mode === 'wipe') { st = `${r.wipeReason.replace(/!.*/, '')} after ${tIn.toFixed(1)} s`; ok = false; break; }
    }
    rows.push(`${H} m ${ps} m/s: ${st}`);
  }
  console.log(`-- tube exit (30% in, trimming low): ${rows.join(' | ')}`);
  check(ok, 'tube: trimming in a built barrel, small or fast, you hold your place or come out (not pinched)');
}
// Every listed wave can be ridden (the user, 2026-11-22: DROP IN was off for every wave but A, full rides needed a loop's 60 m;
// then a short inside wave's curl started where it barely moves along the reef, peel 0, and stalled for good). Stacked reefs,
// steep beach, 10 ft 9 s from -35: every wave has a side with a takeoff, and each of those rides ends (steps off or wipes).
{
  const { BAY, BAY_DEEP_OFF, defaultCoast } = await import('../src/builder/reef.js');
  const { stackedPreset } = await import('../src/builder/blocks.js');
  const sw = { H: 3, T: 9, dir: -35 }, g = buildDepth(reefComponents(stackedPreset(), true), makeGrid({ ...BAY, offDepth: BAY_DEEP_OFF }), Object.assign(defaultCoast(), { deep: true, face: 12 }));
  const A = analyse(traceRays(g, sw), g, { pe: runPE(g, sw) }), dt = 1 / 120, rows = []; let every = true, ends = true;
  for (const w of A.waves) {
    const sides = ['right', 'left'].filter((sd) => takeoffStart(w[sd]));
    if (!sides.length) every = false;
    for (const sd of sides) {
      const st = takeoffStart(w[sd]), d = wavePayload(w[sd], sd, 'full', st.a, st.b, sw);
      applyBuilt(d); R.useWave('built'); S.seedSea(1); S.nextWave();
      const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
      let i = 0; for (; i < 60 / dt; i++) { S.stepSea(dt); R.stepRider(r, { aim: [1, Math.max(-0.6, Math.min(0.6, 3 * (0.5 - r.height)))] }, dt); if (r.mode !== 'surf' && r.mode !== 'air') break; }
      if (r.mode === 'surf' || r.mode === 'air') ends = false;
      rows.push(`${w.name} ${sd} ${st.a}-${st.b} m: ${(i * dt).toFixed(1)} s`);
    }
  }
  console.log(`-- every wave: ${rows.join(' | ')}`);
  check(every, 'every listed wave has a side you can DROP IN on');
  check(ends, 'every one of those rides ends (no curl stalled at a spot that barely peels)');
}
console.log(fails ? 'SOME FAILED' : 'all ok');
process.exitCode = fails ? 1 : 0;
