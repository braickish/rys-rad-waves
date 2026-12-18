// Competition judging (the user, 2026-11-22: a start on WSL-style scoring, on with ?judge; later heats against other players).
// WSL: five judges score each wave 0-10 together on five criteria (commitment and degree of difficulty, innovative and
// progressive maneuvers, combination of major maneuvers, variety, speed / power / flow); the high and the low are dropped
// and the surfer gets the average of the other three; a heat keeps each surfer's best two waves (a perfect heat is 20).
// Grades: poor 0-1.9, fair 2-4.9, good 5-6.4, very good 6.5-7.9, excellent 8-10. The scale is relative to the conditions.
//
// Here the criteria are made concrete (the user's outline):
//   difficulty x criticality: each maneuver a base value (airs > snaps > cutbacks > bottom turns; barrels by time and depth),
//     x where it happened (in the pocket, at the lip, vs out on the shoulder; a barrel: how you got in, from the drop or
//     stalling for it, rules 3)
//   execution: a sketchy landing (backwards) halves it; the speed kept coming out of it; a fall within 0.6 s voids it
//   combination: different major maneuvers linked within 2 s grow a multiplier (x1.12 per link, up to x1.5); a stall breaks it
//   variety: repeats of the same maneuver worth 1, 0.7, 0.4, 0.2, then nothing; and of the same kind (FAMILY: snaps, re-entries,
//     rebounds and slashes are all vertical hits) 1, 0.85, 0.6, 0.35, 0.15, then nothing
//   the best few: a wave is judged on its best maneuvers, not how many (BEST: the top three in full, the rest fading fast)
//   commitment: past GATE (7.5), a wave with no committed maneuver (an air landed clean, a barrel made of 1.5 s or more, a hang ten
//     held 1.5 s, a rare one) climbs at GATE_RATE: an excellent wave takes more than a run of good turns
//   finishing: a ride that ends in a fall (not the wave ending, not a kick-out) loses FALL_COST of its points
//   innovation: x1.1 for a maneuver new this session, and x1.1 for a rare one
//   flow: the ride's average speed against the curl's, less the time spent stalled, x0.8-1.15 over the whole ride
// The raw points go through an S curve onto 0-10 (R0 by the wave's size), so 9+ takes a lot; five judges with their own
// biases and a little random spread score it, and the sheet shows them all.

// ---- the ride log: fed every physics step after stepRider (main.js) ----
export function createRideLog() {
  return { time: 0, moves: [], launch: null, tubeIn: null, n: 0, speedRatio: 0, stall: 0, stalled: false, end: null, up: null, slowAt: -9, stalls: 0, entry: null };
}
const MAJOR_EXCLUDE = new Set(['bottomTurn']);
// r: the rider after this step (its events are this step's); curl: the curl's speed now (PEEL_SPEED)
export function logStep(log, r, dt, curl) {
  log.time += dt;
  if (log.up == null && r.mode === 'surf' && !(r.paddle > 0)) log.up = log.time; // (popped up: the ride's start for a barrel from the drop)
  // (slowing down for the barrel, rules 3: the stall (pushing on the tail) or bogging below 0.6x the curl, out of the tube; bogging
  // only once the drop has had its second to get you going)
  if (r.mode === 'surf' && !r.tube && log.up != null && log.time - log.up > 1 && r.speed < 0.6 * curl) log.slowAt = log.time;
  if (r.mode === 'surf') {
    log.n++; log.speedRatio += Math.min(1.6, r.speed / Math.max(1, curl));
    if ((r.idle || 0) > 1.0 || r.speed < 0.6 * curl) { log.stall += dt; log.stalled = true; } // (stalled: no input for a while, or bogged)
  }
  const at = () => { const o = { t: log.time, speed: r.speed, pocket: r.pocket || 0, height: r.height || 0, stalled: log.stalled }; log.stalled = false; return o; }; // (stalled: since the last maneuver)
  for (const e of r.events) {
    if (e.type === 'stall' && !r.tube) { log.slowAt = log.time; log.stalls++; }
    if (e.type === 'move') log.moves.push({ kind: e.move, ...at(), combo: !!e.combo, tube: !!e.tube });
    else if (e.type === 'launch') log.launch = { ...at(), big: !!e.big };
    else if (e.type === 'airCancel') log.launch = null; // (a turn straight after the launch: the lip's turn, not an air; rider.js stepAir)
    else if (e.type === 'land') {
      const L = log.launch || at();
      log.moves.push({ kind: 'air', t: log.time, speed: L.speed, pocket: L.pocket, height: L.height, stalled: !!L.stalled, spins: e.spins || 0, flips: e.flips || 0, big: !!e.big, backwards: !!e.backwards, airTime: e.airTime || 0 });
      log.launch = null;
    } else if (e.type === 'barrelEnter') { log.tubeIn = log.time; log.entry = entryOf(log); }
    else if (e.type === 'barrelExit' && e.time > 0.4) { log.moves.push({ kind: 'barrel', ...at(), time: e.time, depth: e.avgDepth || 0, made: true, entry: log.entry }); log.tubeIn = null; }
    else if (e.type === 'noseride' && e.time > 0.3) log.moves.push({ kind: 'noseride', ...at(), time: e.time, ten: e.tenTime || 0 });
    else if (e.type === 'wipe' && !log.end) {
      if (log.tubeIn != null && log.time - log.tubeIn > 1) log.moves.push({ kind: 'barrel', ...at(), time: log.time - log.tubeIn, depth: 0.5, made: false, entry: log.entry }); // (caught inside)
      log.end = { t: log.time, fall: !e.ended && !r.stepOff, reason: e.reason };
    }
  }
  // the speed kept 0.6 s after each maneuver (execution)
  for (const m of log.moves) if (m.after == null && log.time - m.t >= 0.6) m.after = r.speed;
}

// How you got into the barrel (rules 3, the user, 2026-12-18: "better if they are tubed from the drop rather than having to slow
// down to get into the tube"). 'drop': in within DROP_IN s of popping up, no stall, nothing but bottom turns before it: the takeoff
// straight into the tube. 'slowed': a stall, or bogged down, within SLOW_IN s before going in: waiting for the curl to catch you.
// (Stalling once inside, to stay deep, costs nothing here: depth pays for it.)
export const DROP_IN = 3.5, SLOW_IN = 1.5;
function entryOf(log) {
  if (log.time - log.slowAt <= SLOW_IN) return 'slowed';
  if (log.up != null && log.time - log.up <= DROP_IN && !log.stalls && log.moves.every((m) => m.kind === 'bottomTurn')) return 'drop';
  return null;
}
export const ENTRY = { drop: 1.2, slowed: 0.85 };
export const DEPTH = { at0: 0.4, per: 1.4, full: 3, tail: 0.5 }; // (rules 3, baseValue: x(at0 + per x depth); past `full` s, seconds near the mouth count `tail`)

// ---- values ----
// Base values in raw points (a maneuver's worth done well in the pocket): airs above snaps, snaps above cutbacks, cutbacks above
// bottom turns.
export const MOVE_VALUES = {
  bottomTurn: 0.4, topTurn: 1.0, check: 0.8, revert: 1.6, floater: 2.0, lip180: 2.2, roundhouse: 2.6, slash: 3.0, layback: 3.4, snap: 3.0, verticalSnap: 3.8,
  reentry: 3.6, rebound: 3.2, rebound180: 4.2, hang5: 1.6, hang10: 3.0,
};
const AIR_VALUES = { 0: 4.0, 180: 6.5, 360: 9, 540: 11, 720: 13 };
const RARE = new Set(['rebound180', 'air360', 'air540', 'air720', 'barrelSlash']);
// (a flip, rider.js stepAir airFlip: a backflip or front flip, the user, 2026-11-30: rarer than any spin; each whole flip on top
// of the air's spins: a straight backflip above an air 720)
const FLIP_VALUE = 10;
const flipName = (m) => (m.flips ? `${Math.abs(m.flips) > 1 ? `${Math.abs(m.flips)}x ` : ''}${m.flips > 0 ? 'backflip' : 'frontflip'}` : '');
const CATEGORY = (m) => (m.kind === 'air' ? 'air' : m.kind === 'barrel' ? 'barrel' : ['snap', 'verticalSnap', 'reentry', 'slash', 'layback', 'roundhouse', 'rebound', 'rebound180', 'lip180'].includes(m.kind) ? 'power' : 'other');
const keyOf = (m) => (m.kind === 'air' ? `air${Math.min(720, m.spins)}${m.flips ? `flip${Math.sign(m.flips)}` : ''}` : m.kind === 'slash' && m.tube ? 'barrelSlash' : m.kind);
function baseValue(m, rules) {
  const v2 = rules >= 2;
  if (m.kind === 'air') return (AIR_VALUES[Math.min(720, m.spins)] + FLIP_VALUE * Math.min(2, Math.abs(m.flips || 0))) * (m.big ? 1.25 : 1);
  if (m.kind === 'barrel') { // (time in the tube, more the deeper; caught inside: a little)
    // (rules 3, the user, 2026-12-18: depth to count more. The user's Pipe contest: a 9.6 s tube at the mouth (0.23 deep) scored
    // 8.73, near the 8.5 s one at 0.68: time alone carried it. Now past DEPTH.full s, a second in the tube counts by how deep it
    // was: from DEPTH.tail at the mouth to all of it from 0.7 deep; and the value x(at0 + per x depth))
    const t = rules >= 3 ? Math.min(m.time, DEPTH.full) + Math.max(0, m.time - DEPTH.full) * (DEPTH.tail + (1 - DEPTH.tail) * sstep(0.2, 0.7, m.depth)) : m.time;
    const b = (2.5 + 2.6 * t) * (rules >= 3 ? DEPTH.at0 + DEPTH.per * m.depth : 0.7 + 0.9 * m.depth);
    // (rules 2, the user, 2026-12-18: a really deep barrel and a clean exit at a wave like Pipe can score high on its own: deep AND
    // long pays more than either (DEEP_LONG), up to 40, not 16, where one barrel at Pipe topped out at 7.9 however deep or long)
    if (!m.made) return Math.min(16, b) * 0.3; // (caught inside: no more for how deep it was)
    return v2 ? Math.min(40, b * (1 + DEEP_LONG * Math.max(0, m.depth - 0.6) * Math.max(0, m.time - 2))) : Math.min(16, b);
  }
  if (m.kind === 'noseride') return Math.min(6, 0.8 * m.time + 0.8 * m.ten);
  if (m.kind === 'slash' && m.tube) return 4.5;
  return MOVE_VALUES[m.kind] ?? 0.5;
}
// Judging rules (2026-12-18). 1: the first rules; 2: the best few, variety by kind, finishing, commitment, deep barrels; 3: depth a
// little more, and past 3 s more still (DEPTH), and a barrel from the drop x1.2, one stalled for x0.85 (ENTRY). A contest
// is judged by the rules in force when it was made (rulesFor its created_at), start to finish: a change never lands mid-contest
// (the user: "contests that might be mid-run"). Free surf and practice heats: RULES. A recording keeps the rules it was judged by.
export const RULES = 3;
export const RULES_2_FROM = '2026-12-18T18:30:00Z', RULES_3_FROM = '2026-12-18T23:00:00Z';
export const rulesFor = (createdAt) => {
  const t = createdAt ? Date.parse(createdAt) : NaN;
  return t < Date.parse(RULES_2_FROM) ? 1 : t < Date.parse(RULES_3_FROM) ? 2 : RULES;
};
const DEEP_LONG = 1.2; // (the deep-and-long bonus: x(1 + 1.2 (depth - 0.6)(seconds - 2)): 4 s at 0.85 deep x1.6)
export const SPIT_FALL = 1.0; // (rules 2: a fall within this long after the barrel's exit: not made, not a clean exit)
// (2026-12-18, the user: "too easy to get scoring high", and realistic surfing should pay: a long wall of ordinary hits ending in a
// fall had scored 9.2. A wave is its best few maneuvers, one kind of hit over and over is one kind, and finishing counts.)
const FAMILY = { snap: 'vertical', verticalSnap: 'vertical', reentry: 'vertical', rebound: 'vertical', slash: 'vertical', layback: 'vertical',
  lip180: 'spin', rebound180: 'spin', revert: 'spin', topTurn: 'small', check: 'small', hang5: 'nose', hang10: 'nose', noseride: 'nose' };
const familyOf = (m, k) => (m.kind === 'air' ? 'air' : k === 'barrelSlash' ? k : FAMILY[m.kind] || m.kind);
const KEY_REPEAT = [1, 0.7, 0.4, 0.2], FAMILY_REPEAT = [1, 0.85, 0.6, 0.35, 0.15];
export const BEST = [1, 1, 1, 0.5, 0.25, 0.1]; // (the ride's maneuvers by value: the best three in full, then less; past these, BEST_REST)
const BEST_REST = 0.05;
export const FALL_COST = 0.15;
export const GATE = 7.5, GATE_RATE = 0.4;
const committed = (it) => it.exec > 0 && it.variety > 0 && ((it.m.kind === 'air' && !it.m.backwards) || (it.m.kind === 'barrel' && it.m.made && it.m.time >= 1.5) || (it.m.kind === 'noseride' && it.m.ten >= 1.5) || RARE.has(it.key)); // (a longboard's: a hang ten held)
const bestOf = (values) => values.slice().sort((a, b) => b - a).reduce((a, v, i) => a + v * (BEST[i] ?? BEST_REST), 0);
const sstep = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

// The judges (biases on the categories and on flow; spread: their random variation)
export const JUDGES = [
  { name: 'J1', likes: 'airs', bias: { air: 1.18 }, spread: 0.22 },
  { name: 'J2', likes: 'power', bias: { power: 1.15 }, flow: 1.3, spread: 0.2 },
  { name: 'J3', likes: 'barrels', bias: { barrel: 1.18 }, spread: 0.22 },
  { name: 'J4', likes: 'flow', bias: {}, flow: 1.8, spread: 0.2 },
  { name: 'J5', likes: 'by the book', bias: {}, spread: 0.15 },
];
export const GRADES = [[2, 'Poor'], [5, 'Fair'], [6.5, 'Good'], [8, 'Very good'], [Infinity, 'Excellent']];
export const gradeOf = (s) => GRADES.find(([lim]) => s < lim)[1];

// A small seeded random (the same ride and seed scores the same)
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296); }; }
function gauss(rand) { const u = Math.max(1e-9, rand()), v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// The curve's middle (raw points for a 5) by the wave's size: smaller waves score high on less
const r0Of = (size, rules) => (rules >= 2 ? 9 : 9.4) * Math.min(1.3, Math.max(0.75, 0.7 + 0.3 * size));
// The barrel meter (the HUD's bar, the user, 2026-12-18: it filled at a steady 25%/s, full by 4 s, deep or not): the barrel you're
// in as the judges would count it so far, by the rules this wave is judged by: its time and depth so far, and (rules 3) how you got
// in. By score: the barrel alone on the 0-10 curve, over 9, so half full is ~4.5 and full a barrel worth ~9 (past that, a little
// more than 1). depth: the average depth so far (0 the exit .. 1 the pinch).
export function tubeMeter(time, depth, entry, { size = 1, rules = RULES } = {}) {
  const v = baseValue({ kind: 'barrel', time, depth, made: true }, rules) * (rules >= 3 ? ENTRY[entry] || 1 : 1);
  const x = (v / r0Of(size, rules)) ** 1.75;
  return 10 * x / (1 + x) / 9;
}

// Score a ride. ctx: { size (the wave's size against a normal one, 1), seed, seen (Set of maneuver keys used earlier this
// session: innovation), rules (1 or 2: RULES unless a contest says otherwise) }. Returns the parts, each judge's score, the result and the sheet's shorthand.
export function scoreRide(log, { size = 1, seed = 1, seen = new Set(), rules = RULES } = {}) {
  const v2 = rules >= 2;
  const items = [], counts = {}, fams = {}, firsts = new Set();
  let chain = 0, lastMajor = -9, lastKey = '';
  const flowRatio = log.n ? log.speedRatio / log.n : 0, stallFrac = log.time > 0 ? log.stall / log.time : 0;
  for (const m0 of log.moves) {
    const spat = v2 && m0.kind === 'barrel' && m0.made && log.end && log.end.fall && log.end.t - m0.t < SPIT_FALL; // (out of the barrel and straight down)
    const m = spat ? { ...m0, made: false } : m0;
    const k = keyOf(m), base = baseValue(m, rules), major = !MAJOR_EXCLUDE.has(m.kind);
    // criticality: in the pocket and up at the lip vs out on the shoulder (barrels: their depth already says it)
    const crit = m.kind === 'barrel' ? (rules >= 3 && m.made ? ENTRY[m.entry] || 1 : 1) : 0.6 + 0.45 * m.pocket + 0.25 * sstep(0.55, 0.9, m.height); // (0.6 on the shoulder low down .. 1.3 in the pocket at the lip)
    // execution: done (no fall within 0.6 s), the landing, the speed kept
    const fell = log.end && log.end.fall && log.end.t - m.t < 0.6 && m.kind !== 'barrel';
    const kept = m.after == null ? 1 : Math.min(1.1, m.after / Math.max(1, m.speed));
    const exec = fell ? 0 : (m.backwards ? 0.5 : 1) * (0.7 + 0.3 * sstep(0.5, 1, kept));
    // variety: repeats worth less, of the maneuver and of its kind
    const rep = counts[k] || 0; counts[k] = rep + 1;
    const fam = familyOf(m, k), frep = fams[fam] || 0; fams[fam] = frep + 1;
    const variety = Math.min(KEY_REPEAT[rep] ?? 0, v2 ? FAMILY_REPEAT[frep] ?? 0 : 1); // (a second critical snap is normal in a good ride; a third adds little, a fifth nothing)
    // innovation: new this session, and rare
    const isNew = !seen.has(k) && !firsts.has(k) && base >= 2; if (!seen.has(k)) firsts.add(k);
    const innov = (isNew ? 1.1 : 1) * (RARE.has(k) || m.flips || (m.kind === 'barrel' && m.depth > 0.5 && m.made) ? 1.1 : 1);
    // combination: linked within 2 s; a stall breaks the chain
    // (the same maneuver again doesn't grow the chain: a combination is different maneuvers linked)
    if (major && !fell) { chain = m.t - lastMajor <= 2 && !m.stalled ? (k === lastKey ? chain : chain + 1) : 1; lastMajor = m.t; lastKey = k; }
    const combo = major ? Math.min(1.5, 1 + 0.12 * (chain - 1)) * (m.combo ? 1.08 : 1) : 1;
    const value = base * crit * exec * variety * innov * combo;
    items.push({ m, key: k, base, crit, exec, variety, innov, combo, value, fell, cat: CATEGORY(m) });
  }
  const flow = Math.min(1.15, Math.max(0.8, 0.85 + 0.3 * (flowRatio - 0.8) / 0.5 - 0.15 * stallFrac));
  const finish = v2 && log.end && log.end.fall ? 1 - FALL_COST : 1; // (eaten: not a finished wave)
  // the curve: an S (s / (10 - s) = (R / R0)^1.75): slow over the first maneuver or two, steep as a ride builds, flat toward 10.
  // Fitted on a normal wave (R0 9.4 then; 9 since the best few, 2026-12-18, as bottom turns past them no longer add): snap - cutback - snap in the pocket (raw ~9.4) 5.0, the start of good; a floater and a snap (~6.5) ~3.4 fair; a straight air, a snap, a floater and a
  // second air (~17) ~7.3 very good; a 360 air, a deep barrel and three linked hits (~50) ~9.5 excellent. (Exponentials gave
  // two maneuvers "good" or the big ride under 9.) R0 by the conditions: smaller waves score high on less.
  const R0 = r0Of(size, rules);
  const bold = !v2 || items.some(committed);
  const curve = (R) => { const x = (Math.max(0, R) / R0) ** 1.75, s = 10 * x / (1 + x); return bold || s <= GATE ? s : GATE + (s - GATE) * GATE_RATE; };
  const total = (vals) => (v2 ? bestOf(vals) : vals.reduce((a, v) => a + v, 0));
  const rand = rng(seed * 2654435761 + Math.round(log.time * 1000));
  const judges = JUDGES.map((J) => {
    const R = total(items.map((it) => it.value * (J.bias[it.cat] || 1))) * flow ** (J.flow || 1) * finish;
    const s = Math.min(10, Math.max(0, curve(R) + gauss(rand) * J.spread));
    return { name: J.name, likes: J.likes, score: Math.round(s * 10) / 10 };
  });
  // drop the high and the low, average the rest
  const order = judges.map((j, i) => i).sort((a, b) => judges[a].score - judges[b].score);
  judges[order[0]].dropped = true; judges[order[4]].dropped = true;
  const kept = judges.filter((j) => !j.dropped);
  const score = Math.round(kept.reduce((a, j) => a + j.score, 0) / 3 * 100) / 100;
  const raw = total(items.map((it) => it.value)) * flow * finish;
  return { score, grade: gradeOf(score), rules: v2 ? 2 : 1, judges, raw, flow, finish, committed: bold, items, sheet: shorthand(items, log.end), newMoves: [...firsts] };
}

// The judge's shorthand for the sheet: "BT - snap - cutback - air rev - out"
const SHORT = { bottomTurn: 'BT', topTurn: 'top turn', check: 'check', revert: 'revert', floater: 'float', lip180: '180', roundhouse: 'cutback', slash: 'slash', layback: 'layback', snap: 'snap', verticalSnap: 'vert snap', reentry: 're-entry', rebound: 'rebound', rebound180: 'rebound 180', hang5: 'hang 5', hang10: 'hang 10' };
export function shorthand(items, end) {
  const out = [];
  for (const it of items) {
    const m = it.m;
    let s = m.kind === 'air' ? `${m.flips ? flipName(m) : 'air'}${m.spins ? ` ${m.spins === 180 ? 'rev' : m.spins}` : ''}${m.backwards ? ' (sketchy)' : ''}`
      : m.kind === 'barrel' ? `tube ${m.time.toFixed(1)}s${m.made ? (it.crit > 1 ? ' from the drop' : it.crit < 1 ? ' (stalled in)' : '') : ' (caught)'}`
        : m.kind === 'noseride' ? `nose ${m.time.toFixed(1)}s`
          : m.kind === 'slash' && m.tube ? 'barrel slash' : SHORT[m.kind] || m.kind;
    if (it.fell) s += ' ✗';
    if (s === 'BT' && out[out.length - 1] === 'BT') continue; // (bottom turns back to back: one)
    out.push(s);
  }
  out.push(!end ? '…' : end.fall ? 'fall' : 'out');
  return out.join(' – ');
}

// A heat (for now the session): every wave's score, the best two count.
export function heatTotal(scores) {
  const top = scores.slice().sort((a, b) => b - a).slice(0, 2);
  return { total: Math.round(top.reduce((a, s) => a + s, 0) * 100) / 100, top };
}
