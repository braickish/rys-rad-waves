// Raglan (blocks.js RAGLAN; the user, 2026-12-01: the game's Raglan backed by a coast and reef from the builder). The preset's
// reef in the builder's own model (rays + pewave, sharp edges, as the builder draws it) against the game's Raglan
// (src/waves/point.js): an endless left, the curl along the crest 7.6 m/s at a wave speed of 5.0 (~1.5x: ~33 deg), breaking
// as Raglan's wall (the built wave's shape scale u ~1). The preset should give a long left with a stretch like that, even enough
// to loop.
//   node test/raglan.mjs
import { buildDepth, makeGrid, BAY, BAY_DEEP_OFF, defaultCoast } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { takeoffStart, wavePayload, bestLoop } from '../src/builder/loop.js';
import { reefComponents, raglanPreset, RAGLAN } from '../src/builder/blocks.js';
import point from '../src/waves/point.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const grid = buildDepth(reefComponents(raglanPreset(), true, 'sharp'), makeGrid({ ...BAY, offDepth: BAY_DEEP_OFF }), Object.assign(defaultCoast(), structuredClone(RAGLAN.coast)));
const sw = RAGLAN.swell, pe = runPE(grid, sw), A = analyse(traceRays(grid, sw, { pe }), grid, { pe });
const w = (A?.waves || []).filter((q) => q.left).sort((a, b) => b.left.ride - a.left.ride)[0], L = w?.left;
check(!!L && L.ride >= 400, `a long left on ${sw.H} m ${sw.T} s from ${sw.dir} deg: ${L?.ride.toFixed(0)} m (400+)`);
check(!!L && (!w.right || w.right.ride < 60), 'a left only: no right worth riding');
if (L) {
  const target = point.peelSpeed / point.waveSpeed; // (the game's Raglan: curl along the crest / wave speed)
  const t = takeoffStart(L), pr = wavePayload(L, 'left', 'full', t.a, t.b, sw).profile;
  // The most even stretch, 300 m or more: by how close it is to Raglan's pace and wall, how even, and no sections.
  let best = null;
  for (let i = 0; i < pr.length; i += 3) for (let j = i + 75; j < pr.length; j += 5) {
    const seg = pr.slice(i, j + 1), m = seg.length, mean = (f) => seg.reduce((a, p) => a + f(p), 0) / m;
    const r = mean((p) => p.peel / p.c), u = mean((p) => p.u), rs = Math.sqrt(mean((p) => (p.peel / p.c - r) ** 2)) / r, us = Math.sqrt(mean((p) => (p.u - u) ** 2));
    const sec = seg.filter((p) => p.k || p.e).length / m, len = seg[m - 1].s - seg[0].s;
    const sc = Math.min(len, 400) / 4 - 60 * Math.abs(Math.log(r / target)) - 150 * rs - 40 * Math.abs(u - 1) - 60 * us - 150 * sec;
    if (!best || sc > best.sc) best = { sc, a: t.a + seg[0].s, b: t.a + seg[m - 1].s, len, r, rs, u, us, sec, mph: mean((p) => p.peel) * 2.237 };
  }
  const B = best;
  console.log(`  the stretch ${B.a}-${B.b} m (${B.len} m): curl / c ${B.r.toFixed(2)} ±${(B.rs * 100).toFixed(0)}% (Raglan ${target.toFixed(2)}), ${B.mph.toFixed(1)} mph, u ${B.u.toFixed(2)} ±${B.us.toFixed(2)}, sections ${(B.sec * 100).toFixed(0)}%`);
  check(B.len >= 300, 'an even stretch 300 m or longer');
  check(Math.abs(Math.log(B.r / target)) < 0.12, `Raglan's peel: curl / c within 12% of ${target.toFixed(2)}`);
  check(B.rs < 0.12, 'even: the peel steady within 12%');
  check(B.u >= 0.8 && B.u <= 1.3 && B.us < 0.2, "Raglan's wall: u 0.8-1.3, steady");
  check(B.sec <= 0.1, 'no sections: 10% at most');
  check(B.mph >= 15 && B.mph <= 19, `a makeable 15-19 mph on the preset's swell (Raglan: 17)`);
  const bl = bestLoop(L);
  console.log(`  (the builder's default loop on it: ${bl ? `${bl.a}-${bl.b} m` : 'none'})`);
  check(!!bl && bl.b - bl.a >= 200, 'the builder finds a loop of 200 m or more on it');
}
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
