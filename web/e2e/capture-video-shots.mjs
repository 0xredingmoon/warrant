/**
 * Captures the stills the demo video is built from.
 *
 * Run:  node e2e/capture-video-shots.mjs
 *
 * Why stills and not a screen recording: every frame here is the real live site at 2x device pixels, so the camera
 * work in ffmpeg can push into the numbers without turning text to mush. Nothing is staged — the attack buttons sign
 * and submit real transactions and the refusal that comes back is the vault's own.
 *
 * Output: web/.shots/video/NN-name.png (3840x2160) plus facts.json, the text actually on screen in each shot.
 */
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
].find((p) => existsSync(p));

const BASE = process.env.WEB_URL ?? "https://0xredingmoon.github.io/warrant/";
const OUT = process.env.OUT ?? join(import.meta.dirname, "..", "..", ".shots", "video");
const CSS_W = 1920;
const CSS_H = 1080;
const DSF = 2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[${new Date().toLocaleTimeString()}] ${m}`);

mkdirSync(OUT, { recursive: true });

const facts = {};
const shot = async (page, name, note = "") => {
  // settle: no scroll animation, fonts ready, one paint
  await page.evaluate(() => document.fonts.ready);
  await sleep(350);
  const file = join(OUT, `${name}.png`);
  await page.screenshot({ path: file, type: "png" });
  // record what is actually on screen, so a caption can be checked against the frame it sits on
  facts[name] = await page.evaluate(() => ({
    title: document.title,
    scrollY: Math.round(window.scrollY),
    body: document.body.innerText.replace(/\n{3,}/g, "\n\n"),
  }));
  log(`  shot ${name} (scrollY ${facts[name].scrollY}) ${note}`);
};

/** scroll so that the element with this selector sits at `offset` from the top of the viewport */
const park = async (page, selector, offset = 0) => {
  await page.evaluate((sel, off) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`no element for ${sel}`);
    const y = el.getBoundingClientRect().top + window.scrollY + off;
    window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
  }, selector, offset);
  await sleep(900);
};

/** scroll so an element with this text is at `offset` in the viewport */
const parkText = async (page, text, offset = 0) => {
  await page.evaluate((t, off) => {
    const all = [...document.querySelectorAll("h1, h2, h3, section, article, div")];
    const el = all.find((e) => e.textContent?.trim().startsWith(t) && e.getBoundingClientRect().height > 30);
    if (!el) throw new Error(`no element starting with ${t}`);
    const y = el.getBoundingClientRect().top + window.scrollY + off;
    window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
  }, text, offset);
  await sleep(900);
};

const waitForText = (page, sel, re, timeout = 90000) =>
  page.waitForFunction(
    (s, src) => new RegExp(src).test(document.querySelector(s)?.innerText ?? ""),
    { timeout, polling: 400 },
    sel,
    re.source,
  );

const main = async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars", "--force-device-scale-factor=" + DSF, "--font-render-hinting=none", "--disable-lcd-text"],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: CSS_W, height: CSS_H, deviceScaleFactor: DSF });
  page.on("console", (m) => { if (m.type() === "error") log(`  console: ${m.text().slice(0, 160)}`); });

  log("landing");
  await page.goto(BASE, { waitUntil: "networkidle2", timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);
  // wait for the live block number so the footer line is not a placeholder
  await waitForText(page, "body", /block \d{6,}/, 90000).catch(() => log("  (block number never appeared)"));
  await sleep(2500);

  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(800);
  await shot(page, "01-hero", "landing, top");

  // the decisions card on the right of the hero, on its own, for a tight crop
  await park(page, ".hero-facts", -40);
  await shot(page, "02-hero-facts", "hero facts strip");

  // SCENE 2 — the attack
  log("attack panel");
  await parkText(page, "Try the attack", -120);
  await shot(page, "03-attack-idle", "before either click");

  const clickButton = async (text) => {
    await page.evaluate((t) => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(t) && !x.disabled);
      if (!b) throw new Error(`no button ${t}`);
      b.scrollIntoView({ block: "center", behavior: "instant" });
    }, text);
    await sleep(700);
    await page.evaluate((t) => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(t) && !x.disabled);
      b.click();
    }, text);
  };

  log("  clicking Try the overspend");
  await clickButton("Try the overspend");
  // catch the running state while it is actually running
  const running = await page
    .waitForFunction(() => /Running/.test(document.querySelector("#try-the-attack")?.innerText ?? ""), { timeout: 15000, polling: 120 })
    .then(() => true)
    .catch(() => false);
  if (running) {
    await park(page, "#try-the-attack", -60);
    await shot(page, "04-attack-running", "button says Running");
  } else {
    log("  (never saw the Running state)");
  }
  await waitForText(page, "#try-the-attack", /Refused on-chain/, 120000);
  await sleep(2000);
  await park(page, "#try-the-attack", -60);
  await shot(page, "05-attack-refused-1", "first refusal landed");

  log("  clicking Try the off-list payment");
  await clickButton("Try the off-list payment");
  await page
    .waitForFunction(
      () => (document.querySelector("#try-the-attack")?.innerText.match(/Refused on-chain/g) ?? []).length >= 2,
      { timeout: 120000, polling: 400 },
    )
    .catch(() => log("  (second refusal never landed)"));
  await sleep(2500);
  await park(page, "#try-the-attack", -60);
  await shot(page, "06-attack-refused-2", "both refusals");

  // the explorer, to prove the refusal is a transaction
  const txUrls = await page.evaluate(() =>
    [...document.querySelectorAll("#try-the-attack a")]
      .map((a) => a.href)
      .filter((h) => /explorer/.test(h) && /tx\//.test(h)),
  );
  log(`  tx links: ${txUrls.length}`);
  if (txUrls[0]) {
    await page.goto(txUrls[0], { waitUntil: "networkidle2", timeout: 90000 });
    await sleep(4000);
    await shot(page, "07-explorer-tx-top", "explorer tx page");
    // bring the logs, where PaymentRefused lives, into frame
    const moved = await page.evaluate(() => {
      const hit = [...document.querySelectorAll("*")].find((e) => /PaymentRefused/.test(e.textContent ?? "") && e.children.length === 0);
      if (!hit) return false;
      hit.scrollIntoView({ block: "center", behavior: "instant" });
      return true;
    });
    log(`  PaymentRefused on page: ${moved}`);
    await sleep(1200);
    await shot(page, "08-explorer-paymentrefused", "the log line");
  }

  // SCENE 3 — the vault
  log("dashboard");
  await page.goto(`${BASE}#app`, { waitUntil: "networkidle2", timeout: 90000 });
  await page.waitForFunction(() => !!document.querySelector(".vitals"), { timeout: 60000 }).catch(() => log("  (no vitals)"));
  // numbers fill in from the chain; wait until none of the four is a placeholder
  await page
    .waitForFunction(
      () => {
        const vs = [...document.querySelectorAll(".vitals .v")].map((e) => e.innerText.trim());
        return vs.length === 4 && vs.every((t) => t && !t.startsWith("—"));
      },
      { timeout: 90000, polling: 500 },
    )
    .catch(() => log("  (a vital stayed at an em dash)"));
  await sleep(3000);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(800);
  await shot(page, "09-vault-vitals", "four numbers + header");

  await parkText(page, "Mandates", -110);
  await sleep(2500);
  await shot(page, "10-mandates", "both mandate cards");

  // each mandate card on its own, for the tight crop on the meters
  const m1 = await page.evaluate(() => {
    const el = document.querySelector('article.mandate[aria-label="Mandate 1"]');
    if (!el) return null;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    return el.getBoundingClientRect().height;
  });
  if (m1) { await sleep(900); await shot(page, "11-mandate-1", "mandate #1"); }
  const m2 = await page.evaluate(() => {
    const el = document.querySelector('article.mandate[aria-label="Mandate 2"]');
    if (!el) return null;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    return el.getBoundingClientRect().height;
  });
  if (m2) { await sleep(900); await shot(page, "12-mandate-2", "mandate #2"); }

  // SCENE 4 — the record
  log("activity");
  await parkText(page, "Activity", -110);
  await sleep(3000);
  await shot(page, "13-activity-top", "newest entries");
  await page.evaluate(() => window.scrollBy({ top: 620, behavior: "instant" }));
  await sleep(1600);
  await shot(page, "14-activity-lower", "the refusals in the list");
  await page.evaluate(() => window.scrollBy({ top: 620, behavior: "instant" }));
  await sleep(1600);
  await shot(page, "15-activity-end", "end of the list");

  // the balance panel, for the scene about where the money is
  await parkText(page, "Balance", -110);
  await sleep(1200);
  await shot(page, "16-balance", "balance panel");

  // SCENE 5 — proof
  log("proof");
  await page.goto(`${BASE}`, { waitUntil: "networkidle2", timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);
  await sleep(2500);
  await parkText(page, "Proof you can check", -110);
  await sleep(2500);
  await shot(page, "17-proof", "both proof cards");
  await page.evaluate(() => window.scrollBy({ top: 560, behavior: "instant" }));
  await sleep(1600);
  await shot(page, "18-proof-detail", "kernel account facts");

  // SCENE 6 — code and close
  log("code + footer");
  await parkText(page, "Integrate", -110);
  await sleep(1800);
  await shot(page, "19-code", "the code block");
  await parkText(page, "Read the code that holds the money", -110);
  await sleep(1500);
  await shot(page, "20-verified", "verified contracts + footer line");
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await sleep(1500);
  await shot(page, "21-footer", "very bottom");

  writeFileSync(join(OUT, "facts.json"), JSON.stringify(facts, null, 2));
  log(`facts.json written (${Object.keys(facts).length} shots)`);
  await browser.close();

  // a full-page contact sheet is not needed; the per-shot facts file is the record.
};

main().catch((e) => {
  console.error("CAPTURE FAILED:", e?.stack ?? e);
  process.exit(1);
});
