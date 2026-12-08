import Image from "next/image";
import Link from "next/link";
import { Consultation } from "@/components/Consultation";
import { Icon } from "@/components/Icon";
import { JsonLd } from "@/components/JsonLd";
import { ProductCard } from "@/components/ProductCard";
import { assistantEnabled } from "@/lib/assistant";
import { BRANDS, FEATURES, MERCH, RANGE_COVERS, SITE_URL, STORE } from "@/lib/config";
import { RANGE_CATEGORIES } from "@/lib/content";
import { dbConfigured } from "@/lib/db";
import { toSuggestable } from "@/lib/suggest";
import { getProducts } from "@/lib/woo";

export const revalidate = 300;

const FEATURED_RANGES = ["stoves", "fireplaces", "gas-fires", "electric-fires"];

export default async function Home() {
  const products = await getProducts().catch(() => []);
  const featured = products
    .filter((p) => p.purchasable && p.inStock && p.priceCents > MERCH.featuredMinCents)
    .sort((a, b) => b.priceCents - a.priceCents)
    .slice(0, MERCH.featuredCount);
  const a = STORE.address;
  const covered = RANGE_CATEGORIES.filter((c) => FEATURED_RANGES.includes(c.slug));

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "HomeAndConstructionBusiness",
          name: STORE.name,
          url: SITE_URL,
          email: STORE.email,
          foundingDate: String(STORE.since),
          image: STORE.showroomImage,
          logo: STORE.logo,
          brand: BRANDS.map((name) => ({ "@type": "Brand", name })),
          address: { "@type": "PostalAddress", streetAddress: a.street, addressLocality: a.town, addressRegion: a.county, postalCode: a.eircode, addressCountry: a.country },
        }}
      />

      {/* Hero: the sales consultant is the front door */}
      <section className="hero hero--consult" id="consultant">
        <div className="wrap consult">
          <div className="consult__intro">
            <h1>
              Let&apos;s find the fire <span className="accent">your home deserves.</span>
            </h1>
            <p className="lead">Tell us a little about your home and our specialists will recommend the right fire, with honest advice on fuel, flue and size. It takes about a minute.</p>
            <ul>
              <li><Icon name="check" /> Sized to your room, and to your chimney (or the lack of one)</li>
              <li><Icon name="check" /> Recommended from pieces ready for you now</li>
              <li><Icon name="check" /> Ordered online, collected from Carrick-on-Shannon</li>
            </ul>
            <p className="hero__proof"><span aria-hidden="true">★★★★★</span> Rated Excellent on Google · Family-run since {STORE.since}</p>
          </div>
          {FEATURES.consultation ? (
            <Consultation aiEnabled={assistantEnabled()} email={STORE.email} bookingEnabled={FEATURES.bookings && dbConfigured()} products={toSuggestable(products)} />
          ) : (
            <div className="hero__media" style={{ minHeight: 420, borderRadius: "var(--radius-lg)", overflow: "hidden" }}>
              <Image src={STORE.heroImage} alt="" fill priority sizes="50vw" />
            </div>
          )}
        </div>
      </section>

      {/* Offers */}
      {featured.length > 0 && (
        <section className="section section--paper">
          <div className="wrap">
            <div className="head">
              <h2>Available now</h2>
              <Link href="/shop" className="arrow-link">View all <Icon name="arrow" size={16} /></Link>
            </div>
            <div className="grid grid--4">
              {featured.map((p, i) => <ProductCard key={p.id} product={p} priority={i < 2} />)}
            </div>
          </div>
        </section>
      )}

      {/* Categories */}
      <section className="section">
        <div className="wrap">
          <div className="head">
            <h2>Shop by category</h2>
            <Link href="/range" className="arrow-link">All categories <Icon name="arrow" size={16} /></Link>
          </div>
          <div className="range-grid">
            {covered.map((c) => (
              <Link key={c.slug} href={`/range/${c.slug}`} className="range-tile">
                <Image src={RANGE_COVERS[c.slug]} alt="" fill sizes="(max-width: 560px) 100vw, (max-width: 1020px) 50vw, 25vw" />
                <span className="range-tile__label"><strong>{c.name}</strong></span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Close */}
      <section className="section section--paper">
        <div className="wrap split">
          <div className="split__media">
            <Image src={STORE.showroomImage} alt="The O'Dowd's showroom on Station Road, Carrick-on-Shannon" fill sizes="(max-width: 900px) 100vw, 50vw" />
          </div>
          <div>
            <blockquote className="quote">
              <p>“Great selection and lovely displays. Ian was so helpful and really knows the details.”</p>
              <footer><strong>Nicola</strong> · Google review</footer>
            </blockquote>
            <p className="muted" style={{ margin: "28px 0" }}>Order online, pay securely by card, and collect from {a.street}, {a.town}.</p>
            <div className="hero__actions">
              <Link href="/#consultant" className="btn btn--dark">Begin your consultation <Icon name="arrow" size={16} /></Link>
              <Link href="/shop" className="btn btn--outline">Available now</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
