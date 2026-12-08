import type { Metadata } from "next";
import Link from "next/link";
import { PackageCards } from "@/components/PackageCards";
import { PageHeader } from "@/components/PageHeader";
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
      <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
        <p className="text-navy-600">
          Need work outside a package?{" "}
          <Link href="/contact" className="font-semibold text-navy-900 underline decoration-sea-400 underline-offset-4">Ask for a quote</Link>.
        </p>
      </section>
    </>
  );
}
