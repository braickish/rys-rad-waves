// Push notifications end to end (migration 20261218000000_push.sql, supabase/functions/contest-notices, _shared/apns.ts), against
// a stand-in for Apple's APNs on this machine: the host of a live contest calls everyone in, contest-notices sends each phone a
// push (Apple's headers, the words, the contest's link), a phone Apple says is gone is forgotten; an invite by username pushes too.
// npm run db:start, then serve the functions with APNS_URL pointing here:
//   echo APNS_URL=http://host.docker.internal:58444 > /tmp/push.env; npx supabase functions serve --env-file /tmp/push.env
// then: SB_SECRET=... node test/push-notices.mjs
import { createServer } from 'node:http';
import { execSync } from 'node:child_process';
import { root } from './browser-lib.mjs';

const API = process.env.SB_URL || 'http://127.0.0.1:55321';
const PK = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const SECRET = process.env.SB_SECRET || JSON.parse(execSync('npx supabase status -o json', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString()).SECRET_KEY;
const H = { apikey: SECRET, authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' };
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const post = async (table, body) => { const r = await fetch(`${API}/rest/v1/${table}`, { method: 'POST', headers: { ...H, prefer: 'return=representation' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`); return r.json(); };
const get = async (q) => (await fetch(`${API}/rest/v1/${q}`, { headers: H })).json();
const rpcAs = async (token, fn, args = {}) => {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: PK, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const t = await r.text(); if (!r.ok) throw Object.assign(new Error(`${fn}: ${r.status} ${t}`), { body: t }); return t ? JSON.parse(t) : null;
};
const surfer = async (kind) => {
  const email = `${kind}-${Date.now()}@example.com`;
  const l = await (await fetch(`${API}/auth/v1/admin/generate_link`, { method: 'POST', headers: H, body: JSON.stringify({ type: 'magiclink', email }) })).json();
  const go = await fetch(l.action_link || l.properties?.action_link, { redirect: 'manual' });
  const token = new URLSearchParams((go.headers.get('location') || '').split('#')[1] || '').get('access_token');
  const user = await (await fetch(`${API}/auth/v1/user`, { headers: { apikey: PK, authorization: `Bearer ${token}` } })).json();
  const handle = `${kind}${Date.now() % 1e7}`;
  await post('profiles', { id: user.id, handle });
  return { token, user, handle };
};
const send = async (s) => (await fetch(`${API}/functions/v1/contest-notices`, { method: 'POST', headers: { apikey: PK, authorization: `Bearer ${s.token}`, 'content-type': 'application/json' }, body: '{}' })).json();

// the stand-in APNs: takes each push; a token of all d's is "gone" (410 Unregistered)
const got = [];
const apns = createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const token = req.url.split('/').pop();
    got.push({ token, headers: req.headers, body: JSON.parse(body || '{}') });
    if (/^d+$/.test(token)) { res.writeHead(410, { 'content-type': 'application/json' }); res.end('{"reason":"Unregistered"}'); }
    else { res.writeHead(200); res.end(); }
  });
}).listen(58444, '0.0.0.0');

const A = 'a'.repeat(64), D = 'd'.repeat(64);
const host = await surfer('phost'), one = await surfer('pone'), two = await surfer('ptwo'), three = await surfer('pthree');
await post('entitlements', { user_id: host.user.id, kind: 'pro', source: 'grant', expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), note: 'test' });
await rpcAs(one.token, 'register_push', { token: A });
await rpcAs(two.token, 'register_push', { token: D }); // (a phone that's since been wiped)
check((await get(`push_tokens?select=token&user_id=in.(${one.user.id},${two.user.id})`)).length === 2, 'two phones registered');

// a live contest; everyone in; the host calls them in
const c = await rpcAs(host.token, 'create_contest', { name: 'Push Test', wave: 'point', end_minutes: 10 });
for (const s of [host, one, two, three]) await rpcAs(s.token, 'join_contest', { code: c.code });
const called = await rpcAs(host.token, 'call_in', { contest_id: c.id });
check(called === 2, `the host calls in the two with phones (${called})`);
let sent = await send(host);
for (let i = 0; i < 20 && got.length < 2; i++) await new Promise((r) => setTimeout(r, 250));
const toA = got.find((g) => g.token === A);
check(!!toA, `pone's phone gets a push (${got.length} to the stand-in; contest-notices: ${JSON.stringify(sent)})`);
if (toA) {
  check(toA.headers['apns-topic'] === 'com.braickish.rysradwaves' && toA.headers['apns-push-type'] === 'alert' && toA.headers['apns-priority'] === '10', 'Apple\'s headers: the app\'s topic, an alert, now');
  check(toA.body.aps?.alert?.title === `${host.handle} is starting Push Test` && /lobby/.test(toA.body.aps?.alert?.body), `the words: "${toA.body.aps?.alert?.title}" / "${toA.body.aps?.alert?.body}"`);
  check(toA.body.url === `https://rysradwaves.com/index.html?contest=${c.code}`, `a tap opens the lobby (${toA.body.url})`);
  check(toA.body.aps?.sound === 'default', 'with a sound');
}
check(got.some((g) => g.token === D), 'the wiped phone is tried');
check((await get(`push_tokens?select=token&token=eq.${D}`)).length === 0, '... and forgotten when Apple says it\'s gone');
check((await get(`push_tokens?select=token&token=eq.${A}`)).length === 1, '... the good one kept');
let again = null; try { await rpcAs(host.token, 'call_in', { contest_id: c.id }); } catch (e) { again = e.body; }
check(/called_recently/.test(again || ''), 'calling again straight away: not yet');

// an invite by username: a push
got.length = 0;
const o = await rpcAs(host.token, 'create_contest', { name: 'Push Open', wave: 'point', end_minutes: 10, mode: 'open', entry: 'invite' });
await rpcAs(host.token, 'invite_to_contest', { contest_id: o.id, handle: one.handle });
sent = await send(host);
for (let i = 0; i < 20 && !got.length; i++) await new Promise((r) => setTimeout(r, 250));
const inv = got.find((g) => g.token === A);
check(!!inv && inv.body.aps?.alert?.title === `${host.handle} invited you to Push Open` && inv.body.url.endsWith(`contest=${o.code}`), `an invite by username: "${inv?.body.aps?.alert?.title}"`);

// notifications off: no push
got.length = 0;
await fetch(`${API}/rest/v1/profiles?id=eq.${one.user.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ contest_push: false }) });
const o2 = await rpcAs(host.token, 'create_contest', { name: 'Push Quiet', wave: 'point', end_minutes: 10, mode: 'open', entry: 'invite' });
await rpcAs(host.token, 'invite_to_contest', { contest_id: o2.id, handle: one.handle });
await send(host); await new Promise((r) => setTimeout(r, 800));
check(!got.length, 'notifications turned off: nothing');

apns.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
