import { ActionForm } from "@/components/ActionForm";
import { ChatApp } from "@/components/Chat";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Team chat: channels, direct messages, threads, @mentions, photos and calls. Staff only. */
export default async function ChatPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  return (
    <div className="page stack" style={{ maxWidth: 1100 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="chat" admin={staff.role === "admin"} />
      </div>
      <ChatApp me={staff.id} manager={staff.role === "admin"} />
      {staff.role === "admin" && (
        <details className="small"><summary className="muted">Call settings</summary>
          <ActionForm endpoint="/api/staff/chat" action="meeting" className="row wrap" okText="Saved">
            <input name="url" defaultValue={venue.meetingUrl ?? ""} placeholder="Your Teams, Zoom or Meet room link (optional)" style={{ flex: 1, minWidth: 240 }} />
            <button className="btn sm ghost">Save</button>
          </ActionForm>
          <span className="muted">Without one, each call gets a fresh Jitsi room link (free, no account needed). Chat is staff-only and deleted after a year.</span>
        </details>
      )}
    </div>
  );
}
