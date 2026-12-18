# App Review notes

For App Store Connect > the version > App Review Information. The sign-in fields take the review account; the Notes
field takes the text below the line. They answer up front what Apple asked Comet's Cocoa (Guideline 2.1, Information
Needed, 2026-12-02), so this review doesn't stall on the same request.

- **Sign-in required: Yes.** User name: `hello+appreview@braickish.com`. Password: the review code (10 digits; it's
  only in the cloud project's secrets and with the user, never in this public repo; app/README.md, App Review's account).
- Before submitting: clear the account's purchases (app/README.md), record the screen recording (Control Centre >
  Screen Recording on an iPhone), upload it where it plays without a login (an unlisted YouTube video or a shared
  iCloud link), and fill in [LINK] and [CODE] below.

---

1. SIGNING IN (no email access needed)
Sign-in is by a code we email; there is no password. For review, use the account hello+appreview@braickish.com: on the title screen tap "Log in / Sign up", enter that email and tap "Email me a link", then type [CODE] in the code box that appears and tap Sign in. That code always works for this one account, so you don't need to read the email. (If asked to pick a handle, any name works.) The same code box appears when signing in from the paywall. Free surfing on Raglan and Queens needs no account at all.

2. SCREEN RECORDING
Recorded on an iPhone on iOS 26, from launching the app on the Home Screen: [LINK]
It shows the title screen, Free surf on Raglan (dropping in, turning, a move called out, the wipeout and the score), Build a break, a practice heat with the judges' score sheet, signing in with the review account, the paywall with Restore purchases, and saving a ride video to Photos.

3. PURPOSE AND AUDIENCE
Ry's Rad Waves is a surfing game for anyone who surfs or loves the ocean. Its waves are built from maps of real reefs and seafloors with a swell model, so each break surfs like its real counterpart. Players free surf, design their own breaks, and compete in heats scored by a panel of five judges. It is named for Ryan, a surfer we lost to mental health struggles; 10% of revenue supports mental health awareness.

4. HOW TO USE THE MAIN FEATURES
- Free surf: on the title screen tap Free surf, pick Raglan or Queens (free), and tap DROP IN. Swipe left/right to turn, up/down to walk the board; the camera button changes the view. A ride ends in a wipeout or at the end of the wave; the end card offers Share video, Save video and Save replay.
- Waves marked Wave Pass (Pipe, Haleiwa, Tunas, Hazards) open the paywall.
- Build a break and Compete need Pro: tapping them opens the paywall. After buying, Build a break opens the reef builder, and Compete offers a practice heat against the clock, live contests by code, and open contests.
- Joining a contest by code is free.
- Notifications: the app asks only after you join or host a contest, with its own short explanation first ("Turn on" / "Not now"); only "Turn on" brings up iOS's permission prompt. They are contest reminders only (a round opens, your heat closes soon, results, a host calling entrants into a live contest's lobby, an invite); no marketing. They can be turned off on the account page or in Settings, and the game works the same without them.
- Report and block: what players write that others see is names (handles, display names, cities, break names, contest names), all filtered against a blocked-words list; there's no chat. On another surfer's profile, the ⋯ button reports or blocks them; each of their public breaks has Report; a contest's page and lobby have Report this contest, and the lobby's ⋯ next to each surfer reports or blocks them. Blocked surfers disappear for you, read "Blocked surfer" in contests, and can't invite you (unblock under Blocked surfers on the account page). Reports reach us by email and are acted on within a day; the Terms say there's no tolerance for objectionable content or abusive players.

5. IN-APP PURCHASES
Three products, bought with the App Store (StoreKit 2): wave_pass (non-consumable: every wave, plus a free month of Pro), pro_monthly and pro_annual (auto-renewable, group Pro). The paywall shows them with prices from the App Store, the renewal terms, Terms and Privacy links, and Restore purchases. Purchases are tied to the player's account so they also work on our website (rysradwaves.com), which is why buying asks you to sign in first; Pro's features (saving breaks, hosting contests) are stored with the account. Sandbox purchases with your test Apple ID work like real ones.

6. EXTERNAL SERVICES
- Supabase: accounts, saved breaks, contests, and sending sign-in emails.
- Apple App Store: in-app purchases, verified on our server from Apple's signed transactions.
- Game updates: the game itself is web content (HTML and JavaScript run by WebKit, drawn with WebGPU) inside a native Capacitor app. Updated game content is downloaded from our server and runs in WebKit, as Guideline 2.5.2 and 3.3.1(B) allow; it doesn't change the app's purpose, and native features (purchases, Photos, sharing) only change through App Store updates.
- Google Fonts and the jsDelivr / esm.sh CDNs serve fonts and code libraries.
No analytics, advertising or tracking.

7. REQUIREMENTS, REGIONS AND MATERIAL
- iOS 26 or later (the first iOS with WebGPU). The iOS Simulator has no WebGPU, so please review on a device. It runs on iPhone and iPad.
- No regional differences; English only.
- Not a regulated industry. Wave names are real surf spots (place names). The art, waves and characters are original, made by the game's own code. The surf contests have no prizes or entry fees.
