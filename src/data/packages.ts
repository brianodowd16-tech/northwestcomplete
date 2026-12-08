/**
 * All-inclusive annual packages. Each price is per foot of overall length, per year,
 * worked out from the individual prices in services.ts for a 40 ft yacht:
 *
 *   Essential = engine service (€1,950) + electrical survey (€1,170), spread over 40 ft = €78/ft,
 *               + 2 × wash & wax (€90/ft) + antifouling (€90/ft)                       ≈ €350/ft
 *   Complete  = Essential + full machine polish (€240/ft) + 2 × full valet (€132/ft)    ≈ €850/ft
 *   Managed   = Complete + 12 × exterior deep clean (€72/ft)                             ≈ €1,700/ft
 */
export type YachtPackage = {
  id: string;
  name: string;
  summary: string;
  /** Price in euro cents per foot per year, VAT inclusive. */
  pricePerFoot: number;
  includes: string[];
};

export const packages: YachtPackage[] = [
  {
    id: "pkg-essential",
    name: "Essential",
    summary: "The yearly work every yacht needs, planned and carried out for you.",
    pricePerFoot: 35000,
    includes: [
      "Annual engine service (single inboard diesel)",
      "Electrical safety survey with written report",
      "Chemical wash and machine wax, twice a year",
      "Hull preparation and antifouling",
      "Service log kept for your yacht",
    ],
  },
  {
    id: "pkg-complete",
    name: "Complete",
    summary: "Everything in Essential, plus paint correction and interior care.",
    pricePerFoot: 85000,
    includes: [
      "Everything in Essential",
      "Full machine polish, topsides and bottomsides",
      "Full valet inside and out, twice a year",
    ],
  },
  {
    id: "pkg-managed",
    name: "Managed",
    summary: "Everything in Complete, plus a monthly visit so your yacht is always ready.",
    pricePerFoot: 170000,
    includes: [
      "Everything in Complete",
      "Exterior deep clean every month",
      `One point of contact for all work on your yacht`,
    ],
  },
];

export const getPackage = (id: string) => packages.find((p) => p.id === id);
