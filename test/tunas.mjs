// Tunas (blocks.js TUNAS; the user, 2026-12-10): the reef against the real bay (the 2013 USACE lidar of Maunalua Bay,
// research/tunas: a reef flat ~0.5-1 m deep out to 550-750 m, falling to 10 m 850-1000 m out), how it breaks in the builder's own
// model (rays + pewave, sharp edges as the builder draws it) against the user's description (a ~150 m right breaking far out: a
// really heavy barrel off the ledge that runs a while, a slower barrel, then a shoulder closing out in a section), and the game's
// Tunas (src/waves/tunas-ride.js) being exactly that reef's ride: DROP IN's payload for the preset's right, Fun, 78 °F.
//   node test/tunas.mjs            (WRITE=1 to regenerate src/waves/tunas-ride.js from the reef)
import fs from 'node:fs';
import { buildDepth, makeGrid, BAY, BAY_DEEP_OFF, defaultCoast } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { takeoffStart, wavePayload } from '../src/builder/loop.js';
import { reefComponents, tunasPreset, TUNAS } from '../src/builder/blocks.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const grid = buildDepth(reefComponents(tunasPreset(), true, 'sharp'), makeGrid({ ...BAY, offDepth: BAY_DEEP_OFF }), Object.assign(defaultCoast(), TUNAS.coast));
const out = (x) => 1250 - x;
const depthAt = (n, a) => grid.depth[Math.floor((520 + a - grid.y0) / grid.dx) * grid.M + Math.floor((1250 - n - grid.x0) / grid.dx)];

// The bay: the lagoon and its edge (beside the reef, 300 m toward Hawaii Kai), as the lidar has them.
const P = TUNAS.peak, aOff = P.y - 520 - 300, lag = [150, 350, 550].map((n) => depthAt(n, aOff)), d10 = [700, 800, 900, 1000].find((n) => depthAt(n, aOff) >= 10);
console.log(`the lagoon ${lag.map((d) => d.toFixed(1)).join(' / ')} m at 150 / 350 / 550 m out; 10 m deep ${d10} m out; the peak ${out(P.x)} m out`);
check(lag.every((d) => d <= 1.5), 'a big shallow lagoon inside: 1.5 m deep at most out to 550 m (the lidar: ~0.5-1 m out to 550-750 m)');
check(d10 >= 800 && d10 <= 1000, 'its edge falling to 10 m 800-1000 m out (the lidar: 850-1000 m)');
check(out(P.x) >= 700, 'breaking far offshore: the peak 700 m+ out');

// How it breaks on the preset's swell.
const run = (sw) => { const pe = runPE(grid, sw); return analyse(traceRays(grid, sw, { pe }), grid, { pe }); };
const main = (A) => (A?.waves || []).find((q) => out(q.peak.x) >= 650 && Math.abs(q.peak.y - P.y) < 100 && q.right?.ride >= 60);
const sw = TUNAS.swell, w = main(run(sw));
check(!!w, `a wave off the ledge on ${sw.H} m ${sw.T} s dir ${sw.dir}`);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
if (w) {
  const R = w.right, t = takeoffStart(R), pr = wavePayload(R, 'right', 'full', t.a, t.b, sw).profile, len = pr[pr.length - 1].s;
  const part = (a, b) => pr.filter((p) => p.s >= len * a && p.s <= len * b);
  const [P1, P2, P3] = [part(0, 0.4), part(0.5, 0.72), part(0.85, 1)], u = (q) => mean(q.map((p) => p.u)), mph = (q) => mean(q.map((p) => p.peel)) * 2.237;
  console.log(`  right ${len} m (${R.ride.toFixed(0)} on the reef) ${R.how}, ${R.end}; left ${w.left?.ride?.toFixed(0) ?? 0} m; breakers ${pr[0].H.toFixed(1)} m`);
  console.log(`  u    ${pr.filter((_, i) => i % 2 === 0).map((p) => p.u.toFixed(1)).join(' ')}`);
  console.log(`  mph  ${pr.filter((_, i) => i % 2 === 0).map((p) => (p.peel * 2.237).toFixed(0)).join(' ')}`);
  check(len >= 130 && len <= 180, `a ride of ~150 m (${len} m)`);
  check(u(P1) >= 3.5, `a really heavy barrel off the ledge for the first ~40% (u ${u(P1).toFixed(1)}: 3.5+)`);
  check(u(P2) >= 2.5 && u(P2) < u(P1), `then still a barrel, less heavy (u ${u(P2).toFixed(1)}: 2.5+)`);
  check(mph(P2) < mph(P1) * 0.92, `... and slower (${mph(P1).toFixed(0)} -> ${mph(P2).toFixed(0)} mph)`);
  check(u(P3) < 2, `then the shoulder (u ${u(P3).toFixed(1)}: under 2)`);
  check(R.end === 'closes out', `ending in a closing section (${R.end})`);
  check(pr.every((p) => !(p.e > 0.05)), 'nothing breaking ahead of the curl along the ride');
  check(!w.left || w.left.ride < R.ride * 0.3, 'a right: little left off the peak');
  // (the swell a little either way: still Tunas)
  for (const s2 of [{ ...sw, H: 1.3 }, { ...sw, H: 1.8 }, { ...sw, dir: 0 }, { ...sw, dir: 20 }, { ...sw, T: 14 }, { ...sw, T: 16 }]) {
    const w2 = main(run(s2)), R2 = w2?.right, t2 = R2 && takeoffStart(R2), p2 = t2 && wavePayload(R2, 'right', 'full', t2.a, t2.b, s2).profile;
    const n1 = p2 ? p2.filter((p) => p.s <= p2[p2.length - 1].s * 0.4) : [];
    check(!!p2 && p2[p2.length - 1].s >= 120 && mean(n1.map((p) => p.u)) >= 3.5, `${s2.H} m ${s2.T} s dir ${s2.dir}: a heavy barrelling right of 120 m+ (${p2 ? p2[p2.length - 1].s : 0} m)`);
  }
  const ride = { ...wavePayload(R, 'right', 'full', t.a, t.b, sw), water: 78, fun: true, scale: 1 };
  const file = new URL('../src/waves/tunas-ride.js', import.meta.url);
  const src = `// Tunas' ride: the builder's DROP IN payload for the Tunas preset's right (blocks.js TUNAS) on its swell, the whole ride, Fun,\n// 78 °F. Generated by \`WRITE=1 node test/tunas.mjs\` (don't edit by hand: change the reef and regenerate).\nexport const RIDE = ${JSON.stringify(ride)};\n`;
  if (process.env.WRITE) { fs.writeFileSync(file, src); console.log('wrote src/waves/tunas-ride.js'); }
  else check(fs.existsSync(file) && fs.readFileSync(file, 'utf8') === src, "the game's Tunas (tunas-ride.js) is this reef's ride (WRITE=1 to regenerate)");
}
console.log(fails ? 'SOME FAILED' : 'all ok');
process.exitCode = fails ? 1 : 0;
