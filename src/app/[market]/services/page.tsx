import type { Metadata } from "next";
import Link from "next/link";
import { PackageCards } from "@/components/PackageCards";
import { PageHeader } from "@/components/PageHeader";
import { serviceCopy } from "@/data/content";
import { services } from "@/data/services";
import { site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Annual Packages",
  description: "All-inclusive annual yacht care packages in Malta and Gozo, priced per foot of overall length.",
};

export default function PackagesPage() {
  return (
    <>
      <PageHeader
        eyebrow="Annual packages"
        title="One annual price for the care of your yacht"
        intro={`Choose a package, enter your yacht's length and book online. ${site.contactName} then plans the year's work with you and carries it out at your berth.`}
      />
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <PackageCards />
        <p className="mt-8 text-sm text-navy-500">
          Prices include VAT and are per foot of overall length. Parts are charged separately and agreed with you first.
          Anything beyond the package is quoted in writing before work starts.
        </p>
      </section>
      <section className="bg-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="font-display text-4xl text-navy-900">Also available within your package</h2>
          <p className="mt-3 max-w-2xl text-navy-600">
            Package clients can add any of the following, quoted for their yacht.
          </p>
          <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((s) => {
              const copy = serviceCopy("mt", s);
              return (
                <li key={s.slug}>
                  <p className="font-display text-2xl text-navy-900">{copy.name}</p>
                  <p className="mt-1 text-sm text-navy-600">{copy.short}</p>
                </li>
              );
            })}
          </ul>
          <Link href="/contact?type=quote" className="mt-10 inline-block border border-navy-900 px-6 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-navy-900 hover:bg-navy-900 hover:text-white">
            Ask for a quote
          </Link>
        </div>
      </section>
    </>
  );
}
