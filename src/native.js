// The iOS app (app/, a Capacitor shell) runs these same files in a web view. Over-the-air updates (the Capgo updater,
// served by our own supabase/functions/app-update): a new bundle must say it started, or the app goes back to the last
// one that did. On the website this is all a no-op.
const cap = window.Capacitor;
export const inApp = !!cap?.isNativePlatform?.();

// Once the game has started (or found it can't draw here, which an older bundle wouldn't fix either).
export function appReady() {
  if (!inApp) return;
  cap.Plugins?.CapacitorUpdater?.notifyAppReady?.().catch((e) => console.warn('notifyAppReady', e));
}
