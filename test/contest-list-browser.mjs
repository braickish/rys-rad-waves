// Getting back to your contests (src/contest-list.js; headless Chrome x2 on the local stack):
//   1. a member with an Open heat open and an invite: one line on the home screen, the heat first, "+1 more"
//   2. Compete (or Join) lists Your contests under the buttons, what needs you first, and Open to join: public Open
//      contests anyone can enter, not invite-only ones, not ones you're in
//   3. a row opens its lobby; the home line's button opens the heat's
//   4. the host's list says hosting; nothing waiting on them: no home line
// npm run db:start and supabase functions serve first, then: node test/contest-list-browser.mjs [shotPrefix]
import { execSync } from 'node:child_process';
const tick = () => JSON.parse(execSync(`npx supabase db query "select private.tick_open_contests() as t" -o json`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().replace(/^[^{[]*/, '')).rows?.[0]?.t;
import { openBrowser, signInOnTitle, sleep, root } from './browser-lib.mjs';

const API = process.env.SB_URL || 'http://127.0.0.1:55321';
const PK = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const SECRET = process.env.SB_SECRET || JSON.parse(execSync('npx supabase status -o json', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString()).SECRET_KEY;
const H = { apikey: SECRET, authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' };
const post = async (table, body) => { const r = await fetch(`${API}/rest/v1/${table}`, { method: 'POST', headers: { ...H, prefer: 'return=representation' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`); return (await r.json())[0]; };
const rpcAs = async (token, fn, args) => { const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: PK, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(args) }); const j = await r.json(); if (!r.ok) throw new Error(`${fn}: ${JSON.stringify(j)}`); return j; };

const shots = process.argv[2];
const A = await openBrowser({ shots: shots && `${shots}-host` });
const B = await openBrowser({ shots: shots && `${shots}-member` });
const check = A.check;
const shown = (id) => `(() => { const e = document.getElementById('${id}'); return !!e && e.offsetParent !== null; })()`;
const txt = (id) => `document.getElementById('${id}').innerText`;
const auth = (b) => b.evaluate(`JSON.parse(localStorage.getItem('rys-rad-waves-auth'))`);
const member = async (b, kind, pro) => {
  await b.go(`${b.base}?wave=point`);
  await signInOnTitle(b, `${kind}-${Date.now()}@example.com`);
  await b.waitFor(`${b.vis('acct-handle-form')} || ${b.vis('acct-who')}`, 20000);
  const a = await auth(b), handle = `${kind}${Date.now() % 1e7}`;
  await post('profiles', { id: a.user.id, handle });
  if (pro) await post('entitlements', { user_id: a.user.id, kind: 'pro', source: 'grant', expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), note: 'test' });
  return { ...a, handle };
};

const host = await member(A, 'lhost', true), mem = await member(B, 'lmem', false);
const tag = `${Date.now() % 1e5}`;
// an Open heat open for the member; an invite; a public Open contest anyone can enter; a public invite-only one
const heat = await rpcAs(host.access_token, 'create_contest', { name: `Heat ${tag}`, wave: 'reef', end_waves: 1, mode: 'open', round_hours: [6] });
await rpcAs(host.access_token, 'invite_to_contest', { contest_id: heat.id, handle: mem.handle });
await rpcAs(host.access_token, 'join_contest', { code: heat.code });
await rpcAs(mem.access_token, 'join_contest', { code: heat.code });
await rpcAs(host.access_token, 'start_contest', { contest_id: heat.id });
const asked = await rpcAs(host.access_token, 'create_contest', { name: `Invite ${tag}`, wave: 'queens', end_waves: 5, mode: 'open', signup_hours: 48 });
await rpcAs(host.access_token, 'invite_to_contest', { contest_id: asked.id, handle: mem.handle });
const pub = await rpcAs(host.access_token, 'create_contest', { name: `Anyone ${tag}`, wave: 'point', end_waves: 5, mode: 'open', entry: 'open', visibility: 'public', listed: true, signup_hours: 12 });
await rpcAs(host.access_token, 'join_contest', { code: pub.code });
const C = await openBrowser({}); const host2 = await member(C, 'lhost2', true); await C.close(); // (3 running contests a host at most)
const shut = await rpcAs(host2.access_token, 'create_contest', { name: `Shut ${tag}`, wave: 'point', end_waves: 5, mode: 'open', entry: 'invite', visibility: 'public', listed: true });
const friends = await rpcAs(host2.access_token, 'create_contest', { name: `Friends ${tag}`, wave: 'point', end_waves: 5, mode: 'open', entry: 'open', visibility: 'public' });
check(!shut.listed && !friends.listed && pub.listed, 'listed: only when asked, and only for anyone-can-enter');

// 1. The member's home screen
await B.go(`${B.base}?wave=point`);
check(!!(await B.waitFor(`${shown('home-contest')}`, 30000)), 'the home screen: a line for what needs you');
const line = await B.evaluate(txt('home-contest-what'));
check(line.includes(`Heat ${tag}`) && /Your heat is open · 5h \d+m left/.test(line), `... the heat first, with its time left (${line})`);
check((await B.evaluate(txt('home-contest-go'))) === 'Surf now' && (await B.evaluate(txt('home-contest-more'))) === '+1 more', '... Surf now, and +1 more (the invite)');
check((await B.evaluate(`document.getElementById('home-contest').getBoundingClientRect().bottom <= document.getElementById('go-surf').getBoundingClientRect().top`)), '... above the three ways in');
await B.shot('1-home');

// 2. +1 more: the lists, under the buttons
await B.evaluate(`document.getElementById('home-contest-more').click()`);
await B.waitFor(`${shown('your-contests-wrap')} && ${shown('open-contests-wrap')}`, 20000);
const yours = await B.evaluate(`[...document.querySelectorAll('#your-contests .clist-row')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
check(yours.length === 2 && yours[0].includes(`Heat ${tag}`) && yours[1].includes(`Invite ${tag}`) && /Invited · sign-up closes in/.test(yours[1]) && /Join$/.test(yours[1]), `Your contests: the heat, then the invite (${JSON.stringify(yours)})`);
const others = await B.evaluate(`[...document.querySelectorAll('#open-contests .clist-row')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
check(others.some((x) => x.includes(`Anyone ${tag}`) && /Raglan · 1 of 8 in · sign-up closes in 1[12]h/.test(x)), `Open to join: the public one, how many are in, when sign-up closes (${others.find((x) => x.includes(tag))})`);
check(!others.some((x) => x.includes(`Shut ${tag}`) || x.includes(`Friends ${tag}`) || x.includes(`Heat ${tag}`) || x.includes(`Invite ${tag}`)), '... not unlisted ones (a link for anyone, sent to friends), invite-only ones, nor ones you are in');
const order = await B.evaluate(`(() => { const top = (id) => document.getElementById(id).getBoundingClientRect().top; return top('join-form') < top('your-contests-wrap') && top('your-contests-wrap') < top('open-contests-wrap'); })()`);
check(order, 'under the buttons and the code box: yours, then open to join');
await B.shot('2-lists');

// 3. A row opens its lobby; the home line's button too
await B.evaluate(`[...document.querySelectorAll('#open-contests .clist-row')].find((r) => r.innerText.includes('Anyone ${tag}')).click()`);
check(!!(await B.waitFor(`${shown('lobby')} && ${txt('lobby-code')} === '${pub.code}' && ${shown('lobby-join')}`, 20000)), 'a row opens its lobby, with Join');
await B.evaluate(`document.getElementById('step-back').click()`);
await B.evaluate(`document.getElementById('step-back').click()`);
await B.waitFor(shown('home-contest'), 10000);
await B.evaluate(`document.getElementById('home-contest-go').click()`);
check(!!(await B.waitFor(`${shown('lobby-surf')} && ${txt('lobby-code')} === '${heat.code}'`, 20000)), 'Surf now opens the heat\'s lobby (where its one try is said)');

// 4. The host
await A.go(`${A.base}?wave=point`);
await A.waitFor(`document.querySelectorAll('#waves button').length > 0 && !document.getElementById('go-compete').classList.contains('locked')`, 30000);
await sleep(2500);
check(!(await A.evaluate(shown('home-contest'))) || (await A.evaluate(txt('home-contest-what'))).includes(`Heat ${tag}`), 'the host: the home line only for their own heat');
await A.evaluate(`document.getElementById('go-compete').click()`);
await A.waitFor(shown('your-contests-wrap'), 20000);
const hosts = await A.evaluate(`[...document.querySelectorAll('#your-contests .clist-row')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
check(hosts.some((x) => x.includes(`Anyone ${tag}`) && /Signing up · round 1 opens in 1[12]h/.test(x)) && hosts.some((x) => x.includes(`Invite ${tag}`) && /Signing up/.test(x)), `the host's list: their contests signing up (${JSON.stringify(hosts)})`);
check(hosts.some((x) => x.includes(`Heat ${tag}`) && /Your heat is open/.test(x)), '... and their own heat');
await A.shot('3-host');
// the host form: List it, only for an Open contest anyone with the link can enter
await A.evaluate(`document.getElementById('step-back').click(); document.getElementById('go-compete').click(); document.getElementById('go-host').click()`);
await A.waitFor(shown('host-form'), 10000);
check(!(await A.evaluate(shown('host-listed-wrap'))), 'Live: no List it');
await A.evaluate(`document.getElementById('step-back').click(); document.getElementById('go-open').click()`);
await A.waitFor(shown('host-open'), 10000);
check(!(await A.evaluate(shown('host-listed-wrap'))), 'Open, invite only: no List it');
await A.evaluate(`const s = document.getElementById('host-entry'); s.value = 'open'; s.dispatchEvent(new Event('change'))`);
check(await A.evaluate(`${shown('host-listed-wrap')} && !document.getElementById('host-listed').checked`), 'Open, anyone with the link: List it, off to start');
// listed but not Public (results off profiles): strangers still find it
await fetch(`${API}/rest/v1/contests?id=eq.${pub.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ visibility: 'unlisted' }) });
const seen = await (await fetch(`${API}/rest/v1/contests?id=eq.${pub.id}&select=code`, { headers: { apikey: PK, authorization: `Bearer ${mem.access_token}` } })).json();
check(seen.length === 1, 'listed, not Public: a stranger can still read it to join');
// 5. A Live heat left on past its horn (the user, 2026-12-20): never Back in; the lobby closes it, and so does the tick
const get = async (q) => (await fetch(`${API}/rest/v1/${q}`, { headers: H })).json();
const old = async (name) => {
  const k = await rpcAs(host2.access_token, 'create_contest', { name, wave: 'point', end_minutes: 10 });
  await rpcAs(mem.access_token, 'join_contest', { code: k.code });
  return k;
};
const left = await old(`Left ${tag}`);
await rpcAs(mem.access_token, 'leave_contest', { contest_id: shut.id }).catch(() => {});
await fetch(`${API}/rest/v1/contests?id=eq.${shut.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ state: 'cancelled' }) }); // (3 a host)
await fetch(`${API}/rest/v1/contests?id=eq.${friends.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ state: 'cancelled' }) });
const left2 = await old(`Gone ${tag}`);
for (const k of [left, left2]) {
  await rpcAs(host2.access_token, 'start_contest', { contest_id: k.id });
  await fetch(`${API}/rest/v1/heats?contest_id=eq.${k.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ starts_at: new Date(Date.now() - 864e5).toISOString(), ends_at: new Date(Date.now() - 864e5 + 6e5).toISOString() }) });
}
await B.go(`${B.base}?wave=point`);
await B.waitFor(shown('home-contest'), 30000);
check(!(await B.evaluate(txt('home-contest-what'))).includes('Left'), 'a Live heat past its horn: not on the home line');
await B.evaluate(`document.getElementById('home-contest-more').click()`);
await B.waitFor(shown('your-contests-wrap'), 20000);
const stale = (await B.evaluate(`[...document.querySelectorAll('#your-contests .clist-row')].map((r) => r.innerText.replace(/\\s+/g, ' '))`)).find((x) => x.includes(`Left ${tag}`));
check(/Heat over · results soon Open$/.test(stale || ''), `... listed as over, no Back in (${stale})`);
await B.go(`${B.base}index.html?contest=${left.code}&go`);
await sleep(6000);
check(!(await B.evaluate(`!!window.__contestHeat`)), '... its link with &go: no heat to surf');
let st = null;
for (let i = 0; i < 30 && st !== 'done'; i++) { st = (await get(`contests?id=eq.${left.id}&select=state`))[0]?.state; if (st !== 'done') await sleep(500); }
check(st === 'done', `... the lobby closes it: the contest is over (${st})`);
const t = tick();
const st2 = (await get(`contests?id=eq.${left2.id}&select=state`))[0]?.state;
check(st2 === 'done', `the tick closes one nobody opens (${st2}, ${JSON.stringify(t)})`);
await B.close();
await A.done();
