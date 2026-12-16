// POST /functions/v1/apple-purchase  { jws: [signed transactions] }   (the iOS app, signed in: src/store.js)
// After a purchase, a restore, or a transaction StoreKit hands the app later, the app sends what Apple signed. Each
// one is checked (_shared/apple.ts) and becomes the caller's entitlement. A purchase made for another account here
// (its appAccountToken, the account the app was signed in to when buying) isn't taken over: it answers which.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { applyTransaction, verifyAppleJws } from '../_shared/apple.ts';

// The app's page (capacitor://app.rysradwaves.com) calls from another origin: answer the browser's CORS preflight.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
// (Xcode's StoreKit testing: on the local stack, whose functions reach the API at http://kong:8000, never in the cloud)
const allowXcode = Deno.env.get('APPLE_ALLOW_XCODE') === '1' || /^http:\/\/kong[:/]/.test(Deno.env.get('SUPABASE_URL') ?? '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return answer(405, { error: 'POST only' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const me = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const user = (await me.auth.getUser((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''))).data.user;
  if (!user) return answer(401, { error: 'Sign in first.', code: 'signed_out' });
  if (user.is_anonymous) return answer(403, { error: 'Sign in with your email to buy.', code: 'guest' });
  const { jws } = await req.json().catch(() => ({}));
  const list: string[] = (Array.isArray(jws) ? jws : [jws]).filter((j) => typeof j === 'string').slice(0, 50);
  if (!list.length) return answer(400, { error: 'jws' });

  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const results = [];
  for (const j of list) {
    try {
      const tx = await verifyAppleJws(j, { allowXcode });
      if (tx.appAccountToken && tx.appAccountToken.toLowerCase() !== user.id) { results.push({ product: tx.productId, code: 'other_account' }); continue; }
      const r = await applyTransaction(db, user.id, tx);
      results.push({ product: tx.productId, ...r, ...(r.conflict ? { code: 'other_account' } : {}) });
    } catch (e) {
      console.warn('apple-purchase', e);
      results.push({ code: 'unverified' });
    }
  }
  return answer(200, { results });
});
