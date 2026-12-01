// The layback snap (steep-slash-1..6): the slash started a little higher, in the pocket. Out of a real bottom turn, a Right
// turn started at the very bottom is a slash, mid-face in the pocket a layback, at the lip a snap; out on the shoulder
// mid-face it's just a turn, and without a bottom turn there's no layback. Reports what each gives, the speed it costs,
// how far the board slides and how much it turns.
import { createRider, resetRider, stepRider, useWave, TUNE, setBacksideSource, setLayback } from '../src/rider.js';
setLayback(true); // (behind ?layback in the game)

const dt = 1 / 120, mph = (v) => (v * 2.237).toFixed(0), deg = (a) => (a * 57.3).toFixed(0);
let fails = 0;
const expect = (ok, what) => { if (!ok) { fails++; console.log(`FAIL ${what}`); } };
const MOVES = ['slash', 'layback', 'snap', 'verticalSnap', 'check', 'topTurn'];
// Drop, bottom turn (Left) to ~40 deg up the face, then Right once you're at least `switchH` up it.
function run(label, switchH, setup = () => {}, hold = 0.5) {
  const r = createRider(); resetRider(r); setup(r);
  let stage = 'drop', maxH = 0, tR = 0, v0 = 0, vMin = 99, h0 = 0, pk0 = 0, phi0 = 0, move = null, maxSlide = 0, phiEnd = null;
  for (let i = 0; i < 120 * 6 && r.mode === 'surf'; i++) {
    let inp = { aim: [Math.cos(-0.9), Math.sin(-0.9)] };
    if (stage === 'drop' && r.height < 0.12 && Math.sin(r.phi) < 0) stage = 'bt';
    // (the bottom turn brings the nose ~40 deg up the face, then you ride up at that angle to where you turn)
    if (stage === 'bt') { inp = r.phi < 0.7 ? { turn: 1 } : { aim: [Math.cos(0.7), Math.sin(0.7)] }; if (Math.sin(r.phi) > 0.35 && r.height >= switchH) { stage = 'right'; v0 = r.speed; h0 = r.height; pk0 = r.pocket; phi0 = r.phi; } }
    if (stage === 'right') {
      tR += dt; inp = tR < hold ? { turn: -1 } : {};
      maxSlide = Math.max(maxSlide, r.slide); if (tR < 0.8) maxH = Math.max(maxH, r.height);
      if (tR < 0.8) vMin = Math.min(vMin, r.speed);
      if (tR >= 0.8 && phiEnd === null) phiEnd = r.phi;
      if (tR > 1.0) break;
    }
    stepRider(r, inp, dt);
    if (stage === 'right' && !move) { const e = r.events.find((e) => MOVES.includes(e.move)); if (e) move = e.move; }
  }
  console.log(`${label.padEnd(30)} ${stage === 'right' ? '' : '(never got there) '}${(move || 'turn').padEnd(12)} h ${h0.toFixed(2)}->${maxH.toFixed(2)} pocket ${pk0.toFixed(2)}  ${mph(v0)}->${mph(vMin)} mph  slide ${deg(maxSlide).padStart(2)}deg  turned ${phiEnd === null ? '?' : deg(phi0 - phiEnd)}deg (ends ${phiEnd === null ? '?' : deg(phiEnd)}deg: 0 along to the shoulder, -90 down, -180 back to the curl)  ${r.mode === 'wipe' ? 'WIPE ' + r.wipeReason : ''}`);
  return { move, maxH, h0, phiEnd };
}
for (const wave of ['raglanClassic', 'reef']) { // (raglanClassic: the hand-built Raglan, where these were tuned; the listed Raglan's full ride starts on Fun's slower takeoff, 2026-12-01) // (as test/slash.mjs: Trestles' pocket has no power where this starts)
  useWave(wave);
  console.log(`${wave}:`);
  expect(run('Right at the bottom', 0.1).move === 'slash', `${wave}: at the bottom it's a slash`);
  const mid = [0.3, 0.4, 0.5].map((h) => run(`Right at ${h} up, in the pocket`, h));
  expect(mid.some((m) => m.move === 'layback'), `${wave}: mid-face in the pocket it's a layback`);
  expect(!mid.some((m) => m.move === 'slash'), `${wave}: mid-face is never a slash`);
  // ... and it happens there, below the lip (steep-slash-1..6), not carried on up into a snap
  // ... it carries the board round past straight down to point back toward the curl (the user's reference series)
  for (const m of mid) if (m.move === 'layback' && m.h0 >= 0.35) expect(m.phiEnd < -2.1, `${wave}: a layback from ${m.h0.toFixed(2)} ends heading back toward the curl (${(m.phiEnd * 57.3).toFixed(0)} deg)`);
  if (wave === 'raglanClassic') for (const m of mid) if (m.move === 'layback' && m.h0 < 0.45) expect(m.maxH < 0.85, `${wave}: a layback from ${m.h0.toFixed(2)} stays below the lip (got to ${m.maxH.toFixed(2)})`);
  // Out on the shoulder: start further along the wave, where the pocket has no power.
  const out = run('Right at 0.4 up, on the shoulder', 0.4, (r) => { r.xs += 25; });
  expect(out.move !== 'layback', `${wave}: out on the shoulder it isn't a layback`);
}
// ... and then you turn back for the shoulder: Left after it, you come round and ride on along the wave.
useWave('raglanClassic');
{
  const r = createRider(); resetRider(r);
  let st = 'drop', tR = 0, lb = false, back = null;
  for (let i = 0; i < 120 * 8 && r.mode === 'surf'; i++) {
    let inp = { aim: [Math.cos(-0.9), Math.sin(-0.9)] };
    if (st === 'drop' && r.height < 0.12 && Math.sin(r.phi) < 0) st = 'bt';
    if (st === 'bt') { inp = r.phi < 0.7 ? { turn: 1 } : { aim: [Math.cos(0.7), Math.sin(0.7)] }; if (r.height >= 0.4) st = 'r'; }
    if (st === 'r') { tR += dt; inp = tR < 0.3 ? { turn: -1 } : !r.slash ? { turn: 1 } : {}; if (!r.slash && tR > 0.5 && Math.cos(r.phi) > 0.5) { back = tR; break; } }
    stepRider(r, inp, dt);
    if (r.events.some((e) => e.move === 'layback')) lb = true;
  }
  console.log(`point layback then Left: ${lb ? 'layback' : 'no layback'}, back along the wave toward the shoulder ${back ? `at ${back.toFixed(2)} s` : 'never'} ${r.mode === 'wipe' ? 'WIPE ' + r.wipeReason : ''}`);
  expect(lb && back && r.mode === 'surf', 'after the layback you can turn back for the shoulder');
}
// Frontside only: the same ride backside is never a layback.
setBacksideSource(() => true);
useWave('raglanClassic');
{ const m = run('point backside, Right at 0.4 up', 0.4); expect(m.move !== 'layback', 'no layback backside'); }
setBacksideSource(null);
// Behind ?layback: without it the same turn is the ordinary one it was before.
setLayback(false);
useWave('raglanClassic');
{ const m = run('point without ?layback, Right at 0.4 up', 0.4); expect(m.move !== 'layback', 'no layback without the flag'); }
setLayback(true);
// No bottom turn: little S-turns mid-face in the pocket never layback.
useWave('raglanClassic');
{
  const r = createRider(); resetRider(r); r.xs = 2; r.t = 10; r.phi = 0.2; r.speed = 12;
  let n = 0;
  for (let i = 0; i < 120 * 4 && r.mode === 'surf'; i++) {
    stepRider(r, Math.floor(i * dt / 0.25) % 2 === 0 ? { turn: -1 } : { turn: 1 }, dt);
    if (r.events.some((e) => e.move === 'layback')) n++;
  }
  console.log(`point pocket S-turns mid-face: ${n} laybacks`);
  expect(n === 0, 'S-turns without a bottom turn should not layback');
}
// Not on a longboard.
useWave('queens');
expect(run('queens Right at 0.4 up', 0.4).move !== 'layback', 'no layback on the longboard');
console.log(TUNE.laybackLow !== undefined && !fails ? 'all ok' : `${fails} failed`);
process.exitCode = fails ? 1 : 0;
