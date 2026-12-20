// Touch: swipe anywhere, read the way the keys are: a sideways swipe is Left/Right, a near-vertical one is Up/Down, harder the
// further you swipe.
//
// Each touch is one kind of swipe, decided by its first clear move and kept until the finger lifts (the user, 2026-12-19:
// moving up or back on the board, or stalling, is its own swipe, the finger lifted before it; sweeping left and right through
// a cutback, a finger curving up or down as it reversed counted as an up/down swipe and moved the surfer up the board):
// 'turn' steers and never moves you on the board; 'move' moves you on the board (leans, stalls, walks) and can go on to steer
// (the user, 2026-12-19: "if a finger swipe starts up / down it still accepts left / right (so you could swipe down to stall and
// then start turning without lifting your finger) but not if it starts left / right"): there each move is read as it comes, a
// near-vertical one up/down, anything flatter steering.
// In the air both at once (the user, 2026-11-30: a diagonal spins and flips together, as Left and Down held on the keys do).

export const SWIPE_PX = 45; // full turn at this far from where the swipe started
// An up/down swipe has to be near vertical (within ~30 deg of straight up or down: |dy| > VERTICAL x |dx|); anything flatter
// steers (the user, 2026-11-27: steering can wander, up/down should be deliberate; at 45 deg a turn drifting down walked back)
export const VERTICAL = 1.7;
const dz = (x) => (Math.abs(x) < 0.2 ? 0 : Math.sign(x) * Math.min(1, Math.abs(x)));

// A finger down at (x, y), screen pixels. kind: null until its first clear move.
export const newSwipe = (x, y) => ({ start: [x, y], kind: null });

// The finger now at (x, y) -> { turn, tilt, vert } (Left / Up positive, as the keys) and { dx, dy } (from the anchor, in full
// turns, +y down).
export function moveSwipe(sw, x, y, air = false) {
  let dx = (x - sw.start[0]) / SWIPE_PX, dy = (y - sw.start[1]) / SWIPE_PX;
  // The anchor follows the finger once past a full turn, so swiping back the other way responds right away.
  const l = Math.hypot(dx, dy);
  if (l > 1) { sw.start = [x - (dx / l) * SWIPE_PX, y - (dy / l) * SWIPE_PX]; dx /= l; dy /= l; }
  const steep = Math.abs(dy) > VERTICAL * Math.abs(dx);
  if (!sw.kind && (dz(dx) || dz(dy))) sw.kind = steep ? 'move' : 'turn';
  if (air) return { turn: dz(-dx), tilt: 0, vert: dz(-dy), dx, dy };
  const vert = steep ? dz(-dy) : 0;
  if (sw.kind === 'turn') return { turn: dz(-dx), tilt: 0, vert, dx, dy };
  if (sw.kind === 'move') return steep ? { turn: 0, tilt: dz(-dy), vert, dx, dy } : { turn: dz(-dx), tilt: 0, vert, dx, dy };
  return { turn: 0, tilt: 0, vert, dx, dy };
}
