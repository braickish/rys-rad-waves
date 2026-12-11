// The barrel view keeps out of the surfer and looks past them (the user, 2026-12-10: it got "trapped behind (or inside) the body of
// the surfer"; main.js riderBody, passRider). The autopilot rides barrels on Pipe, Tunas and Haleiwa, starting in the tube, in headless Chrome, and every frame in
// the barrel view (riding: a wipeout's body isn't the standing one) the camera is checked against the surfer's body and board (__dbg.inb: within BODY_ROOM of them) and its view down
// the tube (__dbg.thru: the line to where it looks goes through them). Both should (almost) never happen: at most MAX_FRAMES a ride (~0.13 s: shooting up the face out of the
// tube, the surfer can cross the view's line for a few frames; before, Tunas' view sat in their back for 40+ frames a ride).
//   node test/camera-body.mjs   (SECS=40 a ride; SHOTS=prefix to keep a picture of the worst moment)
import fs from 'node:fs';
import { openBrowser, sleep } from './browser-lib.mjs';
const SECS = Number(process.env.SECS || 40), MAX_FRAMES = 8;
const runs = ['wave=reef&seed=1&xs=-1.5', 'wave=reef&seed=2&xs=-3', 'wave=reef&seed=4&xs=-2&cam=1', 'wave=tunas&seed=1&xs=-2', 'wave=tunas&seed=3&xs=-3', 'wave=haleiwa&seed=1&xs=-2']; // (?xs: starting that far behind the curl, in the tube)
const acct = new URL('../src/account.js', import.meta.url), was = fs.readFileSync(acct, 'utf8');
fs.writeFileSync(acct, was.replace(/^const LIVE = true;/m, 'const LIVE = false;')); // (the Wave Pass lock off while this runs)
let fails = 0;
try {
  for (const q of runs) {
    const b = await openBrowser({ shots: process.env.SHOTS ? `${process.env.SHOTS}-${q.replace(/[=&]/g, '')}` : null });
    await b.go(b.base + `?play&auto&${q}`);
    await b.waitFor("window.__dbg && window.__dbg.state === 'play'", 30000);
    await b.evaluate(`(() => { window.__cb = { tube: 0, inb: 0, thru: 0 }; const loop = () => { const d = window.__dbg;
      if (d && d.shot === 'tube' && d.mode === 'surf') { __cb.tube++; if (d.inb) __cb.inb++; if (d.thru) __cb.thru++; } requestAnimationFrame(loop); }; loop(); })()`);
    let shot = false;
    for (let t = 0; t < SECS * 4; t++) {
      await sleep(250);
      if (!shot && process.env.SHOTS && (await b.evaluate('!!(window.__dbg && window.__dbg.shot === "tube" && window.__dbg.mode === "surf" && (window.__dbg.thru || window.__dbg.inb))'))) { await b.shot('hit'); shot = true; }
      if (await b.evaluate("window.__dbg && window.__dbg.state !== 'play'")) break;
    }
    const c = await b.evaluate('window.__cb');
    await b.close();
    const ok = c.tube > 0 && c.inb <= MAX_FRAMES && c.thru <= MAX_FRAMES;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${q}: ${c.tube} barrel-view frames, in the surfer ${c.inb} (${(100 * c.inb / Math.max(1, c.tube)).toFixed(1)}%), looking through them ${c.thru} (${(100 * c.thru / Math.max(1, c.tube)).toFixed(1)}%)`);
    if (!ok) fails++;
  }
} finally { fs.writeFileSync(acct, was); }
console.log(fails ? `${fails} failed` : 'all ok');
process.exit(fails ? 1 : 0);
