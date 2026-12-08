// Fun waves (the surfable-waves plan, plans/2026-11-24-surfable-waves.md; the user, 2026-11-24): the builder's wave with its
// extremes tamed so it's surfable, keeping its character (which way it breaks, how long it is, where its features are and
// in what order, how hard it is next to other reefs). The builder stays honest; this works on the payload DROP IN sends
// (built.js applyBuilt, when `fun`), after the size override. Pure: the builder's ghost line (step 9) uses it too.
// The limits come from the survey (test/survey.mjs, step 2), scaled to the wave: speeds by sqrt(breakers / 3.5 m).

const MPH = 2.237;
export const FUN = {
  smooth: 1.5, // (s of curl: a light smoothing, just the ray noise; ~3 s cut a short section's peak, and the rate limit below
  // spreads the real changes out without cutting)
  rate: 6 / MPH, // (m/s of curl speed per s of curl, at 3.5 m breakers: x sqrt(size))
  uRate: 0.6, // (of the shape scale per s of curl: a change of kind blends over ~1.5 s; step 3 had 0.25)
  barrelMin: 3, // (step 5: a barrel lasts at least this many s of curl ...)
  lead: 0.8, closeLead: 1.5, closeGrace: 3, // (step 7: a section's lead capped at 0.8 s (a tube lasts ~1.45 s: an open-ended barrel you
  // can thread); a stretch breaking over 1.5 s ahead is a closeout, and Fun makes it a closing section you get through (the
  // user, 2026-11-29: pull into it or float over it, rider.js stepCloseout): it breaks up to closeGrace s ahead, the time the
  // game gives you to get through one (built.js section.sectionGrace), over the first closeGrace s of curl at the wave's pace,
  // and from there on as any section, `lead`)
  takeoff: [25, 50], // (step 8: the first 25 m at the comfortable pace, easing into the wave's own by 50 m)
  size: 1.2, sizeRate: 0.12, // (step 6: the size along the ride within +-20% of its middle (a smooth squash), changing at most 12% of it a s of curl)
  tubeMin: 1.3, tubeK: 0.89, // (... and its tube is at least this tall, m: else the steep section; rider.js tubeMinHeight. tubeK: a built tube
  // is ~0.89x the breakers, the almond barrel: test/built.mjs, 2.66 m on 3 m)
  pace: 7.6, // (m/s: the comfortable curl, Raglan's own on its ~3.5 m breakers (17 mph); x sqrt(size). Was 8.3 with Raglan's)
  band: [0.75, 1.4], // (the curl's speed within these x the comfortable pace (up to ~24 mph on 3.5 m breakers; the user, 2026-11-29: was
  // 1.6, ~30 mph, capped a bit further) ...)
  floor: 4.5, // (... and never under this, m/s: the rider's slowest trim, rider.js vLow, ~10 mph)
  // step 10, a clean ending (the user, 2026-12-02: the end of a ride matching how the builder's wave ends, cleanly: past the
  // stretch the wave held its last reading, a full barrel frozen with the curl stopped, its lip collapsing jagged). A shoulder
  // (it backs off, runs off the reef, or meets water breaking the other way) backs off as a wave running into a channel does: its
  // shape runs on as it was to the end of the stretch (a barrel stays clean to its end: an ending that crumbled first left the
  // shoulder white before the barrel had collapsed, the user), then over `ending` s of curl at the wave's pace added on it
  // (shape held) while the curl stops (within `endStop` s of curl), so the shoulder ahead stays unbroken and the lip at the mouth
  // lands, a vertical curtain; the last `endBall` m of the barrel (x the wave's size, wave.js barrelEndAt) then collapse as the
  // barrel's end does, a ball of whitewater inside it, from the inside out to the mouth, each spot BARREL_END.delay s after the
  // curl passed it; and the breakers shrink, to endH[0] of themselves by the end of the stretch and endH[1] where it backs off (the user:
  // "getting smaller and backing off because of moving into the channel"; the builder has them grow toward the inside). The
  // barrel behind collapses BARREL_END.delay s after the curl (wave.js), spitting if it's heavy. A closeout ends past the stretch
  // with `closeEnd` s of wave breaking all at once as the curl gets there (below: leads only, the curl's own pace untouched; a closing
  // section's lead with the curl slowed for it lurched the curl at Haleiwa's end, test/built-end.mjs). wave.js waveEnd says which, and for a shoulder waits for the collapse. Only a payload
  // that says how it ends (`end`, the builder's DROP IN since 2026-12-02; older links and saved breaks end as they did).
  ending: 2.5, endFade: 3, endH: 0.3, closeEnd: 3, closeKeep: 0.4, endClose: 3, endSlow: 0.8, endEase: 1.5, endStop: 0.5, endBall: 25,
  sharp: { rate: 8 / MPH, uRate: 1.5 }, // (a reef with sharp edges (the payload's `sharp`; the user, 2026-11-24): the wave may change faster,
  // so a ledge still jacks up quickly (~0.7 s from barrel to ledge) and a sudden section still feels sudden; speed still makeable)
};
// step 4: the curl's speed squeezed into a makeable band around the comfortable pace for the wave's size: a smooth, monotonic
// squash (in log speed: near the pace almost unchanged, toward the band's edges more and more, never past them), so slow stays
// slower and fast faster, but a section is "pump hard", not impossible, and a near-back-off takeoff still moves. (On a small
// wave the floor can sit above 0.75 x the pace: the pace is then lifted so the floor is its 0.75.)
export function bandOf(H) {
  const v0 = FUN.pace * Math.sqrt(Math.max(0.05, H) / 3.5), lo = Math.max(FUN.band[0] * v0, FUN.floor), pace = Math.max(v0, lo / FUN.band[0]);
  return { pace, lo, hi: FUN.band[1] * pace };
}
export function squash(v, { pace, lo, hi }) {
  const x = Math.log(Math.max(0.05, v) / pace), a = Math.log(hi / pace), b = Math.log(lo / pace); // (b < 0 < a)
  return pace * Math.exp(x >= 0 ? a * Math.tanh(x / a) : b * Math.tanh(x / b));
}

// The curl's time across each step of the profile (s), at its own speeds.
const stepTimes = (P, key = 'peel') => P.slice(1).map((q, i) => (q.s - P[i].s) / Math.max(0.5, (q[key] + P[i][key]) / 2));

// A light smoothing along the curl's time: each point the Gaussian-weighted mean of its neighbours (sigma = smooth / 4).
function smoothAlong(P, key, T) {
  const t = [0]; for (let i = 1; i < P.length; i++) t.push(t[i - 1] + T[i - 1]);
  const sg = FUN.smooth / 4;
  return P.map((_, i) => {
    let a = 0, w = 0;
    for (let j = 0; j < P.length; j++) { const d = (t[j] - t[i]) / sg; if (d * d > 9) continue; const k = Math.exp(-0.5 * d * d); a += k * P[j][key]; w += k; }
    return a / w;
  });
}
// Rises and falls no steeper than `rate` per second of curl: a step too steep gives up its excess half and half, the high side
// coming down and the low side coming up, repeated until every step is within it, so a change is spread both ways from where it
// was and the section stays where it is. (Spreading it only ahead, never cutting a peak, pushed a section's speed-up back
// into the takeoff: on the user's 11 ft left the takeoff barrel then ran at 21-35 mph and both test riders went over the
// falls in ~3 s.)
function limitRate(v, P, rate, speeds) { // (speeds: the curl's, for its time across each step; none: v is the curl's speed)
  for (let it = 0; it < 400; it++) {
    const T = stepTimes(P.map((p, i) => ({ s: p.s, v: speeds ? speeds[i] : v[i] })), 'v');
    let worst = 0;
    for (let i = 0; i < v.length - 1; i++) {
      const d = v[i + 1] - v[i], lim = rate * T[i], ex = Math.abs(d) - lim;
      if (ex <= 1e-4) continue;
      worst = Math.max(worst, ex);
      const k = Math.sign(d) * ex * 0.5;
      v[i] += k; v[i + 1] -= k;
    }
    if (worst < 1e-3) break;
  }
  return v;
}

// step 5: the shape snapped toward its kinds (crumbly 0, wall 1, steep section 2, barrel 3): between two kinds it moves to the
// nearer, only the middle of the gap left a blend; then a barrel that's too short (under barrelMin s of curl) or too small to fit
// in (a built tube is ~0.89x the breakers, the almond: test/built.mjs, 2.66 m on 3 m) becomes the steep section.
const snapKind = (u) => { const i = Math.floor(u), f = u - i, g = Math.min(1, Math.max(0, (f - 0.35) / 0.3)); return i + g * g * (3 - 2 * g); };
function barrelRules(P) {
  const T = stepTimes(P);
  for (let i = 0; i < P.length;) {
    if (P[i].u < 2.5) { i++; continue; }
    let j = i, t = 0; while (j < P.length && P[j].u >= 2.5) { if (j > i) t += T[j - 1]; j++; }
    const small = P.slice(i, j).some((p) => p.H != null && FUN.tubeK * p.H < FUN.tubeMin);
    if (t < FUN.barrelMin || small) for (let k = i; k < j; k++) P[k].u = Math.min(P[k].u, 2);
    i = j;
  }
}

// The Fun version of a payload (a copy; Real passes through untouched).
export function funPayload(data) {
  if (!data || !data.fun || data.funApplied || !Array.isArray(data.profile) || data.profile.length < 3) return data; // (funApplied: already the Fun version, set up again from WAVE.built)
  const size = Math.sqrt(Math.max(0.05, data.H) / 3.5);
  let P = data.profile.map((p) => ({ ...p }));
  // step 7: sections ahead makeable: a closeout (a stretch breaking over closeLead ahead) becomes a closing section, breaking
  // up to closeGrace s ahead over its first closeGrace s of curl at the wave's pace (the curl crosses it at once and the
  // game's closing-section rules carry you through: rider.js stepCloseout), then every lead capped at `lead`. (It was the
  // ending on a full ride: 9 of 77 Fun rides on random reefs were cut short there.)
  const length = data.length, band = bandOf(data.H), span = FUN.closeGrace * band.pace;
  for (let i = 0; i < P.length; i++) {
    if (!((P[i].e || 0) > FUN.closeLead)) continue;
    const s0 = P[i]?.s;
    for (; i < P.length && (P[i].e || 0) > FUN.closeLead; i++) P[i].e = Math.min(P[i].e, P[i].s - s0 < span ? FUN.closeGrace : FUN.lead);
  }
  P.forEach((p) => { if (p.e > FUN.lead && p.e <= FUN.closeLead) p.e = FUN.lead; });
  // step 4: the curl's speed (and the pace trimming holds) into the band
  P.forEach((p) => { p.peel = squash(p.peel, band); });
  // step 8: a clean takeoff: the first 25 m at the comfortable pace, easing into the wave's own by 50 m
  // (full rides only: a loop has no takeoff, it runs on lap after lap, and easing its start would slow every lap at the seam)
  if (data.mode === 'full') P.forEach((p) => { const w = Math.min(1, Math.max(0, (p.s - FUN.takeoff[0]) / (FUN.takeoff[1] - FUN.takeoff[0]))); const k = w * w * (3 - 2 * w); p.peel = band.pace + (p.peel - band.pace) * k; });
  // step 3: light smoothing, then no jumps in the curl's speed or its shape
  const T0 = stepTimes(P);
  const peel = smoothAlong(P, 'peel', T0), u = P[0].u != null ? smoothAlong(P, 'u', T0) : null;
  P.forEach((p, i) => { p.peel = peel[i]; if (u) p.u = u[i]; });
  // step 6: the size along the ride steadier (the user, 2026-11-24: one wave went 5.3 -> 2.6 -> 3.7 -> 2.7 -> 5.8 m, the face
  // jutting out where the size jumped): squeezed toward its middle (log size, a tanh squash to +-20%), then no faster than 12%
  // of it a second of curl, spread both ways as the curl's speed is
  if (P[0].H != null) {
    const Hs = P.map((p) => p.H).sort((a, b) => a - b), mid = Hs[Math.floor(Hs.length / 2)], a = Math.log(FUN.size);
    P.forEach((p) => { p.H = mid * Math.exp(a * Math.tanh(Math.log(Math.max(0.05, p.H) / mid) / a)); });
    const hv = limitRate(P.map((p) => p.H), P, FUN.sizeRate * mid, P.map((p) => p.peel));
    P.forEach((p, i) => { p.H = +hv[i].toFixed(2); });
    // (the wave on its way in (a v2 payload's a0-a4, shares of the breaker there; wave.js approachRatio) keeps its own height:
    // it's the swell, not the breaker Fun tamed. Shares of the raw breaker against the tamed one drew the wall ahead too low where
    // Fun cut a big breaker down, and back up where that eased off: on Haleiwa's peak (3.6 m tamed to 3.0) the wall ahead
    // sagged ~15% just ahead of the curl and stood up again 20 m on, a bump (the user, 2026-11-30))
    P.forEach((p, i) => {
      const raw = data.profile[i].H, k = raw > 0 && p.H > 0 ? raw / p.H : 1;
      if (k !== 1) for (let j = 0; j < 5; j++) if (p['a' + j] != null) p['a' + j] = +(p['a' + j] * k).toFixed(3);
    });
  }
  // step 5: clear shape zones
  if (u) { P.forEach((p) => { p.u = snapKind(p.u); }); barrelRules(P); }
  const rate = data.sharp ? FUN.sharp.rate : FUN.rate, uRate = data.sharp ? FUN.sharp.uRate : FUN.uRate;
  const v = limitRate(P.map((p) => p.peel), P, rate * size);
  P.forEach((p, i) => { p.peel = v[i]; });
  if (u) {
    // (the shape the same way, by the curl's time at its new speeds)
    const T = stepTimes(P), uu = P.map((p) => p.u);
    for (let it = 0; it < 400; it++) {
      let worst = 0;
      for (let i = 0; i < uu.length - 1; i++) { const d = uu[i + 1] - uu[i], ex = Math.abs(d) - uRate * T[i]; if (ex <= 1e-4) continue; worst = Math.max(worst, ex); const k = Math.sign(d) * ex * 0.5; uu[i] += k; uu[i + 1] -= k; }
      if (worst < 1e-3) break;
    }
    P.forEach((p, i) => { p.u = +uu[i].toFixed(3); });
  }
  // step 10: a clean ending (full rides; a loop has none)
  let len = length, rideEnd = null, rideStop = null;
  if (data.mode === 'full' && data.end === 'shoulder') { // (a closeout already ends in a closing section, step 7: nothing to add, the countdown says closeout)
    // (past the stop the shoulder keeps getting smaller and gentler over `endFade` x `ending`'s distance (~40 m at Pipe): over just
    // `ending`'s, it dropped ~0.85 m within ~6 m and then stood level, a kink along its top, the user, 2026-12-02: "final shoulder
    // after end of wave should keep getting smaller and less steep")
    const ds = P[1].s - P[0].s, span = FUN.ending * band.pace, fade = FUN.endFade * span, last = P[P.length - 1], end0 = len;
    const slow = FUN.endSlow * band.pace, closeTo = end0 + FUN.endClose, stopAt = closeTo + FUN.endStop * slow + 2 * ds;
    for (let s = last.s + ds; s <= Math.max(end0 + span, stopAt + fade) + 1e-6; s += ds) P.push({ ...last, s: +s.toFixed(2) }); // (the reading at the end, carried on)
    len = Math.max(len, P[P.length - 1].s); rideEnd = end0; rideStop = +closeTo.toFixed(2);
    const sm = (w) => w * w * (3 - 2 * w), at = (x0, x) => sm(Math.min(1, Math.max(0, (x - x0) / fade)));
    // (the barrel runs full size and at its own pace to the end of the stretch; then the closing section, `endClose` m with the curl
    // at `endSlow` of the wave's pace (eased down over its first `endEase` m), the curtain sweeping along it (wave.js curtainPhase);
    // then the curl stops within `endStop` s of that slow pace, the lip near it lands, the end collapses and spits. Only past the
    // stop does the wave soften and shrink, the shoulder backing off into the channel. The user, 2026-12-02: shrinking (to half) and
    // slowing over the barrel's last ~25 m left lips of different sizes and ages side by side, lumps with gaps between them and a
    // doubled curtain; "the final close section (5 meters or so) to keep moving along at a slower curl pace")
    const peelEnd = P.find((p) => p.s >= end0)?.peel ?? band.pace;
    // (no bigger than it stands `ending` s of curl before the end: the builder has the breakers grow toward the inside (Pipe 5.1 ->
    // 6.1 m), "the end of Pipe is getting way too big", the user; held level, not shrunk, so the lips along it match)
    const Hcap = P.filter((p) => p.s <= end0 - span).pop()?.H;
    P.forEach((p) => {
      const after = at(stopAt, p.s);
      if (p.H != null && Hcap != null && p.s > end0 - span) p.H = Math.min(p.H, Hcap);
      if (p.H != null) p.H = +(p.H * (1 - (1 - FUN.endH) * after)).toFixed(2);
      if (p.s > end0) {
        const into = sm(Math.min(1, (p.s - end0) / FUN.endEase)), stop = sm(Math.min(1, Math.max(0, (p.s - closeTo) / (FUN.endStop * slow))));
        p.peel = (peelEnd + (slow - peelEnd) * into) * (1 - stop); p.e = 0; p.k = 0;
      }
      // (the shape held as it is at the stop (was eased to a spilling one, endU 0): an unbroken wave of a gentler shape stands taller
      // at the same share of its breaker, so the wall ahead of the stopped curl dipped and then rose again where the shape changed,
      // a rounded hump on the backed-off shoulder (the user, 2026-12-08, Pipe). It still shrinks (endH) and the share falls
      // (wave.js approachRatio), so it keeps getting smaller)
    });
  }
  // (a closeout, the builder's Ending or the reef's own (the user, 2026-12-08: "an ending to the wave that breaks from the wave model ...
  // two options: closeout or shoulder"): past the end of the stretch `closeEnd` s of the wave's pace more of the wave, all of it
  // breaking at once as the curl gets to the end: each spot's lead (`e`, the builder's clock: wave.js earlyLead) just what puts its
  // break there. It was only the curl stopping, the wave there standing on unbroken, a countdown saying closeout)
  let closeAt = null;
  if (data.mode === 'full' && data.end === 'closeout') {
    const ds = P[1].s - P[0].s, last = P[P.length - 1], end0 = len, v = Math.max(0.5, Math.hypot(last.peel, last.c || 0));
    for (let s = last.s + ds; s <= end0 + FUN.closeEnd * band.pace + 1e-6; s += ds) P.push({ ...last, s: +s.toFixed(2), k: 0 });
    // (its far part smaller, to endH of itself by the end: the wave past it stood on at full height, unbroken, a wall beside the
    // closeout's whitewater)
    const span = FUN.closeEnd * band.pace, sm = (w) => w * w * (3 - 2 * w);
    P.forEach((p) => {
      if (!(p.s > end0)) return;
      p.e = +Math.max(p.e || 0, (p.s - end0) / v).toFixed(2);
      const w = sm(Math.min(1, Math.max(0, (p.s - end0 - FUN.closeKeep * span) / ((1 - FUN.closeKeep) * span))));
      if (p.H != null) p.H = +(p.H * (1 - (1 - FUN.endH) * w)).toFixed(2);
    });
    len = P[P.length - 1].s; closeAt = end0;
  }
  P.forEach((p) => { p.peel = +p.peel.toFixed(2); });
  return { ...data, length: len, ...(rideEnd != null ? { rideEnd, rideStop } : {}), ...(closeAt != null ? { closeAt } : {}), base: +squash(data.base, band).toFixed(2), profile: P, funApplied: true };
}
