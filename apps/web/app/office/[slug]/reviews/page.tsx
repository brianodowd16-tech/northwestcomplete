import { REVIEW_SOURCES, type ReviewSource } from "@round/core";
import { feedbackSummary, reviews } from "@round/db/experience";
import { loadIntegration } from "@round/db/integrations";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { ReviewReply } from "@/components/Experience";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { assistantConfigured } from "@/lib/assistant";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

/** Reputation: private feedback and NPS from guests, and every public review in one inbox with replies. */
export default async function Reviews({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [fb, rv, google] = await Promise.all([feedbackSummary(venue), reviews(venue), loadIntegration(venue, "google_business")]);
  const s = rv.stats, ai = assistantConfigured();
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="reviews" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Reviews and feedback</h1>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="label">Public rating</span><b className="num">{s.average ?? "–"}★</b><span className="muted small">{s.count} reviews · last 30 days {s.last30 ?? "–"}★ ({s.last30Count})</span></div>
        <div className="kpi"><span className="label">To reply to</span><b className="num">{s.unanswered}</b></div>
        <div className="kpi"><span className="label">Guest feedback (90 days)</span><b className="num">{fb.average ?? "–"}★</b><span className="muted small">{fb.count} responses</span></div>
        <div className="kpi"><span className="label">NPS</span><b className="num">{fb.nps ?? "–"}</b><span className="muted small">promoters minus detractors</span></div>
      </div>

      <section className="stack" style={{ gap: 8 }}>
        <div className="row"><h3>Review inbox</h3>{google?.secretEnc ? <ActionButton url="/api/staff/guests" body={{ action: "review-sync" }} label="Check Google now" ghost /> : <a className="small" href={`/office/${slug}/social`}>Connect Google Business Profile to pull reviews in and reply from here</a>}</div>
        {rv.rows.length === 0 && <div className="empty">No reviews yet.</div>}
        {rv.rows.map((r) => (
          <article key={r.id} className="card stack" style={{ padding: 12, gap: 4, borderLeft: !r.reply && r.rating <= 3 ? "4px solid #b42318" : undefined }}>
            <div className="row"><b><span style={{ color: "#d4a017" }}>{stars(r.rating)}</span> {r.author}</b><span className="muted small">{REVIEW_SOURCES[r.source as ReviewSource]} · {r.postedAt.toLocaleDateString("en-IE")}</span></div>
            {r.text && <span style={{ whiteSpace: "pre-wrap" }}>{r.text}</span>}
            {r.reply ? <div className="small" style={{ borderLeft: "3px solid var(--line)", paddingLeft: 8 }}><b>Your reply:</b> {r.reply}</div> : <ReviewReply id={r.id} ai={ai} />}
          </article>
        ))}
        <details className="panel"><summary className="small">Add a review from Tripadvisor, Booking.com or Facebook</summary>
          <ActionForm endpoint="/api/staff/guests" action="review-add" reset className="stack" okText="Added">
            <div className="row wrap" style={{ gap: 6 }}><select name="source">{Object.entries(REVIEW_SOURCES).filter(([k]) => k !== "google").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><select name="rating">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}★</option>)}</select><input name="author" placeholder="Name shown" /><input type="date" name="date" /></div>
            <textarea name="text" rows={3} placeholder="Paste the review" />
            <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add</button>
          </ActionForm>
        </details>
        <span className="muted small">Reviews of 2★ or less open a complaint case. Every guest gets the same Google review prompt after paying, whatever they rated privately, and nothing is given in return: Google bans review incentives and only asking happy guests.</span>
      </section>

      <section className="panel stack">
        <h3>Latest guest feedback</h3>
        {fb.recent.length === 0 ? <div className="empty">No feedback yet. Guests see a short form after they pay, and on any feedback QR code.</div> : (
          <table><tbody>{fb.recent.map((f) => <tr key={f.id}><td style={{ color: "#d4a017", whiteSpace: "nowrap" }}>{stars(f.rating)}</td><td className="small">{f.comment || <span className="muted">No comment</span>}{f.contact && <div className="muted small">Contact: {f.contact}</div>}</td><td className="small muted num">{f.nps != null ? `NPS ${f.nps}` : ""}</td><td className="small muted">{f.createdAt.toLocaleDateString("en-IE")}</td></tr>)}</tbody></table>
        )}
      </section>
    </div>
  );
}
