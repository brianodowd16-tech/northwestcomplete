import type { MetadataRoute } from "next";
import { MARKET_IDS, MARKETS } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return MARKET_IDS.flatMap((id) => {
    const m = MARKETS[id];
    const paths = [
      "",
      "/services",
      "/about",
      "/contact",
      "/terms",
      "/privacy",
    ];
    return paths.map((p) => ({ url: `${m.url}${p}`, lastModified: new Date() }));
  });
}
