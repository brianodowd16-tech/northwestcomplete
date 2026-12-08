# TAR Performance website

One-page site where customers book and pay with no forms. Prices and bookings are handled
automatically.

**Customer:** taps **Book** on a service, picks a drop-off day, then pays on the myPOS page. myPOS
collects their name, email, phone and card.

**Site:** when myPOS confirms the payment, the site saves the booking and counts it against that
day's capacity. A full day can't be booked. If a day fills up while someone is paying, myPOS
cancels that payment automatically.

**Owner:** you get an email for each booking (optional, see below). Your upcoming bookings are at
`/api/schedule?key=YOUR_OWNER_KEY`. Customer contact details are on each transaction in myPOS.

## Files

```
lib/business.mjs     phone, email, address, hours, holiday closures
lib/catalogue.mjs    services, prices, daily capacity, drop-off time
lib/schedule.mjs     bookable days and booking storage (Netlify Blobs)
lib/mypos.mjs        myPOS request signing and verification
netlify/functions/
  availability.mjs   GET  /api/availability?service=…   free days
  checkout.mjs       POST /api/checkout                 signed myPOS request
  mypos-notify.mjs   POST /api/mypos/notify             payment confirmation, saves booking
  mypos-return.mjs   /api/mypos/return/ok|cancel        customer back from myPOS
  schedule.mjs       GET  /api/schedule?key=…           owner's booking list
src/                 pages
scripts/build.mjs    builds dist/
tests/               tests
```

The server always charges the amount from `lib/catalogue.mjs`. Nothing in the browser can change it.

## Before going live

1. Edit `lib/business.mjs`: phone, email, Eircode, hours, holidays, website address.
2. Check the prices and daily capacity in `lib/catalogue.mjs`.
3. Read `src/terms/index.html` and `src/privacy/index.html`.
4. Netlify: create a site from this GitHub repo with **Base directory** `tar-performance`, then add your domain.
5. myPOS: create an online store for your domain and download its configuration pack.
6. Add these Netlify environment variables:

   | Variable | Value |
   |---|---|
   | `MYPOS_CONFIG_PACK` | configuration pack from myPOS |
   | `MYPOS_MODE` | `test`, then `live` |
   | `SITE_URL` | `https://www.yourdomain.ie` |
   | `OWNER_KEY` | a long random string, used for the schedule page |
   | `RESEND_API_KEY`, `NOTIFY_EMAIL`, `NOTIFY_FROM` | optional: booking emails via resend.com |

7. Make a test booking in test mode with card `4006 0900 0000 0007` (any future expiry, any CVC).
   It should appear on the schedule page and in myPOS. Then set `MYPOS_MODE=live`.

Without `MYPOS_CONFIG_PACK`, test mode uses the public myPOS sandbox. Live mode won't start
without your own credentials.

For invoices and balances, use myPOS PayLinks in the myPOS app.

## Commands

```bash
npm ci
npm test               # tests
npm run build          # build to dist/
npm start              # local preview on http://localhost:8888 (bookings kept in memory)
npm run check:sandbox  # send signed requests to the myPOS sandbox and check they're accepted
```

myPOS won't accept `http://localhost` return URLs. For local testing, run
`SITE_URL=https://example.com npm start`.

GitHub Actions runs the tests and build on every push. Every Monday it also checks that the myPOS
sandbox still accepts the site's requests.

Fonts: Inter and Barlow Condensed (SIL Open Font License).
