// Push notifications to the iOS app through Apple's APNs (token auth: a .p8 key signs a short JWT, no certificates).
//
// Env: APNS_KEY (the .p8 file's text), APNS_KEY_ID (its Key ID), APNS_TEAM_ID (4997P4A979), APNS_TOPIC (the bundle ID,
// com.braickish.rysradwaves). APNS_URL: instead of Apple, a server of your own (the tests' stand-in). No key and no APNS_URL:
// pushes are skipped (said in the log), so the emails still go.
//
// sendPush(tokens, { title, body, url }) sends to each phone and answers which tokens Apple says are dead (the app was
// deleted, or the phone gave up the token), for the caller to forget. App Store and TestFlight builds use Apple's production
// server; a build run from Xcode, the sandbox: a token production calls bad is tried on the sandbox before it's called dead.

const KEY = Deno.env.get('APNS_KEY') || '', KEY_ID = Deno.env.get('APNS_KEY_ID') || '';
const TEAM = Deno.env.get('APNS_TEAM_ID') || '4997P4A979', TOPIC = Deno.env.get('APNS_TOPIC') || 'com.braickish.rysradwaves';
const STAND_IN = Deno.env.get('APNS_URL') || '';
const PROD = 'https://api.push.apple.com', SANDBOX = 'https://api.sandbox.push.apple.com';

export const pushReady = () => !!STAND_IN || (!!KEY && !!KEY_ID);

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

// (Apple takes a token for up to an hour and asks that it not be made more than once in 20 minutes: kept 40)
let jwt: { text: string; at: number } | null = null;
async function bearer() {
  if (jwt && Date.now() - jwt.at < 40 * 60e3) return jwt.text;
  const pem = KEY.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: KEY_ID })), claims = b64url(JSON.stringify({ iss: TEAM, iat: Math.floor(Date.now() / 1000) }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`)); // (raw r||s: as JWT's ES256 wants)
  jwt = { text: `${head}.${claims}.${b64url(sig)}`, at: Date.now() };
  return jwt.text;
}

export type Push = { title: string; body: string; url?: string; collapse?: string };

async function post(base: string, token: string, p: Push) {
  const headers: Record<string, string> = { 'apns-topic': TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json' };
  if (!STAND_IN) headers.authorization = `bearer ${await bearer()}`;
  if (p.collapse) headers['apns-collapse-id'] = p.collapse.slice(0, 64);
  const res = await fetch(`${base}/3/device/${token}`, {
    method: 'POST', headers,
    body: JSON.stringify({ aps: { alert: { title: p.title, body: p.body }, sound: 'default' }, url: p.url || '' }),
  });
  const why = res.ok ? '' : ((await res.json().catch(() => ({}))) as { reason?: string }).reason || String(res.status);
  return { ok: res.ok, status: res.status, why };
}

// Each phone; answers { sent, dead: [tokens Apple says are gone], failed: [reasons] }
export async function sendPush(tokens: string[], p: Push) {
  const out = { sent: 0, dead: [] as string[], failed: [] as string[] };
  if (!tokens?.length) return out;
  if (!pushReady()) { console.warn('push: no APNS_KEY / APNS_KEY_ID: skipped'); return out; }
  for (const t of tokens) {
    let r = await post(STAND_IN || PROD, t, p);
    if (!STAND_IN && !r.ok && r.why === 'BadDeviceToken') r = await post(SANDBOX, t, p); // (a build from Xcode)
    if (r.ok) out.sent++;
    else if (r.status === 410 || r.why === 'BadDeviceToken' || r.why === 'Unregistered') out.dead.push(t);
    else out.failed.push(r.why);
  }
  return out;
}
