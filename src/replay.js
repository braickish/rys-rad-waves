// Ride recording and replay (plans/2026-11-23-accounts-and-paid-plans.md, task 2).
//
// A ride is a pure function of (the wave, the sea's seed, the wave's number, the inputs each physics step) (sea.js wave
// addresses, test/determinism.mjs). So a recording is that: the wave's address, the URL options that change the physics,
// and the inputs the sim actually used, step by step (stored only when they change: a keyboard ride is a few hundred
// entries). Replaying feeds them back in and rebuilds every turn, snap and air exactly, so a replay can be re-judged,
// checked, and filmed from any camera.
//
// Checkpoints: every CHECK_EVERY steps the recording keeps the rider's whole state (not just where it is: speed, heading,
// the timers of whatever move it's in). Browsers' Math.sin / exp can differ in the last bit (V8 vs Safari's
// JavaScriptCore), and over a long ride that can grow; a replay snaps the rider back onto each checkpoint (no visible jump
// at that size), and reports how far it had drifted, which a score check can compare with a tolerance.
//
// The sea isn't checkpointed: it doesn't depend on the rider, so it's rebuilt from the address and stepped the same.

export const REPLAY_VERSION = 1;
// Bump when a physics change would make old recordings play differently (they still play: checkpoints keep them on track,
// but the drift shows and a score check would flag them).
export const SIM_VERSION = 101; // (101: 2026-12-08, a deep takeoff's curl still from the start (wave.js startRide: PEEL_SPEED 0 until the peak breaks; it read the full peel until the first step); standing up from still the rush up the face carries you only with your speed (rider.js r.standUp: you rose ~0.4 m before the drop); 100: 2026-12-08, a takeoff's height (peak, deep) by real height up the face, bottom to crest (rider.js tAtHeight; was along the face's curve: deep's 0.75 stood at 0.88); 99: 2026-12-08, the deep takeoff lower and later: 0.75 up the face (was 0.85), 1.3 s before the peak breaks (was 1.8); 98: 2026-12-08, the deep takeoff 1.8 s before the peak breaks (wave.js TAKEOFF_LEAD, was 0.8), starting back by your drift over it (rider.js leadDrift, a ghost rider) so you're at the lip's far end when it throws; 97: 2026-12-08, standing up still against the wave (rider.js STANDUP_SPEED 0, no minSpeed floor until you first reach it; was 2.5 m/s); the peak's first break by the wave's size (wave.js peakWidth, 1.86 m x sizeK: 3 m on the game's Pipe) and the deep takeoff at its far end (TAKEOFF.deep lipEnd; was xs -7.7 at any size); 96: 2026-12-08, the drop, every wave: you stand up at paddling speed (rider.js PADDLE_SPEED 2.5 m/s, was 1.0x the peel), gravity at the slope under the board (was the face's steepest angle heading down from high up), and one board drag on drops (dropTerminal 12 m/s; was per wave: 17, 22 the gun, none on the hand-built Pipe): Pipe's drop ~26 mph (was ~29); 95: 2026-12-08, Pipe's deep takeoff from xs -7.7 (was -4.7), the user's call; 94: 2026-12-08, Pipe's deep takeoff from xs -4.7 (was -2): the curl stands still until the peak breaks while you ride down, so you're ~1.5 m behind the lip's edge when it throws (it carried you out ahead of it); 93: 2026-12-08, Pipe's deep takeoff 3 m deeper (rider.js TAKEOFF.deep xs 1 -> -2): behind the near end of the peak's first break, under where the lip throws; 92: 2026-12-08, a Fun closeout: all of the wave past where it closes out breaks at once as the curl gets there, full size, and the curl stops there (wave.js phaseRaw closeAt; was a 3 s stretch, its far part shrinking); 91: 91: 2026-12-08, a Fun ride's ending (the builder's Ending, the reef's own by default): a shoulder holds its shape past the stop (fun.js, was eased to a spilling one: a hump on the shoulder) and backs off once the end has collapsed, the wave ahead lower over 2.5 s (wave.js endBackoff); a closeout gets a stretch past the end breaking all at once (fun.js closeAt); 90: 90: 2026-12-08, built waves: past the ride's end, where Fun slows the curl to a stop, the wall ahead reads as far out as if the curl kept the wave's pace (wave.js approachRatio): it snapped back to steep and widened at once, a wall in the barrel's mouth at Pipe's end; 89: 2026-12-08, drop-in speed back as before on a deep takeoff (no peel-pace boost before the peak breaks, the user's call); 88: 2026-12-07, Pipe: First Reef a ledge (peak 1:5), its ride regenerated; the wall ahead from the reef's own breakers (built.js hk), faded from the ride's end, rounded far out (wave.js ROUND, aheadLift); the deep takeoff 0.8 s before the peak breaks, 3 m of it at once (TAKEOFF_LEAD, PEAK_WIDTH); a collapsing tube fills instead of dragging the face out (shapes.js BURST); the barrel only under the lip (rider.js BARREL_IN); 87: 2026-12-07, a built ride from the peak (Takeoff deep/peak, Pipe): the water behind the start unbroken, the peak peeling the other way too (wave.js peakBoth); 86: 2026-12-07, built waves: the wall ahead of the curl drawn as the incoming wave before its steep bottom stood it up (built.js bk: ~12% lower on Pipe); a ride ending at the reef's ride end holds its last reading (builder loop.js): Pipe's and Queens' rides regenerated (Pipe's last metres 3.7 -> 2.5 m breakers); 85: 2026-12-07, the takeoff (rider.js TAKEOFF): built waves take off as the builder says, shoulder (as before), peak or deep; Pipe deep, at the very top just ahead of the curl as it pitches: a free fall, steered, landed on the angle you steered; 84: 2026-12-07, airs capped in height: up to 1.4 m above the lip as before, above it easing into 2.2 m (rider.js airCapHeight; was up to ~3.5 m), every air incl. the water letting go; flips a little quicker (airFlipRate 5 -> 5.75) to fit the shorter airs; 83: 2026-12-06, the lip's turn or an air: your holding a turn counts as turning (lastTurnInput), and a turn within AIR_GRACE 0.12 s of an air launching takes you back onto the lip, turning (the snap / vertical snap); 82: 2026-12-05, the water lets go: on a face leaning past vertical (a lip's underside) your speed round the curve has to press you into it or you fall off (rider.js RELEASE, startDrop), landing on water facing up below; carrying how you were really moving; 81: 2026-12-05, the face's slope under you taken across the board's footing (rider.js FACE_SPAN, +-0.4 m, a centred chord), not at a point: Haleiwa's wall tucks back in for ~30 cm below the top and vertical snaps jolted through it; 80: 2026-12-05, the flats' edge a cushion, not a wall: from 0.6 of the way out, motion further out eases off to none at the edge (rider.js FLATS_CUSHION); heading straight out, the hardest stop 450-590 m/s^2 -> 26-45; 79: 79: 2026-12-05, the flats, every wave: you ride out at most 1.5x the face's height past its bottom (rider.js FLATS_REACH; was a fixed place on each shape, 1.1-2.9x), the turn's drive fades out across them (none at the edge), and the trough's water draws you back toward the face (FLATS_PULL, half the face's uprush at the edge); 78: 78: 2026-12-05, the longboard's fin pivots reach further out onto the flats (pivotFlats [0.8, 1.2], was [0.33, 0.5]: past the flats' end, so pivots work all the way out), so a tail turn back toward the face from out there pivots (2.0-2.3 s round, now 1.2-1.7 s); 77: 77: 2026-12-04, built waves: the pocket ahead of the curl reaches by time at the curl's pace (half power 0.75 s of curl ahead), not by the wave's height: Queens' was 1.35 m, shorter than the longboard, so hang five pearled just ahead of the curl and hang ten was hard to find (now ~3.7 m); Raglan 3.4 -> ~5.9 m, Haleiwa 4.7 -> ~6.8, Pipe 8.9 -> ~9.2; 76: 76: 2026-12-02, built waves: ahead of a slowing curl the wall's stage never falls away faster along the wave than at the wave's own pace (the end of Pipe's barrel bent out into the tube and sharply back at the mouth); built barrels' back wall foot at the pitching stage moved in line (2.45, was 1.75), so the lower wall no longer bulges into the tube and backs off just before the mouth; 75: 75: 2026-12-02, stepping off at the end quicker (glide 0.5 s, was 0.9; step 0.28 s; in the water you sink at up to 3.4 m/s, was 1.6): in at ~0.8 s, under by ~1.6 s (was ~1.3, ~2.7); jumping off goes off the front, the way you are pointed (it went off the side, back along the line when heading straight in); 74: 2026-12-02, Pipe's end sooner: a 3 m closing section at 0.8 of the pace (was 6 m at 0.4), collapsing at its end once the lip near the mouth is three quarters down (spit ~1.3 s after the barrel's end, was ~3.3 s); you stay in the barrel through the final section until it collapses; after the collapse the mouth turns to a crumbling, spilling face sloping into the shoulder; 73: 2026-12-02, Pipe's end: past the stop the shoulder keeps shrinking and softening over ~40 m (was ~14 m, then level); after the collapse the whitewater tapers into the shoulder across the mouth and the shoulder blend comes back; the collapse sinks the end less (0.2, was 0.35), eased in from the back of its span; the whitewater lift eased off over the last ~5 m to the curl (a crease at the curl, the takeoff); 72: 2026-12-02, the end of a Fun shoulder ride: its barrel's lip stays down behind the slowing curl, the whitewater covering it (it was blended back up toward the backed-off water past the end, a dark wall standing behind the curl); 71: 2026-12-02, the curtain shapes only water breaking past rideEnd; the end's whitewater ridden through; its lift eased off across the end; 70: 2026-12-02, a Fun shoulder ending: the barrel full size and pace to the end, then a 6 m closing section at 0.4 of the pace, a short stop, shrinking only past it; 69: 2026-12-02, the end of a Fun shoulder ride: the curl eases to its stop over 1.5 s of curl, the wave shrinking to half by there; the lip's last metres a curtain arcing down at the mouth until the end collapses, its foam held off; the collapsed end stays slumped; 68: 2026-12-02, built waves: the whitewater behind the curl never rises going back (where a lip lands it dipped, then the bore stood back up: a step), heights lifted to a running max from the back; 67: 2026-12-02, the end of a Fun shoulder ride collapses as the lip at the mouth reaches the water, out to the mouth in ~0.3 s, straight through to the foam (no white hook hanging at the mouth); 66: 2026-12-02, the end of a Fun shoulder ride: the collapsed barrel slumps to ~0.65 of the wave (it stood taller, a white wall rising where the lip had been); 65: 2026-12-02, Fun's shoulder ending keeps the full barrel shape wherever the curl still breaks (it eased to smaller half-barrels there and the lip came back up); 64: 2026-12-02, Fun's shoulder ending: the curl stops at the end of the stretch; once the lip behind it has landed (a vertical curtain at the mouth) the end of the barrel collapses from the inside out and spits at the mouth; the 3 s delay by the wave's base pace; 63: 2026-12-02, Fun's shoulder ending backs off as into a channel: the barrel clean to the end of the stretch, then the curl slowing to a crawl, the breakers to 0.75 then 0.45 of themselves, the countdown waiting for the collapse; 62: 2026-12-02, built waves: a barrel's end collapses only 3 s after the curl has passed (BARREL_END.delay: time to get out); the spit only from heavy barrels (xi 1.9-2.1+, a steep reef) collapsing toward an open mouth; 61: 2026-12-02, Fun built rides end cleanly as the builder has them end (fun.js step 10): a shoulder opening into a soft crumble over the last ~2.5 s of curl and as much again added, or a last closing section; the countdown says which; 60: 2026-12-02, Pipe from a channel inside its reef: it barrels to the end and backs off ~42 m off the beach, no closing section (~90 m ride, was ~130); 59: 2026-12-02, the longboard as a board on any wave (src/boards.js): its speeds by the curl, its turns by the arc (Queens: ~13-29% slower from the middle, the tail 25%), ?board= in free surf; 58: 2026-12-02, built waves: no face lips that would have broken before the wave did (a block of white over the takeoff for the first second); 57: 2026-12-01, rail drive on built waves (was ?rail): the water's uprush carries you and your descent through it drives you, no tube carry; Pipe x2.4 (was x2.6); 56: 2026-12-01, no floater in the barrel (climbing in the tube popped you onto the "foam" behind the curl and carried you along whichever way the board pointed); 55: 2026-12-01, built barrels: the rideable top and the lip grabbing you by real height in the barrel's own shape (rider.js builtTubeLine; was the hand-built Pipe's fixed place along the curve and 62% of it); the water's lift in the tube falls with height as on the open face; 54: 2026-12-01, Pipe x2.6 (~5.7 m breakers, was x1.6); 53: 2026-12-01, Pipe from the builder: the left off First Reef on its Pipeline reef (blocks.js PIPELINE), the whole ride, ~3.5 m breakers (was ~5.9); 52: 2026-12-01, Queens from the builder: the right off its Queens reef (blocks.js QUEENS, fitted to the Waikiki lidar), the whole ride, ridden on the longboard as before; 51: 2026-12-01, Raglan the whole ride, Whale Bay to Manu Bay point (was the builder's loop on it); 50: 2026-12-01, Raglan from the builder: the left off its Raglan coast (blocks.js RAGLAN, Whale Bay to Manu Bay point), looped, at the coast's size (~2.4 m breakers, was ~3.5); 49: 2026-12-01, built waves: a barrel end's ball of whitewater stands taller, not wider (wave.js ballFor; its foot no longer juts out across the flats where a barrel turns into a section); 48: 2026-12-01, built waves: the builder's profile joined by a monotone cubic, not straight lines (no crease in the water where the shape turns from barrel to section); a barrel's end smoothed along the reef and eased in the tube it lost; 47: 2026-12-01, Haleiwa x1.085 (the face ~12.9 ft at the curl; x1.25 was a little too big); 46: 2026-12-01, Haleiwa x1.25 (the face ~15 ft at the curl, the speeds by sqrt); 45: 2026-11-30, built waves: a barrel collapses into whitewater over its lip's fall time (wave.js collapsePhase; Haleiwa's took ~0.25 s, an edge from the wave out across the flats); the whitewater keyframes keep the barrel's far flats (shapes.js boreKF); the far flats pushed out softly (runOut); 44: 2026-11-30, spins in the air turn about straight up (was the face's normal at the lip); 43: 2026-11-30, the flips the other way round: Down a backflip, Up a front flip; 42: 2026-11-30, Up/Down in the air flip you end over end, landed within ~40 deg of whole flips; Left/Right alone spin; 41: 2026-11-30, the rider moves up and down the face by real distance (no lurch where the curve's spacing jumps near the foot); a face lip's bulge shrinks at its ends rather than its depth narrowing (no cliff along the wave); whitewater beside a shoulder: a spot counts as one as far as it stands unbroken, the stage weighted between candidates (no one-frame flicker at the curl); 40: 2026-11-30, built waves: where a barrel ends along the reef it collapses into a ball of whitewater (wave.js BARREL_END: its stages jump ahead once the curl passes, the water drawn bigger as the lip comes down) and spits you out rather than pinching you; 39: 2026-11-30, a crumble ahead of the curl (foam at the top, clean again within 8 m) met steeply (45 deg+, or so in the last 0.35 s) is a lip: turning, the clean lip's snaps; not turning, an air if fast enough, else a floater; diagonal, a floater; full sections unchanged; 38: 2026-11-30, built waves: the wall ahead held at a stage found on the blended shape (no sag where a barrel hands over to a section), measured to the top of the water; Fun keeps the incoming wave's height where it tames the breakers (no bump just ahead of Haleiwa's curl); 37: 2026-11-30, airs on built waves: the nose test and the drift off the face in proportion to the wave (below Raglan's size), checked against the open face's top; no air from under a barrel section's throwing lip; 36: 2026-11-30, no forced turn at the top off a floater (you hold your heading until you steer); a face lip's bulge smoother (softer edges, wider ends); 35: 2026-11-30, built waves (v2): the wall ahead of the curl as tall as the builder's height model has the wave on its way in (wave.js approachRatio), backing off past the end of the stretch; Haleiwa's ride regenerated; 34: 2026-11-30, built waves: the water under a face lip bulges out 3-6 inches, ridden as drawn (wave.js faceLipBulge in surface and slice); its drag 0.25; 33: 2026-11-30, built waves: past the end of the stretch every value holds its last reading (the curl no longer stops and lurches at Haleiwa's end); face lips keep coming down the face to the bottom; 32: 2026-11-30, built waves (v2): face lips, pieces of the upper face breaking out a little ahead of the curl, a check to ride through (wave.js faceLipAt); 31: 2026-11-30, built waves (v2): the face steeper or softer within its shape by how hard the reef breaks there (wave.js leanAt); the breaker a little taller on a steep bottom (loop.js breakerK), Haleiwa's ride regenerated; 30: 2026-11-30, the builder hands over its wave every 4 m (was 10 m), with how hard it breaks and the reef step at each spot; Haleiwa's ride regenerated from it; 29: 2026-11-30, built waves: whitewater beside a shoulder that breaks late blends toward its stage, no step between them; 28: 2026-11-29, built waves: the shoulder ahead tapers gradually (eased to the swell over 100 m, gone over 60-240 m), the broken wave behind goes through its stages half as fast once the lip has landed; 27: 2026-11-29, the layback snap only with ?layback; 26: 2026-11-29, the layback snap carries round to point back toward the curl, frontside only; airs launch as the nose clears the lip; 25: 2026-11-29, the gouge is a layback snap: the fins hold longer, it swings no faster than a slash; 24: 2026-11-29, the gouge: a slash started mid-face in the pocket; 23: 2026-11-29, a revert swings the nose down the face; 22: 2026-11-29, Raglan 17 mph (was 18.6), Fun's pace with it and its top 1.4x the pace (was 1.6x); 21: 2026-11-29, the whitewater takes you once you're 35 m behind the curl (was 25); 20: 2026-11-29, stepping or jumping off at the end you sink all the way under; 19: 2026-11-29, Fun: closeouts become closing sections, every face pushes as a wall does; 18: 2026-11-29, closing sections: pull into the closeout barrel or float over it, carried through; 17: 2026-11-28, the end of the wave on a countdown, three ways out; 16: 2026-11-28, a built wave ages each spot by the time since it broke, everywhere (sections no longer race through their stages); 15: 2026-11-28, kicking out over the back of a backing-off shoulder ends the ride; 2: 2026-11-24, the tube holds its speed at any depth; 3: 2026-11-25, turn drive from the wave rules; 4: 2026-11-25, no shelf on the flats behind a collapsing tube; 5: 2026-11-25, the vertical snap; 6: 2026-11-25, the flats a fixed floor at sea level; 7: 2026-11-25, bottom turns off the flats and young whitewater by the wave rules; 8: 2026-11-25, the flats' floor as a whole-shape offset; 9: 2026-11-25, vertical snap conditions by wave rules; 10: 2026-11-26, no slingshot out of a bottom turn; 11: 2026-11-26, turn drive fades past the curl's speed; 12: 2026-11-26, whitewater pace from the curl, a gentler pull; 13: 2026-11-26, whitewater: 4 s to take you, no slowing until 0.5 s old; 14: 2026-11-26, pocket behind the curl by whitewater age, floater speed by the turn rules)
export const CHECK_EVERY = 120; // steps (1 s at 1/120 s)

// meta: { wave (id), built (a built break's payload, or null), seed, n, params ({ size, map, moveaccel, nosea, ridet, layback } when set) }
export function createRecording(meta) {
  return { v: REPLAY_VERSION, sim: SIM_VERSION, step: 1 / 120, ...meta, steps: 0, inputs: [], checks: [], result: null, _last: '' };
}

// Call once per physics step, before stepRider, with the input that step will use and the rider as it is.
export function recordStep(rec, input, rider) {
  if (rec.steps % CHECK_EVERY === 0) rec.checks.push([rec.steps, snapshot(rider)]);
  const inp = compactInput(input), key = JSON.stringify(inp);
  if (key !== rec._last) { rec.inputs.push([rec.steps, inp]); rec._last = key; }
  rec.steps++;
}

// result: { score (the arcade points), judged ({ score, judges } or null), judge ({ seed, seen } the sheet was scored
// with), mode, reason, time }
export function finishRecording(rec, rider, result) {
  rec.checks.push([rec.steps, snapshot(rider)]); // (the end, so a replay can say it ended where the ride did)
  rec.result = result;
  return rec;
}

// To a file and back. JSON, with non-finite numbers kept (the rider uses -Infinity for "never", which JSON would turn into
// null).
export function encodeRecording(rec) {
  const { _last, ...out } = rec;
  return JSON.stringify(out, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? { '#': String(v) } : v));
}
export function decodeRecording(text) {
  const rec = JSON.parse(text, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) && typeof v['#'] === 'string' && Object.keys(v).length === 1 ? Number(v['#']) : v));
  if (rec.v !== REPLAY_VERSION) throw new Error(`replay version ${rec.v}, this game reads ${REPLAY_VERSION}`);
  // (a file that isn't a whole ride: say so, instead of failing part way through playing it)
  if (!(rec.steps > 0) || !Array.isArray(rec.inputs) || !rec.inputs.length || !Array.isArray(rec.checks) || !rec.checks.length || typeof rec.wave !== 'string') {
    throw new Error("that isn't a whole ride");
  }
  return rec;
}

// Playback. Each step: playerStep(p, rider) before stepRider gives the input and, on a checkpoint step, measures the drift
// and puts the rider back on the recording. p.drift: the largest gap found (m / m/s / rad, whichever was biggest).
export function createPlayer(rec) {
  return { rec, step: 0, ii: 0, ci: 0, input: {}, drift: 0, snaps: 0, done: false };
}
export function playerStep(p, rider) {
  const { rec } = p;
  const c = rec.checks[p.ci];
  if (c && c[0] === p.step) {
    p.ci++;
    if (p.step < rec.steps) { // (the last checkpoint is the end: compared in playerEnd, not snapped to)
      p.drift = Math.max(p.drift, gap(rider, c[1]));
      restore(rider, c[1]);
      if (p.step > 0) p.snaps++;
    }
  }
  while (p.ii < rec.inputs.length && rec.inputs[p.ii][0] <= p.step) { p.input = rec.inputs[p.ii][1]; p.ii++; }
  p.step++;
  if (p.step >= rec.steps) p.done = true;
  return { ...p.input, aim: p.input.aim && p.input.aim.slice() };
}
// After the last step: how far the replay ended from where the ride did.
export function playerEnd(p, rider) {
  const end = p.rec.checks[p.rec.checks.length - 1];
  const g = end && end[0] === p.rec.steps ? gap(rider, end[1]) : Infinity;
  p.drift = Math.max(p.drift, g);
  return { endGap: g, drift: p.drift, sameEnd: g === 0, steps: p.step };
}

// ---- internals ----
// The input as the sim reads it: only what's set (a held key, a non-zero value), numbers exactly as used.
function compactInput(input) {
  const o = {};
  for (const k of Object.keys(input || {})) {
    const v = input[k];
    if (v === undefined || v === null || v === false || v === 0) continue;
    o[k] = Array.isArray(v) ? v.slice() : v;
  }
  return o;
}
// The rider's whole state, as plain data (events are this step's only and are rebuilt each step).
export function snapshot(r) {
  const o = {};
  for (const k of Object.keys(r)) if (k !== 'events') o[k] = clone(r[k]);
  return o;
}
function restore(r, snap) {
  for (const k of Object.keys(r)) if (k !== 'events' && !(k in snap)) delete r[k];
  for (const k of Object.keys(snap)) r[k] = clone(snap[k]);
}
function clone(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(clone);
  if (ArrayBuffer.isView(v)) return Array.from(v);
  const o = {}; for (const k of Object.keys(v)) o[k] = clone(v[k]); return o;
}
// The largest difference in where the rider is and how it's moving.
function gap(r, s) {
  let g = 0;
  const d = (a, b) => { if (a === b) return; g = Math.max(g, typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) : Infinity); };
  d(r.mode, s.mode); d(r.xs, s.xs); d(r.t, s.t); d(r.speed, s.speed); d(r.phi, s.phi);
  for (let i = 0; i < 3; i++) { d(r.pos[i], s.pos[i]); d(r.vel[i], s.vel[i]); }
  return g;
}
