import { jobPosts } from "@round/db/people";
import { ActionForm } from "@/components/ActionForm";
import { VenueTheme } from "@/components/VenueTheme";
import { loadVenue } from "@/lib/server";

export const dynamic = "force-dynamic";

/** A venue's open jobs, with a short application form (no CV upload: the conversation is the interview). */
export default async function Jobs({ params }: { params: Promise<{ slug: string }> }) {
  const venue = await loadVenue((await params).slug);
  const posts = await jobPosts(venue, true);
  return (
    <div className="page stack" style={{ maxWidth: 640 }}>
      <VenueTheme color={venue.brandColor} />
      <div><div className="label">{venue.name}</div><h1 style={{ fontSize: 28 }}>Work with us</h1></div>
      {posts.length === 0 ? <div className="notice">No open jobs right now. Check back soon.</div> : (
        <>
          {posts.map((p) => (
            <section key={p.id} className="panel stack" style={{ gap: 4 }}>
              <h3>{p.title}</h3>
              {(p.hours || p.pay) && <span className="muted small">{[p.hours, p.pay].filter(Boolean).join(" · ")}</span>}
              {p.about && <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.about}</p>}
            </section>
          ))}
          <ActionForm endpoint={`/api/jobs/${venue.slug}`} action="apply" reset okText="Application sent">
            <h3>Apply</h3>
            <label className="field">Job<select name="postId">{posts.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
            <div className="two">
              <label className="field">Name<input name="name" autoComplete="name" required /></label>
              <label className="field">Mobile<input name="phone" type="tel" autoComplete="tel" required /></label>
            </div>
            <label className="field">Email<input name="email" type="email" autoComplete="email" required /></label>
            <label className="field">When can you work?<input name="availability" placeholder="e.g. weekends and Thursday evenings" /></label>
            <label className="field">A bit about you (experience, why you&apos;d like the job)<textarea name="note" rows={4} /></label>
            <label className="toggle small"><input type="checkbox" name="consent" required /> {venue.name} may keep my details for 6 months while hiring, then they&apos;re deleted.</label>
            <button className="btn block">Send application</button>
          </ActionForm>
        </>
      )}
    </div>
  );
}
