// The iOS app (app/, a Capacitor shell) runs these same files in a web view. Over-the-air updates (the Capgo updater,
// served by our own supabase/functions/app-update): a new bundle must say it started, or the app goes back to the last
// one that did. On the website this is all a no-op.
const cap = window.Capacitor;
export const inApp = !!cap?.isNativePlatform?.();

// iOS zooms in on a typing field or menu under 16px when it's tapped, and in the app nothing zooms back out: no zoom.
// (The website keeps pinch zoom.)
if (inApp) {
  const vp = document.querySelector('meta[name=viewport]');
  if (vp && !/maximum-scale/.test(vp.content)) vp.content += ', maximum-scale=1';
}

// Once the game has started (or found it can't draw here, which an older bundle wouldn't fix either).
export function appReady() {
  if (!inApp) return;
  cap.Plugins?.CapacitorUpdater?.notifyAppReady?.().catch((e) => console.warn('notifyAppReady', e));
}

// Before a contest heat: everyone should surf the same physics (src/replay.js SIM_VERSION), so an app still on an older
// bundle (it only switches when reopened) switches now. The new bundle reloads the app; RESUME brings it back to this
// same address (resumeIfUpdated, at boot). Resolves at once on the website, when up to date, or when it can't tell
// (offline: the heat goes ahead, as the website's would).
const RESUME = 'rrw-resume-after-update';
export async function updateNow(say) {
  const up = inApp && cap.Plugins?.CapacitorUpdater;
  if (!up) return;
  try {
    const [latest, { bundle }] = await Promise.all([up.getLatest(), up.current()]);
    if (!latest?.url || latest.error || latest.version === bundle?.version) return;
    say?.('Updating the game…');
    const have = (await up.list()).bundles.find((b) => b.version === latest.version && !/error|deleted/.test(b.status));
    const next = have || await up.download({ url: latest.url, version: latest.version, checksum: latest.checksum });
    localStorage.setItem(RESUME, location.pathname + location.search + location.hash);
    await up.set({ id: next.id }); // (reloads into the new bundle)
    await new Promise(() => {}); // (never goes on in the old one)
  } catch (e) { localStorage.removeItem(RESUME); console.warn('updateNow', e); }
}
// At boot: back from updateNow's reload, to where it left off.
export function resumeIfUpdated() {
  if (!inApp) return false;
  const to = localStorage.getItem(RESUME);
  if (!to) return false;
  localStorage.removeItem(RESUME);
  if (to === location.pathname + location.search + location.hash) return false;
  location.replace(to);
  return true;
}
