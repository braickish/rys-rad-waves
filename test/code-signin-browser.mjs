// Sign-in by the emailed code (the iOS app: its link would open Safari instead), against the local stack with the
// send-email hook served (npm run db:start; npm run functions:serve):
//   1. the email words: a sign-in link email shows its code too, a code email shows just the code
//   2. the title screen: send the email, a code box appears; a wrong code says so; the right one signs you in (handle picker)
//   3. a guest adding their email ("Keep your scores"): the new address's code keeps the same account
// Run: node test/code-signin-browser.mjs
import { openBrowser, sleep } from './browser-lib.mjs';
import { buildEmail } from '../supabase/functions/send-email/emails.js';

const MAIL = process.env.MAILPIT_URL || 'http://127.0.0.1:55324';
async function latestCode(email, after, ms = 10000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    const m = list.messages?.find((x) => Date.parse(x.Created) > after);
    if (m) {
      const msg = await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json();
      const code = msg.Text.match(/Or enter this code: (\d{6,10})/);
      if (code) return code[1];
    }
    await sleep(300);
  }
  return null;
}

const b = await openBrowser();
const { check } = b;

// 1. the words
const link = buildEmail({ kind: 'magiclink', link: 'https://x/verify', code: '123456' });
check(link.text.includes('Or enter this code: 123456') && link.html.includes('123456') && link.html.includes('Sign in'), 'a sign-in email has the button and the code');
const plain = buildEmail({ kind: 'magiclink', link: 'https://x/verify' });
check(!/Or enter this code/.test(plain.text + plain.html), 'no code given: no code line');
const reauth = buildEmail({ kind: 'reauthentication', code: '654321' });
check(reauth.text.includes('654321') && !/Or enter this code/.test(reauth.text), 'a code email shows just the code');

// 2. the title screen
const email = `code-${Date.now()}@example.com`;
await b.go(`${b.base}index.html?sb=local`);
await b.waitFor(b.vis('acct-open'), 20000);
await b.evaluate(`document.getElementById('acct-open').click()`);
await b.waitFor(b.vis('acct-email'), 3000);
let t0 = Date.now() - 2000;
await b.evaluate(`document.getElementById('acct-email').value = ${JSON.stringify(email)}; document.getElementById('acct-form').requestSubmit()`);
check(await b.waitFor(`!!document.querySelector('#account .code-form input')`, 8000), 'after sending, a code box shows');
const code = await latestCode(email, t0);
check(!!code, `the email has a code (${code})`);
const enter = (c) => b.evaluate(`(() => { const f = document.querySelector('#account .code-form'); f.querySelector('input').value = ${JSON.stringify(c)}; f.requestSubmit(); })()`);
await enter(code === '000000' ? '111111' : '000000');
check(await b.waitFor(`/didn't work/.test(document.querySelector('#account .code-msg')?.textContent || '')`, 8000), 'a wrong code says so');
await enter(code.replace(/(\d{3})(\d+)/, '$1 $2')); // (with a space, as people copy it)
check(await b.waitFor(b.vis('acct-handle-form'), 8000), 'the right code signs in: pick a handle');
check(!(await b.evaluate(`!!document.querySelector('#account .code-form')`)), 'the code box is gone');

// 3. a guest adds their email by code
await b.go(`${b.base}account.html?sb=local`);
await sleep(1500);
const guest = `guest-${Date.now()}@example.com`;
const id = await b.evaluate(`(async () => {
  const a = await import('./src/account.js'); const c = await a.initAccount();
  await c.auth.signOut(); const { data, error } = await c.auth.signInAnonymously(); if (error) return 'anon: ' + error.message;
  const r = await c.auth.updateUser({ email: ${JSON.stringify(guest)} }); if (r.error) return 'update: ' + r.error.message;
  return data.user.id; })()`);
check(/^[0-9a-f-]{36}$/.test(id || ''), `a guest asked to add an email (${id})`);
t0 = Date.now() - 5000;
const gcode = await latestCode(guest, t0);
check(!!gcode, 'the new address got a code');
const after = await b.evaluate(`(async () => {
  const a = await import('./src/account.js'); await a.verifyEmailCode(${JSON.stringify(guest)}, ${JSON.stringify(gcode || '')}, 'email_change');
  await new Promise((r) => setTimeout(r, 500)); const u = a.currentUser(); return { id: u?.id, email: u?.email, anon: u?.is_anonymous }; })()`);
check(after?.id === id && after?.email === guest && !after?.anon, `the code keeps the same account, now with the email (${JSON.stringify(after)})`);

await b.done();
