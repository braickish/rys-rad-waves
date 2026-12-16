// The App Store, in the iOS app (app/, the @capgo/native-purchases plugin on StoreKit 2): the Wave Pass and Pro bought
// with Apple's own sheet instead of Stripe Checkout (App Store rules). What StoreKit hands back, signed by Apple, goes
// to the apple-purchase Edge Function, which checks it and writes the entitlement; Apple's renewals and refunds reach
// it through apple-notifications. On the website `appStore` is false and nothing here runs.
import { inApp } from './native.js';
import { initAccount, currentUser, myPlan, supabaseTarget } from './account.js';

const NP = () => window.Capacitor?.Plugins?.NativePurchases;
export const appStore = inApp && !!NP();

// The App Store products (supabase/functions/_shared/apple.ts has the same list).
const IDS = { wave_pass: 'rys_rad_waves_wave_pass', pro_month: 'rys_rad_waves_pro_monthly', pro_year: 'rys_rad_waves_pro_yearly' };
const SUBS = new Set([IDS.pro_month, IDS.pro_year]);

// Prices as the App Store shows them in your country ({ wave_pass: '$4.99', pro_month: '$2.99', pro_year: '$19.99' }),
// or the US prices until it answers (or if it can't).
export const FALLBACK = { wave_pass: '$4.99', pro_month: '$2.99', pro_year: '$19.99' };
let prices = null;
export function storePrices() {
  return (prices ||= (async () => {
    const out = { ...FALLBACK };
    try {
      const [a, b] = await Promise.all([
        NP().getProducts({ productIdentifiers: [IDS.wave_pass], productType: 'inapp' }),
        NP().getProducts({ productIdentifiers: [IDS.pro_month, IDS.pro_year], productType: 'subs' }),
      ]);
      for (const p of [...(a.products || []), ...(b.products || [])]) {
        const k = Object.keys(IDS).find((x) => IDS[x] === p.identifier);
        if (k && p.priceString) out[k] = p.priceString;
      }
    } catch (e) { console.warn('store prices', e); prices = null; }
    return out;
  })());
}

// Sends what Apple signed to the server; answers its results ([{ product, kind, code? }]).
async function claim(jwsList) {
  const list = jwsList.filter(Boolean);
  if (!list.length) return [];
  const c = await initAccount();
  const token = (await c.auth.getSession()).data.session?.access_token;
  if (!token) throw new Error('Sign in first.');
  const r = await fetch(`${supabaseTarget().url}/functions/v1/apple-purchase`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, apikey: supabaseTarget().key },
    body: JSON.stringify({ jws: list }),
  }).catch(() => { throw new Error("Can't reach the server. Check your connection. Your purchase is safe: tap Restore purchases later."); });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || 'Something went wrong. Try again.');
  await myPlan().catch(() => {});
  return body.results || [];
}
const OTHER = 'That purchase belongs to another account here. Sign in with that one to use it.';

// Buys `kind` ('wave_pass' or 'pro', by 'month' or 'year') with Apple's sheet, for the account signed in (its id goes
// with the purchase, so it can't be claimed by another). Answers true once it's yours; false if you cancelled.
export async function storeBuy(kind, period = 'month') {
  const user = currentUser();
  if (!user || user.is_anonymous) throw new Error('Sign in with your email to buy.');
  const id = kind === 'wave_pass' ? IDS.wave_pass : period === 'year' ? IDS.pro_year : IDS.pro_month;
  let tx;
  try {
    tx = await NP().purchaseProduct({ productIdentifier: id, productType: SUBS.has(id) ? 'subs' : 'inapp', appAccountToken: user.id });
  } catch (e) {
    if (/cancel/i.test(e?.message || e?.code || '')) return false;
    throw new Error(e?.message || "The App Store couldn't finish that. Try again.");
  }
  const [res] = await claim([tx?.jwsRepresentation]);
  if (res?.code === 'other_account') throw new Error(OTHER);
  if (!res?.kind) throw new Error("The purchase went through, but it didn't reach us yet. Tap Restore purchases in a minute.");
  return true;
}

// Restore purchases (App Store rules ask for it): everything this Apple ID bought, sent again. Answers a sentence.
export async function storeRestore() {
  const user = currentUser();
  if (!user || user.is_anonymous) throw new Error('Sign in with your email first.');
  try { await NP().restorePurchases(); } catch (e) { console.warn('restore', e); }
  const [a, b] = await Promise.all([NP().getPurchases({ productType: 'inapp' }), NP().getPurchases({ productType: 'subs' })]);
  const all = [...(a.purchases || []), ...(b.purchases || [])].filter((p) => Object.values(IDS).includes(p.productIdentifier));
  const results = await claim(all.map((p) => p.jwsRepresentation));
  if (!all.length) return 'Nothing to restore: this Apple ID hasn\'t bought anything here.';
  if (results.some((r) => r.kind && !r.code && !r.refunded)) return 'Restored. Your plan is up to date.';
  if (results.some((r) => r.code === 'other_account')) return OTHER;
  return 'Nothing to restore that still counts.';
}

// Cancelling or changing Pro bought in the App Store: Apple's own page.
export const manageAppStore = () => NP().manageSubscriptions();

// StoreKit hands over transactions outside a purchase too (a renewal while the app is open, Ask to Buy approved
// later): those go to the server as well. Once, at start.
let listening = false;
export function startStore() {
  if (!appStore || listening) return;
  listening = true;
  NP().addListener('transactionUpdated', (tx) => {
    if (currentUser() && !currentUser().is_anonymous && tx?.jwsRepresentation) claim([tx.jwsRepresentation]).catch((e) => console.warn('store update', e));
  });
}
