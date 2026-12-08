import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddToCartButton } from "@/components/AddToCartButton";
import { Icon } from "@/components/Icon";
import { ProductBottle } from "@/components/ProductBottle";
import { getProduct, products } from "@/data/products";
import { getCatalogItem, SHIPPING } from "@/lib/catalog";
import { formatPrice, getMarket } from "@/lib/site";

type Params = Promise<{ market: string; slug: string }>;

export function generateStaticParams() {
  return products.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const product = getProduct((await params).slug);
  if (!product) return {};
  return { title: `${product.name} | Northwest Detailing`, description: product.description };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { market, slug } = await params;
  if (!getMarket(market).shop) notFound();
  const product = getProduct(slug);
  if (!product) notFound();
  const item = getCatalogItem(product.id)!;
  const others = products.filter((p) => p.id !== product.id).slice(0, 3);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    brand: { "@type": "Brand", name: "Northwest Detailing" },
    description: product.description,
    offers: {
      "@type": "Offer",
      priceCurrency: "EUR",
      price: (product.price / 100).toFixed(2),
      availability: product.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav className="text-sm text-navy-500">
        <Link href="/shop" className="hover:text-sea-700">Northwest Detailing</Link> / {product.name}
      </nav>
      <div className="mt-8 grid gap-12 lg:grid-cols-2">
        <div className="grid aspect-square place-items-center bg-gradient-to-b from-navy-50 to-navy-100">
          <ProductBottle product={product} className="h-[80%]" />
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-sea-600">Northwest Detailing · {product.size}</p>
          <h1 className="mt-3 font-display text-5xl text-navy-900">{product.name}</h1>
          <p className="mt-4 font-display text-3xl text-navy-900">{formatPrice(product.price)}</p>
          <p className="text-sm text-navy-500">Includes VAT</p>
          <p className="mt-6 text-lg text-navy-700">{product.description}</p>
          <ul className="mt-6 space-y-2">
            {product.details.map((d) => (
              <li key={d} className="flex gap-2 text-navy-700">
                <Icon name="check" className="h-5 w-5 shrink-0 text-sea-600" /> {d}
              </li>
            ))}
          </ul>
          <AddToCartButton item={item} withQuantity className="mt-8" />
          <div className="mt-10 border-t border-navy-100 pt-6">
            <h2 className="text-xs font-semibold uppercase tracking-[0.3em] text-navy-900">How to use</h2>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-navy-700">
              {product.usage.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ol>
          </div>
          <p className="mt-8 text-sm text-navy-500">
            Delivered across Malta and Gozo in 1–2 working days: {formatPrice(SHIPPING.standard)}, free over {formatPrice(SHIPPING.freeOver)}.
            Or have it brought to your yacht on our next visit.
          </p>
        </div>
      </div>
      <section className="mt-20">
        <h2 className="font-display text-3xl text-navy-900">Complete the system</h2>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          {others.map((p) => (
            <Link key={p.id} href={`/shop/${p.slug}`} className="group flex items-center gap-4 border border-navy-100 bg-white p-4">
              <ProductBottle product={p} className="h-24 w-20 shrink-0" />
              <span>
                <span className="block font-display text-xl text-navy-900 group-hover:text-sea-700">{p.name}</span>
                <span className="text-sm text-navy-500">{formatPrice(p.price)}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
