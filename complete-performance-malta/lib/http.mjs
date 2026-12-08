// Small shared helpers for the Netlify functions.

/** Public https base URL of the site (myPOS rejects http callback URLs). */
export function siteUrl(req) {
  const configured = process.env.SITE_URL || process.env.URL;
  return (configured || new URL(req.url).origin).replace(/\/+$/, '');
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export const text = (body, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

/** Reads form-encoded fields (POST body or query string) as ordered [name, value] pairs. */
export async function readPairs(req) {
  if (req.method === 'POST') {
    const raw = await req.text();
    return [...new URLSearchParams(raw)];
  }
  return [...new URL(req.url).searchParams];
}
