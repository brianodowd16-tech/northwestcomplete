import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { PageHeader } from "@/components/PageHeader";
import { getMarket, site } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact Northwest Yachting in Malta by WhatsApp, phone or email.",
};

export default async function ContactPage({ params }: { params: Promise<{ market: string }> }) {
  const m = getMarket((await params).market);
  const rows: [string, string, string, string | null][] = [
    ["whatsapp", "WhatsApp", site.phone, site.whatsapp],
    ["phone", "Phone", site.phone, `tel:${site.phone.replace(/[^+\d]/g, "")}`],
    ["mail", "Email", site.email, `mailto:${site.email}`],
    ["pin", "Area", `${m.region}, by appointment`, null],
  ];
  return (
    <>
      <PageHeader eyebrow="Contact" title={`Contact ${site.contactName}`} intro="Packages are booked and paid for online. For anything else, contact us directly." />
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <ul className="divide-y divide-navy-100 border-y border-navy-100">
          {rows.map(([icon, label, value, href]) => (
            <li key={label} className="flex items-center gap-5 py-6">
              <Icon name={icon} className="h-6 w-6 shrink-0 text-sea-600" />
              <span className="w-24 text-xs font-semibold uppercase tracking-[0.2em] text-navy-500">{label}</span>
              {href ? (
                <a href={href} className="font-display text-2xl text-navy-900 hover:text-sea-700" {...(href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {value}
                </a>
              ) : (
                <span className="font-display text-2xl text-navy-900">{value}</span>
              )}
            </li>
          ))}
        </ul>
        <Link href="/services" className="mt-12 inline-block bg-navy-950 px-8 py-4 text-xs font-semibold uppercase tracking-[0.25em] text-sea-200 hover:bg-navy-800">
          Book a package online
        </Link>
      </div>
    </>
  );
}
