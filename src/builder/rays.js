// How a reef breaks, fast enough to redraw while you drag a block (the wave builder; the user, 2026-11-22).
// A port of research/reef-generator/peelrays.py (checked against FUNWAVE there: peel angle within ~2 deg for wedges up
// to 45 deg) plus the curl rule of curlline.py / the game (wave.js applyBar: the curl reaches a spot once everything
// behind it has broken).
//
// Rays start on the flat offshore strip, one every `spacing` m along the beach, all on one crest, and step together in
// time (so they keep tracing that crest). Direction by Snell's law in its local form (dtheta/ds = (sin th c_x - cos th
// c_y) / c); height H = H0 Ks Kr (shoaling from group speed, refraction from the spacing of neighbouring rays, capped
// where they cross); a ray breaks where H >= 0.78 h. Along the break line the peel angle alpha = asin(c / V_line): the
// break point runs along the line at the wave's speed / sin(alpha) (Hutt, Black & Mead 2001). Bands (approximate):
// 70-90 beginner, 50-70 intermediate, 30-50 advanced, < 30 expert, < 25 a closeout nobody can make.
// Ray theory knows nothing of diffraction and breaks once: a design tool; FUNWAVE is the check.
import { blur } from './reef.js';

const g = 9.81;
export const RAYS = { gamma: 0.78, closeout: 25, backoff: 70, jump: 40, kw: 10, maxGap: 6, spacing: 2, dt: 0.2, tmax: 320, x0: 160,
  // Stacked reefs (plan step 8): after it breaks, a wave carries on as a broken wave (a bore) losing height toward a stable
  // height over the depth (Dally, Dean & Dalrymple 1985: d(E cg b)/ds = -(K / h) (E cg b - E_s cg b), E_s from H = Gamma h,
  // K 0.15, Gamma 0.4). Over a rising reef flat it keeps breaking; where the water deepens (a lagoon, a trough behind a
  // bar) it falls below the height it can hold breaking and stops: it has reformed (H / h under `reform`, between the
  // stable 0.4 and the ~0.5 at which broken waves are seen to stop breaking), shoals again on the next reef and breaks
  // again at H >= gamma h. Up to `breaks` breaks per ray.
  ddK: 0.15, ddGamma: 0.4, reform: 0.45, breaks: 3,
  // A stretch ahead that breaks on its own before the curl gets there (a bommie or a lump focusing the swell; the user,
  // 2026-11-23: a barrel section you ride through, open at both ends): up to `sectionMax` m along the line, with the line
  // carrying on beyond it, it's a section the curl runs through at once (the game's own rule for Trestles, bar.sectionMax);
  // longer, or with nothing beyond, the wave ends there (it meets water breaking the other way: the inside closing out).
  sectionMax: 40 };

// How it breaks, by the surf-similarity number xi0 = tan(beta) / sqrt(H0 / L0) (Iribarren; Battjes 1974: spilling < 0.5,
// plunging 0.5-3.3, surging above). Mead & Black (2001) tie reef breaking intensity to the same seabed slope along the
// wave's path. Within plunging our split (provisional, to tune against shapes in steps 3-5 of the plan): steep (a mild
// plunge) to 0.9, pitching to 1.5, barrelling above.
export const BREAK_TYPES = [[0.5, 'crumbly'], [0.9, 'steep'], [1.5, 'pitching'], [Infinity, 'barrelling']];
export const breakType = (xi) => BREAK_TYPES.find(([lim]) => xi < lim)[1];
// (m seaward of the break: where the wave on its way in is measured, step 3)
export const APPROACH = [10, 20, 40, 80, 160];
// (m along the crest from the curl, behind (-) and ahead: where its shape is measured, step 3b)
export const CREST_AT = [-100, -50, 25, 50, 100, 200], CREST_FIT = 25;
// A ride (the user, 2026-11-22: hide waves whose curl shows ~0 mph): 40 m or more, peeling no faster than a closeout and no
// slower than a back-off overall (over 70 deg the break creeps along at under a third of the wave's speed: a line running in
// the wave's own direction, as a reformed wave reaching the beach along it, breaks at 90 deg, a curl of ~0 mph).
export const isRide = (sd, step = 20) => !!sd && sd.ride >= 2 * step && sd.peelAll >= RAYS.closeout && sd.peelAll <= RAYS.backoff;
export const tooSlow = (sd) => !!sd && sd.peelAll > RAYS.backoff;
// A ride in Fun (the user, 2026-11-29: Fun waves sometimes weren't there at all when they closed out): Fun rides past a too-fast
// closeout (fun.js, loop.js wholeEnd), so a side counts by its whole break line, 40 m or more, unless it barely peels.
export const lineLength = (sd) => (sd && sd.end === 'closes out' && sd.curl.length ? Math.max(sd.ride, sd.curl[sd.curl.length - 1].s) : sd ? sd.ride : 0);
export const isFunRide = (sd, step = 20) => !!sd && !tooSlow(sd) && (isRide(sd, step) || lineLength(sd) >= 2 * step);
export const skillBand = (a) => (a < RAYS.closeout ? 'closeout' : a < 30 ? 'expert' : a < 50 ? 'advanced' : a < 70 ? 'intermediate' : 'beginner');

function kOf(h, T) {
  const w = 2 * Math.PI / T; h = Math.max(h, 0.05);
  let k = w * w / g / Math.sqrt(Math.tanh(w * w * h / g));
  for (let n = 0; n < 30; n++) { const th = Math.tanh(k * h); k -= (g * k * th - w * w) / (g * th + g * k * h / Math.cosh(k * h) ** 2); }
  return k;
}

// Trace one crest across the grid. swell: { H, T, dir } (dir: degrees off straight in, + from up-coast).
// With `pe` (the height model, pewave.js runPE on the same grid): a ray only breaks the first time where the height model
// has the waves breaking on its line too, at or offshore of that spot (a cell or two of slack: PE_SLACK). The rays
// over-read focusing: on Ehukai (the user, 2026-11-28) four rays reached 0.80 h over an outer peak 10 m down, where the
// height model's waves stay under 0.4 h; broken there, they lost their height, counted as the wave, and hid the inside
// peak everything really breaks on. Gated, a ray focusing over a deep reef carries on unbroken, its energy kept.
export const PE_SLACK = 8; // (m)
export function peBreakLine(grid, pe) { // (per grid row: where the height model's set waves first break, Hs / h >= 0.47)
  const { Hs, M } = pe, d = grid.depth, xs = new Float64Array(grid.N).fill(Infinity);
  for (let j = 0; j < grid.N; j++) for (let i = 0; i < M; i++) { const h = d[j * M + i]; if (h > 0.3 && Hs[j * M + i] / h >= 0.47) { xs[j] = grid.x0 + (i + 0.5) * grid.dx; break; } }
  return (y) => xs[Math.min(grid.N - 1, Math.max(0, Math.round((y - grid.y0) / grid.dx - 0.5)))];
}
export function traceRays(grid, swell, { pe = null } = {}) {
  const peX = pe ? peBreakLine(grid, pe) : null;
  const { M, N, dx, x0: gx0, y0: gy0 } = grid;
  const hs = blur(grid.depth.map((d) => Math.max(d, 0.05)), M, N, 3 / dx); // (a little smoothing: rays hate grid noise)
  const T = swell.T, w = 2 * Math.PI / T;
  // celerity and group speed tables by depth
  const hMax = 30, nT = 600, hT = new Float32Array(nT), cT = new Float32Array(nT), cgT = new Float32Array(nT);
  for (let i = 0; i < nT; i++) {
    const h = 0.05 + (hMax - 0.05) * i / (nT - 1), k = kOf(h, T);
    hT[i] = h; cT[i] = w / k; cgT[i] = w / k * 0.5 * (1 + 2 * k * h / Math.sinh(2 * k * h));
  }
  const look = (tab, h) => { const u = Math.min(nT - 1, Math.max(0, (h - 0.05) / (hMax - 0.05) * (nT - 1))), i = Math.min(nT - 2, Math.floor(u)), f = u - i; return tab[i] + (tab[i + 1] - tab[i]) * f; };
  const C = new Float32Array(M * N);
  for (let q = 0; q < M * N; q++) C[q] = look(cT, hs[q]);
  const Cx = new Float32Array(M * N), Cy = new Float32Array(M * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < M; i++) {
    const q = j * M + i;
    Cx[q] = (C[j * M + Math.min(M - 1, i + 1)] - C[j * M + Math.max(0, i - 1)]) / ((Math.min(M - 1, i + 1) - Math.max(0, i - 1)) * dx);
    Cy[q] = (C[Math.min(N - 1, j + 1) * M + i] - C[Math.max(0, j - 1) * M + i]) / ((Math.min(N - 1, j + 1) - Math.max(0, j - 1)) * dx);
  }
  // the seabed's gradient (depth smoothed over 4 m, as research/reef-generator's ray_zone.py), for the slope the wave
  // breaks on (breaking intensity)
  const h4 = blur(grid.depth.map((d) => Math.max(d, 0.05)), M, N, 4 / dx), Hx = new Float32Array(M * N), Hy = new Float32Array(M * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < M; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(M - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(N - 1, j + 1);
    Hx[j * M + i] = (h4[j * M + i1] - h4[j * M + i0]) / ((i1 - i0) * dx);
    Hy[j * M + i] = (h4[j1 * M + i] - h4[j0 * M + i]) / ((j1 - j0) * dx);
  }
  // bilinear sample at (x', y') in metres (cell centres at +0.5)
  const samp = (F, x, y) => {
    let u = (x - gx0) / dx - 0.5, v = (y - gy0) / dx - 0.5;
    u = Math.min(M - 1.001, Math.max(0, u)); v = Math.min(N - 1.001, Math.max(0, v));
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, q = j * M + i;
    return (F[q] * (1 - fu) + F[q + 1] * fu) * (1 - fv) + (F[q + M] * (1 - fu) + F[q + M + 1] * fu) * fv;
  };
  const th0 = -swell.dir * Math.PI / 180; // (peelrays: theta0 = -dir)
  // (rays start along the offshore edge, extended past the bay's sides by as far as the swell's angle carries them on the
  // way in, so an angled swell still covers the whole bay: a long coast needs every metre of it; outside the bay they see
  // its edge rows, and only breaks inside count)
  const drift = (M * dx) * Math.tan(th0), yS = gy0 + Math.min(0, -drift), yE = gy0 + N * dx + Math.max(0, -drift);
  const sp = RAYS.spacing, n = Math.floor((yE - yS) / sp);
  const x = new Float64Array(n), y = new Float64Array(n), th = new Float64Array(n), alive = new Uint8Array(n).fill(1);
  const tb = new Float64Array(n).fill(NaN), xb = new Float64Array(n).fill(NaN), yb = new Float64Array(n).fill(NaN);
  const hb = new Float64Array(n).fill(NaN), Hb = new Float64Array(n).fill(NaN), cb = new Float64Array(n).fill(NaN), sb = new Float64Array(n).fill(NaN), thb = new Float64Array(n).fill(NaN);
  for (let r = 0; r < n; r++) { x[r] = RAYS.x0; y[r] = yS + (r + 0.5) * sp; th[r] = th0; }
  const cg0 = look(cgT, samp(hs, RAYS.x0, y[0])), b0 = sp * Math.cos(th0), kw = Math.max(1, Math.round(RAYS.kw / sp));
  // (one crest: with an angled swell the crest crosses the offshore edge at an angle, so each ray sets off when it gets there,
  // (y - y_first) sin(theta) / c0 later; starting them all at once swept the break along a coast ~2x too fast. As
  // research/reef-generator's design_eval.py, which starts its arrival march with an oblique front.)
  const c0 = samp(C, RAYS.x0, (yS + yE) / 2), go = new Float64Array(n);
  { let mn = Infinity; for (let r = 0; r < n; r++) { go[r] = (y[r] * Math.sin(th0)) / c0; mn = Math.min(mn, go[r]); } for (let r = 0; r < n; r++) go[r] -= mn; }
  const H = new Float64Array(n), crests = [];
  // (after the first break: each ray goes on as a broken wave, then reformed: phase 1 broken, 2 reformed, 3 stopped; its own
  // position X, Y, TH (the unbroken rays keep x, y, th, and broken ones stay where they broke there, so the first breaks,
  // which take their spread from x, y, are exactly as before); F its energy flux H^2 cg b; nb its break count)
  const X = new Float64Array(n), Y = new Float64Array(n), TH = new Float64Array(n), F = new Float64Array(n), phase = new Uint8Array(n), nb = new Uint8Array(n);
  const ev = [], lastX = new Float64Array(n); // every break: { r, k (0 the first), t, x, y, h, H, c, s, th, from (where its wave broke before, for k >= 1) }
  // (a broken or reformed ray's spread from its neighbours where they are now: X, Y once they've broken, else x, y)
  const spread = (r) => { const ip = Math.min(n - 1, r + kw), im = Math.max(0, r - kw), P = (q) => (phase[q] ? [X[q], Y[q]] : [x[q], y[q]]), [ax, ay] = P(ip), [bx2, by2] = P(im);
    return Math.max(b0 / 6.25, Math.hypot(ax - bx2, ay - by2) / Math.max(ip - im, 1)); };
  let nMoving = 0;
  let t = 0, nAlive = n, step = 0;
  const tmax = RAYS.tmax + Math.max(...go);
  while (t < tmax && (nAlive > 0 || nMoving > 0)) {
    for (let r = 0; r < n; r++) {
      if (!alive[r] || t < go[r]) continue;
      const ip = Math.min(n - 1, r + kw), im = Math.max(0, r - kw);
      const b = Math.hypot(x[ip] - x[im], y[ip] - y[im]) / Math.max(ip - im, 1);
      const Kr = Math.sqrt(Math.min(6.25, Math.max(0, b0 / Math.max(b, 1e-3))));
      const h = samp(hs, x[r], y[r]);
      H[r] = swell.H * Math.sqrt(cg0 / look(cgT, h)) * Kr;
      if ((H[r] >= RAYS.gamma * h && !(peX && x[r] < peX(y[r]) - PE_SLACK)) || h < 0.3) { tb[r] = t; xb[r] = x[r]; yb[r] = y[r]; hb[r] = h; Hb[r] = H[r]; cb[r] = samp(C, x[r], y[r]);
        sb[r] = -(samp(Hx, x[r], y[r]) * Math.cos(th[r]) + samp(Hy, x[r], y[r]) * Math.sin(th[r])); thb[r] = th[r]; // (the bottom rising in the wave's direction)
        alive[r] = 0; nAlive--;
        ev.push({ r, k: 0, t, x: x[r], y: y[r], h, H: H[r], c: cb[r], s: sb[r], th: th[r], from: NaN });
        lastX[r] = x[r];
        if (h >= 0.3) { X[r] = x[r]; Y[r] = y[r]; TH[r] = th[r]; phase[r] = 1; nb[r] = 1; F[r] = H[r] * H[r] * look(cgT, h) * spread(r); nMoving++; } }
    }
    if (step % 25 === 0) crests.push({ t, x: Float32Array.from(x), y: Float32Array.from(y), alive: Uint8Array.from(alive), ...(nMoving ? { rx: Float32Array.from(X), ry: Float32Array.from(Y), re: Uint8Array.from(phase, (p) => (p === 2 ? 1 : 0)) } : {}) }); // (every 5 s: the crest lines; and reformed waves' crests)
    for (let r = 0; r < n; r++) {
      if (!alive[r] || t < go[r]) continue;
      const c = samp(C, x[r], y[r]), cx = samp(Cx, x[r], y[r]), cy = samp(Cy, x[r], y[r]);
      th[r] += RAYS.dt * (Math.sin(th[r]) * cx - Math.cos(th[r]) * cy);
      x[r] += RAYS.dt * c * Math.cos(th[r]); y[r] += RAYS.dt * c * Math.sin(th[r]);
      if (x[r] <= gx0 || x[r] >= gx0 + M * dx - dx || y[r] <= yS - 50 || y[r] >= yE + 50) { alive[r] = 0; nAlive--; }
    }
    if (nMoving) for (let r = 0; r < n; r++) {
      if (phase[r] !== 1 && phase[r] !== 2) continue;
      const h = samp(hs, X[r], Y[r]), cg = look(cgT, h), b = spread(r), c = samp(C, X[r], Y[r]);
      if (phase[r] === 1) { // (broken: losing height toward Gamma h)
        const Fs = (RAYS.ddGamma * h) ** 2 * cg * b;
        F[r] -= RAYS.dt * c * RAYS.ddK / Math.max(h, 0.3) * (F[r] - Fs);
        if (Math.sqrt(F[r] / (cg * b)) < RAYS.reform * h) phase[r] = 2; // (reformed)
      } else if (Math.sqrt(F[r] / (cg * b)) >= RAYS.gamma * h && h >= 0.3) { // (a reformed wave breaks again)
        ev.push({ r, k: nb[r], t, x: X[r], y: Y[r], h, H: Math.sqrt(F[r] / (cg * b)), c, s: -(samp(Hx, X[r], Y[r]) * Math.cos(TH[r]) + samp(Hy, X[r], Y[r]) * Math.sin(TH[r])), th: TH[r], from: lastX[r] });
        lastX[r] = X[r];
        nb[r]++; phase[r] = nb[r] >= RAYS.breaks ? 3 : 1;
      }
      if (h < 0.3) phase[r] = 3; // (the beach)
      if (phase[r] === 3) { nMoving--; continue; }
      const cx = samp(Cx, X[r], Y[r]), cy = samp(Cy, X[r], Y[r]);
      TH[r] += RAYS.dt * (Math.sin(TH[r]) * cx - Math.cos(TH[r]) * cy);
      X[r] += RAYS.dt * c * Math.cos(TH[r]); Y[r] += RAYS.dt * c * Math.sin(TH[r]);
      if (X[r] <= gx0 || X[r] >= gx0 + M * dx - dx || Y[r] <= yS - 50 || Y[r] >= yE + 50) { phase[r] = 3; nMoving--; }
    }
    t += RAYS.dt; step++;
  }
  const L0 = g * T * T / (2 * Math.PI);
  // (the seabed slope in the swell's mean direction at any spot: for breaking intensity where the height model (pewave.js)
  // says the set waves break)
  // (in the direction the wave is travelling there: `th`, the ray's own at its break, else the swell's mean direction)
  const slopeAt = (x, y, th = th0) => -(samp(Hx, x, y) * Math.cos(th) + samp(Hy, x, y) * Math.sin(th));
  const depthAt = (x, y) => samp(h4, x, y); // (the smoothed depth, for the step up a wave breaks on: analyse `step`)
  return { tb, xb, yb, hb, Hb, cb, sb, thb, ev, crests, n, H0: swell.H, L0, slopeAt, depthAt, swell, gated: !!pe };
}

// When each 4 m strip along the reef first breaks (5-strip running median), then from the earliest spot (the peak) both
// ways: the curl's path, peel angle per 20 m, and where the ride ends (peelrays.peel). Each side's points get the time
// the curl reaches them (the running max: a stretch that broke before the curl got there is crossed at once) and a
// kind for drawing: 'ride', 'section' (fast but makeable, 25-30 deg), 'closeout' (< 25 deg twice in a row: where the
// ride ends), 'backoff' (the wave backs off: slower than 70 deg, or a gap where it doesn't break).
// With `pe` (pewave.js runPE over the same grid, plan step 4): the heights, where the set waves break and so the slope
// they break on come from the refraction-diffraction model, as research/reef-generator's design_eval.py: along each
// strip's row, coming in from offshore, the first spot where Hs / h >= 0.47 (the 1-in-100 wave, 1.67 Hs, reaching 0.78 h)
// is where it breaks, and Hs there its height. A strip where it never gets there doesn't break in that model (the rays
// over-read ledges): its curl is marked as backing off. Timing and peel stay the rays'.
// Stacked reefs (plan step 8): more than one wave per design. The outside waves are the first breaks (as before), one
// peak after another: the earliest strip, both ways from it as far as the curl runs, then the earliest strip that curl didn't
// reach, and so on. The inside waves are waves that broke outside, reformed over deeper water and broke again (traceRays'
// later breaks): per strip the earliest such break, or where no wave reformed there, its first break (the same swell line
// reaching that part of the inside unbroken, a beach beside a reef). Past the main wave, a wave only counts if one way from
// its peak is a ride (isRide: 40 m or more, peeling between a closeout and a back-off; with `fun`, isFunRide: its whole line).
// Returns the first outside wave's { peak, right, left } (as before: the main wave) and `waves`, all of them, each
// { name (A, B, ..), tier ('outside' | 'inside'), peak, right, left }.
export function analyse(R, grid, opts = {}) {
  const { binM = 4, sharp = false } = opts;
  if (opts.pe && !R.gated && R.swell) R = traceRays(grid, R.swell, { pe: opts.pe }); // (refined: the rays again, gated by the height model)
  // (sharp reef edges, the user, 2026-11-24: the readings follow the reef more closely, so its sudden changes show: a running
  // median over 3 strips (12 m) instead of 5 (20 m); downstream (loop.js) the curl's speed over 20 m instead of 40 and how it
  // breaks over +-10 m instead of +-20, read off `sharp` on each side)
  const mr = sharp ? 1 : 2;
  const V = grid.view || { y0: grid.y0, y1: grid.y0 + grid.N * grid.dx }, yLo = V.y0 + 70, yHi = V.y1 - 70; // (the curl within the map, clear of its edges)
  const ev = R.ev || [];
  // the strips: [y, t, x, c, H, slope, th, from] from the chosen break per ray
  const stripsOf = (pick) => {
    const strips = [];
    for (let e = yLo; e < yHi; e += binM) {
      const best = pick(e, e + binM);
      strips.push(best ? [e + binM / 2, best.t, best.x, best.c, best.H, best.s, best.th, best.from] : [e + binM / 2, NaN, NaN, NaN, NaN, NaN, NaN, NaN]);
    }
    for (let col = 1; col <= 5; col++) { // (running median over 5 strips: where rays cross a strip breaks a second or two off)
      const v = strips.map((s) => s[col]);
      for (let i = 0; i < v.length; i++) {
        if (!isFinite(v[i])) continue;
        const wv = v.slice(Math.max(0, i - mr), i + mr + 1).filter(isFinite).sort((a, b) => a - b);
        strips[i][col] = wv[Math.floor(wv.length / 2)];
      }
    }
    return strips;
  };
  const first = (e0, e1) => {
    let best = -1;
    for (let r = 0; r < R.n; r++) if (R.hb[r] > 0.4 && R.yb[r] >= e0 && R.yb[r] < e1 && (best < 0 || R.tb[r] < R.tb[best])) best = r;
    return best < 0 ? null : { t: R.tb[best], x: R.xb[best], c: R.cb[best], H: R.Hb[best], s: R.sb[best], th: R.thb[best], from: NaN };
  };
  const later = ev.filter((q) => q.k > 0 && q.h > 0.4);
  // (inside: a strip can hold more than one reformed break, in at different spots, a wave breaking again back on the outer
  // reef, on the inside reef and at the beach; the user, 2026-11-22: taking the earliest per strip made the curl zig-zag
  // between them. So each strip's reformed breaks are grouped by where they are (a gap of more than 12 m in toward the
  // beach starts a new group, its earliest break standing for it), and a wave follows the group nearest its own line.)
  const cand = [];
  for (let e = yLo; e < yHi; e += binM) {
    const here = later.filter((q) => q.y >= e && q.y < e + binM).sort((a, b) => a.x - b.x), groups = [];
    for (const q of here) { const gp = groups[groups.length - 1]; if (gp && q.x - gp.xEnd <= 12) { gp.xEnd = q.x; if (q.t < gp.q.t) gp.q = q; } else groups.push({ xEnd: q.x, q }); }
    const f = groups.length ? null : first(e, e + binM); // (no wave reformed here: its first break, a beach beside the reef)
    cand.push({ y: e + binM / 2, list: groups.map((gp) => gp.q).concat(f ? [{ ...f, first: true }] : []) });
  }
  const row = (y, q) => (q ? [y, q.t, q.x, q.c, q.H, q.s, q.th, q.from] : [y, NaN, NaN, NaN, NaN, NaN, NaN, NaN]);
  const med5 = (strips) => { // (running median over 5 strips, as stripsOf)
    for (let col = 1; col <= 5; col++) {
      const v = strips.map((s) => s[col]);
      for (let i = 0; i < v.length; i++) { if (!isFinite(v[i])) continue; const wv = v.slice(Math.max(0, i - mr), i + mr + 1).filter(isFinite).sort((a, b) => a - b); strips[i][col] = wv[Math.floor(wv.length / 2)]; }
    }
    return strips;
  };
  const findInside = () => {
    const used = cand.map((c) => new Uint8Array(c.list.length));
    for (let n = 0; n < 8 && waves.length < MAXW; n++) {
      let pi = -1, pk = -1; // (the earliest reformed break not yet in a wave)
      cand.forEach((c, i) => c.list.forEach((q, k) => { if (!used[i][k] && !q.first && (pi < 0 || q.t < cand[pi].list[pk].t)) { pi = i; pk = k; } }));
      if (pi < 0) return;
      // this wave's strips: from the peak each way, in each strip the group nearest the line so far
      const pick = new Int16Array(cand.length).fill(-1); pick[pi] = pk;
      for (const d of [-1, 1]) {
        let x = cand[pi].list[pk].x;
        for (let i = pi + d; i >= 0 && i < cand.length; i += d) {
          let bk = -1; cand[i].list.forEach((q, k) => { if (bk < 0 || Math.abs(q.x - x) < Math.abs(cand[i].list[bk].x - x)) bk = k; });
          if (bk >= 0) { pick[i] = bk; x = cand[i].list[bk].x; }
        }
      }
      const strips = med5(cand.map((c, i) => row(c.y, pick[i] >= 0 ? c.list[pick[i]] : null)));
      const w = walkWave(strips, pi, R, grid, opts);
      for (const j of [pi, ...w.used]) if (pick[j] >= 0) used[j][pick[j]] = 1;
      if (!rideable(w) || overlaps(w)) continue;
      waves.push({ tier: 'inside', ...w });
    }
  };
  // (a wave whose ride mostly runs along an earlier wave's curl is that wave again)
  const overlaps = (w) => {
    const pts = ['right', 'left'].flatMap((sd) => w[sd].curl.filter((p) => p.s <= w[sd].ride));
    if (!pts.length) return true;
    const near = pts.filter((p) => waves.some((o) => ['right', 'left'].some((sd) => o[sd].curl.some((q) => Math.abs(q.y - p.y) < binM && Math.abs(q.x - p.x) < 10)))).length;
    return near > 0.5 * pts.length;
  };
  const waves = [], MAXW = 4;
  const rideOk = opts.fun ? isFunRide : isRide; // (Fun: by the whole break line)
  const rideable = (w) => ['right', 'left'].some((sd) => rideOk(w[sd], opts.step || 20)); // (a ride: two stretches or more, between a closeout and a back-off)
  const findAll = (strips, tier, okPeak) => {
    const used = new Uint8Array(strips.length);
    for (let n = 0; n < 8 && waves.length < MAXW; n++) {
      let ip = -1; for (let i = 0; i < strips.length; i++) if (!used[i] && isFinite(strips[i][1]) && okPeak(strips[i]) && (ip < 0 || strips[i][1] < strips[ip][1])) ip = i;
      if (ip < 0) return;
      const w = walkWave(strips, ip, R, grid, opts);
      for (const j of w.used) used[j] = 1;
      used[ip] = 1;
      const isMain = tier === 'outside' && !waves.length;
      // (an inside wave whose peak an outside wave's curl already ran through is that wave: the beach beside a reef)
      const dup = waves.some((o) => ['right', 'left'].some((sd) => o[sd].curl.some((p) => Math.abs(p.y - w.peak.y) < binM && Math.abs(p.x - w.peak.x) < RAYS.jump)));
      if (isMain || (!dup && rideable(w))) waves.push({ tier, ...w });
    }
  };
  findAll(stripsOf(first), 'outside', () => true);
  if (!waves.length) return null;
  if (later.length) findInside();
  waves.forEach((w, k) => { w.name = String.fromCharCode(65 + k); delete w.used; });
  return { ...waves[0], waves };
}

// A section breaking ahead (RAYS.sectionMax): from strip j (the first that broke well before the curl, or where the break
// line jumped out to a bommie), going way d, the first strip back on the line within sectionMax m: on the line the curl was
// following (extrapolated from its last 20 m), and still unbroken when the curl gets there (breaking no earlier than the
// curl's time going in: beyond a section the wave stands; water that broke long before is the inside).
// The strips between become curl points on that line (where the curl runs through), each with its own early break time
// (tb); null if the line doesn't come back in time (the wave ends there, as before).
function sectionThrough(strips, pts, j, d, tCurl) {
  const last = pts[pts.length - 1], back = pts.filter((p) => Math.abs(p[0] - last[0]) <= 20);
  const p0 = back[0], slope = back.length > 1 && last[0] !== p0[0] ? (last[2] - p0[2]) / (last[0] - p0[0]) : 0;
  const lineX = (y) => last[2] + slope * (y - last[0]);
  const inside = [], along = Math.sqrt(1 + slope * slope); // (tCurl: the curl's time going in, the running max; lengths along the line)
  for (let k = j; k >= 0 && k < strips.length; k += d) {
    const q = strips[k];
    if (Math.abs(q[0] - last[0]) * along > RAYS.sectionMax) return null;
    if (!isFinite(q[1])) continue;
    const onLine = Math.abs(q[2] - lineX(q[0])) <= RAYS.jump, n = strips[k + d];
    // (back on the line, and the next strip carries on from it: not breaking the other way, not jumping off again)
    if (inside.length && onLine && q[1] >= tCurl - 0.5 && n && isFinite(n[1]) && n[1] >= q[1] - 1.5 && Math.abs(n[2] - q[2]) <= RAYS.jump) return { resume: k, inside };
    inside.push({ j: k, q: [q[0], q[1], lineX(q[0]), ...q.slice(3)] });
  }
  return null;
}

// One wave from the strip `ip` (its peak), both ways (as analyse did for the one wave before step 8).
function walkWave(strips, ip, R, grid, { step = 20, pe = null, sharp = false } = {}) {
  const out = { peak: { x: strips[ip][2], y: strips[ip][0], t: strips[ip][1] }, used: [] };
  for (const [side, d] of [['right', -1], ['left', 1]]) {
    const pts = [strips[ip]], gaps = [], sections = []; let j = ip, gap = 0, end = 'reaches the end of the reef'; // (the walk runs off the end of the strips: was 'reef', which read "no ride: it reef")
    while (j + d >= 0 && j + d < strips.length) {
      j += d; const q = strips[j];
      if (!isFinite(q[1])) { gap++; if (gap > RAYS.maxGap) { end = 'backs off'; break; } continue; }
      const pr = pts[pts.length - 1];
      const jumps = Math.abs(q[2] - pr[2]) > RAYS.jump * (1 + gap), early = q[1] < pr[1] - 1.5 || q[1] < out.peak.t - 1.5;
      if (jumps || early) { // (a section breaking ahead the curl runs through, or the end)
        // (a jump only to water that broke before the curl got there: a jump to water breaking later is the reef's end)
        const tCurl = Math.max(out.peak.t, ...pts.map((p) => p[1]));
        const m = (early || q[1] < tCurl) && sectionThrough(strips, pts, j, d, tCurl);
        if (!m) { end = jumps ? 'reaches the end of the reef' : 'meets water breaking the other way'; break; }
        if (gap) gaps.push(pts.length);
        sections.push([pts.length - 1, pts.length + m.inside.length]); // (from the last point before it to the first after)
        for (const k of m.inside) { pts.push(k.q); out.used.push(k.j); }
        j = m.resume - d; gap = 0; continue;
      } // (or that broke before its peak did, a little at a time: the user, 2026-11-22, an inside wave ran on along a line breaking toward it; never for the main wave, whose peak breaks first)
      if (gap) gaps.push(pts.length); // (a short gap the curl jumps: a back-off)
      pts.push(q); out.used.push(j); gap = 0;
    }
    // distance along the break line, peel angle per `step` m
    const s = [0]; for (let k = 1; k < pts.length; k++) s.push(s[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]));
    const segs = [];
    for (let e0 = 0; e0 < s[s.length - 1]; e0 += step) {
      const idx = []; for (let k = 0; k < pts.length; k++) if (s[k] >= e0 && s[k] <= e0 + step) idx.push(k);
      if (idx.length < 3) continue;
      const mx = idx.reduce((a, k) => a + s[k], 0) / idx.length, my = idx.reduce((a, k) => a + pts[k][1], 0) / idx.length;
      let sxy = 0, sxx = 0; for (const k of idx) { sxy += (s[k] - mx) * (pts[k][1] - my); sxx += (s[k] - mx) ** 2; }
      const sl = sxx > 0 ? sxy / sxx : 0, cm = idx.reduce((a, k) => a + pts[k][3], 0) / idx.length;
      const a = sl <= 0 ? 0 : Math.asin(Math.min(1, cm * sl)) * 180 / Math.PI;
      segs.push({ e0, a, H: idx.reduce((q, k) => q + pts[k][4], 0) / idx.length });
    }
    // the ride: from the peak until more than 40 m in a row breaks faster than anyone can surf (shorter is a section the curl
    // runs through); the takeoff stretch doesn't count
    // (each stretch's angle as the median of it and its neighbours: along a long coast the 20 m readings jitter by ~8 deg
    // where rays cross, and a coast peeling at ~27 deg tripped the rule by chance)
    // (sections the curl runs through: the jumps sectionThrough crossed, and any stretch up to RAYS.sectionMax where the
    // water broke on its own before the curl got there (the curl's running max ahead of the spot's own time); not a
    // closeout, and not a neighbour pulling the stretches beside it down)
    let tc0 = -Infinity; const early = pts.map((p) => { tc0 = Math.max(tc0, p[1]); return tc0 - p[1] > 0.3; });
    const secS = sections.map(([a, b]) => [s[a], s[Math.min(b, s.length - 1)]]);
    for (let k = 0; k < pts.length; k++) {
      if (!early[k] || (k && early[k - 1])) continue;
      let e = k; while (e + 1 < pts.length && early[e + 1]) e++;
      const a0 = s[Math.max(0, k - 1)], b0 = s[Math.min(pts.length - 1, e + 1)];
      if (b0 - a0 <= RAYS.sectionMax) secS.push([a0, b0]);
    }
    // (merge spans that touch: a gradual early stretch running into a jump is one section; longer than sectionMax + the
    // jump it crossed is no longer one)
    secS.sort((a, b) => a[0] - b[0]);
    for (let i = secS.length - 1; i > 0; i--) if (secS[i][0] <= secS[i - 1][1] + 1) { secS[i - 1][1] = Math.max(secS[i - 1][1], secS[i][1]); secS.splice(i, 1); }
    const inSec = (sg) => secS.some(([a, b]) => sg.e0 < b && sg.e0 + step > a);
    segs.forEach((sg) => { sg.sec = inSec(sg); });
    // (each stretch's angle as the median of it and the stretches touching it, sections left out)
    segs.forEach((sg) => { const v = segs.filter((q) => Math.abs(q.e0 - sg.e0) <= step && (q === sg || !q.sec)).map((q) => q.a).sort((a, b) => a - b); sg.am = v[Math.floor(v.length / 2)]; });
    let ride = 0, bad = 0, closed = false;
    for (const sg of segs) {
      bad = sg.am < RAYS.closeout && sg.e0 >= step && !sg.sec ? bad + 1 : 0;
      if (bad >= 3) { ride = sg.e0 - 2 * step; closed = true; break; } // (more than 40 m in a row faster than anyone can surf: a closeout, as the game's own rule for Trestles, bar.sectionMax 40 m; shorter is a section the curl runs through)
      ride = sg.e0 + step;
    }
    ride = Math.min(ride, s[s.length - 1]);
    if (closed) end = 'closes out';
    // the curl along the line: time = running max of break times (tb: the spot's own, earlier where it broke before the curl
    // got there: a section breaking ahead); kind per point
    let tc = -Infinity;
    const curl = pts.map((p, k) => {
      tc = Math.max(tc, p[1]);
      const sg = segs.find((q) => s[k] >= q.e0 && s[k] <= q.e0 + step) || segs[segs.length - 1];
      let kind = 'ride';
      if (s[k] > ride && closed) kind = 'closeout';
      else if (gaps.includes(k) || (sg && sg.am > RAYS.backoff && s[k] > step)) kind = 'backoff';
      else if (sg && sg.am < 30 && s[k] > step) kind = 'section';
      return { x: p[2], y: p[0], t: tc, tb: p[1], s: s[k], H: p[4], Hray: p[4], c: p[3], slope: p[5], th: p[6], from: p[7], kind }; // (c: the wave's speed at breaking there; th: the wave's direction there)
    });
    if (pe) { // (heights, break spots and slopes from the height model; then a 5-point running median along the curl)
      const { Hs, M } = pe, d = grid.depth, raw = curl.map((p) => {
        const j = Math.min(grid.N - 1, Math.max(0, Math.round((p.y - grid.y0) / grid.dx - 0.5)));
        // (a wave that reformed: from where it broke before, inward to where the height model has it stop breaking (Hs / h back
        // under 0.47), then on to where it breaks again)
        let i0 = 0;
        if (isFinite(p.from)) { i0 = Math.max(0, Math.round((p.from - grid.x0) / grid.dx - 0.5)); while (i0 < M && !(d[j * M + i0] > 0.3 && Hs[j * M + i0] / d[j * M + i0] < 0.47)) i0++; }
        for (let i = i0; i < M; i++) { const h = d[j * M + i], hs = Hs[j * M + i]; if (h > 0.3 && hs / h >= 0.47) { const x = grid.x0 + (i + 0.5) * grid.dx; return { H: hs, slope: R.slopeAt(x, p.y, isFinite(p.th) ? p.th : undefined), breaks: true }; } }
        const i = Math.min(M - 1, Math.max(0, Math.round((p.x - grid.x0) / grid.dx - 0.5)));
        return { H: Hs[j * M + i], slope: p.slope, breaks: false };
      });
      const med5 = (k, key) => { const v = raw.slice(Math.max(0, k - 2), k + 3).map((r) => r[key]).filter(isFinite).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : raw[k][key]; };
      curl.forEach((p, k) => {
        p.H = med5(k, 'H'); p.slope = med5(k, 'slope'); p.peBreaks = raw.slice(Math.max(0, k - 2), k + 3).filter((r) => r.breaks).length >= 3;
        if (!p.peBreaks && p.kind !== 'closeout' && k > 0) p.kind = 'backoff';
      });
    }
    // (surf-similarity, Battjes' xi0: the slope it breaks on / sqrt(H0 / L0). A wave that reformed (plan step 8) lost most of
    // the swell's energy breaking outside: its H0 is the deep-water height that would break at its own breaker height, by
    // Komar & Gaughan (1972): Hb = 0.39 g^0.2 (T H0^2)^0.4)
    const T = Math.sqrt(2 * Math.PI * R.L0 / g), h0Of = (Hb) => (Hb / (0.39 * g ** 0.2 * T ** 0.4)) ** 1.25;
    for (const p of curl) { p.xi = Math.max(0, p.slope) / Math.sqrt((isFinite(p.from) ? Math.min(R.H0, h0Of(p.H)) : R.H0) / R.L0); p.how = breakType(p.xi); }
    // (the step up it breaks on: the depth 30 m seaward, back along the wave's way, against the depth where it breaks. A ledge
    // (Teahupoo: a ~10 m shelf, then the reef rising almost vertically to under a metre) is a big step; the user, 2026-11-24.
    // The slope (xi) is read over the last quarter wavelength, which on a ledge sees the deep shelf, not the wall)
    // (measured as the steepest the seabed gets within 30 m seaward, every 2 m along the wave's way: an arm ~1:10 (0.1), a steep
    // arm 1:6 (0.17), the Ledge block's face 1:3 (0.33), Teahupoo's wall ~1:1)
    if (R.depthAt) for (const p of curl) {
      const th = isFinite(p.th) ? p.th : 0, cx = Math.cos(th), cy = Math.sin(th);
      let prev = R.depthAt(p.x, p.y), steep = 0;
      for (let k = 1; k <= 15; k++) { const d = R.depthAt(p.x - 2 * k * cx, p.y - 2 * k * cy); steep = Math.max(steep, (d - prev) / 2); prev = d; }
      p.step = steep;
    }
    // (on a ledge the wave jacks up: the height model marks the break where a wave first gets too big for the depth, and up a wall
    // the depth runs out so fast that's near its top, reading the wave small (the user's 2026-11-24 ledge wave: 5.2 m just before
    // the ledge, 2.6 m on it); the rays' shoaled height is the wave that hits it. On ledge points the larger of the two, by how
    // much of a ledge it is (loop.js ledgeK's ramp, 0.16-0.24))
    if (pe) for (const p of curl) {
      const g = Math.min(1, Math.max(0, ((p.step || 0) - 0.16) / 0.08)), k = g * g * (3 - 2 * g);
      if (k > 0 && isFinite(p.Hray) && p.Hray > p.H) p.H += (p.Hray - p.H) * k;
    }
    // The wave on its way in (plans/2026-11-30-builder-wave-detail.md step 3: the shoulder's real height): the height model's
    // set-wave height APPROACH m seaward of where each spot breaks, back along the wave's own way (as the reef step above), as a
    // share of its breaker height. Ahead of the curl the game's wall is water that hasn't broken yet, still that far out: it is
    // drawn that tall (wave.js wallAheadPhase). Bilinear in the grid; off it, the nearest cell.
    if (pe) {
      const { Hs, M } = pe, N = grid.N;
      const HsAt = (x, y) => {
        const fx = Math.min(M - 1.001, Math.max(0, (x - grid.x0) / grid.dx - 0.5)), fy = Math.min(N - 1.001, Math.max(0, (y - grid.y0) / grid.dx - 0.5));
        const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
        return (Hs[j * M + i] * (1 - u) + Hs[j * M + i + 1] * u) * (1 - v) + (Hs[(j + 1) * M + i] * (1 - u) + Hs[(j + 1) * M + i + 1] * u) * v;
      };
      for (const p of curl) {
        const th = isFinite(p.th) ? p.th : 0, cx = Math.cos(th), cy = Math.sin(th), H0 = Math.max(0.05, p.H);
        p.app = APPROACH.map((d) => Math.min(1.2, HsAt(p.x - d * cx, p.y - d * cy) / H0));
      }
    }
    // The crest's shape around the curl (plan step 3b, the shoulder's curve): at the moment the curl is at each spot, the wave's
    // crest line (the rays' positions then, between the 5 s snapshots) measured from the curl: along its tangent there (taken
    // along the peel) CREST_AT m, how far toward the shore (+) or seaward it stands of that straight line. The game bends the
    // drawn wave by it (wave.js updateBend).
    if (R.crests?.length > 1) {
      const C = R.crests, nR = C[0].x.length;
      const crestAt = (t) => {
        let a = 0; while (a < C.length - 2 && C[a + 1].t <= t) a++;
        const b = a + 1, f = Math.min(1, Math.max(0, (t - C[a].t) / Math.max(1e-6, C[b].t - C[a].t))), pts = [];
        // (a ray stops where it breaks (x, y frozen there): the crest is the rays still coming in, and behind the curl the broken
        // wave still moving on as a bore (rx, ry); a ray that has stopped is left out (frozen where it broke, well seaward of the
        // front, it read as the crest bending 50-60 deg away))
        const A = C[a], B = C[b];
        for (let k = 0; k < nR; k++) {
          let x, y;
          if (A.alive[k] && B.alive[k]) { x = A.x[k] + (B.x[k] - A.x[k]) * f; y = A.y[k] + (B.y[k] - A.y[k]) * f; }
          else if (A.re && B.re && A.re[k] && B.re[k]) { x = A.rx[k] + (B.rx[k] - A.rx[k]) * f; y = A.ry[k] + (B.ry[k] - A.ry[k]) * f; }
          else continue;
          if (isFinite(x) && isFinite(y)) pts.push([x, y]);
        }
        return pts.sort((u, v) => u[1] - v[1]); // (along the beach)
      };
      for (let k = 0; k < curl.length; k++) {
        const p = curl[k], q = curl[Math.min(curl.length - 1, k + 1)], o = curl[Math.max(0, k - 1)];
        const pts = crestAt(p.t); if (pts.length < 4) continue;
        let j = 1; while (j < pts.length - 1 && pts[j][1] < p.y) j++; // (the crest where the curl is, by y)
        const ya = pts[j - 1], yb = pts[j], fy = (p.y - ya[1]) / ((yb[1] - ya[1]) || 1), P0 = [ya[0] + (yb[0] - ya[0]) * fy, p.y];
        // (the straight line: fitted to the crest within CREST_FIT m of the curl, twice (the first from a 10 m chord). Two rays 2 m
        // apart tilted it with every wiggle of the front, by 20 deg and more: 35 m off at 100 m ahead)
        let ux = yb[0] - ya[0], uy = yb[1] - ya[1]; { const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul; }
        for (let it = 0; it < 2; it++) {
          let sxx = 0, sxy = 0, syy = 0, n = 0;
          for (const [x, y] of pts) { const dx = x - P0[0], dy = y - P0[1], a = dx * ux + dy * uy; if (Math.abs(a) > CREST_FIT) continue; const b = -dx * uy + dy * ux; sxx += a * a; sxy += a * b; syy += b * b; n++; }
          if (n < 4 || !(sxx > 0)) break;
          const ang = Math.atan2(sxy, sxx), c = Math.cos(ang), sn = Math.sin(ang); [ux, uy] = [ux * c - uy * sn, ux * sn + uy * c]; // (turn the line by the fitted slope)
        }
        if (ux * (q.x - o.x) + uy * (q.y - o.y) < 0) { ux = -ux; uy = -uy; } // (along the peel)
        let nx = -uy, ny = ux; if (nx < 0) { nx = -nx; ny = -ny; } // (toward the shore: +x)
        const proj = pts.map(([x, y]) => [(x - P0[0]) * ux + (y - P0[1]) * uy, (x - P0[0]) * nx + (y - P0[1]) * ny]);
        p.crest = CREST_AT.map((d) => {
          for (let m = 1; m < proj.length; m++) { const A = proj[m - 1], B = proj[m]; if ((A[0] - d) * (B[0] - d) <= 0 && A[0] !== B[0]) return A[1] + (B[1] - A[1]) * (d - A[0]) / (B[0] - A[0]); }
          return NaN;
        });
      }
    }
    const inRide = segs.filter((q) => q.e0 < ride && q.e0 >= step).map((q) => q.a).sort((a, b) => a - b);
    const med = inRide.length ? inRide[Math.floor(inRide.length / 2)] : NaN;
    const Hs = (pe ? curl.filter((p) => p.s <= ride).map((p) => p.H) : segs.filter((q) => q.e0 < ride).map((q) => q.H)).sort((a, b) => a - b);
    const xis = curl.filter((p) => p.s >= step && p.s <= ride).map((p) => p.xi).sort((a, b) => a - b);
    const xiMed = xis.length ? xis[Math.floor(xis.length / 2)] : NaN;
    // The ride's overall peel (the user, 2026-11-22: a slow ride still read "advanced"): from its pace, the curl's average
    // speed along the line over the whole ride (length / time) and the wave's speed there, asin(c / V). The median of the
    // 20 m stretches (`peel`, kept for the comparisons with peelrays.py) weighs a stretch by its length, not by the time it
    // takes to ride, and the 20 m readings jitter. And the fastest stretch (the 3-stretch median, as the closeout rule).
    const rideCurl = curl.filter((p) => p.s <= ride);
    const tRide = rideCurl.length > 1 ? rideCurl[rideCurl.length - 1].t - rideCurl[0].t : 0, cMean = rideCurl.reduce((a, p) => a + p.c, 0) / Math.max(1, rideCurl.length);
    const peelAll = tRide > 1 && ride >= 2 * step ? Math.asin(Math.min(1, cMean * tRide / ride)) * 180 / Math.PI : NaN; // (a ride shorter than two stretches, or over in a second, has no pace: it closes out)
    const fastSegs = segs.filter((q) => q.e0 >= step && q.e0 < ride).map((q) => q.am);
    const peelFast = fastSegs.length ? Math.min(...fastSegs) : NaN;
    // (and the curl's speed along the wave, what you race in the game: c / tan(alpha), from the overall pace)
    const curlSpeed = isFinite(peelAll) && peelAll > 0.5 ? cMean / Math.tan(peelAll * Math.PI / 180) : NaN;
    out[side] = { refined: !!pe, sharp, peelAll, peelFast, curlSpeed, bandAll: isFinite(peelAll) ? skillBand(peelAll) : '-', xi: xiMed, how: isFinite(xiMed) ? breakType(xiMed) : '-', curl, segs, ride, line: s[s.length - 1], peel: med, band: isFinite(med) ? skillBand(med) : '-', H: Hs.length ? Hs[Math.floor(Hs.length / 2)] : NaN, end, seconds: tRide }; // (the ride's own time, as its length: it included the curl's tail past the ride's end)
  }
  return out;
}
