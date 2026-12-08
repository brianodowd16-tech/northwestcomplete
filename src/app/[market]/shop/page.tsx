import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { ProductCard } from "@/components/ProductCard";
import { products } from "@/data/products";
import { SHIPPING } from "@/lib/catalog";
import { formatPrice, getMarket } from "@/lib/site";

export const metadata: Metadata = {
  title: "Northwest Detailing",
  description: "Northwest Detailing: the professional yacht care system used by our own detailers, bottled for owners and crew. Delivered across Malta and Gozo.",
};

export default async function ShopPage({ params }: { params: Promise<{ market: string }> }) {
  const m = getMarket((await params).market);
  if (!m.shop) notFound();
  return (
    <>
      <PageHeader
        eyebrow="Northwest Detailing"
        title="The care system we use, bottled for you"
        intro={`Six products, numbered in the order our detailers use them. Developed for Mediterranean sun and salt. Delivered across Malta and Gozo, free over ${formatPrice(SHIPPING.freeOver)}.`}
      />
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
        <p className="mt-12 text-center text-sm text-navy-500">
          Crew and management companies: ask about trade supply and refill sizes.
        </p>
      </section>
    </>
  );
}
