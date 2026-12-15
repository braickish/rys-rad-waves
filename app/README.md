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

## Still to do

Over-the-air updates (Capgo), sign-in by emailed code, a minimum-version gate for contests, in-app purchase, icon and
launch screen, the App Store listing.
