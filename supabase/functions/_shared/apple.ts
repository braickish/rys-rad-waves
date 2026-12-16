// App Store purchases (the iOS app; supabase/migrations/20261216000000_apple_purchases.sql). Apple signs what StoreKit 2
// gives the app, and its Server Notifications, as JWS with the certificate chain in the header (x5c: leaf, Apple's
// WWDR intermediate, Apple Root CA - G3). verifyAppleJws checks that chain up to the root pinned here and the
// signature, as Apple's own app-store-server-library does (its X509Certificate.verify isn't in Supabase's Deno).
// @peculiar/x509 reads the certificates; each one's ECDSA signature is checked with @noble/curves, since Deno's
// WebCrypto only verifies a P-384 key with SHA-384 and a P-256 key with SHA-256. Online revocation checks (OCSP) are
// left out, as the library leaves them by default.
import 'npm:reflect-metadata@0.2.2';
import * as x509 from 'npm:@peculiar/x509@3.1.0';
import { p256, p384 } from 'npm:@noble/curves@2.5.0/nist.js';
import { compactVerify, decodeProtectedHeader } from 'npm:jose@6.3.1';

x509.cryptoProvider.set(crypto);

// Apple Root CA - G3 (https://www.apple.com/certificateauthority/AppleRootCA-G3.cer; SHA-256 fingerprint
// 63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79), good to 2039.
export const APPLE_ROOT_G3 = 'MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==';
const OID_WWDR = '1.2.840.113635.100.6.2.1', OID_RECEIPT_SIGNER = '1.2.840.113635.100.6.11.1';

export const BUNDLE_ID = 'com.braickish.rysradwaves';
// The App Store products (App Store Connect), and what each one is here.
export const PRODUCTS: Record<string, 'wave_pass' | 'pro'> = {
  rys_rad_waves_wave_pass: 'wave_pass',
  rys_rad_waves_pro_monthly: 'pro',
  rys_rad_waves_pro_yearly: 'pro',
};

// Is `cert` signed by `issuer`'s key? (ECDSA, any of SHA-256/384/512, on P-256 or P-384)
async function signedBy(cert: x509.X509Certificate, issuer: x509.X509Certificate) {
  const alg = cert.signatureAlgorithm as { name: string; hash?: { name: string } };
  const curveName = (issuer.publicKey.algorithm as { namedCurve?: string }).namedCurve;
  const curve = curveName === 'P-256' ? p256 : curveName === 'P-384' ? p384 : null;
  if (alg.name !== 'ECDSA' || !alg.hash || !curve) return false;
  const key = await crypto.subtle.importKey('spki', issuer.publicKey.rawData, { name: 'ECDSA', namedCurve: curveName }, true, ['verify']);
  const point = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  const digest = new Uint8Array(await crypto.subtle.digest(alg.hash.name, cert.tbs));
  try { return curve.verify(new Uint8Array(cert.signature), digest, point, { prehash: false, format: 'der', lowS: false }); }
  catch { return false; }
}

const b64url = (s: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));

// The payload of an Apple-signed JWS, once its chain and signature check out. Xcode's local StoreKit testing signs with
// its own key: those pass only with allowXcode (APPLE_ALLOW_XCODE=1, or the local stack; never in the cloud). roots: for the tests.
export async function verifyAppleJws(jws: string, { allowXcode = false, roots = [APPLE_ROOT_G3] } = {}) {
  const parts = String(jws || '').split('.');
  if (parts.length !== 3) throw new Error('not a JWS');
  const payload = b64url(parts[1]);
  const env = payload.environment ?? payload.data?.environment;
  if (env === 'Xcode' || env === 'LocalTesting') {
    if (allowXcode) return payload;
    throw new Error('Xcode-signed');
  }
  const header = decodeProtectedHeader(jws);
  if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3) throw new Error('bad header');
  if (!roots.includes(header.x5c[2])) throw new Error('not Apple\'s root');
  const [leaf, mid, root] = header.x5c.map((c) => new x509.X509Certificate(c));
  // (the certificates as they were when Apple signed it, as Apple's library checks them)
  const at = new Date(payload.signedDate ?? payload.receiptCreationDate ?? Date.now());
  for (const c of [leaf, mid, root]) if (at < c.notBefore || at > c.notAfter) throw new Error('certificate out of date');
  if (!mid.getExtension(OID_WWDR) || !leaf.getExtension(OID_RECEIPT_SIGNER)) throw new Error('not an App Store signer');
  if (mid.issuer !== root.subject || leaf.issuer !== mid.subject) throw new Error('broken chain');
  if (!(await signedBy(mid, root)) || !(await signedBy(leaf, mid))) throw new Error('bad chain signature');
  const key = await leaf.publicKey.export({ name: 'ECDSA', namedCurve: 'P-256' }, ['verify']);
  await compactVerify(jws, key); // (throws on a bad signature)
  return payload;
}

// A verified transaction (StoreKit's, or a notification's signedTransactionInfo) into entitlements, for uid. status:
// a notification's subscription status (1 active, 2 expired, 3 billing retry, 4 billing grace period, 5 revoked);
// renewal: its renewal info (autoRenewStatus 0: cancelled, runs to the end). Answers what it did.
// deno-lint-ignore no-explicit-any
export async function applyTransaction(db: any, uid: string, tx: any, { status, renewal }: { status?: number; renewal?: any } = {}) {
  if (tx.bundleId !== BUNDLE_ID) return { skip: 'bundle' };
  const kind = PRODUCTS[tx.productId];
  if (!kind) return { skip: 'product' };
  const external = String(tx.originalTransactionId);
  if (tx.revocationDate || status === 5) {
    const { error } = await db.rpc('apple_refund', { external });
    if (error) throw error;
    return { kind, refunded: true };
  }
  const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : null);
  const st = kind === 'wave_pass' ? 'active'
    : status === 2 ? 'canceled' : status === 3 || status === 4 ? 'past_due'
    : renewal?.autoRenewStatus === 0 ? 'canceled' : 'active';
  const until = kind === 'wave_pass' ? null : iso(tx.expiresDate);
  if (kind === 'pro' && !until) return { skip: 'no expiry' };
  const { data, error } = await db.rpc('apple_put_entitlement', { uid, want: kind, external, new_status: st, until });
  if (error) throw error;
  if (!data?.id) return { kind, conflict: true }; // (someone else's purchase, or no such user)
  if (kind === 'wave_pass') {
    const b = await db.rpc('stripe_put_bonus', { uid, external, since: iso(tx.originalPurchaseDate ?? tx.purchaseDate) });
    if (b.error) throw b.error;
  }
  return { kind, status: st, until };
}
