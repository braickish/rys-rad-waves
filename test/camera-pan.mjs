// The surfer stays on screen when the camera swings ahead for a section (the user, 2026-11-29: panning for a section lost
// the surfer off the side of a phone). Rides a built wave with a section (test/closeouts.mjs' wave) on autopilot with
// ?campan (the swung camera all ride) and checks every frame where the surfer is on the screen: within VIEW_KEEP of the middle.
// node test/camera-pan.mjs [width height label side shotsDir]   (default: a phone held upright, a left; also try 390 844 phoneR right, 1280 720 laptop left)
import { openBrowser, sleep } from './browser-lib.mjs';
import { encodeBuilt } from '../src/waves/built.js';
const [W, H, tag] = [Number(process.argv[2] || 390), Number(process.argv[3] || 844), process.argv[4] || 'phone'];
const lead = 3, c = 5.5, raw = (x) => x / 8 - lead * Math.max(0, 1 - ((x - 100) / 20) ** 2) ** 2, step = 2, tc = [];
let run = -Infinity; for (let x = 0; x <= 340; x += step) { run = Math.max(run, raw(x)); tc.push(run); }
const at = (x) => tc[Math.max(0, Math.min(tc.length - 1, Math.round(x / step)))];
const prof = [];
for (let x = 0; x <= 300; x += 10) { const w0 = Math.max(0, Math.min(x - 20, 260)), v = Math.min(25, 40 / Math.max(0.05, at(w0 + 40) - at(w0))); const e = at(x) - raw(x);
  prof.push({ s: x, peel: +Math.sqrt(Math.max(0, v * v - c * c)).toFixed(2), k: 0, H: 3, c, u: x >= 50 && x <= 160 ? 3 : 1.5, ...(e > 0.05 ? { e: +e.toFixed(2) } : {}) }); }
const data = { v: 1, mode: 'full', side: process.argv[5] || 'left', length: 300, base: 8, H: 3, c, profile: prof };
const b = await openBrowser({ shots: process.argv[6] && process.argv[6] + '/' + tag });
await b.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < H });
await b.go(`${b.base}index.html?wave=built&play&auto&campan#built=${await encodeBuilt(data)}`);
await b.waitFor('window.__dbg && __dbg.state === "play"', 30000);
const fov = W < H ? 1.15 : 0.95;
let worst = 0, n = 0, shot = 0, maxSp = 0;
for (let i = 0; i < 60; i++) {
  await sleep(250);
  const d = await b.evaluate('JSON.stringify(window.__dbg)'); if (!d) continue; const g = JSON.parse(d);
  if (g.mode !== 'surf' || g.shot !== 'surf') continue; // (the classic camera's frames: the barrel view is its own shot)
  const sub = (a, q) => a.map((v, k) => v - q[k]), dot = (a, q) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2];
  const nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, cr = (a, q) => [a[1] * q[2] - a[2] * q[1], a[2] * q[0] - a[0] * q[2], a[0] * q[1] - a[1] * q[0]];
  const f = nrm(sub(g.ct, g.cam)), r = nrm(cr(f, [0, 1, 0])), u = cr(r, f), s = sub([g.pos[0], g.pos[1] + 0.9, g.pos[2]], g.cam), z = dot(s, f);
  const tY = Math.tan(fov / 2), sx = dot(s, r) / z / (tY * g.asp), sy = dot(s, u) / z / tY; // (-1..1 = screen edges)
  n++; worst = Math.max(worst, Math.abs(sx), Math.abs(sy)); maxSp = Math.max(maxSp, g.sp);
  if (i % 4 === 0 || Math.abs(sx) > 0.8 || (g.sp > 0.9 && shot < 2 && i > 16)) console.log(`t${(i / 4).toFixed(1)} xs ${g.xs} pan ${g.sp} surfer on screen x ${sx.toFixed(2)} y ${sy.toFixed(2)}`);
  if (g.sp > 0.95 && shot < 2 && i > 16) { await b.shot('pan' + shot++); }
  if (i === 6) await b.shot('before');
}
b.check(maxSp > 0.9, `${tag}: the section pan happened (max ${maxSp})`);
b.check(worst <= 0.66, `${tag}: the surfer stayed on screen, at most ${worst.toFixed(2)} of the way to an edge (${n} frames)`);
await b.done();
