// Procedural peeling wave.
//
// Coordinates (the "peel frame", which moves with the breaking point):
//   x: along the beach. The wave peels toward +x, so the surfer rides toward +x.
//   y: up.
//   z: toward shore. The wave travels toward +z; the face looks toward +z.
//
// In this frame the wave shape never changes: it only depends on xs, the
// distance from the peel point (xs > 0 is the unbroken shoulder ahead, xs < 0
// is the barrel and then whitewater behind). Each xs has a 2D cross-section,
// a curve through 16 control points ordered from far out to sea, over the
// crest, around the lip, down the face, and out toward shore. When the wave
// barrels, the same curve wraps around: crest -> lip top -> lip tip -> lip
// underside (the tube's roof) -> face -> trough. That one curve can represent
// an overhang, which a heightfield can't.

export const NP = 16;

// Control point indices.
export const I = {
  BACK_FAR: 0, BACK_MID: 1, BACK_NEAR: 2, CREST_BACK: 3, CREST: 4,
  LIP_OUT1: 5, LIP_OUT2: 6, LIP_OUT3: 7, TIP: 8, LIP_IN1: 9, LIP_IN2: 10,
  ROOF: 11, FACE_UP: 12, FACE_LOW: 13, TROUGH: 14, FRONT_FAR: 15,
};

export const FAR = 1500; // flat ocean extent, added by the mesh builder

// The active wave: its shape, foam, pocket and settings live in a wave
// definition (src/waves/). The keyframes are [z, y] pairs, before scale;
// `s` is the wave's phase: negative = unbroken (more negative = smaller),
// 0 = starting to break, higher = further gone into whitewater.
import { waveById } from './waves/index.js';
import { env as builtEnv } from './waves/built.js';

export let WAVE = waveById('point');
export let WAVE_TYPE = WAVE.kind; // 'crumble' | 'barrel'
export let SCALE = WAVE.scale;
export let PEEL_SPEED = WAVE.peelSpeed;
export let WAVE_SPEED = WAVE.waveSpeed;
let KF = WAVE.keyframes;

// Switch the active wave (by id or definition). The rider's settings follow
// via useWave() in rider.js; the renderer rebuilds its meshes.
export function setWave(w) {
  WAVE = typeof w === 'string' ? waveById(w) : w;
  WAVE_TYPE = WAVE.kind; KF = WAVE.keyframes;
  SHAPES = WAVE.shapes || [WAVE.keyframes];
  if (WAVE.tubeScale && WAVE.shapes) SHAPES = withHalfTubes(WAVE.shapes); // (a built wave: half-barrels between its last two sets)
  SHAPE.a = SHAPE.b = 0; SHAPE.w = 0; SHAPE.ver++;
  setWaveSize(1);
  SECTIONS.length = 0;
  startRide();
}

// Shape sets (a wave with a `bar`, Trestles: one keyframe set per section of the ride, all with the same phase
// stops). The wave's cross-section is set `a` blended toward set `b` by `w`, point by point; `ver` changes
// whenever the blend does (for anything that caches the shape). Waves without `shapes` have one set.
export let SHAPES = [KF];
// Half-barrels (a built wave between its section shape and its tube; the user, 2026-11-23: blended point by point the two made a
// slab, the tube's outer curtain with the section's open face behind it, and too small a cavity to fit in). In between,
// HALF_STEPS - 1 sets, each a smaller round tube: while the lip is thrown (phase -0.25 to 1.65) the tube's own lip, shrunk
// toward the crest by how much tube it is (w); the rest blended as before (the shapes line up there). The wave's shape
// scale (shapeU, 0 .. last) is unchanged; shapeSet maps it to a set: the last step is split HALF_STEPS ways.
// SET_TUBE: how much tube each set is (foam and glow follow it, built.js).
export const HALF_STEPS = 4;
export let SET_TUBE = [0];
const halfCache = new WeakMap();
function withHalfTubes(base) {
  if (halfCache.has(base)) { SET_TUBE = halfCache.get(base).tube; return halfCache.get(base).sets; }
  // (between the section shape, set 2, and the barrel, set 3; anything after the barrel follows, blended with the
  // barrel point by point: both are tubes)
  const n = base.length, A = base[2], T = base[3], a = new Float64Array(NP * 2), t = new Float64Array(NP * 2);
  const stops = [...new Set([...A.map((k) => k.s), ...T.map((k) => k.s)])].sort((x, y) => x - y);
  const sst = (e0, e1, x) => { const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return u * u * (3 - 2 * u); };
  const halves = [];
  for (let k = 1; k < HALF_STEPS; k++) {
    const w = k / HALF_STEPS;
    halves.push(stops.map((s) => {
      kfPoints(A, s, a, 1, true); kfPoints(T, s, t, 1, true); // (raw: the rules (run-out, floor) go on when they're drawn, once)
      const throwK = sst(-0.25, 0.25, s) * (1 - sst(1.475, 1.65, s));
      const p = [];
      for (let i = 0; i < NP; i++) p.push([a[i * 2] + (t[i * 2] - a[i * 2]) * w, a[i * 2 + 1] + (t[i * 2 + 1] - a[i * 2 + 1]) * w]);
      const C = p[4];
      for (let i = 5; i <= 11; i++) for (let c = 0; c < 2; c++) {
        const small = C[c] + (t[i * 2 + c] - t[4 * 2 + c]) * w;
        p[i][c] += (small - p[i][c]) * throwK;
      }
      return { s, p };
    }));
    halves[halves.length - 1].boreFrom = T.boreFrom ?? A.boreFrom;
  }
  const sets = [...base.slice(0, 3), ...halves, T, ...base.slice(4)], tube = sets.map((_, i) => (i <= 2 ? 0 : Math.min(1, (i - 2) / HALF_STEPS)));
  halfCache.set(base, { sets, tube }); SET_TUBE = tube;
  return sets;
}
// The set (fractional) for a place u on the wave's shape scale.
export function shapeSet(u) {
  if (!(WAVE.tubeScale && WAVE.shapes) || SHAPES.length === WAVE.shapes.length) return u;
  if (u <= 2) return u;
  if (u <= 3) return 2 + (u - 2) * HALF_STEPS; // (the half-barrels)
  return 2 + HALF_STEPS + (u - 3); // (past the barrel: a shape after it, if a wave has one)
}
export const SHAPE = { a: 0, b: 0, w: 0, ver: 0 };
// Run fn with the wave's shape forced to set i (to build per-set tables: the GPU water table, the rider's lines).
export function withShape(i, fn) {
  const { a, b, w } = SHAPE;
  SHAPE.a = SHAPE.b = i; SHAPE.w = 0;
  try { return fn(); } finally { SHAPE.a = a; SHAPE.b = b; SHAPE.w = w; }
}
function setShape(a, b, w) {
  if (a === SHAPE.a && b === SHAPE.b && Math.abs(w - SHAPE.w) < 1e-4) return;
  SHAPE.a = a; SHAPE.b = b; SHAPE.w = w; SHAPE.ver++;
}

// The ride along the bar (waves with a `bar`, Trestles). The bar is a break map from FUNWAVE (src/waves/trestles-breaks.js):
// for every spot along the wave (m from the peak, + along the right we ride), when it breaks (s after the peak). A
// spot's phase is simply the time since it broke there (`phaseTime` s per unit; before it breaks, minus the time until
// it does), so the whole wave is the simulated one: the peak, the left peeling away, the right peeling through its
// sections, the inside peak breaking ahead and peeling back to meet you. The curl (the frame the game rides in) is the
// edge of broken water running down the right from the peak (RIDE.front); it stops (RIDE.closed) where it runs into
// water that broke before it got there, which is the inside closing out on you. Each ride takes the next wave of the
// map list (each set wave is a different simulated wave). The maps are the sim's own times (FUNWAVE's breaking flag,
// cross-checked with SWASH), with no slowdown or speed cap (the user, 2026-11-20): trestles_breaks.py.
export const RIDE = { time: 0, c: 0, front: 0, closed: null, closing: false, closeAt: Infinity, sectionT: -Infinity, map: null, k: -1 };
// Is a section going (the curl running through a stretch that breaks at once, faster than `bar.sectionSpeed`), or did one
// go within `bar.sectionGrace` s? The whitewater there is forgiving (rider.js; the user, 2026-11-20: easier to ride
// through, snap over). 0 = no.
// With `xs` (m ahead of the curl): also when the water there is breaking ahead of the curl, on its own (a section
// going before the curl gets there).
// (the settings: Trestles' `bar`, or a wave's own `section` (built waves, 2026-11-23: a section breaking ahead that the curl
// runs through left you in the whitewater behind it); { sectionSpeed, sectionGrace, sectionFoam })
export const sectionRules = () => WAVE.bar || WAVE.section || null;
export function sectionGrace(xs) {
  const g = sectionRules()?.sectionGrace; if (!g) return false;
  if (RIDE.time - RIDE.sectionT < g) return true;
  return !!WAVE.bar && xs !== undefined && RIDE.c + xs > RIDE.front + 2 && RIDE.time > breaksAt(RIDE.c + xs) - 0.5;
}
// n: the wave's number in the sea (sea.js goToWave): a wave with a bar rides map n + 1 of its list (wave 0 the 2nd map, as it
// always was: switching to the wave took the 1st and the first ride the 2nd; the tests are tuned on that order), so wave n
// is the same wave however many came before it. Without n (switching waves) it moves on to the next map.
export function startRide(n) {
  layRidges(); // (a wave with ridges lays out this wave's sections)
  RIDE.time = 0; RIDE.swell = false; RIDE.c = 0; RIDE.front = 0; RIDE.closed = null; RIDE.closing = false; RIDE.sectionT = -Infinity; RIDE.done = null; RIDE.endBall = null; RIDE.seq = (RIDE.seq || 0) + 1; // (each ride's own: caches keyed on its clock, wwLift)
  // (a ride from the peak (peakBoth): the curl starts at the near end of the peak's first break, peakWidth(); a deep takeoff
  // (TAKEOFF_LEAD) starts that long before it breaks, the peak still standing up: you catch it before it goes vertical
  // and throws (the user, 2026-12-07: "catches the wave before it starts kicking over (maybe 2 seconds earlier?)"))
  if (WAVE.built && peakBoth()) { RIDGE.c = peakWidth() / 2; RIDE.front = peakWidth() / 2; RIDE.time = -(TAKEOFF_LEAD[WAVE.built.takeoff] || 0) - (TAKEOFF_PADDLE[WAVE.built.takeoff] || 0); if (RIDE.time < 0) PEEL_SPEED = 0; } // (the curl stands still until the peak breaks: from the start, not after the first step (the camera eased in a stale peel, the user, 2026-12-08: "goes backwards and then forwards"))
  SHAPE.ver++; // (and a new shape: caches keyed on SHAPE.ver (rider.js waveC, waterFlowK, tubeHeight) were kept from the last ride's final step if nothing
  // had stepped the shape since, a different wave; test/determinism.mjs caught it once the flats' pull read the wave's speed out there, 2026-12-05)
  if (!WAVE.bar) return;
  RIDE.time = -(WAVE.bar.lead || 0); // (you drop in as the peak stands up, `lead` s before it breaks)
  // (which simulated waves: `bar.use` (the user kept 545, 2026-11-19: 1139 closed out too quickly), or ?map=<wave>)
  const want = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('map')) : Number(globalThis.process && process.env.MAP);
  const all = WAVE.bar.maps, maps = all.filter((m) => (want ? m.wave === want : !WAVE.bar.use || WAVE.bar.use.includes(m.wave)));
  RIDE.k = (n === undefined ? RIDE.k + 1 : n + 1) % maps.length;
  const m = maps[RIDE.k];
  RIDE.map = { d0: m.d0, step: m.step, tb: m.tb, up: m.up, wave: m.wave, swell: m.swell, end: m.end };
  RIDE.closeAt = closeoutAt();
  applyBar();
}
// Where the ride ends: the first spot down the right where the curl runs into water that broke before it got there AND
// that broken stretch is the inside (longer than `bar.sectionMax` m, or no unbroken wave beyond it). A shorter stretch
// that breaks ahead and peels back is a section (both FUNWAVE and SWASH have them, 2026-11-20): the curl runs through it
// at once and the wave carries on beyond it.
function closeoutAt() {
  const m = RIDE.map, smax = WAVE.bar.sectionMax ?? 40, end = m.d0 + (m.tb.length - 1) * m.step;
  for (let d = 0; d < end; d += m.step) {
    const t0 = breaksAt(d);
    if (!(breaksAt(d + m.step) < t0 - 0.02)) continue;
    let e = d + m.step; while (e < end && breaksAt(e) < t0) e += m.step;
    if (e - d > smax || e >= end) return d;
  }
  return Infinity;
}
// When the spot `d` m from the peak breaks (s after the peak). Past either end of the map it keeps breaking later
// outward at `edgePeel` m/s.
export function breaksAt(d) {
  const m = RIDE.map; if (!m) return 0;
  const n = m.tb.length, u = (d - m.d0) / m.step;
  if (u <= 0) return m.tb[0] - u * m.step / WAVE.bar.edgePeel;
  if (u >= n - 1) return m.tb[n - 1] + (u - n + 1) * m.step / WAVE.bar.edgePeel;
  const i = Math.floor(u), f = u - i;
  return m.tb[i] + (m.tb[i + 1] - m.tb[i]) * f;
}
// The section's shape where the curl is: a position along the bar's shape list by `shapeRows` (1.5 = half way from the
// 2nd set to the 3rd); a set wave swaps in `setShapes` (the bigger set wave's own inside).
function applyBar() {
  const rows = WAVE.bar.shapeRows, c = RIDE.c;
  let k = 0; while (k < rows.length - 2 && c > rows[k + 1].x) k++;
  const A = rows[k], B = rows[k + 1], f0 = Math.min(1, Math.max(0, (c - A.x) / (B.x - A.x)));
  const shape = A.shape + (B.shape - A.shape) * f0;
  const sets = SIZE > (WAVE.bar.setSize || 9) && WAVE.bar.setShapes ? WAVE.bar.setShapes : WAVE.bar.shapes;
  const i = Math.min(sets.length - 2, Math.floor(shape)), f = shape - i;
  if (sets.length === 1) setShape(sets[0], sets[0], 0);
  else if (f <= 1e-4) setShape(sets[i], sets[i], 0);
  else setShape(sets[i], sets[i + 1], Math.min(1, f));
}
// Reef ridges (a wave with `ridges`, Raglan+; the user, 2026-11-22): random faster sections. Where the reef has a ridge
// (the seabed running more across the waves, steeper), the wave there stands up steeper and peels faster: "a ridge causes
// a local increase in seabed gradient and leads to a wave section with a steeper face and lower peel angles" (Mead &
// Black 2001, on Raglan's reefs, via Scarfe et al. 2002). One strength per spot along the beach drives both: the shape
// blends toward the wave's section shape (SHAPES[1]) by it, and the curl runs faster by it where the curl is. The ridges
// are fixed to the reef, so ahead of you the section stands up before the curl gets there. Each wave lays out its own
// (swell direction and size light up different parts of the reef): `ridges` { first, gap, width, strength } ranges.
// RIDGE.c: how far the curl has run along the beach this ride (m, from where you dropped in).
export const RIDGE = { c: 0, list: [], at: 0 };
let ridgeRnd = mulberry32(1);
export function seedRidges(seed) { ridgeRnd = mulberry32(seed); }
function mulberry32(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function layRidges() {
  RIDGE.c = 0; RIDGE.list.length = 0; RIDGE.at = 0; PASSED.length = 0; SCHED.tc.length = 0; SCHED.tb.length = 0;
  const R = WAVE.ridges; if (!R || R.profile) return; // (a built wave's profile needs no layout)
  const pick = ([a, b]) => a + (b - a) * ridgeRnd();
  for (let x = pick(R.first); x < 3000; x += pick(R.gap)) RIDGE.list.push({ x, w: pick(R.width), k: pick(R.strength) });
}
// The ridge strength under the spot xs m ahead of the curl (0 = the plain wave, 1 = a full section): each ridge a smooth
// bump `w` m either side of its middle.
// A built wave (src/waves/built.js, from the wave builder; `ridges.profile`): the curl's speed and section strength come
// from the stretch you marked, every 10 m along it, instead of laid-out ridges. Looped (`ridges.loop`), it repeats forever,
// the last `seam` m crossfading into the start so the end runs smoothly back into it (the user, 2026-11-22); a full ride
// runs once and past its end the wave backs off (the curl slows to a stop over 30 m) and the ride ends.
function pchipSlopes(P, key) {
  const c = P.slopes ??= {}; // (kept on the profile, as its spacing `ds`: this runs per vertex)
  if (c[key]) return c[key];
  const n = P.length, m = new Float64Array(n), d = new Float64Array(Math.max(0, n - 1)), v = (i) => P[i][key] ?? 0;
  for (let i = 0; i < n - 1; i++) d[i] = (v(i + 1) - v(i)) / Math.max(1e-6, P[i + 1].s - P[i].s);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) { m[i] = 0; continue; }
    const h0 = P[i].s - P[i - 1].s, h1 = P[i + 1].s - P[i].s, w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
    m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  }
  // (the ends flat: the wave holds its last reading past them)
  return (c[key] = m);
}
// (between points i - 1 and i: the monotone cubic, profileAt)
function profileHerm(P, key, M, i, u) {
  const h = Math.max(1e-6, P[i].s - P[i - 1].s), t = (u - P[i - 1].s) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * (P[i - 1][key] ?? 0) + (t3 - 2 * t2 + t) * h * M[i - 1] + (-2 * t3 + 3 * t2) * (P[i][key] ?? 0) + (t3 - t2) * h * M[i];
}
function profileLin(P, key, M, ds, u) {
  if (u <= 0) return P[0][key] ?? 0;
  if (ds > 0) { if (u >= P[P.length - 1].s) return P[P.length - 1][key] ?? 0; return profileHerm(P, key, M, Math.floor(u / ds) + 1, u); }
  for (let i = 1; i < P.length; i++) if (u <= P[i].s) return profileHerm(P, key, M, i, u);
  return P[P.length - 1][key] ?? 0; // (keys a point leaves out, `e`, are 0)
}
// (how hard the wave breaks at xs along it, the builder's Iribarren xi (v2 payloads; null without): rider.js stepPaddle)
export const xiAt = (xs) => (WAVE.built && WAVE.ridges?.profile?.[0]?.xi != null ? profileAt('xi', RIDGE.c + xs) : null);
function profileAt(key, X) {
  const R = WAVE.ridges, P = R.profile, L = R.length;
  // (evenly spaced, as the builder sends it: straight to the step; v2 has 2.5x v1's points and this runs per vertex)
  const ds = P.ds ??= P.length > 1 && P.every((p, i) => Math.abs(p.s - i * (P[1].s - P[0].s)) < 1e-6) ? P[1].s - P[0].s : 0;
  // (between the builder's points a monotone cubic (Fritsch-Carlson), not straight lines: a straight-line join turned a corner at
  // each point, and where the wave goes from barrel to section (its shape scale u falling 3 -> 2 over 12 m at Haleiwa) every
  // stage and shape built on u turned it too: a crease in the water from the wave out across the flats behind the curl, at the
  // two ends of the change (the user, 2026-12-01). Monotone: no overshoot, so a value never goes past its neighbours)
  const M = pchipSlopes(P, key);
  // (profileLin below: no closures made per call, this runs for every vertex and every physics query; the user, 2026-12-01: Pipe at
  // 25 fps. The same arithmetic in the same order, so rides replay)
  if (R.loop) {
    const u = ((X % L) + L) % L, B = R.seam ?? Math.max(20, Math.min(30, 0.15 * L));
    if (u <= L - B) return profileLin(P, key, M, ds, u);
    const w = smooth((u - (L - B)) / B);
    return profileLin(P, key, M, ds, u) * (1 - w) + (P[0][key] ?? 0) * w;
  }
  if (X <= L) return profileLin(P, key, M, ds, Math.max(0, X));
  // (past the end: backing off, the curl slowing to a stop over 30 m; everything else as it was at the end, and a section's
  // lead fading with the curl's speed. Dropping the rest to 0 there jolted the end of Haleiwa (the user, 2026-11-30: "glitching
  // at the end"): its inside breaks ~1.4 s ahead, so the curl, which had run on through it, stopped dead at the end for ~1 s
  // until the schedule caught up and then lurched on (0.36 m a frame, 1 m/m along the wave); and xi dropping to 0 took the
  // face's lean off in one step.)
  const fade = Math.max(0, 1 - (X - L) / 30);
  return key === 'peel' || key === 'e' ? profileLin(P, key, M, ds, L) * fade : key === 'k' ? 0 : profileLin(P, key, M, ds, L);
}
// The wave's size at xs (plan step 2): a built wave grows and shrinks along its stretch with the breakers the builder found
// there, against the height it's scaled to (WAVE.built.H); 1 everywhere else. No cap. Applied to the whole cross-section, so the
// face keeps its shape and angles and just gets taller or smaller.
// Where on its shape scale the wave is at xs (0 .. SHAPES.length - 1): a built wave by how it breaks there (plan step 3: the
// builder's profile `u`, from the surf-similarity number), Raglan+ by its ridges (plain 0, section 1).
export function shapeU(xs) {
  if (!WAVE.ridges) return 0;
  const P = WAVE.ridges.profile;
  if (P && P[0].u != null) return endTaperU(xs, Math.min((WAVE.shapes || SHAPES).length - 1, Math.max(0, profileAt('u', RIDGE.c + xs))));
  return ridgeAt(xs);
}
// How much of a tube the wave's shape has at xs (0-1; plan step 7): a built wave's barrel sections, where its shape scale
// reaches the tube shape (u 2.3 -> 2.8 of 0-3); waves with `tube` everywhere 1, others 0.
export function tubeAt(xs) {
  if (WAVE.tubeScale) { const u = shapeU(xs); return smooth(Math.min(1, Math.max(0, (u - 2.3) / 0.5))); }
  return WAVE.tube ? 1 : 0;
}
export function sizeAt(xs) {
  if (!WAVE.ridges || !WAVE.ridges.profile || !WAVE.built || !(WAVE.built.H > 0) || WAVE.ridges.profile[0].H == null) return 1;
  return Math.max(0.05, profileAt('H', RIDGE.c + xs) / WAVE.built.H); // (no cap: the user, 2026-11-22)
}
// The size the cross-section at xs is drawn at, at phase s: sizeAt, eased to the ride's own (1) as the whitewater behind the
// curl ages (phase 1.3 -> 3; controlPoints). The GPU's water gets this too (mesh.js slicePhases), so what you see matches.
export function sizeFor(xs, s) { return sizeWide(xs, s) * ballFor(xs, s); } // (how tall: the size and a barrel end's ball)
// (the size alone, across the wave as well as up)
// The end of a Fun shoulder ride backing off (the user, 2026-12-08: Pipe's backed-off shoulder stood as a rounded hump beside the
// collapsed end; an ending may break from the wave model): once the end has collapsed (RIDE.endBall), the unbroken wave ahead of
// it settles into the channel, lower and so gentler (height only, as a barrel end's ball: scaled across too, the face's lean about
// the crest stood a thin sheet up above the shoulder), to END_BACKOFF.share of itself over END_BACKOFF.time s, after END_TAPER.delay; full from END_BACKOFF.in m past the mouth (x the wave's size), eased in
// from the mouth so the collapsed whitewater meets it without a step. Drawn and ridden alike (in ballFor: the GPU's slices take it).
export const END_BACKOFF = { share: 0.45, time: 2.5, in: 12 };
function endBackoff(xs) {
  const EB = RIDE.endBall; if (!EB || !WAVE.built || WAVE.built.rideEnd == null || WAVE.ridges?.loop) return 1;
  const d = RIDGE.c + xs - EB.x; if (!(d > 0)) return 1;
  const g = smooth(Math.min(1, Math.max(0, (RIDE.time - EB.time - END_TAPER.delay) / END_BACKOFF.time))); if (!(g > 0)) return 1;
  return 1 - (1 - END_BACKOFF.share) * g * smooth(Math.min(1, d / (END_BACKOFF.in * (WAVE.sizeK || 1))));
}
export function sizeWide(xs, s) {
  if (WAVE.built?.rideEnd != null && RIDGE.c + xs > WAVE.built.rideEnd - FUN_END_BALL * (WAVE.sizeK || 1)) return sizeAt(xs); // (the end of a Fun shoulder ride: its whitewater keeps the wave's own, shrinking size there, so it doesn't stand back up to the ride's size, a cliff against the backed-off shoulder)
  const sm = Math.min(1, Math.max(0, (s - 1.3) / 1.7));
  return 1 + (sizeAt(xs) - 1) * (1 - sm * sm * (3 - 2 * sm));
}
// (a barrel end's ball of whitewater stands taller, not wider: drawn wider too (x1.35 across the wave) its foot pushed 4-5 m out
// over the flats within ~6 m along the wave where the barrel ends, a bump jutting out from the wave across the flats (the user,
// 2026-12-01: "that ridge coming out from the wave out into the flats ... with the transition from barrel to the other section"))
// (at the end of a Fun shoulder ride, endBallSpan: the barrel slumps instead, its foam settling to 1 - END_SLUMP of the wave's height
// where the tube was; standing taller, as a mid-ride barrel end's ball does beside a section, the collapsed barrel rose into a white
// wall as tall as the wave, its top leaning out: "the lip is coming back up", the user, 2026-12-02 (test/end-shots.mjs))
const END_SLUMP = 0.2; // (0.35 sank the end 1.5 m, a trough with the whitewater standing up again behind it, "how much this collapses and goes back up is a bit odd", the user, 2026-12-02)
const END_SLUMP_IN = 0.6; // (eased in over this much of the span from its back, so it meets the whitewater behind it level, no wall rising there)
// (the end of a shoulder ride slumps only once it collapses, RIDE.endBall: from the lip coming down (phase 0.7) it squashed the still
// throwing lip into a flat white slab for ~0.5 s before the collapse, the user's sequence, 2026-12-02, test/end-shots.mjs)
const ballOnly = (xs, s) => {
  const b = barrelBall(xs, s), mid = b > 0 ? 1 + BARREL_END.ball * b : 1;
  const end = endBallEdge(RIDGE.c + xs);
  if (!end) return mid;
  // (the end of a shoulder ride: slumped once it has collapsed, and it stays down (a mid-ride end's ball shrinks back as it ages: there it stood back up, a full-height wall against the shoulder))
  let slump = 1;
  if (RIDE.endBall && s > 0.7) {
    const g = barrelEndAt(RIDGE.c + xs), back = smooth(Math.min(1, (RIDGE.c + xs - end.x0) / (END_SLUMP_IN * FUN_END_BALL * end.k)));
    if (g > 0) slump = 1 - END_SLUMP * back * smooth(Math.min(1, g / BARREL_END.full)) * smooth(Math.min(1, (s - 0.7) / 0.8));
  }
  return mid + (slump - mid) * end.e;
};
// (the end of a shoulder ride takes the lift off gradually across its span, END_WW_EASE of it: cut off where the span starts, the
// whitewater's top stepped up toward the end, "this line should be more gradual", the user, 2026-12-02)
const END_WW_EASE = 0.7;
export const ballFor = (xs, s) => endBackoff(xs) * ballFor0(xs, s) * swellTall(xs, s); // (swellTall: a deep takeoff's swell coming in)
const ballFor0 = (xs, s) => {
  const lift = wwLift(xs, s); if (lift === 1) return ballOnly(xs, s);
  const EB = endBallEdge(RIDGE.c + xs); if (!EB) return ballOnly(xs, s) * lift;
  const w = smooth(Math.min(1, (RIDGE.c + xs - EB.x0) / (END_WW_EASE * FUN_END_BALL * EB.k))) * EB.e;
  return ballOnly(xs, s) * (1 + (lift - 1) * (1 - w));
};
// The whitewater behind the curl only gets lower going back from it (built waves; the user, 2026-12-02: "the drop in the shoulder
// here doesn't look quite right ... more gradual"). Where a lip lands, the water dips (Pipe: 5.6 m at the curl, 4.15 m 20 m back,
// then the bore stands back up to 5.1 m by 42 m back), a step down and a wall standing up again behind it. Each moment, on a grid
// behind the curl (every WW.dx m, x the wave's size), the top of the water, then filled from the back so it never rises going back
// (a running max from the far end), and each spot's heights lifted by envelope / its own, at most WW.max. A height factor about the
// trough as the barrel end's ball is (ballFor): drawn and ridden alike.
const WW = { near: 1.5, dx: 3.5, back: 110, max: 1.6, hz: 30, rate: 0.015 }; // (rate: the most a spot's lift changes a reading: it eases in, test/built-end.mjs: a running max moves fast where the bore behind it builds, Haleiwa's end, 8 cm a frame) // (worked out `hz` times a second of ride, not every physics step: it changes slowly; physics and drawing read the same)
let _ww = null, _wwRaw = false;
function wwLift(xs, s) {
  if (_wwRaw || !WAVE.built || !(xs < 0) || !(s > 0)) return 1;
  const k = WAVE.sizeK || 1, dx = WW.dx * k, n = Math.ceil(WW.back / WW.dx) + 1;
  const tq = Math.floor(RIDE.time * WW.hz);
  if (!_ww || _ww.t !== tq || _ww.seq !== RIDE.seq || _ww.w !== WAVE.built || _ww.k !== k || _ww.size !== SIZE) { // (not SHAPE.ver: a built wave's step bumps it every step)
    const raw = new Float64Array(n), env = new Float64Array(n), cp = new Float64Array(NP * 2);
    _wwRaw = true;
    try {
      for (let i = 0; i < n; i++) {
        const x = -i * dx; controlPoints(phaseAt(x), cp, undefined, x);
        let m = -Infinity; for (let q = 0; q < NP; q++) m = Math.max(m, cp[q * 2 + 1]);
        raw[i] = m - cp[I.TROUGH * 2 + 1];
      }
    } finally { _wwRaw = false; }
    // (a ride from the peak (peakBoth): behind the curl is the broken middle, then the other side's curl and lip, as tall as this
    // one's, then its unbroken wall. A running max from the far end lifted the broken middle up to them, the landed lip standing
    // back up to the crest (the user, 2026-12-07: "the lip in an already broken section needs to stay down"). Each side's
    // whitewater by its own curl: from this curl back to half way to the other one, then from there out to the other curl going
    // the other way; past it, unbroken water: not lifted)
    const D = peakBoth() ? RIDGE.c - otherCurl() : Infinity, m = Math.min(n - 1, Math.round(D / 2 / dx)), e = Math.min(n - 1, Math.floor(D / dx));
    env[m] = raw[m]; for (let i = m - 1; i >= 0; i--) env[i] = Math.max(raw[i], env[i + 1]);
    for (let i = m + 1; i < n; i++) env[i] = i <= e ? Math.max(raw[i], env[i - 1]) : raw[i];
    // (blended from the last reading to this one over the interval: stepping straight to each new one jumped the water up to
    // 0.1 m in a frame, test/built-end.mjs; and each reading moves at most `rate` from the last: eased in)
    const prev = _ww && _ww.seq === RIDE.seq && _ww.w === WAVE.built && _ww.t === tq - 1 ? _ww.lift : null;
    const lift = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const goal = raw[i] > 0.05 ? Math.min(WW.max, Math.max(1, env[i] / raw[i])) : 1;
      lift[i] = prev ? prev[i] + Math.max(-WW.rate, Math.min(WW.rate, goal - prev[i])) : goal;
    }
    const was = prev || lift;
    _ww = { t: tq, seq: RIDE.seq, w: WAVE.built, k, size: SIZE, dx, lift, was };
  }
  const u = -xs / _ww.dx, i = Math.min(n - 2, Math.floor(u)), f = Math.min(1, u - i), b = RIDE.time * WW.hz - tq;
  const at = (L) => L[i] + (L[i + 1] - L[i]) * f;
  // (eased off over the last WW.near grid steps to the curl: cut off there, the water behind it lifted and the wall ahead not, a
  // crease down the face at the curl, the crest stepping 0.2 m within half a metre at Pipe's takeoff, the user, 2026-12-02)
  const near = smooth(Math.min(1, u / WW.near));
  return 1 + (at(_ww.was) + (at(_ww.lift) - at(_ww.was)) * b - 1) * near;
}
// (a barrel's end, collapsing (BARREL_END, below), as a ball of whitewater: as its lip comes down (phase 0.7 -> 1.5) the water
// there is drawn and ridden bigger, so the heap stands about as tall as the lip did (the barrel's bore stands ~1.1 m below its
// lip: landing right behind the curl that was a cliff down from it), then it shrinks back as it ages (phase 2.2 -> 5.7))
function barrelBall(xs, s) {
  if (!(s > 0.7) || !WAVE.built) return 0;
  const g = barrelEndAt(RIDGE.c + xs); if (!(g > 0)) return 0;
  return smooth(Math.min(1, g / BARREL_END.full)) * smooth(Math.min(1, (s - 0.7) / 0.8)) * (1 - smooth(Math.min(1, Math.max(0, (s - 2.2) / 3.5))));
}
// How steep the face stands within its shape (plans/2026-11-30-builder-wave-detail.md step 1b): the builder's shape scale `u`
// picks the shape from how hard the wave breaks (Iribarren xi, averaged over +-20 m, and Fun snaps it to the nearest kind); a
// v2 payload also carries xi at each spot. Where the spot breaks harder than its shape stands for, the cross-section is drawn
// (and ridden) narrower across the wave, the same height: a steeper face; softer, wider. By exp(-LEAN.k x log(xi / the shape's
// xi)), the log within +-LEAN.max (so within ~+-13%). Measured on Haleiwa: Real within ~+-5% (its shape follows xi closely),
// Fun up to ~8% (snapping the shape to its kind lost the difference: the 100-200 m wall drawn as the steep section, its reef
// a little softer than that). Not on a barrel (its tube has to fit you: faded out over shape 2.3-2.8, as tubeAt), and eased
// to 1 behind the curl as the whitewater ages, as sizeFor. v1 payloads (no xi): 1.
export const LEAN_REACH = 10; // (leanAt's reach about the crest, shape units: the wave itself, not the flats; shaders.js has it too)
// (the lean's share at u = z / reach: all of it within the reach, then back to none over the next 1.5 reaches; never so fast the
// surface folds (slope -1/1.5 against a lean of at most ~1.6))
export const leanReach = (u) => { const a = Math.abs(u); return Math.sign(u) * (a <= 1 ? a : Math.max(0, 1 - (a - 1) / 1.5)); };
export const LEAN = { k: 0.35, max: 0.4 }; // (an object: tests and the console can turn it off, LEAN.k = 0)
const xiOfU = (u) => (u <= 0 ? 0.4 : u <= 1 ? 0.4 + 0.4 * u : u <= 2 ? 0.8 + 0.5 * (u - 1) : 1.3 + 0.4 * (u - 2)); // (loop.js shapeIndex, inverted)
export function leanAt(xs, s) {
  const wide = WAVE.built && s < 0 ? aheadWiden(xs) : 1; // (the far shoulder, wider: wallAheadPhase)
  const k = wide === 1 ? leanOnly(xs, s) : leanOnly(xs, s) * wide;
  // (a backed-off end, endBackoff: the lean eased off with the height, or the lowered shoulder's top stood as a thin sheet above it)
  const bo = endBackoff(xs); return bo === 1 ? k : 1 + (k - 1) * (bo - END_BACKOFF.share) / (1 - END_BACKOFF.share);
}
function leanOnly(xs, s) {
  const P = WAVE.built && WAVE.ridges?.profile; if (!P || P[0].xi == null) return 1;
  if (!LEAN.k) return 1;
  const xi = profileAt('xi', RIDGE.c + xs); if (!(xi > 0)) return 1;
  const u = shapeU(xs), tube = smooth(Math.min(1, Math.max(0, (u - 2.3) / 0.5)));
  const r = Math.max(-LEAN.max, Math.min(LEAN.max, Math.log(xi / xiOfU(u))));
  const sm = Math.min(1, Math.max(0, (s - 1.3) / 1.7));
  return 1 + (Math.exp(-LEAN.k * r) - 1) * (1 - tube) * (1 - sm * sm * (3 - 2 * sm));
}
// Face lips (plans/2026-11-30-builder-wave-detail.md step 2; the user, 2026-11-30, with Haleiwa photos, braickish/reference-images
// haleiwa-section-1/5.jpg: "a lot of little parts that break half way down or 1/4 down of the face a meter or two in front of the
// curl"): on a wave that breaks steep but not hollow, short pieces of the upper face break out a little ahead of the curl, a band
// of white hanging a quarter to half way down the face with a ragged lower edge and open face below it, often a few side by side.
// Patches held to the reef: every FACE_LIP.cell m of it may have one (a seeded hash of the cell, so a replay is the same wave),
// as likely as the reef says (faceLipChance: how hard it breaks there, xi in the band of a thick, steep wave, more where it
// changes along the reef), each with its own width along the wave, depth down the face and lead: it breaks when the curl is
// that far from it (by the curl's schedule, as phaseAt) and reaches its depth over FACE_LIP.grow s. Lengths by the wave's size.
// Returns how far down the face (0-1 of the face's height) the patch at xs has come, 0 for none: it breaks out to its depth, then
// keeps falling and building to the bottom (fall, accel), until the curl's whitewater reaches it. Built waves with xi (v2).
// Drawn as white down the face (the GPU's slice data, mesh.js slicePhases; shaders.js) and ridden (rider.js).
export const FACE_LIP = { on: 1, cell: 6, rate: 0.9, lead: [1.5, 6.5], width: [4, 10], depth: [0.25, 0.5], grow: 0.35, ends: 1.5, drag: 0.25,
  fall: 0.45, accel: 1.2 }; // (fall, accel: once broken out to its depth the water keeps coming down the face, building as it goes, at `fall` of the face
// a second, gathering pace by `accel` a second each second, to the bottom (the user, 2026-11-30: "they need to keep moving down when
// they drop - really water doesn't just stop like that ... it doesn't thin as it goes since the water keeps building")) // (drag: how much of the whitewater's pull riding through one, rider.js)
const hash01 = (n, k) => { let h = Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(k + 1, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// The water's bulge under a face lip (the user, 2026-11-30: "even 4-6 inches of bulge under that white water might make it look
// more realistic surfing over it"), in metres out from the face, at a point `fdown` of the way down the face (0 crest, 1 trough)
// when the water has come `D` of the way down: a low hump under the white (6-12 cm, doubled 2026-12-22) and a thicker roll at its leading edge, where
// the falling water gathers (to ~24 cm by the time it reaches the bottom), x faceLipBulgeK (the wave's size).
// Ridden as drawn: wave.js surface and slice push the face out by it, along the face's normal, as the GPU's water does
// (shaders.js, the same formula; keep the two the same), so the board rides up onto it.
export const FACE_LIP_BULGE = { band: [0.06, 0.06], front: [0.1, 0.14] }; // (doubled, the user, 2026-12-22: a more visible change riding up onto the white; was band 0.03 + 0.03 D, front 0.05 + 0.07 D)
const sst = (a, b, x) => { const f = Math.min(1, Math.max(0, (x - a) / (b - a))); return f * f * (3 - 2 * f); };
export function faceLipBulge(fdown, D) {
  if (!(D > 0) || !(fdown > -0.05)) return 0;
  // (smooth all round, the user, 2026-11-30: "a lot of tiny shifts in the board that feel jerky": easing in over the top fifth of the
  // face (a sharp start at the crest stood up as a ridge the board ran into), its lower edge falling away over a quarter of the face
  // and the roll a smooth hump (both had been 4-6% of the face: the falling front swept that past the board in ~4 frames))
  const band = (1 - sst(D - 0.2, D + 0.05, fdown)) * sst(-0.02, Math.min(0.2, 0.5 * D), fdown);
  const front = sst(D - 0.32, D - 0.1, fdown) * (1 - sst(D - 0.1, D + 0.08, fdown)) * sst(-0.02, Math.min(0.2, 0.5 * D), fdown);
  const B = FACE_LIP_BULGE;
  return band * (B.band[0] + B.band[1] * D) + front * (B.front[0] + B.front[1] * D);
}
export const faceLipBulgeK = () => Math.min(1.4, Math.max(0.6, Math.sqrt((WAVE.sizeK || 1) * SIZE)));
// (the bulge's size at phase s. Fading it out as the curl came up (phase -0.35 to 0) took it away just where riders meet face lips,
// in the pocket: kept as it is)
export const faceLipBulgeAt = (s) => faceLipBulgeK();
// (push a cross-section's points out by it: pts as [z, y] pairs at curve places t; cp its control points; D the face lip's depth)
function bulgeSlice(cp, D, z, y, t, n, K) {
  const cy = cp[I.CREST * 2 + 1], ty = cp[I.TROUGH * 2 + 1], span = Math.max(0.3, cy - ty);
  const z0 = Float64Array.from(z.subarray ? z.subarray(0, n) : z.slice(0, n)), y0 = Float64Array.from(y.subarray ? y.subarray(0, n) : y.slice(0, n));
  for (let i = 0; i < n; i++) {
    if (!(t[i] > 3.5 && t[i] < 14.2)) continue;
    const b = K * faceLipBulge((cy - y0[i]) / span, D); if (!(b > 0)) continue;
    const a = Math.max(0, i - 1), c = Math.min(n - 1, i + 1), dz = z0[c] - z0[a], dy = y0[c] - y0[a], l = Math.hypot(dz, dy) || 1;
    z[i] = z0[i] - dy / l * b; y[i] = y0[i] + dz / l * b; // (along the outward normal, segNormal's: [-dy, dz])
  }
}
export function faceLipChance(X) {
  const xi = profileAt('xi', X); if (!(xi > 0)) return 0;
  const band = smooth(Math.min(1, Math.max(0, (xi - 0.6) / 0.3))) * (1 - smooth(Math.min(1, Math.max(0, (xi - 1.6) / 0.4))));
  const d = 6 * (WAVE.sizeK || 1), uneven = Math.min(1, Math.abs(profileAt('xi', X + d) - profileAt('xi', X - d)) / 0.25);
  return band * (0.45 + 0.55 * uneven) * (WAVE.faceLips ?? 1);
}
// (each cell's patch, worked out once per wave: where it is, whether it has one, its size, lead and depth, and the time the curl
// reaches its breaking point; ~900 lookups a frame (every slice, three cells each) asked all of that every time)
const _flCells = new Map(); let _flKey = null;
function faceLipCell(n, C, k) {
  const key = WAVE.ridges.profile;
  if (_flKey !== key || _flCells.kC !== C || _flCells.size > 5000) { _flCells.clear(); _flKey = key; _flCells.kC = C; }
  let c = _flCells.get(n);
  if (c === undefined) {
    const xc = (n + 0.2 + 0.6 * hash01(n, 1)) * C;
    if (hash01(n, 0) >= FACE_LIP.rate * faceLipChance(xc)) c = null;
    else c = { xc, half: (FACE_LIP.width[0] + (FACE_LIP.width[1] - FACE_LIP.width[0]) * hash01(n, 2)) * k / 2,
      lead: (FACE_LIP.lead[0] + (FACE_LIP.lead[1] - FACE_LIP.lead[0]) * hash01(n, 3) ** 2) * k,
      depth: FACE_LIP.depth[0] + (FACE_LIP.depth[1] - FACE_LIP.depth[0]) * hash01(n, 4) };
    _flCells.set(n, c);
  }
  return c;
}
// (the bulge under it, as [D, k]: the depth its water has come down to and how big the bulge is there, 0-1. At a patch's ends the
// white's depth narrows (faceLipAt) but the bulge keeps its depth and shrinks instead: narrowing its depth swept the whole roll
// up the face over ~25 cm along the wave, a cliff the board ran over angling down the line (the user, 2026-11-30: Haleiwa's
// takeoff "a bit jerky (especially board)"))
const _flb = [0, 0];
export function faceLipBulgeOf(xs, s = phaseAt(xs)) {
  faceLipAt(xs, s); let D = _flBest.down, a = _flBest.along;
  // (the curl's own whitewater gets the same bulge, all the way down the face: blended with a face lip's as one hands over to the
  // other, depth weighted by each one's share, so the roll never jumps)
  const w = whitewaterBulge(xs, s);
  if (w > 0) { D = (a * D + w * WW_BULGE.depth) / (a + w); a = Math.max(a, w); }
  _flb[0] = D; _flb[1] = a; return _flb;
}
// The whitewater behind the curl bulges out as a face lip's does (the user, 2026-12-22: riding up into it, the board met a smooth
// face, only its colour changed): faceLipBulge with the white all the way down the face (depth 1), a low hump under it and a
// thicker roll near the bottom, at the face lips' size (FACE_LIP_BULGE, doubled for both: the user, 2026-12-22). Eased in behind the curl over the
// phases the face lips hand over in (faceLipAt's `gone`, 0.1-0.6); on a barrel only once its tube has collapsed (from phase 1.3,
// as the GPU's lumps: before that the white is the thrown lip). Drawn and ridden alike (the face lip's path: slice, surface, mesh.js).
export const WW_BULGE = { on: 1, depth: 1, from: [0.1, 1.3], ease: 0.5 };
function whitewaterBulge(xs, s) {
  if (!WW_BULGE.on || !WAVE.built || !(s > WW_BULGE.from[0])) return 0;
  const from = WW_BULGE.from[0] + (WW_BULGE.from[1] - WW_BULGE.from[0]) * tubeAt(xs);
  return smooth(Math.min(1, Math.max(0, (s - from) / WW_BULGE.ease)));
}
const _flBest = { down: 0, along: 0 };
export function faceLipAt(xs, s = phaseAt(xs)) {
  _flBest.down = 0; _flBest.along = 0;
  const P = WAVE.built && WAVE.ridges?.profile; if (!P || P[0].xi == null || !FACE_LIP.on) return 0;
  const gone = smooth(Math.min(1, Math.max(0, (s - 0.1) / 0.5))); if (gone >= 1) return 0; // (the curl's own whitewater takes over, phase 0.1-0.6)
  const k = WAVE.sizeK || 1, C = FACE_LIP.cell * k, X = RIDGE.c + xs, n0 = Math.floor(X / C);
  let best = 0;
  for (let n = n0 - 1; n <= n0 + 1; n++) {
    const cell = faceLipCell(n, C, k); if (!cell) continue;
    const { xc, half, lead, depth } = cell;
    const along = 1 - smooth(Math.min(1, Math.max(0, (Math.abs(X - xc) - half) / (FACE_LIP.ends * k) + 0.5))); if (!(along > 0)) continue; // (level along it, steep ends: the photos)
    if (xc - lead < 0) continue; // (none that would have broken before the wave did: the curl's time is extended back past the takeoff, so these came on already broken and far down the face the moment the ride began, a block of white over the drop that cleared in a second; the user, 2026-12-02)
    const age = RIDE.time - curlTime(xc - lead); if (!(age > 0)) continue; // (breaks once the curl is `lead` from it)
    const a = Math.max(0, age - FACE_LIP.grow), down = Math.min(1, depth * smooth(Math.min(1, age / FACE_LIP.grow)) + FACE_LIP.fall * a + 0.5 * FACE_LIP.accel * a * a);
    if (down * along > best) { best = down * along; _flBest.down = down; _flBest.along = along; }
  }
  _flBest.along *= 1 - gone;
  return best * (1 - gone);
}
// Whitewater keeps to the shoulder beside it (built waves; the user, 2026-11-30: where a section closed out up to a shoulder that
// backs off, the whitewater stood beside the shoulder's wall with a cliff between them, the wall's edge standing up out of it). Along
// the wave, no point of the water drawn may fall more than SHOULDER_DROP m per m (half a foot every ten feet) below the shoulder's: near
// one, whitewater is drawn (and ridden) as its own stage blended, point by point, toward the stage the shoulder stands at, just enough
// (shoulderBlend: { s2, w } per spot; controlPoints, and the GPU's water, mesh.js slicePhases). Still a little lower, and white,
// going away from it, but smooth. A shoulder is water that stands unbroken and breaks later than a curl at the wave's own pace would
// get there from the whitewater, fully at the time a lip takes to land (phase LIP_LANDS) later: a curl slowing to a stop at
// a shoulder that backs off, or a section closed out beside one. Not the wave at a moving curl and the lip it throws: whitewater falls from those through the breaking stages,
// as it always has. Only broken water is blended (eased in over phases SHOULDER_BROKEN). Worked out once per
// moment on a grid along the wave (every SB_DX m from SB_X0 to SB_X1), against the nearest shoulder each way.
const END_SB_EASE = 0.6;
const SHOULDER_DROP = 0.05, SHOULDER_UNBROKEN = 0.2, SHOULDER_BROKEN = [0, 0.3], LIP_LANDS = 1.3, SB_DX = 2, SB_X0 = -240, SB_X1 = 260;
const SB_N = Math.round((SB_X1 - SB_X0) / SB_DX) + 1;
const SB = { s: new Float64Array(SB_N), u: new Float64Array(SB_N), tb: new Float64Array(SB_N), s2: new Float64Array(SB_N), w: new Float64Array(SB_N), t: NaN, c: NaN, size: NaN, ver: -1, on: false };
const _sbA = new Float64Array(NP * 2), _sbB = new Float64Array(NP * 2), _sbC = new Float64Array(NP * 2);
const landed = (s) => smooth(Math.min(1, Math.max(0, (s - SHOULDER_BROKEN[0]) / (SHOULDER_BROKEN[1] - SHOULDER_BROKEN[0]))));
// (the points of the wave's shape at u on its shape scale (a set, fractional), at phase s, size 1: the keyframes' own, without the
// run-out to the flats, which is the same either side and cost ~10x as much)
function shapePoints(u, s, out) {
  const i = Math.min(SHAPES.length - 2, Math.floor(u)), w = setMix(u, i); // (eased, as controlPoints)
  kfPoints(SHAPES[i], s, out, 1, true);
  if (w > 1e-4) { kfPoints(SHAPES[i + 1], s, _sbC, 1, true); for (let q = 0; q < NP * 2; q++) out[q] += (_sbC[q] - out[q]) * w; }
  return out;
}
function updateShoulderBlend() {
  SB.t = RIDE.time; SB.c = RIDGE.c; SB.size = SIZE; SB.ver = SHAPE.ver;
  SB.on = !!(WAVE.built && WAVE.ridges && WAVE.ridges.profile && SHAPES.length > 1);
  if (!SB.on) return;
  const { s: S, u: U, tb: TB, s2: S2, w: Wt } = SB;
  const vRef = Math.max(0.5, WAVE.peelSpeed * Math.sqrt(SIZE)), tLand = LIP_LANDS * WAVE.phase.behind / vRef;
  for (let i = 0; i < SB_N; i++) {
    const xs = SB_X0 + i * SB_DX, s = phaseAt(xs);
    S[i] = s; U[i] = shapeSet(shapeU(xs)); S2[i] = s; Wt[i] = 0; TB[i] = breaksAtBuilt(RIDGE.c + xs);
  }
  // (unbroken spot j is a shoulder to whitewater spot i when it breaks later than a curl at the wave's own pace would get from one to
  // the other: fully at a lip's landing time later. Each whitewater spot against the nearest such shoulder each way,
  // within reach: blended toward its stage by w, so the difference left at any point of the water, (1 - w) x the most any point
  // differs, is at most SHOULDER_DROP x the distance)
  const reach = Math.round(6 / SHOULDER_DROP / SB_DX); // (no wave differs by more than ~6 m: past that no shoulder is near enough to matter)
  // (not the end of a Fun shoulder ride's backed-off water, past where its barrel ends: blended toward it, the barrel's landed lip
  // behind the slowing curl was drawn back up toward the unbroken wall, up to 92% of the way, a dark wall standing behind the curl
  // from ~1 s before the end (the user, 2026-12-02: "that lip is coming back up ... it needs to stay down and just have the white
  // water on the left erase it or cover it from the left to the right"). There the barrel's whitewater covers it as the curl goes.
  // Once the end has collapsed (RIDE.endBall) it blends again, eased in over END_SB_EASE s: without it the slumped whitewater met
  // the full-height shoulder at the mouth in a step, "smooth the final edge which is displayed after collapse", the user)
  const endIn = RIDE.endBall ? smooth(Math.min(1, (RIDE.time - RIDE.endBall.time) / END_SB_EASE)) : 0;
  const RE = WAVE.built.rideEnd != null && !WAVE.ridges.loop && !(endIn > 0) ? WAVE.built.rideEnd - FUN_END_BALL * (WAVE.sizeK || 1) - RIDGE.c : Infinity;
  const endW = (j) => (endIn > 0 && endIn < 1 && WAVE.built.rideEnd != null && RIDGE.c + SB_X0 + j * SB_DX >= WAVE.built.rideEnd - FUN_END_BALL * (WAVE.sizeK || 1) ? endIn : 1);
  for (let i = 0; i < SB_N; i++) {
    const li = landed(S[i]); if (!(li > 0)) continue;
    // (a spot counts as a shoulder as far as it stands unbroken (phase 0: not at all, SHOULDER_UNBROKEN or less: fully), and the
    // search goes on past one that's only partly unbroken; the stage blended toward is the candidates' own, weighted. Before, the
    // first spot with phase below 0 was it: the grid spot at the curl, hovering at phase 0, flicked in and out as the shoulder for
    // a frame (s2 -0.37 to 0 and back), the whitewater behind Haleiwa's takeoff jumping 7 cm and back (the user, 2026-11-30: the
    // takeoff "a bit jerky"))
    let sw = 0, ss = 0;
    for (const dir of [1, -1]) {
      for (let n = 1; n <= reach; n++) {
        const j = i + dir * n; if (j < 0 || j >= SB_N) break;
        if (!(S[j] < 0) || SB_X0 + j * SB_DX >= RE) continue;
        const un = smooth(Math.min(1, -S[j] / SHOULDER_UNBROKEN));
        const d = n * SB_DX, late = (TB[j] - TB[i]) - d / vRef;
        const ws = smooth(Math.min(1, Math.max(0, late / tLand)));
        if (ws > 0) {
          const scale = SCALE * sizeFor(SB_X0 + i * SB_DX, S[i]);
          shapePoints(U[i], S[i], _sbA); shapePoints(U[i], S[j], _sbB);
          let dy = 0; for (let q = 0; q < NP; q++) dy = Math.max(dy, Math.abs(_sbB[q * 2 + 1] - _sbA[q * 2 + 1]) * scale);
          if (dy > SHOULDER_DROP * d) { const w = un * ws * li * (1 - SHOULDER_DROP * d / dy) * endW(j); if (w > Wt[i]) Wt[i] = w; sw += w; ss += w * S[j]; }
        }
        if (un >= 1) break;
      }
    }
    if (sw > 0) S2[i] = ss / sw;
  }
}
// The blend at xs: { s2, w } (the shoulder's stage, and how far toward it), or null.
const _sbOut = { s2: 0, w: 0 };
export function shoulderBlend(xs) {
  if (SB.t !== RIDE.time || SB.c !== RIDGE.c || SB.size !== SIZE || SB.ver !== SHAPE.ver) updateShoulderBlend();
  if (!SB.on) return null;
  const g = (xs - SB_X0) / SB_DX; if (g < 0 || g > SB_N - 1) return null;
  const i = Math.min(SB_N - 2, Math.floor(g)), f = g - i, wa = SB.w[i], wb = SB.w[i + 1];
  if (!(wa > 0) && !(wb > 0)) return null;
  // (the stage: the weighted one of the two grid spots that blend; the weight eased between them)
  _sbOut.w = wa + (wb - wa) * f;
  _sbOut.s2 = wa * (1 - f) + wb * f > 0 ? (SB.s2[i] * wa * (1 - f) + SB.s2[i + 1] * wb * f) / (wa * (1 - f) + wb * f) : SB.s2[i];
  return _sbOut.w > 1e-4 ? _sbOut : null;
}
// (for tests: along the wave, each grid spot's phase, the shoulder stage it's blended toward and how far)
export function shoulderDebug() { shoulderBlend(0); return { x0: SB_X0, dx: SB_DX, on: SB.on, s: Array.from(SB.s), s2: Array.from(SB.s2), w: Array.from(SB.w) }; }
export function ridgeAt(xs) {
  if (!WAVE.ridges) return 0;
  if (WAVE.ridges.profile) return profileAt('k', RIDGE.c + xs);
  const X = RIDGE.c + xs; let k = 0;
  for (const r of RIDGE.list) { const d = (X - r.x) / r.w; if (d > -1 && d < 1) k += r.k * (0.5 + 0.5 * Math.cos(Math.PI * d)); }
  return Math.min(1, k);
}
// When the curl passed each spot (waves with ridges; the user, 2026-11-23: behind the curl it should look like it broke
// when it did). The curl's speed changes along these waves, so the water behind it is placed by the time since it broke
// there, as Trestles' is (barPhase), not by its distance from the curl: through a fast section a long stretch broke at
// nearly the same moment and goes on as one wall. PASSED: [time, curl position] every physics step, oldest first.
const PASSED = [], PASSED_KEEP = 40; // (s of history; older water is long past the last keyframe)
function notePassed() {
  PASSED.push(RIDE.time, RIDGE.c);
  let n = 0; while (n + 2 < PASSED.length && PASSED[n] < RIDE.time - PASSED_KEEP) n += 2;
  if (n > 2000) PASSED.splice(0, n);
}
// The time the curl passed X (m along the beach, at or behind the curl). Before the history starts: as if it had always
// peeled at the wave's own pace.
function passedAt(X, vRef) {
  const P = PASSED, n = P.length / 2;
  if (!n || X >= RIDGE.c) return RIDE.time - Math.max(0, X - RIDGE.c) / vRef;
  if (X <= P[1]) return P[0] - (P[1] - X) / vRef;
  if (X >= P[(n - 1) * 2 + 1]) { // (between the last step and now)
    const t0 = P[(n - 1) * 2], c0 = P[(n - 1) * 2 + 1];
    return RIDGE.c > c0 ? t0 + (RIDE.time - t0) * (X - c0) / (RIDGE.c - c0) : RIDE.time;
  }
  let lo = 0, hi = n - 1; // (positions never go back: the last step at or behind X)
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m * 2 + 1] <= X) lo = m; else hi = m; }
  const ca = P[lo * 2 + 1], cb = P[hi * 2 + 1], ta = P[lo * 2], tb = P[hi * 2];
  return cb > ca ? ta + (tb - ta) * (X - ca) / (cb - ca) : tb;
}
// How far behind the curl the water at xs looks (m): the time since the curl passed it, at the wave's own pace (so a wave
// peeling steadily at that pace looks just as it did by distance). Eased in over the 8 m behind the curl, so the change
// of rate at the curl leaves no crease.
// A built wave goes by the curl's schedule from its profile everywhere, ahead of the curl as well as behind it, with no
// easing to distance near the curl (2026-11-28, the user: a section's whitewater went really quick, all of a sudden): the
// frame follows the edge of the broken water, which crosses a section at up to CURL_MAX (25 m/s, ~3x the wave's pace), so by
// distance the water around the curl ran through its stages ~2.5x as fast as it crossed one (a section went from just
// breaking to spent foam in ~1.5 s instead of ~3.5). By time each spot throws and crumbles at the wave's own pace, in the
// order it broke; at a steady peel time and distance agree, so the rest of the wave is unchanged, and with one rule on both
// sides of the curl there's no change of rate there to crease.
function behindDist(xs) {
  if (!WAVE.ridges) return -xs;
  const vRef = WAVE.peelSpeed * Math.sqrt(SIZE);
  // (a built wave: by the curl's schedule from its profile, not where the frame went: the frame follows the edge of the broken
  // water, which jumps across a section, and the time since the schedule plus the spot's lead (earlyPhase) is the time since
  // it broke)
  if (WAVE.ridges.profile) return (RIDE.time - curlTime(RIDGE.c + xs)) * vRef;
  if (xs >= 0) return -xs;
  const tPass = passedAt(RIDGE.c + xs, vRef);
  const d = (RIDE.time - tPass) * vRef, w = smooth(Math.min(1, -xs / 8));
  return -xs + (d + xs) * w;
}

// Sections that break ahead (built waves, open-barrel plan step 2; the user, 2026-11-23): the builder's payload gives, per
// point, how long before the curl gets there a spot breaks on its own (`e`, s of the builder's clock). Each spot's phase is
// moved on by that lead, so a section stands up, throws and peels both ways ahead of the curl (the lead grows toward the
// section's peak on the near side and falls away on the far side: open at both ends). The builder's curl runs along the
// break line at v = sqrt(peel^2 + c^2), the game's along the crest at `peel`, so the game's clock runs v / peel times slower
// there; then into phase at the wave's own rate (behindDist's: `phase.behind` m at its own pace).
// How long before the game's curl gets to X the spot breaks (s of the game's clock). By place, not by seconds: the builder's
// curl runs along the break line at v = sqrt(peel^2 + c^2) and stands still through a section (its time is the running
// latest of the break times), the game's runs along the crest at `peel` and still takes time to cross one, so their clocks
// don't keep a fixed ratio. A spot that broke `e` s before the builder's curl got there broke when the builder's curl was
// where its clock read that much earlier: the game's spot breaks when the game's curl is there.
function earlyLead(X) {
  const R = WAVE.ridges; if (!R || !R.early) return 0;
  const e = profileAt('e', X); if (!(e > 0)) return 0;
  return curlTime(X) - curlTime(builderAt(builderTime(X) - e));
}
// How far a spot is from breaking (m; 0 once it's breaking or broken): the time until the curl coming to it gets there, less a
// section's lead, at the curl's own pace there. Either curl of a peak (peakBoth, curlTime), the peak's first break before it throws
// as far off as its lead. Past a ride's end, where the curl stops, ever further. (built.js plume: the crest's spray)
export function aheadOfBreak(xs) {
  if (!WAVE.built || !WAVE.ridges?.profile) return 0;
  const X = RIDGE.c + xs, tau = curlTime(X) - RIDE.time - earlyLead(X);
  return tau > 0 ? tau * Math.max(0.5, profileAt('peel', X) * Math.sqrt(SIZE)) : 0;
}
function earlyPhase(xs) {
  const L = earlyLead(RIDGE.c + xs); // (s)
  return L > 0 ? L * WAVE.peelSpeed * Math.sqrt(SIZE) / WAVE.phase.behind : 0;
}
// The curl's schedule on a built wave: when, by its profile, the curl reaches X (s after the ride starts; the builder's curl,
// sections crossed at once, in the game's clock). Added up step by step as the ride goes (loops run on for ever). A spot
// breaks at that time less its lead: breaksAtBuilt.
// (tb: the builder's own clock, its curl along the break line at v = sqrt(peel^2 + c^2), for earlyLead)
const SCHED = { tc: [], tb: [], size: 1 }, SCHED_STEP = 0.1; // (every 0.1 m: coarser, the curl's speed came out in steps, jerking at each)
function schedTo(u) {
  if (SCHED.size !== SIZE) { SCHED.tc.length = 0; SCHED.tb.length = 0; SCHED.size = SIZE; }
  const T = SCHED.tc, B = SCHED.tb, k = Math.sqrt(SIZE), h = SCHED_STEP;
  if (!T.length) { T.push(0); B.push(0); }
  const need = Math.min(Math.ceil(u) + 1, 2000000);
  while (T.length <= need) {
    const i = T.length - 1, x = (i + 0.5) * h, p = profileAt('peel', x), c = profileAt('c', x) || 0;
    T.push(T[i] + h / Math.max(0.05, p * k)); B.push(B[i] + h / Math.max(0.05, Math.hypot(p, c)));
  }
}
// A ride from the peak (the builder's Takeoff deep or peak; the user, 2026-12-07: "if we are dropping in deep it likely means the
// entire wave hasn't broken ... an unbroken wave that pitched and has both a left and a right run but we ride the left"): the ride
// starts where the wave first breaks, so behind it, the other side of the peak, hasn't broken either: it peels away the other way
// from the start (Pipe's Backdoor right), at the peak's pace. Otherwise, as before, the water behind the start broke earlier, as
// if the wave had been peeling toward it all along.
const peakBoth = () => !!(WAVE.built && (WAVE.built.takeoff === 'deep' || WAVE.built.takeoff === 'peak') && !WAVE.ridges?.loop);
// (where the other side's curl is now, in X (<= 0); and how far a spot at X is ahead of it, as xs is of the ride's curl)
// (the peak's first break: peakWidth() m of lip throws at once, the curls running each way from its ends (the user, 2026-12-07: "a
// wider part of the lip break at once instead of a pointy tip (2-3m wide)", from a Pipe photo); the ride's curl starts at its
// near end, half of it along: startRide)
// (its width by the wave's size, WAVE.sizeK (the user, 2026-12-08: on a 1x Pipe the deep takeoff was in the whitewater): 3 m on the
// game's Pipe, sizeK 1.61; ~1.25 m at 1x)
export const PEAK_WIDTH = 3.72; // (m x sizeK; 2026-12-09, the user: doubled, was 1.86: ~4 m on the game's Pipe at x1.5)
export const peakWidth = () => PEAK_WIDTH * (WAVE.sizeK || 1);
// (and before that, paddling in (the user, 2026-12-09: "have the surfer paddle and pop up if deep is set as takeoff"): from the bottom
// of the face TAKEOFF_PADDLE s earlier, lying on the board paddling as the wave comes under you; you pop up once it's steep enough
// under you, rider.js stepPaddle)
export const TAKEOFF_PADDLE = { deep: 4 };
export const TAKEOFF_LEAD = { deep: 1.3 }; // (0.8 -> 1.8: the user, 2026-12-08, a second more before it starts breaking; then 1.3, half a second later)
// (s before the peak breaks that a takeoff starts: startRide)
const otherCurl = () => -(peakWidth() / 2 + Math.max(0, RIDE.time) * Math.max(0.5, profileAt('peel', 0) * Math.sqrt(SIZE)));
function curlTime(X) {
  if (!peakBoth()) return curlTimeRaw(X);
  const hw = peakWidth() / 2;
  return X <= hw ? Math.max(0, -X - hw) / Math.max(0.5, profileAt('peel', 0) * Math.sqrt(SIZE)) : curlTimeRaw(X) - curlTimeRaw(hw);
}
function curlTimeRaw(X) {
  const h = SCHED_STEP;
  if (X <= 0) return X / Math.max(0.5, profileAt('peel', 0) * Math.sqrt(SIZE));
  const u = X / h; schedTo(u); const T = SCHED.tc;
  const i = Math.min(Math.floor(u), T.length - 2), f = u - i;
  return T[i] + (T[i + 1] - T[i]) * f;
}
function builderTime(X) {
  const h = SCHED_STEP; if (X <= 0) return 0;
  const u = X / h; schedTo(u); const B = SCHED.tb;
  const i = Math.min(Math.floor(u), B.length - 2), f = u - i;
  return B[i] + (B[i + 1] - B[i]) * f;
}
// (where the builder's curl was at its time t: the table inverted; it only ever runs forward)
function builderAt(t) {
  const B = SCHED.tb, h = SCHED_STEP; if (t <= 0 || B.length < 2) return 0;
  let lo = 0, hi = B.length - 1; if (t >= B[hi]) return hi * h;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (B[m] <= t) lo = m; else hi = m; }
  return (lo + (t - B[lo]) / Math.max(1e-9, B[hi] - B[lo])) * h;
}
const breaksAtBuilt = (X) => curlTime(X) - earlyLead(X);

// A section coming up on a built wave (the user, 2026-11-29: say what's coming, and the camera shows more of the shoulder):
// the next stretch ahead of the curl that the builder marks a section (`k`: the curl runs through it at once) or that breaks
// ahead of the curl on its own (its lead `e`, at least SECTION_SEEN s), that the curl gets to within `within` s.
// { kind: 'closing' (a lead over CLOSING_LEAD: Fun's closing sections, fun.js closeLead) | 'ahead' (breaking ahead) | 'fast',
//   x0, x1 (where it starts and ends, in the wave's X: RIDGE.c is the curl), t (s until the curl gets there) }, or null.
// For the HUD and the camera only: nothing in the ride reads it.
export const SECTION_SEEN = 0.5, CLOSING_LEAD = 1.5;
export function sectionAhead(within = 3) {
  const R = WAVE.ridges; if (!R?.profile) return null;
  const c = Math.max(0, RIDGE.c), t0 = curlTime(c), step = 2, end = R.loop ? Infinity : R.length;
  const sec = (X) => { const e = profileAt('e', X); return e > CLOSING_LEAD ? 'closing' : e >= SECTION_SEEN ? 'ahead' : profileAt('k', X) >= 0.5 ? 'fast' : null; };
  if (sec(c)) return null; // (already in it)
  for (let X = c + step; X <= end && X - c < 400; X += step) {
    if (curlTime(X) - t0 > within) return null;
    const kind = sec(X); if (!kind) continue;
    let x1 = X, worst = kind; for (; x1 + step <= end && sec(x1 + step); x1 += step) { const k2 = sec(x1 + step); if (k2 === 'closing' || (k2 === 'ahead' && worst === 'fast')) worst = k2; }
    return { kind: worst, x0: X, x1, t: curlTime(X) - t0 };
  }
  return null;
}

// The speed the pocket holds you at when you trim (rider.js energy pocket): the curl's speed, except through a ridge's
// faster section, where it stays the wave's own (the user, 2026-11-22: as a section speeds up you need to pump to keep
// up; trimming holds the plain wall's pace, and the extra comes from working the steeper face).
// Then (the user, 2026-11-22: sections were hard to make): a section's wall stands steeper (the ridge that makes it fast
// makes it steep), and on a steeper face gravity pulls harder along your line and the wave carries you more as you trim, so
// trimming also holds a share of the section's extra speed: up to SECTION_HOLD of it, by how steep the wall is at the curl
// (Raglan+: its ridge strength; a built wave: its shape past Raglan's wall, the steep section or the barrel). Pumping still
// makes the rest.
// (then 0.85, the user, 2026-11-22: more of a boost when the section speeds up; on Raglan+ trimming alone makes ~4 of 7
// sections, pumping all of them; 1.0 let trimming make nearly all, and pumping stopped mattering)
export const SECTION_HOLD = 0.85;
function sectionSteep() {
  if (!WAVE.ridges) return 0;
  const P = WAVE.ridges.profile;
  if (P && P[0].u != null) return Math.min(1, Math.max(0, shapeU(0) - 1)); // (built: 1 = Raglan's wall, 2+ = steep section / barrel)
  return ridgeAt(0);
}
// A Fun wave (src/builder/fun.js; the user, 2026-11-29: a minimum push on soft waves) pushes you on any face as a wall does: on a
// crumbly face too trimming holds SECTION_HOLD of the curl's speed above the wall's pace (in Real a crumbly wall the curl
// outruns, as Fun's takeoff at its comfortable pace did, is pumped through; trimming alone was caught by the whitewater).
export const holdPeel = () => {
  if (!WAVE.ridges) return PEEL_SPEED;
  const base = WAVE.peelSpeed * Math.sqrt(SIZE), steep = WAVE.built?.funApplied ? 1 : sectionSteep();
  return base + SECTION_HOLD * steep * Math.max(0, PEEL_SPEED - base);
};
const CURL_MAX = 25; // (m/s at size 1: builder loop.js CURL_MAX, Trestles' frameMax)
// The curl's speed with ridges: the wave's own peel (by size) x up to `ridges.fast` where the curl is on a full ridge.
// The curl advances by its speed, added up (never time x speed: anything varying the peel must integrate).
function stepRidges(dt) {
  if (WAVE.ridges.profile) { // (a built wave: the curl's speed from the stretch you marked)
    // The curl is the edge of the broken water, as on Trestles (open-barrel plan step 3, the user's option 1, 2026-11-23):
    // from where it is, on while the water just ahead has broken (breaksAtBuilt: the schedule less each spot's lead). With no
    // section that's the schedule itself, the profile's speed. A section breaking ahead peels back toward it; once its near
    // side meets the curl, the curl crosses the broken stretch (at up to CURL_MAX, catching up smoothly) and runs on along the
    // section's far side at its own pace: the tube you ride through is measured from it.
    RIDE.time += dt;
    RIDGE.at = ridgeAt(0);
    const t = RIDE.time;
    let f = RIDE.front;
    const h = SCHED_STEP, step = (x) => (Math.floor(x / h + 1e-9) + 1) * h; // (in the schedule's own steps: by whole metres its speed came in steps)
    for (let n = 0; n < 40000 && breaksAtBuilt(step(f)) <= t; n++) f = step(f);
    { const i = step(f) - h, a = breaksAtBuilt(i), b = breaksAtBuilt(i + h); if (b > a && t > a) f = Math.max(f, i + h * Math.min(1, (t - a) / (b - a))); }
    { const C = WAVE.built?.closeAt; if (C != null && !WAVE.ridges.loop) f = Math.min(f, Math.max(C, RIDE.front)); } // (a closeout's end: the curl stops where it closes out, everything past it breaking at once: earlyLead)
    RIDE.front = Math.max(RIDE.front, f);
    PEEL_SPEED = Math.min(CURL_MAX * Math.sqrt(SIZE), Math.max(0, (RIDE.front - RIDGE.c) / dt));
    RIDGE.c += PEEL_SPEED * dt;
    notePassed();
    if (WAVE.section && PEEL_SPEED > WAVE_SPEED / Math.tan(WAVE.section.closeout * Math.PI / 180)) RIDE.sectionT = RIDE.time; // (a section going: forgiving whitewater)
    if (!WAVE.ridges.loop && !RIDE.done && RIDGE.c >= WAVE.ridges.length) RIDE.done = { time: RIDE.time, c: RIDGE.c };
    // (a Fun ride ending in a shoulder, fun.js step 10: once the curl has stopped past the end of the stretch and the lip just behind
    // it has landed, the bottom of the lip caught up to a vertical curtain at the mouth (the user, 2026-12-02), the end of the barrel
    // collapses: barrelEndLead, endBall)
    { const B = WAVE.built, k = WAVE.sizeK || 1;
      if (B?.rideEnd != null && !RIDE.endBall && RIDGE.c >= B.rideEnd && (PEEL_SPEED < 0.5 || (B.rideStop != null && RIDGE.c >= B.rideStop)) && behindDist(-2 * k) / WAVE.phase.behind >= END_BALL_AT) // (the lip at the mouth reaching the water: then it collapses, before the landed lip hangs there as a white hook, test/end-shots.mjs)
        RIDE.endBall = { time: RIDE.time, x: RIDGE.c }; }
    SHAPE.ver++;
    return;
  }
  const base = WAVE.peelSpeed * Math.sqrt(SIZE);
  RIDGE.at = ridgeAt(0);
  PEEL_SPEED = base * (1 + (WAVE.ridges.fast - 1) * RIDGE.at);
  RIDE.time += dt;
  RIDGE.c += PEEL_SPEED * dt;
  notePassed();
  SHAPE.ver++; // (the shape at the curl changes as the ridges come through: caches keyed on it recompute)
}

export function stepRide(dt) {
  if (WAVE.ridges) return stepRidges(dt);
  if (!WAVE.bar) return;
  RIDE.time += dt;
  // The curl: from where it is, on along the right while the water there has broken (to the exact spot between map
  // points). Running into water that broke well before the curl got there = it met a section that broke ahead: closed.
  if (!RIDE.closed) {
    const m = RIDE.map, t = RIDE.time;
    let f = RIDE.front;
    for (let n = 0; n < 4000 && breaksAt(f + m.step) <= t; n++) {
      // (water just ahead that broke before the curl got here: a section that broke on its own and peeled back to meet it)
      if (f + m.step > RIDE.closeAt && breaksAt(f + m.step) < breaksAt(f) - 0.02 && breaksAt(f + m.step) < t - 0.2) { RIDE.closed = { time: t, c: f }; break; }
      f += m.step;
    }
    if (!RIDE.closed) {
      const a = breaksAt(f), b = breaksAt(f + m.step);
      if (b > a && t > a) f += m.step * Math.min(1, (t - a) / (b - a));
    }
    RIDE.front = Math.max(RIDE.front, f);
    // (maps with `end`, the Peak: past where the right stops breaking the curl slows to a stop (the map fades it out); the
    // wave is done once the curl gets there, and the ride ends `bar.fadeEnd` s later, rider.js checkHazards)
    if (m.end != null && !RIDE.done && RIDE.front >= m.end) RIDE.done = { time: t, c: RIDE.front };
    // (closing: water within 80 m ahead of the curl, past the closeout spot, has already broken: the inside, broken on its own, coming to meet it)
    if (!RIDE.closing) for (let d = 2 * m.step; d <= 80; d += m.step) if (RIDE.front + d > RIDE.closeAt && breaksAt(RIDE.front + d) < t) { RIDE.closing = true; break; }
  }
  // The frame follows the curl (at most `frameMax` m/s, so a stretch that goes at once is caught up
  // with smoothly); it stops when the inside closes out.
  const goal = RIDE.closed ? RIDE.c : RIDE.front;
  const v = Math.min(WAVE.bar.frameMax, Math.max(0, (goal - RIDE.c) / dt));
  RIDE.c += v * dt;
  if (v > (WAVE.bar.sectionSpeed ?? 12)) RIDE.sectionT = RIDE.time;
  PEEL_SPEED = v;
  applyBar();
}
// How this wave's ride ends, and when (the user, 2026-11-28: a countdown, saying whether it's a closeout or a weak
// shoulder): { kind: 'closeout' | 'shoulder', at: RIDE.time when the ride is over }, or null (a wave that peels on).
//  - a bar wave whose inside closes out (Trestles): the curl meets the inside where it closes out, at the time that spot
//    breaks, and the whitewater reaches you ~1.3 units of phase later (rider.js checkHazards);
//  - a bar map whose right just stops breaking (the Peak, `end`): the curl gets there, then `fadeEnd` s;
//  - a built full ride: the curl gets to the end of the stretch, then 3 s (a closeout's countdown to when it all breaks, `breaks`).
// At `at` the ride ends however you're riding (rider.js endChoice: dive under, jump off, or step off).
export const BUILT_END_AFTER = 3; // (s after the curl reaches the end of a built full ride)
// Is the end of the wave's countdown showing (main.js)? A backed-off shoulder's from the barrel's spit (waveEnd `from`), else
// the last 3.5 s. Going over the back while it shows is jumping off the back, not a wipeout (rider.js; the user, 2026-12-09).
export function endCountdown() {
  const end = waveEnd(), left = end ? end.at - RIDE.time : 0;
  return !!end && left > 0 && (end.from != null ? RIDE.time >= end.from : end.breaks != null ? RIDE.time >= end.breaks - 3.5 : left <= 3.5);
}
export function waveEnd() {
  if (WAVE.bar && RIDE.map) {
    if (Number.isFinite(RIDE.closeAt)) return { kind: 'closeout', at: (RIDE.closed ? RIDE.closed.time : breaksAt(RIDE.closeAt)) + 1.3 * WAVE.phaseTime };
    if (RIDE.map.end != null) return { kind: 'shoulder', at: (RIDE.done ? RIDE.done.time : breaksAt(RIDE.map.end)) + (WAVE.bar.fadeEnd ?? WAVE.bar.end) };
    return null;
  }
  if (WAVE.ridges?.profile && !WAVE.ridges.loop) {
    // (how the builder's wave ends, payload `end`; Fun's clean ending matches it, fun.js step 10: a shoulder backs off from the end
    // of the stretch (`rideEnd`), and the ride waits for the barrel behind to collapse, BARREL_END.delay)
    const B = WAVE.built, shoulder = B?.end !== 'closeout', endX = B?.rideEnd ?? B?.closeAt ?? WAVE.ridges.length; // (closeAt: Fun's closeout, all of it breaking as the curl gets there, fun.js)
    // (`from`: when the countdown shows, if not its last 3.5 s: a backed-off shoulder's from the barrel's end spitting, RIDE.endBall,
    // never before (the user, 2026-12-08: "needs to start sooner (but not before barrel spit)"; it came ~1.4 s after on Pipe))
    // (`breaks`: a closeout's countdown ends as it breaks, the curl at the end, where the rest of the wave goes at once; the ride
    // goes on BUILT_END_AFTER s for a hit into it. The user, 2026-12-10: the warning came too late, the whitewater breaking with
    // ~2.5 s still to count; "you need time to do a hit into the closeout")
    const backed = shoulder && B?.rideEnd != null, t0 = RIDE.done ? RIDE.done.time : curlTime(endX);
    return { kind: shoulder ? 'shoulder' : 'closeout', at: t0 + BUILT_END_AFTER + (backed ? BARREL_END.delay : 0), ...(shoulder ? {} : { breaks: t0 }),
      ...(backed ? { from: RIDE.endBall ? RIDE.endBall.time : Infinity } : {}) };
  }
  return null;
}
// (the time since the spot `xs` m ahead of the frame broke, in units of phase)
function barPhase(xs) { return (RIDE.time - breaksAt(RIDE.c + xs)) / WAVE.phaseTime; }

// Which way the wave peels in the world (`dir` in the wave definition): 1 toward +x (screen right from the
// beach: a left, for the surfer), -1 toward -x (a right). Everything about riding works along the wave, in the
// peel frame (xs ahead of the curl, t down the face, the camera's shots), whichever way it runs; toWorld places
// a peel-frame point or direction in the world (the sun, the surfer's body and stance stay real-world).
export const waveDir = () => (WAVE.dir < 0 ? -1 : 1);
export const toWorld = (v) => (WAVE.dir < 0 ? [-v[0], v[1], v[2]] : v);

// The shoulder's curve (plans/2026-11-30-builder-wave-detail.md step 3b; the user, 2026-11-30: "should that shift what the shoulder
// looks like from barrel mode as you look out? More curved versus more straight depending on ... the swell"): the swell bends
// around a reef, so the crest down the line turns (Haleiwa's ~10-15 deg over the 100 m ahead). The wave is ridden straight in its
// own frame and drawn bent: a map from the frame to the world, straight at the curl, the crest turning by phi(x) (the crest's
// heading at x less the curl's, positive toward the shore), fitted each frame to the crest's real shape (the payload's c0-c5) over BEND.x0-x1
// (and straight on beyond), its turn at most BEND.max and no tighter than BEND.rMin. A point (x, y, z) goes to the crest's bent
// line at x and z out along its normal; past BEND.zb from the crest only shifted (the far sea turned with it would fold over).
// Drawing only (the camera, the surfer and board, the water, spray): riding is untouched, and replays with it. The GPU's
// version (shaders.js bendP / bendV) must match: the same x0, x1, zb.
export const BEND = { on: 1, k: [0, 0, 0], x0: -100, x1: 200, zb: 60, max: 0.45, rMin: 120 }; // (x0-x1: where the crest is measured, rays.js CREST_AT; straight on beyond)
const bendC = (x) => Math.min(BEND.x1, Math.max(BEND.x0, x));
export function bendPhi(x) { const k = BEND.k, c = bendC(x); return c * (k[0] + c * (k[1] + c * k[2])); }
function bendCz(x) { const k = BEND.k, c = bendC(x); let z = c * c * (k[0] / 2 + c * (k[1] / 3 + c * k[2] / 4)); if (x !== c) z += (x - c) * Math.sin(bendPhi(c)); return z; }
const bent = () => BEND.k[0] !== 0 || BEND.k[1] !== 0 || BEND.k[2] !== 0;
export function bendPoint(p) {
  if (!bent()) return p;
  const f = bendPhi(p[0]), zc = Math.min(BEND.zb, Math.max(-BEND.zb, p[2]));
  return [p[0] - zc * Math.sin(f), p[1], bendCz(p[0]) + zc * Math.cos(f) + (p[2] - zc)];
}
export function bendVec(v, x) {
  if (!bent()) return v;
  const f = bendPhi(x), c = Math.cos(f), s = Math.sin(f);
  return [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c];
}
// (into the world: bent, then the right's mirror)
export const toWorldP = (p) => toWorld(bendPoint(p));
export const toWorldV = (v, x) => toWorld(bendVec(v, x));
// Each frame: the crest's shape around the curl where it is now (the payload's c0-c5: toward the shore of the straight line
// through the curl, at CREST_X m along the crest, from the builder's rays, rays.js CREST_AT), least squares for k with the line
// itself bz(x) = k1 x^2 / 2 + k2 x^3 / 3 + k3 x^4 / 4 (and straight at the curl), then scaled down to the limits.
export const CREST_X = [-100, -50, 25, 50, 100, 200];
export function updateBend() {
  const P = WAVE.built && WAVE.ridges?.profile;
  if (!BEND.on || !P || P[0].c0 == null) { BEND.k = [0, 0, 0]; return; }
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], r = [0, 0, 0];
  CREST_X.forEach((x, n) => {
    // (a reading missing either side of here (loop.js CREST_NONE) is left out: interpolated with one, it would be nonsense)
    const X = RIDGE.c, P0 = WAVE.ridges.profile, ds = P0.ds || (P0[1].s - P0[0].s), i = Math.min(P0.length - 2, Math.max(0, Math.floor(X / ds)));
    if (P0[i]['c' + n] <= -900 || P0[i + 1]['c' + n] <= -900) return;
    const y = profileAt('c' + n, X), f = [x * x / 2, x * x * x / 3, x * x * x * x / 4], w = 1 / (1 + Math.abs(x) / 100); // (nearer readings count more)
    for (let i = 0; i < 3; i++) { r[i] += w * f[i] * y; for (let j = 0; j < 3; j++) A[i][j] += w * f[i] * f[j]; }
  });
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(A); if (!(Math.abs(D) > 1e-30)) { BEND.k = [0, 0, 0]; return; }
  const k = [0, 1, 2].map((i) => det(A.map((row, a) => row.map((v, b) => (b === i ? r[a] : v)))) / D);
  BEND.k = k;
  let pm = 0, dm = 0;
  for (let x = BEND.x0; x <= BEND.x1; x += 5) { pm = Math.max(pm, Math.abs(bendPhi(x))); dm = Math.max(dm, Math.abs(k[0] + 2 * k[1] * x + 3 * k[2] * x * x)); }
  const sc = Math.min(1, BEND.max / Math.max(1e-9, pm), 1 / BEND.rMin / Math.max(1e-9, dm));
  BEND.k = k.map((v) => v * sc);
}

// Size of the wave being ridden, relative to the wave's normal size (sets
// bring bigger and smaller waves). Bigger waves peel a little faster.
export let SIZE = 1;
export function setWaveSize(k) {
  SIZE = k;
  SCALE = WAVE.scale * k;
  PEEL_SPEED = WAVE.peelSpeed * Math.sqrt(k);
  WAVE_SPEED = WAVE.waveSpeed * Math.sqrt(k);
  if (WAVE.bar) { PEEL_SPEED = 0; applyBar(); } // (the bar's map moves the curl; a set wave may have its own shapes)
  if (WAVE.ridges) PEEL_SPEED = WAVE.ridges.profile ? profileAt('peel', RIDGE.c) * Math.sqrt(k) : PEEL_SPEED * (1 + (WAVE.ridges.fast - 1) * ridgeAt(0));
}

// Sections: places along the wave that break differently for a while (a
// section ahead that closes out, or throws early). In the peel frame they
// are fixed to the reef/sandbar, so they move back toward the curl at the
// peel speed. Each: { x (peel frame), age, grow (s to fully break), width, target (phase) }.
export const SECTIONS = [];
export function stepSections(dt) {
  for (const sec of SECTIONS) { sec.x -= PEEL_SPEED * dt; sec.age += dt; }
  for (let i = SECTIONS.length - 1; i >= 0; i--) if (SECTIONS[i].x < -30) SECTIONS.splice(i, 1);
}
export const setWaveType = setWave; // old name

// Phase from distance to the peel point.
// The end of a Fun shoulder ride, once it has collapsed: the stopped curl, where broken water met the unbroken shoulder within ~1 m,
// stood there for good as a vertical edge, white against dark (the user, 2026-12-02: "smooth the final edge ... have it be more of a
// crumbly face once it spits and collapses"). From END_TAPER.delay s after the collapse, eased in over END_TAPER.ease s: across the
// mouth (+-half m x the wave's size) the phase goes from the whitewater's down to a crumble's (`crumble`, foam spilling at the top),
// which then fades into the clean shoulder over `ahead` x half further on; and the shape there eases to a soft, spilling one (`u`).
export const END_TAPER = { delay: 0.4, ease: 0.8, half: 5, ahead: 3, crumble: 0.35, u: 0.4 };
function endTaperAt(xs) {
  const EB = RIDE.endBall; if (!EB || !WAVE.built || WAVE.built.rideEnd == null) return null;
  const L = END_TAPER.half * (WAVE.sizeK || 1), m = EB.x - RIDGE.c, d = xs - m;
  if (!(d > -L && d < L + END_TAPER.ahead * L)) return null;
  const g = smooth(Math.min(1, Math.max(0, (RIDE.time - EB.time - END_TAPER.delay) / END_TAPER.ease)));
  return g > 0 ? { g, L, m, d } : null;
}
export function phaseAt(xs) {
  const T = endTaperAt(xs), s = phaseRaw(xs); if (!T) return s;
  const { g, L, m, d } = T, C = END_TAPER.crumble;
  const tgt = d < L ? C + (phaseRaw(m - L) - C) * smooth((L - d) / (2 * L)) : C + (s - C) * smooth((d - L) / (END_TAPER.ahead * L));
  return s + (tgt - s) * g;
}
// (the shape there: eased toward a soft, spilling one, from the mouth's back edge to the far end of the crumble)
function endTaperU(xs, u) {
  const T = endTaperAt(xs); if (!T) return u;
  const { g, L, d } = T, w = d < 0 ? smooth((d + L) / L) : d < L ? 1 : 1 - smooth((d - L) / (END_TAPER.ahead * L));
  return u + (END_TAPER.u - u) * w * g;
}
// (drawn, the end's taper is a blend of the shapes themselves, not a walk along the stage and shape scales: walked, the shoulder past
// the stopped curl went from Pipe's barrel set down through the steep-section sets (their faces stand further in) and its stage
// through the throwing ones, so the face moved in ~0.4 m and then out ~2.5 m within half a second, a wall moving in and out under a
// surfer tracking along it (the user, 2026-12-09). Now the water there is the untapered wave's (s0 on u0) blended point by point
// toward the crumble's (s1 on uT) by w: straight from one to the other. phaseAt and shapeU keep the tapered values for the rules
// (the barrel, the whitewater, the wall ahead). For the spot's own stage only: an explicit stage (a tube's height, 0.8) is as asked)
export function endTaperDraw(xs, s) {
  const T = endTaperAt(xs); if (!T || !(T.g > 0) || s !== phaseAt(xs)) return null;
  const { g, L, m, d } = T, C = END_TAPER.crumble, P = WAVE.ridges?.profile; if (!P || P[0].u == null) return null;
  const wsp = d < 0 ? smooth((d + L) / L) : d < L ? 1 : 1 - smooth((d - L) / (END_TAPER.ahead * L));
  const s1 = d < L ? C + (phaseRaw(m - L) - C) * smooth((L - d) / (2 * L)) : C;
  const u0 = shapeSet(Math.min((WAVE.shapes || SHAPES).length - 1, Math.max(0, profileAt('u', RIDGE.c + xs))));
  return { s0: phaseRaw(xs), u0, s1, uT: shapeSet(END_TAPER.u), w: g * wsp };
}
function phaseRaw(xs) {
  // (the rate changes smoothly through the curl: a sharp change there shows
  // as a crease in the wave)
  // (the other side of the peak (peakBoth): by its own curl, ahead of it as ahead of the ride's)
  const other = WAVE.built && RIDGE.c + xs < 0 && peakBoth(), xa = other ? otherCurl() - (RIDGE.c + xs) : xs;
  const k = smooth(Math.min(1, Math.max(0, (xa + 4) / 8)));
  let s;
  if (WAVE.bar) {
    s = barPhase(xs); // (a wave with a bar: the time since it broke there, from the simulation's break map)
  } else {
    const den = WAVE.phase.behind + (WAVE.phase.ahead - WAVE.phase.behind) * k;
    s = aheadFloor(xs, behindDist(xs) / den + earlyPhase(xs), den);
    // (a Fun closeout's end, fun.js closeAt: all of the wave past it breaks at once as the curl gets there, each spot at the
    // stage the water at the curl is (the user, 2026-12-08: "the remainder of the wave ... needs to turn to whitewater and be a similar
    // size"); before that it stands up with it. A lead from where it closes (earlyLead) didn't do: ahead of the curl the time to it
    // and a lead go into phase at different rates, so far spots broke early, and as old whitewater, small)
    const C = WAVE.built?.closeAt;
    if (C != null && RIDGE.c + xs > C && !WAVE.ridges.loop) s = Math.max(s, (RIDE.time - curlTime(C)) * WAVE.peelSpeed * Math.sqrt(SIZE) / WAVE.phase.behind);
  }
  if (s > 0 && WAVE.built) s = curtainPhase(xs, s); // (the end of a Fun shoulder ride: the lip's last metres a curtain, below)
  if (s > 0 && WAVE.built) s += barrelEndLead(RIDGE.c + xs, s); // (a barrel's end collapses: below)
  if (s > COLLAPSE[0] - 0.2 && WAVE.built) s = collapsePhase(xs, s); // (a barrel takes its lip's fall to collapse: below)
  // Optionally the broken wave behind lasts longer: past phase `farFrom` it
  // changes `behindFar` m per phase instead of `behind`, eased in smoothly
  // over ±0.3 so there's no crease.
  const far = WAVE.phase.behindFar;
  if (far && s > WAVE.phase.farFrom - 0.3) {
    const e = s - WAVE.phase.farFrom, w = 0.3, g = e >= w ? e : ((e + w) * (e + w)) / (4 * w);
    s -= (1 - WAVE.phase.behind / far) * g;
  }
  for (const sec of SECTIONS) {
    const d = (xs - sec.x) / sec.width;
    const profile = sec.kind === 'throw' ? Math.exp(-d * d) : Math.exp(-(d * d) * d * d); // a peak that throws / a flat-topped closeout
    const ramp = smooth(Math.min(1, Math.max(0, sec.age / sec.grow)));
    const k = profile * ramp;
    if (k > 1e-3 && sec.target > s) s += (sec.target - s) * k;
  }
  if (WAVE.built) s = wallAheadPhase(xs, s, xa); // (a built break's wall ahead holds the swell's stage: below)
  if (_held) return s; // (swellTall: the stage as held, before the swell's cap)
  return WAVE.built && RIDE.time < 0 && RIDE.swell && !WAVE.bar ? swellCap(s) : s; // (RIDE.swell: you're paddling in, rider.js resetRider; a shoulder takeoff's lead-in as ever)
}
// The swell further out (the user, 2026-12-09: "a spot where even paddling full speed you can't catch because the wave isn't steep
// enough yet"). Before the peak breaks (a deep takeoff's lead and paddle-in, RIDE.time < 0) no spot of the wave is further along
// than the time left until it breaks allows: at the wave's own pace, the stage the peak itself is at (the pace: below). Further out it goes back through its own earlier stages, smaller and gentler (Pipe: ~1 m and 8 deg 4.3 s before
// it throws, ~3 m and 37 deg at 2.3 s), and grows into the wave as it comes in. Over the wave's height on its way in (approachRatio,
// the hold below): the wave out the back about half its breakers' height, not the ~70% the builder's height model gives, drawn as
// that tall a breaking shape, 44 deg steep 130 m out. Eased (soft min) so the cap never creases; nothing once it breaks.
// (at what pace: the peak's shape spaced out toward the shore as it is along the wave, WAVE.phase.ahead m a stage, crossed at the
// wave's speed coming in over the reef there (the builder's c), not the curl's along it: Pipe ~0.69 stages a second, its catchable
// shape ~2 s before it throws (at the peel speed, 0.84, ~1.7 s: caught too late to make the drop, the user, 2026-12-09). One pace the
// length of the wave: blended through the curl as the phase is, the peak sagged lower than the swell either side)
// (and as tall as the wave the builder's height model holds there (the user, 2026-12-09: the swell out the back is ~70% of the
// breakers, the reef's own simulation; the cap's earlier stages alone were ~25% as you took the board): the capped stage's own
// gentle shape, stood taller (heights only, as ballFor) by the held stage's height over its own, eased to 1 as the cap lets go)
let _held = false;
const _hA = new Float64Array(NP * 2), _hB = new Float64Array(NP * 2);
function shapeHeight(xs, st) {
  const u = shapeSet(shapeU(xs)), i = Math.min(SHAPES.length - 2, Math.floor(u)), w = setMix(u, i);
  kfPoints(SHAPES[i], st, _hA, 1); if (w > 1e-4) { kfPoints(SHAPES[i + 1], st, _hB, 1); for (let q = 0; q < NP * 2; q++) _hA[q] += (_hB[q] - _hA[q]) * w; }
  let lo = Infinity, hi = -Infinity; for (let q = 1; q < NP * 2; q += 2) { lo = Math.min(lo, _hA[q]); hi = Math.max(hi, _hA[q]); }
  return hi - lo;
}
// (swellTall and swellWide remembered for the moment, exactly: a surface point asks for them at every t, ~60 times a paddle step at
// one xs, and the GPU's slices twice each (ballFor, controlPoints), each ~8 shape evaluations; Pipe's paddle-in ran ~55 ms of JS a
// frame on the user's Mac, 2026-12-09. Keyed by the moment (the ride clock and the ridge, the shapes' version, the scale, the wave),
// so a step, a new wave, or leadDrift's run and restore can't read a stale one)
let _swKey = null; const _swTall = new Map(), _swWide = new Map(), _foot0 = new Map(); let _footKey = null;
function swellMemo() {
  const k = `${RIDE.time}|${RIDE.seq}|${RIDGE.c}|${SHAPE.ver}|${SCALE}|${WAVE.id}|${SIZE}`;
  if (k !== _swKey) { _swKey = k; _swTall.clear(); _swWide.clear(); }
  const fk = `${RIDE.seq}|${SHAPE.ver}|${SCALE}|${WAVE.id}|${SIZE}`;
  if (fk !== _footKey) { _footKey = fk; _foot0.clear(); }
}
function swellTall(xs, s) {
  if (!(WAVE.built && RIDE.swell && RIDE.time < 0) || WAVE.bar || !WAVE.ridges || SHAPES.length < 2) return 1;
  swellMemo(); const key = xs * 1e6 + s; // (exact: xs and s are both kept below, a Map of keys hit only by equal pairs)
  const m = _swTall.get(key); if (m && m[0] === xs && m[1] === s) return m[2];
  const v = swellTall0(xs, s); _swTall.set(key, [xs, s, v]); return v;
}
function swellTall0(xs, s) {
  _held = true; let sh; try { sh = phaseRaw(xs); } finally { _held = false; }
  if (!(sh > s + 1e-4)) return 1;
  return Math.min(6, Math.max(1, shapeHeight(xs, sh) / Math.max(0.05, shapeHeight(xs, s))));
}
// (and as much wider, all of it, flats and all: a taller swell is a longer one, so no steeper than its own shape (the user,
// 2026-12-09). The lean (leanAt) can't: it widens about the crest and hands back to the flats beyond, which folds past ~2.4x; one
// stretch across the whole cross-section can't fold, its points all still well inside the mesh's fixed edges (FAR). Drawn and
// ridden alike: controlPoints, and the GPU's slices (mesh.js slicePhases 15, shaders.js surfacePoint))
// (but no faster than a swell steepens: its crest outruns its foot, sqrt(g (h + H)) - sqrt(g h), h the depth a breaker H stands in
// (H / 0.78): Pipe ~2.2 m/s, so its front (crest to foot) shortens that fast and no faster: at most as long as the formed wave's
// and that x the time left. Eased off by the height alone, its front came in at ~24 m/s, faster than the swell itself, and
// pulled away from you lying in the water; 2026-12-09)
let _swRef = null;
const footZ = (xs, st) => { // (the front's length, crest (z 0) out to the foot (TROUGH), of the shape at stage st here, unstretched)
  const u = shapeSet(shapeU(xs)), i = Math.min(SHAPES.length - 2, Math.floor(u)), w = setMix(u, i);
  kfPoints(SHAPES[i], st, _hA, SCALE); let z = _hA[I.TROUGH * 2];
  if (w > 1e-4) { kfPoints(SHAPES[i + 1], st, _hB, SCALE); z += (_hB[I.TROUGH * 2] - z) * w; }
  return Math.max(1, z);
};
export const swellWide = (xs, s) => {
  const tall = swellTall(xs, s); if (tall === 1) return 1;
  const key = xs * 1e6 + s, m = _swWide.get(key); if (m && m[0] === xs && m[1] === s) return m[2];
  const v = swellWide0(xs, s, tall); _swWide.set(key, [xs, s, v]); return v;
};
const swellWide0 = (xs, s, tall) => {
  if (!_swRef || _swRef.seq !== RIDE.seq || _swRef.scale !== SCALE || _swRef.ver !== SHAPE.ver) {
    const H = Math.max(0.5, (WAVE.built?.H || 2) * SIZE), h = H / 0.78;
    _swRef = { seq: RIDE.seq, scale: SCALE, ver: SHAPE.ver, dC: Math.sqrt(9.81 * (h + H)) - Math.sqrt(9.81 * h) };
  }
  // (its front as long as the formed wave's here and what it will lose at dC m/s in the time left, no longer)
  let f0 = _foot0.get(xs); if (f0 === undefined) { f0 = footZ(xs, 0); _foot0.set(xs, f0); } // (the formed wave's front: no clock in it)
  return Math.max(1, Math.min(tall, (f0 + _swRef.dC * -RIDE.time) / footZ(xs, s)));
};
// (and never back past the stage where its own shape is a sixth of its height as it throws (swellFloor): the earliest stages
// are near flat, and stood taller (swellTall, up to 6x) they came to nothing; the swell out the back as tall as the builder says)
let _flRef = null;
function swellFloor() {
  if (_flRef && _flRef.seq === RIDE.seq && _flRef.ver === SHAPE.ver) return _flRef.s;
  const H0 = shapeHeight(0, 0); let st = 0;
  while (st > -14 && shapeHeight(0, st - 0.05) >= H0 / 6) st -= 0.05;
  _flRef = { seq: RIDE.seq, ver: SHAPE.ver, s: st }; return st;
}
function swellCap(s) {
  const c = WAVE.ridges?.profile?.[0]?.c != null ? profileAt('c', RIDGE.c) : WAVE.peelSpeed;
  const cap = Math.max(swellFloor(), RIDE.time * Math.max(0.5, c) * Math.sqrt(SIZE) / WAVE.phase.ahead), W2 = 0.15, g = s - cap;
  return g <= -W2 ? s : g >= W2 ? cap : s - (g + W2) * (g + W2) / (4 * W2);
}

const smooth = (f) => f * f * (3 - 2 * f);
// (how far from shape set i toward i + 1 at u on the shape scale: eased, controlPoints)
export const setMix = (u, i) => smooth(Math.min(1, Math.max(0, u - i)));
// The wall ahead of a slowing curl (built waves): ahead of the curl a spot's stage is the time until the curl gets there, so as the
// curl slowed into the end of Pipe's ride (11.7 m/s down to ~1) the wall went from the tube's mouth to the shoulder's stage within
// 1-2 m (8 m at full pace): the face bent out into the tube and sharply back away at the mouth (the user, 2026-12-02: "too much of a
// bend outward into the tube and then back away right at the end of the tube"). Ahead of the curl the stage never falls away along
// the wave faster than at the wave's own pace (-xs m, less AHEAD_SOFT, in phase over `den`), eased in over 2 x AHEAD_SOFT m so
// there's no crease, and exactly as before wherever the curl keeps up the pace. On the whole phase, the lead of a section breaking
// ahead included: a floor on the time alone let a section past the end of Haleiwa's stretch, which the curl never reaches, break
// (test/built-end.mjs).
const AHEAD_SOFT = 0.5;
function aheadFloor(xs, s, den) {
  if (!(xs > 0) || !WAVE.ridges?.profile) return s;
  // (from the curl's own stage: 0 once it breaks; before (a deep takeoff's lead, TAKEOFF_LEAD) it's still standing up, that long
  // before it breaks, and measured from 0 the floor stood the water a metre ahead of it at stage -0.1, a face about to throw)
  const s0 = RIDE.time < 0 ? RIDE.time * WAVE.peelSpeed * Math.sqrt(SIZE) / den : 0;
  const W2 = AHEAD_SOFT / den, f = s0 - xs / den, g = s - f; // (g < 0: the stage falls away faster than at the wave's pace here)
  return g >= 0 ? s : g <= -2 * W2 ? f - W2 : s + g * g / (4 * W2);
}

// A barrel collapses as fast as its lip falls (the user, 2026-11-30: behind Haleiwa's curl "an edge that runs from the wave out into
// the flats"): from the lip landing (phase COLLAPSE[0]) to the wall of whitewater standing (COLLAPSE[1], built.js KF_TUBE withBore's
// from / collapse) takes the time the lip takes to come down from the wave's height, sqrt(2 H / g), ~0.8 s on a 3 m wave. At a built
// wave's own pace a phase unit is `behind` / its peel speed: Haleiwa's collapse was over in ~0.25 s, within 1-2 m along the wave, the
// wall's side standing up out of the flats beside the thrown curtain (Pipe's, slowed from 1.3 by its behindFar, ~0.8 s over ~9 m).
// So through those stages phase goes at q = that time / the fall's (at most 1), by how much of a tube the shape has there; eased in
// and out over +-COLLAPSE_EASE (its rate a smooth step down and back: no crease), every later stage that much later.
const COLLAPSE = [1.3, 1.65], COLLAPSE_EASE = 0.1;
const _rampInt = (s, c, w) => { const u = (s - (c - w)) / (2 * w); return u <= 0 ? 0 : u < 1 ? 2 * w * (u * u * u - u * u * u * u / 2) : w + (s - (c + w)); }; // (the integral of a smooth step from c - w to c + w)
function collapsePhase(xs, s) {
  const tube = Math.min(1, Math.max(0, shapeU(xs) - 2)); if (!(tube > 0)) return s;
  const v = Math.max(0.5, WAVE.peelSpeed * Math.sqrt(SIZE)), H = Math.max(0.3, (profileAt('H', RIDGE.c + xs) || 2) * SIZE);
  const tNow = (COLLAPSE[1] - COLLAPSE[0]) * WAVE.phase.behind / v, tFall = Math.sqrt(2 * H / 9.81);
  const q = 1 - (1 - Math.min(1, tNow / tFall)) * tube; if (!(q < 0.999)) return s;
  const a = COLLAPSE[0], L = (COLLAPSE[1] - COLLAPSE[0]) / q, w = COLLAPSE_EASE;
  return s - (1 - q) * (_rampInt(s, a, w) - _rampInt(s, a + L, w));
}

// Where a barrel ends along the reef (the user, 2026-11-30: from barrel to more crumbly "it looks like the lip goes in reverse";
// make it collapse into a big whitewater ball). Along a stretch where the shape scale falls from the barrel (u 3) toward the
// section (2), each spot's shape is a smaller half-barrel, its thrown lip tucked in under the crest (wave.js withHalfTubes), so
// as the curl runs down it the lip seen at the curl shrinks back into the wave. A barrel that's losing its reef doesn't shrink,
// it closes: so there each spot, once the curl has passed, goes through its stages faster by how much of the barrel behind it
// it has lost (g, 0-1: the tube in the shape the stretch fell from (uTop) less its own, tube = u - 2 within 0-1), the lip landing
// right behind the curl, white water where the shrinking lips were. Its stages jump ahead by up to `lead` x g' (g' = g eased in,
// full from `full`) over the first `rise` of phase (the lip landing ~`rise` after the curl has passed), then it holds there as
// whitewater, its stages going at half pace or slower until it's back in step (the ahead easing off over `back` x lead of phase):
// the collapse lasts, a big ball of whitewater, rather than racing on through the whitewater's stages. Past the stretch, where the
// shape holds, the tube it had eases down to its own over `fade` m (x the wave's size), so it eases off along the wave. Phase, so the wave drawn
// and ridden agree, and the foam, the spray where the lip lands (built.js lipImpact) and the tube's own collapse rules follow it.
// (`delay` s: no collapse until the curl has passed a spot by this long, the user, 2026-12-02: time to get out of the barrel before
// it goes; it collapsed ~0.3 of a phase after the curl, as the curl passed, with you still in it)
export const FUN_END_BALL = 25; // (m, x the wave's size: fun.js endBall, the end of a shoulder ride's barrel that collapses)
export const BARREL_END = { lead: 1.3, rise: 0.3, hold: 1.6, back: 2.5, full: 0.6, fade: 8, dx: 0.5, ball: 0.35, blur: 4, delay: 3 };
// The barrel's spit (the user, 2026-12-02): a barrel collapsing from the inside out toward its mouth blasts the air it held out of
// the mouth. Here: once a barrel's end collapses (BARREL_END.delay s after the curl), as the collapse front reaches the spot where
// the barrel lost its reef (g rising along the reef), and only if the mouth is open there (no closing section: a barrel that
// pinches at its end has nothing to spit). And only the heaviest barrels: breaking hardest (xi, full from 2.1, none from 1.9: Pipe
// ~2.1, Haleiwa's ~1.86) over a steep reef (its steepest seabed within 30 m seaward, `st`: full from 1:8). Returns
// { level 0-1, xs: the mouth, m ahead of the curl (behind it: < 0) } or null. main.js turns it into a blast.
const sm01 = (a, b, x) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));
export function spitNow() {
  if (!WAVE.built || !WAVE.tubeScale || !WAVE.ridges?.profile) return null;
  const heavyAt = (x) => sm01(1.9, 2.1, profileAt('xi', x) || 0) * sm01(1 / 12, 1 / 8, profileAt('st', x) || 0);
  // (a Fun shoulder ride's end: as the collapse reaches the mouth, where the curl stopped, barrelEndLead)
  if (RIDE.endBall) {
    const E = RIDE.endBall, EB = endBallSpan(E.x - 2 * (WAVE.sizeK || 1)); if (!EB) return null;
    const mouth = E.x - 2 * EB.k, at = E.time + (mouth - EB.x0) / (END_BALL_RUN * EB.k);
    if (RIDE.time < at || RIDE.time > at + 0.25) return null;
    const h = heavyAt(mouth); return h > 0 ? { level: h, xs: mouth - RIDGE.c } : null;
  }
  const k = WAVE.sizeK || 1; let X = RIDGE.c; // (the spot the curl passed `delay` s ago, by its schedule: it may have stopped since)
  for (let i = 0; i < 400 && X > 0 && curlTime(X) > RIDE.time - BARREL_END.delay; i++) X -= 0.5;
  const d = RIDGE.c - X;
  if (endBallSpan(X)) return null; // (the end of a Fun shoulder ride: above, once the lip at the mouth has landed)
  const rise = barrelEndAt(X) - barrelEndAt(X - 3 * k); if (!(rise > 0.01)) return null;
  if ((profileAt('e', X) || 0) > 0.05 || (profileAt('e', X + 6 * k) || 0) > 0.05) return null; // (pinched: the end closes at the mouth)
  const heavy = heavyAt(X);
  return heavy > 0 ? { level: heavy * Math.min(1, rise * 4), xs: -d } : null;
}
// (how far ahead in its stages a spot `s` after the curl passed is drawn and ridden, at X along the reef)
// (the end of a Fun shoulder ride's barrel: the last FUN_END_BALL m before `rideEnd` (x the wave's size), to where the curl stopped)
function endBallSpan(X) {
  const RE = WAVE.built?.rideEnd; if (RE == null || WAVE.ridges?.loop) return null;
  const k = WAVE.sizeK || 1, x0 = RE - FUN_END_BALL * k;
  return X >= x0 && X <= (RIDE.endBall ? RIDE.endBall.x - 0.5 : RE + 4 * k) ? { x0, k } : null; // (behind the stopped curl only: the shoulder ahead stays unbroken)
}
// (the end span's look, eased out across its far end, END_EDGE m (x the wave's size) either side: e 1 inside, 0 past it. Cut off
// there, the slumped end stood ~1.5 m below the barrel-end ball just ahead of it, a cliff in the whitewater beside the stopped curl
// (the user, 2026-12-08, Pipe's end); endBallSpan itself, for riding through it, keeps its edge)
const END_EDGE = 1.5;
function endBallEdge(X) {
  const RE = WAVE.built?.rideEnd; if (RE == null || WAVE.ridges?.loop) return null;
  const k = WAVE.sizeK || 1, x0 = RE - FUN_END_BALL * k; if (X < x0) return null;
  const x1 = RIDE.endBall ? RIDE.endBall.x - 0.5 : RE + 4 * k, B = END_EDGE * k, e = smooth(Math.min(1, Math.max(0, (x1 + B - X) / (2 * B))));
  return e > 0 ? { x0, k, e } : null;
}
// (the end of a Fun shoulder ride, behind the curl once it has slowed into its stop: the lip there lands and stays down, the
// whitewater you can ride through (the user, 2026-12-02: "the lip needs to stay down and just turn white and whitewater as the
// curl moves across ... you can ride through it"; rider.js checkHazards)
export const rideThroughEnd = (xs) => WAVE.built?.rideEnd != null && !WAVE.ridges?.loop && RIDGE.c >= WAVE.built.rideEnd - 2 * (WAVE.sizeK || 1) && xs <= 0 && !!endBallSpan(RIDGE.c + xs);
const END_BALL_AT = 0.75; // (the phase the lip just behind the stopped curl has reached when the end collapses: it has come down to the water)
// The curtain (the user, 2026-12-02, option B: "the bottom of the lip catches up to a vertical line, then it collapses"): at the end of
// a Fun shoulder ride, once the curl has slowed into its stop (past `rideEnd`) and until the end collapses (RIDE.endBall), the lip's
// last CURTAIN.len m (x the wave's size) behind the curl pour down from the crest to the water: their stage ramps from just breaking
// at the curl to the lip landed (LIP_LANDS) that far back, a sheet arcing down at the mouth. Stopped, every spot just behind the curl
// had aged to landed, a full lip ending in a flat cut, end-on a slab. Its foam held off (curtainFoam: see-through water, white only
// where it lands, shaders.js) until the collapse.
export const CURTAIN = { len: 4, foam: 0.15, back: 0.35, ease: 2 };
const curtainOn = () => WAVE.built?.rideEnd != null && !WAVE.ridges?.loop && RIDGE.c >= WAVE.built.rideEnd && !RIDE.endBall;
// (only water that breaks past `rideEnd`, eased in over CURTAIN.ease m: the open barrel's lip behind it, already thrown and landing,
// carries on as it was. Taking it too pulled the landing lip back up into a dark sheet as the curl passed `rideEnd`, between the
// open barrel and the end, and you couldn't ride through: "connect with the open barrel so you ride through it", the user)
const curtainIn = (xs) => smooth(Math.min(1, Math.max(0, (RIDGE.c + xs - WAVE.built.rideEnd) / (CURTAIN.ease * (WAVE.sizeK || 1)))));
function curtainPhase(xs, s) {
  if (!(xs <= 0) || !curtainOn()) return s;
  const L = CURTAIN.len * (WAVE.sizeK || 1); if (-xs >= L) return s;
  const w = curtainIn(xs); if (!(w > 0)) return s;
  const cap = LIP_LANDS * (-xs / L); return s > cap ? s + (cap - s) * w : s;
}
// (how much of its foam a spot shows, 0-1: the curtain's held off until the end collapses, then back over CURTAIN.back s)
export function curtainFoam(xs) {
  const B = WAVE.built; if (B?.rideEnd == null || WAVE.ridges?.loop || !endBallSpan(RIDGE.c + xs)) return 1;
  if (RIDGE.c < B.rideEnd) return 1;
  const L = CURTAIN.len * (WAVE.sizeK || 1), d = -xs; if (!(d >= 0)) return 1;
  const only = 1 - smooth(Math.min(1, Math.max(0, (d - L) / L))); // (the curtain's own metres, eased off over as many again: the rest of the barrel's whitewater as ever)
  if (!(only > 0)) return 1;
  const held = !RIDE.endBall ? CURTAIN.foam : CURTAIN.foam + (1 - CURTAIN.foam) * smooth(Math.min(1, (RIDE.time - RIDE.endBall.time) / CURTAIN.back));
  return 1 + (held - 1) * only * curtainIn(xs);
}
const END_BALL_LEAD = 2.5; // (stages of phase the end of a shoulder ride's barrel jumps on as it collapses: below)
const END_BALL_RUN = 120; // (m/s, x the wave's size: how fast the collapse runs from deep in the barrel out to the mouth)
function barrelEndLead(X, s) {
  const g = barrelEndAt(X); if (!(g > 0)) return 0;
  const EB = endBallSpan(X);
  if (EB) { // (once the lip at the mouth has landed: from the inside out, each spot as the collapse reaches it; not by the 3 s)
    if (!RIDE.endBall) return 0;
    s = (RIDE.time - RIDE.endBall.time - (X - EB.x0) / (END_BALL_RUN * EB.k)) * WAVE.peelSpeed * Math.sqrt(SIZE) / WAVE.phase.behind; if (!(s > 0)) return 0;
    // (a bigger jump than a mid-ride barrel end's, END_BALL_LEAD: by `lead` (1.3) the mouth landed in the stages where its landed lip
    // still hangs as a curtain, drawn as foam: a white hook at the mouth for ~1 s, "weird barrel", the user, 2026-12-02,
    // test/end-shots.mjs from out in front. Through to the foam pile)
    const B = BARREL_END, d = END_BALL_LEAD * smooth(Math.min(1, g / B.full));
    return d * smooth(Math.min(1, s / B.rise)) * (1 - smooth(Math.min(1, Math.max(0, (s - B.hold) / (B.back * END_BALL_LEAD)))));
  }
  s -= BARREL_END.delay * WAVE.peelSpeed * Math.sqrt(SIZE) / WAVE.phase.behind; if (!(s > 0)) return 0; // (phase is the time since the spot broke x the wave's base pace / phase.behind, behindDist: `delay` s of it. Not the curl's speed now: stopped at the end, that made the delay ~0)
  const B = BARREL_END, d = B.lead * smooth(Math.min(1, g / B.full));
  const up = smooth(Math.min(1, s / B.rise)), down = 1 - smooth(Math.min(1, Math.max(0, (s - B.hold) / (B.back * B.lead))));
  return d * up * down; // (the way back down at most 1.5 / back of the phase's own rate: it never runs backward)
}
let _be = null;
const tubeOfU = (u) => Math.min(1, Math.max(0, u - 2));
function barrelEndAt(X) {
  const R = WAVE.ridges; if (!WAVE.tubeScale || !R?.profile || R.profile[0].u == null) return 0;
  const kz = WAVE.sizeK || 1, dx = BARREL_END.dx;
  if (!_be || _be.P !== R.profile || _be.k !== kz || _be.fade !== BARREL_END.fade || _be.blur !== BARREL_END.blur) {
    // (a pass along the reef, every dx m; a loop goes round twice, its second lap read, so its seam carries over)
    const L = R.length, n = Math.ceil((R.loop ? 2 * L : L + 120) / dx) + 1, g = new Float32Array(n), top = Math.min((WAVE.shapes || SHAPES).length - 1, 3);
    const uAt = (x) => Math.min(top, Math.max(0, profileAt('u', x)));
    // (eased in the tube, not in u: easing u's top down toward a shape well below the section (u 1) used up half the way before
    // the tube began to go, the ball gone in ~3 m where Haleiwa's takes ~10)
    let prev = uAt(0), tTop = tubeOfU(prev);
    for (let i = 0; i < n; i++) {
      const u = uAt(i * dx), t = tubeOfU(u);
      if (!(u < prev - 1e-6)) tTop = Math.max(t, tTop - (tTop - t) * dx / (BARREL_END.fade * kz)); // (falling: the top holds; else it eases down)
      else tTop = Math.max(tTop, t);
      g[i] = Math.max(0, tTop - t); prev = u;
    }
    // (a Fun ride ending in a shoulder, fun.js step 10: the curl stops at the end of the stretch, `rideEnd`, and the last `endBall`
    // m of its barrel collapse as a barrel's end does, ramping in toward the mouth, so it goes from the inside out)
    const RE = WAVE.built?.rideEnd;
    if (RE != null && !R.loop) { const len = FUN_END_BALL * kz; for (let i = 0; i < n; i++) { const x = i * dx; if (x > RE + 2 * kz) break; g[i] = Math.max(g[i], tubeOfU(uAt(x)) * smooth(Math.min(1, Math.max(0, (x - (RE - len)) / len)))); } }
    // (then smoothed along the reef, two passes of a running mean BARREL_END.blur m (x the wave's size) wide: where the shape stops
    // falling, the top started easing down at once, and where a shape crossed a tube's ends (u 2, 3) g turned a corner, a crease
    // in the water across the flats behind the curl (the user, 2026-12-01, "for all transitions like this"))
    const r = Math.max(1, Math.round(BARREL_END.blur * kz / 2 / dx)), tmp = new Float32Array(n);
    for (let pass = 0; pass < 2; pass++) {
      tmp.set(g); const at = (i) => tmp[Math.min(n - 1, Math.max(0, i))];
      let acc = 0; for (let i = -r; i <= r; i++) acc += at(i);
      for (let i = 0; i < n; i++) { g[i] = acc / (2 * r + 1); acc += at(i + r + 1) - at(i - r); }
    }
    _be = { P: R.profile, k: kz, fade: BARREL_END.fade, blur: BARREL_END.blur, g, L, loop: R.loop };
  }
  const B = _be;
  let x = X; if (B.loop) x = B.L + (((X % B.L) + B.L) % B.L);
  const u = x / dx; if (u <= 0) return B.g[0];
  const i = Math.min(B.g.length - 2, Math.floor(u)), f = Math.min(1, u - i);
  return B.g[i] + (B.g[i + 1] - B.g[i]) * f;
}
export const barrelEnd = (xs) => (WAVE.built ? barrelEndAt(RIDGE.c + xs) : 0); // (for built.js: how much of a barrel's end this spot is)
// (how far ahead in its stages a barrel's end puts this spot at most, in phase: rider.js lets the barrel go there)
// (the end of a Fun shoulder ride's barrel only once it collapses, RIDE.endBall: before, its whole last ~37 m counted, and you were put
// out of the barrel (and the barrel camera off) through the final section, the user, 2026-12-02: "barrel cam gets turned off for the
// final section but needs to stay on")
export const barrelEndLeadMax = (xs) => { const g = barrelEnd(xs); if (!(g > 0) || (!RIDE.endBall && endBallSpan(RIDGE.c + xs))) return 0; return BARREL_END.lead * smooth(Math.min(1, g / BARREL_END.full)); };

// The wall ahead of the curl on a built break (the user, 2026-11-26, from inside a barrel: the wall ahead fell away, half as
// tall 30 m down the line). Ahead of the curl the wave is drawn as earlier stages of its break, and those go back to a small
// generic swell; on a reef the wall ahead is the same swell still coming in along it. So ahead of the curl a built break is never
// drawn at a stage earlier than the one where it first stands as tall as the incoming swell (the builder's swell against its
// breaker, swell.H / H, at most 0.95, of its height at the curl): it holds that stage, its own shape, unstretched (scaling the
// earlier stages up to it blew a gentle swell up nearly 5x, tall and wide, an odd shoulder on the horizon, the user, same day).
// Held with a soft max (no corner). The shoulder then tapers off gradually (the user, 2026-11-29: the shoulder dropped off
// wonkily fast, "definitely the one that doesn't have the weird bump"; it was let go between 60 and 120 m, straight back to
// stages that are flat, and a barrel's earlier stages fall to the swell's height within ~20 m, a step down the line): the height
// it holds eases from SHOULDER_NEAR of its height at the curl down to the swell's over SHOULDER_EASE m, and from SHOULDER_FROM m
// ahead on down to nothing over SHOULDER_LEN m, each spot drawn at the stage that stands that tall (or its own stage, if that's
// taller: near the curl of an open-faced wave its own stages stand taller anyway; on a barrel the wall ahead now stands tall,
// so you can race further ahead of a closing section). In phaseAt, so the wave drawn and the wave ridden agree. Built breaks
// only (they have a swell; one without, an old link, holds SHOULDER_NO_SWELL, a typical one).
export const SHOULDER_NEAR = 0.85, SHOULDER_EASE = 100, SHOULDER_FROM = 60, SHOULDER_LEN = 180, SHOULDER_NO_SWELL = 0.5;
const _crest0 = new WeakMap(), _w0 = new Float64Array(NP * 2), _hold = new WeakMap();
// (heights to the top of the water, the highest point: on a barrel's stages that's the lip, above the crest point, and the
// crest point alone held the wall ahead short of the shape drawn, ~0.1 m mid barrel-to-section)
const topOf = (p) => { let m = -Infinity; for (let q = 0; q < NP; q++) m = Math.max(m, p[q * 2 + 1]); return m - p[I.TROUGH * 2 + 1]; };
function crestAtCurl(KF) { let c = _crest0.get(KF); if (c == null) { kfPoints(KF, 0, _w0, 1, true); c = topOf(_w0); _crest0.set(KF, c); } return c; }
const _ws = new Float64Array(NP * 2);
function stageHeight(KF, s) { kfPoints(KF, s, _ws, 1, true); return topOf(_ws); }
// (the earliest stage, going back from the curl, at which a shape still stands `ratio` of its height at the curl: from a table
// of the lowest it has stood going back, every HOLD_STEP of phase to its first keyframe, made once per shape. Between two shape
// sets (u part way, wave.js shapeSet), the stage is found on the blend itself, its heights and its height at the curl blended as
// its points are: averaging the two sets' own stages instead (the user, 2026-11-30: a bump just ahead of the curl at Haleiwa's
// start, where its barrel hands over to the steep section) drew the blend at a stage where the barrel, which stands up late,
// was still small: the wall sagged ~0.2 m mid-handover and stood up again past it.)
const HOLD_STEP = 0.02;
function holdTable(KF) {
  let T = _hold.get(KF);
  if (!T) {
    const n = Math.ceil(-KF[0].s / HOLD_STEP) + 1, lo = new Float64Array(n); let m = Infinity;
    for (let j = 0; j < n; j++) { m = Math.min(m, stageHeight(KF, -j * HOLD_STEP)); lo[j] = m; }
    _hold.set(KF, (T = lo));
  }
  return T;
}
function holdStage(KFa, KFb, w, ratio) {
  const A = holdTable(KFa), B = w > 0 ? holdTable(KFb) : A, n = Math.max(A.length, B.length);
  const lo = (j) => A[Math.min(j, A.length - 1)] * (1 - w) + B[Math.min(j, B.length - 1)] * w; // (non-increasing in j, as both are)
  const want = ratio * (crestAtCurl(KFa) * (1 - w) + (w > 0 ? crestAtCurl(KFb) * w : 0));
  if (lo(0) < want) return 0;
  let a = 0, b = n - 1; if (lo(b) >= want) return -b * HOLD_STEP;
  while (b - a > 1) { const c = (a + b) >> 1; if (lo(c) >= want) a = c; else b = c; } // (lo(a) >= want > lo(b))
  const la = lo(a), lb = lo(b);
  return -(a + (la - want) / Math.max(1e-6, la - lb)) * HOLD_STEP;
}
// The shoulder's real height (plans/2026-11-30-builder-wave-detail.md step 3a; v2 payloads): a spot ahead of the curl hasn't
// broken yet; it breaks when the curl gets there (less a section's lead), and until then the wave there is still that long times
// the wave's speed seaward of where it breaks. The builder's height model gives the wave's height on its way in at 10-160 m out
// (rays.js APPROACH, the payload's a0-a4) as a share of its breaker height: the wall ahead is drawn that tall. At most
// APPROACH_MAX of it (on Haleiwa's inside the incoming wave stands up to 1.2x the breakers it makes there, which shrink as the
// wave wraps into the reef; drawn taller than its own breaker it would show as the breaking stage: the size along the wave,
// sizeAt, still follows the breakers). Replaces the made-up taper (SHOULDER_*), kept for v1 payloads.
export const APPROACH_D = [0, 10, 20, 40, 80, 160], APPROACH_MAX = 0.92, END_FADE = 60;
let _apD = 0; // (the last approachRatio's distance out to sea, m: wallAheadPhase's rounding)
const A_KEYS = ['a0', 'a1', 'a2', 'a3', 'a4']; // (made once: building them per call was a string per lookup)
// The wall ahead stands back up only gently going away from the curl: its top rises at most 1 in AHEAD_RISE along the wave
// (of the breaker's height). The incoming wave's share can dip just ahead of the curl and climb again further down the line
// (Pipe: 0.57 at 15 m ahead, 0.86 by 50 m, as its inside's breakers are a bigger share of the swell): taller and steeper, a
// second lip in view from the barrel (the user, 2026-12-08). Still rising, slowly: a section further down the line still
// shows. A running envelope out from the curl, per moment, on a 1 m grid; lower values are kept as they are.
export const AHEAD_RISE = 60;
const _aheadEnv = []; let _aheadKey = '', _aheadK = 0;
export function approachRatio(xs) {
  if (!(xs > 0) || !(WAVE.built?.H > 0)) return approachRaw(xs);
  const key = `${RIDE.seq}|${RIDE.time}|${RIDGE.c}|${SIZE}|${SHAPE.ver}`;
  if (key !== _aheadKey) { _aheadEnv.length = 0; _aheadKey = key; _aheadK = 1 / (AHEAD_RISE * WAVE.built.H * SIZE); }
  const j = Math.floor(xs);
  if (_aheadEnv.length === 0) _aheadEnv.push(approachRaw(0));
  while (_aheadEnv.length <= j) { const n = _aheadEnv.length; _aheadEnv.push(Math.min(approachRaw(n), _aheadEnv[n - 1] + _aheadK)); }
  return Math.min(approachRaw(xs), _aheadEnv[j] + _aheadK * (xs - j)); // (last: approachRaw leaves _apD at this spot's distance)
}
function approachRaw(xs) {
  const X = RIDGE.c + xs, E = WAVE.built?.rideEnd;
  let tau = Math.max(0, curlTime(X) - RIDE.time - earlyLead(X));
  // (past the ride's end Fun slows the curl to a stop (a game ending, not the reef's wave arriving later): past where it stops
  // the curl never comes and tau ran off to the schedule's end, so the wave a few metres on read as far out to sea: the wall
  // there snapped back to steep and the far shoulder's widening came on at once, a wall standing in the barrel's mouth (the
  // user, 2026-12-08). Past the end, as long to get there as to the end, then on at the wave's own pace)
  if (E != null && X > E && !WAVE.ridges?.loop) {
    const tE = Math.max(0, curlTime(E) - RIDE.time - earlyLead(E));
    tau = Math.min(tau, tE + (X - E) / Math.max(0.5, WAVE.peelSpeed * Math.sqrt(SIZE)));
  }
  const d = tau * Math.max(0.5, profileAt('c', X)) * Math.sqrt(SIZE);
  const bk = WAVE.ridges.profile[0].bk != null ? profileAt('bk', X) : 1; // (the incoming wave as a share of the breaker before its steep bottom stood it up: built.js bk)
  const hk = WAVE.ridges.profile[0].hk != null ? profileAt('hk', X) : 1; // (the reef's own breaker against Fun's: built.js hk)
  _apD = d;
  const v = (k) => (k === 0 ? 1 : profileAt(A_KEYS[k - 1], X) / bk * hk);
  let r;
  if (d >= APPROACH_D[APPROACH_D.length - 1]) r = v(APPROACH_D.length - 1);
  else { let k = 1; while (APPROACH_D[k] < d) k++; const f = (d - APPROACH_D[k - 1]) / (APPROACH_D[k] - APPROACH_D[k - 1]); r = v(k - 1) + (v(k) - v(k - 1)) * smooth(f); }
  // (past the end of a full ride's stretch nothing is known of the reef: the wave backs off there, as into a channel, easing down
  // to a third of the height over the 40-200 m past it, rather than running on at full height to the horizon. A ride that ends
  // (Fun's rideEnd: Pipe backing off into its channel) from where it ends, over END_FADE m: Fun runs the wave on ~90 m past it
  // at the inside's height, and the wall there stood as tall as the inside's breakers; the user, 2026-12-07: "drops and then gets
  // bigger", a rounded unbroken swell in the channel)
  const R = WAVE.ridges;
  if (!R.loop && E != null) r *= 1 - 0.67 * smooth(Math.min(1, Math.max(0, (X - E) / END_FADE)));
  else if (!R.loop && X > R.length) r *= 1 - 0.67 * smooth(Math.min(1, Math.max(0, (X - R.length - 40) / 160)));
  return Math.min(APPROACH_MAX, r);
}
function wallAheadPhase(xs, s, ahead = xs) { // (ahead: how far ahead of its curl the spot is: the other side of a peak's, phaseRaw)
  const B = WAVE.built, sw = B?.swell?.H;
  // (before the peak breaks (RIDE.time < 0) all of it is the wave coming in, the stretch between the curls too)
  if (!(ahead > 0 || RIDE.time < 0) || !(s < 0) || !(B.H > 0) || !WAVE.shapes) return s;
  let ratio;
  const P = WAVE.ridges?.profile;
  if (P && P[0].a0 != null) ratio = approachRatio(xs); // (v2: the wave on its way in, from the builder's height model: below)
  else {
    const r0 = sw > 0 ? Math.min(0.95, sw / (B.H / (B.scaleApplied || 1))) : SHOULDER_NO_SWELL;
    ratio = (r0 + (Math.max(r0, SHOULDER_NEAR) - r0) * (1 - smooth(Math.min(1, ahead / SHOULDER_EASE)))) * (1 - smooth(Math.min(1, Math.max(0, (ahead - SHOULDER_FROM) / SHOULDER_LEN))));
  }
  const u = shapeSet(shapeU(xs)), i = Math.min(SHAPES.length - 2, Math.floor(u)), w = setMix(u, i); // (eased, as controlPoints)
  const KFa = SHAPES[i], KFb = w > 1e-4 ? SHAPES[i + 1] : SHAPES[i], wb = w > 1e-4 ? w : 0;
  const sh = holdStage(KFa, KFb, wb, ratio);
  const soft = 0.15, g = sh - s;
  // (far out (the wave still ROUND.from-ROUND.to m out to sea: approachRatio's distance; v1, the distance along) the held stage
  // drawn wider across, up to 1 + ROUND.widen x as wide (aheadWiden, in leanAt): the same height, a gentler face. Held at the stage
  // that stood that tall, the shoulder was the wave a moment before it breaks, steep, 100 m down the line (the user, 2026-12-07:
  // "holding too much steep for way too far versus more rounded unbroken swell in channel"). Not an earlier stage lifted back up:
  // far out the held stage itself runs back through stages ~3 phases in a few metres (their heights barely differ), and lifted,
  // their different widths showed as a crease down the face. Not scaled up both ways: a gentle swell blew up tall (2026-11-26))
  const dOut = P && P[0].a0 != null ? _apD : ahead;
  const gr = smooth(Math.min(1, Math.max(0, (dOut - ROUND.from) / (ROUND.to - ROUND.from))));
  // (by the distance alone, whichever stage is drawn: weighted by how much the held stage was, it went 1.6 -> 1 within a slice where
  // the stage drawn jumps back to the wave's own far out, and the mesh between the two slices showed as a sliver in the sky)
  if (gr > 0) _lift.set(xs, 1 + ROUND.widen * gr);
  return g <= -soft ? s : g >= soft ? sh : s + (g + soft) * (g + soft) / (4 * soft);
}
// (the far shoulder: from ROUND.from to ROUND.to m out to sea, drawn up to 1 + ROUND.widen x as wide)
export const ROUND = { from: 20, to: 90, widen: 0.6 };
// The far shoulder's widening (wallAheadPhase): per spot this moment, set as its phase is worked out; across the wave, about the
// crest (leanAt), drawn and ridden alike. 1 where it isn't widened.
const _lift = new Map(); let _liftKey = '';
function aheadWiden(xs) {
  const key = `${RIDE.seq}|${RIDE.time}|${RIDGE.c}|${SIZE}|${SHAPE.ver}`;
  if (key !== _liftKey) { _lift.clear(); _liftKey = key; }
  if (!_lift.has(xs)) { _lift.set(xs, 1); phaseRaw(xs); } // (worked out with its phase: 1 unless that set it)
  return _lift.get(xs);
}
// Control points for a phase, as a Float64Array [z0, y0, z1, y1, ...], scaled.
const _cpB = new Float64Array(NP * 2), _cpS = new Float64Array(NP * 2);
export function controlPoints(s, out = new Float64Array(NP * 2), scale = SCALE, xs) {
  // (a wave with `ridges`, Raglan+: the plain shape blended toward the section shape by the reef ridge under xs)
  if (WAVE.ridges && xs !== undefined && SHAPE.a === SHAPE.b) {
    // (the place on the wave's shape scale: Raglan+ 0-1 plain -> section by the ridge; a built wave 0-2 by how it breaks)
    // (the mix between neighbouring sets eased (smooth), not straight: straight, the shape's rate of change along the wave jumped
    // wherever u crossed a whole set, a crease in the water; riding low it slid the board out sideways in one step (the user,
    // 2026-12-08: "a weird flow change that can shift the board", Haleiwa ~3 m ahead of the curl). shaders.js tableAt the same)
    const td = WAVE.built ? endTaperDraw(xs, s) : null, s0 = td ? td.s0 : s; // (the end's taper, drawn as a blend: endTaperDraw)
    const u = td ? td.u0 : shapeSet(shapeU(xs)), i = Math.min(SHAPES.length - 2, Math.floor(u)), w = setMix(u, i);
    kfPoints(SHAPES[i], s0, out, scale);
    if (w > 1e-4) { kfPoints(SHAPES[i + 1], s0, _cpB, scale); for (let q = 0; q < NP * 2; q++) out[q] += (_cpB[q] - out[q]) * w; }
    // (whitewater beside a shoulder: blended toward the shoulder's stage, shoulderBlend above)
    const sb = WAVE.built ? shoulderBlend(xs) : null;
    if (sb) {
      kfPoints(SHAPES[i], sb.s2, _cpS, scale);
      if (w > 1e-4) { kfPoints(SHAPES[i + 1], sb.s2, _cpB, scale); for (let q = 0; q < NP * 2; q++) _cpS[q] += (_cpB[q] - _cpS[q]) * w; }
      for (let q = 0; q < NP * 2; q++) out[q] += (_cpS[q] - out[q]) * sb.w;
    }
    if (td && td.w > 0) {
      const iT = Math.min(SHAPES.length - 2, Math.floor(td.uT)), wT = setMix(td.uT, iT);
      kfPoints(SHAPES[iT], td.s1, _cpS, scale);
      if (wT > 1e-4) { kfPoints(SHAPES[iT + 1], td.s1, _cpB, scale); for (let q = 0; q < NP * 2; q++) _cpS[q] += (_cpB[q] - _cpS[q]) * wT; }
      for (let q = 0; q < NP * 2; q++) out[q] += (_cpS[q] - out[q]) * td.w;
    }
    // (a built wave's size along its stretch. Behind the curl, as the whitewater ages (phase 1.3 -> 3), it eases to the ride's own
    // size (1): at the curl the wave stands up at its local size, but further back the local size kept reshaping the bore's foam
    // apron over the flats, a bump along the broken part where the wave that broke there was bigger; the user, 2026-11-24)
    const f = sizeWide(xs, s), fb = ballFor(xs, s);
    // (everything but the trough's depth: the water in front of the wave is the fixed reference (the user, 2026-11-24): scaled
    // with the rest, a size that halves within 10 m left a step along the base of the wave across the flats. A barrel end's ball:
    // heights only, ballFor)
    if (f !== 1 || fb !== 1) { const ty = out[I.TROUGH * 2 + 1]; for (let i = 0; i < NP * 2; i++) out[i] *= i & 1 ? f * fb : f; out[I.TROUGH * 2 + 1] = ty; }
    // (how steep the face stands within its shape: narrower across the wave about the crest (z 0), leanAt above)
    // (about the crest, within LEAN_REACH of it (the shape's units, x scale and size): beyond, the flats just move with the edge of
    // that. Scaled all the way out, the far shoulder's widening (aheadWiden, 1.6x) took the flats behind the wave 24 units further
    // back, past a camera out in front, and they streaked across the sky; the shader does the same, shaders.js)
    // (and back to nothing across the next 1.5 x LEAN_REACH: moved by a constant there, the flats behind the wave, always folded
    // against the mesh's unscaled edge column, opened into a strip along the horizon)
    const kz = leanAt(xs, s), Lr = LEAN_REACH * scale * f;
    if (kz !== 1) for (let i = 0; i < NP * 2; i += 2) out[i] += (kz - 1) * Lr * leanReach(out[i] / Lr);
    const sw = swellWide(xs, s); if (sw !== 1) for (let i = 0; i < NP * 2; i += 2) out[i] *= sw; // (a deep takeoff's swell: swellWide)
    return out;
  }
  if (SHAPES.length === 1) return kfPoints(KF, s, out, scale);
  // (shape sets: set a blended toward set b, point by point)
  kfPoints(SHAPES[SHAPE.a], s, out, scale);
  if (SHAPE.w > 0 && SHAPE.b !== SHAPE.a) {
    kfPoints(SHAPES[SHAPE.b], s, _cpB, scale);
    for (let i = 0; i < NP * 2; i++) out[i] += (_cpB[i] - out[i]) * SHAPE.w;
  }
  return out;
}
function kfPoints(KF, s, out, scale, raw = false) {
  // A smooth curve through the keyframes (cubic Hermite with Catmull-Rom
  // slopes), so the wave has no creases where one keyframe hands over to
  // the next.
  const n = KF.length;
  let k = 0;
  if (s <= KF[0].s) { s = KF[0].s; k = 0; }
  else if (s >= KF[n - 1].s) { s = KF[n - 1].s; k = n - 2; }
  else while (k < n - 2 && s > KF[k + 1].s) k++;
  const a = KF[k], b = KF[k + 1];
  const h = b.s - a.s;
  const f = Math.min(1, Math.max(0, (s - a.s) / h));
  const h00 = 2 * f ** 3 - 3 * f * f + 1, h10 = f ** 3 - 2 * f * f + f, h01 = -2 * f ** 3 + 3 * f * f, h11 = f ** 3 - f * f;
  const pa = KF[Math.max(0, k - 1)], pb = KF[Math.min(n - 1, k + 2)];
  for (let i = 0; i < NP; i++) {
    for (let c = 0; c < 2; c++) {
      const y0 = a.p[i][c], y1 = b.p[i][c];
      // slopes per unit phase, scaled to this interval (zero at the ends)
      const m0 = k > 0 ? ((b.p[i][c] - pa.p[i][c]) / (b.s - pa.s)) * h : 0;
      const m1 = k + 2 < n ? ((pb.p[i][c] - a.p[i][c]) / (pb.s - a.s)) * h : 0;
      out[i * 2 + c] = (h00 * y0 + h10 * m0 + h01 * y1 + h11 * m1) * scale;
    }
  }
  return raw ? out : onFloor(runOut(out, KF, scale, s));
}
// The run out from the face to the flats (the user, 2026-11-26, after a photo of Teahupoo: real waves don't go flat as quickly
// as ours, the face sweeps out past where the lip lands and eases down). A rule on the swell, for every wave that has a period:
// the water in front of a breaking wave is the trough before the next one, so how far the face takes to reach the flats goes
// with the wavelength where it breaks: L = T sqrt(g h), with h the depth it breaks in (~ its height / 0.78). The trough (point
// 14, where the curve is level) goes at least RUNOUT_K L in front of the face's foot (13); the curve between is a concave ramp,
// whose shape comes from the face: a steep, plunging face enters it steep and bowls out, a gentle one eases straight down.
// Long-period groundswell gets long, smooth ramps; short wind swell short ones. RUNOUT_K: the built barrel the user approved
// the same day (2 m breakers, 16 s: ~7 m from the foot to the trough). The lip lands on the ramp, not through it. Waves whose
// shapes come from a simulation (Pipe, Trestles, Dynamic) have no `period` here: their troughs are the sim's.
const RUNOUT_K = 0.07, BREAK_DEPTH = 0.78, LAND = 0.03;
// The blend (the user, 2026-11-26, chosen over the period alone after comparing both): the period sets how long the run-out is,
// how steeply the face comes down into its foot sets how much of it is ramp (and scoop). A gentle, spilling face covers the
// distance itself and keeps its own foot; a steep, plunging one drops to its foot and the rest is ramp. None at 25 degrees or
// less, all of it at 55 or more (overhanging and curled walls too), eased between.
const STEEP = [Math.sin(25 / 57.2958), Math.sin(55 / 57.2958)];
// (how steeply the lower face comes down into its foot: the drawn curve's direction at three fixed places on it (points 12.4,
// 12.7, 13), averaged; for each, how vertical it runs going down (the sine of its angle), 1 once it overhangs or curls under,
// 0 where it rises (whitewater, not a face). Continuous: an angle between two points flipped as they passed each other)
const _s0 = [0, 0], _s1 = [0, 0];
function steepness(p) {
  let v = 0;
  for (const t of [12.4, 12.7, 13.0]) {
    crPoint(p, t - 0.03, _s0); crPoint(p, t + 0.03, _s1);
    const dz = _s1[0] - _s0[0], dy = _s1[1] - _s0[1], len = Math.hypot(dz, dy);
    v += len < 1e-9 ? 0 : dz <= 0 ? 1 : dy < 0 ? -dy / len : 0;
  }
  const x = Math.min(1, Math.max(0, (v / 3 - STEEP[0]) / (STEEP[1] - STEEP[0])));
  return x * x * (3 - 2 * x);
}
// (a shape's steepness: how it breaks, spilling to plunging, so one number for the shape, the steepest its lower face comes down
// while it stands (its keyframes up to where the whitewater takes over). Read at each moment instead, it dropped within a few
// frames as a barrel collapsed, and the ramp's trough jumped back metres)
const _steep = new WeakMap(), _kp = new Float64Array(NP * 2);
function shapeSteepness(KF) {
  let v = _steep.get(KF);
  if (v == null) {
    v = 0;
    for (const k of KF) {
      if (KF.boreFrom != null && k.s > KF.boreFrom) continue;
      for (let i = 0; i < NP; i++) { _kp[i * 2] = k.p[i][0]; _kp[i * 2 + 1] = k.p[i][1]; }
      v = Math.max(v, steepness(_kp));
    }
    _steep.set(KF, v);
  }
  return v;
}
const _crest = new WeakMap(), _ro = [0, 0];
function crestOf(KF) { let c = _crest.get(KF); if (c == null) { c = Math.max(...KF.map((k) => k.p[I.CREST][1])); _crest.set(KF, c); } return c; }
// (the curve's height where it crosses z on the way out from the face's foot (13) to the trough, or null)
function rampAt(p, z) {
  let pz = p[I.FACE_LOW * 2];
  for (let t = I.FACE_LOW + 0.01; t <= I.TROUGH + 1e-9; t += 0.01) {
    crPoint(p, t, _ro);
    if ((pz - z) * (_ro[0] - z) <= 0) return _ro[1];
    pz = _ro[0];
  }
  return null;
}
// The bend where the face meets the ramp (the user, 2026-11-26: no elbows): no tighter than SCOOP_K x the face's height (from
// its middle, point 12, down to the trough: about half the wave's), so a
// face sweeps round into its run-out in a scoop that grows with the wave. Where it would be tighter, the face's foot (13) slides
// out along the curve a step at a time: the turn spreads over a longer stretch, the shape otherwise kept.
const SCOOP_K = 3, SLIDE_K = 0.3, _sc = [0, 0];
// (the bend at the foot, as a radius in m: the drawn curve's bend at a few fixed places around the foot (just above it, at it,
// and out along the start of the ramp: points 12.8 - 13.4), combined as a soft minimum (the 4-norm of their curvatures). Fixed
// places along the curve, so it changes as smoothly as the curve does: the tightest spot anywhere jumped about where a
// collapsing face is nearly flat; the control points' own angle missed bends the curve packs in right at the foot)
const _b0 = [0, 0], _b1 = [0, 0], _b2 = [0, 0];
// (its 12 points fall in two segments of the curve: each one's knot spans worked out once (crSeg), the points read with crPoint's
// own arithmetic (crSegPoint): bit for bit the same, test/perf-exact.mjs)
const _segA = new Float64Array(16), _segB = new Float64Array(16);
function footBend(p) {
  let sum = 0, ia = -1, ib = -1;
  const at = (t, out) => {
    let i = Math.floor(t); if (i < 0) i = 0; if (i > NP - 2) i = NP - 2;
    if (i !== ia && i !== ib) { if (ia < 0 || ib >= 0) { crSeg(p, i, _segA); ia = i; ib = -1; } else { crSeg(p, i, _segB); ib = i; } }
    return crSegPoint(i === ia ? _segA : _segB, i, t, out);
  };
  for (const t of [12.8, 13.0, 13.2, 13.4]) {
    at(t - 0.04, _b0); at(t, _b1); at(t + 0.04, _b2);
    const ab = Math.hypot(_b1[0] - _b0[0], _b1[1] - _b0[1]), bc = Math.hypot(_b2[0] - _b1[0], _b2[1] - _b1[1]), ca = Math.hypot(_b0[0] - _b2[0], _b0[1] - _b2[1]);
    const cross = Math.abs((_b1[0] - _b0[0]) * (_b2[1] - _b0[1]) - (_b1[1] - _b0[1]) * (_b2[0] - _b0[0]));
    const k = ab * bc * ca > 1e-12 ? (2 * cross) / (ab * bc * ca) : 0;
    sum += k ** 4;
  }
  const k = sum ** 0.25;
  return k > 1e-6 ? 1 / k : Infinity;
}
function runOut(p, KF, scale, s) {
  const T = WAVE.period;
  if (!T) return p;
  // (worked out at the wave's own scale, then in proportion to `scale`: the wave drawn is built at scale 1 and multiplied up (the
  // GPU's tables), the wave ridden at its scale, and they must agree. Worked out at `scale` itself, the drawn ramp ran 3 m longer
  // than the ridden one on a big wave, the drawn water ~10 cm over the surface the board rides: the board sank, the user, 2026-11-26)
  const S0 = WAVE.scale || scale, hb = crestOf(KF) * S0 / BREAK_DEPTH, R = RUNOUT_K * T * Math.sqrt(9.81 * Math.max(0.1, hb)) * scale / S0;
  const steep = shapeSteepness(KF);
  const want = p[I.FACE_LOW * 2] + steep * R;
  // (the trough goes out to `want` where it's short of it, handed over softly (a smooth max, ~1/8 of the run-out wide): a hard
  // max put a corner in its pace where the ramp first took over)
  const tz = p[I.TROUGH * 2], soft = Math.max(1e-3, 0.125 * R), out = Math.max(tz, want) + soft * Math.log1p(Math.exp(-Math.abs(tz - want) / soft));
  if (out > tz + 1e-6) p[I.TROUGH * 2] = out;
  // (the far flats stay well out in front of it, handed over softly too: a hard max moved them with a corner where they first
  // had to, an edge in the water out across the flats behind Haleiwa's curl, the user, 2026-11-30)
  { const fz = p[I.FRONT_FAR * 2], fw = p[I.TROUGH * 2] + R; p[I.FRONT_FAR * 2] = Math.max(fz, fw) + soft * Math.log1p(Math.exp(-Math.abs(fz - fw) / soft)); }
  // (how far it slides follows smoothly from how much too tight the bend is: a search for the least slide that does it made the
  // foot twitch where the tightest spot moved along the curve)
  const minR = SCOOP_K * Math.max(0, p[I.FACE_UP * 2 + 1] - p[I.TROUGH * 2 + 1]), r0 = footBend(p); // (the face it's on: as a face collapses into whitewater, the scoop it needs goes with it)
  if (r0 < minR) {
    // (eased off over the 0.4 of the break before the whitewater takes over (shapes.js withBore's `from`): a collapsing face
    // lets go of its scoop within a few frames otherwise, and the foot snapped back)
    const bf = KF.boreFrom, e = bf == null ? 1 : Math.min(1, Math.max(0, (bf - s) / 0.4)), ease = e * e * (3 - 2 * e);
    // (open faces only: where the lip is thrown out over the foot (a barrel), the back wall is the barrel's own shape, and
    // sliding its foot out laid it down into a ramp under the lip and closed the opening. Eased off as the lip passes the foot)
    const ahead = (p[I.FACE_LOW * 2] - p[I.TIP * 2]) / Math.max(1e-3, 0.5 * (p[I.CREST * 2 + 1] - p[I.TROUGH * 2 + 1])), o = Math.min(1, Math.max(0, ahead)), open = o * o * (3 - 2 * o); // (full once the lip is half a wave height behind the foot; over that, as the lip throws fast)
    // (soft at both ends, so the foot never changes pace with a jerk: it starts sliding from rest as the bend first gets too
    // tight, x^2 / (x + 0.3), and eases into its limit, 0.8 tanh)
    const x = Math.log(minR / Math.max(1e-3, r0)), raw = SLIDE_K * x * x / (x + 0.3);
    const u = steep * open * ease * 0.8 * Math.tanh(raw / 0.8);
    crPoint(p, I.FACE_LOW + u, _sc); p[I.FACE_LOW * 2] = _sc[0]; p[I.FACE_LOW * 2 + 1] = _sc[1];
  }
  // the lip lands on the ramp: wherever its tip (or the water just inside it) would come down under the face, it lands on it
  // (only out in front of the foot, on the ramp itself, eased in over a wave height in front of it: behind the foot the lip lands on the
  // face as the shape draws it. Searching the face for it flipped between crossings, and handing over at the foot jumped)
  for (const j of [I.TIP, I.LIP_IN1]) {
    const e = Math.min(1, Math.max(0, (p[j * 2] - p[I.FACE_LOW * 2]) / Math.max(1e-3, p[I.CREST * 2 + 1] - p[I.TROUGH * 2 + 1]))); // (over a wave height: the lip throws fast)
    if (!(e > 0)) continue;
    const y = rampAt(p, p[j * 2]);
    // (softly: lifted by a smooth max of 0 and how far under it is, so the lift doesn't start with a corner)
    if (y != null) { const g = y + LAND * scale - p[j * 2 + 1], soft = 0.05 * scale, lift = soft * Math.log1p(Math.exp(g / soft)); if (lift > 1e-6) p[j * 2 + 1] += lift * e * e * (3 - 2 * e); }
  }
  return p;
}
// The flats are a fixed floor at sea level (0), on every wave and every shape (the user, 2026-11-25): no drawdown in front of
// the face. A shape whose lowest water out toward the flats isn't on 0 is moved as a whole instead: the wave (points 2-14, back
// of the crest to the trough) moves straight up (or down), unchanged, until the lowest water in front of it (and behind) sits on 0; only the
// long run out to the far flats (points 0, 1, 15, at 0) bends to meet it. Where one shape dipped and the next didn't, the
// flats stepped along the wave: a ridge out on the flats behind the curl. (Not a clamp, and not a lift by height: both bent
// the foot of the face, a hard edge where the flats meet the barrel; the user, same day.)
const _fo = [0, 0];
// (the lowest water in front, from the face's foot to the trough, and behind, from the far flats to the back of the crest)
// (the hottest path in the game, ~60% of a built wave's frame: up to 4 passes x 60 samples per cross-section. Each knot span is
// worked out once per segment, not per sample, and the height read with crPoint's own cubic Hermite (the form it uses on these
// stretches, 1-3 behind and 12-15 in front), the same arithmetic in the same order: bit for bit crPoint's, so rides replay)
function lowIn(p, t0, t1) {
  const n = NP - 1;
  let lo = Infinity, seg = -1, p1y = 0, p2y = 0, h = 0, m1 = 0, m2 = 0;
  for (let k = 0, N = Math.round((t1 - t0) / 0.05); k <= N; k++) {
    const t = t0 + (t1 - t0) * k / N;
    let i = Math.floor(t);
    if (i < 0) i = 0;
    if (i > n - 1) i = n - 1;
    if (!(i <= 2 || i >= I.FACE_UP)) { lo = Math.min(lo, crPoint(p, t, _fo)[1]); continue; }
    if (i !== seg) {
      const q = i * 2;
      const p1z = p[q], p2z = p[q + 2];
      p1y = p[q + 1]; p2y = p[q + 3];
      const p0z = i < 1 ? 2 * p[0] - p[2] : p[q - 2], p0y = i < 1 ? 2 * p[1] - p[3] : p[q - 1];
      const p3z = i + 2 > n ? 2 * p[n * 2] - p[(n - 1) * 2] : p[q + 4], p3y = i + 2 > n ? 2 * p[n * 2 + 1] - p[(n - 1) * 2 + 1] : p[q + 5];
      const d01 = knot(p0z, p0y, p1z, p1y), d12 = knot(p1z, p1y, p2z, p2y), d23 = knot(p2z, p2y, p3z, p3y);
      const ta = 0 + d01, tb = ta + d12;
      h = tb - ta; m1 = slopeY(i, p0y, p1y, p2y, d01, d12); m2 = slopeY(i + 1, p1y, p2y, p3y, d12, d23);
      seg = i;
    }
    const f = Math.min(1, Math.max(0, t - i)), f2 = f * f, f3 = f2 * f;
    lo = Math.min(lo, (2 * f3 - 3 * f2 + 1) * p1y + (f3 - 2 * f2 + f) * h * m1 + (-2 * f3 + 3 * f2) * p2y + (f3 - f2) * h * m2);
  }
  return lo;
}
function lowInRef(p, t0, t1) { let lo = Infinity; for (let k = 0, n = Math.round((t1 - t0) / 0.05); k <= n; k++) lo = Math.min(lo, crPoint(p, t0 + (t1 - t0) * k / n, _fo)[1]); return lo; }
export const _lowInCheck = { lowIn, lowInRef }; // (test/perf-exact.mjs: the fast one gives crPoint's numbers exactly)
function onFloor(p) {
  // (the trough sets the level: on 0, up or down. The wave behind can't go under 0 either, so if it would, it's lifted by that.
  // Raising the wave bends the runs out to the far flats, which can move the lowest point: a few passes settle it)
  for (let pass = 0; pass < 4; pass++) {
    const front = lowIn(p, I.FACE_LOW, I.TROUGH);
    let d = -front;
    if (Math.abs(d) <= 1e-4) d = 0;
    if (d) for (let i = 2; i <= I.TROUGH; i++) p[i * 2 + 1] += d;
    const back = lowIn(p, 1, I.CREST_BACK);
    if (back < -1e-4) for (let i = 2; i <= I.TROUGH; i++) p[i * 2 + 1] -= back;
    if (!d && !(back < -1e-4)) break;
  }
  return p;
}

// Centripetal Catmull-Rom between p1 and p2 (avoids loops and cusps when
// control points are unevenly spaced, which ours are).
function knot(az, ay, bz, by) {
  return Math.max(1e-4, Math.sqrt(Math.hypot(bz - az, by - ay)));
}
// d(height)/d(knot parameter) at control point j, as the centripetal Catmull-Rom has it, with the flats' rules (crPoint): from the
// heights of j-1, j, j+1 and the knot spans either side of j (dA before, dB after; crPoint has them already)
function slopeY(j, y0, y1, y2, dA, dB) {
  if (j === 1 || j === I.TROUGH) return 0;
  let m = (y1 - y0) / dA - (y2 - y0) / (dB + dA) + (y2 - y1) / dB;
  if (j === 2) { const r = (y1 - y0) / dA; m = r * m <= 0 ? 0 : Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(r)); }
  // (the face's foot (13): the run out to the trough only goes down, never dips under it and comes back up (Fritsch-Carlson's
  // 3x on its own fall, as at 2 behind). A steep wall into a low foot and a far trough (the run-out) dipped ~0.3 under the flats
  // partway out; the floor rule then lifted the wave by that, and the water rose again toward the trough: a bump out in front,
  // and a barrel floor standing up. The user, 2026-11-26, from inside a barrel: smooth and gradual)
  if (j === I.FACE_LOW) { const r = (y2 - y1) / dB; m = r * m <= 0 ? 0 : Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(r)); }
  return m;
}
const lerpK = (pa, pb, ta, tb, u) => ((tb - u) / (tb - ta)) * pa + ((u - ta) / (tb - ta)) * pb;
// (the hottest function in the game: the lip table, the run-out and the floor rule read the curve ~100,000 times a frame. Each
// knot span is worked out once and shared with the slopes, plain locals, no closures: the same arithmetic in the same order as
// before (2026-11-29), so every point comes out bit for bit the same and recorded rides replay unchanged)
export function crPoint(c, t, out) {
  const n = NP - 1;
  let i = Math.floor(t);
  if (i < 0) i = 0;
  if (i > n - 1) i = n - 1;
  const f = Math.min(1, Math.max(0, t - i));
  // (points i-1 .. i+2; off either end, the end point mirrored)
  const q = i * 2;
  const p1z = c[q], p1y = c[q + 1], p2z = c[q + 2], p2y = c[q + 3];
  const p0z = i < 1 ? 2 * c[0] - c[2] : c[q - 2], p0y = i < 1 ? 2 * c[1] - c[3] : c[q - 1];
  const p3z = i + 2 > n ? 2 * c[n * 2] - c[(n - 1) * 2] : c[q + 4], p3y = i + 2 > n ? 2 * c[n * 2 + 1] - c[(n - 1) * 2 + 1] : c[q + 5];
  const d01 = knot(p0z, p0y, p1z, p1y), d12 = knot(p1z, p1y, p2z, p2y), d23 = knot(p2z, p2y, p3z, p3y);
  const t0 = 0;
  const t1 = t0 + d01;
  const t2 = t1 + d12;
  const t3 = t2 + d23;
  const u = t1 + (t2 - t1) * f;
  {
    const A1 = lerpK(p0z, p1z, t0, t1, u), A2 = lerpK(p1z, p2z, t1, t2, u), A3 = lerpK(p2z, p3z, t2, t3, u);
    const B1 = lerpK(A1, A2, t0, t2, u), B2 = lerpK(A2, A3, t1, t3, u);
    out[0] = lerpK(B1, B2, t1, t2, u);
  }
  // The run out to the flats can't swing under them. Centripetal Catmull-Rom aimed the slope at the trough (14) from the face's
  // foot toward the far flats point and sagged up to ~0.7 below the trough past it; behind, where the low back of the wave turns
  // sharply up into the crest (2 -> 3), it sagged ~0.4 under sea level 10-17 m out to sea. Here the same curve as a cubic Hermite
  // (Yuksel et al.: equal to the Barry-Goldman form above) with its height's slopes, per unit of the knot parameter so the curve
  // stays smooth across points: level at the trough and where the far flats behind begin (1), and at the back of the wave (2) no
  // steeper than its rise from the flats allows without dipping (Fritsch-Carlson's 3x). Nothing else moves.
  if (i <= 2 || i >= I.FACE_UP) { // (from the middle of the face (12) on: its foot's slope is limited, and the face above meets it smoothly)
    const f2 = f * f, f3 = f2 * f, h = t2 - t1;
    out[1] = (2 * f3 - 3 * f2 + 1) * p1y + (f3 - 2 * f2 + f) * h * slopeY(i, p0y, p1y, p2y, d01, d12) + (-2 * f3 + 3 * f2) * p2y + (f3 - f2) * h * slopeY(i + 1, p1y, p2y, p3y, d12, d23);
  } else {
    const A1 = lerpK(p0y, p1y, t0, t1, u), A2 = lerpK(p1y, p2y, t1, t2, u), A3 = lerpK(p2y, p3y, t2, t3, u);
    const B1 = lerpK(A1, A2, t0, t2, u), B2 = lerpK(A2, A3, t1, t3, u);
    out[1] = lerpK(B1, B2, t1, t2, u);
  }
  return out;
}

// (one segment of crPoint's curve, worked out once: its four points, knot spans and the height slopes at its ends; crSegPoint then
// reads points on it with exactly crPoint's arithmetic. For callers that read many points of one segment: footBend)
function crSeg(c, i, S) {
  const n = NP - 1, q = i * 2;
  S[0] = i < 1 ? 2 * c[0] - c[2] : c[q - 2]; S[1] = i < 1 ? 2 * c[1] - c[3] : c[q - 1];
  S[2] = c[q]; S[3] = c[q + 1]; S[4] = c[q + 2]; S[5] = c[q + 3];
  S[6] = i + 2 > n ? 2 * c[n * 2] - c[(n - 1) * 2] : c[q + 4]; S[7] = i + 2 > n ? 2 * c[n * 2 + 1] - c[(n - 1) * 2 + 1] : c[q + 5];
  const d01 = knot(S[0], S[1], S[2], S[3]), d12 = knot(S[2], S[3], S[4], S[5]), d23 = knot(S[4], S[5], S[6], S[7]);
  const t0 = 0, t1 = t0 + d01, t2 = t1 + d12, t3 = t2 + d23;
  S[8] = d01; S[9] = d12; S[10] = d23; S[11] = t1; S[12] = t2; S[13] = t3;
  if (i <= 2 || i >= I.FACE_UP) { S[14] = slopeY(i, S[1], S[3], S[5], d01, d12); S[15] = slopeY(i + 1, S[3], S[5], S[7], d12, d23); }
  return S;
}
function crSegPoint(S, i, t, out) {
  const n = NP - 1;
  const f = Math.min(1, Math.max(0, t - i));
  const p0z = S[0], p0y = S[1], p1z = S[2], p1y = S[3], p2z = S[4], p2y = S[5], p3z = S[6], p3y = S[7];
  const t0 = 0, t1 = S[11], t2 = S[12], t3 = S[13];
  const u = t1 + (t2 - t1) * f;
  {
    const A1 = lerpK(p0z, p1z, t0, t1, u), A2 = lerpK(p1z, p2z, t1, t2, u), A3 = lerpK(p2z, p3z, t2, t3, u);
    const B1 = lerpK(A1, A2, t0, t2, u), B2 = lerpK(A2, A3, t1, t3, u);
    out[0] = lerpK(B1, B2, t1, t2, u);
  }
  if (i <= 2 || i >= I.FACE_UP) {
    const f2 = f * f, f3 = f2 * f, h = t2 - t1;
    out[1] = (2 * f3 - 3 * f2 + 1) * p1y + (f3 - 2 * f2 + f) * h * S[14] + (-2 * f3 + 3 * f2) * p2y + (f3 - f2) * h * S[15];
  } else {
    const A1 = lerpK(p0y, p1y, t0, t1, u), A2 = lerpK(p1y, p2y, t1, t2, u), A3 = lerpK(p2y, p3y, t2, t3, u);
    const B1 = lerpK(A1, A2, t0, t2, u), B2 = lerpK(A2, A3, t1, t3, u);
    out[1] = lerpK(B1, B2, t1, t2, u);
  }
  void n;
  return out;
}
export const _crSegCheck = { crSeg, crSegPoint, footBend };

const _cp = new Float64Array(NP * 2);
const _o = [0, 0];

// Surface point at (xs, t), t in [0, NP-1] along the cross-section.
const _bz = [0, 0, 0], _by = [0, 0, 0], _bt = [0, 0, 0];
// (paddling in, a deep takeoff's swell coming in, the last spot's shape remembered for the moment, exactly: stepPaddle asks for ~60
// points a step at one xs, each worked out afresh, phaseAt and controlPoints with the swell's; and resetRider's leadDrift runs the
// whole paddle-in that way, ~300 ms on Pipe as the wave started, a stall to ~10 fps (the user, 2026-12-09). Keyed by the moment as
// swellMemo (and the swell on or off), and only before the peak breaks (RIDE.time < 0), not under swellTall's held stage)
let _sfKey = null; const _sfMap = new Map(); // (xs -> [s, the points]; frameAt asks for xs and 5 cm either side, so a few spots)
let _cpAt = _cp; // (the points surface reads: _cp, or a remembered spot's)
export function surface(xs, t, out = [0, 0, 0]) {
  let s;
  if (WAVE.built && RIDE.time < 0 && !WAVE.bar && !_held) {
    const k = `${RIDE.time}|${RIDE.swell}|${RIDE.seq}|${RIDE.front}|${RIDGE.c}|${RIDGE.at}|${SHAPE.ver}|${SCALE}|${WAVE.id}|${SIZE}`;
    if (k !== _sfKey) { _sfKey = k; _sfMap.clear(); }
    let e = _sfMap.get(xs);
    if (!e) { if (_sfMap.size > 64) _sfMap.clear(); const sp = phaseAt(xs); e = [sp, controlPoints(sp, new Float64Array(NP * 2), SCALE, xs)]; _sfMap.set(xs, e); }
    s = e[0]; _cpAt = e[1];
  } else { s = phaseAt(xs); controlPoints(s, _cp, SCALE, xs); _cpAt = _cp; }
  crPoint(_cpAt, t, _o);
  out[0] = xs; out[1] = _o[1]; out[2] = _o[0];
  // (a face lip's bulge, faceLipBulge: the point pushed out along the face's normal, from the curve either side of it)
  if (WAVE.built && t > 3.5 && t < 14.2) {
    const [D, a] = faceLipBulgeOf(xs, s), K = faceLipBulgeAt(s) * a;
    if (D > 0 && K > 0) {
      for (let k = 0; k < 3; k++) { crPoint(_cpAt, t + (k - 1) * 0.02, _o); _bz[k] = _o[0]; _by[k] = _o[1]; _bt[k] = t + (k - 1) * 0.02; }
      bulgeSlice(_cpAt, D, _bz, _by, _bt, 3, K);
      out[1] = _by[1]; out[2] = _bz[1];
    }
  }
  return out;
}

// Cross-section polyline for a given xs: arrays of z, y, t.
export function slice(xs, perSeg = 10) {
  const s = phaseAt(xs), cp = controlPoints(s, undefined, SCALE, xs);
  const count = (NP - 1) * perSeg + 1;
  const z = new Float64Array(count), y = new Float64Array(count), t = new Float64Array(count);
  const o = [0, 0];
  for (let i = 0; i < count; i++) {
    const tt = i / perSeg;
    crPoint(cp, tt, o);
    z[i] = o[0]; y[i] = o[1]; t[i] = tt;
  }
  if (WAVE.built) { const [D, a] = faceLipBulgeOf(xs, s), K = faceLipBulgeAt(s) * a; if (D > 0 && K > 0) bulgeSlice(cp, D, z, y, t, count, K); } // (a face lip's bulge, as surface)
  return { z, y, t, count };
}

// Outward (air-side) 2D normal [nz, ny] for a polyline segment going a -> b.
export function segNormal(az, ay, bz, by) {
  const dz = bz - az, dy = by - ay;
  const l = Math.hypot(dz, dy) || 1;
  return [-dy / l, dz / l];
}

// All places where the vertical line at z crosses the slice.
// Returns [{y, t, ny}] where ny is the outward normal's y component
// (ny > 0: water below this point; ny < 0: water above, i.e. a roof).
export function verticalHits(sl, z) {
  const hits = [];
  for (let i = 0; i < sl.count - 1; i++) {
    const z0 = sl.z[i], z1 = sl.z[i + 1];
    if ((z0 - z) * (z1 - z) > 0 || z0 === z1) continue;
    const f = (z - z0) / (z1 - z0);
    const y = sl.y[i] + (sl.y[i + 1] - sl.y[i]) * f;
    const [, ny] = segNormal(z0, sl.y[i], z1, sl.y[i + 1]);
    hits.push({ y, t: sl.t[i] + (sl.t[i + 1] - sl.t[i]) * f, ny });
  }
  return hits;
}

// First crossing of the 2D segment (az,ay)->(bz,by) with the slice.
export function segmentHit(sl, az, ay, bz, by) {
  let best = null;
  const rz = bz - az, ry = by - ay;
  for (let i = 0; i < sl.count - 1; i++) {
    const cz = sl.z[i], cy = sl.y[i];
    const sz = sl.z[i + 1] - cz, sy = sl.y[i + 1] - cy;
    const den = rz * sy - ry * sz;
    if (Math.abs(den) < 1e-12) continue;
    const qz = cz - az, qy = cy - ay;
    const a = (qz * sy - qy * sz) / den; // along movement
    const b = (qz * ry - qy * rz) / den; // along slice segment
    if (a < 0 || a > 1 || b < 0 || b > 1) continue;
    if (!best || a < best.a) {
      const [nz, ny] = segNormal(cz, cy, sl.z[i + 1], sl.y[i + 1]);
      best = { a, t: sl.t[i] + (sl.t[i + 1] - sl.t[i]) * b, nz, ny };
    }
  }
  return best;
}

// (the built wave's functions need the shape state and tubeAt: handed over here, src/waves/built.js env)
builtEnv.SHAPE = SHAPE; builtEnv.tubeAt = tubeAt; builtEnv.aheadOfBreak = aheadOfBreak; builtEnv.barrelEnd = barrelEnd; builtEnv.setTube = (a) => SET_TUBE[a] ?? 0;
