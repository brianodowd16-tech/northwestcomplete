# Complete Performance — Malta

Private car care: mechanical, diagnostics, tyres, ECU remapping, pre-VRT checks and detailing.
Memberships billed to a stored card, plus single visits. No forms: the customer picks, pays on
myPOS, and the booking or membership is created automatically.

## How it works

| What | Flow |
|---|---|
| Membership | Choose plan, cars (1–4), monthly or annual → **Join** → myPOS card page (card stored) → member page |
| Renewals | Daily job charges the stored card when due. Failed charges retry every 3 days, 3 times, then pause |
| Member page | `/member/?m=…` (signed link, emailed). Book included services, share invite link, cancel |
| Invite a friend | Friend gets half their first month; the inviter gets 1 full valet |
| Single visit | **Book** → pick a day → myPOS → booking saved, capacity enforced |
| Owner view | `/api/schedule?key=OWNER_KEY` — upcoming bookings and all members, with contact details |

Prices live in `lib/catalogue.mjs` (services, plans, extra-car share, annual discount, friend offer).
The server recomputes every amount; the browser can't change a price.

## Files

```
lib/                  business details, catalogue, myPOS signing, schedule, members
netlify/functions/    checkout, mypos-notify, mypos-return, availability, member, invite,
                      schedule (owner), renew-memberships (daily 06:00 UTC)
src/                  pages, partials, styles, scripts
scripts/              build, local preview, myPOS sandbox check
tests/                payment, membership and renewal tests
```

## Before going live

1. **Fill in the placeholders** in `lib/business.mjs`: phone, email, street address, postcode,
   map position, opening hours, closed dates. Set the domain via `SITE_URL`.
2. **myPOS**: in your myPOS account create an online store, download the *configuration pack*,
   and **ask myPOS to enable card-token (recurring) payments** for the store. Memberships renew
   with stored-card charges (`IPCIAPurchase` + `CardToken`), which myPOS switches on after review.
3. **Netlify environment variables**

   | Variable | Value |
   |---|---|
   | `MYPOS_CONFIG_PACK` | the configuration pack (base64 text) |
   | `MYPOS_MODE` | `live` (omit for the sandbox) |
   | `SITE_URL` | `https://www.completeperformance.mt` |
   | `MEMBER_SECRET` | long random string; signs member and invite links (required in live mode) |
   | `OWNER_KEY` | long random string for the owner page |
   | `RESEND_API_KEY`, `NOTIFY_FROM`, `NOTIFY_EMAIL` | email via Resend: sender and owner inbox |

4. Deploy, make one real membership payment and one booking with your own card, check the
   emails and the owner page, then refund them in myPOS.

Never change `MEMBER_SECRET` after launch: it would invalidate every member and invite link.

## Commands

```
npm ci
npm test                 # 18 tests: signing, pricing, notifications, members, renewals
npm run build            # → dist/
npm start                # preview at http://localhost:8888 (in-memory storage)
npm run check:sandbox    # sends real signed requests to the myPOS sandbox
```

myPOS rejects `http://localhost` callbacks, so locally run with `SITE_URL=https://example.com`
to reach the sandbox card page. Payment notifications only arrive on a public deploy.
