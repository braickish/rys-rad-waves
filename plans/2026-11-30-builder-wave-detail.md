# Builder wave detail: finer data, sections with their own lips, the real wall ahead

Agreed with the user 2026-11-30. The builder works out far more about each spot than DROP IN sends: today the game gets one
point every 10 m (`peel`, `c`, `H`, `u`, `k`, `e`; loop.js `wavePayload`), with the height median-smoothed and how it breaks
averaged over +-20 m, then folded into one shape number `u`. Short features (a 20 m section that throws ahead) are smoothed
away, steepness can only change by switching shape set, every early section breaks with the same lip as the spot around it,
and the wall ahead of the curl is a made-up taper (wave.js `SHOULDER_*`), not the reef's.

Each step ends live on Pages, with its tests passing and the user trying it before the next. Rules throughout:
- Old links, saved breaks and replays (payload `v: 1`) ride exactly as before; the new data is `v: 2`.
- The builder's physics are untouched; this is about what it hands the game and how the game uses it.
- Fun (fun.js) works on the new payload as it does on the old.
- Each step that changes riding bumps `SIM_VERSION` (replay.js).
- The other waves (Raglan, Raglan+, Pipe, Queens, Trestles) unchanged.

## Spacing: 4 m, raw, smoothed in the game

4 m is the model's own resolution: rays run every 2 m, but the curl is built from 4 m strips of beach (rays.js `binM`), one
curl point per strip, which comes to 4-7 m apart along the break line (the closeouts test reef: median 6.8 m); the depth and
height grids are 4 m cells. 1-2 m would only interpolate the same points. The payload rides in the share link, saved breaks
and every replay, so it is packed: a fixed spacing `ds` and one array per field at fixed decimals, no per-point `s` or key
names. Measured on the closeouts test reef (a 700 m line): today's v1 link is 5.5 K characters; 15 fields every 2 m packed is
35 K, gzipped 4.3 K. So gzip it (CompressionStream; decoding is async, so readBuilt / boot wait for it), and v2 links come
out no longer than today's.
The builder sends values as the model makes them; the game smooths each field by what it needs (the curl's speed still over
20-40 m: rays wobble; height lightly; the early lead and shape close to raw). `profileAt` reads by index (fixed spacing)
instead of scanning the list, so 5x the points costs nothing per frame.

## 1. Finer, richer data; height and steepness from it

**1a done (2026-11-30, not yet pushed):** v2 payload every 4 m with `xi` and `st` per spot (loop.js `PAYLOAD_DS`); packed and
gzipped links (built-link.js, boot.js; 2.4 K characters for the 700 m test line vs 5.3 K for v1); profileAt by index; v1 links,
saved breaks and replays unchanged; Haleiwa's ride regenerated; SIM_VERSION 30. Dropped from the list after reading the
models: `th` (peel = c / tan of the angle already says it) and `hb` (both models break at a fixed height / depth, so H / hb
is constant). Tests: built-link.mjs, built-link-browser.mjs; built, fun, haleiwa, closeouts, phasetime, sectionride, endings,
builder, camera-pan pass (sections' one failure is older). What 4 m shows that 10 m hid: a section's lead builds over 92-124 m
(2.0 s at 92 m, where 10 m read 0.7 s at 90 m); sections flagged over their real extent; Haleiwa's plain wall 24 mph (the
median over more of it; was 32), 15-25 as ridden in Fun.
**1b done (2026-11-30):** the breaker a little taller on a steep bottom (loop.js `breakerK`, Weggel's breaker index:
Haleiwa x1.06-1.13, its H 2.31 -> 2.52 m); the face steeper or softer within its shape by xi against the shape's (wave.js
`leanAt`, narrower or wider across the wave, same height; Haleiwa Fun up to 9% softer / 11% steeper; none on a barrel), CPU
and GPU alike; SIM_VERSION 31; test/lean.mjs. The reef step's effect on the lip moves to step 2 (it picks the lip model).

Builder (loop.js, rays.js):
- Sample every 4 m. Per spot: `peel`, `c`, `H` (before the 5-point median), `e`, `k` as now, plus
  - `xi` (Iribarren, how hard it breaks) and `step` (the reef step) separately, not only folded into `u`;
  - `hb`: the depth it breaks in, so the breaker index `H / hb` (shallow for its size: a thicker, harder lip);
  - `th`: the angle the swell meets the break line at that spot (used in step 2).
- `u` is still sent (worked out as now) so the shape choice is unchanged.

Game (wave.js, waves/built.js):
- Read `v: 2` (unpack to the same profile the code uses now; `v: 1` untouched).
- First, with today's smoothing applied in the game: the same wave as now (test: built-wave rides match v1 within a small
  tolerance). Then loosen the height smoothing.
- Steepness within a shape set: the face steeper or softer by where `xi` sits inside its band (a crumbly wave near the wall
  end of its band is steeper than one at the bottom), and a heavier lip by the breaker index. Height: a small rise where it
  breaks shallow for its size (jacks up), within limits tuned on the user's breaks.
- Tests: test/built.mjs (v1 unchanged, v2 matches, steepness follows `xi`), payload size check, closeouts, phasetime.

## 2. Sections breaking ahead with their own lips

**Revised 2026-11-30 after step 1a:** with the profile every 4 m, a section's lead `e` already carries its outline along the line
(peaked or flat) and each spot breaks with its own shape `u`, so "a section with its own lip" is mostly there. The work left
here is the lip models.
**2a done (2026-11-30): face lips** (wave.js faceLipAt; test/face-lips.mjs; SIM_VERSION 32): patches held to the reef, a
quarter to half way down the face, 1.5-6.5 m ahead of the curl, 4-10 m wide, scalloped and dripping edge, lace below; a check to
ride through.
**2b (2026-11-30, the user):** feathering taken out ("lets take out the earlier feathering across the lip ... and keep improving
this approach"); face lips keep coming down the face to the bottom and build as they go ("water doesn't just stop like that ... it
doesn't thin as it goes since the water keeps building"). Also the end of Haleiwa: no stop and lurch past the stretch's end
(test/built-end.mjs). SIM_VERSION 33. Then the water under a face lip bulges out 3-6 inches and is ridden as drawn ("even 4-6 inches
of bulge under that white water"; wave.js faceLipBulge in surface and slice, the same formula in the shader), SIM_VERSION 34. The curtain needs nothing of its own (a stretch with a flat lead breaks at once, white the
full height, checked on the builder test's pinnacle); the reef step already picks the heaviest lip (the ledge shape).

Builder: find each stretch that breaks ahead (`e` over the threshold) and describe it: where it starts and ends, its
lead, the shape of its lead along the line (peaked in the middle: a peak that throws and opens both ways; flat and wide:
a closeout), how square the swell hits it (`th`: square closes out, angled throws), and its own shape (`u` there). Sent
as a short `sections` list in the payload.

Game: built waves use the lip outlines the ocean waves already have (phaseAt SECTIONS: `throw` a peaked lip, `closeout`
flat-topped) for these, each with its own shape set, so a section ahead can pitch harder or softer than the wall around it
and break progressively along its width rather than all at once. The section warning and camera pan (sectionAhead) read the
same list.

More lip models (the user, 2026-11-30, with Haleiwa reference photos in research/reference-images-dl/haleiwa/): today every
lip throws from the crest. At Haleiwa, many small pieces break from partway down the face, half or a quarter of the way down,
a metre or two ahead of the curl: the lower face pitches over on its own while the crest above it carries on. Add lip models
alongside the crest lip:
From the photos (braickish/reference-images `haleiwa-section-1..5.jpg`):
- **Crest lip** (today's, by shape set).
- **Curtain** (section-3): the crest pitches all along a 10-20 m stretch at once, the whitewater falling the whole height of the
  face; the edge where it meets the open wall is near vertical.
- **Feathering crest** (section-4, the top of section-2): a thin white line crumbling along the very top, running ahead of the
  curl, the face below still clean; it neither pitches nor stops you.
- **Face lip** (section-1, section-5): the upper face breaks out over a band that hangs a quarter to half way down the face,
  with a ragged, scalloped lower edge and dark open water below it; a few metres along the line, 1-2 m ahead of the curl,
  often several side by side. Drawn and ridden (part of the wave you ride, as phaseAt is): riding into one is a bump or a
  check, not a wipeout, unless it is big.
- **Lace on the face** (section-2, section-4, section-5): after a face lip, its foam spreads down the lower face as a lacy
  band and drifts behind; looks only.
- (also in every photo: spray blown back off the crest by an offshore wind; a visual, separate from the lips.)
A section (above) or a stretch of wall picks a model and its parameters (where on the face it starts, how big, how far ahead,
how often). The 4 m data can't resolve a 1-2 m piece of reef, so these come from the reef's character at that spot (how hard
it breaks, the breaker index, how uneven the bottom is over the last few strips) as a rate and size, placed by a seeded
random so a replay is the same wave.

Tests: test/sections.mjs and closeouts with a built break that has a throwing peak and one that closes out flat; the
rider can make the throw and can't make the closeout without going around.

## 3. The real wall ahead, from the height model

**3a done (2026-11-30):** the height (rays.js APPROACH, payload a0-a4, wave.js approachRatio; test/shoulder-height.mjs;
SIM_VERSION 35). Haleiwa's wall 160 m ahead ~2.2 m (the taper's 0.9 m), no steps (0.155 m/m), backing off past the stretch.
Capped at 0.92 of the breaker (the incoming wave on Haleiwa's inside stands up to 1.2x the breakers it makes there).
**3b done (2026-11-30):** the curve, from the rays' real crest at the curl's moment (rays.js CREST_AT, payload c0-c5; wave.js
updateBend / bendPoint, shaders.js bendP; test/shoulder-curve.mjs). Drawing only. Haleiwa wraps toward the shore 7-17 m by 200 m
ahead over most of the ride, out to sea near the end; drawn at about half the measured offset where it is large (limits: 26 deg,
120 m radius). The swell's direction at breaking alone (`th`) gave about half the real bend and the wrong way on most of
Haleiwa's ride; the crest snapshots needed only the rays still moving (a ray freezes where it breaks).

Builder (pewave.js / rays.js): for each spot, the unbroken wave's height on its way in, seaward of where it breaks (e.g. at
0, 10, 20, 40, 80 m before the break), from the height map `Hs`. Sent per spot as a few more columns.

Game: ahead of the curl, a spot's distance from breaking is the wave's speed x the time until the curl gets there, so the
wall ahead is drawn at the height the model says it has there, replacing the made-up `SHOULDER_NEAR / EASE / FROM / LEN`
taper in wallAheadPhase (kept for v1). The shoulder then rises and falls with the reef: tall over a ridge, falling away
into a channel.

**The shoulder's curve** (the user, 2026-11-30: from the barrel, the shoulder more curved or straighter as the swell bends).
Today the wave is a straight extrusion in plan (toWorld only mirrors a right). Refraction bends the crest: measured on Haleiwa's
right, the wave's heading turns ~10-15 deg over the 100 m ahead of the curl (the shoulder at 100 m ~8 m further in than a straight
wall, a gentle wrap); the closeouts test reef's arm turns ~40 deg near its end (a strong one). Over a channel it can bend the
other way, falling away seaward.
- Builder: the crest's shape ahead of the curl at the moment the curl is at each spot, from the rays' own wave front (rays.js
  already keeps crest lines every 5 s; take them at the curl's time instead), as the crest's heading per spot relative to the
  break line. This catches both refraction and shallow parts lagging; the heading at breaking alone (`th`) is the fallback.
- Game: a bend map from the wave's frame to the world, as toWorld mirrors a right: straight at the curl, turning by the crest's
  heading ahead and behind. Riding stays in the wave's frame, so the drawn and ridden wave still agree, and near the rider it
  is straight; the bend shows down the line. Distortion is small while the bend's radius is large against the wave's ~30 m
  depth (Haleiwa's ~600 m); tight bends are capped. Camera, foam, spray and the flats go through the same map.

Tests: the shoulder bends toward shore on Haleiwa (and as far as the rays say), stays straight on a straight reef, and the
rider's speeds and line are unchanged by it (a ride with and without the bend).

Tests: the wall ahead follows the height map on a test reef (tall over a ridge, low over the channel), no step anywhere
along it (the shoulder probe), camera-pan still keeps the surfer in view.
