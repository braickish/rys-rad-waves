// The App Store app previews (videos; app/store/listing.md): rides filmed in the game at the preview's exact size, then cut
// together with captions and an end card. Headless Chrome with WebGPU (test/browser-lib.mjs serves the repo) and ffmpeg.
//
//   node app/store/preview.mjs film <iphone|ipad> <name>=<ride> ...
//        Films each ride as it plays in the game, frame by frame at 30 fps (the game's own Share video, src/video.js: the
//        game's picture only, no buttons), to app/store/clips/<device>-<name>.mp4. A ride is a saved replay (.json, the
//        game's Save replay), or auto:<wave>[:<seed>[:<view>]] for an autopilot ride (view: a camera, as ?startview=, e.g.
//        barrel). Device wide: 1920 x 1080, for frames (ffmpeg them out) for the key art.
//   node app/store/preview.mjs sheet <iphone|ipad> <name>
//        A contact sheet of a clip, a frame every half second with its time on it, to pick the parts to use:
//        app/store/clips/<device>-<name>-sheet.jpg.
//   node app/store/preview.mjs cut <iphone|ipad>
//        The preview from app/store/previews.js (which part of which clip, each one's caption, the end card), to
//        app/store/previews/<device>.mp4, made to Apple's spec: 15-30 s, H.264 High 4.0 at ~11 Mbps, 30 fps, stereo AAC
//        (silent), 886 x 1920 (iPhone) or 1200 x 1600 (iPad 13").
//
// The Wave Pass lock is lifted in src/account.js while filming (put back after), as the browser isn't signed in.
import fs from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { openBrowser, root, sleep } from '../../test/browser-lib.mjs';
import { PREVIEWS } from './previews.js';

// (the canvas is the viewport x 2: the preview's size exactly; src/renderer.js caps the pixel ratio at 2)
const DEVICES = { iphone: { width: 443, height: 960, deviceScaleFactor: 2, mobile: true, W: 886, H: 1920 },
  ipad: { width: 600, height: 800, deviceScaleFactor: 2, mobile: true, W: 1200, H: 1600 },
  wide: { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false, W: 1920, H: 1080 } }; // (wide: frames for the key art, capture.mjs keyart)
const FPS = 30, FADE = 0.3; // (s: the dissolve between parts)
const [mode, device, ...args] = process.argv.slice(2);
const D = DEVICES[device];
if (!['film', 'sheet', 'cut'].includes(mode) || !D) {
  console.log('node app/store/preview.mjs film <iphone|ipad|wide> <name>=<replay.json|auto:wave[:seed]> ... | sheet <iphone|ipad> <name> | cut <iphone|ipad>');
  process.exit(1);
}
const clips = join(root, 'app/store/clips'), outDir = join(root, 'app/store/previews');
const clipFile = (name) => join(clips, `${device}-${name}.mp4`);
const ff = (a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'] });
const probe = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
const metrics = { width: D.width, height: D.height, deviceScaleFactor: D.deviceScaleFactor, mobile: D.mobile };

if (mode === 'film') {
  fs.mkdirSync(clips, { recursive: true });
  const acct = join(root, 'src/account.js'), was = fs.readFileSync(acct, 'utf8');
  fs.writeFileSync(acct, was.replace(/^const LIVE = true;/m, 'const LIVE = false;'));
  try {
    const b = await openBrowser({});
    await b.send('Emulation.setDeviceMetricsOverride', metrics);
    for (const spec of args) {
      const [name, ride] = spec.split(/=(.*)/s);
      if (!name || !ride) { console.log(`skip ${spec}: give name=<ride>`); continue; }
      if (ride.startsWith('auto:')) { // an autopilot ride, then its Share video
        const [, wave, seed = '3', view] = ride.split(':');
        await b.go(b.base + `?play&auto&judge&fixedres&wave=${wave}&seed=${seed}${view ? `&startview=${view}` : ''}`);
        if (!(await b.waitFor('!!window.__replay', 240000))) { console.log(`${name}: the ride didn't end`); continue; }
        await b.waitFor(`!!document.querySelector('.replay-btns:not([hidden]) button[data-act=share]:not([hidden])')`, 10000);
        await b.evaluate(`[...document.querySelectorAll('button[data-act=share]')].find((x) => x.offsetParent).click()`);
      } else { // a saved replay: handed over by sessionStorage, then the page films it (main.js ?replay=session&video)
        const text = fs.readFileSync(ride, 'utf8');
        await b.go(b.base + '?fixedres');
        await b.waitFor('!!window.__dbg', 60000);
        await b.evaluate(`sessionStorage.setItem('rys-rad-waves-replay', ${JSON.stringify(text)})`);
        await b.go(b.base + '?fixedres&replay=session&video');
      }
      const v = JSON.parse(await b.waitFor(`window.__video && JSON.stringify({ ...window.__video, blob: undefined })`, 600000) || 'null');
      if (!v) { console.log(`${name}: no video (${await b.evaluate(`document.getElementById('video').innerText`)})`); continue; }
      const b64 = await b.evaluate(`new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(window.__video.blob); })`);
      fs.writeFileSync(clipFile(name), Buffer.from(b64, 'base64'));
      console.log(`${name}: ${v.seconds.toFixed(1)} s, ${v.w}x${v.h}${v.w !== D.W || v.h !== D.H ? ` (not ${D.W}x${D.H}: cut scales it)` : ''} -> ${clipFile(name)}`);
    }
    await b.close?.();
  } finally { fs.writeFileSync(acct, was); }
  process.exit(0);
}

if (mode === 'sheet') {
  const f = clipFile(args[0]), cols = 6, w = 220;
  const n = Math.ceil(probe(f) * 2), rows = Math.ceil(n / cols);
  const out = join(clips, `${device}-${args[0]}-sheet.jpg`);
  ff(['-i', f, '-vf', `fps=2,scale=${w}:-2,drawtext=text='%{eif\\:n/2\\:d}.%{eif\\:mod(n\\,2)*5\\:d}s':x=6:y=6:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6,tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '3', out]);
  console.log(out);
  process.exit(0);
}

// cut
const plan = PREVIEWS[device];
const tmp = fs.mkdtempSync(join(root, 'test/out/preview-'));
fs.mkdirSync(outDir, { recursive: true });
try {
  // the captions and the end card, drawn by the page in the screenshots' style (caption.html), transparent around the text
  const b = await openBrowser({});
  await b.send('Emulation.setDeviceMetricsOverride', metrics);
  await b.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  const draw = async (file, q) => {
    await b.go(b.base + `app/store/caption.html?${new URLSearchParams({ ...q, ...(device === 'ipad' ? { ipad: 1 } : {}) })}`);
    await b.waitFor("document.title === 'ready'", 20000); await sleep(200);
    const r = await b.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  };
  const parts = [];
  for (const [i, c] of plan.clips.entries()) {
    const cap = join(tmp, `cap-${i}.png`);
    await draw(cap, { h: c.h || '', p: c.p || '' });
    parts.push({ ...c, cap, file: clipFile(c.clip), dur: c.to - c.from });
  }
  const endPng = join(tmp, 'end.png');
  await draw(endPng, { end: 1, h: plan.end.h, p: plan.end.p || '', s: plan.end.s || '' });
  await b.close?.();

  // each part: its piece of the clip at the preview's size, the caption faded in and out over it
  const segs = [];
  for (const [i, p] of parts.entries()) {
    const seg = join(tmp, `seg-${i}.mp4`), d = p.dur;
    const capIn = 0.25, capOut = Math.max(capIn + 0.6, d - 0.45);
    ff(['-ss', String(p.from), '-t', String(d), '-i', p.file, '-loop', '1', '-t', String(d), '-i', p.cap, '-filter_complex',
      `[0:v]fps=${FPS},scale=${D.W}:${D.H}:force_original_aspect_ratio=increase,crop=${D.W}:${D.H},setsar=1[v];` +
      `[1:v]format=rgba,fade=in:st=${capIn}:d=0.35:alpha=1,fade=out:st=${capOut}:d=0.35:alpha=1[c];` +
      `[v][c]overlay=0:0:format=auto,format=yuv420p[o]`, '-map', '[o]', '-r', String(FPS), '-c:v', 'libx264', '-crf', '12', '-preset', 'medium', seg]);
    segs.push({ file: seg, dur: d });
  }
  const endSeg = join(tmp, 'seg-end.mp4');
  ff(['-loop', '1', '-t', String(plan.end.secs), '-i', endPng, '-vf', `fps=${FPS},scale=${D.W}:${D.H},setsar=1,format=yuv420p`, '-r', String(FPS), '-c:v', 'libx264', '-crf', '12', endSeg]);
  segs.push({ file: endSeg, dur: plan.end.secs });

  // dissolved together; a silent stereo track (Apple's spec: stereo AAC 256 kbps); 15-30 s
  const total = segs.reduce((a, s) => a + s.dur, 0) - FADE * (segs.length - 1);
  if (total < 15 || total > 30) throw new Error(`the preview runs ${total.toFixed(2)} s: Apple takes 15-30 s (app/store/previews.js)`);
  let chain = '', last = '[0:v]', at = 0;
  for (let i = 1; i < segs.length; i++) {
    at += segs[i - 1].dur - FADE;
    chain += `${last}[${i}:v]xfade=transition=fade:duration=${FADE}:offset=${at.toFixed(3)}[x${i}];`;
    last = `[x${i}]`;
  }
  const out = join(outDir, `${device}.mp4`);
  ff([...segs.flatMap((s) => ['-i', s.file]), '-f', 'lavfi', '-t', String(total), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-filter_complex', `${chain}${last}format=yuv420p[v]`, '-map', '[v]', '-map', `${segs.length}:a`,
    '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.0', '-b:v', '11M', '-maxrate', '12M', '-bufsize', '24M', '-preset', 'slow',
    '-r', String(FPS), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-ac', '2', '-shortest', '-movflags', '+faststart', out]);
  const mb = fs.statSync(out).size / 1e6;
  console.log(`${out}: ${probe(out).toFixed(2)} s, ${D.W}x${D.H}, ${mb.toFixed(1)} MB`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(0);
