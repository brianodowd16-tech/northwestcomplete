"""Builds the LinkedIn Event covers (1776 x 444) and the newsletter logo (300 x 300).

Run from the repository root:  python3 marketing/linkedin-kit/scripts/make_images.py
Needs Pillow. To add an event, add a row to EVENTS and run again.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

KIT = Path(__file__).resolve().parent.parent
FONTS = KIT / "fonts"
OUT_EVENTS = KIT / "event-covers"

NAVY_L = (16, 52, 92)
NAVY_M = (10, 31, 68)
NAVY_R = (23, 63, 91)
TEAL = (94, 234, 212)
SKY = (68, 203, 237)
WHITE = (255, 255, 255)
MUTED = (178, 196, 222)

EVENTS = [
    ("2027-01-28", "Thu 28 Jan 2027", "Stop typing the same thing twice.",
     "Connecting bookings, payments and Xero for hotels and restaurants"),
    ("2027-02-25", "Thu 25 Feb 2027", "Month-end in a morning.",
     "Automating Xero for your clients: for accountants and bookkeepers"),
    ("2027-03-25", "Thu 25 Mar 2027", "If your main computer failed tomorrow.",
     "Microsoft 365 security and backup, in plain English"),
    ("2027-04-29", "Thu 29 Apr 2027", "Never miss an enquiry.",
     "Online booking and CRM for hotels, clinics and venues"),
    ("2027-05-27", "Thu 27 May 2027", "Stop paying twice for software.",
     "A live systems and subscriptions check for business owners"),
    ("2027-06-24", "Thu 24 Jun 2027", "Ready for the season.",
     "Tills, stock and door access that work together"),
]


def font(name, size, weight):
    f = ImageFont.truetype(str(FONTS / f"{name}.ttf"), size)
    try:
        f.set_variation_by_axes([weight])
    except Exception:
        pass
    return f


def gradient(w, h):
    img = Image.new("RGB", (w, h))
    px = img.load()
    stops = [(0.0, NAVY_L), (0.5, NAVY_M), (1.0, NAVY_R)]
    for x in range(w):
        t = x / (w - 1)
        for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0)
                col = tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
                break
        for y in range(h):
            px[x, y] = col
    return img


def draw_mark(d, x, y, s):
    """The NW mark: solid white N, outlined teal W, scaled to height s."""
    k = s / 300.0
    n = [(0, 0), (100, 0), (250, 230), (250, 300), (220, 300), (100, 115), (100, 300), (0, 300)]
    d.polygon([(x + px * k, y + py * k) for px, py in n], fill=WHITE)
    w = [(180, 0), (330, 0), (370, 165), (420, 0), (550, 0), (600, 165), (640, 0), (790, 0),
         (705, 300), (560, 300), (485, 75), (410, 300), (265, 300)]
    d.line([(x + px * k, y + py * k) for px, py in w + [w[0]]], fill=TEAL,
           width=max(3, round(34 * k)), joint="curve")


def text_gradient(img, xy, text, f):
    """Teal-to-sky gradient text, as on the company banner."""
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).text(xy, text, font=f, fill=255)
    box = mask.getbbox()
    grad = Image.new("RGB", img.size, TEAL)
    gd = ImageDraw.Draw(grad)
    if box:
        x0, _, x1, _ = box
        for x in range(x0, x1 + 1):
            k = (x - x0) / max(1, x1 - x0)
            gd.line([(x, 0), (x, img.size[1])],
                    fill=tuple(round(a + (b - a) * k) for a, b in zip(TEAL, SKY)))
    img.paste(grad, (0, 0), mask)


def fit(text, name, weight, start, max_w):
    size = start
    while size > 20:
        f = font(name, size, weight)
        if f.getlength(text) <= max_w:
            return f
        size -= 2
    return font(name, size, weight)


def event_cover(date_id, when, title, subtitle):
    W, H = 1776, 444
    img = gradient(W, H)
    d = ImageDraw.Draw(img)
    # Keep everything inside a centred safe area: LinkedIn crops the sides on mobile.
    left, right = 230, W - 230
    draw_mark(d, left, 70, 52)
    eyebrow = f"FREE ONLINE SESSION  ·  {when.upper()}  ·  10:00 MALTA / 09:00 IRELAND"
    d.text((left + 52 * 790 // 300 + 30, 82), eyebrow, font=font("inter", 24, 600), fill=MUTED)
    tf = fit(title, "space-grotesk", 700, 92, right - left)
    text_gradient(img, (left, 150), title, tf)
    d = ImageDraw.Draw(img)
    sf = fit(subtitle, "inter", 500, 38, right - left)
    d.text((left, 285), subtitle, font=sf, fill=WHITE)
    d.text((left, 345), "With Brían O'Dowd, Founder & CEO  ·  northwestcomplete.com",
           font=font("inter", 26, 500), fill=MUTED)
    OUT_EVENTS.mkdir(exist_ok=True)
    out = OUT_EVENTS / f"event-cover-{date_id}.png"
    img.save(out, optimize=True)
    return out


def newsletter_logo():
    S = 300
    img = gradient(S, S)
    d = ImageDraw.Draw(img)
    draw_mark(d, 30, 34, 44)
    f = font("space-grotesk", 46, 700)
    y = 112
    for i, word in enumerate(["Systems", "That Work", "Together"]):
        if i == 2:
            text_gradient(img, (30, y), word, f)
            d = ImageDraw.Draw(img)
        else:
            d.text((30, y), word, font=f, fill=WHITE)
        y += 52
    out = KIT / "newsletter-logo.png"
    img.save(out, optimize=True)
    return out


if __name__ == "__main__":
    for e in EVENTS:
        print(event_cover(*e))
    print(newsletter_logo())
