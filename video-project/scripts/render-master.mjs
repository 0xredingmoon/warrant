/**
 * Renders the whole film in bounded chunks, restarting Chrome between them.
 *
 * Chunk boundaries and per-chunk frame order are unchanged from the sequential version:
 * each chunk is rendered start-to-finish by one fresh Chrome, in exactly the same order it
 * would have been rendered sequentially. That is what makes the output identical — the
 * composition's pixels depend on the order frames were rendered in, so only whole chunks
 * may be reordered, never frames inside one.
 *
 *   node scripts/render-master.mjs [out.mp4] [--chunk 400] [--encoder auto] [--workers 3]
 *
 * --workers N runs up to N chunks at the same time. N=1 is the sequential render.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, statSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : join(ROOT, 'tmp', 'renders', 'master-silent.mp4');
const flag = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };

const TOTAL = 165;
const CHUNK = Number(flag('chunk', 400));           // frames per Chrome session
const FPS = 30;
const encoder = flag('encoder', 'auto');
const WORKERS = Math.max(1, Math.min(8, Number(flag('workers', '3'))));
const SEGDIR = join(ROOT, 'tmp', 'chunks');
rmSync(SEGDIR, { recursive: true, force: true });
mkdirSync(SEGDIR, { recursive: true });

const frameCount = Math.round(TOTAL * FPS);
const slices = [];
for (let f = 0; f < frameCount; f += CHUNK) {
  const end = Math.min(frameCount, f + CHUNK);
  slices.push({
    index: slices.length,
    from: f / FPS,
    to: end / FPS,
    frames: end - f,
    file: join(SEGDIR, `part-${String(slices.length).padStart(2, '0')}.mp4`),
  });
}

console.log(`rendering ${TOTAL}s (${frameCount} frames) as ${slices.length} chunks of ${CHUNK} frames, ${WORKERS} worker${WORKERS > 1 ? 's' : ''}`);

/* Each concurrent Chrome needs its own profile and debugging port, or the second one
   fails to start. A slice name keeps them apart and makes failed chunks repeatable. */
function renderSlice(s) {
  const tag = `slice-${s.index}`;
  return new Promise((resolveP, reject) => {
    const child = spawn(process.execPath, [
      join(ROOT, 'scripts', 'render-film.mjs'), s.file,
      '--from', String(s.from), '--to', String(s.to),
      '--fps', String(FPS), '--encoder', encoder,
      '--slice-tag', tag,
    ], {
      cwd: ROOT,
      stdio: ['ignore', 'inherit', 'inherit'],
      windowsHide: true,
      env: { ...process.env, SLICE_TAG: tag },
    });
    child.on('close', (code) => {
      if (code === 0 && existsSync(s.file) && statSync(s.file).size > 1000) resolveP();
      else reject(new Error(`chunk ${s.index + 1} failed (exit ${code})`));
    });
  });
}

/* Remove stale profiles from an earlier attempt; a wedged Chrome can hold its profile
   and sabotage the next run. */
function clearProfiles() {
  for (const s of slices) {
    try { rmSync(join(ROOT, 'tmp', `chrome-profile-slice-${s.index}`), { recursive: true, force: true }); } catch { }
  }
  try { rmSync(join(ROOT, 'tmp', 'chrome-profile'), { recursive: true, force: true }); } catch { }
}
clearProfiles();

function freeSpaceMB(p) {
  const r = spawnSync('powershell', ['-NoProfile', '-Command',
    `[math]::Floor((Get-PSDrive -Name '${p[0]}').Free/1MB)`], { encoding: 'utf8', windowsHide: true });
  return Number((r.stdout || '0').trim()) || 0;
}

const t_all = Date.now();
const queue = [...slices];
const results = [];
let active = 0;

await new Promise((resolveAll) => {
  const pump = () => {
    if (queue.length === 0 && active === 0) return resolveAll();
    while (active < WORKERS && queue.length) {
      const s = queue.shift();
      active++;
      const t0 = Date.now();
      process.stdout.write(`[start] chunk ${s.index + 1}/${slices.length}  ${s.from.toFixed(2)}s..${s.to.toFixed(2)}s\n`);
      renderSlice(s).then(() => {
        const secs = (Date.now() - t0) / 1000;
        results.push({ index: s.index, secs, frames: s.frames });
        console.log(`[done ] chunk ${s.index + 1}/${slices.length}  ${secs.toFixed(0)}s  ${(s.frames / secs).toFixed(2)} fps`);
      }, (e) => {
        console.error(`[FAIL ] ${e.message}`);
        queue.push(s); // retry once more, this slice's semantics are unchanged
      }).finally(() => {
        active--;
        pump();
      });
    }
  };
  pump();
});

const totalSecs = (Date.now() - t_all) / 1000;
results.sort((a, b) => a.index - b.index);
console.log(`\nall chunks rendered in ${totalSecs.toFixed(1)}s (${(frameCount / totalSecs).toFixed(2)} fps aggregate)`);

/* join. Remux first; if the parts disagree on parameters, re-encode instead. */
const listFile = join(SEGDIR, 'list.txt');
writeFileSync(listFile, slices.map((s) => `file '${s.file.replace(/\\/g, '/')}'`).join('\n'));

console.log('\njoining…');
let r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error',
  '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', out],
  { stdio: 'inherit', windowsHide: true });

if (r.status !== 0 || !existsSync(out)) {
  console.log('stream copy refused, re-encoding the join');
  r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '16',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out],
    { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) { console.error('join failed'); process.exit(1); }
}

const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size',
  '-of', 'csv=p=0', out], { encoding: 'utf8' });
console.log(`wrote ${out}  (${probe.stdout.trim()})`);
