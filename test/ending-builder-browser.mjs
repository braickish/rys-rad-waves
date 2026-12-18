// The builder's Ending setting (the user, 2026-12-08: "two options: closeout or shoulder"): the row shows on the Pipeline preset's
// ride panel (a Fun full ride) with the reef's own ending marked and picked, and picking the other is kept with the design.
// (fun.js step 10 makes the ending: test/built-ending.mjs plays both on Pipe.)
//   node test/ending-builder-browser.mjs
import fs from 'node:fs';
import { openBrowser, sleep } from './browser-lib.mjs';
const acct = new URL('../src/account.js', import.meta.url), was = fs.readFileSync(acct, 'utf8');
fs.writeFileSync(acct, was.replace(/^const LIVE = true;/m, 'const LIVE = false;')); // (the paywall off while this runs, as test/end-shots.mjs)
process.on('exit', () => fs.writeFileSync(acct, was));
const b = await openBrowser({ shots: '/tmp/ending-builder' });
const { check } = b;
const btn = (t) => `[...document.querySelectorAll('#ride button')].find((x) => x.textContent === ${JSON.stringify(t)})`;
await b.go(b.base + 'builder.html?preset=pipeline');
await b.waitFor(`!!${btn('Closeout')}`, 60000);
const labels = await b.evaluate("[...document.querySelectorAll('#ride button')].map((x) => x.textContent)");
check(labels.includes('Shoulder (reef)') && labels.includes('Closeout'), `Ending: Shoulder (reef) / Closeout (${labels.join(', ')})`);
check(await b.evaluate(`${btn('Shoulder (reef)')}.classList.contains('on')`), "the reef's own (Pipe backs off into its channel) by default");
await b.evaluate(`${btn('Closeout')}.click()`);
await sleep(300);
check(await b.evaluate(`${btn('Closeout')}.classList.contains('on')`), 'Closeout picked');
await b.shot('panel');
const saved = await b.evaluate("JSON.parse(localStorage.getItem('rys-rad-waves-builder') || '{}').ending");
check(saved === 'closeout', `kept with the design (${saved})`);
await b.go(b.base + 'builder.html'); // (a preset starts a new break: the reload opens the design kept here)
await b.waitFor(`!!${btn('Closeout')}`, 60000);
check(await b.evaluate(`${btn('Closeout')}.classList.contains('on')`), '... and still picked after a reload');
await b.evaluate(`${btn('Shoulder (reef)')}.click()`); await sleep(300);
check(await b.evaluate("JSON.parse(localStorage.getItem('rys-rad-waves-builder') || '{}').ending") == null, "back to the reef's own: nothing stored");
b.done();
