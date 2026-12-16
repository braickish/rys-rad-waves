// In-app purchases on the server (supabase/functions/apple-purchase, apple-notifications), against the local stack
// with its functions served (npm run db:start; npm run functions:serve). Locally the functions take Xcode's StoreKit
// test transactions (not signed by Apple), so this checks what each purchase and notice does to entitlements; the
// signature checks are verifyAppleJws's (_shared/apple.ts).
//   1. a Wave Pass bought in the app: the pass, and its free month of Pro
//   2. the same purchase sent by another account isn't theirs
//   3. Pro by the month: paid Pro, billed by Apple (pro_store), and Stripe Checkout would refuse more Pro
//   4. Apple's notices: a renewal moves the end, turning auto-renew off makes it run out, a refund ends the pass and its month
//   5. a notice for a purchase the app never sent (appAccountToken) lands on that account; a forged one is refused
//   6. guests and the signed out can't
// Run: node test/apple-purchases.mjs
import { execSync } from 'node:child_process';

const st = JSON.parse(execSync('npx supabase status -o json', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
const API = st.API_URL, ANON = st.ANON_KEY, SERVICE = st.SERVICE_ROLE_KEY;
const req = async (path, { method = 'POST', body, key = ANON, token = key } = {}) => {
  const r = await fetch(`${API}${path}`, { method, headers: { 'content-type': 'application/json', apikey: key, authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return t; }
};
const asAdmin = { key: SERVICE };
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails++; };

async function member(tag) {
  const email = `apple-${tag}-${Date.now()}@example.com`;
  const u = await req('/auth/v1/admin/users', { ...asAdmin, body: { email, email_confirm: true } });
  const l = await req('/auth/v1/admin/generate_link', { ...asAdmin, body: { type: 'magiclink', email } });
  const s = await req('/auth/v1/verify', { body: { type: 'email', email, token: l.email_otp } });
  if (!s.access_token) throw new Error(`no session: ${JSON.stringify(s)}`);
  return { id: u.id, token: s.access_token };
}
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const xcode = (payload) => `${enc({ alg: 'ES256', kid: 'Apple_Xcode_Key' })}.${enc({ environment: 'Xcode', bundleId: 'com.braickish.rysradwaves', signedDate: Date.now(), ...payload })}.c2ln`;
const call = async (fn, body, token) => {
  const r = await fetch(`${API}/functions/v1/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: ANON, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const plan = (m) => req('/rest/v1/rpc/my_plan', { token: m.token, body: {} });
const rows = (uid) => req(`/rest/v1/entitlements?user_id=eq.${uid}&order=id`, { ...asAdmin, method: 'GET' });
const day = 864e5, now = Date.now();
let n = 1000 + Math.floor(Math.random() * 1e6);
const ids = () => { const t = String(++n); return { transactionId: t, originalTransactionId: t }; };

const a = await member('a'), b = await member('b');

// 1. the Wave Pass
const pass = { ...ids(), productId: 'wave_pass', type: 'Non-Consumable', purchaseDate: now, originalPurchaseDate: now, appAccountToken: a.id };
let r = await call('apple-purchase', { jws: [xcode(pass)] }, a.token);
check(r.status === 200 && r.body.results?.[0]?.kind === 'wave_pass', `a Wave Pass is taken (${JSON.stringify(r.body)})`);
let p = await plan(a);
check(p.wave_pass && p.pro && !p.pro_paid && Date.parse(p.free_pro_until) > now + 27 * day, `... with a free month of Pro (${p.free_pro_until})`);
r = await call('apple-purchase', { jws: [xcode(pass)] }, a.token);
check((await rows(a.id)).length === 2, 'sending it again changes nothing (a restore)');

// 2. not someone else's
r = await call('apple-purchase', { jws: [xcode(pass)] }, b.token);
check(r.body.results?.[0]?.code === 'other_account' && !(await plan(b)).wave_pass, 'another account sending it: refused, no pass');
const noToken = { ...pass, appAccountToken: undefined };
r = await call('apple-purchase', { jws: [xcode(noToken)] }, b.token);
check(r.body.results?.[0]?.code === 'other_account', '... even without its account token: it\'s already the first one\'s');

// 3. Pro by the month
const pro = { ...ids(), productId: 'pro_monthly', type: 'Auto-Renewable Subscription', purchaseDate: now, originalPurchaseDate: now, expiresDate: now + 30 * day, appAccountToken: a.id };
r = await call('apple-purchase', { jws: [xcode(pro)] }, a.token);
p = await plan(a);
check(p.pro && p.pro_paid && p.pro_store === 'apple', `Pro by the month: paid, billed by Apple (${JSON.stringify({ pro_paid: p.pro_paid, pro_store: p.pro_store })})`);
check((await req('/rest/v1/rpc/stripe_already_has', { ...asAdmin, body: { uid: a.id, want: 'pro' } })) === true, '... so Stripe Checkout refuses Pro');

// 4. Apple's notices
const note = (type, tx, extra = {}) => xcode({ notificationType: type, data: { environment: 'Xcode', bundleId: 'com.braickish.rysradwaves', signedTransactionInfo: xcode(tx), ...extra } });
const renewed = { ...pro, transactionId: String(++n), expiresDate: now + 60 * day };
r = await call('apple-notifications', { signedPayload: note('DID_RENEW', renewed, { status: 1 }) });
const proRow = async () => (await rows(a.id)).find((e) => e.source === 'apple' && e.kind === 'pro');
check(r.status === 200 && Math.abs(Date.parse((await proRow()).expires_at) - (now + 60 * day)) < 2000, `a renewal moves the end (${r.status} ${JSON.stringify(r.body)})`);
r = await call('apple-notifications', { signedPayload: note('DID_CHANGE_RENEWAL_STATUS', renewed, { status: 1, signedRenewalInfo: xcode({ autoRenewStatus: 0 }) }) });
check((await proRow()).status === 'canceled' && (await plan(a)).pro_paid, 'auto-renew off: cancelled, still Pro to the end');
r = await call('apple-notifications', { signedPayload: note('DID_FAIL_TO_RENEW', renewed, { status: 3 }) });
check((await proRow()).status === 'past_due', 'a failed renewal: past due (the grace days)');
r = await call('apple-notifications', { signedPayload: note('REFUND', { ...pass, revocationDate: Date.now() }) });
const after = await rows(a.id);
check(after.filter((e) => e.external_id === pass.originalTransactionId).every((e) => e.status === 'refunded'), 'a refunded Wave Pass: the pass and its free month end');

// 5. a notice for a purchase never sent from the app
const lost = { ...ids(), productId: 'pro_annual', type: 'Auto-Renewable Subscription', purchaseDate: now, originalPurchaseDate: now, expiresDate: now + 365 * day, appAccountToken: b.id.toUpperCase() };
r = await call('apple-notifications', { signedPayload: note('SUBSCRIBED', lost, { status: 1 }) });
check((await plan(b)).pro_paid, `a notice names the account it was bought for: Pro for them (${JSON.stringify(r.body)})`);
const forged = `${enc({ alg: 'ES256', x5c: ['a', 'b', 'c'] })}.${enc({ environment: 'Production', bundleId: 'com.braickish.rysradwaves', ...pass })}.c2ln`;
r = await call('apple-notifications', { signedPayload: forged });
check(r.status === 400, 'a notice not signed by Apple: refused');
r = await call('apple-purchase', { jws: [forged] }, b.token);
check(r.body.results?.[0]?.code === 'unverified', 'a purchase not signed by Apple: refused');

// 6. guests and the signed out
const gs = await req('/auth/v1/signup', { body: {} });
r = await call('apple-purchase', { jws: [xcode(pass)] }, gs.access_token);
check(r.status === 403, 'a guest can\'t (sign in with your email first)');
r = await call('apple-purchase', { jws: [xcode(pass)] });
check(r.status === 401, 'nor can the signed out');
// The app's page is another origin (capacitor://app.rysradwaves.com): its browser asks first.
const pre = await fetch(`${API}/functions/v1/apple-purchase`, { method: 'OPTIONS', headers: { origin: 'capacitor://app.rysradwaves.com', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,apikey,content-type' } });
check(pre.ok && pre.headers.get('access-control-allow-origin') === '*' && /authorization/.test(pre.headers.get('access-control-allow-headers') || ''), 'the app\'s page may call it (CORS)');

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
