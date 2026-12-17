// Boards you can ride any wave on (the user, 2026-12-02: "add longboard to any wave and dial in the right generic settings based on
// speed and steepness of a wave"; then "fish, performance, step up, and longboard"). A wave has its own board (WAVE.board: the
// fish (none set: Raglan, your breaks), Trestles' 5'11" performance thruster (perf511), Haleiwa's and Tunas' 6'0" (perf60), Pipe's 6'6" pin-tail step-up
// (shortboard), Queens' longboard, a builder break's gun); in free surf you can pick any of the four (main.js, the board pills;
// never in a heat: contests ride each wave's own board). withBoard() lays the chosen board over the wave without touching it: a
// copy whose prototype is the wave, with the board on top.
//
// The three shortboards differ from each other by a few factors (SHORT), applied as the chosen board's over the wave's own board's
// (rider.js useWave, TUNE x boardScale), so a wave ridden on its own board is exactly as tuned and another board changes it by
// that board's character: the performance board turns tighter and quicker and glides a little less; the step-up draws wider,
// slower arcs and holds more speed (the gun's direction, built.js GUN, about halfway); the fish is the baseline.
//
// The longboard is Queens' 9'0" noserider, as the user tuned it there (waves/queens.js `tune`: walking the board, the nose and hang
// ten, the tail's pivots, dropknee turns, soft whitewater, no airs, floaters or snaps), made generic:
// - its speeds (the pocket, the glide's caps, the whitewater's push, where the tail's pivot is full) as multiples of the wave's own
//   curl, the ratios they have on Queens (LB_REF_C, the built Queens' curl), so a longboard at Pipe isn't capped below Pipe's curl;
// - its turns by the arc, not a spin rate: the radius is the board's (LONGBOARD_TURN), a little wider on a gentler face (rider.js
//   `steepTurn`), and the rate is your speed over it; the rate cap only a safety. On the built Queens its turns hit the old 2.4
//   rad/s cap: 151 deg/s from the middle, a ~1.9 m arc at 11 mph, too quick on the new, smaller wave (the user, 2026-12-02);
// - what belongs to Queens' own wave (where its face's top and bottom are, its curl zone, its shoulder, the water's flow up its
//   face) stays with Queens (SHAPE_KEYS).
import hand from './waves/queens.js';

export const LB_REF_C = 4.97; // (m/s: the built Queens' curl, waves/queens-reef.js; its speeds are the ratios to it)
const SHAPE_KEYS = ['curlZone', 'tTop', 'tBottom', 'tFlats', 'shoulderReach', 'faceFlowK'];
const SPEED_KEYS = ['vPocket', 'vLow', 'softMax', 'maxSpeed', 'minSpeed', 'foamPush', 'pivotSpeedRef'];
// (the arc: 2.6 m up near the top, 4.6 m low on the face, against the shortboard's 1.3 / 4.8 and the old longboard's 1.0 / 3.0 under
// a 2.4 rad/s cap; the cap now 2.2 rad/s. The tail's pivot 20% slower with it, 3.2 -> 2.6 rad/s. On Queens against before, held
// 0.8 s from the middle: up the face 115 -> ~100 deg, down it 115 -> ~82; from the tail ~25% less)
// (off the tail low on the face turning back toward it, the bottom turn: not slowed as the tail's turns toward the wall are, and
// its rail share's drive x `tailUpDrive`; rider.js, the user, 2026-12-10)
// (out on the flats a turn from the middle no slower than `flatsTurn` rad/s, against `minTurn` elsewhere: there it had slowed to
// 0.8 rad/s, ~2.5 s back to the face; now ~1.9 s. rider.js, the user, 2026-12-16)
export const LONGBOARD_TURN = { rTop: 2.6, rBottom: 4.6, turn: 2.2, steepTurn: true, pivotRate: 2.6, tailUpDrive: 1.5, flatsTurn: 1.1 };
// The longboard's speed rules, by the curl's speed so they carry to any wave (the user, 2026-12-13: at Queens she outran the face
// trimming down it, 1.7x the curl, and the nose couldn't stall her back before she pearled):
// - `dropTerminalCurl`: gravity down the face stops adding speed at this x the curl's speed where you are (smoothed): drag
//   growing with speed (rider.js dropDrag). The built waves' fixed 22 m/s never bit on a small wave.
// - `noseStall`: on the nose out of the pocket (pocket power below `noseStallPocket`, all of it by none) the board bogs, slowing
//   you toward this x the curl's speed at `noseStallRate` /s, wherever you are, so the pocket catches back up (closing at 0.3x
//   the curl's speed: the same seconds on any wave, the pocket being 0.75 s of curl travel long).
// - Momentum both ways (the user, 2026-12-13: it glides, but it doesn't speed up fast): the pocket tops her up at `feed` 1/s, half
//   a shortboard's, and from the middle no quicker (`middleFeed` 1; it was 2x, 4/s in all, back near the pocket's pace in ~0.5 s
//   after a stall or a cutback): the middle is still the fastest spot, it just gets there gradually. Extra speed still fades slowly
//   (the wave's `bleed`), the glide.
// - Its top speed (the same day): holding a line along the face the water's lift paid like a gentle drop, ~3 m/s^2 up to 1.5x the
//   curl. Gravity's push fades out by 1.3x the curl's speed (it was 2x), drag growing with speed: a trim levels off ~1.2x.
export const LONGBOARD_SPEED = { dropTerminalCurl: 1.3, noseStall: 0.7, noseStallPocket: 0.7, noseStallRate: 2, feed: 1.0, middleFeed: 1 };
export const LONGBOARD_PROPS = { board: 'longboard', noseride: true, walkKeys: true, dropknee: true, shuffle: false, moveNames: hand.moveNames };
// (a shortboard on a longboard's wave: Raglan's feet, shuffling back / middle / forward)
export const SHORTBOARD_PROPS = { noseride: false, walkKeys: true, dropknee: false, shuffle: true, moveNames: undefined };

// The longboard's settings for a wave whose curl runs at c m/s.
export function longboardTune(c) {
  const k = (c > 0 ? c : LB_REF_C) / LB_REF_C, t = {};
  for (const [key, v] of Object.entries(hand.tune)) if (!SHAPE_KEYS.includes(key)) t[key] = v;
  for (const key of SPEED_KEYS) t[key] *= k;
  t.accelTaper = hand.tune.accelTaper.map((v) => v * k);
  return Object.assign(t, LONGBOARD_TURN, LONGBOARD_SPEED);
}
// Queens' own wave settings (kept with Queens when it's ridden on its longboard)
export const queensShape = () => Object.fromEntries(SHAPE_KEYS.map((key) => [key, hand.tune[key]]));

// The free-surf choices, and the shape each is drawn with (mesh.js BOARDS)
export const BOARD_CHOICES = [['fish', 'Fish'], ['performance', 'Performance'], ['stepup', 'Step-up'], ['longboard', 'Longboard']];
const MESH = { fish: undefined, performance: 'perf511', stepup: 'shortboard', longboard: 'longboard' };
// (the shortboards against the fish: turn radii, the top turn rate, how fast extra speed fades (bleed: lower glides more), the
// speeds where drag bites and the hard cap)
const SHORT = {
  fish: { r: 1, turn: 1, bleed: 1, cap: 1 },
  performance: { r: 0.85, turn: 1.12, bleed: 1.1, cap: 1 },
  stepup: { r: 1.3, turn: 0.85, bleed: 0.75, cap: 1.12 },
};
// The kind of board a wave rides as its own (a builder break's gun counts as the step-up's place)
export function boardOf(wave) {
  const b = wave?.board;
  return b === 'longboard' ? 'longboard' : b === 'perf511' || b === 'perf60' ? 'performance' : b === 'shortboard' || b === 'gun' ? 'stepup' : 'fish';
}
const scaleBy = (to, from) => {
  const a = SHORT[to], b = SHORT[from];
  return { rTop: a.r / b.r, rBottom: a.r / b.r, turn: a.turn / b.turn, minTurn: a.turn / b.turn, bleed: a.bleed / b.bleed, softMax: a.cap / b.cap, maxSpeed: a.cap / b.cap };
};
// The wave ridden on `board` (one of BOARD_CHOICES; anything else, or the wave's own, is the wave itself).
export function withBoard(wave, board) {
  if (!wave || !MESH.hasOwnProperty(board) || board === boardOf(wave)) return wave;
  const own = boardOf(wave), d = Object.create(wave);
  if (board === 'longboard') Object.assign(d, LONGBOARD_PROPS, { tune: { ...wave.tune, ...longboardTune(wave.peelSpeed) } });
  else if (own === 'longboard') Object.assign(d, SHORTBOARD_PROPS, { board: MESH[board], tune: wave.shortTune || wave.tune, boardScale: scaleBy(board, 'fish') });
  else {
    // (a wave whose own board's character is itself factors on its tuning (boardScale): the chosen board's over those)
    const sc = scaleBy(board, own), base = wave.boardScale || {};
    for (const k of Object.keys(sc)) sc[k] *= base[k] ?? 1;
    Object.assign(d, { board: MESH[board], boardScale: sc });
  }
  d.boardChosen = board;
  return d;
}
// A wave ridden on a performance board as its own (Haleiwa, Tunas: the 6'0", mesh.js perf60; the user, 2026-12-11), ridden as
// tuned, as Pipe rides its step-up: its own board is the wave itself, the other boards relative to it (withBoard). (It had the
// performance board's factors over its tuning, turn radii x0.85, top turn rate x1.12, glide bleed x1.1: the user, 2026-12-15,
// "the board does feel so twitchy and fast on Haleiwa (way more so than Pipe)", ~130 deg/s held against Pipe's ~106; taken off.)
export function performanceBoard(wave, mesh = 'perf60') {
  return Object.assign(wave, { board: mesh });
}
