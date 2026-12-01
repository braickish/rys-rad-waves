// Raglan (blocks.js RAGLAN; the user, 2026-12-01: the game's Raglan backed by a builder coast, realistic to the real wave).
// The preset's coast in the builder's own model (rays + pewave, as the builder draws it) against how Raglan breaks in photos and
// surf guides (research/raglan): a left reeling along the boulder bank from Whale Bay to Manu Bay point, ~800 m, a wall that
// stands up and runs a little faster through the middle and softens as it wraps into the point; and against the game's Raglan
// (src/waves/point.js): the curl along the crest ~1.5x the wave's speed (7.6 m/s at 5.0), ~17 mph.
//   node test/raglan.mjs
import { buildDepth, makeGrid, BAY, BAY_DEEP_OFF, defaultCoast } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { takeoffStart, wavePayload, bestLoop } from '../src/builder/loop.js';
import { reefComponents, raglanPreset, RAGLAN } from '../src/builder/blocks.js';
import point from '../src/waves/point.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const deep = !!RAGLAN.coast.deep;
const grid = buildDepth(reefComponents(raglanPreset(), deep, 'sharp'), makeGrid({ ...BAY, ...(deep ? { offDepth: BAY_DEEP_OFF } : {}) }), Object.assign(defaultCoast(), structuredClone(RAGLAN.coast)));
const sw = RAGLAN.swell, pe = runPE(grid, sw), A = analyse(traceRays(grid, sw, { pe }), grid, { pe });
const w = (A?.waves || []).filter((q) => q.left).sort((a, b) => b.left.ride - a.left.ride)[0], L = w?.left;
check(!!L && L.ride >= 700, `a long left on ${sw.H} m ${sw.T} s from ${sw.dir} deg: ${L?.ride.toFixed(0)} m (700+: Whale Bay to Manu Bay point)`);
check(!!L && w.peak.y < 300, 'it takes off at the Whale Bay end of the map');
check(!!L && (!w.right || w.right.ride < 60), 'a left only: no right worth riding');
// (it breaks on the boulder bank, close in: within 200 m of the waterline the whole way)
const shoreAt = (y) => { const P = RAGLAN.coast.pts; for (let k = 0; k + 1 < P.length; k++) if (y >= P[k][1] && y <= P[k + 1][1]) return P[k][0] + (P[k + 1][0] - P[k][0]) * (y - P[k][1]) / (P[k + 1][1] - P[k][1]); return NaN; };
if (L) { const off = L.curl.filter((p) => p.s <= L.ride).map((p) => shoreAt(p.y) - p.x); check(Math.max(...off) < 200, `it breaks close to the rocks: ${Math.min(...off).toFixed(0)}-${Math.max(...off).toFixed(0)} m off the waterline (under 200)`); }
if (L) {
  const t = takeoffStart(L), pr = wavePayload(L, 'left', 'full', t.a, t.b, sw).profile, n = pr.length;
  const mean = (q, f) => q.reduce((a, p) => a + f(p), 0) / q.length, mph = (q) => mean(q, (p) => p.peel) * 2.237, u = (q) => mean(q, (p) => p.u);
  const thirds = [0, 1, 2].map((k) => pr.slice(Math.floor(k * n / 3), Math.floor((k + 1) * n / 3)));
  const target = point.peelSpeed / point.waveSpeed, r = mean(pr, (p) => p.peel / p.c), sec = pr.filter((p) => p.k).length / n, top = Math.max(...pr.map((p) => p.peel * 2.237));
  console.log(`  along it: ${thirds.map((q) => `${mph(q).toFixed(0)} mph u ${u(q).toFixed(1)}`).join(' / ')}; curl / c ${r.toFixed(2)} (the game's Raglan ${target.toFixed(2)}), fastest ${top.toFixed(0)} mph, sections ${(sec * 100).toFixed(0)}%`);
  check(mph(pr) >= 17 && mph(pr) <= 21, `Raglan's pace: ${mph(pr).toFixed(1)} mph on average (17-21: the game's 17, good-swell walls up to ~21)`);
  check(Math.abs(Math.log(r / target)) < 0.15, `the curl ~1.5x the wave's speed: ${r.toFixed(2)} (within 15% of ${target.toFixed(2)})`);
  check(top <= 26 && sec <= 0.2, 'makeable the whole way: nowhere over 26 mph, fast sections 20% at most');
  check(u(thirds[1]) >= 0.7 && u(thirds[1]) > u(thirds[2]) + 0.3, 'a wall through the middle (u 0.7+), softer as it wraps into the point');
  check(u(thirds[2]) < 0.5, 'crumbly on the inside, into Manu Bay');
  const bl = bestLoop(L);
  console.log(`  (the builder's default loop on it: ${bl ? `${bl.a}-${bl.b} m` : 'none'})`);
  check(!!bl && bl.b - bl.a >= 200, 'a stretch even enough to loop, 200 m or more');
}
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
