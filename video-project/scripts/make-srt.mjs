/**
 * Writes captions.srt straight from the film's own line table, so the subtitles
 * cannot drift away from the picture they describe.
 *
 *   node scripts/make-srt.mjs [captions.srt]
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LINES, DURATION } from '../src/film.js';

const ROOT = resolve(import.meta.dirname, '..');
const out = process.argv[2] || join(ROOT, 'captions.srt');

const stamp = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = (s % 60).toFixed(3).padStart(6, '0');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${rest}`;
};

/** wrap to at most ~46 characters on two lines, which is what stays readable */
function wrap(text, max = 46) {
  if (text.length <= max) return text;
  const words = text.split(' ');
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const score = Math.max(a.length, b.length);
    if (!best || score < best.score) best = { a, b, score };
  }
  return best.a + '\n' + best.b;
}

let srt = '';
LINES.forEach((l, i) => {
  const end = Math.min(l.b, DURATION - 0.1);
  srt += `${i + 1}\n${stamp(l.a)} --> ${stamp(end)}\n${wrap(l.text)}\n\n`;
});

writeFileSync(out, srt, 'utf8');
const chars = LINES.reduce((n, l) => n + l.text.length, 0);
const time = LINES.reduce((n, l) => n + (l.b - l.a), 0);
console.log(`wrote ${out}: ${LINES.length} cues, ${time.toFixed(1)}s spoken, ${(chars / time).toFixed(1)} chars/s average`);
