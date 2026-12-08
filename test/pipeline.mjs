// The builder's Pipeline preset (blocks.js PIPELINE; the user, 2026-11-23: the Pipe wave on Pipeline's real reef, with first,
// second and third reef; 2026-12-01: refitted, and the game's Pipe made from it). The reef against the real one (the 2013 USACE
// lidar, research/pipeline-reef: First Reef ~60-100 m out in 1-3 m, Second ~120-150 m out in 4.5-6 m, Third ~300 m out in 9-12 m,
// the shelf 2.5 / 4.7 / 8.3 / 10.5 m deep at 60 / 120 / 200 / 300 m out; Wikipedia's Pipeline ~110 m SW of the old origin), then
// how it breaks in the builder's own model (rays + pewave, sharp edges, as the builder draws it) against how Pipe breaks: a
// barrelling left (Pipe) and a right (Backdoor) off First Reef; more westerly swells Pipe alone, north an A-frame; Second and
// Third Reef as it grows. The game's Pipe (src/waves/pipe-reef.js) is the classic day's left, the whole ride, Fun.
//   node test/pipeline.mjs            (WRITE=1 to regenerate src/waves/pipe-ride.js from the preset)
import fs from 'node:fs';
import { buildDepth, makeGrid, BAY, BAY_DEEP_OFF, defaultCoast } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { takeoffStart, wavePayload } from '../src/builder/loop.js';
import { reefComponents, pipelinePreset, PIPELINE } from '../src/builder/blocks.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const deep = !!PIPELINE.coast.deep;
const grid = buildDepth(reefComponents(pipelinePreset(), deep, 'sharp'), makeGrid({ ...BAY, ...(deep ? { offDepth: BAY_DEEP_OFF } : {}) }), Object.assign(defaultCoast(), PIPELINE.coast));
const out = (x) => 1250 - x, along = (y) => y - 520; // (metres offshore of the waterline; along the beach from the old origin, + NE)
const depthAt = (n, y) => grid.depth[Math.floor((y - grid.y0) / grid.dx) * grid.M + Math.floor((1250 - n - grid.x0) / grid.dx)];

// The reef: each reef's top along its peak's line, and the floor clear of them.
const [r1, r2, r3] = PIPELINE.reefs;
const top = (r, lo, hi) => { let m = Infinity; for (let n = lo; n <= hi; n += 4) m = Math.min(m, depthAt(n, r.y)); return m; };
const t1 = top(r1, 60, 110), t2 = top(r2, 120, 180), t3 = top(r3, 250, 360);
console.log(`reef tops: First ${t1.toFixed(1)} m (${out(r1.x)} m out, ${along(r1.y)} along), Second ${t2.toFixed(1)} m (${out(r2.x)} m), Third ${t3.toFixed(1)} m (${out(r3.x)} m)`);
check(out(r1.x) >= 60 && out(r1.x) <= 100 && t1 >= 0.6 && t1 <= 3, 'First Reef: 60-100 m out, its top 0.6-3 m down (the usual "two to eight feet")');
check(along(r1.y) <= -60 && along(r1.y) >= -160, "First Reef ~100 m SW of the old origin: the lidar's spurs, Wikipedia's Pipeline");
check(out(r2.x) >= 120 && out(r2.x) <= 170 && t2 >= 4.5 && t2 <= 6, 'Second Reef: 120-170 m out, its top 4.5-6 m down');
check(out(r3.x) >= 270 && out(r3.x) <= 360 && t3 >= 8 && t3 <= 12, 'Third Reef: 270-360 m out, its top 8-12 m down (the lidar: ~9-11)');
check(t1 < t2 && t2 < t3, 'the reefs step down offshore');
const floor = [60, 120, 200, 300].map((n) => depthAt(n, 120 + 30)); // (off to the side, clear of the reefs)
console.log(`floor beside the reefs at 60/120/200/300 m out: ${floor.map((d) => d.toFixed(1)).join(' / ')} m (lidar on the peak line: 2.5 / 4.7 / 8.3 / 10.5)`);
// (deeper than the lidar's shelf by ~3-6 m: the deep water in front is what jacks First Reef into Pipe's barrel in this model; on the
// lidar's own shelf it was a long pitching wall that never quite tubed, or a 50 m tube: research/pipeline-reef README)
check(floor.every((d, k) => d >= [2.5, 4.7, 8.3, 10.5][k] && d - [2.5, 4.7, 8.3, 10.5][k] <= 6), 'the floor: the lidar shelf, up to 6 m deeper (deep water in front of the reefs)');

// How it breaks.
const run = (H, T, dir) => { const sw = { H, T, dir }, pe = runPE(grid, sw); return { sw, A: analyse(traceRays(grid, sw, { pe }), grid, { pe }) }; };
const first = (A) => (A?.waves || []).find((w) => out(w.peak.x) >= 60 && out(w.peak.x) <= 120 && Math.abs(along(w.peak.y) - along(r1.y)) < 80);
const desc = (w) => `${w.name} ${out(w.peak.x).toFixed(0)} m out, ${along(w.peak.y).toFixed(0)} along: left ${w.left.ride.toFixed(0)} m @ ${w.left.peel?.toFixed(0)} deg ${w.left.how} (xi ${w.left.xi?.toFixed(2)}, H ${w.left.H?.toFixed(1)} m) | right ${w.right.ride.toFixed(0)} m @ ${w.right.peel?.toFixed(0)} deg ${w.right.how}`;
const left = (s, ride, xi = 0) => s && s.ride >= ride && s.peel >= 24 && s.peel <= 40 && s.xi >= xi;

const sw0 = PIPELINE.swell, { A: A0 } = run(sw0.H, sw0.T, sw0.dir), w0 = first(A0);
console.log(`classic day ${sw0.H} m ${sw0.T} s dir ${sw0.dir}: ${w0 ? desc(w0) : 'nothing on First Reef'}`);
check(!!w0 && A0.waves[0] === w0, 'the main wave peaks on First Reef');
// (80 m, was 95: 2026-12-07, the user, First Reef reworked into a ledge (its peak 1:5, was 1:10) so the peak stands up out of
// the middle and the shoulders fall away; the swell jumps up on the ledge, the peak breaks over a wider front and the left
// starts further in)
check(w0 && left(w0.left, 80, 1.9), 'Pipe: a barrelling left of 80 m or more peeling 24-40 deg (its breaking steepness, xi, 1.9+: the tube)');
// (2026-12-02, the user: the end section an epic barrel, not a closeout, then the wave fading to a shoulder off the beach. The channel
// inside (blocks.js PIPELINE extra) makes it back off ~42 m out; it shortens every ride ~20%, so the lengths below are the old x0.8)
{ const L = w0?.left, end = L && L.curl.filter((p) => p.s <= L.ride).pop();
  check(!!L && L.end === 'backs off' && out(end.x) >= 30, `Pipe ends backing off, 30 m+ off the beach (${L?.end}, ${end ? out(end.x).toFixed(0) : '-'} m), not in the shorebreak`); }
check(w0 && w0.right.ride >= 60 && w0.right.ride <= w0.left.ride, 'Backdoor: a right off the same peak, no longer than Pipe');
for (const [H, T, dir, len] of [[2.2, 17, 0, 80], [1.8, 17, -10, 80], [1.8, 17, 10, 80], [1.4, 16, 0, 40], [1.8, 15, 0, 48]]) {
  // (a smaller or shorter-period day: a shorter barrel)
  const w = first(run(H, T, dir).A);
  const ok = w && w.left.ride >= len && w.left.peel >= 22 && w.left.peel <= 40 && w.left.xi >= 1.5; // (22: a small day's barrel runs a touch faster)
  check(ok, `${H} m ${T} s dir ${dir}: First Reef's left barrels for ${len} m+ (${w ? `${w.left.ride.toFixed(0)} m @ ${w.left.peel?.toFixed(0)} deg ${w.left.how}` : 'none'})`);
}
{ const w = first(run(1.8, 17, -20).A); check(w && w.left.ride >= 80 && w.right.ride <= 0.45 * w.left.ride, `a more westerly swell (dir -20): Pipe, little Backdoor (left ${w?.left.ride.toFixed(0)} m, right ${w?.right.ride.toFixed(0)} m)`); }
{ const w = first(run(1.8, 17, 15).A); check(w && w.right.ride >= 0.8 * w.left.ride, `a more northerly swell (dir +15): an A-frame, Backdoor as long as Pipe (left ${w?.left.ride.toFixed(0)} m, right ${w?.right.ride.toFixed(0)} m)`); }
{ const { A } = run(3, 17, 0); console.log(`3 m 17 s: ${A.waves.slice(0, 2).map(desc).join(' || ')}`); // (open, 2026-12-07: with First Reef a ledge (peak 1:5) a 3 m swell still breaks on First Reef. It moved out before only onto
// First Reef's own long gentle front (125 m out, short of Second Reef at 140 m), the ramp that also held Pipe's shoulders too
// tall; Second Reef itself doesn't break it in this model (a shallower top made a 15 m bump out there). Reported, not checked,
// until Second Reef is reworked)
const further = out(A.waves[0].peak.x) > out(w0.peak.x) + 10 && A.waves[0].left.ride >= 60;
console.log(`${further ? 'ok  ' : 'open'} 10 ft: it breaks further out, toward Second Reef`); }

// The game's Pipe: the classic day's left, its whole ride.
if (w0) {
  const t = takeoffStart(w0.left), pr = wavePayload(w0.left, 'left', 'full', t.a, t.b, sw0).profile;
  const mph = pr.map((p) => p.peel * 2.237), barrelled = pr.filter((p) => p.u >= 2.5).length / pr.length;
  console.log(`  the ride: ${pr[pr.length - 1].s} m, breaker ${pr[0].H.toFixed(1)} m, ${Math.min(...mph).toFixed(0)}-${Math.max(...mph).toFixed(0)} mph, u ${pr.filter((_, i) => i % 5 === 0).map((p) => p.u.toFixed(1)).join(' ')}`);
  check(barrelled >= 0.8, `in the barrel shapes most of the way (${(barrelled * 100).toFixed(0)}%)`);
  check(Math.max(...mph) <= 26, 'makeable: the curl 26 mph at most');
  check(pr.every((p) => !(p.e > 0.05)), 'no closing section: nothing breaks ahead of the curl along the ride');
  const ride = { ...wavePayload(w0.left, 'left', 'full', t.a, t.b, sw0), water: 78, fun: true, scale: 1 };
  const file = new URL('../src/waves/pipe-ride.js', import.meta.url);
  const src = `// Pipe's ride: the builder's DROP IN payload for the Pipeline preset's left (blocks.js PIPELINE, First Reef) on its swell, the whole\n// ride, Fun, 78 °F. Generated by \`WRITE=1 node test/pipeline.mjs\` (don't edit by hand: change the reef and regenerate).\nexport const RIDE = ${JSON.stringify(ride)};\n`;
  if (process.env.WRITE) { fs.writeFileSync(file, src); console.log('wrote src/waves/pipe-ride.js'); }
  else check(fs.existsSync(file) && fs.readFileSync(file, 'utf8') === src, "the game's Pipe (pipe-ride.js) is this reef's ride (WRITE=1 to regenerate)");
}
console.log(fails ? 'SOME FAILED' : 'all ok');
process.exitCode = fails ? 1 : 0;
