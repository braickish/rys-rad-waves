// The App Store previews' cut (app/store/preview.mjs cut): for each device, the parts in order, each a piece of a filmed clip
// (app/store/clips/<device>-<clip>.mp4, from / to in seconds: pick them off `preview.mjs sheet`) with its caption, then the end
// card. Apple takes 15-30 s in all (each dissolve, 0.3 s, overlaps two parts). The previews autoplay muted: the captions carry
// it. No prices or dates in them; the end card says some of it needs an in-app purchase (Apple asks for that).
const END = { h: "Ry's Rad Waves", p: 'Surf. Build a break. Compete.', s: 'Free to download. Some waves and features need an in-app purchase.', secs: 3 };
// (autopilot rides for now, 2026-12-21: `film iphone pipe=auto:reef:3 raglan=auto:point:4 haleiwa=auto:haleiwa:3 tunas=auto:tunas:3`;
// swap in the user's own rides, saved as replays)
const CLIPS = [
  { clip: 'haleiwa', from: 1.8, to: 5.0, h: 'Rad Waves', p: 'Built from maps of the real reefs' },
  { clip: 'raglan', from: 0.0, to: 4.0, h: 'Realistic Moves', p: 'Snaps, floaters, re-entries and airs' },
  { clip: 'tunas', from: 4.0, to: 8.2, h: 'Every Wave Different', p: 'Pipe, Raglan, Haleiwa, Queens and more' },
  { clip: 'pipe', from: 4.0, to: 6.6, h: 'Barrels Too', p: 'Pull in deep at Pipe' },
];
export const PREVIEWS = { iphone: { clips: CLIPS, end: END }, ipad: { clips: CLIPS, end: END } };
