import { confirmPrinted, pollPrinter, printJob } from "@round/db/printing";

// Star CloudPRNT: the printer POSTs to poll, GETs the job, then DELETEs to confirm. The secret is in the URL.
const tok = async (ctx: { params: Promise<{ token: string }> }) => (await ctx.params).token;

export async function POST(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const r = await pollPrinter(await tok(ctx));
  if (!r) return new Response("Unknown printer", { status: 404 });
  return Response.json(r.jobReady ? { jobReady: true, mediaTypes: ["text/plain"], jobToken: r.jobToken } : { jobReady: false });
}

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const job = new URL(req.url).searchParams.get("token") ?? "";
  const text = await printJob(await tok(ctx), job);
  if (text == null) return new Response("No job", { status: 404 });
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const q = new URL(req.url).searchParams;
  await confirmPrinted(await tok(ctx), q.get("token") ?? "", (q.get("code") ?? "200").trim().startsWith("2"));
  return new Response(null, { status: 200 });
}
