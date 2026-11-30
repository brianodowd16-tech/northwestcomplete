"use client";
export function PrintButton({ label = "Print" }: { label?: string }) {
  return <button className="btn ghost noprint" style={{ alignSelf: "flex-start" }} onClick={() => window.print()}>{label}</button>;
}
