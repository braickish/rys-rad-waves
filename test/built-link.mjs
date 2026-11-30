// A built wave in a link (src/waves/built-link.js; plans/2026-11-30-builder-wave-detail.md step 1): the v2 payload (every 4 m)
// packed and gzipped comes back exactly, its link is no longer than a v1 link of the same wave (every 10 m, base64 JSON), and
// older links still decode.
//   node test/built-link.mjs
import { buildDepth, makeGrid, extendCoast, BAY, BAY_DEEP_OFF } from '../src/builder/reef.js';
import { traceRays, analyse } from '../src/builder/rays.js';
import { runPE } from '../src/builder/pewave.js';
import { reefComponents } from '../src/builder/blocks.js';
import { takeoffStart, wavePayload, loopInfo } from '../src/builder/loop.js';
import { encodeLink, encodeV1, decodeLink, packBuilt, unpackBuilt } from '../src/waves/built-link.js';
import { RIDE } from '../src/waves/haleiwa-ride.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
// (the same values, whatever order the keys come in)
const canon = (x) => Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x;
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

// (the closeouts test's reef: a 700 m line)
const blocks = [
  { angle: 60, depth: 0.684, id: 4, length: 280, side: -1, size: 2.5, slope: '1:1', type: 'arm', x: 700, y: 490 },
  { angleR: 60, depth: 0.4156, id: 5, size: 1.5, slope: '1:18', type: 'peak', x: 700, y: 490 },
  { angle: 45, depth: 0.884, id: 6, length: 280, side: 1, size: 2.5, slope: '1:10', type: 'arm', x: 700, y: 490 }];
const coast = extendCoast({ deep: true, face: 6, pts: [[1250, -90], [1250, 40], [1210, 184], [1240, 368], [1230, 552], [1160, 736], [1250, 856], [1250, 1000], [1250, 1130]] });
const swell = { H: 2.9, T: 16, dir: -15 };
const grid = buildDepth(reefComponents(blocks, true, 'sharp'), makeGrid({ ...BAY, offDepth: BAY_DEEP_OFF, blend: 0 }), coast);
const pe = runPE(grid, swell), S = analyse(traceRays(grid, swell, { pe }), grid, { pe, sharp: true }).waves[0].right;
const w = takeoffStart(S, { whole: true });
const v2 = { ...wavePayload(S, 'right', 'full', w.a, w.b, swell), water: 70, fun: true, scale: 1 };
check(v2.v === 2 && v2.profile[1].s - v2.profile[0].s === 4, `v2: a point every 4 m (${v2.profile.length} points over ${v2.length} m)`);
check(v2.profile.every((p) => Number.isFinite(p.xi) && Number.isFinite(p.st)), 'v2: every point has xi and the reef step (st)');

check(same(unpackBuilt(packBuilt(v2)), v2), 'packed and unpacked: the same payload');
const link = await encodeLink(v2);
check(link[0] === 'z' && /^[A-Za-z0-9_-]+$/.test(link.slice(1)), 'the link: z + base64url');
check(same(await decodeLink(link), v2), 'the link decodes to the same payload');
// (a v1 link of the same wave: every 10 m, the old fields)
const v1 = { ...v2, v: 1, profile: loopInfo(S, w.a, w.b).profile.map((p) => ({ s: p.s, peel: +p.peel.toFixed(2), k: 0, H: +p.H.toFixed(2), c: +p.c.toFixed(2), u: 1 })) };
const old = encodeV1(v1);
console.log(`link: v2 ${link.length} characters, v1 of the same wave ${old.length}, v2 the old way ${encodeV1(v2).length}`);
check(link.length <= old.length, 'the v2 link is no longer than a v1 link');
check(same(await decodeLink(old), v1), 'an older link (base64 JSON) still decodes');
check(same(await decodeLink(encodeV1(RIDE)), RIDE), 'Haleiwa\'s ride round trips the old way too');
check((await decodeLink('garbage')) === null, 'a broken link: null (the game falls back to the last break)');
console.log(fails ? `\n${fails} failed` : '\nall ok');
process.exit(fails ? 1 : 0);
