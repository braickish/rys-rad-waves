// Move audit: for each move, the peak acceleration (mph per second, over
// 0.1s windows), speed before -> 1.5s later, and whether it leaves you in the
// whitewater. Nothing should surge, and no move should dump you in the foam.
import { createRider, stepRider, TUNE, frameAt } from '../src/rider.js';
import { foamAt, useWave } from '../src/rider.js';
import { tubeAt, surface } from '../src/wave.js';
import { topOfFace } from '../src/rider.js';
const dt = 1 / 120, mph = (v) => v * 2.237;
function audit(name, init, policy, secs = 1.5) {
  const r = createRider(); Object.assign(r, init); r.events = []; stepRider(r, {}, 0);
  const v0 = r.speed, hist = [r.speed]; const moves = []; let inFoam = 0, i = 0;
  for (; i < secs / dt; i++) {
    stepRider(r, policy(r, i * dt), dt);
    for (const e of r.events) if (e.type === 'move' || e.type === 'launch' || e.type === 'land') moves.push(e.move || e.type);
    hist.push(r.mode === 'surf' ? r.speed : hist[hist.length - 1]);
    if (r.mode === 'surf' && foamAt(r.xs, r.t) > 0.45 && !r.floater && !(r.boost > 0)) inFoam += dt; // bogged in foam (not just passing through)
    if (r.mode === 'wipe') break;
  }
  const w = Math.round(0.1 / dt);
  let peak = 0;
  for (let k = w; k < hist.length; k++) peak = Math.max(peak, (mph(hist[k]) - mph(hist[k - w])) / 0.1);
  console.log(`${name.padEnd(34)} ${moves.join('>').padEnd(26)} ${mph(v0).toFixed(0).padStart(3)} -> ${mph(r.speed).toFixed(0).padStart(3)} mph  peak +${peak.toFixed(0).padStart(3)} mph/s  bogged in foam ${inFoam.toFixed(2)}s  ${r.mode === 'wipe' ? 'WIPE: ' + r.wipeReason : ''}`);
  return { peak, inFoam, wiped: r.mode === 'wipe' };
}
// Hold an input until the first move happens, then let go.
const once = (inp) => { let done = false; return (r) => { if (r.events.some((e) => e.type === 'move' && e.move !== 'bottomTurn')) done = true; return done || r.assist || r.lipSnap || r.snapGrip ? {} : inp; }; };
// Ride straight until the whitewater is right there, then turn as you hit it.
const atFoam = (inp) => { const o = once(inp); return (r) => (r.foam > 0.05 || foamAt(r.xs - 0.6, r.t) > 0.2 ? o(r) : {}); };
// Climb (turn nose-up only until it points up the face), then turn at the lip.
const lipTurn = (r) => (r.t < TUNE.tTop + 1.2 ? { turn: -1 } : Math.sin(r.phi) < 0.95 && Math.cos(r.phi) > 0 ? { turn: 1 } : {});
// ... and let go once the move has happened (the audit measures the move itself).
const lipTurnOnce = () => { let done = false; return (r) => { if (r.events.some((e) => e.type === 'move' && e.move !== 'bottomTurn')) done = true; return done || r.assist || r.lipSnap || r.snapGrip ? {} : lipTurn(r); }; };
const rows = [
  ['snap at the curl', { xs: 0.5, t: 8, phi: 1.2, speed: 12 }, lipTurnOnce()],
  ['snap (open face)', { xs: 5, t: 8, phi: 1.3, speed: 12 }, lipTurnOnce()],
  ['re-entry (whitewater, steep)', { xs: -2.5, t: 8, phi: 1.35, speed: 12 }, lipTurnOnce()],
  ['floater', { xs: -5, t: 8, phi: 0.5, speed: 13 }, () => ({})],
  ['roundhouse (shoulder, Left back round)', { xs: 9, t: 12.5, phi: 0, speed: 10 }, (r, t) => (t < 1.5 ? { turn: 1 } : {})], // (keeps turning to finish the arc)
  ['roundhouse (shoulder, Right back round)', { xs: 9, t: 10.5, phi: 0, speed: 10 }, once({ turn: -1 })],
  ['floater climbing from the flats behind', { xs: -4, t: 13.8, phi: 0.9, speed: 11 }, () => ({})],
  ['floater from the flats, turning near top', { xs: -4, t: 13.8, phi: 0.9, speed: 11 }, (r) => (r.t < TUNE.tTop + 1.2 ? { turn: -1 } : {})],
  ['air within 2 ft of the whitewater', { xs: 0.2, t: 7.5, phi: 1.3, speed: 13 }, () => ({})],
  ['rebound (turning Left)', { xs: 0.4, t: 7.5, phi: 3.05, speed: 12 }, once({ turn: 1 })],
  ['rebound, slow', { xs: 0.4, t: 7.5, phi: 3.05, speed: 7 }, once({ turn: 1 })],
  ['rebound 180 (turning Right)', { xs: 1.5, t: 7.5, phi: 2.9, speed: 12 }, once({ turn: -1 })],
  ['rebound just under halfway up (top 2/3)', { xs: 0.4, t: 9.9, phi: 3.12, speed: 12 }, atFoam({ turn: 1 })],
  ['into the whitewater low (should bury)', { xs: -1, t: 12.6, phi: 3.05, speed: 12 }, once({ turn: 1 })],
  ['air + landing', { xs: 4, t: 7.5, phi: 1.3, speed: 16 }, () => ({})],
  ['bottom turn (started pointing down)', { xs: 2, t: 13.2, phi: -1.0, speed: 12 }, () => ({ turn: 1 })],
  ['bottom turn out on the flats', { xs: 3, t: 14.4, phi: -1.2, speed: 11 }, () => ({ turn: 1 })],
];
let worst = 0, foamBad = 0;
for (const [name, init, pol] of rows) {
  const o = audit(name, init, pol);
  worst = Math.max(worst, o.peak);
  if (o.inFoam > 0.5) foamBad++;
}
// At the lip: turning away from the whitewater must never swing you back
// toward it; turning toward it gives only the 180, ending down and toward the shoulder (lip180Exit).
console.log('-- lip direction');
for (const [label, dir, start] of [
  ['riding right, turn away (Right)', -1, { xs: 1, t: 6.4, phi: 1.2, speed: 12 }],
  ['riding right, turn toward (Left), out of a bottom turn at the curl, on the steep face', 1, { xs: 1, t: 8.5, phi: 1.2, speed: 12, lastBottomTurn: 0 }], // (thrown where it's steep, lip180Face: at t 6.4, up on the rounded top, it's a cutback)
  ['riding right, turn toward (Left), no bottom turn (no 180)', 0, { xs: 1, t: 6.4, phi: 1.2, speed: 12 }],
  ['riding right, turn toward (Left), out of a bottom turn but up on the rounded top (no 180)', 0, { xs: 1, t: 6.4, phi: 1.2, speed: 12, lastBottomTurn: 0 }],
  ['nose just past vertical, turn away', -1, { xs: 1, t: 6.4, phi: 1.75, speed: 12, rideDir: -1 }],
  ['after riding back (rideDir left), turn away', -1, { xs: 1, t: 6.4, phi: 1.4, speed: 12, rideDir: -1 }],
]) {
  const r = createRider(); Object.assign(r, start); r.events = []; stepRider(r, {}, 0);
  let move = null, minCos = 1, after = null;
  for (let i = 0; i < (dir > 0 ? 1.5 : 0.8) * 120; i++) { // (a 180 spins round slower, its fins catching after: rebound180Rate)
    stepRider(r, move ? {} : { turn: dir || 1 }, 1 / 120);
    for (const e of r.events) if (e.type === 'move' && e.move !== 'bottomTurn') move = e.move;
    if (move && !r.assist && !r.lipSnap && !r.snapGrip && !r.slip && after === null) after = r.phi; // (a 180's fins caught: its line on the nose)
    if (move && dir < 0) minCos = Math.min(minCos, Math.cos(r.phi));
    if (r.mode !== 'surf') break;
  }
  const ok = dir < 0 ? minCos > -0.05 : dir === 0 ? move !== 'lip180' : after !== null && Math.abs(after - TUNE.lip180Exit) < 0.1; // (down and toward the shoulder, lip180Exit; was straight down)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${move}, ends heading ${after === null ? '?' : (after * 57.3).toFixed(0)} deg${dir < 0 ? `, never back toward the whitewater (min cos ${minCos.toFixed(2)})` : ` (lip180Exit = ${(TUNE.lip180Exit * 57.3).toFixed(0)})`}`);
}
// The pocket 180 only off a fresh swipe toward the whitewater (lip180Fresh): the same climb with that turn held on from the bottom
// turn is a turn, not a 180. And no rebound up on the top of the lip: turning toward the whitewater there, your turn carries you round.
{
  const r = createRider(); Object.assign(r, { xs: 1, t: 8.5, phi: 1.2, speed: 12, lastBottomTurn: 0 }); r.events = []; stepRider(r, {}, 0);
  r.turnIn = 1; r.turnInAt = r.time - 1; // (held for a second already: the bottom turn's)
  let moves = [];
  for (let i = 0; i < 0.6 * 120; i++) { stepRider(r, { turn: 1 }, 1 / 120); for (const e of r.events) if (e.type === 'move') moves.push(e.move); if (r.mode !== 'surf') break; }
  console.log(`${!moves.includes('lip180') ? 'ok  ' : 'FAIL'} pocket 180: a turn held on from the bottom turn doesn't throw it (${moves.join('>') || 'no move'})`);
}
{
  const r = createRider(); Object.assign(r, { xs: 1, t: 6.4, phi: 1.2, speed: 12, lastBottomTurn: 0 }); r.events = []; stepRider(r, {}, 0);
  let moves = [];
  for (let i = 0; i < 0.5 * 120; i++) { stepRider(r, { turn: 1 }, 1 / 120); for (const e of r.events) if (e.type === 'move') moves.push(e.move); if (r.mode !== 'surf') break; }
  console.log(`${!moves.some((m) => m.startsWith('rebound')) ? 'ok  ' : 'FAIL'} turning toward the whitewater at the top of the lip: no rebound (${moves.join('>') || 'no move'})`);
}
// Air reverse: land a 180 backwards, ride it backwards, then it spins back round.
{
  const r = createRider(); Object.assign(r, { xs: 0.3, t: 7.5, phi: 1.3, speed: 14 }); r.events = []; stepRider(r, {}, 0);
  let airT = 0, landed = null, backwards = false, revertAt = null, maxUp = null;
  for (let i = 0; i < 5 * 120; i++) {
    if (r.mode === 'air') airT += 1 / 120;
    stepRider(r, r.mode === 'air' && airT > 0.1 && Math.abs(r.airSpin) < Math.PI ? { turn: 1 } : {}, 1 / 120);
    for (const e of r.events) { if (e.type === 'land') { landed = i; backwards = !!e.backwards; } if (e.move === 'revert') revertAt = (i - landed) / 120; }
    // (the nose's way up the face while it spins back round: it should swing down the face, the user, 2026-11-29)
    if (r.fakie?.spin > 0.3 && r.fakie.spin < Math.PI - 0.3) { const f = frameAt(r.xs, r.t); const up = r.heading[0] * f.e2[0] + r.heading[1] * f.e2[1] + r.heading[2] * f.e2[2]; maxUp = Math.max(maxUp ?? -1, up); }
    if (r.mode === 'wipe') break;
  }
  const ok = backwards && revertAt > 0.6 && revertAt < 1.3 && r.heading[0] > 0 && r.mode === 'surf';
  console.log(`${ok ? 'ok  ' : 'FAIL'} air reverse: landed ${backwards ? 'backwards' : 'forwards'}, spun back round ${revertAt === null ? 'never' : revertAt.toFixed(2) + 's'} after landing, ${r.mode}`);
  const down = maxUp !== null && maxUp < 0.2;
  console.log(`${down ? 'ok  ' : 'FAIL'} ... the nose swings round down the face (most it pointed up the face: ${maxUp?.toFixed(2)})`);
}
// Rebounds only up the face where the whitewater is, not down at the bottom or on the flats (TUNE.reboundMinFace, the user,
// 2026-12-20): heading into the whitewater from all over the face, turning as you hit it, none below the line, and some above.
{
  const faceH = (r) => { const yb = surface(r.xs, TUNE.tBottom)[1]; return (r.pos[1] - yb) / (surface(r.xs, topOfFace(r.xs))[1] - yb); };
  const hs = [];
  for (const t0 of [8, 10, 12, 12.8, 13.4, 13.9, 14.3]) for (const xs of [0.4, 1.5, 3]) for (const phi of [3.05, 2.8, -2.9, -2.6]) {
    const r = createRider(); Object.assign(r, { xs, t: t0, phi, speed: 11 }); r.events = []; stepRider(r, {}, 0);
    let turning = false, hit = false;
    for (let i = 0; i < 180 && !hit && r.mode === 'surf'; i++) {
      if (r.foam > 0.05 || foamAt(r.xs - 0.6, r.t) > 0.2) turning = true;
      stepRider(r, turning ? { turn: 1 } : {}, dt);
      for (const e of r.events) if (e.type === 'move' && e.move.startsWith('rebound')) { hs.push(faceH(r)); hit = true; }
    }
  }
  const low = Math.min(...hs);
  console.log(`${hs.length > 20 && low >= TUNE.reboundMinFace - 0.03 ? 'ok  ' : 'FAIL'} rebounds only from ${Math.round(TUNE.reboundMinFace * 100)}% up the face (${hs.length} of them, the lowest ${Math.round(low * 100)}%)`);
}

// No pocket 180 where the wave is barreling (Tunas barrels all the way through): the same climb and fresh swipe throws none. (Last:
// it changes the wave.)
{
  useWave('tunas');
  const r = createRider(); Object.assign(r, { xs: 1, t: TUNE.tBottom - 1.5, phi: 1.25, speed: 13, lastBottomTurn: 0 }); r.events = []; stepRider(r, {}, 0);
  let moves = [], barrel = tubeAt(r.xs) > 0;
  for (let i = 0; i < 1.2 * 120; i++) { r.lastBottomTurn = r.time; stepRider(r, i > 20 ? { turn: 1 } : {}, 1 / 120); for (const e of r.events) if (e.type === 'move') moves.push(e.move); if (r.mode !== 'surf') break; }
  console.log(`${barrel && !moves.includes('lip180') ? 'ok  ' : 'FAIL'} Tunas, barreling: no pocket 180 (${moves.join('>') || 'no move'}, ${r.mode})`);
}
console.log(`worst peak acceleration: +${worst.toFixed(0)} mph/s; moves leaving you in the foam: ${foamBad}`);
