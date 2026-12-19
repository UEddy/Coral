// The built web app in a real browser: it renders on a desktop and a phone,
// links each step of the preprod run to its transaction, and the replay
// reacts to its controls. The chain provider is blocked, so the test also
// checks that the app copes with no provider at all (golden rule 3) and does
// not depend on preprod being up.
//
// Needs a Chromium that Playwright can launch. Without one the test skips,
// unless CORAL_REQUIRE_BROWSER=1 (CI sets it), which turns a skip into a failure.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { type Browser, chromium, type Page } from "playwright";
import { build, preview, type PreviewServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PREPROD_RUN } from "./preprodRun";

const root = fileURLToPath(new URL("..", import.meta.url));
const required = process.env.CORAL_REQUIRE_BROWSER === "1";

let browser: Browser | undefined;
let server: PreviewServer | undefined;
let url = "";
let outDir = "";

beforeAll(async () => {
  try {
    browser = await chromium.launch();
  } catch (e) {
    if (required) throw e;
    console.warn(`app smoke test skipped: no browser (${(e as Error).message.split("\n")[0]})`);
    return;
  }
  outDir = mkdtempSync(join(tmpdir(), "coral-app-"));
  await build({ root, logLevel: "silent", build: { outDir, emptyOutDir: true, rollupOptions: { onwarn: () => {} } } });
  server = await preview({ root, logLevel: "error", build: { outDir }, preview: { port: 0, host: "127.0.0.1" } });
  url = server.resolvedUrls?.local[0] ?? "";
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

/** Open the app with the chain provider unreachable, and collect uncaught errors. */
async function open(width: number, height: number, path = ""): Promise<{ page: Page; errors: string[] }> {
  const page = await browser!.newPage({ viewport: { width, height } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/koios|blockfrost/, (r) => r.abort());
  await page.goto(new URL(path, url).href);
  await page.getByRole("heading", { level: 1 }).waitFor();
  return { page, errors };
}

const outcome = (page: Page, cls: string) => page.locator(`.outcome.${cls} .value`).innerText();

describe("the built web app", () => {
  it("renders on a desktop with no provider, and links each run step to its transactions", async (t) => {
    if (!browser) return t.skip();
    const { page, errors } = await open(1400, 900);
    await expect(page.getByRole("heading", { level: 1 }).innerText()).resolves.toMatch(/peg/);

    const steps = page.locator("ol.run > li");
    expect(await steps.count()).toBe(PREPROD_RUN.length);
    const hrefs = await page.locator("ol.run a").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    const expected = PREPROD_RUN.flatMap((s) => (s.tx2 ? [s.tx, s.tx2] : [s.tx]));
    expect(hrefs).toEqual(expected.map((h) => `https://preprod.cardanoscan.io/transaction/${h}`));

    // The board switches between the recorded depeg and the live feeds.
    await page.getByRole("group", { name: "Which prices to show" }).getByRole("button", { name: "Live" }).click();
    await expect(page.locator("#board-title").innerText()).resolves.toMatch(/Demo feeds on preprod/);
    // The real-oracle panel says so when the provider does not answer.
    const panel = page.locator(".real-oracles");
    await expect(panel.getByRole("heading").innerText()).resolves.toMatch(/real oracles on preprod/);
    await panel.getByText(/did not answer/).waitFor();
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("recomputes the replay when the line, the incident and the pool change", async (t) => {
    if (!browser) return t.skip();
    const { page, errors } = await open(1400, 900);
    const slider = page.getByRole("slider", { name: "Depeg line" });
    await slider.scrollIntoViewIfNeeded();

    const before = Number(await slider.getAttribute("aria-valuenow"));
    await slider.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    expect(Number(await slider.getAttribute("aria-valuenow"))).toBeCloseTo(before - 0.02, 6);

    // Through UST, Coral ends far above holding: the replay ran on that series.
    await page.getByRole("button", { name: /UST/ }).click();
    const hold = await page.locator(".outcome .value").first().innerText();
    const coral = await outcome(page, "coral-strategy");
    const dollars = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
    expect(dollars(coral)).toBeGreaterThan(dollars(hold) * 2);

    // Without slippage the stop-loss fills at the line, so its figure changes.
    const thinStop = await outcome(page, "stop");
    await page.getByRole("group", { name: "Where the coins are sold" }).getByRole("button").nth(1).click();
    expect(await outcome(page, "stop")).not.toBe(thinStop);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("offers only the payout coins the vetted list allows, and says what is wrong with a choice", async (t) => {
    if (!browser) return t.skip();
    const { page, errors } = await open(1400, 900, "app");
    // With no wallet the app opens on connecting one; the terms can be set first.
    await page.getByRole("heading", { name: "Connect a wallet" }).waitFor();
    await page.getByRole("button", { name: "Set your terms first" }).click();
    const form = page.locator(".guard-form");
    await form.scrollIntoViewIfNeeded();
    const payout = form.getByRole("group", { name: "Paid out in" });
    // USDA and DJED guarded: USDM, USDC and USDT are the payout coins left.
    expect(await payout.getByRole("button", { disabled: false }).allInnerTexts()).toEqual(["USDM", "USDC", "USDT"]);
    // Guard DJED alone: USDA becomes a payout coin too, and DJED cannot pay for itself.
    await form.getByRole("button", { name: "USDA", pressed: true }).click();
    expect(await payout.getByRole("button", { disabled: false }).allInnerTexts()).toEqual(["USDA", "USDM", "USDC", "USDT"]);
    await form.getByLabel("Floor").fill("0.99");
    await form.getByText("Set the floor below the depeg line.").waitFor();
    // With no wallet installed it says what to install, and offers no button to sign with.
    await form.getByText(/Install Eternl or Lace/).waitFor();
    expect(await form.getByRole("button", { name: "Guard my wallet" }).count()).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("fits a phone screen without sideways scrolling, on both pages", async (t) => {
    if (!browser) return t.skip();
    for (const path of ["", "app"]) {
      const { page, errors } = await open(390, 844, path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
      await page.close();
    }
  }, 60_000);

  it("moves from the landing page to the app and back without a reload", async (t) => {
    if (!browser) return t.skip();
    const { page, errors } = await open(1400, 900);
    // Connect wallet is in the header on every page.
    expect(await page.locator(".topbar").getByRole("button", { name: "Connect wallet" }).count()).toBe(1);
    await page.locator(".hero").getByRole("link", { name: "Get started" }).click();
    await page.getByRole("heading", { name: "Connect a wallet" }).waitFor();
    expect(await page.locator(".topbar").getByRole("button", { name: "Connect wallet" }).count()).toBe(1);
    expect(new URL(page.url()).pathname).toBe("/app");
    await page.goBack();
    await page.locator("ol.run").first().waitFor();
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
