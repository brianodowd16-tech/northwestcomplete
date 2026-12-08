# TAR Performance website

A fast one-page site for TAR Performance (Teelesh, Carrick-on-Shannon) where customers can
**book and pay online** with **myPOS**, and **pay invoices** by card.

- **Customer journey:** see the price → tap **Book** → fill in 4 fields → pay on the secure myPOS page.
- **Automation:**
  - Every booking lands in your Netlify Forms inbox and sends you an email alert.
  - myPOS confirms each payment to the site server-to-server. Forged or under-paid confirmations are rejected.
  - An optional instant "payment received" email can be switched on.
  - Every change is tested and deployed automatically.
- **Speed:** about 25 KB of code plus self-hosted fonts. No trackers, no third-party scripts, no cookie banner needed.

## How it fits together

```
lib/business.mjs     ← phone, email, hours, address        (edit me)
lib/catalogue.mjs    ← services and prices                 (edit me)
src/                 ← pages (home, thanks, payment result, terms, privacy, 404)
netlify/functions/
  checkout.mjs       POST /api/checkout       prices the order and signs the myPOS request
  mypos-notify.mjs   POST /api/mypos/notify   myPOS payment confirmation (the trusted one)
  mypos-return.mjs   /api/mypos/return/ok|cancel  sends the customer to the result page
scripts/build.mjs    builds dist/ (fills in details and prices, minifies, sitemap, Google business data)
tests/               payment security tests
```

Prices are charged **from `lib/catalogue.mjs` on the server**. A customer can't change the amount in
their browser. For invoice payments the customer types the amount, and you match it against the invoice number.

## Go-live checklist

1. **Your details:** edit `lib/business.mjs` (phone, WhatsApp, email, Eircode, hours, website address).
2. **Your prices:** edit `lib/catalogue.mjs`. The current prices are placeholders. For each service set
   `payNow` (what's charged online) and `kind` (`deposit` or `full`).
   Set `ALLOW_PAY_LATER = false` if you want every booking paid up-front.
3. **Terms and privacy:** read `src/terms/index.html` and `src/privacy/index.html` and adjust them (cancellation window, etc.).
4. **Host on Netlify (free tier is fine):**
   - Add new site → Import from GitHub → pick this repo.
   - Set **Base directory** to `tar-performance`. The build settings come from `netlify.toml`.
   - Under **Forms**, turn on form detection and add an email notification to your address.
   - Under **Domain management**, add your domain (e.g. `tarperformance.ie`). HTTPS is automatic.
5. **myPOS:** in your myPOS account, create an online store for your domain and download its
   **configuration pack**. The site sends its own return and notify URLs with each payment, so there's
   nothing else to set up. myPOS reviews new online stores and expects the website to show your terms,
   refund policy, privacy policy and contact details. The site already has these pages.
6. **Netlify environment variables** (Site configuration → Environment variables):

   | Variable | Value |
   |---|---|
   | `MYPOS_CONFIG_PACK` | the configuration pack text from myPOS |
   | `MYPOS_MODE` | `test` while trying it out, then `live` |
   | `SITE_URL` | `https://www.yourdomain.ie` |
   | `RESEND_API_KEY`, `NOTIFY_EMAIL`, `NOTIFY_FROM` | *optional*: instant "payment received" emails via resend.com |

   Without `MYPOS_CONFIG_PACK`, test mode uses the public myPOS sandbox, so you can try the full flow
   with test card `4006 0900 0000 0007`, any future expiry and any CVC. Live mode refuses to start without
   your real credentials.
7. **Test, then go live:** make a test booking. Check that it appears in Netlify Forms and in myPOS. Then set `MYPOS_MODE=live`.
8. **Google:** create or claim your **Google Business Profile** and link it to the site. Submit
   `https://YOURDOMAIN/sitemap.xml` in Google Search Console.

## Pay-by-link for invoices

Text a customer a link that opens the bill form already filled in:

```
https://www.yourdomain.ie/?invoice=1042&amount=245.50#pay
```

## Commands

```bash
npm ci                 # install
npm test               # payment security tests
npm run build          # build to dist/
npm start              # build + local preview on http://localhost:8888
npm run check:sandbox  # send real signed requests to the myPOS sandbox and confirm they're accepted
```

On your own computer, myPOS rejects `http://localhost` callback URLs. Use
`SITE_URL=https://example.com npm start` to reach the sandbox card page, or test the full flow on a Netlify deploy preview.

GitHub Actions (`.github/workflows/tar-performance.yml`) runs the tests and build on every push. Every Monday it
re-runs the myPOS sandbox check, so you'll hear about it if myPOS changes something.

## Credits

Fonts: Inter and Barlow Condensed (SIL Open Font License), self-hosted from Fontsource.
