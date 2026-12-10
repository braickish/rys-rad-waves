// All the waves. Add a wave by adding a file here.
import point from './raglan.js'; // (Raglan, from the builder's Raglan coast since 2026-12-01; the hand-built one, point.js, is the base the other waves build on)
import raglanPlus from './raglan-plus.js';
import handBuilt from './point.js';
import built from './built.js';
import reef from './pipe-reef.js'; // (Pipe from the builder's Pipeline reef since 2026-12-01; the hand-built one, reef.js, kept hidden)
import reefHand from './reef.js';
import queens from './queens-reef.js'; // (Queens from the builder's Queens reef since 2026-12-01; the hand-built one, queens.js, kept hidden)
import queensHand from './queens.js';
import trestles from './trestles.js';
import dynamic from './dynamic.js';
import haleiwa from './haleiwa.js';
import tunas from './tunas.js';
import hazards from './hazards.js';

// Every wave is its own design (no mirrored copies: a left is its own wave definition, `dir` says which way it
// peels in the world, and goofy/regular is the surfer's `stance`).
// On the list for now (the user, 2026-11-26): Raglan and Queens free, Pipe with the Wave Pass; Haleiwa listed 2026-12-01 (the
// user: "ready to be included in the list of breaks"), with the Wave Pass as Pipe (account.js FREE_WAVES).
// Tunas listed 2026-12-10 (the user: "available to everyone, but behind the paywall"), with the Wave Pass.
// Hazards listed 2026-12-10 too (the user: "one final wave to that front list"), with the Wave Pass as Tunas.
export const WAVES = [point, queens, reef, haleiwa, tunas, hazards];
// (hidden waves: not on the title screen's list, still reachable by ?wave=: `built` is the wave builder's DROP IN;
// Raglan+, Trestles and Dynamic are off the list for now, still in work)
// (raglanClassic: the hand-built Raglan, point.js, as it was on the list until 2026-12-01: kept by ?wave=raglanClassic to compare,
// and for the rider tests that script moves right from the drop, which a full built ride's slower Fun takeoff changes)
const raglanClassic = { ...handBuilt, id: 'raglanClassic', name: 'Raglan (hand-built)' };
const queensClassic = { ...queensHand, id: 'queensClassic', name: 'Queens (hand-built)' }; // (as raglanClassic)
const pipeClassic = { ...reefHand, id: 'pipeClassic', name: 'Pipe (hand-built)' }; // (as raglanClassic)
export const HIDDEN = [built, raglanPlus, trestles, dynamic, raglanClassic, queensClassic, pipeClassic];
export const waveById = (id) => WAVES.find((w) => w.id === id) || HIDDEN.find((w) => w.id === id)
  // older URLs: ?wave=crumble / ?wave=barrel, ?wave=queensR (Queens's name while it was tried next to the first one),
  // ?wave=peak (Dynamic's first name, Performance Peak)
  || { crumble: point, barrel: reef, queensR: queens, peak: dynamic }[id] || point;
