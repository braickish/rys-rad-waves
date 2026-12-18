// Competition judging (src/judging.js; the user, 2026-11-22: WSL-style, on with ?judge). Synthetic rides check each
// criterion moves the score the right way and the scale behaves (9+ rare, grades, best two), then a pump bot on Raglan+
// is judged from the real ride log.
//   node test/judging.mjs
import { createRideLog, logStep, scoreRide, heatTotal, gradeOf, JUDGES, rulesFor, RULES_2_FROM, RULES_3_FROM, tubeMeter } from '../src/judging.js';
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
// a ride: [kind, t, extra]; in the pocket at mid-face unless said, speed kept, ending clean
const ride = (moves, { end = 'out', flow = 1.0, stall = 0, T = 20 } = {}) => {
  const log = createRideLog(); log.time = T; log.n = 100; log.speedRatio = 100 * flow; log.stall = stall;
  log.moves = moves.map(([kind, t, x = {}]) => ({ kind, t, speed: 10, after: 10, pocket: 1, height: 0.6, stalled: false, ...x }));
  log.end = end ? { t: T, fall: end === 'fall' } : null;
  return log;
};
const S = (log, ctx = {}) => scoreRide(log, { seed: 7, ...ctx });
const good = S(ride([['bottomTurn', 1], ['snap', 2.5], ['bottomTurn', 4], ['roundhouse', 5.5], ['bottomTurn', 7], ['snap', 8.5]]));
console.log(`good ride: ${good.score} ${good.grade} (raw ${good.raw.toFixed(1)}) "${good.sheet}" judges ${good.judges.map((j) => j.score + (j.dropped ? '*' : '')).join(' ')}`);
check(good.score >= 4.5 && good.score <= 7, 'snap - cutback - snap in the pocket scores good (~5-6.5)');
const two = S(ride([['bottomTurn', 1], ['floater', 2.5], ['snap', 4]]));
console.log(`two hits: ${two.score} ${two.grade} (raw ${two.raw.toFixed(1)})`);
check(two.score >= 2 && two.score < 5, 'a floater and a snap is fair (two maneuvers isn\'t a good wave)');
check(good.judges.filter((j) => j.dropped).length === 2, 'the high and the low are dropped');
check(Math.abs(good.score - good.judges.filter((j) => !j.dropped).reduce((a, j) => a + j.score, 0) / 3) < 0.006, 'the score is the average of the other three');
// difficulty: air > snap > cutback > bottom turn
const one = (k, x) => S(ride([[k, 2, x]])).raw;
check(one('air', { spins: 0 }) > one('snap') && one('snap') > one('roundhouse') && one('roundhouse') > one('bottomTurn'), 'difficulty: air > snap > cutback > bottom turn');
// criticality: in the pocket at the lip beats out on the shoulder
check(one('snap', { pocket: 1, height: 0.9 }) > 1.5 * one('snap', { pocket: 0, height: 0.4 }), 'criticality: a snap in the pocket at the lip is worth much more than one on the shoulder');
// execution: sketchy landing ~half; losing speed costs; a fall right after voids it
check(Math.abs(one('air', { spins: 180, backwards: true }) / one('air', { spins: 180 }) - 0.5) < 0.02, 'execution: a sketchy (backwards) landing halves the air');
check(one('snap', { after: 5 }) < 0.8 * one('snap'), 'execution: losing half your speed out of a snap costs');
check(S(ride([['snap', 19.8]], { end: 'fall' })).items[0].value === 0, 'execution: falling straight after a maneuver voids it');
// combination: linked beats spaced; a stall breaks the chain
const linked = S(ride([['snap', 1], ['roundhouse', 2.5], ['reentry', 4]])).raw, spaced = S(ride([['snap', 1], ['roundhouse', 5], ['reentry', 10]])).raw;
const stalled = S(ride([['snap', 1], ['roundhouse', 2.5, { stalled: true }], ['reentry', 4, { stalled: true }]])).raw;
check(linked > 1.1 * spaced && Math.abs(stalled - spaced) < 0.01, 'combination: linked maneuvers grow a multiplier; a stall breaks the chain');
// variety: three identical snaps worth much less than snap, cutback, air
const same = S(ride([['snap', 1], ['snap', 5], ['snap', 9]])).raw, mixed = S(ride([['snap', 1], ['roundhouse', 5], ['air', 9, { spins: 0 }]])).raw;
check(same < 0.7 * mixed, `variety: three snaps (${same.toFixed(1)}) much less than snap, cutback, air (${mixed.toFixed(1)})`);
// innovation: new this session pays
check(S(ride([['reentry', 2]])).raw > S(ride([['reentry', 2]]), { seen: new Set(['reentry']) }).raw, 'innovation: a maneuver new this session scores more');
// flow
check(S(ride([['snap', 2]], { flow: 1.2 })).raw > S(ride([['snap', 2]], { flow: 0.7, stall: 6 })).raw, 'flow: a fast, smooth ride scores more than a slow, stalling one');
// the scale: 9+ is hard; a huge ride gets there; grades
const huge = S(ride([['bottomTurn', 1], ['air', 2.5, { spins: 360 }], ['barrel', 8, { time: 3, depth: 0.7, made: true }], ['reentry', 10], ['snap', 11.5], ['rebound180', 13]], { flow: 1.25 }));
console.log(`huge ride: ${huge.score} ${huge.grade} (raw ${huge.raw.toFixed(1)}) "${huge.sheet}"`);
check(huge.score >= 8.5, 'a 360 air, a deep barrel and three linked hits is excellent');
const hugeish = S(ride([['air', 2.5, { spins: 180 }], ['snap', 4], ['roundhouse', 5.5], ['snap', 7]], { flow: 1.1 }));
check(hugeish.score < 9, `9+ is hard: an air reverse and three hits is ${hugeish.score}`);
check(gradeOf(1.9) === 'Poor' && gradeOf(4.9) === 'Fair' && gradeOf(6.4) === 'Good' && gradeOf(7.9) === 'Very good' && gradeOf(8) === 'Excellent', 'grades: poor / fair / good / very good / excellent');
// conditions: the same ride scores higher on a small day
check(S(ride([['snap', 2], ['roundhouse', 3.5]]), { size: 0.4 }).score > S(ride([['snap', 2], ['roundhouse', 3.5]]), { size: 1.8 }).score, 'conditions: the same ride scores higher in small surf');
// judges' biases: the air judge likes airs
const airy = S(ride([['air', 2, { spins: 180 }], ['air', 6, { spins: 0 }]]));
check(airy.judges[0].score >= Math.max(...airy.judges.slice(1).map((j) => j.score)) - 0.3, 'J1 (airs) scores an air ride at or near the top');
// (2026-12-18, the user: too easy to score high) the best few, not how many: a long wall of ordinary hits ending in a fall
// scored 9.2 in a contest
const wall_log = () => ride([['bottomTurn', 1], ['snap', 2.5], ['bottomTurn', 4], ['snap', 5.5], ['bottomTurn', 7], ['air', 8.5, { spins: 0 }], ['bottomTurn', 10], ['roundhouse', 11.5], ['rebound', 13], ['bottomTurn', 14.5], ['reentry', 16], ['snap', 17.5], ['bottomTurn', 19], ['lip180', 19.3]], { end: 'fall', T: 20 });
const wall = S(wall_log());
console.log(`a long wall of hits, eaten: ${wall.score} ${wall.grade} "${wall.sheet}"`);
check(wall.score < 7.5, 'a long wall of ordinary hits ending in a fall is not excellent');
const few = S(ride([['air', 2, { spins: 180 }], ['snap', 3.5], ['roundhouse', 5]])), many = S(ride([['air', 2, { spins: 180 }], ['snap', 3.5], ['roundhouse', 5], ['bottomTurn', 9], ['floater', 10], ['topTurn', 14], ['check', 18], ['revert', 22]], { T: 25 }));
check(many.raw - few.raw < 0.15 * few.raw, `the best few: five lesser moves after the good ones add little (${few.raw.toFixed(1)} -> ${many.raw.toFixed(1)})`);
// variety by kind: snap, re-entry, rebound, vert snap are all vertical hits
const vert = S(ride([['snap', 1], ['reentry', 5], ['rebound', 9], ['verticalSnap', 13]])).raw, kinds = S(ride([['snap', 1], ['roundhouse', 5], ['floater', 9], ['lip180', 13]])).raw;
check(vert < kinds, `variety by kind: four different vertical hits (${vert.toFixed(1)}) less than four kinds of move (${kinds.toFixed(1)})`);
// finishing: eaten costs FALL_COST over and above the last move
const out = S(ride([['snap', 2], ['roundhouse', 4]])), eaten = S(ride([['snap', 2], ['roundhouse', 4]], { end: 'fall' }));
check(Math.abs(eaten.raw / out.raw - 0.85) < 0.01 && eaten.score < out.score, `finishing: getting eaten costs (${out.score} -> ${eaten.score})`);
// commitment: power surfing alone tops out under excellent; an air or a barrel can get there
const power = S(ride([['snap', 1], ['roundhouse', 2.5], ['verticalSnap', 4], ['floater', 5.5], ['lip180', 7], ['reentry', 8.5]], { flow: 1.25 }));
const barrel = S(ride([['barrel', 3, { time: 2, depth: 0.7, made: true }], ['snap', 5], ['roundhouse', 6.5]], { flow: 1.25 }));
check(!power.committed && power.score < 8 && barrel.committed && barrel.score >= 8, `commitment: six linked hits at the lip ${power.score}, a 2 s barrel and two hits ${barrel.score}`);
const nose = S(ride([['noseride', 2, { time: 3, ten: 2 }], ['roundhouse', 5]]));
check(nose.committed, 'commitment: a hang ten held counts on a longboard');
// the rules: a contest made before they changed keeps the first rules, start to finish
check(rulesFor('2026-12-01T00:00:00Z') === 1 && rulesFor(RULES_2_FROM) === 2 && rulesFor('2026-12-18T22:00:00Z') === 2 && rulesFor(RULES_3_FROM) === 3 && rulesFor(null) === 3,
  'rules: a contest keeps the rules of when it was made (1, 2, 3); free surf: rules 3');
check(S(wall_log(), { rules: 1 }).score > 8.5 && S(wall_log()).score < 7.5, `rules 1 still judges as it did (the long wall ${S(wall_log(), { rules: 1 }).score} under rules 1)`);
// a wave like Pipe (the user, 2026-12-18): one really deep barrel and a clean exit can score high on its own
const tube = (time, depth, end = 'out', made = true, entry = null, rules) => S(ride([['bottomTurn', 1], ['barrel', 3 + time, { time, depth, made, height: 0.5, entry }]], { end, T: 3 + time + (end === 'fall' ? 0.5 : 4) }), { size: 1.2, rules });
const t4 = tube(4, 0.85), t5 = tube(5, 0.95), t2 = tube(2, 0.5);
console.log(`Pipe-sized barrels: 2 s at 0.5 deep ${t2.score}, 4 s at 0.85 ${t4.score}, 5 s at 0.95 ${t5.score}`);
check(t4.score >= 8.8 && t5.score > t4.score && t2.score < 6.5, 'a deep 4-5 s barrel with a clean exit scores 9-ish on its own; a short shallow one doesn\'t');
check(tube(4, 0.85, 'fall', false).score < 4, 'caught inside the deep barrel: little');
const spat = tube(4, 0.85, 'fall', true);
check(spat.score < 4, `spat out and straight down (a fall within ${1} s of the exit): not a clean exit (${spat.score})`);
// rules 3 (the user, 2026-12-18): depth counts a little more; from the drop beats stalling to get in
{
  const raw = (time, depth, entry, rules) => tube(time, depth, 'out', true, entry, rules).raw;
  const deep2 = raw(3, 0.9, null, 2) / raw(3, 0.3, null, 2), deep3 = raw(3, 0.9, null, 3) / raw(3, 0.3, null, 3);
  check(deep3 > deep2 * 1.1, `rules 3: depth counts more (3 s at 0.9 deep vs 0.3: x${deep2.toFixed(2)} -> x${deep3.toFixed(2)})`);
  check(Math.abs(raw(3, 0.6, null, 3) / raw(3, 0.6, null, 2) - 1) < 0.01, 'rules 3: a 3 s barrel 0.6 deep is worth what it was');
  // (the user's Pipe contest, 2026-12-18: a 9.6 s tube at the mouth, 0.23 deep, scored 8.73 under rules 2, near an 8.5 s one at 0.68)
  const mouth = tube(9.6, 0.23, 'out', true, 'drop'), deepL = tube(8.5, 0.68, 'out', true, 'drop'), mouth2 = tube(9.6, 0.23, 'out', true, 'drop', 2);
  console.log(`long tubes from the drop: 9.6 s at the mouth ${mouth2.score} -> ${mouth.score}, 8.5 s at 0.68 deep ${deepL.score}`);
  check(mouth.score < mouth2.score - 0.7 && mouth.score < 8 && deepL.score - mouth.score > 1.2, 'rules 3: a long tube at the mouth counts well under a long deep one');
  const drop = tube(3, 0.7, 'out', true, 'drop'), plain = tube(3, 0.7), slowed = tube(3, 0.7, 'out', true, 'slowed');
  console.log(`3 s at 0.7 deep: from the drop ${drop.score} "${drop.sheet}", plain ${plain.score}, stalled in ${slowed.score} "${slowed.sheet}"`);
  check(drop.score > plain.score && plain.score > slowed.score, 'rules 3: a barrel from the drop scores more than one stalled for');
  check(Math.abs(tube(3, 0.7, 'out', true, 'drop', 2).raw - tube(3, 0.7, 'out', true, null, 2).raw) < 1e-9, 'rules 2 ignores how you got in');
  check(tube(4, 0.85, 'fall', false, 'drop').score < 4, 'caught inside from the drop: still little');
  // the ride log: how you got in, from the rider's events
  const step = (log, ev = [], x = {}) => logStep(log, { mode: 'surf', speed: 10, events: ev, ...x }, 0.1, 10);
  const run = (plan) => { const log = createRideLog(); for (let i = 0; i < 80; i++) step(log, ...(plan(i / 10) || [])); return log.moves.find((m) => m.kind === 'barrel')?.entry; };
  const inAt = (t0, extra = () => null) => (t) => extra(t) || (Math.abs(t - t0) < 0.05 ? [[{ type: 'barrelEnter' }], { tube: {} }] : t > t0 && t < t0 + 2 ? [[], { tube: {} }] : Math.abs(t - t0 - 2) < 0.05 ? [[{ type: 'barrelExit', time: 2, avgDepth: 0.7 }]] : null);
  const paddled = (t0, extra) => (t) => (t < 1 ? [[], { paddle: 1 }] : inAt(t0, extra)(t)); // (popped up at 1 s)
  check(run(paddled(3.5)) === 'drop', 'log: in 2.5 s after popping up, straight off the drop: from the drop');
  check(run(paddled(3.5, (t) => (Math.abs(t - 2) < 0.05 ? [[{ type: 'move', move: 'bottomTurn' }]] : null))) === 'drop', 'log: a bottom turn and in: still from the drop');
  check(run(paddled(3.5, (t) => (Math.abs(t - 2) < 0.05 ? [[{ type: 'move', move: 'snap' }]] : null))) === null, 'log: a snap first: not from the drop');
  check(run(paddled(5.5)) === null, 'log: in 4.5 s after the pop-up: not from the drop');
  check(run(paddled(5, (t) => (Math.abs(t - 4) < 0.05 ? [[{ type: 'stall' }]] : null))) === 'slowed', 'log: a stall 1 s before going in: stalled for it');
  check(run(paddled(5, (t) => (t > 3.5 && t < 4.5 ? [[], { speed: 4 }] : null))) === 'slowed', 'log: bogged down just before going in: stalled for it');
  check(run(paddled(3.5, (t) => (t >= 1 && t < 1.8 ? [[], { speed: 4 }] : null))) === 'drop', 'log: slow coming off the pop-up is the drop, not a stall');
  check(run(paddled(3.5, (t) => (Math.abs(t - 4.5) < 0.05 ? [[{ type: 'stall' }], { tube: {} }] : null))) === 'drop', 'log: stalling inside the barrel to stay deep costs nothing');
}
// the barrel meter (the HUD): the barrel as judged so far; full is a barrel worth ~9 on its own
{
  const m = (t, d, entry = null, rules = 3) => tubeMeter(t, d, entry, { size: 1.2, rules });
  let tFull = 0; while (m(tFull, 0.85) < 1 && tFull < 20) tFull += 0.05;
  const at = tube(tFull, 0.85, 'out', true, null, 3);
  console.log(`meter: full after ${tFull.toFixed(1)} s at 0.85 deep (that barrel alone: ${at.score}); after 4 s at the mouth ${m(4, 0.2).toFixed(2)}, deep ${m(4, 0.85).toFixed(2)}`);
  check(at.score >= 8.7 && at.score <= 9.3 && tFull > 3 && tFull < 6, 'meter: full is a barrel worth ~9');
  check(m(4, 0.85) > 1.3 * m(4, 0.2) && m(2, 0.85) > m(2, 0.2), 'meter: deeper fills it faster');
  check(m(9.6, 0.23) < 0.9 && m(9.6, 0.23) < m(9.6, 0.23, null, 2), 'meter: a long tube at the mouth doesn\'t fill it (as rules 2 did)');
  check(m(3, 0.7, 'drop') > m(3, 0.7) && m(3, 0.7) > m(3, 0.7, 'slowed'), 'meter: from the drop fills more, stalled in less');
  check(m(3, 0.7, 'drop', 2) === m(3, 0.7, null, 2), 'meter: rules 2 contests ignore how you got in, as their judges do');
}
// heat: best two
const h = heatTotal([3.2, 7.83, 6.7, 5.1]);
check(h.total === 14.53 && h.top.join() === '7.83,6.7', 'heat: the best two waves count');
// a real ride: the pump bot on Raglan+, judged from its log
{
  const R = await import('../src/rider.js'), W = await import('../src/wave.js'), Sea = await import('../src/sea.js');
  R.useWave('point'); Sea.seedSea(3); Sea.nextWave();
  const r = R.createRider(); R.resetRider(r); r.events = []; R.stepRider(r, {}, 0);
  const log = createRideLog(); let up = false; const dt = 1 / 120;
  for (let i = 0; i < 30 / dt; i++) {
    Sea.stepSea(dt);
    if (up && r.height > 0.8) up = false; if (!up && r.height < 0.15) up = true;
    const inp = Math.cos(r.phi) < 0 ? { aim: [1, -0.3] } : r.xs < -1 ? { aim: [1, 0.6] } : r.xs > 6 ? { aim: [-0.2, up ? 1 : -1] } : { tilt: up ? 1 : -1 };
    R.stepRider(r, inp, dt); logStep(log, r, dt, W.PEEL_SPEED);
    if (r.mode !== 'surf' && r.mode !== 'air' && r.wipeTimer <= 0) break;
  }
  const res = scoreRide(log, { seed: 1 });
  console.log(`pump bot on Raglan+: ${log.moves.length} maneuvers, ${res.score} ${res.grade}, flow x${res.flow.toFixed(2)}, "${res.sheet}"`);
  check(log.moves.length > 0 && res.score > 0 && res.score < 9, 'a real ride logs its maneuvers and scores on the scale');
}
console.log(fails ? 'SOME FAILED' : 'all ok');
process.exitCode = fails ? 1 : 0;
