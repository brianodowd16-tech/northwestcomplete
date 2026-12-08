import Image from "next/image";
import { site, type Market } from "@/lib/site";
import { Consultant } from "./Consultant";
import { PackageCards } from "./PackageCards";

const STEPS = [
  [`Tell ${site.contactName} about your yacht`, "Five questions, and a recommendation priced for her length."],
  ["Book online", "Confirm the package and pay securely by card."],
  ["We plan the year", `${site.contactName} visits your berth and agrees the schedule with you.`],
  ["We do the work", "Everything is carried out at your berth and recorded in your service log."],
];

export function MaltaHome({ market }: { market: Market }) {
  return (
    <>
      <section className="relative overflow-hidden bg-navy-950 text-white">
        <Image src="/images/hero-yacht.webp" alt="" fill priority sizes="100vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950/95 via-navy-950/75 to-navy-950/20" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_520px] lg:items-center lg:py-28">
          <div>
            <h1 className="font-display text-5xl leading-[1.05] sm:text-6xl">All-inclusive yacht care in {market.region}</h1>
            <p className="mt-6 max-w-xl text-lg text-white/85">
              Tell {site.contactName} about your yacht. Five short questions, and you&apos;ll have a recommendation and a price for the
              year, from someone with 20 years in the marine trade.
            </p>
          </div>
          <Consultant />
        </div>
      </section>

      <section id="packages" className="mx-auto max-w-7xl scroll-mt-40 px-4 py-20 sm:px-6">
        <h2 className="font-display text-4xl text-navy-900 sm:text-5xl">Or compare the packages</h2>
        <p className="mt-3 text-navy-600">Per foot of overall length, per year, VAT included.</p>
        <div className="mt-12">
          <PackageCards />
        </div>
      </section>

      <section className="bg-white py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <ol className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <p className="font-display text-5xl text-sea-600">{i + 1}</p>
                <p className="mt-3 font-display text-2xl text-navy-900">{title}</p>
                <p className="mt-2 text-navy-600">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}
