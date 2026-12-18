// "View reef and swell settings" (the user, 2026-12-01): under the free-surf end card of a wave made in the builder, a link to its
// reef and swell in the builder, read only; Save as new there makes your own copy, editable (never the listed wave).
//   node test/reef-view-browser.mjs [shotPrefix]
import { openBrowser, sleep } from './browser-lib.mjs';

const b = await openBrowser({ shots: process.argv[2] });
const { check, evaluate, waitFor, shot, go } = b;

// The game: ride Queens to the end (no input: the ride ends), and the end card has the link to its reef.
await go(b.base + '?play&wave=queens&seed=2');
await waitFor("window.__dbg && window.__dbg.state === 'play'", 20000);
const over = await waitFor("!document.getElementById('over').hidden", 120000);
check(!!over, 'the ride ends on the free-surf end card');
const link = await evaluate(`(() => { const a = document.getElementById('over-reef'); return { shown: !a.hidden && a.offsetParent !== null, href: a.getAttribute('href'), text: a.textContent, color: getComputedStyle(a).color }; })()`);
check(link.shown && link.text === 'View reef and swell settings', `the link under the button: "${link.text}"`);
check(link.href === 'builder.html?view=queens', `to Queens' reef, read only (${link.href})`);
check(link.color === 'rgb(255, 255, 255)', 'plain white');
await shot('end-card');
// (your own break from the builder (DROP IN): not one of the listed waves, no link; Pipe would do too, but it needs the Wave Pass,
// and signed out the game drops you on Raglan instead)
await go('about:blank'); await waitFor("location.href === 'about:blank'", 10000); // (so the checks below read the new page, not the last one)
await go(b.base + '?play&wave=built&seed=2');
await waitFor("window.__dbg && window.__dbg.state === 'play'", 20000);
await waitFor("!document.getElementById('over').hidden", 120000);
check(await evaluate("window.__dbg.wave === 'built' && document.getElementById('over-reef').hidden"), 'your own break (DROP IN): no link');

// The builder, viewing: your own design in this browser is left alone, nothing can be changed, Save as new makes it yours.
await go(b.base + 'builder.html');
await waitFor('window.__builder && window.__builder.blocks', 20000);
await evaluate(`localStorage.setItem('rys-rad-waves-builder', JSON.stringify({ blocks: [{ id: 99, type: 'pinnacle', x: 900, y: 500 }], swell: { H: 2, T: 12, dir: 0 } }))`);
await go(b.base + 'builder.html?view=queens');
await waitFor('window.__builder && window.__builder.blocks && window.__builder.blocks.length', 20000);
await sleep(1500);
const v = await evaluate(`(() => ({ bar: !document.getElementById('view-bar').hidden, name: document.getElementById('view-name').textContent,
  view: window.__builder.view, H: window.__builder.swell.H, blocks: window.__builder.blocks.length,
  locked: ['H', 'T', 'D', 'WT', 'queens', 'clear', 'reset-coast'].every((id) => document.getElementById(id).disabled),
  palette: [...document.querySelectorAll('#palette button')].every((x) => x.disabled),
  save: !document.getElementById('view-save').disabled }))()`);
check(v.bar && v.name === 'Queens' && v.view, "a read-only view of Queens' reef, with the bar over the map");
check(v.H === 1.15 && v.blocks === 4, `Queens' reef and swell (swell ${v.H} m, ${v.blocks} blocks)`);
check(v.locked && v.palette, 'the swell, the presets and the blocks palette are locked');
check(v.save, 'Save as new is there');
// (dragging a coastline handle does nothing: a real drag, through the browser's input)
const h = await evaluate(`(() => { const k = 4, c = window.__coastSpot(k), r = document.getElementById('map').getBoundingClientRect(); return { k, x: r.left + c.X, y: r.top + c.Y, was: window.__builder.coast.pts[k][0] }; })()`);
for (const [type, dy] of [['mousePressed', 0], ['mouseMoved', 30], ['mouseMoved', 60], ['mouseReleased', 60]]) await b.send('Input.dispatchMouseEvent', { type, x: h.x, y: h.y + dy, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
await sleep(300);
check(await evaluate(`window.__builder.coast.pts[${h.k}][0]`) === h.was, 'dragging the coastline does nothing');
check(await evaluate(`JSON.parse(localStorage.getItem('rys-rad-waves-builder')).blocks[0].id === 99`), 'your own design in this browser is left as it was');
await shot('view');
await evaluate("document.getElementById('view-save').click()");
await sleep(800);
const after = await evaluate(`(() => ({ bar: !document.getElementById('view-bar').hidden, view: window.__builder.view, url: location.search,
  open: ['H', 'T', 'D', 'WT', 'clear'].every((id) => !document.getElementById(id).disabled), kept: JSON.parse(localStorage.getItem('rys-rad-waves-builder')).blocks.length,
  top: document.getElementById('this-break').textContent }))()`);
check(!after.bar && !after.view && !after.url.includes('view'), 'Save as new: the view gives way to editing');
check(after.open, '... everything editable');
check(after.kept === 4, '... and the copy is your design now (Queens\' 4 blocks)');
check(/log in|sign up|Saving|Save/i.test(after.top), `... with saving to My breaks offered (signed out: "${after.top.slice(0, 60)}")`);
await shot('after-save-new');

// (the user, 2026-12-17: a copy of Tunas started from what the last design had open: its wave pick, the shoulder takeoff. A view is a new
// break, with the game's own settings: Tunas takes off deep)
await evaluate(`localStorage.setItem('rys-rad-waves-builder', JSON.stringify({ blocks: [], swell: { H: 2, T: 12, dir: 0 }, pick: 1, pickKey: { tier: 'outside', x: 641, y: 192 }, takeoff: 'peak', ending: 'shoulder', board: 'gun', loop: { on: true, side: 'left' } }))`);
await go(b.base + 'builder.html?view=tunas');
await waitFor('window.__builder && window.__builder.blocks && window.__builder.blocks.length && window.__builder.wave', 20000);
await sleep(1500);
await evaluate("document.getElementById('view-save').click()");
await sleep(800);
const t = await evaluate(`(() => { const s = window.__builder; return { pick: s.pick, key: s.pickKey, takeoff: s.takeoff, ending: s.ending, board: s.board, loop: s.loop.on, side: s.loop.side }; })()`);
check(t.pick === 0 && Math.abs(t.key.x - 452) < 5 && Math.abs(t.key.y - 620) < 5, `the copy of Tunas rides Tunas' main wave, not the last design's pick (${JSON.stringify(t.key)})`);
check(t.takeoff === 'deep' && t.ending === null && t.board === 'shortboard' && !t.loop && t.side === 'right', `... with the game's settings: deep takeoff, full ride, the right (${JSON.stringify(t)})`);
await b.done();
