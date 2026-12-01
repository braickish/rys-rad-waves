// Queens (blocks.js QUEENS; the user, 2026-12-01: Queens backed by the builder, as Raglan). The preset's reef in the builder's own
// model (rays + pewave, sharp edges, as the builder draws it) against the real one and how Queens breaks (research/queens: the 2013
// USACE lidar of Waikiki, aerial imagery, surf guides): a peak on the ~2 m patch of reef ~330 m off Kuhio Beach, where the surfers
// sit; a longer, soft but bowly right (toward the Kuhio wall) that builds over the inside reef and runs fast; a short left; waist to
// head high. And against the game's hand-built Queens (src/waves/queens.js): the curl ~4.8 m/s along the crest (~11 mph).
// The game's Queens (src/waves/queens-reef.js) is this reef's right on the preset's swell, the whole ride, Fun, 78 °F.
//   node test/queens-reef.mjs            (WRITE=1 to regenerate src/waves/queens-ride.js from the preset)
import fs from 'node:fs';
import { buildDepth, makeGrid, BAY, BAY_DEEP_OFF, defaultCoast } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { takeoffStart, wavePayload } from '../src/builder/loop.js';
import { reefComponents, queensPreset, QUEENS } from '../src/builder/blocks.js';
import hand from '../src/waves/queens.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const deep = !!QUEENS.coast.deep;
const grid = buildDepth(reefComponents(queensPreset(), deep, 'sharp'), makeGrid({ ...BAY, ...(deep ? { offDepth: BAY_DEEP_OFF } : {}) }), Object.assign(defaultCoast(), structuredClone(QUEENS.coast)));
const out = (x) => 1250 - x, along = (y) => y - 520; // (the lidar frame: metres off the beach, along it, + toward Canoes)
const depthAt = (x, y) => grid.depth[Math.floor((y - grid.y0) / grid.dx) * grid.M + Math.floor((x - grid.x0) / grid.dx)];
const P = QUEENS.peak, dPeak = depthAt(P.x, P.y), dSea = depthAt(P.x - 60, P.y);
console.log(`the patch: ${dPeak.toFixed(1)} m deep at the peak (${out(P.x)} m out), ${dSea.toFixed(1)} m 60 m seaward`);
check(dPeak >= 1.5 && dPeak <= 3, "the peak on the lidar's shallow patch: 1.5-3 m deep (the lidar: ~2 m)");
check(dSea > dPeak + 0.5, 'deeper seaward of it (the lidar: 3-4 m)');

const sw = QUEENS.swell, pe = runPE(grid, sw), A = analyse(traceRays(grid, sw, { pe }), grid, { pe });
const w = (A?.waves || []).find((q) => Math.abs(along(q.peak.y) - along(P.y)) < 80 && Math.abs(out(q.peak.x) - out(P.x)) < 60);
check(!!w, `a wave off the peak on ${sw.H} m ${sw.T} s`);
if (w) {
  const R = w.right, L = w.left;
  console.log(`  peak ${out(w.peak.x).toFixed(0)} m out, ${along(w.peak.y).toFixed(0)} along | right ${R.ride.toFixed(0)} m ${R.how} ${R.end} | left ${L.ride.toFixed(0)} m`);
  check(R.ride >= 150 && R.ride <= 320, 'a right of 150-320 m');
  check(L.ride > 0 && L.ride < R.ride * 0.6, 'and a short left');
  const t = takeoffStart(R), pr = wavePayload(R, 'right', 'full', t.a, t.b, sw).profile, n = pr.length;
  const mean = (q, f) => q.reduce((a, p) => a + f(p), 0) / q.length, mph = (q) => mean(q, (p) => p.peel) * 2.237;
  const head = pr.slice(0, Math.max(2, Math.floor(n * 0.15))), mid = pr.slice(Math.floor(n * 0.25), Math.floor(n * 0.75)), last = pr.slice(Math.floor(n * 0.8));
  console.log(`  takeoff ${mph(head).toFixed(0)} mph u ${mean(head, (p) => p.u).toFixed(1)} / wall ${mph(mid).toFixed(0)} mph u ${mean(mid, (p) => p.u).toFixed(1)} / inside ${mph(last).toFixed(0)} mph u ${mean(last, (p) => p.u).toFixed(1)}; breakers ${pr[0].H.toFixed(1)} -> ${pr[n - 1].H.toFixed(1)} m; sections ${(pr.filter((p) => p.k || p.e).length / n * 100).toFixed(0)}%`);
  check(mean(head, (p) => p.u) >= 1.3, 'a bowly takeoff (steeper than the wall)');
  check(Math.abs(mph(mid) - hand.peelSpeed * 2.237) < 3, `a soft wall at Queens' pace: ${mph(mid).toFixed(1)} mph (the hand-built ${(hand.peelSpeed * 2.237).toFixed(1)})`);
  check(mean(mid, (p) => p.u) >= 0.6 && mean(mid, (p) => p.u) <= 1.3, 'soft: a crumbly-to-gentle wall (u 0.6-1.3), not throwing');
  check(mph(last) > mph(mid) + 2, 'it runs faster over the inside reef');
  check(pr.filter((p) => p.k || p.e).length / n <= 0.1, 'no sections to speak of');
  check(pr[0].H >= 0.8 && pr[0].H <= 1.8, 'waist to head high at the peak (0.8-1.8 m)');
  // (the swell's direction 10 deg either way: still a right off the patch, as Queens works on anything S-SW)
  for (const d of [-10]) {
    const s2 = { ...sw, dir: sw.dir + d }, p2 = runPE(grid, s2), A2 = analyse(traceRays(grid, s2, { pe: p2 }), grid, { pe: p2 });
    const w2 = (A2?.waves || []).find((q) => Math.abs(along(q.peak.y) - along(P.y)) < 80 && Math.abs(out(q.peak.x) - out(P.x)) < 60);
    check(!!w2 && w2.right.ride >= 150, `from ${s2.dir} deg too: a right of ${w2 ? w2.right.ride.toFixed(0) : 0} m`);
  }
  const ride = { ...wavePayload(R, 'right', 'full', t.a, t.b, sw), water: 78, fun: true, scale: 1, board: 'longboard' };
  const file = new URL('../src/waves/queens-ride.js', import.meta.url);
  const src = `// Queens' ride: the builder's DROP IN payload for the Queens preset's right (blocks.js QUEENS) on its swell, the whole ride, Fun,\n// 78 °F. Generated by \`WRITE=1 node test/queens-reef.mjs\` (don't edit by hand: change the reef and regenerate).\nexport const RIDE = ${JSON.stringify(ride)};\n`;
  if (process.env.WRITE) { fs.writeFileSync(file, src); console.log('wrote src/waves/queens-ride.js'); }
  else check(fs.existsSync(file) && fs.readFileSync(file, 'utf8') === src, "the game's Queens (queens-ride.js) is this reef's ride (WRITE=1 to regenerate)");
}
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
