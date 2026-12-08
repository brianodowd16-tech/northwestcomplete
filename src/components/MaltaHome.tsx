import Image from "next/image";
import Link from "next/link";
import { partners, serviceCopy } from "@/data/content";
import { boats } from "@/data/boats";
import { products } from "@/data/products";
import { services } from "@/data/services";
import { getCatalogItem } from "@/lib/catalog";
import { formatPrice, site, type Market } from "@/lib/site";
import { AddToCartButton } from "./AddToCartButton";
import { Icon } from "./Icon";
import { ProductCard } from "./ProductCard";

/** The services clients book most, shown with a price and a Book button on the home page. */
const POPULAR = ["polish-full", "polish-wash-wax", "grp-antifoul", "clean-full", "mech-inboard-service", "elec-survey"];

const TRUST = [
  ["anchor", "Work carried out at your berth"],
  ["check", "Published prices, VAT included"],
  ["shield", "Secure card payment by myPOS"],
  ["whatsapp", `Personally led by ${site.contactName}`],
];

export function fromPrice(s: (typeof services)[number]) {
  if (s.options.length === 0) return "Commission on sale";
  const o = s.options.reduce((a, b) => (b.price < a.price ? b : a));
  return `From ${formatPrice(o.price)}${o.unit === "per-foot" ? " per ft" : ""}`;
}

export function MaltaHome({ market }: { market: Market }) {
  const popular = POPULAR.map((id) => getCatalogItem(id)).filter((i) => i !== undefined);
  const listings = boats.filter((b) => b.market === market.id && b.status === "For Sale").slice(0, 2);

  return (
    <>
      <section className="relative overflow-hidden bg-navy-950 text-white">
        <Image src="/images/hero-yacht.webp" alt="" fill priority sizes="100vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950/95 via-navy-950/70 to-navy-950/10" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 py-28 sm:px-6 sm:py-44">
          <p className="text-xs font-semibold uppercase tracking-[0.4em] text-sea-300">Northwest Yachting · Malta & Gozo</p>
          <h1 className="mt-6 max-w-4xl font-display text-6xl leading-[1.02] sm:text-8xl">
            Your yacht, <em className="text-sea-300">immaculate.</em>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-white/85">
            Paint correction, antifouling, engineering and detailing for discerning owners in Malta and Gozo, carried out at your berth.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#book" className="bg-sea-400 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-navy-950 transition hover:bg-sea-300">
              Book a service
            </a>
            <a href={site.whatsapp} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 border border-white/40 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] transition hover:bg-white/10">
              <Icon name="whatsapp" className="h-5 w-5" /> WhatsApp {site.contactName}
            </a>
          </div>
        </div>
      </section>

      <section className="border-b border-navy-100 bg-white">
        <ul className="mx-auto grid max-w-7xl grid-cols-2 gap-4 px-4 py-6 text-sm text-navy-700 sm:px-6 lg:grid-cols-4">
          {TRUST.map(([icon, text]) => (
            <li key={text} className="flex items-center gap-3">
              <Icon name={icon} className="h-5 w-5 shrink-0 text-sea-600" /> {text}
            </li>
          ))}
        </ul>
      </section>

      <section id="book" className="mx-auto max-w-7xl scroll-mt-40 px-4 py-20 sm:px-6">
        <h2 className="font-display text-4xl text-navy-900 sm:text-5xl">Signature services</h2>
        <p className="mt-3 text-navy-600">Prices include VAT. Per-foot prices use your yacht&apos;s length; enter it when you book.</p>
        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {popular.map((item) => (
            <div key={item.id} className="flex flex-col border border-navy-100 bg-white p-6">
              <h3 className="font-display text-2xl text-navy-900">{item.name.split(": ")[1] ?? item.name}</h3>
              <p className="mt-1 flex-1 text-sm text-navy-600">{item.description}</p>
              <p className="mt-4 font-display text-3xl text-navy-900">
                {formatPrice(item.price)}
                <span className="text-base text-navy-500">{item.unit === "per-foot" ? " per ft" : ""}</span>
              </p>
              <AddToCartButton item={item} label="Book now" className="mt-4" />
            </div>
          ))}
        </div>
        <Link href="/services" className="mt-10 inline-block font-semibold text-navy-900 underline decoration-sea-400 underline-offset-8">
          See all services and prices
        </Link>
      </section>

      <section className="bg-white py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-4xl text-navy-900 sm:text-5xl">Northwest Detailing</h2>
              <p className="mt-3 max-w-xl text-navy-600">The products our own detailers use, numbered in order. Free delivery in Malta & Gozo over €100.</p>
            </div>
            <Link href="/shop" className="font-semibold text-navy-900 underline decoration-sea-400 underline-offset-8">Shop all</Link>
          </div>
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.slice(0, 3).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-display text-4xl text-navy-900 sm:text-5xl">Every service</h2>
          <Link href="/services" className="font-semibold text-navy-900 underline decoration-sea-400 underline-offset-8">All services</Link>
        </div>
        <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((s) => {
            const copy = serviceCopy(market.id, s);
            return (
              <Link key={s.slug} href={`/services/${s.slug}`} className="group flex gap-4">
                <span className="grid h-12 w-12 shrink-0 place-items-center bg-navy-950 text-sea-300">
                  <Icon name={s.icon} className="h-6 w-6" />
                </span>
                <span>
                  <span className="block font-display text-2xl text-navy-900 group-hover:text-sea-700">{copy.name}</span>
                  <span className="mt-1 block text-sm font-semibold text-sea-700">{fromPrice(s)}</span>
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {listings.length > 0 && (
        <section className="bg-navy-950 py-20 text-white">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 className="font-display text-4xl sm:text-5xl">Yachts for sale</h2>
              <Link href="/boats/sell" className="font-semibold underline decoration-sea-400 underline-offset-8">Sell your yacht with us</Link>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-2">
              {listings.map((b) => (
                <Link key={b.slug} href={`/boats/${b.slug}`} className="group flex items-center justify-between gap-6 border border-white/15 p-6 hover:border-sea-400">
                  <span>
                    <span className="block font-display text-2xl group-hover:text-sea-300">{b.year} {b.title}</span>
                    <span className="text-sm text-white/60">{b.location}</span>
                  </span>
                  <span className="font-display text-2xl text-sea-300">{formatPrice(b.price)}</span>
                </Link>
              ))}
            </div>
            <p className="mt-10 text-sm text-white/60">In partnership with {partners.map((p) => p.name).join(" and ")}.</p>
          </div>
        </section>
      )}
    </>
  );
}
