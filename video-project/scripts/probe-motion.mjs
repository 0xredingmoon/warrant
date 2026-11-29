/**
 * Motion probe: measures what the composition actually puts on screen at two
 * neighbouring frames, so "is this moving?" can be answered without an eye.
 *
 *   node scripts/probe-motion.mjs 33,45,60,115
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
const TIMES = (process.argv[2] || '33,45,60,115').split(',').map(Number);
const DT = 1 / 30;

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

const port = 9621;
const profile = join(ROOT, 'tmp', 'motion-profile');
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

/* sample the image transform at t and t+dt, and measure the annotation box */
const PROBE = (t) => `(() => {
  const read = (tt) => {
    window.renderAt(tt);
    const on = document.querySelector('.shot.on');
    const img = on ? on.querySelector('img') : null;
    const cs = img ? getComputedStyle(img) : null;
    const ab = document.getElementById('annoBox');
    return {
      t: tt,
      imgTransform: cs ? cs.transform : null,
      imgHeight: cs ? cs.height : null,
      anno: { op: ab ? +parseFloat(getComputedStyle(ab).opacity).toFixed(3) : null,
              left: ab ? +parseFloat(ab.style.left || 0).toFixed(1) : null,
              top: ab ? +parseFloat(ab.style.top || 0).toFixed(1) : null,
              w: ab ? +parseFloat(ab.style.width || 0).toFixed(1) : null,
              h: ab ? +parseFloat(ab.style.height || 0).toFixed(1) : null,
              label: document.getElementById('annoLabel').textContent },
      capOp: Array.from(document.querySelectorAll('.cap'))
        .filter(e => parseFloat(getComputedStyle(e).opacity) > 0.05).length,
    };
  };
  const a = read(${t});
  const b = read(${t} + ${DT});
  return JSON.stringify({ a, b });
})()`;

for (const t of TIMES) {
  const r = await send('Runtime.evaluate', { expression: PROBE(t), returnByValue: true });
  if (r.exceptionDetails) {
    console.log('ERR', t, JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 300));
    continue;
  }
  const { a, b } = JSON.parse(r.result.value);
  const mat = (s) => { const m = /matrix\(([^)]+)\)/.exec(s || ''); return m ? m[1].split(',').map(Number) : null; };
  const ma = mat(a.imgTransform), mb = mat(b.imgTransform);
  let dscale = 0, dy = 0;
  if (ma && mb) { dscale = Math.abs(mb[0] - ma[0]); dy = Math.abs(mb[5] - ma[5]); }
  const annoMoved = a.anno.top !== null && b.anno.top !== null ? Math.abs(b.anno.top - a.anno.top) : 0;
  console.log(
    `t=${String(t).padStart(5)}  scale+${dscale.toFixed(5)}/frame  pageTravel+${dy.toFixed(2)}px/frame  ` +
    `anno(${a.anno.op}) ${a.anno.w}x${a.anno.h}@${a.anno.left},${a.anno.top} moved ${annoMoved.toFixed(2)}px  ` +
    `caps=${a.capOp}  imgH=${a.imgHeight}  "${a.anno.label}"`,
  );
}

ws.close(); chrome.kill(); server.close();
