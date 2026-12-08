/**
 * All-inclusive annual packages. Each price is per foot of overall length, per year,
 * worked out from the individual prices in services.ts for a 40 ft yacht:
 *
 *   Essential = engine service (€975) + electrical survey (€585), spread over 40 ft = €39/ft,
 *               + 2 × wash & wax (€45/ft) + antifouling (€45/ft)                    ≈ €175/ft
 *   Complete  = Essential + full machine polish (€120/ft) + 2 × full valet (€66/ft)  ≈ €425/ft
 *   Managed   = Complete + 12 × exterior deep clean (€36/ft)                          ≈ €850/ft
 */
export type YachtPackage = {
  id: string;
  name: string;
  summary: string;
  /** Price in euro cents per foot per year, VAT inclusive. */
  pricePerFoot: number;
  includes: string[];
  featured?: boolean;
};

export const packages: YachtPackage[] = [
  {
    id: "pkg-essential",
    name: "Essential",
    summary: "The yearly work every yacht needs, planned and carried out for you.",
    pricePerFoot: 17500,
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
    pricePerFoot: 42500,
    featured: true,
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
    pricePerFoot: 85000,
    includes: [
      "Everything in Complete",
      "Exterior deep clean every month",
      `One point of contact for all work on your yacht`,
    ],
  },
];

export const getPackage = (id: string) => packages.find((p) => p.id === id);
