import { createRenderer } from './renderer.js';
import { createRider, resetRider, stepRider, warmTubeLines, groundSpeed, frameAt, v3, TUNE, useWave, tubeDepth, airSpeedAt, bigAirSpeedAt, setBacksideSource, setLayback, setFlowBase, setRail, flatsFlow, waterFlowK, camScale, setBoards } from './rider.js';
import { newSwipe, moveSwipe } from './swipe.js';
import { boardOf, BOARD_CHOICES } from './boards.js';
import { shapeMike, speedoBox, inSpeedo, speedoColor } from './mike.js';
import { PEEL_SPEED, slice, verticalHits, WAVE, phaseAt, toWorld, toWorldP, toWorldV, bendPhi, updateBend, waveDir, stepRide, RIDE, SIZE, waveEnd, endCountdown, sectionAhead, spitNow, RIDGE } from './wave.js';
import { createRideLog, logStep, scoreRide, heatTotal, tubeMeter, RULES } from './judging.js';
// (the judging rules: a contest's own, fixed when it was made (boot.js, judging.js rulesFor); otherwise today's)
const judgeRules = () => window.__contestHeat?.rules ?? RULES;
import { WAVES } from './waves/index.js';
import { SEA, nextWave, stepSea, seedSea, goToWave } from './sea.js';
import { canMakeVideo, createVideo, shareVideo, saveVideo, VIDEO } from './video.js';
import { drawRideOverlay } from './recap-overlay.js';
import { createRecording, recordStep, finishRecording, encodeRecording, decodeRecording, createPlayer, playerStep, playerEnd } from './replay.js';
import { applyBuilt } from './waves/built.js';
import { JERSEYS, parseHeatParam, createHeat, stepHeat, canCatch, addWave, addRivalWave, checkOver, standings, judgeSeed, clockText, you as heatYou } from './heat.js';
import { connectLive } from './live-heat.js';
import { loadRecap, createRecapPlayer } from './recap-player.js';
import { perspective, lookAt, mul, invert } from './math.js';
import { BOARDS } from './mesh.js';
import { createPose, surferObjects, setBoardStyle, setSurferBody, setSurferStance, currentStanceOf } from './surfer.js';
import { PALETTE, cleanStyling, stylingKey, cleanBody, cleanStance } from './styling.js';
import { loadSkinnedGLB } from './glb.js';
import { createBody } from './body.js';
import { startAccountUI } from './account-ui.js';
import { cachedProfile, onPlan, waveLocked, onAccount, SALES_OPEN, currentUser, initAccount, describeAuthError } from './account.js';
import { codeForm } from './code-entry.js';
import { myBreaks } from './breaks.js';
import { openPaywall, startPaywall } from './paywall.js';
import { initLobby, leaveLobby, openLobby } from './lobby.js';
import { initContestList, refreshContests } from './contest-list.js';
import { startPerf } from './perf.js';
import { appReady, inApp, canShareFiles, shareFile } from './native.js';
import { startStore } from './store.js';

const params = new URLSearchParams(location.search);
// Competition judging (?judge; the user, 2026-11-22): every wave scored by a five-judge panel (judging.js), the score sheet
// after each one, the session a heat (best two waves).
// Heats (src/heat.js; accounts plan task 3): ?heat=10m (a timer) or ?heat=5w (a wave count), &bots=N rivals (3; 0-7):
// the waves come from the heat's seed in order, each judged; a WSL-style board at the top left; results at the end.
const HEAT_END = parseHeatParam(params.get('heat'));
const JUDGE = params.has('judge') || !!HEAT_END;
const heat = { scores: [], seen: new Set() }; // (the judges' memory: the session, or the heat in heat mode)
let H = null, heatCaughtAt = 0, boardKey = '', popTimer = 0;
// A live contest heat (accounts plan task 12): boot.js's window.__contestHeat; `live` is its connection (src/live-heat.js).
const LIVE = window.__contestHeat || null;
let live = null;
let rideLog = null;
// Crumbling wave by default; ?wave=barrel for the barreling one. Must be set
// before the renderer builds the wave mesh.
let savedWave = null;
try { savedWave = localStorage.getItem('rys-rad-waves-wave'); } catch {}
// The board you ride each wave on in free surf (the user, 2026-12-02: a longboard on any wave; src/boards.js): saved per wave,
// and in the address as ?board= when it isn't the wave's own (a physics setting: recordings keep it, replays reload with it).
// Never in a heat: contests ride each wave's own board. A replay rides only its recording's.
const BOARDS_KEY = 'rys-rad-waves-boards';
let boardChoice = {};
if (!HEAT_END && !params.has('replay')) try { boardChoice = JSON.parse(localStorage.getItem(BOARDS_KEY) || '{}') || {}; } catch {}
const firstWave = params.get('wave') || savedWave || 'point';
if (!HEAT_END && params.get('board')) boardChoice = { ...boardChoice, [firstWave]: params.get('board') };
setBoards(boardChoice);
useWave(firstWave);
setLayback(params.has('layback')); // (the layback snap, behind ?layback for now; a replay reloads with its recording's)
setRail(params.get('rail') !== '0'); // (rail drive, rider.js RAIL: on unless ?rail=0, the old physics for comparison; a replay reloads with its recording's)
setFlowBase(Number(params.get('flow')) || 0); // (?flow=0.55: built waves' water rushing up the face whatever its slope, on trial, rider.js FLOW_BASE; a replay reloads with its recording's)
// The surfer: the skinned MakeHuman body (body.js), the only body since 2026-11-18 (the parts surfer was dropped).
const BODY_FILES = { guy: 'assets/body/guy.glb', girl: 'assets/body/girl.glb', mike: 'assets/body/guy.glb' }; // (mike: ?mike, src/mike.js)
const bodies = {}; // which -> { body, loading }
// Colors per vertex (rgb + shine), painted from the bone each vertex follows and its rest-pose position: skin, and
// our own clothes and hair (no clothing or hair assets: the user's call to keep to MakeHuman's core assets and make
// the rest). The guy: boardshorts with a dark waistband, a short haircut. The girl: a teal long-sleeve rash guard
// with darker cuffs, floral bikini bottoms, long light-brown hair. The hairline and eyebrows go by each head's
// measured top and face (headStats).
function dominantBones(m) {
  const out = new Array(m.vertexCount);
  for (let v = 0; v < m.vertexCount; v++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) if (m.weights[v * 4 + k] > bw) { bw = m.weights[v * 4 + k]; best = m.joints[v * 4 + k]; }
    out[v] = m.boneNames[best];
  }
  return out;
}
function headStats(m, dom) {
  let top = -1e9, front = -1e9;
  for (let v = 0; v < m.vertexCount; v++) if (dom[v] === 'head') { top = Math.max(top, m.pos[v * 3 + 1]); front = Math.max(front, m.pos[v * 3 + 2]); }
  const capY = top - 0.065;
  let zMin = 1e9, zMax = -1e9, xMax = 0;
  for (let v = 0; v < m.vertexCount; v++) if (dom[v] === 'head' && Math.abs(m.pos[v * 3 + 1] - capY) < 0.015) {
    zMin = Math.min(zMin, m.pos[v * 3 + 2]); zMax = Math.max(zMax, m.pos[v * 3 + 2]); xMax = Math.max(xMax, Math.abs(m.pos[v * 3]));
  }
  // the back of the head, neck and upper back by depth below the top of the head (for long hair lying on it)
  const backAt = (d) => { let mz = 1e9; for (let v = 0; v < m.vertexCount; v++) if (Math.abs(m.pos[v * 3 + 1] - (top - d)) < 0.012 && Math.abs(m.pos[v * 3]) < 0.07) mz = Math.min(mz, m.pos[v * 3 + 2]); return mz; };
  return { top, front, capY, capZ: (zMin + zMax) / 2, capRx: xMax + 0.016, capRz: (zMax - zMin) / 2 + 0.003, backAt };
}
const BODY_LOOKS = {
  guy: { skin: [0.85, 0.56, 0.37, 0.35], hair: [0.3, 0.2, 0.12, 0.25] }, // (tanned, 2026-11-18, the user; the fill light keeps them easy to see)
  girl: { skin: [0.84, 0.55, 0.36, 0.35], // (more tan, 2026-11-18, the user)
    hair: [0.43, 0.29, 0.17, 0.25], hairMid: [0.48, 0.33, 0.2], hairHi: [0.56, 0.39, 0.24] }, // (long brown hair: hana-likeness.jpg, 2026-11-18)
};
BODY_LOOKS.mike = BODY_LOOKS.guy;
const WETSUIT = [0.045, 0.047, 0.055, 0.4];
const TOPPER = [0.06, 0.3, 0.32, 0.3]; // (a dark teal neoprene long-sleeve top: navy matched the blue boardshorts)
// The competition jersey (heats, the user 2026-11-24): a short-sleeve lycra jersey in the heat colour (short sleeves, not
// a vest: the user), over whatever the water calls for (trunks, top, short-sleeve, full suit or hood), from the shoulders
// to just over the waistband, with a darker hem, cuffs and neckline. jersey: '#rrggbb' or null.
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// style (task 16, a Pro member's: src/styling.js ids): the suit's colour (any wetsuit or top), and the trunks' (the guy's
// boardshorts; the girl's top and bottoms) colour and pattern.
function bodyColors(m, which, outfit, jersey = null, style = {}) {
  const shade = (rgb, k) => rgb.map((v) => Math.min(1, v * k));
  const SUIT = style.suit ? [...PALETTE[style.suit], 0.4] : null;
  const S0 = style.shorts && PALETTE[style.shorts], S = S0 && [...S0, 0.1];
  const S2 = S0 && [...(S0[0] + S0[1] + S0[2] < 1.2 ? shade(S0.map((v) => v + 0.35), 1) : shade(S0, 0.55)), 0.1], SW = [0.95, 0.95, 0.95, 0.1];
  // (the pattern on a piece of cloth at a point: stripes up and down, or a floral speckle)
  const cloth = (x, y, z) => !S ? null : style.pattern === 'stripes' ? (Math.sin(x * 90 + z * 40) > 0.35 ? S2 : S)
    : style.pattern === 'floral' ? ((f) => (f > 0.45 ? SW : f < -0.55 ? S2 : S))(Math.sin(x * 120 + 0.4) * Math.sin(y * 135 + 1.1) * Math.sin(z * 110)) : S;
  // (a black jersey vanished on a black wetsuit: dark ones go charcoal with light trim)
  const rgb = jersey && hexRgb(jersey), dark = rgb && rgb[0] + rgb[1] + rgb[2] < 0.45;
  const J = rgb && [...(dark ? [0.2, 0.2, 0.22] : rgb), 0.18], Jtrim = J && [...(dark ? [0.72, 0.72, 0.74] : J.slice(0, 3).map((v) => v * 0.55)), 0.18];
  const L = BODY_LOOKS[which], dom = dominantBones(m), hs = headStats(m, dom);
  const shorts = [0.22, 0.33, 0.5, 0.08], band = [0.08, 0.08, 0.1, 0.08];
  const topBlue = [0.6, 0.72, 0.93, 0.12], topLilac = [0.74, 0.68, 0.92, 0.12], topWhite = [0.94, 0.95, 0.98, 0.12];
  const sage = [0.6, 0.66, 0.52, 0.1], cream = [0.93, 0.91, 0.82, 0.1], brown = [0.44, 0.37, 0.27, 0.1];
  const cord = [0.28, 0.2, 0.16, 0.2], cuffBlack = [0.05, 0.05, 0.06, 0.15];
  const backSide = currentStanceOf() === 'regular' ? 'r' : 'l'; // (regular: left foot forward, so the leash is on the right ankle)
  const c = new Float32Array(m.vertexCount * 4);
  const kneeY = m.rest.calf_l.head[1], waistY = m.rest.spine_01.head[1] + 0.02, neckY = m.rest.neck_01.head[1];
  const hipY = m.rest.thigh_l.head[1];
  const SPEEDO = which === 'mike' ? speedoBox(m) : null; // (?mike: his pink Speedo, over everything, src/mike.js)
  for (let v = 0; v < m.vertexCount; v++) {
    const bone = dom[v], x = m.pos[v * 3], y = m.pos[v * 3 + 1], z = m.pos[v * 3 + 2];
    let col = L.skin;
    const hipBone = /^(pelvis|spine_01|thigh_[lr]|Root)$/.test(bone) || (bone.startsWith('calf') && y > kneeY + 0.06);
    if (which === 'mike') { /* (no boardshorts: the Speedo, below) */ } else if (which === 'guy') {
      // (the boardshorts up 3 cm from the waist line: at it, his lower back and the top of the crack showed above them, the user, 2026-12-02)
      const shortsY = waistY + 0.03;
      if (hipBone && y < shortsY && y > kneeY + 0.07) col = y > shortsY - 0.035 ? band : (cloth(x, y, z) || shorts);
    } else {
      // After the user's reference (hana-likeness.jpg, 2026-11-18): a light-blue floral bralette top with thin
      // straps and a scoop neck, a bare midriff, floral boy-short bottoms (sage, cream and brown), bare arms with a
      // thin bracelet on each wrist, and a black leash cuff on the back ankle. Rest-pose landmarks (girl.glb):
      // bust peak ~0.35 m, waist band ~0.12, the bottoms' legs end just below the crotch.
      const torso = /^(spine_0[23]|clavicle_[lr])$/.test(bone);
      const ax = Math.abs(x), front = z > 0.0;
      const topEdge = front ? (ax < 0.1 ? 0.43 - 0.035 * (1 - ax / 0.1) : 0.41) : 0.37;
      const bottomEdge = front ? 0.29 : 0.3;
      const strap = torso && ax > 0.065 && ax < 0.09 && y >= topEdge && y < 0.53;
      if ((torso && y > bottomEdge && y < topEdge) || strap) {
        col = topBlue;
        const f = Math.sin(x * 170 + 1.3) * Math.sin(y * 190) * Math.sin(z * 150 + 0.7);
        if (f > 0.5) col = topLilac; else if (f < -0.62) col = topWhite;
        col = cloth(x, y, z) || col;
      }
      // the bottoms, by the cut (a Pro choice, task 16): full (the boy-short), classic (a standard bikini: a regular rise,
      // a thin band at the sides, a fuller triangle at the front, the back mostly covered with the leg line a little high
      // at the outer cheeks), or cheeky (a little bikini: a lower rise, a thin string round the hips, a small triangle at
      // the front, and at the back cut high toward the sides, narrowing to a strip down the middle)
      const pv = m.rest.pelvis.head, hipFront = z > pv[2] + 0.01, back = !hipFront, cut = style.cut || 'full', bikini = cut !== 'full'; // ("back": the back and the curve under the cheeks)
      const ax2 = Math.abs(x - pv[0]);
      const backEdge = !back ? -0.05
        : cut === 'cheeky' && ax2 > 0.012 ? -0.03 + 0.11 * Math.min(1, (ax2 - 0.012) / 0.07) ** 0.7
        : cut === 'classic' ? -0.05 + 0.085 * ((u) => u * u * (3 - 2 * u))(Math.min(1, Math.max(0, (ax2 - 0.04) / 0.07))) // (most of the cheeks covered; the leg line rises from about the middle of each toward the outer edge)
        : -0.05;
      const side = ((u) => u * u * (3 - 2 * u))(Math.min(1, Math.max(0, (ax2 - 0.08) / 0.05))); // (0 front and back, 1 on the side of the hip)
      const rise0 = { full: 0.12, classic: 0.1, cheeky: 0.085 }[cut] ?? 0.12, rise = rise0 + 0.012 * side;
      // the band round the hips: ~2.4 cm front and back, taller where it wraps the side of the hip (the mesh's rows aren't
      // level there, and a thinner band broke into a gap between front and back)
      const string = bikini && y > rise - (0.024 + 0.022 * side);
      const t = Math.min(1, Math.max(0, (y + 0.05) / (rise + 0.05)));
      const half = cut === 'cheeky' ? 0.034 + 0.105 * t : 0.05 + 0.12 * t; // (the mesh is ~2 cm a vertex here: narrower and it breaks up)
      const frontCut = bikini && hipFront && !string && ax2 > half;
      if (hipBone && y < rise && (y > backEdge || string) && !frontCut) {
        col = sage;
        const f = Math.sin(x * 120 + 0.4) * Math.sin(y * 135 + 1.1) * Math.sin(z * 110);
        if (f > 0.45) col = cream; else if (f < -0.55) col = brown;
        col = cloth(x, y, z) || col;
      }
      if (bone.startsWith('lowerarm')) { // bracelets
        const hand = m.rest['hand_' + bone.slice(-1)].head, d = Math.hypot(x - hand[0], y - hand[1], z - hand[2]);
        if (d > 0.028 && d < 0.04) col = cord;
      }
      if (bone === 'calf_' + backSide) { // leash cuff
        const ft = m.rest['foot_' + backSide].head, d = y - ft[1];
        if (d > 0.015 && d < 0.075) col = cuffBlack;
      }
    }
    // Outfits by the water's temperature (the user, 2026-11-22; Build a Break's Water slider, looks only): over the swimsuit
    // above, a long-sleeve top ('topper'), a short-sleeve full suit ('shortsleeve': bare forearms and the lower half of the
    // upper arm), a full suit ('wetsuit': Raglan's, the user, 2026-11-18: neck to wrists and ankles, a little sheen so it still
    // shows its shape) or a full suit with a hood ('hood': head and neck too, the face open). Hands and feet stay bare.
    if (outfit === 'wetsuit' || outfit === 'shortsleeve' || outfit === 'hood' || outfit === 'topper') {
      const top = outfit === 'topper';
      const suit = (top ? /^(spine_0[23]|clavicle_[lr]|upperarm_[lr]|lowerarm_[lr])$/ : /^(Root|pelvis|spine_0[123]|clavicle_[lr]|upperarm_[lr]|lowerarm_[lr]|thigh_[lr]|calf_[lr])$/).test(bone)
        || (top && (bone === 'spine_01' || hipBone) && y > waistY - 0.01) // (down to the waistband, all round: a gap of skin showed at the lower back)
        || (bone === 'neck_01' && y < neckY + 0.045);
      let bare = false;
      if (bone.startsWith('lowerarm')) { const h = m.rest['hand_' + bone.slice(-1)].head; bare = outfit === 'shortsleeve' || Math.hypot(x - h[0], y - h[1], z - h[2]) < 0.025; }
      if (bone.startsWith('upperarm') && outfit === 'shortsleeve') { // (sleeves to half way down the upper arm)
        const a = m.rest['upperarm_' + bone.slice(-1)].head, e = m.rest['lowerarm_' + bone.slice(-1)].head;
        const ex = e[0] - a[0], ey = e[1] - a[1], ez = e[2] - a[2];
        bare = ((x - a[0]) * ex + (y - a[1]) * ey + (z - a[2]) * ez) / (ex * ex + ey * ey + ez * ez) > 0.5;
      }
      if (bone.startsWith('calf')) bare = y < m.rest['foot_' + bone.slice(-1)].head[1] + 0.015;
      if (suit && !bare) col = SUIT || (top ? TOPPER : WETSUIT);
    }
    // The jersey's body: everything on the torso below a collar shaped round the neck (2026-11-25, the user: it was
    // splotchy on the chest). The collar sits at the base of the neck, dips in a scoop at the front, and rises out over
    // the shoulders (a fixed height cut across the guy's bigger chest and shoulders, leaving a ragged band of skin);
    // the girl's upper chest follows the neck bone, so that counts too. A thin darker band edges the collar, and a
    // darker hem at the waist.
    if (J && (/^(spine_0[123]|clavicle_[lr]|neck_01)$/.test(bone) || (hipBone && y > waistY - 0.05 && !bone.startsWith('calf') && !bone.startsWith('thigh')))) {
      const nk = m.rest.neck_01.head, ax = Math.abs(x - nk[0]), front = z > nk[2];
      const r = Math.hypot(x - nk[0], z - nk[2]); // (how far out from the neck)
      let collar = nk[1] - 0.015 + 0.14 * Math.min(1, Math.max(0, (r - 0.075) / 0.05));
      if (front && ax < 0.075) collar -= 0.045 * (1 - ax / 0.075); // (the scoop)
      if (y < collar) col = (y < waistY - 0.035 || y > collar - 0.014) ? Jtrim : J;
    }
    if (J && bone.startsWith('upperarm')) { // short sleeves: a little under half way down the upper arm, a darker cuff
      const a = m.rest['upperarm_' + bone.slice(-1)].head, e = m.rest['lowerarm_' + bone.slice(-1)].head;
      const ex = e[0] - a[0], ey = e[1] - a[1], ez = e[2] - a[2];
      const t = ((x - a[0]) * ex + (y - a[1]) * ey + (z - a[2]) * ez) / (ex * ex + ey * ey + ez * ez);
      if (t < 0.45) col = t > 0.39 ? Jtrim : J;
    }
    if (SPEEDO && inSpeedo(SPEEDO, x, y, z, bone)) col = speedoColor(SPEEDO, x, y, z);
    // hair painted on the scalp: the hairline high at the forehead, above the ears at the sides, low at the nape
    if (outfit === 'hood' && (bone === 'head' || bone === 'neck_01')) {
      // (the hood: all of the head and neck but an oval for the face, from the brow to the chin)
      const zf = z - (hs.front - 0.177), t = hs.top - 0.98;
      const face = zf > 0.1 && y > t + 0.755 && y < t + 0.9 && Math.abs(x) < 0.068 * Math.sqrt(Math.max(0, 1 - ((y - (t + 0.83)) / 0.085) ** 2)) + 0.012;
      if (!face) col = SUIT || WETSUIT;
    } else if (bone === 'head' || bone === 'neck_01') {
      const zf = z - (hs.front - 0.177); // (positions relative to the measured face, like the guy's head it was tuned on)
      const t = hs.top - 0.98;
      const line = t + (zf > 0.08 ? 0.915 : zf > 0 ? 0.86 + (0.915 - 0.86) * (zf / 0.08) : Math.max(which === 'girl' ? 0.74 : 0.79, 0.86 + zf * 1.4));
      if (y > line) col = L.hair;
      if (y > t + 0.872 && y < t + 0.886 && zf > 0.135 && Math.abs(x) > 0.014 && Math.abs(x) < 0.056) col = L.hair; // eyebrows
    }
    c.set(col, v * 4);
  }
  return { colors: c, head: hs };
}
// A little volume of hair over the painted scalp, riding on the head bone (our own: a flattened cap); for the girl
// long hair falling down her back, lighter toward the ends (like the parts surfer's).
function hairObjects(b, mats) {
  const h = b.body.model.rest.head.index, M = Array.from(mats.subarray(h * 16, h * 16 + 16)), hs = b.head, L = BODY_LOOKS[b.which];
  const ell = (cx, cy, cz, rx, ry, rz) => [rx * 2, 0, 0, 0, 0, ry * 2, 0, 0, 0, 0, rz * 2, 0, cx, cy, cz, 1];
  const hood = (params.get('outfit') ?? WAVE.outfit) === 'hood'; // (under a hood: the cap is the hood's crown, black neoprene, and no long hair)
  const out = [{ mesh: 'sphere', model: mul(M, ell(0, hs.capY, hs.capZ, hs.capRx, 0.085, hs.capRz)), color: hood ? WETSUIT.slice(0, 3) : L.hair.slice(0, 3), spec: hood ? 0.4 : 0.25, outline: 0 }];
  if (b.which === 'girl' && !hood) {
    // long, lighter-brown hair falling loose down her back (the user, 2026-11-18; the ponytail is gone): layers lying
    // just behind the measured back of her head, neck and shoulders, wider over the shoulders, lighter toward the
    // ends, and flowing: they lag behind the head's movement on a spring, more the further down they hang.
    const hp = [M[12], M[13], M[14]], dt = b.dt || 1 / 60;
    const st = b.sway ||= { p: hp.slice(), v: [0, 0, 0], off: [0, 0, 0] };
    for (let i = 0; i < 3; i++) {
      const vel = (hp[i] - st.p[i]) / dt; // the head's velocity
      const acc = -60 * st.off[i] - 9 * st.v[i] - (vel - (st.lastVel?.[i] ?? vel)) / dt * 0.6; // spring back, damped, pushed by the head's acceleration
      st.v[i] += acc * dt; st.off[i] += st.v[i] * dt;
      st.off[i] = Math.max(-0.08, Math.min(0.08, st.off[i]));
    }
    st.lastVel = hp.map((x, i) => (x - st.p[i]) / dt); st.p = hp;
    // the top of the hair moves with the head; further down it lies on her upper back (riding the spine_03 bone),
    // so looking down at the board doesn't swing it into her back
    const sp = b.body.model.rest.spine_03.index, MS = Array.from(mats.subarray(sp * 16, sp * 16 + 16));
    const lerpC = (a, c, t) => a.map((x, i) => x + (c[i] - x) * t);
    // a smooth fall in three overlapping, flattened pieces (more, smaller ones read as stacked rolls): over the back
    // of the head, a long sheet down her upper back fanning out over the shoulders, and the lighter ends
    const zAt = (d, rz) => Math.min(hs.backAt(d), hs.capZ - hs.capRz + 0.01) - rz * 0.4;
    const pieces = [ // [bone matrix, depth of center, half width, half height, half depth, color, sway]
      [M, 0.13, hs.capRx * 0.97, 0.12, 0.045, L.hair.slice(0, 3), 0.1],
      [MS, 0.32, 0.135, 0.2, 0.024, lerpC(L.hair.slice(0, 3), L.hairMid, 0.5), 0.5],
      [MS, 0.48, 0.12, 0.1, 0.02, L.hairHi, 1],
    ];
    for (const [B, d, rx, ry, rz, color, k] of pieces) {
      const m4 = mul(B, ell(0, hs.top - d, zAt(d, rz), rx, ry, rz));
      m4[12] += st.off[0] * k; m4[13] += st.off[1] * k * 0.5; m4[14] += st.off[2] * k;
      out.push({ mesh: 'sphere', model: m4, color, spec: 0.3, outline: 0 });
    }
  }
  return out;
}
// ?hat=santa (or just ?santa): a Santa hat (the user, 2026-12-25). Kept in the ride's recording (rec.hat), so its replays, and
// the recaps, videos and shared waves made from it, wear it too; a replay wears its rider's, not the URL's.
const HATS = ['santa'];
const cleanHat = (h) => (HATS.includes(h) ? h : null);
const currentHat = () => (player ? cleanHat(player.rec.hat) : cleanHat(params.get('hat')) || (params.has('santa') ? 'santa' : null));
// The hat rides the head bone, in the head's rest space (+y up, +z forward), sized to each body's measured head (headStats): a
// white fur band round the brow, a red cone over the crown flopping back and a little to the side, a white pompom on its tip.
function hatObjects(b, mats) {
  if (currentHat() !== 'santa') return [];
  const h = b.body.model.rest.head.index, M = Array.from(mats.subarray(h * 16, h * 16 + 16)), hs = b.head;
  const RED = [0.74, 0.07, 0.09], WHITE = [0.95, 0.95, 0.93];
  const nrm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
  const crs = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
  const y0 = hs.capY - 0.005, z0 = hs.capZ - 0.006; // (the band's bottom, round the brow)
  const bx = hs.capRx + 0.02, bz = hs.capRz + 0.02, bh = 0.05;
  const out = [{ mesh: 'cyl', model: mul(M, [bx * 2, 0, 0, 0, 0, bh, 0, 0, 0, 0, bz * 2, 0, 0, y0 + bh / 2, z0, 1]), color: WHITE, spec: 0.03, outline: 0 }];
  // a red crown over the hair cap, down into the band: the cone leans back, and the hair poked out at the front between it and the
  // band (the user, 2026-12-25)
  out.push({ mesh: 'sphere', model: mul(M, [(hs.capRx + 0.004) * 2, 0, 0, 0, 0, 0.088 * 2, 0, 0, 0, 0, (hs.capRz + 0.004) * 2, 0, 0, hs.capY + 0.01, hs.capZ, 1]), color: RED, spec: 0.08, outline: 0 });
  const TILT = 0.65, LEN = 0.27; // (back from upright, rad; tip to band, m)
  const d = nrm([0.18, Math.cos(TILT), -Math.sin(TILT)]), e2 = nrm(crs([1, 0, 0], d)), e1 = crs(d, e2);
  const base = [0, y0 + bh * 0.8, z0], mid = base.map((x, i) => x + d[i] * LEN / 2), tip = base.map((x, i) => x + d[i] * LEN);
  const cx = (hs.capRx + 0.006) * 2, cz = (hs.capRz + 0.006) * 2;
  out.push({ mesh: 'cone', model: mul(M, [...e1.map((x) => x * cx), 0, ...d.map((x) => x * LEN), 0, ...e2.map((x) => x * cz), 0, ...mid, 1]), color: RED, spec: 0.08, outline: 0 });
  const r = 0.034;
  out.push({ mesh: 'sphere', model: mul(M, [r * 2, 0, 0, 0, 0, r * 2, 0, 0, 0, 0, r * 2, 0, ...tip, 1]), color: WHITE, spec: 0.03, outline: 0 });
  return out;
}
// Fetch a body (once): both are fetched at start-up (~1 MB each), the current wave's first.
// The girl's shape (the user, 2026-11-25): rounder, fuller buttocks than MakeHuman's. Each cheek's back surface is pushed
// out in a smooth round bump (back, a little down and a little wide), in the rest pose before rigging, so every pose
// carries it; the normals around it are worked out again so the light follows the new shape.
const BUTT = { depth: 0.022, down: 0.006, wide: 0.006, cx: 0.066, cy: 0.005, rx: 0.052, ry: 0.07 };
// Each body's joints, fitted to its own shape (both, 2026-12-14: the guy's upper body sat 10-15 cm above his skeleton's joints,
// his head swinging up on a long lever paddling; his legs within a few cm). First the girl's (the user, 2026-12-14: paddling, her head didn't lift like the guy's, chin to the
// deck; then "apply offset for all joints so they behave realistically"). Her body came on the guy's skeleton unchanged, and she's
// ~0.19 m shorter: her mesh sat 2-10 cm below its joints (the head 10: its joint up inside her head, so bending the neck swung her
// head on ~5 cm of lever). Each joint goes where her own skinning says it is: the middle of the band of vertices shared between the
// bone and its parent (weighted by the lesser share), where the skin blends from one to the other round the joint (it's at her chin
// for the head, the base of her neck for the neck, as anatomy has them; ~2-6 cm from the joint on the guy's legs, where his skeleton
// fits). The pelvis, with no parent band, moves as spine_01 does;
// a bone without a band of its own (a fingertip) as its parent. Posing only (model.pivots, body.js): m.rest stays the file's, as
// the outfit's colours are laid out from it (bodyColors).
function fitJoints(m) {
  const n = m.boneNames.length, acc = Array.from({ length: n }, () => [0, 0, 0, 0]), byIndex = m.boneNames.map((b) => m.rest[b]);
  for (let v = 0; v < m.vertexCount; v++) {
    for (let a = 0; a < 4; a++) {
      const ja = m.joints[v * 4 + a], wa = m.weights[v * 4 + a], pa = byIndex[ja]?.parent; if (!(wa >= 0.2) || !pa) continue;
      let wp = 0; for (let b = 0; b < 4; b++) if (m.boneNames[m.joints[v * 4 + b]] === pa) wp += m.weights[v * 4 + b];
      if (wp < 0.2) continue;
      const w = Math.min(wa, wp), A = acc[ja];
      A[0] += w * m.pos[v * 3]; A[1] += w * m.pos[v * 3 + 1]; A[2] += w * m.pos[v * 3 + 2]; A[3] += w;
    }
  }
  const pivots = {}, moved = {};
  for (let i = 0; i < n; i++) { const A = acc[i]; if (A[3] > 0.5) moved[m.boneNames[i]] = [A[0] / A[3], A[1] / A[3], A[2] / A[3]]; }
  // (where the band wraps round the body rather than crossing it at the joint, it keeps the skeleton's own place across that way:
  // the trunk's band is the whole torso, its middle ~6 cm in front of the spine, which runs down the back, so the spine keeps its
  // depth; a collarbone's band is the top of the shoulder, but it turns from beside the breastbone, so it keeps its place across.
  // The guy's bands do the same: these are the rig's, not her shape's)
  for (const b of ['spine_01', 'spine_02', 'spine_03']) if (moved[b]) moved[b][2] = m.rest[b].head[2];
  for (const b of ['clavicle_l', 'clavicle_r']) if (moved[b]) moved[b][0] = m.rest[b].head[0];
  if (moved.spine_01) moved.pelvis = m.rest.pelvis.head.map((x, k) => x + moved.spine_01[k] - m.rest.spine_01.head[k]);
  const shift = (b) => (moved[b] ? moved[b].map((x, k) => x - m.rest[b].head[k]) : m.rest[m.rest[b].parent] ? shift(m.rest[b].parent) : [0, 0, 0]);
  for (const b of m.boneNames) { const d = shift(b); pivots[b] = { ...m.rest[b], head: m.rest[b].head.map((x, k) => x + d[k]) }; }
  m.pivots = pivots;
}
function shapeGirl(m, k = BUTT) {
  const pv = m.rest.pelvis.head, moved = new Set();
  for (let v = 0; v < m.vertexCount; v++) {
    const x = m.pos[v * 3] - pv[0], y = m.pos[v * 3 + 1], z = m.pos[v * 3 + 2];
    const back = Math.min(1, Math.max(0, (pv[2] - 0.015 - z) / 0.035)); // (only the back surface; 0 at the sides and front)
    if (!back) continue;
    const s = Math.sign(x) || 1;
    const w = back * Math.exp(-(((x - s * k.cx) / k.rx) ** 2 + ((y - k.cy) / k.ry) ** 2));
    if (w < 0.01) continue;
    m.pos[v * 3] += s * k.wide * w; m.pos[v * 3 + 1] -= k.down * w; m.pos[v * 3 + 2] -= k.depth * w;
    moved.add(v);
  }
  // normals again, for the moved vertices (from the triangles they're in)
  const acc = new Float32Array(m.vertexCount * 3), idx = m.index;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b2 = idx[t + 1], c = idx[t + 2];
    if (!moved.has(a) && !moved.has(b2) && !moved.has(c)) continue;
    const P = (i, j) => m.pos[i * 3 + j];
    const ux = P(b2, 0) - P(a, 0), uy = P(b2, 1) - P(a, 1), uz = P(b2, 2) - P(a, 2), wx = P(c, 0) - P(a, 0), wy = P(c, 1) - P(a, 1), wz = P(c, 2) - P(a, 2);
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const i of [a, b2, c]) { acc[i * 3] += nx; acc[i * 3 + 1] += ny; acc[i * 3 + 2] += nz; }
  }
  for (const v of moved) {
    const nx = acc[v * 3], ny = acc[v * 3 + 1], nz = acc[v * 3 + 2], l = Math.hypot(nx, ny, nz);
    if (!l) continue;
    const old = [m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]], sgn = nx * old[0] + ny * old[1] + nz * old[2] < 0 ? -1 : 1; // (keep it facing out, as the file's did)
    m.nrm[v * 3] = sgn * nx / l; m.nrm[v * 3 + 1] = sgn * ny / l; m.nrm[v * 3 + 2] = sgn * nz / l;
  }
  return moved.size;
}
window.__shapeGirl = shapeGirl; // (tests)
function loadBody(which) {
  const b = bodies[which] ||= { body: null, loading: null };
  if (!b.body && !b.loading) b.loading = loadSkinnedGLB(BODY_FILES[which]).then((m) => { if (which === 'girl') shapeGirl(m); if (which === 'mike') shapeMike(m); fitJoints(m); const bc = bodyColors(m, which); Object.assign(b, { body: createBody(m), model: m, colors: bc.colors, outfits: { ':': bc.colors }, head: bc.head, which }); }).catch((e) => console.error('body', e));
  return b;
}
window.__bodyColors = bodyColors; // (tests: the paint map, test/jersey.mjs)
// The look worn now (task 16): a replay wears the recording's (so you see someone else's wave as they rode it); otherwise
// yours, while you have Pro (as the database lets you save it), and the game's own look without.
let planPro = false, planSeen = false;
onPlan((p) => { planPro = !!p.pro; planSeen = true; });
// Your look loads from your profile (and Pro from your plan) a moment after the game starts; until then the game's own
// surfer showed, then switched: a different-coloured surfer for a second (the user, 2026-11-26). So the look you last wore
// is kept in this browser (with your account's id) and worn straight away while your profile is on its way; signed out,
// it's dropped. With nothing kept yet (a new device) the surfer waits for your look, up to `LOOK_WAIT` ms.
const LOOK_KEY = 'rys-rad-waves-look', LOOK_WAIT = 2500;
let lookKept = null, accountKnown = false;
try { lookKept = JSON.parse(localStorage.getItem(LOOK_KEY) || 'null'); } catch {}
initAccount().then(() => { accountKnown = true; }, () => { accountKnown = true; });
const member = () => { const u = currentUser(); return !!(u && !u.is_anonymous); };
// (your look is known: signed out, or signed in with your profile and plan both read)
const lookKnown = () => accountKnown && (!member() || (!!cachedProfile() && planSeen));
// (the kept look, while yours isn't known yet: only if it's this account's, or before the account has been read)
const keptLook = () => (!lookKept || lookKnown() || (accountKnown && (!member() || lookKept.uid !== currentUser().id)) ? null : lookKept);
function keepLook() {
  if (!lookKnown()) return;
  const want = member() ? { uid: currentUser().id, surfer: cachedProfile()?.surfer || null, stance: cachedProfile()?.stance || null, styling: planPro ? cachedProfile()?.styling || null : null } : null;
  const now = JSON.stringify(want);
  if (JSON.stringify(lookKept) === now) return;
  lookKept = want;
  try { if (want) localStorage.setItem(LOOK_KEY, now); else localStorage.removeItem(LOOK_KEY); } catch {}
}
// Which surfer (male or female): a replay's rider's, else yours (profiles.surfer, free), else the wave's own.
function currentBody() {
  if (params.has('mike')) return 'mike'; // (the easter egg: src/mike.js)
  const pick = player ? cleanBody(player.rec.surfer) : cleanBody(params.get('surfer')) || cleanBody(cachedProfile()?.surfer ?? keptLook()?.surfer); // (?surfer=guy|girl: try one, for testing)
  return pick || (WAVE.surfer === 'girl' ? 'girl' : 'guy');
}
// Regular or goofy: a replay's rider's, else yours (profiles.stance, free), else the wave's own.
const currentStance = () => (player ? cleanStance(player.rec.stance) : cleanStance(params.get('stance')) || cleanStance(cachedProfile()?.stance ?? keptLook()?.stance)) || null; // (?stance=regular|goofy: try one, for testing)
function currentStyle() {
  if (player) return cleanStyling(player.rec.styling);
  const kept = keptLook();
  if (kept) return cleanStyling(kept.styling);
  return planPro ? cleanStyling(cachedProfile()?.styling) : {};
}
function wantBody() {
  if (!renderer) return null;
  const which = currentBody();
  setSurferBody(which); window.__bodyWhich = which; // (tests: who's riding)
  setSurferStance(currentStance()); window.__stance = currentStanceOf();
  setBacksideSource(() => currentStanceOf() !== (WAVE.stance || 'goofy')); // (frontside-only moves, the layback snap: by the stance ridden, live)
  if (!BODY_FILES[which]) return null; // (not built yet: the parts surfer)
  keepLook();
  // (a new device, your look not known yet: the surfer waits for it rather than showing the game's own and switching)
  if (!player && !lookKnown() && !keptLook() && performance.now() < LOOK_WAIT && !H) return null;
  const b = loadBody(which);
  // (the wave's outfit, e.g. Raglan's wetsuit, painted once per body and outfit)
  // (?outfit=topper|shortsleeve|wetsuit|hood: try a look on any wave, for testing)
  const outfit = params.get('outfit') ?? (WAVE.outfit || ''), jersey = H ? heatYou(H).jersey.color : recap ? recapJersey : null; // (a recap: the heat's jersey on each wave)
  const style = currentStyle(), sk = stylingKey(style) + ':' + currentStanceOf(), key = which + ':' + outfit + ':' + (jersey || '') + ':' + sk; // (the stance moves the leash)
  if (b.body && renderer.bodyShown !== key) {
    b.colors = b.outfits[outfit + ':' + (jersey || '') + ':' + sk] ||= bodyColors(b.model, which, outfit, jersey, style).colors;
    renderer.setBody(b.body.model, b.colors); renderer.bodyShown = key;
    setBoardStyle(style.board && PALETTE[style.board], style.nose && PALETTE[style.nose]);
    window.__styleKey = stylingKey(style); // (tests: the look being worn)
  }
  return b.body ? b : null;
}

const $ = (id) => document.getElementById(id);
const canvas = $('gfx');
const SUN = v3.norm([0.35, 0.5, -0.8]); // behind the wave, so the lip glows
const STEP = 1 / 120;

// ---------- input ----------
const keys = new Set();
const touch = { turn: 0, tilt: 0, vert: 0, crouch: false }; // (vert: the stick's up/down, whatever the wave: in the air it flips you)
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return; // (typing an email on the title screen)
  if (document.documentElement.classList.contains('below-hero')) return; // (reading the landing page's sections, src/landing.js: the keys scroll it)
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys.add(e.code);
  if (vid || !$('video').hidden) { if (e.code === 'Escape') closeVideo(); return; } // (making or showing a video: Space doesn't paddle out under it)
  if (e.code === 'KeyC') camMode = (camMode + 1) % 2;
  if (e.code === 'Escape' && player) { exitReplay(); return; }
  // On the longboard wave Space walks the board while riding (back -> middle -> front -> middle -> back); otherwise it drops in.
  if (e.code === 'Space' && state === 'play' && WAVE.noseride) { if (!e.repeat) walkPress = 'cycle'; }
  // On waves with `walkKeys` (all of them since 2026-11-18) Up/Down walk the board (Queens) or shuffle the feet (shortboards) instead of steering; Left/Right turn.
  // (in the air they flip you instead, held: readInput)
  else if (WAVE.walkKeys && state === 'play' && ['ArrowUp', 'KeyW', 'ArrowDown', 'KeyS'].includes(e.code)) { if (!e.repeat && rider.mode !== 'air') walkPress = e.code === 'ArrowUp' || e.code === 'KeyW' ? 1 : -1; }
  else if (e.code === 'Space' || e.code === 'Enter') startOrRestart();
});
let walkPress = 0; // (a press of Space ('cycle') or a walk button (+1 up / -1 back), handed to the rider once)
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// Autopilot: works the pocket with S-turns, turning off the top. Drives the title-screen demo
// and the ?auto test mode.
let autoUp = false;
function autopilot() {
  if (rider.paddle > 0) return { paddle: true }; // (paddling in: hard all the way, rider.js stepPaddle)
  if (rider.mode === 'air') return {}; // (Up/Down flip you in the air: hands off till you land)
  if (rider.tube) { // S-turns, staying off the roof
    const [lo, hi] = WAVE.tubeFloor ? [0.5, 0.68] : [0.08, 0.3]; // (Trestles: the tube is up on the face, above where the lip lands)
    if (autoUp && rider.height > hi) autoUp = false;
    if (!autoUp && rider.height < lo) autoUp = true;
    const a = autoUp ? 0.05 : WAVE.tubeFloor ? -0.2 : -0.6; // (angles from level; a gentle drop in Trestles' small tube) the water pulls you up: climb gently, point well down to drop
    return { aim: [Math.cos(a), Math.sin(a)] };
  }


  const upTo = WAVE.noseride ? 0.6 : 0.88; // (the longboard turns slowly: come back down sooner)
  if (autoUp && rider.height > upTo) autoUp = false;
  if (!autoUp && rider.height < 0.15) autoUp = true;
  if (Math.cos(rider.phi) < 0) return { aim: [1, -0.3] }; // facing back: turn back down the line
  if (rider.xs < -1) return { aim: [1, 0.6] }; // behind the curl: climb out along the line
  return { tilt: autoUp ? 1 : -1, crouch: rider.inBarrel };
}

// Keyboard: Left/Up turn the board to the surfer's left, Right/Down to their
// right. Touch: swipes do exactly the same (swipe left or up = Left, swipe
// right or down = Right), harder the further you swipe.
function readInput() {
  if (window.__aim) return { aim: window.__aim }; // (tests: hold the board at an angle on the face, [along, up], e.g. to choose how the wave ends)
  if (params.has('auto') && !window.__manual) { const walk = walkPress; walkPress = 0; return { ...autopilot(), walk }; } // (tests set __manual to take over; Space still walks the board)
  const k = (...c) => c.some((x) => keys.has(x));
  const turn = (k('ArrowLeft', 'KeyA') ? 1 : 0) - (k('ArrowRight', 'KeyD') ? 1 : 0);
  // (Up/Down walk the board on walkKeys waves; in the air, held, they flip you on every wave: rider.js stepAir, the user, 2026-11-30)
  const upDown = (k('ArrowUp', 'KeyW') ? 1 : 0) - (k('ArrowDown', 'KeyS') ? 1 : 0);
  const tilt = rider.mode === 'air' ? touch.vert || upDown : WAVE.walkKeys ? 0 : upDown;
  const walk = walkPress; walkPress = 0;
  // (The rider works along the wave, where turning up the face is a left turn going ahead. On a right (WAVE.dir
  // -1) up the face is the surfer's right, so the surfer's Left / Right go to the rider the other way round.)
  const d = waveDir();
  return {
    turn: d * (touch.turn || turn), tilt: d * (rider.mode === 'air' ? tilt : touch.tilt || tilt),
    crouch: k('ShiftLeft', 'ShiftRight', 'KeyJ') || touch.crouch,
    walk,
    stallHold: WAVE.walkKeys && k('ArrowDown', 'KeyS'), // (holding back keeps a stall going, rider.js)
    // (paddling in on a deep takeoff: Up held, or a finger held on the screen (the user, 2026-12-09: a swipe up didn't work on a phone),
    // sideways turning as you hold; otherwise you lie still and the wave carries you, rider.js stepPaddle)
    paddle: rider.paddle > 0 && (k('ArrowUp', 'KeyW') || stickId != null),
  };
}

// Touch: swipe anywhere to steer.
let stickId = null;
// The title and game-over panels cover the canvas, so taps land on them.
$('over').addEventListener('pointerdown', (e) => { e.preventDefault(); startOrRestart(); });
$('judge').addEventListener('pointerdown', (e) => { e.preventDefault(); startOrRestart(); });
$('start').addEventListener('click', (e) => { e.preventDefault(); startOrRestart(); });
// The landing: three ways in. Free surf lists every break (and yours, signed in) with DROP IN; Build a break is a link to
// the builder; Compete offers Solo (a heat against bots: the waves, then Start heat with its length), Live (straight to
// hosting a contest, task 11) and Open (plans/2026-11-27-open-contests.md: a window to surf your heat), with the code box under
// them for joining either kind. A heat is set up as the page loads, so a heat link (?heat=) opens straight on Solo, and Free
// surf from there reloads without it (?menu=surf opens Free surf). A link that lands on a locked wave, or on a saved
// break, opens Free surf.
let step = null, listsOn = false;
const STEPS = { surf: 'Free surf', compete: 'Compete', solo: 'Practice heat', host: 'Host a contest', lobby: 'Contest', join: 'Join a contest' };
function showStep(which) {
  if (step === 'lobby' && which !== 'lobby') leaveLobby();
  step = which;
  $('home').hidden = !!which; $('step').hidden = !which;
  if (listsOn && (!which || which === 'compete' || which === 'join')) refreshContests(); // (your contests and open ones: src/contest-list.js)
  if (!which) return;
  $('step-title').textContent = STEPS[which];
  $('compete-menu').hidden = which !== 'compete' && which !== 'join';
  $('go-solo').hidden = $('go-host').hidden = $('open-soon').hidden = which === 'join'; // (Compete: Practice (go-solo), Live Format (go-host: straight to hosting), Open Format, and the code box for live and open contests; Join: just the code box, for anyone)
  $('host-form').hidden = which !== 'host';
  $('lobby').hidden = which !== 'lobby';
  $('waves').hidden = which !== 'surf' && which !== 'solo';
  $('my-breaks-wrap').hidden = which !== 'surf' || !$('my-breaks').children.length;
  $('boards-wrap').hidden = true; // (the board pills: off for now, too much on the free-surf page, the user, 2026-12-02; ?board= still picks one)
  $('heat-start').hidden = which !== 'solo';
  $('start').hidden = which !== 'surf'; // (Solo has Start heat)
  if (which !== 'surf') $('lock-note').hidden = true;
}
const leaveHeat = () => { const u = new URL(location.href); for (const k of ['heat', 'seed', 'play']) u.searchParams.delete(k); u.searchParams.set('menu', 'surf'); location.href = u; };
// Build a break and Compete come with Pro (the user, 2026-11-25): without it they show greyed with a lock, and a
// tap opens the Go Pro sheet. Only once sales are open (SALES_OPEN), like the wave locks. Joining a contest stays
// free (the user, 2026-11-25): its link goes straight to the lobby, and "Have a contest code?" opens the code box.
const PRO_DOORS = { 'go-build': ['Build a break', 'Building breaks comes with Pro.'], 'go-compete': ['Compete', 'Competing comes with Pro.'] };
let doorsLocked = false;
onPlan((p) => {
  doorsLocked = SALES_OPEN && !p.pro;
  for (const [id, [label]] of Object.entries(PRO_DOORS)) {
    $(id).textContent = (doorsLocked ? '🔒 ' : '') + label;
    $(id).classList.toggle('locked', doorsLocked);
    $(id).setAttribute('aria-disabled', String(doorsLocked));
  }
  $('go-code').hidden = !doorsLocked; // (joining a contest is free: by code here, or by its link)
});
const proDoor = (id, e) => {
  if (!doorsLocked) return false;
  e.preventDefault();
  openPaywall({ want: 'pro', why: PRO_DOORS[id][1] });
  return true;
};
$('go-build').addEventListener('click', (e) => { e.stopPropagation(); proDoor('go-build', e); });
$('go-code').addEventListener('click', (e) => { e.stopPropagation(); showStep('join'); setTimeout(() => $('join-code').focus(), 0); });
$('go-surf').addEventListener('click', (e) => { e.stopPropagation(); if (HEAT_END) leaveHeat(); else showStep('surf'); });
$('go-compete').addEventListener('click', (e) => { e.stopPropagation(); if (!proDoor('go-compete', e)) showStep('compete'); });
$('go-solo').addEventListener('click', (e) => { e.stopPropagation(); showStep('solo'); });
// (Open: src/lobby.js opens its host form)
// Start heat (Solo): the length from the dropdown (remembered). A heat is set up as the page loads, so a new length
// reloads with ?heat=<length>&play; the heat that's already set up just starts.
const HEAT_LEN_KEY = 'rys-rad-waves-heat-len';
{
  const sel = $('heat-len');
  const label = (h) => (h.minutes ? `${h.minutes} minute${h.minutes === 1 ? '' : 's'}` : `${h.waves} wave${h.waves === 1 ? '' : 's'}`);
  const same = (v) => JSON.stringify(parseHeatParam(v)) === JSON.stringify(HEAT_END);
  if (HEAT_END && ![...sel.options].some((o) => same(o.value))) sel.add(new Option(`${label(HEAT_END)} ▾`, params.get('heat'))); // (?heat=1m and the like)
  let stored = null; try { stored = localStorage.getItem(HEAT_LEN_KEY); } catch {}
  sel.value = HEAT_END ? [...sel.options].find((o) => same(o.value)).value : [...sel.options].some((o) => o.value === stored) ? stored : '10m';
  sel.addEventListener('change', () => { try { localStorage.setItem(HEAT_LEN_KEY, sel.value); } catch {} });
  for (const ev of ['pointerdown', 'click']) sel.addEventListener(ev, (e) => e.stopPropagation());
  $('start-heat').addEventListener('click', (e) => {
    e.stopPropagation(); e.preventDefault();
    if (same(sel.value)) { startOrRestart(); return; }
    const u = new URL(location.href);
    u.searchParams.set('heat', sel.value); u.searchParams.delete('seed'); u.searchParams.set('play', '');
    location.href = u.href.replace(/play=(&|$)/, 'play$1');
  });
}
$('step-back').addEventListener('click', (e) => { e.stopPropagation(); showStep(['solo', 'host'].includes(step) || (step === 'lobby' && !doorsLocked) ? 'compete' : null); });
for (const id of ['home', 'step']) $(id).addEventListener('pointerdown', (e) => e.stopPropagation());
initContestList({ onOpen: (code) => openLobby(code), onMore: () => showStep(doorsLocked ? 'join' : 'compete') }); listsOn = true;
showStep(HEAT_END ? 'solo' : params.get('menu') === 'surf' || params.has('break') ? 'surf' : null); // (set up as the page starts, so the buttons work before the game has loaded)
initLobby(showStep, { inHeat: !!HEAT_END, joinStep: () => (doorsLocked ? 'join' : 'compete') }); // (Compete > Live's Host and Join, and the lobby: src/lobby.js; ?contest= and ?host= open them)
if (params.has('menu')) { const u = new URL(location.href); u.searchParams.delete('menu'); history.replaceState(null, '', u); }
startAccountUI();
// The walk buttons (longboard wave): walk up toward the nose / back toward the tail, one spot per press.
canvas.addEventListener('pointerdown', (e) => {
  if (state === 'title' || state === 'over') { startOrRestart(); return; }
  stickId = e.pointerId; swipeWalked = false; swipe = newSwipe(e.clientX, e.clientY);
});
let swipeWalked = false; // (walkKeys waves: one walk step per up/down swipe)
let swipe = newSwipe(0, 0); // (each touch is one kind of swipe, steering or moving on the board, until the finger lifts: swipe.js)
addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickId) return;
  const air = rider.mode === 'air', got = moveSwipe(swipe, e.clientX, e.clientY, air), dy = got.dy;
  touch.turn = got.turn; touch.vert = got.vert; touch.tilt = got.tilt;
  if (!air && swipe.kind === 'move' && WAVE.walkKeys) { // (a swipe up / down walks one step)
    touch.tilt = 0;
    if (!swipeWalked && Math.abs(dy) > 0.5 && state === 'play') { walkPress = dy < 0 ? 1 : -1; swipeWalked = true; }
  }
});
const endStick = (e) => { if (e.pointerId === stickId) { stickId = null; touch.turn = 0; touch.tilt = 0; touch.vert = 0; } };
addEventListener('pointerup', endStick);
addEventListener('pointercancel', endStick);
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');

// ---------- game state ----------
let state = 'title'; // title | play | over
let camMode = 0; // 0: classic (from the shoulder), 1: chase
const rider = createRider();
resetRider(rider);
let score = 0, best = 0;
try { best = Number(localStorage.getItem('rys-rad-waves-best')) || 0; } catch {}
let spitLevel = 0, spitXs = 0; // (the barrel's spit, wave.js spitNow: a blast out of the mouth as a heavy barrel collapses toward it; renderer F.fx)
let burst = 0, burstAmt = 1, msgTimer = 0, rideTime = 0, lastEndText = '', playT = 0, noticeTimer = 0, secSaid = -Infinity, secAhead = null, secPan = 0; // (playT: s since the ride started, the controls hint shows for HINT_S; noticeTimer: a section notice's time left)
const CAM_PAN = params.has('campan');
const HINT_S = 5, NOTICE_S = 2.5, SEC_PAN = 4.5, SEC_PAN_PORTRAIT = 1.5, SEC_SWING = 0.2, SEC_SWING_PORTRAIT = 0.6; // (less of a pan since the user, 2026-11-30: it swung too far to the shoulder (and on a laptop too: SEC_SWING 0.35 -> 0.2, same day); a phone held upright looks only SEC_PAN_PORTRAIT further, its narrow view put the surfer at the edge. With a section coming the camera swings SEC_SWING rad (SEC_SWING_PORTRAIT on a phone held upright, whose narrow view needs to look more along the line to show the shoulder) round behind the surfer and looks SEC_PAN m further down the line)
// A notice at the bottom (the user, 2026-11-29: what's coming, a section, down where the controls hint was).
function notice(text, sub = '') { $('notice').innerHTML = text + (sub ? `<small>${sub}</small>` : ''); noticeTimer = NOTICE_S; } // (burstAmt: how big the splash is, 1 = a wipeout's)
let prevHeading = rider.heading.slice();
let turnSigned = 0, snapSpray = 0, vSnapSpray = 0, lastMove = '', lastMoveTime = -9;
// (a new ride starts the spray over: the particles, and the demo's spit, wipeout burst and snap spray still fading out; they stayed
// in the frame after DROP IN, where the demo's curl and surfer had been; the user, 2026-12-09)
function clearSpray() { renderer.resetParticles?.(); spitLevel = 0; burst = 0; snapSpray = 0; vSnapSpray = 0; }
const pose = createPose();
let lastInput = {};
// Replays (src/replay.js; accounts plan task 2): every ride is recorded (its wave's address, the inputs each step,
// checkpoints); the last one can be watched again or saved, and ?replay=<url> (or dropping a saved file on the page) plays
// one. While a replay plays, `player` feeds the inputs instead of the keys.
let recording = null, lastRecording = null, player = null;
let replayFrom = null; // ('results': a heat's best wave, watched from the results card; the replay goes back there)
// (the URL options that change the physics: a recording keeps them, and a replay reloads with them if they differ)
const PHYS_PARAMS = ['size', 'map', 'moveaccel', 'nosea', 'ridet', 'layback', 'flow', 'rail', 'board'];
// (?board= in the address: the board chosen for this wave, if it isn't the wave's own; recordings keep it)
function syncBoardParam() {
  const u = new URL(location.href);
  if (WAVE.boardChosen) u.searchParams.set('board', WAVE.boardChosen); else u.searchParams.delete('board');
  history.replaceState(null, '', u); params.delete('board'); if (WAVE.boardChosen) params.set('board', WAVE.boardChosen);
}
const physicsParams = () => { const o = {}; for (const k of PHYS_PARAMS) if (params.has(k)) o[k] = params.get(k); return o; };

// Play a recording: the wave from its address (a built break from its payload), the inputs from the recording.
function startReplay(rec) {
  const want = rec.params || {};
  replayFrom = state === 'results' ? 'results' : null;
  if (PHYS_PARAMS.some((k) => (want[k] ?? null) !== (params.get(k) ?? null))) { // (read at load: reload with the recording's)
    try { sessionStorage.setItem('rys-rad-waves-replay', encodeRecording(rec)); } catch {}
    const u = new URL(location.href);
    for (const k of PHYS_PARAMS) { if (want[k] != null) u.searchParams.set(k, want[k]); else u.searchParams.delete(k); }
    u.searchParams.set('replay', 'session'); u.searchParams.delete('play');
    location.replace(u); return;
  }
  if (rec.built) applyBuilt(rec.built);
  setBoards(want.board ? { [rec.wave]: want.board } : {}); // (the board it was ridden on, if not the wave's own)
  useWave(rec.wave); renderer.rebuildWave();
  seedSea(rec.seed); goToWave(rec.n);
  resetRider(rider); clearSpray(); barrelStart = startsInBarrelView() ? BARREL_START_S : 0;
  if (want.ridet && WAVE.bar) { for (let i = 0; i < Number(want.ridet) * 120; i++) stepRide(1 / 120); resetRider(rider); }
  player = createPlayer(rec); recording = null;
  // (the end card's Share / Watch / Save then act on this ride (the user, 2026-12-14): a wave watched from a contest's page, or a
  // dropped file, ended on a card with no way to share it, or one sharing your own last ride instead)
  if (!recap && !vid) lastRecording = rec;
  score = 0; rideTime = 0; playT = 0; noticeTimer = 0; secSaid = -Infinity; secAhead = null; lastMove = ''; lastMoveTime = -9; rideLog = createRideLog();
  state = 'play';
  for (const id of ['title', 'over', 'judge', 'results']) $(id).hidden = true;
  $('replay-badge').hidden = false;
  $('replay-exit').textContent = replayFrom === 'results' ? '✕ Back to results' : '✕ Stop';
  if (!recap && !vid) flash('Replay', `${WAVE.name} · ${(rec.steps * rec.step).toFixed(1)}s`); // (a recap has its own graphics; a video doesn't open on it)
}
// After a replay: did it ride the same as the recording?
function showReplayEnd(s) {
  if (recap) { player = null; recap.rideEnded(); return; } // (a recap: on to its next wave; a recap's video goes on too)
  if (vid) { player = null; $('replay-badge').hidden = true; vid.outro = 0; return; } // (making a video: on to its outro, then tick finishes it)
  const rec = player.rec, e = playerEnd(player, rider), j = rec.result?.judge || { seed: 1, seen: [] };
  const judged = scoreRide(rideLog, { size: (WAVE.judgeK || WAVE.sizeK || 1) * SIZE, seed: j.seed, seen: new Set(j.seen), rules: j.rules ?? 1 }).score; // (a recording from before the rules were kept: the first rules)
  const was = rec.result || {};
  const same = e.sameEnd && s === was.score && judged === was.judged?.score;
  window.__replayResult = { same, score: s, recorded: was.score, judged, recordedJudged: was.judged?.score, drift: e.drift, snaps: player.snaps, steps: e.steps };
  $('over-reason').textContent = same ? 'Replay: the same ride ✓' : `Replay: off by ${e.drift < 1 ? e.drift.toFixed(3) : 'a lot'} (re-synced ${player.snaps}x)`;
  $('over-score').textContent = s;
  $('over-time').textContent = (e.steps * rec.step).toFixed(1);
  $('over-note').textContent = `recorded ${was.score ?? '?'} points · judged ${judged.toFixed(2)} (recorded ${was.judged?.score?.toFixed(2) ?? '?'})`;
  $('replay-badge').hidden = true;
  player = null;
  if (replayFrom === 'results') { // (straight back to the results, with how the replay went)
    replayFrom = null;
    showResults();
    $('results-note').textContent = same ? `Replay: the same ride ✓ · ${judged.toFixed(2)}` : `Replay: off by ${e.drift < 1 ? e.drift.toFixed(3) : 'a lot'}`;
    return;
  }
  showReplayButtons(); showReefLink();
  $('over').hidden = false;
}
// Leave a replay part way (the badge's ✕, or Esc): back to the results it came from, or the end card.
function exitReplay() {
  if (vid) { closeVideo(); return; }
  if (!player) return;
  player = null;
  $('replay-badge').hidden = true;
  if (replayFrom === 'results') { replayFrom = null; showResults(); return; }
  state = 'over';
  showReplayButtons(); showReefLink();
  $('over').hidden = false;
}
$('replay-badge').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); exitReplay(); });
// Switch wave (free surf's end card): back to the title on Free surf, the waves to pick from and DROP IN, with the
// demo surfer riding behind as on arrival.
function toWaves() {
  state = 'title'; player = null;
  for (const id of ['over', 'judge', 'results']) $(id).hidden = true;
  $('replay-badge').hidden = true;
  resetRider(rider);
  $('title').hidden = false;
  showStep('surf');
}
// "View reef and swell settings" under the free-surf end card (the user, 2026-12-01): for a listed wave made in the builder, its
// reef and swell in the builder, read only (builder.html?view=, ui.js VIEWS: Save as new there makes your own copy). Not in a heat
// (it leaves the game) or a replay.
const REEF_VIEWS = { point: 'raglan', queens: 'queens', reef: 'pipeline', haleiwa: 'haleiwa', tunas: 'tunas', hazards: 'hazards' };
function showReefLink() {
  const v = REEF_VIEWS[WAVE.id], a = $('over-reef');
  a.hidden = !v || !!H || !!player;
  if (v) a.href = `builder.html?view=${v}`;
}
$('over-reef').addEventListener('pointerdown', (e) => e.stopPropagation()); // (a tap elsewhere on the card paddles back out; this follows the link)
// The replay buttons on the game-over card and the score sheet (the last ride's recording).
function showReplayButtons() {
  for (const b of document.querySelectorAll('.replay-btns')) b.hidden = !lastRecording;
  for (const b of document.querySelectorAll('.replay-btns [data-act="share"]')) b.hidden = !canMakeVideo(); // (no WebCodecs: Save replay only)
  // Free surf (the user, 2026-11-25): Switch wave instead of Save replay; a heat keeps Save replay (its waves are set)
  for (const b of document.querySelectorAll('.replay-btns [data-act="save"]')) b.hidden = !H;
  for (const b of document.querySelectorAll('.replay-btns [data-act="switch"]')) b.hidden = !!H;
}

// Share video (plans/2026-11-24-share-ride-video.md step 1): the last ride's replay, as it plays, made into an MP4 on the
// device (src/video.js) and handed to the share sheet. While it's made, tick runs one game frame per video frame (a fixed
// 1/30 s, however long the frame takes to draw and encode) and copies each into the video as soon as it's drawn.
let vid = null; // ({ enc, rec, back, ending, p }: the video being made)
let madeVideo = null; // ({ blob, name }: the last one made, for the panel's Share / Save)
const videoPanel = (title, { bar = 0, note = '', ready = false, cancel = '✕ Cancel' } = {}) => {
  $('video').hidden = false;
  $('video-title').textContent = title;
  $('video-bar').style.width = `${Math.round(bar * 100)}%`;
  $('video-bar').parentElement.hidden = ready;
  $('video-note').textContent = note;
  $('video-share').hidden = !ready; $('video-save').hidden = !ready;
  $('video-close').textContent = cancel;
};
// A contest's recap (accounts plan task 17; src/recap-player.js): index.html?recap=<code> rides the final's best waves
// again with broadcast graphics, and makes it a video. The game's own panels and HUD step aside (body.recap).
// &heat=<id>: that heat's recap, once it's closed (an Open contest's round, plans/2026-11-27-open-contests.md step 5).
let recap = null, recapData = null, recapJersey = null;
const RECAP_AFTER = 2.4, RECAP_END = 6;
async function startRecap(code) {
  document.body.classList.add('recap');
  for (const id of ['title', 'over', 'judge', 'results']) $(id).hidden = true;
  $('recap-bar').hidden = false; $('recap-name').textContent = 'Loading the recap…';
  recapData = await loadRecap(code.toUpperCase(), params.get('heat') || null);
  const hd = recapData.heat;
  $('recap-name').textContent = `${recapData.contest.name} · ${hd.final && hd.rounds > 1 ? 'the final' : hd.final ? 'the heat' : `round ${hd.round}, heat ${hd.number}`}`;
  $('recap-exit').href = `contest.html?c=${encodeURIComponent(recapData.contest.code)}`;
  recap = createRecapPlayer(recapData, {
    startReplay: (rec) => startReplay(rec),
    setCam: (m) => { camMode = m; },
    setJersey: (id) => { recapJersey = JERSEYS.find((j) => j.id === id)?.color || null; },
    progress: () => (player ? player.step / Math.max(1, player.rec.steps) : 1),
    canvas,
    onDone: () => {
      if (vid?.recap) vid.ending = true;
      $('recap-again').hidden = false;
    },
  });
  window.__recap = recapData; // (tests)
  recap.start();
  if (params.has('make')) startRecapVideo(); // (&make: the lobby's "Make the recap video", for the host)
}
$('recap-again').addEventListener('click', (e) => { e.stopPropagation(); if (recap && !vid) recap.start(); });
$('recap-video').addEventListener('click', (e) => { e.stopPropagation(); startRecapVideo(); });
// The host's recap video goes up with the contest (the recaps bucket, save_recap), for its page and everyone's profile.
async function keepRecap(blob, seconds) {
  const note = $('video-note'), was = note.textContent;
  note.textContent = `${was} · keeping it with the contest…`;
  try {
    const c = await initAccount(), path = `${recapData.contest.id}/recap.mp4`;
    const up = await c.storage.from('recaps').upload(path, blob, { upsert: true, contentType: 'video/mp4' });
    if (up.error) throw up.error;
    const { error } = await c.rpc('save_recap', { contest_id: recapData.contest.id, video_path: path, seconds: +seconds.toFixed(1) });
    if (error) throw error;
    note.textContent = `${was} · kept on the contest page ✓`;
    window.__recapKept = true; // (tests)
  } catch (err) { console.warn('keep recap', err); note.textContent = `${was} · couldn't keep it with the contest (${err.message})`; }
}
// The recap as an MP4 (the share video's encoder, src/video.js): from the top, one frame at a time, graphics and all.
async function startRecapVideo() {
  if (!recap || vid) return;
  videoPanel('Making the recap video…', { note: 'getting the encoder ready' });
  let enc;
  try { enc = await createVideo(canvas, { bitrate: 3.5e6 }); } catch (err) { videoPanel("Couldn't make a video", { note: err.message, cancel: 'Close' }); return; } // (a lower bitrate than a ride's share video: recaps run a minute or more, and are kept)
  if ($('video').hidden) { enc.cancel(); return; }
  const total = recapData.shown.reduce((a, s) => a + s.rec.steps * s.rec.step + RECAP_AFTER, 0) + RECAP_END;
  vid = { enc, rec: null, back: null, ending: false, p: null, total, recap: true };
  recap.start();
  videoPanel('Making the recap video…', { note: `${enc.w}×${enc.h}` });
}

async function startVideo(from = lastRecording) {
  if (vid || !from || player) return;
  const back = ['over', 'judge', 'results'].find((id) => !$(id).hidden) || 'over';
  const rec = decodeRecording(encodeRecording(from));
  videoPanel('Making your video…', { note: 'getting the encoder ready' });
  let enc;
  try { enc = await createVideo(canvas); } catch (err) { videoPanel("Couldn't make a video", { note: err.message, cancel: 'Close' }); vid = null; madeVideo = null; $('video').dataset.back = back; return; }
  if ($('video').hidden) { enc.cancel(); return; } // (closed while it got ready)
  vid = { enc, rec, back, ending: false, p: null, outro: null, total: Math.min(VIDEO.maxSeconds, rec.steps * rec.step) + VIDEO_OUTRO, heat: heatVideo(enc, from) };
  lastFlash = null;
  startReplay(rec);
  $('replay-badge').hidden = true;
  for (const id of ['over', 'judge', 'results']) $(id).hidden = true;
  videoPanel('Making your video…', { note: `${enc.w}×${enc.h}` });
}
// A ride's video ends on an outro (the user, 2026-12-15: the logo off the ride, "if it works naturally to overlay at the end once
// surfer wipes out and is gone that is fine (1.5 seconds of time displaying logo eased in and out)"): every ride ends in the wipe
// (or the end's jump off) once it's played out, the surfer gone under; the sea runs on VIDEO_OUTRO s more, the surfer not drawn,
// and the logo eases in over VIDEO_LOGO_EASE s in the middle, then out by the last frame.
const VIDEO_OUTRO = 1.5, VIDEO_LOGO_EASE = 0.45;
const outroAlpha = (t) => { const f = Math.min(1, Math.max(0, Math.min(t, VIDEO_OUTRO - t) / VIDEO_LOGO_EASE)); return f * f * (3 - 2 * f); };
// A heat wave's video (the user, 2026-12-16): the move callouts drawn in as they pop on screen, and over the outro a lower third
// with the wave's score (if it's one of your heat's waves); no standings, no other surfers (the recap has those). Free surf: none,
// the ride on its own.
function heatVideo(enc, ride) {
  if (!H) return null;
  const cv = Object.assign(document.createElement('canvas'), { width: enc.w, height: enc.h });
  const me = heatYou(H), i = me.waves.findIndex((w) => w.ride === ride);
  const caption = i >= 0 && Number.isFinite(me.waves[i].score) ? { name: me.name, color: me.jersey?.color, waveNo: i + 1, score: me.waves[i].score } : null;
  return { cv, ctx: cv.getContext('2d'), caption, seen: new Set(), captioned: 0 };
}
// Called each frame while making one, right after the frame is drawn (the canvas is only readable in this task).
function videoFrame() {
  const v = vid;
  if (!v.recap && v.outro == null && v.enc.seconds >= VIDEO.maxSeconds) v.ending = true; // (a long ride: the video stops here, mid-ride, no outro)
  if (v.outro != null && v.outro >= VIDEO_OUTRO - 0.5 / VIDEO.fps) v.ending = true;
  if (v.heat) {
    drawRideOverlay(v.heat.ctx, v.enc.w, v.enc.h, { callout: lastFlash, css: innerWidth, caption: v.heat.caption && { ...v.heat.caption, t: v.outro } });
    if (lastFlash && lastFlash.age < lastFlash.life) v.heat.seen.add(lastFlash.text); // (test/video.mjs)
    if (v.heat.caption && v.outro != null) v.heat.captioned++;
  }
  v.p = v.enc.capture(v.recap ? recap.overlay : v.heat?.cv ?? null, v.outro != null ? outroAlpha(v.outro + 0.5 / VIDEO.fps) : 0);
  $('video-bar').style.width = `${Math.min(100, Math.round(100 * v.enc.seconds / v.total))}%`;
  if (v.ending) v.p = v.p.then(() => finishVideo(v));
  return v.p.catch((err) => videoFailed(v, err));
}
async function finishVideo(v) {
  if (vid !== v) return;
  videoPanel('Finishing…', { bar: 1 });
  const blob = await v.enc.finish();
  vid = null; player = null; state = 'over';
  const name = v.recap ? `rys-rad-waves-recap-${params.get('recap')}.mp4` : `rys-rad-waves-${v.rec.wave}-${new Date().toISOString().slice(0, 16).replace(/[:T-]/g, '')}.mp4`;
  madeVideo = { blob, name, title: v.recap ? `${recapData.contest.name} · Ry's Rad Waves` : `My ride at ${WAVE.name} · Ry's Rad Waves` };
  window.__video = { size: blob.size, frames: v.enc.frames, w: v.enc.w, h: v.enc.h, seconds: v.enc.seconds, blob, // (test/video.mjs)
    heat: v.heat ? { callouts: [...v.heat.seen], caption: v.heat.caption, captioned: v.heat.captioned } : null };
  $('video').dataset.back = v.back;
  videoPanel('Your video is ready', { ready: true, note: `${v.enc.seconds.toFixed(1)} s · ${(blob.size / 1e6).toFixed(1)} MB`, cancel: '✕ Close' });
  if (v.recap && !recapData.heatOnly && recapData.contest.host && currentUser()?.id === recapData.contest.host) keepRecap(blob, v.enc.seconds); // (the host's: kept with the contest; a round's recap (&heat=) isn't the contest's)
}
function videoFailed(v, err) {
  if (vid !== v) return;
  v.enc.cancel(); vid = null; player = null; state = 'over';
  $('video').dataset.back = v.back;
  videoPanel("Couldn't make a video", { note: err?.message || String(err), cancel: 'Close' });
}
// Cancel (while it's made) or close: back to the card it was made from.
function closeVideo() {
  if (vid) { vid.enc.cancel(); $('video').dataset.back = vid.back; vid = null; player = null; state = 'over'; }
  $('replay-badge').hidden = true;
  $('video').hidden = true;
  const back = $('video').dataset.back || 'over';
  if (back === 'results' && H && state !== 'play') { replayFrom = null; showResults(); return; } // (a heat's best wave: back to its results, as they were)
  if (state !== 'play') $(back).hidden = false;
}
$('video').addEventListener('pointerdown', (e) => e.stopPropagation());
$('video-close').addEventListener('click', (e) => { e.stopPropagation(); closeVideo(); });
$('video-share').addEventListener('click', async (e) => {
  e.stopPropagation(); if (!madeVideo) return;
  const r = await shareVideo(madeVideo.blob, madeVideo.name, madeVideo.title).catch((err) => { $('video-note').textContent = `Couldn't share it: ${err?.message || err}`; });
  if (r === 'saved') $('video-note').textContent = 'Saved to your downloads: post it from there';
});
$('video-save').addEventListener('click', async (e) => {
  e.stopPropagation(); if (!madeVideo) return;
  const note = $('video-note');
  try { if ((await saveVideo(madeVideo.blob, madeVideo.name)) === 'photos') note.textContent = 'Saved to Photos ✓'; }
  catch (err) { note.textContent = /denied|access|permission|authoriz/i.test(err?.message || '') ? "Couldn't save: allow Ry's Rad Waves to add to Photos in Settings" : `Couldn't save it: ${err?.message || err}`; }
});
// Save replay: the ride's .json. A download on the website; in the iOS app, where a web view can't download, the share sheet
// with the file (Save to Files, AirDrop...: src/native.js), or on an app built before that, the web view's own share sheet.
async function saveReplay(r = lastRecording) {
  if (!r) return;
  const blob = new Blob([encodeRecording(r)], { type: 'application/json' });
  const name = `rys-rad-waves-${r.wave}-${r.seed}-${r.n}-${new Date().toISOString().slice(0, 16).replace(/[:T-]/g, '')}.json`;
  if (inApp) {
    const title = `My ride at ${WAVE.name} · Ry's Rad Waves (replay)`;
    try {
      if (canShareFiles()) { await shareFile(blob, name, title); return; }
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title }); return; }
    } catch (err) { if (!/cancel|abort/i.test(`${err?.name} ${err?.message}`)) console.warn('save replay', err); return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
for (const b of document.querySelectorAll('.replay-btns button[data-act]')) { // (the end card's and the sheet's; the results card's has its own)
  b.addEventListener('pointerdown', (e) => e.stopPropagation()); // (a tap elsewhere on the card paddles back out)
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (b.dataset.act === 'save') saveReplay();
    else if (b.dataset.act === 'share') startVideo();
    else if (b.dataset.act === 'switch') toWaves();
    else if (lastRecording) startReplay(decodeRecording(encodeRecording(lastRecording)));
  });
}
$('results').addEventListener('pointerdown', (e) => { e.preventDefault(); startOrRestart(); });
for (const id of ['results-watch', 'results-share', 'results-save']) $(id).addEventListener('pointerdown', (e) => e.stopPropagation());
// "Keep your scores" (a guest's live heat, task 12): an email turns the guest session into an account, same id, so the
// results stay theirs. The link lands on the account page to pick a handle.
for (const ev of ['pointerdown', 'keydown']) $('results-claim').addEventListener(ev, (e) => e.stopPropagation());
$('results-claim').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('claim-email').value.trim(), btn = $('results-claim').querySelector('button');
  btn.disabled = true;
  try {
    const c = await initAccount();
    const { error } = await c.auth.updateUser({ email }, { emailRedirectTo: new URL('account.html', location.href).href });
    if (error) throw error;
    $('claim-msg').textContent = `Check ${email}: the link keeps your scores and signs you in, or enter its code here.`;
    $('results-claim').parentElement.querySelector('.code-form')?.remove();
    $('results-claim').after(codeForm(email, { type: 'email_change', onDone: () => { location.href = 'account.html'; } })); // (as the link: pick a handle there)
  } catch (err) { $('claim-msg').textContent = describeAuthError(err); }
  btn.disabled = false;
});
$('board').addEventListener('pointerdown', (e) => { e.stopPropagation(); $('board').classList.toggle('open'); }); // (a phone: tap for every row)
if (HEAT_END) {
  $('heat-note').hidden = false;
  $('heat-note').textContent = `Heat · ${HEAT_END.minutes ? `${HEAT_END.minutes} min` : `${HEAT_END.waves} waves`} · best two waves${params.get('bots') === '0' ? '' : ` · ${params.has('bots') ? Number(params.get('bots')) : 3} rivals`}`;
  $('score').parentElement.hidden = true; $('best').parentElement.hidden = true; // (the board stands in for the points)
  const left = $('score').parentElement.parentElement; // (the board takes the top left; the tube meter sits under it)
  left.classList.add('hud-left'); left.prepend($('board')); left.append($('board-pop'));
}
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0]; if (!f) return;
  try { startReplay(decodeRecording(await f.text())); } catch (err) { showError(`Replay: ${err.message}`); }
});

const ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
// A new heat: its seed (?seed=, else random) is the sea's, so its waves come in order from wave 0.
function startHeat() {
  const seed = params.has('seed') ? Number(params.get('seed')) : 1 + Math.floor(Math.random() * 2 ** 30);
  H = LIVE
    ? createHeat({ seed, end: HEAT_END, you: LIVE.name, jersey: params.get('jersey'), rivals: LIVE.entrants.filter((e) => e.id !== LIVE.entrantId) })
    : createHeat({ seed, end: HEAT_END, bots: params.has('bots') ? Number(params.get('bots')) : 3, jersey: params.get('jersey') || cachedProfile()?.jersey });
  if (LIVE && !live) {
    connectLive(LIVE, {
      wave: (w) => { // (anyone's scored wave: yours too, after a reload)
        const mine = w.entrant_id === LIVE.entrantId, s = mine ? heatYou(H) : H.surfers.find((x) => x.id === w.entrant_id);
        if (addRivalWave(H, mine ? 'you' : w.entrant_id, { n: w.wave_no, score: w.score, at: w.caught_s }) && s && !mine) heatPop(s.name, w.score, s.jersey.color);
      },
      closed: ({ entries, rides }) => {
        for (const r of rides) addRivalWave(H, r.entrant_id === LIVE.entrantId ? 'you' : r.entrant_id, { n: r.wave_no, score: Number(r.score) });
        H.mine = (entries || []).find((x) => x.entrant_id === LIVE.entrantId) || null; // (the server's place, and in a bracket whether you went through)
        H.final = true; H.done = true;
        if (state === 'results') showResults();
      },
      note: (code) => flash(code === 'after_horn' ? 'After the horn' : 'Not counted', "that wave didn't count"),
    }).then((l) => { live = l; window.__live = l; }).catch((e) => showError(`Live heat: ${e.message}`));
  }
  if (WAVE.boardChosen) { setBoards({}); useWave(WAVE.id); renderer.rebuildWave(); syncBoardParam(); } // (a heat rides the wave's own board)
  window.__heat = H;
  seedSea(H.seed);
  heat.scores = []; heat.seen = new Set();
  boardKey = '';
  // (a built break's loop never ends: a heat rides its full ride, the contests plan)
  if (WAVE.id === 'built' && WAVE.ridges?.loop) { applyBuilt({ ...WAVE.built, mode: 'full' }); useWave('built'); renderer.rebuildWave(); }
  // back in a live heat after a reload: your scored waves are on the board before you can catch another (so the next one
  // is numbered after them), and the sea goes on from the next wave of the set, as it would have without the reload
  const ridden = LIVE?.ridden || [];
  if (ridden.length) { for (const w of ridden) addRivalWave(H, 'you', w); SEA.n = Math.max(...ridden.map((w) => w.n)) - 1; } // (the drop-in's nextWave() then rides wave n: 0-based, the last you rode + 1)
  $('results').hidden = true;
}
// The end of a heat: places, totals, best two; watch your best wave; a new heat.
function showResults() {
  state = 'results';
 
  const st = standings(H), me = st.find((r) => r.surfer.you), f2 = (x) => x.toFixed(2);
  const open = !!LIVE?.open; // (an Open heat: just you on the board; the results come out when the round closes)
  const waiting = H.live && !H.final && !open; // (a live heat: until the server closes it, the places aren't final)
  if (H.live && live) {
    const saving = live.finish();
    if (open && !H.final && !H.saving) { H.saving = true; saving.then(() => { H.final = true; if (state === 'results') showResults(); }); }
  }
  const place = H.mine?.place || me.place, round = LIVE?.bracket && !LIVE.final; // (a bracket round before the final)
  $('results-title').textContent = open ? (LIVE.condensed ? `${LIVE.final ? (LIVE.rounds > 1 ? 'Final' : 'Heat') : `Round ${LIVE.round}`} surfed` : 'Heat surfed') : waiting ? 'Waiting…' : round ? (H.mine?.advanced ? "You're through!" : 'Knocked out') : place === 1 ? 'You win!' : `${ordinal(place)} place`;
  $('results').classList.toggle('waiting', waiting);
  $('results-go').innerHTML = !H.live ? '<span class="desk">Space for a new heat</span><span class="mob">Tap for a new heat</span>'
    : open && !H.final ? 'Saving your waves…'
    : open ? '<span class="desk">Space to go back to the contest</span><span class="mob">Tap to go back to the contest</span>'
    : waiting ? 'Waiting for the others to finish their waves…'
    : LIVE?.final ? '<span class="desk">Space for the results and the recap</span><span class="mob">Tap for the results and the recap</span>' // (the last heat: the lobby offers the recap)
    : '<span class="desk">Space to go back to the contest</span><span class="mob">Tap to go back to the contest</span>';
  const guest = H.live && H.final && currentUser()?.is_anonymous;
  $('results-claim').hidden = !guest;
  $('results-sub').textContent = `${LIVE?.condensed ? (LIVE.final ? (LIVE.rounds > 1 ? 'Final · ' : '') : `Round ${LIVE.round} of ${LIVE.rounds} · `) // (Condensed: a session, no heat number yet)
    : LIVE?.bracket && LIVE.round > 1 && LIVE.final ? 'Final · ' : LIVE?.bracket && !LIVE.final ? `Round ${LIVE.round} · Heat ${LIVE.heatNo} · ` : ''}${H.end.minutes ? `${H.end.minutes} min heat` : `${H.end.waves} wave heat`} · ${WAVE.name}${open ? (LIVE.condensed ? ' · the bracket is played out when the window closes' : ' · everyone\'s scores come out when the round closes') : ''}`;
  $('results-rows').innerHTML = st.map((r) => `<div class="rr${r.surfer.you ? ' you' : ''}"><span class="pl">${open ? '' : r.place}</span><i style="background:${r.surfer.jersey.color}"></i><span class="nm">${r.surfer.name}</span><span class="bt">${r.top.map(f2).join(' + ') || '-'}</span><b>${f2(r.total)}</b></div>`).join('');
  const best = heatYou(H).waves.filter((w) => w.ride).sort((a, b) => b.score - a.score)[0];
  $('results-watch').hidden = !best;
  // (and share or save it, as from a ride's own end card (the user, 2026-12-14: no way to share the best wave at the end of a
  // contest's heat or a practice heat): Share video makes it from the replay, Save replay its file)
  $('results-share').hidden = !best || !canMakeVideo(); $('results-save').hidden = !best;
  $('results-note').textContent = '';
  $('results-watch').onclick = (e) => { e.stopPropagation(); if (best) startReplay(decodeRecording(encodeRecording(best.ride))); };
  $('results-share').onclick = (e) => { e.stopPropagation(); if (best) startVideo(best.ride); };
  $('results-save').onclick = (e) => { e.stopPropagation(); if (best) saveReplay(best.ride); };
  for (const id of ['over', 'judge', 'title']) $(id).hidden = true;
  $('results').hidden = false;
  window.__heatResults = st.map((r) => ({ name: r.surfer.name, place: r.place, total: r.total }));
  window.__heatFinal = !waiting;
}
// The board (top left, while a heat is on): the clock, one row a surfer by place, your row lit, what each needs.
function drawBoard() {
  const el = $('board');
  el.hidden = !H || state === 'title' || state === 'results';
  if (el.hidden) return;
  const st = standings(H), f2 = (x) => x.toFixed(2), clock = H.done ? 'FINAL' : H.horn ? 'HORN' : clockText(H);
  const key = clock + JSON.stringify(st.map((r) => [r.surfer.id, r.total])) + el.classList.contains('open');
  if (key === boardKey) return;
  boardKey = key;
  const mi = st.findIndex((r) => r.surfer.you);
  $('board-clock').textContent = clock;
  $('board-rows').innerHTML = st.map((r, i) => {
    const need = r.need && !H.done ? (r.need.combo ? 'combo' : `${f2(r.need.score)} ${r.need.for === 'adv' ? 'to adv' : 'to win'}`) : '';
    return `<div class="br${r.surfer.you ? ' you' : ''}${Math.abs(i - mi) > 1 ? ' far' : ''}"><i style="background:${r.surfer.jersey.color}"></i><span class="nm">${r.surfer.name}</span><b>${f2(r.total)}</b><span class="bt">${r.top.map(f2).join(' ')}</span><span class="nd">${need}</span></div>`;
  }).join('');
}
function heatPop(name, sc, color) {
  const el = $('board-pop');
  el.innerHTML = `<i style="background:${color}"></i>${name} <b>${sc.toFixed(2)}</b>`;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  popTimer = 2.5;
}

function startOrRestart() {
  if (state === 'play' || recap) return; // (a recap plays itself: taps and keys don't start a ride)
  if (HEAT_END) {
    if (H && !H.done && !canCatch(H)) checkOver(H, false); // (the horn has gone, or you've ridden your waves)
    if (H?.live && H.done) { // (a live heat: the results, then back to the contest once they're final)
      if (state !== 'results') showResults();
      else if (H.final) location.href = `index.html?contest=${encodeURIComponent(LIVE.code)}`;
      return;
    }
    if (H && H.done && state !== 'results') { showResults(); return; }
    if (!H || H.done) startHeat();
  }
  state = 'play';
 
  nextWave(); // the next wave of the set (its own size)
  resetRider(rider); clearSpray(); // (none of the demo's spray carried into your ride)
  barrelStart = startsInBarrelView() ? BARREL_START_S : 0;
  if (params.has('xs')) { rider.xs = Number(params.get('xs')); rider.t = 13.0; rider.pos = frameAt(rider.xs, rider.t).P; }
  // (testing airs: ?air=<xs> starts heading straight up into the lip that far from the curl, fast enough for an air)
  if (params.has('air')) { rider.xs = Number(params.get('air')) || 0.5; rider.t = 7.5; rider.phi = 1.35; rider.speed = 13; rider.pos = frameAt(rider.xs, rider.t).P; }
  // (testing a wave with a bar: ?ridet=<s> runs the wave on that long before you drop in, e.g. to see its closeout)
  if (params.has('ridet') && WAVE.bar) { for (let i = 0; i < Number(params.get('ridet')) * 120; i++) stepRide(1 / 120); resetRider(rider); }
  score = 0; rideTime = 0; playT = 0; noticeTimer = 0; secSaid = -Infinity; secAhead = null; lastMove = ''; lastMoveTime = -9; // (each ride: its clock starts at 0, so the last ride's move would count as a repeat)
  if (rider.paddle > 0) notice('Paddle in!', '<span class="desk">hold ↑ to paddle, ←/→ to turn</span><span class="mob">hold a finger down to paddle, slide it sideways to turn</span>; you pop up as it carries you');
  rideLog = createRideLog(); // (always: the recording keeps the judged score; the sheet shows with ?judge)
  player = null;
  recording = createRecording({ wave: WAVE.id, built: WAVE.id === 'built' ? WAVE.built : null, seed: SEA.seed, n: SEA.n, params: physicsParams(), styling: currentStyle(), surfer: currentBody(), stance: currentStance() || WAVE.stance || 'goofy', ...(currentHat() ? { hat: currentHat() } : {}) });
  $('replay-badge').hidden = true;
  $('title').hidden = true;
  $('over').hidden = true;
  $('judge').hidden = true;
  // (no wave-of-set count or face size: the user, 2026-11-18; sets still vary the waves. A simulated wave (a bar)
  // names which one it is and its swell: the user, 2026-11-19, to compare them)
  const m = WAVE.bar && RIDE.map;
  if (H) { heatCaughtAt = H.time; flash('Drop in!', `wave ${heatYou(H).waves.length + 1}${H.end.waves ? ` of ${H.end.waves}` : ` · ${clockText(H)} left`}`); return; }
  flash('Drop in!', m ? `Wave ${m.wave}${m.swell ? ` · ${m.swell}` : ''}` : '');
}

// The score sheet after a judged wave: the maneuvers in the judges' shorthand, the five scores (the high and low struck out),
// the result and its grade, and the heat so far (best two waves).
function showScoreSheet(judge, counted = true) {
  const res = scoreRide(rideLog, { size: (WAVE.judgeK || WAVE.sizeK || 1) * SIZE, seed: judge.seed, seen: heat.seen, rules: judge.rules });
  for (const it of res.items) heat.seen.add(it.key);
  heat.scores.push(res.score);
  const n = heat.scores.length, h = heatTotal(heat.scores), f2 = (x) => x.toFixed(2);
  $('judge-wave').textContent = H ? `Wave ${heatYou(H).waves.length}${counted ? '' : ' · after the horn'}` : `Wave ${n}`;
  $('judge-score').textContent = f2(res.score);
  $('judge-grade').textContent = res.grade;
  $('judge-moves').textContent = res.sheet;
  $('judge-reason').textContent = rider.wipeReason || '';
  $('judge-panel').innerHTML = res.judges.map((j) => `<div class="jd${j.dropped ? ' drop' : ''}"><b>${j.score.toFixed(1)}</b><small>${j.name} · ${j.likes}</small></div>`).join('');
  $('judge-heat').innerHTML = `Heat <b>${f2(h.total)}</b> <small>best two: ${h.top.map(f2).join(' + ')}${n > 2 ? ` · all: ${heat.scores.map(f2).join(', ')}` : ''}</small>`;
  if (H) { // (heat mode: your place and what you need, from the board)
    const st = standings(H), me = st.find((r) => r.surfer.you), b = heatYou(H).waves;
    const need = me.need ? (me.need.combo ? ' · needs a combination' : ` · needs ${f2(me.need.score)} ${me.need.for === 'adv' ? 'to advance' : 'to win'}`) : me.place === 1 ? ' · in the lead' : '';
    $('judge-heat').innerHTML = counted ? `Heat <b>${f2(me.total)}</b> <small>${ordinal(me.place)} of ${st.length}${need}${b.length > 2 ? ` · all: ${b.map((w) => f2(w.score)).join(', ')}` : ''}</small>`
      : `<small>Caught after the horn: it doesn't count</small>`;
    $('judge-go').innerHTML = canCatch(H) ? '<span class="desk">Space to paddle back out</span><span class="mob">Tap to paddle back out</span>' : 'The results';
    // (the next wave waits for you: Space or a tap (the user, 2026-11-29: it went on by itself after 6 s))
  }
  $('judge').hidden = false;
}

function flash(text, sub = '') {
  if (H) sub = sub.replace(/\s*\+\d+$/, ''); // (a heat is judged: the arcade points don't count, the move's name stays)
  $('msg').innerHTML = text + (sub ? `<small>${sub}</small>` : '');
  $('msg').classList.remove('pop');
  void $('msg').offsetWidth;
  $('msg').classList.add('pop');
  msgTimer = 1.6;
  if (!vid || (player && vid.outro == null)) lastFlash = { text, sub, age: 0, life: msgTimer }; // (a heat wave's video draws it in, videoFrame: only the replayed ride's, not the heat clock's over the outro)
}
let lastFlash = null;

function handleEvents() {
  for (const e of rider.events) {
    if (e.type === 'noseride' && e.time > 0.3) {
      const pts = Math.round(150 + e.time * 250 + (e.tenTime || 0) * 250); // (time on hang ten counts double)
      score += pts;
      flash(e.time > 3 ? 'LONG NOSERIDE!' : 'Noseride', `${e.time.toFixed(1)}s on the nose${e.tenTime > 0.3 ? `, ${e.tenTime.toFixed(1)}s hang ten` : ''}  +${pts}`);
    }
    if (e.type === 'stall') flash('Stall', 'scrubbing speed off the tail');
    if (e.type === 'barrelEnter') flash('In the barrel!', 'drop from high to drive forward · stay off the roof');
    // (a closing section: pulled into its barrel or floating over it, it carries you through; rider.js stepCloseout)
    if (e.type === 'closeout' && e.how === 'barrel') flash('Pulled into the closeout!', 'stay off the roof · it spits you out the far end');
    if (e.type === 'closeoutMade' && e.how === 'float') { score += 400; flash('Over the section!', 'back on the open face  +400'); }
    if (e.type === 'barrelExit' && e.time > 0.4) {
      // Time in the tube, more the deeper you got.
      const avg = e.avgDepth || 0; // 0 at the exit .. 1 at the pinch
      const pts = Math.round(e.time * 600 * (1 + avg * 3));
      score += pts;
      flash(e.closeout ? 'THROUGH THE CLOSEOUT!' : avg > 0.5 ? 'DEEP BARREL!' : 'Tubed!', `${e.time.toFixed(1)}s, ${Math.round(avg * 100)}% deep  +${pts}`);
    }
    if (e.type === 'land') {
      const table = { 0: ['Air!', 300], 180: ['Air reverse!', 600], 360: ['Air 360!', 1200], 540: ['Air 540!!', 2000], 720: ['Air 720!!!', 3200] };
      let [name, base] = table[Math.min(720, e.spins)] || table[0];
      // (a flip, rider.js stepAir: on top of the spins; the user, 2026-11-30)
      if (e.flips) { const fl = `${Math.abs(e.flips) > 1 ? `Double ` : ''}${e.flips > 0 ? 'Backflip' : 'Front flip'}`; name = e.spins ? `${fl} ${e.spins}!!` : `${fl.toUpperCase()}!!!`; base += 4000 * Math.min(2, Math.abs(e.flips)); }
      const pts = Math.round(base * (e.big ? 1.5 : 1)); // launched right off the whitewater: bigger air
      score += pts;
      flash(e.big ? `BIG ${name.toUpperCase()}` : name, `${e.backwards ? 'landed backwards  ' : ''}+${pts}`);
    }
    if (e.type === 'move') {
      const MOVES = {
        bottomTurn: ['Bottom turn', 100, 0],
        topTurn: ['Top turn', 150, 0.15],
        snap: ['SNAP!', 500, 0.35],
        verticalSnap: ['VERTICAL SNAP!', 800, 0.5],
        hang5: ['HANG FIVE!', 250, 0],
        hang10: ['HANG TEN!', 500, 0],
        check: ['CHECK TURN', 200, 0.25],
        reentry: ['RE-ENTRY!', 700, 0.4],
        floater: ['FLOATER!', 600, 0.3],
        revert: ['Revert', 150, 0.35],
        lip180: ['pocket 180', 250, 0.3], // (was '180 off the top': the user, 2026-12-19)
        rebound: ['REBOUND!', 500, 0.4],
        rebound180: ['REBOUND 180!', 750, 0.45],
        slash: ['SLASH!', 400, 0.6],
        layback: ['LAYBACK SNAP!', 600, 0.6],
        roundhouse: ['ROUNDHOUSE!', 450, 0.5],
      };
      // Bottom and top turns aren't called out as moves: they just add points.
      const quiet = e.move === 'bottomTurn' || e.move === 'topTurn';
      let [name, base, spray] = MOVES[e.move] || ['Nice', 100, 0];
      if (WAVE.moveNames && WAVE.moveNames[e.move]) name = WAVE.moveNames[e.move]; // (e.g. the longboard's dropknee turn)
      if (e.move === 'slash' && e.tube) { name = 'BARREL SLASH!'; base = 650; }
      if (e.move === 'floater' && e.closeout) name = 'FLOATING THE SECTION!';
      // Repeating the same move back to back pays less; linking a bottom
      // turn into a move pays more.
      const repeat = !quiet && e.move === lastMove && rider.time - lastMoveTime < 1.2;
      if (!quiet) { lastMove = e.move; lastMoveTime = rider.time; }
      const pts = Math.round(base * (e.combo ? 1.5 : 1) * (repeat ? 0.4 : 1));
      score += pts;
      snapSpray = Math.max(snapSpray, spray);
      if (e.move === 'verticalSnap') vSnapSpray = 0.4; // (the big fan off the tail as it comes round: vertical-snap-4)
      if (e.move === 'layback') vSnapSpray = 0.45; // (a layback snap throws the same big fan up the face behind it: steep-slash-3..5)
      if (!quiet) flash(e.combo ? `${name}` : name, `${e.combo ? 'bottom turn combo  ' : ''}+${pts}`);
    }
    if (e.type === 'fallsLand') { burst = 0.3; burstAmt = 1; } // the lip lands with you in it
    if (e.type === 'stepSplash') { burst = 0.2; burstAmt = 0.3; } // (stepping off: a small splash as you drop in)
    if (e.type === 'wipe') {
      if (!e.ended) { burst = 0.3; burstAmt = 1; } // (the end of the wave isn't a fall: no wipeout splash)
      flash(e.kick ? 'KICKED OUT!' : e.ended ? 'END OF THE WAVE!' : 'WIPEOUT!', e.reason);
    }
  }
}

// ---------- camera ----------
let camPos = [-6, 4, 12], camTarget = [0, 1, 0], aspectNow = 1.6, camPeel = PEEL_SPEED, camSeq = -1; // (camPeel: the smoothed peel speed the camera eases in)
// ... and keeping at least `room` from the water all the way (the barrel view's spot: it comes in toward you as the curving tube's
// wall closes across its view of you, before it's across it; the user, 2026-12-10: deep in Pipe it trailed behind the wall)
function clearViewRoom(a, b, room = 0.25) {
  if (!clearView(a, b)) return false;
  for (let k = 1; k < 12; k++) {
    const f = k / 12, q = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    if (distToSlice(slice(q[0], 6), q[2], q[1]) < room) return false;
  }
  return true;
}
// Is there open air all the way from a to b? (no water surface crossed)
function clearView(a, b) {
  for (let k = 1; k < 16; k++) {
    const f = k / 16, q = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    if (verticalHits(slice(q[0], 6), q[2]).filter((hit) => hit.y > q[1]).length % 2 === 1) return false;
  }
  return true;
}
// The most open spot inside the tube (as far from the water as it can get),
// used to lift the barrel view into the middle of the tube.
const TUBE_CAM_MIN_ROOM = 0.7; // at least this far from any water (m)
function airWithRoof(sl, z, y) {
  const above = verticalHits(sl, z).filter((h) => h.y > y);
  if (above.length % 2 === 1 || !above.length) return false; // in the water, or open sky
  return above.reduce((a, b) => (b.y < a.y ? b : a)).ny < 0; // the nearest water above is the roof
}
function distToSlice(sl, z, y) {
  let best = Infinity;
  for (let i = 0; i < sl.count - 1; i++) {
    const az = sl.z[i], ay = sl.y[i], dz = sl.z[i + 1] - az, dy = sl.y[i + 1] - ay;
    const u = Math.max(0, Math.min(1, ((z - az) * dz + (y - ay) * dy) / (dz * dz + dy * dy || 1)));
    best = Math.min(best, Math.hypot(z - az - dz * u, y - ay - dy * u));
  }
  return best;
}
// The most open point inside the tube at xs (a little favoring the rider's
// height), or null if there's no room in the tube there.
function tubeCenter(xs, nearY) {
  const sl = slice(xs, 6);
  let zMin = Infinity, zMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (let i = 0; i < sl.count; i++) {
    if (sl.y[i] < -4) continue;
    zMin = Math.min(zMin, sl.z[i]); zMax = Math.max(zMax, sl.z[i]);
    yMin = Math.min(yMin, sl.y[i]); yMax = Math.max(yMax, sl.y[i]);
  }
  let best = null;
  const N = 28;
  for (let a = 0; a <= N; a++) for (let b = 0; b <= N; b++) {
    const z = zMin + ((zMax - zMin) * a) / N, y = yMin + ((yMax - yMin) * b) / N;
    if (!airWithRoof(sl, z, y)) continue;
    const room = distToSlice(sl, z, y);
    if (room < TUBE_CAM_MIN_ROOM) continue;
    const score = nearY === Infinity
      ? Math.min(room, 1.4) + 0.3 * y // up toward the top of the tube, keeping some room
      : Math.min(room, 2.2) - 0.35 * Math.abs(y - nearY); // roomy enough, then as level with the surfer as it can be
    if (!best || score > best.score) best = { z, y, room, score };
  }
  return best;
}

// The middle of the tube at xs (the user, 2026-12-10: the barrel view centred in the circle / oval of the barrel as it collapses,
// keeping the lip out of the way): the point of air under the lip (water below, the lip's underside above) furthest from any
// water: the centre of the oval, however small it has got. Found column by column across where the tube is, then refined; null
// once it has closed (no air under a roof, or less than minRoom).
function tubeMiddle(xs, minRoom = 0.15) {
  const sl = slice(xs, 6);
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < sl.count; i++) if (sl.y[i] >= -4) { zMin = Math.min(zMin, sl.z[i]); zMax = Math.max(zMax, sl.z[i]); }
  if (!(zMax > zMin)) return null;
  const gaps = (z) => { // (the air under a roof in the column at z: [low, high])
    const h = verticalHits(sl, z).sort((a, b) => a.y - b.y), out = [];
    for (let k = 0; k < h.length - 1; k++) if (h[k].ny > 0 && h[k + 1].ny < 0) out.push([h[k].y, h[k + 1].y]);
    return out;
  };
  let tz0 = Infinity, tz1 = -Infinity; // (where across the wave the tube is)
  const NZ = 240;
  for (let a = 0; a <= NZ; a++) { const z = zMin + ((zMax - zMin) * a) / NZ; if (gaps(z).length) { tz0 = Math.min(tz0, z); tz1 = Math.max(tz1, z); } }
  if (!(tz1 >= tz0)) return null;
  const dz = (zMax - zMin) / NZ; tz0 -= dz; tz1 += dz;
  let best = null;
  // (air by the count of surfaces above it too, airWithRoof: once the lip has landed the outline crosses itself, and a gap between
  // a surface facing up and one facing down can be inside the water) (all kept, `pts`: the next most central, tubeMiddle's alt)
  const pts = [];
  const look = (z, y) => { if (!airWithRoof(sl, z, y)) return; const room = distToSlice(sl, z, y); pts.push({ z, y, room }); if (!best || room > best.room) best = { z, y, room }; };
  for (let a = 0; a <= 32; a++) {
    const z = tz0 + ((tz1 - tz0) * a) / 32;
    for (const [lo, hi] of gaps(z)) for (let b = 1; b < 10; b++) look(z, lo + ((hi - lo) * b) / 10);
  }
  if (!best) return null;
  for (let r = 0; r < 2; r++) { // (refined round the best)
    const sz = ((tz1 - tz0) / 32) / (r + 1), sy = best.room / (2 * (r + 1)), c = best;
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) look(c.z + (sz * a) / 3, c.y + (sy * b) / 3);
  }
  if (best.room < minRoom) return null;
  // (and the others, most central first, for when the very middle can't see you: the barrel view, deep in a curving tube)
  best.alt = () => pts.filter((q) => q.room >= Math.max(minRoom, TUBE_CAM_ROOM)).sort((a, b) => b.room - a.room);
  return best;
}

let lastShot = '';
let closeHeading = null, chaseHeading = null; // (the front-on close-up's and the chase view's eased headings, camMode 4 and 1)
const CLOSE_BACK = 6.5, CLOSE_UP = 1.7; // (the front-on close-up: how far ahead of the surfer and how high, m; was 3.2, 1.0)
const CHASE_BACK = 8.5, CHASE_UP = 2.4;
const CREST_FRONT = 1.5, CREST_OVER = 2.5; // (m: the chase view and close-up stay this far in front of the crest, and at most this far above it there) // (the chase view: how far behind and how high, m; was 5.5, 1.6)
// Barrel view: on when you're in the barrel and off when you come out of it, at
// the same point (2026-11-17, the user; it used to stay on until you were
// TUBE_VIEW_OUT out on the shoulder). The barrel itself only ends once you're
// properly out from under the lip (rider.js), and after any switch the view
// holds for VIEW_HOLD before it can switch again, so it can't flick back and
// forth right at the lip.
// tubeBlend eases the camera up into the tube and back down.
// (2026-11-28, the user: on a built wave with short, uneven barrel sections it still glitched in and out, about every
// second: smooth it and cap how often it changes.) Now the view also waits for the barrel to last: it goes in once you've
// been in the barrel VIEW_IN, and out once you've been out of it VIEW_OUT, so a flick under the lip or a moment out between
// two sections doesn't cut; and after a switch it holds VIEW_HOLD (was 1 s) before it can switch again.
const VIEW_HOLD = 2.0, VIEW_IN = 0.3, VIEW_OUT = 0.6; // (s)
let viewHold = 0, viewDwell = 0, lostSight = 0;
const LOST_SIGHT = 0.05; // (s: a frame or two, not a flicker of the lip)
const TUBE_CAM_BACK = 5.5, TUBE_CAM_UP = 1.5; // barrel view: this far behind and above the surfer (m)
// ... and never closer behind them than this (the user, 2026-12-10: it could end up right in their back)
const TUBE_CAM_MIN_BACK = 2.5;
let camSnaps = 0; // (tests: how often the barrel view's last check had to move it, __dbg.cs)
const TUBE_EASE = 5; // (/s: the barrel view's spot around you)
let tubeView = false, tubeBlend = 0, camBack = TUBE_CAM_BACK, camBackWant = TUBE_CAM_BACK, lastTubeSpot = null;
// Starting in the barrel view (the user, 2026-12-09: try Pipe from the drop-in in the barrel view): from DROP IN the view stays the
// barrel view until you're first in the barrel (then the usual rules: out once you've been out of it VIEW_OUT), or BARREL_START_S
// goes by without one. ?startview=barrel on any wave with a barrel (it was Pipe's default for a day).
const BARREL_START_S = 6;
let barrelStart = 0; // (s left of the start in the barrel view; 0: off)
const startsInBarrelView = () => params.get('startview') === 'barrel'; // (Pipe's default until 2026-12-09, the user: back to the usual view; ?startview=barrel to try it)
function insideWaterAt(q) { return verticalHits(slice(q[0], 6), q[2]).filter((hit) => hit.y > q[1]).length % 2 === 1; }
function updateTubeView(dt) {
  if (!WAVE.tube || rider.mode !== 'surf' || state === 'title') { tubeView = false; tubeBlend = 0; viewHold = 0; viewDwell = 0; return; }
  if (barrelStart > 0) {
    barrelStart = rider.tube ? 0 : Math.max(0, barrelStart - dt);
    if (barrelStart > 0 || rider.tube) { tubeView = true; viewDwell = 0; }
  }
  viewHold = Math.max(0, viewHold - dt);
  viewDwell = !!rider.tube !== tubeView ? viewDwell + dt : 0; // (how long the barrel has disagreed with the view)
  if (viewHold === 0 && viewDwell >= (tubeView ? VIEW_OUT : VIEW_IN)) { tubeView = !tubeView; viewHold = VIEW_HOLD; viewDwell = 0; }
  // (out of the barrel and the barrel view has lost sight of you, LOST_SIGHT: back to the riding view now, not after VIEW_OUT or
  // a hold: you're out past the lip, and from inside the tube it's between you and the camera; the user, 2026-12-10)
  lostSight = tubeView && !rider.tube && barrelStart === 0 && !clearView(camPos, [rider.pos[0], rider.pos[1] + 0.9, rider.pos[2]]) ? lostSight + dt : 0;
  if (lostSight >= LOST_SIGHT) { tubeView = false; viewHold = VIEW_HOLD; viewDwell = 0; lostSight = 0; }
  const inTube = rider.tube ? 1 : 0;
  tubeBlend += (inTube - tubeBlend) * (1 - Math.exp(-dt * 3));
}
// The camera's vertical field of view: wider on a phone held upright.
const fovFor = (aspect) => (aspect < 1 ? 1.15 : 0.95);
// The surfer stays on the screen (the user, 2026-11-29: panning ahead for a section lost them off the side of a phone): if
// the point `s` is outside the middle VIEW_KEEP of the frame either way, the camera turns toward it, just enough. It works on
// the eased camera, so it holds whatever the shot or the easing is doing, on any screen shape.
const VIEW_KEEP = 0.6;
function keepRiderInView(s) {
  const tY = Math.tan(fovFor(aspectNow) / 2) * VIEW_KEEP, tX = tY * aspectNow;
  const fits = (t) => {
    const f = v3.norm(v3.sub(t, camPos)), r = v3.norm(v3.cross(f, [0, 1, 0])), u = v3.cross(r, f), d = v3.sub(s, camPos);
    const z = v3.dot(d, f);
    return z > 0.5 && Math.abs(v3.dot(d, r)) <= tX * z && Math.abs(v3.dot(d, u)) <= tY * z;
  };
  if (fits(camTarget)) return;
  // (the least turn toward the surfer that fits: a step part way from the target to them, found by halving)
  let lo = 0, hi = 1;
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (fits(v3.add(camTarget, v3.mul(v3.sub(s, camTarget), m)))) hi = m; else lo = m; }
  camTarget = v3.add(camTarget, v3.mul(v3.sub(s, camTarget), hi));
}

function updateCamera(dt) {
  updateTubeView(dt);
  let shot = 'surf';
  const p = rider.pos;
  let want, look;
  if (camMode === 3) {
    // Channel photo (testing): fixed out in the channel, looking at the curl
    // and the barrel side-on, like a photo from the channel.
    const sc = WAVE.scale / 1.75;
    want = [8 * sc, 2.0 * sc, 34 * sc];
    look = [0, 3.0 * sc, 3];
    // (?photo=x,y,z[,lx,ly,lz]: placed elsewhere, at Pipe's size scale, e.g. down the line from the beach looking back into the
    // barrel as the user's Pipe sequence was shot, 2026-12-07: ?cam=3&photo=26,6,28,-6,3,2)
    if (params.has('photo')) { const v = params.get('photo').split(',').map(Number); want = [v[0] * sc, v[1] * sc, v[2] * sc]; if (v.length >= 6) look = [v[3] * sc, v[4] * sc, v[5]]; }
    shot = 'photo';
  } else if (camMode === 5) {
    // (was 4 too, before the front-on close-up below, so recaps' cut to the close-up got this instead: a camera fixed behind the
    // curl, the surfer riding through it; the user's recap video, 2026-12-18)
    // Barrel view (testing, ?cam=5): in the middle of the tube `?camx=` m behind the curl (default 7, where the barrel camera sits
    // with the surfer a couple of metres in), looking out along the wave, as the barrel camera does; no surfer needed.
    const back = params.has('camx') ? Number(params.get('camx')) : 7;
    const c = tubeCenter(-back, 1.5 * (WAVE.sizeK || 1));
    want = c ? [-back, params.has('camy') ? Number(params.get('camy')) : c.y, c.z] : [-back, 2, 2];
    look = [want[0] + 12, want[1] - 0.3, want[2]];
    shot = 'photo';
  } else if (tubeView && camMode !== 2) {
    // The barrel view: right behind the surfer, looking out along the wave.
    // In the tube it rises into the middle of the tube (the most open spot
    // there); coming out it eases back down to just behind you, and it only
    // slides in closer if water would be in the way. Everything moves
    // smoothly (it used to pick between fixed distances and jump).
    const eye = [p[0], p[1] + 0.9, p[2]];
    let w = [p[0] - TUBE_CAM_BACK, p[1] + TUBE_CAM_UP, p[2] + 0.3];
    if (tubeBlend > 0.01) {
      // Pinned inside the tube TUBE_CAM_BACK behind the surfer, about
      // TUBE_CAM_UP above them (the most open spot near that height). Deep
      // in the back of the barrel there may be no tube that far back (it's
      // pinched shut), or no clear view: then it looks closer and closer
      // along the inside of the tube, and if there's still nowhere it holds
      // its last spot inside the tube rather than popping out the back.
      // (2026-12-10, the user: centred in the barrel's circle / oval as it collapses, tubeMiddle: as far back as there's still a
      // tube open to you, in toward you only as it closes, never nearer than TUBE_CAM_MIN_BACK; not moved in or out of the tube
      // otherwise)
      let spot = null;
      for (let back = camBackWant; back >= TUBE_CAM_MIN_BACK && !spot; back -= 0.5) {
        const c = tubeMiddle(p[0] - back);
        let s = c && [p[0] - back, c.y, c.z];
        // (and you in view from it, with room; deep in a tube curving round you, the most central spot that has: the user,
        // 2026-12-10; only at the nearest it may come, before that the next one in)
        if (s && !clearViewRoom(s, eye)) {
          s = null;
          if (back - 0.5 < TUBE_CAM_MIN_BACK) for (const q of c.alt().slice(0, 40)) { const t = [p[0] - back, q.y, q.z]; if (clearViewRoom(t, eye)) { s = t; break; } }
        }
        if (s) { spot = s; camBackWant = back; }
      }
      camBackWant = spot ? Math.min(TUBE_CAM_BACK, camBackWant + dt * 1.5) : camBackWant;
      if (spot) {
        // (in toward you at once, when further back has lost sight of you: easing in, its spot was the middle of the tube nearer you
        // but still as far back as before, in the wall, 2026-12-10; back out gently)
        const bk = p[0] - spot[0];
        camBack = bk < camBack ? bk : camBack + (bk - camBack) * (1 - Math.exp(-dt * 6));
        lastTubeSpot = [spot[0] - p[0], spot[1] - p[1], spot[2] - p[2]];
        spot[0] = p[0] - camBack;
      } else if (lastTubeSpot) spot = [p[0] + lastTubeSpot[0], p[1] + lastTubeSpot[1], p[2] + lastTubeSpot[2]];
      if (spot) {
        // (easing up into the tube or back down out of it, part way between there and the middle can be in the lip: then it keeps
        // to the middle until the way is clear, 2026-12-10)
        const mid = [spot[0], w[1] + (spot[1] - w[1]) * tubeBlend, w[2] + (spot[2] - w[2]) * tubeBlend];
        w = tubeCamOK(mid, eye) ? mid : spot;
      }
    } else {
      camBack = camBackWant = TUBE_CAM_BACK; lastTubeSpot = null;
      for (let i = 0; i < 10 && (insideWaterAt(w) || !clearView(w, eye)); i++) {
        w = [w[0] + (p[0] - 2.0 - w[0]) * 0.25, w[1] + (p[1] + 1.1 - w[1]) * 0.25, w[2] + (p[2] + 0.2 - w[2]) * 0.25];
      }
    }
    want = w;
    // (aimed out along the tube; from up near the roof it tips down toward
    // the surfer so they sit a little above the middle of the frame, clear
    // of the depth meter)
    const drop = Math.max(0, w[1] - p[1] - TUBE_CAM_UP);
    look = [p[0] + 6 - drop * 1.2, p[1] + 0.4 - drop * 0.35, p[2] + (p[2] - w[2]) * 0.4];
    shot = 'tube';
  } else if (camMode === 0) {
    // From the channel, out in front of the surfer: balanced, so you see the
    // shoulder coming up ahead (right) and the part that's already broken
    // behind you (left) about equally, the surfer a little left of center
    // (more room ahead).
    // On a phone held upright the narrow screen shows far less from side to side: the camera sits 30% further
    // out and aims 2 m ahead of the surfer, so she's in the left third with the shoulder in view (2026-11-18, the
    // user: it was 25% closer, and you lost the view of the shoulder).
    const portrait = aspectNow < 1;
    const near = portrait ? 1.3 : 1;
    // (further out for a bigger wave: ?size) (camK: a built wave's camera as its hand-built one had it: Queens) But never closer than
    // CAM_MIN_K: the surfer doesn't shrink with the wave, and on a small one (Hazards, ~1.4 m breakers, sizeK 0.4: 5.8 m off) the
    // frame was all surfer (the user, 2026-12-10: "overly zoomed in"). 0.65, ~9.5 m off: the closest any other wave's camera sat.
    const g = camScale(); // (rider.js: also how much faster the water's drawn to stream, waterFlowK)
    // (a section coming up, wave.js sectionAhead: the camera slides down the line and looks further ahead, so you see more
    // of the shoulder it's on; the user, 2026-11-29)
    // It swings round behind the surfer, still out on the flats (the user, 2026-11-29: sliding sideways lost the surfer off
    // the side of a phone): from out in front it turns SEC_SWING about the surfer, the same distance away, to look down the
    // line past them at the shoulder, so they and the section ahead are both in the frame. (keepRiderInView below makes sure.)
    const panOn = secAhead || CAM_PAN; // (?campan, testing: the swung camera all the time, to see its framing)
    secPan += ((panOn ? 1 : 0) - secPan) * (1 - Math.exp(-dt / (panOn ? 0.7 : 1.5)));
    const e = secPan * secPan * (3 - 2 * secPan); // (eased in and out)
    const dist = Math.hypot(4.0, 14) * near * g, a = Math.atan2(4.0, 14) - e * (portrait ? SEC_SWING_PORTRAIT : SEC_SWING);
    want = [p[0] + dist * Math.sin(a), 3.8 * g + p[1] * 0.35, p[2] + dist * Math.cos(a)];
    const ahead = portrait ? 2 : 0;
    look = [p[0] + (-0.3 * near + ahead) * g + e * (portrait ? SEC_PAN_PORTRAIT : SEC_PAN) * g, 1.0 * g + p[1] * 0.55, p[2] - 0.5];
  } else if (camMode === 4) {
    // Front-on close-up (testing, ?cam=4): ahead of the surfer down the line, a little toward the beach, looking back at them,
    // like a photo from inside the barrel (the stall references).
    // (on a heading eased over ~0.7 s, not each turn's: a ride snapping back and forth every second swung it round the surfer and
    // out of frame, the user's recap video, 2026-12-18; and the surfer kept in frame, below)
    const hn = v3.norm([rider.heading[0], 0, rider.heading[2]]), ke = closeHeading ? 1 - Math.exp(-dt * 1.5) : 1;
    closeHeading = v3.norm(v3.add(closeHeading || hn, v3.mul(v3.sub(hn, closeHeading || hn), ke)));
    const h = closeHeading;
    // (pulled back, the user, 2026-12-18: 3.2 m off filled a phone with a foot or a hip; CLOSE_BACK out, CLOSE_UP up)
    want = [p[0] + h[0] * CLOSE_BACK, p[1] + CLOSE_UP, p[2] + h[2] * CLOSE_BACK + 1.8];
    look = [p[0], p[1] + 0.6, p[2]];
  } else if (camMode === 2) {
    // Close-up (testing): beside the rider, toward the beach.
    want = [p[0] + 2.4, p[1] + 1.5, p[2] + 4.2];
    look = [p[0], p[1] + 0.8, p[2]];
  } else {
    // (the chase view: on a heading eased as the close-up's, and if the lip or the whitewater is between it and you, in and up
    // toward you until it isn't, the user, 2026-12-18)
    const hn = v3.norm([rider.heading[0], 0, rider.heading[2]]), ke = chaseHeading ? 1 - Math.exp(-dt * 1.5) : 1;
    chaseHeading = v3.norm(v3.add(chaseHeading || hn, v3.mul(v3.sub(hn, chaseHeading || hn), ke)));
    const h = rider.inBarrel ? hn : chaseHeading;
    const close = rider.inBarrel ? 3.2 : CHASE_BACK; // (the chase view: pulled back from 5.5 m, the user, 2026-12-18; in the barrel as close as it was)
    want = [p[0] - h[0] * close, p[1] + (rider.inBarrel ? 0.9 : CHASE_UP), p[2] - h[2] * close + 0.6];
    look = [p[0] + h[0] * 4, p[1] + 0.6, p[2] + h[2] * 4];
    if (!rider.inBarrel) {
      const eye = [p[0], p[1] + 0.9, p[2]];
      // (higher first, then in a little, never closer than 5 m: right on top of you is worse than a splash in the way)
      const ok = (q) => !insideWaterAt(q) && clearView(q, eye);
      if (!ok(want)) {
        let found = null;
        for (const back of [close, 6.5, 5]) for (const up of [0, 1, 2, 3, 4.5]) {
          if (found) break;
          const q = [p[0] - h[0] * back, want[1] + up, p[2] - h[2] * back + 0.6];
          if (ok(q)) found = q;
        }
        want = found || [want[0], want[1] + 3, want[2]];
      }
    }
  }
  // In front of the lip (the user, 2026-12-18): the chase view (out of the barrel) and the front-on close-up never go further
  // back than the crest under them, plus CREST_FRONT, nor more than CREST_OVER above it within reach of it, so they look at the
  // open face, not over the back of the wave or from behind the lip. (The channel view sits out in front anyway; the barrel
  // view is meant to be inside the tube.)
  if ((camMode === 1 && !rider.inBarrel) || camMode === 4) {
    const sl = slice(want[0], 6);
    let ci = 0; for (let i = 1; i < sl.count; i++) if (sl.y[i] > sl.y[ci]) ci = i;
    const zc = sl.z[ci], yc = sl.y[ci];
    if (want[2] < zc + CREST_FRONT) want = [want[0], Math.min(want[1], yc + CREST_OVER), zc + CREST_FRONT];
  }
  // Never put the camera inside the water.
  if (shot !== 'tube') for (let i = 0; i < 25 && insideWaterAt(want); i++) want[2] += 0.35;
  // Changing shot in or out of the tube is a cut, not a slow pan (a pan
  // would drift through the water).
  if (shot !== lastShot && (shot.startsWith('tube') || lastShot.startsWith('tube'))) {
    camPos = want.slice(); camTarget = look.slice();
  }
  lastShot = shot;
  // (The camera eases toward its shot in a frame moving at a smoothed peel speed: the peel frame itself jumps speed on
  // Trestles (the curl stalls and runs), and easing in it turned each jump into a lurch of the whole view sideways. With
  // a steady peel, the other waves, it's the same as before.)
  if (RIDE.seq !== camSeq) { camSeq = RIDE.seq; camPeel = PEEL_SPEED; } // (each ride from its own curl's pace: on a deep takeoff the curl stands still until the peak breaks, and the last ride's pace slid the view along the wave and back)
  camPeel += (PEEL_SPEED - camPeel) * (1 - Math.exp(-dt / 1.5));
  camPos[0] -= (PEEL_SPEED - camPeel) * dt; camTarget[0] -= (PEEL_SPEED - camPeel) * dt;
  const k = 1 - Math.exp(-dt * (rider.falls ? 4 : rider.mode === 'wipe' ? 1.5 : 5));
  // (and it heads for a spot that's fine: easing up into the tube, the spot part way between behind you and the middle of
  // the tube could be in the lip or behind it, and the check below then snapped the camera; now the nearest good spot)
  // (the barrel view keeps to the middle of the tube, tubeMiddle: no moving it to another spot here)
  if (shot === 'tube') {
    // The barrel view rides along with you and eases only its spot around you (2026-11-28, the user: it glitched): it used
    // to ease toward its spot in the wave's frame, fast (9/s) to keep up, so it both lagged ~1 m behind a fast surfer, into
    // the lip, where the check below snapped it out, and passed on every jump of the spot in the tube. Now the lag is gone
    // and the easing can be gentler (TUBE_EASE).
    const kt = 1 - Math.exp(-dt * TUBE_EASE);
    for (let i = 0; i < 3; i++) {
      const o = camPos[i] - p[i], ol = camTarget[i] - p[i];
      camPos[i] = p[i] + o + (want[i] - p[i] - o) * kt; camTarget[i] = p[i] + ol + (look[i] - p[i] - ol) * kt;
    }
  } else for (let i = 0; i < 3; i++) { camPos[i] += (want[i] - camPos[i]) * k; camTarget[i] += (look[i] - camTarget[i]) * k; }
  if (camMode !== 4) closeHeading = null; // (the close-up starts from the surfer's heading each time it cuts in)
  if (camMode !== 1) chaseHeading = null;
  if (shot === 'surf' && (camMode === 0 || camMode === 1 || camMode === 4) && rider.mode !== 'wipe') keepRiderInView([p[0], p[1] + 0.9, p[2]]);
  // The barrel view stays in the air inside the barrel (the user, 2026-11-23: it could end up looking from inside the water,
  // or out the back of a closed barrel): wherever smoothing, easing in, or holding its last spot left it, the camera must be
  // in air, at least TUBE_CAM_ROOM from the water (closer, the near clip shows through the surface), with a clear view of you
  // (behind a closed barrel the water is in the way). If not, it comes in toward you along the tube to the first spot that
  // is, and failing that sits just behind your head. (Out of an open-ended section the open air with a clear view counts.)
  if (shot === 'tube') {
    // (2026-12-10: no longer snapped toward you or out through the lip: it keeps to the middle of the tube, tubeMiddle. Easing there
    // it can still cut through the lip, on the way out of the barrel view above all: then it slides on toward the middle quickly,
    // TUBE_SLIDE, to the first point on the way that's clear)
    const eye = [p[0], p[1] + 0.9, p[2]];
    if (!tubeCamOK(camPos, eye) && tubeCamOK(want, eye)) {
      const toward = (t) => camPos.map((c, i) => c + (want[i] - c) * t);
      let q = want;
      for (let t = TUBE_SLIDE; t < 1; t += 0.1) { const r = toward(t); if (tubeCamOK(r, eye)) { q = r; break; } }
      camPos = q;
      camSnaps++;
    }
  } else if (!tubeCamAir(camPos)) {
    // (the other views: the shot's own spot was moved out of the water above, but easing toward it could still carry the
    // camera through the lip: riding high behind the curl, the chase view trailed into it on Pipe, 2026-11-24)
    camPos = nearestAirSpot(p, [p[0], p[1] + 0.9, p[2]], camPos);
  }
}
// The nearest good spot for the barrel view: the middle of the tube, from `back` m behind you in toward you; failing all, the
// last resort.
const TUBE_SLIDE = 0.45, TUBE_SLIDE_MAX = 0.3; // (of the way there each frame, at most 0.3 m a frame)
function safeTubeSpot(p, back) {
  const eye = [p[0], p[1] + 0.9, p[2]];
  for (let b = back; b >= 0.5; b -= 0.5) {
    const c = tubeCenter(p[0] - b, p[1] + TUBE_CAM_UP), q = c && [p[0] - b, c.y, c.z];
    if (q && tubeCamOK(q, eye)) return q;
  }
  return nearestAirSpot(p, eye);
}
// The last resort (the user, 2026-11-24: on Pipe the barrel view could still end up inside the wave): with nowhere in the
// tube to sit, it used to go just behind your head, unchecked; high in the mouth of Pipe's barrel, under its thick lip,
// that was 0.7-0.95 m inside the lip. Now the first spot near the head, then out toward the open face, that's in air
// with room and a view of you; failing all of them, straight out from where it is until it's out of the water.
function nearestAirSpot(p, eye, from = [p[0] - 0.6, p[1] + 1.0, p[2]]) {
  for (const out of [0, 0.6, 1.2, 2, 3, 4.5]) for (const back of [0.6, 1.2, 2]) for (const up of [1.0, 0.6, 0.3]) {
    const q = [p[0] - back, p[1] + up, p[2] + out];
    if (tubeCamOK(q, eye)) return q;
  }
  const q = from.slice();
  for (let i = 0; i < 40 && !tubeCamAir(q); i++) q[2] += 0.35;
  return q;
}
function tubeCamAir(q) { return !insideWaterAt(q) && distToSlice(slice(q[0], 6), q[2], q[1]) >= TUBE_CAM_ROOM; }
const TUBE_CAM_ROOM = 0.35;
function tubeCamOK(q, eye) {
  if (insideWaterAt(q)) return false;
  if (distToSlice(slice(q[0], 6), q[2], q[1]) < TUBE_CAM_ROOM) return false;
  return clearView(q, eye);
}

// The surfer as placed in the world: position, heading and velocity (the rest of the rider is along the wave).
// (bent with the shoulder's curve, wave.js toWorldP / toWorldV: drawing only)
let drawN = null; // (the face's normal the board is drawn on, smoothed: frame())
// The water under the whole board (the user, 2026-12-14: a longboard part in the whitewater, part on the face, twitched, its
// nose jumping up a few inches and back; a real one settles into the whitewater): a board rests on the water along its length,
// so it's drawn on the face's mean tilt from tail to nose, not the tilt at its middle alone. As a kink in the surface (where
// the whitewater meets the face) passes under it, the board tips over it gradually, over the time its length takes to cross:
// a 9' log slowly, a shortboard quickly. (frameAt at five points along the heading, tail to nose: the heading in the surface's
// own coordinates from the middle's tangents, Px along the wave and Pt up the face.) Drawing only.
function boardNormal(xs, t, heading, half) {
  const f = frameAt(xs, t), A = f.Px, B = f.Pt;
  const aa = v3.dot(A, A), bb = v3.dot(B, B), ab = v3.dot(A, B), ha = v3.dot(heading, A), hb = v3.dot(heading, B), det = aa * bb - ab * ab;
  if (!(det > 1e-9)) return f.n;
  const da = (ha * bb - hb * ab) / det, db = (hb * aa - ha * ab) / det; // (per metre along the heading: along the wave, up the face)
  let sum = f.n.slice();
  for (const k of [-1, -0.5, 0.5, 1]) { const m = k * half, g = frameAt(xs + da * m, Math.max(0, t + db * m)).n; sum = v3.add(sum, g); }
  return v3.norm(sum);
}
function worldRider(heading = rider.heading) {
  const x = rider.pos[0];
  // (the draw offset of an air cancelled into the lip's turn, rider.js: handed to the drawing once, and taken off the rider here.
  // surfer.js cleared it on this copy, so the real one was never cleared and was handed over again every frame: the board drawn
  // that far off, ~0.5 m up over the water, for the rest of the ride; the user, 2026-12-18, a Mo Better replay)
  const drawOff = rider.drawOff; rider.drawOff = null;
  return { ...rider, pos: toWorldP(rider.pos), heading: toWorldV(heading, x), vel: toWorldV(rider.vel, x), wallPt: rider.wallPt && toWorldP(rider.wallPt), drawOff: drawOff && toWorldV(drawOff, x) };
}
// (a point of the drawn surfer, in the world, back into the wave's frame: by the rider, the bend there turned back)
function toPeelNearRider(w) {
  const rw = toWorldP(rider.pos), d = toWorld([w[0] - rw[0], w[1] - rw[1], w[2] - rw[2]]), f = -bendPhi(rider.pos[0]), c = Math.cos(f), s = Math.sin(f);
  return [rider.pos[0] + d[0] * c - d[2] * s, rider.pos[1] + d[1], rider.pos[2] + d[0] * s + d[2] * c];
}

// ---------- main ----------
let renderer, frameMs = 16, perf = null;
function showError(msg) {
  const el = $('err');
  if (!el.hidden) return;
  el.textContent = `Something went wrong drawing the game: ${String(msg).split('\n')[0]}`;
  el.hidden = false;
}
window.addEventListener('error', (e) => showError(e.message));
window.addEventListener('unhandledrejection', (e) => showError(e.reason?.message || e.reason));
async function main() {
  try {
    renderer = await createRenderer(canvas, { mistLayer: params.get('mistlayer') === '0' ? false : params.get('mistlayer') === '2' ? 2 : 4, timing: params.has('perf'), adaptive: !params.has('fixedres') }); // (the soft spray at a quarter resolution by default since 2026-11-29: a touch faster than half on a laptop on battery; ?mistlayer=2 at half, ?mistlayer=0 full resolution in the scene to compare; ?perf: the GPU's own time; renderer.js)
    if (params.has('perf')) perf = startPerf(renderer.device, renderer.gpuTimes); // (?perf: where each frame's time goes, perf.js)
    const first = params.has('mike') ? 'mike' : WAVE.surfer === 'girl' ? 'girl' : 'guy';
    await loadBody(first).loading; // (the surfer is there from the first frame)
    loadBody(first === 'girl' ? 'guy' : 'girl');
  } catch (err) {
    console.error(err);
    $('nogpu-detail').textContent = err.message === 'no-webgpu' ? '' : `Error: ${err.message}`;
    $('nogpu').hidden = false;
    $('title').hidden = true;
    appReady();
    return;
  }
  appReady(); // (the iOS app: this bundle starts, so keep it; src/native.js)
  startStore(); // (the iOS app: App Store transactions that arrive outside a purchase)
  // Show GPU errors on screen (useful on phones, where there's no console).
  renderer.device.addEventListener('uncapturederror', (ev) => showError(ev.error.message));
  renderer.device.lost.then((info) => showError(`GPU device lost: ${info.message}`));
  $('best').textContent = best;
  if (params.has('moveaccel')) TUNE.moveCalm = 0; // compare: the old behavior
  if (params.has('nosea')) SEA.enabled = false; // a single fixed wave (testing)
  if (params.has('seed')) seedSea(Number(params.get('seed')));
  nextWave();
  // Wave picker on the title screen.
  const picker = $('waves');
  const pickWave = (id) => {
    useWave(id);
    nextWave();
    renderer.rebuildWave();
    resetRider(rider); clearSpray();
    try { localStorage.setItem('rys-rad-waves-wave', id); } catch {}
    const u = new URL(location.href); u.searchParams.set('wave', id); if (id !== 'built') u.searchParams.delete('break'); history.replaceState(null, '', u);
    syncBoardParam();
    drawPicker();
  };
  // (the board pills, free surf only: the wave's own board or the other; the choice saved for that wave)
  const pickBoard = (b) => {
    if (b === boardOf(WAVE)) return;
    const own = boardOf(WAVE.boardChosen ? Object.getPrototypeOf(WAVE) : WAVE); // (the wave itself under the chosen board: boards.js withBoard)
    if (b === own) delete boardChoice[WAVE.id]; else boardChoice[WAVE.id] = b;
    try { localStorage.setItem(BOARDS_KEY, JSON.stringify(boardChoice)); } catch {}
    setBoards(boardChoice);
    pickWave(WAVE.id);
  };
  // Your saved breaks (signed in), as pills under the game's own. A tap reloads with ?break=<id>&pick: boot.js fetches
  // its ride and the page opens on Free surf with it picked, ready for DROP IN.
  let saved = [];
  const onBreak = () => (WAVE.id === 'built' && params.get('break')) || null; // (the saved break you're on, if any)
  const card = (label, on, extra = '') => {
    const b = document.createElement('button');
    b.className = (on ? 'on' : '') + extra;
    if (label instanceof Node) b.append(label); else b.textContent = label;
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    return b;
  };
  const drawPicker = () => {
    picker.innerHTML = '';
    for (const w of WAVES) {
      const locked = waveLocked(w.id); // (the Wave Pass's soft gate, accounts plan task 6: off until payments are live)
      const b = card((locked ? '🔒 ' : '') + w.name, w.id === WAVE.id, locked ? ' locked' : '');
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (waveLocked(w.id)) { lockNote(w); return; }
        $('lock-note').hidden = true; wanted = null;
        pickWave(w.id);
      });
      picker.appendChild(b);
    }
    // (the builder's DROP IN, or someone's shared break: the wave you're on, with a way back to the builder)
    const mine = saved.find((b) => b.id === onBreak());
    // (only a wave that isn't on the list: the listed built waves (Raglan, Queens, Haleiwa) carry the builder's `hidden` flag from
    // createBuiltWave, and showed twice when picked, the user, 2026-12-01)
    if (!WAVES.some((w) => w.id === WAVE.id) && !mine) picker.appendChild(card(WAVE.name, true));
    let edit = null;
    if (WAVE.id === 'built') {
      const lab = document.createElement('span'); lab.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.3V21h3.7L17.8 9.9l-3.7-3.7zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7z"/></svg>Edit this break'; // (a plain white icon: the ✎ glyph could come out as emoji)
      const e = card(lab, false, ' edit');
      e.addEventListener('click', (ev) => { ev.stopPropagation(); location.href = mine ? `builder.html?break=${mine.id}` : 'builder.html'; });
      edit = e;
      if (!mine) picker.appendChild(e); // (yours: next to it in Your breaks, below; the user, 2026-12-17)
    }
    const boards = $('boards'); boards.innerHTML = '';
    for (const [b, label] of BOARD_CHOICES) {
      const e = card(label, boardOf(WAVE) === b);
      e.addEventListener('click', (ev) => { ev.stopPropagation(); pickBoard(b); });
      boards.appendChild(e);
    }
    $('boards-wrap').hidden = true; // (off for now: above)
    const list = $('my-breaks'); list.innerHTML = '';
    for (const br of saved) {
      const kids = document.createDocumentFragment();
      kids.append(Object.assign(document.createElement('span'), { textContent: br.name }));
      const b = card(kids, br.id === onBreak());
      b.dataset.id = br.id;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (br.id === onBreak()) return;
        location.href = new URL(`index.html?break=${encodeURIComponent(br.id)}&pick`, location.href).href;
      });
      list.appendChild(b);
      if (edit && br.id === mine?.id) list.appendChild(edit);
    }
    $('my-breaks-wrap').hidden = step !== 'surf' || !saved.length;
  };
  onAccount((s) => {
    const member = s?.user && !s.user.is_anonymous;
    if (!member) { if (saved.length) { saved = []; drawPicker(); } return; }
    myBreaks().then((l) => { saved = l || []; drawPicker(); }).catch((e) => console.warn('breaks', e));
  });
  drawPicker();
  // The plan arrives after the page (signing in reads it again): lock the picker, and a locked wave you're on goes back
  // to Raglan, the free demo wave (on the title screen only; a replay shows whatever it recorded).
  // A locked wave opens the Wave Pass sheet (src/paywall.js, accounts plan task 9). Checkout comes back to this page
  // with that wave in the address; until the plan shows the pass you wait on Raglan, then you're put on it.
  let wanted = null; // (the locked wave you asked for)
  const why = (w) => `${w.name} comes with the Wave Pass.`;
  const lockNote = (w) => {
    wanted = w.id;
    if (openPaywall({ want: 'wave_pass', why: why(w), back: wantedBack() })) { $('lock-note').hidden = true; return; }
    $('lock-note').hidden = false; $('lock-note').textContent = why(w);
  };
  onPlan(() => {
    if (state === 'title' && waveLocked(WAVE.id) && !params.has('replay')) {
      const was = WAVE; wanted = was.id; pickWave('point');
      $('lock-note').hidden = false; $('lock-note').textContent = `${why(was)} You're on Raglan, free for everyone.`;
      if (!HEAT_END) showStep('surf'); // (where the note is)
    } else if (state === 'title' && wanted && !waveLocked(wanted) && WAVES.some((w) => w.id === wanted)) {
      const id = wanted; wanted = null; $('lock-note').hidden = true; pickWave(id);
    } else drawPicker();
  });
  const wantedBack = () => { if (!wanted) return undefined; const u = new URL(location.href); u.searchParams.set('wave', wanted); return u.href; };
  startPaywall({
    why: (kind) => (kind === 'wave_pass' && wanted ? why(WAVES.find((w) => w.id === wanted)) : ''),
    back: (kind) => (kind === 'wave_pass' ? wantedBack() : undefined),
  }).catch((e) => console.warn('paywall', e));
  if (params.has('play') && !params.has('replay')) startOrRestart();
  if (params.has('replay')) { // (?replay=<url of a saved recording>; 'session': one handed over by a reload, startReplay)
    const src = params.get('replay');
    try {
      const text = src === 'session' ? sessionStorage.getItem('rys-rad-waves-replay') : await (await fetch(src)).text();
      if (!text) throw new Error('nothing to play');
      if (params.has('video')) startVideo(decodeRecording(text)); // (&video: straight to its video, as Share video does; app/store/preview.mjs films replays so)
      else startReplay(decodeRecording(text));
    } catch (err) { showError(`Replay: ${err.message}`); }
  }
  if (params.has('cam')) camMode = Number(params.get('cam')) || 0;
  if (params.has('recap')) startRecap(params.get('recap')).catch((err) => showError(`Recap: ${err.message}`));
  let last = performance.now(), acc = 0, frame = 0, time = 0, flow = 0, flowIn = 0, flowX = 0;
  // Drawn between physics steps (the user, 2026-11-29: smooth plugged in, not on battery, where the browser drops to 30-60 fps
  // at uneven intervals). The physics runs in fixed STEP (1/120 s) steps, so a frame showed 3, then 5, then 4 steps' worth of
  // motion: a stutter. The surfer (and the camera following them) is drawn at `blend` of the way from the step before the
  // last to the last one, by how far the frame's time is into the next step (acc / STEP): even motion at any frame rate, at
  // most one step (8 ms) behind. At 120 Hz (an iPhone) that's one step a frame, as before. Drawing only: before the next
  // physics step the real position goes back (`drawn`), so the ride, its recording and replays are unchanged.
  let stepFrom = null, drawn = null;
  const blendDrawn = () => {
    const a = rider.pos, b = stepFrom, k = Math.min(1, acc / STEP);
    if (!b || b === a || Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 2) return; // (a reset or a jump: as it is)
    const pos = [b[0] + (a[0] - b[0]) * k, b[1] + (a[1] - b[1]) * k, b[2] + (a[2] - b[2]) * k];
    drawn = { pos, phys: a }; rider.pos = pos;
  };
  const restoreDrawn = () => { if (drawn && rider.pos === drawn.pos) rider.pos = drawn.phys; drawn = null; };
  // (tests, test/end-shots.mjs: step the wave alone on by `secs` at the physics step, with window.__hold set so the frame loop
  // doesn't step it too: a headless browser draws far slower than real time and never reached a ride's end)
  window.__placeRider = (xs) => { rider.xs = xs; stepRider(rider, {}, 0); return rider.pos; }; // (tests, test/end-shots.mjs: the surfer held there, so the riding camera looks from where a player was)
  window.__ffSea = (secs) => { for (let i = 0; i < Math.round(secs / STEP); i++) stepSea(STEP); return { time: RIDE.time, c: RIDGE.c }; };
  window.__ffRide = (secs, input = {}) => { for (let i = 0; i < Math.round(secs / STEP); i++) { stepSea(STEP); stepRider(rider, input === 'auto' ? autopilot() : input, STEP); } return { time: RIDE.time, mode: rider.mode, xs: rider.xs, phi: +(rider.phi * 57.3).toFixed(0), h: +(rider.height || 0).toFixed(2), pos: rider.pos.map((v) => +v.toFixed(2)) }; }; // (tests, test/takeoff-shots.mjs: the wave and the surfer stepped on together, held)
  function tick(now) {
    // (the landing page scrolled down past the demo, src/landing.js: nothing to draw it for; a phone's battery)
    if (state === 'title' && !vid && document.documentElement.classList.contains('below-hero')) { last = now; requestAnimationFrame(tick); return; }
    perf?.begin(now);
    restoreDrawn(); // (the physics' own position back, before anything steps it)
    const dt = vid ? 1 / VIDEO.fps : Math.min(0.05, (now - last) / 1000); // (making a video: one video frame of ride per frame drawn)
    last = now;
    time += dt;
    // (the water texture flows with the peel; added up so a change of speed doesn't jump it) (... and faster on a bigger wave,
    // rider.js waterFlowK: the extra by the camera's smoothed peel, camPeel, not the raw one; x the raw one, every change in the curl's
    // speed (Pipe's 9-12 m/s) jumped the water, doubled, while the camera eased: lurches (the user, 2026-12-01). On screen it moves at
    // k x camPeel, smoothly; the PEEL_SPEED part only holds it still in the world)
    const flowK = waterFlowK();
    flow += PEEL_SPEED * dt; flowX += (flowK - 1) * camPeel * dt; // (flowX: the ripples' extra along the wave; foam and whitewater keep to flow)
    flowIn += flatsFlow() * dt; // (rider.js flatsFlow: the wave's speed x waterFlowK, steady; following the water under the surfer (rider.js waterIn, 83f4b78) was undone, the user, 2026-12-12) // (... and toward the wave and up its face, at the wave's speed: the water in front streams toward a wave
    // moving in through it, and is drawn up the face; the user, 2026-12-01: it looked as if the wave were moving back out to sea)
    frame++;

    if (state === 'play') {
      const input = player ? null : readInput();
      if (input) lastInput = input;
      acc += dt; if (window.__hold) acc = 0; // (tests: the physics held, the wave stepped by window.__ffSea instead)
      const ended = () => (rider.mode === 'wipe' && rider.wipeTimer <= 0) || (player && player.done);
      while (acc >= STEP) {
        const inp = player ? (lastInput = playerStep(player, rider)) : input;
        if (recording) recordStep(recording, inp, rider);
        stepSea(STEP);
        stepFrom = rider.pos; perf?.step();
        stepRider(rider, inp, STEP);
        if (!player) input.walk = 0; // (a press counts once, not once per physics step this frame)
        handleEvents();
        logStep(rideLog, rider, STEP, PEEL_SPEED);
        for (const e of SEA.events) {
          if (e.type === 'section') notice(e.kind === 'closeout' ? 'Section closing out ahead!' : "It's throwing ahead!", e.kind === 'closeout' ? 'pull in under it, or float over it' : 'get in there');
        }
        acc -= STEP;
        if (ended()) { acc = 0; break; } // (the ride ends on this step, not at the end of the frame: a replay ends on the same one)
      }
      if (rider.mode === 'surf') rideTime += dt; // (only moves score, not just riding)
      if (ended() && player) { state = 'over'; showReplayEnd(Math.round(score)); }
      else if (ended()) {
        state = 'over';
        const s = Math.round(score);
        // (the recording: the points, and the judged score with the context the sheet scores it in, so a replay can check both)
        const judge = { seed: H ? judgeSeed(H.seed, heatYou(H).waves.length) : heat.scores.length + 1, seen: [...heat.seen], rules: judgeRules() };
        const jr = scoreRide(rideLog, { size: (WAVE.judgeK || WAVE.sizeK || 1) * SIZE, seed: judge.seed, seen: new Set(judge.seen), rules: judge.rules });
        lastRecording = window.__replay = finishRecording(recording, rider, { score: s, judged: { score: jr.score }, judge, mode: rider.mode, reason: rider.wipeReason, time: +rideTime.toFixed(2) });
        recording = null;
        showReplayButtons();
        $('over-note').textContent = '';
        if (s > best) { best = s; try { localStorage.setItem('rys-rad-waves-best', String(best)); } catch {} }
        $('over-score').textContent = s;
        $('over-reason').textContent = rider.wipeReason;
        $('over-time').textContent = rideTime.toFixed(1);
        $('best').textContent = best;
        const counted = H ? addWave(H, { score: jr.score, at: heatCaughtAt, ride: lastRecording }) : true;
        if (H?.live && counted) live?.submit({ n: heatYou(H).waves.length, score: jr.score, judges: jr.judges.map((j) => j.score), caughtS: heatCaughtAt,
          sheet: { sheet: jr.sheet, grade: jr.grade }, recording: encodeRecording(lastRecording) });
        // (your last wave, or the horn has gone: you're done, so the server hears now, not when you tap through to the results
        // (showResults, once the sheet waited for a tap: df9b0e9). A heat closes early once everyone is done; it had waited until
        // every surfer tapped "The results", or for the clock; the user, 2026-12-19. finish() runs once: the results' call is the same)
        if (H?.live && live && !canCatch(H)) live.finish();
        if (H && counted) heatPop(heatYou(H).name, jr.score, heatYou(H).jersey.color);
        if (JUDGE) showScoreSheet(judge, counted); else { showReefLink(); $('over').hidden = false; }
      }
    }
    if (vid?.outro != null) { vid.outro += dt; acc += dt; while (acc >= STEP) { stepSea(STEP); acc -= STEP; } } // (a video's outro: the sea runs on)
    if (H && !H.done && !player && state !== 'title' && state !== 'results') {
      if (H.live) H.time = Math.max(0, live ? live.clock() : 0); // (the server's clock)
      for (const e of stepHeat(H, H.live ? 0 : dt)) {
        if (e.type === 'score') heatPop(e.surfer.name, e.score, e.surfer.jersey.color);
        if (e.type === 'horn') flash('HORN!', state === 'play' ? 'this wave still counts' : 'the heat is over');
      }
    }
    if (H) { drawBoard(); popTimer -= dt; if (popTimer <= 0) $('board-pop').classList.remove('pop'); }
    if (state === 'title') {
      // Attract mode: the autopilot surfs behind the title card.
      acc += dt;
      while (acc >= STEP) { stepSea(STEP); lastInput = autopilot(); stepFrom = rider.pos; perf?.step(); stepRider(rider, lastInput, STEP); acc -= STEP; }
      if (rider.mode === 'wipe' && rider.wipeTimer <= 0) { if (WAVE.bar) nextWave(); resetRider(rider); } // (Trestles: the demo starts again from the peak)
    }

    if (state === 'play' || state === 'title') blendDrawn(); else stepFrom = null;
    // Turning direction (for lean and spray).
    const nRaw = rider.mode === 'surf' ? boardNormal(rider.xs, rider.t, rider.heading, (BOARDS[WAVE.board] || BOARDS.fish).half) : rider.stepOff?.phase === 'glide' ? rider.stepOff.n : [0, 1, 0];
    // (the board drawn on a lightly smoothed face, ~60 ms: the face under it can turn a lot in one frame (a face lip's bulge, the
    // curl's lip), which showed as tiny shakes of the board, the user, 2026-11-30; drawing only)
    drawN = rider.mode === 'surf' && drawN ? v3.norm(v3.add(drawN, v3.mul(v3.sub(nRaw, drawN), 1 - Math.exp(-dt / 0.06)))) : nRaw;
    const n = drawN;
    const turn = v3.dot(v3.cross(prevHeading, rider.heading), n) / Math.max(dt, 1e-3);
    turnSigned += (turn - turnSigned) * Math.min(1, dt * 10);
    prevHeading = rider.heading.slice();

    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    aspectNow = aspect;
    updateCamera(dt);
    const proj = perspective(fovFor(aspect), aspect, 0.1, 4000);
    // (The shots are worked out along the wave; on a right they're placed in the world peeling the other way.)
    updateBend(); // (the shoulder's curve, this frame: wave.js)
    const camW = toWorldP(camPos);
    const view = lookAt(camW, toWorldP(camTarget), [0, 1, 0]);
    const vp = mul(proj, view);
    const camRight = [view[0], view[4], view[8]], camUp = [view[1], view[5], view[9]];

    const surfing = rider.mode === 'surf';
    const speed = v3.len(rider.vel);
    snapSpray = Math.max(0, snapSpray - dt); vSnapSpray = Math.max(0, vSnapSpray - dt);
    // (a vertical snap's fan goes past 1: the shader throws the extra higher and harder)
    const sprayAmt = (surfing ? Math.min(1, Math.abs(turnSigned) * 0.3 * Math.min(1, speed / 6) + (rider.pumping ? 0.15 : 0) + (snapSpray > 0 ? 0.5 : 0)) + (vSnapSpray > 0 ? 1.5 : 0) : 0); // (the board's own: its turn and its speed, not the wave's size. It was x the wave's scale / 1.25,
    // from when Queens was added: there 0.26x, the longboard's slower turns on top, next to no spray at all (the user, 2026-12-10))
    const side = v3.norm(v3.cross(n, rider.heading));
    const sprayDir = v3.norm(v3.add(v3.mul(side, turnSigned > 0 ? -1 : 1), v3.mul(rider.heading, -0.4)));
    burst = Math.max(0, burst - dt);
    // (the spit, wave.js spitNow: a blast out of the mouth as a heavy barrel collapses toward it, dying away over ~0.8 s)
    { const sp = spitNow(); spitLevel *= Math.exp(-dt / 0.8); if (sp && sp.level > spitLevel) { spitLevel = sp.level; spitXs = sp.xs; } }

    // (?nosurfer: the wave alone, no surfer, board or their spray; for photos of the break, the user, 2026-12-13: Instagram)
    const noSurfer = params.has('nosurfer') || vid?.outro != null; // (and a video's outro: the ride's over, the surfer gone)
    const body = noSurfer ? null : wantBody(); // (the skinned body, once loaded; until then, and for a body not built yet, the parts)
    // (until its model has loaded only the board is drawn: the bodies are fetched at start-up, see main())
    // (the board's heading laid on that mean face: its pitch with it, the way it points along the face as it is)
    const drawF = rider.mode === 'surf' ? v3.norm(v3.rej(rider.heading, n)) : rider.heading;
    const objs = noSurfer ? [] : surferObjects(pose, worldRider(drawF), {
      n: toWorldV(n, rider.pos[0]), e2: toWorldV(v3.norm(v3.cross(n, v3.norm(v3.rej([1, 0, 0], n)))), rider.pos[0]), turn: turnSigned * waveDir(), // (turning left along the wave is turning right in the world on a right)
      pump: false,
    }, dt);
    const bodyMats = body && pose.J ? body.body.update(pose.J) : null;
    if (bodyMats) { body.dt = dt; objs.push(...hairObjects(body, bodyMats), ...hatObjects(body, bodyMats)); }
    renderer.render({
      viewProj: vp, invViewProj: invert(vp), camPos: camW, time, sunDir: SUN, peel: PEEL_SPEED, flow, flowIn, flowX, flowDev: PEEL_SPEED - camPeel,
      rider: rider.pos, spray: noSurfer ? 0 : sprayAmt, riderVel: rider.vel, dt, sprayDir, frame,
      hand: rider.handDrag > 0.01 && pose.handTouch && rider.mode === 'surf' ? [...toPeelNearRider(pose.handTouch), rider.handDrag] : null, // (a hand dragging in the face: white where it cuts the water; the pose is in the world, the shader wants the peel frame)
      burst: burst > 0 ? burstAmt : 0, spit: spitLevel, spitXs, camRight, camUp,
    }, objs, { particles: !params.has('noparticles'), outlines: !params.has('nooutline'), look: true, body: bodyMats, shadow: !!bodyMats });

    frameMs = frameMs * 0.95 + (dt * 1000) * 0.05; // smoothed frame time
    window.__dbg = { cs: camSnaps, shot: lastShot, back: +(rider.pos[0] - camPos[0]).toFixed(2), see: clearView(camPos, [rider.pos[0], rider.pos[1] + 0.9, rider.pos[2]]), wet: insideWaterAt(camPos), cm: camMode, falls: !!rider.falls, so: rider.stepOff ? rider.stepOff.phase || 1 : 0, sp: +secPan.toFixed(2), ct: camTarget.map((x) => +x.toFixed(2)), asp: +aspectNow.toFixed(3), hd: +(rider.handDrag || 0).toFixed(2), stall: +(rider.stallK || 0).toFixed(2), view: tubeView, cam: camPos.map((x) => +x.toFixed(2)), pos: rider.pos.map((x) => +x.toFixed(2)), rt: +rider.t.toFixed(2), tube: !!rider.tube, wave: WAVE.id, wind: +(pose.windup || 0).toFixed(2), unl: +(pose.unload || 0).toFixed(2), ms: +frameMs.toFixed(1), phi: +(rider.phi * 57.3).toFixed(0), turn: touch.turn, tilt: touch.tilt, depth: rider.tube ? +tubeDepth(rider).toFixed(2) : null, state, mode: rider.mode, xs: +rider.xs.toFixed(1), y: +rider.pos[1].toFixed(1), score: Math.round(score), reason: rider.wipeReason, slash: !!rider.slash, slide: +(rider.slide * 57.3).toFixed(0), shuf: +(rider.shuf || 0).toFixed(2), pivot: +(rider.pivot || 0).toFixed(2), pivotUp: !!rider.pivotUp, foot: rider.foot, h: +(rider.height || 0).toFixed(2), ten: +(rider.ten || 0).toFixed(2), pk: +(rider.pocket || 0).toFixed(2) };
    // HUD.
    msgTimer -= dt;
    if (msgTimer <= 0) $('msg').classList.remove('pop');
    if (lastFlash) lastFlash.age += dt;
    // The end of the wave coming (the user, 2026-11-28): a countdown over its last 3 s, saying whether it's a closeout or a
    // weak shoulder and how to get out of it (rider.js endChoice / backingOff).
    const end = state === 'play' && rider.mode !== 'wipe' ? waveEnd() : null, left = end ? end.at - RIDE.time : 0;
    // (a backed-off shoulder's shows from the barrel's spit, wave.js waveEnd `from`, counting down from there)
    const showEnd = end && endCountdown();
    // (a closeout counts down to when it breaks, wave.js `breaks`; then, while the ride lasts, it's there to hit)
    const toBreak = end && end.breaks != null ? end.breaks - RIDE.time : null;
    const endText = !showEnd ? '' : toBreak != null && toBreak <= 0 ? 'CLOSEOUT!<small>hit it · then toward it to dive under · away to jump off</small>'
      : `${end.kind === 'closeout' ? 'CLOSEOUT' : 'SHOULDER BACKING OFF'} ${end.from != null ? Math.ceil(left) : Math.min(3, Math.ceil(toBreak ?? left))}<small>${end.kind === 'closeout'
      ? 'turn toward the wave to dive under · away to jump off' : 'go up and over the top to kick out'}</small>`;
    if (endText !== lastEndText) { $('ending').innerHTML = endText; $('ending').classList.toggle('on', !!endText); lastEndText = endText; }
    $('hint').hidden = state !== 'play' || !!player; // (not during a replay)
    // (the controls hint for the ride's first HINT_S s, then it fades and the bottom is for notices: a section ahead, the
    // end of the wave's countdown, which goes over a notice; the user, 2026-11-29)
    if (state === 'play') playT += dt;
    // A section coming up on a built wave (wave.js sectionAhead, within 3 s of the curl): said once each, and the camera
    // shows more of the shoulder until the curl gets there.
    secAhead = state === 'play' && rider.mode === 'surf' && !rider.stepOff ? sectionAhead(3) : null;
    if (secAhead && secAhead.x0 > secSaid) {
      secSaid = secAhead.x1;
      const S = { closing: ['Section closing out ahead!', 'pull in under it, or float over it'], ahead: ['Section breaking ahead!', 'pump to get there, then pull in'], fast: ['Fast section ahead!', 'pump to keep up'] }[secAhead.kind];
      notice(...S);
    }
    noticeTimer -= dt;
    $('hint').classList.toggle('gone', playT > HINT_S || !!endText || noticeTimer > 0);
    $('notice').classList.toggle('on', state === 'play' && noticeTimer > 0 && !endText);
    $('hint-nose').hidden = !WAVE.noseride;
    for (const el of document.querySelectorAll('.hint-std')) el.hidden = !!WAVE.walkKeys;
    for (const el of document.querySelectorAll('.hint-walk')) el.hidden = !WAVE.walkKeys;
    for (const el of document.querySelectorAll('.hint-lb')) el.hidden = !WAVE.noseride; // (longboard: walk; shortboard: shuffle the feet)
    for (const el of document.querySelectorAll('.hint-sb')) el.hidden = !!WAVE.noseride;
    for (const el of document.querySelectorAll('.hint-air')) el.hidden = !TUNE.airs; // (Up/Down flip you in the air, rider.js stepAir)
    $('score').textContent = Math.round(score);
    window.__speedMph = Math.round(groundSpeed(rider) * 2.237);
    // Speed readout (back on screen, the user, 2026-11-18): it glows neon pink while your speed would give a BIG AIR
    // right where you are (with speed-scaled airs; otherwise once you're fast enough to air there at all).
    $('speed').textContent = Math.floor(groundSpeed(rider) * 2.237); // (whole mph rounded down, so the number never reads past the point the glow starts)
    $('speed').classList.toggle('air', !!TUNE.airs && rider.mode === 'surf' && rider.speed >= (TUNE.airPopPerSpeed > 0 ? bigAirSpeedAt(rider.xs) : airSpeedAt(rider.xs)));
    // The barrel meter: the barrel as the judges count it so far (judging.js tubeMeter): deeper fills it faster, past 3 s the mouth
    // half as fast (rules 3); full is a barrel worth ~9 on its own. (How you got in, from the drop or stalled, isn't shown: the
    // user, 2026-12-18; nor any glow: the bar looks as it did.)
    const tube = $('tube'), tb = rider.tube;
    const meterRules = player ? player.rec.result?.judge?.rules ?? 1 : judgeRules();
    const fill = tb ? tubeMeter(tb.time, tb.depthSum / Math.max(tb.time, 1e-3), { size: (WAVE.judgeK || WAVE.sizeK || 1) * SIZE, rules: meterRules }) : 0;
    tube.style.width = `${Math.min(100, fill * 100)}%`;
    tube.parentElement.classList.toggle('on', rider.inBarrel);
    // Barrel depth meter: exit on the left, the pinch on the right.
    const bm = $('balance');
    bm.hidden = !rider.tube;
    if (rider.tube) {
      const d = tubeDepth(rider);
      const h = Math.max(-0.1, Math.min(1.05, rider.height)); // 0 bottom of the face .. 1 the roof
      $('balance-needle').style.left = `${d * 100}%`;
      $('balance-needle').style.top = `${94 - h * 88}%`; // up = higher on the face
      bm.classList.toggle('danger', d > 0.85 || h > 0.85);
    }
    if (recap) { recap.step(dt); recap.draw(); } // (the recap's director and graphics, on the game's own time)
    arriving(now);
    warmTubeLines(1); // (the barrel lines worked out ahead of need, ~1 ms a frame, instead of ~6-9 ms in the frame the rider first meets a shape set: rider.js; once built, a few lookups)
    perf?.end();
    if (vid && !vid.p) videoFrame().then(() => { if (vid) vid.p = null; requestAnimationFrame(tick); }); // (the next frame once the encoder's ready for it)
    else requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
// The veil over a link straight into a ride (index.html: the landing screen kept out of sight while the game loads): lifted on
// the ride's first frame, or, if the link lands on the title after all (a locked wave, an error), after a
// moment there, so the title's never left hidden.
let arriveFrames = 0, arriveAt = null;
function arriving(now) {
  const h = document.documentElement;
  if (!h.classList.contains('arriving') || h.classList.contains('arrived')) return;
  if (arriveAt == null) arriveAt = now;
  if (state !== 'title' || recap) arriveFrames++;
  if (arriveFrames >= 1 || now - arriveAt > 1500) { // (the ride's first frame: your wave fades in through the sky's colour)
    h.classList.add('arrived');
    setTimeout(() => h.classList.remove('arriving', 'arrived'), 700);
  }
}
main();
