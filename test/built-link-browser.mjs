// A packed built-wave link in the game (src/waves/built-link.js, boot.js; plans/2026-11-30-builder-wave-detail.md step 1): a
// v2 payload (every 4 m) as DROP IN sends it, #built=z<gzipped>, loads that wave and plays; an older link still does.
//   node test/built-link-browser.mjs
import { openBrowser } from './browser-lib.mjs';
import { encodeLink, encodeV1 } from '../src/waves/built-link.js';
import { RIDE } from '../src/waves/haleiwa-ride.js';

const b = await openBrowser();
const v1 = { v: 1, mode: 'full', side: 'right', length: 200, base: 7.6, H: 2.4, c: 5, profile: [0, 10, 20, 50, 100, 150, 200].map((s) => ({ s, peel: 7.6, k: 0, H: 2.4, c: 5, u: 1 })) };
for (const [label, data, link] of [['v2, packed', { ...RIDE, water: 66 }, await encodeLink({ ...RIDE, water: 66 })], ['v1, the old way', v1, encodeV1(v1)]]) {
  await b.go("about:blank"); await new Promise((r) => setTimeout(r, 500)); // (a new page: only the hash differs, which wouldn't reload)
  await b.go(`${b.base}index.html?wave=built&play&auto#built=${link}`);
  const playing = await b.waitFor('window.__dbg && __dbg.state === "play"', 30000);
  const got = await b.evaluate(`import('./src/waves/built.js').then((m) => JSON.stringify({ v: m.default.built.v, n: m.default.built.profile.length, len: m.default.built.length }))`);
  const g = got ? JSON.parse(got) : {};
  console.log(`${label}: link ${link.length} characters; the game has v${g.v}, ${g.n} points over ${g.len} m`);
  b.check(!!playing && g.v === data.v && g.n === data.profile.length && g.len === data.length, `${label}: the game rides the wave in the link`);
}
await b.done();
