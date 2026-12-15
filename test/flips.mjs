// Flips in the air (rider.js stepAir airFlip; the user, 2026-11-30: "let people do a backflip air by letting down and up work on
// an air"). Up/Down in the air turn you over end over end (Down a backflip, Up a front flip, as the keys are on the screen whichever
// way the wave breaks); Left/Right still spin. Landed within ~40 deg of whole flips, else a bad landing; scored above any spin.
//   node test/flips.mjs
import { createRider, stepRider, useWave } from '../src/rider.js';
import { waveDir, PEEL_SPEED } from '../src/wave.js';
import { createRideLog, logStep, scoreRide } from '../src/judging.js';
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;

// Off the lip straight up (test/airs.mjs's launch), then: hold `key` (Up/Down/Left/Right as pressed on screen) from `from` s into
// the air for `hold` s.
function air(key, hold, from = 0.05, wave = 'point') {
  useWave(wave);
  const r = createRider(); Object.assign(r, { xs: 1, t: 7.5, phi: 77 / 57.3, speed: 13 }); r.events = []; stepRider(r, {}, 0);
  const log = createRideLog(); let airAt = null, land = null, maxFlip = 0;
  for (let i = 0; i < 5 / dt; i++) {
    let inp = {};
    if (r.mode === 'air') {
      airAt ??= i * dt; const a = i * dt - airAt;
      if (a >= from && a < from + hold) {
        const d = waveDir(); // (main.js hands Up/Down and Left/Right over turned by the wave's direction)
        inp = key === 'up' ? { tilt: d } : key === 'down' ? { tilt: -d } : key === 'left' ? { turn: d } : key === 'right' ? { turn: -d } : {};
      }
      maxFlip = Math.max(maxFlip, Math.abs(r.airFlip || 0));
    }
    stepRider(r, inp, dt); logStep(log, r, dt, PEEL_SPEED);
    for (const e of r.events) if (e.type === 'land') land = e;
    if (r.mode === 'wipe' || (land && i * dt > (airAt ?? 0) + 3)) break;
  }
  return { land, wipe: r.mode === 'wipe' ? r.wipeReason : null, air: airAt != null, maxFlip, log };
}

const plain = air(null, 0);
check(plain.air && plain.land && !plain.wipe && plain.land.flips === 0, `a plain air lands, no flip (${plain.wipe || 'landed'})`);
// (how long a whole flip takes to hold: find the hold that lands one)
let back = null, hold = 0;
for (let h = 0.9; h <= 1.6 && !back; h += 0.02) { const a = air('down', h); if (a.land && !a.wipe && a.land.flips === 1) { back = a; hold = h; } }
check(!!back, `Down held ${hold.toFixed(2)} s: a backflip, landed (${back ? `${back.land.airTime.toFixed(2)} s in the air` : 'none landed'})`);
if (back) {
  const window = []; for (let h = hold; h <= hold + 0.6; h += 0.02) { const a = air('down', h); if (a.land && !a.wipe && a.land.flips === 1) window.push(h); }
  const w = window.length ? window[window.length - 1] - window[0] + 0.02 : 0;
  // (a flip that only just fits the air (0.7x its rate upright, 2026-12-15) can't over-rotate in it: held to the landing it lands, the
  // window running out to the touchdown; then it's the start that's the knack, letting go too early, below: half a flip)
  const toLand = back.land.airTime - 0.05, reaches = window.length && window[window.length - 1] + 0.02 >= toLand;
  check(w >= 0.1 && (w <= 0.4 || reaches), `a window to let go in of ${w.toFixed(2)} s${reaches ? ', out to the landing: this air is too short to over-rotate' : ' (a knack, not a gimme)'}`);
}
const front = air('up', hold);
check(front.land && !front.wipe && front.land.flips === -1, `Up held the same: a front flip, landed (${front.wipe || `flips ${front.land?.flips}`})`);
const half = air('down', hold / 2);
check(!!half.wipe && /flip/.test(half.wipe), `half a flip: a bad landing (${half.wipe})`);
const spin = air('left', 0.45);
check(spin.land && spin.land.spins >= 180 && spin.land.flips === 0, `Left/Right still spin, no flip (${spin.wipe || `${spin.land?.spins} deg`})`);
const upOnly = air('up', 0.05);
check(upOnly.land && upOnly.land.spins === 0 && !upOnly.wipe, `a tap of Up doesn't spin you (${upOnly.wipe || `spins ${upOnly.land?.spins}`})`);

// Scored above any spin (judging.js: the air's moves, on their own).
if (back) {
  const flipMove = back.log.moves.find((m) => m.kind === 'air'), sc = (m) => scoreRide({ ...back.log, moves: [m] }).raw;
  const s720 = sc({ ...flipMove, flips: 0, spins: 720 }), sFlip = sc(flipMove);
  check(flipMove.flips === 1 && sFlip > s720, `the judges: a backflip worth ${sFlip.toFixed(1)} raw, over an air 720's ${s720.toFixed(1)}`);
}

console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
