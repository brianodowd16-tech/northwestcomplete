import { QR_PURPOSES, wifiPayload, type QrPurpose } from "@round/core";
import { qrCodes } from "@round/db/knowhow";
import QRCode from "qrcode";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { PrintButton } from "@/components/PrintButton";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { appUrl, requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/**
 * Pro QR wizard: pick what the code is for, label it, choose a colour, print it. Codes are dynamic
 * (/q/{code}): change where they go later without reprinting, and see how often each is scanned.
 */
export default async function QrWizard({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ssid?: string; pw?: string; sec?: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const sp = await searchParams;
  const codes = await qrCodes(venue);
  const svgs = await Promise.all(codes.map((c) => QRCode.toString(`${appUrl()}/q/${c.code}`, { type: "svg", margin: 1, errorCorrectionLevel: "Q", color: { dark: c.colour, light: "#ffffff" } })));
  let wifi: { svg: string; error?: string } | null = null;
  if (sp.ssid) {
    try { wifi = { svg: await QRCode.toString(wifiPayload(sp.ssid, sp.pw ?? "", sp.sec === "nopass" ? "nopass" : "WPA"), { type: "svg", margin: 1, errorCorrectionLevel: "Q" }) }; }
    catch (e) { wifi = { svg: "", error: (e as Error).message }; }
  }
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <style>{`@media print { body * { visibility: hidden } .qrprint, .qrprint * { visibility: visible } .qrprint { position: absolute; inset: 0 } .noprint { display: none !important } }`}</style>
      <div className="noprint">
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="qr" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>QR codes</h1>
      </div>
      <ActionForm endpoint="/api/staff/knowhow" action="qr-create" reset okText="Ready" className="panel stack noprint">
        <h3>New QR code</h3>
        <div className="reasons" role="radiogroup" aria-label="What's it for">
          {(Object.keys(QR_PURPOSES) as QrPurpose[]).filter((k) => k !== "wifi").map((k, i) => <label key={k} className="reason"><input type="radio" name="purpose" value={k} defaultChecked={i === 0} /> <span><b>{QR_PURPOSES[k].name}</b><br /><span className="muted small">{QR_PURPOSES[k].hint}</span></span></label>)}
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          <input name="label" placeholder="Label printed under it, e.g. Scan to order" maxLength={60} style={{ flex: 1 }} />
          <input name="link" placeholder="https://… (for Any link)" style={{ flex: 1 }} />
          <label className="small">Colour <input type="color" name="colour" defaultValue="#111111" /></label>
        </div>
        <span className="muted small">Dark colours only, so every phone can read it. Table QR codes for ordering are on the Tables page.</span>
        <button className="btn">Make the code</button>
      </ActionForm>

      <div className="row wrap qrprint" style={{ gap: 12, justifyContent: "flex-start" }}>
        {codes.map((c, i) => (
          <div key={c.id} className="card stack" style={{ padding: 14, width: 230, gap: 6, textAlign: "center", breakInside: "avoid" }}>
            <div style={{ width: 170, margin: "0 auto" }} dangerouslySetInnerHTML={{ __html: svgs[i] }} />
            <b style={{ color: c.colour }}>{c.label}</b>
            <span className="muted" style={{ fontSize: 11 }}>{venue.name}</span>
            <div className="noprint stack" style={{ gap: 4 }}>
              <span className="small">{QR_PURPOSES[c.purpose as QrPurpose]?.name} · <b>{c.scans30}</b> scans (30 days) · {c.scansAll} all time</span>
              <a className="muted small" href={`/q/${c.code}`} target="_blank">{appUrl().replace(/^https?:\/\//, "")}/q/{c.code}</a>
              <details><summary className="small">Change where it goes</summary>
                <ActionForm endpoint="/api/staff/knowhow" action="qr-retarget" className="stack" okText="Updated">
                  <input type="hidden" name="id" value={c.id} />
                  <select name="purpose" defaultValue={c.purpose}>{(Object.keys(QR_PURPOSES) as QrPurpose[]).filter((k) => k !== "wifi").map((k) => <option key={k} value={k}>{QR_PURPOSES[k].name}</option>)}</select>
                  <input name="link" placeholder="https://… (Any link)" defaultValue={c.purpose === "link" ? c.target : ""} />
                  <button className="btn sm">Save</button>
                </ActionForm>
              </details>
              <ActionButton url="/api/staff/knowhow" body={{ action: "qr-archive", id: c.id }} label="Turn off" ghost confirmText="Turn this code off? Printed copies will stop working." />
            </div>
          </div>
        ))}
      </div>
      {codes.length > 0 && <PrintButton label="Print the codes" />}

      <form className="panel stack noprint" method="get">
        <h3>Wi-Fi code</h3>
        <span className="muted small">Guests scan it and join: no link, nothing stored on Complete (the password stays in this page&apos;s address only while you print).</span>
        <div className="row wrap" style={{ gap: 6 }}><input name="ssid" placeholder="Network name" defaultValue={sp.ssid} required /><input name="pw" placeholder="Password" defaultValue={sp.pw} /><select name="sec" defaultValue={sp.sec}><option value="WPA">WPA/WPA2</option><option value="nopass">No password</option></select><button className="btn sm">Make it</button></div>
        {wifi?.error && <div className="error">{wifi.error}</div>}
      </form>
      {wifi?.svg && <div className="card stack qrprint" style={{ padding: 14, width: 230, gap: 6, textAlign: "center" }}><div style={{ width: 170, margin: "0 auto" }} dangerouslySetInnerHTML={{ __html: wifi.svg }} /><b>Free Wi-Fi</b><span className="muted" style={{ fontSize: 11 }}>{sp.ssid}</span></div>}
    </div>
  );
}
