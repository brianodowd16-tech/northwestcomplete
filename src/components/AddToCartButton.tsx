"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CatalogItem } from "@/lib/catalog";
import { useCart } from "@/lib/cart";
import { Icon } from "./Icon";

type Props = {
  item: Pick<CatalogItem, "id" | "name" | "price" | "unit" | "minQty" | "maxQty" | "href" | "available">;
  /** Show a numeric input (quantity, or boat length for per-foot services). */
  withQuantity?: boolean;
  label?: string;
  /** Go straight to checkout after adding. */
  checkout?: boolean;
  className?: string;
};

export function AddToCartButton({ item, withQuantity = false, label, className = "", checkout = false }: Props) {
  const router = useRouter();
  const { add } = useCart();
  const perFoot = item.unit === "per-foot";
  const [qty, setQty] = useState(perFoot ? 40 : 1);
  const [added, setAdded] = useState(false);

  if (!item.available) {
    return (
      <span className={`inline-flex items-center rounded-md bg-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-500 ${className}`}>
        Currently unavailable
      </span>
    );
  }

  function handleAdd() {
    add({
      id: item.id,
      name: item.name,
      price: item.price,
      unit: item.unit,
      minQty: item.minQty,
      maxQty: item.maxQty,
      href: item.href,
      quantity: qty,
    });
    if (checkout) {
      router.push("/checkout");
      return;
    }
    setAdded(true);
    setTimeout(() => setAdded(false), 1800);
  }

  return (
    <div className={`flex flex-wrap items-end gap-3 ${className}`}>
      {(withQuantity || perFoot) && (
        <label className="text-sm">
          <span className="mb-1 block text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-navy-500">{perFoot ? "Length (ft)" : "Qty"}</span>
          <input
            type="number"
            inputMode="numeric"
            min={item.minQty}
            max={item.maxQty}
            value={qty}
            data-nw-qty={item.id}
            onChange={(e) => setQty(Number(e.target.value))}
            onBlur={() => setQty((q) => Math.min(item.maxQty, Math.max(item.minQty, Math.round(q) || item.minQty)))}
            className="w-20 border-0 border-b border-navy-300 bg-transparent px-0 py-2 font-display text-xl text-navy-900 focus:border-sea-500 focus:outline-none focus:ring-0"
          />
        </label>
      )}
      <button
        type="button"
        onClick={handleAdd}
        data-nw-add={JSON.stringify({ id: item.id, name: item.name, price: item.price, unit: item.unit, min: item.minQty, max: item.maxQty })}
        className="inline-flex items-center gap-2 bg-navy-950 px-6 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-sea-200 transition hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-sea-400"
      >
        {added && <Icon name="check" className="h-4 w-4" />}
        {added ? "Added" : label ?? (item.unit === "deposit" ? "Pay deposit" : "Add to basket")}
      </button>
    </div>
  );
}
