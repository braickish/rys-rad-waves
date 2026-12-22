// The App Store screenshots (app/store/listing.md), with headless Chrome and WebGPU (test/browser-lib.mjs serves the repo).
//   node app/store/capture.mjs raw <iphone|ipad> <out dir> [wave[:seed] ...]   candidate frames: an autopilot ride on each
//        wave (a frame every 0.5 s), Pipe in the barrel view, a hang ten at Queens, a practice heat's judges' sheet, and the builder. The autopilot's ride differs run to
//        run, so pick by eye and copy the ones you want to app/store/raw/<device>-<name>.png (the names in scenes.js).
//   node app/store/capture.mjs frames <iphone|ipad>   app/store/screenshots/<device>-1..6.png: frame.html around each raw.
//   node app/store/capture.mjs keyart                  app/store/screenshots/keyart.png, 1920 x 1080: keyart.html, the logo over
//        app/store/raw/keyart-tube.png (a frame of a phone recording of a ride: the closed tube, the lip landed);
//        header.png, 3840 x 1646: the App Store product page header (its middle 1646 x 661 the safe area);
//        and iap-wave_pass-promo.png, 1024 x 1024: the Wave Pass's promotional image, the same frame with no text.
// iPhone 6.9" is 1320 x 2868 (440 x 956 at 3x), iPad 13" 2064 x 2752 (1032 x 1376 at 2x). The Wave Pass lock is lifted
// in src/account.js while it runs (put back after), as the test browser isn't signed in.
import fs from 'node:fs';
import { join } from 'node:path';
import { openBrowser, root, sleep } from '../../test/browser-lib.mjs';
import { SCENES } from './scenes.js';

// (iphone65 and iphone61: App Store Connect's 6.5" slot takes 1284 x 2778, the 6.1" 1206 x 2622, and refuses the 6.9"'s size there
// (the user, 2026-12-21); frames only, from the iPhone's raw frames)
const DEVICES = { iphone: { width: 440, height: 956, deviceScaleFactor: 3, mobile: true }, ipad: { width: 1032, height: 1376, deviceScaleFactor: 2, mobile: true },
  iphone65: { width: 428, height: 926, deviceScaleFactor: 3, mobile: true }, iphone61: { width: 402, height: 874, deviceScaleFactor: 3, mobile: true } };
const [mode, device = 'iphone', out, ...waves] = process.argv.slice(2);
const metrics = DEVICES[device];
if (mode === 'keyart') {
  const b = await openBrowser({});
  for (const [w, hgt, query, out] of [[3840, 1646, 'portrait&header', 'header.png'], [1920, 1080, 'portrait', 'keyart.png'], [1024, 1024, 'square&notext&y=50%', 'iap-wave_pass-promo.png']]) {
    await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: hgt, deviceScaleFactor: 1, mobile: false });
    await b.go(b.base + `app/store/keyart.html?${query}&img=raw/keyart-tube.png`);
    if (!(await b.waitFor("document.title === 'ready'", 20000))) console.log('not ready');
    await sleep(300);
    const r = await b.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(join(root, 'app/store/screenshots', out), Buffer.from(r.result.data, 'base64'));
    console.log(out);
  }
  process.exit(0);
}
if (!['raw', 'frames'].includes(mode) || !metrics || (mode === 'raw' && !out)) { console.log('node app/store/capture.mjs raw <iphone|ipad> <out dir> [wave[:seed] ...] | frames <iphone|ipad>'); process.exit(1); }

const acct = join(root, 'src/account.js'), was = fs.readFileSync(acct, 'utf8');
if (mode === 'raw') fs.writeFileSync(acct, was.replace(/^const LIVE = true;/m, 'const LIVE = false;'));
try {
  const b = await openBrowser({});
  await b.send('Emulation.setDeviceMetricsOverride', metrics);
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); // (the touch hints: Swipe, Tap)
  const snap = async (file) => { const r = await b.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); };
  if (mode === 'raw') {
    fs.mkdirSync(out, { recursive: true });
    for (const spec of waves.length ? waves : ['reef', 'point', 'queens', 'haleiwa', 'tunas', 'hazards']) {
      const [wave, seed = '3'] = spec.split(':');
      await b.go(b.base + `?play&auto&wave=${wave}&seed=${seed}`);
      await b.waitFor("window.__dbg && window.__dbg.state === 'play'", 60000);
      for (let i = 0; i < 16; i++) {
        await sleep(500);
        const st = await b.evaluate('window.__dbg?.state');
        await snap(join(out, `${wave}-${seed}-${String(i).padStart(2, '0')}.png`));
        if (st && st !== 'play') break;
      }
      console.log('ride', spec);
    }
    // inside the barrel: Pipe from the drop-in in the barrel view (main.js startsInBarrelView); the tube's frames are ~3.5 s in
    for (const seed of [3, 5]) {
      await b.go(b.base + `?play&auto&startview=barrel&wave=reef&seed=${seed}`);
      await b.waitFor("window.__dbg && window.__dbg.state === 'play'", 60000);
      for (let i = 0; i < 60; i++) { // (every ~0.1 s, named by how high on the face she is: the low ones, h ~0.1, ~4 s in, are under the lip; the user, 2026-12-16)
        const d = await b.evaluate('JSON.stringify(window.__dbg)').then((v) => JSON.parse(v || '{}'));
        if (d.state !== 'play' || d.mode === 'wipe') break;
        if (i > 15 && d.view) await snap(join(out, `barrel-${seed}-${String(i).padStart(2, '0')}-h${d.h.toFixed(2)}.png`));
        await sleep(80);
      }
    }
    console.log('barrel');
    // hang ten at Queens: the autopilot drops in, then the page takes over (window.__manual): Up walks to the nose, and the
    // arrows hold a line mid-face in the pocket (as test/hang10.mjs) until she steps up (rider.js tenPocket ...). Walking up 3 s in,
    // once the wave ahead has stood up, keeps the nose over the clean face, not the crumbling whitewater (the user, 2026-12-16)
    for (const seed of [3, 5]) {
      await b.go(b.base + `?play&auto&wave=queens&seed=${seed}`);
      await b.waitFor("window.__dbg && window.__dbg.state === 'play' && window.__dbg.mode === 'surf'", 60000);
      await sleep(600);
      await b.evaluate(`(() => {
        window.__manual = true;
        const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, key: code }));
        let held = null, presses = 0, last = 0; const t0 = performance.now();
        setInterval(() => {
          const d = window.__dbg; if (!d || d.state !== 'play') return;
          if (performance.now() - t0 > 3000 && d.foot < 0.99 && presses < 6 && performance.now() - last > 700) { key('keydown', 'ArrowUp'); key('keyup', 'ArrowUp'); presses++; last = performance.now(); }
          const want = Math.max(-0.5, Math.min(0.5, (0.38 - d.h) * 3)) * 57.3; // (settles ~0.5 up the face)
          const s = Math.abs(want - d.phi) < 3.5 ? 0 : -Math.sign(want - d.phi); // (Queens is a right: Left turns down)
          const code = s > 0 ? 'ArrowLeft' : s < 0 ? 'ArrowRight' : null;
          if (code !== held) { if (held) key('keyup', held); if (code) key('keydown', code); held = code; }
        }, 16);
      })()`);
      for (let t = 0, n = 0; t < 140 && n < 6; t++) {
        const d = await b.evaluate('JSON.stringify(window.__dbg)').then((v) => JSON.parse(v || '{}'));
        if (d.state !== 'play' || d.mode !== 'surf') break;
        if (d.ten >= 0.95) await snap(join(out, `hangten-${seed}-${n++}.png`));
        await sleep(300);
      }
    }
    console.log('hang ten');
    await b.go(b.base + '?play&auto&heat=1m&seed=3&wave=point');
    if (await b.waitFor(`!document.getElementById('judge').hidden && document.getElementById('judge-heat').textContent`, 120000)) {
      for (let i = 0; i < 3; i++) { await sleep(700); await snap(join(out, `heat-${i}.png`)); }
    }
    console.log('heat');
    await b.go(b.base + 'builder.html');
    await sleep(20000); // (the wave worked out and drawn)
    await snap(join(out, 'builder.png'));
    console.log('builder');
  } else {
    fs.mkdirSync(join(root, 'app/store/screenshots'), { recursive: true });
    for (let n = 1; n <= SCENES.length; n++) {
      await b.go(b.base + `app/store/frame.html?n=${n}&raw=raw${device === 'ipad' ? '&ipad=1' : ''}`);
      if (!(await b.waitFor("document.title === 'ready'", 20000))) console.log('not ready', n);
      await sleep(300);
      await snap(join(root, 'app/store/screenshots', `${device}-${n}.png`));
      console.log(`${device}-${n}`);
    }
  }
} finally { fs.writeFileSync(acct, was); }
process.exit(0);
