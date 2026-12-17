// The App Store screenshots (app/store/listing.md): caption, subline, and the game frame each uses, from app/store/raw/
// (picked from `node app/store/capture.mjs raw ...`; git ignores them, being .png). focus: which part of a frame shows
// when the frame is cropped to fit under the caption (CSS object-position).
export const SCENES = [
  { caption: 'Rad Waves', sub: 'Built from maps of the real reefs', iphone: 'iphone-pipe', ipad: 'ipad-pipe' },
  { caption: 'Realistic Moves', sub: 'Snaps, floaters, re-entries and airs', iphone: 'iphone-raglan', ipad: 'ipad-raglan' },
  { caption: 'Compete in heats', sub: 'A panel of judges scores every wave', iphone: 'iphone-heat', ipad: 'ipad-heat' },
  { caption: 'Build a break', sub: 'Reef blocks and swell, then surf it', iphone: 'iphone-builder', ipad: 'ipad-builder' },
  { caption: 'Walk the nose', sub: 'Hang ten on the longboard at Queens', iphone: 'iphone-hangten', ipad: 'ipad-hangten' },
  { caption: 'Barrels too', sub: 'Pull in deep at Pipe', iphone: 'iphone-barrel', ipad: 'ipad-barrel' },
];
