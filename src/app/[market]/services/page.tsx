import type { Metadata } from "next";
import { Consultant } from "@/components/Consultant";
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
        intro={`Not sure which suits your yacht? Start with the five-question consultation below. ${site.contactName} then plans the year's work with you and carries it out at your berth.`}
      />
      <section className="mx-auto max-w-3xl px-4 pt-16 sm:px-6">
        <Consultant />
      </section>
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <PackageCards />
        <p className="mt-8 text-sm text-navy-500">
          Prices include VAT and are per foot of overall length. Parts are charged separately and agreed with you first.
          Anything beyond the package is quoted in writing before work starts.
        </p>
      </section>
    </>
  );
}
