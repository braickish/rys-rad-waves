// On the longboard's nose the pose is the same whichever way the wave breaks (the user, 2026-12-22: goofy at Queens, backside,
// the hang ten's hips stayed square to the rail and the shoulder looked out of its socket). Queens ridden regular (frontside)
// and goofy (backside): walked to the nose and into a hang ten, the hips and chest must turn round to the nose about as far.
//   node test/noseride-stance.mjs
import { createRider, resetRider, stepRider, useWave, frameAt, v3 } from '../src/rider.js';
import { createPose, surferObjects, setSurferStance } from '../src/surfer.js';
import { nextWave, stepSea, seedSea } from '../src/sea.js';
let fails = 0; const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const deg = (a, b) => Math.acos(Math.max(-1, Math.min(1, v3.dot(a, b)))) * 57.3;
const flat = (v, up) => v3.norm(v3.rej(v, up));

function standOnNose(stance, ten) {
  setSurferStance(stance); useWave('queens'); seedSea(2); nextWave();
  const r = createRider(); resetRider(r); r.events = []; stepRider(r, {}, 0);
  const pose = createPose(), DT = 1 / 120;
  let J = null;
  for (let i = 0; i < 4 / DT; i++) {
    stepSea(DT); stepRider(r, { aim: [1, 0] }, DT);
    if (r.mode !== 'surf') continue;
    r.nose = 1; r.ten = ten; // (held on the nose: the pose alone is tested, not the walking)
    const n = frameAt(r.xs, r.t).n, e2 = v3.norm(v3.cross(n, v3.norm(v3.rej([1, 0, 0], n))));
    surferObjects(pose, r, { n, e2, turn: 0 }, DT);
    J = pose.J;
  }
  const up = J.bodyUp, nose = flat(J.f, up);
  const hips = flat(J.pelvisChest || J.chest, up), chest = flat(J.chest, up);
  return { hips: deg(hips, nose), chest: deg(chest, nose) };
}
for (const [ten, what] of [[0, 'hang five'], [1, 'hang ten']]) {
  const fr = standOnNose('regular', ten), bk = standOnNose('goofy', ten);
  console.log(`${what}: regular (frontside) hips ${fr.hips.toFixed(0)} chest ${fr.chest.toFixed(0)} deg from the nose; goofy (backside) hips ${bk.hips.toFixed(0)} chest ${bk.chest.toFixed(0)}`);
  check(Math.abs(bk.hips - fr.hips) < 12, `${what}: goofy's hips turn to the nose as regular's do`);
  check(Math.abs(bk.chest - fr.chest) < 12, `${what}: goofy's chest turns to the nose as regular's does`);
}
process.exit(fails ? 1 : 0);
