import Image from "next/image";
import Link from "next/link";
import { partners } from "@/data/content";
import { site, type Market } from "@/lib/site";
import { Icon } from "./Icon";
import { PackageCards } from "./PackageCards";

const DISCIPLINES = [
  ["wrench", "Marine engineering", "Diesel and outboard servicing, diagnostics and repowers."],
  ["sparkle", "Paint & gelcoat", "Machine correction, gelcoat repair and antifouling."],
  ["bolt", "Fabrication & electrical", "Stainless and aluminium work, DC/AC systems and solar."],
  ["anchor", "Brokerage", "Buying and selling yachts, backed by an engineer's inspection."],
];

const STEPS = [
  ["Choose your package", "Pick Essential, Complete or Managed and enter your yacht's length. Pay securely online."],
  ["Brían plans the year", "A visit to your berth to inspect the yacht and agree the schedule around your plans."],
  ["We look after the rest", "Work is carried out at your berth and recorded in your yacht's service log."],
];

export function MaltaHome({ market }: { market: Market }) {
  return (
    <>
      <section className="relative overflow-hidden bg-navy-950 text-white">
        <Image src="/images/hero-yacht.webp" alt="" fill priority sizes="100vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950/95 via-navy-950/75 to-navy-950/20" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 py-28 sm:px-6 sm:py-40">
          <p className="text-xs font-semibold uppercase tracking-[0.4em] text-sea-300">
            Led by {site.contactName} · 20 years in the marine trade
          </p>
          <h1 className="mt-6 max-w-4xl font-display text-5xl leading-[1.05] sm:text-7xl">All-inclusive yacht care in {market.region}</h1>
          <p className="mt-6 max-w-2xl text-lg text-white/85">
            One annual package covers your yacht&apos;s engineering, antifouling, paintwork and detailing, carried out at your berth.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <a href="#packages" className="bg-sea-400 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-navy-950 transition hover:bg-sea-300">
              View packages
            </a>
            <a href={site.whatsapp} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 border border-white/40 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] transition hover:bg-white/10">
              <Icon name="whatsapp" className="h-4 w-4" /> WhatsApp {site.contactName}
            </a>
          </div>
        </div>
      </section>

      <section className="bg-white">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_2fr] lg:items-start">
          <div>
            <p className="font-display text-8xl leading-none text-navy-900">20</p>
            <p className="mt-2 text-xs font-semibold uppercase tracking-[0.3em] text-sea-600">Years of experience</p>
            <p className="mt-6 max-w-sm text-navy-600">
              {site.contactName} has spent 20 years working across the marine trade. Every package is planned and overseen by{" "}
              {site.contactName} personally.
            </p>
          </div>
          <ul className="grid gap-8 sm:grid-cols-2">
            {DISCIPLINES.map(([icon, title, text]) => (
              <li key={title} className="border-t border-navy-100 pt-5">
                <Icon name={icon} className="h-6 w-6 text-sea-600" />
                <p className="mt-3 font-display text-2xl text-navy-900">{title}</p>
                <p className="mt-1 text-sm text-navy-600">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="packages" className="mx-auto max-w-7xl scroll-mt-40 px-4 py-20 sm:px-6">
        <h2 className="font-display text-4xl text-navy-900 sm:text-5xl">Annual packages</h2>
        <p className="mt-3 max-w-2xl text-navy-600">
          Priced per foot of overall length, per year, VAT included. Enter your yacht&apos;s length to book.
        </p>
        <div className="mt-12">
          <PackageCards />
        </div>
      </section>

      <section className="bg-navy-950 py-20 text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="font-display text-4xl sm:text-5xl">How it works</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <p className="font-display text-5xl text-sea-300">{i + 1}</p>
                <p className="mt-4 font-display text-2xl">{title}</p>
                <p className="mt-2 text-white/70">{text}</p>
              </li>
            ))}
          </ol>
          <p className="mt-16 border-t border-white/10 pt-8 text-sm text-white/60">
            In partnership with {partners.map((p) => p.name).join(" and ")}.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 text-center sm:px-6">
        <p className="font-display text-3xl text-navy-900">Not sure which package suits your yacht?</p>
        <Link href="/contact" className="mt-6 inline-block border border-navy-900 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-navy-900 hover:bg-navy-900 hover:text-white">
          Ask {site.contactName}
        </Link>
      </section>
    </>
  );
}
