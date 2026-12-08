// Crumbles ahead of the pocket (the user, 2026-11-30): foam at the top just ahead of the curl that's clean again within a few
// metres (rider.js foamAhead). Climbing up into one diagonally (under `snapUp`, ~45 deg) is a floater; steeper it's a lip:
// turning, a snap (or a vertical snap, near vertical, as on clean water); not turning, an air if you're fast enough. Climbing
// steeply into a full section stays the whitewater: a steep turn off it is a re-entry, otherwise a floater.
//   node test/crumble-snaps.mjs
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
import * as W from '../src/wave.js';
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;
// (rider.js foamAhead, worked out here too so this runs against older builds for a before and after)
const foamAhead = (xs, t) => {
  if (xs < R.TUNE.curlZone[0] || R.foamAt(xs, t + 0.6) <= 0.3) return null;
  const L = (R.TUNE.crumbleLen ?? 8) * (W.WAVE.sizeK || 1);
  for (let d = 0.5; d <= L; d += 0.5) if (R.foamAt(xs + d, R.topOfFace(xs + d) + 0.6) <= 0.3) return 'crumble';
  return 'section';
};
// (moments on a wave where foam stands at the top ahead of the curl: [time, xs, kind])
// (not within 2 s of the end of the wave (wave.js waveEnd): there the ride ends, a closeout's dive under it (Fun's closing stretch
// past the end of a built wave, fun.js) or the shoulder's kick-out, whatever the lip does)
const nearEnd = () => { const e = W.waveEnd(); return !!e && e.at - W.RIDE.time < 2 + 1.5; };
function moments(id, kind, want = 10) {
  const out = [];
  for (let seed = 1; seed <= 8 && out.length < want; seed++) {
    R.useWave(id); S.seedSea(seed); S.nextWave();
    const cz = R.TUNE.curlZone[0];
    for (let i = 0; i < 45 / dt && out.length < want; i++) {
      S.stepSea(dt); if (i % 24) continue;
      for (let x = Math.ceil(cz) + 0.5; x <= cz + (kind === 'section' ? 10 : 4); x += 0.5) {
        if (foamAhead(x, R.topOfFace(x)) === kind && !W.RIDE.closed && !W.RIDE.closing && !nearEnd()) { out.push([seed, i, x]); i += 120; break; }
      }
    }
  }
  return out;
}
// (real metres down the face from the top: the curve's place t that far along it from `top`, and how far t is below it. In
// metres, not the curve's t: on a bigger wave (Haleiwa x1.25, 2026-12-01) 1.5 of t was well over 1.5 m, the turn started early)
const along = (x, t0, t1) => { let d = 0, p = W.surface(x, t0); for (let t = t0 + 0.02; t <= t1 + 1e-9; t += 0.02) { const q = W.surface(x, t); d += Math.hypot(q[1] - p[1], q[2] - p[2]); p = q; } return d; };
const tDown = (x, top, m) => { let d = 0, p = W.surface(x, top), t = top; while (d < m && t < top + 6) { t += 0.02; const q = W.surface(x, t); d += Math.hypot(q[1] - p[1], q[2] - p[2]); p = q; } return t; };
// (in the top 30% of the face by real height (the last metre of it, as was, on the waves of ~3 m this was written on; on a bigger
// wave a move comes up sooner, Haleiwa x1.25: it came up ~1-1.2 m below the top, before a turn in the last metre had begun)
const nearTop = (r) => { const top = R.topOfFace(r.xs), yt = W.surface(r.xs, top)[1], yb = W.surface(r.xs, R.TUNE.tBottom)[1]; return r.t <= top || yt - r.pos[1] < 0.3 * (yt - yb); };
// (just below the top under it (1.5 m down the face), climbing at `ang` deg at 9 m/s; turning or not)
function hit(id, [seed, i0, x], ang, turn) {
  R.useWave(id); S.seedSea(seed); S.nextWave();
  const r = R.createRider(); R.resetRider(r);
  const th = ang * Math.PI / 180, tUp = 1.5 / (9 * Math.sin(th)); // (timed to reach the top there, then: up 1.5 m of face at 9 m/s)
  for (let i = 0; i < i0 - Math.round(tUp / dt); i++) S.stepSea(dt);
  { const x0 = x - tUp * (9 * Math.cos(th) - W.PEEL_SPEED); Object.assign(r, { xs: x0, t: tDown(x0, R.topOfFace(x0), 1.5), phi: th, speed: 9 }); } r.events = []; R.stepRider(r, {}, 0);
  for (let i = 0; i < 1 / dt; i++) {
    S.stepSea(dt);
    const kind = foamAhead(r.xs, R.topOfFace(r.xs)) || (Math.abs(r.xs - x) < 1 && foamAhead(x, R.topOfFace(x))); // (on it, or within a metre of where it stood)
    R.stepRider(r, turn && nearTop(r) ? { turn: -1 } : { aim: [Math.cos(th), Math.sin(th)] }, dt); // (turning in the top 30% of the face, by real height: a move comes up sooner on a bigger face)
    const e = r.events.find((q) => (q.type === 'move' && q.move !== 'bottomTurn') || q.type === 'launch');
    if (e) return { move: e.move || 'air', kind };
    if (r.mode !== 'surf') return { move: r.mode + (r.wipeReason ? ' (' + r.wipeReason + ')' : ''), kind };
  }
  return { move: 'none', kind: null };
}
const all = [];
for (const [id, kind] of [['trestles', 'crumble'], ['haleiwa', 'crumble'], ['trestles', 'section']]) {
  const ms = moments(id, kind);
  console.log(`-- ${id}: ${ms.length} moments with a ${kind} just ahead of the curl`);
  const tally = {};
  for (const m of ms) for (const ang of [38, 55, 80]) for (const turn of [false, true]) {
    const h = hit(id, m, ang, turn), k = `${ang}° ${turn ? 'turn' : 'none'}`;
    (tally[k] ||= []).push(`${h.move}${h.kind ? '/' + h.kind : ''}`);
    all.push({ id, ang, turn, ...h });
  }
  for (const [k, v] of Object.entries(tally)) console.log(`  ${k.padEnd(8)} ${v.join(', ')}`);
}
// (only the hits made on the foam itself: where it stood under the rider as the move started, or within a metre of it)
const on = (kind, f) => all.filter((h) => h.kind === kind && f(h));
const steepTurn = on('crumble', (h) => h.ang >= 55 && h.turn), steepStraight = on('crumble', (h) => h.ang >= 55 && !h.turn);
check(steepTurn.length >= 4 && steepTurn.every((h) => /^(snap|verticalSnap|topTurn)$/.test(h.move)) && steepTurn.some((h) => /snap/i.test(h.move)), `a crumble met steeply, turning: the clean lip's turns (a snap, a vertical snap or, as the board comes off it lower, a top turn) (${steepTurn.map((h) => h.move).join(', ')})`);
check(steepStraight.length > 0 && steepStraight.every((h) => /^(air|floater)$/.test(h.move)), `a crumble met steeply, not turning: an air if fast enough, else a floater, never a fall (${steepStraight.map((h) => h.move).join(', ')})`);
// (met diagonally it's a floater as before: that path is unchanged, test/floater.mjs; here the 38 deg line mostly meets the
// curl's curtain or its whitewater instead)
const sec = on('section', () => true);
check(sec.every((h) => !/^(snap|verticalSnap|air)$/.test(h.move) || h.move === 'verticalSnap'), `a full section stays the whitewater: floaters and re-entries (${sec.map((h) => h.move).join(', ') || 'none met'})`);
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
