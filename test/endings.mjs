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

// --- step off (Trestles, as the inside closes out: whole rides with test/trestles.mjs's pocket bot until one steps off) ---
{
  R.useWave('trestles'); S.seedSea(1);
  let so = null, speeds = [], maxDecel = 0, prevV = null, splashAt = null, boardMoves = 0, boardP0 = null;
  const how = [];
  for (let w = 0; w < 4 && !so; w++) {
    S.nextWave();
    const r = R.createRider(); r.xs = W.WAVE.tune.startXs; r.events = []; R.stepRider(r, {}, 0);
    // (test/trestles.mjs's racer, high and fast along the line, until the inside starts closing out: then down low in front
    // of it, as a player straightening out would)
    let up = true;
    const bot = () => {
      if (W.RIDE.closing || W.RIDE.closed) return { aim: [0.6, r.height > 0.2 ? -0.8 : 0] };
      if (up && r.height > (r.tube ? 0.66 : 0.8)) up = false;
      if (!up && r.height < (r.tube ? 0.5 : 0.55)) up = true;
      const a = up ? 0.25 : -0.2; return { aim: [Math.cos(a), Math.sin(a)] };
    };
    for (let i = 0; i < 60 / dt; i++) {
      S.stepSea(dt);
      R.stepRider(r, r.mode === 'surf' ? bot() : {}, dt);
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
    how.push(so ? r.wipeReason : r.mode === 'wipe' ? 'wiped: ' + r.wipeReason : 'still riding');
  }
  console.log(`step off: ${how.join(' / ')}; ground speed ${speeds.length ? (speeds[0] * 2.237).toFixed(0) : '-'} -> ${speeds.length ? (Math.min(...speeds) * 2.237).toFixed(0) : '-'} mph, hardest slowing while gliding ${(maxDecel / 9.8).toFixed(2)} g, splash ${splashAt?.toFixed(2)} s in, board glided ${boardMoves.toFixed(1)} m`);
  check(!!so, 'a whole ride ends stepping off as the inside closes out');
  if (so) {
    check(maxDecel < 9.8, 'gliding: the speed bleeds off (never slowing harder than 1 g, no sudden stop)');
    check(splashAt !== null && splashAt > R.STEP_OFF.glide, 'steps off after the glide and drops in with a splash');
    check(boardMoves > 0.5, 'the board glides on after you step off');
  }
}
console.log(fails ? `${fails} failed` : 'all ok');
process.exit(fails ? 1 : 0);
