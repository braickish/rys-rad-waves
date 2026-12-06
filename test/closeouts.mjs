// Closing sections (the user, 2026-11-28: barrel through the closeout, or ride up and over the whitewater; "skill, but
// forgiving"; rider.js stepCloseout). While the curl runs across a section that broke at once, how you are as its lip throws
// over you decides it: on the face under it, where there's a tube to fit in, you're in its barrel; high, you float over it.
// Either way it carries you through, back to the curl on the far side. Low and flat in front of it, it doesn't.
//   node test/closeouts.mjs
import { applyBuilt } from '../src/waves/built.js';
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120, mph = (v) => (v * 2.237).toFixed(0);
const line = (h) => (r) => ({ aim: [1, Math.max(-0.6, Math.min(0.6, 3 * (h - r.height)))] });
// A racer (as test/trestles.mjs): trims high and fast along the line, gentle S-turns between 55% and 80% up.
const racer = () => { let up = true; return (r) => { if (up && r.height > (r.tube ? 0.66 : 0.8)) up = false; if (!up && r.height < (r.tube ? 0.5 : 0.55)) up = true; const a = up ? 0.25 : -0.2; return { aim: [Math.cos(a), Math.sin(a)] }; }; };
function ride(pol, secs, start) {
  const r = R.createRider(); R.resetRider(r); if (start != null) r.xs = start; r.events = []; R.stepRider(r, {}, 0);
  const ev = []; let i = 0, vmax = 0;
  for (; i < secs / dt; i++) {
    S.stepSea(dt); R.stepRider(r, pol(r), dt);
    for (const e of r.events) if (e.type === 'closeout' || e.type === 'closeoutMade' || (e.type === 'barrelExit' && e.closeout)) ev.push(e.type === 'barrelExit' ? 'barrelOut' : `${e.type}:${e.how}`);
    r.events.length = 0;
    if (r.closeout) vmax = Math.max(vmax, r.speed);
    if (r.mode === 'wipe' || r.stepOff) break;
  }
  return { r, t: i * dt, ev, vmax, how: r.stepOff ? `stepped off (${r.stepOff.kind})` : r.mode === 'wipe' ? r.wipeReason : 'riding' };
}

// --- Trestles: its sections race through at up to 25 m/s, and its tube there is too small to fit in: you float over ---
R.useWave('trestles'); S.seedSea(1);
const tr = [];
for (let w = 0; w < 3; w++) { S.nextWave(); tr.push(ride(racer(), 50, W.WAVE.tune.startXs)); }
tr.forEach((o, k) => console.log(`trestles racer, wave ${k + 1}: ${o.how} at ${o.t.toFixed(1)} s | ${o.ev.join(' ') || '-'} | top ${mph(o.vmax)} mph getting through`));
// (the end itself: high on the face heading down the inside takes you, rider.js checkHazards; the racer weaving 55-80% up meets
// it either way round by chance, so its end counts as reaching the end, 2026-12-05)
check(tr.every((o) => !!o.r.stepOff || /\(end of the wave\)/.test(o.how)), 'Trestles, the racer: every wave ridden to its end (no section takes it: the lip, its curtain or its whitewater)');
check(tr.some((o) => o.ev.includes('closeout:float') && o.ev.includes('closeoutMade:float')), 'Trestles: up over a closing section and back out on the open face');
check(tr.every((o) => o.vmax <= R.TUNE.maxSpeed + 0.1), 'Trestles: carried no faster than the wave\'s top speed');
R.useWave('trestles'); S.seedSea(1); S.nextWave();
const low = ride(line(0.1), 50, W.WAVE.tune.startXs);
console.log(`trestles, low and flat: ${low.how} at ${low.t.toFixed(1)} s | ${low.ev.join(' ') || '-'}`);
check(!low.ev.includes('closeoutMade:float') && !low.ev.includes('barrelOut'), 'Trestles: low and flat in front of it, nothing carries you through');

// --- a built wave with a barrel from 50 to 160 m and a section at 100 m breaking 3 s early (test/sectionride.mjs' wave) ---
function wave(lead) {
  const c = 5.5, raw = (x) => x / 8 - lead * Math.max(0, 1 - ((x - 100) / 20) ** 2) ** 2, step = 2, tc = [];
  let run = -Infinity; for (let x = 0; x <= 340; x += step) { run = Math.max(run, raw(x)); tc.push(run); }
  const at = (x) => tc[Math.max(0, Math.min(tc.length - 1, Math.round(x / step)))];
  const prof = [];
  for (let x = 0; x <= 300; x += 10) {
    const w0 = Math.max(0, Math.min(x - 20, 260)), v = Math.min(25, 40 / Math.max(0.05, at(w0 + 40) - at(w0)));
    const e = at(x) - raw(x);
    prof.push({ s: x, peel: +Math.sqrt(Math.max(0, v * v - c * c)).toFixed(2), k: 0, H: 3, c, u: x >= 50 && x <= 160 ? 3 : 1.5, ...(e > 0.05 ? { e: +e.toFixed(2) } : {}) });
  }
  return { v: 1, mode: 'full', side: 'left', length: 300, base: 8, H: 3, c, profile: prof };
}
const built = (pol) => { applyBuilt(wave(3)); R.useWave('built'); S.seedSea(1); S.nextWave(); return ride(pol, 30); };
// (waiting for the section in the pocket, as you would: along the line at height h, cutting back once 6 m ahead of the curl
// until 3 m ahead. Since the shoulder ahead of a barrel stands tall (wave.js wallAheadPhase, 2026-11-29) a plain line races
// on ahead of the section, past it before it goes)
// (2026-12-01, rail drive: holding a height against the water's uprush as a surfer does, pointing down by the angle that cancels
// it, -r.lift / speed, and the height correction on top; along the line only: in the cutback it sent the turn diving)
const hold = (r) => -(r.lift || 0) / Math.max(r.speed, 1);
const pocket = (h) => { let back = false; return (r) => { if (r.xs > 6) back = true; if (r.xs < 3) back = false; return { aim: [back ? -0.6 : 1, Math.max(-0.8, Math.min(back && h < 0.6 ? 0 : 0.6, (back ? 0 : hold(r)) + 3 * (h - r.height)))] }; }; }; // (the cutback turns back through the bottom, never up the face: with the uprush helping, through the top it climbed to the lip just as the section broke)
const mid = built(pocket(0.45)), high = built(pocket(0.75));
console.log(`built barrel section, mid-face: ${mid.how} at ${mid.t.toFixed(1)} s | ${mid.ev.join(' ') || '-'} | top ${mph(mid.vmax)} mph`);
console.log(`built barrel section, high: ${high.how} at ${high.t.toFixed(1)} s | ${high.ev.join(' ') || '-'} | top ${mph(high.vmax)} mph`);
check(mid.ev.includes('closeout:barrel') && mid.ev.includes('barrelOut') && mid.how === 'riding', 'built: mid-face under the section, into its barrel and spat out the far end, riding on');
check(high.ev.includes('closeout:float') && high.ev.includes('closeoutMade:float') && high.how === 'riding', 'built: high on the face, up over the section and back out on the open face, riding on');
// ... in its barrel and stalling (heading up toward the roof and back off the line) it takes you
// (timing-sensitive: which of its cutbacks brings it to the section decides whether it gets into the barrel; 0.5 since the face's
// slope is taken across the board's footing, 2026-12-05)
// (waiting at 0.55 of the face, was 0.45 as the mid-face rider: since the flats cost drive and draw you back (2026-12-05), its cutbacks
// back through the bottom bring it to the section a moment later, into the open barrel's end where the lip was already landing)
const stall = built(((p) => (r) => (r.tube ? { aim: [0.2, 0.98] } : p(r)))(pocket(0.5)));
console.log(`built barrel section, stalling in it: ${stall.how} at ${stall.t.toFixed(1)} s | ${stall.ev.join(' ') || '-'}`);
check(stall.ev.includes('closeout:barrel') && !stall.ev.includes('barrelOut') && stall.r.mode === 'wipe', 'built: stalling up in the closeout barrel, it takes you');

// --- the builder: a right that closes out only by peeling too fast (the user's reef, 2026-11-29: an arm lined up with the swell,
// 17-23 deg from ~80 m on, so the Real ride is 80 m of a ~700 m line). Fun rides the whole line (loop.js takeoffStart `whole`).
{
  const { buildDepth, makeGrid, extendCoast, BAY, BAY_DEEP_OFF } = await import('../src/builder/reef.js');
  const { traceRays, analyse } = await import('../src/builder/rays.js');
  const { runPE } = await import('../src/builder/pewave.js');
  const { reefComponents } = await import('../src/builder/blocks.js');
  const { takeoffStart, wavePayload } = await import('../src/builder/loop.js');
  const { funPayload } = await import('../src/builder/fun.js');
  const blocks = [
    { angle: 60, depth: 0.684, id: 4, length: 280, side: -1, size: 2.5, slope: '1:1', type: 'arm', x: 700, y: 490 },
    { angleR: 60, depth: 0.4156, id: 5, size: 1.5, slope: '1:18', type: 'peak', x: 700, y: 490 },
    { angle: 45, depth: 0.884, id: 6, length: 280, side: 1, size: 2.5, slope: '1:10', type: 'arm', x: 700, y: 490 }];
  const coast = extendCoast({ deep: true, face: 6, pts: [[1250, -90], [1250, 40], [1210, 184], [1240, 368], [1230, 552], [1160, 736], [1250, 856], [1250, 1000], [1250, 1130]] });
  const swell = { H: 2.9, T: 16, dir: -15 };
  const grid = buildDepth(reefComponents(blocks, true, 'sharp'), makeGrid({ ...BAY, offDepth: BAY_DEEP_OFF, blend: 0 }), coast);
  const pe = runPE(grid, swell), S = analyse(traceRays(grid, swell, { pe }), grid, { pe, sharp: true }).waves[0].right;
  const real = takeoffStart(S), whole = takeoffStart(S, { whole: true });
  const f = funPayload({ ...wavePayload(S, 'right', 'full', whole.a, whole.b, swell), fun: true });
  const top = Math.max(...f.profile.map((p) => p.peel)) * 2.237;
  console.log(`builder, a right that peels too fast: ${S.end} at ${S.ride} m (Real ${real.b - real.a} m); Fun ${f.length} m of a ${S.curl[S.curl.length - 1].s.toFixed(0)} m line, curl up to ${top.toFixed(0)} mph`);
  check(S.end === 'closes out' && real.b <= S.ride, 'builder: Real stops where it closes out');
  check(f.length > 4 * (real.b - real.a) && top < 40, 'builder: Fun rides the whole line, its curl makeable');
}
process.exit(fails ? 1 : 0);
