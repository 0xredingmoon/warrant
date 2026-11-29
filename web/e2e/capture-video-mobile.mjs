/**
 * Captures the mobile-viewport stills the demo video uses on the phone mockup.
 *
 * Run:  node e2e/capture-video-mobile.mjs
 *
 * Same rule as capture-video-shots.mjs: these are the real live site, not a mock-up. Dark theme is
 * forced because the desktop stills with it (the site follows prefers-color-scheme and the video is
 * cut together from both). No wallet, no clicks that sign anything: the attack shot is the panel
 * *before* the buttons are pressed, so this script never changes an on-chain counter.
 *
 * Output: web/.shots/video/mobile/NN-name.png at 1170x2532 (390x844 CSS at 3x) + facts.json
 */
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CHROME = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
].find((p) => existsSync(p));

const BASE = process.env.WEB_URL ?? "https://0xredingmoon.github.io/warrant/";
const OUT = process.env.OUT ?? join(import.meta.dirname, "..", "..", ".shots", "video", "mobile");
const CSS_W = 375; // iPhone 8 viewport: its blank screen in the photo is 1208x2145 (0.5632)
const CSS_H = 667;
const DSF = 3; // the phone screen is 1260px tall in the final 1080p plate after perspective fitting

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[${new Date().toLocaleTimeString()}] ${m}`);

mkdirSync(OUT, { recursive: true });
const facts = {};

const shot = async (page, name, note = "") => {
  await page.evaluate(() => document.fonts.ready);
  await sleep(400);
  await page.screenshot({ path: join(OUT, `${name}.png`), type: "png" });
  facts[name] = await page.evaluate(() => ({
    scrollY: Math.round(window.scrollY),
    innerW: innerWidth,
    innerH: innerHeight,
    bg: getComputedStyle(document.documentElement).backgroundColor,
    body: document.body.innerText.replace(/\n{3,}/g, "\n\n"),
  }));
  log(`  shot ${name} (scrollY ${facts[name].scrollY}, bg ${facts[name].bg}) ${note}`);
};

/** the page is long; bring a selector to a known height so the composition is predictable */
const park = async (page, selector, offset = 0) => {
  await page.evaluate(
    (sel, off) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`no element for ${sel}`);
      const y = el.getBoundingClientRect().top + window.scrollY + off;
      window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
    },
    selector,
    offset,
  );
  await sleep(900);
};

const parkText = async (page, text, offset = 0) => {
  await page.evaluate(
    (t, off) => {
      const all = [...document.querySelectorAll("h1, h2, h3, section, article, div")];
      const el = all.find((e) => e.textContent?.trim().startsWith(t) && e.getBoundingClientRect().height > 30);
      if (!el) throw new Error(`no element starting with ${t}`);
      const y = el.getBoundingClientRect().top + window.scrollY + off;
      window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
    },
    text,
    offset,
  );
  await sleep(900);
};

const main = async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars", `--force-device-scale-factor=${DSF}`, "--font-render-hinting=none"],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: CSS_W, height: CSS_H, deviceScaleFactor: DSF, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  page.on("console", (m) => {
    if (m.type() === "error") log(`  console: ${m.text().slice(0, 160)}`);
  });

  log("hero");
  await page.goto(BASE, { waitUntil: "networkidle2", timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);
  // the live block number means the chain read has landed; nothing on this page is a placeholder after it
  await page
    .waitForFunction(() => /block \d{6,}/.test(document.body.innerText), { timeout: 90000, polling: 400 })
    .catch(() => log("  (block number never appeared)"));
  await sleep(2000);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(700);
  const hero = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  if (!/rgb\(1[0-9],\s*1[0-9],\s*1[0-9]\)|rgb\(0, 0, 0\)/.test(hero)) log(`  WARNING: hero background is ${hero}, expected dark`);
  await shot(page, "01-hero", "landing, top");

  // the decisions card, alone: six rows, three BLOCKED, one WAITS FOR YOU, two PAID
  await park(page, ".hero-facts", -140);
  await shot(page, "02-hero-facts", "the decisions card");

  log("attack");
  await parkText(page, "Try the attack", -90);
  await shot(page, "03-attack", "attack panel, before any click");

  log("dashboard");
  await page.goto(`${BASE}#app`, { waitUntil: "networkidle2", timeout: 90000 });
  await page.waitForFunction(() => !!document.querySelector(".vitals"), { timeout: 60000 }).catch(() => log("  (no vitals)"));
  await page
    .waitForFunction(
      () => {
        const vs = [...document.querySelectorAll(".vitals .v")].map((e) => e.innerText.trim());
        return vs.length >= 4 && vs.every((t) => t && !t.startsWith("—"));
      },
      { timeout: 90000, polling: 400 },
    )
    .catch(() => log("  (a vital stayed at an em dash)"));
  await sleep(2500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(700);
  await shot(page, "04-vault", "four figures");

  await parkText(page, "Mandates", -110);
  await sleep(2000);
  await shot(page, "05-mandates", "mandate cards");

  writeFileSync(join(OUT, "facts.json"), JSON.stringify(facts, null, 2));
  log(`facts.json written (${Object.keys(facts).length} shots)`);
  await browser.close();
};

main().catch((e) => {
  console.error("CAPTURE FAILED:", e?.stack ?? e);
  process.exit(1);
});
