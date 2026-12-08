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
    description: "pH-neutral, salt-dissolving wash that lifts grime without stripping wax or ceramic protection.",
    details: ["Makes up to 100 L", "Safe on gelcoat, paint, glass and teak", "Biodegradable surfactants", "Leaves no water spots"],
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
    details: ["Diminishing abrasives", "Machine or hand application", "Low dust, easy wipe-off", "Ideal before No. 3 Ceramic Seal"],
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
    description: "SiO₂ ceramic sealant with marine UV inhibitors for up to 12 months of gloss, water beading and salt resistance.",
    details: ["Up to 12 months' protection", "UV inhibitors for Mediterranean sun", "Hydrophobic, self-cleaning finish", "Covers a 50 ft yacht"],
    usage: ["Apply to clean, dry, corrected surfaces.", "Spread thinly with an applicator, one panel at a time.", "Buff after two minutes; avoid water for 12 hours."],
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
    details: ["Spray-on, wipe-off", "Boosts ceramic coatings", "Streak-free on glass and stainless", "Ideal for crew daily care"],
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
    description: "Gentle two-in-one cleaner and brightener that restores weathered teak to a warm, even golden tone.",
    details: ["No harsh acids", "Lifts grey weathering and stains", "Preserves caulking", "Leaves a natural, non-slip finish"],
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
    description: "Conditioning cleanser for leather, marine vinyl and upholstery that protects against UV, salt and mildew.",
    details: ["Cleans and conditions in one step", "UV and mildew protection", "Subtle, fresh scent", "Safe on leather, vinyl and Alcantara"],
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
