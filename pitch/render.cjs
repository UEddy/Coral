// Renders deck.html to coral-pitch.pdf (1280x720 pages) with Playwright.
// Needs the frontend's fonts installed: just -f frontend/Justfile build
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("file://" + path.join(__dirname, "deck.html"));
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: path.join(__dirname, "coral-pitch.pdf"), width: "1280px", height: "720px", printBackground: true });
  await browser.close();
  console.log("wrote pitch/coral-pitch.pdf");
})();
