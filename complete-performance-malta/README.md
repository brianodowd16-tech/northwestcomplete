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

## Hosting: Hostinger

Works on any Hostinger plan with PHP 8.1+ (Premium, Business, Cloud). No Node needed on the server.

```
npm ci
SITE_URL=https://www.completeperformance.mt npm run build:hostinger
```

This makes `dist-hostinger/`:

| Folder | Where it goes |
|---|---|
| `public_html/` | contents into your domain's `public_html` (website, PHP API in `api/`, `.htaccess`) |
| `cp-private/` | **next to** `public_html`, never inside it; holds settings and data |
| `complete-performance-hostinger.zip` | both folders, for hPanel → File Manager → Upload → Extract |

### Go live, step by step

1. **hPanel → Websites → your domain**: point the domain at Hostinger and turn on the free **SSL**.
   PHP version 8.1 or newer (hPanel → Advanced → PHP Configuration).
2. **File Manager**: open `domains/completeperformance.mt/`, upload the zip there and extract.
   You should have `public_html/` (site) and `cp-private/` side by side.
3. In `cp-private/`, rename `config.sample.php` to `config.php` and fill it in:
   myPOS configuration pack, `member_secret`, `owner_key`, emails. Keep `mode` = `test` at first.
4. **Emails**: create `concierge@completeperformance.mt` in hPanel → Emails (used as the sender).
5. **Cron job** (hPanel → Advanced → Cron Jobs), once a day at 06:00:
   `/usr/bin/php /home/<user>/domains/completeperformance.mt/public_html/api/cron/renew.php`
6. **myPOS**: in your store settings, ask myPOS to **enable card-token (recurring) payments**.
   Memberships renew with stored-card charges.
7. Test in `mode = test` with myPOS test cards, check emails and
   `https://www.completeperformance.mt/api/schedule?key=OWNER_KEY`, then set `mode` to `live`.

To update the site later, rebuild and upload `public_html/` again. `cp-private/` (settings and
all bookings and members) is never overwritten by an upload.

Never change `member_secret` after launch: it would invalidate every member and invite link.

### How the server works

```
public_html/api/          checkout (+ /api/pay for the app), notify, return, availability,
                          member (book, cancel, delete), invite, schedule (owner)
public_html/api/cron/     renew.php (daily), demo-member.php (App Review)
cp-private/data/          one JSON file per booking and per member, with file locks
```

The PHP server reads prices from `api/_lib/catalogue.json`, generated from
`lib/catalogue.mjs` on every build, so the website, the app and the server always agree.
The original Netlify functions are still in `netlify/` but are not used on Hostinger.

## iOS app

See `app/README.md` (build without a Mac via Codemagic) and `app/store/APP-STORE.md`
(listing, review notes, privacy answers, screenshots).

## Commands

```
npm ci
npm test                 # 18 tests: signing, pricing, notifications, members, renewals
npm run build:hostinger  # Hostinger upload in dist-hostinger/
npm run test:php         # 7 end-to-end tests of the PHP server (needs PHP and build:hostinger)
npm run build            # → dist/
npm start                # preview at http://localhost:8888 (in-memory storage)
npm run check:sandbox    # sends real signed requests to the myPOS sandbox
```

myPOS rejects `http://localhost` callbacks, so locally run with `SITE_URL=https://example.com`
to reach the sandbox card page. Payment notifications only arrive on a public deploy.
