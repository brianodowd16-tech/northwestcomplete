import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { TERMS } from "@/lib/legal";

export const metadata: Metadata = { title: "Terms of service · Complete" };

export default function Page() {
  return <LegalPage doc={TERMS} />;
}
