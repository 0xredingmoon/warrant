# Warrant, the film

Two deliverables, both 1920×1080, 30 fps, H.264 with an AAC soundtrack:

| File | Length | Size | |
|---|---|---|---|
| `renders/warrant-master.mp4` | **165.000 s** | 60.6 MB | the full film |
| `renders/warrant-60s.mp4` | **60.000 s** | 20.1 MB | the short cut, built from the master's own frames |
| `renders/cover/warrant-cover-1920x1080.png` | n/a | 616 KB | the cover, 16:9, for a thumbnail or a listing |

Both are also copied to the repo root. Captions are **animated inside the picture**, not
burned on afterwards, so they move with the shot they describe and cannot drift out of sync.
`captions.srt` is generated from the same table, for anyone who wants the text separately.

This folder is the source of that film and nothing else. It is not part of the dashboard build:
`src/index.html` plus `src/film.js` define every frame as a function of time, and the six scripts
in `scripts/` render it through headless Chrome and mux it with ffmpeg. The committed MP4s are the
current render; the audio beds and scratch directories are ignored because `scripts/make-score.py`
and the renderer rebuild them.

Verified with `scripts/qa-film.mjs`:

```
master  PASS  1920x1080 30fps h264/aac 48k 165.00s   mean -26.6 dB  integrated -25.2 LUFS
short   PASS  1920x1080 30fps h264/aac 48k  60.00s   mean -27.0 dB  integrated -25.6 LUFS
        frozen frame deltas: 0        longest freeze: 0.00 s
```

---

## The three fixes in this revision

**1. The handle was printed twice.** It was drawn by the composition (`#handle`) *and* stamped
again by ffmpeg's finishing filter, so two copies sat on top of each other in the corner.
The filter no longer stamps it (`--handle on` restores it, which you should not need).

**2. Annotations pointed in the wrong place.** The box was laid out in viewport coordinates
while the screenshot underneath it was scaled, so as the shot pushed in, the focus slid off
whatever it was naming. The real cause was worse: the capture was being stretched vertically
to fill the window (`width: 1420px` with a fixed `height`), which distorted the page *and*
displaced every coordinate by the same factor. Now the capture keeps its own aspect ratio and
the annotated box lives inside the picture's own transformed layer, so it stays welded to the
UI it describes for the whole shot. Every box was also re-measured against the actual
captures instead of guessed. They had been spanning x 0.08 to 0.92 while the site's content only
occupies roughly x 0.19 to 0.79. `scripts/probe-anno.mjs` verifies this: it reports the box as a
fraction of the displayed picture, which must equal the spec and must not drift between
frames.

**3. The new screenshot is used.** `assets/screens/desktop-wallet.png` is the build where the
owner is signed in, so the Connect Wallet button is present instead of hidden. It is a shot of
its own (`m0-wallet`, 1:15 to 1:21) with the button annotated as "the owner, signed in", placed
before the vault read-out because it is what makes the vault addressable by an owner. The
narration line was rewritten to say so. Act III was retimed to fit it, and the score's act III
harmonies were moved with it.

---

## Why this is a film and not a slideshow

The previous cut was seventeen stills joined by half-second dissolves, with a linear ffmpeg
`zoom` on each. Two things were wrong with it, and both are structural:

1. **The camera moved linearly.** A linear scale ramp over a still image reads as a slide
   being pushed, not as a camera. Every move here is eased (`easeInOutCubic` /
   `easeOutCubic` / `easeInOutQuart`), and the direction alternates push-in / pull-out so
   no two consecutive shots travel the same way.
2. **Nothing on screen moved.** The frames were static, so between dissolves the picture was
   genuinely frozen. Here each screen shot is placed inside a browser card at 1.26 to 1.34x
   the card width, which makes the capture taller than its viewport; the shot then travels
   down the page while pushing in, and the annotations follow the page as it moves.

A slow specular sheen also drifts across the frame continuously (`#sheen`), which is what
stops a held shot from looking like a PNG.

## Why it is story-led

The film is a script, not a feature tour. Six acts, each answering the previous one:

| Act | Time | The line it is making |
|---|---|---|
| Cover | 0:00 | the title, over the supplied artwork |
| I, the key | 0:07 | an agent with a wallet key can spend everything in it |
| II, the attack | 0:30 | it is asked nicely, signs, and is refused by the contract |
| III, the mandate | 1:15 | so it gets limits instead of a key |
| IV, the record | 1:50 | the cost of a refusal is that it is written down |
| Close | 2:26 | mandates, not keys |

`src/film.js` holds the acts, the eighteen narration lines, and the shot table. The captions
in the picture are generated from `LINES`, and `captions.srt` is generated from the same
table by `scripts/make-srt.mjs`, so there is one source of truth.

## The cover

`assets/warrant-cover.png` is the supplied artwork, used full-frame as the opening image. It
is already a dark capture, so it is lifted slightly (not graded down), and the scrim is a
single horizontal ramp that clears the view from x=0 to ~0.48 and then goes nearly opaque
from x=0.55. The title lockup sits in that right-hand band, clear of the bright `WARRANT`
badge in the artwork at about x=0.70. The disclaimer line and the three figures
(0.10 tUSD8 held, 2 live mandates, 162/162 forge tests) fade in under it.

## Hardware appears twice, as asked

The laptop and phone plates are used **only** in the opener (`o1-laptop`, `o2-both`) and the
closer (`z-close`). Every other shot is a real screen capture, presented in a browser card.
The plates are cut out of their backgrounds as feathered RGBA by
`scripts/cut-devices.py` so they can sit on the stage as objects rather than filling it.

## The counters in the film are a snapshot

Nothing in the film is drawn, retyped or estimated: the numbers on screen are whatever the
dashboard read from the chain when the capture was taken, on 30 November 2026. The plain-key
agent's refusal count was 40 when that still was captured.

That number only goes up. The live page will show a higher figure as the demonstration vault is
exercised, which is the point of the thing but makes a fixed recording drift from it. Read the
film's number as "as of that capture", and the live page's number as current. Nothing else on
screen changes with use: the vault balance, the two mandates and the mandate limits are fixed by
how that demonstration was set up.

Re-capture with `web/e2e/capture-video-shots.mjs` in the repository root and re-render if the
counts need to agree exactly for a particular submission.

## How it renders

This project does not use a slideshow builder. It is a real HTML composition rendered
frame-by-frame through headless Chrome over the DevTools protocol:

## Why a 3060 Ti does not make this fast

This is worth writing down, because it looks wrong and isn't. Measured on this machine
(RTX 3060 Ti, i5-11400):

| Stage | Cost for 10 s of finished picture |
|---|---|
| Moving the timeline (`renderAt`) | 1.2 s |
| Encoding with `h264_nvenc` (GPU) | 2.2 s |
| Encoding with `libx264 -preset slow` (CPU) | 7.3 s |
| **Capturing one frame** (`Page.captureScreenshot`) | **51 s** |

The encoder is the cheapest part of the job, so the GPU was never the bottleneck. The
capture is: each frame is a full-page rasterise and PNG encode, and that runs through
Chrome's normal (non-GPU) raster path.

Two things were tried and deliberately **not** enabled:

- **GPU rasterisation in Chrome** (`--enable-gpu --use-angle=d3d11`). Benchmarked at
  **871 ms/frame versus 52 ms with the GPU disabled**, which is 17x slower in headless. Headless
  ANGLE/D3D11 readback costs more than it saves here.
- **JPEG frames instead of PNG.** 13 KB instead of 34 KB per frame, but the capture cost
  is the rasterise, not the file, and JPEG adds artefacts on thin text.

What did get enabled: `h264_nvenc` for the encode, worth 5 s per 10 s over `libx264 slow`
(measured end-to-end: 26.7 s → 20.4 s for a 10-second span). Pass `--encoder cpu` to force
`libx264` if you want the last few percent of rate-distortion for an archival master
instead of speed.

The real lever, if you ever want this to feel fast, is not the encoder. It is not
rasterising 4950 separate full-page PNGs. That would mean driving the animation with a
canvas/WebGL renderer that can dump frames directly, which is a different project.

A full master is about 25 minutes at the measured 3.2 fps.

## Two failures that took a while to find

**Chrome would not load any local page** (`net::ERR_ABORTED` on every navigation, with no
request ever reaching the server, while `curl` to the same URL worked). The cause was the
Chromium sandbox failing to secure its own executable on this machine. Chrome's log said
`Sandbox cannot access executable … Access is denied`, followed by `Network service crashed
or was terminated`. Its network service was dying on startup, so nothing could load.
Fixed with `--no-sandbox --disable-setuid-sandbox`. The renderer only ever loads files from
this project, so this is safe; it is also why Chrome's stderr is now surfaced rather than
discarded.

**A single long capture run wedges Chrome.** Around frame 1200 the renderer stops answering
every CDP call, so retries cannot recover and the take dies. This is what killed the
earlier attempt at 24 minutes in. Picture and audio are pure functions of time, so the film
is now rendered as independent 400-frame slices and joined:

```powershell
node scripts/render-master.mjs tmp/renders/master-silent.mp4 --chunk 400
```

Each slice gets a fresh Chrome, so memory never accumulates. If you change anything, use
this script rather than `render-film.mjs` for the whole film; `render-film.mjs` remains the
right tool for stills and short segments.

```powershell
cd D:\claude\warrant\video-project

# 1. device cutouts (only needed if the plates change)
python scripts/cut-devices.py

# 2. the score (deterministic; numpy only, nothing to license)
python scripts/make-score.py

# 3. the picture, chunked, so a wedged Chrome costs one slice instead of the film
node scripts/render-master.mjs tmp/renders/master-silent.mp4 --chunk 400

# 4. captions + score, one pass
node scripts/finish-film.mjs tmp/renders/master-silent.mp4 renders/warrant-master.mp4

# 5. the short, cut from the master so the two cannot drift
node scripts/make-short-film.mjs renders/warrant-master.mp4 tmp/short-raw.mp4
node scripts/finish-film.mjs tmp/short-raw.mp4 renders/warrant-60s.mp4 `
  --music assets/score-short.wav --gain 0.30
```

### Looking at it without watching it

```powershell
node scripts/probe-layout.mjs 2.5,17,43,150   # measured geometry and caption boxes
node scripts/probe-motion.mjs 33,45,60,115    # px and scale of movement per frame
node scripts/qa-film.mjs renders/warrant-master.mp4 tmp/qa captions.srt
node scripts/render-film.mjs x --still 12,80,150   # PNG stills into tmp/stills
```

`qa-film.mjs` is the one that would have caught the old cut: it samples at 6 fps and reports
any one-second window whose mean frame delta is near zero, plus the largest single-frame
jumps. A slideshow fails it; this film should not.

## The score

`scripts/make-score.py` synthesises it: a slow A-minor / phrygian pad with a tape wobble, a
sub that only speaks on structural downbeats, a three-note bell motif that is deliberately
slightly out of tune with itself, filtered air, and a relay tick that enters with the attack
and leaves for the close. Nothing resolves to a major chord, because the film ends on a refusal.

Bed level in the mix is `--gain 0.30` in the finish pass. If it feels wrong, that is the one
number to change; nothing else needs re-rendering.

## If something needs to change

- **A shot's framing or timing**: `SHOTS` in `src/film.js`.
- **A caption's words or timing**: `LINES` in `src/film.js`, then `node scripts/make-srt.mjs`.
- **The cover**: `.cover-copy` in `src/index.html`; the artwork is `assets/warrant-cover.png`.
- **The opener/closer hardware**: replace `plates/laptop-real.png` or `plates/phone-*.png`
  and re-run `scripts/cut-devices.py`.

Renders die silently on this machine when leftover `ffmpeg` processes are holding memory:

```powershell
Get-Process ffmpeg -ErrorAction SilentlyContinue | Stop-Process -Force
```
