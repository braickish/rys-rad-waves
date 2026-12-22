// WGSL shaders. All share the Frame uniform (group 0, binding 0).

const common = /* wgsl */ `
struct Frame {
  viewProj: mat4x4f,
  invViewProj: mat4x4f,
  camPos: vec4f,    // xyz, time
  sunDir: vec4f,    // xyz, peel speed
  rider: vec4f,     // xyz, spray amount (0..1)
  riderVel: vec4f,  // xyz, dt
  spray: vec4f,     // spray direction xyz, frame index
  params: vec4f,    // lip table x0, step, count, wipeout burst
  misc: vec4f,      // x: particle scale (smaller on small waves), y: water ripple scale (finer on small waves),
                    // z: which way the wave peels in the world (WAVE.dir: 1 toward +x, -1 toward -x, a right seen from the beach), -
  // (The wave, its peel frame and the particle sim work along the wave: +x is ahead of the curl. dirX() places
  // that in the world; rider/riderVel/spray stay in the peel frame, camPos and everything drawn is in the world.)
  flow: vec4f,      // x: how far the water texture has flowed along the wave (m): the peel speed added up frame by frame;
                    // y: the peel speed beyond its smoothed value (m/s; main.js camPeel), for the spray
                    // z: how far it has flowed in toward the wave and up its face (m): the wave's speed added up (main.js flowIn)
                    // (not time x peel speed: on Trestles the speed changes, and that made the whole texture lurch)
                    // w: the ripples' extra along the wave on a bigger wave (main.js flowX, by the camera's smoothed peel; z is faster
                    // there too: rider.js waterFlowK, Raglan 1, Pipe ~2.1); the foam keeps to x
  hand: vec4f,      // xyz: where a dragging hand touches the face (peel frame), w: how much (0 = not dragging; rider.js handDrag)
  bend: vec4f,      // the shoulder's curve, wave.js BEND: phi(x) = x (k1 + x (k2 + x k3)) over BEND_X0-X1; w 1 when bent
  fx: vec4f,        // x: the barrel spitting (0-1, main.js spitLevel, wave.js spitNow), y: the wave's size (sizeK), z: the spitting mouth (m along the wave)
};
@group(0) @binding(0) var<uniform> F: Frame;
fn dirX(p: vec3f) -> vec3f { return vec3f(p.x * F.misc.z, p.y, p.z); } // peel frame <-> world (its own inverse)
// The shoulder's curve (wave.js BEND, bendPoint / bendVec: keep the two the same, x0 -100, x1 200, zb 60): the wave's frame
// bent, straight at the curl; then dirX into the world.
const BEND_X0 = -100.0; const BEND_X1 = 200.0; const BEND_ZB = 60.0;
fn bendPhi(x: f32) -> f32 { let c = clamp(x, BEND_X0, BEND_X1); return c * (F.bend.x + c * (F.bend.y + c * F.bend.z)); }
fn bendCz(x: f32) -> f32 {
  let c = clamp(x, BEND_X0, BEND_X1);
  var z = c * c * (F.bend.x / 2.0 + c * (F.bend.y / 3.0 + c * F.bend.z / 4.0));
  if (x != c) { z += (x - c) * sin(bendPhi(c)); }
  return z;
}
fn bendP(p: vec3f) -> vec3f {
  if (F.bend.w < 0.5) { return p; }
  let f = bendPhi(p.x); let zc = clamp(p.z, -BEND_ZB, BEND_ZB);
  return vec3f(p.x - zc * sin(f), p.y, bendCz(p.x) + zc * cos(f) + (p.z - zc));
}
fn bendV(v: vec3f, x: f32) -> vec3f {
  if (F.bend.w < 0.5) { return v; }
  let f = bendPhi(x); let c = cos(f); let s = sin(f);
  return vec3f(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
}

const HORIZON = vec3f(0.70, 0.84, 0.92);

fn sky(d: vec3f) -> vec3f {
  let sun = F.sunDir.xyz;
  let h = d.y;
  var c = mix(HORIZON, vec3f(0.16, 0.42, 0.78), pow(clamp(h, 0.0, 1.0), 0.55));
  let s = max(dot(d, sun), 0.0);
  c += vec3f(1.0, 0.9, 0.7) * pow(s, 900.0) * 10.0 + vec3f(1.0, 0.85, 0.6) * pow(s, 10.0) * 0.22;
  return c;
}

fn hash2(p: vec2f) -> f32 {
  let q = fract(p * vec2f(123.34, 456.21));
  let r = q + dot(q, q + 45.32);
  return fract(r.x * r.y);
}
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2f(1.0, 0.0)), u.x),
             mix(hash2(i + vec2f(0.0, 1.0)), hash2(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fogMix(col: vec3f, wpos: vec3f) -> vec3f {
  let d = length(F.camPos.xyz - wpos);
  return mix(col, HORIZON, 1.0 - exp(-d * 0.0045));
}
fn tonemap(c: vec3f) -> vec3f {
  return vibrance(c / (1.0 + max(vec3f(0.0), c - 0.8) * 0.6));
}
// More saturated, vibrant colors (2026-11-18, the user): muted colors are pushed the most, already-strong ones
// less, and greys and whites (foam, spray, clouds) not at all.
const VIBRANCE = 0.45;
fn vibrance(c: vec3f) -> vec3f {
  let lum = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  let sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  let k = 1.0 + VIBRANCE * (1.0 - clamp(sat * 1.6, 0.0, 1.0)) * smoothstep(0.0, 0.08, sat);
  return max(vec3f(lum) + (c - vec3f(lum)) * k, vec3f(0.0));
}
`;

export const skyWGSL = common + /* wgsl */ `
struct VO { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  var tri = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  let p = tri[i];
  var o: VO;
  o.pos = vec4f(p, 1.0, 1.0);
  o.ndc = p;
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(i.ndc, 1.0, 1.0);
  let d = normalize(w.xyz / w.w - F.camPos.xyz);
  return vec4f(tonemap(sky(d)), 1.0);
}
`;

export const waterWGSL = common + /* wgsl */ `
struct VO {
  @builtin(position) pos: vec4f,
  @location(0) wpos: vec3f,
  @location(1) n: vec3f,
  @location(2) attr: vec4f,
  @location(3) lumpK: f32,
  @location(4) fl: vec2f, // (a face lip: x how far down the face it has broken, y how far down the face this point is (0 crest, 1 trough))
  @location(5) pp: vec3f, // (the point in the wave's own frame: textures and the like go by it; wpos is bent into the world)
};
// The water surface, built from the cross-section table (see mesh.js).
struct WaterInfo { cols: u32, nx: u32, rows: u32, setA: u32, sMin: f32, sMax: f32, scale: f32, turquoise: f32, green: f32, blend: f32, setB: u32, ridges: f32, tube: f32, navy: f32, pipe: f32, slate: f32 };
const PIPE_FLATS = vec3f(0.22, 0.26, 0.29);
const PIPE_FACE = vec3f(0.12, 0.29, 0.30);
const PIPE_GLOW = vec3f(0.16, 0.25, 0.27);
const SLATE_FLATS = vec3f(0.32, 0.47, 0.59);
const SLATE_FACE = vec3f(0.14, 0.29, 0.39);
const SLATE_GLOW = vec3f(0.06, 0.16, 0.2);
@group(0) @binding(1) var<uniform> W: WaterInfo;
@group(0) @binding(2) var<storage, read> table: array<vec4f>;   // [z, y, foam, thin] per (row, col)
@group(0) @binding(3) var<storage, read> slices: array<vec4f>;  // per slice: [xs, phase, shape, size], [phase2, blend, lean, faceLip], [bulgeK, bulgeD, ball, curtainFoam], [taper phase, taper shape, taper blend, 0] (mesh.js slicePhases)

fn tableSet(si: u32, s: f32, j: u32) -> vec4f {
  let f = clamp((s - W.sMin) / (W.sMax - W.sMin), 0.0, 1.0) * f32(W.rows - 1u);
  let r0 = u32(floor(f));
  let r1 = min(r0 + 1u, W.rows - 1u);
  let base = si * W.rows * W.cols;
  return mix(table[base + r0 * W.cols + j], table[base + r1 * W.cols + j], f - floor(f));
}
// (a wave with shape sets, Trestles: set A blended toward set B, as wave.js controlPoints does)
// (a wave with ridges, Raglan+: set 0 blended toward the section shape, set 1, by this slice's ridge, as wave.js does)
fn tableAt(s: f32, j: u32, ridge: f32) -> vec4f {
  if (W.ridges > 0.5) { // (the place on the shape scale: two neighbouring sets mixed; the CPU keeps it within the sets)
    let i = u32(floor(ridge)); let f = smoothstep(0.0, 1.0, ridge - floor(ridge)); // (eased, as wave.js controlPoints: straight, a crease where it crossed a whole set)
    let p = tableSet(i, s, j);
    if (f <= 0.0001) { return p; }
    return mix(p, tableSet(i + 1u, s, j), f);
  }
  let a = tableSet(W.setA, s, j);
  if (W.blend <= 0.0 || W.setB == W.setA) { return a; }
  return mix(a, tableSet(W.setB, s, j), W.blend);
}
// Surface point for slice i, column j.
// (whitewater beside a shoulder: blended toward the shoulder's stage, phase2, by blend; wave.js shoulderBlend)
fn sliceBase(i: u32, j: u32) -> vec4f {
  let sl = slices[i * 4u];
  let e = tableAt(sl.y, j, sl.z);
  let sb = slices[i * 4u + 1u];
  if (sb.y <= 0.0) { return e; }
  // (the shape only: its own foam and glow stay. Blended toward an unbroken shoulder's, whitewater went see-through, its foam
  // toward none (the user, 2026-11-30: whitewater white); the physics' foam (wave.js foam) never took the blend)
  let m = mix(e, tableAt(sb.x, j, sl.z), sb.y);
  return vec4f(m.x, m.y, e.z, e.w);
}
// (the end of a shoulder ride's taper: blended point by point toward the crumble's stage on its own shape, foam and all; wave.js endTaperDraw)
fn sliceAt(i: u32, j: u32) -> vec4f {
  let e = sliceBase(i, j);
  let tp = slices[i * 4u + 3u];
  if (tp.z <= 0.0) { return e; }
  return mix(e, tableAt(tp.x, j, tp.y), tp.z);
}
fn surfacePoint(i: u32, j: u32) -> vec3f {
  let sl = slices[i * 4u];
  let e = sliceAt(i, j);
  if (j == 0u || j == W.cols - 1u) { return vec3f(sl.x, 0.0, e.x); }
  let sz = select(1.0, sl.w, sl.w > 0.0); // (a built wave's size along its stretch, eased behind the curl: wave.js sizeFor)
  // (the trough's depth isn't scaled: the flats in front are the fixed reference, as wave.js controlPoints keeps point 14's
  // height; eased in from the face's foot (t 13) to the trough (t 14), and the flats beyond (t 14-15) stay unscaled)
  let tc = f32(j - 1u) / f32((W.cols - 3u) / 15u);
  let ball = select(1.0, slices[i * 4u + 2u].z, slices[i * 4u + 2u].z > 0.0); // (a barrel end's ball: taller only, wave.js ballFor)
  let szy = mix(sz * ball, 1.0, smoothstep(13.0, 14.0, tc));
  let lz = slices[i * 4u + 1u].z; let kz = select(1.0, lz, lz > 0.0); // (how steep within its shape: narrower about the crest, wave.js leanAt)
  let z0 = e.x * W.scale * sz; // (lr: wave.js LEAN_REACH, the lean about the crest within it, the flats beyond just moved with it: widened
  // all the way out, the column next to the unscaled edge folded back over it, a sliver across the sky)
  // (then back to nothing over the next 1.5 reaches: wave.js leanReach)
  let lr = 10.0 * W.scale * sz; let u = abs(z0) / lr;
  let share = sign(z0) * select(max(0.0, 1.0 - (u - 1.0) / 1.5), u, u <= 1.0);
  let sw = select(1.0, slices[i * 4u + 3u].w, slices[i * 4u + 3u].w > 0.0); // (a deep takeoff's swell, stretched across: wave.js swellWide)
  return vec3f(sl.x, e.y * W.scale * szy, (z0 + (kz - 1.0) * lr * share) * sw);
}

@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var o: VO;
  let i = vi / W.cols;
  let j = vi % W.cols;
  let p = surfacePoint(i, j);
  var n = vec3f(0.0, 1.0, 0.0);
  if (j > 0u && j < W.cols - 1u) {
    let jt0 = max(j - 1u, 1u);
    let jt1 = min(j + 1u, W.cols - 2u);
    let i0 = select(i - 1u, 0u, i == 0u);
    let i1 = min(i + 1u, W.nx - 1u);
    let tu = surfacePoint(i, jt1) - surfacePoint(i, jt0);
    let tx = surfacePoint(i1, j) - surfacePoint(i0, j);
    n = normalize(cross(tu, tx));
  }
  let sl = slices[i * 4u];
  let e = sliceAt(i, j);
  let foam = e.z * select(1.0, slices[i * 4u + 2u].w, slices[i * 4u + 2u].w > 0.0); // (older whitewater goes patchy in the fragment shader, by phase, instead of fading by distance) (x the curtain's: wave.js curtainFoam, held off at the end of a shoulder ride until it collapses)
  // Broken whitewater is lumpy (2026-11-23): the surface bumps in and out along its normal, the lumps tumbling toward
  // the shore down the bore's front.
  // (any whitewater behind the curl, not the white ahead of it; on a barrel only once its tube has collapsed (phase 1.3):
  // before that the white is the thrown lip, a smooth curtain, and lumps bent its outline. W.tube 2: a built wave, per slice
  // by how much tube its shape has)
  let uz = select(sl.z, select(2.0 + (sl.z - 2.0) / 4.0, sl.z - 3.0, sl.z > 6.0), sl.z > 2.0); // (built: sl.z is the shape set; 2-6 the half-barrels, 4 per step of the scale, then the ledge: wave.js shapeSet)
  let tk = select(W.tube, smoothstep(2.3, 2.8, uz), W.tube > 1.5);
  let lumpFrom = mix(0.2, 1.3, clamp(tk, 0.0, 1.0));
  let lumpK = smoothstep(lumpFrom, lumpFrom + 0.7, sl.y);
  // (only as far out as the whitewater is drawn: past its toe the foam thins to nothing over the flats (the fragment shader's
  // apron), and so do its lumps. The table's foam runs on out to the far flats, and lumped there the flats rose and fell up to
  // ~30 cm with no white on them, a bump with an edge running out from the curl; on Haleiwa right where a barrel turns into a
  // section, whose lumps start almost at once (the user, 2026-12-01))
  let tcl = f32(max(j, 1u) - 1u) * 15.0 / f32(W.cols - 3u);
  let apronV = (1.0 - smoothstep(0.8, 1.4, sl.y) * smoothstep(12.3, 14.2, tcl)) * (1.0 - smoothstep(14.2, 14.5, tcl)); // (and none past the toe at any stage: the fragment shader's apron)
  let broken = lumpK * smoothstep(0.3, 0.8, foam) * apronV;
  let sz = select(1.0, sl.w, sl.w > 0.0);
  let lq = vec2f((sl.x + F.flow.x) * 0.35, p.z * 0.45 - F.camPos.w * 0.9);
  let lump = noise(lq) + 0.5 * noise(lq * 2.3 + vec2f(3.1, 0.0)) - 0.75;
  // (a face lip, wave.js faceLipAt: how far down the face this point is, crest 0 to trough 1, and the white band's own bulge)
  let flD = slices[i * 4u + 1u].w;
  let cy = surfacePoint(i, 1u + 4u * (W.cols - 3u) / 15u).y;
  let ty = surfacePoint(i, 1u + 14u * (W.cols - 3u) / 15u).y;
  let tc0 = f32(max(j, 1u) - 1u) * 15.0 / f32(W.cols - 3u);
  // (off the face: behind the crest -1; out in front past its foot 2, beyond the trough: -1 there too blended across the long
  // triangle out onto the flats from ~1 at the foot back down through the band's 0-0.4, a white line along the wave far out on the
  // flats wherever a face lip was (the user, 2026-12-01, Haleiwa))
  let fdown = select(select(-1.0, 2.0, tc0 >= 14.2), (cy - p.y) / max(0.3, cy - ty), tc0 > 3.5 && tc0 < 14.2);
  // (its bulge, in metres: wave.js faceLipBulge, the same formula, so the board rides up onto what you see; a low hump under the
  // white and a thicker roll at its leading edge, building as the water comes down; x the wave's size, slicePhases' bulgeK. The
  // lumps are the look only, +-25%)
  // (bD: the bulge's own depth, wave.js faceLipBulgeOf: at a patch's ends its size shrinks, not its depth)
  let bD = slices[i * 4u + 2u].y;
  let flTop = smoothstep(-0.02, min(0.2, 0.5 * bD), fdown);
  let flBand = select(0.0, (1.0 - smoothstep(bD - 0.2, bD + 0.05, fdown)) * flTop, bD > 0.0 && fdown > -0.05);
  let flFront = select(0.0, smoothstep(bD - 0.32, bD - 0.1, fdown) * (1.0 - smoothstep(bD - 0.1, bD + 0.08, fdown)) * flTop, bD > 0.0 && fdown > -0.05);
  let flBulge = (flBand * (0.03 + 0.03 * bD) + flFront * (0.05 + 0.07 * bD)) * slices[i * 4u + 2u].x;
  // (none under the board: the physics rides the smooth surface, and a lump's trough there, up to ~20 cm down, left the board
  // hovering over the white with a gap under it, on a floater most of all (the user, 2026-12-12). Smooth within ~1.5 m of the
  // surfer, full lumps again from 3 m)
  let nearB = smoothstep(1.5, 3.0, length(p - F.rider.xyz));
  let pd = p + n * (broken * lump * 0.3 * W.scale * sz * nearB + flBulge * (1.0 + 0.35 * lump));
  let pw = dirX(bendP(pd)); // (built along the wave, bent with the shoulder's curve and placed in the world)
  o.pos = F.viewProj * vec4f(pw, 1.0);
  o.wpos = pw;
  o.n = dirX(bendV(n, pd.x));
  o.pp = pd;
  o.attr = vec4f(sl.y, foam, e.w, f32(max(j, 1u) - 1u) * 15.0 / f32(W.cols - 3u)); // (w: the place along the cross-section, t)
  o.lumpK = lumpK;
  o.fl = vec2f(flD, fdown);
  return o;
}

fn ripple(q: vec2f, t: f32, a: vec4f) -> f32 {
  // (a: each octave's weight, faded where it's finer than the screen can show, rippleAA)
  return noise(q * 0.7) * 0.5 * a.x + noise(q * 1.9 + vec2f(t * 0.4, 0.0)) * 0.3 * a.y + noise(q * 4.7 + vec2f(0.0, t * 0.6)) * 0.15 * a.z // (the fine octave drifting in toward the wave too, with the flow: was - t, out and away, 2026-12-01)
    + noise(q * RIPPLE_FINE + vec2f(t * 0.3, 0.0)) * 0.08 * a.w; // (the finest: only up close, rippleAA)
}
// The ripples' octaves anti-aliased (the user, 2026-12-02, from the barrel: "shouldn't it feel faster from close up?"): an octave
// finer than ~2 pixels can't be drawn; it aliased into curved moire bands over the flats that crawled about on their own, not with
// the water, and up close there was nothing finer than ~0.4 m to rush past you. Each octave fades out as its cells shrink to
// under ~2.5 pixels (fw: how far q moves across one pixel), and a finest one, RIPPLE_FINE, shows only near the camera.
const RIPPLE_FINE = 11.0;
fn rippleAA(fw: f32) -> vec4f {
  let f = vec4f(0.7, 1.9, 4.7, RIPPLE_FINE) * fw;
  return vec4f(1.0) - smoothstep(vec4f(0.3), vec4f(0.65), f);
}

// Coarse water texture for the wave seen from further off: streaky ribs plus a
// mottled octave so it doesn't read as regular stripes.
// (a: each octave's weight, coarseAA: one finer than the screen can show is drawn as its mean, 0.5. Not anti-aliased, these drew the
// curved moire bands across the flats seen from the barrel, the user, 2026-12-02)
fn coarseTex(q: vec2f, t: f32, a: vec3f) -> f32 {
  let o = vec3f(noise(q), noise(q * 2.3 + vec2f(0.0, t * 0.3)), noise(vec2f(q.x * 0.6, q.y * 2.4) * 2.0 - vec2f(t * 0.2, 0.0)));
  return dot(mix(vec3f(0.5), o, a), vec3f(0.5, 0.3, 0.2));
}
fn coarseAA(fq: vec2f) -> vec3f {
  let f = vec3f(length(fq), 2.3 * length(fq), length(fq * vec2f(1.2, 4.8)));
  return vec3f(1.0) - smoothstep(vec3f(0.3), vec3f(0.65), f);
}

// The water texture's slopes at (along, up): the fine ripples (x, y) and the coarse ribs drawn up the face (z, w; slanted a
// little, the way the water draws up and along the wall).
const RIPPLE_SHADE = 0.6;
struct WaterTex { g: vec4f, rib: f32, h: f32 }
fn waterGrads(ax: f32, up: f32, t: f32, rk: f32) -> WaterTex {
  let q = vec2f(ax + F.flow.x + F.flow.w, up) * 1.8 * rk;
  let e = 0.02; // (was 0.06: the finest octave's cells are 0.09)
  let aa = rippleAA(length(fwidth(q)));
  let h0 = ripple(q, t, aa);
  let gx = (ripple(q + vec2f(e, 0.0), t, aa) - h0) / e;
  let gy = (ripple(q + vec2f(0.0, e), t, aa) - h0) / e;
  let fx = ax + F.flow.x + F.flow.w;
  let qc = vec2f((fx + up * 0.35) * 1.3, up * 0.6) * rk;
  let ca = coarseAA(fwidth(qc));
  let rib = coarseTex(qc, t, ca);
  let ec = 0.05;
  let cgx = (coarseTex(qc + vec2f(ec, 0.0), t, ca) - rib) / ec;
  let cgy = (coarseTex(qc + vec2f(0.0, ec), t, ca) - rib) / ec;
  return WaterTex(vec4f(gx, gy, cgx, cgy), rib, h0 - dot(aa, vec4f(0.25, 0.15, 0.075, 0.04))); // (h: about its own mean, whichever octaves are on)
}

@fragment fn fs(i: VO) -> @location(0) vec4f {
  let t = F.camPos.w;
  let peel = F.sunDir.w;
  let sun = F.sunDir.xyz;
  let v = normalize(F.camPos.xyz - i.wpos);
  var n = normalize(i.n);
  if (dot(n, v) < 0.0) { n = -n; } // looking at the inside of the lip from below

  // Water texture flows backward along x (the peel runs away from it) and
  // up the face (the wave moves through it).
  // (across the wave: z - y, which falls steadily from the flats in front (+z) up the face (-z, +y) whatever its steepness, flowing
  // with F.flow.z, the wave's speed added up: the water streams in toward the wave and up its face as the wave moves through it.
  // Was z + y - 1.5 t: on a face steeper than 45 deg z + y rises going up, so it flowed down the face and away across the flats, a
  // fixed 1.5 m/s on every wave; the user, 2026-12-01: "it almost looks like the wave is moving back out to sea")
  let rk = F.misc.y; // (ripples sized to the wave: finer on a small one)
  let ax = i.pp.x; // (along the wave, ahead of the curl, in its own frame: the texture flows with the peel whichever way it runs, bent or not)
  let w = waterGrads(ax, (i.pp.z - i.pp.y + F.flow.z) * 0.9, t, rk);
  let g = w.g;
  let rib = w.rib;
  let gx = g.x;
  let gy = g.y;
  let cgx = g.z;
  let cgy = g.w;
  let xa = dirX(bendV(vec3f(1.0, 0.0, 0.0), i.pp.x)); // (the 'along the wave' axis in the world, as bent here)
  let t1 = normalize(xa - n * dot(n, xa));
  let t2 = cross(n, t1);
  let dist = length(F.camPos.xyz - i.wpos);
  // Ripples on the sloped part of the wave, carrying on out across the flats
  // in front of it (weaker, fading out over ~50 m), not stopping at the bottom.
  let zb = i.pp.z;
  let flatsReach = smoothstep(-3.0, 3.0, zb) * (1.0 - smoothstep(14.0, 60.0, zb));
  let slope = max(smoothstep(0.03, 0.2, 1.0 - n.y), 0.65 * flatsReach);
  let detail = 0.09 * exp(-dist * 0.03) * slope;
  let coarse = 0.26 * smoothstep(4.0, 14.0, dist) * exp(-dist * 0.008) * slope;
  n = normalize(n - (t1 * (gx * detail + cgx * coarse * 1.3) + t2 * (gy * detail + cgy * coarse * 0.6)));

  // The surfer's shadow on the water (the real look): the body as a short segment up from where they stand,
  // seen along the sunlight; points behind it (away from the sun) within ~0.3 m of it are shaded.
  var shade = 1.0;
  let lit = smoothstep(0.0, 0.25, dot(normalize(i.n), F.sunDir.xyz)); // (only on water the sun lights: with the sun behind the wave, the face is already in its shade)
  if (F.misc.w > 0.9 && lit > 0.0) { // (0.75: real look, but no one to cast a shadow)
    let rw = dirX(bendP(F.rider.xyz));
    let sd = F.sunDir.xyz;
    let d = i.wpos - rw;
    let behind = -dot(d, sd);
    if (behind > 0.0) {
      let axis = vec3f(0.0, 1.5 * min(1.0, F.misc.x * 1.25 + 0.3), 0.0);
      let pq = d - sd * dot(d, sd);
      let pa = axis - sd * dot(axis, sd);
      let k = clamp(dot(pq, pa) / max(dot(pa, pa), 1e-4), 0.0, 1.0);
      let dd = length(pq - pa * k);
      shade = 1.0 - 0.38 * lit * (1.0 - smoothstep(0.12, 0.34, dd)) * smoothstep(-0.05, 0.1, behind) * (1.0 - smoothstep(6.0, 12.0, behind)); // (from the feet: it faded in over the first 0.3 m, a gap of lit water between the board and its shadow that read as the board hovering; the user, 2026-12-12)
    }
  }

  let phase = i.attr.x;
  let foamAmt = i.attr.y;
  let thin = i.attr.z;
  let tcol = i.attr.w;

  let fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  // On the flat water the sun's mirror image is damped (no ripples there to
  // break it up, so it blew out into a big white smear in front of the wave).
  let flatness = 1.0 - smoothstep(0.03, 0.2, 1.0 - abs(normalize(i.n).y));
  var refl = sky(reflect(-v, n));
  refl = mix(refl, min(refl, vec3f(1.05)), flatness);
  let deep = vec3f(0.01, 0.12, 0.19);
  let upper = vec3f(0.03, 0.34, 0.40);
  var body = mix(deep, upper, smoothstep(-0.5, 4.0, i.wpos.y));
  // Clear, shallow, sunlit water (W.turquoise, e.g. Queens): brighter turquoise throughout.
  body = mix(body, mix(vec3f(0.02, 0.36, 0.42), vec3f(0.08, 0.62, 0.6), smoothstep(-0.3, 1.2, i.wpos.y)), W.turquoise);
  // Cold, green water (W.green, Raglan: raglan-1/2.png in braickish/reference-images): bottle green, the flats a
  // greyer teal-green, the face a deeper emerald.
  body = mix(body, mix(vec3f(0.02, 0.105, 0.09), vec3f(0.035, 0.21, 0.14), smoothstep(-0.5, 4.0, i.wpos.y)), W.green);
  // North Shore water on a clear day (W.navy, Haleiwa, 2026-12-01: averaged from sunny photos of Haleiwa and the North Shore on
  // Wikimedia Commons): the flats a clear mid blue (photos ~66,107,145), the face a deeper blue-teal standing up out of them (~30,78,105:
  // darker than the flats, as the photos all have it), a little lighter and tealer toward the lip. Matched as drawn (flats 64,107,149,
  // face 27,78,105). Earlier takes matched overcast photos: grey-blue, and the face hardly darker than the flats.
  body = mix(body, mix(mix(vec3f(0.3, 0.46, 0.61), vec3f(0.11, 0.39, 0.52), smoothstep(0.0, 1.5, i.wpos.y)), vec3f(0.14, 0.5, 0.6), smoothstep(2.0, 4.5, i.wpos.y)), W.navy);
  // Pipe (W.pipe, 2026-12-02, the user: "match what real life Pipe looks like"; sampled from photos, research/pipeline-reef/photos
  // and the Surfline "essence of Pipeline" frames): the flats a grey-blue (~62,78,90), the face a deep teal (~19,48,54 to 35,76,83 in
  // sun) standing darker out of them right up to the lip, not lightening toward it.
  body = mix(body, mix(PIPE_FLATS, PIPE_FACE, smoothstep(0.0, 1.5, i.wpos.y)), W.pipe);
  // Hazards (W.slate, 2026-12-14, the user: Raglan and Hazards looked identical; from photos of Montana de Oro's Hazard Reef and
  // Central Coast surf): cold slate-blue water, not Raglan's emerald: the flats a grey-blue (~60,95,125), the face a darker slate
  // standing out of them (~35,58,78).
  body = mix(body, mix(SLATE_FLATS, SLATE_FACE, smoothstep(0.0, 1.5, i.wpos.y)), W.slate);
  let diff = max(dot(n, sun), 0.0);
  body *= 0.6 + 0.4 * diff;
  // The fine ripples also darken in their troughs and lighten on their tops, the same whichever way they run (the user, 2026-12-02:
  // "in barrel view ... towards the flats the water looks like it is moving so slow"). Lit only by their tilt toward the sun,
  // which stands across the wave, only their changes across it showed near the camera: streaks along the wave, and from the
  // barrel, looking along it, they slid along their own length, so the water rushing past hardly seemed to move. Faded with them.
  body *= 1.0 + w.h * RIPPLE_SHADE * detail / 0.09;
  // The ribs also show as lighter and darker streaks of water up the face.
  body *= 1.0 + (rib - 0.5) * 0.9 * slope * smoothstep(3.0, 12.0, dist);
  // Light shining through thin water (the lip) glows green.
  let toward = max(dot(-v, sun), 0.0);
  // (Pipe: a soft, pale aqua (~90,150,165 in the photos), only in the thinnest water, the window under the throwing lip: thin^2,
  // not spread up the whole upper face as a bright teal (it drew ~50,191,207 there; the photos have the face a deep teal to the lip))
  let sss = mix(mix(mix(mix(vec3f(0.10, 0.66, 0.72), vec3f(0.15, 0.46, 0.30), W.green), vec3f(0.04, 0.18, 0.22), W.navy), PIPE_GLOW, W.pipe), SLATE_GLOW, W.slate) * mix(thin, thin * thin, W.pipe) * (0.35 + 1.6 * pow(toward, 2.5)); // (navy: a soft teal through the lip, not Queens' turquoise glow)
  var col = body + sss;
  col = mix(col, refl, fres * (1.0 - thin * 0.5));
  let hv = normalize(sun + v);
  col += vec3f(1.0, 0.95, 0.85) * pow(max(dot(n, hv), 0.0), 500.0) * 4.0 * (1.0 - 0.85 * flatness);

  // Foam: broken up with noise, plus faint streaks on the face.
  let fq = vec2f(ax + F.flow.x * 0.9, i.pp.y * 1.3 + i.pp.z * 0.6 - t * 0.8) * F.misc.y;
  let fn1 = noise(fq * 1.4) * 0.6 + noise(fq * 3.9 + vec2f(t, 0.0)) * 0.4;
  // Whitewater (2026-11-23): thins out across the apron ahead of the bore instead of ending in a line, and goes patchy
  // as it ages (holes and streaks opening up), in place of a flat fade by distance.
  let broken = i.lumpK * smoothstep(0.2, 0.6, foamAmt);
  let age = smoothstep(5.0, 16.0, phase); // (later than it was, 3-12: whitewater stays white well behind the curl, the user, 2026-11-30)
  // (the apron, from the curl on: thinning past the bore's foam apron (t 12.5) to nothing by the toe (t 14.2), not painted
  // on across the open flats in front of the wave: there it ended in a long straight edge right at the curl, jutting out
  // toward the camera when you fell behind; the user, 2026-11-23. Ragged by the foam's own noise.)
  // (and past the toe (t 14.2) none at any stage, as the physics' foam (rider.js FOAM_TOE): just ahead of the curl (phase under 1.4)
  // the table's foam ran on out across the flats; there only for a moment as the curl passed, but where it stops at the end of a
  // ride (Pipe's closeout) a white strip lay out across the flats toward the beach, lumped up off them; the user, 2026-12-09)
  let apron = (1.0 - smoothstep(0.8, 1.4, phase) * smoothstep(12.3 + 0.6 * fn1, 14.2, tcol)) * (1.0 - smoothstep(14.2, 14.5, tcol));
  let fA = foamAmt * apron;
  // (opaque white while it's young, like real whitewater (the user, 2026-11-30: the broken part was see-through, the water's blue
  // showing through 30% wherever the noise ran low); holes and streaks open up only as it ages, and even the oldest stays mostly
  // white, open only where the noise runs low. Was fA x 1.6 less (1 - noise) x (0.9 + 0.8 age), age over phase 3-12)
  let foamBroken = clamp(fA * 2.2 - (1.0 - fn1) * (0.45 + 1.4 * age + 1.4 * (1.0 - smoothstep(0.4, 0.95, fA))), 0.0, 1.0); // (where it thins out (its edges down the face, the apron over the flats) as ragged as it was: only the full foam opaque)
  // (only the broken whitewater (broken: behind the curl, on a barrel once it has collapsed): the lip and a barrel's thrown curtain
  // keep their see-through froth, as before (opaque, Pipe's curtain was a flat grey slab))
  var foam = mix(clamp(fA * 1.6 - (1.0 - fn1) * (0.9 + 0.8 * age), 0.0, 1.0), foamBroken, smoothstep(0.0, 0.5, broken));
  // ... and rough: its own lumpy light (bigger bumps rolling toward the shore), a little uneven brightness.
  let lb = vec2f((ax + F.flow.x) * 0.9, i.pp.z * 0.9 + i.pp.y * 0.5 - t * 1.6) * F.misc.y;
  let lb0 = noise(lb) + 0.5 * noise(lb * 2.7);
  let lgx = (noise(lb + vec2f(0.05, 0.0)) + 0.5 * noise((lb + vec2f(0.05, 0.0)) * 2.7) - lb0) / 0.05;
  let lgy = (noise(lb + vec2f(0.0, 0.05)) + 0.5 * noise((lb + vec2f(0.0, 0.05)) * 2.7) - lb0) / 0.05;
  let nf = normalize(n - (t1 * lgx + t2 * lgy) * 0.5 * broken);
  let diffF = max(dot(nf, sun), 0.0);
  // (lit mostly by the sky: the sun is usually behind the wave, so sunlight alone left it one flat white; brighter where
  // a lump faces up, darker in the hollows between lumps)
  // (brighter, whiter (the user, 2026-11-30): was 0.78 + 0.22 up - 0.22 in the hollows, a grey-blue white)
  let skyF = 0.9 + 0.14 * nf.y - 0.14 * (1.0 - clamp(lb0 / 1.1, 0.0, 1.0));
  let streak = smoothstep(0.78, 0.95, noise(vec2f((ax + F.flow.x) * 0.6, (i.pp.y + i.pp.z) * 4.0)));
  // (only on the open face ahead of the curl, gone by phase 0.3: inside a barrel, seen from the barrel camera looking along the
  // wave, they drew as long straight lines across the face and roof; "need to keep it smooth across the face", the user, 2026-12-02,
  // inside Pipe's tube just before the spit. Behind the curl the lip and the whitewater's own foam stand in for them)
  let onFace = smoothstep(-1.5, -0.3, phase) * (1.0 - smoothstep(-0.1, 0.3, phase)) * smoothstep(0.3, 1.5, i.wpos.y);
  foam = max(foam, streak * onFace * 0.18);
  // Face lips (wave.js faceLipAt; haleiwa-section-1/5.jpg): the upper face broken out down to i.fl.x of its height, a band of
  // white with a scalloped, ragged lower edge (by the reef: it holds its place along the wave), open face below it with a lace
  // of foam just under the edge.
  if (i.fl.x > 0.0 && i.fl.y >= 0.0) {
    let fx0 = ax + F.flow.x;
    let scal = (noise(vec2f(fx0 * 0.7, 1.7)) - 0.5) * 0.24 + (noise(vec2f(fx0 * 2.6, 5.3 + t * 0.4)) - 0.5) * 0.1;
    // (thin drips of water running down from the edge: narrow along the wave, falling as they go)
    let drip = smoothstep(0.6, 0.95, noise(vec2f(fx0 * 3.2, 0.3 * t))) * (0.06 + 0.1 * fn1) * smoothstep(0.1, 0.3, i.fl.x);
    let edge = i.fl.x + scal + drip;
    let band = 1.0 - smoothstep(edge - 0.09 - 0.05 * fn1, edge + 0.02, i.fl.y); // (a soft, uneven edge: tumbling water, not a cut line)
    foam = max(foam, clamp(band * (0.8 + 0.35 * fn1), 0.0, 1.0));
    let lace = smoothstep(0.55, 0.8, noise(vec2f(fx0 * 1.6, i.fl.y * 18.0 - t * 0.7))) * smoothstep(edge - 0.02, edge + 0.02, i.fl.y) * (1.0 - smoothstep(edge + 0.04, edge + 0.22, i.fl.y));
    foam = max(foam, lace * 0.6 * smoothstep(0.1, 0.25, i.fl.x));
  }
  // A hand dragging in the face (a stall by a steep face): white where it cuts the water, a short streak trailing behind it
  // (the water runs back past the hand as you go), broken up by the foam's noise (the user, 2026-11-23).
  if (F.hand.w > 0.01) {
    let hp = i.pp - F.hand.xyz;
    let behind = -hp.x * sign(F.riderVel.x + 1e-4);
    let lat = length(hp.yz);
    let trail = smoothstep(-0.12, 0.0, behind) * (1.0 - smoothstep(0.25, 1.4 + 0.4 * F.hand.w, behind));
    let hw = F.hand.w * trail * exp(-pow(lat / (0.12 + 0.06 * max(behind, 0.0)), 2.0)) * (0.55 + 0.45 * fn1);
    foam = max(foam, clamp(hw * 1.4, 0.0, 1.0));
  }
  let foamCol = vec3f(0.93, 0.97, 1.0) * mix(0.72 + 0.28 * diff + 0.1, skyF + 0.28 * diffF, broken) * (1.0 - 0.1 * broken * (1.0 - fn1));
  col = mix(col, foamCol, foam);
  col *= shade; // (the surfer's shadow, real look)

  col = fogMix(col, i.wpos);
  return vec4f(tonemap(col), 1.0);
}
`;

const realShadeWGSL = /* wgsl */ `
// The real look (F.misc.w, ?look=real / V): smooth light instead of toon bands and ink. Wrapped sunlight (soft
// terminator, a hint of light through skin), sky light from above and light bounced off the water from below
// and in front, a soft sheen by material (mat.x: cloth ~0.08, skin ~0.35, a glassed board ~0.7) and a faint rim
// so the figure still separates from the water.
// The surfer's own key light (2026-11-18, the user liked her colors seen from behind / in the barrel, where we see
// the side the sun lights; from the riding camera we look at her shaded side, the sun being behind the wave): the
// sun's direction pulled round toward the camera and up a little, so she always looks sunlit. Water and sky keep
// the real sun.
fn keyLight(v: vec3f) -> vec3f { return normalize(F.sunDir.xyz * 0.45 + v * 0.75 + vec3f(0.0, 0.35, 0.0)); }
fn realShade(n: vec3f, v: vec3f, wpos: vec3f, base: vec3f, shine: f32) -> vec3f {
  let sun = keyLight(v);
  let ndl = dot(n, sun);
  let wrap = clamp((ndl + 0.4) / 1.4, 0.0, 1.0);
  let skyL = mix(vec3f(0.2, 0.33, 0.36), vec3f(0.62, 0.74, 0.88), n.y * 0.5 + 0.5); // (water-tinted from below)
  let bounce = vec3f(0.3, 0.42, 0.42) * max(dot(n, normalize(vec3f(0.0, -0.35, 1.0))), 0.0) * 0.5;
  var col = base * (skyL * 0.62 + bounce + vec3f(1.0, 0.93, 0.82) * wrap * 0.85);
  let h = normalize(sun + v);
  let spec = pow(max(dot(n, h), 0.0), mix(10.0, 70.0, shine)) * shine * smoothstep(-0.1, 0.2, ndl);
  col += vec3f(1.0, 0.95, 0.88) * spec * 0.7;
  let fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  col += skyL * fres * 0.22;
  return col;
}
`;

const camGlowWGSL = /* wgsl */ `
// Light from the camera's side on the surfer (2026-11-18, the user: more camera glow): a fill on the faces turned
// toward us and a soft, warm rim round the edges, so the figure glows a little against the water.
fn camGlow(n: vec3f, v: vec3f, base: vec3f) -> vec3f {
  let ndv = max(dot(n, v), 0.0);
  return base * (0.2 * ndv + 0.06) + vec3f(1.0, 0.94, 0.84) * pow(1.0 - ndv, 2.5) * 0.2; // (the key light now does most of it)
}
`;

export const solidWGSL = common + realShadeWGSL + camGlowWGSL + /* wgsl */ `
struct Obj { model: mat4x4f, color: vec4f, mat: vec4f }; // mat.x: shine (the real look)
@group(1) @binding(0) var<uniform> O: Obj;
struct VO { @builtin(position) pos: vec4f, @location(0) wpos: vec3f, @location(1) n: vec3f };
// Ink thinner than O.color.w closer in than the riding camera (see vsOutline): this much of it, 1 from 14 m out.
fn inkK(base: vec3f) -> f32 { return clamp(length(base - F.camPos.xyz) / 14.0, 0.2, 1.0); }
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f) -> VO {
  var o: VO;
  let nw = normalize((O.model * vec4f(n, 0.0)).xyz);
  let base = (O.model * vec4f(p, 1.0)).xyz;
  // Up close the part fills out by the ink it lost, so it keeps its size as seen from the shoulder (thin parts,
  // the neck, arms and wrists, looked 20-25% skinnier in the barrel view when the line just got thinner).
  // (a negative O.color.w: no ink drawn, but fills out the same, for flush details: waistband, logo, stringer)
  let w = base + nw * abs(O.color.w) * (1.0 - inkK(base)) * (1.0 - F.misc.w); // (no ink in the real look: nothing to fill out)
  o.pos = F.viewProj * vec4f(w, 1.0);
  o.wpos = w;
  o.n = nw;
  return o;
}
// Illustrated look: toon shading in a few flat bands, plus a thin ink
// outline drawn by the outline pass below.
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let n = normalize(i.n);
  let sun = F.sunDir.xyz;
  let v = normalize(F.camPos.xyz - i.wpos);
  let l = dot(n, sun);
  let band = 0.5 + 0.25 * smoothstep(-0.05, 0.05, l) + 0.25 * smoothstep(0.45, 0.55, l);
  let sky = mix(vec3f(0.55, 0.62, 0.72), vec3f(0.85, 0.92, 1.0), smoothstep(-0.2, 0.2, n.y));
  let rim = smoothstep(0.62, 0.7, 1.0 - max(dot(n, v), 0.0)) * 0.18;
  var col = O.color.rgb * mix(sky * 0.55, vec3f(1.05, 0.97, 0.88), band) + rim;
  if (F.misc.w > 0.5) { col = realShade(n, v, i.wpos, O.color.rgb, O.mat.x) + camGlow(n, v, O.color.rgb); }
  col = fogMix(col, i.wpos);
  return vec4f(tonemap(col), 1.0);
}

// Ink outline: the back faces of each part, pushed out along the normal.
// O.color.w is the line thickness (m) as seen from the riding camera, ~15 m out in the channel (14 m or further: unchanged).
// Closer than that (the barrel view, ~5.5 m behind) the line thins with distance so it keeps the same weight on
// screen (it was ~3x heavier there), and the part fills out by the difference (vs), so each part's overall size
// is the same as from out on the shoulder.
@vertex fn vsOutline(@location(0) p: vec3f, @location(1) n: vec3f) -> VO {
  var o: VO;
  let nw = normalize((O.model * vec4f(n, 0.0)).xyz);
  let base = (O.model * vec4f(p, 1.0)).xyz;
  let w = base + nw * O.color.w; // (the outer edge stays put: the part itself fills out up close, vs above)
  o.pos = F.viewProj * vec4f(w, 1.0);
  o.wpos = w;
  o.n = nw;
  return o;
}
@fragment fn fsOutline(i: VO) -> @location(0) vec4f {
  return vec4f(tonemap(fogMix(vec3f(0.07, 0.07, 0.1), i.wpos)), 1.0);
}
`;

// Particles: pos (xyz, life), vel (xyz, kind), extra (maxLife, size, -, -).
// Kinds: 0 lip spray, 1 whitewater mist, 2 rider spray, 3 barrel spit,
// 4 offshore plume (spray blowing back off the crest).
const particleCommon = /* wgsl */ `
struct P { pos: vec4f, vel: vec4f, extra: vec4f };
`;

export const particleComputeWGSL = common + particleCommon + /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> parts: array<P>;
@group(0) @binding(2) var<storage, read> lip: array<vec4f>;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
var<private> seed: u32;
fn rnd() -> f32 { seed = pcg(seed); return f32(seed) / 4294967295.0; }
fn rs() -> f32 { return rnd() * 2.0 - 1.0; }

fn lipAt(xs: f32) -> array<vec4f, 4> {
  let n = i32(F.params.z);
  let k = clamp(i32((xs - F.params.x) / F.params.y), 0, n - 1);
  return array<vec4f, 4>(lip[k * 4], lip[k * 4 + 1], lip[k * 4 + 2], lip[k * 4 + 3]);
}

fn respawn(id: u32) -> P {
  var p: P;
  let peel = F.sunDir.w;
  let r0 = rnd();
  let sprayAmt = F.rider.w;
  let burst = F.params.w;
  if (r0 < sprayAmt * 0.07 + burst * 0.5) {
    // Spray off the rider's rail (or a wipeout splash).
    let b = burst;
    p.pos = vec4f(F.rider.xyz + vec3f(rs(), rs() * 0.3, rs()) * (0.25 + b * 0.6), 0.45 + rnd() * 0.5 + b * 0.5);
    let big = max(0.0, sprayAmt - 1.0); // (over 1: a vertical snap's fan, thrown out and well up, taller than the surfer)
    let v = F.spray.xyz * (3.0 + rnd() * 4.0) * (1.0 - b) * (1.0 + 0.5 * big) + vec3f(rs(), 0.0, rs()) * (1.2 + b * 4.0)
          + vec3f(0.0, 1.8 + rnd() * 3.5 + b * 4.0 + big * (2.0 + rnd() * 3.0), 0.0) + F.riderVel.xyz * 0.35;
    p.vel = vec4f(v, 2.0);
    p.extra = vec4f(p.pos.w, 0.06 + rnd() * 0.07 + b * 0.15, 0.0, 0.0);
    return p;
  }
  if (r0 >= 0.31 && r0 < 0.43) { // (0.31: twice the share it had, the half blown into the tube on top, 2026-12-11)
    // Where the lip lands: whitewater bursting up off the water in front of
    // the tube and blowing out toward shore (away from the tube).
    // (from where the curtain meets the water, L[3], and along a stretch in proportion to the wave, F.fx.y)
    let xs = mix(-22.0, 0.0, rnd()) * F.fx.y;
    let L = lipAt(xs);
    if (rnd() > L[2].w || L[3].x > 1.2) { p.pos = vec4f(0.0, -10.0, 0.0, 0.05 + rnd() * 0.2); return p; }
    // (half of it blown back in under the lip, a mist hanging in the tube: the user, 2026-12-11, "not seeing much whitewater inside
    // the barrel ... some spray in there too". From just inside the curtain, back toward the wall and up, light and slow to fall)
    if (rnd() < 0.5) {
      let posI = vec3f(xs + rs() * 0.3, max(L[3].x, -0.4) + 0.1 + rnd() * 0.5, L[3].y - 0.2 - rnd() * 0.5);
      let vI = vec3f(-peel * (0.2 + rnd() * 0.3) + rs() * 0.8, 1.0 + rnd() * 2.5, -(1.0 + rnd() * 3.0));
      p.pos = vec4f(posI, 0.9 + rnd() * 1.1);
      p.vel = vec4f(vI, 1.0);
      p.extra = vec4f(p.pos.w, 0.15 + rnd() * 0.25, 0.0, 0.0);
      return p;
    }
    let pos = vec3f(xs + rs() * 0.3, max(L[3].x, -0.4) + rnd() * 0.3, L[3].y + 0.2 + rnd() * 0.6);
    let v = vec3f(-peel * (0.3 + rnd() * 0.3) + rs() * 1.0, 2.0 + rnd() * 5.0, 1.0 + rnd() * 3.5);
    p.pos = vec4f(pos, 0.8 + rnd() * 0.9);
    p.vel = vec4f(v, 1.0);
    p.extra = vec4f(p.pos.w, 0.22 + rnd() * 0.35, 0.0, 0.0);
    return p;
  }
  if (r0 >= 0.43 && r0 < 0.5) {
    // Offshore plume: spray torn off the top of the wave, rising and blowing
    // back over it (away from the face, so it never fills the tube).
    let xs = min(mix(-18.0, 14.0, rnd()) * F.fx.y, F.params.x + (F.params.z - 1.0) * F.params.y); // (within the lip table) // (along a stretch in proportion to the wave, F.fx.y: Pipe's built barrel is ~2x the hand-built's)
    let L = lipAt(xs);
    if (rnd() > L[2].z) { p.pos = vec4f(0.0, -10.0, 0.0, 0.05 + rnd() * 0.2); return p; }
    let pos = vec3f(xs, L[2].x - 0.1 + rnd() * 0.2, L[2].y + 0.2 + rs() * 0.3);
    // fanning up and back off the lip: some straight up, some streaming back
    let up = 2.0 + rnd() * 4.0;
    let v = vec3f(-peel * (0.25 + rnd() * 0.3) + rs() * 0.5, up, -(0.5 + rnd() * 4.5));
    p.pos = vec4f(pos, 1.0 + rnd() * 1.2);
    p.vel = vec4f(v, 4.0);
    p.extra = vec4f(p.pos.w, 0.12 + rnd() * 0.22, 0.0, 0.0);
    return p;
  }
  if (r0 < 0.31) {
    // The lip: a light feathering along the tip, heavier where it lands.
    let xs = mix(-14.0, 3.0, rnd());
    let L = lipAt(xs);
    let ph = L[1].z;
    let impact = L[1].w; // how active the whitewater is here
    // (no spray off the tip where it has thrown down into a tube: it would fill the tube)
    if (ph < -0.15 || ph > 1.8 || (L[0].x < 2.5 && ph > 0.15) || rnd() > 0.06 + impact * 0.6) { p.pos = vec4f(0.0, -10.0, 0.0, 0.05 + rnd() * 0.2); return p; }
    let pos = vec3f(xs, L[0].x, L[0].y) + vec3f(rs() * 0.25, rs() * 0.15, rs() * 0.15);
    let dir = vec3f(0.0, L[0].z, L[0].w);
    let v = dir * (1.0 + rnd() * 2.5) + vec3f(-peel * (0.3 + rnd() * 0.3), 0.4 + rnd() * 1.2 + impact * 2.0, 0.6 + rnd() * 0.8) + vec3f(rs(), rs(), rs()) * 0.5;
    p.pos = vec4f(pos, 0.35 + rnd() * 0.6);
    p.vel = vec4f(v, 0.0);
    p.extra = vec4f(p.pos.w, 0.07 + rnd() * 0.09, 0.0, 0.0);
    return p;
  }
  if (r0 < 0.88) {
    // Whitewater mist and chunks, thickest where the wave is crumbling, a
    // lighter haze behind it.
    let xs = mix(-40.0, 1.0, rnd());
    let L = lipAt(xs);
    let w = max(L[1].w, 0.25 * smoothstep(0.8, 1.6, L[1].z) * (1.0 - smoothstep(6.0, 14.0, L[1].z))); // (a haze all along the bore's front, thinning as it ages)
    if (rnd() > w * 0.6) { p.pos = vec4f(0.0, -10.0, 0.0, 0.05 + rnd() * 0.2); return p; }
    let pos = vec3f(xs, L[0].x + 0.1 + rnd() * 0.5, L[0].y + rs() * 0.9);
    let v = vec3f(rs() * 1.5 - peel * 0.3, 1.2 + rnd() * 3.5 * w, 0.6 + rnd() * 2.0);
    p.pos = vec4f(pos, 0.9 + rnd() * 1.4);
    p.vel = vec4f(v, 1.0);
    p.extra = vec4f(p.pos.w, 0.25 + rnd() * 0.4, 0.0, 0.0);
    return p;
  }
  // The barrel spitting: an occasional puff of mist blasting out of the
  // tube. Only where there is a tube (the lip tip has thrown down low).
  // (scaled to the wave, F.fx.y: on Pipe's ~6 m barrel the tube sits further back and its lip higher, and the old fixed spot and
  // 2.5 m gate missed it. F.fx.x: the spit proper, the user, 2026-12-02: as the tube behind the curl closes, the air it held blasts
  // out of the mouth: far more of it, faster, bigger and longer-lived, and from deeper in)
  let k = F.fx.y;
  let S = F.fx.x;
  let xs = select(mix(-10.5, -7.5, rnd()) * k, F.fx.z + rs() * 2.0 * k, S > 0.02); // (spitting: from the mouth, wave.js spitNow)
  let L = lipAt(xs);
  // (and only once it has thrown there, its phase past 0: a deep takeoff's swell, still small and unbroken, has its crest that
  // low too, and puffed spit out of a barrel it didn't have yet, 2026-12-09)
  if (L[0].x > 2.5 * k * (1.0 + S) || L[1].z < 0.0 || rnd() > 0.15 + 0.85 * S) { p.pos = vec4f(0.0, -10.0, 0.0, 0.05 + rnd() * 0.2); return p; }
  let c = vec3f(xs, L[1].x, L[1].y);
  p.pos = vec4f(c + vec3f(rs() * 0.4, rs() * 0.6, rs() * 0.6) * k * (1.0 + S), 0.45 + rnd() * 0.45 + S * (0.4 + rnd() * 0.6));
  p.vel = vec4f((12.0 + rnd() * 9.0) * sqrt(k) * (1.0 + 0.15 * S), /* (x1.15 at full spit, was x2.3: thrown half as far, the user, 2026-12-02) */ rs() * 0.8 * (1.0 + 2.0 * S), (rs() * 0.8 + 0.4) * (1.0 + 2.0 * S), 3.0);
  p.extra = vec4f(p.pos.w, (0.12 + rnd() * 0.15) * (1.0 + 1.5 * S), 0.0, 0.0);
  return p;
}

@compute @workgroup_size(64)
fn cs(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid.x;
  if (id >= arrayLength(&parts)) { return; }
  seed = pcg(id * 9781u + u32(F.spray.w) * 6271u + 17u);
  let dt = F.riderVel.w;
  var p = parts[id];
  p.pos.w -= dt;
  if (p.pos.w <= 0.0) {
    parts[id] = respawn(id);
    return;
  }
  let kind = p.vel.w;
  var grav = 9.8;
  var drag = 0.5;
  if (kind == 1.0) { grav = 1.5; drag = 1.2; }
  if (kind == 3.0) { grav = 0.6; drag = 2.2; }
  if (kind == 4.0) { grav = 0.7; drag = 0.7; }
  var v = p.vel.xyz;
  v.y -= grav * dt;
  v *= max(0.0, 1.0 - drag * dt);
  p.pos = vec4f(p.pos.xyz + v * dt - vec3f(F.flow.y * dt, 0.0, 0.0), p.pos.w); // (flow.y: the frame's speed beyond its smoothed speed: a fast
  // section on Trestles mustn't drag the spray along with the frame; 0 on a steady peel)
  p.vel = vec4f(v, kind);
  if (p.pos.y < -0.7) { p.pos.w = 0.0; }
  parts[id] = p;
}
`;

export const particleRenderWGSL = common + particleCommon + /* wgsl */ `
@group(0) @binding(1) var<storage, read> parts: array<P>;
@group(0) @binding(2) var<uniform> cam: array<vec4f, 2>; // right, up
// The half-resolution mist layer (?mistlayer, renderer.js; 2026-11-29: the whitewater mist was nearly all the GPU's time on a
// laptop on battery): MIST_MODE 0 draws every particle (as before), 1 all but the layer's (the main pass), 2 only the layer's (into
// the half-resolution layer, against the half-resolution depth, mistDepthWGSL).
override MIST_MODE: u32 = 0u;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) a: f32, @location(2) col: vec3f };
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO;
  let p = parts[ii];
  let pp = dirX(bendP(p.pos.xyz)); // (simulated in the peel frame, drawn in the world, bent with the shoulder's curve)
  let rw = dirX(bendP(F.rider.xyz));
  if (p.pos.w <= 0.0 || p.pos.y < -5.0) { o.pos = vec4f(0.0, 0.0, 2.0, 1.0); return o; }
  // (in the layer: every soft kind (lip spray 0, whitewater mist 1, barrel spit 3, the offshore plume 4); the rider's own spray (2),
  // smaller, crisper droplets, stays at full resolution)
  let isMist = p.vel.w != 2.0;
  if ((MIST_MODE == 1u && isMist) || (MIST_MODE == 2u && !isMist)) { o.pos = vec4f(0.0, 0.0, 2.0, 1.0); return o; }
  // (an octagon round the round blob, not a square: the same circle in 17% less area to fill; fanned from the
  // middle, 8 triangles from 24 vertices. The fragment shader still cuts it to the circle, so it looks exactly the same.)
  let tri = vi / 3u;
  let k = vi % 3u;
  let R = 1.0823922; // (1 / cos(22.5 deg): the octagon's corners, so its edges just touch the unit circle)
  var corner = vec2f(0.0, 0.0);
  if (k != 0u) { let a = (f32(tri) + f32(k - 1u)) * 0.7853982 + 0.3926991; corner = vec2f(cos(a), sin(a)) * R; }
  let age = 1.0 - p.pos.w / max(p.extra.x, 0.001);
  // Skip particles right in front of the camera, and cap how big any one can
  // get on screen: big translucent sprites near the lens are what cost the
  // most (overdraw), especially on high-DPI screens.
  let camDist = length(pp - F.camPos.xyz);
  if (camDist < 2.5) { o.pos = vec4f(0.0, 0.0, 2.0, 1.0); return o; }
  let grow = select(1.0, 1.0 + age * 2.5, p.vel.w == 4.0); // the plume billows out as it goes
  let size = min(p.extra.y * (0.7 + age * 1.0) * grow * select(F.misc.x, 1.0, p.vel.w == 2.0), camDist * 0.06); // (the rider's spray, kind 2, the board's size whatever the wave's: was x the wave's, 0.3 on Queens)
  let w = pp + (cam[0].xyz * corner.x + cam[1].xyz * corner.y) * size;
  o.pos = F.viewProj * vec4f(w, 1.0);
  o.uv = corner;
  let kind = p.vel.w;
  var alpha = 0.32;
  if (kind == 0.0) { alpha = 0.2; }
  if (kind == 1.0) { alpha = 0.15; }
  if (kind == 3.0) { alpha = 0.10; }
  if (kind == 4.0) { alpha = 0.07 * (1.0 - age * 0.6); } // wispy, thinning out as it billows
  o.a = alpha * smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(0.55, 1.0, age));
  o.a *= smoothstep(0.8, 5.0, length(w - F.camPos.xyz)); // don't fog the lens
  if (kind == 3.0) { o.a *= smoothstep(1.0, 4.0, length(pp - rw)); } // spit never hides the surfer
  if (kind == 1.0 || kind == 3.0 || kind == 4.0) {
    // Mist never covers the surfer: fade it near the line from the camera to them.
    let ab = rw + vec3f(0.0, 0.9, 0.0) - F.camPos.xyz;
    let u = clamp(dot(pp - F.camPos.xyz, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
    o.a *= smoothstep(0.6, 2.2, length(pp - (F.camPos.xyz + ab * u)) - size);
  }
  // (nothing to draw: so faint it can't change a pixel (under half a step of 8-bit colour even at its middle), fading in or
  // out, or faded near the lens or the surfer; skip it here rather than filling its whole blob with nothing)
  if (o.a < 0.5 / 255.0) { o.pos = vec4f(0.0, 0.0, 2.0, 1.0); return o; }
  // The blob's colour, once for the whole blob, here (2026-11-29, ?perf: worked out for every pixel of every overlapping blob
  // it was nearly all the GPU's time on Raglan at retina). It's the same across one blob to well under a step of 8-bit colour:
  // the fog changes <0.5% a metre at these distances, the sun's glint barely at all, so it's taken at the blob's middle.
  let sun = max(dot(normalize(F.camPos.xyz - pp), -F.sunDir.xyz), 0.0);
  o.col = tonemap(fogMix(vec3f(0.86, 0.93, 0.97) + vec3f(0.14, 0.1, 0.05) * pow(sun, 3.0), pp));
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  // (soft round falloff; outside the circle it's 0, which with premultiplied blending leaves the pixel exactly as it was, so
  // no discard: that let the GPU skip work it couldn't skip otherwise)
  let a = i.a * max(0.0, 1.0 - dot(i.uv, i.uv));
  return vec4f(i.col * a, a);
}
`;

// The scene's depth at the layer's resolution, for the mist layer (?mistlayer): each pixel the nearest of the DIV x DIV below it
// (sample 0 of each), so no mist shows through the surfer or the wave; it stops at most a pixel short of their edges, which the layer's
// smooth filtering back up softens. Then the mist is depth-tested by the GPU itself, with no lookups of its own.
export const mistDepthWGSL = /* wgsl */ `
@group(0) @binding(0) var sceneDepth: texture_depth_multisampled_2d;
override DIV: i32 = 2; // (the layer's pixels are DIV x DIV of the scene's: 2 half resolution, 4 quarter)
struct VO { @builtin(position) pos: vec4f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var o: VO;
  let p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  o.pos = vec4f(p[vi], 0.0, 1.0);
  return o;
}
@fragment fn fs(i: VO) -> @builtin(frag_depth) f32 {
  let dim = vec2i(textureDimensions(sceneDepth)) - vec2i(1);
  let base = vec2i(floor(i.pos.xy)) * DIV;
  var d = 1.0;
  for (var y = 0; y < DIV; y++) { for (var x = 0; x < DIV; x++) { d = min(d, textureLoad(sceneDepth, min(base + vec2i(x, y), dim), 0)); } }
  return d;
}
`;

// The mist layer back over the frame (?mistlayer): a full-screen triangle, the half-resolution layer read with smooth (linear)
// filtering and laid over the scene as it is (premultiplied). Where the layer's four pixels nearest this one don't all agree with
// its depth (an edge: each layer pixel is tested against the nearest of its block, so one the surfer's edge crosses has no mist
// behind them), the one that agrees best, as it is (the user, 2026-12-11: the surfer's outline went blocky against the mist).
// Depths compared as distances: 1 - depth goes as 1 / distance (the scene's projection, far >> near).
export const mistCompositeWGSL = /* wgsl */ `
@group(0) @binding(0) var mist: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var lowDepth: texture_depth_2d;
@group(0) @binding(3) var sceneDepth: texture_depth_multisampled_2d;
override DIV: f32 = 2.0;
struct VO { @builtin(position) pos: vec4f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO {
  var o: VO;
  let p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  o.pos = vec4f(p[vi], 0.0, 1.0);
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let soft = textureSampleLevel(mist, smp, i.pos.xy / (DIV * vec2f(textureDimensions(mist))), 0.0);
  let here = 1.0 - textureLoad(sceneDepth, vec2i(floor(i.pos.xy)), 0);
  let dim = vec2i(textureDimensions(mist)) - vec2i(1);
  let b = vec2i(floor(i.pos.xy / DIV - 0.5));
  var best = vec2i(0);
  var bestE = 1e9;
  var worst = 0.0;
  for (var y = 0; y < 2; y++) {
    for (var x = 0; x < 2; x++) {
      let c = clamp(b + vec2i(x, y), vec2i(0), dim);
      let e = abs(log(max(1.0 - textureLoad(lowDepth, c, 0), 1e-7) / max(here, 1e-7))); // (how far apart, as a ratio of distances)
      worst = max(worst, e);
      if (e < bestE) { bestE = e; best = c; }
    }
  }
  if (worst < 0.1) { return soft; }
  return textureLoad(mist, best, 0);
}
`;

// The skinned body (body.js): each vertex blends up to four bones' skinning matrices (already in the world), lit
// with the real look. Vertex color: rgb the material color (skin, boardshorts), a its shine.
export const skinnedWGSL = common + realShadeWGSL + camGlowWGSL + /* wgsl */ `
@group(1) @binding(0) var<storage, read> bones: array<mat4x4f>;
struct VO { @builtin(position) pos: vec4f, @location(0) wpos: vec3f, @location(1) n: vec3f, @location(2) col: vec4f };
// (dual-quaternion skinning: the bones' rigid turns and moves blended as turns, not as matrices; blended as matrices a joint
// turned far (the shoulder, the arm reaching forward paddling ~100 deg) lost its volume and the skin folded into a flap there, the arm
// looking out of its socket; the user, 2026-12-11. Each bone's matrix (body.js: a rotation and a move, no scale) as a rotation
// quaternion and its dual)
fn matQuat(m: mat3x3f) -> vec4f {
  let tr = m[0].x + m[1].y + m[2].z;
  if (tr > 0.0) { let s = sqrt(tr + 1.0) * 2.0; return vec4f((m[1].z - m[2].y) / s, (m[2].x - m[0].z) / s, (m[0].y - m[1].x) / s, 0.25 * s); }
  if (m[0].x > m[1].y && m[0].x > m[2].z) { let s = sqrt(1.0 + m[0].x - m[1].y - m[2].z) * 2.0; return vec4f(0.25 * s, (m[1].x + m[0].y) / s, (m[2].x + m[0].z) / s, (m[1].z - m[2].y) / s); }
  if (m[1].y > m[2].z) { let s = sqrt(1.0 + m[1].y - m[0].x - m[2].z) * 2.0; return vec4f((m[1].x + m[0].y) / s, 0.25 * s, (m[2].y + m[1].z) / s, (m[2].x - m[0].z) / s); }
  let s = sqrt(1.0 + m[2].z - m[0].x - m[1].y) * 2.0; return vec4f((m[2].x + m[0].z) / s, (m[2].y + m[1].z) / s, 0.25 * s, (m[0].y - m[1].x) / s);
}
fn qmul(a: vec4f, b: vec4f) -> vec4f { return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
struct DQ { r: vec4f, d: vec4f };
fn boneDQ(i: u32) -> DQ { let m = bones[i]; let r = matQuat(mat3x3f(m[0].xyz, m[1].xyz, m[2].xyz)); return DQ(r, 0.5 * qmul(vec4f(m[3].xyz, 0.0), r)); }
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) j: vec4u, @location(3) w: vec4f, @location(4) c: vec4f) -> VO {
  var o: VO;
  let q0 = boneDQ(j.x); let q1 = boneDQ(j.y); let q2 = boneDQ(j.z); let q3 = boneDQ(j.w);
  // (each turned the same way round as the first, the shorter way)
  let w1 = select(w.y, -w.y, dot(q0.r, q1.r) < 0.0);
  let w2 = select(w.z, -w.z, dot(q0.r, q2.r) < 0.0);
  let w3 = select(w.w, -w.w, dot(q0.r, q3.r) < 0.0);
  var br = q0.r * w.x + q1.r * w1 + q2.r * w2 + q3.r * w3;
  var bd = q0.d * w.x + q1.d * w1 + q2.d * w2 + q3.d * w3;
  let k = 1.0 / length(br); br *= k; bd *= k;
  let wp3 = p + 2.0 * cross(br.xyz, cross(br.xyz, p) + br.w * p) + 2.0 * (br.w * bd.xyz - bd.w * br.xyz + cross(br.xyz, bd.xyz));
  let wp = vec4f(wp3, 1.0);
  o.pos = F.viewProj * wp;
  o.wpos = wp.xyz;
  o.n = n + 2.0 * cross(br.xyz, cross(br.xyz, n) + br.w * n);
  o.col = c;
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  var n = normalize(i.n);
  let v = normalize(F.camPos.xyz - i.wpos);
  var col = realShade(n, v, i.wpos, i.col.rgb, i.col.a);
  // a soft fill light from the camera's side (2026-11-18, the user: the body read too dark; with the sun behind
  // the wave we mostly see its shaded side), so the figure stays easy to see against the water
  col += camGlow(n, v, i.col.rgb);
  col = fogMix(col, i.wpos);
  return vec4f(tonemap(col), 1.0);
}
`;
