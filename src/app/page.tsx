import Image from "next/image";
import Link from "next/link";
import { Consultation } from "@/components/Consultation";
import { Icon } from "@/components/Icon";
import { JsonLd } from "@/components/JsonLd";
import { ProductCard } from "@/components/ProductCard";
import { assistantEnabled } from "@/lib/assistant";
import { BRANDS, MERCH, RANGE_COVERS, SITE_URL, STORE } from "@/lib/config";
import { RANGE_CATEGORIES } from "@/lib/content";
import { dbConfigured } from "@/lib/db";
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

      {/* Hero: one promise, one action */}
      <section className="hero">
        <div className="hero__grid">
          <div className="hero__copy">
            <h1>
              Fireplaces &amp; stoves, <span className="accent">chosen with care.</span>
            </h1>
            <p className="lead">Over 80 fires burning in our Carrick-on-Shannon showroom. Book a free visit and leave with the right fire for your home.</p>
            <div className="hero__actions">
              <Link href="/book" className="btn btn--primary">Book a free visit <Icon name="arrow" size={16} /></Link>
              <Link href="/shop" className="btn btn--outline-light">Shop offers</Link>
            </div>
            <p className="hero__proof"><span aria-hidden="true">★★★★★</span> Rated Excellent on Google · Family-run since {STORE.since}</p>
          </div>
          <div className="hero__media">
            <Image src={STORE.heroImage} alt="Gazco Studio gas fire set into a limestone chimney breast" fill priority sizes="(max-width: 900px) 100vw, 55vw" />
          </div>
        </div>
      </section>

      {/* Offers */}
      {featured.length > 0 && (
        <section className="section section--paper">
          <div className="wrap">
            <div className="head">
              <h2>Showroom offers</h2>
              <Link href="/shop" className="arrow-link">See all <Icon name="arrow" size={16} /></Link>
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

      {/* Guided advice for the undecided */}
      <section className="section section--night" id="consultation">
        <div className="wrap consult">
          <div className="consult__intro">
            <h2>Not sure what you need?</h2>
            <p className="lead">Answer five quick questions. We&apos;ll recommend the right fuel, size and flue, then book you in.</p>
          </div>
          <Consultation aiEnabled={assistantEnabled()} email={STORE.email} bookingEnabled={dbConfigured()} />
        </div>
      </section>

      {/* Close */}
      <section className="section">
        <div className="wrap split">
          <div className="split__media">
            <Image src={STORE.showroomImage} alt="The O'Dowd's showroom on Station Road, Carrick-on-Shannon" fill sizes="(max-width: 900px) 100vw, 50vw" />
          </div>
          <div>
            <blockquote className="quote">
              <p>“Great selection and lovely displays. Ian was so helpful and really knows the details.”</p>
              <footer><strong>Nicola</strong> · Google review</footer>
            </blockquote>
            <p className="muted" style={{ margin: "28px 0" }}>{a.street}, {a.town}, {a.county} {a.eircode}</p>
            <div className="hero__actions">
              <Link href="/book" className="btn btn--dark">Book a free visit <Icon name="arrow" size={16} /></Link>
              <a href={STORE.mapUrl} className="btn btn--outline" target="_blank" rel="noopener">Directions</a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
