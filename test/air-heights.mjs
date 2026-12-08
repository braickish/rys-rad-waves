// Air heights: launch up the face at many speeds, headings and spots and report the highest the rider gets above the lip it
// left from (both kinds of air: a pop off the lip, and the water letting go of a steep face, a 'drop').
//   node test/air-heights.mjs   (W=haleiwa etc.)
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
const dt = 1 / 120;
const waves = process.env.W ? [process.env.W] : ['point', 'haleiwa'];
let worst = 0;
for (const wave of waves) {
  R.useWave(wave);
  const rows = [];
  for (const speed of [9, 10, 11, 12, 13, 14, 15, 16, 18]) for (const phiDeg of [45, 60, 75, 88]) for (const xs of [-0.6, 0, 1, 2.5, 4, 6]) for (const t0 of [7.5, 9.5]) {
    const r = R.createRider(); Object.assign(r, { xs, t: t0, phi: phiDeg / 57.3, speed }); r.events = []; R.stepRider(r, {}, 0);
    let kind = null, y0 = 0, peak = -1e9, crest = 0;
    for (let i = 0; i < 5 / dt; i++) {
      const before = r.mode, yb = r.pos[1];
      R.stepRider(r, {}, dt);
      for (const e of r.events.splice(0)) if ((e.type === 'launch' || e.type === 'drop') && !kind) { kind = e.type; y0 = yb; let c = -9; for (let t = 3; t < 9; t += 0.05) c = Math.max(c, W.surface(r.xs, t)[1]); crest = c; }
      if (r.mode === 'air' && kind) peak = Math.max(peak, r.pos[1]);
      if (kind && before === 'air' && r.mode !== 'air') break;
      if (r.mode === 'wipe') break;
    }
    if (kind) rows.push({ kind, speed, phiDeg, xs, up: peak - y0, overCrest: peak - crest });
  }
  rows.sort((a, b) => b.up - a.up);
  const top = rows[0];
  console.log(`${wave}: ${rows.length} airs; highest ${top ? top.up.toFixed(2) : '-'} m above where it left (${top?.kind}, ${(top?.speed * 2.237).toFixed(0)} mph, ${top?.phiDeg} deg), ${top ? Math.max(...rows.map((r) => r.overCrest)).toFixed(2) : '-'} m over the crest`);
  for (const k of ['launch', 'drop']) { const ks = rows.filter((r) => r.kind === k); if (ks.length) console.log(`  ${k}: ${ks.length}, max ${Math.max(...ks.map((r) => r.up)).toFixed(2)} m up, max over crest ${Math.max(...ks.map((r) => r.overCrest)).toFixed(2)} m`); }
  worst = Math.max(worst, ...rows.map((r) => r.up));
}
console.log(`highest air: ${worst.toFixed(2)} m`);
