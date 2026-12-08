import Link from "next/link";
import type { Product } from "@/data/products";
import { getCatalogItem } from "@/lib/catalog";
import { formatPrice } from "@/lib/site";
import { AddToCartButton } from "./AddToCartButton";
import { ProductBottle } from "./ProductBottle";

export function ProductCard({ product }: { product: Product }) {
  const item = getCatalogItem(product.id)!;
  return (
    <article className="group flex flex-col border border-navy-100 bg-white">
      <Link href={`/shop/${product.slug}`} className="grid aspect-[4/5] place-items-center bg-gradient-to-b from-navy-50 to-navy-100">
        <ProductBottle product={product} className="h-[78%] transition duration-500 group-hover:-translate-y-1" />
      </Link>
      <div className="flex flex-1 flex-col p-6">
        <p className="text-[0.65rem] font-semibold uppercase tracking-[0.3em] text-sea-600">{product.size}</p>
        <h3 className="mt-2 font-display text-2xl text-navy-900">
          <Link href={`/shop/${product.slug}`} className="hover:text-sea-700">{product.name}</Link>
        </h3>
        <p className="mt-2 flex-1 text-sm text-navy-600">{product.description}</p>
        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="font-display text-2xl text-navy-900">{formatPrice(product.price)}</span>
          <AddToCartButton item={item} label="Add" />
        </div>
      </div>
    </article>
  );
}
