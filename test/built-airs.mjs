// Airs on built waves (the user, 2026-11-30: "getting launched early and more out to flats occasionally", at breaking sections).
// A rider heading straight up the face from mid-face, at spots ahead of the curl along Haleiwa's ride, no input: where on the face
// the air leaves from (real height, trough 0 to crest 1) and where it lands (the place along the cross-section: the foot ~13,
// the flats past ~13.6). Against Raglan's (unchanged, the tuned reference): built waves leave about as high and land on the face;
// under a barrel section's throwing lip there's no air from mid-face.
//   node test/built-airs.mjs
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;
const realH = (xs, y) => { const tr = W.surface(xs, W.I.TROUGH)[1]; let cr = -9; for (let t = 3; t < 9; t += 0.05) cr = Math.max(cr, W.surface(xs, t)[1]); return (y - tr) / Math.max(0.3, cr - tr); };
function survey(wave) {
  const out = { from: [], land: [], flats: 0, underLip: 0 };
  // (at places along the reef, not times into the ride: by time, a change in the curl's pace moved every sample to another stretch of
  // the reef (2026-12-09: Haleiwa's start no longer slowed, its airs measured 1-3% lower, Raglan's 1% higher))
  for (const X0 of [20, 60, 100, 140, 180, 220, 260, 300]) for (const xs0 of [0.5, 1.5, 3, 5, 8]) {
    R.useWave(wave); S.seedSea(1); S.nextWave();
    for (let t = 0; t < 60 && W.RIDGE.c < X0 && !W.RIDE.done; t += 1 / 60) S.stepSea(1 / 60);
    if (W.RIDE.done || W.RIDGE.c < X0) continue;
    const r = R.createRider(); Object.assign(r, { xs: xs0, t: 11.5, phi: 1.2, speed: 11.5 }); r.events = []; R.stepRider(r, {}, 0);
    let launched = false;
    for (let i = 0; i < 4 / dt; i++) {
      const b = { t: r.t, xs: r.xs, y: r.pos[1] };
      S.stepSea(dt); R.stepRider(r, {}, dt);
      for (const e of r.events.splice(0)) {
        if (e.type === 'launch') {
          launched = true; out.from.push(realH(b.xs, b.y));
          // (under a barrel section's throwing lip: its top line come down the face (well below the open face's), and the air
          // leaving from that line (an early air, the nose over the open face's lip from below it, is fine))
          if (W.WAVE.tubeScale) { const top = R.topOfFace(b.xs), open = W.WAVE.faceTop(W.phaseAt(b.xs)); if (top > open + 0.5 && b.t >= top - 0.1) out.underLip++; }
        }
        if (e.type === 'land') { out.land.push(r.t); if (r.t > 13.6) out.flats++; }
      }
      if (r.mode === 'wipe' || (out.land.length && launched && i * dt > 0.3 && r.mode === 'surf')) break;
      if (!launched && r.mode === 'surf' && i * dt > 2) break;
    }
  }
  return out;
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const rag = survey('point'), hw = survey('haleiwa');
for (const [name, q] of [['Raglan', rag], ['Haleiwa', hw]]) console.log(`${name}: ${q.from.length} airs, leaving ${(avg(q.from) * 100).toFixed(0)}% up the face on average (lowest ${(Math.min(...q.from) * 100).toFixed(0)}%), landing at ${avg(q.land).toFixed(1)} along the cross-section, ${q.flats} out on the flats; ${q.underLip} from under a barrel lip`);
check(Math.abs(avg(hw.from) - avg(rag.from)) < 0.06, 'Haleiwa\'s airs leave about as high up the face as Raglan\'s (within 6%: they left from ~75%, Raglan\'s ~86%)');
check(avg(hw.land) < 13.2 && hw.flats <= 1, 'and land on the face, not out on the flats');
check(hw.underLip === 0, 'no air from mid-face under a barrel section\'s throwing lip');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
