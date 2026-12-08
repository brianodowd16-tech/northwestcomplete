/** Contact details shared by both sites. */
export const site = {
  email: "brian@northwestboatmaintenance.com",
  phone: "+353 86 452 3131",
  contactName: "Brían",
  /** WhatsApp click-to-chat link (number in international format, digits only). */
  whatsapp: "https://wa.me/353864523131",
  currency: "eur",
  /** Registered company details, shown in the footer. Fill in before launch (EU e-commerce rules require them). */
  legal: {
    company: "",
    registration: "",
    vat: "",
    address: "",
  },
};

export type MarketId = "mt";

export type Market = {
  id: MarketId;
  /** Brand shown on this site. */
  name: string;
  domain: string;
  url: string;
  tagline: string;
  region: string;
  areas: string[];
  /** Countries for structured data. */
  countries: string[];
  /** Delivery/checkout countries offered (codes from lib/catalog COUNTRIES). */
  checkoutCountries: "MT"[];
  /** Logo image, or null to use the typographic wordmark. */
  logo: { src: string; width: number; height: number } | null;
  /** Online shop for parts and care products. */
  shop: boolean;
  /** Luxury presentation: "from" prices and proposals instead of add-to-basket for standard services. */
  luxury: boolean;
};

export const MARKETS: Record<MarketId, Market> = {
  mt: {
    id: "mt",
    name: "Northwest Yachting",
    domain: "northwestboatmaintenance.com",
    url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://northwestboatmaintenance.com",
    tagline: "Yacht maintenance, detailing and brokerage in Malta",
    region: "Malta & Gozo",
    areas: ["Grand Harbour", "Valletta", "Birgu", "Msida", "Portomaso", "Manoel Island", "Mġarr, Gozo"],
    countries: ["Malta"],
    checkoutCountries: ["MT"],
    logo: null,
    shop: true,
    luxury: true,
  },
};

export const MARKET_IDS = Object.keys(MARKETS) as MarketId[];

export function getMarket(id: string | undefined | null): Market {
  return MARKETS[(id as MarketId) in MARKETS ? (id as MarketId) : "mt"];
}

/** Which site a request is for. Only Malta is served. */
export function marketFromHost(): MarketId {
  return "mt";
}

export function formatPrice(cents: number) {
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
