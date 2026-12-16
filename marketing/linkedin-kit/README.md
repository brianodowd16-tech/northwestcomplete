# LinkedIn company page kit

Images for setting up the Northwest Complete LinkedIn company page, Events and Newsletter.
The full setup guide (page copy, events calendar, newsletter plan, content calendar) is in the
"Northwest Complete LinkedIn Company Page Setup" doc.

| File | Use | Size |
| --- | --- | --- |
| `page-logo.png` | Company page logo | 1080 x 1080 |
| `page-cover.png` | Company page cover image | 1128 x 191 |
| `brian-profile-banner.png` | Brían's personal profile banner | 1584 x 396 |
| `newsletter-logo.png` | "Systems That Work Together" newsletter logo | 300 x 300 |
| `event-covers/event-cover-YYYY-MM-DD.png` | LinkedIn Event cover, one per monthly session (Jan-Jun 2027) | 1776 x 444 |

To change an event or add a new one, edit `EVENTS` in `scripts/make_images.py` and run
`python3 marketing/linkedin-kit/scripts/make_images.py` from the repository root (needs Pillow).
Fonts: Space Grotesk and Inter (SIL Open Font License), same as the website.
