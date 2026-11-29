/**
 * Renders the Warrant film: drives the HTML composition in headless Chrome frame by
 * frame, seeking the timeline deterministically, and pipes PNG frames into ffmpeg.
 *
 *   node scripts/render-film.mjs <out.mp4> [--from 0] [--to 165] [--fps 30] [--encoder auto|cpu|gpu]
 *   node scripts/render-film.mjs <out.mp4> --still 12.5,40,80     # single frames to tmp/stills
 *
 * Output is always 1920x1080 at 30fps; use render-master.mjs to render a whole film.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, createReadStream, statSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve, extname, normalize } from 'node:path';

/**
 * Resolve the project root: an explicit ROOT env var wins, then the working directory if it
 * looks like a project (has src/index.html), then the script's own parent. This lets the
 * script live anywhere — inside a project, or in a skill's scripts folder — and still be run
 * against whichever project you are standing in.
 */
const ROOT = (() => {
  if (process.env.FILM_ROOT) return resolve(process.env.FILM_ROOT);
  const cwd = process.cwd();
  if (existsSync(join(cwd, 'src', 'index.html'))) return cwd;
  const beside = resolve(import.meta.dirname, '..');
  if (existsSync(join(beside, 'src', 'index.html'))) return beside;
  return cwd;
})();
const ENTRY = join(ROOT, 'src', 'index.html');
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

const args = process.argv.slice(2);
const out = args[0];
if (!out) {
  console.error('usage: node scripts/render-film.mjs <out.mp4> [--from s] [--to s] [--fps n] [--still t1,t2]');
  process.exit(2);
}
const flag = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const FPS = Number(flag('fps', 30));
const W = 1920, H = 1080;
const STILL = flag('still', null);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- static server: ES modules will not load over file:// ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp',
};
const server = createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const file = normalize(join(ROOT, rel));
  if (process.env.RENDER_DEBUG) console.error(`  [srv] ${req.method} ${rel}`);
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) {
    if (process.env.RENDER_DEBUG) console.error(`  [srv] 404 ${file}`);
    res.writeHead(404); res.end('nope'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream' });
  createReadStream(file).on('error', () => {}).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

/* ---------- chrome + CDP ---------- */
/* Several chunks may render at once, so each process needs its own debugging port and
   its own profile directory. Two Chromes cannot share a profile: the second one exits
   before CDP is up, which is what used to make a parallel attempt fail at once. */
const SLICE = flag('slice-tag', null);
const port = 9400 + Math.floor(Math.random() * 400);
const profileDir = join(ROOT, 'tmp', SLICE ? `chrome-profile-${SLICE}` : 'chrome-profile');
mkdirSync(profileDir, { recursive: true });
if (!existsSync(CHROME)) {
  console.error('chrome not found at ' + CHROME + ' â€” set CHROME_BIN');
  process.exit(2);
}

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${port}`,
  '--disable-gpu', '--hide-scrollbars', '--mute-audio',
  `--window-size=${W},${H}`,
  '--force-device-scale-factor=1',
  '--disable-lcd-text', '--font-render-hinting=none',
  '--no-first-run', '--no-default-browser-check',
  '--disable-features=CalculateNativeWinOcclusion',
  // Without these the Chromium sandbox cannot secure the executable, its network
  // service crashes on startup, and every navigation aborts with net::ERR_ABORTED even
  // though loopback works fine from curl. This only ever loads local files.
  '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
  '--disable-background-networking', '--disable-component-update',
  '--no-proxy-server', '--proxy-bypass-list=*',
  `--user-data-dir=${profileDir}`,
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });

/* surface Chrome's own complaints; silence here hid a crashing network service */
chrome.stderr.on('data', (d) => {
  const s = d.toString();
  if (process.env.RENDER_DEBUG || /Network service|sandbox|ERROR:/.test(s)) {
    process.stderr.write('  [chrome] ' + s);
  }
});

let target = null;
/* A concurrent sibling can keep Chrome busy long enough to delay the target, so this
   waits far longer than one session ever needs. Frame order inside a chunk never
   changes, so waiting longer cannot alter the picture. */
for (let i = 0; i < 240; i++) {
  await sleep(250);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page');
    if (target?.webSocketDebuggerUrl) break;
  } catch { /* not up yet */ }
}
if (!target) { console.error('CDP did not come up'); chrome.kill(); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
let msgId = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
  }
});
await new Promise((r) => ws.addEventListener('open', r));
/**
 * A CDP call that never answers would hang the whole render silently, which is exactly
 * what happened on a long take: Chrome stopped replying mid-capture and the file simply
 * stopped growing. Every request now has a deadline, and the renderer retries the frame.
 */
const send = (method, params = {}, timeoutMs = 25000) =>
  new Promise((res, rej) => {
    const id = ++msgId;
    const timer = setTimeout(() => {
      pending.delete(id);
      rej(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    pending.set(id, {
      res: (v) => { clearTimeout(timer); res(v); },
      rej: (e) => { clearTimeout(timer); rej(e); },
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('page error: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result?.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: W, height: H, deviceScaleFactor: 1, mobile: false,
});
const nav = await send('Page.navigate', { url: `${ORIGIN}/src/index.html` });
console.log('navigate →', JSON.stringify(nav), 'origin', ORIGIN);

/* wait for the composition to say it is ready */
let ready = false;
for (let i = 0; i < 120; i++) {
  await sleep(200);
  try {
    ready = await evaluate('!!window.__filmReady');
    if (ready) break;
  } catch { /* still loading */ }
}
if (!ready) {
  console.error('film never became ready');
  try {
    console.error('href: ' + (await evaluate('location.href')));
    console.error('state: ' + (await evaluate('[!!window.renderAt, document.querySelectorAll(".cap").length, document.images.length].join(",")')));
  } catch (e) { console.error('probe failed: ' + e.message); }
  ws.close(); chrome.kill(); server.close(); process.exit(1);
}
const DUR = await evaluate('window.__duration');
console.log(`composition ready, duration ${DUR}s`);

/* keep the page from throttling while we capture; older Chromium needs isScreenUnlocked too */
try {
  await send('Emulation.setIdleOverride', { isIdle: false, isScreenUnlocked: true });
} catch { /* optional */ }
await send('Page.bringToFront').catch(() => {});

async function grabOnce(t) {
  await evaluate(`window.renderAt(${t})`);
  // two forced style flushes + a paint, then capture
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
  const shot = await send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: false, optimizeForSpeed: true,
  });
  const buf = Buffer.from(shot.data, 'base64');
  if (buf.length < 2000) throw new Error(`suspiciously small frame (${buf.length} B)`);
  return buf;
}

/** Chrome occasionally drops a single capture on a long take; the frame is a pure
    function of time, so simply asking again gives the same picture. */
async function grab(t) {
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await grabOnce(t);
    } catch (e) {
      lastErr = e;
      process.stdout.write(`\n  retry t=${t.toFixed(2)} (${attempt + 1}/4): ${e.message}\n`);
      await sleep(400 * (attempt + 1));
      // nudge the page so a wedged compositor gets a chance to come back
      try { await evaluate('window.renderAt(0), 0'); } catch { }
    }
  }
  throw new Error(`could not capture t=${t.toFixed(2)}: ${lastErr && lastErr.message}`);
}

/* ---------- stills mode ---------- */
if (STILL) {
  const dir = join(ROOT, 'tmp', 'stills');
  mkdirSync(dir, { recursive: true });
  for (const spec of STILL.split(',')) {
    const t = Number(spec);
    const buf = await grab(t);
    const f = join(dir, `t${String(t.toFixed(2)).replace('.', '_')}.png`);
    writeFileSync(f, buf);
    console.log('still', f, buf.length);
  }
  ws.close(); chrome.kill(); server.close();
  process.exit(0);
}

/* ---------- full render ---------- */
const from = Number(flag('from', 0));
const to = Number(flag('to', DUR));
const total = Math.max(1, Math.round((to - from) * FPS));
console.log(`rendering ${from}s..${to}s at ${FPS}fps â†’ ${total} frames`);

/* ---------- choose an encoder ----------
   Measured on this machine (RTX 3060 Ti, i5-11400):
     h264_nvenc : 2.2 s per 10 s of picture  â€” the GPU does the encoding
     libx264 slow: 7.3 s per 10 s of picture  â€” the GPU sits idle
   Capture, not encoding, dominates the wall time, but on a feature film the difference
   is real, so the GPU is used when it is available. `--encoder cpu` forces excellence
   over speed, and `--encoder gpu` refuses to fall back. */
const encoderPref = flag('encoder', 'auto');
const hasNvenc = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' })
  .stdout.includes('h264_nvenc');
let encoder;
if (encoderPref === 'cpu') encoder = 'cpu';
else if (encoderPref === 'gpu') encoder = hasNvenc ? 'gpu' : (() => {
  console.error('--encoder gpu asked for, but ffmpeg has no h264_nvenc'); process.exit(2);
})();
else encoder = hasNvenc ? 'gpu' : 'cpu';

const videoArgs = encoder === 'gpu'
  ? ['-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr',
     '-cq', '19', '-b:v', '0', '-maxrate', '60M', '-bufsize', '120M',
     '-profile:v', 'high', '-pix_fmt', 'yuv420p']
  : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '16',
     '-profile:v', 'high', '-level', '4.2',
     '-x264-params', 'keyint=60:min-keyint=30:scenecut=0'];
console.log(`encoder: ${encoder === 'gpu' ? 'h264_nvenc (GPU)' : 'libx264 preset slow (CPU)'}`);

const ff = spawn('ffmpeg', [
  '-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
  '-vf', 'scale=1920:1080:out_color_matrix=bt709:out_range=tv,format=yuv420p',
  ...videoArgs,
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  '-g', '60',
  '-movflags', '+faststart',
  '-r', String(FPS),
  out,
], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });

/* If ffmpeg dies the pipe closes, and waiting for a drain that will never come hangs
   the render forever. Track the exit and fail loudly instead. */
let ffExit = null;
let ffDead = null;
ff.on('close', (code) => { ffExit = code ?? 1; ffDead = ffDead || `exit ${ffExit}`; });
ff.stdin.on('error', (e) => { ffDead = ffDead || e.message; });
const dieIfDead = () => {
  if (ffDead) throw new Error(`ffmpeg stopped early: ${ffDead}`);
};

const t0 = Date.now();
for (let i = 0; i < total; i++) {
  const t = from + i / FPS;
  const buf = await grab(t);
  dieIfDead();
  if (!ff.stdin.write(buf)) {
    await new Promise((r, reject) => {
      const timer = setTimeout(() => reject(new Error('ffmpeg stopped accepting frames')), 30000);
      const done = (fn) => () => { clearTimeout(timer); ff.removeAllListeners('close'); fn(); };
      ff.stdin.once('drain', done(r));
      ff.once('close', done(() => reject(new Error('ffmpeg exited mid-render'))));
    });
  }
  dieIfDead();
  if (i % 60 === 0 || i === total - 1) {
    const el = (Date.now() - t0) / 1000;
    const rate = (i + 1) / el;
    const eta = rate > 0 ? (total - i - 1) / rate : 0;
    const line = `frame ${i + 1}/${total}  ${el.toFixed(0)}s elapsed  ${rate.toFixed(1)} fps  ~${eta.toFixed(0)}s left`;
    process.stdout.write(`\r  ${line}`);
    // a flush-safe heartbeat, so a stalled render is visible from another shell
    try { writeFileSync(join(ROOT, 'tmp', 'render-progress.txt'), line + '\n'); } catch { }
  }
}
process.stdout.write('\n');
ff.stdin.end();

/* ff may already have closed; waiting on a new 'close' event would hang forever */
const code = ffExit !== null ? ffExit : await new Promise((r) => ff.on('close', r));
ws.close();
chrome.kill();
server.close();
if (code !== 0) { console.error('ffmpeg failed: ' + code); process.exit(1); }
console.log('wrote ' + out);
