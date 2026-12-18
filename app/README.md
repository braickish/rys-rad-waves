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

## In-app purchases

The app sells the Wave Pass and Pro through the App Store (`src/store.js`, the `@capgo/native-purchases` plugin on
StoreKit 2), not Stripe: App Store rules. The paywall, the account page and the home page's plans show the App
Store's prices and buy with Apple's sheet, and offer Restore purchases. On the website nothing changes.

- Each purchase goes with the account's id (`appAccountToken`), and what StoreKit hands back, signed by Apple, goes to
  the `apple-purchase` Edge Function. That checks Apple's signature and certificate chain up to Apple Root CA - G3
  (`supabase/functions/_shared/apple.ts`) and writes the entitlement (source `apple`; a Wave Pass brings its free month
  of Pro, as from Stripe). A purchase already on another account stays there.
- Apple reports renewals, billing trouble, cancellations and refunds to `apple-notifications`.
- No App Store Server API key is needed: the server only checks what Apple signed.
- Sandbox purchases (TestFlight, and App Review's own) count like real ones, since App Review must be able to buy.
- Pro bought during the Wave Pass's free month starts billing at once in the App Store (Stripe starts it when the free
  month ends). Pro billed by Stripe is managed on the website; Manage billing in the app says so.
- Tested: `test/apple-purchases.mjs` (local stack, with Xcode-style test transactions, which only the local stack takes).

### App Store Connect setup

1. Apps > + > New App: iOS, name Ry's Rad Waves, bundle ID `com.braickish.rysradwaves` (register it under
   Certificates, Identifiers & Profiles first if it isn't offered), SKU `rys-rad-waves`.
2. Monetization > In-App Purchases > +: Non-Consumable, reference name Wave Pass, product ID `wave_pass`,
   price $4.99, with a display name and description.
3. Monetization > Subscriptions > + group named Pro, then two subscriptions in it: `pro_monthly` (1 month,
   $2.99) and `pro_annual` (1 year, $19.99), each with a display name and description.
4. App Information > App Store Server Notifications: Version 2, the same URL for Production and Sandbox:
   `https://lyttzshnxspdugvonjea.supabase.co/functions/v1/apple-notifications`
5. Users and Access > Sandbox > Test Accounts: a sandbox Apple ID, to buy with on your iPhone (Settings > Developer >
   Sandbox Apple Account) without paying.

## Privacy and export

- `App/PrivacyInfo.xcprivacy`: what the app collects, as privacy.html says (email, name, user ID, purchases, contest
  waves and replays, saved breaks), all linked to the account, for the game itself; no tracking. App Store Connect's App
  Privacy answers should say the same. Keep the three in step.
- `ITSAppUsesNonExemptEncryption` is false in Info.plist (HTTPS only), so uploads skip the export-compliance question.
- Ride videos and replays leave the app through Photos and the share sheet (src/native.js), never a download link.

## App Review's account

Reviewers can't read the sign-in email, so one account takes a fixed code (the user, 2026-12-16): sign in with
`hello+appreview@braickish.com` and type the code from the review notes in the code box. The code form tries the emailed
code first, then `supabase/functions/review-sign-in`, which checks the cloud project's secrets `REVIEW_EMAIL` and
`REVIEW_CODE` (10 digits; never in the repo) and signs that account in. Any other email or code is refused as before.
- Change the code: `npx supabase secrets set --project-ref lyttzshnxspdugvonjea REVIEW_CODE=<new>`, and update the notes
  in App Store Connect. Turn it off: unset either secret.
- Before each submission, clear what the last review bought, so the reviewer sees the paywall (SQL editor, cloud):
  `delete from public.entitlements where user_id = (select id from auth.users where email = 'hello+appreview@braickish.com');`
- Test: `REVIEW_CODE=<the code> node test/review-sign-in-browser.mjs` (the real code form, against the cloud).

## Uploading a build

Raise `CURRENT_PROJECT_VERSION` (the build number) for each upload, then from `ios/App`:
`xcodebuild -project App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -archivePath <dir>/App.xcarchive archive DEVELOPMENT_TEAM=4997P4A979 -allowProvisioningUpdates`
and `xcodebuild -exportArchive -archivePath <dir>/App.xcarchive -exportOptionsPlist <ExportOptions.plist> -exportPath <dir> -allowProvisioningUpdates`
with ExportOptions `method` app-store-connect, `destination` upload, `teamID` 4997P4A979. It needs Xcode signed in to the
developer Apple ID (Xcode > Settings > Accounts).

## Push notifications

Contest reminders on the phone (added in build 2, 2026-12-18): the Open contest reminders the emails send (a round opens,
your heat closes soon, results), plus two that are push only: the host of a live contest calling everyone into the lobby
(Call everyone in) and an invite by username.

- The app: `@capacitor/push-notifications`, `App/App.entitlements` (aps-environment; an App Store export makes it
  production), and AppDelegate hands the device token to the plugin. `src/push.js` asks after you join or host a contest
  (our sheet first, then iOS's prompt), registers the phone under whoever is signed in, and opens a tapped notification's
  contest. Signing out unregisters the phone.
- The database (`supabase/migrations/20261218000000_push.sql`): `push_tokens`, `register_push` / `unregister_push`,
  `profiles.contest_push` (the account page's switch), `call_in`, and the invite trigger; reminders go through
  `private.notices` as the emails do.
- The send: `contest-notices` sends each notice by email and/or push (`supabase/functions/_shared/apns.ts`, Apple's
  APNs with token auth). It needs the cloud secrets `APNS_KEY` (the .p8 file's text), `APNS_KEY_ID` (its Key ID). The
  team ID and the topic (the bundle ID) default. No key: pushes are skipped and the emails still go.
- Tests: `supabase/tests/push_test.sql`, and `test/push-notices.mjs` against a stand-in APNs (its header says how).

## Reports

Report and Block (App Store Guideline 1.2; `src/safety.js`, migration `20261217000000_report_block.sql`): players
report a surfer, a break or a contest; each report is saved in `public.reports` and emailed to howdy@rysradwaves.com
(the `report` Edge Function; `REPORTS_TO` changes where). Apple expects action **within a day**. In the cloud's SQL
editor:

- Open reports (also any whose email failed): `select * from public.reports where handled_at is null order by created_at;`
- Act on what's wrong, for example:
  - a name: `update public.profiles set display_name = null where id = '<user id>';` (a bad handle: give them a plain
    one, `update public.profiles set handle = 'surfer_<6 digits>' where id = '<user id>';`)
  - a break: `update public.breaks set visibility = 'private' where id = '<break id>';` (or delete it)
  - a contest: `update public.contests set name = 'Contest' where id = '<contest id>';` (or cancel it)
  - an abusive player: Authentication > Users > the user > Ban user (a long time), or delete them.
- Then mark it done: `update public.reports set handled_at = now(), handled_note = '<what you did>' where id = '<report id>';`
- Add a word the filter should refuse: `insert into private.blocked_words (word, whole) values ('<word>', false);`

## Still to do

The App Store listing (description, keywords, category Games > Sports, age rating, support URL, App Privacy answers),
screenshots for the 6.9" iPhone and 13" iPad, a review account and review notes, then submit with the three in-app
purchases attached.
