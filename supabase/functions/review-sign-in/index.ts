// POST /functions/v1/review-sign-in  { email, code }   (src/account.js reviewSignIn, after a code the normal check refused)
// App Review's account (the user, 2026-12-16): Apple's reviewers can't read the sign-in email, so one account,
// REVIEW_EMAIL, also takes a fixed code, REVIEW_CODE (both secrets, never in the game's code; app/README.md). A right one
// answers a one-time token_hash the page signs in with (verifyOtp), as the emailed code would have. Anything else: 403,
// after a pause, so the code can't be guessed quickly. No secrets set: the account is off (404).
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const same = (a: string, b: string) => { // (constant time)
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return answer(405, { error: 'POST only' });
  const reviewEmail = (Deno.env.get('REVIEW_EMAIL') ?? '').trim().toLowerCase(), reviewCode = (Deno.env.get('REVIEW_CODE') ?? '').replace(/\D/g, '');
  if (!reviewEmail || reviewCode.length < 8) return answer(404, { error: 'off' });
  const { email, code } = await req.json().catch(() => ({}));
  const ok = same(String(email ?? '').trim().toLowerCase(), reviewEmail) && same(String(code ?? '').replace(/\D/g, ''), reviewCode);
  if (!ok) { await new Promise((r) => setTimeout(r, 1000)); return answer(403, { error: 'no' }); }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  let link = await db.auth.admin.generateLink({ type: 'magiclink', email: reviewEmail });
  if (link.error) { // (the first time: the account doesn't exist yet)
    const made = await db.auth.admin.createUser({ email: reviewEmail, email_confirm: true });
    if (made.error && !/already/i.test(made.error.message)) { console.warn('review-sign-in create', made.error); return answer(500, { error: 'create' }); }
    link = await db.auth.admin.generateLink({ type: 'magiclink', email: reviewEmail });
  }
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) { console.warn('review-sign-in link', link.error); return answer(500, { error: 'link' }); }
  return answer(200, { token_hash: tokenHash });
});
