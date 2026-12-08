// Pipe's shoulder (the user, 2026-12-07: "the shoulder drops off way more on real Pipe"; their photo sequence: the wall 20-30 m ahead
// of the peak about half as tall). Along the Pipeline preset's left in the builder's model: where each spot breaks (out from the
// beach, along it), how deep the water is there, the breaker height before and after the steep-bottom factor (loop.js breakerK), how
// hard it breaks, and the wave on its way in (rays.js APPROACH, a share of the breaker). Then the game's wall ahead of the curl.
//   node test/pipe-shoulder.mjs
import { buildDepth, makeGrid, BAY, BAY_DEEP_OFF, defaultCoast } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { breakerK } from '../src/builder/loop.js';
import { reefComponents, pipelinePreset, PIPELINE } from '../src/builder/blocks.js';

const deep = !!PIPELINE.coast.deep;
const grid = buildDepth(reefComponents(pipelinePreset(), deep, 'sharp'), makeGrid({ ...BAY, ...(deep ? { offDepth: BAY_DEEP_OFF } : {}) }), Object.assign(defaultCoast(), PIPELINE.coast));
const out = (x) => 1250 - x, along = (y) => y - 520;
const depthAt = (x, y) => grid.depth[Math.floor((y - grid.y0) / grid.dx) * grid.M + Math.floor((x - grid.x0) / grid.dx)];
const sw = PIPELINE.swell, pe = runPE(grid, sw), A = analyse(traceRays(grid, sw, { pe }), grid, { pe });
const w0 = (A.waves || []).find((w) => out(w.peak.x) >= 60 && out(w.peak.x) <= 120);
const L = w0.left;
console.log(`Pipe's left: ${L.ride.toFixed(0)} m, peak ${out(w0.peak.x).toFixed(0)} m out; keys ${Object.keys(L.curl[0]).join(' ')}`);
let last = -9;
for (const p of L.curl) if ((p.s - last >= 7.9 || (process.env.END && p.s > L.ride - 16)) && p.s <= L.ride + 8) {
  last = p.s;
  const k = isFinite(p.xi) ? breakerK(p.xi, p.H, sw) : 1;
  console.log(`s ${p.s.toFixed(0).padStart(3)}: ${out(p.x).toFixed(0).padStart(3)} m out, ${along(p.y).toFixed(0).padStart(4)} along, depth ${depthAt(p.x, p.y).toFixed(1).padStart(4)} m`
    + ` | H ${p.H?.toFixed(2)} x breakerK ${k.toFixed(2)} = ${(p.H * k).toFixed(2)} | xi ${p.xi?.toFixed(2)} step ${p.step?.toFixed(2)} ${p.kind} Hray ${p.Hray?.toFixed(2)} | approach ${(p.app || []).map((v) => v.toFixed(2)).join(' ')}`);
}
