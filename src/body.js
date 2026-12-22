// The skinned body (?body=mh / B in the game): MakeHuman's CC0 body (assets/body/*.glb, built by
// research/body/scripts/build_surfer.py) driven by the same procedural pose as the parts surfer (surfer.js
// fills pose.J with its joints each frame). Each frame this works out every bone's skinning matrix:
//   S = T(P) * R * T(-H0)
// H0 is the bone's rest head (model space), R its rotation from rest, P where its head goes in the world. A child
// that just rides along (fingers, toes, clavicles) uses its parent's S. The torso, neck and head are placed by
// mapping the rest body frame (left +X, up +Y, forward +Z) onto ours; the arms and legs are re-solved with the
// body's own bone lengths (two-bone IK) to where our pose puts the hands and feet, so the feet stay on the board.
import { v3 } from './rider.js';

const add = (...vs) => vs.reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rej = (a, n) => sub(a, mul(n, dot(a, n)));
const lerp = (a, b, t) => add(mul(a, 1 - t), mul(b, t));
const UA_UNTWIST = 0.5; // (paddling: how much of the upper arm's roll with the elbow's bend is taken out, 0-1; the rest is the elbow's)
const PAD_HAND_UNDER = 0.05; // (paddling: the hand at least this far below the elbow, m)
// 3x3 rotations as [c0, c1, c2] columns
const frame = (x, y, z) => [x, y, z];
const mulRT = (A, B) => { // A * B^T (both orthonormal column frames): maps B's axes onto A's
  const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[j][i] = A[0][i] * B[0][j] + A[1][i] * B[1][j] + A[2][i] * B[2][j];
  return r; // columns
};
const apply = (R, v) => add(mul(R[0], v[0]), mul(R[1], v[1]), mul(R[2], v[2]));
// orthonormal frame from a main axis and a reference roughly perpendicular to it
const aimFrame = (d, ref) => { const y = norm(d); let z = rej(ref, y); if (len(z) < 1e-4) z = rej([0, 0, 1], y); z = norm(z); return frame(cross(y, z), y, z); };
// two-bone IK: joint for root -> target with lengths l1, l2, bending toward pole
function ik(root, target, l1, l2, pole) {
  let d = sub(target, root), dist = len(d);
  const maxD = (l1 + l2) * 0.999;
  if (dist > maxD) { d = mul(d, maxD / dist); dist = maxD; target = add(root, d); }
  dist = Math.max(dist, Math.abs(l1 - l2) + 1e-3);
  const dir = mul(d, 1 / dist), a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  return { joint: add(root, mul(dir, a), mul(norm(rej(pole, dir)), h)), end: target };
}

const J_LEG = 0.92; // (surfer.js THIGH + SHIN)
const ARM_MIN_BEND = 20 / 57.3, ARM_MIN_BEND_REACH = 0.9; // (standing: the least the elbow bends, rad; checked past this share of the arm)
const CLAV_REACH = 0; // (paddling: how far the collarbone turns as the arm reaches forward; 0, the shoulder held still, the user 2026-12-11 (was 25 deg))

export function createBody(model) {
  const R0 = model.pivots || model.rest, H = (n) => R0[n].head; // (the joints it turns about: fitted to the body if they were, main.js fitJoints)
  const n = model.boneNames.length;
  const mats = new Float32Array(n * 16);
  const S = {}; // bone -> { R, t } (x -> R x + t)
  const put = (name, R, P) => { S[name] = { R, t: sub(P, apply(R, H(name))) }; };
  const at = (name, p) => add(apply(S[name].R, p), S[name].t); // where a rest-space point goes under a bone's S
  const ground = Math.min(...Array.from({ length: model.vertexCount }, (_, i) => model.pos[i * 3 + 1]));
  const ankleH = H('foot_l')[1] - ground; // ankle height above the sole
  const L = { thigh: len(sub(H('calf_l'), H('thigh_l'))), shin: len(sub(H('foot_l'), H('calf_l'))),
    upper: len(sub(H('lowerarm_l'), H('upperarm_l'))), fore: len(sub(H('hand_l'), H('lowerarm_l'))) };
  const PLACED = new Set(['Root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'head',
    ...['thigh', 'calf', 'foot', 'ball', 'upperarm', 'lowerarm', 'hand'].flatMap((b) => [b + '_l', b + '_r'])]);
  const riders = model.boneNames.filter((b) => !PLACED.has(b)); // fingers and thumbs
  const lastBend = { f: null, b: null }; // each arm's last elbow side (see the arms below)
  const REST = frame([1, 0, 0], [0, 1, 0], [0, 0, 1]); // left, up, forward
  const bodyFrame = (up, fwd) => { const u = norm(up), f = norm(rej(fwd, u)); return frame(cross(u, f), u, f); };

  // J: the joints from surfer.js (world space). Returns the skinning matrices (column-major mat4 per bone).
  // Our pose's legs (surfer.js THIGH + SHIN, feet on the deck) are longer than this body's (thigh + shin + the
  // ankle above the sole), so its hips sit lower above the feet by that ratio, and the hands come down with them:
  // otherwise its legs stretch straight trying to reach the board and every crouch is lost.
  const LEG_K = (L.thigh + L.shin + ankleH) / J_LEG;
  function update(J) {
    const front = J.ss > 0 ? 'r' : 'l', back = front === 'r' ? 'l' : 'r'; // goofy: right foot forward; regular: left
    const feetMid = lerp(J.frontFoot, J.backFoot, 0.5);
    const hip = add(feetMid, mul(sub(J.hip, feetMid), LEG_K)), drop = sub(hip, J.hip);
    J = { ...J, hip, armF: { ...J.armF, end: add(J.armF.end, drop), joint: add(J.armF.joint, drop) }, armB: { ...J.armB, end: add(J.armB.end, drop), joint: add(J.armB.joint, drop) },
      shFront: add(J.shFront, drop), shBack: add(J.shBack, drop),
      legF: { ...J.legF, root: add(J.legF.root, drop) }, legB: { ...J.legB, root: add(J.legB.root, drop) } };
    // torso: pelvis and spine bend from the body's up toward the torso's lean
    // (the pelvis faces J.pelvisChest when the pose gives one (backside: the hips turn less than the shoulders, the user,
    // 2026-11-28), and the spine turns from it to the chest on the way up)
    const faceAt = (k) => (J.pelvisChest ? norm(lerp(J.pelvisChest, J.chest, Math.min(1, Math.max(0, (k - 0.35) / 0.65)))) : J.chest);
    const torsoAt = (k) => bodyFrame(lerp(J.bodyUp, J.torsoDir, k), faceAt(k));
    const Rp = mulRT(torsoAt(0.35), REST);
    put('pelvis', Rp, add(J.hip, mul(J.torsoDir, 0.04)));
    put('Root', Rp, at('pelvis', H('Root')));
    for (const [name, parent, k] of [['spine_01', 'pelvis', 0.6], ['spine_02', 'spine_01', 0.85], ['spine_03', 'spine_02', 1]]) put(name, mulRT(torsoAt(k), REST), at(parent, H(name)));
    for (const s of ['l', 'r']) S['clavicle_' + s] = S.spine_03;
    // head up and looking down the line (toward the nose and the wave), however far the torso leans: a real
    // head tipped forward with a crouching torso drops out of sight behind the shoulders
    // (lying on the board, J.prone, the body's up runs along it: pulled toward it the head bowed to the deck; there it's the head's
    // own, up and looking ahead, as in the paddling references, 2026-12-11)
    let headUp = norm(lerp(J.headDir, J.bodyUp, 0.55 * (1 - (J.prone || 0)))), face = add(J.hChest, mul(J.f, 0.6));
    if (J.lookDown) { headUp = norm(add(headUp, mul(norm(face), 0.45 * J.lookDown))); face = add(face, mul(J.bodyUp, -0.9 * J.lookDown)); } // (longboard: looking down at the board)
    put('neck_01', mulRT(bodyFrame(lerp(J.torsoDir, headUp, 0.5), face), REST), at('spine_03', H('neck_01')));
    put('head', mulRT(bodyFrame(headUp, face), REST), at('neck_01', H('head')));
    // legs: hips from the pelvis, IK to the ankles above our feet, knees toward our knees
    for (const [side, leg, foot, sgn] of [[front, J.legF, J.frontFoot, 1], [back, J.legB, J.backFoot, -1]]) {
      const hipP = at('pelvis', H('thigh_' + side));
      const ankleT = add(foot, mul(J.ub, ankleH));
      const kneeDir = norm(sub(leg.joint, lerp(leg.root, leg.end, 0.5)));
      const s = ik(hipP, ankleT, L.thigh, L.shin, kneeDir);
      put('thigh_' + side, mulRT(aimFrame(sub(s.joint, hipP), kneeDir), aimFrame(sub(H('calf_' + side), H('thigh_' + side)), [0, 0, 1])), hipP);
      put('calf_' + side, mulRT(aimFrame(sub(s.end, s.joint), kneeDir), aimFrame(sub(H('foot_' + side), H('calf_' + side)), [0, 0, 1])), s.joint);
      // foot flat on the deck, toes toward the toe side (front foot angled a little toward the nose)
      // (hang ten: both feet turn to point at the nose, toes over it)
      const toe = norm(rej(lerp(add(J.T, mul(J.f, 0.35 * sgn)), mul(J.f, 1.4), J.ten || 0), J.ub));
      // (lying on the board, paddling in, surfer.js J.prone: the toes pointed back to the tail, the tops of the feet down)
      if (J.prone > 0.5) put('foot_' + side, mulRT(bodyFrame(mul(J.ub, -1), mul(J.f, -1)), REST), s.end);
      else put('foot_' + side, mulRT(bodyFrame(J.ub, toe), REST), s.end);
      S['ball_' + side] = S['foot_' + side];
    }
    // arms: shoulders ride with the chest, IK to our hands, elbows toward our elbows
    for (const [side, arm, poleW, key] of [[front, J.armF, J.poleF, 'f'], [back, J.armB, J.poleB, 'b']]) {
      let shP = at('spine_03', H('upperarm_' + side));
      const pad = J.prone && (key === 'f' ? J.padArmF : J.padArmB);
      // (paddling, the shoulder reaching forward with the arm, pad.ext: the collarbone turned toward the nose about its root, up to
      // CLAV_REACH, carrying the shoulder ~6 cm forward; the user, 2026-12-11. Turned about the board's up (J.ub), so the shoulder
      // keeps its height over the deck: about the line to the head it rose and fell with each stroke)
      if (pad && pad.ext > 0.001) {
        const c = at('spine_03', H('clavicle_' + side)), v = sub(shP, c), fwd = norm(rej(J.torsoDir, J.ub)), sg = dot(cross(J.ub, v), fwd);
        if (Math.abs(sg) > 1e-6) {
          const A = mul(norm(J.ub), Math.sign(sg)), th = CLAV_REACH * pad.ext * J.prone, cs = Math.cos(th), sn = Math.sin(th);
          const rot = (u) => add(add(mul(u, cs), mul(cross(A, u), sn)), mul(A, dot(A, u) * (1 - cs))); // (Rodrigues)
          put('clavicle_' + side, mulRT(bodyFrame(rot(J.torsoDir), rot(J.chest)), REST), c);
          shP = at('clavicle_' + side, H('upperarm_' + side));
        }
      }
      // The bend: the elbow goes toward this arm's own pole (back, out to its side, a little down), rejected from
      // the shoulder-to-hand line. If the arm lines up with the pole that side is undefined, so it holds the last
      // good side instead of flipping (elbows used to spin about, the upper arm twisting up to 180 deg a frame).
      // (and the side eases over ~0.06 s, kept in the body's frame so turning doesn't make it lag)
      const dirSH = norm(sub(arm.end, shP));
      const bl = cross(J.bodyUp, J.chest), toB = (v) => [dot(v, bl), dot(v, J.bodyUp), dot(v, J.chest)], fromB = (c) => add(mul(bl, c[0]), mul(J.bodyUp, c[1]), mul(J.chest, c[2]));
      let pr = rej(poleW, dirSH);
      const k = Math.min(1, len(pr) / 0.35);
      const last = lastBend[key] ? fromB(lastBend[key]) : null;
      if (last) pr = lerp(rej(last, dirSH), norm(pr), k * (1 - Math.exp(-(J.dt || 1 / 60) / 0.06)));
      pr = len(pr) > 1e-4 ? norm(pr) : norm(rej(J.chest, dirSH));
      lastBend[key] = toB(pr);
      // (standing, never a locked-straight arm: the hand no further from the shoulder than an arm bent ARM_MIN_BEND reaches. The
      // pose's arms are longer than this body's, so a hand hanging down or reaching out was out of its reach and the arm went
      // straight, the elbow at the solver's 5 deg (the longboard's front arm all ride); the user, 2026-12-22. ~1.5% less reach)
      let handT = arm.end;
      const standK = 1 - (J.prone || 0), dSH = len(sub(arm.end, shP));
      if (standK > 0.001 && dSH > ARM_MIN_BEND_REACH * (L.upper + L.fore)) {
        const dMax = Math.sqrt(L.upper * L.upper + L.fore * L.fore + 2 * L.upper * L.fore * Math.cos(ARM_MIN_BEND));
        if (dSH > dMax) handT = lerp(arm.end, add(shP, mul(sub(arm.end, shP), dMax / dSH)), standK);
      }
      let s = ik(shP, handT, L.upper, L.fore, pr);
      // (paddling, J.padArmF/B: the arm posed by its directions, at this body's own lengths from its own shoulder: the upper
      // arm out to the side, the forearm down into the water. Our pose's arm is longer, so its hands were out of this one's
      // reach and the arm went straight, a stick to the hand; the twist through the whole arm from the bend, as ever)
      if (pad) {
        // (the hand on the stroke's line at this body's reach, pad.rel in arm lengths from the shoulder, the arm solved to it (a pose
        // an arm can make), its elbow bent out toward pad.up's side)
        let el, hd;
        // (at the stroke's own height over the water, pad.wh, J.water the plane the board floats on: this body's shoulder and arm
        // aren't the pose's, and scaled from its shoulder the hand came up shallower, showing through the water through the pull;
        // the user, 2026-12-11)
        if (pad.rel) {
          let tg = add(shP, mul(pad.rel, L.upper + L.fore));
          if (pad.wh != null && J.water) tg = add(tg, mul(J.water.n, pad.wh - dot(sub(tg, J.water.p), J.water.n)));
          const a = ik(shP, tg, L.upper, L.fore, pad.up); el = a.joint; hd = a.end;
        }
        else { el = add(shP, mul(pad.up, L.upper)); hd = add(el, mul(pad.fore, L.fore)); }
        // (the hand always at least PAD_HAND_UNDER below the elbow, over the water: it can't hang up from the forearm; if it's above,
        // the hand goes down by the difference and the arm is solved again; the user, 2026-12-11)
        if (J.water && pad.rel) {
          const n0 = norm(J.water.n), over = dot(sub(hd, el), n0) + PAD_HAND_UNDER;
          if (over > 0) { const a = ik(shP, add(hd, mul(n0, -over)), L.upper, L.fore, pad.up); el = a.joint; hd = a.end; }
        }
        s = { joint: lerp(s.joint, el, J.prone), end: lerp(s.end, hd, J.prone) };
        const b = rej(sub(s.joint, shP), norm(sub(s.end, shP)));
        if (len(b) > 0.02) { pr = norm(b); lastBend[key] = toB(pr); }
      }
      const inside = mul(pr, -1); // (the twist follows the bend: rest elbows point back, the inside of the bend forward)
      // (paddling: the upper arm rolls about its own length only half as far as the elbow's bend asks (UA_UNTWIST), the rest of it
      // swing from the shoulder (the chest's least turn from its rest direction): rolled all the way it turned ~+-45 deg each stroke,
      // and the shoulder's skin turned with it, the arm's root looking out of its socket; the user, 2026-12-11. The rest of the roll
      // is at the elbow: all of it there pinched the elbow)
      const d0 = norm(sub(H('lowerarm_' + side), H('upperarm_' + side)));
      let upRef = inside;
      if (J.prone > 0.001) {
        const Rs = S.spine_03.R, dl = norm([dot(Rs[0], sub(s.joint, shP)), dot(Rs[1], sub(s.joint, shP)), dot(Rs[2], sub(s.joint, shP))]);
        const ax = cross(d0, dl), sa = len(ax), ca = dot(d0, dl), z0 = rej([0, 0, 1], d0);
        const zs = sa > 1e-6 ? (() => { const A = mul(ax, 1 / sa); return add(add(mul(z0, ca), mul(cross(A, z0), sa)), mul(A, dot(A, z0) * (1 - ca))); })() : z0;
        upRef = lerp(inside, norm(apply(Rs, zs)), UA_UNTWIST * J.prone);
      }
      put('upperarm_' + side, mulRT(aimFrame(sub(s.joint, shP), upRef), aimFrame(d0, [0, 0, 1])), shP);
      put('lowerarm_' + side, mulRT(aimFrame(sub(s.end, s.joint), inside), aimFrame(sub(H('hand_' + side), H('lowerarm_' + side)), [0, 0, 1])), s.joint);
      put('hand_' + side, mulRT(aimFrame(sub(s.end, s.joint), inside), aimFrame(sub(H('middle_01_' + side), H('hand_' + side)), [0, 0, 1])), s.end);
    }
    // everything else (fingers, thumbs) rides with its nearest placed parent
    for (const name of riders) S[name] = S['hand_' + (name.endsWith('_l') ? 'l' : 'r')]; // (every frame: they follow this frame's hand)
    // tumbling in a wipeout: the whole figure turns about J.tumble.axis through J.tumble.c
    const tb = J.tumble;
    model.boneNames.forEach((name, b) => {
      let { R, t } = S[name];
      if (tb) {
        const rot = (v) => { const k = tb.axis, c = Math.cos(tb.spin), s = Math.sin(tb.spin); return add(mul(v, c), mul(cross(k, v), s), mul(k, dot(k, v) * (1 - c))); };
        R = [rot(R[0]), rot(R[1]), rot(R[2])]; t = add(rot(sub(t, tb.c)), tb.c);
      }
      mats.set([R[0][0], R[0][1], R[0][2], 0, R[1][0], R[1][1], R[1][2], 0, R[2][0], R[2][1], R[2][2], 0, t[0], t[1], t[2], 1], b * 16);
    });
    return mats;
  }
  return { update, model, ankleH };
}
