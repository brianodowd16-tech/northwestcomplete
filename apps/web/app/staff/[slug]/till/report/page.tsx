import { redirect } from "next/navigation";

/** The old end-of-day report is now the day close. */
export default async function TillReport({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ d?: string }> }) {
  const { slug } = await params;
  const d = (await searchParams).d;
  redirect(`/staff/${slug}/close${d ? `?d=${encodeURIComponent(d)}` : ""}`);
}
