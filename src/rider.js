// Surfer control: an arcade model designed for feel, using the wave's shape
// for position and looks. Pure JS (no DOM, no GPU) so it can be tested in node.
//
// State on the face: xs (distance ahead of the curl, in the peel frame), t
// (surface coordinate: smaller = higher on the face), a board speed S
// (relative to the water) and a direction phi (0 = straight down the line,
// +pi/2 = straight up the face, pi = back toward the curl).
//
// Speed:
//  - The pocket feeds you toward a fast cruising speed, faster the higher
//    you are on the face. Out on the shoulder, on flat water, or in the foam
//    the wave bleeds you down instead. So speed lives in the pocket.
//  - Dropping down the face pays a lot; climbing costs only a little, so
//    getting high on the wave is easy and every drop is a burst.
//  - Pumping adds speed on the face, more on the drop.
// Moves (quick board pivots; none of them add speed by themselves):
//  - Turning at the lip: snap / off the lip / top turn, pivoting you to point
//    straight down from the lip. Not turning: up and over the back (or an
//    air if you're fast enough).
//  - Into the whitewater heading down the line: floater.
//  - Turning back into the whitewater, high, turning as you hit: rebound.
//    Sit in the foam too long and it takes you.

import { withBoard } from './boards.js';
import { BOARDS } from './mesh.js';
import { waveById } from './waves/index.js';
import { SIZE, xiAt, setMix, peakWidth, TAKEOFF_PADDLE, stepRide, stepSections, rideThroughEnd, surface, slice, phaseAt, verticalHits, segmentHit, PEEL_SPEED, WAVE_SPEED, NP, WAVE, setWave, SCALE, controlPoints, crPoint, SHAPE, SHAPES, withShape, RIDE, RIDGE, endCountdown, sectionGrace, sectionRules, breaksAt, holdPeel, tubeAt, waveEnd, faceLipAt, FACE_LIP, barrelEndLeadMax, barrelEnd, waveDir, shapeSet, shapeU } from './wave.js';

export const G = 9.8;
// The rider's and board's settings. Wave-specific settings (pocket speeds,
// zones, face limits, airs...) come from the active wave's `tune` and are
// merged in by useWave().
const RIDER_TUNE = {
  feed: 2.0, // how fast the pocket brings you up to speed (1/s)
  heightSpeed: [0.45, 0.75], // the pocket's cruising speed scales with height on the face: base + slope x height (0 bottom, 1 top); per wave
  shoulderReach: 0, // the pocket's speed (and the water flowing up the face) carries this much further out toward the shoulder before it fades (m); per wave
  bleed: 0.9, // how fast extra speed fades / you bog down (1/s)
  climb: 6, // speed lost per second pointing straight up it (m/s^2)
  pump: 4, // m/s^2 while pumping on the face (full on the drop, less otherwise)
  turn: 5.2, // fastest turn rate (rad/s)
  // Shuffling the feet on a shortboard (waves with `shuffle`, 2026-11-18, the user's design): Up/Down move the
  // feet one spot between the middle (0, the normal stance) and forward (1), subtly, in `shuffleTime`. (There was a back spot,
  // -1; dropped 2026-12-11, the user: back from the middle is the stall, one press.)
  // Back: sharper turns (radius x`backRadius`, turn limit x`backTurn`), slightly more pivot (`backPivot` of the
  // turn rate stops depending on speed, and turning scrubs `backScrub` of your speed per radian), slightly slower
  // (cruising x`backSpeed`). Forward: helps you accelerate (picks up speed x`fwdFeed`, acceleration cap x`fwdAccel`,
  // cruising x`fwdSpeed`) and turns more rail to rail (radius x`fwdRadius`, turn limit x`fwdTurn`).
  shuffleTime: 0.2,
  stallTime: 0.5, stallScrub: 5, stallHold: 0.5, handSteep: 45, handHeading: [0.15, -0.55], handAuto: { heading: [0.15, -0.17], quiet: 0.4, scrub: 2.5, hold: 0.85, deep: 0.4 }, // (sin of the board's angle up the face: ~9 deg up to ~33 deg down) // (a stall on a face at least this steep (deg), or in the tube, is a hand in the face) // (the stall: back again from all the way back; ~11 mph/s scrubbed, the pocket's pull halved)
  backRadius: 0.9, backTurn: 1.1, backPivot: 0.05, backScrub: 0.03, backSpeed: 0.95,
  fwdFeed: 1.25, fwdAccel: 1.15, fwdSpeed: 1.04, fwdRadius: 1.15, fwdTurn: 0.9,
  hardAfter: [0.25, 0.6], // hold a turn this long (s) and you lean into it harder ...
  hardRate: 1.25, // ... a faster top turn rate ...
  hardRadius: 0.7, // ... and a tighter arc
  snapRate: 13,
  checkTurn: 1.3, checkExit: 0.35, checkRate: 4.5, // check turn (where a wave doesn't allow snaps): up to ~75 deg, ending <= ~20 deg down, about a third of a snap's speed
  moveCalm: 0.95,
  moveEase: 0, // after a move (and its calm), speed can build again gradually over this long (s), not all at once; per wave (Raglan)
  moveScrub: { roundhouse: 0.03, slash: 0.25, snap: 0.08, check: 0.05, reentry: 0.08, topTurn: 0.04, lip180: 0.1, floater: 0.05, rebound: 0.1, rebound180: 0.1, revert: 0.05, land: 0.05 }, // speed each move costs // no speeding up for this long after a move (s); 0 = off (?moveaccel)
  fakieTime: 0.7, // after landing backwards, ride it this long (s) ...
  fakieSpinRate: 18, // ... then the board spins back round this fast (rad/s)
  // Rebound (the user, 2026-12-09: no taking over the turn; the whitewater kills your speed toward it and pushes you back the
  // other way): your speed along the wave toward the whitewater goes to none and on to `reboundBack` of it the other way, in
  // `reboundTime` s at a steady push; your speed up or down the face, and your steering, as ever. (2026-12-10, the user: stop
  // your way into the whitewater sooner, so you don't fade as far into it, and send you back more: 0.3 s and 0.6 were ~6 m on
  // into it hitting at 26 mph and 12 mph back out (Raglan); now ~1.5 m and ~20 mph)
  reboundTime: 0.15, reboundBack: 0.85,
  // Rebounds (and the rebound 180) only this far up the face (of its height where you are, bottom 0, top 1): lower, down at the
  // bottom or on the flats, there's no real whitewater to hit off, only the soup spread out behind, and hitting it just slows
  // you (the user, 2026-12-20). Its edge comes ~40-60% down the face just behind the curl. 0.15: the user, 2026-12-20 (was 0.3).
  reboundMinFace: 0.15,
  // Rebound 180, and the 180 off the top (lip180; was its own quick controlled pivot at 14 rad/s, the user, 2026-12-10: match the
  // rebound's): the fins release and the board spins round through the top this fast (rad/s; was 12, the user: slower), its
  // nose turning while your line doesn't; your way into the whitewater goes to none in `spinStop` s; the fins catch at
  // the end (slashGrip) and the pocket builds your speed back up.
  rebound180Rate: 5, spinStop: 0.25,
  // The 180 off the top only (not the rebound 180, which the user likes as it is, 2026-12-19): stopped dead on the face, the
  // curl ran on past you at the wave's peel (~4 m on Raglan in the 0.65 s spin, ~16 m behind it 2.5 s on, buried in the foam).
  // Instead you slide back toward the whitewater at `lip180Slide` of the curl's pace while the fins are out (0: you stay with
  // the curl; 1: stopped dead, as before; the user: "slide a bit back, just not as far"), come out at `lip180Exit` rad, down
  // and toward the shoulder as the rebound 180 does (was straight down), going on at the pace the slide carried you (not from a
  // standstill: 0 mph to ~10 mph took 1.5 s, the curl long gone), and the foam can't slow you coming out (r.boost).
  lip180Slide: 0.3, lip180Exit: -0.6,
  // ... and its spin isn't one steady rate (the user, 2026-12-19: faster, and "you throw, so there's a quick turn and then it
  // releases and then you slide and then it snaps and spins around towards the end a little bit faster when the fins hold
  // again"): `throw` rad/s at the start, easing to `slide` once the board has come round `ease` rad, then back up to `snap`
  // over the last `ease` rad as the fins catch. ~0.5 s for the ~230 deg (was a steady rebound180Rate, 5 rad/s: ~0.8 s).
  // A bit faster (the user, 2026-12-25): each rate x1.25 (was 14, 7, 12), ~0.4 s for the ~230 deg (was ~0.5 s).
  lip180Spin: { throw: 17.5, slide: 8.75, snap: 15, ease: 0.9 },
  // ... thrown where the face is steep, not up on top (the user, 2026-12-19): at least `h` of the way up the face, where it's at
  // least `deg` steep under you. Every wave's top ~18% (the snap zone) rounds over from ~45 deg to flat; the steep band is just
  // below it (~55-60 deg on the point, reef and Tunas, 75-90 on Queens, Haleiwa, Hazards). Turned toward the whitewater up on the
  // rounded top it's a cutback off the top.
  lip180Face: { h: 0.75, deg: 35 }, // (the user, 2026-12-19, twice: "a bit higher"; 60% up and 45 deg, then 70% and 40: now from 75% up, on up to ~86% where the face is still 35 deg)
  // ... and not where the wave is barreling (the user, 2026-12-19: "not allow it on a barreling wave"): none where it barrels
  // where you are (tubeAt), so none on Tunas, little on the reef (Pipe), none in Haleiwa's barrel sections.
  // ... and only off a fresh swipe toward the whitewater (the user, 2026-12-19, calling it the pocket 180: "only allow [it] if you
  // do a new swipe toward the whitewater - that way it doesn't activate when you are just turning hard to prepare for a snap"):
  // the turn toward it started (from none, or the other way) within this long (s); held on from the bottom turn, it's a turn.
  lip180Fresh: 0.3,
  minTurn: 1.6, // slowest turn rate, so you can always turn (rad/s)
  rTop: 1.3, // turn radius up near the top of the face: snappy (m)
  rBottom: 4.8, // turn radius at the bottom: a long rail-to-rail arc (m)
  bottomDrive: 8.0, // speed gained per radian of bottom turn, nose coming up (m/s)
  bottomCarveRadius: 1.15, // a bottom turn started pointing down: fully committed at once, a slightly wider arc ...
  bottomCarveDrive: 1.6, // ... that builds more speed
  bottomEase: 0.45, // ... and eases off coming back to the face: its turn rate / (1 + this) by the time the nose is well up or you've climbed (`bottomTurnUp`)
  topDrive: 1.6,
  maxAccel: 10, // speed never builds faster than this when slow (m/s^2, ~22 mph per second) ...
  maxAccelFast: 0.3,
  accelTaper: [7, 14], // ... between these speeds (m/s, ~16 -> 31 mph)
  driveSmooth: 0.2, // turn drive builds in over about this long (s), no jumps
  // Wave rules (the user, 2026-11-25): settings that come from what the wave is like where you are, not from numbers set
  // per wave, so a wave built from any reef design rides right. Read live (waveRules): the curl's speed (smoothed over
  // `curlSmooth` s) and the face's steepness at your spot along the wave (its steepest open-face angle, bottom to lip).
  // Turn drive's speed limit (m/s^2): `driveAccel` on a wave like Raglan (curl `curlRef` m/s, face `steepRef` deg),
  // scaled by the square root of the curl's speed times the face's slope: a faster curl needs more drive to keep up
  // with it, a steeper face gives more (sin: gravity's pull down it). (Square roots: straight ratios gave Trestles'
  // racing sections 3x Raglan's gain and cut its gentle ~30 deg walls well below the old limit.) Each within its range.
  // (the user, 2026-12-13: more bottom-turn drive, 8 from 6.5: the limit clipped 25-50% of a steep wave's turn; Raglan's
  // limit ~5.9 m/s^2, still under gravity's pull down its 40 deg face, ~6.3; `driveOverCurl` still caps the top speed)
  driveAccel: 8.0, curlRef: 8.3, steepRef: 40, curlSmooth: 2.0, driveCurlK: [0.8, 1.25], driveSteepK: [0.75, 1.15],
  // Coming up the face out of a bottom turn, speed can build this much faster than the general limit (maxAccel), so
  // the turn's drive comes through instead of being clipped (2026-11-25, the user: more drive off the bottom turn).
  carveAccel: 0.3,
  // Turns stop adding speed once you're already well past the curl's speed (a wave rule, the user's idea, 2026-11-26: held
  // on and on, a bottom turn kept accelerating): full drive up to `driveOverCurl[0]` x the curl's speed, none by
  // `driveOverCurl[1]` x. Holding a turn never costs speed; it just stops gaining. (The curl's speed smoothed, within
  // `overCurlRange` x Raglan's: Trestles' curl creeps between breaks and read as ~12 mph choked its drive from ~15 mph.
  // Raglan full to ~24 mph, none by ~35.) Replaces the per-wave `driveRefSpeed`.
  driveOverCurl: [1.3, 1.9], overCurlRange: [0.8, 1.6],
  // Whitewater's drag on your speed builds with its age (a wave rule, the user, 2026-11-25: speed dropped off too fast
  // behind the curl): water that broke under `foamAge[0]` s ago is still moving with the wave and doesn't slow you;
  // its full drag by `foamAge[1]` s. By time, not distance, so a faster curl leaves a longer stretch of young water.
  foamAge: [0.5, 1.3], // (the user, 2026-11-26: no slowing at all until it's 0.5 s old; was 0.2-1.0)
  // Sitting in the whitewater takes you after `foamLimit` s (floating on it, climbing it or just out of a move doesn't
  // count; on a longboard from the middle, twice as long). One rule for every wave (the user, 2026-11-26: 4 s; it was
  // 1 s on Raglan and the waves built on it, 1.4 s on Queens).
  foamLimit: 4.0,
  // Further behind the curl than `behindLimit` m, the whitewater has you whatever you're doing (a section the curl ran through
  // leaves you further back for a moment: x `sectionFoam`). The user, 2026-11-29: a bit more grace (was 25 m).
  behindLimit: 30, // (the user, 2026-12-09: 50 too far, 30; was 35)
  // A free floater's speed (a wave rule, the user, 2026-11-26: the floater should get the bottom turn's speed model):
  // `floaterGain` x what the drop from where you got onto the foam is worth, sqrt(2 g height above the trough), eased in;
  // paid within the turn drive's limit (`driveCap`) and fading past the curl's speed (`driveOverCurl`), as a turn's
  // drive is. A floater high on a big wave pays more. (Raglan ~0.9 m/s, ~2 mph, as the per-wave `floaterBoost` was.)
  floaterGain: 0.26, // (the user, 2026-12-09: a bit more, was 0.13)
  // ... and the speed it pulls you toward is the whitewater's own pace, `foamOfCurl` x the curl's speed (the smoothed one,
  // within `overCurlRange` x Raglan's), not a fixed crawl: Raglan ~14 mph, Queens ~11, Pipe ~19 (the user, 2026-11-26:
  // lessen how quickly speed drops off in the whitewater). It only ever slows you (on the flats the cruise is lower and
  // stays). And it pulls more gently than the rest of the wave bleeds: `foamBleedK` x `bleed`. Replaces per-wave `vFoam`.
  foamOfCurl: 0.75, foamBleedK: 0.5,
  turnWindow: 0.08, // steering this recently when you reach the lip = a turn off the top; otherwise an air
  lipExit: 1.2, // moves off the lip point you this far below the line (rad, ~70 deg)
  foamExit: 0.6, // ... but out of the whitewater, shallower (down and forward, ~35 deg) // speed gained per radian of carving up near the top of the pocket (m/s)
  comboWindow: 1.6, // seconds after a bottom turn that a move counts as a combo
  moveGap: 1.0, // at least this long between moves (s), so they don't stack
  // Airs need you to be coming up the face (the user, 2026-11-22: off a floater at the lip you launched, but with no
  // upward motion there's no way you would): rising at least `airMinRise` m/s (measured, not where the nose points), and
  // at least `airMoveGap` s since you were last in a move (floater, snap, slash...). Otherwise you stay on the top.
  airMinRise: 1.0, airMoveGap: 0.5,
  noseAhead: 0.9, // (the nose is about this far ahead of the board's middle, m: an air launches once it's over the lip)
  airPop: 5.0, // upward speed off the lip for an air (m/s)
  // How high an air can go, m above the lip (the user, 2026-12-07: airs going unrealistically high; up to ~3.5 m above
  // ~2.4 m waves). Heights up to `airCapKnee` are as they were; above it they ease into `airCapHeight` (airCapped). Every
  // air: a pop off the lip, the old fixed pops and the water letting go of a steep face.
  airCapKnee: 1.4, airCapHeight: 2.2,
  airDrift: -1.5, // in the air the wave carries you along: you never drift back faster than this (m/s)
  softMax: 14.5, // above this (~32 mph) extra speed bleeds off quickly ...
  overBleed: 1.6, // ... at this rate (1/s)
  minSpeed: 2, maxSpeed: 17.5, // hard cap ~39 mph
  // Slash: turn to the surfer's right mid-face in the pocket (or anywhere in
  // the barrel) and the fins release: the tail slides out and the board comes
  // round much sharper for a moment, then grips again. No speed added.
  // Slash: on the way up out of a bottom turn, start the Right turn early,
  // still down in the flats or at the very bottom, and the fins release: the
  // board swings round sideways while you carry on up the face (the tail
  // sliding), then the fins grip and you go where the board points. Start the
  // Right turn any higher and it's an ordinary turn (a snap up at the lip).
  slashLow: 0.2, // start the Right turn below this height on the face (the flats count) ...
  slashClimb: 0.3, // ... with the nose up the face (sin of angle, ~17 deg) ...
  slashDropAngle: 0.45, // ... out of a real bottom turn: pointing at least this steeply down (sin, ~27 deg) ...
  slashDropRecent: 1.2, // ... low on the face (below slashDropLow) within this long before (s)
  slashDropLow: 0.3,
  slashWindow: 0.15, // ... the turn having started this recently (s)
  slashPocket: 0.15, // not out on the shoulder (pocket power)
  slashMinSpeed: 5, // m/s
  slashHold: 0.15, // the fins hold this long into the turn (a normal carve) before they release (s); let go before and it's just a turn
  slashSpin: 5, // how fast the board swings round on the slide (rad/s) ...
  slashSlideMax: 1.0, // ... up to this far ahead of where you're going (rad, ~57 deg) ...
  slashTime: 0.45, // ... for up to this long after the release while you hold the turn (s)
  slashEnd: 1.05, // the board stops swinging once it points this far down the face (rad, ~60 deg)
  slashFollow: 0.25, // while it slides, your line swings round this fraction as fast as the board, so you don't carry on up as far
  slashGrip: 9, // then the fins grip and your line swings round to the board this fast (rad/s)
  slashCarve: 0.5, // how much your own carve keeps turning you while it slides (1 = all of it)
  slashDrag: 3.2, // while the board is sideways it scrubs speed (1/s, at fully sideways), so you don't carry on up as far and stay nearer the pocket
  // In the barrel a slash is a smaller, scrubbier slide: it turns about half as
  // far and scrubs harder (these override the settings above in the tube).
  slashTube: { slashSpin: 4, slashSlideMax: 0.35, slashFollow: 0.4, slashCarve: 0.3, slashDrag: 7.0, scrub: 0.35, lift: 0.35,
    // easier to start in the barrel (2026-11-17, the user): a smaller, shallower drop counts, from
    // higher up, with longer to start the Right turn and less nose-up needed (turning's damped in there)
    slashClimb: 0.15, slashLow: 0.45, slashDropLow: 0.45, slashDropAngle: 0.35, slashDropRecent: 1.6, slashWindow: 0.2 }, // (scrub: up-front speed cost in the barrel; lift: the water lifts you only this much while the board is sideways, it digs in)
  // Layback snap (steep-slash-1..6 in the user's reference images, 2026-11-29; first built as a "gouge", the user: it's a
  // layback snap): the slash a little higher, in the pocket. Out of the same real bottom turn, start the Right turn mid-face
  // (from `laybackLow` up to the snap zone, where it's a snap) in the pocket (pocket power over `laybackPocket`, so it
  // scales with each wave's curl): the fins hold for longer than a slash's (`laybackHold`), then release on the
  // steep part of the wave and the board swings round harder and further than a slash, throwing a big fan, then grips and
  // you come down the face. Not on a longboard, not in the barrel (that's the barrel slash).
  laybackLow: 0.22, laybackPocket: 0.35, laybackDropRecent: 1.6, laybackHold: 0.26,
  // (a rule, not its own numbers: the layback is the wave's own slash scaled by these, so a wave with a tamer slash, Pipe,
  // gets a tamer one; it swings round no faster than a slash (the user: a little slower while still hard, the fins holding
  // first) but further and for longer; about what a snap costs in speed; `laybackScrub` x the slash's up-front scrub)
  layback: { slashSpin: 1, slashSlideMax: 1.3, slashTime: 3, slashEnd: 2.4, slashFollow: 2.5, slashCarve: 0.7, slashDrag: 0.4, lift: 0.35 },
  laybackScrub: 0.67,
  // Snap / off the lip / re-entry (turning away from the whitewater at the
  // lip): you stay on the lip, your line running along it, while the fins
  // release and the board swings round in place, scrubbing speed; then the
  // fins grip (slashGrip) and you ride back down.
  lipSnapSwing: 11, // how fast the board swings round on the lip (rad/s)
  snapZone: 3.0, // climbing with the nose well up (snapUp), start the Right turn this close below the top (t) and the snap starts right there
  snapUp: 0.7, // (sin of angle, ~45 deg)
  snapLine: 2.6, // the snap holds you at least this far below the top (t), where the face is steep (~45 deg on the point), so the board stands up with its deck showing
  snapStandRate: 20, // first the board comes round to point straight up the face (rad/s), then it spins down to the right
  lipSnapDrag: 1.4, // speed scrubbed while it swings and grips (1/s)
  // Vertical snap (vertical-snap-1..5 in braickish/reference-images; the user, 2026-11-25): coming up nearly straight up
  // the face, the board goes up over the lip (tail in it, nose out over it), swings round ~180 deg and comes back down
  // pointing at the beach, throwing a big fan of spray. A wave rule, read live where you are: on a really steep face
  // (faceSteepness at least `vertSnapSteep` deg: Pipe) anywhere outside the tube; on a gentler wave only at the curl
  // (`curlAhead` / `curlBehind`, below). Never into older whitewater, from inside the barrel, or on a longboard; any
  // snap from there instead of a check turn (Pipe's pocket). Otherwise it's the ordinary snap.
  vertSnapUp: 0.9, // climbing at least this steeply (sin of the heading up the face: ~64 deg) at some point in the last 0.35 s
  vertSnapSteep: 48,
  // At the curl, by time (a wave rule, the user, 2026-11-25): from `curlAhead` s before the water there breaks to
  // `curlBehind` s after (young whitewater still moving with the wave: `foamAge`'s start). By time, so it scales with the
  // curl's speed: Raglan ~2.5 m ahead to ~1.7 m behind. Vertical snaps on gentler waves, and how far into the breaking
  // lip any snap reaches (waves with `snapIntoLip`), go by it.
  curlAhead: 0.3, curlBehind: 0.2,
  // Foam at the top ahead of the curl (the user, 2026-11-30: snaps in the crumbles just ahead of the pocket; foamAhead): a crumble
  // when the top is clean again within `crumbleLen` m beyond it (x the wave's size), else a full section. Measured: the curl's own
  // crumble ahead of the pocket 0.5-5.5 m (Trestles, Haleiwa), Trestles' sections 13 m to the end. Climbing up into either
  // diagonally (under `snapUp`) is a floater; steeper, a crumble is a lip (snaps, vertical snaps, airs as on clean water) and a
  // section is the whitewater (a steep turn off it a re-entry, else a floater).
  crumbleLen: 8,
  barrelEndOut: 0.3, // (where a barrel's end puts the water more than this far ahead in its stages, it spits you out: checkHazards)
  vertSnapLine: 0.9, // held this far below the top (t): higher than a snap (`snapLine`), right up under the lip
  vertSnapExit: 1.5, // ends pointing this far down (rad, ~86 deg: at the beach), not ~70 deg down the line as a snap
  vertSnapSwing: 10, // swings round a little slower than a snap (rad/s): ~0.3 s from straight up to the beach
  vertSnapDrag: 1.3, // scrubs this many times a snap's `lipSnapDrag` while it swings and grips
  // Roundhouse: out on the shoulder, turn back toward the whitewater; the
  // further round you come the deeper you lean and the lower you crouch, and
  // the turn tightens. Scores once you're heading back toward the whitewater.
  roundhouseZone: 5, // out on the shoulder: at least this far ahead of the curl (m) ...
  roundhousePocket: 0.55, // ... where the pocket has faded below this
  roundhouseDepth: [0.35, 1.6], // turned this far (rad) = starting to lean .. fully deep and crouched
  roundhouseStart: 0.4, // it starts as a slow, wide turn: this fraction of the normal turn rate ...
  roundhouseHold: 0.1, // ... for the first this long you hold it (s) ...
  roundhouseRamp: 0.2, // ... then it eases up to the full rate over this long (s) ...
  roundhouseDeep: 1.25, // deep into it (full depth) the arc tightens this much ...
  roundhouseMaxRate: 5.0, // ... but never faster than this: a sweeping arc, even high on the face where turns are snappy (rad/s)
  // A power roundhouse (the user, 2026-12-11): begun in the top third of the face out on the shoulder and held hard (at the
  // turn's full rate) for `after` s, it tightens further over `ramp` s, `tighter` x the roundhouse's rate, up to `maxRate`;
  // the surfer leans further and lower with it (surfer.js: frontside crouched holding the rail, backside a hand by the water)
  roundhousePower: { top: 0.67, after: 0.15, ramp: 0.3, tighter: 1.35, maxRate: 6.5 },
  roundhouseScore: 1.8, // turned at least this far (rad, ~100 deg) and heading back toward the whitewater
  // (the head's reach from the board along the body, the drawn surfer, measured 2026-12-10: standing, and in the full barrel
  // stance; headCrouch)
  standH: 1.55,
  crouchH: 0.9,
};
export const TUNE = {};
// Riding backside (the player chose the other foot forward from the wave's own stance)? Some moves are frontside only (the
// layback snap). The game and the server's re-run (ride-check.js) say, from the stance being ridden (a replay's own).
let isBackside = () => false;
export function setBacksideSource(fn) { isBackside = fn || (() => false); }
// The layback snap is behind a URL flag for now (the user, 2026-11-29: `?layback`; main.js and ride-check.js set it, a
// recording keeps it in its params). Off, a Right turn mid-face in the pocket is the ordinary turn it was before.
let laybackOn = false;
export function setLayback(on) { laybackOn = !!on; }
let waveRef = null; // cached trough/crest heights for waveHeightFrac

// Make a wave active for riding: its shape (wave.js) and its settings.
// The board chosen per wave in free surf ({ [waveId]: 'longboard' | 'shortboard' }; main.js; empty in a heat): useWave rides the
// wave on it (boards.js withBoard). A replay sets the recording's.
let BOARDS_CHOSEN = {};
export function setBoards(map) { BOARDS_CHOSEN = map || {}; }
export function useWave(w) {
  const wave = typeof w === 'string' ? waveById(w) : w;
  setWave(withBoard(wave, wave && BOARDS_CHOSEN[wave.id]));
  for (const k of Object.keys(TUNE)) delete TUNE[k];
  Object.assign(TUNE, RIDER_TUNE, WAVE.tune);
  // (nested settings a wave changes only part of, e.g. the reef's `slashTube`, merge over the rider's)
  for (const k of ['slashTube']) if (WAVE.tune && WAVE.tune[k]) TUNE[k] = { ...RIDER_TUNE[k], ...WAVE.tune[k] };
  if (ENERGY) Object.assign(TUNE, ENERGY_TUNE);
  // (a longboard's spots as ratios of the same pocket speed, the user, 2026-11-21: the middle is the sweet spot, 1.0x;
  // the nose a touch under, 0.95x, held by the pocket; the tail a real stall, 0.85x). A tail turn's drive goes by its
  // split, both ways: the rail share drives in full, the pivot share `pivotDriveK` of that (no full-drive turns toward
  // the face, `pivotDriveUp`; the user, 2026-11-21: pivot share at 0.5 stalled too much, 0.75: at 50% pivot toward the
  // face that's 0.875x a carve's drive, at 85% away 0.79x)
  if (ENERGY && TUNE.middleSpeed) Object.assign(TUNE, { middleSpeed: 1, tailSpeed: 0.85, noseSpeed: 0.95, pivotDriveUp: undefined, pivotDriveK: 0.75,
    // (the pivot share by speed: slow (<= 7 mph) 85% away from the face / 50% toward it, fast (>= 15 mph) 60% / 35%)
    pivotFastSpeeds: [3.13, 6.71], pivotMaxFast: 0.6, pivotMaxUpFast: 0.35 });
  // (a shortboard chosen over the wave's own: its character as factors on the wave's tuning, boards.js withBoard)
  if (WAVE.boardScale) for (const [k, f] of Object.entries(WAVE.boardScale)) if (typeof TUNE[k] === 'number') TUNE[k] *= f;
  waveRef = null;
}

// Energy pocket (the user, 2026-11-21; a trial behind ?energy, then made the model for every wave): instead of a cruising
// speed that grows with height.
// - Holding the pocket = keeping pace with the curl: its cruising speed is 1.0x the local peel speed at any height
//   (`pocketHold`), fading to vLow off the pocket's power. Nothing makes you faster just for being up high.
// - Height is stored energy: real gravity on your own motion over the face, g sin(face) x sin(pointing), so a drop pays
//   sqrt(2 g h) and a climb gives it back. In the wave's frame gravity only works when you move up or down the face.
// - The wave is the engine: the water rushing up the face lifts you for free (`faceFlow`), so pointing down to hold a
//   high line turns that lift into speed above the peel; drag (`bleed`) pulls it back toward the peel.
// - Airs: lift-off physics instead of the 19/21 mph thresholds (Raglan's notes: the board leaves the water over a 3-5 m
//   crest once v^2/R > g, ~12-15 mph; a usable ~0.5 m pop needs ~16-18 mph), since a climb now costs real speed.
export const ENERGY = true; // (was a trial behind ?energy; live for every wave since 2026-11-21, the user)
const ENERGY_TUNE = { energy: true, pocketHold: 1.0, airSpeedCurl: 7.15, airSpeed: 8.05, skidDriveK: 0.75, // (16 / 18 mph)
  // In the tube (the user, 2026-11-21): no tube engine (`tubeDrive`) or speed holder (`trimCap`): the tube is the
  // pocket at its steepest, 1.0x the peel, a high line fast by gravity, a climb toward the roof costly; deep in, the
  // front-foot lean trims 1.04x (was a push); the back foot is the stall, 0.85x (0.95x on the open face).
  tubeLeanSpeed: 1.04, tubeBackSpeed: 0.85,
  // Then (the user, 2026-11-22: hard to make it back out, especially in small tubes): in the tube trimming holds the curl's
  // own speed (a built wave's barrel is usually a fast section: the open face's hold, its wall pace plus a share of the
  // section's extra, left you ~0.9x the curl there, and you can't pump in a barrel) and a touch more, `tubeHold`: the wall
  // inside is the wave at its steepest, so gravity along a trimming line carries you just faster than the curl. A small
  // tube is short, so any shortfall pinched you there first.
  // Then 1.12 (the user, 2026-11-22: a bit more barrel speed; and 100% of a section's speed-up while in the barrel, which this
  // already is: in the tube the hold is the curl's own speed, sections and all, not the open face's 85% share). Placed 30-50%
  // in and trimming, built barrels 2-3 m at 8-10 m/s now mostly come out in 4-11 s (at 1.08 most held station); Pipe on a
  // 0.4 line in 1.7-4.4 s; 1.15 made coming out automatic. The back foot (0.85x) still stalls you deeper.
  // Then (the user, 2026-11-24: slowing down deeper in the tube; keep the speed, or even add some to help make it out): the
  // hold was scaled by the pocket's power and the face's steepness where you are, and both fade behind the curl, which is
  // where deep in the tube is (Pipe held 1.12x to half way, then 0.69x at 70%, 0.62x by 80%). In the tube the tube is the
  // pocket: it holds at any depth now (rider.js target). And deep in, a little more: `tubeDeepBoost` from 40% depth to the
  // pinch (+8% there, 1.12 -> 1.21x), so working your line deep in moves you toward the exit; the tuned 1.12 mid-tube
  // (where 1.15 made it automatic) is unchanged.
  tubeHold: 1.12, tubeDeepBoost: 0.08 };

// The tube's hold (x the curl's speed) at depth d (0 at the exit, 1 at the pinch): `tubeHold`, rising by `tubeDeepBoost`
// from 40% depth in.
function tubeHoldAt(d) {
  const T = TUNE;
  return (T.tubeHold || 1) * (1 + (T.tubeDeepBoost || 0) * sstep(0.4, 1, d));
}


const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  rej: (a, n) => { const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2]; return [a[0] - n[0] * d, a[1] - n[1] * d, a[2] - n[2] * d]; },
};
export { v3 };

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clampTurn = (a, max) => Math.sign(a) * Math.min(Math.abs(a), max);
const sstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
// How far a bottom turn has come back to the face, 0 low in its arc to 1: the nose coming up past ~45 deg or a climb of ~0.3 m.
// The turn eases off by it (`bottomEase`) and the backside legs extend out of the squat by it (surfer.js BS_SQUAT), together
// (the user, 2026-12-12)
export const bottomTurnUp = (phi, height) => Math.max(sstep(0.1, 0.75, Math.sin(phi || 0)), sstep(0.1, 0.45, height || 0));

function rotate(a, k, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const kxa = v3.cross(k, a), kda = v3.dot(k, a);
  return [
    a[0] * c + kxa[0] * s + k[0] * kda * (1 - c),
    a[1] * c + kxa[1] * s + k[1] * kda * (1 - c),
    a[2] * c + kxa[2] * s + k[2] * kda * (1 - c),
  ];
}

// How much power the wave has at xs: full in the pocket, fading quickly out
// on the shoulder and behind the curl.
export function pocketPower(xs) {
  const own = WAVE.pocket(xs);
  if (xs >= 0) return own;
  // Behind the curl (a wave rule, the user, 2026-11-26: bottom turns on the flats behind the curl, where the whitewater
  // hadn't got to yet, lost their drive): the pocket's power lasts as long as the water there is young, the same as the
  // whitewater's drag (`foamAge`): full until it broke 0.5 s ago, none by 1.3 s, so it scales with the curl's speed
  // (Raglan: full to ~4 m behind, some to ~11 m). Never less than the wave's own (Pipe's tube, Trestles' long pocket).
  return Math.max(own, 1 - sstep(TUNE.foamAge[0], TUNE.foamAge[1], brokeAgo(xs)));
}

// How much a steep wall is worth at xs, wherever it is along the wave (waves with `wallK`: Trestles, 2026-11-19, the
// user: in the footage of Uppers and Lowers there are long steep sections standing up ahead of the curl before they
// break, and up-and-down carves there should make speed, so you can make the section). By the face's angle at mid
// height (0 at `wallAngles[0]`, full at `[1]`, degrees) and its height against the face at the curl, up to `wallK` of
// the pocket's power. Out where the wave is still fat swell it's ~0; a section about to break stands at ~25-30 deg.
export function wallPower(xs) {
  const W = TUNE.wallK; if (!W) return 0;
  const [a0, a1] = TUNE.wallAngles || [17, 28];
  const faceH = (x) => { const top = topOfFace(x); return { top, h: surface(x, top)[1] - surface(x, TUNE.tBottom)[1] }; };
  const here = faceH(xs), curl = faceH(0);
  const n = frameAt(xs, here.top + (TUNE.tBottom - here.top) * 0.5).n;
  const ang = Math.acos(clamp(n[1], -1, 1)) * 180 / Math.PI;
  return W * sstep(a0, a1, ang) * clamp(here.h / Math.max(0.3, curl.h), 0, 1);
}

// The wave's cruising speed for you from real wave physics and real surfers' speeds (waves with `physPocket`: Trestles;
// the user, 2026-11-19: ground the pocket's speed in real physics and real-world numbers).
// - Staying in the pocket you move along the wave at the peel speed while the wave carries you toward the beach at its
//   own speed c, so over the ground you go c / sin(peel angle) = sqrt(c^2 + peel^2): 1.41 c at a typical 45 deg peel.
// - GPS on surfers: recreational riders' fastest ~33 km/h (21 mph), pros ~40 km/h (25 mph), the fastest recorded
//   45 km/h (28 mph) (Mendez-Villanueva et al. 2006; Farley et al. 2012; the 2024 GNSS review, Sensors 24:3455).
// - c at the break: sqrt(g (depth + height)) ~ 6.5 m/s at Trestles (3 m of water, a ~3 m face; the FUNWAVE/SWASH
//   crests ran 7.5-8 m/s further out in 6-7 m).
// So the pocket's speed over the ground is `ground` x c by height on the face (low, mid, the high line: 1.2 / 1.45 /
// 1.8 c, ~17 / 21 / 26 mph), and the board's speed across the face (what `speed` is: the wave's own shoreward motion
// isn't in it) is the rest: sqrt(ground^2 - c^2). Never below what keeps up with the curl (`hold` x the peel speed).
// Out of the pocket it falls to `vLow` as the pocket's (or a steep wall's) power fades; on the flats too.
export function physCruise(P, height, power, onFace) {
  const c = P.c * WAVE_SPEED / WAVE.waveSpeed; // (sets: c grows with the wave as its speed does, sqrt(size))
  const [g0, g1, g2] = P.ground;
  const g = height < 0.5 ? g0 + (g1 - g0) * sstep(0, 0.5, height) : g1 + (g2 - g1) * sstep(0.5, 1, height);
  const across = c * Math.sqrt(Math.max(0, g * g - 1));
  const pocket = Math.max(across, (P.hold || 1) * PEEL_SPEED);
  return TUNE.vLow + (pocket - TUNE.vLow) * power * onFace;
}

// The place `d` m on from t along the cross-section at xs (+ toward larger t), by its real distance: the curve's t is spaced
// unevenly (metres per unit of t can jump ~4x across a joint near the face's foot), so a step by the local derivative over- or
// undershoots. P, ptl: the point at t and |dP/dt| there (the first guess); `cap`: the most t may move (m/ptl floor below too).
// (bracketed: the distance grows with the step, so it widens a step until it's far enough, then closes in, regula falsi, to 2 mm)
function tByDist(xs, t, d, P, ptl, cap) {
  const D = Math.abs(d), sg = d < 0 ? -1 : 1; if (!(D > 1e-4)) return t;
  const L = (u) => { const Q = surface(xs, t + sg * u); return Math.hypot(Q[1] - P[1], Q[2] - P[2]); };
  let lo = 0, Llo = 0, hi = Math.min(cap, D / ptl), Lhi = L(hi);
  for (let i = 0; i < 6 && Lhi < D && hi < cap; i++) { lo = hi; Llo = Lhi; hi = Math.min(cap, hi * 2); Lhi = L(hi); }
  if (Lhi <= D) return t + sg * hi; // (as far as it may go)
  for (let i = 0; i < 8 && Lhi - D > 0.002; i++) {
    const u = lo + (hi - lo) * (D - Llo) / Math.max(1e-9, Lhi - Llo), Lu = L(u);
    if (Math.abs(Lu - D) < 0.002) return t + sg * u;
    if (Lu < D) { lo = u; Llo = Lu; } else { hi = u; Lhi = Lu; }
  }
  return t + sg * hi;
}

// How much foam is under the rider (from the wave; the mesh draws the same foam).
// The whitewater ends at its toe: every shape's point 14 (shapes.js boreKF: the toe, height ~0; 15 the flats beyond). Each wave's
// foam rule (s, t) marked everything past the whitewater's front as foam, out across the flats to point 15: on Haleiwa 10 m
// behind the curl the flats "knocked you off" out to ~21 m from the wave, the drawn whitewater's toe at ~11 m (the user,
// 2026-12-09: "tighter tolerance on haleiwa when in flats by whitewater"; Raglan the same, Pipe's and Queens' later in phase).
const FOAM_TOE = 14;
// A free floater's turning, x the usual rate (the user, 2026-12-09: "turning dampened a bit while you're in a floater").
const FLOAT_TURN = 0.7;
// A free floater takes your speed up the face down to none over this long (s), linearly (the user, 2026-12-09).
const FLOAT_UP = 0.5;
// A rebound (or the 180, or hitting the whitewater straight on) only meeting it from unbroken water: clear of it this recently (s).
const FOAM_FRESH = 0.25;
export function foamAt(xs, t) {
  const f = WAVE.foam(phaseAt(xs), t, xs);
  return t > FOAM_TOE ? f * (1 - sstep(FOAM_TOE, FOAM_TOE + 0.4, t)) : f;
}

// Surface frame at (xs, t): point, tangents, outward normal, and the unit
// directions down the line (e1) and up the face (e2).
// The face's direction up and down the wave at a spot is taken across the board's footing, FACE_SPAN.m either way by real
// distance (a centred chord), not at a point: a board bridges a kink shorter than itself (the user, 2026-12-05: vertical snaps
// on Haleiwa jerky; its wall ahead of the curl tucks back in ~4 cm for ~30 cm, 0.7-1 m below the top, the lip thickening over
// the wall, past vertical by up to 15 deg: coming down through it the face's tilt under you swung ~40 deg in a tenth of a
// second). On a smooth curve, a barrel's included, a centred chord lies along the curve's own slope, so only kinks shorter
// than the span are evened out. Pt keeps the curve's own pace (m per unit t) at the spot, its direction the chord's.
export const FACE_SPAN = { m: 0.4 };
export function frameAt(xs, t) {
  const h = 0.02, hx = 0.05;
  const P = surface(xs, t);
  let Pt = v3.mul(v3.sub(surface(xs, t + h), surface(xs, t - h)), 1 / (2 * h));
  if (FACE_SPAN.m > 0) {
    const pace = Math.hypot(Pt[0], Pt[1], Pt[2]), dt = Math.min(0.8, FACE_SPAN.m / Math.max(0.05, pace));
    const ch = v3.sub(surface(xs, t + dt), surface(xs, t - dt)), cl = Math.hypot(ch[0], ch[1], ch[2]);
    if (cl > 1e-6) Pt = v3.mul(ch, pace / cl);
  }
  const Px = v3.mul(v3.sub(surface(xs + hx, t), surface(xs - hx, t)), 1 / (2 * hx));
  const n = v3.norm(v3.cross(Pt, Px));
  // e1: the way you go moving along the wave, exactly as stepSurf moves you (the user, 2026-12-09: dropping in on Haleiwa
  // without turning, the surfer slid back and forth across the screen): level along the face where moving along the wave
  // keeps your height, the surface's own way along the beach on the flats where it doesn't, and between the two as
  // KEEP_HEIGHT fades it in. (It was level wherever the face sloped over ~3 deg, blended by the slope to the beach direction
  // below ~14, while the move kept your height only from ~9 deg up, fully from ~20: low on the face the board's angle was
  // read off a level direction up to 20 deg off the way it moved you, on Haleiwa's oblique toe, and the board yawed, or held
  // its heading and your speed along the wave pulsed. It had been the beach direction laid onto the surface everywhere, which
  // tilts wherever the wave changes shape along the beach, e.g. coming out of the barrel.)
  const sl = Math.abs(Pt[1]) / Math.max(1e-6, Math.hypot(Pt[1], Pt[2])), kH = sstep(KEEP_HEIGHT[0], KEEP_HEIGHT[1], sl);
  // (... and where stepSurf keeps your place across the water instead (wZ, the same weights: past the bottom of the face, or the water
  // flat, FLAT_KEEP), moving along the wave keeps your distance out from it, so e1 is the surface's way along the beach with its drift
  // toward or away from the beach taken out: what the move really does. Px alone (the user, 2026-12-13: an unsteered drop at Queens
  // surged left and right at the foot of the face with the board steady) skewed up to 30 deg either way there as the flat foot's
  // shape changed along the beach, and the board's angle read off it while the move kept your place: your speed along the wave
  // swung 1.5 <-> 4.2 m/s in a second)
  const wZ = (1 - kH) * Math.max(sstep(TUNE.tBottom - KEEP_FOOT[0], TUNE.tBottom - KEEP_FOOT[1], t), sstep(FLAT_KEEP[1], FLAT_KEEP[0], sl));
  let along = kH > 0 ? v3.add(Px, v3.mul(Pt, -kH * Px[1] / Pt[1])) : Px;
  if (wZ > 0 && Math.abs(Pt[2]) > 1e-6) along = v3.add(along, v3.mul(Pt, -wZ * Px[2] / Pt[2]));
  let e1 = v3.rej(along, n);
  if (Math.hypot(e1[0], e1[1], e1[2]) < 1e-6) e1 = v3.rej([1, 0, 0], n);
  e1 = v3.norm(e1);
  if (e1[0] < 0) e1 = v3.mul(e1, -1);
  const e2 = v3.norm(v3.cross(n, e1)); // straight up the face
  return { P, Pt, Px, n, e1, e2 };
}

// How high you are as a fraction of the full open wave (trough to crest at
// the curl), measured in real height, not position along the surface.
function waveHeightFrac(y) {
  if (!waveRef || waveRef.scale !== SCALE || waveRef.ver !== SHAPE.ver) waveRef = { lo: surface(0.5, TUNE.tBottom)[1], hi: surface(0.5, 4)[1], scale: SCALE, ver: SHAPE.ver };
  return clamp((y - waveRef.lo) / (waveRef.hi - waveRef.lo), 0, 1);
}

// Heading up the face and down the line (climbing up the whitewater).
function climbingFoam(r) {
  return Math.sin(r.phi) > 0.2 && Math.cos(r.phi) > -0.15;
}

// How steep the face is at xs (deg): the upper face's overall angle, from 30% of the face's height up to the lip, the
// part you ride. (Not the steepest point: a pitching lip reads 60-125 deg over a gentle face. Not bottom to lip either:
// the bottom line can sit well out on the flats, Pipe's ~11 m out.) Raglan ~40, Pipe ~54, Trestles ~30, less out on
// the shoulder.
export function faceSteepness(xs) {
  const top = topOfFace(xs), B = frameAt(xs, TUNE.tBottom).P, L = frameAt(xs, top).P;
  const y30 = B[1] + 0.3 * (L[1] - B[1]);
  let lo = top, hi = TUNE.tBottom; // (t: the 30% point, by bisection; height rises as t goes from the bottom toward the lip)
  for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (frameAt(xs, mid).P[1] >= y30) lo = mid; else hi = mid; }
  const M = frameAt(xs, lo).P;
  return Math.atan2(L[1] - M[1], Math.max(1e-3, Math.hypot(L[0] - M[0], L[2] - M[2]))) * 180 / Math.PI;
}
// How long ago the water at xs broke (s): its phase, in seconds (bar waves' phase is already time, `phaseTime` s per unit;
// a peeling wave's is `phase.behind` m per unit, passed at the curl's speed). Ahead of the curl: 0.
export function brokeAgo(xs) { return Math.max(0, curlTime(xs)); }
// ... and signed: how long until it breaks, negative (a peeling wave's phase ahead of the curl is `phase.ahead` m per unit).
export function curlTime(xs) {
  const s = phaseAt(xs);
  if (WAVE.bar) return s * (WAVE.phaseTime ?? 1);
  return s * (s > 0 ? WAVE.phase?.behind ?? 8 : WAVE.phase?.ahead ?? 10) / Math.max(1, PEEL_SPEED);
}
// Within the curl's young whitewater (at most `curlBehind` s since it broke): a snap there still snaps off the lip.
const youngLip = (xs) => curlTime(xs) <= TUNE.curlBehind;
// Coming up steeply (at least `snapUp`): now or at any point in the last 0.35 s (climbPeak, as vertical snaps go by), so the
// turn you start as you get there, which noses you down, doesn't make it a diagonal approach.
const steepIn = (r, sinp) => Math.max(sinp, r.climbPeak ?? -1) >= TUNE.snapUp;
// Foam at the top (t) at xs, ahead of the curl zone: 'crumble' (clean again within `crumbleLen` beyond), 'section', or null.
export function foamAhead(xs, t) {
  if (xs < TUNE.curlZone[0] || foamAt(xs, t + 0.6) <= 0.3) return null;
  const L = TUNE.crumbleLen * (WAVE.sizeK || 1);
  for (let d = 0.5; d <= L; d += 0.5) if (foamAt(xs + d, topOfFace(xs + d) + 0.6) <= 0.3) return 'crumble';
  return 'section';
}
// The wave rules' readings where you are (see `driveAccel` in the settings): the curl's speed, smoothed, and the face's
// steepness at your spot, re-read every 0.2 s (the wave changes as it peels; a scan every step costs too much).
function waveRules(r, dt) {
  const T = TUNE;
  r.curlS = r.curlS === undefined ? PEEL_SPEED : r.curlS + (PEEL_SPEED - r.curlS) * (1 - Math.exp(-dt / T.curlSmooth));
  r.steepAge = (r.steepAge ?? 9) + dt;
  if (r.steepAge >= 0.2 || r.steepS === undefined) {
    r.steepS = faceSteepness(r.xs); r.steepAge = 0;
  }
  const rad = Math.PI / 180;
  r.driveCap = T.driveAccel * clamp(Math.sqrt(r.curlS / T.curlRef), ...T.driveCurlK) * clamp(Math.sqrt(Math.max(0, Math.sin(r.steepS * rad)) / Math.sin(T.steepRef * rad)), ...T.driveSteepK); // (max 0: far behind the curl the face can read a hair below level, and the root went NaN)
}

// The flats in front of the wave (the user, 2026-12-05: "you can get too far out into the flats", on every wave). How far out you
// can ride is FLATS_REACH x the face's height at xs, measured across the water from the bottom of the face (it was a fixed place
// along each shape's curve, tFlats, which came to 1.1-2.9x the face from wave to wave: Trestles 1.2x, Raglan 2.8x), never
// further than tFlats. Out there the turn's drive fades to none at the edge (no slope to turn into speed), and the water under the
// trough, which moves back toward the wave, carries you in toward the face (flatsFlow, below).
export const FLATS_REACH = 1.5, FLATS_FLOW_IN = 0.3;
// (the water out on the flats streaming in toward the wave, m/s: as main.js draws it)
export const flatsFlow = () => (WAVE.waveSpeed || 5) * waterFlowK();
// (the edge is a cushion, not a wall: from FLATS_CUSHION of the way out, the motion carrying you further out eases off to none at
// the edge, so you slow and settle there and the pull brings you back; the user, 2026-12-05: a hard stop at the edge was too
// harsh, you ran into it at full speed and slid along an invisible line)
export const FLATS_CUSHION = 0.6;
// (height on the face, 0 bottom .. 1 top: a board left to itself turns down the fall line in full below the first, none above the second, stepSurf)
const FALL_LINE_H = [0.15, 0.35];
export function flatsEdge(xs, top = topOfFace(xs)) {
  const T = TUNE, Pb = surface(xs, T.tBottom), H = surface(xs, top)[1] - Pb[1], want = FLATS_REACH * Math.max(0.3, H);
  const out = (t) => { const P = surface(xs, t); return Math.hypot(P[1] - Pb[1], P[2] - Pb[2]); };
  if (out(T.tFlats) <= want) return T.tFlats;
  let lo = T.tBottom, hi = T.tFlats;
  for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (out(m) < want) lo = m; else hi = m; }
  return lo;
}
// How far out on the flats you are: 0 at the bottom of the face, 1 at the edge
const flatsOut = (r, edge) => (r.t > TUNE.tBottom ? clamp((r.t - TUNE.tBottom) / Math.max(1e-3, edge - TUNE.tBottom), 0, 1) : 0);

// Where the rideable face tops out at xs (the barrel's roof starts earlier).
export function topOfFace(xs) {
  const s = phaseAt(xs);
  if (!WAVE.tubeReal) {
    // (a built wave's barrel: the top of what you ride under the lip by real height in its own shape, as the sim Pipe's
    // `tubeReal` (builtTubeLine below), easing in as the lip throws; was the hand-built Pipe's fixed place along the curve (t 11.9),
    // which on the built barrel's almond shape sat well up its near-vertical back wall: the user, 2026-12-01)
    const k = WAVE.tubeScale ? tubeAt(xs) * sstep(-0.3, 0.2, s) : 0;
    if (k > 0) { const open = WAVE.faceTop(s); return open + (builtTubeLine(xs, BUILT_TUBE.top) - open) * k; }
    return WAVE.faceTop(s, xs);
  }
  // Waves with `tubeReal` (the sim reef) set both lines by real height instead
  // of a fixed place along the curve: on the open face the top is `faceTop`
  // of the way from the trough up to the crest (t 5.3 put you on top of the
  // sim shapes' broad, rounded crest, riding over the curl), and in the
  // barrel the roof line is `top` of the way up the tube.
  const open = faceLineT(s, WAVE.tubeReal.faceTop);
  return open + (tubeLineT(s, WAVE.tubeReal.top) - open) * sstep(-0.3, 0.2, s);
}

// How far down the face a Right turn still counts as a snap (t). `snapBand` waves (Trestles) by real height: the top
// line down to `snapBand` of the face below it (the same top ~quarter as Raglan's snapZone gives there). By place along
// the curve, Trestles' shapes made the zone reach down to a quarter of the way up the face at the curl, so most
// turns up the face were snaps (the user, 2026-11-19).
export function snapZoneT(xs, top) {
  if (!WAVE.snapBand) return top + TUNE.snapZone;
  return Math.max(top, faceLineT(phaseAt(xs), WAVE.tubeReal.faceTop - WAVE.snapBand));
}

// The place along the curve (t) on the open face at `frac` of the way from the
// trough (at tBottom) up to the crest (the highest point), for phase s.
// Tabled per wave at size 1, like tubeLineT.
// (A wave with shape sets, Trestles: tabled per set and blended like the shape itself.)
const blendShapes = (f) => (SHAPE.w > 0 && SHAPE.b !== SHAPE.a ? f(SHAPE.a) + (f(SHAPE.b) - f(SHAPE.a)) * SHAPE.w : f(SHAPE.a));
let faceTables = null;
function faceLineT(s, frac) { return blendShapes((i) => faceLineSet(i, s, frac)); }
function faceLineSet(set, s, frac) {
  if (!faceTables || faceTables.wave !== WAVE) faceTables = { wave: WAVE, rows: new Map() };
  const key = set + ':' + frac;
  let row = faceTables.rows.get(key);
  if (!row) {
    row = withShape(set, () => {
      const out = [];
      const cp = new Float64Array(NP * 2), o = [0, 0];
      // (rows: s -15 to -0.4 every 0.1, the shoulder (it used to start at -0.4, so out on the shoulder the line was
      // read off the wrong shape: on Trestles' gentler shoulder that put the "top" half way up the face, and turns
      // there became snaps and airs), then -0.4 to 2.8 every 0.02)
      for (let i = -146; i <= 160; i++) {
        controlPoints(i < 0 ? -0.4 + i * 0.1 : -0.4 + i * 0.02, cp, 1);
        let crestT = 4, crestY = -1e9;
        for (let t = 2; t <= 6.5; t += 0.01) { const y = crPoint(cp, t, o)[1]; if (y > crestY) { crestY = y; crestT = t; } }
        const lo = crPoint(cp, TUNE.tBottom, o)[1], want = lo + frac * (crestY - lo);
        let line = crestT; for (let t = crestT; t <= TUNE.tBottom; t += 0.01) if (crPoint(cp, t, o)[1] <= want) { line = t; break; }
        out.push(line);
      }
      return out;
    });
    faceTables.rows.set(key, row);
  }
  if (s < -0.4) {
    if (!WAVE.bar) return row[146]; // (Pipe keeps reading its line at s -0.4 out on the shoulder, as it always has: the user wants Pipe unchanged)
    const u = clamp((s + 15) / 0.1, 0, 146), i = Math.min(145, Math.floor(u)); return row[i] + (row[i + 1] - row[i]) * (u - i);
  }
  const u = clamp((s + 0.4) / 0.02, 0, 160), i = Math.min(159, Math.floor(u)) + 146;
  return row[i] + (row[i + 1] - row[i]) * (u - (i - 146));
}

// A built wave's barrel by real height (the user, 2026-12-01: no per-wave numbers, the barrel ridden by its own shape): the
// rideable top under the roof and the line above which the lip grabs you, as the sim Pipe's `tubeReal` (top 0.92, fall 0.9 of
// the tube's height from the trough up to its roof), read off the shapes the wave is blended from at xs (wave.js shapeSet).
const BUILT_TUBE = { top: 0.92, fall: 0.9 };
function builtTubeLine(xs, frac) {
  const s = phaseAt(xs), u = shapeSet(shapeU(xs)), A = Math.max(0, Math.min(SHAPES.length - 1, Math.floor(u))), B = Math.min(SHAPES.length - 1, A + 1), w = setMix(u, A); // (eased, as wave.js controlPoints)
  const a = tubeLineSet(A, s, frac);
  return w > 1e-4 && B !== A ? a + (tubeLineSet(B, s, frac) - a) * w : a;
}

// The place along the curve (t) on the back wall of the tube at `frac` of the
// tube's real height (trough at tBottom to the roof), for phase s. Tabled per
// wave, at size 1 (the shape doesn't depend on the wave's size).
let lineTable = null;
function tubeLineT(s, frac) { return blendShapes((i) => tubeLineSet(i, s, frac)); }
// (one entry of a row: phase -0.4 + i * 0.02, the shape forced to `set`. Rows are built an entry at a time so warmTubeLines can
// spread them over frames: built all at once the first time the rider met a shape set, a row cost ~6-9 ms in one frame, three
// at once on Pipe's barrel section ~10 ms frames (the user, 2026-12-22: dropping below 60 fps on the laptop). Each entry is
// worked out on its own, so a row is the same numbers however it's built.)
const _tlCp = new Float64Array(NP * 2), _tlO = [0, 0];
function tubeLineEntry(set, i, frac) {
  return withShape(set, () => {
    const cp = _tlCp, o = _tlO;
    const yAt = (t) => crPoint(cp, t, o)[1];
    controlPoints(-0.4 + i * 0.02, cp, 1);
    // (the lip's tip: the most forward point round the lip. On Trestles only on the lip itself (t 7.5-8.5): while its
    // lip is just pitching the face below bulges further forward, and taking that as the tip put the roof, and so
    // the "top" for snaps and airs, half way down the face. Pipe keeps its wider search.)
    const [t0, t1] = WAVE.bar ? [7.5, 8.5] : [6, 10.5];
    let tip = 7, zt = -1e9; for (let t = t0; t <= t1; t += 0.01) { const z = crPoint(cp, t, o)[0]; if (z > zt) { zt = z; tip = t; } }
    let roofT = tip, roofY = -1e9; for (let t = tip; t <= TUNE.tBottom; t += 0.01) { const y = yAt(t); if (y > roofY) { roofY = y; roofT = t; } }
    const want = yAt(TUNE.tBottom) + frac * (roofY - yAt(TUNE.tBottom));
    let line = TUNE.tBottom; for (let t = roofT; t <= TUNE.tBottom; t += 0.01) if (yAt(t) <= want) { line = t; break; }
    return line;
  });
}
function tubeLineRow(set, frac) {
  if (!lineTable || lineTable.wave !== WAVE) lineTable = { wave: WAVE, rows: new Map() };
  const key = set + ':' + frac;
  let row = lineTable.rows.get(key);
  if (!row) { row = []; lineTable.rows.set(key, row); }
  return row;
}
// Fill the tube-line table ahead of need, up to `ms` of work (main.js, once a frame): every shape set, at each line the rider
// asks for. Returns true once it's all built.
export function warmTubeLines(ms = 1) {
  const fracs = WAVE.tubeScale ? [BUILT_TUBE.top, BUILT_TUBE.fall] : WAVE.tubeReal ? [WAVE.tubeReal.top, WAVE.tubeReal.fall] : [];
  const end = performance.now() + ms;
  for (let set = 0; set < SHAPES.length; set++) for (const frac of fracs) {
    const row = tubeLineRow(set, frac);
    while (row.length < 161) { row.push(tubeLineEntry(set, row.length, frac)); if (performance.now() > end) return false; }
  }
  return true;
}
function tubeLineSet(set, s, frac) {
  const row = tubeLineRow(set, frac);
  while (row.length < 161) row.push(tubeLineEntry(set, row.length, frac)); // (not warmed yet: the rest of it now)
  const u = clamp((s + 0.4) / 0.02, 0, 160), i = Math.min(159, Math.floor(u));
  return row[i] + (row[i + 1] - row[i]) * (u - i);
}

export function createRider() {
  return {
    mode: 'surf', // 'surf' | 'air' | 'wipe'
    xs: 4, t: 9.5, speed: 9, phi: -0.85, // drop in angled well down the face
    held: null, // (your real height, kept as the wave slides past: holdHeight)
    pos: [0, 0, 0], vel: [0, 0, 0], heading: [1, 0, 0], curtainSide: null, // (which side of a barrel's lip curtain you're on: checkHazards)
    crouch: false, pumping: false, turnRate: 0,
    inBarrel: false, clearance: 99, barrelTime: 0,
    foam: 0, foamTime: 0, pocket: 0,
    airSpin: 0, airTime: 0, spinArmed: false,
    moveCooldown: 0, lastBottomTurn: -9, bottomArmed: false,
    tube: null, fakie: null, driveBank: 0, lastTurnTime: -9, lastTurnDir: 0, lastTurnInput: -9, lastTurnInputDir: 0, overTheBack: false,
    standUp: false, paddle: 0, padV: null, padU: null, padZ: null, paddling: false, planeAge: null, rideDir: 1, lock: null, inDir: 0, lipSnap: null, snapGrip: false, gripVertical: false, vSnap: null, airGrace: null, drop: false, dropPend: 0, takeoff: false, dropAgo: 9, climbPeak: -1, climbPeakT: -9, roundhouse: null, crouchDepth: 0, barrelCrouch: 0, frontLean: 0, tubeDamp: 0, pivot: 0, foot: 0, footGoal: 0, shuf: 0, shufGoal: 0, walkDir: 1, pivotHeld: false, pivotUp: false, pivotDir: 0, nose: 0, noseTime: 0, noseRisk: 0, onNose: false, ten: 0, tenGoal: 0, tenWait: 0, tenTime: 0, tenDone: false, slash: null, laybackT: null, slide: 0, slip: 0, rebound: null, clearAt: -9, rightHeld: 0, turnDir: 0, turnDirAge: 9, turnHeld: 0, hard: 0, assist: null, bottomCarve: false, carveArc: false, floater: null,
    closeout: null, // (getting through a closing section: in its barrel or floating over it, checkHazards)
    wipeReason: '', wipeTimer: 0, wipeAge: 0, washing: false, falls: null, fallsBoard: null, stepOff: null,
    events: [],
    time: 0,
  };
}

// The drop-in speed with the energy pocket: still, against the wave, every wave (the user, 2026-12-08: too much speed off the drop;
// was 1.0x the peel, so you stood up already keeping pace with the curl and the drop added its height on top: Pipe ~20 mph at the
// top, ~30 at the bottom; then 2.5 m/s, paddling speed). Speed here is against the wave, not the water: as you're caught the wave
// is overtaking you, so you stand up all but still on its face (the water rushing up it lifting you), and the drop's height
// (gravity) makes your speed. Below the usual floor (minSpeed) until you first reach it (r.standUp).
// (the user, 2026-12-08 again: the deep takeoff only; every other takeoff back to keeping pace with the curl, as before:
// 1.0x the peel, bar waves (Trestles, the Peak) the takeoff's average curl speed over its first 30 m)
export const STANDUP_SPEED = 0;
export function dropInSpeed(deep) {
  if (deep) return STANDUP_SPEED;
  let v = PEEL_SPEED;
  if (WAVE.bar && RIDE.map) { const dt = breaksAt(30) - breaksAt(0); v = dt > 0 ? 30 / dt : TUNE.softMax; }
  return clamp(v, TUNE.vLow, TUNE.softMax);
}
// The water rushing up the face slows as it climbs (the user, 2026-11-21: Raglan's takeoff felt flat once its flow rose to
// 0.46 c; fade it toward the top, as physics says). Riding with the wave, the surface is a streamline: by Bernoulli the
// water's speed up the face at height eta is q = sqrt(c^2 - 2 g eta), and with c^2 = g (depth + H), depth ~ H / 0.78,
// q / q_bottom = sqrt(1 - 0.88 eta / H): 0.78 at a mid-face takeoff, 0.35 at the top (`height` from the face's bottom
// stands in for eta / H). Then it fades out over the top (the breaking crest moves with the wave: at full strength there it
// held a rider under ~14 mph pinned on Pipe's lip pointing down). In the tube the same fall with height (the water slows as it
// rises toward the lip, wherever the face is), without the crest's fade (the face is over you): at full strength all the way up
// (as it was, the tube exempt) a built barrel's near-vertical back wall slung you up into the falls whatever your heading, only
// ~20 deg down holding a line (the user, 2026-12-01: "shifted sideways from where you steer").
function liftTop(r, height) {
  if (!TUNE.energy) return 1;
  const q = Math.sqrt(Math.max(0, 1 - 0.88 * height));
  return r.tube ? q : q * crestFade(r, height);
}
// Over the top of the face the wave stops working for you (the user, 2026-11-22: positioned up by the lip you could stay
// there forever): the face you plane on, with the water rushing up it, is below you, and at the crest the water moves
// with the wave and starts to throw. So both the water's lift and the pocket's hold (keeping pace with the curl) fade
// over the top 20% of the face: ride a line up there and you bog and drift back toward the curl unless you drop. Not in
// the tube, where the face is over you.
function crestFade(r, height) {
  if (!TUNE.energy || r.tube) return 1;
  return 1 - sstep(0.8, 1.0, height);
}

// How fast the water rushes up the face (m/s): `faceFlowK` x the wave's speed c = sqrt(g (depth + H)) at breaking,
// depth ~ H / 0.78, H the face's height at the curl as the wave is shaped right now (the user, 2026-11-21: Pipe's tuned
// 5.7 m/s is 0.46 c; every wave follows the same rule). On Trestles and Dynamic the bar reshapes the wave section by
// section as you ride, and sets come bigger or smaller, so the flow follows the wave you're on. (`faceFlow`: a fixed
// value instead, for a wave without `faceFlowK`.)
let flowRef = null;
// (measured on the formed wave: a deep takeoff's swell coming in (RIDE.swell, wave.js swellCap) switched off while measuring. The
// first measure, cached for the wave, fell in the paddle-in on Pipe: a ~1 m swell, the wave's speed 5.3 m/s, not 10.1, and the
// flow up the face half what it is, riding as well, for as long as you stayed on the wave; 2026-12-09)
function formed(fn) { const sw = RIDE.swell; RIDE.swell = false; try { return fn(); } finally { RIDE.swell = sw; } }
export function waveC() {
  if (!flowRef || flowRef.scale !== SCALE || flowRef.ver !== SHAPE.ver || flowRef.id !== WAVE.id) {
    const H = formed(() => Math.max(0.3, surface(0.5, topOfFace(0.5))[1] - surface(0.5, TUNE.tBottom)[1]));
    flowRef = { c: Math.sqrt(9.81 * H * (1 + 1 / 0.78)), scale: SCALE, ver: SHAPE.ver, id: WAVE.id };
  }
  return flowRef.c;
}
export const faceFlow = () => (TUNE.faceFlowK ? TUNE.faceFlowK * waveC() : TUNE.faceFlow || 0);
// How much of the water's rush up the face lifts you, by how steep it is here (`steep`, 0 on flat water, 1 on a steep face).
// Built waves, on trial behind ?flow=<0-1> (the user, 2026-12-01: "you should have to put more down than you'd think to hold your
// line"; try 0.55 before the tests are re-tuned): near the curl the water in front of a breaking wave streams in toward it and up
// its face whatever the slope (shaders.js draws it so), strongest at the bottom of a barrel, so at least FLOW_BASE of it, scaled by
// the pocket's power as before (fading out on the shoulder). By slope alone (FLOW_BASE 0, the default) a barrel's gentle floor
// (10-15 deg) reads ~0.03: pointing level holds your height there and pointing down drops you.
// Rail drive in the barrel, on trial behind ?rail (the user, 2026-12-01: in Pipe's tube "no rail drive, the board is just slipping").
// Off, the tube carry tops you back up to its pace at `tubeCarryAccel` (8 m/s^2) whenever you point roughly along, and the speed
// caps are fixed numbers (softMax 14.5, maxSpeed 17.5 m/s: Raglan-sized), so on Pipe (curl 12.2 m/s) the barrel held you at
// 13.7-14.5 m/s whatever your line. On: the caps by the wave's own pace (x curl / curlRef, never below the fixed ones), and the
// carry feeds you at the pocket's own rate and not while you climb, so dropping and setting the rail pays and climbing costs.
// ... and with it, one up-face flow for the water you ride: `waterFlow()`, the wave's
// faceFlow at the bottom of the face, falling with height as liftTop's does (sqrt(1 - 0.88 h)), from nothing on the flats (onset
// over the first 12% of the face), h by real height (0 at the trough, 1 at the crest, at the curl). It carries you (the lift).
// (It drew the water at this speed too, a flow map: too slow and it smeared the ripples, the user, 2026-12-01; the drawn water
// is back at the wave's speed everywhere, shaders.js.) Holding a line against it
// means pointing down through the moving water, and that descent is gravity working for you (net = sinp, full): the rail drive;
// climbing costs. Built waves only.
export function waterFlow() {
  waveC(); const y0 = surface(0.5, TUNE.tBottom)[1], H = Math.max(0.3, surface(0.5, topOfFace(0.5))[1] - y0);
  return { u: faceFlow(), y0, H, on: RAIL && WAVE.built ? 1 : 0 };
}
// (?rail, in the barrel: without drive the pocket eases you to RAIL_PACE x the curl, a touch slower, so you fall back deeper;
// your speed above that is the drive you make: holding your line down through the uprush, dropping, pumping)
const RAIL_PACE = 0.8; // (was 0.9; the user, 2026-12-09: staying in the barrel too easy)
// The riding camera's distance, x its own on a wave whose breakers are Raglan's 3.5 m (main.js updateCamera): further out for a
// bigger wave (sizeK; camK: a built wave's camera as its hand-built one had it, Queens), but never closer than CAM_MIN_K: the surfer
// doesn't shrink with the wave, and on a small one (Hazards) the frame was all surfer (the user, 2026-12-10: "overly zoomed in").
// (A pull-back for a fast wave too, by the curl's speed, 2026-12-15, was undone the same day: the user wanted the zoom by size, and
// the drawn water's extra stream, below, was what made Haleiwa feel too fast.)
export const CAM_MIN_K = 0.65;
export const camScale = () => Math.max(CAM_MIN_K, WAVE.camK || WAVE.sizeK || 1);
// How fast the drawn water streams, x its speed in m/s (main.js flow / flowIn), and the flats' flow the physics carries the board
// on (flatsFlow): the same time to cross the screen as on Raglan (the user, 2026-12-01: "Raglan feels perfect", Pipe should flow
// faster). With the camera further back the same m/s looks slower: the camera's distance against Raglan's (camScale /
// FLOW_REF_CAM), eased by a power of 0.58 and held to 0.9-1.5. It was the wave's face height over its speed against Raglan's, as a
// stand-in for the camera's distance, but that ran well past it on a wave fast for its size: Haleiwa streamed 1.35x with its
// camera only 1.16x further back, ~3 m/s of extra water past the surfer, "way too fast" (the user, 2026-12-15). Now Queens ~1.02,
// Raglan 1, Tunas ~0.99, Hazards ~0.98 (its camera at CAM_MIN_K), Haleiwa ~1.09, Pipe ~1.33 (was 0.98 / 1.06 / 1.11 / 1.23 / 1.35 / 1.38).
const FLOW_REF_CAM = 0.675; // (Raglan's camScale: its sizeK)
let flowKRef = null;
export function waterFlowK() {
  if (flowKRef && flowKRef.id === WAVE.id && flowKRef.scale === SCALE && flowKRef.ver === SHAPE.ver && flowKRef.g === camScale()) return flowKRef.k;
  const g = camScale();
  flowKRef = { id: WAVE.id, scale: SCALE, ver: SHAPE.ver, g, k: clamp((g / FLOW_REF_CAM) ** 0.58, 0.9, 1.5) };
  return flowKRef.k;
}
const FLOW_FOOT = 0.12; // (the face's lowest share, by height, over which its uprush fades out and the flats' inflow takes over, stepSurf)
const flowAtH = (hf) => sstep(0, FLOW_FOOT, hf) * Math.sqrt(Math.max(0, 1 - 0.88 * hf));
// (`steep`, 0-1, how steep the face is where you are: up toward the crest, outside the barrel, the face rounds over and the water
// moves with the wave rather than rushing up it, so there the push falls with the slope as it always did (blended in over 50-80%
// of the face: a line above ~0.85 can't be held, test/crest.mjs); low on the face and in the barrel the slope doesn't matter: the
// water streams up a barrel's gentle floor too)
function railLift(r, pkReach, steep) {
  const w = waterFlow(), hf = clamp((r.pos[1] - w.y0) / w.H, 0, 1), h = r.height || 0;
  const slopeK = r.tube ? 1 : 1 + ((steep ?? 1) - 1) * sstep(0.5, 0.8, h);
  return w.u * flowAtH(hf) * pkReach * slopeK * (r.tube ? 1 : crestFade(r, h));
}
let RAIL = true; // (the default since 2026-12-01, the user: it fixed the board's direction in the barrel; ?rail=0 for the old)
export function setRail(on) { RAIL = !!on; }
// Every wave's and board's speed caps a little lower (the user, 2026-12-08: too fast on Haleiwa and Pipe; scale them down slightly,
// every wave alike): the soft cap (softMax, past which speed bleeds off) and the hard cap (maxSpeed), x0.9: Pipe ~36 -> 32 mph soft,
// 43 -> 39 hard; Haleiwa and Raglan 32 -> 29, 39 -> 35; Queens' longboard 22 -> 20, 27 -> 24; the gun 40 -> 36, 49 -> 44.
export const SPEED_CAP_K = 0.9;
// (how far up the foot of the face, in t before the bottom of the face, keeping your place across the water reaches: none above the
// first, all of the rest below the second (the user, 2026-12-14: an unsteered drop at Queens surged along the wave coming off the face's
// lowest slope, t 12.85-13.3 of tBottom 13.9, where neither height nor place was kept and the line along the wave skewed ~25 deg;
// it began at the bottom, tBottom .. +0.3). Not up the face: there the board holds its height, and over the top, flat where the lip
// curls, it turned a snap back toward the whitewater, moves.mjs)
const KEEP_FOOT = [1.8, 0.6];
const FLAT_KEEP = [0.02, 0.06]; // (sin of the water's slope: flat water, where you keep your place across it in full, stepSurf)
const KEEP_HEIGHT = [0.15, 0.35]; // (sin of the face's slope: moving along the wave keeps your height from none to all over this, stepSurf)
export const ACCEL_MAX = 9.8; // (m/s^2: the most speed ever builds in a second, everything together; stepSurf)
const railK = () => (RAIL && WAVE.built ? Math.max(1, PEEL_SPEED / TUNE.curlRef) : 1); // (built waves only: Trestles kept its cap)
let FLOW_BASE = 0;
export function setFlowBase(v) { FLOW_BASE = v > 0 ? Math.min(1, v) : 0; }
const liftSteep = (steep) => (WAVE.built ? steep + (1 - steep) * FLOW_BASE : steep);

// Where you take off (built waves, the builder's Takeoff; the user, 2026-12-07, from a Pipe sequence: standing up at the peak as
// the face goes vertical, a near free fall with the lip pitching behind you). `shoulder` is the old start (startXs, 3/4 up the
// face). `peak` starts at the very top, just ahead of the curl where the wave is about to throw: found by its stage
// (`phase`, wave.js phaseAt: 0 at the curl, the lip throwing; more negative further ahead, still standing up), so any wave's
// takeoff is at the same moment of its break whatever its size or pace. Pointed down the face at `phi` (0 along the line, -90
// straight down). Deep's face goes past vertical as you stand: the water lets go (startDrop) and you free-fall ~0.5 s to the
// bottom, steering the landing (stepAir, `steer` rad/s); straight down from too deep, the lip lands on you.
// (2026-12-07, the user, from a Pipe photo: catch it before it kicks over, ~2 s earlier, before it's vertical. Deep starts the
// ride wave.js TAKEOFF_LEAD s before the peak breaks (wave.js peakWidth() m of it at once), `xs` m along from the near end of that break,
// `height` up the face as it stands up: you ride down as it steepens; late, it goes vertical under you and lets go, the fall.)
// (2026-12-08, the user: "should drop in on the other side of the lip", then "on the other side of the edge of the lip": the
// curl stands still until the peak breaks while you ride down at `phi`, ~3.2 m along the wave over the lead; at xs 1, then -2,
// that carried you out ahead of the lip's edge (+4.3, +1.3 m) by the time it threw. Now -4.7: ~1.5 m behind the edge, under the
// middle of the throwing lip, when it throws. Then (the user): another 3 m, -7.7. Then (the user, 2026-12-08, a 1x Pipe ended in
// the whitewater: "exactly the far end of the width of the lip"): `lipEnd`, at the far end of the peak's first break,
// wave.js peakWidth(), which goes with the wave's size, when it throws: you start back by your drift over the lead, leadDrift.)
export const TAKEOFF = {
  peak: { phase: -0.2, height: 0.95, phi: -65 },
  deep: { lipEnd: true, height: 0.75, phi: -70 }, // (height 0.85 -> 0.75: the user, 2026-12-08, a bit lower on the wave)
  steer: 2.5, // (rad/s: Left/Right angle the board in the free fall, as turning on the face; no spins or flips)
};
// (how far along the wave you drift before the peak throws, standing up still and riding down at the takeoff's heading with no
// input over the lead, TAKEOFF_LEAD: measured, a ghost rider on this wave at its size from the lip's far end, then the wave's clock
// and curl put back; you start that far back, so you're at the lip's far end when it throws (the user, 2026-12-08: the lead 1.8 s,
// a second more, and still under the lip))
// Where you start paddling in (the user, 2026-12-09: "starting paddling way in the flats, and also control how far it is until
// takeoff"), two settings, apart: when, TAKEOFF_PADDLE.deep s before the takeoff's lead (wave.js), and where, PADDLE_FLATS m out
// on the flats in front of the swell's foot (toward the beach). The swell is the ride clock's alone (wave.js swellCap / swellTall /
// swellWide), so you're placed there, nothing run first. (Was: always at the foot, then the first seconds run lying still,
// PADDLE_STILL, so the one setting moved you both later and further up the swell.)
export let PADDLE_FLATS = 5; export const setPaddleFlats = (v) => { PADDLE_FLATS = v; }; // (the setter: tests and the console)
const PAD_T_MAX = 14.95; // (how far out in front you can be: the cross-section's far flats point, FRONT_FAR)
function startPaddle(r) {
  const top = topOfFace(r.xs);
  r.padZ = surface(r.xs, TUNE.tBottom)[2] + PADDLE_FLATS; r.padU = 0; r.padV = 0;
  r.t = tAtZ(r.xs, r.padZ, top); r.padZ = surface(r.xs, r.t)[2];
  syncPose(r, frameAt(r.xs, r.t));
}
function leadDrift(to) {
  if (!(RIDE.time < 0) || !TUNE.energy) return 0;
  // (run at 1/20 s steps, not the ride's 1/120: the start moves by under 5 cm, and resetRider took ~300 ms on Pipe as the wave started,
  // a stall to ~10 fps; the user, 2026-12-09)
  const save = { ...RIDE }, saveC = { ...RIDGE }, dt = 1 / 20, g = createRider();
  g.xs = -peakWidth(); g.phi = to.phi / 57.3; g.takeoff = true; g.speed = dropInSpeed(true); g.standUp = true; g.events = [];
  g.t = tAtHeight(g.xs, to.height, topOfFace(g.xs)); syncPose(g, frameAt(g.xs, g.t));
  const x0 = g.xs;
  if (TAKEOFF_PADDLE.deep) { g.paddle = 1; startPaddle(g); } // (paddling in first from where you will, startPaddle, paddling all the way)
  try { while (RIDE.time < -dt / 2 && g.mode === 'surf') { stepRide(dt); stepRider(g, { paddle: true }, dt); } } finally { Object.assign(RIDE, save); Object.assign(RIDGE, saveC); }
  return Math.max(0, g.xs - x0);
}
// (a takeoff's `height` is real height up the face, its bottom to its crest (the user, 2026-12-08: "it still looks like I start at
// the tip top": 0.75 along the face's curve was 0.88 of its height, the curve's spacing bunching up toward the top): the point
// down the curve from the top at that height)
function tAtHeight(xs, h, top) {
  const yb = surface(xs, TUNE.tBottom)[1]; let yc = -Infinity;
  for (let t = top; t <= TUNE.tBottom; t += 0.02) yc = Math.max(yc, surface(xs, t)[1]);
  const want = yb + h * (yc - yb);
  for (let t = top; t <= TUNE.tBottom; t += 0.01) if (surface(xs, t)[1] <= want) return t;
  return TUNE.tBottom;
}
function takeoffXs(phase) {
  for (let xs = 0; xs < 40; xs += 0.05) if (phaseAt(xs) <= phase) return xs;
  return TUNE.startXs ?? 4;
}
export function resetRider(r) {
  Object.assign(r, createRider());
  if (TUNE.startXs != null) r.xs = TUNE.startXs; // where this wave drops you in
  const to = TAKEOFF[TUNE.takeoff];
  if (to) { r.xs = to.lipEnd ? -peakWidth() - leadDrift(to) : to.xs ?? takeoffXs(to.phase); r.phi = to.phi / 57.3; r.takeoff = true; }
  // You drop in high, 3/4 of the way up the face (the user, 2026-11-22: as on a real takeoff, the drop's height is what
  // gets you up to speed, so pointing down pays from the start; was a fixed spot, mid-face on Raglan and Queens).
  const top = topOfFace(r.xs);
  // (real height up the face on the deep takeoff only; the others along the face's curve, as before: the user, 2026-12-08)
  r.t = to?.lipEnd ? tAtHeight(r.xs, to.height, top) : TUNE.tBottom - (to ? to.height : TUNE.dropInHeight ?? 0.75) * (TUNE.tBottom - top);
  if (TUNE.energy) { const deep = !!to?.lipEnd; r.speed = dropInSpeed(deep); r.standUp = deep; }
  if (to?.lipEnd && RIDE.time < 0 && TAKEOFF_PADDLE.deep) { RIDE.swell = true; r.paddle = 1; r.t = TUNE.tBottom; r.speed = 0; startPaddle(r); } // (paddling in first, from the bottom of the face, stepPaddle) // (energy pocket: you drop in keeping pace with the curl, the drop adding the rest; deep, still on the wave)
  syncPose(r, frameAt(r.xs, r.t));
}

// Derive 3D position, heading and velocity (peel frame) from surface state.
function syncPose(r, f) {
  r.pos = f.P;
  const travel = v3.norm(v3.add(v3.mul(f.e1, Math.cos(r.phi)), v3.mul(f.e2, Math.sin(r.phi))));
  r.vel = v3.add(v3.mul(travel, r.speed), [-PEEL_SPEED, 0, 0]);
  // Riding backwards after a reverse landing: the board points the other way
  // from where you're going (until it spins back round).
  // In a slash the tail slides out, so the nose points further into the turn.
  // (the revert's spin always swings the nose down the face, never up it (the user, 2026-11-29): of the two ways round, the one
  // whose halfway heading, n x travel turned a quarter, points down the face (-e2))
  const spinDir = r.fakie ? (v3.dot(v3.cross(f.n, travel), f.e2) <= 0 ? 1 : -1) : 1;
  r.heading = r.fakie ? v3.norm(rotate(travel, f.n, spinDir * (Math.PI - r.fakie.spin)))
    : r.slide || r.slip ? v3.norm(rotate(travel, f.n, -((r.slide || 0) + (r.slip || 0)))) : travel; // (a floater's slide, r.slip: stepSurf)
}

function wipe(r, reason, ended = false) { // (ended: the ride ended without a fall: the end of the wave)
  // Wiping out in the barrel (or caught in the lip) throws you in the "washing
  // machine": a longer hold-down (the foam ball screen in main.js).
  r.washing = !!r.tube || reason.includes('caught up in the lip');
  // (a wave with a bar, Trestles: once the inside has closed out, that's the end of the wave whatever got you)
  // (... unless you're turned into it: then you dive under it, the end you chose; the user, 2026-11-28)
  if (WAVE.bar && RIDE.closed && !ended && r.mode === 'surf' && !r.tube && intoWave(r)) return endChoice(r, 'closeout');
  if (WAVE.bar && RIDE.closed && !ended) reason = 'The inside closed out! (end of the wave)';
  r.mode = 'wipe';
  r.closeout = null;
  r.wipeReason = reason;
  r.wipeTimer = 2.2;
  r.wipeAge = 0;
  r.inBarrel = false;
  r.fallsBoard = null;
  r.events.push({ type: 'wipe', reason, ended });
  // Caught up top in the barrel: the lip takes you with it, up and over the
  // falls, before the washing machine.
  if (r.washing && reason.startsWith('Over the falls')) startFalls(r);
}

// Stepping off at the end of the wave (Trestles' closeout first; the user, 2026-11-19, references closeout-exit-1..4; reworked
// 2026-11-28, the user: it looked janky): you straighten out toward the beach and glide on, standing up tall, slowing as
// the whitewater comes up behind you (no sudden stop: you carry the speed you had and it bleeds off), then lift the front
// foot and step off the side of the board, toward the beach, and drop in feet first to your chest with a small splash. The
// board glides on beside you, slowing and turning a little (r.stepOff.board). The ride ends there, without a wipeout.
// Kicking out over the back of a backing-off shoulder (`kick`) ends the same way from where you land behind the wave.
// Everything moves in the wave's frame over water that, left to itself, stays put on the seabed: in the frame it runs at
// [-PEEL_SPEED, 0, -WAVE_SPEED] (rider.js groundSpeed), and the board's own speed is through that water.
// The end of the wave has three ways out (the user, 2026-11-28), chosen by how you're heading when it comes (endChoice):
//  - `step` (riding along): the glide and step-off above;
//  - `jump` (turned out toward the flats): a short glide, then a hop off to the side of the board;
//  - `dive` (turned toward the wave): you jump off toward the whitewater and dive head first under it, the board left to it;
//  - `kick`: over the back of a backing-off shoulder (backingOff), before the end comes.
export const STEP_OFF = { glide: 0.5, kickGlide: 0.3, jumpGlide: 0.15, step: 0.28, jump: 0.38, sink: 3.4, // (sink: m/s, how fast you go down once in; the user, 2026-12-02: the step-off was "too slow and falls into the water too slowly": a 0.9 s glide, a 0.35 s step and sinking at 1.6 m/s, ~1.4 s to go under)
   slow: 1.6, boardSlow: 1.1, turn: 2.2, hide: 1.4, diveHide: 0.7, divePitch: 1.9, under: 2.2 }; // (s, 1/s, rad/s, rad; under: m, how far below the water your feet go stepping or jumping off: the figure, ~1.9 m feet to the top of the head, all under; at 1.15, chest deep, the shoulders were 0.4 m out)
// (Turning right then picks it: a turn swinging the nose up the face is toward the wave, down the face away from it. At the
// top of the face the board's held level along the line whatever you press, so the turn you're making counts first, then
// which way the board points.)
// (turning at the lip: the board turning or you holding a turn (stepSurf, lastTurnInput: your input counts while a move has the
// board, the fins grip or an assist turns it); how long ago, and which way, whichever was last)
const turnAgo = (r) => r.time - Math.max(r.lastTurnTime ?? -9, r.lastTurnInput ?? -9);
const turnDirLast = (r) => ((r.lastTurnInput ?? -9) > (r.lastTurnTime ?? -9) ? r.lastTurnInputDir || 0 : r.lastTurnDir || 0);
const turningTo = (r) => (r.time - r.lastTurnTime < 0.4 ? r.lastTurnDir * (Math.cos(r.phi) >= 0 ? 1 : -1) : 0); // (+1 toward the wave, -1 away, 0 not turning)
const intoWave = (r) => { const t = turningTo(r); return t > 0 || (!t && Math.sin(r.phi) > 0.2); };
function endChoice(r, kind) {
  const turning = turningTo(r);
  const s = Math.sin(r.phi), closeout = kind === 'closeout';
  if (turning > 0 || (!turning && s > 0.2)) return startStepOff(r, closeout ? 'Dived under the closeout' : 'Dived off at the end of the wave', 'dive');
  // (a closeout: always the step off the side, never the jump (the user, 2026-12-11: it jumped up; just step to the side and drop off))
  if (!closeout && (turning < 0 || (!turning && s < -0.2))) return startStepOff(r, 'Jumped off at the end of the wave', 'jump');
  return startStepOff(r, closeout ? 'Stepped off as the inside closed out' : 'You rode it to the end of the wave!');
}
const stillWater = () => [-PEEL_SPEED, 0, -WAVE_SPEED];
// (the water's height under a spot: the highest surface facing up, else the flat sea)
function waterY(x, z) {
  const ys = verticalHits(slice(x), z).filter((h) => h.ny > 0).map((h) => h.y);
  return ys.length ? Math.max(...ys) : 0;
}
function waterNormal(x, z) {
  const d = 0.3, gx = (waterY(x + d, z) - waterY(x - d, z)) / (2 * d), gz = (waterY(x, z + d) - waterY(x, z - d)) / (2 * d);
  return v3.norm([-gx, 1, -gz]);
}
function startStepOff(r, reason, kind = 'step') {
  const w = stillWater(), rel = [r.vel[0] - w[0], 0, r.vel[2] - w[2]];
  const s = Math.hypot(rel[0], rel[2]);
  const kick = kind === 'kick';
  // (landing an air over the back: the board glides on the way its nose points, not turned to your line through the water; the
  // user, 2026-12-11: don't change the board's rotation for the landing)
  const nose = v3.norm([r.heading[0], 0, r.heading[2]]), fromAir = kick && r.overTheBack;
  const dir = fromAir || !(s > 0.1) ? nose : v3.mul(rel, 1 / s);
  const glide = kick ? STEP_OFF.kickGlide : kind === 'jump' ? STEP_OFF.jumpGlide : STEP_OFF.glide;
  r.stepOff = { time: 0, kind, phase: 'glide', glide, kick, s: fromAir ? Math.min(Math.max(0, v3.dot(rel, nose)), 3) : kick ? Math.min(s, 3) : s, dir, vy: 0, splashT: null, board: null, n: [0, 1, 0] };
  if (kind === 'dive') {
    // Off toward the wave, up and out, head first; the board's left where you were and the whitewater pushes it to the beach.
    const along = dir[0] >= 0 ? 1 : -1, dd = v3.norm([along * 0.3, 0, -1]);
    Object.assign(r.stepOff, { phase: 'dive', diveDir: dd, v: [w[0] + dd[0] * 3.2, 2.4, w[2] + dd[2] * 3.2], pitch: 0, sea: waterY(r.pos[0], r.pos[2]) });
    r.stepOff.board = { P: r.pos.slice(), dir: v3.norm([along * 0.3, 0, 1]), s: 1.2 * WAVE_SPEED, n: [0, 1, 0] };
  }
  r.crouch = false;
  wipe(r, reason, true);
  if (kick) r.events[r.events.length - 1].kick = true;
  r.events[r.events.length - 1].how = kind;
  r.wipeTimer = kind === 'dive' ? 2.8 : glide + STEP_OFF.step + 2.2;
}
function stepStepOff(r, dt) {
  const so = r.stepOff, w = stillWater();
  so.time += dt;
  const prev = r.pos;
  if (so.phase === 'dive') {
    // Diving under: up and out toward the wave, tipping head first, then in and down under the whitewater.
    const water = so.splashT == null ? waterY(r.pos[0], r.pos[2]) : so.sea;
    so.pitch = STEP_OFF.divePitch * sstep(0, 0.5, so.time);
    if (r.pos[1] < water - 0.1 || so.splashT != null) {
      if (so.splashT == null) { so.splashT = so.time; so.sea = water; r.events.push({ type: 'stepSplash' }); }
      so.v = [w[0] + (so.v[0] - w[0]) * Math.exp(-dt * 5), so.v[1] + (-1.4 - so.v[1]) * (1 - Math.exp(-dt * 5)), w[2] + (so.v[2] - w[2]) * Math.exp(-dt * 5)];
    } else so.v[1] -= 9.8 * dt;
    r.pos = v3.add(r.pos, v3.mul(so.v, dt));
    if (so.splashT != null && r.pos[1] < so.sea - 1.8) r.pos[1] = so.sea - 1.8;
  } else if (so.phase === 'glide') {
    // Straightening out: the board turns toward the beach (and a little on down the line) and slows through the water.
    // (jumping off toward the flats, or kicked out: it just runs on the way it's going)
    const along = so.dir[0] >= 0 ? 1 : -1;
    const want = so.kick || so.kind === 'jump' ? so.dir : v3.norm([along * 0.45, 0, 1]);
    const ang = Math.atan2(so.dir[2], so.dir[0]), wantA = Math.atan2(want[2], want[0]);
    let da = wantA - ang; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const a = ang + clamp(da, -STEP_OFF.turn * dt, STEP_OFF.turn * dt);
    so.dir = [Math.cos(a), 0, Math.sin(a)];
    // (slowing, but straightened out in front of the whitewater it pushes you on: never slower than keeps you just ahead of
    // it, a little over the wave's own speed toward the beach)
    const sMin = so.kick ? 0 : 1.1 * WAVE_SPEED / Math.max(0.5, so.dir[2]);
    so.s = Math.max(Math.min(so.s, sMin), sMin + (so.s - sMin) * Math.exp(-dt * STEP_OFF.slow));
    const x = r.pos[0] + (w[0] + so.dir[0] * so.s) * dt, z = r.pos[2] + (w[2] + so.dir[2] * so.s) * dt;
    r.pos = [x, waterY(x, z), z];
    so.n = waterNormal(x, z);
    r.heading = v3.norm(v3.rej(so.dir, so.n));
    if (so.time >= so.glide) {
      // the step: off the beach side of the board, a little forward
      // (heading straight in, neither side faces the beach: then the side on down the line, the way you were going; it took
      // whichever came out of the rounding, sometimes back toward the wave)
      const side = v3.norm(v3.cross([0, 1, 0], so.dir)), along = so.dir[0] >= 0 ? 1 : -1;
      const toBeach = Math.abs(side[2]) > 0.25 ? (side[2] >= 0 ? side : v3.mul(side, -1)) : (side[0] * along >= 0 ? side : v3.mul(side, -1));
      so.phase = 'step'; so.t0 = so.time; so.P0 = r.pos.slice();
      // (jumping: off the front, the way you're pointed, a little to the side; it went off the side, the user, 2026-12-02: "if they
      // jump off the board and they're pointing towards shore, they jump the opposite way")
      so.stepDir = so.kind === 'jump' ? v3.norm(v3.add(v3.mul(so.dir, 0.9), v3.mul(toBeach, 0.35))) : v3.norm(v3.add(v3.mul(toBeach, 0.9), v3.mul(so.dir, 0.35)));
      so.board = { P: r.pos.slice(), dir: so.dir.slice(), s: so.s, n: so.n };
    }
  } else if (so.phase === 'step') {
    // Stepping off: up and over the rail and out, carried along a little by the board's speed.
    // (jumping off: a bigger hop, further out to the side)
    const jump = so.kind === 'jump';
    const u = Math.min(1, (so.time - so.t0) / (jump ? STEP_OFF.jump : STEP_OFF.step));
    const carry = v3.mul(v3.add(w, v3.mul(so.dir, so.s * 0.6)), so.time - so.t0);
    const P = v3.add(so.P0, v3.add(carry, v3.mul(so.stepDir, (jump ? 1.2 : 0.55) * u)));
    // (stepping, no hop (the user, 2026-12-11: it jumped up; just step to the side and drop off): out over the rail, sinking as
    // the weight comes off the board, then the drop)
    r.pos = [P[0], P[1] + (jump ? 0.5 * Math.sin(Math.PI * u) : -0.25 * u * u), P[2]];
    if (u >= 1) { so.phase = 'drop'; so.vy = jump ? -1.5 : -1.6; } // (already coming down)
  } else {
    // The drop: feet first, slowing hard once in, on down until you're all the way under (the user, 2026-11-29: head and
    // shoulders stayed above the water, chest deep, until you went from view); then you go along with the water as the
    // whitewater comes. (Once in, you stay at that depth: the whitewater rolls up over you rather than lifting you onto it.)
    const water = so.splashT == null ? waterY(r.pos[0], r.pos[2]) : so.sea;
    const inWater = r.pos[1] < water;
    so.vy += (inWater ? 0 : -9.8) * dt;
    if (inWater) {
      so.vy += (-STEP_OFF.sink - so.vy) * (1 - Math.exp(-dt * 4)); // (sinking in, slowed by the water)
      if (so.splashT == null) { so.splashT = so.time; so.sea = water; r.events.push({ type: 'stepSplash' }); }
    }
    r.pos = v3.add(r.pos, [w[0] * dt, so.vy * dt, w[2] * dt]);
    if (r.pos[1] < water - STEP_OFF.under) { r.pos[1] = water - STEP_OFF.under; so.vy = 0; so.under = true; } // (under: all the way down, gone from view, surfer.js)
  }
  // The board on its own: gliding on, slowing, swinging round a little.
  const b = so.board;
  if (b) {
    b.s *= Math.exp(-dt * STEP_OFF.boardSlow);
    const a = Math.atan2(b.dir[2], b.dir[0]) + dt * 0.4 * (b.dir[0] >= 0 ? 1 : -1);
    b.dir = [Math.cos(a), 0, Math.sin(a)];
    const x = b.P[0] + (w[0] + b.dir[0] * b.s) * dt, z = b.P[2] + (w[2] + b.dir[2] * b.s) * dt;
    // (floating on the flats; the whitewater coming up behind rolls over it rather than standing it up on its face)
    b.sea ??= b.P[1];
    const y = waterY(x, z);
    if (y > b.sea + 0.25) b.P = [x, b.sea + 0.25, z];
    else { b.P = [x, y, z]; b.n = waterNormal(x, z); }
  }
  r.xs = r.pos[0];
  r.vel = v3.mul(v3.sub(r.pos, prev), 1 / Math.max(dt, 1e-3));
}
// Is the wave backing off at its end (the shoulder fading out: the Peak's maps with an `end`, a built full ride)? Then
// going up over the top kicks you out over the back, cleanly (the user, 2026-11-28). From `KICK_LEAD` m before the curl gets
// to the end (the shoulder ahead is already the weak, fading part) until the ride ends.
const KICK_LEAD = 25;
export function backingOff() {
  if (WAVE.bar) {
    const end = RIDE.map?.end;
    return end != null && !RIDE.closed && (!!RIDE.done || RIDE.front >= end - KICK_LEAD);
  }
  if (!(WAVE.ridges?.profile && !WAVE.ridges.loop)) return false;
  return !!RIDE.done || RIDGE.c >= WAVE.ridges.length - KICK_LEAD;
}

// Over the falls: sucked up the face, round under the roof and out to the
// lip's tip (at your spot along the wave), then carried with the tip as it
// throws out and down (the lip further back along the wave is the same water
// later on, so following the tip backward along xs is following it in time)
// until it lands in the flats. The washing machine starts there.
const FALLS_UP = 0.5, FALLS_OVER_MAX = 0.85; // seconds: up to the tip, then down with it
function fallsLanding(r, xs0) {
  const drop = Math.max(0.3, surface(xs0, WAVE.lipT)[1] - surface(xs0, NP - 2)[1]);
  const over = Math.min(FALLS_OVER_MAX, Math.max(0.15, Math.sqrt(2 * drop / G)));
  return { over, xsLand: xs0 - Math.max(0, r.curlS ?? PEEL_SPEED) * over };
}
function startFalls(r) {
  // How long the lip takes to come down: free fall from its tip to the trough here. Following the tip back along the wave is
  // following it in time, so it lands that much curl travel behind you: you go over in place, not along the wave. (It searched
  // back, up to 16 m, for where the tip came down near the trough; a built wave's tip stays up at the crest, so it ran all 16 m
  // and dragged you there in 0.85 s, at up to 25 m/s: the user, 2026-12-18, a Tunas contest ride)
  const { xsLand, over } = fallsLanding(r, r.xs);
  r.falls = { time: 0, xs0: r.xs, t0: r.t, xsLand, over, land: 2 };
  r.wipeTimer += FALLS_UP + over;
  // You come off your board: the lip takes you, not it. The board stalls on
  // the face where you left it, then the water drags it back under the
  // curtain and down toward the trough, flipping over as it goes.
  const fr = frameAt(r.xs, r.t);
  r.fallsBoard = {
    xs: r.xs, t: r.t, vxs: 0, vt: 0,
    yaw: Math.atan2(v3.dot(r.heading, fr.e2), v3.dot(r.heading, fr.e1)), // its heading on the face
    flip: 0, // end over end
  };
}
function stepFallsBoard(r, dt) {
  const b = r.fallsBoard;
  b.vt += 3.0 * dt; // sliding down the face
  b.t = Math.min(NP - 2.2, b.t + b.vt * dt);
  b.vxs += (-0.8 * PEEL_SPEED - b.vxs) * Math.min(1, dt * 1.2); // the water holds it while the curl runs on
  b.xs += b.vxs * dt;
  b.yaw += dt * 1.6;
  b.flip += dt * 6.5;
}
const FALLS_OFF = 0.35; // held this far out from the water (air side)
function stepFalls(r, dt) {
  const f = r.falls;
  // (a fall restored from a replay recorded before this rule, replay.js checkpoints: its landing worked out again, land 2)
  if (f.land !== 2) { Object.assign(f, fallsLanding(r, f.xs0), { land: 2 }); r.wipeTimer = Math.max(r.wipeTimer, FALLS_UP + f.over - f.time); }
  f.time += dt;
  if (r.fallsBoard) stepFallsBoard(r, dt);
  let xs, t;
  if (f.time < FALLS_UP) {
    const u = f.time / FALLS_UP, e = u * u * (3 - 2 * u);
    xs = f.xs0; t = f.t0 + (WAVE.lipT - f.t0) * e;
  } else {
    const v = Math.min(1, (f.time - FALLS_UP) / f.over);
    xs = f.xs0 + (f.xsLand - f.xs0) * Math.pow(v, 1.4); t = WAVE.lipT; // speeding up as it falls
  }
  const fr = frameAt(xs, t), prev = r.pos;
  r.xs = xs;
  r.pos = v3.add(fr.P, v3.mul(fr.n, FALLS_OFF));
  r.vel = v3.mul(v3.sub(r.pos, prev), 1 / Math.max(dt, 1e-3));
  if (f.time >= FALLS_UP + f.over) {
    r.falls = null;
    r.wipeAge = 0; // (the tumble in the foam starts now)
    r.events.push({ type: 'fallsLand' });
  }
}

// input: { turn: -1..1 (Left = +1), tilt: -1..1 (Up = +1), aim: [x, y] | null, pump, crouch }
// How much of your turning the barrel leaves you: damped by up to `tubeTurnDamp` by about half depth (r.tubeDamp), and holding
// crouch in there by `tubeCrouchDamp` of what's left (the user, 2026-11-24: a bit more in the barrel, further crouched).
export const tubeTurnK = (r, T) => (1 - (T.tubeTurnDamp || 0) * r.tubeDamp) * (1 - (T.tubeCrouchDamp || 0) * (r.tubeCrouchK || 0));
// Paddling in (a deep takeoff, wave.js TAKEOFF_PADDLE; the user, 2026-12-09: "at some point as the wave comes under you it gets steep
// enough to pop up and start riding"; then: catching it as the move from paddling to gravity down a moving slope, not a set angle).
// Lying on the board at the bottom of the face, pointed down it at the takeoff's heading, paddling. Your speed down the face against
// the wave, r.padV (- : the wave overtaking you, carrying you up it), from three things along the fall line:
//   gravity: g sin(face angle) where you are;
//   paddling: PADDLE_THRUST (a stroke's push per kg), while you paddle (`input.paddle`: Up held or a swipe up, main.js; the user,
//   2026-12-09); otherwise you lie still and the water carries you;
//   the board's drag through the water: k w|w|, w your speed through the water = r.padV + the uprush (faceFlow, falling with height
//   by Bernoulli as liftTop's: the water streams up the face against the wave, so holding your place on it is moving through it).
// k, PADDLE_DRAG, is the board's and the surfer's own (lying on it in the water), not the paddler's: on its own, so a weaker stroke
// is a slower paddler (flat-water top speed sqrt(PADDLE_THRUST / k)) on the same board, and a later catch (it was worked out from
// the stroke and a top speed, so a weaker stroke made the board slipperier and the catch easier; the user, 2026-12-09). You're caught,
// and pop up (r.paddle 0, drawn surfer.js), once you're keeping pace with the wave and gravity (and your paddling, if you are) keeps you going at it
// (g sin (+ PADDLE_THRUST) >= k q^2, q the uprush here); then you ride from there, from your speed against the wave. Or, if it never gets that steep, as the peak
// throws. A wave that steepens fast (Pipe) opens that window late and short; one that rolls in gently, early and long.
// (the drag: ~30 N at 1.8 m/s through the water on ~80 kg of surfer and board, as measured for prone paddling; 1/m, per kg)
export const PADDLE_DRAG = 0.4 / (1.8 * 1.8);
// (a stroke's push per kg: ~30 N on ~80 kg, as measured (20-40 N): a 1.8 m/s top speed on flat water; was 0.8, the user, 2026-12-09:
// weaker)
// (and stroking harder the longer you keep paddling, the arms' pace picking up (surfer.js): the push up by PADDLE_RAMP over
// PADDLE_BUILD s of holding paddle, then held; ~+5% flat-out speed. The user, 2026-12-11: "change paddling speed slightly too")
export const PADDLE_RAMP = 0.1, PADDLE_BUILD = 2; // (0.1: ~+5% flat-out, the user 2026-12-11; 0.2 was too much)
export const PADDLE_THRUST = 1.0; // (was 0.4, then 0.55: stronger, the user, 2026-12-09; ~2.8 m/s flat out against PADDLE_DRAG)
const PLANE_IN = 1.0; // (s after popping up for the board to get planing: the pocket's feed comes in over it, stepSurf)
// (turning while you paddle, Left / Right (the user, 2026-12-09): the board swings round at PADDLE_TURN, pointed 10-170 deg down from
// along the wave, as the takeoff's free fall steers. You go where the board points: your speed through the water, r.padU, is along
// it; of that, the part down the face, x sin(down), against the uprush, and the rest along the wave. Gravity and your stroke push you
// along the board, so pointed straight down you catch it soonest; across the face it takes a steeper one)
// (caught: at the wave's pace by the time you're up, POP_LEAD s of what gravity and your stroke add down the face (the drawn
// pop-up's own time, surfer.js POP), on a face steep enough to hold you there. At its pace already, as before, ruled out every
// catch but at the crest once the water's speed up the face was right; the user, 2026-12-09)
const POP_LEAD = 0.45;
const PADDLE_TURN = 1.5; // (rad/s: a paddler pivots the board slower than a surfer turns it)
function tAtZ(xs, z, top) { // (the point down the face from its top at z across the wave: z grows down the face)
  let a = top, b = PAD_T_MAX; // (out onto the flats in front of the foot too)
  if (surface(xs, b)[2] <= z) return b;
  if (surface(xs, a)[2] >= z) return a;
  for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (surface(xs, m)[2] < z) a = m; else b = m; }
  return (a + b) / 2;
}
function stepPaddle(r, dt, paddling, turn) {
  r.padHold = paddling ? (r.padHold || 0) + dt : 0; // (how long you've kept paddling: the push builds, PADDLE_RAMP)
  const thrust = paddling ? PADDLE_THRUST * (1 + PADDLE_RAMP * sstep(0, PADDLE_BUILD, r.padHold)) : 0;
  if (turn) r.phi = clamp(r.phi + turn * PADDLE_TURN * dt, -170 / 57.3, -10 / 57.3);
  const top = topOfFace(r.xs), yb = surface(r.xs, TUNE.tBottom)[1];
  // (where you are across the wave stays put as its shape changes under you, you move only by your own speed through the water
  // (below): kept by place along the cross-section, a swell drawn stretched across and easing back (wave.js swellWide) slid its
  // points toward the crest at up to ~30 m/s, and you with them, catching it lying still; 2026-12-09)
  if (r.padZ != null) r.t = tAtZ(r.xs, r.padZ, top);
  let yc = -Infinity; for (let t = top; t <= TUNE.tBottom; t += 0.2) yc = Math.max(yc, surface(r.xs, t)[1]); // (the crest: every 0.2, was 0.05: ~4 cm off on Pipe, and a quarter the cost over the paddle-in's simulated approach)
  const h = clamp((surface(r.xs, r.t)[1] - yb) / Math.max(0.3, yc - yb), 0, 1);
  // (the uprush, how fast the wave passes under you lying in the water: the wave's speed C less the water's own forward speed,
  // which grows with how high it stands where you are, sharply near the crest, reaching C at a breaker's crest (where it breaks):
  // C x (height / H)^n, n = 1 + xi, the builder's Iribarren number there: a hollow, plunging wave's water is picked up and thrown
  // forward near the top (Pipe xi ~3.2, n ~4.2), a spilling one's rises more evenly (the user's notes, 2026-12-09: "make the
  // forward velocity increase very sharply near the crest" on a hollow wave). Low on the face it barely moves and the swell
  // passes at C: you climb it quickly, and catch it about halfway up (Pipe ~50%, n 1: ~26%). Before the peak breaks
  // (a deep takeoff's swell coming in, wave.js swellCap); once it has, the formed wave's (faceFlow, slower up its face, Bernoulli).
  // By the swell's height as a whole, the same everywhere on it, its foot passed under you at ~3 m/s and you never got up it;
  // 2026-12-09)
  const C = waveC(), Hb = Math.max(0.5, (WAVE.built?.H || 2) * SIZE);
  const xi = xiAt(r.xs), n = 1 + (xi > 0 ? xi : 1);
  const q = RIDE.time < 0 && RIDE.swell ? Math.max(0, C * (1 - Math.min(1, Math.max(0, surface(r.xs, r.t)[1]) / Hb) ** n)) : faceFlow() * Math.sqrt(Math.max(0, 1 - 0.88 * h)); // (m/s)
  const f0 = frameAt(r.xs, r.t), sinA = clamp(f0.e2[1], 0, 1); // (the face's slope here)
  const down = -Math.sin(r.phi), along = Math.cos(r.phi); // (of the board's heading: down the face, along the wave)
  if (r.padU == null) r.padU = 0; // (lying still in the water as it comes)
  r.paddling = paddling; // (Up held or a swipe up, main.js; otherwise lying still, carried)
  const drag = PADDLE_DRAG * r.padU * Math.abs(r.padU);
  r.padU += (9.81 * sinA * down + thrust - drag) * dt;
  r.padV = r.padU * down - q; // (your speed down the face against the wave: - while it's passing under you)
  const P0 = surface(r.xs, r.t), P1 = surface(r.xs, r.t + 0.01), span = Math.max(1e-3, Math.hypot(P1[0] - P0[0], P1[1] - P0[1], P1[2] - P0[2]) / 0.01);
  r.t = clamp(r.t + r.padV * dt / span, top, PAD_T_MAX); // (larger t: down the face, and on out across the flats in front)
  r.xs += r.padU * along * dt;
  r.padZ = surface(r.xs, r.t)[2]; // (where you are across the wave: kept as its shape changes, above)
  if (r.t >= PAD_T_MAX && r.padV > 0) r.padV = 0; // (no further out than the flats point)
  // (carried over the top without catching it: the wave has passed under you, the ride over)
  if (r.t <= top + 1e-6 && r.padV < 0 && RIDE.time < 0) { r.paddle = 0; r.speed = 0; return wipe(r, 'Missed it! (it passed under you: paddle harder, pointed down the face)', true); }
  r.speed = 0; r.height = h;
  syncPose(r, frameAt(r.xs, r.t));
  r.moveVel = null; r.held = null; // (popping up as from a standing start: nothing carried over)
  // (caught: keeping pace with the wave down the face (r.padV >= 0), and gravity, plus your stroke if you're paddling, keeps you
  // going at it: at the speed through the water that takes, q / down, the drag k (q / down)^2. Popping up while it still passed
  // under you, losing 3 m/s to it, the ride started at its pace, ~3 m/s for nothing; the user, 2026-12-09)
  const keep = q / Math.max(0.05, down);
  const acc = 9.81 * sinA * down + thrust - drag; // (what gravity and your stroke add down the face, less the drag)
  if ((r.padV + Math.max(0, acc) * POP_LEAD * down >= 0 && 9.81 * sinA * down + thrust >= PADDLE_DRAG * keep * keep) || RIDE.time >= 0) { r.paddle = 0; r.speed = Math.hypot(Math.max(0, r.padV), r.padU * along); r.planeAge = 0; } // (your speed against the wave: along it, and down the face)
}
export function stepRider(r, input, dt) {
  r.events.length = 0;
  if (r.paddle > 0 && r.mode === 'surf') { stepPaddle(r, dt, !!input.paddle, clamp(input.turn || 0, -1, 1)); return; }
  if (r.planeAge != null) r.planeAge = r.planeAge + dt >= PLANE_IN ? null : r.planeAge + dt;
  r.time += dt;
  // (when you last started turning each way: the turn input changing to this sign, from none or the other way; the pocket 180
  // needs a fresh one, lip180Fresh)
  const turnIn = Math.sign(input.turn || 0);
  if (turnIn !== (r.turnIn || 0)) { r.turnIn = turnIn; r.turnInAt = r.time; }
  if (r.mode !== 'surf') { r.slip = 0; r.rebound = null; } // (a board's slip, a rebound's push: only on the water)
  r.crouch = !!input.crouch || !!r.tube;
  // (holding crouch in the barrel damps turning further, `tubeCrouchDamp` (the user, 2026-11-24): r.crouch is always on in the
  // tube (the barrel stance), so this follows the key itself, easing in and out)
  r.tubeCrouchK = (r.tubeCrouchK || 0) + ((r.tube && input.crouch ? 1 : 0) - (r.tubeCrouchK || 0)) * (1 - Math.exp(-dt * 6));
  r.pumping = false;
  if (r.mode === 'wipe') {
    r.wipeTimer -= dt; r.wipeAge += dt;
    if (r.falls) stepFalls(r, dt);
    if (r.stepOff) stepStepOff(r, dt);
    return;
  }
  const p0 = r.mode === 'surf' && r.pos ? r.pos : null;
  if (r.mode === 'surf') stepSurf(r, input, dt);
  else stepAir(r, input, dt);
  // (how you're really moving on the face, smoothed over a few steps: what you carry if the water lets go, startDrop. The
  // speed along the face's frame doesn't do: on a lip's underside its 'along the wave' points out to sea, and a drop off
  // Haleiwa's curl flew 6 m out over the flats)
  if (p0 && r.mode === 'surf' && dt > 0) { const v = v3.mul(v3.sub(r.pos, p0), 1 / dt), k = 1 - Math.exp(-dt * 30); r.moveVel = r.moveVel ? v3.add(r.moveVel, v3.mul(v3.sub(v, r.moveVel), k)) : v; }
  else if (r.mode !== 'air') r.moveVel = null;
  r.held = r.mode === 'surf' && WAVE.ridges ? { xs: r.xs, t: r.t, y: surface(r.xs, r.t)[1] } : null; // (holdHeight, next step)
  for (const e of r.events) {
    if ((e.type === 'move' && e.move !== 'bottomTurn') || e.type === 'land') {
      // (no calm after a slash: it's a sharper turn, not a pivot off the lip,
      // so carving through it keeps its flow; it still scrubs a little)
      // (and none after a free floater, `floaterSteer`: speed builds straight away, the drop back down off the foam paying at
      // once; the user, 2026-11-22)
      if (e.move !== 'slash' && e.move !== 'layback' && e.move !== 'roundhouse' && !(e.move === 'floater' && TUNE.floaterSteer)) r.calm = TUNE.moveCalm; // (a roundhouse flows into the rebound)
      // A move costs a little speed (the board scrubs as it pivots), and any
      // drive still banked from the bottom turn is spent.
      r.speed *= 1 - (e.move === 'slash' && e.tube ? TUNE.slashTube.scrub : e.move === 'layback' ? TUNE.laybackScrub * (TUNE.moveScrub.slash || 0) : (TUNE.moveScrub[e.move || 'land'] || 0));
      r.postMove = true;
      r.driveBank = 0;
    }
  }
  // A turn off the lip springs the body open (for the surfer's pose).
  r.unload = Math.max(0, (r.unload || 0) - dt);
  if (r.events.some((e) => e.type === 'move' && ['snap', 'verticalSnap', 'reentry', 'topTurn', 'lip180', 'slash'].includes(e.move))) r.unload = 0.45;
  // (a vertical snap's pose plays out over ~0.9 s: up over the lip, round, and the compress coming back down)
  r.dropAgo = (r.dropAgo ?? 9) + dt; // (time since the water let you go: no letting go again straight after landing)
  if (r.vSnap != null) { r.vSnap += dt; if (r.vSnap > 0.9 || r.mode !== 'surf') r.vSnap = null; }
  if (r.laybackT != null) { r.laybackT += dt; if (r.laybackT > 1.0 || r.mode !== 'surf') r.laybackT = null; }
}

// Snap / off the lip / re-entry: the board swings round on the face just
// under the lip. Your line runs along the wave (phi 0) while the board keeps
// pointing where it was (heading = phi - slide) and then spins to the right.
// Snaps: on waves with `snapShoulder` (the reef) only right at the lip
// (`snapNear` below the top) and out of the pocket toward the shoulder
// (`snapShoulder` m ahead of the curl). Elsewhere it's a check turn.
function snapAllowed(r, top) {
  const T = TUNE;
  if (T.snapShoulder == null) return true;
  return r.xs >= T.snapShoulder && r.t <= top + T.snapNear;
}
// A vertical snap here? (see `vertSnapUp` in the settings) Not in the tube, not on a longboard, climbing nearly straight
// up; then on a really steep face anywhere, or else right at the curl or a little into its whitewater.
function vertSnapOk(r, sinp) {
  const T = TUNE;
  if (r.tube || r.rideDir < 0 || WAVE.noseride || Math.max(sinp, r.climbPeak ?? -1) < T.vertSnapUp) return false;
  const ct = curlTime(r.xs);
  if (ct > T.curlBehind) return false; // (older whitewater, on any wave: there it's a re-entry)
  return ct >= -T.curlAhead || faceSteepness(r.xs) >= T.vertSnapSteep;
}
function startVertSnap(r, top, combo) {
  const T = TUNE;
  startLipSnap(r, top, -T.vertSnapExit);
  r.lipSnap.t = Math.max(r.t, top + T.vertSnapLine);
  r.lipSnap.vertical = true;
  r.vSnap = 0; // (time since it started: for the surfer's pose)
  r.events.push({ type: 'move', move: 'verticalSnap', speed: r.speed, combo, xs: r.xs });
}
// Where the 180 off the top can be thrown (lip180Face): high on the face, where it's steep under you; not in older whitewater.
// How far up the face you are where you are: 0 at its bottom, 1 at its top.
function faceFrac(r) {
  const yb = surface(r.xs, TUNE.tBottom)[1];
  return (r.pos[1] - yb) / Math.max(0.01, surface(r.xs, topOfFace(r.xs))[1] - yb);
}
function lip180Steep(r, top) {
  const T = TUNE, F = T.lip180Face;
  if (curlTime(r.xs) > T.curlBehind) return false;
  const yb = surface(r.xs, T.tBottom)[1], h = (r.pos[1] - yb) / Math.max(0.01, surface(r.xs, top)[1] - yb);
  const ang = Math.acos(Math.min(1, Math.abs(frameAt(r.xs, r.t).n[1]))) * 180 / Math.PI;
  return h >= F.h && ang >= F.deg;
}
// The 180 off the top: the fins release and the board spins round (lip180Spin), held where it was thrown, no higher.
function startLip180(r) {
  const T = TUNE;
  r.assist = { dir: 1, target: T.lip180Exit, rate: T.rebound180Rate, slip: true, stop: r.speed / T.spinStop, lip: true, t: r.t };
  lockInput(r); r.boost = 1.0;
}
// Check turn: a quick, modest turn back down (about as much as a slash:
// `checkTurn` rad at most, ending no steeper than `checkExit` down), at
// `checkRate`, then the board's yours again.
function startCheckTurn(r, combo) {
  const T = TUNE;
  r.assist = { dir: -1, target: Math.max(r.phi - T.checkTurn, -T.checkExit), rate: T.checkRate };
  lockInput(r);
  r.roundhouse = null; r.slash = null;
  r.events.push({ type: 'move', move: 'check', speed: r.speed, combo, xs: r.xs });
}

export const AIR_GRACE = 0.12; // (s after an air launches that a turn still makes it the lip's turn: stepAir)
// The water letting go (stepSurf, above): off the face where you are, at your speed and heading, falling (stepAir).
export const RELEASE = { on: true, ny: 0.05, steps: 2, regrab: 0.3 }; // (ny: past vertical by ~3 deg before it counts; steps: in a row)
function startDrop(r, f) {
  syncPose(r, f);
  if (r.moveVel) r.vel = r.moveVel.slice(); // (as you were really moving: stepRider)
  { const into = v3.dot(r.vel, f.n); if (into < 0) r.vel = v3.sub(r.vel, v3.mul(f.n, into)); } // (none of it into the water: you leave along it or away)
  r.vel[1] = airCapped(r.vel[1]);
  r.mode = 'air'; r.airSpin = 0; r.airTime = 0; r.spinArmed = false; r.overTheBack = false; r.airFlip = 0; r.flipArmed = false; r.flipRate = 0; r.spinRate = 0;
  r.airAxis = [0, 1, 0]; r.airAlong = Math.cos(r.phi) >= 0 ? 1 : -1;
  r.pos = v3.add(f.P, v3.mul(f.n, 0.02)); // (just off the water, so the first step doesn't meet it again)
  if (r.takeoff && r.time > 1) r.takeoff = false; // (only a drop straight off the takeoff is its free fall)
  r.launchSpeed = r.speed; r.drop = true; r.dropPend = 0; r.lipSnap = null; r.bigAir = false;
  r.events.push({ type: 'drop', speed: r.speed, xs: r.xs, t: r.t });
}
function startLipSnap(r, top, target) {
  r.lipSnap = { t: Math.max(r.t, top + TUNE.snapLine), target, time: 0, standing: true };
  lockInput(r);
  r.slide = -r.phi; r.phi = 0;
  r.roundhouse = null; r.slash = null;
}

// While a move has the board your steering is ignored; as soon as the move
// is done, whatever you're holding takes effect again (even if you never let
// go). (An earlier version kept ignoring a held key until you pressed it
// again; the user preferred just the delay.)
function lockInput(r) { r.lock = { dir: r.inDir }; }

// The wave sliding past keeps your real height (the user's wave, 2026-11-24: "at the end you get whacked by a wall of water
// that you run into"). On waves with ridges (a built wave's profile, Raglan+'s sections) the shape belongs to the reef, at
// RIDGE.c + xs, so as the curl moves on, the shape at your spot changes even while you hold still against the curl: that's
// moving along the reef, and moving along the wave keeps your real height (stepSurf's move). Staying at the same place in
// the shape instead lifted you ~0.7 m wherever the wave turned hollower (a 4.9 m wave going crumbly -> ledge across a loop's
// seam, or into a barrel section), straight up into the lip. Trestles' wave changes in time for real and has no ridges.
function holdHeight(r) {
  const h = r.held; r.held = null;
  if (!h || h.xs !== r.xs || h.t !== r.t) return; // (something else moved you since)
  const f = frameAt(r.xs, r.t);
  // (faded in with the face's slope as stepSurf's move, KEEP_HEIGHT: a hard switch at ~14 deg jolted you sideways low on the face)
  const sl = Math.abs(f.Pt[1]) / Math.max(1e-6, Math.hypot(f.Pt[1], f.Pt[2])), k = sstep(KEEP_HEIGHT[0], KEEP_HEIGHT[1], sl);
  if (k > 0) r.t += k * clamp(-(f.P[1] - h.y) / f.Pt[1], -0.5, 0.5);
}
function stepSurf(r, input, dt) {
  const T = TUNE;
  r.moveCooldown = Math.max(0, r.moveCooldown - dt);
  if (r.lipPace) { r.speed = Math.max(r.speed, r.lipPace); r.lipPace = 0; } // (a 180 off the top's fins caught last step: the pace the slide carried you)
  const speedAtStart = r.speed;
  // Riding backwards: after a moment the board spins back round to forwards.
  if (r.fakie) {
    r.fakie.time += dt;
    if (r.fakie.time > T.fakieTime) {
      r.fakie.spin += T.fakieSpinRate * dt;
      if (r.fakie.spin >= Math.PI) { r.fakie = null; r.events.push({ type: 'move', move: 'revert', speed: r.speed, xs: r.xs }); }
    }
  }
  holdHeight(r);
  { // (the steepest you've climbed in the last 0.35 s: a vertical snap counts the climb, not where the nose is by the time
    // the snap starts, after the Right turn has begun to bring it round; the user, 2026-11-25)
    const sp = Math.sin(r.phi);
    if (sp >= r.climbPeak || r.time - r.climbPeakT > 0.35) { r.climbPeak = sp; r.climbPeakT = r.time; }
  }
  let f = frameAt(r.xs, r.t);
  // For airs (the user, 2026-11-22): how fast you're actually rising (m/s, smoothed over ~0.1 s; not where the nose
  // points: on a floater the nose can point up while the foam holds you level), and when you were last in a move.
  if (dt > 0) {
    const vy = r.lastY === undefined ? 0 : (f.P[1] - r.lastY) / dt;
    r.vy = (r.vy || 0) + (vy - (r.vy || 0)) * (1 - Math.exp(-dt / 0.1));
  }
  r.lastY = f.P[1];
  if (r.floater || r.assist || r.lipSnap || r.snapGrip || r.slide > 0 || r.roundhouse) r.lastBusy = r.time;

  const pk = pocketPower(r.xs);
  const foam = foamAt(r.xs, r.t);
  const top = topOfFace(r.xs);
  const height = clamp((T.tBottom - r.t) / (T.tBottom - top), 0, 1); // 0 bottom, 1 top
  r.flatsOut = r.t > T.tBottom ? flatsOut(r, flatsEdge(r.xs, top)) : 0; // (out on the flats: 0 at the bottom of the face .. 1 at the edge)
  const low = 1 - sstep(0.15, 0.6, height); // 1 at the bottom of the face, 0 up top
  // (the wave's power for speed: the pocket, or a steep wall standing up anywhere along it, whichever is more; moves and
  // zones still go by the pocket alone)
  // (only out of the pocket: there the pocket's own speed is kept as it was, `1 - pk`)
  const wall = T.wallK ? wallPower(r.xs) * (1 - pk) : 0; r.wall = wall;
  const pkDrive = Math.max(pk, wall);
  // (`physPocket` waves: on the face at all, any real slope; out on the flats, 0)
  const steepAny = sstep(0.01, 0.06, 1 - f.n[1]);
  // 0 on flat water, 1 on a steep face; the pocket counts as steep even near
  // the rounded crest (and so does a steep wall: on Trestles' 25-30 deg walls the face's own slope only reads ~0.2).
  // (a wall's power sets how much it's worth, in `pkSpeed` below; here a wall face just counts as steep, fading in out of
  // the pocket, or it would count twice: a 0.6 wall came out worth 0.6 x 0.6 of the pocket)
  // (and the wall by its own angles, `wallAngles`: the pocket's gate, 18-46 deg, lets only ~5% through on a 24 deg wall)
  const faceAng = wall > 0 ? Math.acos(clamp(f.n[1], -1, 1)) * 180 / Math.PI : 0;
  const steep = Math.max(clamp((1 - f.n[1]) / 0.55, 0, 1), 0.85 * pk * sstep(0.05, 0.3, 1 - f.n[1]),
    wall > 0 ? 0.85 * (1 - pk) * sstep(...(T.wallAngles || [17, 28]), faceAng) : 0);
  r.pocket = pk; r.foam = foam; r.height = height;

  // --- steering ---
  // Every input is the same rail-to-rail carve; only the direction differs:
  //  - Left/Right: counterclockwise / clockwise (as seen from the beach)
  //  - Up/Down: whichever way swings the nose up / down the face, until it
  //    points straight up / down (so it never loops you over)
  //  - touch stick: toward where it points, harder the further you push
  // How tight you can turn depends on where you are: up top the board pivots
  // (snappy), at the bottom it's a long rail-to-rail arc. Hold a turn and you
  // progressively lean into it harder: a tighter arc that drives more.
  // Start a turn while pointing down the face (a bottom turn) and you're
  // committed at once: full lean, a slightly wider arc, more drive.
  {
    const raw = clamp((input.turn || 0) + (input.tilt || 0), -1, 1);
    r.inDir = raw ? Math.sign(raw) : (input.aim && (input.aim[0] || input.aim[1]) ? 2 : 0);
    const busy = r.assist || r.lipSnap || r.snapGrip;
    if (r.lock && !busy) r.lock = null; // the move's done: your input counts again
    if (r.lock) input = { crouch: input.crouch, walk: input.walk }; // (walking the board still works during a move)
  }
  const wantsTurn = !!(input.turn || input.tilt || (input.aim && (input.aim[0] || input.aim[1])));
  if (!wantsTurn || Math.sin(r.phi) > 0.5) r.bottomCarve = false;
  else if (r.turnHeld === 0 && !r.turnDir && Math.sin(r.phi) < -0.3 && height < 0.6) r.bottomCarve = true;
  // (the committed bottom turn's arc held for as long as you hold that turn: it ended with the bottom turn as the nose came up past
  // ~30 deg, still at the bottom, the arc 1.15x -> 0.7x in one step (5.5 -> 3.4 m), a held bottom turn tightening sharply toward
  // its end (the user, 2026-12-09). From there only climbing tightens it (rTop .. rBottom by height); let go or turn the other
  // way and it's an ordinary turn again)
  r.carveArc = r.bottomCarve || (!!r.carveArc && wantsTurn && r.turnHeld > 0 && (r.inDir === 2 || r.inDir === r.turnDir));
  const hard = r.bottomCarve ? 1 : r.hard;
  // One control, from the surfer's point of view: Left (or Up) turns the
  // board to the surfer's left, Right (or Down) to their right. Riding right
  // along the wave, the surfer's left is up the face. Nothing depends on
  // which way you're riding, so it can never flip.
  const steer = clamp((input.turn || 0) + (input.tilt || 0), -1, 1);
  if (steer) { r.lastTurnInput = r.time; r.lastTurnInputDir = Math.sign(steer); } // (you asking to turn, whether or not the board can yet: the lip's turn-or-air check, `turnWindow`)
  // Toward the wall of the wave or away, decided once when a turn starts and kept until you let go (2026-11-18, the
  // user): toward the wall = the swing's first ~25 deg takes the nose further up the face (from straight down
  // either way is toward the wall, from straight up either way away). It used to be re-decided every frame from the
  // nose's heading, so one turn switched halfway. On waves with `wallTurn` a turn from the tail toward the wall is
  // that much slower, wherever she is on the wave (on top of the pivot settings by direction); from the middle and
  // the nose turns are the same both ways.
  const swing = steer ? Math.sign(steer) : input.aim && (input.aim[0] || input.aim[1]) ? Math.sign(wrap(Math.atan2(input.aim[1], input.aim[0]) - r.phi)) : 0;
  if (!swing) r.pivotDir = 0;
  else if (swing !== r.pivotDir) { r.pivotDir = swing; r.pivotUp = Math.sin(r.phi + swing * 0.44) > Math.sin(r.phi); }
  // (shortboard feet: back = sharper, forward = more rail to rail)
  const sBack = Math.max(0, -r.shuf), sFwd = Math.max(0, r.shuf);
  const shufR = 1 + (T.backRadius - 1) * sBack + (T.fwdRadius - 1) * sFwd, shufT = 1 + (T.backTurn - 1) * sBack + (T.fwdTurn - 1) * sFwd;
  // (`steepTurn`, the longboard, boards.js: its arc a little wider on a gentler face, tighter on a steeper one, by the same
  // sqrt(sin face / sin steepRef) the turn's drive uses, within 0.85-1.25 of its radius)
  const steepR = T.steepTurn && r.steepS ? clamp(Math.sqrt(Math.sin(T.steepRef * Math.PI / 180) / Math.max(0.05, Math.sin(r.steepS * Math.PI / 180))), 0.85, 1.25) : 1;
  // (a longboard's tail, turning back toward the face low on it, `tailUpDrive` (the user, 2026-12-10: a bottom turn off the tail
  // back toward the face should build a bit more speed, a sharper arc): weighting the fins, its rail share drives more, and it
  // isn't slowed as the tail's turns toward the wall are (wallTurn, pocketWallTurn, which still hold higher up the face): its
  // pivot share swings it round tighter than a carve from the middle. By how far back you stand and how low on the face you are)
  const tailUp = T.tailUpDrive && swing && r.pivotUp ? Math.max(0, -r.foot) * low : 0;
  const radius = (T.rTop + (T.rBottom - T.rTop) * low) * (r.carveArc ? T.bottomCarveRadius : 1 - (1 - T.hardRadius) * hard) * shufR * steepR;
  const rateCap = T.turn * (1 + (T.hardRate - 1) * hard) * shufT;
  // (`flatsTurn`, the longboard, boards.js: out on the flats the board has slowed and its arc is wide, so a rail turn back to
  // the face sat on `minTurn`; there its floor rises to `flatsTurn`, fading in from 15% of the face down to 5%. The user, 2026-12-16)
  const minTurn = T.flatsTurn ? Math.max(T.minTurn, T.minTurn + (T.flatsTurn - T.minTurn) * (1 - sstep(0.05, 0.15, height))) : T.minTurn;
  let rate = tubeTurnK(r, T) * (1 - (T.noseTurnDamp || 0) * r.nose) * clamp(r.speed / radius, minTurn, rateCap); // (damped in the barrel: subtler turns the deeper you are)
  if (sBack > 0) rate += (rateCap * tubeTurnK(r, T) - rate) * T.backPivot * sBack; // (back foot: a little more pivot, less tied to speed)
  // (energy pocket, shortboards, `skidDriveK`: the share of this turn's rate beyond what a carve at this speed can make,
  // speed / radius, comes from the minimum turn rate and the back foot's pivot: the tail skidding round, not the rail.
  // It drives at `skidDriveK` of a carve, like a longboard's pivot share; the user, 2026-11-21)
  if (T.skidDriveK != null && !T.pivotRate) {
    const carve = tubeTurnK(r, T) * (1 - (T.noseTurnDamp || 0) * r.nose) * r.speed / radius;
    r.skid = rate > carve ? 1 - carve / rate : 0;
  } else r.skid = 0;
  // Fin pivot (longboard, `pivotRate`): stepped back on the tail, the board swings round
  // the fin at its own rate, however slow you're going, instead of carving an arc on the rail.
  // (turning away from the lip, nose swinging down the face, it pivots quicker: `pivotDownRate`)
  // (and it swings slower as the board slows: full quickness from `pivotSpeedRef` up, down to `pivotSlowMin` of it
  // nearly stopped; the user, 2026-11-18)
  const pivotSpeedK = T.pivotSpeedRef ? clamp(r.speed / T.pivotSpeedRef, T.pivotSlowMin ?? 0.4, 1) : 1;
  if (T.pivotRate && r.pivot > 0) rate += (T.pivotRate * (r.pivotUp ? 1 : (T.pivotDownRate ?? 1)) * pivotSpeedK - rate) * r.pivot;
  // Which way you're riding along the wave, with hysteresis: it only flips
  // once you're clearly heading the other way, so Up/Down can't swap
  // direction while the nose is near vertical (e.g. coming off a snap).
  if (Math.cos(r.phi) > 0.3) r.rideDir = 1;
  else if (Math.cos(r.phi) < -0.3) r.rideDir = -1;
  const wallK = Math.max(0, -r.foot) * (T.tailUpDrive ? 1 - low : 1); // (tail turns only; low on the face a tail turn toward it is `tailUpDrive`'s instead)
  if (swing && r.pivotUp && T.wallTurn) rate *= 1 - (1 - T.wallTurn) * wallK;
  // In the pocket, tail turns are slower still (Queens `pocketTurn`, the user, 2026-11-18), more so toward the wall
  // (`pocketWallTurn` on top), fading out with the pocket's power toward the shoulder and the whitewater.
  if (swing && T.pocketTurn) rate *= 1 - pk * (Math.max(0, -r.foot) * T.pocketTurn + (r.pivotUp ? wallK * (T.pocketWallTurn || 0) : 0));
  // (the held bottom turn eases off as it comes back to the face, as the legs extend: it held its arc, so its rate kept climbing
  // with the speed it built, 103 -> 141 deg/s, tightest as you came up the face (the user, 2026-12-12). After the minimum rate:
  // it's the turn letting go, not a wider arc held up by the floor. Held on past vertical it stays eased, no jump back to the full
  // rate (was ~96 -> 141 deg/s in one step); let go and turn again for a full-rate top turn)
  if (r.carveArc && T.bottomEase) rate /= 1 + T.bottomEase * bottomTurnUp(r.phi, height);
  if (r.floater && T.floaterSteer) rate *= FLOAT_TURN; // (on the foam the fins hold less: turns a little slower)
  let d = 0;
  if (steer) d = steer * rate * dt;
  else if (input.aim && (input.aim[0] || input.aim[1])) {
    const push = Math.min(1, Math.hypot(input.aim[0], input.aim[1]));
    d = clampTurn(wrap(Math.atan2(input.aim[1], input.aim[0]) - r.phi), rate * (0.45 + 0.55 * push) * dt);
  }
  // Which way the player is turning (remembered briefly, for whitewater hits)
  // and how long they've held it (for the progressive lean).
  if (d) {
    const dir = Math.sign(d);
    r.turnHeld = dir === r.turnDir ? r.turnHeld + dt : 0;
    r.turnDir = dir; r.turnDirAge = 0;
  } else {
    r.turnHeld = 0;
    r.turnDirAge += dt;
    if (r.turnDirAge > 0.15) r.turnDir = 0;
  }
  r.hard = r.bottomCarve ? 1 : sstep(T.hardAfter[0], T.hardAfter[1], r.turnHeld);
  // --- fin pivot (longboard) ---
  // Walked back to the tail (r.foot -1, the walk buttons below), every turn up on the wave
  // pivots round the fin: the nose lifts and the board swings at `pivotRate` (above),
  // whichever way you're heading, scrubbing speed as it swings (`pivotDrag`) and making none.
  // Out on the flats in front of the wave a turn is on the rail even from the tail. From the
  // middle or further forward, turns are rail turns.
  if (T.pivotRate) {
    // A pivot has to start up on the wave, but once started it carries on until you let go of the turn,
    // even if it swings you down onto the flats (facing the whitewater, a turn down the face used to drop
    // to a slow rail turn partway round).
    // (out on the flats it eases off: full pivots for the first few feet past the bottom of the face,
    // `pivotFlats[0]` in surface units, fading to rail turns by `pivotFlats[1]`)
    const allow = r.tube ? 0 : 1 - sstep(T.pivotFlats[0], T.pivotFlats[1], r.t - T.tBottom);
    if (!d) r.pivotHeld = false;
    else if (allow > 0.5 && r.foot < -0.5) r.pivotHeld = true;
    // Which way: nose swinging up the face toward the lip, or down away from it. Toward the lip it's more of
    // a rail turn that drives (`pivotMaxUp`, `pivotDriveUp`); away from it more of a quick pivot (`pivotMax`,
    // `pivotDownRate`, `pivotDriveK`).
    // Decided once, when the turn starts, and kept until you let go (2026-11-18, the user: it should go by whether the
    // board pivots toward the wall of the wave or away). It used to be re-decided every frame from where the nose was
    // heading, so one pivot switched halfway: heading back and swinging round down the face, the second half (nose
    // coming back up) slowed to the toward-the-wall setting. Toward the wall = the swing's first ~25 deg takes the
    // nose further up the face (from straight down either way is toward the wall, from straight up either way away).
    // (r.pivotUp: toward the wall or away, decided once per turn where the turn starts, above)
    let pmax = r.pivotUp ? (T.pivotMaxUp ?? T.pivotMax ?? 1) : (T.pivotMax ?? 1);
    // (`pivotFastSpeeds`: the pivot share falls with speed, the rail biting harder as the board planes: from the share
    // above at the slow speed to `pivotMaxFast` / `pivotMaxUpFast` at the fast one; the user, 2026-11-21)
    if (T.pivotFastSpeeds) pmax += ((r.pivotUp ? T.pivotMaxUpFast : T.pivotMaxFast) - pmax) * sstep(T.pivotFastSpeeds[0], T.pivotFastSpeeds[1], r.speed);
    const pv = (r.pivotHeld && !r.tube ? 1 : allow) * Math.max(0, -r.foot) * pmax; // (the tail spot is just ahead of the very tail, so it's part pivot, part rail)
    r.pivot += (pv - r.pivot) * (1 - Math.exp(-dt / 0.08));
  }
  // --- slash: a Right turn started low on the way up (also in the barrel) ---
  // While it slides, your line keeps carving normally (carrying you on up the
  // face) and the board swings round ahead of it (r.slide); when you let go,
  // or it's swung far enough, the fins grip and your line catches up to the
  // board. The total turn is sharper than a carve, but it's still a turn:
  // nothing is added to your speed.
  r.rightHeld = steer < 0 ? r.rightHeld + dt : 0;
  const inTube = !!r.tube;
  const SG = (key) => (inTube && T.slashTube[key] !== undefined ? T.slashTube[key] : T[key]); // (gentler gates in the barrel)
  if (!r.slash && !r.slide && !r.lipSnap && steer < 0 && r.rightHeld <= SG('slashWindow') && r.moveCooldown === 0 && !r.assist && !r.floater && !r.fakie
    && r.speed > T.slashMinSpeed && height < SG('slashLow')
    && r.time - ((inTube ? r.tubeDropTime : r.steepDropTime) ?? -9) < SG('slashDropRecent') // a real bottom turn, not a little turn in the pocket
    && Math.sin(r.phi) > SG('slashClimb') && Math.cos(r.phi) > -0.5 // on the way up (not cutting back along the wave)
    && (inTube || (pk > T.slashPocket && foam < 0.3))) {
    // Armed: the fins hold for a moment (an ordinary carve), then release.
    r.slash = { time: 0, released: false, tube: !!inTube };
  }
  // --- layback snap: the same, started higher, in the pocket ---
  if (!r.slash && !r.slide && !r.lipSnap && !inTube && !T.pivotRate && steer < 0 && laybackOn && !isBackside() // (frontside only; behind ?layback) && r.rightHeld <= T.slashWindow && r.moveCooldown === 0
    && !r.assist && !r.floater && !r.fakie && r.speed > T.slashMinSpeed
    && height >= T.laybackLow && r.t > snapZoneT(r.xs, top) // (higher up, at the lip, it's a snap)
    && r.time - (r.steepDropTime ?? -9) < T.laybackDropRecent // (out of a real bottom turn)
    && Math.sin(r.phi) > T.slashClimb && Math.cos(r.phi) > -0.5
    && pk > T.laybackPocket && foam < 0.3) {
    r.slash = { time: 0, released: false, tube: false, layback: true };
  }
  let gripD = 0;
  // Snap on the lip: the board swings round in place while your line runs
  // along the lip (heading = phi - slide); then the fins grip, below.
  if (r.lipSnap) {
    const ls = r.lipSnap;
    // (the move has the board while it swings)
    ls.time += dt;
    d = 0;
    let head = r.phi - r.slide;
    if (ls.standing) {
      // the board comes round to point straight up the face ...
      head = Math.min(Math.PI / 2, head + T.snapStandRate * dt);
      if (head >= Math.PI / 2 - 1e-4) ls.standing = false;
    } else head = Math.max(ls.target, head - (ls.vertical ? T.vertSnapSwing : T.lipSnapSwing) * dt); // ... then spins down to the right
    r.slide = r.phi - head;
    if (head <= ls.target + 1e-4 || ls.time > (ls.vertical ? 0.6 : 0.5)) { r.lipSnap = null; r.snapGrip = true; r.gripVertical = !!ls.vertical; }
  }
  if (r.slash) {
    const sl = r.slash;
    const S = (k) => (sl.tube && T.slashTube[k] !== undefined ? T.slashTube[k] : sl.layback && T.layback[k] !== undefined ? T[k] * T.layback[k] : T[k]); // barrel settings in the tube, scaled for a layback
    sl.time += dt;
    if (!sl.released) {
      if (steer >= 0 || r.assist || r.floater) r.slash = null; // let go before the fins released: just a turn
      else if (sl.time >= (sl.layback ? T.laybackHold : T.slashHold)) {
        sl.released = true; sl.time = 0;
        r.moveCooldown = T.moveGap;
        r.events.push({ type: 'move', move: sl.layback ? 'layback' : 'slash', speed: r.speed, xs: r.xs, tube: sl.tube, combo: r.time - (r.lastBottomTurn ?? -9) < T.comboWindow });
        if (sl.layback) r.laybackT = 0; // (time since the fins let go: the surfer's pose)
      }
    } else if ((steer >= 0 && !sl.layback) || sl.time > S('slashTime') || r.assist || r.floater || r.phi - r.slide < -S('slashEnd')) {
      r.slash = null;
    }
    else {
      // (a layback snap, once the fins let go, has the board: it swings on round past straight down until it points back
      // toward the curl, whatever you're holding (the user's reference series), then the fins grip and you turn for the shoulder)
      const k = sl.layback ? 1 : Math.abs(steer);
      r.slide = Math.min(S('slashSlideMax'), r.slide + S('slashSpin') * k * dt); // the board swings round ahead of your line ...
      gripD = -S('slashFollow') * S('slashSpin') * k * dt; // ... and your line partly follows it
      d = sl.layback ? 0 : d * S('slashCarve'); // (in the barrel your own carve mostly gives way to the slide)
    }
  }
  // --- roundhouse: out on the shoulder, turning back toward the whitewater ---
  // (it starts from a turn begun while riding along or down the line; not a
  // bottom turn: turning the nose back up from pointing down)
  const bottomTurning = Math.sin(r.phi) < -0.3 && Math.sign(d) === (r.rideDir >= 0 ? 1 : -1);
  if (!r.roundhouse && d && r.turnHeld <= 0.1 && !bottomTurning && !r.assist && !r.lipSnap && !r.snapGrip && !r.slash && !r.floater && !r.tube
    && r.xs > T.roundhouseZone && pk < T.roundhousePocket && Math.cos(r.phi) > 0.2 && !(r.foot < -0.5)) { // (from the tail a cutback is a fin pivot, not a dropknee turn)
    r.roundhouse = { dir: Math.sign(d), turned: 0, depth: 0, scored: false, time: 0, high: height >= T.roundhousePower.top, held: 0, power: 0 };
  }
  if (r.roundhouse) {
    const rh = r.roundhouse;
    if (!d || Math.sign(d) !== rh.dir || r.assist || r.lipSnap || r.slash || r.floater) r.roundhouse = null;
    else {
      // A slow, wide start: hold it and it eases into the full turn.
      rh.time += dt;
      // (power: held at the turn's full rate, begun high up; easing off the turn lets it go again)
      const RP = T.roundhousePower, full = Math.abs(d) >= 0.9 * rate * dt;
      rh.held = full ? rh.held + dt : 0;
      rh.power = rh.high && rh.held > RP.after ? Math.min(1, rh.power + dt / RP.ramp) : Math.max(0, rh.power - dt / 0.3);
      d *= T.roundhouseStart + (1 - T.roundhouseStart) * sstep(T.roundhouseHold, T.roundhouseHold + T.roundhouseRamp, rh.time);
      d *= 1 + (T.roundhouseDeep - 1) * rh.depth; // deeper in, it comes round faster
      d *= T.roundhouseRate || 1; // (a longboard's dropknee turn comes round faster than its normal turns)
      d *= 1 + (RP.tighter - 1) * rh.power; // (power: tighter still)
      d = clampTurn(d, (T.roundhouseMaxRate + (RP.maxRate - T.roundhouseMaxRate) * rh.power) * dt);
      rh.turned += Math.abs(d);
      rh.depth = sstep(T.roundhouseDepth[0], T.roundhouseDepth[1], rh.turned);
      if (!rh.scored && rh.turned > T.roundhouseScore && Math.cos(r.phi + d) < -0.3) {
        rh.scored = true;
        r.lastRoundhouse = r.time;
        r.events.push({ type: 'move', move: 'roundhouse', speed: r.speed, xs: r.xs, combo: r.time - (r.lastBottomTurn ?? -9) < T.comboWindow });
      }
    }
  }
  // (for the surfer's pose: crouch lower and lean deeper as the roundhouse comes round)
  r.crouchDepth += ((r.roundhouse ? r.roundhouse.depth : 0) - r.crouchDepth) * (1 - Math.exp(-dt * (r.roundhouse ? 10 : 4)));
  if (r.roundhouse) r.hard = Math.max(r.hard, r.roundhouse.depth);
  r.rhPower = r.roundhouse ? r.roundhouse.power : 0; // (the surfer's pose: further over, lower)
  // --- walking the board and noseriding (waves with `noseride`: the longboard) ---
  // Three spots along the board (r.foot): -1 the tail (fin pivots, slower), 0 the middle
  // (rail turns, the fastest trim), 1 the nose (hang five). Walk up / walk back (buttons,
  // keys) move one spot per press (`tailWalk` s between the tail and the middle, `noseWalkUp`
  // / `noseWalkBack` between the middle and the nose). On the nose
  // you can barely steer (noseTurnDamp, in `rate` above). In the pocket the
  // nose trims you to the curl's speed, so you slow down and stay there; out
  // on the shoulder (pocket power below nosePocket) it drags and starts going
  // under, and stay out there too long and you pearl.
  // The stall (the user, 2026-11-23): already all the way back (the shortboard's back spot, the longboard's tail), back again
  // pushes hard on the tail: for `stallTime` s (held, as long as you hold it) it scrubs `stallScrub` m/s^2 off your speed and
  // the pocket stops topping you up (`stallHold` of its pull), and in the barrel its carry eases off: you sink deeper or let
  // the curl catch up. You keep steering. Moving the feet off the back ends it.
  // (the shortboard has no back spot (the user, 2026-12-11): from the middle, its normal stance, back once is the stall)
  const atBack = WAVE.noseride ? r.footGoal <= -1 && r.foot <= -0.95 : WAVE.shuffle ? r.shufGoal <= 0 && r.shuf <= 0.05 : false;
  if (r.mode === 'surf' && atBack && input.walk && input.walk !== 'cycle' && input.walk < 0) {
    if (!(r.stall > 0)) r.events.push({ type: 'stall' });
    r.stall = T.stallTime;
  } else if (r.stall > 0 && atBack && input.stallHold) r.stall = Math.max(r.stall, 0.15);
  r.stall = r.mode === 'surf' && atBack ? Math.max(0, (r.stall || 0) - dt) : 0;
  r.stallK = (r.stallK || 0) + ((r.stall > 0 ? 1 : 0) - (r.stallK || 0)) * (1 - Math.exp(-dt * 10));
  // (stalling on a steep face, in the barrel or right outside it: the hand goes into the face beside you instead of sitting
  // back on the tail (the user, 2026-11-23: frontside-barrel-stall / backside-barrel-stall in braickish/reference-images:
  // the hand cuts the face about shin height, just beside and behind the feet). Steep: the face under you at least
  // `handSteep` deg. r.wallPt: where the hand touches (peel frame); r.handDrag eases 0-1.)
  let drag = 0;
  if (r.stallK > 0.01 && r.mode === 'surf') {
    const fr = frameAt(r.xs, r.t), ang = Math.acos(Math.min(1, Math.abs(fr.n[1]))) * 180 / Math.PI;
    const sp = Math.sin(r.phi); // (the hand only goes in heading flat along the face or a little down (the user, 2026-11-23): climbing, or dropping steeply, it's the tail)
    if ((ang >= T.handSteep || r.tube) && sp <= T.handHeading[0] && sp >= T.handHeading[1]) { drag = 1; r.wallPt = surface(r.xs - 0.5 * r.rideDir, Math.max(0, r.t - 0.12)); } // (just behind the board, barely up the face from it: shin height beside you)
  }
  // The hand in the face under the lip, on its own (the user, 2026-12-08: "if the wave is pitching over you and you are close to
  // face ... a hand in the water to drag and slow down a bit", not while you're driving): the lip pitching over you (low under
  // a barrelling section, wave.js tubeAt; in the barrel, short of `deep` of the way in), the face beside you steep (`handSteep`), and you holding a line, not
  // driving: heading along the face within `handAuto.heading` (sin: ~10 deg down to ~9 deg up), no turn asked for in the last
  // `handAuto.quiet` s. It scrubs `handAuto.scrub` m/s^2 at full drag and the pocket tops you up to `handAuto.hold` of its pace
  // (a little slower, not a stall: on Pipe ~0.4 mph off a ride's average, ~2 m less gained on the curl over 8 s).
  r.handAuto = false;
  if (!drag && r.mode === 'surf' && !r.stepOff && T.handAuto) {
    const A = T.handAuto, sp = Math.sin(r.phi);
    // (in the barrel too (the user, 2026-12-08: "but stop if you get too deep or start pumping"): only short of `handAuto.deep` of
    // the way in (0 at the exit, 1 at the pinch, tubeDepth), where the tube's deep boost starts (tubeHoldAt): deeper, you keep the
    // pace to make it out (the user, 2026-11-24); pumping is turning, which keeps the hand out (`quiet`))
    const lipOver = r.tube ? tubeDepth(r) < T.handAuto.deep : tubeAt(r.xs) > 0.5 && (r.height ?? 1) < 0.7;
    const holding = sp <= A.heading[0] && sp >= A.heading[1] && r.time - (r.lastTurnInput ?? -9) > A.quiet;
    if (lipOver && holding) {
      const fr = frameAt(r.xs, r.t), ang = Math.acos(Math.min(1, Math.abs(fr.n[1]))) * 180 / Math.PI;
      if (ang >= T.handSteep || r.tube) { drag = 1; r.handAuto = true; r.wallPt = surface(r.xs - 0.5 * r.rideDir, Math.max(0, r.t - 0.12)); }
    }
  }
  r.handDrag = (r.handDrag || 0) + (drag - (r.handDrag || 0)) * (1 - Math.exp(-dt * 12));
  if (WAVE.shuffle && !WAVE.noseride) {
    // shortboard: shuffle the feet back / middle / forward (see `shuffleTime` in RIDER_TUNE)
    if (input.walk && input.walk !== 'cycle') r.shufGoal = clamp(r.shufGoal + Math.sign(input.walk), 0, 1); // (middle / forward: no back spot, 2026-12-11)
    const st = dt / T.shuffleTime;
    r.shuf = r.shuf < r.shufGoal ? Math.min(r.shufGoal, r.shuf + st) : Math.max(r.shufGoal, r.shuf - st);
  }
  if (WAVE.noseride) {
    // (Space: 'cycle' walks back -> middle -> front -> middle -> back, turning round at each end)
    if (input.walk === 'cycle') {
      if (r.footGoal >= 1) r.walkDir = -1; else if (r.footGoal <= -1) r.walkDir = 1;
      r.footGoal = clamp(r.footGoal + r.walkDir, -1, 1);
    } else if (input.walk) r.footGoal = clamp(r.footGoal + Math.sign(input.walk), -1, 1);
    if (r.foot < r.footGoal) r.foot = Math.min(r.footGoal, r.foot + dt / (r.foot >= 0 ? T.noseWalkUp : T.tailWalk));
    else if (r.foot > r.footGoal) r.foot = Math.max(r.footGoal, r.foot - dt / (r.foot > 0 ? T.noseWalkBack : T.tailWalk));
    r.nose = Math.max(0, r.foot);
    const n = sstep(0.3, 1, r.nose);
    if (r.nose >= 1 && !r.onNose) { r.onNose = true; r.events.push({ type: 'move', move: 'hang5', speed: r.speed, xs: r.xs }); }
    if (r.onNose) r.noseTime += dt;
    // Hang ten (hang-ten-position.jpg in braickish/reference-images, 2026-11-18, the user's idea): on the nose in
    // the pocket, about mid-way up the wall, she steps the back foot up beside the front one by herself (both feet
    // over the nose, facing it); out of that spot she steps it back to hang five. It has to hold for `tenSettle` s
    // to step up, and stays a little beyond the spot once there (`tenMargin`), so it doesn't flicker at the edges.
    if (T.tenPocket !== undefined) {
      const m = r.tenGoal ? T.tenMargin : 0;
      const spot = r.onNose && r.footGoal >= 1 && r.nose >= 1 && pk >= T.tenPocket - m && height >= T.tenLow - m && height <= T.tenHigh + m;
      r.tenWait = spot ? r.tenWait + dt : 0;
      r.tenGoal = spot && (r.tenGoal || r.tenWait >= T.tenSettle) ? 1 : 0;
      r.ten = r.ten < r.tenGoal ? Math.min(1, r.ten + dt / T.tenStep) : Math.max(0, r.ten - dt / (r.footGoal < 1 ? T.tenStep * 0.6 : T.tenStep));
      if (r.ten >= 1 && !r.tenDone) { r.tenDone = true; r.events.push({ type: 'move', move: 'hang10', speed: r.speed, xs: r.xs }); }
      if (r.ten >= 1) r.tenTime += dt;
    }
    if (r.onNose && r.nose < 0.6) { // walked back
      r.events.push({ type: 'noseride', time: r.noseTime, tenTime: r.tenTime });
      r.onNose = false; r.noseTime = 0; r.tenTime = 0; r.tenDone = false;
    }
    if (n > 0) {
      r.speed += ((T.noseSpeed ? T.noseSpeed * PEEL_SPEED : PEEL_SPEED - (T.noseUnder || 0)) - r.speed) * (1 - Math.exp(-dt * T.noseHold * pk * n)); // (a touch under the curl's speed: the wave adds a little back)
      // (out of the pocket the nose bogs the board down toward `noseStall` x the curl's speed, wherever you are, so the pocket
      // catches back up: boards.js LONGBOARD_SPEED, the user, 2026-12-13)
      if (T.noseStall) {
        const stall = clamp(1 - pk / T.noseStallPocket, 0, 1), to = T.noseStall * (r.curlS ?? PEEL_SPEED);
        if (stall > 0 && r.speed > to) r.speed += (to - r.speed) * (1 - Math.exp(-dt * T.noseStallRate * stall * n));
      }
      const out = clamp(1 - pk / T.nosePocket, 0, 1); // 0 in the pocket .. 1 well out on the shoulder
      r.speed *= Math.exp(-dt * T.noseDrag * out * n);
      r.noseRisk = clamp(r.noseRisk + (out > 0 ? out * n / T.nosePearl : -1.5) * dt, 0, 1);
      if (r.noseRisk >= 1) return wipe(r, 'Pearled! (noseride in the pocket, not out on the shoulder)');
    } else r.noseRisk = Math.max(0, r.noseRisk - 1.5 * dt);
  }
  // In the barrel: crouch lower the deeper you are (a compact crouch as you go
  // in, right down to the full barrel stance deep in), and really deep, a
  // slight lean onto the front foot (which drives you forward a little; see
  // the trim drive below). Both build up gradually.
  const tdep = r.tube ? tubeDepth(r) : 0;
  // (and lower the smaller the tube, the user, 2026-11-22: the stance measured against the tube's real height (tubeHeight; the
  // surfer stands ~1.75 m, the barrel stance ~1.2 m): a tube of 3 m or more leaves room, as before; from there down to 1.5 m
  // `tight` rises to 1: the full barrel stance as soon as you're in, and the hips sink further (surfer.js))
  const tight = r.tube ? sstep(3.0, 1.5, tubeHeight(WAVE.tubeScale ? r.xs : undefined)) : 0;
  r.tubeTight = (r.tubeTight || 0) + (tight - (r.tubeTight || 0)) * (1 - Math.exp(-dt * (tight > (r.tubeTight || 0) ? 3 : 4)));
  // (and right at a small barrel's lip, in it or not yet, low enough to keep your head under it: the user, 2026-12-10, the head
  // went up into it; then only right at the lip, and only a small one. headCrouch)
  // (and only in the lower half of the wave, eased across 45-55% up it: you only crouch for a small barrel when you're getting low
  // to pull into it; high on the face under a lip you aren't trying to fit in, the user, 2026-12-12)
  const duck = headCrouch(r) * sstep(DUCK_TOP[1], DUCK_TOP[0], r.height || 0);
  const crouchT = Math.max(r.tube ? Math.max(0.3 + 0.7 * sstep(0.05, 0.55, tdep), 0.3 + 0.7 * tight) : 0, duck);
  r.barrelCrouch += (crouchT - r.barrelCrouch) * (1 - Math.exp(-dt * (crouchT > r.barrelCrouch ? (duck >= crouchT ? 8 : 2.5) : 4)));
  const leanFT = r.tube ? sstep(0.4, 0.85, tdep) : 0;
  r.frontLean += (leanFT - r.frontLean) * (1 - Math.exp(-dt * (leanFT > r.frontLean ? 1.5 : 4)));
  // Turning is damped in the barrel, more the deeper you are (`tubeTurnDamp` at
  // full damping, reached by about half depth): subtle adjustments rather than
  // the full carves of the open face. Eases in and back out. On `tubeReal`
  // waves it starts building 1 m before the barrel's entry point (where the
  // lip has thrown), reaching a quarter of full damping as you go in.
  let dampT = r.tube ? sstep(0, 0.5, tdep) : 0;
  if (WAVE.tubeReal) {
    if (r.tube) dampT = 0.25 + 0.75 * dampT;
    else {
      // within 1 m of the entry point both ways: in under the lip, and along the wave as the curl
      // comes to you (phase.behind is metres per unit of phase behind the curl)
      const ph = phaseAt(r.xs), along = 1 / WAVE.phase.behind;
      if (ph > T.tubeEnter - along && ph < T.tubeCollapse) {
        const inUnder = lipTipZ(r.xs) - r.pos[2]; // how far in under the lip (m; negative = out in front of it)
        dampT = 0.25 * sstep(WAVE.tubeReal.enterIn - 1, WAVE.tubeReal.enterIn, inUnder) * sstep(T.tubeEnter - along, T.tubeEnter, ph);
      }
    }
  }
  r.tubeDamp += (dampT - r.tubeDamp) * (1 - Math.exp(-dt * 3));
  if (r.assist) { r.slide = 0; if (!r.assist.slip) r.slip = 0; r.snapGrip = false; } // an assisted pivot takes the board over
  else if (!r.slash && !r.lipSnap && r.slide > 0) {
    // The fins grip: your line swings round to where the board points.
    // (After a snap the move has the board until they've gripped, like the
    // old pivot: holding the turn through it doesn't spin you round.)
    if (r.snapGrip) d = 0;
    const c = Math.min(r.slide, T.slashGrip * dt);
    gripD = -c; r.slide -= c; // (applied below: it isn't you steering)
    if (r.slide < 1e-3) { r.slide = 0; r.snapGrip = false; }
  }
  // A quick assisted turn (snap release, rebound) takes over the board for a
  // moment and then hands control straight back.
  const playerD = d;
  const slipA = !!(r.assist && r.assist.slip); // (a rebound 180: the assist turns the board's nose, not your line)
  if (r.assist) {
    const left = wrap(r.assist.target - (slipA ? r.phi - r.slip : r.phi)) * r.assist.dir; // angle still to go, in the assist's direction
    const togo = left < -0.05 ? left + Math.PI * 2 : left;
    let rate = r.assist.rate;
    if (r.assist.lip) { // (a 180 off the top: the throw, the slide, the snap as the fins catch; lip180Spin)
      const S = T.lip180Spin, a = r.assist;
      if (a.total === undefined) a.total = togo;
      const done = a.total - togo, e = Math.min(S.ease, a.total / 2);
      rate = S.slide + (S.throw - S.slide) * (1 - sstep(0, e, done)) + (S.snap - S.slide) * sstep(a.total - e, a.total, done);
    }
    const stepA = rate * dt;
    if (togo <= stepA) { d = r.assist.dir * Math.max(0, togo); if (r.assist.lip) { r.boost = Math.max(r.boost || 0, 1.0); r.lipPace = (1 - T.lip180Slide) * PEEL_SPEED; } r.assist = null; }
    // (a 180 off the top's fins catch: the foam can't slow you coming out, and you go on at the pace the slide carried you along
    // the wave, not from a standstill (the rebound 180 starts from none: the whitewater has stopped you); from the next step, so
    // this step's caps on how fast speed builds don't take it straight back off)
    else d = r.assist.dir * stepA;
  }
  if (slipA) { r.slip -= d; d = 0; }
  d += gripD;
  const sinBefore = Math.sin(r.phi);
  r.phi = wrap(r.phi + d);
  r.turnRate = dt > 0 ? Math.abs(d) / dt : 0;
  // The fall line (the user, 2026-12-13: an unsteered drop at Queens sat at the foot of the face pointing ~50 deg toward the beach and
  // the wave outran it sideways, the board crabbing back along the wave): a board left to itself on a slope swings its nose downhill.
  // Gravity pulls her (mid-board) down the slope, g sin(slope) x cos(phi) across the board, and the fin at the tail won't let the board
  // slide sideways, so its line bends that way: a turn of that sideways pull over her speed (rad/s), toward straight down the slope (as
  // a beginner who doesn't steer goes straight in). Low on the face and on the flats only (FALL_LINE_H), where the board lies flat on the
  // water: higher up a trimming rider has the rail set and holds her line. Not while you steer, nor in a move.
  if (!playerD && !r.carveArc && !r.assist && !r.slash && !r.floater && !r.rebound && !r.tube && !r.lipSnap) {
    const low = 1 - sstep(FALL_LINE_H[0], FALL_LINE_H[1], height);
    if (low > 0) {
      // (the slope the board itself lies on: a longboard sits mostly level with its wave-side rail cut in, taking only its
      // `faceTilt` share of the face's slope (mesh.js, as drawn: surfer.js), so gravity pulls it round that much less (the user,
      // 2026-12-14: Queens' log pulled toward the beach at the bottom much harder than the other waves' boards); flat on the
      // water, the shortboards take all of it)
      const ft = BOARDS[WAVE.board]?.faceTilt ?? 1;
      const g = 9.81 * Math.sin(ft * Math.acos(Math.min(1, Math.abs(f.n[1]))));
      const yaw = -g * Math.cos(r.phi) / Math.max(r.speed, 1) * low * dt;
      r.phi = wrap(r.phi + clampTurn(yaw, Math.abs(wrap(-Math.PI / 2 - r.phi)))); // (as far as straight down the slope, no further)
    }
  }
  // A bottom turn drives you: swinging the nose from down the face back up it,
  // low on the wave, turns the drop into speed up the face.
  // Carving near the top of the wave drives you too (a high line is the fast
  // line), just less than a bottom turn.
  const driveLow = (1 - sstep(0.35, 0.9, height)) * (1 - sstep(0, 1, r.flatsOut || 0)); // starts higher up the face, and fades out across the flats (none at their edge: no slope to turn into speed)
  const high = sstep(0.55, 0.95, height);
  // (Only your own carving drives you, not the quick assisted pivots.)
  const pivotK = ((1 - (r.pivot || 0)) * (1 + ((T.tailUpDrive ?? 1) - 1) * tailUp) + (r.pivot || 0) * ((r.pivotUp ? T.pivotDriveUp : null) ?? T.pivotDriveK ?? 0)) // (a fin pivot isn't on the rail: only `pivotDriveK` of a carve's drive, `pivotDriveUp` turning toward the lip; the rail share off the tail low toward the face `tailUpDrive`)
    * (1 - (r.skid || 0) * (1 - (T.skidDriveK ?? 1))); // (energy pocket: a shortboard's skid share, above)
  const carveDrive = (r.bottomCarve ? T.bottomCarveDrive : 1 + 0.35 * hard) * pivotK;
  // Turn drive goes into a buffer that releases smoothly, so speed builds
  // through the turn instead of jumping.
  // A committed bottom turn drives from its very first moment (the nose
  // starting to come round), not only once it's coming up the face.
  // (turning so the nose swings up the face, toward the wave, not further down)
  r.carvingUp = d !== 0 && Math.sign(d) === (Math.cos(r.phi - d) >= 0 ? 1 : -1);
  const driving = r.bottomCarve ? r.carvingUp : Math.sin(r.phi) > sinBefore;
  const turnDrives = !(r.roundhouse && T.roundhouseNoDrive); // (a dropknee turn turns you, it doesn't make speed)
  if (turnDrives && driveLow > 0 && driving && d === playerD && !(r.slash && r.slash.released) && !r.slide) r.driveBank += T.bottomDrive * carveDrive * Math.abs(d) * driveLow * (0.4 + 0.6 * pkDrive);
  if (turnDrives && high > 0 && d === playerD && !(r.slash && r.slash.released) && !r.slide) r.driveBank += T.topDrive * Math.abs(d) * high * pkDrive * pivotK;
  // Pivoting on the fin scrubs speed as the board swings (more the faster it swings).
  if (T.pivotRate && r.pivot > 0 && playerD) r.speed *= Math.exp(-T.pivotDrag * r.pivot * Math.abs(playerD)); // (pivotDrag: per radian swung)
  const release = r.driveBank * (1 - Math.exp(-dt / T.driveSmooth));
  // (turn drive alone never adds speed faster than the wave rules' limit, `r.driveCap` m/s^2; the rest of the bank is
  // spent, not saved, so it doesn't carry on pushing after the turn)
  waveRules(r, dt);
  // (well past the curl's speed, the turn redirects your speed rather than adding to it: `driveOverCurl`)
  const curlV = clamp(r.curlS ?? PEEL_SPEED, T.overCurlRange[0] * T.curlRef, T.overCurlRange[1] * T.curlRef);
  const overK = 1 - sstep(T.driveOverCurl[0], T.driveOverCurl[1], r.speed / Math.max(1, curlV));
  r.speed += Math.min(release, r.driveCap * dt) * overK; r.driveBank -= release;
  // (the turn's over: what's left of its drive is spent, on every wave. Paid out up the face after the turn it was a
  // slingshot out of the end of it; the user, 2026-11-25)
  if (!playerD) r.driveBank = 0;
  if (playerD) { r.lastTurnTime = r.time; r.lastTurnDir = Math.sign(playerD); }

  // Track bottom turns (for moves and combos): down low heading down, then up.
  if (sinBefore < -0.3 && height < 0.45) r.bottomArmed = true;
  if (sinBefore < -T.slashDropAngle && height < T.slashDropLow) r.steepDropTime = r.time; // (for the slash: came off the bottom pointing steeply down)
  if (sinBefore < -T.slashTube.slashDropAngle && height < T.slashTube.slashDropLow) r.tubeDropTime = r.time; // (the barrel's gentler version, used for slashes in the tube: the drop can come just before you're in)
  if (r.bottomArmed && Math.sin(r.phi) > 0.3) {
    r.bottomArmed = false;
    if (height < 0.6) { r.lastBottomTurn = r.time; r.events.push({ type: 'move', move: 'bottomTurn', speed: r.speed, xs: r.xs }); }
  }
  if (height > 0.75) r.bottomArmed = false;

  // --- speed ---
  // Idle decay (waves with `idleDecay`: the shortboards; the user, 2026-11-22): after `idleDelay` s with no key pressed
  // and no change of direction, you lose `idleDecay` m/s every second, growing by `idleRamp` with each further idle second
  // up to `idleDecayMax` (the user: a long spell of doing nothing really slows you down), and the pocket doesn't top you
  // back up meanwhile, until you work the board again. Not in the tube.
  let idleNow = false;
  if (T.idleDecay) {
    const keys = !!(input.turn || input.tilt || input.walk || input.crouch || input.pump || (input.aim && (input.aim[0] || input.aim[1])));
    const turned = Math.abs(wrap(r.phi - (r.idlePhi ?? r.phi))) > 0.05 * dt; // (more than ~3 deg/s of turn)
    r.idlePhi = r.phi;
    r.idle = keys || turned ? 0 : (r.idle || 0) + dt;
    idleNow = r.idle > T.idleDelay && !r.tube;
  }
  // Cruising speed climbs with height: up near the top of the pocket is fastest.
  // (speed fades a little further out than the pocket itself: shoulderReach)
  const pkReach = r.xs > 0 ? pocketPower(Math.max(0, r.xs - T.shoulderReach) / (T.shoulderFade || 1)) : pk; // (shoulderFade: fades over this many times the pocket's own length)
  const pkSpeed = Math.max(pkReach, wall); // (a steep wall anywhere feeds you too: `wallK`)
  // (in the tube the tube is the pocket: full power and a steep face at any depth, not the pocket's fade behind the curl,
  // where deep in the tube is; TUNE.tubeDeepBoost)
  // Carving a bottom turn up toward the face (a wave rule, the user, 2026-11-25: bottom turns out on the flats were bled
  // toward the flats' crawl, ~10 mph, while they carved): the cruising speed is the face's you're turning into, its
  // steepness at the bottom quarter of the face here (and the pocket's power, as anywhere), not the flat water under you.
  // Going straight across the flats still bogs you down.
  let stBase = steep, stAnyBase = steepAny;
  if (!r.tube && r.carvingUp && height < 0.25) { // (any turn carving up from down low: a committed bottom turn or not)
    const fb = frameAt(r.xs, T.tBottom - 0.25 * (T.tBottom - top));
    stBase = Math.max(steep, clamp((1 - fb.n[1]) / 0.55, 0, 1));
    stAnyBase = Math.max(steepAny, sstep(0.01, 0.06, 1 - fb.n[1]));
  }
  const pkT = r.tube ? 1 : pkSpeed, stT = r.tube ? 1 : stAnyBase;
  let target = T.vLow + (T.vPocket - T.vLow) * pkT * (r.tube ? 1 : stBase) * (T.heightSpeed[0] + T.heightSpeed[1] * height);
  if (T.energy) target = T.vLow + ((r.tube && RAIL && WAVE.built ? RAIL_PACE * PEEL_SPEED : r.tube && T.tubeHold ? tubeHoldAt(tdep) * PEEL_SPEED : T.pocketHold * holdPeel()) - T.vLow) * pkT * stT * crestFade(r, height); // (energy pocket: 1.0x the peel at any height up to the crest, where it fades; Raglan+'s sections: the wave's own peel, wave.js holdPeel)
  else if (T.physPocket) target = physCruise(T.physPocket, height, pkT, stT);
  r.cruise = target; // (the wave's cruising speed for you here, before feet and foam: tests)
  if (r.stallK > 0.01) target *= 1 - (1 - T.stallHold) * r.stallK; // (stalling: the pocket barely tops you up)
  else if (r.handAuto && T.handAuto) target *= 1 - (1 - T.handAuto.hold) * (r.handDrag || 0); // (the hand in the face under the lip: the pocket tops you up less, as a stall's)
  if (r.foot < 0) target *= 1 - (1 - (T.tailSpeed ?? 1)) * -r.foot; // (standing on the tail the board drags: slower than from the middle)
  if (r.foot > 0 && T.noseSpeed) target *= 1 - (1 - T.noseSpeed) * r.foot; // (energy pocket, longboard: on the nose a touch under the middle)
  target *= 1 + ((r.tube && T.tubeBackSpeed ? T.tubeBackSpeed : T.backSpeed) - 1) * sBack + (T.fwdSpeed - 1) * sFwd; // (shortboard feet: back a little slower, forward a little faster; energy pocket: in the tube the back foot is the stall, `tubeBackSpeed`)
  if (r.tube && T.tubeLeanSpeed) target *= 1 + (T.tubeLeanSpeed - 1) * r.frontLean; // (energy pocket: deep in, leaning onto the front foot trims a touch faster, like the forward foot)
  // Trimming from the middle is the fast line: a higher cruising speed that it picks up quicker (`middleSpeed`, `middleFeed`).
  const mid = T.middleSpeed ? 1 - Math.min(1, Math.abs(r.foot)) : 0;
  target *= 1 + ((T.middleSpeed || 1) - 1) * mid;
  const feedK = (1 + ((T.middleFeed || 1) - 1) * mid) * (1 + (T.fwdFeed - 1) * sFwd); // (front foot: picks up speed quicker)
  r.boost = Math.max(0, (r.boost || 0) - dt);
  if (r.boost > 0 && r.boost < 0.85 && foam < 0.2) r.boost = 0; // cleared the foam you bounced off
  let foamW = 0; // (how much the whitewater has you: its speed, and its gentler pull, `foamBleedK`)
  r.faceLip = 0; // (set below when it's worked out: a rebound or a floater left the last one standing, 35 m behind the curl)
  if (r.boost > 0) { /* just rebounded: the foam can't slow you for a moment */ }
  else if (r.floater) target = Math.max(target, r.speed); // floating holds your speed
  else {
    // (the whitewater's pace, from the curl's; on a longboard from the middle it pushes you along: `foamPush`, a board's)
    const vF = T.foamOfCurl * clamp(r.curlS ?? PEEL_SPEED, T.overCurlRange[0] * T.curlRef, T.overCurlRange[1] * T.curlRef);
    const vFm = vF + (Math.max(T.foamPush ?? vF, vF) - vF) * mid;
    foamW = foam * sstep(T.foamAge[0], T.foamAge[1], brokeAgo(r.xs)) * (climbingFoam(r) ? T.climbFoamDrag : 1); // climbing up the whitewater drags less
    target += (Math.min(vFm, target) - target) * foamW;
    // (a face lip breaking out across the face where you're riding, wave.js faceLipAt: a check, the whitewater's pull for the
    // moment you're in its band (the top `fl` of the face), never one that takes you)
    const fl = faceLipAt(r.xs);
    r.faceLip = fl > 0 ? 1 - sstep(fl - 0.1, fl + 0.02, 1 - height) : 0;
    if (r.faceLip > 0) target += (Math.min(vFm, target) - target) * FACE_LIP.drag * r.faceLip;
  }
  // The pocket only feeds you while you're not climbing: point up the face
  // and you slow down for real.
  const climbing = sstep(0.15, 0.6, Math.sin(r.phi));
  const foamFeed = 1 + ((T.foamPushFeed || 1) - 1) * mid * foam; // (and it picks you up quickly)
  // (just popped up off a paddle-in (stepPaddle): gravity alone builds your speed at first; the pocket's feed, the wave carrying you as
  // you ride, comes in over PLANE_IN s as the board gets planing; at full strength from the pop-up it built 0 -> 8 m/s in ~1.1 s on
  // Pipe, twice gravity's; the user, 2026-12-09)
  const planeK = r.planeAge != null ? Math.min(1, r.planeAge / PLANE_IN) : 1;
  r.speed += (target - r.speed) * (r.speed < target ? (idleNow ? 0 : T.feed * feedK * foamFeed * (1 - climbing) * planeK) : T.bleed * (1 - (1 - T.foamBleedK) * foamW)) * dt; // (idle: no top-up)
  const sinp = Math.sin(r.phi);
  // Pointing down pays, and pays most from the top third of the wave: that's
  // where the drop has the most height to turn into speed.
  const topThird = sstep(0.45, 0.75, height) * pkSpeed; // top half of the pocket (most in the top third); not out on the shoulder
  // (The drop off a move doesn't count: no high-drop boost until you've come
  // back down below mid-face.)
  if (height < 0.45) r.postMove = false;
  const highDropNow = r.postMove ? 0 : topThird * Math.max(0, -Math.sin(r.phi)); // pointing down, high in the pocket
  const dropSteep = Math.max(steep, 0.9 * topThird); // the rounded crest still counts as a steep drop
  const dropBoost = r.postMove ? 1 : 1 + (T.topDropBoost - 1) * topThird;
  // (waves with `dropTerminal` (the user, 2026-12-08: back to the per-wave drag, after a day of one board drag for every wave, 12 m/s, that left riding down the line undragged and too fast): the faster you already go, the less a drop adds, fading to nothing at that speed, like
  // drag growing with speed; and `postMoveDrop`: dropping back down off a move pays only this much)
  const dropTerm = T.dropTerminalCurl ? T.dropTerminalCurl * (r.curlS ?? PEEL_SPEED) : T.dropTerminal; // (the longboard: by the curl's speed, boards.js LONGBOARD_SPEED)
  const dropDrag = dropTerm ? Math.max(0, 1 - (r.speed / dropTerm) ** 2) : 1;
  let gDv = 0; // (energy pocket: gravity's change, added after the acceleration cap: a drop isn't capped, it's g sin(face))
  if (T.energy) {
    // (pointing down pays only for what goes beyond cancelling the water's lift, so holding a line against it is neutral
    // and trimming in the pocket stays at the peel; climbing costs only your own climb: the lift is the wave's work, free)
    let gSlope = 9.81 * Math.sqrt(Math.max(0, 1 - f.n[1] * f.n[1]));
    const gLocal = gSlope; // (the slope under the board)
    // (rail drive, built waves: holding your line down against the lift is a descent through the moving water too, and pays, but
    // at the slope under the board: only the drop beyond it gets the steepest-face rate below; at the lip that rate paid you for
    // merely holding the top, and the curl never caught you there, the user's crest rule, test/crest.mjs)
    const railOn = RAIL && WAVE.built, liftHere = railOn ? railLift(r, pkReach, steep) : faceFlow() * liftSteep(steep) * pkReach * liftTop(r, height);
    const net = sinp < 0 ? Math.min(0, sinp + liftHere / Math.max(r.speed, 1)) : sinp;
    const hold = railOn && sinp < 0 ? sinp - net : 0; // (the part of pointing down that only cancels the lift: <= 0)
    // (gravity at the slope under the board, wherever you are on the face (the user, 2026-12-08: too much speed off the drop). It
    // was paid at the face's steepest angle heading down from the top 60-80% or in the whitewater (2026-11-21: you got stuck on the
    // lip): since the water lets go of you on a face past vertical (startDrop, the free fall), that paid the drop twice.)
    // (no `postMoveDrop` here: off a move the drop is real gravity, the wave giving it back; the arcade model's "no drop
    // speed off a move until mid-face" held you on the lip after snaps and re-entries, the user, 2026-11-21)
    if (net < 0) gDv = -net * gSlope * dropDrag * dt;
    else gDv = -net * gSlope * dt;
    if (hold < 0) gDv += -hold * gLocal * dropDrag * (r.tube ? 1 : crestFade(r, height)) * dt; // (... and like the pocket's pace it fades over the top of the face: up there the wave stops working for you, crestFade)
  } else if (T.physPocket?.gravity) {
    // (`physPocket.gravity`: real gravity on the slope under the board, both ways: g sin(face angle) x how much you point
    // down / up it, so a drop gains sqrt(2 g x height) and a climb gives it back; drag above `dropTerminal` as before;
    // off a move the drop still pays only `postMoveDrop` until you're back below mid-face)
    const gSlope = 9.81 * Math.sqrt(Math.max(0, 1 - f.n[1] * f.n[1])); // g sin(theta), theta from the face's normal
    if (sinp < 0) r.speed += -sinp * gSlope * dropDrag * (r.postMove ? T.postMoveDrop ?? 1 : 1) * dt;
    else r.speed -= sinp * gSlope * dt;
  } else if (sinp < 0) r.speed += -sinp * T.drop * dropBoost * dropSteep * dropDrag * (r.postMove ? T.postMoveDrop ?? 1 : 1) * dt;
  else r.speed += -sinp * T.climb * steep * dt;
  // In the barrel, the wave drives you: trimming flat or pointing down the
  // line picks up extra speed (fading out as you point up the face)
  // (it only tops you up to just faster than the wave, not beyond)
  // (higher up in the barrel, the top half, it runs a bit faster)
  // (deep in, leaning onto the front foot adds a little: `tubeLeanOver` faster, `tubeLeanDrive` more push)
  const trimCap = PEEL_SPEED + T.tubeTrimOver + (T.tubeTrimOverHigh - T.tubeTrimOver) * sstep(0.42, 0.52, height)
    + (T.tubeLeanOver || 0) * r.frontLean;
  if (r.tube && !T.energy && Math.cos(r.phi) > 0 && r.speed < trimCap) {
    r.speed = Math.min(trimCap, r.speed + (T.tubeDrive + (T.tubeLeanDrive || 0) * r.frontLean) * (1 - sstep(0.0, 0.35, sinp)) * dt);
  }
  // ... and trimming in the barrel settles you at that speed (dropping down
  // the face can still take you past it).
  if (r.tube && !T.energy && sinp > -0.2 && r.speed > trimCap) r.speed -= (r.speed - trimCap) * 3 * dt;
  // Stacked moves can't run away with your speed: above softMax it bleeds off.
  const softMax = Math.max((T.softMax + T.highDropSoftMax * highDropNow) * railK() * SPEED_CAP_K, r.carry || 0); // a drop from high up can run a bit faster (and the barrel's carry, below, isn't bled off)
  if (r.speed > softMax) r.speed -= (r.speed - softMax) * T.overBleed * dt;
  // However many things are feeding you speed at once (drop, pocket, turn
  // drive, pump), it never surges: speed builds at most maxAccel.
  // Pointing down high on the wave is allowed to build speed faster.
  const highDrop = highDropNow;
  const accelCap = T.maxAccel * (1 - (1 - T.maxAccelFast) * sstep(T.accelTaper[0], T.accelTaper[1], speedAtStart)) * (1 + T.highDropAccel * highDrop) * (1 + (T.fwdAccel - 1) * sFwd) * (1 + T.carveAccel * (r.bottomCarve && r.carvingUp ? 1 : 0));
  r.speed = Math.min(r.speed, speedAtStart + accelCap * dt);
  r.speed += gDv;
  // During a move, and for a moment after it, you don't speed up at all:
  // the move is a turn of the board, not a boost. (Bottom turns excluded.)
  r.calm = Math.max(0, (r.calm || 0) - dt);
  // (a free floater doesn't freeze your speed: steer down off the foam and the drop pays at once)
  if (r.assist || (r.floater && !T.floaterSteer) || r.calm > 0 || r.lipSnap || r.snapGrip) { r.speed = Math.min(r.speed, speedAtStart); r.sinceHold = 0; }
  // ... and once the move hands the board back, speed eases back in over `moveEase` instead of switching on at
  // full in one frame (2026-11-18, the user: unnatural acceleration out of moves; coming off a snap's grip the
  // speed went from scrubbing -13 mph/s to building +21 mph/s between two frames).
  else {
    r.sinceHold = (r.sinceHold ?? 9) + dt;
    if (T.moveEase > 0 && r.sinceHold < T.moveEase) r.speed = Math.min(r.speed, speedAtStart + accelCap * sstep(0, T.moveEase, r.sinceHold) * dt);
  }
  // The snap scrubs speed on the lip while the board swings and grips.
  // (not while the board first stands up: just while it spins round and grips)
  if ((r.lipSnap && !r.lipSnap.standing) || r.snapGrip) r.speed = Math.min(r.speed, speedAtStart) * (1 - T.lipSnapDrag * ((r.lipSnap ? r.lipSnap.vertical : r.gripVertical) ? T.vertSnapDrag : 1) * dt);
  // Sliding sideways in a slash scrubs speed, and nothing builds it meanwhile.
  else if (r.slide > 0) r.speed = Math.min(r.speed, speedAtStart) * (1 - (r.tube ? T.slashTube.slashDrag : r.laybackT != null ? T.slashDrag * T.layback.slashDrag : T.slashDrag) * Math.sin(Math.min(r.slide, Math.PI / 2)) * dt);
  if (sBack > 0) r.speed *= 1 - T.backScrub * sBack * r.turnRate * dt; // (back foot: turning scrubs a little speed)
  if (r.stallK > 0.01) r.speed -= T.stallScrub * r.stallK * dt; // (the stall: pushing hard on the tail)
  else if (r.handAuto && T.handAuto) r.speed -= T.handAuto.scrub * (r.handDrag || 0) * dt; // (the hand in the face under the lip, on its own)
  if (idleNow) r.speed -= Math.min(T.idleDecayMax ?? Infinity, T.idleDecay + (T.idleRamp || 0) * (r.idle - T.idleDelay)) * dt; // (idle decay, above: grows by `idleRamp` each idle second, up to `idleDecayMax`)
  if (r.standUp && r.speed >= T.minSpeed) r.standUp = false; // (standing up from still: no floor until you first reach it, dropInSpeed)
  r.speed = clamp(r.speed, r.standUp ? 0 : T.minSpeed, Math.max(T.maxSpeed * railK() * SPEED_CAP_K, r.carry || 0));
  // The barrel carries you (built waves, `tubeCarry`; the user, 2026-11-23: a barrel that speeds up into a section left you
  // behind, the curl racing to 41 mph while you topped out ~28): deep in the tube, heading down the line, you're carried at
  // the tube's own hold (`tubeHold` x the curl's speed, x `tubeCarry`; the back foot's stall and the front-foot lean as in
  // the pocket), past the speed caps that keep moves from running away (softMax, the taper on acceleration, maxSpeed): it's
  // the wave moving you, not speed you made. Those caps held a fast barrel's trim at ~32 mph, short of the hold. Following
  // the curl as it speeds up at up to `tubeCarryAccel` m/s^2.
  // (this step's carry: the caps above let it be, next step. Out of the tube it fades at `tubeCarryFade` m/s^2 rather than
  // stopping at once: spat out of a barrel you keep its speed a moment, not bled from 46 to 30 mph in half a second)
  r.carry = r.mode === 'surf' ? Math.max(0, (r.carry || 0) - (T.tubeCarryFade ?? 4) * dt) : 0;
  // (a closing section carries you the same way, on any wave, while you're getting through it (r.closeout, checkHazards): in
  // its barrel, or up over it and on down its whitewater; the user, 2026-11-28: barrel through the closeout, or ride up and
  // over it. The curl running across the section at up to CURL_MAX left everyone 25 m+ behind.) No faster than the wave's hard
  // cap, `maxSpeed` (~39 mph; a built wave's ~49): the curl crossing at 25 m/s took you to 63 mph.
  const coCarry = !!r.closeout && r.xs < T.curlZone[0];
  if ((r.tube && T.tubeCarry && !(RAIL && WAVE.built) || coCarry) && Math.cos(r.phi) > 0.3 && r.mode === 'surf') { // (?rail: no carry in the barrel, the drive is yours)
    let carry = (T.tubeCarry ?? 1) * tubeHoldAt(r.tube ? tdep : 0) * PEEL_SPEED * (1 + ((T.tubeBackSpeed ?? 1) - 1) * sBack) * (1 + ((T.tubeLeanSpeed ?? 1) - 1) * r.frontLean) * (1 - (1 - T.stallHold) * (r.stallK || 0));
    if (coCarry) carry = Math.min(carry, T.maxSpeed * SPEED_CAP_K);
    const carryAccel = RAIL && WAVE.built && r.tube ? T.feed * PEEL_SPEED * 0.2 * (1 - climbing) : (T.tubeCarryAccel ?? 8); // (?rail: the pocket's pace, ~2.4 m/s^2 on Pipe, and nothing while you climb)
    if (r.speed < carry) r.speed = Math.min(carry, r.speed + carryAccel * dt);
    r.carry = Math.max(r.carry, carry);
  }
  // One ceiling on how fast speed ever builds, everything together (the user, 2026-12-08): the drop's gravity (added after the
  // capped part above, so a big drop with the pocket and a turn's drive reached ~19 m/s^2, 40+ mph a second), the pocket, turn
  // drive, pumps and the barrel's carry: at most ACCEL_MAX, 1 g (~22 mph a second), on every wave and board.
  r.speed = Math.min(r.speed, speedAtStart + ACCEL_MAX * dt);

  // --- move ---
  const cosp = Math.cos(r.phi);
  const dxs = (r.speed * cosp - PEEL_SPEED * (r.assist?.lip ? T.lip180Slide : 1)) * dt; // (a 180 off the top, fins out: you slide back at a share of the curl's pace)
  r.xs += dxs;
  // Moving along the wave keeps your real height (only pointing up or down
  // the face changes it). The wave's cross-section reshapes along the beach
  // (most of all around the barrel), so staying at the same place in the
  // shape would carry you up and down over a lump that isn't in the water.
  // (faded in with the face's slope, KEEP_HEIGHT: none on the flats, where height says nothing about where you are, all of it from
  // ~20 deg up. It switched on and off at ~14 deg (sin 0.25), a jolt sideways riding out low onto the flats: the user, 2026-12-08,
  // "a weird flow change that can shift the board"; Haleiwa's foot, 3 -> 4.2 m/s out in one step)
  { const sl = Math.abs(f.Pt[1]) / Math.max(1e-6, Math.hypot(f.Pt[1], f.Pt[2])), k = sstep(KEEP_HEIGHT[0], KEEP_HEIGHT[1], sl);
    if (k > 0) r.t += k * clamp(-(f.Px[1] * dxs) / f.Pt[1], -0.5, 0.5);
    // (out on the flats in front, where height says nothing, you keep your place in the water instead: how far out from the wave
    // you were at the end of the last step. Your place is a point on the wave's cross-section, and behind the curl, as the broken
    // wave reshapes and you drift back along it, that point moved out across the water under you, up to ~4 m/s toward the beach,
    // the board going one way and pointing another (the user, 2026-12-12: "board can be sideways but still going direction of
    // arrow"). The rest of k's share, from the bottom of the face out: reaching 0.5 up the face's foot, a pumping rider low on the face
    // was caught by the whitewater ~3 s sooner, built.mjs)
    // (and wherever the water under you is flat (FLAT_KEEP, sin of its slope), all of it, from the bottom of the face or not: on Haleiwa
    // as the barrel collapsed, a board on the flat water just past the bottom of the face (t 13.99, the ramp ~0.2 on) was carried 1.8 m
    // toward the beach and back in 0.4 s, up to 7 m/s, by its place sliding along the reshaping cross-section; the user, 2026-12-12)
    const wF = (1 - k) * Math.max(sstep(T.tBottom - KEEP_FOOT[0], T.tBottom - KEEP_FOOT[1], r.t), sstep(FLAT_KEEP[1], FLAT_KEEP[0], sl));
    if (wF > 0 && r.keepZ && r.time - r.keepZ.time < 2.5 * dt) {
      const fz = frameAt(r.xs, r.t).Pt[2];
      if (Math.abs(fz) > 1e-3) r.t += wF * clamp((r.keepZ.z - surface(r.xs, r.t)[2]) / fz, -0.5, 0.5);
    } }
  // On a heavy wave the water rushes up the face and carries you with it:
  // trimming level drifts you up, so you hold your line pointing a little down.
  let faceLift = RAIL && WAVE.built ? railLift(r, pkReach, steep) : faceFlow() * liftSteep(steep) * pkReach * liftTop(r, height); // (carries as far out as the pocket's speed; not the wall's) (built waves: a floor of FLOW_BASE whatever the slope, liftSteep)
  if (r.tube && (r.slide > 0 || (r.slash && r.slash.released))) faceLift *= T.slashTube.lift; // a barrel slash digs in against the water rushing up
  else if (r.laybackT != null && r.slide > 0) faceLift *= T.layback.lift; // (so does a layback: it stays down on the face, under the lip)
  // (standing up from still, r.standUp: you've just caught it, moving with the wave, and the water's rush up the face carries you
  // only as you get going, in step with your speed to the usual floor (the user, 2026-12-08: at Pipe's deep takeoff you rose
  // ~0.4 m back up toward the top in the first 0.2 s before the drop took you))
  if (r.standUp) faceLift *= Math.min(1, r.speed / Math.max(0.1, T.minSpeed));
  r.lift = faceLift; // (this step's lift up the face, m/s: where you're really heading for the barrel's pick-up, liftedSin)
  // (out on the flats the water streams in toward the wave at the wave's speed, as it's drawn (main.js flowIn: waveSpeed x
  // waterFlowK): you move through it along your nose and it carries you back toward the face, a wave catching you up. It was a
  // pull of FLATS_PULL x the face's uprush, growing out to the edge, and the edge's cushion took away the rest of your way out, so
  // the board slid across its fins against water drawn streaming past; the user, 2026-12-12. Eased in over the first FLATS_FLOW_IN
  // of the way out, where the face's own uprush (faceLift) leaves off)
  // (... and low on the face it takes over as the uprush leaves off (the user, 2026-12-13: an unsteered drop at Queens slid sideways
  // at the foot of the face): the uprush fades out over the face's lowest 12% (flowAtH) and the inflow only began past the bottom of
  // the face, a band in between where the water under you did nothing, so your line swung down and then back up as you crossed it
  // with the board pointing the same way. Now the inflow fades in as the uprush fades out, the water's push continuous onto the flats)
  let lowIn = 0;
  if (RAIL && WAVE.built && !r.tube) { const w = waterFlow(); lowIn = 1 - sstep(0, FLOW_FOOT, clamp((r.pos[1] - w.y0) / w.H, 0, 1)); }
  r.waterIn = faceLift + Math.max(r.flatsOut ? flatsFlow() * sstep(0, FLATS_FLOW_IN, r.flatsOut) : 0, (flatsFlow() - faceLift) * clamp(lowIn, 0, 1)); // (the water where you are, moving in toward the wave and up the face, m/s: main.js draws the water's flow at it)
  let rise = r.speed * sinp + r.waterIn;
  if (rise < 0 && r.flatsOut > FLATS_CUSHION) rise *= 1 - sstep(FLATS_CUSHION, 1, r.flatsOut); // (heading out near the edge: eased off, the cushion)
  // In the barrel, heading up the face is slowed (`tubeClimbDamp`, more the deeper you are) so a turn
  // up the wall doesn't suck you up into the roof; dropping down isn't.
  if (r.tube && rise > 0) rise *= 1 - (T.tubeClimbDamp || 0) * (0.65 + 0.35 * r.tubeDamp);
  // (by real distance down the face, tByDist: by the slope at the start of the step the board lurched down and flat at once where
  // the curve's spacing jumps near the foot, Haleiwa's takeoff (the user, 2026-11-30: "a bit jerky (especially board)"). As far
  // as before at most, where the curve's own pace is under 0.3 m per unit (the lip's tip))
  { const P = surface(r.xs, r.t), ptl = Math.max(0.3, Math.hypot(f.Pt[1], f.Pt[2])), d = -rise * dt;
    r.t = tByDist(r.xs, r.t, d, P, ptl, Math.abs(d) / 0.3); }
  if (r.t > T.tBottom) r.t = Math.min(r.t, flatsEdge(r.xs)); // ride out onto the flats in front if you don't turn back up, as far as FLATS_REACH x the face
  if (r.lipSnap) r.t += (r.lipSnap.t - r.t) * (1 - Math.exp(-dt * 12)); // the snap holds you just under the lip
  else if (r.assist?.lip && r.t < r.assist.t) r.t = r.assist.t; // (the 180 off the top: no higher than where it was thrown; eased as the snap's, the climb carried it up into the rounded top first)
  r.keepZ = { z: surface(r.xs, r.t)[2], time: r.time }; // (where you are across the water, for the next step's flats: above)
  // The water lets go (the user, 2026-12-05): it only pushes on the board, never pulls. Where the face under you leans past
  // vertical (an overhang: a pitching lip's underside), gravity draws you off it, and only your speed round the curve presses you
  // into it (v^2 x its curvature, across the wave). Not enough of that, RELEASE.steps steps running, and the board leaves the
  // water: you fall under gravity from there and land on the face below (stepAir; a drop, not an air: not scored as one).
  // Before, the curve held you wherever it went: a vertical snap at the curl rode the throwing lip's underside, the spot
  // flickering between its layers (Haleiwa, ~5 jolts a snap). Not in the tube (its walls and roof have rules of their own), on
  // a floater, in a closeout, or within RELEASE.regrab s of landing one.
  if (RELEASE.on && !r.tube && !r.inBarrel && !r.floater && !r.closeout && !(r.dropAgo < RELEASE.regrab) && r.t < T.tBottom) {
    const fr = frameAt(r.xs, r.t);
    if (fr.n[1] < -RELEASE.ny) {
      const sp = FACE_SPAN.m || 0.4, pace = Math.max(0.05, Math.hypot(fr.Pt[0], fr.Pt[1], fr.Pt[2])), dtc = Math.min(0.8, sp / pace);
      const Pa = surface(r.xs, r.t - dtc), Pb = surface(r.xs, r.t + dtc);
      const bend = 2 * ((Pa[0] + Pb[0]) / 2 - fr.P[0]) * fr.n[0] + 2 * ((Pa[1] + Pb[1]) / 2 - fr.P[1]) * fr.n[1] + 2 * ((Pa[2] + Pb[2]) / 2 - fr.P[2]) * fr.n[2];
      const kappa = bend / (sp * sp), vc = r.speed * Math.sin(r.phi); // (curving toward you +; your speed up or down the face)
      r.dropPend = vc * vc * Math.max(0, kappa) < G * -fr.n[1] ? (r.dropPend || 0) + 1 : 0;
      // (you fall off it: none of your speed up the face goes with you. The face leaning out over you curls on into the lip, so
      // what carried you up along it flew you up through the lip (the user, 2026-12-14, Pipe: "launches from below lip and surfer
      // flies up into air through the lip"); you drop from where it let go and land on the face below. A move (a vertical snap's)
      // keeps its own drop.)
      if (r.dropPend >= RELEASE.steps) { const keep = !!(r.lipSnap || r.assist); startDrop(r, fr); if (!keep) r.vel[1] = Math.min(r.vel[1], 0); return; }
    } else r.dropPend = 0;
  }

  // --- floater: riding along the top of the whitewater ---
  // Pivots out of a move point you straight down from the lip (a little
  // forward), the way you're riding, not back toward the whitewater.
  // (Out of the whitewater the exit is shallower, down *and* forward, so it
  // carries you out of the foam rather than down into it.)
  const downFromLip = (rate, exit = T.lipExit) => (r.rideDir >= 0
    ? { dir: -1, target: -exit, rate }
    : { dir: 1, target: -(Math.PI - exit), rate });
  if (r.rebound) {
    // (a rebound: the whitewater pushes you back along the wave, `reboundTime`, `reboundBack`; your steering has your way up
    // or down the face, the way you're turning, not the way you face (the user, 2026-12-09: "read the direction I'm turning":
    // heading up toward the whitewater and turning down, the push alone sent you on up the face): each step it turns your way
    // up or down the face as if all your speed were across it, so turning down takes you down even pointed straight up)
    const rb = r.rebound; rb.time += dt;
    const phi0 = wrap(r.phi - playerD); // (your line before your steering this step: the push and the steering, below, have it)
    let va = r.speed * Math.cos(phi0), vu = r.speed * Math.sin(phi0);
    // (your turn as you hit it carries on through the rebound if you let go, at the rate you were turning: the user, 2026-12-09,
    // turning down into it and letting go, the push alone took you back up the face; turning the other way counts against it)
    const dEff = playerD || rb.turn * rb.rate * dt;
    vu += (Math.sign(dEff) === rb.turn ? 1 : -1) * rb.vert * Math.abs(dEff) * Math.max(Math.hypot(va, vu), T.reboundBack * rb.s0);
    if (va < rb.to) va = Math.min(rb.to, va + rb.push * dt);
    // ... and the board turns no tighter than the tightest carve (`rTop`; the user, 2026-12-09: straight at it, the board
    // flipped round as your speed passed through nothing), at the rebound's own pace at least (`reboundBack` of what you hit
    // it with): your line is the push's, and the board skids round after it (r.slip, drawn in syncPose)
    const nose = rb.nose ?? wrap(phi0 - (r.slip || 0));
    r.speed = Math.min(Math.hypot(va, vu), Math.max(r.speed, rb.s0)); // (the rebound itself never adds speed)
    if (r.speed > 1e-3) r.phi = Math.atan2(vu, va);
    const turnMax = Math.max(r.speed, T.reboundBack * rb.s0) / T.rTop * dt;
    // (the board comes round the way you're turning, rb.turn, not the shorter way, until it has caught your line: from up toward
    // the whitewater, turning down, the shorter way to your new line swung the nose up over the top first; once it has caught
    // it, it follows it the short way)
    let dn = wrap(r.phi - nose);
    if (Math.abs(dn) > 0.35) rb.apart = true; else if (rb.apart && Math.abs(dn) < 0.05) rb.met = true;
    if (!rb.met && Math.sign(dn) !== rb.turn) dn += 2 * Math.PI * rb.turn;
    rb.nose = wrap(nose + clamp(dn, -turnMax, turnMax));
    r.slip = wrap(r.phi - rb.nose);
    if ((va >= rb.to - 1e-6 && Math.abs(r.slip) < 0.05) || rb.time > 1.5) r.rebound = null;
  }
  if (r.assist && r.assist.slip) {
    // (a rebound 180 or a 180 off the top, the fins released: your way into the whitewater goes, `spinStop`, as the nose spins round; barely
    // moving, your line is where the board points)
    const nose = r.phi - r.slip;
    r.speed = Math.max(0, r.speed - r.assist.stop * dt);
    if (r.speed < 0.3) { r.phi = nose; r.slip = 0; }
  }
  if (r.floater && T.floaterSteer) {
    // Free floater (`floaterSteer`; the user, 2026-11-18: the old one grabbed the board and steered it; 2026-12-09: "takes the
    // vertical speed vector down to 0 over half a second, but allows whatever was side to side to continue"): the foam soaks up
    // your way up the face, FLOAT_UP s to none (linearly, from what you got on with), and what you had along the wave carries on;
    // the board's nose stays where you point it (the board slides, r.slip: drawn turned from your line, syncPose), your
    // steering turning the nose. Point it lower than your line and your line follows it: the foam only stops you going up. A
    // little speed (`floaterGain`, eased in), no foam drag, gravity as ever, turning x FLOAT_TURN. It ends once you're clear of
    // the foam, down off it, or turned back toward it; then the fins grip and your line swings round to the nose (slashGrip).
    const fl = r.floater;
    fl.time += dt;
    if (fl.bank === undefined) {
      const hOn = Math.max(0, r.pos[1] - surface(r.xs, T.tBottom)[1]); // (how high on the face you got onto the foam, m)
      fl.bank = T.floaterGain * Math.sqrt(2 * 9.8 * hOn); fl.h0 = waveHeightFrac(r.pos[1]);
      fl.nose = r.phi - (r.slip || 0); fl.phiEnd = r.phi; fl.upRate = Math.max(0, r.speed * Math.sin(r.phi)) / FLOAT_UP;
    }
    fl.nose += wrap(r.phi - fl.phiEnd); // (your steering this step, and the face turning under you since the last: the nose's)
    const add = fl.bank * (1 - Math.exp(-dt / 0.25));
    r.speed += Math.min(add, r.driveCap * dt) * overK; fl.bank -= add; // (within the turn drive's limits: `floaterGain`)
    let va = r.speed * Math.cos(r.phi), vu = r.speed * Math.sin(r.phi);
    if (vu > 0) vu = Math.max(0, vu - fl.upRate * dt);
    let phi = Math.atan2(vu, va);
    if (Math.sin(fl.nose) < Math.sin(phi)) phi = fl.nose, vu = r.speed * Math.sin(phi), va = r.speed * Math.cos(phi); // (pointed lower: you go there)
    r.speed = Math.hypot(va, vu); r.phi = phi; fl.phiEnd = phi;
    r.slip = wrap(phi - fl.nose);
    const cleared = !r.closeout && r.xs > T.curlZone[0] + 0.3 && foamAt(r.xs, top + 0.6) < 0.2;
    const down = waveHeightFrac(frameAt(r.xs, r.t).P[1]) < fl.h0 - T.floaterDrop;
    const back = Math.cos(fl.nose) < -0.3;
    if (cleared || down || back || fl.time > T.floaterMax) {
      r.floater = null;
      r.floatCool = 0.6; // (not straight back onto the foam for a moment)
      r.boost = Math.max(r.boost || 0, back ? 0 : 0.8); // the foam can't slow you while you come off it (gone once you're clear)
    }
  } else if (r.slip && !(r.assist && r.assist.slip) && !r.rebound) {
    // (off the foam, or a rebound 180 spun round, the fins grip: your line swings round to where the board points, as after a slash)
    const c = Math.min(Math.abs(r.slip), T.slashGrip * dt) * Math.sign(r.slip);
    r.phi -= c; r.slip -= c;
    if (Math.abs(r.slip) < 1e-3) r.slip = 0;
  } else if (r.floater) {
    r.floater.time += dt;
    r.t = r.floater.t; // ride along at the height you got onto the foam
    if (!r.assist) r.phi += clampTurn(wrap((r.rideDir >= 0 ? 0.05 : Math.PI - 0.05) - r.phi), 4 * dt); // flat along the top of the foam
    const cleared = !r.closeout && r.xs > T.curlZone[0] + 0.3 && foamAt(r.xs, top + 0.6) < 0.2;
    if (cleared || r.floater.time > T.floaterMax) {
      r.floater = null;
      r.assist = downFromLip(T.snapRate * 0.7, T.foamExit); // drop back down off the foam
      lockInput(r);
      r.boost = 1.0; // and the foam can't slow you until you're clear of it
    }
  }
  r.floatCool = Math.max(0, (r.floatCool || 0) - dt);

  const ready = r.moveCooldown === 0; // moves need a gap between them
  // --- the top: what happens depends on where you hit it, and whether you're turning ---
  // Climbing up the whitewater from below: once you're high on it you pop
  // up onto it and float, without needing to reach the very top.
  const turningNow = turnAgo(r) < T.turnWindow;
  // (never in the barrel (the user, 2026-12-01: in Pipe's tube the board pointed up the face yet you slid on along it): behind the
  // curl counts as on the foam, and in the tube you're always behind it, so a moment's climb popped you into a floater, held at
  // that height and carried along whichever way the board pointed. Climbing in the tube is the barrel's own: its roof, tooHigh)
  const highOnFoam = !r.tube && !r.floater && !r.assist && !r.lipSnap && !(r.floatCool > 0) && r.t > top && sinp > 0.2 && cosp > -0.15
    && (r.xs < T.curlZone[0] || foamAt(r.xs, r.t) > 0.3) && waveHeightFrac(r.pos[1]) > T.floaterHeight
    && !(turningNow && sinp > 0.55)
    && !(T.snapIntoLip > 0 && youngLip(r.xs) && foamAt(r.xs, r.t) <= 0.65) // (on the lip's edge wait for the top: a turn there snaps)
    && !(steepIn(r, sinp) && foamAhead(r.xs, top)); // (steeply up into foam ahead of the curl: on to the top, where it's a lip or a section)
  // (no floating a barrelling section's whitewater (tubeAt over half, as the hand drag's): the user, 2026-12-11. It's too heavy: as
  // a wave without floaters, over the falls)
  const floats = T.floaters && !(WAVE.tube && tubeAt(r.xs) > 0.5);
  // (a floater only after you've been on unbroken water since the last one (the user, 2026-12-11): no floater to floater along the
  // whitewater. r.floatReady: set on clean water, spent by a floater. Not ready, hitting the top's whitewater is no floater: turn
  // off it, or you go up off the top as from any whitewater; climbing it from below just climbs it)
  if (!r.floater && foamAt(r.xs, r.t) <= T.foamContact) r.floatReady = true;
  const canFloat = floats && r.floatReady !== false;
  if (highOnFoam && !floats && !T.softFoam) return wipe(r, T.floaters ? 'Over the falls! (no floating a barrel\'s whitewater)' : 'Over the falls! (too heavy to float)');
  if (highOnFoam && canFloat) { // (softFoam waves without floaters: you just climb the foam, which slows you)
    r.floater = { time: 0, t: r.t }; r.floatReady = false;
    if (ready) {
      r.events.push({ type: 'move', move: 'floater', speed: r.speed, combo: r.time - (r.lastBottomTurn ?? -9) < T.comboWindow, xs: r.xs });
      r.moveCooldown = T.moveGap;
    }
  }
  // In the tube the top of the face is the roof: ride up into it and the lip
  // takes you over the falls. (It used to deflect you back down with a quick
  // pivot unless you drove in steeply; removed 2026-11-17, the user: no
  // automatic turns in the barrel.)
  if (r.tube && r.t <= top && sinp > 0 && !r.assist && !r.lipSnap) return wipe(r, 'Over the falls! (up into the lip)');
  // Snap from just under the lip: climbing with the nose well up the face,
  // turn Right near the top and the snap starts right there, on the face
  // (not up on top of the crest), so the board stands up with its deck
  // showing and spins round to the right.
  if (ready && !r.tube && !r.floater && !r.assist && !r.lipSnap && !r.slash && r.rideDir >= 0
    && r.t > top && r.t <= snapZoneT(r.xs, top) && sinp > T.snapUp
    && turnAgo(r) < T.turnWindow && turnDirLast(r) < 0
    && (r.xs >= T.curlZone[0] && foamAt(r.xs, r.t + 0.6) <= 0.3
      || T.snapIntoLip > 0 && youngLip(r.xs) && foamAt(r.xs, r.t + 0.6) <= 0.65 // (snapIntoLip: a bit into the breaking lip, while it's young)
      || vertSnapOk(r, sinp)
      || foamAhead(r.xs, top) === 'crumble')) { // (a crumble ahead of the curl is a lip: foamAhead)
    const combo = r.time - (r.lastBottomTurn ?? -9) < T.comboWindow;
    if (vertSnapOk(r, sinp)) startVertSnap(r, top, combo);
    else if (snapAllowed(r, top)) {
      startLipSnap(r, top, -T.lipExit);
      r.events.push({ type: 'move', move: 'snap', speed: r.speed, combo, xs: r.xs });
    } else startCheckTurn(r, combo);
    r.moveCooldown = T.moveGap;
  }
  // The 180 off the top, from just under the lip (the user, 2026-12-19: it went off up on top of the wave; "in reality it
  // happens more on a steeper part of the wave ... the board is a little bit more vertical when it happens, so you don't go up
  // on top of the wave. It's more about rotating and throwing the board around right towards that top curl section"): out of a
  // bottom turn, climbing with the nose well up, turn Left (toward the whitewater) high on the face where it's steep under you
  // (lip180Face), off a fresh swipe that way (lip180Fresh), and the throw starts right there, on the face, by the curl; held there,
  // no higher, while the board spins round.
  if (ready && !r.tube && !r.floater && !r.assist && !r.lipSnap && !r.slash && r.rideDir >= 0
    && r.t > top && sinp > T.snapUp
    && turnAgo(r) < T.turnWindow && turnDirLast(r) > 0 && r.turnIn > 0 && r.time - r.turnInAt < T.lip180Fresh
    && r.time - (r.lastBottomTurn ?? -9) < T.comboWindow
    && r.xs <= T.curlZone[1] && foamAt(r.xs, r.t + 0.6) <= 0.3 && !(tubeAt(r.xs) > 0) && lip180Steep(r, top)) {
    startLip180(r);
    r.events.push({ type: 'move', move: 'lip180', speed: r.speed, combo: true, xs: r.xs });
    r.moveCooldown = T.moveGap;
  }
  // An air launches as the nose clears the lip (the user, 2026-11-29: there was a slight delay, the board's middle reaching
  // the top ~0.17 s after its nose, the climb slowing as the crest rounds over): heading up without turning, rising, fast
  // enough for an air and on the open face, you're in the air once the nose (`noseAhead` m ahead of the middle) is above the
  // lip, launching from where you are. Turns at the lip still wait for the board to get there. (Not on `bar` waves: they
  // leave from the crest itself, below.)
  // (the lip an air leaves from, on the open face: a built wave's top line slides down the face under a barrel's roof as its lip
  // throws (built.js faceTop, Pipe's), so on a barrel section breaking ahead of the curl "the top" was mid-face and airs went off
  // from there, early and out over the flats (the user, 2026-11-30); for airs, the open face's top)
  const airTop = WAVE.tubeScale ? Math.min(top, WAVE.faceTop(phaseAt(r.xs))) : top;
  // (not from under a barrel section's throwing lip: below its top line where that has come down the face well under the open
  // face's top. The nose's reach grows with the wave: on a bigger Haleiwa it reached past the open face's top line from mid-face,
  // where the lip curls out and down overhead, 2026-12-01)
  // (... nor from out on that lip: above its top line there you're on the thrown lip itself, and an air went off from it, from
  // under the crest up through it (the user, 2026-12-14, Pipe: "you can jump off a barreling lip. That doesn't really work in
  // real life (but could right at edge where it meets face)"). Where the lip has thrown, no air at all; at its edge, where its
  // top line is still up with the open face's, you can.)
  const underLip = WAVE.tubeScale && top > airTop + 0.5; // (the line the top branch below holds you under, the same)
  const earlyAir = T.airs && !WAVE.bar && !r.tube && !r.floater && !r.assist && !r.lipSnap && !underLip && r.t > airTop && r.t - airTop < 3 && sinp > 0.4
    && turnAgo(r) >= T.turnWindow && r.vy >= T.airMinRise && r.time - (r.lastBusy ?? -9) >= T.airMoveGap
    && r.xs >= T.curlZone[0] && foamAt(r.xs, r.t + 0.6) <= 0.3 && foamAt(r.xs, airTop + 0.6) <= 0.3
    && (T.airPopPerSpeed > 0 ? r.speed > airSpeedAt(r.xs) : r.speed > T.airSpeed || (r.xs - T.curlZone[0] < T.airCurlZone && r.speed > T.airMinSpeed))
    && r.pos[1] + r.heading[1] * T.noseAhead * Math.min(1, WAVE.sizeK || 1) >= surface(r.xs, airTop)[1]; // (the nose's reach in proportion to the wave, up to Raglan's: on a smaller wave the same 0.9 m is more of the face, and built waves launched from three-quarters of the way up it, landing at its foot, out on the flats; the user, 2026-11-30)
  if (!r.tube && !r.floater && !r.assist && !r.lipSnap && (r.t <= top || earlyAir) && sinp > 0) {
    if (!earlyAir) r.t = top;
    const ph = phaseAt(r.xs);
    // (turning: the board turning, or you holding a turn, in the last `turnWindow` s. Your input counts even while a move has the
    // board, the fins grip or an assist turns it and the board isn't answering yet: holding a turn into the lip there launched
    // an air (the user, 2026-12-06: airs when trying to snap / vertical snap))
    const turning = turnAgo(r) < T.turnWindow;
    // Turning as you meet the lip right where it's breaking is still a snap (Raglan `snapIntoLip`, the user,
    // 2026-11-18: those turns were giving floaters): up to that far behind the curl's edge, with a little more foam.
    const onLip = T.snapIntoLip > 0 && r.rideDir >= 0 && youngLip(r.xs) && r.xs <= T.curlZone[0] + 0.5 && foamAt(r.xs, r.t + 0.6) <= 0.65;
    // ... and barely onto the breaking lip, pointing straight up or angled toward the shoulder at all, it's a snap
    // even without a turn (the user's rule, 2026-11-18); angled back toward the whitewater it's the usual moves; right
    // at the curl (not yet on the lip) not turning is still an air.
    // Airs reach a little way into the curl too (`airIntoCurl`, Raglan; the user, 2026-11-18: you can often hit an air
    // right off the whitewater): heading up the face without turning, fast enough, up to that far into the breaking
    // part it's an air (a big one, right by the whitewater) instead of an automatic snap or a floater.
    const riseOk = r.vy >= T.airMinRise && r.time - (r.lastBusy ?? -9) >= T.airMoveGap; // (airs: coming up the face, not just out of a move)
    const airEdge = T.airs && riseOk && T.airIntoCurl > 0 && !turning && sinp > 0.4 && r.speed > (T.airPopPerSpeed > 0 ? airSpeedAt(r.xs) : T.airMinSpeed)
      && r.xs >= T.curlZone[0] - T.airIntoCurl && r.xs < T.curlZone[0] + 0.5;
    const autoSnap = onLip && r.xs < T.curlZone[0] && cosp >= -0.1 && !airEdge; // (only into the breaking lip: right at the curl, not turning is an air)
    const lipEdge = onLip && (turning || autoSnap);
    let inWhitewater = (r.xs < T.curlZone[0] || foamAt(r.xs, r.t + 0.6) > 0.3) && !lipEdge && !airEdge;
    // (a crumble ahead of the curl, met steeply (foamAhead): a lip. Turning, the snaps off it; not turning, an air if you could
    // launch one here, else still a floater (never over the back from it). Met diagonally, or a full section: the whitewater, as before)
    if (inWhitewater && steepIn(r, sinp) && foamAhead(r.xs, r.t) === 'crumble'
      && (turning || T.airs && riseOk && sinp > 0.4 // (the air below's own test, so it never sends you over the back instead)
        && (T.airPopPerSpeed > 0 ? r.speed > airSpeedAt(r.xs) : r.speed > T.airSpeed || (r.xs - T.curlZone[0] < T.airCurlZone && r.speed > T.airMinSpeed)))) inWhitewater = false;
    const combo = r.time - (r.lastBottomTurn ?? -9) < T.comboWindow;
    if (inWhitewater && !floats && !T.softFoam) return wipe(r, T.floaters ? 'Over the falls! (no floating a barrel\'s whitewater)' : 'Over the falls!');
    // (soft whitewater without floaters, the longboard: turn off it for a re-entry, or it knocks you off)
    if (inWhitewater && !T.floaters && T.softFoam && !turning) return wipe(r, 'Knocked off by the whitewater! (turn off the top of it)');
    if (inWhitewater && canFloat && cosp > -0.15 && !(turning && sinp > 0.55) && !(turning && ready && vertSnapOk(r, sinp))) { // (a vertical snap in the curl's young whitewater beats a floater)
      // Into the whitewater heading down the line: ride along the top of it.
      r.floater = { time: 0, t: r.t }; r.floatReady = false;
      if (ready) {
        r.events.push({ type: 'move', move: 'floater', speed: r.speed, combo, xs: r.xs });
        r.moveCooldown = T.moveGap;
      }
    } else if (turning || autoSnap) {
      // Turning at the lip: the fins release and the board pivots quickly in
      // the direction you're turning, then gravity takes over. Inside the gap
      // after another move it's just a plain turn off the top.
      //  - Turning away from the whitewater (to the surfer's right, nose
      //    swinging down the line): snap / off the lip / re-entry, ending
      //    pointed down the face and forward, away from the whitewater.
      //  - Turning toward the whitewater: your own turn carries you round over the top (a cutback off the top). (The pocket 180
      //    is thrown below, on the steep face; and no rebound from up here, even straight off a roundhouse (the user, 2026-12-19:
      //    a rebound "is for heading into the whitewater turning", not turning toward it at the top of the lip).)
      const towardWhitewater = !autoSnap && (turnDirLast(r) || -1) > 0;
      let checkTurned = false, vertDone = false;
      if (towardWhitewater) {
        // (stay on the top; your turn keeps going until the nose comes round
        // and you head back down)
      } else if (ready && vertSnapOk(r, sinp)) {
        // (vertical snap: right at the curl or a little into its whitewater, or anywhere on a really steep face)
        startVertSnap(r, top, combo);
        if (inWhitewater) r.boost = 1.0; // (coming down into the foam: carried out of it, as a re-entry is)
        r.moveCooldown = T.moveGap;
        vertDone = true;
      } else if (r.rideDir >= 0 && !inWhitewater && !snapAllowed(r, top)) {
        // (waves with `snapShoulder`: in the pocket near the curl it's a check turn, not a snap)
        checkTurned = true;
        if (ready) { startCheckTurn(r, combo); r.moveCooldown = T.moveGap; }
      } else if (r.rideDir >= 0) {
        // Stay on the lip: your line runs along it and the board swings round
        // in place (it keeps pointing where it was, heading = phi - slide).
        startLipSnap(r, top, -(inWhitewater ? T.foamExit : T.lipExit));
        if (inWhitewater) r.boost = 1.0; // a re-entry carries you out of the foam
      } else {
        r.assist = { dir: -1, target: -(inWhitewater ? T.foamExit : T.lipExit), rate: T.snapRate };
        lockInput(r);
        if (inWhitewater) r.boost = 1.0;
      }
      if (ready && !checkTurned && !vertDone && !towardWhitewater) {
        const inCurl = !inWhitewater && r.xs <= T.curlZone[1];
        let move;
        if (inWhitewater) move = 'reentry';
        else move = sinp > (inCurl ? 0.45 : 0.7) ? 'snap' : 'topTurn'; // (no separate off the lip: it's a snap)
        r.events.push({ type: 'move', move, speed: r.speed, combo, xs: r.xs });
        r.moveCooldown = T.moveGap;
      }
    } else if (WAVE.tubeScale && r.t > airTop + 0.5 && !earlyAir) {
      // (a built wave's barrel section: its top line comes down the face under the lip as it throws. Met by it well below the open
      // face's top, you're under the lip, not at the top: no air from there (it went off from mid-face and out over the flats, the
      // user, 2026-11-30); you ride on along under it, and the barrel's own rules take it from here)
      r.t = top;
    } else if (T.airs && !riseOk && !inWhitewater // (any upward heading: as the nose eases round it stays on the top)
      && (T.airPopPerSpeed > 0 ? r.speed > airSpeedAt(r.xs) : r.speed > T.airSpeed || (r.xs - T.curlZone[0] < T.airCurlZone && r.speed > T.airMinSpeed))) {
      // Fast enough for an air but not coming up the face (just off a floater or another move, or held level at the
      // top): no launch. You stay on the top, holding your heading until you steer (the user, 2026-11-30: no forced
      // direction change off a floater; the board used to be swung round along the line at 2.5 rad/s here).
      r.t = top;
    } else {
      // Not turning: you keep going, up and off the top. Fast enough (and out
      // of the whitewater) it's an air; otherwise over the back you go.
      // (Trestles, a `bar` wave: its top line sits ~88% up the face (the real-height lines), so leave from the crest itself,
      // as on Raglan, where the top is the crest: from below it the pop started under the lip.)
      if (WAVE.bar) { let tc = r.t, yc = -1e9; for (let t = 2; t <= r.t; t += 0.02) { const y = surface(r.xs, t)[1]; if (y > yc) { yc = y; tc = t; } } r.t = tc; }
      f = frameAt(r.xs, r.t);
      r.drop = false;
      r.mode = 'air'; r.airSpin = 0; r.airTime = 0; r.spinArmed = false; r.overTheBack = false; r.airFlip = 0; r.flipArmed = false; r.flipRate = 0; r.spinRate = 0;
      r.airAxis = [0, 1, 0]; // spins in the air turn about straight up, through your middle, the same way as on the face (the user, 2026-11-30: "like you aren't rotating through center": about the face's normal at the lip, ~30 deg off vertical, the board wobbled nose up and down through a spin)
      r.airAlong = cosp >= 0 ? 1 : -1; // (which way along the line the board settles, before any spin)
      r.pos = f.P;
      // Near the curl you always get an air (if you're moving); out on the
      // open face you need the speed for it, or you go over the back.
      const nearCurl = r.xs - T.curlZone[0] < T.airCurlZone;
      // Speed-scaled airs (waves with `airPopPerSpeed`, Raglan; the user's design, 2026-11-18): the pop grows with your
      // speed over the threshold where you are (airSpeedAt), so height builds roughly with the square of the extra
      // speed, and a BIG AIR is one that pops at least `bigAirPop` up (no separate next-to-the-whitewater boost).
      const scaled = T.airPopPerSpeed > 0;
      const air = T.airs && !inWhitewater && sinp > 0.4
        && (scaled ? r.speed > airSpeedAt(r.xs) : r.speed > T.airSpeed || (nearCurl && r.speed > T.airMinSpeed));
      // Right next to the whitewater (within ~2 ft) it throws you higher.
      const nearWhitewater = r.xs - T.airBoostZone < T.curlZone[0] || foamAt(r.xs - T.airBoostZone, r.t + 0.6) > 0.3;
      r.launchSpeed = r.speed;
      if (air) {
        let up = scaled ? airPopFor(r.xs, r.speed)
          : T.airPop + Math.max(0, r.speed - T.airSpeed) * 0.3 + (nearWhitewater ? T.airBoostUp : 0);
        // (the pop goes up only as much as you're heading up the face (sinp; the user, 2026-12-13: read vertical vs horizontal
        // at the launch): straight up the face, the full pop; launched on a slant, less of it is up, so lower, and the rest of
        // your speed, speed x cosp below, carries you further along the wave. Its height goes with sinp squared. BIG AIR by
        // the height you really get.)
        up *= sinp;
        const big = scaled ? up >= T.bigAirPop : nearWhitewater;
        up = airCapped(up); // (BIG AIR still by the pop you earned, above: only the height is capped)
        // (out from the face at 1.2 m/s, in proportion to the wave below Raglan's size (a built wave's sizeK): on Haleiwa's 2.5 m
        // face the same drift carried airs to its foot, out on the flats; the user, 2026-11-30)
        r.vel = [r.speed * cosp - PEEL_SPEED, up, 1.2 * Math.min(1, WAVE.sizeK || 1)];
        // (the shoulder backing off, its countdown showing: an air goes up and over, landing behind the wave, how you kick out
        // (the landing over the back steps you off, stepAir); the user, 2026-12-11)
        const endNow = endCountdown() && waveEnd()?.kind === 'shoulder';
        if (endNow) { r.vel[2] = -2.5; r.overTheBack = true; }
        r.events.push({ type: 'launch', big, vy: r.vy, since: r.time - (r.lastBusy ?? -9) }); // (vy, since: how fast you were rising, time since the last move)
        r.bigAir = big;
        r.airGrace = { until: r.time + AIR_GRACE, phi: r.phi, speed: r.speed, cool: r.moveCooldown, t: r.t }; // (a turn straight after: the lip's turn after all, stepAir)
        r.moveCooldown = T.moveGap;
      } else {
        r.vel = [r.speed * cosp - PEEL_SPEED, 1.5 + sinp * 1.5, -2.5]; // up and over, out the back
        r.overTheBack = true;
      }
      return; // the board keeps its heading; it rotates over gradually in the air
    }
  }
  // --- turning back into the whitewater ---
  // Be turning as you hit it: turning Left rebounds you off it (at any height),
  // turning Right spins you 180 around through the top (top third; lower, a
  // plain rebound). Not turning, and it buries you.
  // Inside the gap after another move the whitewater just slows you down.
  // Only coming into it from unbroken water (the user, 2026-12-09: they went off sitting inside the whitewater): you were
  // clear of it no more than FOAM_FRESH s ago; already in it, turning back the whitewater just slows you as ever.
  const foamHere = foamAt(r.xs, r.t);
  // (clean water on the face, not the flats (the user, 2026-12-11): from the flats into the whitewater it just slows you)
  if (foamHere <= T.foamContact && r.t <= T.tBottom) r.clearAt = r.time;
  // (not up on the top of the lip (the user, 2026-12-19): turning toward the whitewater there swung the nose past level and the foam
  // rebounded you; a rebound is for heading into the whitewater, turning)
  if (ready && !r.assist && !r.lipSnap && !r.floater && cosp < -0.15 && foamHere > T.foamContact && r.time - (r.clearAt ?? -9) <= FOAM_FRESH && r.t > topOfFace(r.xs) + 1e-6
      && faceFrac(r) >= T.reboundMinFace) {
    const hNow = waveHeightFrac(r.pos[1]);
    // (a section's whitewater (Trestles, wave.js sectionGrace): any turn rebounds off it at any height, and hitting
    // it straight on you ride through it, slowed by the foam, instead of being buried)
    const sec = sectionGrace(r.xs);
    if (!T.rebounds) return wipe(r, 'Buried by the whitewater! (too heavy to rebound off)');
    if (!r.turnDir && sec) { /* ride through it */ }
    else if (!r.turnDir) return wipe(r, 'Hit the whitewater straight on! (turn as you hit it)');
    // (turning, it rebounds you at any height: it buried you below `reboundMinHeight`, the user, 2026-12-09: take it out)
    if (r.turnDir) {
    // Turning Right only spins the 180 from the top third; lower than that
    // it's a plain rebound.
    const left = r.turnDir > 0 || hNow < T.rebound180MinHeight;
    const va0 = Math.min(0, r.speed * cosp); // (your speed along the wave, toward the whitewater: < 0)
    if (left) r.rebound = { time: 0, to: -va0 * T.reboundBack, push: -va0 * (1 + T.reboundBack) / T.reboundTime, s0: r.speed,
      turn: r.turnDir, vert: r.turnDir * cosp < 0 ? -1 : 1, rate: Math.max(r.turnRate || 0, T.minTurn) }; // (turning nose-down, vert -1, or nose-up)
    else { r.assist = { dir: -1, target: -0.6, rate: T.rebound180Rate, slip: true, stop: r.speed / T.spinStop }; lockInput(r); }
    r.boost = 1.0; // the foam can't slow you until you've cleared it (up to 1s); no speed kick
    r.foamTime = 0;
    const combo = r.time - (r.lastBottomTurn ?? -9) < T.comboWindow;
    r.events.push({ type: 'move', move: left ? 'rebound' : 'rebound180', speed: r.speed, combo, xs: r.xs });
    r.moveCooldown = T.moveGap;
    }
  }

  f = frameAt(r.xs, r.t);
  // (no turn, no change of heading in space: the board's direction is kept as an angle on the face (phi, from along the wave), so
  // where the slope under you changes, the same phi points another way. Carried over from the last step's frame, the way you
  // were going laid onto the surface where you are now: on Haleiwa, dropping in without turning swung the board 59 -> 78 -> 37
  // -> 62 deg in the world on the way down, 21 deg in a third of a second at the bottom and stopping dead on the flats; the
  // user, 2026-12-09: "the board jerks to the side when you hit the flats")
  if (r.headCarry && Math.abs(r.time - r.headCarry.time - dt) < 1e-6 && !r.assist && !r.lipSnap && !r.snapGrip && !r.rebound) { // (a move turning the board sets its heading itself)
    const c = r.headCarry.travel, ph = Math.atan2(v3.dot(c, f.e2), v3.dot(c, f.e1));
    if (Math.hypot(v3.dot(c, f.e1), v3.dot(c, f.e2)) > 0.5) r.phi += wrap(ph - r.headCarry.phi);
  }
  syncPose(r, f);
  r.headCarry = { time: r.time, phi: r.phi, travel: v3.norm(v3.add(v3.mul(f.e1, Math.cos(r.phi)), v3.mul(f.e2, Math.sin(r.phi)))) };
  checkHazards(r, dt);
}

function stepAir(r, input, dt) {
  // A turn started just after an air launched is the turn you were going for at the lip (the user, 2026-12-06: airs when trying
  // to snap / vertical snap): an air goes as the nose clears the lip, the board's middle still 0.25-0.6 m below it, ~35-60 ms
  // before it gets there, and only a turn already going counts (`turnWindow`). Within AIR_GRACE s of the launch, turning the
  // snap's way takes you back onto the lip as you were, turning: the snap or vertical snap. (A spin that way starts after it.)
  if (r.airGrace) {
    // (Left/Right only, and only the way a snap turns, the nose down the face away from the whitewater: Up/Down in the air are
    // flips, and a spin the other way stays a spin)
    const steer = clamp(input.turn || 0, -1, 0);
    if (r.time > r.airGrace.until || r.overTheBack) r.airGrace = null;
    else if (steer) {
      const g = r.airGrace; r.airGrace = null;
      // (back onto the face where it's nearest the board, between where you left it and the top: the top line itself sits up to
      // ~0.8 m back over the crest's round, a jump into the wave)
      const was = r.pos.slice();
      const xs = r.pos[0], top = topOfFace(xs), t1 = Math.max(top, g.t + 0.5); let bt = top, bd = Infinity;
      for (let t = top; t <= t1; t += 0.05) { const P = surface(xs, t), d = Math.hypot(P[1] - r.pos[1], P[2] - r.pos[2]); if (d < bd) { bd = d; bt = t; } }
      r.mode = 'surf'; r.xs = xs; r.t = bt; r.phi = g.phi; r.speed = g.speed; r.moveCooldown = g.cool;
      r.airSpin = 0; r.airFlip = 0; r.flipRate = 0; r.spinRate = 0; r.bigAir = false; r.lastY = undefined; r.vy = 0;
      r.lastTurnInput = r.time; r.lastTurnInputDir = Math.sign(steer);
      syncPose(r, frameAt(r.xs, r.t));
      r.drawOff = v3.sub(was, r.pos); // (drawn easing from where you were onto the lip, surfer.js: no pop)
      r.events.push({ type: 'airCancel' });
      return;
    }
  }
  r.airTime += dt;
  const prev = r.pos;
  r.vel = v3.add(r.vel, [0, -G * dt, 0]);
  if (!r.overTheBack) r.vel[0] = Math.max(r.vel[0], TUNE.airDrift); // the wave carries you along (no drifting back into the whitewater)
  r.pos = v3.add(r.pos, v3.mul(r.vel, dt));
  r.xs = r.pos[0];
  // (the takeoff's free fall: Left/Right angle the board for the landing, as turning on the face; no spins, no flips, and no
  // settling toward along the line: the board stays pointed down the face as you stood up on it)
  // The board's angle across the face is kept as on the face (`phi`, steered as there: + toward along the line) and the board is
  // drawn pointing that way down the wave below you, pitched down as you fall (the heading the water let go of points down and
  // back in under an overhanging top: landed as it was, it read as pointing back up the wave). You land on that angle.
  if (r.takeoff && r.drop) {
    const st = clamp((input.turn || 0) + (input.tilt || 0), -1, 1);
    r.phi = clamp(r.phi + st * TAKEOFF.steer * dt, -170 / 57.3, -10 / 57.3);
    const down = v3.norm([0, -(0.6 + 0.6 * clamp(-r.vel[1] / 6, 0, 1)), 1]); // (down the wave: toward the shore, z+)
    r.heading = v3.norm(v3.add(v3.mul([1, 0, 0], Math.cos(r.phi)), v3.mul(down, -Math.sin(r.phi))));
    return airTouch(r, prev);
  }
  return airTouch(r, prev, input, dt);
}
const AIR_SPIN_IN = 0.12, AIR_SPIN_OUT = 0.05; // (s: how long a spin takes to wind up, and to settle once you let go)
const AIR_FLIP_UPRIGHT = 0.7, AIR_FLIP_OVER = 1.1; // (a flip's rate upright and upside down, x airFlipRate: the user, 2026-12-15, "0.7 / 1.1x as current rotation speed is already fast")
function airTouch(r, prev, input, dt) {
  if (input) {
  // Spin with a fresh Left/Right press after takeoff. It winds up and settles (the user, 2026-12-15: ease into the rotation): the
  // rate eases toward 7.5 rad/s over ~AIR_SPIN_IN s once you press, and off over ~AIR_SPIN_OUT s as you let go (it was on and off
  // at once), quick enough to stop where you put it.
  const steer = clamp(input.turn || 0, -1, 1);
  if (!steer) r.spinArmed = true;
  const spinWant = r.spinArmed ? steer * 7.5 : 0, spinTau = Math.abs(spinWant) > Math.abs(r.spinRate || 0) ? AIR_SPIN_IN : AIR_SPIN_OUT;
  r.spinRate = (r.spinRate || 0) + (spinWant - (r.spinRate || 0)) * (1 - Math.exp(-dt / spinTau));
  const spin = r.spinRate * dt;
  // Flip end over end with a fresh Up/Down press (the user, 2026-11-30: a backflip off the lip): Down the nose comes up and over
  // backwards (a backflip, + here), Up it goes down and over (a front flip). Up/Down used to spin you like Left/Right. As the
  // keys are on the screen, whichever way the wave breaks (main.js hands tilt over turned by the wave's direction: undone here).
  // Turning over eases in and out (`airFlipRate` rad/s at full press, ~1.1 s a whole flip: 5 -> 5.75 with the air height cap, 2026-12-07, to fit the lower airs): drawn rotated (surfer.js), landed
  // only within `airLandFlip` of whole flips.
  const pitch = clamp(-(input.tilt || 0) * waveDir(), -1, 1); // (Down a backflip, Up a front flip: the user, 2026-11-30)
  if (!pitch) r.flipArmed = true;
  // (by where you are in the flip, the user, 2026-12-15: slow off the top and into the landing, quickest upside down, as a body
  // tucks through it: the rate x AIR_FLIP_UPRIGHT upright up to AIR_FLIP_OVER upside down, (1 - cos) between: 0.9x on average,
  // a whole flip a little slower than it was)
  const flipShape = AIR_FLIP_UPRIGHT + (AIR_FLIP_OVER - AIR_FLIP_UPRIGHT) * (1 - Math.cos(r.airFlip)) / 2;
  const wantRate = r.flipArmed ? pitch * (TUNE.airFlipRate ?? 5.75) * flipShape : 0;
  r.flipRate += (wantRate - r.flipRate) * (1 - Math.exp(-dt * 10));
  r.airFlip += r.flipRate * dt;
  // Same direction as the turn on the face (Left/Up = to the surfer's left).
  r.heading = rotate(r.heading, r.airAxis || [0, 0, 1], spin);
  r.airSpin += spin;
  // The nose rotates over gradually as you come down (no snap to a new angle).
  const along = r.heading[0] >= 0 ? 1 : -1;
  let want = v3.norm([along * Math.hypot(r.heading[0], r.heading[2]), r.vel[1] < 0 ? -0.35 : 0.25, r.heading[2]]);
  // (waves with `airLandDown`, Raglan: it settles toward along the line turned by however far you've spun, so a
  // part spin stays where you put it: spin ~90 deg toward the beach and the nose stays pointing down the wave to
  // land. The plain pull toward along the line undid part spins before touchdown.)
  if (TUNE.airLandDown) want = v3.norm(rotate(v3.norm([r.airAlong || 1, r.vel[1] < 0 ? -0.35 : 0.25, 0]), r.airAxis || [0, 0, 1], r.airSpin));
  const kh = 1 - Math.exp(-dt * 3);
  // (over the back: no settling for a landing, the board keeps whatever heading it had; the user, 2026-12-11)
  if (!r.overTheBack) r.heading = v3.norm(v3.add(r.heading, v3.mul(v3.sub(want, r.heading), kh)));
  }

  const sl = slice(r.xs, 10);
  let hit = segmentHit(sl, prev[2], prev[1], r.pos[2], r.pos[1]);
  // (The wave's cross-section changes along the wave, so coming down steeply the step can slip between this frame's
  // and the last frame's cross-sections and fall through the face ("Bad landing!" with no touchdown; found
  // 2026-11-18). Also test the step against the last spot's cross-section, and if you've just ended up under the
  // front face, land there.)
  if (!hit) hit = segmentHit(slice(prev[0], 10), prev[2], prev[1], r.pos[2], r.pos[1]);
  if (!hit && r.vel[1] < 0 && !r.overTheBack) hit = segmentHit(sl, r.pos[2], r.pos[1] + 0.5, r.pos[2], r.pos[1]);
  if (hit && r.drop && hit.ny < 0.05) hit = null; // (falling off a lip: its underside isn't somewhere to land, only water facing up)
  if (hit && r.vel[2] * hit.nz + r.vel[1] * hit.ny < 0) {
    const half = Math.round(r.airSpin / Math.PI);
    const spinErr = Math.abs(r.airSpin - half * Math.PI);
    const flips = Math.round(r.airFlip / (2 * Math.PI)), flipErr = Math.abs(r.airFlip - flips * 2 * Math.PI);
    r.mode = 'surf';
    r.lastY = undefined; r.vy = 0; // (rising speed starts over on landing)
    r.t = clamp(hit.t, TUNE.tTop, TUNE.tBottom);
    // (the wave backing off at its end: going over the back is how you kick out, the ride ending cleanly)
    if ((hit.nz < -0.05 || r.overTheBack) && backingOff()) return startStepOff(r, 'Kicked out over the back of the wave', 'kick');
    // (the end's countdown showing, any wave: over the back is jumping off the back of the wave, cleanly; the user, 2026-12-09)
    if ((hit.nz < -0.05 || r.overTheBack) && endCountdown()) return startStepOff(r, 'Jumped off the back of the wave', 'kick');
    if (hit.nz < -0.05 || r.overTheBack) return wipe(r, r.overTheBack ? 'Went over the back! (turn at the lip)' : 'Landed over the back!');
    if (flipErr > (TUNE.airLandFlip ?? 0.7)) return wipe(r, 'Bad landing! (finish the flip)'); // (~40 deg off a whole flip)
    const fl = frameAt(r.xs, r.t);
    // Pointing down the wave always lands (`airLandDown` = [deg back toward the whitewater, deg out toward the
    // shoulder] around straight down the face; Raglan [15, 70], the user, 2026-11-18), whatever the spin; you ride
    // off the way the nose points. (Board angle on the face: 0 = along the line toward the shoulder, -90 = straight
    // down, +-180 = back toward the whitewater.)
    const boardAng = Math.atan2(v3.dot(r.heading, fl.e2), v3.dot(r.heading, fl.e1));
    const LD = TUNE.airLandDown;
    const downOK = !!LD && boardAng >= -(Math.PI / 2 + LD[0] / 57.3) && boardAng <= -(Math.PI / 2 - LD[1] / 57.3);
    if (!downOK && spinErr > (TUNE.airLandSpin || 0.9)) return wipe(r, 'Bad landing! (finish the spin)'); // (how far off a whole half-turn you can land: `airLandSpin` rad, 0.9 = ~52 deg)
    // Land travelling the way you were going (along the line, nose... or tail
    // ... down the face). If the board came round backwards, ride it
    // backwards for a moment, then it spins back round to forwards.
    const vt = v3.rej(v3.add(r.vel, [PEEL_SPEED, 0, 0]), fl.n);
    const ph1 = Math.atan2(v3.dot(vt, fl.e2), v3.dot(vt, fl.e1));
    r.phi = r.takeoff && r.drop ? r.phi : downOK ? boardAng : Math.cos(ph1) >= 0 ? -0.35 : Math.PI + 0.35; // (the takeoff's fall: as you steered it)
    // Backwards = the nose points back along the line, against your travel.
    const noseAlong = v3.dot(r.heading, fl.e1), travelAlong = Math.cos(r.phi);
    r.fakie = !(r.takeoff && r.drop) && !downOK && noseAlong * travelAlong < 0 && Math.abs(noseAlong) > 0.2 ? { time: 0, spin: 0 } : null;
    r.speed = clamp((r.launchSpeed || r.speed) * 0.92, TUNE.minSpeed, TUNE.maxSpeed * SPEED_CAP_K); // keep most of your takeoff speed
    // Landing in the whitewater (a big air off the curl drifts back ~2-3 m into it): the foam can't slow you or catch
    // you for `airLandFoamGrace` s while you ride out of it (gone once you're clear). (2026-11-18, the user: loosen up
    // landing in the whitewater; at ~20 mph those landings were caught by the foam 1.0 s after touching down.)
    if (TUNE.airLandFoamGrace > 0 && foamAt(r.xs, r.t) > 0.3) r.boost = Math.max(r.boost || 0, TUNE.airLandFoamGrace);
    syncPose(r, frameAt(r.xs, r.t));
    // (a landing pointing down only scores the half-turns you've really done: 135 deg or more counts as a 180)
    const spins = downOK ? Math.floor(Math.abs(r.airSpin) / Math.PI + 0.25) * 180 : Math.abs(half) * 180;
    if (r.drop) { r.drop = false; r.dropAgo = 0; r.events.push({ type: 'dropLand', airTime: r.airTime, takeoff: r.takeoff }); r.takeoff = false; } // (off a lip: landed, not an air)
    else r.events.push({ type: 'land', spins, flips, airTime: r.airTime, big: !!r.bigAir, backwards: !!r.fakie }); // (flips: + backflips, - front flips)
    r.bigAir = false;
    return;
  }
  if (r.pos[1] < -2) wipe(r, 'Bad landing!');
}

// How far into the barrel crouch (barrelCrouch, 0 standing .. 1 the full stance) the lip overhead needs you, so your head stays
// HEAD_GAP clear of it: the first water along the body's axis up from the board (as the surfer is drawn, surfer.js: halfway
// between the board's normal and straight up), against the head's reach standing (standH) and fully crouched (crouchH). The
// head comes down mostly in the deeper part of the crouch (surfer.js: from 0.3 on, smoothly), so that's what's turned back
// here. Only right at the lip (within HEAD_AT m of its tip, under it or in front) and only in a small barrel (a tube under
// HEAD_SMALL m, where the stance tightens too: `tight`): the user, 2026-12-10, it crouched too early and too often. 0 otherwise.
const DUCK_TOP = [0.45, 0.55]; // (headCrouch only below this far up the wave, 0 trough .. 1 crest: full to 45%, none from 55%)
const HEAD_AT = 0.5, HEAD_SMALL = 3.0, HEAD_GAP = 0.15, HEAD_STALL = 1.5, HEAD_STRAIGHT = 0.25;
// (a barrelling section here, under `small` m tall if given: on a built wave its shape has a tube (tubeAt over half, as the hand
// drag's), and a real one, taller than nothing. Only `tubeHeight < small` crouched you on waves with no barrel at all: Hazards'
// tube height is negative (-0.8 m) where there's none, the user, 2026-12-11)
function barrelHere(xs, small = Infinity) {
  if (!WAVE.tube || (WAVE.tubeScale && !(tubeAt(xs) > 0.5))) return false;
  const h = tubeHeight(WAVE.tubeScale ? xs : undefined);
  return h > 0 && h < small;
}
function headCrouch(r) {
  if (r.mode !== 'surf' || !WAVE.tube || r.air) return 0;
  // (stalling, from HEAD_STALL m in front of the lip's tip: tucking down as it comes over you, the full barrel stance by the tip; the
  // user, 2026-12-11)
  // (and not turning, riding straight in: the user, 2026-12-11; HEAD_STRAIGHT s since you last turned or steered)
  const under = lipTipZ(r.xs) - r.pos[2], stalling = r.stall > 0 || turnAgo(r) > HEAD_STRAIGHT;
  if (under > HEAD_AT || under < -(stalling ? HEAD_STALL : HEAD_AT) || !barrelHere(r.xs, HEAD_SMALL)) return 0;
  const tuck = stalling ? 0.3 + 0.7 * sstep(-HEAD_STALL, 0, under) : 0;
  // (the body axis as surfer.js stands it: half the face's outward normal, half up. No flipping the normal by its height: on a
  // face leaning over, the normal points a little down and the flip turned the axis into the back of the wave, 2026-12-11)
  const T = TUNE, n = frameAt(r.xs, r.t).n, q = r.pos;
  const up = v3.norm([0.5 * n[0], 0.5 * n[1] + 0.5, 0.5 * n[2]]), L = T.standH + HEAD_GAP, a0 = 0.3;
  const hit = segmentHit(slice(q[0] + up[0] * L, 8), q[2] + up[2] * a0, q[1] + up[1] * a0, q[2] + up[2] * L, q[1] + up[1] * L);
  if (!hit) return tuck;
  const u = clamp((L - (a0 + hit.a * (L - a0))) / (T.standH - T.crouchH), 0, 1);
  return Math.max(tuck, u > 0 ? 0.3 + 0.7 * (0.5 - Math.sin(Math.asin(1 - 2 * u) / 3)) : 0); // (smoothstep turned back)
}

// Has your head gone up into the lip? (the user, 2026-12-11: knocked off the board.) Only a lip lower than you can crouch under:
// the head at the full barrel stance (crouchH) along the body axis (headCrouch's), into the water more than HEAD_INTO m.
// (Judged on the crouch you were in, the takeoff under a pitching lip and a rider just back under a small barrel's lip, not yet in
// the tube where the barrel stance comes, were knocked off by a lip a crouch would have cleared.)
function headInLip(r) {
  // (none where a barrel's end is collapsing (wave.js barrelEnd): the user, 2026-12-11; the collapse's own rules decide there)
  if (r.mode !== 'surf' || !WAVE.tube || r.air || r.stepOff || barrelEnd(r.xs) > 0 || !barrelHere(r.xs)) return false; // (only a barrelling section's lip)
  const n = frameAt(r.xs, r.t).n, q = r.pos, a0 = 0.3, L = TUNE.crouchH - HEAD_INTO;
  const up = v3.norm([0.5 * n[0], 0.5 * n[1] + 0.5, 0.5 * n[2]]); // (headCrouch's axis)
  return !!segmentHit(slice(q[0] + up[0] * L, 8), q[2] + up[2] * a0, q[1] + up[1] * a0, q[2] + up[2] * L, q[1] + up[1] * L);
}
const HEAD_INTO = 0.1;

// Is there water overhead? (barrel wave) The roof is the lip's underside:
// an earlier part of the curve than the face you're riding that overhangs.
function roofClearance(xs, t, pos) {
  const sl = slice(xs, 8);
  let best = Infinity;
  for (const h of verticalHits(sl, pos[2])) {
    if (h.ny < -0.3 && h.t < t - 0.3 && h.y > pos[1] + 0.05) best = Math.min(best, h.y - pos[1]);
  }
  return best;
}

function checkHazards(r, dt) {
  const ph = phaseAt(r.xs);
  // (a wave with a bar, Trestles: the end of the wave. Only once the curl has met the inside (RIDE.closed) and the
  // whitewater reaches you: in front of it, low on the face or out on the flats, you step off; up in it, it gets you
  // (the user, 2026-11-19: not before the wave has completely broken). A rider out ahead of it all steps off `end` s on.)
  // (2026-11-28, the user: a countdown to the end, and you choose how it ends.) The ride ends at wave.js waveEnd's time
  // (the curl meeting the closed-out inside and its whitewater reaching you; the Peak's shoulder `fadeEnd` s after the curl
  // stops; a built full ride 3 s after the curl gets to the end), by how you're riding then (endChoice). On Trestles the
  // closed-out inside's whitewater reaching you before then ends it the same way down low, and gets you up high.
  if (!r.tube) {
    if (WAVE.bar && RIDE.closed && ph > 1.3) {
      // (turned toward the wave you dive under it from anywhere; otherwise only down low do you get off cleanly)
      if (r.height < 0.6 || r.t > TUNE.tBottom - 0.5 || intoWave(r)) return endChoice(r, 'closeout');
      return wipe(r, 'The inside closed out! (end of the wave)');
    }
    const end = waveEnd();
    if (end && RIDE.time >= end.at) return endChoice(r, end.kind);
  }
  if (sectionRules() && stepCloseout(r, ph, dt)) return;
  // The foam only takes you if you sit in it.
  const through = rideThroughEnd(r.xs); // (the end of a Fun shoulder ride: its landed lip's whitewater carries you through, wave.js)
  if (r.closeout || through) r.foamTime = 0; // (getting through a closing section: it carries you, it doesn't take you)
  else if (r.foam > 0.6 && !r.floater && !(r.boost > 0) && !climbingFoam(r)) r.foamTime += dt; // floating on it, carrying out of a move, or climbing it doesn't count
  else r.foamTime = Math.max(0, r.foamTime - dt * 2);
  const midFoam = TUNE.foamPush ? 1 - Math.min(1, Math.abs(r.foot)) : 0; // (riding the whitewater from the middle of a longboard: it takes twice as long to catch you)
  const secFoam = sectionGrace(r.xs) ? sectionRules().sectionFoam || 1 : 1; // (a section's whitewater takes longer to catch you)
  if (r.foamTime > TUNE.foamLimit * (1 + midFoam) * secFoam) return wipe(r, 'Caught by the whitewater!');
  // (no knock-off for riding into the whitewater down on the flats: the user, 2026-12-09, take it out. Sitting in it, foamLimit,
  // and falling behindLimit back still take you)
  if (!r.closeout && r.xs < -TUNE.behindLimit * (WAVE.section ? secFoam : 1)) return wipe(r, 'Caught by the whitewater!'); // (a section the curl ran through leaves you further back for a moment: built waves, 2026-11-23; Trestles as it was)
  if (headInLip(r)) return wipe(r, 'Hit by the lip! (head up into it)');
  if (!WAVE.tube) { r.inBarrel = false; return; }
  // (a built wave's barrel sections, plan step 7: the tube rules only where the shape under you has a tube; ride out of a
  // barrel section and the tube just ends, as coming out of the barrel)
  if (WAVE.tubeScale) {
    const here = tubeAt(r.xs);
    if (r.tube && here < 0.3 && !r.tube.closeout) {
      r.events.push({ type: 'barrelExit', time: r.tube.time, depth: r.tube.depth, avgDepth: r.tube.depthSum / Math.max(r.tube.time, 1e-3) });
      r.tube = null; r.inBarrel = false; r.barrelTime = 0; return;
    }
    if (!r.tube && here < 0.5) { r.inBarrel = false; r.curtainSide = null; return; }
    // (where a barrel ends, collapsing into whitewater right behind the curl (wave.js BARREL_END; the user, 2026-11-30): it spits you
    // out into the ball of whitewater, the barrel over, rather than its lip landing on you in the pocket. No curtain to hit, no tube
    // to enter; the whitewater's own rules from here)
    if (barrelEndLeadMax(r.xs) > TUNE.barrelEndOut) {
      if (r.tube) { r.events.push({ type: 'barrelExit', time: r.tube.time, depth: r.tube.depth, avgDepth: r.tube.depthSum / Math.max(r.tube.time, 1e-3) }); r.tube = null; r.barrelTime = 0; }
      r.inBarrel = false; r.curtainSide = null; return;
    }
  }
  // (through the lip's curtain: crossing it, either way, is a wipeout; above)
  const side = curtainSide(r), was = r.curtainSide;
  r.curtainSide = side;
  if (side && was && side !== was && r.mode === 'surf' && !r.closeout && !through) { const why = side === 'out' ? 'Hit by the lip! (you rode out through the curtain)' : 'Hit by the lip! (you rode in through the curtain)'; r.tube = null; return wipe(r, why); }
  // The barrel: once the curl has passed you, you're in the tube, surfing
  // the face inside it as normal. Too deep = pinched; up into the lip = over
  // the falls; way down past the bottom = the lip lands on you; forward out
  // of it = out.
  const T = TUNE;
  // (`tubeMinHeight` waves, Trestles: the tube is only there to ride when it's tall enough to fit in (the user, 2026-11-19:
  // it may be too small to ride, and then you have to go around it). Too small, and getting caught in under the lip,
  // above where it lands, means it hits you; low on the face ahead of where it lands, or out ahead, you're clear.)
  if (!r.tube && WAVE.tubeMinHeight && tubeHeight(WAVE.tubeScale ? r.xs : undefined) < WAVE.tubeMinHeight) {
    if (ph > T.tubeEnter + 0.2 && ph < T.tubeCollapse && (!WAVE.tubeFloor || r.t < WAVE.tubeFloor.t) && r.t > topOfFace(r.xs) - 0.5
      && r.pos[2] <= lipTipZ(r.xs) - (WAVE.tubeReal ? WAVE.tubeReal.enterIn : 0) && !sectionGrace(r.xs) && !r.closeout) { // (a built wave has no tubeReal: under the lip's tip at all)
      return wipe(r, 'Clipped by the lip! (the tube was too small to fit in: go around it)');
    }
    return;
  }
  if (!r.tube) {
    if (r.closeout) return; // (floating over a closing section: not the barrel's entry rules)
    // Only once you're up on the face (at or above its base), not out on the flats.
    // ... and only once you've come round to face along or up the face, not
    // while you're still pointing down mid bottom turn.
    // (Waves with `tubeReal`, the sim-shaped reef, have a long low base out in front of the face, so
    // place along the curve isn't enough there: the lip must actually be over you, not still out
    // ahead of you on the flats, or the barrel came on 3-5 m out in front of the lip.)
    // (every wave, not only `tubeReal`'s (the user, 2026-12-07: the barrel camera came on out on the flats side of Pipe's lip):
    // in under the lip, at least BARREL_IN.enter m inside where it reaches toward the beach)
    if (ph > T.tubeEnter && ph < T.tubeCollapse - 0.15 && r.t <= T.tBottom + T.tubeEnterLow && liftedSin(r) > -0.1
      && r.pos[2] <= lipTipZ(r.xs) - (WAVE.tubeReal ? WAVE.tubeReal.enterIn : BARREL_IN.enter)) {
      // Way up in the lip as it throws: over you go. A bit high: it sucks you in.
      if (r.t < topOfFace(r.xs) - T.tubeTooHigh) return wipe(r, 'Over the falls! (caught up in the lip)');
      r.t = Math.max(r.t, topOfFace(r.xs));
      enterTube(r);
    }
    return;
  }
  const tb = r.tube;
  tb.time += dt;
  r.barrelTime = tb.time;
  const depth = tubeDepth(r);
  tb.depth = Math.max(tb.depth, depth);
  tb.depthSum += depth * dt;
  if (ph > T.tubeCollapse && !tb.closeout) { wipe(r, 'Pinched! (too deep: drop down and drive forward)'); r.tube = null; return; }
  // Up in the top of the barrel the lip grabs you and throws you over.
  const tooHigh = WAVE.tubeReal && !tb.closeout ? r.t < tubeLineT(ph, WAVE.tubeReal.fall)
    : WAVE.tubeScale && !tb.closeout && tubeAt(r.xs) >= 0.5 ? r.t < builtTubeLine(r.xs, BUILT_TUBE.fall) // (a built barrel: by real height, builtTubeLine)
    : r.height > T.tubeFallHeight;
  if (tooHigh) { wipe(r, 'Over the falls! (too high in the barrel)'); r.tube = null; return; }
  if (r.t > T.tBottom + T.tubeLow) { wipe(r, 'The lip landed on you! (too low)'); r.tube = null; return; }
  // (`tubeFloor` waves, Trestles: the lip lands half way down the face, so once it has, below where it lands it lands on you)
  if (WAVE.tubeFloor && !tb.closeout && ph > WAVE.tubeFloor.from && r.t > WAVE.tubeFloor.t) { wipe(r, 'The lip landed on you! (too low)'); r.tube = null; return; }
  // (`tubeReal` waves: near the opening, you're out once you're less than `exitIn` m in under the
  // lip: 0.2 m nearer the lip than where you come in (`enterIn`), so it can't flick in and out right
  // at one spot. Deeper in, a low turn out in front of the curtain doesn't end the barrel.)
  // (every other wave: out past BARREL_IN.exit m inside the lip's reach, toward the flats, you're out of it, wherever in the
  // barrel you are: the barrel camera goes with it; the user, 2026-12-07)
  const outFromUnder = !tb.closeout && (WAVE.tubeReal ? ph < WAVE.tubeReal.outBefore && r.pos[2] > lipTipZ(r.xs) - WAVE.tubeReal.exitIn
    : r.pos[2] > lipTipZ(r.xs) - BARREL_IN.exit);
  if (ph < T.tubeExit || outFromUnder) {
    r.events.push({ type: 'barrelExit', time: tb.time, depth: tb.depth, avgDepth: tb.depthSum / Math.max(tb.time, 1e-3), closeout: !!tb.closeout });
    r.tube = null; r.inBarrel = false; r.barrelTime = 0;
  }
}

// The lip's curtain (the user, 2026-11-26: in a barrelling wave you can't pass through the broken lip without a wipeout). Which
// side of it you're on at your own height (about your middle): in (between the face and the falling sheet) or out (past it),
// or null where it isn't there at your height (the lip hasn't come down that far yet: you can duck out under its tip, or there's
// no barrel here). Crossing it, either way, while it's there both before and after, is a wipeout, in the barrel or not. (The lip's
// furthest reach alone missed riding out through it higher up, where the sheet hangs much closer to the face.)
const CURTAIN_MID = 0.8, _cc = new Float64Array(NP * 2), _co = [0, 0];
function curtainSide(r) {
  if (WAVE.tubeScale && tubeAt(r.xs) < 0.5) return null;
  const ph = phaseAt(r.xs);
  if (!(ph > TUNE.tubeEnter && ph < TUNE.tubeCollapse)) return null;
  controlPoints(ph, _cc, undefined, r.xs);
  const y = r.pos[1] + CURTAIN_MID * (WAVE.sizeK || 1);
  // (the sheet at height y: the outside of the lip coming down from the crest to its tip (4 -> 8), and its inside going back
  // up from the tip to the roof (8 -> 11); the last crossing on the way down and the first on the way back)
  let out = null, inn = null, pz = null, py = null;
  for (let t = 4; t <= 8 + 1e-9; t += 0.04) { crPoint(_cc, t, _co); if (py != null && (py - y) * (_co[1] - y) <= 0 && py !== _co[1]) out = pz + (_co[0] - pz) * (y - py) / (_co[1] - py); pz = _co[0]; py = _co[1]; }
  pz = null; py = null;
  for (let t = 8; t <= 11 + 1e-9; t += 0.04) { crPoint(_cc, t, _co); if (py != null && (py - y) * (_co[1] - y) <= 0 && py !== _co[1]) { inn = pz + (_co[0] - pz) * (y - py) / (_co[1] - py); break; } pz = _co[0]; py = _co[1]; }
  if (out == null || inn == null) return null;
  return r.pos[2] > (out + inn) / 2 ? 'out' : 'in';
}

// Closing sections (the user, 2026-11-28: barrel through the closeout, or ride up and over the whitewater; "skill, but
// forgiving"). While a section goes (wave.js sectionGrace: the curl running across a stretch that broke at once, and
// `sectionGrace` s after), how you are while its lip throws over where you are and lands (your spot's phase from `tubeEnter` to
// `tubeCollapse`; not in the middle of a move) decides it:
//  - on the face below where the barrel's lip grabs you (`tubeFallHeight`), heading along or up it, where there's a tube big
//    enough to fit in (the barrel rules'): you're in its barrel, a closeout barrel;
//  - else high on the face (above `floaterHeight`), heading along it: you float up over it, on top of the section as it breaks;
//  - low and flat in front of it, or pointing down: no help, the usual whitewater rules.
// Either way it carries you (stepRider's tube carry: the section's own pace, `tubeHold` x the curl's speed) until you're back
// up with the curl past it, out on the open face: made it. In the barrel it doesn't pinch you, but up in the lip it still takes
// you over the falls and down past the bottom the lip still lands on you; if the section's done (the grace is up) before you're
// out and the tube there has closed, it's closed out on you. Floating over, once the grace is up the usual rules take over.
// (The curl crossing a section at up to CURL_MAX left everyone 25 m+ behind it: caught by its whitewater or by the lip's
// curtain whatever they did.) Returns true if it ended the ride.
function stepCloseout(r, ph, dt) {
  const T = TUNE, going = sectionGrace(r.xs);
  const co = r.closeout;
  if (co) {
    co.time += dt;
    const out = r.xs >= T.curlZone[0] && ph < T.tubeExit;
    if (co.how === 'barrel' && !r.tube) {
      r.closeout = null; // (out of its barrel: made it, or the barrel rules ended the ride)
      if (out && r.mode === 'surf') r.events.push({ type: 'closeoutMade', how: co.how, time: co.time });
      return false;
    }
    if (co.how === 'float' && !r.floater && out) { r.closeout = null; r.events.push({ type: 'closeoutMade', how: co.how, time: co.time }); return false; }
    if (!going) co.after = (co.after || 0) + dt;
    // (floating over: until you're out, or the whitewater's usual time to catch you, `foamLimit` s, after the section's done)
    if (co.how === 'float' && co.after > T.foamLimit) r.closeout = null;
    if (co.how === 'barrel' && !going) {
      // (in its barrel when the section's done: shut on you, unless the barrel you're in is still open there)
      r.closeout = null;
      if (ph > T.tubeCollapse || !roomInTube(r)) { wipe(r, 'Closed out on! (the section shut before you got out)'); r.tube = null; return true; }
      r.tube.closeout = false; // (the usual barrel from here)
    }
    return false;
  }
  // (not the end of the wave: once its countdown is on (3.5 s, main.js), or on Trestles in the inside itself, past where it
  // closes out (wave.js RIDE.closeAt), that closeout is the end)
  const end = waveEnd();
  if (RIDE.closed || (WAVE.bar && RIDE.c + r.xs > RIDE.closeAt) || (end && RIDE.time > end.at - 3.5)) return false;
  if (!going || r.mode !== 'surf' || r.assist || r.lipSnap || r.slash || !(ph > T.tubeEnter && ph < T.tubeCollapse)) return false;
  const sinp = Math.sin(r.phi), cosp = Math.cos(r.phi);
  if (r.tube) { r.tube.closeout = true; r.closeout = { how: 'barrel', time: 0 }; }
  else if (WAVE.tube && cosp > 0 && liftedSin(r) > -0.35 && r.t <= T.tBottom + T.tubeEnterLow && r.height <= T.tubeFallHeight && roomInTube(r)) {
    r.floater = null;
    enterTube(r);
    r.tube.closeout = true;
    r.closeout = { how: 'barrel', time: 0 };
  } else if (T.floaters && cosp > 0 && sinp > -0.5 && waveHeightFrac(r.pos[1]) > T.floaterHeight) {
    if (!r.floater) {
      r.floater = { time: 0, t: r.t };
      r.events.push({ type: 'move', move: 'floater', speed: r.speed, combo: r.time - (r.lastBottomTurn ?? -9) < T.comboWindow, xs: r.xs, closeout: true });
      r.moveCooldown = T.moveGap;
    }
    r.closeout = { how: 'float', time: 0 };
  }
  if (r.closeout) r.events.push({ type: 'closeout', how: r.closeout.how });
  return false;
}
// Is there a barrel here big enough to fit in (built waves: where the shape has one; `tubeMinHeight` waves: tall enough)?
function roomInTube(r) {
  if (WAVE.tubeScale && tubeAt(r.xs) < 0.5) return false;
  return !WAVE.tubeMinHeight || tubeHeight(WAVE.tubeScale ? r.xs : undefined) >= WAVE.tubeMinHeight;
}

// Where you're really heading up or down the face (as sin of the angle): your heading with the water's lift up the face counted
// (r.lift, stepSurf). The barrel picks you up by this, not your board's heading alone: holding a low line against a built wave's
// lift takes ~15-25 deg down, and by heading alone that read as pointing down the face, never picked up (the user, 2026-12-01)
const liftedSin = (r) => Math.sin(r.phi) + (FLOW_BASE > 0 || (RAIL && WAVE.built) ? (r.lift || 0) / Math.max(r.speed, 1) : 0); // (with ?flow only, for now: the default keeps the heading alone, as before)
function enterTube(r) {
  r.tube = { time: 0, depth: 0, depthSum: 0 };
  r.inBarrel = true;
  r.barrelTime = 0;
  r.floater = null;
  r.events.push({ type: 'barrelEnter' });
}


// The tube's real height (m) once the lip has landed: from where it lands up to the roof, for the wave's current
// shape and size (Trestles changes from section to section; a set wave's tube is bigger).
let _tubeH = { ver: -1, scale: 0, h: 0 };
export function tubeHeight(xs) {
  if (xs !== undefined) { controlPoints(0.8, _lipCp, undefined, xs); return _lipCp[11 * 2 + 1] - _lipCp[8 * 2 + 1]; } // (a built wave: the tube that forms where you are)
  if (_tubeH.ver !== SHAPE.ver || _tubeH.scale !== SCALE) {
    controlPoints(0.8, _lipCp);
    _tubeH = { ver: SHAPE.ver, scale: SCALE, h: _lipCp[11 * 2 + 1] - _lipCp[8 * 2 + 1] };
  }
  return _tubeH.h;
}

// (in the barrel: in under the lip by `enter` m to come in, out once less than `exit` m in (0.2 m apart: no flicking in and out
// at one spot); `tubeReal` waves have their own. Easy in, hard out (the user, 2026-12-09: was in by 0.3 m, out at 0.1 m in): in
// once 0.1 m under the lip's reach, out only once 0.1 m out past its tip (exit < 0: out beyond it))
const BARREL_IN = { enter: 0.1, exit: -0.1 };
// How far toward the beach the lip reaches at xs (world z of its tip).
const _lipCp = new Float64Array(NP * 2), _lipO = [0, 0];
function lipTipZ(xs) {
  controlPoints(phaseAt(xs), _lipCp, undefined, xs);
  let z = -1e9;
  for (let t = 6; t <= 10.5; t += 0.05) z = Math.max(z, crPoint(_lipCp, t, _lipO)[0]);
  return z;
}

// --- Tube riding ---
// Where you are in the tube: 0 at the exit, 1 at the pinch.
export function tubeDepth(r) {
  const T = TUNE;
  return clamp((phaseAt(r.xs) - T.tubeExit) / (T.tubeCollapse - T.tubeExit), 0, 1);
}

// Speed for the HUD: board speed while surfing, ground speed in the air.
// Speed-scaled airs (waves with `airPopPerSpeed`): the air threshold where you are. `airSpeedCurl` at the curl's edge
// (and in the breaking part), easing up to `airSpeed` by `airCurlZone` out: the breaking lip helps throw you, the
// rounder shoulder doesn't. (Physics: the board leaves the water over a crest of radius R once v^2/R > g, ~12-15 mph
// on Raglan's 3-5 m crest; a usable ~0.5 m pop needs ~16-18 mph. 19 at the curl / 21 out on the face: the user's
// call, 2026-11-18.)
export function airSpeedAt(xs) {
  const T = TUNE;
  if (!(T.airSpeedCurl > 0)) return T.airSpeed;
  return T.airSpeedCurl + (T.airSpeed - T.airSpeedCurl) * sstep(0, T.airCurlZone, xs - T.curlZone[0]);
}
// Upward pop (m/s) for an air at xs at this speed, and the speed from which it's a BIG AIR there (for the HUD).
// With `airPopTopSpeed` the pop eases out from `airPopBase` at the threshold to `airPopMax` at that speed (the same
// top speed wherever you are), `airPopEase` setting how fast it rises early on: it keeps building all the way up
// instead of capping early (the user, 2026-11-18: the max should come at ~30 mph). Otherwise it's linear (capped).
// An air's upward speed held to the height cap: the height it would reach (v^2/2g) up to `airCapKnee` unchanged, above it
// easing into `airCapHeight` (a soft ceiling, so faster airs still go a little higher).
export function airCapped(up) {
  const T = TUNE, k = T.airCapKnee, cap = T.airCapHeight;
  if (!(cap > 0) || up <= 0) return up;
  const h = up * up / (2 * G);
  if (h <= k) return up;
  return Math.sqrt(2 * G * (k + (cap - k) * Math.tanh((h - k) / (cap - k))));
}
const popU = (xs, speed) => clamp((speed - airSpeedAt(xs)) / (TUNE.airPopTopSpeed - airSpeedAt(xs)), 0, 1);
export function airPopFor(xs, speed) {
  const T = TUNE;
  if (T.airPopTopSpeed) return T.airPopBase + (T.airPopMax - T.airPopBase) * (1 - (1 - popU(xs, speed)) ** T.airPopEase);
  return Math.min(T.airPopMax || Infinity, T.airPopBase + T.airPopPerSpeed * Math.max(0, speed - airSpeedAt(xs)));
}
export function bigAirSpeedAt(xs) {
  const T = TUNE;
  if (T.airPopTopSpeed) {
    const f = clamp((T.bigAirPop - T.airPopBase) / (T.airPopMax - T.airPopBase), 0, 1);
    return airSpeedAt(xs) + (1 - (1 - f) ** (1 / T.airPopEase)) * (T.airPopTopSpeed - airSpeedAt(xs));
  }
  return airSpeedAt(xs) + (T.bigAirPop - T.airPopBase) / T.airPopPerSpeed;
}

export function groundSpeed(r) {
  if (r.mode === 'surf' || (r.mode === 'air' && r.drop && r.takeoff)) return r.speed; // (the takeoff's fall: your board speed, as on the face, not the wave's own movement and the fall added in)
  return v3.len(v3.add(r.vel, [PEEL_SPEED, 0, WAVE_SPEED]));
}

useWave(WAVE);

