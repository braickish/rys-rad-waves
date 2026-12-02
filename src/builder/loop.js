// Loop a stretch of a built wave (the user, 2026-11-22: mark the primary stretch and keep surfing it on a loop; the
// builder will eventually drive endless waves like Queens, Raglan and Raglan+, which peel on forever).
// A loop is a stretch of one side's curl, from `a` to `b` metres along its break line from the peak. What the game would
// repeat is its profile: the curl's speed, the breaker height and the kind (ride / section / backoff) every `step` m,
// the same shape of data Raglan+'s ridges feed the wave (a curl speed and a section strength along the beach), so a
// looped stretch can drive an endless wave. The seam (where the end runs back into the start) should match, or the wave
// jumps there: curl speed and height within 15% / 20%.

export const BACKOFF = 70; // (rays.js RAYS.backoff: slower than this a stretch backs off)
// The fastest the curl runs along the line (m/s): Trestles' frameMax, the most the game's frame chases a stretch that goes at
// once (a section breaking ahead goes faster than that; the game shows it by when each spot breaks, the payload's `e`).
export const CURL_MAX = 25;
export const LOOP = { snap: 10, min: 60, edge: 20, seamSpeed: 0.15, seamHeight: 0.2 };

// The point on a curl at distance s along it (interpolated).
export function curlAt(curl, s) {
  if (!curl.length) return null;
  if (s <= curl[0].s) return curl[0];
  for (let k = 1; k < curl.length; k++) {
    const p = curl[k - 1], q = curl[k];
    if (s <= q.s) { const f = (s - p.s) / Math.max(1e-6, q.s - p.s); return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, t: p.t + (q.t - p.t) * f, tb: p.tb + (q.tb - p.tb) * f, H: p.H + (q.H - p.H) * f, c: p.c + (q.c - p.c) * f, xi: p.xi + (q.xi - p.xi) * f, step: (p.step ?? 0) + ((q.step ?? 0) - (p.step ?? 0)) * f, app: p.app && q.app ? p.app.map((v, k) => v + (q.app[k] - v) * f) : (p.app || q.app), th: isFinite(p.th) && isFinite(q.th) ? p.th + (q.th - p.th) * f : p.th, crest: p.crest && q.crest ? p.crest.map((v, k) => (isFinite(v) && isFinite(q.crest[k]) ? v + (q.crest[k] - v) * f : isFinite(v) ? v : q.crest[k])) : (p.crest || q.crest), s, kind: q.kind }; }
  }
  return curl[curl.length - 1];
}

// Where a full ride starts (plan step 6, the sandbar): the first spot past the peak where the curl can be followed (its speed
// along the line no more than c / sin 25 deg, the closeout limit), not inside the peak itself, which often breaks all at
// once (a sandbar's curved end: its first ~25 m go together); at least LOOP.edge / 2 in.
// Any listed ride can be ridden (the user, 2026-11-22: DROP IN was off for every wave but A): a ride is 40 m (rays.js isRide),
// so a full ride needs 40 m, not a loop's 60, and at least 20 m from its takeoff (the takeoff moves no further in than that).
// With `whole` (a Fun wave; the user, 2026-11-29: Fun should let a right that closes out by peeling too fast be surfed its
// whole length): where the ride ends only because the curl goes faster than anyone can surf (rays.js `closes out`), it runs
// on to the end of the break line instead; Fun squeezes the curl's speed into a makeable band (fun.js step 4) and makes a
// stretch breaking well ahead a closing section you get through (step 7).
import { lineLength } from './rays.js';
export const wholeEnd = lineLength; // (rays.js: the whole break line past a closeout)
export function takeoffStart(side, { whole = false } = {}) {
  const end = Math.floor((whole ? wholeEnd(side) : side.ride) / LOOP.snap) * LOOP.snap;
  if (end < 40) return null;
  const I = loopInfo(side, 0, end, 2), lim = 1 / Math.sin(25 * Math.PI / 180), slow = 1 / Math.sin(BACKOFF * Math.PI / 180);
  // (and not where it barely peels: a spot slower than a back-off, where the curl along the crest is ~0, stalled the game's
  // curl at the takeoff)
  const p = I.profile.find((q) => q.s >= LOOP.edge / 2 && q.v <= lim * q.c && q.v >= slow * q.c);
  const a = Math.min(p ? Math.ceil(p.s / 2) * 2 : LOOP.edge / 2, end - 20);
  return { a, b: end };
}

// A good default stretch: past the takeoff, up to just before the ride ends; null if the ride is too short to loop.
export function defaultLoop(side) {
  if (!side || side.ride < LOOP.min + 2 * LOOP.edge) return null;
  const a = LOOP.edge, b = Math.floor((side.ride - LOOP.edge) / LOOP.snap) * LOOP.snap; // (20 m in from each end: the takeoff, and the last metres that often go at once)
  return b - a >= LOOP.min ? { a, b } : null;
}

// Keep a stretch inside the ride and at least LOOP.min long (the wave changed under it).
export function clampLoop(side, a, b) {
  const end = Math.max(0, side.ride);
  b = Math.min(b, end); a = Math.max(0, Math.min(a, b - LOOP.min));
  return b - a >= LOOP.min ? { a, b } : null;
}

// What the looped wave would be.
export function loopInfo(side, a, b, step = 10) {
  const prof = [];
  for (let s = a; s <= b + 1e-6; s += step) {
    // (the curl's speed along the line, over 40 m: rays wobble. The window slides in at the stretch's ends rather than
    // shrinking: through a section the curl's time stands still, and over a few metres it came out at hundreds of m/s)
    const win = side.sharp ? 20 : 40; // (sharp reef edges: the readings follow it closer, rays.js analyse)
    const w0 = Math.max(a, Math.min(s - win / 2, b - win)), w1 = Math.min(b, w0 + win);
    const p = curlAt(side.curl, s), q = curlAt(side.curl, w1), o = curlAt(side.curl, w0);
    const v = Math.min(CURL_MAX, (q.s - o.s) / Math.max(0.05, q.t - o.t));
    // (the game's peel speed is the curl's speed along the crest, in the wave's own frame: the break point runs along the
    // reef at v = c / sin(alpha) while the wave carries it in at c, so along the crest it's sqrt(v^2 - c^2) = c / tan(alpha))
    const peel = Math.sqrt(Math.max(0, v * v - p.c * p.c));
    const xw = side.sharp ? 10 : 20;
    let xs = 0, xn = 0, ss = 0, sn = 0; for (let d = -xw; d <= xw; d += 5) { const q2 = curlAt(side.curl, Math.min(b, Math.max(a, s + d))); if (q2 && isFinite(q2.xi)) { xs += q2.xi; xn++; } if (q2 && isFinite(q2.step)) { ss += q2.step; sn++; } }
    // (early: how long before the curl gets here this spot breaks on its own: a section breaking ahead; 0 almost everywhere)
    prof.push({ s: s - a, v, peel, c: p.c, H: p.H, xi: xn ? xs / xn : NaN, step: sn ? ss / sn : 0, xiAt: p.xi, stepAt: p.step ?? 0, app: p.app, th: p.th, crest: p.crest, kind: p.kind, early: isFinite(p.tb) ? Math.max(0, p.t - p.tb) : 0 }); // (xi: how it breaks, averaged over +-20 m; xiAt / stepAt: at the spot itself)
  }
  const vs = prof.map((p) => p.v), mean = vs.reduce((x, y) => x + y, 0) / vs.length;
  let sections = 0, inSec = false;
  for (const p of prof) { if (p.kind === 'section' && !inSec) sections++; inSec = p.kind === 'section'; }
  const head = prof.slice(0, 3), tail = prof.slice(-3), avg = (arr, k) => arr.reduce((x, p) => x + p[k], 0) / arr.length;
  const dv = Math.abs(avg(head, 'v') - avg(tail, 'v')) / Math.max(0.1, avg(head, 'v'));
  const dH = Math.abs(avg(head, 'H') - avg(tail, 'H')) / Math.max(0.1, avg(head, 'H'));
  const closes = prof.some((p) => p.kind === 'closeout');
  return {
    length: b - a, seconds: curlAt(side.curl, b).t - curlAt(side.curl, a).t,
    vMin: Math.min(...vs), vMax: Math.max(...vs), vMean: mean, sections, closes,
    seam: { dv, dH, ok: dv <= LOOP.seamSpeed && dH <= LOOP.seamHeight },
    profile: prof,
  };
}

// How well a loop from a to b would join (the seam alone: speed and height, end vs start), cheaply.
export function seamOf(side, a, b) {
  const I = loopInfo(side, a, b);
  return { ...I.seam, closes: I.closes, info: I };
}

// Dragging a loop end: from the spot under the pointer, snap to the nearest spot within `reach` m whose seam with the other
// end is smooth (the user, 2026-11-22: snap the ends to where they match), else stay where the pointer is.
export function snapEnd(side, which, s, other, reach = 20) {
  const end = Math.floor(side.ride / LOOP.snap) * LOOP.snap;
  const ok = (v) => { const a = which === 'a' ? v : other, b = which === 'a' ? other : v; return b - a >= LOOP.min && a >= 0 && b <= end; };
  const want = Math.round(s / LOOP.snap) * LOOP.snap;
  let best = null;
  for (let d = 0; d <= reach; d += LOOP.snap) for (const v of d ? [want - d, want + d] : [want]) {
    if (best || !ok(v)) continue;
    const sm = which === 'a' ? seamOf(side, v, other) : seamOf(side, other, v);
    if (sm.ok && !sm.closes) best = v;
  }
  if (best != null) return { s: best, snapped: best !== want };
  const clamped = which === 'a' ? Math.max(0, Math.min(want, other - LOOP.min)) : Math.min(end, Math.max(want, other + LOOP.min));
  return { s: clamped, snapped: false };
}

// The best loop on a side: the longest stretch with a smooth seam and no closeout inside (ties: the smoother seam).
export function bestLoop(side) {
  const end = Math.floor(side.ride / LOOP.snap) * LOOP.snap;
  let best = null;
  // (from past the takeoff, as the default loop: a lap that ran back through the peak's slow first metres would stall each time)
  for (let a = LOOP.edge; a <= end - LOOP.min; a += LOOP.snap) for (let b = end; b >= a + LOOP.min; b -= LOOP.snap) {
    if (best && b - a < best.b - best.a) break;
    const sm = seamOf(side, a, b);
    if (!sm.ok || sm.closes) continue;
    const score = sm.dv + sm.dH;
    if (!best || b - a > best.b - best.a || (b - a === best.b - best.a && score < best.score)) best = { a, b, score };
    break; // (the longest from this start found; shorter ones can't beat it)
  }
  return best;
}

// What DROP IN hands the game (src/waves/built.js): the stretch's profile every 10 m (peel speed along the crest, section
// strength, breaker height), whether it loops, which way it peels, and the wave's base pace (what trimming holds: the
// median peel outside the sections, as Raglan+'s plain wall).
// Where a spot sits on the built wave's shape scale (plan steps 3 and 7), from how it breaks (xi0, rays.js): 0 crumbly at xi
// 0.4 and below (spilling < 0.5), 1 Raglan's wall at 0.8 (a mild plunge), 2 the steep section shape at 1.3-1.5 (pitching), 3
// Pipe's barrel from 1.9 (barrelling).
// Plan step 7: barrelling (xi0 from 1.5) moves on toward the tube shape, 3 by 1.9.
export function shapeIndex(xi, step = 0) {
  if (!isFinite(xi)) return 1;
  let u;
  if (xi <= 0.4) u = 0;
  else if (xi <= 0.8) u = (xi - 0.4) / 0.4;
  else if (xi <= 1.5) u = Math.min(2, 1 + (xi - 0.8) / 0.5);
  else u = Math.min(3, 2 + (xi - 1.5) / 0.4);
  // (a ledge, the user, 2026-11-24, after Teahupoo: where the seabed just seaward of the break is a wall (rays.js `step`, its
  // steepest within 30 m: an arm ~0.10-0.15, a Ledge block ~0.20-0.25) and the wave is hollow, toward the ledge, 4)
  const k = ledgeK(step) * Math.min(1, Math.max(0, (xi - 1.0) / 0.9));
  return u + (4 - u) * k;
}
export const ledgeK = (step) => { const g = Math.min(1, Math.max(0, ((step || 0) - 0.16) / 0.08)); return g * g * (3 - 2 * g); };
// The payload's spacing (m): the curl's own resolution (one curl point per 4 m strip of beach, rays.js analyse `binM`, 4-7 m
// apart along the line; the depth and height grids are 4 m cells). v1 payloads (older links, saved breaks, replays) are every
// 10 m and ride as they did. (plans/2026-11-30-builder-wave-detail.md step 1)
export const PAYLOAD_DS = 4;
export const CREST_NONE = -999; // (a crest reading the rays couldn't give: the game leaves it out, wave.js updateBend)
// How much taller a wave stands before it breaks on a steep bottom (plan step 1b; the user, 2026-11-30: the height a little up
// or down, as in reality). Both of the builder's models break a wave at a fixed height for the depth (rays.js gamma 0.78, the
// height model's Hs / h 0.47), a flat beach's; on a steeper bottom it shoals further before it goes: Weggel's (1972) breaker
// index, gamma = b(m) - a(m) Hb / (g T^2) on slope m (from xi: m = xi sqrt(H0 / L0)). Breaking in shallower water, the wave has
// shoaled more: with H ~ h^-1/4 (Green's law) and Hb = gamma h, Hb goes as gamma^(1/5). Never lower than the model's (gamma
// at least 0.78), at most BREAKER_MAX. Haleiwa: x1.13 at its hollow takeoff, x1.10 along the wall, x1.06 on the crumbly inside.
export const BREAKER_MAX = 1.15;
export function breakerK(xi, H, swell) {
  if (!(xi > 0) || !(H > 0) || !(swell?.H > 0) || !(swell?.T > 0)) return 1;
  const g = 9.81, L0 = g * swell.T ** 2 / (2 * Math.PI), m = xi * Math.sqrt(swell.H / L0);
  const A = 43.8 * (1 - Math.exp(-19 * m)), B = 1.56 / (1 + Math.exp(-19.5 * m)), gamma = Math.max(0.78, B - A * H / (g * swell.T ** 2));
  return Math.min(BREAKER_MAX, (gamma / 0.78) ** 0.2);
}
export function wavePayload(side, which, mode, a, b, swell, board = 'shortboard') {
  const I = loopInfo(side, a, b, PAYLOAD_DS);
  for (const p of I.profile) p.H *= breakerK(p.xiAt, p.H, swell); // (the breaker's height on its own slope: breakerK)
  const plain = I.profile.filter((p) => p.kind !== 'section').map((p) => p.peel).sort((x, y) => x - y);
  const all = I.profile.map((p) => p.peel).sort((x, y) => x - y);
  const base = (plain.length ? plain : all)[Math.floor((plain.length ? plain : all).length / 2)];
  const med = (k) => { const v = I.profile.map((p) => p[k]).sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  return {
    // (H: the reference height the wave is sized to, and per point the size along it (plan step 2); c: the wave's speed
    // toward the shore at breaking, for the game's wave speed; the takeoff speed is the curl's at the stretch's start)
    // (end: how the ride ends in the builder's model, for Fun's clean ending (fun.js): 'closeout' where it closes out, else
    // 'shoulder' (it backs off, runs off the reef, or meets water breaking the other way))
    v: 2, mode, side: which, length: I.length, base, H: med('H'), c: med('c'), swell, board, end: side.end === 'closes out' ? 'closeout' : 'shoulder', ...(side.sharp ? { sharp: true } : {}), // (sharp reef edges: Fun lets the wave change faster, fun.js)
    // (the curl's speed along the crest no slower than a back-off's, c / tan 70 deg: where the break barely moves along the reef
    // (v <= c) it came out 0, and the game's curl, which advances by it, stopped there for good)
    profile: I.profile.map((p) => ({ s: p.s, peel: +Math.max(p.peel, p.c / Math.tan(BACKOFF * Math.PI / 180)).toFixed(2), k: p.kind === 'section' ? 1 : 0, H: +p.H.toFixed(2), c: +p.c.toFixed(2), u: +shapeIndex(p.xi, p.step).toFixed(3), ...(p.early > 0.05 ? { e: +p.early.toFixed(2) } : {}),
      // (v2: how hard it breaks (Iribarren xi) and the reef step under it at the spot itself, not averaged or folded into u:
      // for the face's steepness within its shape and the lip models, plan steps 1-2)
      xi: isFinite(p.xiAt) ? +p.xiAt.toFixed(2) : 0, st: +(p.stepAt || 0).toFixed(3),
      // (step 3: the wave on its way in, as a share of the breaker, 10 / 20 / 40 / 80 / 160 m seaward: rays.js APPROACH)
      ...(p.app ? Object.fromEntries(p.app.map((v, k) => [`a${k}`, +v.toFixed(2)])) : {}), // (to 1%: they change slowly, and finer bloated the link)
      // (step 3b: the crest's shape around the curl, toward the shore (+) of a straight line, rays.js CREST_AT; where a reading
      // is missing (no rays moving there), CREST_NONE)
      ...(p.crest ? Object.fromEntries(p.crest.map((v, k) => [`c${k}`, isFinite(v) ? Math.round(v) : CREST_NONE])) : {}) })), // (to the metre)
  };
}
