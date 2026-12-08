import { packages } from "@/data/packages";
import { getCatalogItem } from "@/lib/catalog";
import { formatPrice } from "@/lib/site";
import { AddToCartButton } from "./AddToCartButton";
import { Icon } from "./Icon";

/** The three annual packages side by side, each bookable by yacht length. */
export function PackageCards() {
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {packages.map((p) => {
        const item = getCatalogItem(p.id)!;
        return (
          <article
            key={p.id}
            className={`flex flex-col border p-8 ${p.featured ? "border-navy-950 bg-navy-950 text-white" : "border-navy-100 bg-white text-navy-900"}`}
          >
            <p className={`text-xs font-semibold uppercase tracking-[0.3em] ${p.featured ? "text-sea-300" : "text-sea-600"}`}>
              {p.featured ? "Most chosen" : "Annual package"}
            </p>
            <h3 className="mt-3 font-display text-4xl">{p.name}</h3>
            <p className={`mt-2 text-sm ${p.featured ? "text-white/75" : "text-navy-600"}`}>{p.summary}</p>
            <p className="mt-6 font-display text-5xl">
              {formatPrice(p.pricePerFoot)}
              <span className={`text-base ${p.featured ? "text-white/60" : "text-navy-500"}`}> per ft, per year</span>
            </p>
            <p className={`mt-1 text-xs ${p.featured ? "text-white/60" : "text-navy-500"}`}>
              A 40 ft yacht: {formatPrice(p.pricePerFoot * 40)} a year, VAT included
            </p>
            <ul className="mt-6 flex-1 space-y-3 text-sm">
              {p.includes.map((line) => (
                <li key={line} className="flex gap-3">
                  <Icon name="check" className={`h-5 w-5 shrink-0 ${p.featured ? "text-sea-300" : "text-sea-600"}`} />
                  {line}
                </li>
              ))}
            </ul>
            <div className={p.featured ? "mt-8 [&_button]:bg-sea-400 [&_button]:text-navy-950 [&_input]:border-white/40 [&_input]:text-white [&_span]:text-white/60" : "mt-8"}>
              <AddToCartButton item={item} label="Book this package" />
            </div>
          </article>
        );
      })}
    </div>
  );
}
