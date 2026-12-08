import type { MetadataRoute } from "next";
import { boats } from "@/data/boats";
import { products } from "@/data/products";
import { MARKET_IDS, MARKETS } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return MARKET_IDS.flatMap((id) => {
    const m = MARKETS[id];
    const paths = [
      "",
      "/services",
      "/boats",
      "/boats/sell",
      "/about",
      "/contact",
      "/terms",
      "/privacy",
      ...boats.filter((b) => b.market === id).map((b) => `/boats/${b.slug}`),
      ...(m.shop ? ["/shop", ...products.map((p) => `/shop/${p.slug}`)] : []),
    ];
    return paths.map((p) => ({ url: `${m.url}${p}`, lastModified: new Date() }));
  });
}
