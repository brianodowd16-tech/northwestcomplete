# Complete Performance — iOS app

A Capacitor app (no web wrapper): Membership, Book, My card and Contact tabs, native share
sheet, haptics, payments in the in-app Safari sheet, and account deletion. It talks to the
Hostinger API at `https://www.completeperformance.mt` and reads prices from the same
`lib/catalogue.mjs` as the website.

```
app/
  src/            the app's screens (index.html, app.css, app.js)
  www/            built output (npm run build), copied into Xcode by cap sync
  ios/            the Xcode project (bundle ID mt.completeperformance.app, iPhone only)
  store/          App Store listing, review notes, privacy answers, screenshots, icon
../../codemagic.yaml   cloud build + upload to TestFlight
```

## How payments return to the app

1. Join/Book opens `https://…/api/pay?…` in the in-app browser; it posts the signed form to myPOS.
2. myPOS sends the customer to `/api/mypos/return/ok?app=1`, which opens
   `completeperformance://member?m=…` (or `://paid`, `://cancelled`).
3. The app closes the browser, saves the membership link on the phone and shows the card.
   The membership itself is created by the server when myPOS confirms the payment.

## Build and submit — without a Mac (Codemagic)

1. **Apple Developer Program** (developer.apple.com, $99/year). Enrol as an organisation;
   this needs a D-U-N-S number and can take several days. You need this before anything else.
2. **App Store Connect → Apps → +**: New app, iOS, name *Complete Performance*,
   bundle ID `mt.completeperformance.app` (register it first under Certificates, IDs & Profiles), SKU `cp-ios-001`.
3. **App Store Connect → Users and Access → Integrations → App Store Connect API**: create a key
   with *App Manager* access; download the .p8 once.
4. **codemagic.io**: sign up with GitHub, add this repository.
   Team settings → Integrations → Developer Portal: add the API key, name it `Complete Performance`.
   Team settings → Code signing identities: *Generate certificate* (iOS Distribution), then fetch the
   App Store profile for `mt.completeperformance.app`.
5. Start the `complete-performance-ios` workflow (or push a tag `app-v1.0.0`). About 15 minutes later
   the build is in TestFlight.
6. In App Store Connect fill in the listing from `store/APP-STORE.md`, upload the screenshots,
   select the build, and **Submit for Review**.

With a Mac instead: `npm ci && npm run build && npx cap sync ios`, open
`ios/App/App.xcodeproj` in Xcode, set your team under Signing, then Product → Archive → Distribute.

The Capacitor CLI needs Node 24 or later.

## Before submitting

- The website and API must be live on Hostinger at the address in `API_BASE` (Apple tests against it).
- Real phone, email and address in `lib/business.mjs` (shown on the Contact tab and the website), then rebuild.
- Create the demo membership for the reviewer (see `store/APP-STORE.md`).
