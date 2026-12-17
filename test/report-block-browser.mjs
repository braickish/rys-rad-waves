// Report and Block in the real pages (App Store Guideline 1.2; src/safety.js; headless Chrome, the local stack, and
// `supabase functions serve` for the report emails):
//   1. someone's profile: ⋯ reports them (a reason and a note): saved, and emailed to us
//   2. Report on one of their public breaks
//   3. ⋯ blocks them: their breaks and results go, "You've blocked this surfer" with Unblock
//   4. a contest they're in: their name reads "Blocked surfer" (not a link) on its page and in its lobby; Report this
//      contest; the lobby's ⋯ next to them
//   5. the account page lists them under Blocked surfers; Unblock there
// npm run db:start and npm run functions:serve first, then: node test/report-block-browser.mjs [shotPrefix]
import { execSync } from 'node:child_process';
import { openBrowser, sleep, root } from './browser-lib.mjs';

const API = process.env.SB_URL || 'http://127.0.0.1:55321';
const MAIL = process.env.MAILPIT_URL || 'http://127.0.0.1:55324';
const PK = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const SECRET = process.env.SB_SECRET || JSON.parse(execSync('npx supabase status -o json', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString()).SECRET_KEY;
const H = { apikey: SECRET, authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' };
const post = async (t, body) => { const r = await fetch(`${API}/rest/v1/${t}`, { method: 'POST', headers: { ...H, prefer: 'return=representation' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${t}: ${await r.text()}`); return (await r.json())[0]; };
const get = async (q) => (await fetch(`${API}/rest/v1/${q}`, { headers: H })).json();
const rpcAs = async (tok, fn, args) => { const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: PK, authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(args) }); if (!r.ok) throw new Error(`${fn}: ${await r.text()}`); return r.json(); };
const session = async (email) => {
  const g = await (await fetch(`${API}/auth/v1/admin/generate_link`, { method: 'POST', headers: H, body: JSON.stringify({ type: 'magiclink', email }) })).json();
  return (await fetch(`${API}/auth/v1/verify`, { method: 'POST', headers: { apikey: PK, 'content-type': 'application/json' }, body: JSON.stringify({ type: g.verification_type, token_hash: g.hashed_token }) })).json();
};
const mailTo = async (subject, after) => {
  for (let i = 0; i < 40; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent('to:"howdy@rysradwaves.com"')}`)).json().catch(() => ({}));
    const m = list.messages?.find((x) => Date.parse(x.Created) > after && x.Subject.includes(subject));
    if (m) return m;
    await sleep(250);
  }
  return null;
};

// You, and a surfer (with a public break) who hosts a contest you're both in
const stamp = Date.now(), t0 = Date.now() - 2000;
const me = await session(`rb-me-${stamp}@example.com`), them = await session(`rb-them-${stamp}@example.com`);
const myHandle = `rbme${stamp % 1e7}`, theirHandle = `rbthem${stamp % 1e7}`;
await post('profiles', { id: me.user.id, handle: myHandle });
await post('profiles', { id: them.user.id, handle: theirHandle });
const brk = await post('breaks', { owner: them.user.id, name: `Big Left ${stamp % 1e4}`, design: { v: 1 }, visibility: 'public' });
await post('entitlements', { user_id: them.user.id, kind: 'pro', source: 'grant', expires_at: new Date(Date.now() + 864e5).toISOString(), note: 'test' });
const k = await rpcAs(them.access_token, 'create_contest', { name: `Report Comp ${stamp % 1e4}`, wave: 'point', end_waves: 3, max_entrants: 4, visibility: 'public' });
await rpcAs(them.access_token, 'join_contest', { code: k.code });
await rpcAs(me.access_token, 'join_contest', { code: k.code });

const b = await openBrowser({ shots: process.argv[2] });
const { check, evaluate, waitFor, go, shot, vis } = b;
await go(`${b.base}profile.html`); await sleep(800);
await evaluate(`localStorage.setItem('rys-rad-waves-auth', ${JSON.stringify(JSON.stringify(me))})`);
const click = (sel, txt) => evaluate(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => ${txt ? `x.textContent.includes(${JSON.stringify(txt)})` : 'true'}); if (e) e.click(); return !!e; })()`);
const sendReport = async (reason, note) => {
  check(!!(await waitFor(`!!document.querySelector('.sf-box input[name=sf-reason]')`, 5000)), '... the report box');
  await evaluate(`(() => { document.querySelector('.sf-box input[value=${reason}]').checked = true; document.querySelector('.sf-box textarea').value = ${JSON.stringify(note)}; })()`);
  await click('.sf-box button', 'Send report');
  return waitFor(`/Thanks/.test(document.querySelector('.sf-box')?.textContent || '')`, 15000);
};

// 1. Report them from their profile
await go(`${b.base}profile.html?u=${theirHandle}`);
check(!!(await waitFor(vis('more-slot'), 15000)), 'their profile: the ⋯ button');
check(!!(await waitFor(`document.querySelectorAll('.card-flag').length === 1`, 8000)), '... and Report on their break');
await shot('1-profile');
await click('#more-slot button');
check(!!(await waitFor(`!!document.querySelector('.sf-menu')`, 3000)), '⋯: the menu');
await shot('1-menu');
await click('.sf-menu button', 'Report');
check(!!(await sendReport('name', 'not a nice name')), 'reported: "Thanks"');
await shot('1-thanks');
await click('.sf-box button', 'OK');
const r1 = await get(`reports?reporter=eq.${me.user.id}&kind=eq.surfer&select=*`);
check(r1.length === 1 && r1[0].target_user === them.user.id && r1[0].reason === 'name' && r1[0].note === 'not a nice name', 'saved: about them, the reason and note');
check(!!(await mailTo(`Report: a surfer`, t0)), '... and emailed to us');
check(!!(await get(`reports?id=eq.${r1[0].id}&select=emailed_at`))[0]?.emailed_at, '... marked emailed');

// 2. Report their break
await click('.card-flag');
check(!!(await sendReport('other', 'a break test')), 'their break reported');
await click('.sf-box button', 'OK');
const r2 = await get(`reports?reporter=eq.${me.user.id}&kind=eq.break&select=*`);
check(r2.length === 1 && r2[0].break_id === brk.id && r2[0].target_user === them.user.id, '... saved with the break and its owner');
check(!!(await mailTo('Report: the break', t0)), '... emailed');

// 3. Block them
await click('#more-slot button');
await waitFor(`!!document.querySelector('.sf-menu')`, 3000);
await click('.sf-menu button', 'Block');
check(!!(await waitFor(`/won't see their profile/.test(document.querySelector('.sf-box')?.textContent || '')`, 3000)), 'Block: says what it does');
await shot('3-confirm');
await click('.sf-box button.sf-red');
check(!!(await waitFor(`${vis('blocked')} && [...document.querySelectorAll('.own-stuff')].every((e) => e.hidden)`, 8000)), 'blocked: their breaks and results go, "You\'ve blocked"');
await shot('3-blocked');
check((await get(`blocks?blocker=eq.${me.user.id}&select=blocked`))[0]?.blocked === them.user.id, '... saved');

// 4. The contest: their name hidden; Report this contest
await go(`${b.base}contest.html?c=${k.code}`);
check(!!(await waitFor(vis('contest'), 15000)), 'the contest page');
const names = await waitFor(`document.querySelectorAll('.ht-name').length ? 'x' : (document.querySelector('#c-rounds')?.textContent || '') + '|'`, 3000);
check(names !== null, '... loaded');
check(/hosted by a surfer you blocked/.test(await b.text('c-what')), '... "hosted by a surfer you blocked"');
check(!!(await waitFor(vis('report-foot'), 5000)), '... Report this contest');
await click('#report-contest');
check(!!(await sendReport('harassment', 'a contest test')), 'the contest reported');
const r3 = await get(`reports?reporter=eq.${me.user.id}&kind=eq.contest&select=*`);
check(r3.length === 1 && r3[0].contest_id === k.id && r3[0].target_user === them.user.id, '... saved with the contest and its host');
const read = await evaluate(`import('./src/contests.js').then((m) => m.readContest(${JSON.stringify(k.id)})).then((d) => d.entrants.map((e) => e.name))`);
check(Array.isArray(read) && read.includes('Blocked surfer') && read.includes(myHandle) && !read.includes(theirHandle), `their name in the contest: ${JSON.stringify(read)}`);
await go(`${b.base}index.html?contest=${k.code}`);
check(!!(await waitFor(`${vis('lobby')} && /Blocked surfer/.test(document.getElementById('lobby-list').textContent)`, 40000)), 'the lobby: "Blocked surfer"');
check(!!(await waitFor(`/hosted by a surfer you blocked/.test(document.getElementById('lobby-what').textContent)`, 5000)), '... and "hosted by a surfer you blocked"');
check(!!(await waitFor(`[...document.querySelectorAll('#lobby-list .lobby-x')].some((x) => x.textContent === '⋯') && ${vis('lobby-report')}`, 5000)), '... ⋯ next to them, and Report this contest');
await shot('4-lobby');

// 5. Account: Blocked surfers, Unblock
await go(`${b.base}account.html`);
check(!!(await waitFor(`document.querySelector('#my-blocks')?.textContent.includes('@${theirHandle}')`, 15000)), 'account: Blocked surfers lists them');
await shot('5-account');
await click('#my-blocks button', 'Unblock');
check(!!(await waitFor(`${vis('my-blocks-none')}`, 8000)), '... Unblock: nobody blocked');
check((await get(`blocks?blocker=eq.${me.user.id}&select=blocked`)).length === 0, '... gone from the database');

await b.done();
