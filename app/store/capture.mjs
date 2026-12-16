// The App Store screenshots (app/store/listing.md), with headless Chrome and WebGPU (test/browser-lib.mjs serves the repo).
//   node app/store/capture.mjs raw <iphone|ipad> <out dir> [wave[:seed] ...]   candidate frames: an autopilot ride on each
//        wave (a frame every 0.5 s), a practice heat's judges' sheet, and the builder. The autopilot's ride differs run to
//        run, so pick by eye and copy the ones you want to app/store/raw/<device>-<name>.png (the names in scenes.js).
//   node app/store/capture.mjs frames <iphone|ipad>   app/store/screenshots/<device>-1..6.png: frame.html around each raw.
// iPhone 6.9" is 1320 x 2868 (440 x 956 at 3x), iPad 13" 2064 x 2752 (1032 x 1376 at 2x). The Wave Pass lock is lifted
// in src/account.js while it runs (put back after), as the test browser isn't signed in.
import fs from 'node:fs';
import { join } from 'node:path';
import { openBrowser, root, sleep } from '../../test/browser-lib.mjs';
import { SCENES } from './scenes.js';

const DEVICES = { iphone: { width: 440, height: 956, deviceScaleFactor: 3, mobile: true }, ipad: { width: 1032, height: 1376, deviceScaleFactor: 2, mobile: true } };
const [mode, device = 'iphone', out, ...waves] = process.argv.slice(2);
const metrics = DEVICES[device];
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
