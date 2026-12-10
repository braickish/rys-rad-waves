// The end of the wave (the user, 2026-11-28): a weak, backing-off shoulder you kick out of over the back; a closeout you
// straighten out in front of and step off.
//   kick out: on a built full ride once the wave is backing off (past the end of the stretch), riding up and over the
//     top without the speed for an air ends the ride cleanly ("Kicked out", not a wipeout); before the end the same
//     line is still "Went over the back!".
//   step off: on Trestles as the inside closes out, the surfer straightens out and glides on in front of the whitewater
//     (no sudden stop: the speed bleeds off), then steps off and drops in, the board gliding on beside them.
//   node test/endings.mjs
import { buildDepth, makeGrid } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { wavePayload, takeoffStart } from '../src/builder/loop.js';
import { reefComponents, dynamicPreset } from '../src/builder/blocks.js';
import { runPE } from '../src/builder/pewave.js';
import { applyBuilt } from '../src/waves/built.js';
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
import * as Sf from '../src/surfer.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;

// --- kick out (a built full ride: Dynamic's reef, as test/built.mjs) ---
const swell = { H: 1.6, T: 15, dir: 0 };
const grid = buildDepth(reefComponents(dynamicPreset()), makeGrid()), Rg = traceRays(grid, swell), A = analyse(Rg, grid, { pe: runPE(grid, swell) });
const side = A.right, ts = takeoffStart(side);
const data = wavePayload(side, 'right', 'full', ts.a, ts.b, swell);
// Up the face near the top, slow (no air), going straight on: over the top.
function overTheTop(atEnd) {
  applyBuilt(data); R.useWave('built'); S.seedSea(1); S.nextWave();
  if (atEnd) for (let i = 0; i < 120 / dt && !W.RIDE.done; i++) S.stepSea(dt);
  const r = R.createRider(); Object.assign(r, { xs: 6, t: R.TUNE.tTop + 0.6, phi: 1.3, speed: 4.5 }); r.events = []; R.stepRider(r, {}, 0);
  let air = false, ended = null, reason = '';
  for (let i = 0; i < 6 / dt; i++) {
    S.stepSea(dt); R.stepRider(r, {}, dt);
    if (r.mode === 'air') air = true;
    for (const e of r.events) if (e.type === 'wipe') { ended = !!e.ended; reason = e.reason; }
    if (r.mode === 'wipe') break;
  }
  return { air, ended, reason, kick: !!r.stepOff?.kick, r };
}
{
  const end = overTheTop(true);
  console.log(`backing off: ${end.air ? 'went up and over' : 'never left the face'}; ${end.reason || 'still riding'}`);
  check(W.RIDE.done && R.backingOff(), 'the built ride gets to its end and backs off');
  check(end.kick && end.ended, 'backing off: up and over the top kicks you out, the ride ending cleanly (not a wipeout)');
  const mid = overTheTop(false);
  console.log(`mid-ride: ${mid.reason || 'still riding'}`);
  check(!R.backingOff() && !mid.kick, 'before the end the same line is not a kick out');
}

// --- over the back while the end's countdown shows (the user, 2026-12-09): jumping off the back, not a wipeout ---
// (Pipe: its countdown starts at the barrel's spit, before the shoulder counts as backing off)
{
  R.useWave('reef'); S.seedSea(3); S.nextWave();
  for (let i = 0; i < 200 / dt && !W.endCountdown(); i++) S.stepSea(dt);
  const early = !R.backingOff();
  const r = R.createRider(); Object.assign(r, { xs: 6, t: R.TUNE.tTop + 0.6, phi: 1.3, speed: 4.5 }); r.events = []; R.stepRider(r, {}, 0);
  let ended = null, reason = '';
  for (let i = 0; i < 6 / dt; i++) { S.stepSea(dt); R.stepRider(r, {}, dt); for (const e of r.events) if (e.type === 'wipe') { ended = !!e.ended; reason = e.reason; } if (r.mode === 'wipe') break; }
  console.log(`countdown on (${early ? 'not yet backing off' : 'backing off'}): ${reason || 'still riding'}`);
  check(W.endCountdown() !== undefined && early && ended && /back of the wave/.test(reason), 'countdown showing: over the back jumps you off the back of the wave, cleanly');
}

// --- the end comes on the countdown, and how you're heading picks the way out (built full ride) ---
for (const [label, phi, want] of [['turned toward the wave', 0.9, 'dive'], ['turned out to the flats', -0.9, 'jump'], ['riding along', 0, 'step']]) {
  applyBuilt(data); R.useWave('built'); S.seedSea(1); S.nextWave();
  const end0 = W.waveEnd();
  for (let i = 0; i < 120 / dt && W.RIDE.time < end0.at - 0.5; i++) S.stepSea(dt);
  const end = W.waveEnd();
  // (held where you'd be: low-mid face, heading the chosen way, each step)
  const r = R.createRider(); Object.assign(r, { xs: 4, t: (R.TUNE.tTop + R.TUNE.tBottom) / 2 + 1.5, phi, speed: 7 }); r.events = []; R.stepRider(r, {}, 0);
  let endedAt = null;
  for (let i = 0; i < 3 / dt && !r.stepOff; i++) {
    Object.assign(r, { phi, speed: 7, xs: 4, t: (R.TUNE.tTop + R.TUNE.tBottom) / 2 + 1.5 });
    S.stepSea(dt); R.stepRider(r, {}, dt);
    if (r.stepOff) endedAt = W.RIDE.time;
  }
  console.log(`${label}: ${end.kind} countdown to ${end.at.toFixed(2)} s, ended at ${endedAt?.toFixed(2)} s: ${r.stepOff?.kind} (${r.wipeReason})`);
  check(end.kind === 'shoulder' && endedAt !== null && Math.abs(endedAt - end.at) < 0.05, `${label}: the ride ends when the countdown runs out`);
  check(r.stepOff?.kind === want, `${label}: ${want}`);
  if (want === 'dive') {
    for (let i = 0; i < 1.5 / dt; i++) { S.stepSea(dt); R.stepRider(r, {}, dt); }
    check(r.stepOff.splashT != null && r.pos[1] < r.stepOff.sea - 1, 'the dive goes in head first and under');
  } else {
    // (stepping or jumping off: all the way under, head and all, before you go from view; the user, 2026-11-29)
    const so = r.stepOff;
    for (let i = 0; i < 6 / dt && !so.under; i++) { S.stepSea(dt); R.stepRider(r, {}, dt); }
    const hidesAt = so.time - so.splashT; so.under = false; // (the pose as you go from view)
    const pose = Sf.createPose(); for (let k = 0; k < 60; k++) Sf.surferObjects(pose, r, { n: [0, 1, 0], e2: [1, 0, 0], turn: 0, pump: false }, 1 / 60);
    // (the shoulders: the highest joints standing in the water, arms down; the head ~0.35 m above them)
    const J = pose.J, sh = Math.max(J.shFront[1], J.shBack[1]), head = sh + 0.35;
    console.log(`  ${want}: gone from view ${hidesAt.toFixed(2)} s after the splash, the head's top then ~${(head - so.sea).toFixed(2)} m from the water's surface`);
    check(head < so.sea, `${label}: ${want}, all the way under before going from view`);
  }
}

console.log(fails ? `${fails} failed` : 'all ok');
process.exit(fails ? 1 : 0);
