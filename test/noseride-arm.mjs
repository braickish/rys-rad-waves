// The back arm on the longboard's nose, on the skinned bodies (body.js): how high the upper arm is raised (deg from hanging down
// along the body) and how bent the elbow is (deg; 0 straight). Raised past ~150 deg the shoulder's skin tears out of its socket
// (the user, 2026-12-22: hang five, the arm straight up overhead). Regular and goofy at Queens, the guy and the girl.
//   node test/noseride-arm.mjs
import { readFileSync } from 'node:fs';
import { createRider, resetRider, stepRider, useWave, frameAt, v3 } from '../src/rider.js';
import { createPose, surferObjects, setSurferStance } from '../src/surfer.js';
import { nextWave, stepSea, seedSea } from '../src/sea.js';
import { parseSkinnedGLB } from '../src/glb.js';
import { createBody } from '../src/body.js';
const load = (f) => { const b = readFileSync(f); return createBody(parseSkinnedGLB(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); };
const bodies = { guy: load('assets/body/guy.glb'), girl: load('assets/body/girl.glb') };
const pt = (m, b, p) => [m[b * 16] * p[0] + m[b * 16 + 4] * p[1] + m[b * 16 + 8] * p[2] + m[b * 16 + 12], m[b * 16 + 1] * p[0] + m[b * 16 + 5] * p[1] + m[b * 16 + 9] * p[2] + m[b * 16 + 13], m[b * 16 + 2] * p[0] + m[b * 16 + 6] * p[1] + m[b * 16 + 10] * p[2] + m[b * 16 + 14]];
const deg = (a, b) => Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.norm(a), v3.norm(b))))) * 57.3;
let fails = 0; const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const RAISE_MAX = 140, BEND_MIN = 35;
for (const stance of ['regular', 'goofy']) for (const who of ['guy', 'girl']) for (const [ten, what] of [[0, 'hang five'], [1, 'hang ten']]) {
  setSurferStance(stance); useWave('queens'); seedSea(2); nextWave();
  const r = createRider(); resetRider(r); r.events = []; stepRider(r, {}, 0);
  const pose = createPose(), DT = 1 / 120, B = bodies[who], R = B.model.rest;
  let m = null, J = null;
  for (let i = 0; i < 4 / DT; i++) {
    stepSea(DT); stepRider(r, { aim: [1, 0] }, DT);
    if (r.mode !== 'surf') continue;
    r.nose = 1; r.ten = ten;
    const n = frameAt(r.xs, r.t).n, e2 = v3.norm(v3.cross(n, v3.norm(v3.rej([1, 0, 0], n))));
    surferObjects(pose, r, { n, e2, turn: 0 }, DT); J = pose.J; m = B.update(J);
  }
  const back = J.ss > 0 ? 'l' : 'r'; // (body.js: goofy's right foot forward, so the left arm is the back one)
  const P = (b) => pt(m, R[b + '_' + back].index, R[b + '_' + back].head);
  const sh = P('upperarm'), el = P('lowerarm'), hd = P('hand');
  const raise = deg(v3.sub(el, sh), v3.mul(J.torsoDir, -1)), bend = 180 - deg(v3.sub(sh, el), v3.sub(hd, el));
  const tag = `${stance} ${who} ${what}: back arm raised ${raise.toFixed(0)} deg, elbow bent ${bend.toFixed(0)} deg`;
  check(raise < RAISE_MAX && bend > BEND_MIN, tag);
}
process.exit(fails ? 1 : 0);
