import Link from "next/link";
import type { Metadata } from "next";
import { ProductCard } from "@/components/ProductCard";
import { getProducts } from "@/lib/woo";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Available Now",
  description: "Fireplaces, stoves and fires from leading European makers, ready to order online and collect from Carrick-on-Shannon.",
};

export default async function ShopPage() {
  const products = await getProducts();
  const available = products.filter((p) => p.purchasable);

  return (
    <div className="wrap" style={{ paddingBottom: 96 }}>
      <header className="page-head">
        <h1>Available now</h1>
        <p className="lead">Selected pieces from our showroom, ready to order online and collect from Carrick-on-Shannon. Not sure which is right? <Link className="link" href="/#consultant">Ask our specialists</Link></p>
      </header>
      {available.length ? (
        <div className="grid">
          {available.map((p, i) => <ProductCard key={p.id} product={p} priority={i < 4} />)}
        </div>
      ) : (
        <p className="empty">New pieces are on the way. Begin a consultation and we'll find the right one for you.</p>
      )}
    </div>
  );
}
