import { MaltaHome } from "@/components/MaltaHome";
import { getMarket } from "@/lib/site";

export default async function HomePage({ params }: { params: Promise<{ market: string }> }) {
  return <MaltaHome market={getMarket((await params).market)} />;
}
