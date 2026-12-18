// The builder's Takeoff setting (rider.js TAKEOFF; the user, 2026-12-07): the row shows on the Pipeline preset's ride panel, and
// picking Deep is kept with the design. (DROP IN puts it in the ride: test/deep-takeoff.mjs plays a built ride with it.)
//   node test/takeoff-builder-browser.mjs
import fs from 'node:fs';
import { openBrowser, sleep } from './browser-lib.mjs';
const acct = new URL('../src/account.js', import.meta.url), was = fs.readFileSync(acct, 'utf8');
fs.writeFileSync(acct, was.replace(/^const LIVE = true;/m, 'const LIVE = false;')); // (the paywall off while this runs, as test/end-shots.mjs)
process.on('exit', () => fs.writeFileSync(acct, was));
const b = await openBrowser({ shots: '/tmp/takeoff-builder' });
const { check } = b;
await b.go(b.base + 'builder.html?preset=pipeline');
await b.waitFor("[...document.querySelectorAll('#ride button')].some((x) => x.textContent === 'Deep')", 60000);
const labels = await b.evaluate("[...document.querySelectorAll('#ride button')].map((x) => x.textContent)");
check(['Shoulder', 'Peak', 'Deep'].every((l) => labels.includes(l)), `Takeoff: Shoulder / Peak / Deep (${labels.join(', ')})`);
check(await b.evaluate("[...document.querySelectorAll('#ride button')].find((x) => x.textContent === 'Deep').classList.contains('on')"), 'Deep by default on the Pipeline preset (Pipe\'s own takeoff, ui.js freshRide)');
await b.evaluate("[...document.querySelectorAll('#ride button')].find((x) => x.textContent === 'Peak').click()");
await sleep(300);
check(await b.evaluate("[...document.querySelectorAll('#ride button')].find((x) => x.textContent === 'Peak').classList.contains('on')"), 'Peak picked');
await b.shot('panel');
const saved = await b.evaluate("JSON.parse(localStorage.getItem('rys-rad-waves-builder') || '{}').takeoff");
check(saved === 'peak', `kept with the design (${saved}); DROP IN sends it in the ride (ridePayload), test/deep-takeoff.mjs plays it`);
await b.go(b.base + 'builder.html'); // (a preset starts a new break: the reload opens the design kept here)
await b.waitFor("[...document.querySelectorAll('#ride button')].some((x) => x.textContent === 'Deep')", 60000);
check(await b.evaluate("[...document.querySelectorAll('#ride button')].find((x) => x.textContent === 'Peak').classList.contains('on')"), '... and still picked after a reload');
b.done();
