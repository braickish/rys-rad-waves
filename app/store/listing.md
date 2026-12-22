# Ry's Rad Waves: App Store listing (draft, 2026-12-16)

Everything App Store Connect asks for, with Apple's character limits. Screenshots are in `screenshots/`;
`node app/store/capture.mjs` re-renders them (headless Chrome with WebGPU; it serves the repo itself). The review
notes are in `review-notes.md`.

## App information

| Field | Text | Limit |
|---|---|---|
| Name | Ry's Rad Waves | 14 / 30 |
| Subtitle | Surf, build a break, compete | 28 / 30 |
| Bundle ID | com.braickish.rysradwaves | |
| SKU | rys-rad-waves | |
| Primary category | Games, subcategory Sports (second subcategory: Simulation) | |
| Secondary category | Sports (optional) | |
| Copyright | 2026 Braickish LLC | |
| Price | Free, with in-app purchases: Wave Pass (non-consumable), Pro monthly and Pro annual (auto-renewing) | |
| Support URL | https://rysradwaves.com/support.html | |
| Marketing URL | https://rysradwaves.com | |
| Privacy policy URL | https://rysradwaves.com/privacy.html | |
| Licence agreement | Apple's standard EULA (terms.html says so) | |

## Promotional text (157 / 170, can be changed any time without a review)

Surf waves built from real reefs: Pipe, Raglan, Haleiwa and more. Build your own break and ride the wave it makes, then compete in judged heats with friends.

## Keywords (100 / 100, comma separated, no spaces)

```
surf,surfing,surfer,barrel,tube,reef,ocean,beach,swell,pipeline,shortboard,longboard,heat,judges,wsl
```

(Words in the name and subtitle, like waves, build, break and compete, are left out: Apple already searches those. No
other game's name: Apple rejects keywords that name other apps. "wsl" names the surf league's judging style the game
uses, not an app; drop it if you'd rather not.)

## Description

Real waves, simple controls. Every wave in Ry's Rad Waves is built from a map of the real reef or seafloor, with a swell model that decides how it stands up, how fast it peels and where it barrels. Drop in, carve, get tubed, and see how long you can stay ahead of the curl.

FREE SURF
Surf waves from around the world, each with its own personality:
- Raglan: a fast, long left point
- Queens: a small, peeling right for longboarding
- Pipe: a heavy, hollow left over a shallow reef
- Haleiwa: a powerful right with barrels and sections
- Tunas: a heavy right ledge that ends in a closeout
- Hazards: a peeling left along a reef shelf
Swipe to turn and walk the board. Bottom turns, snaps, re-entries, floaters, hang fives, airs and flips all come from how you ride the wave.

BUILD A BREAK
Build your own break from reef blocks and swell settings. The simulation works out how steep the wave stands up, how fast it peels and how long it runs, all from what you build. Then surf it, save it and share it.

COMPETE
Practice heats against the clock, live contests with your friends, or open contests where each round runs over days and everyone surfs when they can. A panel of five judges scores every wave, and a highlight reel plays at the end.

SHARE YOUR RIDES
Turn any ride into a video, with your moves and score from heats, and post it or save it to Photos.

PLANS
Raglan and Queens are free, along with breaks people share with you and contests you're invited to.
- Wave Pass (one-time purchase): every wave, for life, including waves still to come, plus a free month of Pro.
- Pro (monthly or yearly subscription): every wave, building and saving your own breaks, hosting contests and styling your surfer.
Pro renews automatically until you cancel it in your Apple ID's Subscriptions, at least a day before it renews. Terms: https://rysradwaves.com/terms.html. Privacy: https://rysradwaves.com/privacy.html.

WHO'S RY?
Ryan was an incredible surfer who we lost way too young to mental health struggles. He surfed with style and soul and would want us all to spend more time in the ocean. 10% of revenue goes to supporting mental health awareness and related supports.

Needs iOS 26 or later (the game draws its waves with WebGPU).

## What's New (version 1.0)

Not shown for a first version.

## Screenshots

Six real frames from the game (an autopilot ride in headless Chrome with WebGPU), each under a caption in the logo's
colours. `app/store/scenes.js` lists them; `node app/store/capture.mjs frames iphone|ipad` re-renders the set from the
frames in `app/store/raw/` (kept out of git), and `... raw iphone|ipad <dir>` captures new candidates to pick from.

| # | Caption | Subline | Frame |
|---|---|---|---|
| 1 | Rad Waves | Built from maps of the real reefs | Pipe: under the lip, the barrel throwing |
| 2 | Realistic Moves | Snaps, floaters, re-entries and airs | Raglan: a vertical snap called out |
| 3 | Compete in heats | A panel of judges scores every wave | A practice heat: a 6.93 "Very good" with the five judges |
| 4 | Build a break | Reef blocks and swell, then surf it | The builder |
| 5 | Walk the nose | Hang ten on the longboard at Queens | Queens: a hang ten |
| 6 | Barrels too | Pull in deep at Pipe | Pipe: inside the barrel (the barrel view) |

- iPhone 6.9" (1320 x 2868, the required iPhone set): `screenshots/iphone-1..6.png`
- iPad 13" (2064 x 2752, required because the app runs on iPad): `screenshots/ipad-1..6.png`

An app preview video (15-30 s, optional) can be cut from the game's own ride videos later.

## In-app purchases (each needs a review screenshot and goes in with the first version)

| Product ID | Type | Display name | Description (55 max) | Price |
|---|---|---|---|---|
| wave_pass | Non-consumable | Wave Pass | Every wave for life, plus a free month of Pro | $4.99 |
| pro_monthly | Auto-renewable, group Pro | Pro (monthly) | Every wave, your own breaks, host contests | $2.99 / month |
| pro_annual | Auto-renewable, group Pro | Pro (yearly) | Every wave, your own breaks, host contests | $19.99 / year |

Review screenshot for each: the paywall sheet showing that product (an iPhone screenshot from TestFlight works).

## Age rating

Answer the questionnaire as the game is:

- Violence, horror, mature or suggestive themes, profanity, alcohol, tobacco, drugs, gambling, medical: **None**.
  (A wipeout is a splash and a tumble in the whitewater, nothing more.)
- **Contests**: None. Apple means sweepstakes with prizes; the game's surf contests have no prizes or entry fees.
- **User-generated content: Yes.** Players pick a handle and name (shown on their page, contest boards and the map)
  and can share breaks they build. Every name goes through a blocked-words check; there's no chat or messaging. Players
  can report and block (below).
- **Unrestricted web access: No.** **In-app purchases: Yes.**
- Expect 4+ or 9+. Answer as above and let Apple's form set it.

Guideline 1.2 asks apps with user content for a filter, a way to report it, a way to block abusive users, and a contact
address. All four are in (2026-12-17): a blocked-words check on every name players write (handles, names, cities,
breaks, contests, nicknames); Report on a surfer's profile (⋯), on each public break, and on a contest (its page and its
lobby); Block on a surfer's profile and in a contest lobby (blocked surfers read "Blocked surfer" and can't invite you;
unblock on the account page); reports emailed to howdy@rysradwaves.com to act on within a day (app/README.md
"Reports"); and the terms' no-tolerance clause. The review notes say where they are.

## App Privacy ("nutrition label")

Data used to track you: **No**. Data linked to you (all for **App Functionality** only, none for tracking, ads or
analytics), matching `ios/App/App/PrivacyInfo.xcprivacy` and privacy.html:

| Category | Type | Why |
|---|---|---|
| Contact Info | Email Address | Sign-in codes; never shown to other players |
| Contact Info | Name | Your handle and display name, shown publicly |
| Identifiers | User ID | Your account |
| Purchases | Purchase History | Wave Pass and Pro, so they work on the website too |
| User Content | Gameplay Content | Contest waves: scores, judges' sheets, replays, places |
| User Content | Other User Content | Breaks you save, your town and country if you add them |

Not collected: location (the town is typed in, not read from the device), contacts, photos (Save adds to Photos without
reading it), browsing, usage data, diagnostics.

## Steps to launch (yours, in App Store Connect and Xcode)

1. **Xcode > Settings > Accounts**: remove and re-add your Apple ID, so uploads have App Store Connect access.
2. **Upload build 1** (`app/README.md`, Uploading a build), then try it from TestFlight on your iPhone (and an iPad if
   you have one).
3. **The version page**: the texts above, the screenshots, the build, the age rating, App Privacy, the URLs, the review
   account and notes from `review-notes.md`.
4. **In-app purchases**: each one's review screenshot and "Ready to Submit", then add all three to the version.
5. **Before submitting**: clear the review account's purchases (`app/README.md`, App Review's account).
6. **Submit for review.**

## Screenshot sizes, previews and key art (2026-12-21)

- Screenshots: `app/store/screenshots/` has the six scenes at each iPhone slot's size, since App Store Connect refuses a size in
  the wrong slot: `iphone-*` 1320 x 2868 (6.9"), `iphone65-*` 1284 x 2778 (6.5"), `iphone61-*` 1206 x 2622 (6.1"), and
  `ipad-*` 2064 x 2752 (13"). `node app/store/capture.mjs frames <iphone|iphone65|iphone61|ipad>` renders them again.
- App previews (videos): `node app/store/preview.mjs` films rides in the game (saved replays, or autopilot) and cuts them to
  Apple's spec with captions and an end card (the in-app purchase note); the cut is in `previews.js`, the videos land in
  `app/store/previews/`. 15-30 s, autoplay muted, only footage from the app, no prices or dates.
- Key art: `app/store/screenshots/keyart.png`, 1920 x 1080, the logo over a Pipe barrel frame (`capture.mjs keyart`). For an
  In-App Event card, featuring artwork, or a link preview: the product page itself has no header image.
- Subtitle idea: "Surf real reefs. Get barreled." (30 / 30). Consider dropping "wsl" from the keywords (a trademark).
