/**
 * Quality-check harness for the 1920x1080 30 fps product film.
 *
 *   node scripts/qa-film.mjs <video.mp4> [outDir=tmp/qa] [captions.srt]
 *
 * Measures the container, audio levels, silence map, per-second visual motion,
 * flash/clipping, a contact sheet, and caption pacing. Writes report.json,
 * shot-sheet.png, motion-low-*.png and motion-plot.txt into the output dir.
 *
 * Exits 0 when no check fails (warnings allowed), 1 when any check fails.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SAMPLE_FPS = 6;
const SAMPLE_W = 160;
const SAMPLE_H = 90;
const MOTION_WARN = 0.35;
// A held frame never survives an h264 round trip bit-exactly: encoder noise lands a few
// hundredths of a level either way. Treat anything under this as the same frozen frame.
const FREEZE_EPS = 0.05;
const SILENCE_NOISE_DB = -45;
const SILENCE_MIN_SEC = 0.6;
const SILENCE_WARN_SEC = 2.5;
// ffmpeg reports digital silence as a finite floor (-91 dB, -70 LUFS) rather than -inf,
// so "completely silent" has to be judged against the floor, not against -infinity.
const SILENT_FLOOR_DB = -90;
const WHITE_LEVEL = 250;
const BLACK_LEVEL = 5;
const CLIP_WARN_FRACTION = 0.4;
const FPS_TOLERANCE = 0.1;
const SPARK = ' .:-=+*#%@';

const CHECKS = [
  ['container', 'container'],
  ['audio', 'audio levels'],
  ['silence', 'silence map'],
  ['motion', 'motion / stillness'],
  ['clipping', 'flash / clipping'],
  ['sheet', 'contact sheet'],
  ['captions', 'caption coverage'],
];

const registry = new Map();
for (const [name, label] of CHECKS) {
  registry.set(name, {
    name,
    label,
    status: 'pass',
    summary: '',
    notes: [],
    failures: [],
    warnings: [],
    skipped: null,
    data: {},
  });
}

const c = (name) => registry.get(name);
const fail = (name, message) => {
  const k = c(name);
  k.failures.push(message);
  k.status = 'fail';
};
const warn = (name, message) => {
  const k = c(name);
  k.warnings.push(message);
  if (k.status !== 'fail') k.status = 'warn';
};
const skipCheck = (name, message) => {
  const k = c(name);
  k.skipped = message;
  if (k.status === 'pass') k.status = 'skip';
};
const note = (name, message) => c(name).notes.push(message);

const usage = () => {
  console.error('usage: node scripts/qa-film.mjs <video.mp4> [outDir=tmp/qa] [captions.srt]');
};

const argv = process.argv.slice(2);
if (!argv[0]) {
  usage();
  process.exit(2);
}

const videoPath = resolve(argv[0]);
const outDir = resolve(argv[1] ?? join('tmp', 'qa'));
const srtPath = argv[2] ? resolve(argv[2]) : null;

let inputStat;
try {
  inputStat = statSync(videoPath);
} catch {
  console.error(`qa-film: input not found: ${videoPath}`);
  process.exit(2);
}
if (!inputStat.isFile()) {
  console.error(`qa-film: input is not a file: ${videoPath}`);
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

const finite = (n) => (Number.isFinite(n) ? n : 0);
const round = (n, d = 3) => (Number.isFinite(n) ? Number(n.toFixed(d)) : null);
const mean = (values) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);
const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : 'n/a');
const pct = (n, d = 1) => `${(n * 100).toFixed(d)}%`;
const seconds = (n) => `${Number(n).toFixed(2)}s`;

function run(bin, args) {
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw r.error;
  return r;
}

function runRaw(bin, args, maxBuffer = 1024 * 1024 * 1024) {
  const r = spawnSync(bin, args, { encoding: 'buffer', maxBuffer });
  if (r.error) throw r.error;
  return r;
}

function ffprobeJson(file) {
  const r = run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (r.status !== 0) throw new Error(`ffprobe failed: ${(r.stderr || '').trim()}`);
  return JSON.parse(r.stdout);
}

function frameRate(value) {
  if (!value) return 0;
  const [num, den] = String(value).split('/').map(Number);
  return den ? num / den : num;
}

function ffNullArgs(filter) {
  return ['-hide_banner', '-nostats', '-nostdin', '-i', videoPath, '-vn', '-sn', '-dn', '-af', filter, '-f', 'null', '-'];
}

function numberOrNull(raw) {
  if (raw == null) return null;
  return /^-?inf$/i.test(raw.trim()) ? null : Number(raw);
}

function probeAndCheckContainer() {
  const probe = ffprobeJson(videoPath);
  const streams = probe.streams ?? [];
  const vs = streams.find((s) => s.codec_type === 'video');
  const as = streams.find((s) => s.codec_type === 'audio');
  const format = probe.format ?? {};

  const duration = finite(Number(format.duration)) || finite(Number(vs?.duration)) || 0;
  const width = Number(vs?.width) || 0;
  const height = Number(vs?.height) || 0;
  const fps = frameRate(vs?.avg_frame_rate) || frameRate(vs?.r_frame_rate) || 0;
  const sizeBytes = finite(Number(format.size)) || inputStat.size;

  const data = {
    duration: round(duration, 3),
    width,
    height,
    frameRate: round(fps, 3),
    videoCodec: vs?.codec_name ?? null,
    videoPixelFormat: vs?.pix_fmt ?? null,
    videoBitRate: finite(Number(vs?.bit_rate)) || finite(Number(format.bit_rate)) || null,
    audioCodec: as?.codec_name ?? null,
    audioSampleRate: as ? Number(as.sample_rate) || null : null,
    audioChannels: as ? Number(as.channels) || null : null,
    sizeBytes,
    sizeMB: round(sizeBytes / 1048576, 2),
    streamCount: streams.length,
  };
  c('container').data = data;

  if (!vs) fail('container', 'no video stream');
  if (!as) fail('container', 'no audio stream');

  if (vs) {
    if (width !== 1920 || height !== 1080) fail('container', `resolution is ${width}x${height}, expected 1920x1080`);
    if (!(fps > 0)) fail('container', 'could not read the video frame rate');
    else if (Math.abs(fps - 30) > FPS_TOLERANCE) fail('container', `frame rate is ${fps.toFixed(3)} fps, expected 30 fps`);
  }
  if (!(duration > 0)) fail('container', 'could not read a positive duration');

  c('container').summary =
    `${width}x${height} ${fmt(fps, 3)}fps ${data.videoCodec ?? '?'} / ` +
    `${data.audioCodec ?? 'no audio'}${data.audioSampleRate ? ` ${data.audioSampleRate}Hz` : ''} / ` +
    `${seconds(duration)} ${fmt(sizeBytes / 1048576, 1)} MB`;

  return { duration, hasAudio: Boolean(as), fps, width, height };
}

function checkAudioLevels() {
  const vol = run('ffmpeg', ffNullArgs('volumedetect'));
  if (vol.status !== 0) {
    fail('audio', `volumedetect failed: ${(vol.stderr || '').trim().split(/\r?\n/).slice(-2).join(' ')}`);
    c('audio').summary = 'volumedetect failed';
    return null;
  }
  const meanRaw = /mean_volume:\s*(-?[\w.]+)\s*dB/.exec(vol.stderr)?.[1];
  const maxRaw = /max_volume:\s*(-?[\w.]+)\s*dB/.exec(vol.stderr)?.[1];
  const meanVolume = numberOrNull(meanRaw);
  const maxVolume = numberOrNull(maxRaw);

  const ebu = run('ffmpeg', ffNullArgs('ebur128'));
  let integratedLufs = null;
  if (ebu.status === 0) {
    const matches = [...ebu.stderr.matchAll(/\bI:\s*(-?inf|-?\d+(?:\.\d+)?)\s*LUFS/gi)];
    const raw = matches.at(-1)?.[1];
    integratedLufs = raw == null ? null : /inf/i.test(raw) ? null : Number(raw);
  } else {
    fail('audio', 'ebur128 failed to analyse the audio');
  }

  const isSilent = (db) => db === null || db <= SILENT_FLOOR_DB;

  c('audio').data = {
    meanVolumeDb: round(meanVolume, 2),
    maxVolumeDb: round(maxVolume, 2),
    integratedLufs: round(integratedLufs, 2),
    completelySilent: isSilent(maxVolume) && isSilent(meanVolume),
  };

  if (isSilent(maxVolume) && isSilent(meanVolume)) {
    fail('audio', 'audio is completely silent (no measurable level)');
  } else if (maxVolume === null || meanVolume === null) {
    fail('audio', 'audio level could not be measured');
  } else {
    if (maxVolume > -1.0) warn('audio', `max_volume ${maxVolume.toFixed(1)} dB is above -1.0 dB (clipping risk)`);
    if (integratedLufs !== null) {
      if (integratedLufs < -32) warn('audio', `integrated loudness ${integratedLufs.toFixed(1)} LUFS is below -32 LUFS`);
      if (integratedLufs > -16) warn('audio', `integrated loudness ${integratedLufs.toFixed(1)} LUFS is above -16 LUFS`);
    } else {
      warn('audio', 'could not read integrated loudness');
    }
  }

  const describe = (db) => (isSilent(db) ? 'silent' : `${fmt(db, 1)} dB`);
  c('audio').summary =
    `mean ${describe(meanVolume)} / max ${describe(maxVolume)} / ` +
    `integrated ${integratedLufs === null || isSilent(integratedLufs) ? 'silent' : `${fmt(integratedLufs, 1)} LUFS`}`;
  return { meanVolume, maxVolume, integratedLufs };
}

function checkSilence(duration) {
  const filter = `silencedetect=noise=${SILENCE_NOISE_DB}dB:d=${SILENCE_MIN_SEC}`;
  const r = run('ffmpeg', ffNullArgs(filter));
  if (r.status !== 0) {
    fail('silence', 'silencedetect failed');
    c('silence').summary = 'silencedetect failed';
    return [];
  }

  const stretches = [];
  let open = null;
  const events = [...r.stderr.matchAll(/silence_(start|end):\s*(-?[\d.]+)(?:\s*\|\s*silence_duration:\s*([\d.]+))?/g)];
  for (const m of events) {
    if (m[1] === 'start') {
      open = { start: Number(m[2]) };
    } else {
      const end = Number(m[2]);
      stretches.push({
        start: open ? open.start : 0,
        end,
        duration: m[3] ? Number(m[3]) : end - (open ? open.start : 0),
      });
      open = null;
    }
  }
  if (open) stretches.push({ start: open.start, end: duration, duration: duration - open.start });

  const bodyStart = 1;
  const bodyEnd = Math.max(0, duration - 3);
  const mapped = stretches.map((s) => ({
    start: round(s.start, 2),
    end: round(s.end, 2),
    duration: round(s.duration, 2),
    insideBody: round(Math.min(s.end, bodyEnd) - Math.max(s.start, bodyStart), 2),
  }));

  c('silence').data = {
    noiseDb: SILENCE_NOISE_DB,
    minDurationSec: SILENCE_MIN_SEC,
    bodyWindow: [round(bodyStart, 2), round(bodyEnd, 2)],
    stretches: mapped,
    count: mapped.length,
  };

  for (const s of mapped) {
    if (s.duration > SILENCE_WARN_SEC && s.insideBody > SILENCE_WARN_SEC) {
      warn('silence', `silent stretch ${seconds(s.start)}-${seconds(s.end)} (${seconds(s.duration)}) sits inside the film body`);
    }
  }

  const longest = mapped.reduce((best, s) => (s.duration > (best?.duration ?? -1) ? s : best), null);
  c('silence').summary = mapped.length
    ? `${mapped.length} silent stretch${mapped.length === 1 ? '' : 'es'}, longest ${seconds(longest.duration)} at ${seconds(longest.start)}`
    : 'no silent stretches at -45 dB / 0.6s';

  if (mapped.length) for (const s of mapped) note('silence', `${seconds(s.start)} - ${seconds(s.end)}  ${seconds(s.duration)}`);
  return mapped;
}

function sampleFrames() {
  const r = runRaw('ffmpeg', [
    '-hide_banner', '-nostats', '-nostdin', '-v', 'error',
    '-i', videoPath,
    '-an', '-sn', '-dn',
    '-vf', `fps=${SAMPLE_FPS},scale=${SAMPLE_W}:${SAMPLE_H}:flags=area`,
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
  ]);
  if (r.status !== 0) {
    throw new Error(`frame sampling failed: ${(r.stderr ?? Buffer.alloc(0)).toString().slice(-300)}`);
  }
  const buf = r.stdout;
  const pixels = SAMPLE_W * SAMPLE_H;
  const frameSize = pixels * 3;
  const total = Math.floor(buf.length / frameSize);
  if (!total) throw new Error('frame sampling produced no frames');

  const diffs = [];
  const highFraction = new Array(total).fill(0);
  const lowFraction = new Array(total).fill(0);
  let frozenDiffs = 0;
  let zeroDiffs = 0;
  let run = null;
  const frozenRuns = [];

  for (let f = 0; f < total; f += 1) {
    const off = f * frameSize;
    let high = 0;
    let low = 0;
    for (let p = 0; p < pixels; p += 1) {
      const i = off + p * 3;
      const lum = 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2];
      if (lum > WHITE_LEVEL) high += 1;
      else if (lum < BLACK_LEVEL) low += 1;
    }
    highFraction[f] = high / pixels;
    lowFraction[f] = low / pixels;

    if (f > 0) {
      let sum = 0;
      const prev = off - frameSize;
      for (let p = 0; p < pixels; p += 1) {
        const i = off + p * 3;
        const j = prev + p * 3;
        sum += Math.abs(buf[i] - buf[j]) + Math.abs(buf[i + 1] - buf[j + 1]) + Math.abs(buf[i + 2] - buf[j + 2]);
      }
      const delta = sum / (pixels * 3);
      diffs.push({ index: f - 1, time: f / SAMPLE_FPS, delta });
      if (delta === 0) zeroDiffs += 1;
      if (delta <= FREEZE_EPS) {
        frozenDiffs += 1;
        if (!run) run = { startFrame: f - 1, endFrame: f - 1, count: 0 };
        run.endFrame = f;
        run.count += 1;
      } else if (run) {
        frozenRuns.push(run);
        run = null;
      }
    }
  }

  const byWindow = new Map();
  for (const d of diffs) {
    const w = Math.floor(d.index / SAMPLE_FPS);
    if (!byWindow.has(w)) byWindow.set(w, []);
    byWindow.get(w).push(d.delta);
  }
  const windows = [...byWindow.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, values]) => ({ start, count: values.length, mean: mean(values) }));

  if (run) frozenRuns.push(run);
  const mappedRuns = frozenRuns.map((r) => ({
    start: round(r.startFrame / SAMPLE_FPS, 2),
    end: round(r.endFrame / SAMPLE_FPS, 2),
    frames: r.count,
    duration: round(r.count / SAMPLE_FPS, 2),
  }));
  const longest = mappedRuns.reduce((best, r) => (r.duration > (best?.duration ?? 0) ? r : best), null);

  return {
    frames: total,
    diffs,
    windows,
    highFraction,
    lowFraction,
    zeroDiffs,
    frozenDiffs,
    frozenRuns: mappedRuns,
    longestFreezeSec: longest ? longest.duration : 0,
  };
}

function sparkline(values, max) {
  const span = Math.max(max, 1e-9);
  const top = SPARK.length - 1;
  return values
    .map((v) => SPARK[Math.min(top, Math.max(0, Math.round((v / span) * top)))])
    .join('');
}

function writeMotionPlot(path, windows) {
  const values = windows.map((w) => w.mean);
  const max = values.length ? Math.max(...values) : 0;
  const min = values.length ? Math.min(...values) : 0;
  const spark = sparkline(values, max);
  const lines = [
    '# motion per second - mean absolute RGB delta between consecutive frames',
    `# sampled at ${SAMPLE_FPS} fps, ${SAMPLE_W}x${SAMPLE_H} rgb24`,
    `# windows ${values.length}  min ${fmt(min, 3)}  mean ${fmt(mean(values), 3)}  max ${fmt(max, 3)}`,
    `# scale: '${SPARK[0]}' = 0.00   '${SPARK.at(-1)}' = ${fmt(max, 2)}`,
    '',
  ];
  const perRow = 50;
  for (let s = 0; s < spark.length; s += perRow) {
    lines.push(`${String(s).padStart(4)}s |${spark.slice(s, s + perRow)}|`);
  }
  lines.push('');
  lines.push('second  mean-delta');
  for (const w of windows) lines.push(`${String(w.start).padStart(6)}  ${w.mean.toFixed(3)}`);
  writeFileSync(path, `${lines.join('\n')}\n`);
}

function checkMotion(duration) {
  const sample = sampleFrames();
  const overall = mean(sample.diffs.map((d) => d.delta));
  const lowest = [...sample.windows].sort((a, b) => a.mean - b.mean).slice(0, 10);
  const jumps = [...sample.diffs]
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 5)
    .map((d) => ({ at: round(d.time, 3), delta: round(d.delta, 3) }));
  const weak = sample.windows.filter((w) => w.mean < MOTION_WARN);

  c('motion').data = {
    sampleFps: SAMPLE_FPS,
    sampleWidth: SAMPLE_W,
    sampleHeight: SAMPLE_H,
    frames: sample.frames,
    overallMeanDiff: round(overall, 4),
    windowCount: sample.windows.length,
    lowestWindows: lowest.map((w) => ({ second: w.start, meanDiff: round(w.mean, 4), samples: w.count })),
    windowsBelowThreshold: weak.map((w) => ({ second: w.start, meanDiff: round(w.mean, 4) })),
    threshold: MOTION_WARN,
    freezeEpsilon: FREEZE_EPS,
    frozenDiffs: sample.frozenDiffs,
    exactlyZeroDiffs: sample.zeroDiffs,
    frozenRuns: sample.frozenRuns,
    longestFrozenRunSec: round(sample.longestFreezeSec, 2),
    largestJumps: jumps,
  };

  if (weak.length) {
    warn(
      'motion',
      `${weak.length} of ${sample.windows.length} one-second windows average below ${MOTION_WARN} motion ` +
        `(near-frozen: ${weak.slice(0, 10).map((w) => `${w.start}s`).join(', ')}${weak.length > 10 ? ', ...' : ''})`,
    );
  }

  c('motion').summary =
    `mean ${fmt(overall, 3)} / frozen diffs ${sample.frozenDiffs} / ` +
    `longest freeze ${seconds(sample.longestFreezeSec)} / ${weak.length} windows < ${MOTION_WARN}`;

  note('motion', 'lowest-motion seconds (mean frame delta):');
  for (const w of lowest) note('motion', `  ${String(w.start).padStart(3)}s  ${fmt(w.mean, 3)}`);
  note('motion', 'largest single-frame jumps (hard cut or earthquake):');
  for (const j of jumps) note('motion', `  ${fmt(j.at, 2)}s  delta ${fmt(j.delta, 2)}`);
  if (sample.frozenRuns.length) {
    note('motion', `frozen runs (delta <= ${FREEZE_EPS}):`);
    for (const r of sample.frozenRuns) {
      note('motion', `  ${seconds(r.start)} - ${seconds(r.end)}  ${seconds(r.duration)}`);
    }
  }

  const plotPath = join(outDir, 'motion-plot.txt');
  writeMotionPlot(plotPath, sample.windows);

  return { sample, overall, lowest, jumps, weak, plotPath };
}

function checkClipping(sample) {
  const total = sample.frames;
  const highMean = mean(sample.highFraction);
  const lowMean = mean(sample.lowFraction);
  let highMax = { value: 0, frame: 0 };
  let lowMax = { value: 0, frame: 0 };
  for (let f = 0; f < total; f += 1) {
    if (sample.highFraction[f] > highMax.value) highMax = { value: sample.highFraction[f], frame: f };
    if (sample.lowFraction[f] > lowMax.value) lowMax = { value: sample.lowFraction[f], frame: f };
  }
  const overHigh = [];
  const overLow = [];
  for (let f = 0; f < total; f += 1) {
    if (sample.highFraction[f] > CLIP_WARN_FRACTION) overHigh.push(f);
    if (sample.lowFraction[f] > CLIP_WARN_FRACTION) overLow.push(f);
  }

  c('clipping').data = {
    whiteLevel: WHITE_LEVEL,
    blackLevel: BLACK_LEVEL,
    warnFraction: CLIP_WARN_FRACTION,
    meanWhiteFraction: round(highMean, 4),
    meanBlackFraction: round(lowMean, 4),
    maxWhite: { fraction: round(highMax.value, 4), at: round(highMax.frame / SAMPLE_FPS, 2) },
    maxBlack: { fraction: round(lowMax.value, 4), at: round(lowMax.frame / SAMPLE_FPS, 2) },
    framesOverWhiteLimit: overHigh.length,
    framesOverBlackLimit: overLow.length,
  };

  if (overHigh.length) {
    warn(
      'clipping',
      `${overHigh.length} sampled frame(s) are >40% pure white (peak ${pct(highMax.value)} at ${seconds(highMax.frame / SAMPLE_FPS)})`,
    );
  }
  if (overLow.length) {
    warn(
      'clipping',
      `${overLow.length} sampled frame(s) are >40% pure black (peak ${pct(lowMax.value)} at ${seconds(lowMax.frame / SAMPLE_FPS)})`,
    );
  }

  c('clipping').summary =
    `white mean ${pct(highMean)} max ${pct(highMax.value)} / ` +
    `black mean ${pct(lowMean)} max ${pct(lowMax.value)}`;
}

function writeContactSheet(duration) {
  const count = Math.max(1, Math.min(240, Math.floor(duration / 5) || 1));
  const rows = Math.ceil(count / 6);
  const sheetPath = join(outDir, 'shot-sheet.png');
  const r = run('ffmpeg', [
    '-y', '-hide_banner', '-nostats', '-nostdin', '-loglevel', 'error',
    '-i', videoPath,
    '-vf', `fps=1/5,scale=480:270:flags=lanczos,tile=6x${rows}:padding=6:margin=8:color=0x121417`,
    '-frames:v', '1',
    sheetPath,
  ]);

  const ok = r.status === 0 && existsSync(sheetPath);
  c('sheet').data = {
    path: sheetPath,
    frames: count,
    columns: 6,
    rows,
    tileWidth: 480,
    tileHeight: 270,
    written: ok,
  };
  if (!ok) {
    fail('sheet', `could not write contact sheet: ${(r.stderr || '').trim().split(/\r?\n/).slice(-2).join(' ')}`);
    c('sheet').summary = 'not written';
    return null;
  }
  c('sheet').summary = `${count} frames, 6x${rows} grid -> ${sheetPath}`;
  return sheetPath;
}

function writeLowMotionStills(lowest) {
  const written = [];
  for (let i = 0; i < lowest.length; i += 1) {
    const at = lowest[i].start + 0.5;
    const path = join(outDir, `motion-low-${i + 1}.png`);
    const r = run('ffmpeg', [
      '-y', '-hide_banner', '-nostats', '-nostdin', '-loglevel', 'error',
      '-ss', at.toFixed(3),
      '-i', videoPath,
      '-frames:v', '1',
      '-vf', 'scale=480:270:flags=lanczos',
      path,
    ]);
    if (r.status === 0 && existsSync(path)) written.push({ path, at: round(at, 2), mean: round(lowest[i].mean, 4) });
  }
  return written;
}

function parseSrt(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const stamp = (h, m, s, ms) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
  const cues = [];
  for (const block of clean.split(/\n\s*\n/)) {
    const lines = block.trim().split('\n');
    if (!lines[0]) continue;
    let i = 0;
    if (/^\d+$/.test(lines[0].trim())) i = 1;
    const m = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(lines[i] ?? '');
    if (!m) continue;
    const start = stamp(m[1], m[2], m[3], m[4]);
    const end = stamp(m[5], m[6], m[7], m[8]);
    const body = lines.slice(i + 1).join(' ').replace(/\s+/g, ' ').trim();
    if (!body) continue;
    const duration = Math.max(0, end - start);
    cues.push({
      index: cues.length + 1,
      start: round(start, 3),
      end: round(end, 3),
      duration: round(duration, 3),
      characters: body.length,
      charsPerSecond: duration > 0 ? round(body.length / duration, 2) : null,
      text: body,
    });
  }
  return cues;
}

function checkCaptions() {
  if (!srtPath) {
    skipCheck('captions', 'no SRT supplied (pass it as the 4th argument)');
    c('captions').summary = 'skipped';
    return null;
  }
  let text;
  try {
    text = readFileSync(srtPath, 'utf8');
  } catch {
    fail('captions', `cannot read SRT: ${srtPath}`);
    c('captions').summary = 'SRT unreadable';
    return null;
  }

  const cues = parseSrt(text);
  if (!cues.length) {
    fail('captions', 'no cues parsed from the SRT');
    c('captions').summary = '0 cues';
    return null;
  }

  const flagged = [];
  for (const cue of cues) {
    if (cue.duration < 1.2) {
      warn('captions', `cue ${cue.index} is ${seconds(cue.duration)} (under 1.2s): "${cue.text.slice(0, 48)}"`);
      flagged.push(cue.index);
    } else if (cue.duration > 8) {
      warn('captions', `cue ${cue.index} is ${seconds(cue.duration)} (over 8s): "${cue.text.slice(0, 48)}"`);
      flagged.push(cue.index);
    }
    if (cue.charsPerSecond !== null && cue.charsPerSecond > 42) {
      warn('captions', `cue ${cue.index} reads at ${cue.charsPerSecond} cps (over 42): "${cue.text.slice(0, 48)}"`);
      flagged.push(cue.index);
    }
  }

  c('captions').data = {
    path: srtPath,
    cueCount: cues.length,
    cues,
    flaggedCues: [...new Set(flagged)],
  };
  c('captions').summary = `${cues.length} cues, ${flagged.length ? `${[...new Set(flagged)].length} flagged` : 'pacing ok'}`;
}

function writeReport(artifacts) {
  const failures = [];
  const warnings = [];
  for (const k of registry.values()) {
    for (const message of k.failures) failures.push({ check: k.name, message });
    for (const message of k.warnings) warnings.push({ check: k.name, message });
  }

  const payload = {
    tool: 'qa-film',
    version: 1,
    generatedAt: new Date().toISOString(),
    video: { path: videoPath, sizeBytes: inputStat.size },
    outputDir: outDir,
    params: {
      sampleFps: SAMPLE_FPS,
      sampleSize: [SAMPLE_W, SAMPLE_H],
      motionWarn: MOTION_WARN,
      silence: { noiseDb: SILENCE_NOISE_DB, minDurationSec: SILENCE_MIN_SEC, warnDurationSec: SILENCE_WARN_SEC },
      clipping: { whiteLevel: WHITE_LEVEL, blackLevel: BLACK_LEVEL, warnFraction: CLIP_WARN_FRACTION },
      fpsTolerance: FPS_TOLERANCE,
    },
    checks: [...registry.values()].map((k) => ({
      name: k.name,
      label: k.label,
      status: k.status,
      summary: k.summary,
      skipped: k.skipped,
      failures: k.failures,
      warnings: k.warnings,
      notes: k.notes,
      data: k.data,
    })),
    artifacts,
    summary: {
      status: failures.length ? 'fail' : 'pass',
      failureCount: failures.length,
      warningCount: warnings.length,
      failures,
      warnings,
    },
  };

  const reportPath = join(outDir, 'report.json');
  writeFileSync(
    reportPath,
    `${JSON.stringify(payload, (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? null : value), 2)}\n`,
  );
  return reportPath;
}

function printSummary(reportPath) {
  const tag = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', skip: 'SKIP' };
  console.log(`QA: ${videoPath}`);
  console.log(`out: ${outDir}\n`);

  for (const k of registry.values()) {
    console.log(`[${tag[k.status]}] ${k.label.padEnd(18)} ${k.summary}`);
    for (const f of k.failures) console.log(`        FAIL  ${f}`);
    for (const w of k.warnings) console.log(`        WARN  ${w}`);
    if (k.skipped) console.log(`        SKIP  ${k.skipped}`);
    for (const n of k.notes) console.log(`        ${n}`);
  }

  const failures = [...registry.values()].flatMap((k) => k.failures.map((message) => ({ check: k.name, message })));
  const warnings = [...registry.values()].flatMap((k) => k.warnings.map((message) => ({ check: k.name, message })));
  console.log('');
  for (const f of failures) console.log(`FAILED ${f.check}: ${f.message}`);
  for (const w of warnings) console.log(`WARNED ${w.check}: ${w.message}`);
  console.log('');
  console.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'} - ${failures.length} failure(s), ${warnings.length} warning(s)`);
  console.log(`report: ${reportPath}`);
}

function main() {
  const info = probeAndCheckContainer();

  if (info.hasAudio) {
    checkAudioLevels();
    checkSilence(info.duration);
  } else {
    skipCheck('audio', 'no audio stream to measure');
    c('audio').summary = 'skipped';
    skipCheck('silence', 'no audio stream to scan');
    c('silence').summary = 'skipped';
  }

  const motion = checkMotion(info.duration);
  checkClipping(motion.sample);

  const artifacts = {
    report: join(outDir, 'report.json'),
    shotSheet: null,
    motionPlot: motion.plotPath,
    lowMotionStills: [],
  };

  artifacts.shotSheet = writeContactSheet(info.duration);
  artifacts.lowMotionStills = writeLowMotionStills(motion.lowest.slice(0, 3));

  checkCaptions();

  const reportPath = writeReport(artifacts);
  printSummary(reportPath);

  const failed = [...registry.values()].some((k) => k.status === 'fail');
  process.exit(failed ? 1 : 0);
}

try {
  main();
} catch (err) {
  console.error(`qa-film: ${err?.message ?? err}`);
  process.exit(1);
}
