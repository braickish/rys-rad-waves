// Pictures of the takeoff (rider.js TAKEOFF; the user's Pipe sequence, 2026-12-07): the ride held (window.__hold) and stepped on,
// wave and surfer together (window.__ffRide), drawn from the riding camera at set moments. No checks: for looking at.
//   node test/takeoff-shots.mjs <outPrefix> [wave=reef] [times=0,0.2,0.4,0.6,0.9,1.4] [cam=0] [turn=0: held through the fall]
import fs from 'node:fs';
import { openBrowser, sleep } from './browser-lib.mjs';
const [prefix = '/tmp/takeoff', wave = 'reef', times = '0,0.2,0.4,0.6,0.9,1.4', cam = '0', turn = '0'] = process.argv.slice(2);
const acct = new URL('../src/account.js', import.meta.url), was = fs.readFileSync(acct, 'utf8');
fs.writeFileSync(acct, was.replace(/^const LIVE = true;/m, 'const LIVE = false;')); // (the Wave Pass lock off while this runs, as test/end-shots.mjs)
try {
  const b = await openBrowser({ shots: prefix });
  await b.go(b.base + `?play&wave=${wave}&seed=3&cam=${cam}${process.env.PHOTO ? `&photo=${process.env.PHOTO}` : ''}`);
  await b.waitFor("window.__dbg && window.__dbg.state === 'play' && window.__ffRide", 30000);
  await b.evaluate('window.__hold = true');
  let at = 0;
  for (const t of times.split(',').map(Number)) {
    const r = await b.evaluate(`window.__ffRide(${Math.max(0, t - at)}, ${t < 0.6 ? `{ turn: ${Number(turn)} }` : '{}'})`); at = t;
    await sleep(700);
    await b.shot(`t${t}`);
    console.log(`t ${t}: ${r.mode} at ${r.xs.toFixed(1)} m`);
  }
} finally { fs.writeFileSync(acct, was); }
process.exit(0);
