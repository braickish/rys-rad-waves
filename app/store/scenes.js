// The App Store screenshots (app/store/listing.md): caption, subline, and the game frame each uses, from app/store/raw/
// (picked from `node app/store/capture.mjs raw ...`; git ignores them, being .png). focus: which part of a frame shows
// when the frame is cropped to fit under the caption (CSS object-position).
export const SCENES = [
  { caption: 'Surf real waves', sub: 'Built from maps of the real reefs', iphone: 'iphone-pipe', ipad: 'ipad-pipe' },
  { caption: 'Snap off the top', sub: 'Snaps, floaters, re-entries and airs', iphone: 'iphone-raglan', ipad: 'ipad-raglan' },
  { caption: 'Compete in heats', sub: 'A panel of judges scores every wave', iphone: 'iphone-heat', ipad: 'ipad-heat' },
  { caption: 'Build a break', sub: 'Reef blocks and swell, then surf it', iphone: 'iphone-builder', ipad: 'ipad-builder' },
  { caption: 'Longboard Queens', sub: 'A small, peeling right in Waikiki', iphone: 'iphone-queens', ipad: 'ipad-queens' },
  { caption: 'Heavy ledges too', sub: 'Pipe, Haleiwa, Tunas and Hazards', iphone: 'iphone-tunas', ipad: 'ipad-tunas' },
];
