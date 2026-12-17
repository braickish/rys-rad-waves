// ?mike: an easter egg (the user, 2026-12-17). The guy's body made 6'2" and 220 lb, barrel-chested, in a pink Speedo
// that says GET OFF MY WAVE across the back, worn over whatever the water calls for (trunks, top or full suit).
// Everything here reshapes or paints the guy's rest-pose mesh (guy.glb: hips at y ~0, +z forward, +x his left) before
// main.js fits its joints and builds the body, so the skinning, poses and IK all work from his new size.

const HEIGHT = 1.88; // (6'2"; the guy is 1.79 m)
// How much bigger round, at heights up the trunk (rest-pose y, m): side to side, and front and back from its middle.
// The chest deep and round (barrel), the belly forward, the hips a little; the shoulders as his.
const TRUNK = [
  // y,    wide, front, back      (the shoulders as the guy's: the user, 2026-12-17, "more like the regular surfer, a little wider
  [-0.12, 1.0, 1.0, 1.0],        //  in the chest and the belly")
  [-0.02, 1.06, 1.08, 1.1],
  [0.12, 1.14, 1.4, 1.12],
  [0.22, 1.15, 1.45, 1.12],
  [0.34, 1.12, 1.35, 1.18],
  [0.44, 1.06, 1.25, 1.15],
  [0.52, 1.0, 1.08, 1.04],
  [0.6, 1.0, 1.0, 1.0],
];
const TRUNK_Z = 0.03; // (the trunk's middle, front to back)
// Limbs thicker round their bones (radius x), each bone to the next joint down
const LIMBS = { upperarm: ['lowerarm', 1.06], lowerarm: ['hand', 1.03], thigh: ['calf', 1.15], calf: ['foot', 1.06], neck_01: ['head', 1.1] };
const TRUNK_BONES = /^(Root|pelvis|spine_0[123]|clavicle_[lr])$/;

const trunkAt = (y) => {
  if (y <= TRUNK[0][0]) return TRUNK[0].slice(1);
  for (let i = 1; i < TRUNK.length; i++) if (y <= TRUNK[i][0]) {
    const a = TRUNK[i - 1], b = TRUNK[i], t = (y - a[0]) / (b[0] - a[0]), s = t * t * (3 - 2 * t);
    return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * s);
  }
  return TRUNK[TRUNK.length - 1].slice(1);
};
// (how far a point on the trunk moves)
const trunkMove = (x, y, z) => { const [w, f, b] = trunkAt(y), dz = z - TRUNK_Z; return [x * (w - 1), 0, dz * ((dz > 0 ? f : b) - 1)]; };

export function shapeMike(m) {
  const R = m.rest, n = m.vertexCount, P = m.pos;
  const name = (j) => m.boneNames[j];
  // each limb's chain moves out with the trunk where it joins it (the arms with the chest, the legs with the hips), so the
  // shoulders and hips don't sink into the bigger trunk
  const chainOf = (b) => (/^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/.test(b) ? 'upperarm_' : /^(thigh|calf|foot|ball)/.test(b) ? 'thigh_' : null);
  const base = (b) => { const c = chainOf(b); if (!c) return [0, 0, 0]; const h = R[c + b.slice(-1)]?.head; return h ? trunkMove(...h) : [0, 0, 0]; };
  const baseOf = {}; for (const b of m.boneNames) baseOf[b] = base(b);
  const out = new Float32Array(P.length);
  for (let v = 0; v < n; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const d = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = m.weights[v * 4 + k]; if (!w) continue;
      const b = name(m.joints[v * 4 + k]);
      let e;
      if (TRUNK_BONES.test(b)) e = trunkMove(x, y, z);
      else {
        e = baseOf[b].slice();
        const key = Object.keys(LIMBS).find((l) => b === l || b.startsWith(l + '_'));
        if (key) { // (out from the bone's line, head to the next joint)
          const side = b.slice(-2), [to, kr] = LIMBS[key];
          const a = R[b].head, c = (R[to + (key === 'neck_01' ? '' : side)] || R[to])?.head;
          if (c) {
            const ab = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
            const t = Math.min(1, Math.max(0, ((x - a[0]) * ab[0] + (y - a[1]) * ab[1] + (z - a[2]) * ab[2]) / L2));
            for (let i = 0; i < 3; i++) e[i] += ([x, y, z][i] - (a[i] + ab[i] * t)) * (kr - 1);
          }
        }
      }
      for (let i = 0; i < 3; i++) d[i] += w * e[i];
    }
    for (let i = 0; i < 3; i++) out[v * 3 + i] = P[v * 3 + i] + d[i];
  }
  // taller: everything, bones too, from the soles (the board's deck)
  let ground = Infinity, top = -Infinity;
  for (let v = 0; v < n; v++) { ground = Math.min(ground, out[v * 3 + 1]); top = Math.max(top, out[v * 3 + 1]); }
  const s = HEIGHT / (top - ground);
  const grow = (p) => [p[0] * s, ground + (p[1] - ground) * s, p[2] * s];
  for (let v = 0; v < n; v++) { const g = grow([out[v * 3], out[v * 3 + 1], out[v * 3 + 2]]); P.set(g, v * 3); }
  for (const b of m.boneNames) { const h = R[b].head, o = baseOf[b]; R[b].head = grow([h[0] + o[0], h[1] + o[1], h[2] + o[2]]); }
  fillCleft(m);
  normals(m);
  subdivideBack(m);
}

// Normals again, from the triangles (keeping each facing the way the file's did)
function normals(m) {
  const acc = new Float32Array(m.vertexCount * 3), idx = m.index, P = m.pos;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const i of [a, b, c]) { acc[i * 3] += nx; acc[i * 3 + 1] += ny; acc[i * 3 + 2] += nz; }
  }
  for (let v = 0; v < m.vertexCount; v++) {
    const nx = acc[v * 3], ny = acc[v * 3 + 1], nz = acc[v * 3 + 2], l = Math.hypot(nx, ny, nz);
    if (!l) continue;
    const sg = nx * m.nrm[v * 3] + ny * m.nrm[v * 3 + 1] + nz * m.nrm[v * 3 + 2] < 0 ? -1 : 1;
    m.nrm[v * 3] = sg * nx / l; m.nrm[v * 3 + 1] = sg * ny / l; m.nrm[v * 3 + 2] = sg * nz / l;
  }
}

// --- the Speedo ---
// Rest-pose landmarks (after shapeMike), from his mesh (the rig's joints sit low on it): the crotch at the pelvis joint's
// height, the cheeks fullest ~10 cm above it and their crease ~5 cm below (the leg line just under it), the small of the back ~20 cm above.
const PINK = [0.98, 0.32, 0.66, 0.35], WORDS = [0.08, 0.06, 0.1, 0.2];
const LINES = ['GET OFF', 'MY WAVE'];
const WORDS_W = 0.24, WORDS_H = 0.1; // (the words' patch: 24 cm across, two lines 10 cm tall, centred on the seat)
export function speedoBox(m) {
  const pv = m.rest.pelvis.head, crotch = pv[1], waist = m.rest.spine_01.head[1];
  const topBack = waist + 0.115, wordsTop = topBack - 0.025;
  return { pv, crotch, topBack, topFront: waist + 0.07, seat: crotch - 0.055, wordsTop, wordsBottom: wordsTop - WORDS_H };
}
// Is this vertex under the Speedo? Over the whole seat and under the cheeks (so it still covers them crouched or bent over),
// up to just below the small of the back; lower at the front, under the belly, and cut high at the legs there.
const SPEEDO_BONES = /^(Root|pelvis|spine_0[12]|thigh_[lr])$/;
export function inSpeedo(S, x, y, z, bone) {
  if (!SPEEDO_BONES.test(bone)) return false;
  const ax = Math.abs(x - S.pv[0]), front = z > S.pv[2];
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const top = S.topFront + (S.topBack - 0.035 * ss(0.08, 0.18, ax) - S.topFront) * (1 - ss(S.pv[2] - 0.05, S.pv[2] + 0.03, z)); // (round the hip from the back's height to the front's)
  const leg = front ? S.crotch + (top - 0.05 - S.crotch) * ss(0.03, 0.15, ax) ** 1.3
    : S.seat + (top - 0.05 - S.seat) * ss(0.15, 0.22, ax);
  return y < top && y > leg;
}
// The words on the back: drawn on a canvas, read off at each vertex across the seat (x across, y up)
let wordsBitmap = null;
function words() {
  if (wordsBitmap) return wordsBitmap;
  const W = 480, H = 200, cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : null;
  if (!cv) return (wordsBitmap = { W, H, px: null });
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 84px "Arial Black", Impact, sans-serif';
  LINES.forEach((t, i) => g.fillText(t, W / 2, H * (0.26 + 0.5 * i), W * 0.97));
  return (wordsBitmap = { W, H, px: g.getImageData(0, 0, W, H).data });
}
export function speedoColor(S, x, y, z) {
  if (z > S.pv[2] - 0.02) return PINK;
  const u = 0.5 - (x - S.pv[0]) / WORDS_W, t = (S.wordsTop - y) / WORDS_H; // (from behind his left is on your left)
  const B = words();
  if (!B.px || u < 0 || u > 1 || t < 0 || t > 1) return PINK;
  const i = Math.min(B.H - 1, Math.floor(t * B.H)) * B.W + Math.min(B.W - 1, Math.floor(u * B.W));
  return B.px[i * 4] > 127 ? WORDS : PINK;
}
// The cleft between his cheeks filled in under the Speedo (the cloth spans it), so the words read straight across
function fillCleft(m) {
  const S = speedoBox(m), P = m.pos, n = m.vertexCount, back = (z) => z < S.pv[2] - 0.03;
  const lo = S.seat, hi = S.topBack, step = 0.01, rows = Math.ceil((hi - lo) / step) + 1;
  const cheek = new Array(rows).fill(Infinity); // (the cheeks' back surface by height, just either side of the cleft)
  for (let v = 0; v < n; v++) {
    const ax = Math.abs(P[v * 3] - S.pv[0]), y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (!back(z) || ax < 0.04 || ax > 0.07 || y < lo || y > hi) continue;
    const r = Math.round((y - lo) / step); cheek[r] = Math.min(cheek[r], z);
  }
  for (let v = 0; v < n; v++) {
    const ax = Math.abs(P[v * 3] - S.pv[0]), y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (!back(z) || ax >= 0.04 || y < lo || y > hi) continue;
    const zc = cheek[Math.round((y - lo) / step)];
    if (zc < z) P[v * 3 + 2] = zc + (z - zc) * (ax / 0.04) ** 2;
  }
}

// The mesh is ~2 cm a vertex on the seat: too coarse for letters or a Speedo's hard edge (colours fade across a triangle), so
// the triangles under the words, and those the Speedo's edge crosses, are split (each edge at its middle)
// until they're ~2.5 mm (the edge's ~4 mm), the new vertices taking their edge's position, normal and bone weights. Neighbours of split
// triangles are split to match, so no cracks open.
function subdivideBack(m, maxEdge = 0.0025, edgeLen = 0.004) {
  const S = speedoBox(m);
  const inPatch = (x, y, z) => z < S.pv[2] - 0.01 && Math.abs(x - S.pv[0]) < WORDS_W / 2 + 0.01 && y < S.wordsTop + 0.01 && y > S.wordsBottom - 0.01;
  let pos = Array.from(m.pos), nrm = Array.from(m.nrm), jnt = Array.from(m.joints), wgt = Array.from(m.weights), uv = m.uv ? Array.from(m.uv) : null;
  let idx = Array.from(m.index);
  for (let pass = 0; pass < 6; pass++) {
    const mids = new Map(), key = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a), touched = new Uint8Array(pos.length / 3); // (touched: has an edge to split)
    const len = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
    let any = false;
    const bone = (v) => { let best = 0, bw = -1; for (let k = 0; k < 4; k++) if (wgt[v * 4 + k] > bw) { bw = wgt[v * 4 + k]; best = jnt[v * 4 + k]; } return m.boneNames[best]; };
    const under = new Map(), covered = (v) => { let u = under.get(v); if (u === undefined) under.set(v, (u = inSpeedo(S, pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], bone(v)))); return u; };
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]], c = [0, 1, 2].map((k) => (pos[tri[0] * 3 + k] + pos[tri[1] * 3 + k] + pos[tri[2] * 3 + k]) / 3);
      // (the words' patch, fine; and the Speedo's edge, the triangles it crosses, to `edgeLen`: a hard line, not a fade)
      const lim = inPatch(...c) ? maxEdge : covered(tri[0]) !== covered(tri[1]) || covered(tri[0]) !== covered(tri[2]) ? edgeLen : 0;
      if (!lim) continue;
      for (let e = 0; e < 3; e++) { const a = tri[e], b = tri[(e + 1) % 3]; if (len(a, b) > lim) { mids.set(key(a, b), -1); touched[a] = touched[b] = 1; any = true; } }
    }
    if (!any) break;
    const mid = (a, b) => {
      const k = key(a, b); let i = mids.get(k);
      if (i === undefined) return null; if (i >= 0) return i;
      i = pos.length / 3; mids.set(k, i);
      for (let j = 0; j < 3; j++) { pos.push((pos[a * 3 + j] + pos[b * 3 + j]) / 2); nrm.push(nrm[a * 3 + j] + nrm[b * 3 + j]); }
      const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; for (let j = 0; j < 3; j++) nrm[i * 3 + j] /= l;
      if (uv) for (let j = 0; j < 2; j++) uv.push((uv[a * 2 + j] + uv[b * 2 + j]) / 2);
      const wb = new Map(); // (bone weights: both ends' halves, the top four kept and summed back to 1)
      for (const v of [a, b]) for (let j = 0; j < 4; j++) { const w = wgt[v * 4 + j]; if (w > 0) wb.set(jnt[v * 4 + j], (wb.get(jnt[v * 4 + j]) || 0) + w / 2); }
      const top = [...wb].sort((p, q) => q[1] - p[1]).slice(0, 4), sum = top.reduce((s, p) => s + p[1], 0);
      for (let j = 0; j < 4; j++) { jnt.push(top[j] ? top[j][0] : 0); wgt.push(top[j] ? top[j][1] / sum : 0); }
      return i;
    };
    const next = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      if (!touched[a] && !touched[b] && !touched[c]) { next.push(a, b, c); continue; }
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      const n = (ab !== null) + (bc !== null) + (ca !== null);
      if (n === 0) next.push(a, b, c);
      else if (n === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else if (n === 1) {
        if (ab !== null) next.push(a, ab, c, ab, b, c); else if (bc !== null) next.push(a, b, bc, a, bc, c); else next.push(a, b, ca, ca, b, c);
      } else { // (two edges split: the corner between them cut off, the rest in two)
        if (ca === null) next.push(a, ab, c, ab, bc, c, ab, b, bc);
        else if (ab === null) next.push(b, bc, a, bc, ca, a, bc, c, ca);
        else next.push(c, ca, b, ca, ab, b, ca, a, ab);
      }
    }
    idx = next;
  }
  const n = pos.length / 3;
  m.pos = new Float32Array(pos); m.nrm = new Float32Array(nrm); if (uv) m.uv = new Float32Array(uv);
  m.joints = m.jointFormat === 'uint8x4' ? new Uint8Array(jnt) : new Uint16Array(jnt); m.weights = new Float32Array(wgt);
  m.index = n > 65535 || m.indexFormat === 'uint32' ? new Uint32Array(idx) : new Uint16Array(idx);
  m.indexFormat = m.index instanceof Uint32Array ? 'uint32' : 'uint16';
  m.vertexCount = n;
}
