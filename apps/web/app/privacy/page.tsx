import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { PRIVACY } from "@/lib/legal";

export const metadata: Metadata = { title: "Guest privacy notice · Complete" };

export default function Page() {
  return <LegalPage doc={PRIVACY} />;
}
