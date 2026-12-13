# Putting Forge Arcade in the app stores

**For a parent or guardian.** Forge Arcade is a website that can already be installed as an app from the browser. This guide wraps it into real store apps, so people can find it by searching the Microsoft Store, Google Play or the Apple App Store.

Every store needs a developer account owned by an **adult (18+)**. The account holder is legally responsible for the app.

| Store | Cost | How hard | Notes |
|---|---|---|---|
| **Microsoft Store** (Windows) | Free for individuals | Easiest | Start here. |
| **Google Play** (Android) | $25 once | Medium | New personal accounts must run a **closed test with at least 12 testers for 14 days in a row** before the app can go public. |
| **Apple App Store** (iPhone, iPad) | $99 per year | Hardest | Apple must approve every app and often rejects apps that are "just a website". Needs a Mac with Xcode. |

Prices and rules change, so check each store's own sign-up page before paying.

---

## 1. Before any store: things to finish

1. **Contact email.** Open `privacy.html` and `terms.html`, replace **[parent/guardian email goes here]** with your email, and remove the "Draft" notice. Every store asks for a privacy policy link: `https://jacob-games-001.github.io/forge-arcade/privacy.html`
2. **Know what the app does with data.** Each store asks you to fill in a form about this. The honest answers today:
   - Accounts (username, scrambled password, birthday, optional girl/boy, ForgeBucks, avatar) are stored **only on the player's device**. Nothing is sent to a Forge Arcade server.
   - **Multiplayer (Beta)** sends game moves through a free public server (HiveMQ), scrambled with the room code. Players who share a room code can see each other's username and avatar colours. There is **no chat**.
   - "Playing now" counts send a random number through the same public server. Visit counts send only the game's name to a free counter service (Abacus).
   - No ads, no tracking, no analytics.
   - Players can **gift ForgeBucks** to a username with a gift code.
3. **Children.** Forge Arcade is made for kids, so each store has extra rules:
   - **Google Play:** if the target audience includes under-13s, the app must follow the *Families policy*.
   - **Apple:** apps in the *Kids* category can't link outside the app without a parent gate. Forge Arcade links to GitHub, so choose a normal category such as *Games → Family* instead of *Kids*, unless those links are removed or put behind a parent gate.
   - **US law (COPPA):** if under-13s use it, read the FTC's COPPA guidance. Forge Arcade keeps data on the device, but the store forms will still ask.
4. **Buying ForgeBucks with real money.** This isn't built yet. If it ever is, in-app purchases of digital items **must** use the store's own payment system (Google Play Billing or Apple In-App Purchase), not Stripe.

## 2. Make the store packages with PWABuilder (free, about 5 minutes)

[PWABuilder](https://www.pwabuilder.com) is a free Microsoft tool that turns a website app into store apps.

1. Go to **pwabuilder.com**, paste `https://jacob-games-001.github.io/forge-arcade/` and click **Start**.
2. It checks the app. Forge Arcade already has its name, icons, screenshots, description and offline support set up.
3. Click **Package for stores** and choose the store. Follow the steps below for each one.

## 3. Microsoft Store (start here)

1. Sign up at **developer.microsoft.com/store/register** with a personal Microsoft account. Choose **Individual developer** (free).
2. In **Partner Center**, click **Apps and games → New product → MSIX or PWA app** and reserve the name **Forge Arcade**.
3. Partner Center shows a *Package/Identity/Name*, a *Publisher ID* and a *Publisher display name*. Copy them into PWABuilder's **Windows** package form and download the package.
4. Back in Partner Center, create a submission:
   - Upload the `.msixbundle` file from PWABuilder.
   - Pricing: **Free**.
   - Age ratings: fill in the questionnaire honestly (see section 1).
   - Store listing: use the text and pictures from section 6.
5. Submit. Microsoft usually reviews within a few days.

## 4. Google Play

1. Sign up at **play.google.com/console** ($25). Personal accounts need ID verification.
2. In PWABuilder, choose **Android**. Keep the default package ID (`io.github.jacob_games_001.twa` or similar). PWABuilder makes a **signing key**. Download everything and **keep the key and its passwords safe forever**: you need them for every update.
3. **Remove the browser bar** (optional but recommended). PWABuilder's download includes an `assetlinks.json` file. Android only trusts it at `https://jacob-games-001.github.io/.well-known/assetlinks.json`, so:
   - Create a new public GitHub repository named exactly **jacob-games-001.github.io**.
   - Add an empty file named `.nojekyll`, and the file `.well-known/assetlinks.json` from PWABuilder.
   - Turn on GitHub Pages for it (Settings → Pages → Deploy from branch → main).
4. In the Play Console, create the app **Forge Arcade** (Game, Free). Fill in:
   - Privacy policy, App access, Ads (**no ads**), Content rating, Target audience, Data safety (see section 1).
5. **Closed testing:** upload the `.aab` file to a closed testing track and invite at least **12 testers** (friends and family with Android phones). They must stay opted in for **14 days in a row**.
6. After 14 days, apply for **production access**, then publish.

## 5. Apple App Store (hardest)

1. Join the **Apple Developer Program** at developer.apple.com ($99 per year).
2. In PWABuilder, choose **iOS** (marked *experimental*). It makes an Xcode project.
3. Open it in **Xcode** on this Mac, set your team for signing, and test it on an iPhone or iPad.
4. In **App Store Connect**, create the app, fill in the listing (section 6), privacy details (section 1) and age rating, then upload from Xcode (**Product → Archive → Distribute**).
5. **Be ready for a rejection.** Apple's rule 4.2 ("minimum functionality") often rejects apps that only show a website. If that happens, Apple explains why, and the app can be changed and sent again.

## 6. Store listing: ready to copy

**Name:** Forge Arcade

**Short description (80 characters):**
> Play free games, dress up your avatar, and learn to make your own games!

**Full description:**
> Forge Arcade is a free arcade of 3D and pixel-art games, made with Forge Engine.
>
> • Play games like Pixel Highway, Lava Rise, Balloon Pop, Maze Escape, Sky Orbs and Coin Hop
> • Easy, Normal and Hard modes
> • Play with friends in multiplayer rooms (no chat)
> • Earn ForgeBucks by playing, and spend them on avatar clothes, hats, buddies and boosts
> • Works with touch screens, keyboards and game controllers
> • Learn to make your own games: step-by-step videos, a Game maker that writes a whole game for you, and a Code helper that finds bugs
>
> No ads. Accounts are saved on your device and only need a username, password and birthday. No email needed.

**Category:** Games → Family (or Casual)

**Pictures (in this folder):**
- App icon: `store/icon-1024.png` (1024 × 1024)
- Google Play feature graphic: `store/feature-graphic.png` (1024 × 500)
- Phone screenshots: `store/screenshots/phone/` (1080 × 1920)
- Computer and tablet screenshots: `store/screenshots/desktop/` (1920 × 1080)

**Website / support link:** https://jacob-games-001.github.io/forge-arcade/
**Privacy policy:** https://jacob-games-001.github.io/forge-arcade/privacy.html

## Good to know

- **Updates are automatic.** The store apps show the live website, so every change uploaded to GitHub appears in the apps too. You only need to send a new package if the store asks for one, or to change the app's name or icon.
- **Accounts:** a store app may keep its own copy of a player's account, separate from the browser (the iPhone app always does). Players move their account with an **account code** (Account page → move to another device).
