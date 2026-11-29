/**
 * Checks that an annotation stays over the same pixel of the screenshot while the
 * shot pushes in and scrolls. That is the defect being fixed: the box used to be laid
 * out in viewport space while the picture was scaled, so the focus slid off target.
 *
 *   node scripts/probe-anno.mjs 45,60,78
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
const TIMES = (process.argv[2] || '45,60,78').split(',').map(Number);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf' };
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

const port = 9721;
const profile = join(ROOT, 'tmp', 'anno-profile');
mkdirSync(profile, { recursive: true });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, '--disable-gpu',
  '--hide-scrollbars', '--window-size=1920,1080', '--force-device-scale-factor=1',
  '--no-first-run', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });

let target;
for (let i = 0; i < 60; i++) {
  await sleep(250);
  try {
    const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = l.find((t) => t.type === 'page'); if (target) break;
  } catch { }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
});
await new Promise((r) => ws.addEventListener('open', r));
const send = (m, p = {}) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p }));
});
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${ORIGIN}/src/index.html` });
for (let i = 0; i < 100; i++) {
  await sleep(150);
  const r = await send('Runtime.evaluate', { expression: '!!window.__filmReady', returnByValue: true });
  if (r.result.value) break;
}

/* For each time: report where the box is on screen, and independently work out where
   the annotated page coordinate should be on screen, using only the image's own rect.
   If those disagree, the annotation is pointing at the wrong pixel. */
const PROBE = (t) => `(() => {
  window.renderAt(${t});
  const on = document.querySelector('.shot.on');
  if (!on || on.id !== 'sh-screen') return JSON.stringify({ t: ${t}, note: 'not a screen shot' });
  const img = document.getElementById('screenImg');
  const box = document.getElementById('annoBox');
  const dim = document.getElementById('annoDim');
  const lab = document.getElementById('annoLabel');
  const ir = img.getBoundingClientRect();
  const br = box.getBoundingClientRect();
  const cs = getComputedStyle(box);
  // where the box's top-left is, expressed as a fraction of the displayed picture
  const fx = (br.left - ir.left) / ir.width;
  const fy = (br.top - ir.top) / ir.height;
  const fw = br.width / ir.width;
  const fh = br.height / ir.height;
  return JSON.stringify({
    t: ${t}, src: img.getAttribute('src').split('/').pop(),
    boxOpacity: +cs.opacity, dimOpacity: +parseFloat(getComputedStyle(dim).opacity),
    pictureOnScreen: { x: +ir.left.toFixed(1), y: +ir.top.toFixed(1), w: +ir.width.toFixed(1), h: +ir.height.toFixed(1) },
    boxOnScreen: { x: +br.left.toFixed(1), y: +br.top.toFixed(1), w: +br.width.toFixed(1), h: +br.height.toFixed(1) },
    fracOfPicture: { x: +fx.toFixed(4), y: +fy.toFixed(4), w: +fw.toFixed(4), h: +fh.toFixed(4) },
    label: document.getElementById('annoLabel').textContent,
    labelOnScreen: (()=>{const r=lab.getBoundingClientRect();return {x:+r.left.toFixed(0),y:+r.top.toFixed(0)};})(),
    boxOutsideViewport: br.left < 0 || br.top < 0 || br.right > 1920 || br.bottom > 1080,
  });
})()`;

for (const t of TIMES) {
  const r = await send('Runtime.evaluate', { expression: PROBE(t), returnByValue: true });
  if (r.exceptionDetails) { console.log('ERR', t, r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); continue; }
  console.log(r.result.value);
}
ws.close(); chrome.kill(); server.close();
