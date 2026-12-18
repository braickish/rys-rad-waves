// Push notifications in the iOS app (the user, 2026-12-18: contest reminders on the phone; @capacitor/push-notifications,
// sent by supabase/functions/contest-notices through Apple's APNs). On the website: nothing.
//
// startPush(): at every start in the app (account.js): listen for a tap on a notification (it opens what it's about), and if
// notifications are already allowed, register the phone again (its token can change) under whoever is signed in.
// askForPush(why): at the moments it helps (joining or hosting a contest): our own short ask first, saying why; only "Turn on"
// brings up iOS's permission prompt (asked once, ever), and "Not now" leaves it a month.
// forgetPhone(): signing out (account.js): this phone stops getting that account's notifications.
import { inApp } from './native.js';
import { initAccount, onAccount, currentUser } from './account.js';

const TOKEN_KEY = 'rrw-push-token', ASKED_KEY = 'rrw-push-asked';
const plugin = () => window.Capacitor?.Plugins?.PushNotifications;
let started = false, savedFor = null;

const token = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
async function save() {
  const t = token(), u = currentUser();
  if (!t || !u || savedFor === `${u.id}:${t}`) return;
  const c = await initAccount();
  const { error } = await c.rpc('register_push', { token: t });
  if (error) console.warn('push register', error); else savedFor = `${u.id}:${t}`;
}

// (a notification's link is the website's address: in the app, the same page here)
function open(url) {
  try { const u = new URL(url, location.href); location.href = `${u.pathname.replace(/^\/+/, '/') || '/'}${u.search}${u.hash}`; } catch {}
}

export async function startPush() {
  const P = plugin();
  if (!inApp || !P || started) return;
  started = true;
  await P.addListener('registration', ({ value }) => { try { localStorage.setItem(TOKEN_KEY, String(value).toLowerCase()); } catch {} save().catch(() => {}); });
  await P.addListener('registrationError', (e) => console.warn('push registration', e));
  await P.addListener('pushNotificationActionPerformed', ({ notification }) => { const url = notification?.data?.url; if (url) open(url); });
  onAccount(() => { save().catch(() => {}); }); // (signed in, or another account: this phone is theirs now)
  if ((await P.checkPermissions()).receive === 'granted') await P.register();
}

// The sheet: our ask before iOS's (once iOS has been asked, the answer is iOS's: Settings)
function sheet(why) {
  return new Promise((done) => {
    const box = document.createElement('div');
    box.className = 'push-ask';
    box.innerHTML = '<div class="push-card" role="dialog" aria-modal="true" aria-labelledby="push-title"><h3 id="push-title">Contest notifications</h3><p></p>'
      + '<div class="push-btns"><button type="button" class="on">Turn on</button><button type="button">Not now</button></div></div>';
    box.querySelector('p').textContent = why;
    const [yes, no] = box.querySelectorAll('button');
    const close = (v) => { box.remove(); done(v); };
    yes.onclick = () => close(true); no.onclick = () => close(false);
    box.addEventListener('pointerdown', (e) => e.stopPropagation()); // (the title screen's tap-to-play stays out of it)
    document.body.append(box);
  });
}
const STYLE = `.push-ask{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:16px;background:rgba(11,26,36,.55)}
.push-card{background:#132a38;color:#fff;border-radius:16px;padding:20px 22px;width:min(360px,100%);box-sizing:border-box;text-align:center;font:16px Rubik,sans-serif}
.push-card h3{font:400 18px Bungee,sans-serif;margin:0 0 8px}.push-card p{margin:0 0 16px;opacity:.85;line-height:1.4}
.push-btns{display:flex;gap:10px;justify-content:center}.push-btns button{font:600 16px Rubik,sans-serif;padding:10px 18px;border-radius:999px;border:2px solid rgba(255,255,255,.35);background:transparent;color:#fff}
.push-btns button.on{background:#00c2c7;border-color:#00c2c7;color:#0b1a24}`;

export async function askForPush(why = 'Get a heads-up on your phone when your heat opens, when it\'s about to close, and when the results are in.') {
  const P = plugin();
  if (!inApp || !P) return false;
  await startPush();
  const state = (await P.checkPermissions()).receive;
  if (state === 'granted') { await P.register(); return true; }
  if (state === 'denied') return false; // (iOS's answer: Settings > Ry's Rad Waves > Notifications)
  try { if (Date.now() - Number(localStorage.getItem(ASKED_KEY) || 0) < 30 * 864e5) return false; } catch {}
  if (!document.getElementById('push-ask-style')) document.head.append(Object.assign(document.createElement('style'), { id: 'push-ask-style', textContent: STYLE }));
  const yes = await sheet(why);
  try { localStorage.setItem(ASKED_KEY, String(Date.now())); } catch {}
  if (!yes) return false;
  const got = (await P.requestPermissions()).receive;
  if (got !== 'granted') return false;
  await P.register();
  return true;
}

// Signing out: this phone stops getting the account's notifications (while it's still signed in to say so)
export async function forgetPhone(c) {
  const t = token();
  if (!inApp || !t || !currentUser()) return;
  savedFor = null;
  const { error } = await c.rpc('unregister_push', { token: t });
  if (error) console.warn('push unregister', error);
}
