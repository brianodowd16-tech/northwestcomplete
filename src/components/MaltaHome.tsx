import Image from "next/image";
import { site, type Market } from "@/lib/site";
import { PackageCards } from "./PackageCards";

const STEPS = [
  ["Book online", "Choose a package, enter your yacht's length and pay securely."],
  ["We plan the year", `${site.contactName} visits your berth and agrees the schedule with you.`],
  ["We do the work", "Everything is carried out at your berth and recorded in your service log."],
];

export function MaltaHome({ market }: { market: Market }) {
  return (
    <>
      <section className="relative overflow-hidden bg-navy-950 text-white">
        <Image src="/images/hero-yacht.webp" alt="" fill priority sizes="100vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950/95 via-navy-950/75 to-navy-950/20" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 py-28 sm:px-6 sm:py-40">
          <h1 className="max-w-4xl font-display text-5xl leading-[1.05] sm:text-7xl">All-inclusive yacht care in {market.region}</h1>
          <p className="mt-6 max-w-2xl text-lg text-white/85">
            One annual price for engineering, antifouling, paintwork and detailing. Led by {site.contactName}, with 20 years in
            the marine trade.
          </p>
          <a href="#packages" className="mt-10 inline-block bg-sea-400 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-navy-950 transition hover:bg-sea-300">
            See packages and prices
          </a>
        </div>
      </section>

      <section id="packages" className="mx-auto max-w-7xl scroll-mt-40 px-4 py-20 sm:px-6">
        <h2 className="font-display text-4xl text-navy-900 sm:text-5xl">Annual packages</h2>
        <p className="mt-3 text-navy-600">Per foot of overall length, per year, VAT included.</p>
        <div className="mt-12">
          <PackageCards />
        </div>
      </section>

      <section className="bg-white py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <ol className="grid gap-10 md:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <p className="font-display text-5xl text-sea-600">{i + 1}</p>
                <p className="mt-3 font-display text-2xl text-navy-900">{title}</p>
                <p className="mt-2 text-navy-600">{text}</p>
              </li>
            ))}
          </ol>
          <p className="mt-16 text-navy-600">
            Questions first?{" "}
            <a href={site.whatsapp} target="_blank" rel="noopener noreferrer" className="font-semibold text-navy-900 underline decoration-sea-400 underline-offset-4">
              WhatsApp {site.contactName} on {site.phone}
            </a>
          </p>
        </div>
      </section>
    </>
  );
}
