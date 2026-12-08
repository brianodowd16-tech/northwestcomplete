import "server-only";
import { productTags, type ProductTag } from "./consultation";
import type { Product } from "./woo";

export type SuggestProduct = {
  id: number;
  slug: string;
  name: string;
  priceCents: number;
  regularPriceCents: number;
  image: string | null;
  maxQty: number;
  tags: ProductTag[];
};

const strip = (html: string) => html.replace(/<[^>]+>/g, " ");
/** Drops the shop-wide sentence many descriptions end with ("We stock and display… Gas and Electric Fires…"), which would otherwise tag every product. */
const own = (text: string) => text.split(/we stock and display/i)[0];

/** In-stock products the consultant can recommend, with tags for matching. */
export function toSuggestable(products: Product[]): SuggestProduct[] {
  return products
    .filter((p) => p.purchasable && p.inStock)
    .map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      priceCents: p.priceCents,
      regularPriceCents: p.regularPriceCents,
      image: p.images[0]?.src ?? null,
      maxQty: p.maxQty,
      tags: productTags(own(`${p.name} ${strip(p.shortDescription)} ${strip(p.description)}`)),
    }));
}
