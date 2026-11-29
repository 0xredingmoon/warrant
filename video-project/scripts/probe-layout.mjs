/**
 * Layout probe: loads the composition in Chrome and reports measured geometry and
 * text metrics at chosen times, so layout can be verified without looking at a picture.
 *
 *   node scripts/probe-layout.mjs 2.5,17,43,150
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, createReadStream, statSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve, extname, normalize } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
/** First Chrome/Chromium on this machine that exists: CHROME_BIN, a Playwright install, or the OS default. */
function findChrome() {
  const candidates = [];
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const pw = join(local, 'ms-playwright');
    if (existsSync(pw)) {
      for (const dir of readdirSync(pw)) {
        if (!dir.startsWith('chromium-')) continue;
        candidates.push(
          join(pw, dir, 'chrome-win64', 'chrome.exe'),
          join(pw, dir, 'chrome-win', 'chrome.exe'),
        );
      }
    }
    candidates.push(join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  candidates.push(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  );
  return candidates.find((c) => existsSync(c)) || 'chrome';
}
const CHROME = process.env.CHROME_BIN || findChrome();
const TIMES = (process.argv[2] || '2.5,17,43,150').split(',').map(Number);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json' };
const server = createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const port = 9611;
const profile = join(ROOT, 'tmp', 'probe-profile');
mkdirSync(profile, { recursive: true });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, '--disable-gpu',
  '--hide-scrollbars', '--window-size=1920,1080', '--force-device-scale-factor=1',
  '--no-first-run', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore', windowsHide: true });

let target;
for (let i = 0; i < 60; i++) {
  await sleep(250);
  try {
    const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = l.find((t) => t.type === 'page');
    if (target) break;
  } catch { }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result);
  }
});
await new Promise((r) => ws.addEventListener('open', r));
const send = (method, params = {}) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
});

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${ORIGIN}/src/index.html` });
for (let i = 0; i < 100; i++) {
  await sleep(150);
  const r = await send('Runtime.evaluate', { expression: '!!window.__filmReady', returnByValue: true });
  if (r.result.value) break;
}

const PROBE = (t) => `(() => {
  window.renderAt(${t});
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
             op: +parseFloat(cs.opacity).toFixed(2), vis: cs.visibility };
  };
  const caps = Array.from(document.querySelectorAll('.cap'))
    .filter(e => parseFloat(getComputedStyle(e).opacity) > 0.05)
    .map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent.slice(0,58),
      x:+r.x.toFixed(0), y:+r.y.toFixed(0), w:+r.width.toFixed(0), h:+r.height.toFixed(0),
      rh: Math.round(r.height / parseFloat(getComputedStyle(e).lineHeight) || 1) }; });
  const on = Array.from(document.querySelectorAll('.shot')).filter(e => e.classList.contains('on')).map(e => e.id);
  const img = document.querySelector('.shot.on img');
  return JSON.stringify({ t: ${t}, activeShots: on,
    camera: getComputedStyle(document.getElementById('plane')).transform,
    blur: getComputedStyle(document.getElementById('plane')).filter,
    browser: box('.shot.on .browser'), img: img ? { src: img.getAttribute('src'), ...box('.shot.on img') } : null,
    coverCopy: box('#sh-cover.on .cover-copy'), injectCard: box('.shot.on .inject-card'),
    closerCopy: box('#sh-closer.on .cover-copy'),
    caps }, null, 1);
})()`;

for (const t of TIMES) {
  const r = await send('Runtime.evaluate', { expression: PROBE(t), returnByValue: true });
  if (r.exceptionDetails) { console.log('ERR at', t, r.exceptionDetails.text); continue; }
  console.log(r.result.value);
}

ws.close(); chrome.kill(); server.close();
