"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCart, type CartLine } from "./cart";

export function AddToCart({ line, disabled }: { line: Omit<CartLine, "qty">; disabled?: boolean }) {
  const { add } = useCart();
  const router = useRouter();
  const [added, setAdded] = useState(false);

  if (disabled) return <button className="btn btn--dark btn--block" disabled>Sold out</button>;

  return (
    <div className="buy">
      <button type="button" className="btn btn--primary btn--block" onClick={() => { add(line, 1); router.push("/checkout"); }}>
        Buy now
      </button>
      <p className="buy__alt" role="status" aria-live="polite">
        {added ? (
          <>Added. <Link className="link" href="/cart">View basket</Link></>
        ) : (
          <button type="button" className="text-btn" onClick={() => { add(line, 1); setAdded(true); }}>or add to basket</button>
        )}
      </p>
    </div>
  );
}
