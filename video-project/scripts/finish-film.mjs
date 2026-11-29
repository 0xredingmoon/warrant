/**
 * Finishes the film: burns the captions into the picture, ducks the score under
 * them, and writes the delivery file.
 *
 *   node scripts/finish-film.mjs <input.mp4> <output.mp4> [--srt captions.srt] [--music assets/score-master.wav]
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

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
const args = process.argv.slice(2);
const [input, output] = args;
if (!input || !output) {
  console.error('usage: node scripts/finish-film.mjs <in.mp4> <out.mp4> [--srt f] [--music f]');
  process.exit(2);
}
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const srtPath = opt('srt', null); // captions are animated inside the composition by default
const musicPath = opt('music', join(ROOT, 'assets', 'score-master.wav'));
const gain = Number(opt('gain', 0.30));

const toSec = (s) => {
  const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s.trim());
  if (!m) return 0;
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
};
const tstamp = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = (s % 60).toFixed(3).padStart(6, '0');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec}`;
};

const cues = srtPath && existsSync(srtPath)
  ? readFileSync(srtPath, 'utf8').trim().split(/\r?\n\r?\n+/).map((b) => {
      const L = b.split(/\r?\n/);
      const [a, z] = L[1].split('-->');
      return { start: toSec(a), end: toSec(z), text: L.slice(2).join(' ').trim() };
    })
  : [];

/* captions are burned with drawtext; a filter argument cannot carry a colon
   unescaped, and a Windows path is full of them */
const esc = (t) => t
  .replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:')
  .replace(/%/g, '\\%').replace(/\r?\n/g, ' ');

const fontPath = join(ROOT, 'fonts', 'Inter-Medium.ttf')
  .split('\\').join('/').replace(':', '\\:');

const filters = cues.map((c) =>
  `drawtext=text='${esc(c.text)}':fontfile='${fontPath}':fontsize=34:fontcolor=0xF2F0EC` +
  `:line_spacing=8:shadowcolor=0x000000@0.9:shadowx=0:shadowy=2` +
  `:x=(w-tw)/2:y=h-th-64` +
  `:enable='between(t,${c.start.toFixed(3)},${(c.end - 0.08).toFixed(3)})'`,
);
// The handle is drawn by the composition itself (#handle). Stamping it here as well
// printed it twice in the corner, so this pass stays hands-off unless asked.
if (opt('handle', 'off') === 'on') {
  filters.push(
    `drawtext=text='@0xredingmoon':fontfile='${fontPath}':fontsize=20:fontcolor=0xFFFFFF@0.26` +
    `:x=w-tw-36:y=h-th-26`,
  );
}

const hasMusic = existsSync(musicPath);
const ff = ['-y', '-hide_banner', '-loglevel', 'error', '-i', input];
if (hasMusic) ff.push('-i', musicPath);
ff.push('-vf', filters.length ? filters.join(',') : 'null');

if (hasMusic) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
    '-of', 'csv=p=0', input], { encoding: 'utf8' });
  const dur = parseFloat(probe.stdout.trim()) || 0;
  const fadeAt = Math.max(0, dur - 6.0);
  ff.push(
    '-af', `volume=${gain},afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeAt.toFixed(3)}:d=6`,
    '-map', '0:v', '-map', '1:a', '-shortest',
  );
} else {
  ff.push('-an');
}

/* The finish pass re-encodes the picture after muxing in the soundtrack, so it benefits
   from the same GPU/CPU choice the renderer makes: NVENC is ~3x faster here too. */
const encoderPref = opt('encoder', 'auto');
const hasNvenc = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' })
  .stdout.includes('h264_nvenc');
const useGpu = encoderPref === 'gpu' || (encoderPref === 'auto' && hasNvenc);

ff.push(
  ...(useGpu
    ? ['-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr',
       '-cq', '19', '-b:v', '0', '-maxrate', '60M', '-bufsize', '120M']
    : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '17']),
  '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
);
if (hasMusic) ff.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000');
ff.push(output);

const r = spawnSync('ffmpeg', ff, { stdio: 'inherit', windowsHide: true });
if (r.status !== 0) { console.error('ffmpeg exited ' + r.status); process.exit(1); }
console.log(`wrote ${output}: ${cues.length} captions${hasMusic ? `, score at ${gain}` : ', silent'}`);
