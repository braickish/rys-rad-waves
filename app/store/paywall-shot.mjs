// The in-app purchases' review screenshots (app/store/listing.md: App Store Connect asks for one per product): the paywall as
// the iOS app shows it (App Store prices, Apple's renewal wording, Restore purchases), signed in so its buy buttons show, at the
// 6.9" iPhone's size. Headless Chrome on the local stack (npm run db:start; test/browser-lib.mjs serves the repo, and the
// sign-in email comes from Mailpit). The page is told it's the app (window.Capacitor, with a NativePurchases that has no
// prices to give, so the sheet shows store.js FALLBACK: the App Store's US prices).
//   node app/store/paywall-shot.mjs   -> app/store/screenshots/iap-wave_pass.png and iap-pro.png (1320 x 2868)
import fs from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { openBrowser, signInOnTitle, root, sleep } from '../../test/browser-lib.mjs';

const API = process.env.SB_URL || 'http://127.0.0.1:55321';
const SECRET = process.env.SB_SECRET || JSON.parse(execSync('npx supabase status -o json', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString()).SECRET_KEY;
const H = { apikey: SECRET, authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' };

const b = await openBrowser({});
await b.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 956, deviceScaleFactor: 3, mobile: true });
await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.Capacitor = { isNativePlatform: () => true, isPluginAvailable: () => false,
  Plugins: { NativePurchases: { getProducts: () => Promise.reject(new Error('no store here')), addListener: () => Promise.resolve({ remove() {} }) } } };` });
await b.go(`${b.base}?wave=point`);
await signInOnTitle(b, `paywall-${Date.now()}@example.com`);
await b.waitFor(`${b.vis('acct-handle-form')} || ${b.vis('acct-who')}`, 20000);
const a = await b.evaluate(`JSON.parse(localStorage.getItem('rys-rad-waves-auth'))`);
await fetch(`${API}/rest/v1/profiles`, { method: 'POST', headers: H, body: JSON.stringify({ id: a.user.id, handle: `surfer${Date.now() % 1e6}` }) });
fs.mkdirSync(join(root, 'app/store/screenshots'), { recursive: true });
for (const [want, wave] of [['wave_pass', 'reef'], ['pro', 'point']]) {
  await b.go(`${b.base}?wave=${wave}&buy=${want}`);
  if (!(await b.waitFor(`!!document.querySelector('#paywall .pw-buy')`, 30000))) { console.log(`${want}: no buy button`); continue; }
  await sleep(1500); // (the game drawn behind the sheet)
  const r = await b.send('Page.captureScreenshot', { format: 'png' });
  const out = join(root, `app/store/screenshots/iap-${want}.png`);
  fs.writeFileSync(out, Buffer.from(r.result.data, 'base64'));
  console.log(out);
}
process.exit(0);
