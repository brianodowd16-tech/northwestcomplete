import { formatPrice } from "@/lib/money";

/** A single, confident price. (`was` is accepted for compatibility and not shown.) */
export function Price({ now, currency = "EUR", large }: { now: number; was?: number; currency?: string; large?: boolean }) {
  return (
    <div className={`price${large ? " price--lg" : ""}`}>
      <span className="price__now">{formatPrice(now, currency)}</span>
    </div>
  );
}
