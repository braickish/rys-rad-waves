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

// --- the closeout (Trestles) ---
// 1. Whole rides with test/trestles.mjs's racer (dropping low as the inside closes): each that gets there ends cleanly, one
//    of the three ways (it's turning one way or the other when it comes, so a dive or a jump).
// 2. Riding along low and level, hands off, as it comes: the plain step-off, gliding on.
{
  R.useWave('trestles'); S.seedSea(1);
  const how = [];
  for (let w = 0; w < 4; w++) {
    S.nextWave();
    const r = R.createRider(); r.xs = W.WAVE.tune.startXs; r.events = []; R.stepRider(r, {}, 0);
    let up = true;
    const bot = () => {
      if (W.RIDE.closing || W.RIDE.closed) return { aim: [0.6, r.height > 0.25 ? -0.8 : 0] };
      if (up && r.height > (r.tube ? 0.66 : 0.8)) up = false;
      if (!up && r.height < (r.tube ? 0.5 : 0.55)) up = true;
      const a = up ? 0.25 : -0.2; return { aim: [Math.cos(a), Math.sin(a)] };
    };
    for (let i = 0; i < 60 / dt && r.mode !== 'wipe'; i++) { S.stepSea(dt); R.stepRider(r, bot(), dt); }
    how.push(r.stepOff ? `${r.stepOff.kind}` : r.mode === 'wipe' ? `wiped (${r.wipeReason})` : 'still riding');
  }
  console.log(`closeout, whole rides: ${how.join(' / ')}`);
  check(how.some((h) => h === 'dive' || h === 'jump' || h === 'step') && how.every((h) => !h.includes('closed out')), 'rides that get to the closeout end cleanly (dive / jump / step), none caught by it');
}
{
  R.useWave('trestles'); S.seedSea(1); S.nextWave();
  const end = W.waveEnd();
  for (let i = 0; i < 60 / dt && W.RIDE.time < end.at - 1.0; i++) W.stepRide(dt);
  const line = { xs: 5, t: R.TUNE.tBottom - 0.8, phi: -0.1, speed: 8 };
  const r = R.createRider(); Object.assign(r, line); r.events = []; R.stepRider(r, {}, 0);
  let so = null, speeds = [], maxDecel = 0, prevV = null, splashAt = null, boardMoves = 0, boardP0 = null;
  for (let i = 0; i < 8 / dt; i++) {
    if (!r.stepOff) Object.assign(r, line); // (held on that line until the end comes)
    S.stepSea(dt); R.stepRider(r, {}, dt);
    if (r.stepOff && !so) so = r.stepOff;
    if (so) {
      const v = R.groundSpeed(r);
      if (prevV !== null && so.phase === 'glide') maxDecel = Math.max(maxDecel, (prevV - v) / dt);
      prevV = v; speeds.push(v);
      if (so.splashT != null && splashAt === null) splashAt = so.time;
      if (so.board) { boardP0 ??= so.board.P.slice(); boardMoves = Math.hypot(so.board.P[0] - boardP0[0], so.board.P[2] - boardP0[2]); }
      if (so.time > 4) break;
    } else if (r.mode === 'wipe') break;
  }
  console.log(`riding along as it closes out: ${so ? so.kind + ': ' + r.wipeReason : r.wipeReason || 'still riding'}; ground speed ${speeds.length ? (speeds[0] * 2.237).toFixed(0) : '-'} -> ${speeds.length ? (Math.min(...speeds) * 2.237).toFixed(0) : '-'} mph, hardest slowing while gliding ${(maxDecel / 9.8).toFixed(2)} g, splash ${splashAt?.toFixed(2)} s in, board glided ${boardMoves.toFixed(1)} m`);
  check(so?.kind === 'step', 'riding along, hands off: the plain step-off');
  if (so) {
    check(maxDecel < 9.8, 'gliding: the speed bleeds off (never slowing harder than 1 g, no sudden stop)');
    check(splashAt !== null && splashAt > R.STEP_OFF.glide, 'steps off after the glide and drops in with a splash');
    check(boardMoves > 0.5, 'the board glides on after you step off');
  }
}
console.log(fails ? `${fails} failed` : 'all ok');
process.exit(fails ? 1 : 0);
