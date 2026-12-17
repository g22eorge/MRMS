# Duukar on Google Play

The Android app is the website in a thin wrapper (a Trusted Web Activity). It
opens https://duukar.com full-screen, with no browser bar, and every change to
the site reaches the app without a new upload. Care (Eagle Info's shop) is not
in this app.

## What the site already does

- `app/manifest.ts`: name, icons, `id` and `start_url` (`/dashboard`).
- `app/pwa-icon/[size]`: 192 and 512 icons, mark kept in the middle half, so
  Android's round mask does not cut it.
- `public/sw.js`: shows "No connection" when offline. Nothing else is cached.
  `ConnectionGuard` registers it and shows the offline banner on the signed-in
  screens and on sign-in, sign-up, password reset, two-step code and setup, so
  the app has it from the first time it opens.
- `app/.well-known/assetlinks.json/route.ts`: tells Android the app may open
  the site full-screen. It lists the app only on Duukar's addresses, and only
  once `DUUKAR_ANDROID_FINGERPRINTS` in `lib/android-app.ts` has a value.
  Until then it answers `[]`, and the app would open with a browser bar.

## Decisions for the owner

1. **Package name.** `com.duukar.app` (in `lib/android-app.ts`). It can never
   change once the first build is uploaded.
2. **Paying inside the app.** Settings > Billing takes subscriptions through
   Pesapal. Google Play's payments policy may require Google Play Billing for
   that inside an Android app. Check the current policy in Play Console before
   the first review; the usual answer is to hide the pay buttons in the app
   and take payment on the website.

## Release steps

1. **Play Console account.** Create one at play.google.com/console. A new
   personal account has to run a closed test with testers for a set period
   before it can publish; an organisation account (needs a D-U-N-S number)
   does not. Check the current rule when signing up.
2. **Build the app** on the Mac, outside this repo (needs Java; Bubblewrap
   offers to install it):
   ```bash
   bunx @bubblewrap/cli init --manifest https://duukar.com/manifest.webmanifest
   ```
   The first run offers to download Java and the Android SDK (about 1-2 GB)
   and asks the owner to accept Google's Android SDK licence.
   Answers: domain `duukar.com`, start URL `/dashboard`, name `Duukar`,
   package `com.duukar.app`, notifications off. It creates the upload key: the
   owner types its passwords and keeps the key file and passwords safe. Then:
   ```bash
   bunx @bubblewrap/cli build
   ```
   This writes `app-release-bundle.aab`. Never commit the key or the bundle.
3. **Create the app in Play Console**, turn on Play App Signing, and upload
   the `.aab` to a testing track.
4. **Add the fingerprints.** Copy the SHA-256 of the "App signing key
   certificate" (Test and release > App integrity) and of the upload key into
   `DUUKAR_ANDROID_FINGERPRINTS`, run the checks and deploy.
5. **Check the link.** `https://duukar.com/.well-known/assetlinks.json` lists
   `com.duukar.app`, and Google's checker agrees:
   `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://duukar.com&relation=delegate_permission/common.handle_all_urls`.
   Install from the testing track: the app must open with no browser bar.
6. **Store listing.** 512px icon, 1024x500 feature graphic, phone
   screenshots, privacy policy (`https://duukar.com/privacy`), Data safety
   form, content rating, target audience, and a demo sign-in for the
   reviewers under App access (a demo org, never a real customer's account).
7. **Test in the app** before sending for review: sign in (password, two-step,
   Google), save and share a PDF, upload a photo, open a WhatsApp link, and
   the billing page.
8. **Send for review** from the testing track to production.

## Later updates

Changes to the site need no new upload. A new build is needed only to change
the app's name, icon, colours or start page, or when Play raises the required
Android version: raise `appVersion` in `twa-manifest.json`, run
`bunx @bubblewrap/cli update` and `build`, and upload.
