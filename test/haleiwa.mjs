// Haleiwa (blocks.js HALEIWA; the user, 2026-11-29): the reef against the real one (the 2013 USACE lidar, research/haleiwa,
// and the usual figures: the peak ~300 yards out on a V-shaped reef, a right racing down it to a shallow inside closeout, the
// Toilet Bowl, between the harbor channel and a channel to the west), how it breaks in the builder's own model (rays + pewave,
// as after a drag, sharp edges as the builder draws it), and the game's Haleiwa wave (src/waves/haleiwa-ride.js) being exactly
// that reef's ride: DROP IN's payload for the preset's right (Fun, 78 °F water).
//   node test/haleiwa.mjs            (WRITE=1 to regenerate haleiwa-ride.js from the reef)
import fs from 'node:fs';
import { buildDepth, makeGrid, BAY, BAY_DEEP_OFF, defaultCoast } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { takeoffStart, wavePayload } from '../src/builder/loop.js';
import { funPayload } from '../src/builder/fun.js';
import { reefComponents, haleiwaPreset, HALEIWA } from '../src/builder/blocks.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const grid = buildDepth(reefComponents(haleiwaPreset(), true, 'sharp'), makeGrid({ ...BAY, offDepth: BAY_DEEP_OFF }), Object.assign(defaultCoast(), HALEIWA.coast));
const out = (x) => 1250 - x; // (metres offshore of the waterline)
const depthAt = (x, y) => grid.depth[Math.floor((y - grid.y0) / grid.dx) * grid.M + Math.floor((x - grid.x0) / grid.dx)];

// The reef. The lidar: the tongue 2-5 m deep, ~3-4 m around the peak; the channels either side 8-16 m.
const P = HALEIWA.peak, [bowl, west, harbor] = HALEIWA.extra;
const dPeak = depthAt(P.x, P.y), dBowl = depthAt(bowl.x, bowl.y), dWest = depthAt(west.x, west.y), dHarbor = depthAt(harbor.x, harbor.y);
console.log(`depths: peak ${dPeak.toFixed(1)} m (${out(P.x)} m out), Toilet Bowl ${dBowl.toFixed(1)} m (${out(bowl.x)} m out), west channel ${dWest.toFixed(1)} m, harbor channel ${dHarbor.toFixed(1)} m`);
check(out(P.x) >= 250 && out(P.x) <= 450 && dPeak >= 1.5 && dPeak <= 5, 'the peak: 250-450 m out ("300 yards"), on reef 1.5-5 m deep (the lidar tongue: 2-5 m)');
check(out(bowl.x) < out(P.x) && dBowl < dPeak, 'the Toilet Bowl: inside the peak and shallower');
check(dWest >= 8 && dWest <= 13 && dHarbor >= 11 && dHarbor <= 17, 'the channels either side at the lidar\'s depths: west 8-13 m, harbor 11-17 m');

// How it breaks on the preset's swell, and the ride the game uses.
const sw = HALEIWA.swell, A = analyse(traceRays(grid, sw), grid, { pe: runPE(grid, sw) });
const w = (A?.waves || []).find((q) => Math.abs(q.peak.x - P.x) < 120 && Math.abs(q.peak.y - P.y) < 150);
check(!!w, `a wave off the peak on ${sw.H} m ${sw.T} s`);
if (w) {
  const R = w.right, L = w.left;
  console.log(`  right ${R.ride.toFixed(0)} m @ ${R.peel?.toFixed(0)} deg ${R.how} (xi ${R.xi?.toFixed(2)}, H ${R.H?.toFixed(1)} m) ${R.end} | left ${L.ride.toFixed(0)} m`);
  check(R.ride >= 150, 'a long right: 150 m or more');
  check(L.ride < R.ride, 'mainly a right: the left shorter');
  // (the ride from its takeoff to INTO_BOWL m past where the model's makeable ride ends: the softer stretch, then the inside
  // breaking at once over the Toilet Bowl, ahead of you. Not Fun's `whole`, which rides on through ~130 m of closeout.)
  const INTO_BOWL = 60, t = takeoffStart(R), tw = takeoffStart(R, { whole: true });
  const ride = { ...wavePayload(R, 'right', 'full', t.a, Math.min(tw.b, t.b + INTO_BOWL), sw), water: 78, fun: true, scale: 1 };
  const us = ride.profile.map((p) => p.u), kinds = new Set(us.map((u) => (u < 0.5 ? 'crumbly' : u < 1.5 ? 'wall' : u < 2.5 ? 'steep' : 'barrel')));
  console.log(`  ride ${ride.length} m, base ${(ride.base * 2.237).toFixed(0)} mph, H ${ride.H} m; shape along it (u): ${us.map((u) => u.toFixed(1)).join(' ')}`);
  console.log(`  sections (k): ${ride.profile.map((p) => p.k).join('')}  early (e): ${ride.profile.map((p) => (p.e ? 'e' : '.')).join('')}`);
  check(kinds.size >= 3, `variety along the ride: ${[...kinds].join(', ')}`);
  // (the wall is makeable: its plain pace (the payload's base, the median of the stretches that aren't sections) 15-25 mph;
  // and it ends as Haleiwa does: the inside breaking at once over the Toilet Bowl, a section breaking ahead of the curl)
  // (as the game rides it: Fun, built.js applyBuilt; the raw curl races through a stretch near the end at ~55 mph unflagged)
  const fun = funPayload(ride), mph = fun.profile.map((p) => p.peel * 2.237);
  console.log(`  as ridden (Fun): base ${(fun.base * 2.237).toFixed(0)} mph, ${Math.min(...mph).toFixed(0)}-${Math.max(...mph).toFixed(0)} mph along it`);
  check(fun.base * 2.237 >= 15 && fun.base * 2.237 <= 25 && Math.max(...mph) <= 30, `a makeable wall: ${(fun.base * 2.237).toFixed(0)} mph (15-25), nowhere over 30`);
  const end = ride.profile.slice(-5);
  check(end.some((p) => p.e > 0) && /closes/.test(R.end), 'the inside closes out over the Toilet Bowl, breaking ahead of the curl');
  const file = new URL('../src/waves/haleiwa-ride.js', import.meta.url);
  const src = `// Haleiwa's ride: the builder's DROP IN payload for the Haleiwa preset's right (blocks.js HALEIWA) on its swell, Fun, 78 °F.\n// Generated by \`WRITE=1 node test/haleiwa.mjs\` (don't edit by hand: change the reef and regenerate).\nexport const RIDE = ${JSON.stringify(ride)};\n`;
  if (process.env.WRITE) { fs.writeFileSync(file, src); console.log('wrote src/waves/haleiwa-ride.js'); }
  else check(fs.existsSync(file) && fs.readFileSync(file, 'utf8') === src, 'the game\'s Haleiwa (haleiwa-ride.js) is this reef\'s ride (WRITE=1 to regenerate)');
}
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
