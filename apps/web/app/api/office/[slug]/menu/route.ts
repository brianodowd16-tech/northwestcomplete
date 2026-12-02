import { parseEuro } from "@round/core";
import { deleteCategory, importMenu, menuAdmin, MENU_LANGUAGES, saveCategory, saveItem, saveTranslations } from "@round/db/admin";
import { assistantConfigured, translateMenu } from "@/lib/assistant";
import { managerFor } from "@/lib/office";
import { errorJson, json } from "@/lib/server";

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const m = await managerFor((await ctx.params).slug);
    if (m instanceof Response) return m;
    const b = (await req.json()) as Record<string, unknown>;
    if (b.action === "category") return json({ category: await saveCategory(m.venue, { id: b.id ? String(b.id) : undefined, name: String(b.name ?? "") }) });
    if (b.action === "import") {
      const r = await importMenu(m.venue, String(b.csv ?? ""));
      return json({ message: `Imported: ${r.added} added, ${r.updated} updated` });
    }
    if (b.action === "translate") {
      const lang = String(b.lang ?? "") as keyof typeof MENU_LANGUAGES;
      if (!(lang in MENU_LANGUAGES)) return json({ error: "Choose a language" }, 400);
      if (!assistantConfigured()) return json({ error: "Translation needs the AI key (ANTHROPIC_API_KEY) on the server" }, 503);
      const items = (await menuAdmin(m.venue)).flatMap((c) => c.items).filter((i) => i.active).map((i) => ({ id: i.id, name: i.name, description: i.description }));
      let done = 0;
      for (let i = 0; i < items.length; i += 40) {
        const out = await translateMenu(items.slice(i, i + 40), MENU_LANGUAGES[lang]);
        if (out) done += await saveTranslations(m.venue, lang, out);
      }
      return json({ message: `${done} of ${items.length} items translated into ${MENU_LANGUAGES[lang]}. Guests pick their language on the menu; check a few names.` });
    }
    if (b.action === "deleteCategory") return (await deleteCategory(m.venue, String(b.id))), json({ ok: true });
    if (b.action === "item") {
      const item = await saveItem(m.venue, {
        id: b.id ? String(b.id) : undefined,
        categoryId: String(b.categoryId ?? ""),
        name: String(b.name ?? ""),
        description: String(b.description ?? ""),
        priceCents: parseEuro(String(b.price ?? "")),
        vatRate: Number(b.vatRate),
        station: String(b.station ?? ""),
        containsAlcohol: b.containsAlcohol === true,
        availableForCollect: b.availableForCollect === true,
        active: b.active !== false,
        allergens: Array.isArray(b.allergens) ? (b.allergens as unknown[]).map(String) : [],
        optionsText: typeof b.optionsText === "string" ? b.optionsText.slice(0, 2000) : undefined,
      });
      return json({ item });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
