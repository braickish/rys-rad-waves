# Ry's Rad Waves iOS app

A [Capacitor](https://capacitorjs.com) 9 shell: a native iPhone app whose whole screen is a web view showing the game,
which is bundled inside the app. The game itself stays in the folder above, unchanged; `build-web.mjs` copies the pages,
`src/`, `css/` and `assets/` into `www/`. The app uses the network like the website does (Supabase, CDN modules, fonts).

## Settings

- Bundle ID `com.braickish.rysradwaves`. The web view's address is `capacitor://app.rysradwaves.com`: not `localhost`,
  so `src/account.js` talks to the hosted Supabase project, not the local stack.
- Minimum iOS 26: the first iOS with WebGPU.
- The iOS **simulator has no WebGPU** (its Safari doesn't either), so the game stops at the "needs WebGPU" card there.
  Try the game on a real iPhone.

## Build and run (needs a Mac with Xcode)

1. In this folder: `npm install`, then `npm run sync` (copies the game into the Xcode project), then `npm run open`.
2. In Xcode, plug in an iPhone on iOS 26, choose it, pick your team under target App > Signing & Capabilities, and press Run.
3. Run `npm run sync` again after every change to the game.

## Over-the-air updates

The [Capgo updater](https://github.com/Cap-go/capacitor-updater) plugin, served by our own Supabase (no Capgo account):

- Each push to main that changes the game (pages, `src/`, `css/`, `assets/`) runs `.github/workflows/app-bundle.yml`,
  which zips what `build-web.mjs` copies and posts it to the `app-publish` Edge Function, as bundle `1.0.<run number>`.
  The function checks the run's GitHub OIDC token (this repo, main, that commit), so there's no shared secret. Bundles
  go in the public Storage bucket `app-bundles`, newest first in `ios/latest.json` (the last 20 are kept).
- The app asks `app-update` at launch and when it comes back to the front. On a cold start it applies a newer bundle
  at once, behind the splash screen (`autoUpdate: "onLaunch"`, `@capacitor/splash-screen`); otherwise it downloads it in
  the background and switches the next time it goes to the background and back.
- Contests: opening a contest lobby, and starting a heat, first switch an app on an older bundle to the newest one
  (`updateNow` in `src/native.js`), then come back to the same address, so everyone surfs the same physics.
- The game calls `notifyAppReady` once it has started (`src/native.js`, from `main()`). A bundle that doesn't get there
  within 20 s is rolled back to the last one that did.
- `bundle.json`'s `minApp` is the oldest App Store version of the app the game's bundles need. Raise it (to the new
  app's version) when a change needs something only a new native build has, such as a new plugin: older apps then keep
  the last bundle they can run until they're updated from the App Store. Installing a new App Store build goes back to
  the bundle built into it, until the next check.
- Native changes (`app/ios`, plugins, `capacitor.config.json`) still need an App Store build.

## Still to do

In-app purchase, icon and
launch screen, the App Store listing.
