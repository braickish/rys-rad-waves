// The layback snap's pose (steep-slash-1..6; the user, 2026-11-29: leaning way back, the back hand in the wave, the front
// hand turning, hips and shoulders staying in line with the board): drives a layback on Raglan, takes the pose at its
// deepest, checks it and draws stick figures front-on and from the side to test/out/laybackpose.png.
//   node test/laybackpose.mjs
import { createRider, resetRider, stepRider, useWave, frameAt, v3, setLayback } from '../src/rider.js';
setLayback(true); // (behind ?layback in the game)
import { createPose, surferObjects } from '../src/surfer.js';
import { writeFileSync, mkdirSync } from 'node:fs'; import { execSync } from 'node:child_process';
const out = process.argv[2] || 'test/out/laybackpose.png';
let fails = 0; const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
useWave('raglanClassic');
const r = createRider(); resetRider(r); const pose = createPose();
const DT = 1 / 120; let st = 'drop', tR = 0, got = null, moved = null, best = 0, lbBack = null;
for (let i = 0; i < 720 && r.mode === 'surf'; i++) {
  let inp = { aim: [Math.cos(-0.9), Math.sin(-0.9)] };
  if (st === 'drop' && r.height < 0.12 && Math.sin(r.phi) < 0) st = 'bt';
  if (st === 'bt') { inp = r.phi < 0.7 ? { turn: 1 } : { aim: [Math.cos(0.7), Math.sin(0.7)] }; if (r.height >= 0.4 && Math.sin(r.phi) > 0.35) st = 'r'; }
  if (st === 'r') { tR += DT; inp = tR < 0.5 ? { turn: -1 } : {}; if (tR > 1) break; }
  stepRider(r, inp, DT);
  if (r.events.some((e) => e.move === 'layback')) moved = true;
  const fr = frameAt(r.xs, r.t), n = fr.n, e2 = v3.norm(v3.cross(n, v3.norm(v3.rej([1, 0, 0], n))));
  surferObjects(pose, r, { n, e2, turn: inp.turn ? inp.turn * 3 : 0 }, DT);
  // (the pose at its deepest: the layback is brief, the board swinging round in ~0.2 s)
  if (st === 'r' && pose.lb > best && pose.J && pose.handTouch) { best = pose.lb; got = { J: pose.J, touch: pose.handTouch, n, P: r.pos.slice() }; }
  // (... and how laid back you still are once the board points back toward the curl: by then it's back under you)
  if (st === 'r' && moved && lbBack === null && r.phi - r.slide < -140 / 57.3) lbBack = pose.lb;
}
check(moved, 'a layback snap');
check(best > 0.9, `laid right back at its deepest (${best.toFixed(2)})`);
check(lbBack !== null && lbBack < 0.3, `back over the board as it heads back toward the curl (layback ${lbBack === null ? '?' : lbBack.toFixed(2)} at -140 deg)`);
if (got) {
  const J = got.J, heel = v3.mul(J.T, -1);
  const torsoHeel = v3.dot(J.torsoDir, v3.norm(v3.rej(heel, got.n))); // (how far the torso leans out over the heel side)
  const torsoTilt = Math.acos(Math.min(1, v3.dot(J.torsoDir, got.n))) * 57.3; // (from the board's up)
  const shoulders = v3.norm(v3.sub(J.shFront, J.shBack)), hips = v3.norm(v3.sub(J.legF.root, J.legB.root));
  const inLine = (a) => Math.abs(v3.dot(v3.norm(v3.rej(a, J.ub)), J.f));
  const toWater = Math.hypot(...v3.sub(J.armB.end, got.touch));
  console.log(`torso ${torsoTilt.toFixed(0)} deg from the board's up, ${torsoHeel.toFixed(2)} out over the heels; shoulders in line ${inLine(shoulders).toFixed(2)}, hips ${inLine(hips).toFixed(2)}; back hand ${toWater.toFixed(2)} m from the water; back leg ${Math.hypot(...v3.sub(J.legB.end, J.legB.root)).toFixed(2)} m, front ${Math.hypot(...v3.sub(J.legF.end, J.legF.root)).toFixed(2)} m`);
  check(torsoHeel > 0.6, 'leaning way back over the heels');
  check(inLine(shoulders) > 0.9 && inLine(hips) > 0.9, 'hips and shoulders in line with the board');
  check(toWater < 0.15, 'the back hand in the water');
  check(Math.hypot(...v3.sub(J.legB.end, J.legB.root)) > Math.hypot(...v3.sub(J.legF.end, J.legF.root)), 'the back leg straighter than the front');
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="100%" height="100%" fill="#fff"/>`;
  const up = got.n; // (the face's own up: the views look along the board and across it, on the face)
  for (const [vi, view, label] of [[0, v3.mul(J.f, -1), 'from the nose'], [1, v3.norm(v3.cross(J.f, up)), 'from the side']]) {
    const right = v3.norm(v3.cross(up, view)), vup = v3.norm(v3.cross(view, right)), o = J.hip;
    const P = (p) => { const d = v3.sub(p, o); return [300 + vi * 600 + v3.dot(d, right) * 200, 300 - v3.dot(d, vup) * 200]; };
    const L = (a, b, c = '#000', w = 5) => { const A = P(a), B = P(b); svg += `<line x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`; };
    L(v3.add(J.backFoot, v3.mul(J.f, -0.35)), v3.add(J.backFoot, v3.mul(J.f, 1.3)), '#999', 9);
    L(v3.add(got.P, v3.mul(heel, 1.0)), v3.add(got.P, v3.mul(heel, -1.0)), '#39c', 2); // (the face, across the board)
    for (const leg of [J.legB, J.legF]) { L(leg.root, leg.joint, '#246'); L(leg.joint, leg.end, '#246'); }
    const neck = v3.add(J.hip, v3.mul(J.torsoDir, 0.58)); L(J.hip, neck, '#000', 7);
    L(J.shBack, J.armB.joint, '#c33'); L(J.armB.joint, J.armB.end, '#c33');
    L(J.shFront, J.armF.joint, '#3a3'); L(J.armF.joint, J.armF.end, '#3a3');
    const H = P(v3.add(neck, v3.mul(J.headDir, 0.2))); svg += `<circle cx="${H[0]}" cy="${H[1]}" r="16" fill="none" stroke="#000" stroke-width="4"/>`;
    const Tc = P(got.touch); svg += `<circle cx="${Tc[0]}" cy="${Tc[1]}" r="7" fill="#39c"/>`;
    svg += `<text x="${vi * 600 + 10}" y="30" font-size="20">layback: ${label} (back arm red, front green, face blue)</text>`;
  }
  mkdirSync('test/out', { recursive: true });
  writeFileSync(out.replace('.png', '.svg'), svg + '</svg>'); execSync(`magick -font /System/Library/Fonts/Helvetica.ttc ${out.replace('.png', '.svg')} ${out}`);
} else check(false, 'reached the full layback');
process.exit(fails ? 1 : 0);
