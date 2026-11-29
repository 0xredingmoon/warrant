/**
 * Captures the one still the main capture run missed: the explorer's Logs tab, where the PaymentRefused event is
 * decoded.
 *
 * Run:  node e2e/capture-explorer-logs.mjs
 *
 * Deliberately standalone. The full run (capture-video-shots.mjs) has to fire two real refusals to photograph them,
 * which bumps the on-chain counters and invalidates every frame already reviewed. The transaction hash is known, so
 * this needs no transaction at all — it only reads a page that is already on the chain explorer.
 *
 * Output: web/.shots/video/08-explorer-paymentrefused.png (3840x2160) plus the text on screen, for the caption check.
 */
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
].find((p) => existsSync(p));

const OUT = process.env.OUT ?? join(import.meta.dirname, "..", "..", ".shots", "video");
const CSS_W = 1920;
const CSS_H = 1080;
const DSF = 2;

/** The first refusal, caused live by the "Try the overspend" button. */
const TX = "0x4c550ea5efe516de52efe9cf3b46b748f54c80b0226715c3e64498d1ea84d43d";
const URL = `https://explorer-test.qday.info/tx/${TX}?tab=logs`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[${new Date().toLocaleTimeString()}] ${m}`);

mkdirSync(OUT, { recursive: true });

const main = async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars", "--force-device-scale-factor=" + DSF, "--font-render-hinting=none", "--disable-lcd-text"],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: CSS_W, height: CSS_H, deviceScaleFactor: DSF });

  log(`opening ${URL}`);
  await page.goto(URL, { waitUntil: "networkidle2", timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);

  // the decoded event is the whole point of the frame; wait for it rather than for a timer
  await page
    .waitForFunction(() => /PaymentRefused/.test(document.body.innerText), { timeout: 60000, polling: 400 })
    .catch(() => log("  (PaymentRefused never rendered)"));
  await sleep(2500);

  // Frame the decode table: the tabs at the top, then Parameter/Value through Topics. Scrolling to put the tab bar
  // ~150px down leaves the table and the Topics block inside one 1080-high frame.
  const at = await page.evaluate(() => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => /^Logs$/i.test(t.textContent.trim()));
    if (!tab) return null;
    const y = tab.getBoundingClientRect().top + window.scrollY - 150;
    window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
    return { scrollY: Math.round(window.scrollY), found: !!tab };
  });
  log(`  tabs found: ${at?.found}, scrollY ${at?.scrollY}`);
  await sleep(1200);

  const file = join(OUT, "08-explorer-paymentrefused.png");
  await page.screenshot({ path: file, type: "png" });
  log(`  shot ${file}`);

  const body = await page.evaluate(() => document.body.innerText.replace(/\n{3,}/g, "\n\n"));
  writeFileSync(join(OUT, "08-explorer-paymentrefused.txt"), body);
  log(`  text written (${body.length} chars)`);

  await browser.close();
};

main().catch((e) => {
  console.error("CAPTURE FAILED:", e?.stack ?? e);
  process.exit(1);
});
