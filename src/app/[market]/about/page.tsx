import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { PageHeader } from "@/components/PageHeader";
import { site, getMarket } from "@/lib/site";

export const metadata: Metadata = {
  title: "About Us",
  description: "About Northwest Yachting: yacht maintenance, detailing and brokerage in Malta and Gozo.",
};

const COPY = {
  mt: {
    title: "About Northwest Yachting",
    intro: `All-inclusive yacht care in Malta and Gozo, led by ${site.contactName}, with 20 years in the marine trade.`,
    body: [
      `${site.contactName} has worked in the marine trade for 20 years, across engineering, paint and gelcoat, fabrication, electrical and energy systems, detailing and brokerage. That range is what makes an all-inclusive package possible: one person who understands every part of the yacht plans the year's work.`,
      "Owners choose an annual package, and we take care of engineering, antifouling, paintwork and detailing at their berth in Malta or Gozo.",
      "We work by appointment, around your schedule and your guests, and keep a record of each yacht's systems and service history.",
      "We work in partnership with Mecca Marine and Granfort Yachts.",
    ],
    cards: [
      ["anchor", "At your berth", "We come to you, wherever your yacht is kept."],
      ["check", "Written quotes", "Larger projects are quoted in writing before work begins."],
      ["pin", "Malta & Gozo", "Grand Harbour, Msida, Portomaso, Manoel Island and Mġarr."],
    ],
    cta: "See packages",
  },
};

export default async function AboutPage({ params }: { params: Promise<{ market: string }> }) {
  const m = getMarket((await params).market);
  const c = COPY[m.id];
  return (
    <>
      <PageHeader eyebrow="About" title={c.title} intro={c.intro} />
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
        <div className="space-y-5 text-lg leading-relaxed text-slate-700">
          {c.body.map((p) => (
            <p key={p.slice(0, 20)}>{p}</p>
          ))}
        </div>
        <div className="mt-12 grid gap-5 sm:grid-cols-3">
          {c.cards.map(([icon, title, text]) => (
            <div key={title} className="rounded-xl border border-slate-200 bg-white p-5">
              <Icon name={icon} className="h-6 w-6 text-sea-600" />
              <p className="mt-3 font-semibold text-navy-900">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{text}</p>
            </div>
          ))}
        </div>
        <div className="mt-12 text-center">
          <Link href="/services" className="bg-navy-950 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-sea-200 hover:bg-navy-800">
            {c.cta}
          </Link>
        </div>
      </div>
    </>
  );
}
