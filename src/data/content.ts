import type { MarketId } from "@/lib/site";
import type { Service } from "./services";

type Copy = { name: string; short: string; intro: string };

/** Client-facing wording for each service (services.ts holds the base data and booking options). */
const malta: Record<string, Copy> = {
  "mechanical-services": {
    name: "Engineering & Maintenance",
    short: "Scheduled servicing, diagnostics and repairs for inboard diesels, sterndrives and outboards.",
    intro:
      "Scheduled servicing, diagnostics and repairs for inboard diesels, sterndrives and outboards, carried out at your berth in Malta or Gozo. Every visit is recorded in a service log for your yacht.",
  },
  "machine-polishing": {
    name: "Paint & Gelcoat Correction",
    short: "Machine correction that removes oxidation and swirl marks, then seals the finish.",
    intro:
      "Machine correction removes oxidation and swirl marks from gelcoat and paint. The finish is then sealed against UV and salt. Choose the full hull, topsides or bottomsides, priced per foot.",
  },
  "fiberglass-restoration": {
    name: "Hull, Gelcoat & Antifouling",
    short: "Gelcoat repairs, osmosis treatment and antifouling at haul-out.",
    intro:
      "Colour-matched gelcoat repairs, osmosis treatment and structural GRP work, plus antifouling at haul-out using a system suited to Maltese waters.",
  },
  "boat-brokerage": {
    name: "Brokerage & Acquisition",
    short: "Sale and purchase of motor yachts, with an engineering inspection on every yacht we present.",
    intro:
      "We represent owners selling their yachts and buyers looking for one. Every yacht we present is inspected by our engineers, and we manage viewings, sea trials, survey and handover.",
  },
  "electrical-fit-out": {
    name: "Electrical & Navigation Systems",
    short: "DC and AC systems, navigation electronics and shore power, installed and documented.",
    intro:
      "Design and installation of DC and AC systems, navigation electronics and shore power. Every installation comes with wiring diagrams and documentation.",
  },
  "solar-battery-systems": {
    name: "Energy & Lithium Systems",
    short: "Solar, lithium batteries and inverters sized to how you use your yacht.",
    intro:
      "Solar arrays, lithium battery banks and inverters, sized to your yacht and the way you cruise, so you can spend longer at anchor without running the generator.",
  },
  "deep-cleaning": {
    name: "Detailing & Interior Care",
    short: "Interior and exterior detailing, as a one-off visit or a regular schedule.",
    intro:
      "Detailing of teak, stainless, upholstery and glass, inside and out. Book a single visit before guests arrive, or a regular schedule through the season.",
  },
  welding: {
    name: "Stainless & Aluminium Fabrication",
    short: "Rails, arches, davits and fittings in 316 stainless and aluminium, made to measure.",
    intro:
      "Made-to-measure 316 stainless and aluminium work: pulpits, radar and solar arches, davits, bimini frames and brackets, polished to finish.",
  },
  "engine-sourcing": {
    name: "Repower & Engine Sourcing",
    short: "Replacement engines specified, sourced, installed and commissioned.",
    intro:
      "We specify the right engine package, source it through our trade suppliers and manage the repower: removal, installation, alignment and commissioning.",
  },
  "marina-design-consultancy": {
    name: "Marina Design Consultancy",
    short: "Advice on layout and services for new and expanding marinas and private berths.",
    intro:
      "Advice for marina operators and owners planning new pontoons or private berths: layout, shore power, water, fuel, lifting and workshop facilities.",
  },
};

export function serviceCopy(market: MarketId, s: Service): Copy {
  return (market === "mt" && malta[s.slug]) || { name: s.name, short: s.short, intro: s.intro };
}

export type Partner = { name: string; description: string; /** Official website; leave out until confirmed. */ url?: string };

/** Malta partners, shown on the Malta site only. Wording kept to publicly stated facts about each company. */
export const partners: Partner[] = [
  {
    name: "Mecca Marine",
    description:
      "The marine division of Mecca Enterprises in St Paul's Bay: boat sales, servicing for brands including MerCruiser and Simrad, yacht registration and charter.",
    url: "https://mecca-marine.com",
  },
  {
    name: "Granfort Yachts",
    description: "Brazilian-built luxury cruisers and coupés from Fibrafort, a yard building boats since 1990.",
  },
];
