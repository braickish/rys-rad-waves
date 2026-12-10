// The wave builder's blocks (the user, 2026-11-22: snap-together reef pieces, fun and forgiving, but you can still build
// a closeout). Each block is one or more of reefgen's surf-reef components (Mead & Black) with sizes picked so it makes a
// surfable wave on its own; the physics stays the real model (rays.js).
import { slopeOf } from './reef.js';
// Positions in metres in the reef frame (x' toward the beach, y' along it; a right peels toward -y').

export const SNAP = 10; // positions snap to a 10 m grid
export const ARM_ANGLES = [30, 45, 60]; // between the arm's depth contours and straight-in crests: narrower = faster peel
export const ARM_LENGTHS = [150, 212, 280];
// The reef line's slope (plan step 3): the hollowness dial, leaving the peel alone (research/reef-generator's sweep):
// gentle breaks softer, steep pitches. (1:16 and gentler broke into pieces in the ray model.)
// (2026-11-28, the user: Steep even sharper, "essentially a sharp ledge": 1:1, was 1:6; a reef saved at 1:6 is Steep, so
// it's 1:1 now too, slopeName. With Sharp edges the seabed isn't smoothed either (ui.js), so the face is a wall.)
export const ARM_SLOPES = [['1:18', 'Gentle'], ['1:10', 'Medium'], ['1:1', 'Steep']];
export const slopeName = (s) => (s === '1:6' ? '1:1' : s || '1:10');
export const ROTATIONS = [0, 30, 45, 60, 90, 120, 135, 150]; // ridge / channel / sandbar direction, degrees from straight in
export const BAR_CRESTS = [[1.0, 'Shallow'], [1.5, 'Medium'], [2.0, 'Deep']]; // a sandbar's crest depth (m)

export const BLOCKS = {
  peak: { label: 'Peak', blurb: 'A rounded point of reef: focuses the swell into a takeoff peak. Its slope sets how hard the set waves break on it; its angles, how its sides run back (they match the arms on it).' },
  arm: { label: 'Arm', blurb: 'A sloping reef line off a peak: its angle sets the peel (30 deg fast, 60 deg mellow), its slope how hollow it breaks (gentle crumbles; steep is a wall, like a ledge, and pitches).' },
  ridge: { label: 'Ridge', blurb: 'A bar laid along an arm: the arm stands up steeper there, a fast section you pump through. Turned across the wave it closes out.' },
  pinnacle: { label: 'Pinnacle', blurb: 'A round bommie: the wave wraps and stands up over it.' },
  ledge: { label: 'Ledge', blurb: 'A sudden wall up from deep water, like Teahupoo: the heaviest wave there is, a thick lip and a round tube breaking below sea level (the fast model over-reads its size).' },
  sandbar: { label: 'Sandbar', blurb: 'A long, gentle mound of sand (1:40): a beach-break peak. Pointing out to sea it makes an A-frame both ways; angled, a right or a left; lined up with the swell, it closes out. Shallower crests peel faster.' },
  channel: { label: 'Channel', blurb: 'Deep water: the wave stops breaking. Ends a ride, or splits a reef in two.' },
};

// The bay floor under everything: a ramp from 13 m to 8.5 m (as Dynamic's). (`floor`: with a coastline, measured from it, reef.js)
export const FLOOR = [{ type: 'ramp', floor: true, start_depth_m: 13, end_depth_m: 8.5, x0_m: 300, length_m: 420 }];
// Deep offshore water (the user, 2026-11-22: big swells, Pipe-like waves): the bay 25 m deep offshore and its shelf down at
// 24 -> 16 m, so a big swell reaches the reef instead of breaking out on the shelf (a 4.5 m swell's set waves break ~10 m deep).
export const FLOOR_DEEP = [{ type: 'ramp', floor: true, start_depth_m: 24, end_depth_m: 16, x0_m: 300, length_m: 420 }];
// In between (the user, 2026-12-01: an offshore option between Shelf and Deep, to fine-tune): the bay 20 m deep offshore, its shelf
// at 18 -> 12 m (reef.js BAY_MID_OFF; the coast's outer slope 1:40, coastDepth).
export const FLOOR_MID = [{ type: 'ramp', floor: true, start_depth_m: 18, end_depth_m: 12, x0_m: 300, length_m: 420 }];
// A block's Depth (same day): its depths x 0.7 / 1 / 1.8, so a reef can sit deep enough for a big swell to break on it.
// (2026-11-23, the user: Pipe's three reefs, the outer ones far deeper: a slider from DEPTH_RANGE[0] to [1] x, shown as the
// water over the block's top, TOP_DEPTH m at 1x; the three old steps are its marks)
export const DEPTHS = [[0.7, 'Shallow'], [1, 'Medium'], [1.8, 'Deep']];
export const DEPTH_RANGE = [0.5, 5];
export const TOP_DEPTH = { peak: 3.0, arm: 1.0, ridge: 2.6, pinnacle: 2.2, ledge: 1.6, channel: 9 }; // (m at 1x: blockComponents)
// What the Depth slider shows (the user, 2026-11-29: a peak and an arm set to the same feet should line up): for a Peak and an
// Arm, the water over the reef's edge, where it breaks (both 3 m at 1x: an arm's rises behind it to its top, a third of that; a
// peak's stays flat), so the same Depth puts their break lines at the same depth. It showed each one's top, an arm's a third
// of its edge's, so the same feet put a peak's edge 3x shallower than its arms'. Other blocks: their top (a channel: its cut).
// (An arm's shallowest is still 2 ft over its top, depthMin: 6 ft at its edge.)
export const SHOWN_DEPTH = { ...TOP_DEPTH, arm: 3.0 };
// The shallowest a block's top can go (the user, 2026-11-28: every reef piece down to 2 ft over its top; an arm already went
// to 1.6 ft, and still does; a channel is a cut, not a top, so it keeps its range): its smallest Depth factor at a size.
export const SHALLOWEST_M = 0.61; // (2 ft)
export const depthMin = (type, size = 1) => (type === 'channel' ? DEPTH_RANGE[0]
  : Math.min(DEPTH_RANGE[0], SHALLOWEST_M / ((TOP_DEPTH[type] || 3) * size)));
// A new Size keeps the block's depths where they are (the user, same day: Size changed the depth too; now it scales the
// lengths alone): the Depth factor that gives the same depths at the new size, within the slider's range.
export const depthForSize = (b, size) => Math.min(DEPTH_RANGE[1], Math.max(depthMin(b.type, size), (b.depth || 1) * (b.size || 1) / size));

// A block's Size (the user, 2026-11-22: reefs for big swells): every length and depth x 1 / 1.5 / 2.5 about its anchor, slopes
// unchanged. Waves scale the same way (Froude: a wave and a reef both 2.5x bigger break alike), so a reef that breaks a 5 ft
// swell well breaks a ~13 ft swell the same way at 2.5x. (Depth still scales the depths alone.) (2026-11-28, the user: Size
// no longer changes the depths: the builder sets the Depth factor to keep them, depthForSize, so it scales the lengths.)
export const SIZES = [[1, '1x'], [1.5, '1.5x'], [2.5, '2.5x']];
// What's behind a Peak or an Arm (plan step 8, stacked reefs; the user, 2026-11-22): a reef flat (as always: the reef top runs
// on ~150 m behind its edge and broken waves die across it) or a lagoon (the reef is a narrow ridge falling back into the
// bay's floor behind its crest, so the broken waves can reform over the deep water and break again on a reef or a bar inside).
export const BACKS = [['flat', 'Reef flat'], ['lagoon', 'Lagoon']];
// What's in front of a Peak or an Arm (the user, 2026-11-28): the floor, as always, or deep water down to a depth (m): its
// face carries on down to it, so a ledge keeps its height wherever it is and a big swell's sets reach the wall (reef.js
// frontAt). Shown in feet.
export const FRONTS = [[0, 'Floor'], [6, '20 ft'], [10, '33 ft'], [15, '50 ft']];
export const blockLength = (b) => (b.length ?? (b.type === 'ledge' ? 100 : 0)) * (b.size || 1); // (an arm's / ledge's / ridge's ... length on the reef)
export function blockComponents(b) {
  const rad = (d) => d * Math.PI / 180, z = b.size || 1, f = (b.depth || 1) * z; // (z: size, every length and depth; f: depths)
  switch (b.type) {
    // (Slope: the hollowness dial, as the arms'. A lagoon behind: the reef's top runs 20 m behind its edge (an arm's: the width
    // of its slope up to the top, plus 10 m), then falls to the floor over its 40 m fade)
    case 'peak': return [{ type: 'focus', apex: [b.x, b.y], width_m: 220 * z, tip_radius_m: 20 * z, fade_m: 40 * z, convexity: 0.667, ...(b.angleR != null || b.angleL != null ? { flank_deg: [b.angleR ?? 45, b.angleL ?? 45] } : {}), depth_m: 3.0 * f, gradient: slopeName(b.slope), ...(b.back === 'lagoon' ? { back_m: 20 * z } : {}), ...(b.front > 0 ? { front_m: b.front } : {}) }];
    case 'arm': return [{ type: 'wedge', start: [b.x, b.y], side: b.side, length_m: b.length * z, width_m: 200 * z, back_m: b.back === 'lagoon' ? 2 * f / slopeOf(slopeName(b.slope)) + 10 * z : 150 * z, fade_m: 40 * z, gradient: slopeName(b.slope), angle_to_swell_deg: b.angle, depth_m: 3.0 * f, top_depth_m: 1.0 * f, ...(b.front > 0 ? { front_m: b.front } : {}) }];
    case 'ridge': {
      const ux = Math.cos(rad(b.rot)), uy = Math.sin(rad(b.rot)), h = b.length * z / 2;
      return [{ type: 'ridge', points: [[b.x - ux * h, b.y - uy * h], [b.x + ux * h, b.y + uy * h]], depth_m: 2.6 * f, width_m: 35 * z }]; // (2.6 m crest, a little shallower than the arm's 3 m toe: a section the curl still makes; 1.8 m closed out)
    }
    case 'pinnacle': return [{ type: 'pinnacle', center: [b.x, b.y], radius_m: 38 * z, depth_m: 2.2 * f }];
    case 'ledge': return [{ type: 'ledge', start: [b.x, b.y], side: b.side, length_m: 100 * z, angle_to_swell_deg: b.angle, depth_m: 1.6 * f, step_m: 8.0 * f, face: '1:1', gradient: '1:15', /* (a true ledge, the user, 2026-11-24, after Teahupoo: deep water, then a near-vertical wall; was a 4 m step on a 1:3 face) */ width_m: 40 * z, back_m: 40 * z, fade_m: 40 * z }];
    case 'sandbar': {
      const ux = Math.cos(rad(b.rot)), uy = Math.sin(rad(b.rot)), h = b.length * z / 2;
      return [{ type: 'bar', points: [[b.x - ux * h, b.y - uy * h], [b.x + ux * h, b.y + uy * h]], depth_m: b.crest * z, slope: '1:40' }];
    }
    case 'channel': {
      const ux = Math.cos(rad(b.rot)), uy = Math.sin(rad(b.rot)), h = b.length * z / 2;
      return [{ type: 'channel', points: [[b.x - ux * h, b.y - uy * h], [b.x + ux * h, b.y + uy * h]], depth_m: 9 * f, width_m: 40 * z, fade_m: 20 * z }];
    }
  }
  return [];
}

// The direction of an arm's line as a ridge/channel `rot` (degrees from straight in, 0-180), and the nearest arm whose
// line passes within `near` m of (x, y), with that spot on it: ridges snap onto arms, lined up with them.
// A peak's angle on a side (-1 right, +1 left): its flank's, as an arm's (45 deg unless set: the shape it always had).
export const peakAngle = (p, side) => (side < 0 ? p.angleR : p.angleL) ?? 45;
// Arms and ledges on a peak (starting at its apex) and the peak's flank on their side match (the user, 2026-11-28: they
// snap/match when linked): `from` the piece that changed, the rest follow it.
export function linkAngles(blocks, from) {
  const on = (q, p) => (q.type === 'arm' || q.type === 'ledge') && q.x === p.x && q.y === p.y;
  if (from.type === 'peak') { for (const q of blocks) if (on(q, from)) q.angle = peakAngle(from, q.side); return; }
  if (from.type !== 'arm' && from.type !== 'ledge') return;
  const pk = blocks.find((p) => p.type === 'peak' && on(from, p));
  if (!pk) return;
  pk[from.side < 0 ? 'angleR' : 'angleL'] = from.angle;
  for (const q of blocks) if (q !== from && q.side === from.side && on(q, pk)) q.angle = from.angle;
}
export const armRot = (a) => ((Math.atan2(a.side * Math.cos(a.angle * Math.PI / 180), Math.sin(a.angle * Math.PI / 180)) * 180 / Math.PI) + 180) % 180;
export function nearestArm(blocks, x, y, near = 35) {
  let best = null;
  for (const a of blocks) {
    if (a.type !== 'arm') continue;
    const r = a.angle * Math.PI / 180, tx = Math.sin(r), ty = a.side * Math.cos(r);
    const L = blockLength(a), s = Math.min(L - 30, Math.max(30, (x - a.x) * tx + (y - a.y) * ty));
    const qx = a.x + tx * s, qy = a.y + ty * s, d = Math.hypot(x - qx, y - qy);
    if (d < near && (!best || d < best.d)) best = { arm: a, d, x: qx, y: qy };
  }
  return best;
}

// Reef edges (the user, 2026-11-24: allow more sudden changes, like a lot of reefs): 'soft' fades every piece in over its own
// `fade_m` (40 m for most, channels 20 m); 'sharp' over a quarter of that (10 m; channels 8), so a ridge, a pinnacle or a ledge
// starts suddenly and the wave changes suddenly there. The builder defaults to sharp (ui.js); called without it (the tests, the
// survey, Dynamic's checks against FUNWAVE) it's soft, as before.
export const EDGE_FADE = { soft: { piece: 1, channel: 1 }, sharp: { piece: 0.25, channel: 0.4 } };
// Sharp is sharp at any Size (the user, 2026-11-28: a 2.5x peak still came out rounded and soft on Sharp): its edge fade
// isn't scaled up with the block (a 2.5x block's was 25 m, not 10), and a peak's tip is a point (5 m), not a 20 m round
// that Size made 50.
export const SHARP_TIP_M = 5;
export const reefComponents = (blocks, deep = false, edges = 'soft') => {
  const k = EDGE_FADE[edges] || EDGE_FADE.soft;
  const comps = blocks.flatMap((b) => blockComponents(b).map((c) => (k === EDGE_FADE.soft ? c : { ...c, z: b.size || 1 })));
  if (k !== EDGE_FADE.soft) for (const c of comps) {
    c.fade_m = c.type === 'channel' ? (c.fade_m ?? 20) / c.z * k.channel : (c.fade_m ?? 40) / c.z * k.piece;
    if (c.type === 'focus') c.tip_radius_m = SHARP_TIP_M;
    delete c.z;
  }
  return [...(deep === 'mid' ? FLOOR_MID : deep ? FLOOR_DEEP : FLOOR), ...comps]; // (deep: true, false or 'mid', reef.js offshoreOf)
};

let nextId = 1;
export function newBlock(type, x, y) {
  const b = { id: nextId++, type, x, y };
  if (type === 'arm') Object.assign(b, { side: -1, angle: 45, length: 212, slope: '1:10' });
  if (type === 'ledge') Object.assign(b, { side: -1, angle: 45 });
  if (type === 'ridge') Object.assign(b, { rot: 135, length: 80 });
  if (type === 'channel') Object.assign(b, { rot: 0, length: 220 });
  if (type === 'sandbar') Object.assign(b, { rot: 0, length: 160, crest: 1.5 }); // (pointing out to sea: an A-frame)
  return b;
}

// Dynamic's reef as blocks (the start: a working wave to change, not an empty bay).
export function dynamicPreset() {
  const p = newBlock('peak', 860, 520);
  const r = newBlock('arm', 860, 520), l = newBlock('arm', 860, 520); l.side = 1;
  return [p, r, l];
}

// A beach break (plan step 6): one sandbar pointing out to sea on a medium (1:20) beach, an A-frame; a 12 s swell suits it.
export function beachPreset() { return [newBlock('sandbar', 1040, 520)]; }
// Stacked reefs (plan step 8): an outer reef (1.5x, deep) with a lagoon behind it and a smaller reef inside; a ~10 ft 15 s
// swell breaks outside, reforms over the lagoon and breaks again on the inside reef.
export function stackedPreset() {
  const outer = [newBlock('peak', 760, 520), newBlock('arm', 760, 520), Object.assign(newBlock('arm', 760, 520), { side: 1 })];
  for (const b of outer) Object.assign(b, { size: 1.5, depth: 1.8, back: 'lagoon' });
  return [...outer, newBlock('peak', 1000, 520), newBlock('arm', 1000, 520), Object.assign(newBlock('arm', 1000, 520), { side: 1 })];
}
// Pipeline (the user, 2026-11-23: the Pipe wave on Pipeline's real reef, first, second and third reef). Laid out from the 2013
// USACE lidar (research/pipeline-reef: the reef frame, x' = 1250 - metres offshore, y' along the beach, + toward the NE,
// where the Pipe left runs) and the usual figures (First Reef ~60 m out in 1-3 m, Second ~130 m out in 4.5-6 m, Third
// ~300 m out in 9-12 m). First Reef: a steep (1:6) peak 80 m out, its top ~2.4 m down, a left arm (Pipe) and a right
// (Backdoor). Second and Third: broad rounded peaks (Size 1.5x / 2.5x, 5.4 m and 6.75 m down at their apex, against the
// lidar's ~4.5 and ~9 m tops: Third Reef a little shallow so 15 ft breaks out there first) falling back behind (Behind: lagoon), as the lidar's stepped shelf. A channel off the SW side, where the
// swell comes from, is the lidar's deep slot (13-15 m) beside the outer reef: it lenses the swell onto the peak and down the
// left (research/pipeline-reef lens.mjs: without the outer reefs and the channel, First Reef doesn't make a wave at all, the
// shelf closes out). The deep floor (~2.75 m + 1:40 offshore) is close to the lidar's own (2.5 m at 60 m, 8.3 at 200, 10.5
// at 300), on a steep (1:12) beach. Layout from a search over these knobs (research/pipeline-reef sweep.mjs). In the
// builder's model, at 15-16 s from the WNW (dir -10): 5-8 ft breaks on First Reef (barrelling left 120-140 m, peel 24-34
// deg, ridden in Pipe's barrel shapes at ~20-23 mph, and a Backdoor right), 10-11 ft on Second Reef (a barrelling left
// 160-190 m), 15 ft breaks first out on Third Reef (steep, mostly closing out); in between it's a mess, as it is there, and a
// more northerly swell (dir -5) turns First Reef into Backdoor. Smaller than the game's Pipe (~8 m faces): on the real reef
// a wave that big breaks out on the outer reefs (test/pipeline.mjs).
// 2026-12-01 (the user: Pipe as a built wave, building on this): refitted in the builder's current model (sharp reef edges, the
// coast's floor), against aerial imagery and photos too (research/pipeline-reef: aerial/, photos/, sweep3.mjs). First Reef moved
// ~100 m SW, onto the lidar's spurs and Wikipedia's Pipeline (21.664 N 158.054 W): a peak 90 m out (top ~2.1 m), its left arm a
// 1:1 ledge (Pipe's: the wave jacks up off deep water onto it) and a 1:10 right (Backdoor); Second Reef (1.5x, top 5.4 m, 140 m
// out) and Third (2.5x, top ~8-9 m, 280 m out) at the lidar's depths; a steep (1:6) beach with deep water off it, no channel. (The
// floor beside the reefs sits ~3-5 m deeper than the lidar's shelf: on the lidar's own shelf the left was a 170 m pitching wall that
// never quite tubed, or a 50 m tube; the deep water in front is what jacks First Reef into Pipe's barrel in this model.) On a classic
// day (1.8 m 17 s, straight in from the NW): a ~130 m left in the barrel shapes the whole way at ~17-21 mph, then a slower inside
// (Pipe), and a ~100 m right (Backdoor), off a peak ~100 m out; more westerly, Pipe alone; more northerly, an A-frame with Backdoor
// as long as Pipe; bigger, it breaks further out (test/pipeline.mjs).
export const PIPELINE = {
  coast: { face: 6, deep: true },
  swell: { H: 2.1, T: 17, dir: -3 }, // (a classic First Reef day: a long-period NW swell; 2026-12-09, the user: a foot bigger, was 1.8 m)
  reefs: [
    // { x' of the peak's apex, y', size, depth, slope (the peak's), left arm { angle, length, slope }, right arm, back }
    { x: 1160, y: 420, size: 1, depth: 0.7, slope: '1:5', left: { angle: 45, length: 223, slope: '1:1' }, right: { angle: 60, length: 212, slope: '1:10' } },
    { x: 1110, y: 540, size: 1.5, depth: 1.2, back: 'lagoon' },
    { x: 970, y: 540, size: 2.5, depth: 1.2, back: 'lagoon' },
  ],
  // (2026-12-02, the user: Pipe's last section isn't a closeout but an epic barrel that spits, then the wave fades to a smaller
  // shoulder off the beach (the Surfline "essence of Pipeline" sequence). The left ran into the shorebreak ~15 m off the beach and
  // closed out there. A channel where it ends (deep water inside) lets it back off ~42 m out, barrelling to the end with no closeout;
  // First Reef as it was (its left arm 223 m, was 212). research/pipeline-reef/inside: a search over the arm, the channel and an
  // inside ridge, scored on the end and on Pipe's rules (test/pipeline.mjs). Shorter for it: the ride ~88 m on the reef (was ~128).)
  extra: [{ type: 'channel', x: 1225, y: 515, rot: 150, length: 184 }],
};
export function pipelinePreset(P = PIPELINE) {
  const extra = (P.extra || []).map((e) => Object.assign(newBlock(e.type, e.x, e.y), e));
  return extra.concat(P.reefs.flatMap((r) => {
    const common = { size: r.size, depth: r.depth, ...(r.back ? { back: r.back } : {}) };
    const arms = [[1, r.left], [-1, r.right]].filter(([, a]) => a).map(([side, a]) => Object.assign(newBlock('arm', r.x, r.y), { side, ...a }, common));
    return [Object.assign(newBlock('peak', r.x, r.y), common, r.slope ? { slope: r.slope } : {}), ...arms];
  }));
}

// Haleiwa (the user, 2026-11-29: a Haleiwa wave, with a reef behind it so you can see what drives it). Laid out from the 2013
// USACE lidar (research/haleiwa: the reef frame, origin on Ali'i Beach's waterline at 21.5937 N 158.1095 W, x' = 1250 - metres
// offshore along bearing 330, y' = 520 + metres along the beach, + toward the harbor) and the usual descriptions (a rough,
// V-shaped reef, the peak ~300 yards out, a right racing down the reef in thick sections to a shallow inside closeout, the
// Toilet Bowl; the harbor channel on one side, a narrow channel on the other). The lidar shows a tongue of reef 2-5 m deep
// between a deep channel to its west (8-12 m) and the harbor trough (12-16 m), shallowing toward the beach. In the builder's
// model the raw lidar breaks in scattered crumbly pieces (its shape is buried in reef texture, as Pipeline's was), so it's
// built from blocks fitted to it and tuned by a search (research/haleiwa search.mjs) for a long, makeable right with crumbly,
// steep and pitching stretches along it: a peak on the tongue 320 m out (a 60 deg right arm, 280 m, 1:10; a short left), a
// pinnacle on the arm 200 m in (the Toilet Bowl, 140 m out), the two channels as Channel blocks at the lidar's depths (~10 m
// west, ~14 m the harbor's), deep water offshore and a gentle beach. In the model on the preset's swell (2.2 m, 15 s, straight
// onto the reef): a hollow takeoff, a fast section, ~120 m of pitching wall at 11-20 mph, a softer, crumbly stretch, then the
// inside closing out at once over the bowl (~220 m in all). 1.5 m: ~160 m, closing out the same way; 3 m: the right shortens
// to ~80 m and a left off the peak takes over. The model's right wants the swell straight onto the reef (NNW-NW here); surf
// guides call WNW-W best (a more westerly swell turns it into a left here): an open question.
export const HALEIWA = {
  coast: { face: 35, deep: true },
  swell: { H: 2.2, T: 15, dir: 0 },
  peak: { x: 930, y: 640, depth: 0.8, slope: '1:10', right: { angle: 60, length: 280, slope: '1:10' }, left: { angle: 45, length: 150, slope: '1:10' } },
  extra: [
    { type: 'pinnacle', x: 1103, y: 540, depth: 0.7 }, // (the Toilet Bowl: on the right arm's line, 200 m from the peak)
    { type: 'channel', x: 950, y: 345, rot: 166, length: 240, size: 2.5, depth: 0.45 }, // (the narrow channel to the west, ~10 m)
    { type: 'channel', x: 750, y: 870, rot: 14, length: 330, size: 2.5, depth: 0.62 }, // (the harbor channel, ~14 m)
  ],
};
export function haleiwaPreset(P = HALEIWA) {
  const k = P.peak, common = { depth: k.depth };
  const pk = Object.assign(newBlock('peak', k.x, k.y), common, { slope: k.slope, angleR: k.right.angle, angleL: k.left.angle });
  const arms = [[-1, k.right], [1, k.left]].map(([side, a]) => Object.assign(newBlock('arm', k.x, k.y), { side, ...a }, common));
  return [pk, ...arms, ...P.extra.map((e) => Object.assign(newBlock(e.type, e.x, e.y), e))];
}

// Raglan (the user, 2026-12-01: back the game's Raglan with a builder coast; then: make it realistic to the real wave, from
// photos of how it breaks the whole way). Laid out from aerial imagery (research/raglan: Esri World Imagery, the coast traced
// from Indicators past Manu Bay point): the frame along bearing 40 (y' + toward the NE, the way the left peels), x' toward the
// shore (bearing 130), the map from just east of Whale Bay to Manu Bay point (y' ~880), the bay beyond it. The coast sits ~30 deg
// across the map, out to sea toward Whale Bay; the swell in the photos travels ~90-105 deg near shore (from the W): Direction
// -40 here, crests ~70 deg to the coast. No reef blocks: Raglan breaks on its boulder bank, which hugs the shore (the photos:
// the whitewater lines the rocks, the walls break ~100-150 m out), so the coast is the reef: Steep (1:12) to 5 m, a gentle
// shelf beyond. On a good groundswell (3 m, 16 s) it peels ~800 m from Whale Bay to Manu Bay point, as Manu "reels across the
// whole bay": ~19 mph on the takeoff wall, standing up and running ~21 mph through the middle, softening into a crumbly
// ~18 mph inside as it wraps into the point; curl ~1.6x the wave's speed, fast sections ~12% of it (test/raglan.mjs). (The
// first preset, dd4daa9, put two broad Arms ~200 m offshore: an even wave, but breaking across the bays, not on the rocks.)
export const RAGLAN = {
  coast: { face: 12, deep: false, pts: [[451, -90], [498, 40], [690, 184], [822, 368], [911, 552], [1066, 736], [1143, 856], [1573, 1000], [1792, 1130]] },
  swell: { H: 3, T: 16, dir: -40 },
};
export const raglanPreset = () => []; // (no blocks: the coast's boulder bank is the reef)

// Queens (the user, 2026-12-01: Queens backed by the builder, as Raglan). Laid out from the 2013 USACE lidar of Waikiki
// (research/queens: tiles 4QFJ1950-2353; frame origin on the waterline off Kuhio Beach, 21.2744 N 157.8263 W, offshore bearing 215,
// a + toward Canoes (NW), - toward the Kuhio wall and the Kapahulu groin (SE); x' = 1250 - n, y' = 520 + a) and the aerial
// imagery: a shallow (~2 m) patch of reef ~330 m off the beach, where the surfers sit in the photo, falling away to 3-4 m
// seaward, a deeper (3-5 m) pocket toward the wall, an inside reef flat (1-2 m) toward the beach. The guides: a peak with a short,
// shouldering left and a longer, soft but bowly right that pushes, backs off, then builds over the inside reef and runs fast
// down the line; best on a S-SW swell, waist to head high. The raw lidar breaks in scattered pieces in this model (as Haleiwa's),
// so it's blocks fitted to it, tuned by a search (research/queens search.mjs, scored across the swell's direction 10 deg either
// way): a peak on the patch (1:10, its top ~2.4 m down) with a long, gentle (1:18) 60 deg right arm and a short left, the beach
// traced from the photo, a flat (1:67) shore. On 1.15 m 15 s straight in (SW): a ~190 m right from a bowly takeoff (~7 mph) over a
// soft wall at 10-12 mph to a fast, crumbly inside (~16 mph), breakers ~1.6 m shrinking to ~0.8, and a ~60 m left; smaller waves
// reform on the inside reef by the wall (test/queens-reef.mjs).
export const QUEENS = {
  coast: { face: 67, pts: [[1050, -90], [1070, 40], [1110, 184], [1170, 368], [1210, 552], [1210, 736], [1200, 856], [1180, 1000], [1160, 1130]] },
  swell: { H: 1.15, T: 15, dir: 0 }, // (2026-12-10, the user: 15% bigger, was 1 m; at 1.2 m and up the wall breaks in sections)
  peak: { x: 910, y: 600, depth: 0.8, slope: '1:10', right: { angle: 60, length: 280, slope: '1:18' }, left: { angle: 60, length: 100, slope: '1:10' } },
  extra: [{ type: 'pinnacle', x: 1010, y: 420, depth: 0.6 }], // (a bommie on the inside reef, toward the wall)
};
// Tunas (the user, 2026-12-10: a South Shore of Oahu break off Hawaii Kai, a bit toward Diamond Head; "a really heavy ledge wave
// ... from deep up onto a shallow reef shelf with a really big, heavy barrel initially that runs for a while and then backs off into
// still a barrel, but a slower shoulder barrel where you can do snaps ..., then ends up tapering off into a shoulder" that closes out
// in a section; ~150 m; "breaks really far offshore ... a big shallow lagoon area inside"; a right, ~6 ft, then 8 ft). Not in the surf guides,
// so laid out from the 2013 USACE lidar of Maunalua Bay (research/tunas: tiles 4QFJ2549-3253; frame x' = 1250 - metres offshore,
// y' = 520 + metres along the shore, + toward Diamond Head (W), a right peeling toward Hawaii Kai (E)): a reef flat ~0.5-1 m deep
// out to 550-750 m, its edge falling ~1:30 to 10 m 850-1000 m out. Smoothed, the lidar's edge is no ledge (as at Pipeline, the
// ledge isn't in it), so blocks on its layout, tuned by a search (research/tunas search.mjs) for the user's description: the coast
// a lagoon (its face only 1.2 m deep, out to 650 m, then deep water off it, reef.js coastDepth's faceDepth); a peak 150 m past the
// lagoon's edge, 800 m out (a 1:1 ledge of a peak); a Ledge off it to the right, 45 deg, 1.5x (the heavy barrel: deep water up onto
// the shelf); an Arm on from the ledge's end, 60 deg, 150 m, 1:18 (the slower barrel and the shoulder). On 1.5 m 15 s from the S
// (10 deg toward the SW): a ~150 m right, barrelling hard (~19 mph) for ~70 m, a slower barrel (~16 mph) to ~110 m, then the
// shoulder tapering into a closing section; ~2.3 m breakers; a short (~20 m) left. Holds at 1.3-1.8 m, 14-16 s, 0-20 deg.
export const TUNAS = {
  coast: { face: 650 / 1.2, faceDepth: 1.2, deep: true },
  swell: { H: 1.5, T: 15, dir: 10 },
  peak: { x: 450, y: 620, depth: 1, slope: '1:1' },
  ledge: { angle: 45, depth: 0.5, size: 1.5 },
  arm: { angle: 60, length: 150, slope: '1:18', depth: 1.4 },
};
export function tunasPreset(P = TUNAS) {
  const k = P.peak, L = P.ledge, r = L.angle * Math.PI / 180, len = 100 * L.size; // (the arm starts where the ledge ends: blockLength)
  return [Object.assign(newBlock('peak', k.x, k.y), { depth: k.depth, slope: k.slope, angleR: L.angle, angleL: 60 }),
    Object.assign(newBlock('ledge', k.x, k.y), { side: -1, angle: L.angle, depth: L.depth, size: L.size }),
    Object.assign(newBlock('arm', k.x + Math.sin(r) * len, k.y - Math.cos(r) * len), { side: -1, ...P.arm })];
}

// Hazards (the user, 2026-12-10: a wave at Montana de Oro, San Luis Obispo, by Hazard Canyon: "a big reef shelf that goes out, and
// there's a heavy right, but I want to model it off the left, ... a left reef break that doesn't really barrel, but kind of peels
// along the edge of this exposed reef all the way into the beach"). Laid out from the USGS CoNED topobathy of the Central Coast (2017,
// 1 m; research/hazards: frame origin on the waterline at the canyon's mouth, 35.2896 N 120.8846 W, offshore bearing 290, a + along
// the coast toward the NNE (bearing 20), the sand beach; x' = 1250 - n, y' = 520 + a; a left peels toward +a): a reef shelf 1-2 m
// deep out to ~150 m by the canyon, its edge falling to 4-5 m by 200 m; the sand beach north of it (~1:50); deeper broken rocky reef
// to the south, where the heavy right runs. Blocks fitted to it, tuned by a search (research/hazards search.mjs): a peak off the
// canyon (1:10, its top ~1.5 m down) and a long left Arm (60 deg, 280 m, 1:10) along the shelf's edge into the beach, a 1:35 shore
// with the mid offshore water. On 2 m 14 s from the W (10 deg south of straight in): a ~250 m left, pitching, not barrelling, at
// ~16 mph, shrinking from ~3 m to ~1.5 m as it peels in to ~110 m off the beach; a ~120 m right off the same peak. A more northerly
// swell sections the left (the right's swell); 2-2.5 m and 12-14 s keep it clean.
export const HAZARDS = {
  coast: { face: 35, mid: true },
  swell: { H: 2, T: 14, dir: -10 },
  peak: { x: 950, y: 470, depth: 0.5, slope: '1:10', angleL: 60, angleR: 60 },
  left: { angle: 60, length: 280, slope: '1:10', depth: 0.5 },
};
export function hazardsPreset(P = HAZARDS) {
  const k = P.peak;
  return [Object.assign(newBlock('peak', k.x, k.y), { depth: k.depth, slope: k.slope, angleL: k.angleL, angleR: k.angleR }),
    Object.assign(newBlock('arm', k.x, k.y), { side: 1, ...P.left })];
}

export function queensPreset(P = QUEENS) {
  const k = P.peak, common = { depth: k.depth };
  const pk = Object.assign(newBlock('peak', k.x, k.y), common, { slope: k.slope, angleR: k.right.angle, angleL: k.left.angle });
  const arms = [[-1, k.right], [1, k.left]].map(([side, a]) => Object.assign(newBlock('arm', k.x, k.y), { side, ...a }, common));
  return [pk, ...arms, ...P.extra.map((e) => Object.assign(newBlock(e.type, e.x, e.y), e))];
}
