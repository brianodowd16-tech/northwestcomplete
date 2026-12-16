import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { DPA } from "@/lib/legal";

export const metadata: Metadata = { title: "Data processing agreement · Complete" };

export default function Page() {
  return <LegalPage doc={DPA} subprocessors />;
}
