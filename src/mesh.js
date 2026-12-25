// Geometry: the water's cross-section table, a lip lookup table for the GPU
// particle emitters, and simple primitives for the surfer and board.

import { swellWide, NP, FAR, phaseAt, surface, WAVE, controlPoints, crPoint, SHAPES, withShape, ridgeAt, sizeFor, shapeU, shapeSet, shoulderBlend, leanAt, faceLipAt, curtainFoam, faceLipBulgeAt, faceLipBulgeOf, sizeWide, ballFor, endTaperDraw } from './wave.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function sliceXs() {
  const xs = [-FAR, -800, -400, -200, -120, -90, -70];
  for (let x = -60; x < -40; x += 2) xs.push(x);
  for (let x = -40; x < 60; x += 0.5) xs.push(x);
  for (let x = 60; x < 120; x += 2) xs.push(x);
  xs.push(120, 160, 250, 400, 800, FAR);
  return xs;
}

// Water: drawn on the GPU from a table of cross-sections. The CPU builds
// the table once per wave (the cross-section shape, foam and translucency at
// TABLE.rows phases through the breaking cycle, at size 1); every frame it
// sends the GPU each slice's position and current phase (sections and sets
// change these), and the vertex shader builds the surface from the table.
export const WATER_XS = sliceXs();
export const PER_SEG = 10;
export const COLS = (NP - 1) * PER_SEG + 1 + 2; // plus far-flat ocean at each end
export const TABLE = { rows: 512, sMin: -15, sMax: 15 };

// vec4 per (row, column): [z, y, foam, thin] at scale 1. A wave with shape sets (Trestles) gets one table per
// set, one after the other; the shader blends the two it's between (W.setA, W.setB, W.blend).
export function buildWaterTable() {
  const n = SHAPES.length, one = TABLE.rows * COLS * 4;
  if (n === 1) return buildWaterTableSet();
  const data = new Float32Array(n * one);
  for (let i = 0; i < n; i++) data.set(withShape(i, buildWaterTableSet), i * one);
  return data;
}
function buildWaterTableSet() {
  const { rows, sMin, sMax } = TABLE;
  const data = new Float32Array(rows * COLS * 4);
  const cp = new Float64Array(NP * 2), o = [0, 0];
  for (let r = 0; r < rows; r++) {
    const s = sMin + ((sMax - sMin) * r) / (rows - 1);
    controlPoints(s, cp, 1);
    for (let j = 0; j < COLS; j++) {
      const k = (r * COLS + j) * 4;
      if (j === 0) { data.set([-FAR, 0, 0, 0], k); continue; }
      if (j === COLS - 1) { data.set([FAR, 0, 0, 0], k); continue; }
      const t = (j - 1) / PER_SEG;
      crPoint(cp, t, o);
      data.set([o[0], o[1], WAVE.foamVisual(s, t, 0), WAVE.thin(s, t)], k);
    }
  }
  return data;
}

// Triangle indices for the water grid (slices x columns).
export function buildWaterIndices() {
  const nx = WATER_XS.length;
  const idx = new Uint32Array((nx - 1) * (COLS - 1) * 6);
  let q = 0;
  for (let i = 0; i < nx - 1; i++) {
    for (let j = 0; j < COLS - 1; j++) {
      const a = i * COLS + j, b = a + 1, c = a + COLS, d = c + 1;
      idx[q++] = a; idx[q++] = c; idx[q++] = b;
      idx[q++] = b; idx[q++] = c; idx[q++] = d;
    }
  }
  return idx;
}

// Each slice's position and its phase right now, two vec4s per slice: [xs, phase, shape, size] (shape: the place on a `ridges`
// wave's shape scale, Raglan+ plain -> section, a built wave crumbly -> wall -> section by how it breaks; size: a built wave's
// size along its stretch, 1 elsewhere), then [phase2, blend, 0, 0]: whitewater beside a shoulder drawn blended toward the
// shoulder's stage (wave.js shoulderBlend; blend 0 elsewhere).
// Per slice, SLICE_STRIDE floats (4 vec4s): [xs, phase, shape, size], [phase2, blend, lean, faceLip], [bulgeK, bulgeD, ball, curtainFoam], [taper phase, taper shape, taper blend, 0] (the rest free: plans/2026-11-30-builder-wave-detail.md step 3's bend)
export const SLICE_STRIDE = 16;
export function slicePhases(out = new Float32Array(WATER_XS.length * SLICE_STRIDE)) {
  for (let i = 0; i < WATER_XS.length; i++) {
    const x = WATER_XS[i], s = phaseAt(x), sb = WAVE.built ? shoulderBlend(x) : null, k = i * SLICE_STRIDE;
    const td = WAVE.built ? endTaperDraw(x, s) : null; // (the end's taper, drawn as a blend: wave.js endTaperDraw; 12-14)
    out[k] = x; out[k + 1] = td ? td.s0 : s; out[k + 2] = td ? td.u0 : shapeSet(shapeU(x)); out[k + 3] = sizeWide(x, s); // (eased behind the curl, as wave.js controlPoints; across and up)
    out[k + 4] = sb ? sb.s2 : s; out[k + 5] = sb ? sb.w : 0; out[k + 6] = leanAt(x, s); out[k + 7] = faceLipAt(x, s); // (6: how steep within its shape, wave.js leanAt; 7: a face lip, how far down the face, wave.js faceLipAt)
    { const fb = faceLipBulgeOf(x, s); out[k + 8] = faceLipBulgeAt(s) * fb[1]; out[k + 9] = fb[0]; } out[k + 10] = ballFor(x, s); out[k + 11] = curtainFoam(x); out[k + 12] = td ? td.s1 : 0; out[k + 13] = td ? td.uT : 0; out[k + 14] = td ? td.w : 0; out[k + 15] = swellWide(x, s); // (15: a deep takeoff's swell stretched across, wave.js swellWide) // (8: the face lip bulge's size here, 9: the depth its water has come down to, wave.js faceLipBulgeOf; 10: a barrel end's ball, heights only, wave.js ballFor)
  }
  return out;
}

// Lip table for particle emitters: per xs, four vec4s:
//   [tipY, tipZ, dirY, dirZ], [tubeCenterY, tubeCenterZ, phase, white],
//   [crestY, crestZ, plume, impact] (plume: spray blowing back off the crest;
//   impact: whitewater bursting up where the lip lands), [landY, landZ, 0, 0]
//   (where the lip's curtain meets the water: its lowest point past the tip, the
//   impact's spot; a built wave's lipT is up at the crest, so the tip stayed 2-3 m
//   up when the lip had landed and the impact never showed, the user, 2026-12-10)
export const LIP = { x0: -45, step: 0.5, count: 121 }; // (every 0.5 m, was 0.25: a cross-section each costs, ~2.3 ms a frame on a built wave's
// barrels (Pipe, Haleiwa) at 0.25, half that now; the particles only spawn from it, and nearest-neighbour at 0.5 m doesn't show. The
// user, 2026-12-01: Pipe at 25 fps. The shader reads x0/step/count from the frame, renderer.js)
export function buildLipTable(data = new Float32Array(LIP.count * 16)) {
  // (each cross-section's shape is worked out once and every point read off it: the same numbers as
  // calling surface() for each point, which redid the wave shape 18 times per xs, every frame)
  const cp = new Float64Array(NP * 2), o = [0, 0];
  const at = (t, out) => { crPoint(cp, t, o); out[1] = o[1]; out[2] = o[0]; return out; };
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], d = [0, 0, 0];
  for (let i = 0; i < LIP.count; i++) {
    const xs = LIP.x0 + i * LIP.step;
    const s = phaseAt(xs);
    controlPoints(s, cp, undefined, xs);
    const tipT = WAVE.lipT;
    at(tipT, a);
    at(tipT + 0.15, b);
    at(12.6, c);
    let dy = b[1] - a[1], dz = b[2] - a[2];
    const l = Math.hypot(dy, dz) || 1;
    // How active the whitewater is here (drives crest spray and mist).
    const white = WAVE.white(s);
    // The crest: the highest point of the cross-section's top.
    let best = -1e9;
    for (let t = 3.0; t <= 6.5; t += 0.25) { at(t, b); if (b[1] > best) { best = b[1]; d[1] = b[1]; d[2] = b[2]; } }
    const plume = WAVE.plume ? WAVE.plume(s, xs) : 0; // (xs: a built wave's by its shape there)
    const impact = WAVE.lipImpact ? WAVE.lipImpact(s, xs) : 0; // (xs: a built wave's by its shape there)
    let landY = 1e9, landZ = 0;
    if (impact > 0) for (let t = tipT + 0.25; t <= 11; t += 0.25) { at(t, b); if (b[1] < landY) { landY = b[1]; landZ = b[2]; } }
    if (landY > 1e8) { landY = a[1]; landZ = a[2]; }
    data.set([a[1], a[2], dy / l, dz / l, (a[1] + c[1]) * 0.5, (a[2] + c[2]) * 0.5, s, white, d[1], d[2], plume, impact, landY, landZ, 0, 0], i * 16);
  }
  return data;
}

// Unit primitives (pos + normal, 6 floats).
export function boxMesh() {
  const f = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [0, 0, -1], [1, 0, 0]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const v = [];
  for (const [n, u, w] of f) {
    const corner = (su, sw) => [n[0] * 0.5 + u[0] * su * 0.5 + w[0] * sw * 0.5, n[1] * 0.5 + u[1] * su * 0.5 + w[1] * sw * 0.5, n[2] * 0.5 + u[2] * su * 0.5 + w[2] * sw * 0.5];
    const c = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    for (const k of [0, 1, 2, 0, 2, 3]) v.push(...c[k], ...n);
  }
  return new Float32Array(v);
}

export function sphereMesh(lat = 10, lon = 16) {
  const v = [];
  const pt = (i, j) => {
    const th = (i / lat) * Math.PI, ph = (j / lon) * Math.PI * 2;
    return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
  };
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      for (const p of [a, c, b, a, d, c]) v.push(p[0] * 0.5, p[1] * 0.5, p[2] * 0.5, ...p);
    }
  }
  return new Float32Array(v);
}

// Surfboards, in board space: x along the board (+x = nose), y up, z across.
// Each is built in two pieces over [u0, u1] of the length (u = -1 tail .. +1
// nose) so the nose can be a different color. Each wave picks its board
// (`board` in the wave definition; the fish by default).
//   fish: a 5'0" mini, short and wide, a round nose and a round tail, flat
//     rocker, a quad (1.52 m).
//   shortboard: a 6'6" (1.98 m) thruster for heavy barrels: narrower, a
//     pointed nose, a rounded pin tail, and much more rocker (a strong nose
//     kick and some tail lift) so it fits the curve of a steep face.
const clampU = (x) => Math.min(1, Math.max(0, x));
const planform = (W, a, b, uCut) => {
  let max = 0;
  for (let u = -1; u <= 1; u += 0.01) max = Math.max(max, Math.pow(1 - u, a) * Math.pow(1 + Math.max(u, uCut), b));
  return (u) => { const uu = Math.max(u, uCut); return (W * Math.pow(1 - uu, a) * Math.pow(1 + uu, b)) / max; };
};
export const BOARDS = {
  // A 5'0" x 20 1/2" mini (first 5'4"; the user, 2026-12-25, from a photo of a shop board; no branding): an egg-like outline, widest right
  // at the middle, a wide, round nose and a round tail, no swallow. Traced off the photo (width / widest, by u): nose 0.32 at
  // 0.95, 0.53 at 0.87, 0.71 at 0.75, 0.90 at 0.5, 0.98 at 0.25; tail 0.89 at -0.49, 0.73 at -0.73, 0.54 at -0.9, ~0.32 at its
  // end. The photo's outline reads ~19" wide; boards of this shape at 5'4" are ~20 1/2"-21", so 20 1/2".
  fish: {
    half: 0.762, // 5'0" (the user, 2026-12-25; was 5'4")
    width: (u) => 0.26 * (1 - Math.max(u, -0.975) ** 2) ** (u > 0 ? 0.45 : 0.4),
    notch: 0,
    // less rocker (the user, 2026-12-25, with a second photo of the shape: low and flat through the middle): a gentle, longer
    // curve up to ~1.8" (4.5 cm) at the nose and ~0.5" (1.2 cm) at the tail (was a kick from u = 0.35 to 3.2", and 0.8")
    rocker: (u) => 0.045 * Math.max(0, u - 0.2) ** 2 / 0.64 + 0.012 * Math.max(0, -u - 0.5) ** 2 / 0.25,
    thick: (u) => 0.034 * (1 - 0.55 * u * u),
    noseFrom: 0.6, // where the colored nose starts (u)
    stance: [-0.49, -0.02], // back and front foot (m from the middle; the back foot in a little for the 5'0")
    padAt: -0.572, // the traction pad's middle, m: 1.5" further forward than the shortboards' 80% back (the user, 2026-12-25)
    // fins: [along (m from the middle), across (m, + = rider's left), height, length]
    // a quad (the user, 2026-12-25; the shape's photos show fin boxes for one; was twin keels): the front pair out near the rails,
    // the back pair further back and further in
    fins: [[-0.47, 0.165, 0.105, 0.12], [-0.47, -0.165, 0.105, 0.12], [-0.6, 0.115, 0.09, 0.1], [-0.6, -0.115, 0.09, 0.1]],
    stringer: [1.41, -0.02], // length, center (nose to tail, as in the photo)
  },
  shortboard: {
    half: 0.99,
    width: planform(0.245, 0.62, 0.32, -0.985), // 19.5" wide, widest just behind the middle; pointed nose, narrow pin tail
    notch: 0,
    // one continuous curve from a flat middle, like the 6'0" (the user, 2026-12-14): u^2 + u^6 in the 6'0"'s proportions (it was
    // a gentle curve with kicks from u = 0.45 and -0.4), then less of it (the same day): a step-up's ~5.75" (14.6 cm) nose and
    // ~2.6" (6.6 cm) tail, a little more than the 6'0"'s 4.6" and 2.25" (was 6.9" and 3.1")
    rocker: (u) => (u > 0 ? 0.081 * u * u + 0.065 * u ** 6 : 0.0437 * u * u + 0.0224 * u ** 6),
    thick: (u) => 0.031 * (1 - 0.6 * u * u),
    noseFrom: 0.72,
    stance: [-0.64, -0.08], // back foot over the fins
    fins: [[-0.72, 0.15, 0.11, 0.13], [-0.72, -0.15, 0.11, 0.13], [-0.88, 0, 0.11, 0.13]], // thruster
    stringer: [1.7, -0.05],
  },
  // Trestles: a 5'11" x 19" performance shortboard (the user, 2026-11-19; the shape inspired by a well-known high-
  // performance shortboard, no branding): a moderately pulled-in nose, a rounded squash tail, lower, more continuous
  // rocker than the 6'6" barrel board, a thruster. Plain white.
  perf511: {
    half: 0.90,
    width: planform(0.243, 0.58, 0.3, -0.955), // 19" wide, widest just behind the middle; the tail cut off wider than a pin (squash)
    notch: 0,
    rocker: (u) => 0.035 * u * u + 0.1 * Math.max(0, u - 0.45) ** 2 / 0.3025 + 0.03 * Math.max(0, -u - 0.45) ** 2 / 0.3025,
    thick: (u) => 0.03 * (1 - 0.6 * u * u),
    noseFrom: 0.72,
    stance: [-0.58, -0.06], // back foot over the fins
    fins: [[-0.65, 0.14, 0.1, 0.12], [-0.65, -0.14, 0.1, 0.12], [-0.8, 0, 0.1, 0.12]], // thruster
    stringer: [1.55, -0.05],
  },
  // Haleiwa and Tunas: a 6'0" x 19 1/4" x 2 7/16" performance shortboard for good, powerful waves (the user, 2026-12-11: modelled after a
  // well-known 6'0" North Shore performance shape, no branding): a little more length and nose than Trestles' 5'11", a touch more
  // rocker through the nose and tail for steep, hollow faces (less than Pipe's 6'6" step-up), a rounded pin tail (between the
  // 5'11"'s squash and the step-up's pin) that holds in the barrel and draws a clean line, a thruster. Plain white.
  // Its rocker and volume from the shape's published profile (the user, 2026-12-14: it had too much rocker; this one is subtler,
  // with more volume forward): a medium nose rocker, ~4.6" (11.8 cm), and a medium-high tail, ~2.25" (5.7 cm), both a continuous
  // curve from a flat middle (u^2 + u^6, fitted to the traced profile within ~0.4 cm); a fuller nose (12.3" a foot back, was 11.1")
  // and a narrower tail (14.4", was 17.8"), widest ~3" behind the middle (was 11.5"), and thickest a little ahead of the middle.
  perf60: {
    half: 0.914,
    width: planform(0.2445, 0.67, 0.57, -0.97), // 19 1/4" at its widest, ~3" behind the middle; the tail drawn in to a rounded pin
    notch: 0,
    rocker: (u) => (u > 0 ? 0.0655 * u * u + 0.0525 * u ** 6 : 0.0377 * u * u + 0.0193 * u ** 6),
    thick: (u) => 0.031 * (1 - 0.6 * (u - 0.1) ** 2),
    noseFrom: 0.72,
    stance: [-0.59, -0.06], // back foot over the fins
    fins: [[-0.66, 0.14, 0.1, 0.12], [-0.66, -0.14, 0.1, 0.12], [-0.82, 0, 0.1, 0.12]], // thruster
    stringer: [1.6, -0.05],
  },
  // A 9'6" x 19.5" gun (built waves on big swells, the user, 2026-11-22): long and narrow, a pointed nose and a pin tail, a
  // gentle, continuous rocker (it drops in early and holds a line at speed), a thruster; the rider stands back over the fins.
  gun: {
    half: 1.45,
    width: planform(0.248, 0.78, 0.5, -0.99), // 19.5" at its widest, a little ahead of the middle; drawn in to points at both ends
    notch: 0,
    rocker: (u) => 0.03 * u * u + 0.12 * Math.max(0, u - 0.55) ** 2 / 0.2025 + 0.04 * Math.max(0, -u - 0.55) ** 2 / 0.2025,
    thick: (u) => 0.042 * (1 - 0.6 * u * u),
    noseFrom: 0.78,
    stance: [-0.98, -0.44], // back foot over the fins
    fins: [[-1.1, 0.13, 0.12, 0.14], [-1.1, -0.13, 0.12, 0.14], [-1.28, 0, 0.12, 0.14]], // thruster
    stringer: [2.6, -0.02],
  },
  // A 9'0" noserider (Queens; was 9'6", the user had it shortened): 23" wide, a wide round nose
  // (for standing on it) and a squared tail, thick and flat with only a little nose kick (less than
  // before: a noserider wants a flat nose) and a little tail kick, one big fin. Seafoam with a turquoise rail (the user's pick).
  // faceTilt: on a steep face it sits mostly level with the wave-side rail cut in (surfer.js).
  longboard: {
    half: 1.37,
    width: planform(0.292, 0.22, 0.42, -0.95), // 23" wide; the nose stays wide (round), the tail squares off
    notch: 0,
    rocker: (u) => 0.012 * u * u + 0.055 * Math.max(0, u - 0.6) ** 2 / 0.16 + 0.04 * Math.max(0, -u - 0.75) ** 2 / 0.0625,
    thick: (u) => 0.07 * (1 - 0.45 * u * u),
    noseFrom: 0.88,
    stance: [-0.19, 0.17], // the middle spot: feet either side of the middle of the board, close together (36 cm; was 54: the user, 2026-11-18, a longboarder stands narrower)
    tailStance: [-1.0, -0.52], // the tail spot (pivots): back foot a little ahead of the fin, front foot close behind it (moved forward 0.1 m: the user felt she was slightly too far back)
    noseStance: [0.9, 1.23], // on the nose: back foot close behind, front toes over the nose (hang five; 33 cm apart, was 49)
    tenStance: [1.17, 1.21], tenSide: 0.09, // hang ten: both feet up at the nose, side by side 18 cm apart, toes over
    fins: [[-1.18, 0, 0.23, 0.26]], // single fin
    stringer: [2.55, 0],
    faceTilt: 0.35,
    rollK: 0.8, // 80% of the shortboards' rail roll in turns (was 0.5, the user, 2026-12-13: no tilt on turns; a log on its rail ~25-40 deg from the middle)
    // Seafoam green with a turquoise border all the way round the edge (the user's pick; was pink).
    // `rail` draws the edge as its own band (boardMesh part 'rail'): the outer railS of the ring.
    colors: { deck: [0.62, 0.89, 0.76], nose: [0.62, 0.89, 0.76], rail: [0.0, 0.76, 0.8] },
    railS: 0.68, // the border: ring faces within asin(0.68) = 43 deg of the rail line (outer ~25% of each side from above)
  },
};
// The girl's longboard: an 8'6" (2.59 m) of the same shape, 15 cm shorter than the 9'0" (the user, 2026-12-22: so her two steps
// up to the nose aren't as big, ~1.0 m each, were 1.1). Drawing only: the riding is the 9'0"'s (rider.js). Her middle stance
// is 8 cm further up the board (the user, 2026-12-22: up slightly), so each step to the nose is ~0.93 m; the nose, hang ten and
// tail spots and the fin keep their distance from the nose or tail (each 7.5 cm nearer the middle).
{
  const L = BOARDS.longboard, d = L.half - 1.295, inN = ([a, b]) => [a - d, b - d], inT = ([a, b]) => [a + d, b + d];
  BOARDS.longboard86 = { ...L, half: 1.295, stance: L.stance.map((x) => x + 0.08), noseStance: inN(L.noseStance), tenStance: inN(L.tenStance), tailStance: inT(L.tailStance),
    fins: L.fins.map(([x, ...r]) => [x + d, ...r]), stringer: [L.stringer[0] * 1.295 / L.half, L.stringer[1]] };
}
export const BOARD_HALF_LENGTH = BOARDS.fish.half;
// part: 'all', or 'body' / 'rail' to split off the edge band (shape.railS) so it can be its own color.
export function boardMesh(shape = BOARDS.fish, u0 = -1, u1 = 1, segs = 28, ring = 14, part = 'all') {
  const L = shape.half, width = shape.width, rocker = shape.rocker, thick = shape.thick;
  const NOTCH = shape.notch;
  const notchAt = (u, c) => NOTCH * clampU((-u - 0.82) / 0.18) * (1 - Math.abs(c));
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const u = u0 + (u1 - u0) * (i / segs);
    const w = Math.max(width(u), 0.004), y0 = rocker(u), th = thick(u);
    const row = [];
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      // Flatter deck and bottom, rounded rails.
      const sy = Math.sign(s) * Math.pow(Math.abs(s), 0.6);
      const p = [u * L + notchAt(u, c), y0 + th * sy, w * c];
      const n = [0, sy / th, c / w];
      const l = Math.hypot(...n);
      row.push([p, [n[0] / l, n[1] / l, n[2] / l]]);
    }
    pts.push(row);
  }
  const v = [];
  const push = ([p, n]) => v.push(...p, ...n);
  const keep = (k) => {
    if (part === 'all') return true;
    const isRail = Math.abs(Math.sin(((k + 0.5) / ring) * Math.PI * 2)) < shape.railS;
    return (part === 'rail') === isRail;
  };
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < ring; k++) {
      if (!keep(k)) continue;
      const a = pts[i][k], b = pts[i][(k + 1) % ring], c = pts[i + 1][k], d = pts[i + 1][(k + 1) % ring];
      push(a); push(c); push(b); push(b); push(c); push(d);
    }
  }
  // Cap the tail end (part of the border when there is one).
  if (u0 <= -1 && part !== 'body') {
    const row = pts[0], ctr = [u0 * L + NOTCH * 0.9, rocker(u0), 0];
    for (let k = 0; k < ring; k++) {
      push([ctr, [-1, 0, 0]]); push([row[(k + 1) % ring][0], [-1, 0, 0]]); push([row[k][0], [-1, 0, 0]]);
    }
  }
  return new Float32Array(v);
}

// Unit cylinder along y (-0.5..0.5), radius 0.5, smooth sides and flat caps.
// Used for the surfer's limbs and torso (joints are covered by spheres).
// A cone: base radius 0.5 at y = -0.5, its tip at y = 0.5, smooth sides (the Santa hat, main.js hatObjects).
export function coneMesh(seg = 20) {
  const v = [], k = 1 / Math.hypot(1, 0.5);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    v.push(c0 * 0.5, -0.5, s0 * 0.5, c0 * k, 0.5 * k, s0 * k, 0, 0.5, 0, Math.cos(am) * k, 0.5 * k, Math.sin(am) * k, c1 * 0.5, -0.5, s1 * 0.5, c1 * k, 0.5 * k, s1 * k);
    v.push(0, -0.5, 0, 0, -1, 0, c1 * 0.5, -0.5, s1 * 0.5, 0, -1, 0, c0 * 0.5, -0.5, s0 * 0.5, 0, -1, 0);
  }
  return new Float32Array(v);
}
export function cylinderMesh(seg = 16) {
  const v = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const P = (c, s, y) => [c * 0.5, y, s * 0.5];
    // side
    for (const [c, s, y] of [[c0, s0, -0.5], [c1, s1, 0.5], [c1, s1, -0.5], [c0, s0, -0.5], [c0, s0, 0.5], [c1, s1, 0.5]]) v.push(...P(c, s, y), c, 0, s);
    // caps
    for (const y of [-0.5, 0.5]) {
      const ny = Math.sign(y);
      for (const [c, s] of [[0, 0], [c0, s0], [c1, s1]]) v.push(c * 0.5, y, s * 0.5, 0, ny, 0);
    }
  }
  return new Float32Array(v);
}
