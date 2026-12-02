/**
 * End-to-end smoke test, run in CI against `next dev` (sign-in codes are only shown outside production):
 * a guest orders and pays (test payment), the bar sees the docket, the till opens, a manager opens Books, Integrations and Settings.
 * Fails on any page error or broken step.
 */
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:3000";
const T = 180_000;

(async () => {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + "/api/health")).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  const b = await chromium.launch();
  const errors = [];
  const page = async (vp) => { const p = await (await b.newContext({ viewport: vp })).newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.setDefaultTimeout(T); return p; };
  const step = async (name, fn) => { const t0 = Date.now(); await fn(); console.log(`✓ ${name} (${Math.round((Date.now() - t0) / 1000)}s)`); };
  try {
    const g = await page({ width: 390, height: 844 });
    await step("guest signs up and pays for a collect order", async () => {
      await g.goto(BASE + "/v/mj-oconnors/login?next=/v/mj-oconnors/collect", { timeout: T });
      await g.getByLabel("Mobile number").fill("087 555 0101");
      await g.getByRole("button", { name: "Send code" }).click();
      await g.getByLabel("6-digit code").fill((await g.locator(".notice b").textContent()).trim());
      await g.getByRole("button", { name: "Continue" }).click();
      await g.getByLabel("Name").fill("Smoke Test");
      await g.getByLabel("Email (for receipts)").fill("smoke@example.com");
      await g.getByLabel("Date of birth").fill("1990-01-01");
      await g.getByRole("button", { name: "Join" }).click();
      await g.waitForURL(/collect/, { timeout: T });
      await g.getByRole("button", { name: /^Add one / }).first().click();
      await g.getByRole("button", { name: /View order/ }).click();
      await g.getByRole("button", { name: /^Pay / }).click();
      await g.getByRole("button", { name: /Apple Pay/ }).click();
      await g.waitForURL(/\/order\//, { timeout: T });
    });
    const s = await page({ width: 1280, height: 900 });
    await step("staff sign in and see the docket on the bar screen", async () => {
      await s.goto(BASE + "/staff/login", { timeout: T });
      await s.getByLabel("Username").fill("staff@mjoconnors.example");
      await s.getByLabel("Password").fill("round-demo");
      await s.getByRole("button", { name: "Sign in", exact: true }).click();
      await s.waitForURL(/\/staff\/mj-oconnors\/bar/, { timeout: T });
      await s.locator(".docket").first().waitFor({ timeout: T });
    });
    await step("till opens with the menu", async () => {
      await s.goto(BASE + "/staff/mj-oconnors/till", { timeout: T });
      await s.locator(".till").waitFor({ timeout: T });
    });
    await step("manager opens Books, Integrations and Settings", async () => {
      for (const [path, text] of [["/office/mj-oconnors/books", "Profit and loss"], ["/office/mj-oconnors/integrations", "Integrations"], ["/office/mj-oconnors/settings", "Features"]]) {
        await s.goto(BASE + path, { timeout: T });
        await s.getByText(text).first().waitFor({ timeout: T });
      }
    });
    if (errors.length) throw new Error("Page errors: " + errors.join(" | "));
    console.log("Smoke test passed");
    await b.close();
  } catch (e) {
    console.error("Smoke test FAILED:", e.message);
    await b.close();
    process.exit(1);
  }
})();
