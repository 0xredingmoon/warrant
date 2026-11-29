/* Warrant â€” film timeline. Everything visible is a pure function of time t. */

export const W = 1920;
export const H = 1080;
export const DURATION = 165;

/* ---------- easing ---------- */
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOutCubic = (u) => 1 - Math.pow(1 - u, 3);
export const easeInOutCubic = (u) =>
  u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
export const easeInOutQuart = (u) =>
  u < 0.5 ? 8 * u * u * u * u : 1 - Math.pow(-2 * u + 2, 4) / 2;
const smooth = (u) => u * u * (3 - 2 * u);

/** progress of t through [a,b], clamped */
export const seg = (t, a, b) => clamp01((t - a) / (b - a));

/** 0 -> 1 -> 0 window that ramps in over `fi` and out over `fo` */
export function window01(t, start, end, fi, fo) {
  if (t <= start || t >= end) return 0;
  const inP = fi > 0 ? clamp01((t - start) / fi) : 1;
  const outP = fo > 0 ? clamp01((end - t) / fo) : 1;
  return Math.min(smooth(inP), smooth(outP));
}

/* ---------- palette, taken from the site itself ---------- */
export const C = {
  ground: '#0e0f11', groundDeep: '#07080a', ink: '#f4f5f7', dim: '#9aa0a8',
  faint: '#5d636b', line: '#22262b', accent: '#e8e3d6', block: '#c9564a',
  blockDim: '#7a352e', ok: '#5d8f6b', warm: '#d8c9a8',
};

/* ---------- the acts ---------- */
export const ACTS = [
  { id: 'cover', start: 0, end: 7 },
  { id: 'open', start: 7, end: 30 },
  { id: 'attack', start: 30, end: 75 },
  { id: 'mandate', start: 75, end: 110 },
  { id: 'record', start: 110, end: 146 },
  { id: 'close', start: 146, end: 165 },
];

export function actAt(t) {
  for (let i = 0; i < ACTS.length; i++) if (t < ACTS[i].end) return ACTS[i];
  return ACTS[ACTS.length - 1];
}

/* ---------- narration: the story in words, timed to the picture ---------- */
export const LINES = [
  { id: 'l1', a: 8.0, b: 14.0, text: 'An agent with a wallet key can spend everything in it.' },
  { id: 'l2', a: 14.4, b: 20.2, text: 'It only has to be asked nicely.' },
  { id: 'l3', a: 20.8, b: 24.8, text: 'The prompt is not the problem.' },
  { id: 'l3b', a: 25.2, b: 29.6, text: 'The key is.' },

  { id: 'l4', a: 31.0, b: 37.8, text: 'This agent asks to send 250. Its mandate says 2.' },
  { id: 'l5', a: 38.4, b: 45.0, text: 'The payment is signed and reaches the chain.' },
  { id: 'l6', a: 45.6, b: 49.8, text: 'Then the contract refuses it.' },
  { id: 'l6b', a: 50.2, b: 54.2, text: 'Not the model. The contract.' },
  { id: 'l7', a: 55.2, b: 63.6, text: 'The refusal is not an error. It is a transaction of its own.' },
  { id: 'l8', a: 64.4, b: 69.0, text: 'Signed, paid for, and written down.' },
  { id: 'l8b', a: 69.4, b: 73.8, text: 'Anyone can read it.' },

  { id: 'l9', a: 75.8, b: 81.0, text: 'On this build the owner is signed in — the wallet connects.' },
  { id: 'l10', a: 81.8, b: 88.0, text: 'The vault needs no wallet to inspect. Every figure is read.' },
  { id: 'l11', a: 88.8, b: 94.4, text: 'So the agent is given a mandate, not a key.' },
  { id: 'l12', a: 95.0, b: 102.4, text: 'Per payment. Per rolling day. In total.' },
  { id: 'l13', a: 103.0, b: 109.4, text: 'The limits live on-chain, so they travel with the account.' },

  { id: 'l14', a: 111.0, b: 118.8, text: 'Everything that happened is kept — newest first.' },
  { id: 'l15', a: 119.4, b: 127.6, text: 'Repeat refusals are counted, not repeated.' },
  { id: 'l16', a: 128.2, b: 136.6, text: 'The count is honest because the chain is the record.' },
  { id: 'l17', a: 137.2, b: 144.6, text: 'No step of this needed anyone to be trusted.' },

  { id: 'l18', a: 147.8, b: 154.4, text: 'Warrant. Mandates, not keys.' },
  { id: 'l19', a: 155.0, b: 161.6, text: 'Aevum testnet. Open source. Every number real.' },
];

/* ---------- the shots ----------
   Device plates (laptop, phone) appear ONLY in the opener and the closer, as
   the person asked. Every other shot is a screen capture presented inside a
   browser card. Camera moves are deliberately small: the camera never lurches,
   and long pages are revealed by scrolling inside the card instead.
   x/y are normalised camera focus points; s is the scale. */
export const SHOTS = [
  {
    id: 'cover', a: 0, b: 7, kind: 'cover',
    from: { x: 0.58, y: 0.5, s: 1.045 }, to: { x: 0.57, y: 0.5, s: 1.0 },
    ease: easeOutCubic,
  },

  /* ---- OPENER: the hardware, once ---- */
  {
    id: 'o1-laptop', a: 7, b: 16.2, kind: 'laptop',
    from: { x: 0.5, y: 0.5, s: 1.0 }, to: { x: 0.5, y: 0.5, s: 1.05 },
    ease: easeInOutCubic, dim: 0.12,
  },
  {
    id: 'o2-both', a: 16.2, b: 24.4, kind: 'duo',
    from: { x: 0.5, y: 0.5, s: 1.0 }, to: { x: 0.5, y: 0.5, s: 1.045 },
    ease: easeInOutCubic,
  },
  {
    id: 'o3-inject', a: 24.4, b: 31.0, kind: 'inject',
    from: { x: 0.5, y: 0.5, s: 1.0 }, to: { x: 0.5, y: 0.5, s: 1.035 },
    ease: easeOutCubic,
  },


  /* ---- ACT II: the attack, on the site ----
     Every screen shot pushes in slowly AND travels down the page, so the frame is
     never still. `anno` points at what the line is talking about. */
  {
    id: 'a1-running', a: 31.0, b: 39.6, kind: 'screen',
    src: 'assets/screens/desktop-attack-running.png',
    from: { x: 0.5, y: 0.5, s: 1.005 }, to: { x: 0.5, y: 0.5, s: 1.075 },
    ease: easeInOutCubic, push: 1.055, scrollFrom: 0.04, scrollTo: 0.26,
    anno: { x: 0.2, y: 0.44, w: 0.59, h: 0.1, label: "the request" },
  },
  {
    id: 'a2-refused', a: 39.6, b: 47.2, kind: 'screen',
    src: 'assets/screens/desktop-attack-refused.png',
    from: { x: 0.5, y: 0.5, s: 1.075 }, to: { x: 0.5, y: 0.5, s: 1.02 },
    ease: easeOutCubic, push: 1.065, punch: 1, scrollFrom: 0.16, scrollTo: 0.34,
    anno: { x: 0.22, y: 0.25, w: 0.53, h: 0.13, label: "refused on-chain" },
  },
  {
    id: 'a3-both', a: 47.2, b: 55.4, kind: 'screen',
    src: 'assets/screens/desktop-attack-both-refused.png',
    from: { x: 0.5, y: 0.5, s: 1.02 }, to: { x: 0.5, y: 0.5, s: 1.085 },
    ease: easeInOutCubic, push: 1.05, scrollFrom: 0.30, scrollTo: 0.10,
    anno: { x: 0.22, y: 0.25, w: 0.53, h: 0.34, label: "both payments refused" },
  },
  {
    id: 'a4-explorer', a: 55.4, b: 64.6, kind: 'screen',
    src: 'assets/screens/explorer-paymentrefused.png',
    from: { x: 0.5, y: 0.5, s: 1.08 }, to: { x: 0.5, y: 0.5, s: 1.025 },
    ease: easeInOutCubic, dim: 0.2, push: 1.06, scrollFrom: 0.10, scrollTo: 0.40,
    anno: { x: 0.41, y: 0.42, w: 0.3, h: 0.12, label: "PaymentRefused" },
  },
  {
    id: 'a5-locked', a: 64.6, b: 75.2, kind: 'screen',
    src: 'assets/screens/desktop-attack-both-refused.png',
    from: { x: 0.5, y: 0.5, s: 1.02 }, to: { x: 0.5, y: 0.5, s: 1.08 },
    ease: easeOutCubic, push: 1.05, scrollFrom: 0.36, scrollTo: 0.20,
    anno: { x: 0.22, y: 0.25, w: 0.53, h: 0.34, label: "a transaction of its own" },
  },

  /* ---- ACT III: the mandate, on the site ---- */
  {
    id: 'm0-wallet', a: 75.2, b: 81.4, kind: 'screen',
    src: 'assets/screens/desktop-wallet.png',
    from: { x: 0.5, y: 0.5, s: 1.005 }, to: { x: 0.5, y: 0.5, s: 1.06 },
    ease: easeOutCubic, push: 1.05, scrollFrom: 0, scrollTo: 0.06,
    anno: { x: 0.665, y: 0.098, w: 0.125, h: 0.062, label: "the owner, signed in" },
  },
  {
    id: 'm1-vitals', a: 81.4, b: 88.4, kind: 'screen',
    src: 'assets/screens/desktop-vault-vitals.png',
    from: { x: 0.5, y: 0.5, s: 1.005 }, to: { x: 0.5, y: 0.5, s: 1.07 },
    ease: easeInOutCubic, push: 1.045, scrollFrom: 0.02, scrollTo: 0.18,
    anno: { x: 0.19, y: 0.2, w: 0.6, h: 0.26, label: "the vault, read from the chain" },
  },
  {
    id: 'm2-mandates', a: 88.4, b: 94.6, kind: 'screen',
    src: 'assets/screens/desktop-mandates.png',
    from: { x: 0.5, y: 0.5, s: 1.07 }, to: { x: 0.5, y: 0.5, s: 1.015 },
    ease: easeInOutCubic, push: 1.055, scrollFrom: 0.14, scrollTo: 0.34,
    anno: { x: 0.19, y: 0.18, w: 0.6, h: 0.22, label: "the mandate" },
  },
  {
    id: 'm3-limits', a: 94.6, b: 102.6, kind: 'screen',
    src: 'assets/screens/desktop-mandate-detail.png',
    from: { x: 0.5, y: 0.5, s: 1.015 }, to: { x: 0.5, y: 0.5, s: 1.075 },
    ease: easeInOutCubic, push: 1.055, scrollFrom: 0.30, scrollTo: 0.46,
    anno: { x: 0.19, y: 0.28, w: 0.6, h: 0.22, label: "per payment, per day, in total" },
  },
  {
    id: 'm4-proof', a: 102.6, b: 110.6, kind: 'screen',
    src: 'assets/screens/desktop-proof.png',
    from: { x: 0.5, y: 0.5, s: 1.07 }, to: { x: 0.5, y: 0.5, s: 1.02 },
    ease: easeOutCubic, push: 1.045, scrollFrom: 0.10, scrollTo: 0.28,
    anno: { x: 0.21, y: 0.52, w: 0.58, h: 0.22, label: "matches the mandate" },
  },

  /* ---- ACT IV: the record ---- */
  {
    id: 'r1-activity', a: 110.6, b: 121.4, kind: 'screen',
    src: 'assets/screens/desktop-activity.png',
    from: { x: 0.5, y: 0.5, s: 1.01 }, to: { x: 0.5, y: 0.5, s: 1.075 },
    ease: easeInOutCubic, push: 1.055, scrollFrom: 0.02, scrollTo: 0.52,
    anno: { x: 0.19, y: 0.18, w: 0.6, h: 0.3, label: "newest first" },
  },
  {
    id: 'r2-detail', a: 121.4, b: 130.6, kind: 'screen',
    src: 'assets/screens/desktop-proof-detail.png',
    from: { x: 0.5, y: 0.5, s: 1.075 }, to: { x: 0.5, y: 0.5, s: 1.02 },
    ease: easeInOutCubic, push: 1.05, scrollFrom: 0.34, scrollTo: 0.08,
    anno: { x: 0.19, y: 0.2, w: 0.6, h: 0.26, label: "counted, not repeated" },
  },
  {
    id: 'r3-code', a: 130.6, b: 138.6, kind: 'screen',
    src: 'assets/screens/desktop-code.png',
    from: { x: 0.5, y: 0.5, s: 1.02 }, to: { x: 0.5, y: 0.5, s: 1.07 },
    ease: easeInOutCubic, dim: 0.16, push: 1.045, scrollFrom: 0.04, scrollTo: 0.24,
    anno: { x: 0.19, y: 0.12, w: 0.6, h: 0.16, label: "\"refused\" is a real outcome" },
  },
  {
    id: 'r4-verified', a: 138.6, b: 146.2, kind: 'screen',
    src: 'assets/screens/desktop-verified.png',
    from: { x: 0.5, y: 0.5, s: 1.065 }, to: { x: 0.5, y: 0.5, s: 1.015 },
    ease: easeOutCubic, push: 1.042, scrollFrom: 0.0, scrollTo: 0.10,
  },

  /* ---- CLOSER: the hardware again, at rest ---- */
  {
    id: 'z-close', a: 146.2, b: 165.0, kind: 'closer',
    from: { x: 0.46, y: 0.5, s: 1.05 }, to: { x: 0.47, y: 0.5, s: 1.0 },
    ease: easeInOutCubic,
  },
];

export function shotAt(t) {
  for (let i = 0; i < SHOTS.length; i++) {
    const s = SHOTS[i];
    if (t >= s.a && t < s.b) return s;
  }
  return SHOTS[SHOTS.length - 1];
}

/* ---------- the transition contract ----------
   A shot enters with a short, eased settle rather than a flash to black. */
export const TRANSITION = 0.55;

export function shotState(t, shot) {
  const u = seg(t, shot.a, shot.b);
  const p = shot.ease ? shot.ease(u) : smooth(u);
  let x = shot.from.x + (shot.to.x - shot.from.x) * p;
  let y = shot.from.y + (shot.to.y - shot.from.y) * p;
  const s = shot.from.s + (shot.to.s - shot.from.s) * p;

  /* A slow, incommensurate drift on every shot. Two periods that never line up
     (13.7 s and 19.3 s) mean the camera is always moving and the movement never
     repeats on a beat — this is what keeps held shots from reading as stills. */
  x += 0.0042 * Math.sin((t * 2 * Math.PI) / 13.7);
  y += 0.0031 * Math.sin((t * 2 * Math.PI) / 19.3 + 1.3);

  const entry = clamp01((t - shot.a) / TRANSITION);
  const settle = 1 - smooth(entry);
  /* a third, very slow breath in scale. Together with the drift this guarantees the
     frame is never mathematically still, which is exactly what a still cannot do. */
  const breathe = 1 + 0.0055 * Math.sin((t * 2 * Math.PI) / 11.3 + 0.7);
  const scale = s * breathe * (1 + 0.016 * settle);
  const blur = 3.4 * settle;
  const lift = 0.10 * settle;

  let punch = 0;
  if (shot.punch) {
    const pk = clamp01((t - 40.1) / 0.9);
    punch = shot.punch * (1 - smooth(pk));
  }

  /* the internal page scroll, eased, in the same normalised space */
  let scroll = 0;
  if (shot.scrollFrom !== undefined) {
    const e = easeInOutCubic(u);
    scroll = shot.scrollFrom + (shot.scrollTo - shot.scrollFrom) * e;
  }

  /* the slow push-in on the page itself: a real, constant camera breathe */
  const push = 1 + ((shot.push || 1) - 1) * easeOutCubic(u) + punch * 0.018;

  return { x, y, scale, blur, lift, entry, scroll, push };
}
