// On the longboard's nose goofy (backside at Queens) must look like regular (frontside, the user's reference: "worked really
// well", 2026-12-22) mirrored: goofy's back arm is the left, regular's the right. Each arm bone's turn from rest, in the body's
// own frame (across, up, chest) with left and right swapped for regular, must match goofy's. A difference in the upper arm's
// roll is what showed as the left shoulder out of its socket.
//   node test/noseride-arm.mjs
import { readFileSync } from 'node:fs';
import { createRider, resetRider, stepRider, useWave, frameAt, v3 } from '../src/rider.js';
import { createPose, surferObjects, setSurferStance } from '../src/surfer.js';
import { nextWave, stepSea, seedSea } from '../src/sea.js';
import { parseSkinnedGLB } from '../src/glb.js';
import { createBody } from '../src/body.js';
const load = (f) => { const b = readFileSync(f); return createBody(parseSkinnedGLB(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); };
const bodies = { guy: load('assets/body/guy.glb'), girl: load('assets/body/girl.glb') };
let fails = 0; const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const TOL = 10; // deg

// The skinning rotation of a bone (mat4 columns 0-2) seen in the body's frame, x mirrored if `mirror`.
function boneIn(m, b, J, mirror) {
  const up = J.bodyUp, ch = J.chest, bl = v3.norm(v3.cross(up, ch)), sx = mirror ? -1 : 1;
  const col = (c) => [m[b * 16 + c * 4], m[b * 16 + c * 4 + 1], m[b * 16 + c * 4 + 2]];
  const inB = (v) => [sx * v3.dot(v, bl), v3.dot(v, up), v3.dot(v, ch)];
  // (columns are where the rest axes go: rest x is mirrored too, so its column flips sign)
  return [v3.mul(inB(col(0)), sx), inB(col(1)), inB(col(2))];
}
const angle = (A, B) => { // the angle of the rotation taking A to B (rows: columns of the rotations)
  let tr = 0; for (let c = 0; c < 3; c++) tr += v3.dot(A[c], B[c]);
  return Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) * 57.3;
};
function nosePose(stance, who, ten) {
  setSurferStance(stance); useWave('queens'); seedSea(2); nextWave();
  const r = createRider(); resetRider(r); r.events = []; stepRider(r, {}, 0);
  const pose = createPose(), DT = 1 / 120, B = bodies[who];
  let m = null, J = null;
  for (let i = 0; i < 4 / DT; i++) {
    stepSea(DT); stepRider(r, { aim: [1, 0] }, DT);
    if (r.mode !== 'surf') continue;
    r.nose = 1; r.ten = ten;
    const n = frameAt(r.xs, r.t).n, e2 = v3.norm(v3.cross(n, v3.norm(v3.rej([1, 0, 0], n))));
    surferObjects(pose, r, { n, e2, turn: 0 }, DT); J = pose.J; m = B.update(J).slice();
  }
  return { m, J, R: B.model.rest };
}
for (const who of ['guy', 'girl']) for (const [ten, what] of [[0, 'hang five'], [1, 'hang ten']]) {
  const reg = nosePose('regular', who, ten), goo = nosePose('goofy', who, ten);
  for (const [gs, rs, arm] of [['l', 'r', 'back'], ['r', 'l', 'front']]) {
    const out = ['clavicle', 'upperarm', 'lowerarm', 'hand'].map((bn) => {
      const a = boneIn(goo.m, goo.R[`${bn}_${gs}`].index, goo.J, false), b = boneIn(reg.m, reg.R[`${bn}_${rs}`].index, reg.J, true);
      return [bn, angle(a, b)];
    });
    const worst = Math.max(...out.map((o) => o[1]));
    check(worst < TOL, `${who} ${what}, ${arm} arm: goofy vs regular mirrored ${out.map(([n, d]) => `${n} ${d.toFixed(0)}`).join(', ')} deg`);
  }
}
process.exit(fails ? 1 : 0);
