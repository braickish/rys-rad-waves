// Top hits survey (the user, 2026-11-30: snaps in the crumbles ahead of the pocket): bots climb to the top at set angles,
// turning there or not, over and over along a ride on each wave; every move they make at the top is tallied by where it was:
// clean lip, the curl's young lip, crumble ahead of the curl (foam at the top, ahead of the curl zone), or whitewater behind.
//   node test/top-hits.mjs [waves]      (default: every wave)
import * as R from '../src/rider.js';
import * as S from '../src/sea.js';
import * as W from '../src/wave.js';
const dt = 1 / 120;
const waves = (process.argv[2] || 'point,raglanPlus,reef,queens,trestles,dynamic,haleiwa').split(',');
const ANG = [20, 35, 50, 65, 80];
export function survey(id, { secs = 30, angles = ANG } = {}) {
  const out = [];
  for (const ang of angles) for (const turnAt of [false, true]) for (const seed of [1, 2]) {
    R.useWave(id); S.seedSea(seed); S.nextWave();
    const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
    let phase = 'down', tTurn = 0;
    for (let i = 0; i < secs / dt; i++) {
      S.stepSea(dt);
      const top = R.topOfFace(r.xs), th = ang * Math.PI / 180;
      let inp = {};
      if (r.xs < -2 && phase !== 'climb') inp = { aim: [1, -0.4] }; // (behind: run ahead)
      else if (r.xs > 10 && phase !== 'climb') inp = { aim: [-0.5, -0.8] }; // (too far out: back toward the curl)
      else if (phase === 'down') { inp = { aim: [1, -0.9] }; if (r.height < 0.2) phase = 'climb'; }
      else if (phase === 'climb') {
        inp = { aim: [Math.cos(th), Math.sin(th)] };
        if (turnAt && r.t - top < 2.0) { inp = { turn: -1 }; tTurn += dt; }
      }
      R.stepRider(r, inp, dt);
      for (const e of r.events) {
        if (e.type !== 'move' && e.type !== 'launch') continue;
        if (e.move === 'bottomTurn') continue;
        if (phase === 'climb') {
          const xs = r.xs, foam = R.foamAt(xs, R.topOfFace(xs) + 0.6), ct = R.curlTime(xs), cz = R.TUNE.curlZone[0];
          const where = xs < cz ? 'behind' : foam > 0.3 ? (ct <= R.TUNE.curlBehind && ct >= -R.TUNE.curlAhead ? 'curlFoam' : 'ahead') : ct <= R.TUNE.curlBehind && ct >= -0.5 ? 'curlLip' : 'clean';
          out.push({ ang, turnAt, move: e.move || e.type, where, xs, ct });
        }
        phase = 'down'; tTurn = 0;
      }
      if (r.mode === 'wipe' || r.stepOff) { R.resetRider(r); r.events = []; R.stepRider(r, {}, 0); phase = 'down'; }
    }
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const id of waves) {
    const hits = survey(id), tally = {};
    for (const h of hits) { const k = `${h.where.padEnd(8)} ${String(h.ang).padStart(2)}° ${h.turnAt ? 'turn' : 'none'}`; (tally[k] ||= {})[h.move] = (tally[k][h.move] || 0) + 1; }
    console.log(`== ${id} (${hits.length} top hits)`);
    for (const k of Object.keys(tally).sort()) console.log('  ' + k + '  ' + Object.entries(tally[k]).map(([m, n]) => `${m} ${n}`).join(', '));
  }
}
