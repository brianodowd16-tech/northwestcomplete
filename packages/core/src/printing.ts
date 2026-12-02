/**
 * Kitchen and bar dockets for cloud printers (Star CloudPRNT polls Complete; nothing runs in the venue).
 * Plain text, 42 columns (80 mm paper). Never guest names beyond the order: number, table or "collect".
 */
export const PRINT_COLS = 42;

const wrap = (text: string, width: number) => {
  const out: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = out[out.length - 1];
    if (last != null && (last + " " + word).length <= width) out[out.length - 1] = last + " " + word;
    else for (let i = 0; i < word.length; i += width) out.push(word.slice(i, i + width));
  }
  return out.length ? out : [""];
};

export function docketText(d: { venue: string; station: "bar" | "kitchen"; orderNumber: number; table: number | null; channel: string; at: Date; timezone: string; lines: { qty: number; name: string; note?: string | null }[]; idCheck?: boolean }) {
  const rule = "-".repeat(PRINT_COLS);
  const time = d.at.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit", timeZone: d.timezone });
  const where = d.table ? `TABLE ${d.table}` : d.channel === "collect" ? "COLLECT AT BAR" : d.channel === "counter" ? "TILL" : d.channel.toUpperCase();
  const out = [d.venue.slice(0, PRINT_COLS), `${d.station === "kitchen" ? "KITCHEN" : "BAR"}  #${d.orderNumber}  ${time}`, where, rule];
  for (const l of d.lines) {
    const head = `${l.qty} x `;
    wrap(l.name, PRINT_COLS - head.length).forEach((t, i) => out.push((i ? " ".repeat(head.length) : head) + t));
    if (l.note?.trim()) wrap(`NOTE: ${l.note.trim()}`, PRINT_COLS - 4).forEach((t) => out.push("    " + t));
  }
  out.push(rule);
  if (d.idCheck) out.push("ID CHECK NEEDED BEFORE HANDING OVER");
  return out.join("\n") + "\n\n\n";
}
