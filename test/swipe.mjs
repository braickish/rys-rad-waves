// Touch swipes (src/swipe.js): each touch steers or moves you on the board, never both, until the finger lifts.
// node test/swipe.mjs
import { newSwipe, moveSwipe } from '../src/swipe.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
// Play a finger along points [x, y] (px) from the first; the most tilt and turn it ever gave.
function finger(path, air = false) {
  const sw = newSwipe(...path[0]);
  let tilt = 0, turn = 0;
  for (const [x, y] of path.slice(1)) {
    const g = moveSwipe(sw, x, y, air);
    if (Math.abs(g.tilt) > Math.abs(tilt)) tilt = g.tilt;
    if (Math.abs(g.turn) > Math.abs(turn)) turn = g.turn;
  }
  return { tilt, turn, kind: sw.kind };
}
const line = (a, b, n = 20) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);

// A cutback: sweep left, then curve back right with the finger dipping and rising as it reverses (the user's case).
const cutback = [...line([200, 300], [120, 300]), ...line([120, 300], [118, 340], 6), ...line([118, 340], [122, 260], 8), ...line([122, 260], [260, 290])];
const c = finger(cutback);
check(c.kind === 'turn' && c.tilt === 0 && c.turn !== 0, `a cutback's left-right sweep, curving up and down as it reverses: steers, never moves you on the board (tilt ${c.tilt})`);
// The same curve, swiped on its own from a standstill: a straight-up swipe moves you up the board.
const up = finger(line([200, 300], [200, 230]));
check(up.kind === 'move' && up.tilt > 0 && up.turn === 0, `a swipe straight up: up the board (tilt ${up.tilt.toFixed(2)}), no steering`);
const back = finger(line([200, 300], [205, 370]));
check(back.kind === 'move' && back.tilt < 0, `a swipe down: back on the board, a stall (tilt ${back.tilt.toFixed(2)})`);
// An up swipe that drifts sideways is still an up swipe: it doesn't start steering.
const drift = finger([...line([200, 300], [200, 250]), ...line([200, 250], [140, 240])]);
check(drift.kind === 'move' && drift.turn === 0, `an up swipe drifting sideways after: still only moves you on the board (turn ${drift.turn})`);
// A wobble inside the dead zone before the first clear move decides nothing.
const wob = finger([[200, 300], [203, 304], [198, 297], [200, 300], [160, 302]]);
check(wob.kind === 'turn', 'a small wobble first, then a sideways swipe: a steering touch');
// In the air: both at once, as before (a diagonal spins and flips together).
const a = finger(line([200, 300], [140, 240]), true);
check(a.turn !== 0, 'in the air a diagonal still spins');
const sw = newSwipe(200, 300); moveSwipe(sw, 140, 300); const g = moveSwipe(sw, 140, 240, true);
check(g.vert !== 0 && g.turn !== 0, '... and a steering touch flips too once in the air');

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
