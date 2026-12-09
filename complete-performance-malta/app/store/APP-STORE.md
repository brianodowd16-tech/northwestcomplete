# App Store submission — Complete Performance

Paste these into App Store Connect. Character limits are checked.

## App information

| Field | Value |
|---|---|
| Name (30) | Complete Performance |
| Subtitle (30) | Private car care in Malta |
| Bundle ID | `mt.completeperformance.app` |
| SKU | `cp-ios-001` |
| Primary category | Lifestyle |
| Secondary category | Utilities |
| Age rating | 4+ (answer "None" to every question) |
| Price | Free |
| Availability | Malta (add more countries only if you serve them) |
| Devices | iPhone only |
| Support URL | https://www.completeperformance.mt/ |
| Marketing URL | https://www.completeperformance.mt/ |
| Privacy Policy URL | https://www.completeperformance.mt/privacy/ |
| Copyright | 2026 Complete Performance Ltd |

## Version 1.0

**Promotional text (170)**
Your cars, handled. Memberships for one to four cars, with valets and diagnostics included every month. Invite a friend: half their first month.

**Description**
Complete Performance is private car care in Malta. Mechanical, tyres, remapping and detailing, under one membership.

MEMBERSHIPS
• Signature, Concierge or Complete, for one to four cars
• Included valets and diagnostics, renewed every month
• Annual billing: twelve months for the price of ten
• Cancel any time, in the app

YOUR CARD
• See what's left this month and book it in two taps
• Upcoming visits at a glance
• Invite a friend: half their first month, a full valet for you

SINGLE VISITS
• Servicing and repairs, diagnostics, tyres, ECU remapping, pre-VRT checks
• Mini valet, full valet, paint correction and ceramic
• Pick a drop-off day and pay securely by card with myPOS

No forms. No tracking. Your details stay with us.

**Keywords (100)**
valet,detailing,mechanic,tyres,remap,ceramic,car service,garage,Malta,Gozo,membership,concierge

**What's new**
First release.

## Screenshots

`store/screenshots-6.9/` — 1320 × 2868 px (iPhone 6.9"). App Store Connect scales them
for smaller iPhones. Upload in this order: membership, book sheet, card, card invite,
contact, services. They show demo data from a test-mode membership.

App icon: `store/app-icon-1024.png` (also built into the app).

## App Review information

**Sign-in required:** No. (The app has no login; members open their card from a private link.)

**Notes for review** — paste, after replacing the link:

> Complete Performance sells car care that is carried out in person at our workshop in Malta:
> valeting, servicing, tyres and remapping, as single visits or as a monthly membership that
> includes a number of these physical services.
>
> These are physical services consumed outside the app, so per App Review Guidelines 3.1.3(e)
> and 3.1.5(a) they are paid by card through our payment provider myPOS, opened in
> SFSafariViewController. No digital content or features are unlocked by payment.
>
> To see a membership without paying: open the My card tab, paste this demo membership link
> and tap Open:
> https://www.completeperformance.mt/member/?m=REPLACE_WITH_DEMO_LINK
> You can book included services, share an invite, cancel, and delete the account
> (My card → Delete account and data), which erases the membership and personal details.
>
> Payments are real card charges, so please use the demo membership rather than paying.

Create the demo link on the server once the site is live: run
`php ~/domains/completeperformance.mt/public_html/api/cron/demo-member.php`
(hPanel → Advanced → SSH access) and copy the link it prints.

**Contact:** your name, phone and email for Apple's reviewer.

## App Privacy (the "nutrition label")

Data used to track you: **No**.

Data linked to you (all for **App Functionality**, none for tracking):

| Category | Type | Why |
|---|---|---|
| Contact Info | Name, Email Address, Phone Number | myPOS passes them to us after payment, to run bookings and memberships |
| Financial Info | Payment Info | Card token and last 4 digits, to renew memberships (myPOS holds the card) |
| Purchases | Purchase History | Bookings and membership payments |

Not collected: location, contacts, identifiers, usage data, diagnostics.
This matches `ios/App/App/PrivacyInfo.xcprivacy`.

## Export compliance

Uses only standard HTTPS. `ITSAppUsesNonExemptEncryption = NO` is set, so no questions.
