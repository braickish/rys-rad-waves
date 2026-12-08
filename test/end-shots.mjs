// Pictures of a built wave's end (the user, 2026-12-02: "run a test that captures this view at the end so you can verify"): the wave
// held (window.__hold) and stepped on by the physics step to set moments (window.__ffSea), each drawn from a fixed camera and saved.
// No checks: for looking at. The wave's lock is lifted for the local run only (the Wave Pass: Pipe), as the test browser isn't signed in.
//   node test/end-shots.mjs <outPrefix> [wave=reef] [times=8.5,9.5,10.5,11,11.5,12.5] [cam=3] [riderXs]   (riderXs: the surfer held
//   that far along the wave from the curl, m, for the riding camera, cam 0; behind the curl < 0)
import fs from 'node:fs';
import { openBrowser, sleep } from './browser-lib.mjs';
const [prefix = '/tmp/end', wave = 'reef', times = '8.5,9.5,10.5,11,11.5,12.5', cam = '3', riderXs] = process.argv.slice(2);
const acct = new URL('../src/account.js', import.meta.url), was = fs.readFileSync(acct, 'utf8');
fs.writeFileSync(acct, was.replace(/^const LIVE = true;/m, 'const LIVE = false;')); // (the lock off while this runs; put back below)
try {
  const b = await openBrowser({ shots: prefix });
  await b.go(b.base + `?play&wave=${wave}&seed=3&cam=${cam}${process.env.PHOTO ? `&photo=${process.env.PHOTO}` : ''}`); // (PHOTO=x,y,z[,lx,ly,lz]: the photo camera placed, main.js)
  await b.waitFor("window.__dbg && window.__dbg.state === 'play' && window.__ffSea", 30000);
  await b.evaluate('window.__hold = true');
  let at = await b.evaluate('window.__ffSea(0)').then((r) => r.time);
  for (const t of times.split(',').map(Number)) {
    const r = await b.evaluate(`window.__ffSea(${Math.max(0, t - at)})`); at = r.time;
    if (riderXs != null) await b.evaluate(`window.__placeRider(${Number(riderXs)})`);
    await sleep(900); // (frames to draw it, the camera settled)
    await b.shot(`t${t}`);
    console.log(`t ${t}: ride ${r.time.toFixed(2)} s, curl ${r.c.toFixed(1)} m`);
  }
} finally { fs.writeFileSync(acct, was); } // (before anything that exits: browser-lib's done() ends the process)
process.exit(0);
