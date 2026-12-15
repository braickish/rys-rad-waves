// POST /functions/v1/app-update: the iOS app's update check (the Capgo updater's updateUrl, app/capacitor.config.json).
// The plugin sends { app_id, platform, version_name (the bundle it runs, or "builtin"), version_build (the app's own
// version from the App Store build), ... }. The answer is the newest bundle that app version can run (minApp), or
// "up to date". The app downloads it in the background and switches to it the next time it's reopened.
import { compareVersions, json, readList, type Bundle } from '../_shared/app-bundles.ts';

const APP_ID = 'com.braickish.rysradwaves';
const upToDate = (message: string) => json(200, { kind: 'up_to_date', error: 'no_new_version_available', message });

let cached: { at: number; list: Bundle[] } | null = null; // (a few seconds per instance: many apps open at once)
async function list() {
  if (!cached || Date.now() - cached.at > 15_000) cached = { at: Date.now(), list: await readList() };
  return cached.list;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const info = await req.json().catch(() => ({}));
  if (info.app_id !== APP_ID || info.platform !== 'ios') return upToDate('Not this app');
  const best = (await list()).find((b) => compareVersions(info.version_build, b.minApp) >= 0);
  if (!best || best.version === info.version_name) return upToDate('No newer bundle');
  return json(200, { version: best.version, url: best.url, checksum: best.checksum });
});
