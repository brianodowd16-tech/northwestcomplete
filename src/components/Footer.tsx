import Link from "next/link";
import { site, type Market } from "@/lib/site";
import { Wordmark } from "./Header";
import { Icon } from "./Icon";

export function Footer({ market }: { market: Market }) {
  return (
    <footer className="mt-auto bg-navy-950 text-white/75">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-[1fr_auto] md:items-start">
        <div>
          <div className="inline-block">
            <Wordmark market={market} light />
          </div>
          <p className="mt-6 max-w-sm text-sm">
            {market.tagline}. Led by {site.contactName}, with 20 years in the marine trade.
          </p>
        </div>
        <ul className="space-y-3 text-sm">
          <li className="flex gap-3">
            <Icon name="whatsapp" className="h-5 w-5 shrink-0 text-sea-300" />
            <a href={site.whatsapp} target="_blank" rel="noopener noreferrer" className="hover:text-sea-300">
              {site.contactName} · {site.phone}
            </a>
          </li>
          <li className="flex gap-3">
            <Icon name="mail" className="h-5 w-5 shrink-0 text-sea-300" />
            <a href={`mailto:${site.email}`} className="hover:text-sea-300">{site.email}</a>
          </li>
          <li className="flex gap-3">
            <Icon name="pin" className="h-5 w-5 shrink-0 text-sea-300" />
            {market.region}, by appointment
          </li>
        </ul>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            © {new Date().getFullYear()} {site.legal.company || market.name}
            {site.legal.registration && ` · Company reg. ${site.legal.registration}`}
            {site.legal.vat && ` · VAT ${site.legal.vat}`}
            {site.legal.address && ` · ${site.legal.address}`}
          </p>
          <div className="flex gap-6">
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <span>Payments by myPOS</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
