// Speed-ups that must not change a thing (2026-11-30, the user: JS up to 30 ms a frame with ?perf): wave.js lowIn (the floor
// rule's search for the lowest water, ~60% of a built wave's frame) works each knot span out once per segment instead of per
// sample; footBend reads its points a segment at a time. They must give exactly crPoint's numbers (bit for bit), on every
// wave's shapes, so recorded rides replay unchanged.
//   node test/perf-exact.mjs
import * as W from '../src/wave.js';
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
const S_ = S;
import { WAVES, HIDDEN } from '../src/waves/index.js';

let fails = 0, n = 0, diff = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const { lowIn, lowInRef } = W._lowInCheck;
const cp = new Float64Array(W.NP * 2), I = W.I;
for (const wave of [...WAVES, ...HIDDEN]) {
  R.useWave(wave.id); S.seedSea(1); S.nextWave();
  for (let f = 0; f < 600; f++) {
    S.stepSea(1 / 60);
    if (f % 20) continue;
    for (let xs = -40; xs <= 80; xs += 2.5) {
      W.controlPoints(W.phaseAt(xs), cp, undefined, xs);
      // (as onFloor calls it, and with the points moved as its passes move them)
      for (const shift of [0, 0.37, -0.21]) {
        const p = Float64Array.from(cp); for (let i = 2; i <= I.TROUGH; i++) p[i * 2 + 1] += shift;
        for (const [a, b] of [[I.FACE_LOW, I.TROUGH], [1, I.CREST_BACK], [0, 15], [3.3, 12.7]]) {
          n++; if (!Object.is(lowIn(p, a, b), lowInRef(p, a, b))) diff++;
        }
      }
    }
  }
}
console.log(`${n} searches on every wave's cross-sections: ${diff} differ`);
check(diff === 0, 'the fast lowest-water search gives exactly the old one\'s numbers');

// footBend (the bend at the foot of the face, every cross-section): its points read per segment (crSeg / crSegPoint) against
// crPoint itself, as it was
{
  const { crSeg, crSegPoint, footBend } = W._crSegCheck, a = [0, 0], b = [0, 0], c = [0, 0], Sg = new Float64Array(16);
  const refBend = (p) => {
    let sum = 0;
    for (const t of [12.8, 13.0, 13.2, 13.4]) {
      W.crPoint(p, t - 0.04, a); W.crPoint(p, t, b); W.crPoint(p, t + 0.04, c);
      const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
      const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      const k = ab * bc * ca > 1e-12 ? (2 * cross) / (ab * bc * ca) : 0;
      sum += k ** 4;
    }
    const k = sum ** 0.25;
    return k > 1e-6 ? 1 / k : Infinity;
  };
  let m = 0, bad = 0, pts = 0, badPts = 0; const o1 = [0, 0], o2 = [0, 0];
  for (const wave of [...WAVES, ...HIDDEN]) {
    R.useWave(wave.id); S_.seedSea(1); S_.nextWave();
    for (let f = 0; f < 300; f++) {
      S_.stepSea(1 / 60); if (f % 25) continue;
      for (let xs = -40; xs <= 80; xs += 5) {
        W.controlPoints(W.phaseAt(xs), cp, undefined, xs);
        m++; if (!Object.is(footBend(cp), refBend(cp))) bad++;
        for (let t = 0; t <= 15; t += 0.37) { let i = Math.floor(t); if (i > W.NP - 2) i = W.NP - 2; crSeg(cp, i, Sg); crSegPoint(Sg, i, t, o1); W.crPoint(cp, t, o2); pts++; if (!Object.is(o1[0], o2[0]) || !Object.is(o1[1], o2[1])) badPts++; }
      }
    }
  }
  console.log(`footBend on ${m} cross-sections: ${bad} differ; ${pts} points read per segment: ${badPts} differ`);
  check(bad === 0 && badPts === 0, 'the foot\'s bend and the per-segment points give exactly crPoint\'s numbers');
}
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
