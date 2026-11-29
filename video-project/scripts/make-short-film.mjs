/**
 * Builds the 60-second cut from the finished master, so both versions are the
 * same film at two lengths and cannot drift apart.
 *
 *   node scripts/make-short-film.mjs <master.mp4> <renders/warrant-60s.mp4>
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const [master, out] = process.argv.slice(2);
if (!master || !out) {
  console.error('usage: node scripts/make-short-film.mjs <master.mp4> <out.mp4>');
  process.exit(2);
}
const TMP = join(ROOT, 'tmp', 'short');
mkdirSync(TMP, { recursive: true });

/* ten beats of the master, each a contiguous run of the same shot list, chosen so
   the short still has a beginning, an attack, a proof and a close. They sum to 60. */
const BEATS = [
  { id: 's01-cover',    from: 0.6,   to: 5.6 },   // 5.0
  { id: 's02-laptop',   from: 8.4,   to: 13.4 },  // 5.0
  { id: 's03-inject',   from: 25.0,  to: 30.0 },  // 5.0
  { id: 's04-ask',      from: 32.0,  to: 37.0 },  // 5.0
  { id: 's05-refused',  from: 40.4,  to: 45.4 },  // 5.0
  { id: 's06-explorer', from: 57.0,  to: 63.0 },  // 6.0
  { id: 's07-mandates', from: 85.6,  to: 91.6 },  // 6.0
  { id: 's08-activity', from: 112.0, to: 118.0 }, // 6.0
  { id: 's09-code',     from: 131.0, to: 137.0 }, // 6.0
  { id: 's10-close',    from: 148.4, to: 159.4 }, // 11.0
];

const total = BEATS.reduce((a, b) => a + (b.to - b.from), 0);
console.log(`beats sum to ${total.toFixed(2)}s`);

const run = (args, label) => {
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) throw new Error(`ffmpeg failed on ${label}`);
};

const files = BEATS.map((b) => {
  const f = join(TMP, b.id + '.mp4');
  run(['-y', '-hide_banner', '-loglevel', 'error',
    '-ss', String(b.from), '-i', master, '-t', (b.to - b.from).toFixed(3),
    '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17',
    '-pix_fmt', 'yuv420p', f], b.id);
  return f;
});

const list = join(TMP, 'list.txt');
const { writeFileSync } = await import('node:fs');
writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'));

run(['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0',
  '-i', list, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '30', out], 'concat');

const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
  '-of', 'csv=p=0', out], { encoding: 'utf8' });
console.log(`wrote ${out} (${parseFloat(p.stdout).toFixed(3)}s)`);
