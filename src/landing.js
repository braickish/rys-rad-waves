// The landing page (2026-12-12; plan: the user's, a home page that is also the game's title screen). While the title screen shows
// its home view (the three ways in), the page scrolls: the title card over the live demo fills the first screen, and the sections
// (#landing in index.html: Free Surf, Build a Break, Compete, plans, phones) follow below. Anywhere else (a ride, the wave picker,
// a contest's lobby, a results card, arriving straight into a ride) it's off and the game has the whole screen, as before.
// Without WebGPU the page still scrolls under the "needs WebGPU" card, so the sections can say what the game is.
// Their buttons press the title screen's own (data-go): the same Pro locks, contest codes and wave picker.
// Signed in (with an email; not a guest), none of it: the sections are taken out of the page before their pictures load, and
// the title screen is the game's as before (the user, 2026-12-13: quick loads for players).
import { onAccount } from './account.js';
import { appStore, storePrices } from './store.js';

const $ = (id) => document.getElementById(id);
const html = document.documentElement;
const title = $('title'), step = $('step'), nogpu = $('nogpu'), landing = $('landing');

// Signed in? From the session supabase-js keeps (account.js storageKey), read at once, before anything loads; or arriving from a
// sign-in link (its session is in the address until supabase-js takes it). Then from the account itself, as it signs in or out.
let member = (() => {
  if (/access_token=/.test(location.hash)) return true;
  try { const u = JSON.parse(localStorage.getItem('rys-rad-waves-auth') || 'null')?.user; return !!u && !u.is_anonymous; } catch { return false; }
})();
if (member) landing.remove();

// (the first screen's height, in px from the window: CSS's 100svh came out at twice the window in headless Chrome, and a phone's
// innerHeight changes as its toolbar hides while you scroll, so it's taken once and again only when the width changes: a rotation)
let heroW = 0;
function heroSize() { if (window.innerWidth === heroW) return; heroW = window.innerWidth; html.style.setProperty('--hero', window.innerHeight + 'px'); }
heroSize(); window.addEventListener('resize', heroSize);

function sync() {
  const noGpu = !nogpu.hidden;
  const home = !member && (noGpu || (!title.hidden && step.hidden && !html.classList.contains('arriving') && !document.body.classList.contains('recap')));
  html.classList.toggle('nogpu', noGpu);
  if (home === html.classList.contains('landing')) return;
  html.classList.toggle('landing', home);
  landing.hidden = !home;
  if (!home) { window.scrollTo(0, 0); html.classList.remove('below-hero'); }
}
const watch = new MutationObserver(sync);
for (const el of [title, step, nogpu]) watch.observe(el, { attributes: true, attributeFilter: ['hidden'] });
watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
new MutationObserver(sync).observe(html, { attributes: true, attributeFilter: ['class'] }); // (arriving: lifted once a ride's on screen)
sync();
onAccount((s) => {
  if (member || !s?.user || s.user.is_anonymous) return;
  member = true; sync(); landing.remove(); // (signed in on this visit: the sections go now)
});

// The sections' buttons: back up to the title card and press the matching button there.
for (const a of document.querySelectorAll('[data-go]')) {
  a.addEventListener('click', (e) => {
    const target = $(a.dataset.go);
    if (!target || html.classList.contains('nogpu') && a.dataset.go !== 'go-build') return; // (no game to go to: the link as it is)
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => target.click(), window.scrollY > 40 ? 350 : 0);
  });
}

// Scrolled past the first screen: main.js stops drawing the demo behind it (a phone's battery), and starts again on the way back.
const below = () => html.classList.toggle('below-hero', html.classList.contains('landing') && window.scrollY > window.innerHeight - 8);
window.addEventListener('scroll', below, { passive: true });
window.addEventListener('resize', below);

// The iOS app: the plans at the App Store's prices (src/store.js).
if (appStore) storePrices().then((p) => {
  const [pass, pro] = document.querySelectorAll('.l-plan .l-price');
  if (pass) pass.innerHTML = `${p.wave_pass} <small>once</small>`;
  if (pro) pro.innerHTML = `${p.pro_month} <small>a month, or ${p.pro_year} a year</small>`;
});
