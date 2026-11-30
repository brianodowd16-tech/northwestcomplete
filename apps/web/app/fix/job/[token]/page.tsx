import { PRIORITIES } from "@round/core";
import { taskByToken } from "@round/db/maintenance";
import { FixDone } from "@/components/Fix";

export const dynamic = "force-dynamic";

/** What a contractor sees from their link: the job, the photos, and a button to mark it done. */
export default async function ContractorJob({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const job = await taskByToken(token);
  if (!job) return <div className="page stack" style={{ maxWidth: 560 }}><h1>Job closed</h1><div className="notice">This link has expired or the job is already done. Thanks!</div></div>;
  const t = job.task;
  return (
    <div className="page stack" style={{ maxWidth: 560 }}>
      <div><div className="label">{job.venueName}</div><h1 style={{ fontSize: 26 }}>{t.title}</h1></div>
      <section className="panel stack">
        <span className="muted">{[job.location, PRIORITIES[t.priority].name, t.dueOn ? `due ${t.dueOn}` : null, `reported ${t.createdAt.toLocaleDateString("en-IE")}`].filter(Boolean).join(" · ")}</span>
        {t.note && <p style={{ margin: 0 }}>{t.note}</p>}
        <div className="row wrap" style={{ gap: 8, justifyContent: "flex-start" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {job.photos.map((p) => <a key={p.id} href={`/api/fix/photo/${p.id}?t=${token}`} target="_blank"><img src={`/api/fix/photo/${p.id}?t=${token}`} alt={`${p.kind} photo`} style={{ width: 140, borderRadius: 8 }} /></a>)}
        </div>
        <FixDone endpoint={`/api/fix/job/${token}`} body={{}} proof label="Mark the job done" />
      </section>
      <span className="muted small">For {t.contractor}. Add a photo of the finished work and a note (certificate number, parts used) for the venue&apos;s records.</span>
    </div>
  );
}
