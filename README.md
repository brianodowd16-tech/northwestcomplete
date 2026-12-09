# complete.holiday

Self-service booking platform and automated sales pipeline for bespoke dive, spearfishing and big-game charters with spa in Malta. Everything runs as one Cloudflare Worker with static assets and a D1 database.

- **/**: marketing site, live-availability calendar, instant quotes, 4-step booking, a planning conversation that recommends one trip
- **/manage**: guest self-service: pay balance, add extras (upsell), change date, cancel (auto refund rules), calendar invite
- **/admin**: KPIs, pipeline kanban, bookings, date blocking, CSV export, activity log (`ADMIN_TOKEN`)
- **Automations** (cron every 15 min): releases expired holds, sends abandoned-plan emails (1h, then a gentle 24h note; no discount codes), marks leads lost at 7 days, balance reminders at T-21 and T-14, prep email at T-7, pre-trip email at T-2, completion + review/rebook email at T+1

Prices, add-ons, policies and contact details live in `public/js/catalog.js`, which the browser and the server share.

## Run locally
    npm install && echo ADMIN_TOKEN=demo-admin > .dev.vars && npm run dev

## Go live
    npx wrangler d1 create complete-holiday     # paste database_id into wrangler.toml
    npx wrangler secret put ADMIN_TOKEN
    npx wrangler secret put RESEND_API_KEY      # guest emails (verify complete.holiday in Resend)
    npx wrangler secret put MYPOS_SID / MYPOS_WALLET / MYPOS_KEY_INDEX / MYPOS_PRIVATE_KEY / MYPOS_PUBLIC_CERT
    npm run deploy                              # then add complete.holiday as a custom domain

With no myPOS keys set, payments run in **demo mode** (bookings confirm instantly). Before going live, test a payment end-to-end against the myPOS sandbox (`MYPOS_URL=https://www.mypos.com/vmp/checkout-test`). The IPC parameter set in `src/mypos.js` follows myPOS Checkout v1.4 but has not yet been checked against a live myPOS account. Refunds are flagged in the admin and email, then issued in the myPOS dashboard.

## Photographs

`public/img/` holds photographs of the real places from Wikimedia Commons (CC BY / CC BY-SA). They are credited in the site footer, as their licences require. Replace them with Brían's own photographs from the trips when available, and update `CREDITS` in `public/js/app.js` (remove a credit when its photo goes).
