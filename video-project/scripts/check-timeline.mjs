import { LINES, SHOTS, DURATION, shotAt } from '../src/film.js';

let ok = true;
const fail = (m) => { console.log('FAIL ' + m); ok = false; };

console.log(`shots ${SHOTS.length}, lines ${LINES.length}, duration ${DURATION}`);

// shots must tile the timeline with no gaps or overlaps
let cursor = 0;
for (const s of SHOTS) {
  if (Math.abs(s.a - cursor) > 0.001) fail(`${s.id} starts at ${s.a}, expected ${cursor}`);
  if (s.b <= s.a) fail(`${s.id} has a non-positive length`);
  cursor = s.b;
}
if (Math.abs(cursor - DURATION) > 0.001) fail(`timeline ends at ${cursor}, duration is ${DURATION}`);

const ids = new Set();
for (const s of SHOTS) {
  if (ids.has(s.id)) fail(`duplicate shot id ${s.id}`);
  ids.add(s.id);
}

// narration must not overlap itself and must be readable
let prevEnd = 0;
for (const l of LINES) {
  if (l.a < prevEnd - 0.01) fail(`${l.id} overlaps the previous line`);
  if (l.b <= l.a) fail(`${l.id} has a non-positive duration`);
  const dur = l.b - l.a;
  const cps = l.text.length / dur;
  if (cps > 16) fail(`${l.id} is ${cps.toFixed(1)} chars/s — too fast`);
  if (dur > 8.5) fail(`${l.id} holds for ${dur.toFixed(1)}s — too long`);
  prevEnd = l.b;
}

// every screen shot that carries an annotation must have room on screen for it
for (const s of SHOTS) {
  if (!s.anno) continue;
  const a = s.anno;
  if (a.x < 0.15 || a.x + a.w > 0.82) fail(`${s.id} annotation spills into the page margin`);
  if (a.y + a.h > 0.95) fail(`${s.id} annotation runs off the bottom`);
}

console.log(ok ? 'TIMELINE OK' : 'TIMELINE HAS PROBLEMS');
process.exit(ok ? 0 : 1);
