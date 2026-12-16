"""Builds the Q1 2027 campaign files: self-check PDF, self-check post image, content calendar CSV.
Run from the repository root: python3 marketing/campaign-q1-2027/make_campaign_files.py
"""
import csv, sys
from pathlib import Path
from PIL import Image, ImageDraw
sys.path.insert(0, str(Path("marketing/linkedin-kit/scripts")))
import make_images as mi

OUT = Path("marketing/campaign-q1-2027")
QS = [
 "Is every sale, booking and payment recorded once, without anyone typing it into a second system?",
 "Can you see today's sales, bookings and cash position without asking anyone or opening a spreadsheet?",
 "Does month-end take less than one working day?",
 "Could the business run normally for two weeks if the person who knows the systems was away?",
 "Do you have a list of every software subscription you pay for, and who uses each one?",
 "Does every account (email, Microsoft 365, banking, booking system) use two-step sign-in?",
 "Is your data backed up automatically, and has someone tested a restore in the last 6 months?",
 "When someone leaves, is all their access removed on their last day?",
 "Is every enquiry logged in one place and answered within 24 hours?",
 "Do your tills, online shop or booking system, and stock levels update each other automatically?",
]

def wrap(d, text, f, w):
    lines, cur = [], ""
    for word in text.split():
        t = (cur + " " + word).strip()
        if d.textlength(t, font=f) <= w: cur = t
        else: lines.append(cur); cur = word
    return lines + [cur]

def pdf():
    W, H = 1240, 1754  # A4 at 150 dpi
    p1 = Image.new("RGB", (W, H), "white"); d = ImageDraw.Draw(p1)
    head = mi.gradient(W, 300); hd = ImageDraw.Draw(head)
    mi.draw_mark(hd, 90, 70, 50)
    hd.text((90, 150), "Systems self-check", font=mi.font("space-grotesk", 72, 700), fill=mi.WHITE)
    hd.text((90, 240), "10 questions. 3 minutes. See where your business loses time and money.", font=mi.font("inter", 28, 500), fill=mi.MUTED)
    p1.paste(head, (0, 0))
    y = 350
    d.text((90, y), "Tick yes or no for each question, then count your yes answers.", font=mi.font("inter", 28, 600), fill=(20, 30, 50)); y += 70
    qf = mi.font("inter", 27, 500); nf = mi.font("space-grotesk", 30, 700)
    for i, q in enumerate(QS, 1):
        d.text((90, y), f"{i}.", font=nf, fill=mi.NAVY_M)
        ls = wrap(d, q, qf, 780)
        for j, l in enumerate(ls): d.text((150, y + j * 38), l, font=qf, fill=(30, 40, 60))
        for k, lab in enumerate(["Yes", "No"]):
            bx = 980 + k * 120
            d.rectangle([bx, y + 4, bx + 30, y + 34], outline=mi.NAVY_M, width=3)
            d.text((bx + 40, y + 2), lab, font=qf, fill=(30, 40, 60))
        y += max(1, len(ls)) * 38 + 42
    d.text((90, H - 90), "northwestcomplete.com  ·  hello@northwestcomplete.com", font=mi.font("inter", 24, 500), fill=(110, 120, 140))
    p2 = Image.new("RGB", (W, H), "white"); d = ImageDraw.Draw(p2)
    p2.paste(mi.gradient(W, 120), (0, 0))
    d.text((90, 30), "Your score", font=mi.font("space-grotesk", 56, 700), fill=mi.WHITE)
    y = 200
    rows = [("9-10 yes", "Your systems are in good shape.", "Keep it that way: review subscriptions and test your backup every 6 months."),
            ("6-8 yes", "A few leaks are costing you hours each week.", "A free 20-minute call with Brían usually finds the biggest one."),
            ("0-5 yes", "Your systems are costing you time and money every day.", "Book a free 20-minute call, then a €1,000 systems audit for a full, fixed-price plan.")]
    for s, r, n in rows:
        d.rounded_rectangle([90, y, W - 90, y + 230], 24, fill=(238, 243, 250))
        d.text((130, y + 30), s, font=mi.font("space-grotesk", 44, 700), fill=mi.NAVY_M)
        d.text((130, y + 95), r, font=mi.font("inter", 30, 600), fill=(20, 30, 50))
        for j, l in enumerate(wrap(d, n, mi.font("inter", 27, 500), W - 260)):
            d.text((130, y + 145 + j * 36), l, font=mi.font("inter", 27, 500), fill=(60, 70, 90))
        y += 270
    y += 20
    d.text((90, y), "The €1,000 systems audit covers", font=mi.font("space-grotesk", 40, 700), fill=mi.NAVY_M); y += 70
    for item in ["Software and subscriptions: where you pay twice", "How your systems share information", "Equipment and network: computers, tills, door access, cameras",
                 "Security and backup", "Costs: what technology costs each month and where to save", "A plain-English action plan with a fixed price for each step"]:
        d.text((110, y), "•  " + item, font=mi.font("inter", 27, 500), fill=(30, 40, 60)); y += 46
    y += 40
    d.rounded_rectangle([90, y, W - 90, y + 170], 24, fill=mi.NAVY_M)
    d.text((130, y + 30), "Book a free 20-minute call", font=mi.font("space-grotesk", 42, 700), fill=mi.TEAL)
    d.text((130, y + 95), "Reply to the message this came with, or email hello@northwestcomplete.com", font=mi.font("inter", 27, 500), fill=mi.WHITE)
    d.text((90, H - 90), "Northwest Complete  ·  Founder-led. Fixed prices. Plain English.  ·  Malta and Ireland", font=mi.font("inter", 24, 500), fill=(110, 120, 140))
    p1.save(OUT / "systems-self-check.pdf", save_all=True, append_images=[p2], resolution=150)

def post_image():
    W, H = 1080, 1350
    img = mi.gradient(W, H); d = ImageDraw.Draw(img)
    mi.draw_mark(d, 90, 100, 60)
    d.text((90, 260), "FREE  ·  3 MINUTES", font=mi.font("inter", 34, 600), fill=mi.MUTED)
    y = 330
    for l in ["10-question", "systems"]: d.text((90, y), l, font=mi.font("space-grotesk", 110, 700), fill=mi.WHITE); y += 125
    mi.text_gradient(img, (90, y), "self-check", mi.font("space-grotesk", 110, 700)); d = ImageDraw.Draw(img); y += 190
    for l in ["See where your business loses", "time and money."]: d.text((90, y), l, font=mi.font("inter", 44, 500), fill=mi.WHITE); y += 60
    d.rounded_rectangle([90, 1060, 700, 1170], 55, fill=mi.TEAL)
    d.text((140, 1083), "Comment CHECK", font=mi.font("space-grotesk", 52, 700), fill=mi.NAVY_M)
    d.text((90, 1240), "northwestcomplete.com", font=mi.font("inter", 32, 500), fill=mi.MUTED)
    img.save(OUT / "p13-self-check.png", optimize=True)

def calendar():
    src = {r["post_id"]: r for r in csv.DictReader(open(OUT / "launch-content-calendar.csv", encoding="utf-8"))}
    def reuse(pid, date, day):
        r = dict(src[pid]); r["date"], r["day"] = date, day
        for k in ("linkedin_first_comment_link", "instagram_link_in_bio"):
            r[k] = r[k].replace("utm_medium=social&utm_campaign=launch", "utm_medium=company_page&utm_campaign=q1-2027")
        r["notes"] = (r["notes"] + " Post from the company page.").strip(); return r
    def new(pid, date, day, title, pillar, images, li, ig, notes=""):
        return {"date": date, "day": day, "post_id": pid, "title": title, "pillar": pillar, "images": images, "linkedin_caption": li,
                "linkedin_first_comment_link": f"https://northwestcomplete.com/?utm_source=linkedin&utm_medium=company_page&utm_campaign=q1-2027&utm_content={pid}",
                "instagram_caption": ig, "instagram_link_in_bio": "https://northwestcomplete.com/ig/", "notes": notes}
    check_li = ("How well do your systems really work together?\n\nWe've put together a free 10-question systems self-check. It takes 3 minutes and shows where your business loses time and money: "
                "re-typing, month-end, security, backup and more.\n\nComment CHECK and we'll send it to you.\n\n#DigitalTransformation #Malta #Ireland")
    check_ig = ("Free 10-question systems self-check. 3 minutes. See where your business loses time and money.\n\nComment CHECK or send us a DM and we'll send it over.\n\n"
                "#digitaltransformation #smallbusinessireland #smallbusinessmalta #maltabusiness #businessautomation")
    story_li = "[Waiting for details from Brían: what Northwest Complete delivered for Drumhierny Woodland Hideaway, with numbers, and client approval to share.]"
    rows = [reuse("p01-launch", "2027-01-05", "Tuesday"), reuse("p02-five-signs", "2027-01-06", "Wednesday"),
            new("p13-self-check", "2027-01-07", "Thursday", "Free 10-question systems self-check", "Conversion", "p13-self-check.png", check_li, check_ig,
                "DM systems-self-check.pdf to every commenter, then ask: what score did you get?"),
            reuse("p04-erp", "2027-01-12", "Tuesday"), reuse("p03-founder", "2027-01-13", "Wednesday"), reuse("p05-audit", "2027-01-14", "Thursday"),
            reuse("p06-jargon", "2027-01-19", "Tuesday"),
            new("p14-drumhierny", "2027-01-20", "Wednesday", "Client story: Drumhierny Woodland Hideaway", "Proof", "", story_li, story_li, "Do not post until the details are confirmed."),
            reuse("p07-myth", "2027-01-21", "Thursday"), reuse("p09-backup", "2027-01-26", "Tuesday"), reuse("p10-process", "2027-01-27", "Wednesday"), reuse("p11-partner", "2027-01-28", "Thursday")]
    with open(OUT / "content-calendar-q1-2027.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()), quoting=csv.QUOTE_ALL); w.writeheader(); w.writerows(rows)

if __name__ == "__main__":
    pdf(); post_image(); calendar(); print("ok")
