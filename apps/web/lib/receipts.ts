import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/** What Claude reads off a receipt or supplier invoice photo. Every field is checked before use. */
export interface ReadReceipt { supplier: string; date: string | null; totalCents: number; vatRate: 0 | 9 | 13.5 | 23; category: "6300" | "6400" | "6500" | "6600" | "6700" | "6750" | "6760" | "6900" | "5000" | "1400" }

const PROMPT = `Read this receipt or supplier invoice from an Irish bar or restaurant. Reply with JSON only:
{"supplier": string, "date": "YYYY-MM-DD" or null, "total": number (euro, VAT included), "vatRate": 0|9|13.5|23 (the main rate on it), "category": one of "rent" | "power" | "repairs" | "licences" | "marketing" | "meals" | "travel" | "stock" | "equipment" | "other"}
Use "meals" for restaurants, cafés, pubs, takeaways and drinks out; "travel" for hotels, taxis, fuel, parking, flights and trains.
Use "power" for electricity/gas/heating, "licences" for music/TV/IMRO/PPI/Sky, "stock" for food and drink to resell, "equipment" for kit lasting years. If unsure of the VAT rate use 23.`;

const CATS: Record<string, ReadReceipt["category"]> = { meals: "6750", travel: "6760", rent: "6300", power: "6400", repairs: "6500", licences: "6600", marketing: "6700", stock: "5000", equipment: "1400", other: "6900" };

export async function readReceipt(imageBase64: string, mediaType: "image/jpeg" | "image/png" | "image/webp", client = new Anthropic()): Promise<ReadReceipt> {
  const r = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 1000,
    output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } }, { type: "text", text: PROMPT }] }],
  });
  const text = r.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
  const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { supplier?: string; date?: string | null; total?: number; vatRate?: number; category?: string };
  const total = Math.round(Number(j.total) * 100);
  if (!(total > 0)) throw new Error("Couldn't read a total on that receipt");
  return {
    supplier: String(j.supplier ?? "Receipt").trim().slice(0, 80) || "Receipt",
    date: j.date && /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : null,
    totalCents: total,
    vatRate: ([0, 9, 13.5, 23] as const).find((x) => x === Number(j.vatRate)) ?? 23,
    category: CATS[String(j.category)] ?? "6900",
  };
}
