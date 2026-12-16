// POST /functions/v1/apple-notifications  { signedPayload }   (App Store Server Notifications V2: set this URL for both
// Production and Sandbox in App Store Connect > the app > App Information). Apple reports renewals, lapses, billing
// trouble and refunds here; each is checked (_shared/apple.ts) and updates the purchase's entitlement. Whose it is comes
// from the row the app wrote when buying, else the appAccountToken the app bought with. A 200 tells Apple it landed
// (anything else and Apple retries, for a few days).
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { applyTransaction, verifyAppleJws } from '../_shared/apple.ts';

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
// (Xcode's StoreKit testing: on the local stack, whose functions reach the API at http://kong:8000, never in the cloud)
const allowXcode = Deno.env.get('APPLE_ALLOW_XCODE') === '1' || /^http:\/\/kong[:/]/.test(Deno.env.get('SUPABASE_URL') ?? '');

Deno.serve(async (req) => {
  if (req.method !== 'POST') return answer(405, { error: 'POST only' });
  const { signedPayload } = await req.json().catch(() => ({}));
  let note, tx, renewal;
  try {
    note = await verifyAppleJws(signedPayload, { allowXcode });
    if (note.data?.signedTransactionInfo) tx = await verifyAppleJws(note.data.signedTransactionInfo, { allowXcode });
    if (note.data?.signedRenewalInfo) renewal = await verifyAppleJws(note.data.signedRenewalInfo, { allowXcode });
  } catch (e) {
    console.warn('apple-notifications: unverified', e);
    return answer(400, { error: 'unverified' });
  }
  if (!tx) return answer(200, { ok: true, type: note.notificationType, skip: 'no transaction' }); // (TEST, and other kinds about no purchase)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const owner = await db.rpc('apple_user_of', { external: String(tx.originalTransactionId) });
  if (owner.error) return answer(500, { error: owner.error.message });
  const uid = owner.data || tx.appAccountToken?.toLowerCase();
  if (!uid) return answer(200, { ok: true, skip: 'whose' }); // (bought before signing in here: the app's restore claims it)
  try {
    const r = await applyTransaction(db, uid, tx, { status: note.data?.status, renewal });
    return answer(200, { ok: true, type: note.notificationType, subtype: note.subtype, ...r });
  } catch (e) {
    console.error('apple-notifications', e);
    return answer(500, { error: 'not saved' });
  }
});
