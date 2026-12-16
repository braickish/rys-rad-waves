// App Review's account (supabase/functions/review-sign-in, app/README.md) through the real code form, against the cloud
// project (the secrets live there): a wrong code is refused with the usual words, the fixed code signs you in to it.
// No email is sent (the form is shown straight away, as after "Send"). The code is never in the repo: pass it in.
// REVIEW_CODE=<the code> node test/review-sign-in-browser.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = process.env.REVIEW_CODE, EMAIL = 'hello+appreview@braickish.com';
if (!CODE) { console.log('REVIEW_CODE not set: skipped'); process.exit(0); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const webPort = 8800 + Math.floor(Math.random() * 400), cdpPort = 9300 + Math.floor(Math.random() * 500);
const server = spawn('python3', ['-m', 'http.server', String(webPort), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'rrw-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${cdpPort}`, '--window-size=900,700', 'about:blank'], { stdio: 'ignore' });
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
let targets;
for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); if (targets.length) break; } catch {} await sleep(200); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const done = async () => { try { ws.close(); } catch {} chrome.kill(); server.kill(); await sleep(300); rmSync(profile, { recursive: true, force: true }); process.exit(fails ? 1 : 0); };

await send('Runtime.enable');
await send('Page.navigate', { url: `http://127.0.0.1:${webPort}/privacy.html?sb=cloud` }); // (a plain page: the form on its own)
await sleep(1500);
const tryCode = (code) => evaluate(`(async () => {
  const { codeForm } = await import('./src/code-entry.js');
  const acct = await import('./src/account.js');
  await (await acct.initAccount()).auth.signOut({ scope: 'local' }).catch(() => {});
  let done = false; const f = codeForm(${JSON.stringify(EMAIL)}, { onDone: () => { done = true; } }); document.body.append(f);
  f.querySelector('input').value = ${JSON.stringify(code)}; f.requestSubmit();
  for (let i = 0; i < 80 && !done && !f.querySelector('.code-msg').textContent; i++) await new Promise((r) => setTimeout(r, 250));
  const u = (await (await acct.initAccount()).auth.getUser()).data.user;
  const out = { done, msg: f.querySelector('.code-msg')?.textContent || '', email: u?.email || null }; f.remove(); return JSON.stringify(out);
})()`).then((v) => JSON.parse(v || '{}'));

const wrong = await tryCode('1234509876');
check(!wrong.done && !wrong.email && wrong.msg, `a wrong code is refused: "${wrong.msg}"`);
const right = await tryCode(CODE);
check(right.done && right.email === EMAIL, `the review code signs in: ${right.email}`);
console.log(fails ? `\n${fails} failed` : '\nApp Review can sign in');
await done();
