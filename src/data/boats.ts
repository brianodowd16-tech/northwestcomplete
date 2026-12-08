import type { MarketId } from "@/lib/site";

export type BoatListing = {
  /** Which site lists this boat. */
  market: MarketId;
  slug: string;
  title: string;
  type: "Motor" | "Sail" | "RIB" | "Fishing";
  year: number;
  lengthFt: number;
  engine: string;
  location: string;
  /** Asking price in euro cents. */
  price: number;
  status: "For Sale" | "Under Offer" | "Sold";
  summary: string;
  features: string[];
  /** Refundable viewing / reservation deposit in euro cents. */
  reservationDeposit: number;
};

/**
 * Yachts we are instructed to sell. Each listing can take a refundable
 * reservation deposit through myPOS checkout.
 */
/** Real listings only. Add a yacht here when an owner instructs us to sell it. */
export const boats: BoatListing[] = [];

export function getBoat(slug: string, market?: MarketId) {
  return boats.find((b) => b.slug === slug && (!market || b.market === market));
}
