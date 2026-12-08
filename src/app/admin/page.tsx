import type { Metadata } from "next";
import { Dashboard } from "@/components/admin/Dashboard";
import { Login } from "@/components/admin/Login";
import { isAdmin } from "@/lib/admin";
import { adminConfigured } from "@/lib/tokens";

export const metadata: Metadata = { title: "Pipeline", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ lead?: string }> };

export default async function AdminPage({ searchParams }: Props) {
  const { lead } = await searchParams;
  if (!adminConfigured()) {
    return <div className="wrap" style={{ padding: "64px var(--gutter)" }}><p className="alert alert--info">Set ADMIN_PASSWORD (and APP_SECRET) in the environment to switch on the staff area.</p></div>;
  }
  if (!(await isAdmin())) return <div className="wrap" style={{ paddingBlock: 64 }}><Login /></div>;
  return <Dashboard initialLead={lead} />;
}
