export type Product = {
  id: string;
  slug: string;
  /** Number on the bottle: the Northwest Detailing system is used in order. */
  number: number;
  name: string;
  /** One-word role shown large on the label. */
  label: string;
  size: string;
  category: "Northwest Detailing";
  description: string;
  details: string[];
  /** How to use, in steps. */
  usage: string[];
  /** Label colour accent on the bottle artwork. */
  accent: string;
  /** Price in euro cents, VAT inclusive. */
  price: number;
  inStock: boolean;
  shippable: boolean;
};

/**
 * Northwest Detailing: the white-label care system used by our own detailers,
 * bottled for owners and crew. Numbered in the order they're used.
 */
export const products: Product[] = [
  {
    id: "nwd-1-wash",
    slug: "no-1-yacht-wash",
    number: 1,
    name: "No. 1 Yacht Wash",
    label: "Wash",
    size: "1 L concentrate",
    category: "Northwest Detailing",
    description: "Concentrated wash that lifts salt and grime from gelcoat, paint and glass.",
    details: ["Concentrated: dilute before use", "For gelcoat, paint and glass", "Gentle on wax and sealant layers"],
    usage: ["Dilute 10 ml per litre of fresh water.", "Wash top-down with a soft mitt.", "Rinse thoroughly and dry with a chamois."],
    accent: "#8fb8c9",
    price: 3200,
    inStock: true,
    shippable: true,
  },
  {
    id: "nwd-2-correct",
    slug: "no-2-gelcoat-correct",
    number: 2,
    name: "No. 2 Gelcoat Correct",
    label: "Correct",
    size: "500 ml",
    category: "Northwest Detailing",
    description: "One-step machine compound that removes oxidation and swirl marks and leaves a deep, glassy finish.",
    details: ["For machine or hand application", "Use before No. 3 Ceramic Seal"],
    usage: ["Apply four pea-sized drops to a foam pad.", "Work in 50 cm sections at medium speed.", "Wipe off with a clean microfibre."],
    accent: "#d8bb84",
    price: 5800,
    inStock: true,
    shippable: true,
  },
  {
    id: "nwd-3-seal",
    slug: "no-3-ceramic-seal",
    number: 3,
    name: "No. 3 Ceramic Seal",
    label: "Seal",
    size: "250 ml",
    category: "Northwest Detailing",
    description: "Ceramic sealant that adds deep gloss and water beading to corrected gelcoat.",
    details: ["Apply after No. 2 Gelcoat Correct", "Top up with No. 4 Gloss Detailer"],
    usage: ["Apply to clean, dry, corrected surfaces.", "Spread thinly with an applicator, one panel at a time.", "Buff to a clear finish."],
    accent: "#c9a465",
    price: 8900,
    inStock: true,
    shippable: true,
  },
  {
    id: "nwd-4-gloss",
    slug: "no-4-gloss-detailer",
    number: 4,
    name: "No. 4 Gloss Detailer",
    label: "Gloss",
    size: "750 ml spray",
    category: "Northwest Detailing",
    description: "Between-wash spray detailer that removes salt and fingerprints and tops up ceramic gloss in minutes.",
    details: ["Spray on, wipe off", "For gelcoat, glass and stainless", "Ideal for crew daily care"],
    usage: ["Mist onto the surface or a microfibre.", "Wipe in one direction.", "Flip to a dry side and buff."],
    accent: "#e6d3ad",
    price: 3800,
    inStock: true,
    shippable: true,
  },
  {
    id: "nwd-5-teak",
    slug: "no-5-teak-revive",
    number: 5,
    name: "No. 5 Teak Revive",
    label: "Teak",
    size: "1 L",
    category: "Northwest Detailing",
    description: "Two-in-one cleaner and brightener for weathered teak decks.",
    details: ["Cleans and brightens in one step", "For use on bare teak decks"],
    usage: ["Wet the teak with fresh water.", "Apply and scrub lightly across the grain.", "Rinse thoroughly and allow to dry."],
    accent: "#b8904f",
    price: 4600,
    inStock: true,
    shippable: true,
  },
  {
    id: "nwd-6-interior",
    slug: "no-6-interior-care",
    number: 6,
    name: "No. 6 Interior Care",
    label: "Interior",
    size: "500 ml",
    category: "Northwest Detailing",
    description: "Conditioning cleanser for leather, marine vinyl and upholstery.",
    details: ["Cleans and conditions in one step", "For leather, marine vinyl and upholstery"],
    usage: ["Shake well and apply to a microfibre.", "Work gently into the surface.", "Buff dry with a clean cloth."],
    accent: "#9c7740",
    price: 4200,
    inStock: true,
    shippable: true,
  },
];

export const productCategories = ["Northwest Detailing"] as const;

export function getProduct(slug: string) {
  return products.find((p) => p.slug === slug);
}
