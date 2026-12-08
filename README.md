# Complete Weddings — complete.weddings

Self-service booking platform and automated sales pipeline for bespoke yacht weddings in Malta (wakeboarding, diving, fishing, spa).
It runs as one Cloudflare Worker with static assets, a D1 database and a cron job, and takes payments through myPOS Checkout.

## What's included
- **Website** (`/`): experiences, packages, FAQ, SEO/JSON-LD, WhatsApp button, mobile-first.
- **Booking wizard**: live availability calendar (one wedding per day), package, guests, add-ons, live itemised price with seasonal rates. Progress is saved in the browser, and the lead is captured as soon as an email is entered.
- **Free 72-hour date hold**, then a 30% deposit via **myPOS** (bank-transfer fallback).
- **Client portal** (`/booking?id=…&k=…`): status, price breakdown, pay deposit or balance.
- **Pipeline CRM** (`/admin`): drag-and-drop kanban (Lead → Hold → Deposit → Paid → Completed / Lost), KPIs, search, notes, activity log, CSV export.
- **Automations** (cron every 15 minutes): hold reminder and expiry, abandoned-quote nurture on day 1 and day 4, balance reminders, auto-complete plus a referral email after the wedding. Emails go out through Resend.
- Pricing is set in one file, `public/pricing.js`, which both the browser and the server use.

## Deploy (about 5 minutes)
```bash
npx wrangler d1 create complete-weddings          # paste database_id into wrangler.toml
npx wrangler d1 execute complete-weddings --remote --file schema.sql
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put MYPOS_PRIVATE_KEY   # PKCS#8 PEM from myPOS → Online → Checkout settings
npx wrangler secret put MYPOS_PUBLIC_KEY    # myPOS public key as SPKI PEM: openssl x509 -pubkey -noout -in mypos.cer
npx wrangler secret put RESEND_API_KEY      # optional; without it, emails are only logged
npx wrangler deploy                          # then add the custom domain complete.weddings in Cloudflare
```
Set `MYPOS_SID`, `MYPOS_WALLET`, `MYPOS_KEY_INDEX`, `MYPOS_ENV=live` and `BANK_DETAILS` in `wrangler.toml`.
In myPOS, set the notify URL to `https://complete.weddings/api/mypos/notify`.
Add a `public/hero.jpg` hero photo. Without one, the hero shows a gradient.
