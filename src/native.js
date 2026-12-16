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

// Ride videos in the app (the user, 2026-12-16: Save video did nothing on the iPhone). The web view can't download a file,
// so the video is written to the app's cache (Filesystem, in base64 pieces, a phone's memory permitting) and then Save
// puts it in Photos (@capacitor-community/media, add-only access) and Share opens the share sheet with it (@capacitor/share).
// An app built before these plugins: has() is false and src/video.js goes on as on the website.
const has = (name) => inApp && !!cap.isPluginAvailable?.(name);
export const nativeVideo = { save: () => has('Filesystem') && has('Media'), share: () => has('Filesystem') && has('Share') };
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function videoFile(blob, name) {
  const fs = cap.Plugins.Filesystem, path = `videos/${name}`;
  try { await fs.rmdir({ path: 'videos', directory: 'CACHE', recursive: true }); } catch {} // (the last one's: a share sheet may have used it until now)
  const bytes = new Uint8Array(await blob.arrayBuffer()), piece = 3 * 512 * 1024; // (a multiple of 3: each piece's base64 stands alone)
  for (let i = 0; i < bytes.length; i += piece) {
    const data = b64(bytes.subarray(i, i + piece));
    if (i === 0) await fs.writeFile({ path, data, directory: 'CACHE', recursive: true });
    else await fs.appendFile({ path, data, directory: 'CACHE' });
  }
  return (await fs.getUri({ path, directory: 'CACHE' })).uri;
}
// 'saved' (in Photos) | throws (no access, or it failed: the caller says so)
export async function saveVideoToPhotos(blob, name) {
  const uri = await videoFile(blob, name);
  await cap.Plugins.Media.saveVideo({ path: uri });
  return 'saved';
}
// 'shared' | 'cancelled'
export async function shareVideoFile(blob, name, title) {
  const uri = await videoFile(blob, name);
  try { await cap.Plugins.Share.share({ title, files: [uri] }); return 'shared'; }
  catch (e) { if (/cancel/i.test(e?.message || '')) return 'cancelled'; throw e; }
}
