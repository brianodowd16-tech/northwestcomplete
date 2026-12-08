import type { Product } from "@/data/products";

/** Drawn bottle artwork for the Northwest Detailing range (no photography needed). */
export function ProductBottle({ product, className = "" }: { product: Product; className?: string }) {
  const spray = product.label === "Gloss";
  return (
    <svg viewBox="0 0 200 260" className={className} role="img" aria-label={`${product.name} bottle`}>
      <defs>
        <linearGradient id={`b-${product.id}`} x1="0" x2="1">
          <stop offset="0" stopColor="#0b0b0a" />
          <stop offset="0.45" stopColor="#2c2b28" />
          <stop offset="1" stopColor="#0b0b0a" />
        </linearGradient>
      </defs>
      {spray ? (
        <path d="M84 18h40v14h18l-8 10h-10v16H84z" fill="#141413" />
      ) : (
        <rect x="82" y="22" width="36" height="34" rx="4" fill="#141413" />
      )}
      <rect x="88" y="56" width="24" height="10" fill="#1e1d1b" />
      <path d="M62 88c0-14 14-22 26-22h24c12 0 26 8 26 22v148c0 9-7 16-16 16H78c-9 0-16-7-16-16z" fill={`url(#b-${product.id})`} />
      <rect x="70" y="120" width="60" height="96" rx="2" fill="#f6f3ec" />
      <rect x="70" y="120" width="60" height="4" fill={product.accent} />
      <text x="100" y="140" textAnchor="middle" fontFamily="Georgia, serif" fontSize="7.5" letterSpacing="2" fill="#141413">NORTHWEST</text>
      <text x="100" y="149" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="4.6" letterSpacing="2.2" fill="#9c7740">DETAILING</text>
      <text x="100" y="178" textAnchor="middle" fontFamily="Georgia, serif" fontSize="22" fill="#141413">{product.number}</text>
      <text x="100" y="194" textAnchor="middle" fontFamily="Georgia, serif" fontSize="9" fontStyle="italic" fill="#141413">{product.label}</text>
      <text x="100" y="208" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="4.6" letterSpacing="1" fill="#57544d">{product.size.toUpperCase()}</text>
    </svg>
  );
}
