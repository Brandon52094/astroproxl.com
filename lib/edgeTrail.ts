/**
 * EDGE TRAIL — a lit edge that sheds glitter, plus streaks that pull out from it, drawn on a canvas.
 *
 * Shared by:
 *   • Your Day's reading switch — tapping ‹ / › lights the button's side edges.
 *   • The pager — changing page lights the screen's left or right edge and sends streaks
 *     pulling out from it, one after another from the top down.
 *   • Your Day's voice slide —
 *       stream(): while someone speaks, the mic button's top edge sheds glitter that rises, the strands crossing
 *                 through the middle, and is absorbed along the hero's bottom edge (more glitter with a louder voice);
 *       orbit():  while someone types, sparkles gather all round the hero's edge and drift in as they fade.
 *
 * One rAF loop per canvas, and it only runs while something is still glowing.
 */

export type RGB = [number, number, number];

/** A rounded rectangle, in the canvas's CSS pixels. */
export interface TrailBox { x: number; y: number; w: number; h: number; r: number }

export interface TrailConfig {
  duration: number;             // how long an edge stays lit (ms)
  reach: number;                // how far round the corners the light goes (0 = straight side only, 1 = halfway along the top/bottom)
  span: number;                 // how much of the side lights up, from the middle out (1 = all the way to the corners)
  glowWidth: number;            // width of the soft glow along the lit edge (px)
  sparkRate: number;            // glitter shed per second along a fully lit edge
  sparkLife: [number, number];  // how long each glint lingers (ms)
  sparkSpread: number;          // how far from the edge glints start (px)
  drift: number;                // how fast glints trail out to the side (px/s)
  float: number;                // gentle upward float (px/s)
  brightness: number;           // overall strength (0–1)
}

export const TRAIL_DEFAULTS: TrailConfig = {
  duration: 1200,
  reach: 0.5,
  span: 1,
  glowWidth: 5,
  sparkRate: 200,
  sparkLife: [1000, 3000],
  sparkSpread: 4,
  drift: 14,
  float: 5.5,
  brightness: 0.3,
};

/** One lit side edge. */
export interface TrailEdge {
  box: TrailBox;
  end: "left" | "right";
  /** Brightness relative to the config's (1 = full). */
  k: number;
  /** Which way the glitter drifts: -1 left, 1 right. */
  driftX: -1 | 1;
  /** Glints start just inside the edge instead of just outside (for the screen's own edges). */
  inward?: boolean;
  rgb: RGB;
}

/** Streaks: light that pulls out from a straight edge, one streak after another. */
export interface StreakConfig {
  count: number;       // streaks per launch
  cascade: number;     // ms from the first streak to the last (0 = all at once)
  order: "top-down" | "bottom-up" | "middle-out" | "random";
  span: number;        // share of the edge's height the streaks spread over, from the middle (0–1)
  jitter: number;      // how irregular the heights are (0 = evenly spaced, 1 = anywhere in its slot)
  reach: number;       // how far in they pull, as a share of the box's width
  reachVar: number;    // how much each streak's reach varies (0–1)
  tail: number;        // how long the tail lags behind the head (0 = a dot, 1 = the full streak)
  duration: number;    // ms one streak lives
  thickness: number;   // the bright core (px)
  glow: number;        // the soft glow around it (px)
  brightness: number;  // overall strength (0–1)
  tilt: number;        // largest random slope (degrees)
  sparkle: number;     // glitter shed from each head per second
}

export const STREAK_DEFAULTS: StreakConfig = {
  count: 9,
  cascade: 420,
  order: "top-down",
  span: 0.9,
  jitter: 0.6,
  reach: 0.38,
  reachVar: 0.5,
  tail: 0.55,
  duration: 900,
  thickness: 1.4,
  glow: 9,
  brightness: 0.55,
  tilt: 4,
  sparkle: 30,
};

/**
 * Stream and orbit (Your Day's voice slide). Tuned in the preview's "Voice stream" panel; its "Copy settings"
 * button gives a Partial<StreamConfig> to pass to stream() / orbit().
 */
export interface StreamConfig {
  // ── The rise (stream) ──
  rate: number;                 // glints per second at full voice
  idleRate: number;             // glints per second while held but quiet (0 = the stars stop when the voice does)
  flight: [number, number];     // ms from the button to the hero (a little quicker with livelier speech)
  pull: number;                 // how strongly the hero pulls them in (1 = steady speed; higher = slow start, fast finish)
  swirl: number;                // how far the paths bow out sideways (px)
  wander: number;               // each glint's own gentle drift off its path (px)
  spread: number;               // how far from the button's edge glints start (px)
  emitSpan: number;             // how much of the button's top edge sheds glitter (from the middle out)
  landSpan: number;             // how much of the hero's bottom receives it, from the middle out (1 = the whole bottom edge and both rounded corners)
  lane: number;                 // how far a glint may stray from its own lane (0 = straight up, 1 = anywhere along the edge)
  cross: number;                // share of glints that cross over to the other side, so the strands braid through the middle
  maxGlints: number;            // a ceiling on glints in the air at once (keeps older phones smooth)
  brightness: number;           // overall strength
  calm: number;                 // the last share of the way, where a glint calms before it reaches the edge
  // ── The receiving end: each glint that arrives stays just inside the hero's edge a while, twinkling, drifting in ──
  recvLife: [number, number];   // how long it lingers on the edge (ms)
  recvDrift: number;            // how fast it drifts into the hero (px/s)
  recvSpread: number;           // how far inside the edge it settles (px)
  maxRecv: number;              // a ceiling on glints gathered on the edge at once
  landStep: number;             // how much each absorbed glint adds to the hero's quiet glow
  landGlow: number;             // the glow's strength
  landWidth: number;            // the glow's width, as a share of the hero's width
  landFade: number;             // how slowly the glow settles back (per second)
  // ── Orbit (typing): sparkles all round the hero's edge, fed by setOrbitLevel ──
  orbitRate: number;            // sparkles per second at orbit level 1
  orbitDrift: number;           // how fast each drifts in from the edge (px/s)
  orbitSpeed: number;           // how fast they travel round the border (laps per second; 0 = twinkle in place)
  orbitLife: [number, number];  // how long each lingers (ms)
  orbitSpread: number;          // how far inside the border they settle (px)
  maxOrbit: number;             // a ceiling on sparkles on the edge at once
}

export const STREAM_DEFAULTS: StreamConfig = {
  rate: 150,
  idleRate: 0,
  flight: [2600, 4200],
  pull: 1.6,
  swirl: 40,
  wander: 5,
  spread: 4,
  emitSpan: 0.85,
  landSpan: 1,
  lane: 0.12,
  cross: 0.65,
  maxGlints: 320,
  brightness: 0.75,
  calm: 0.04,
  recvLife: [1000, 3000],
  recvDrift: 6,
  recvSpread: 4,
  maxRecv: 320,
  landStep: 0.004,
  landGlow: 0.2,
  landWidth: 0.62,
  landFade: 0.45,
  orbitRate: 220,
  orbitDrift: 6,
  orbitSpeed: 0,
  orbitLife: [1000, 3000],
  orbitSpread: 4,
  maxOrbit: 520,
};

export interface EdgeTrail {
  readonly canvas: HTMLCanvasElement;
  /** Matches the canvas to its on-screen size; returns its rect so boxes can be placed in it. */
  fit(): DOMRect;
  launch(edges: TrailEdge[]): void;
  /** Streaks pulling inward from the box's left or right side. */
  streaks(box: TrailBox, end: "left" | "right", rgb: RGB, config?: Partial<StreakConfig>): void;
  /**
   * Starts the stream: glitter from the top edge of `from` (the mic button) to the bottom edge of `to` (the hero).
   * The boxes are read for every new glint, so layout changes follow. `colors` tint about a third of the glints
   * (the rest are warm white and white). `config` is read on every frame, so changing it retunes a running stream.
   */
  stream(from: () => TrailBox | null, to: () => TrailBox | null, colors: RGB[], config?: Partial<StreamConfig>): void;
  /** 0–1: how much voice there is right now (drives the stream's rate). */
  setStreamLevel(level: number): void;
  /** Stops sending new glitter; what's in the air still arrives and fades on the hero's edge. */
  stopStream(): void;
  /** Starts sparkles all round `box`'s edge (read on every frame). Feed it with setOrbitLevel. */
  orbit(box: () => TrailBox | null, colors: RGB[], config?: Partial<StreamConfig>): void;
  /** 0–1: how much typing there is right now. */
  setOrbitLevel(level: number): void;
  /** Stops adding sparkles; the ones showing fade out. */
  stopOrbit(): void;
  destroy(): void;
}

/* Half of a rounded rectangle's outline, from the middle of its left side to the middle of its right
   side, over the top (side -1) or under the bottom (side 1). u runs 0 → 1 along it. Returns the
   point and the outward normal there. */
function edgeLength(b: TrailBox) {
  const r = Math.min(b.r, b.w / 2, b.h / 2);
  return 2 * (b.h / 2 - r) + Math.PI * r + (b.w - 2 * r);
}
function edgePoint(b: TrailBox, side: 1 | -1, u: number) {
  const r = Math.min(b.r, b.w / 2, b.h / 2), a = b.h / 2 - r, arc = (Math.PI * r) / 2, run = b.w - 2 * r;
  const midY = b.y + b.h / 2;
  let d = Math.max(0, Math.min(1, u)) * (2 * a + 2 * arc + run);
  let x: number, y: number, tx: number, ty: number;
  if (d < a) { x = b.x; y = midY + side * d; tx = 0; ty = side; }
  else if ((d -= a) < arc) { const th = d / r; x = b.x + r - Math.cos(th) * r; y = midY + side * (a + Math.sin(th) * r); tx = Math.sin(th); ty = side * Math.cos(th); }
  else if ((d -= arc) < run) { x = b.x + r + d; y = midY + side * (a + r); tx = 1; ty = 0; }
  else if ((d -= run) < arc) { const th = d / r; x = b.x + b.w - r + Math.sin(th) * r; y = midY + side * (a + Math.cos(th) * r); tx = Math.cos(th); ty = -side * Math.sin(th); }
  else { d -= arc; x = b.x + b.w; y = midY + side * (a - d); tx = 0; ty = -side; }
  return { x, y, nx: -side * ty, ny: side * tx };
}
/** A point q (0–1) of the way clockwise round a box's whole border, from the middle of its left side. */
function loopPoint(b: TrailBox, q: number) {
  return q < 0.5 ? edgePoint(b, -1, q * 2) : edgePoint(b, 1, 1 - (q - 0.5) * 2);
}

type Streak = { x0: number; y0: number; dir: 1 | -1; slope: number; reach: number; start: number; s: StreakConfig; rgb: RGB };
type Glint = { x: number; y: number; vx: number; vy: number; born: number; life: number; size: number; tw: number; rgb: RGB };
/** A glint rising from the button to the hero, along a cubic curve. */
type Mote = {
  x0: number; y0: number; tx: number; ty: number; tnx: number; tny: number;
  c1x: number; c1y: number; c2x: number; c2y: number;
  born: number; life: number; size: number; rgb: RGB; tw: number; wf: number; wp: number;
};
/** A sparkle on the hero's edge while typing. */
type OrbitGlint = { q: number; sp: number; off: number; dr: number; wx: number; born: number; life: number; size: number; tw: number; rgb: RGB };

const WARM: RGB = [255, 238, 200];
const WHITE: RGB = [255, 255, 255];

/** `config` is read on every frame, so changing its values retunes a trail that is already running. */
export function createEdgeTrail(canvas: HTMLCanvasElement, config: Partial<TrailConfig> = {}): EdgeTrail {
  const c2d = canvas.getContext("2d");
  const lit: (TrailEdge & { start: number })[] = [];
  const glints: Glint[] = [];
  const streaks: Streak[] = [];
  let raf: number | null = null;
  let last = 0;
  let dpr = 1;

  // Stream + orbit state.
  const motes: Mote[] = [];
  const recv: Glint[] = [];
  const orb: OrbitGlint[] = [];
  let streamCfg: Partial<StreamConfig> = {};
  let streamOn = false, streamLevel = 0, streamAcc = 0, streamColors: RGB[] = [WHITE];
  let getFrom: (() => TrailBox | null) | null = null, getTo: (() => TrailBox | null) | null = null;
  let orbitOn = false, orbitLevel = 0, orbitAcc = 0, orbitColors: RGB[] = [WHITE];
  let getOrbit: (() => TrailBox | null) | null = null;
  let landE = 0;

  const rgbaOf = ([R, G, B]: RGB, a: number) => `rgba(${R},${G},${B},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
  const toWhite = ([R, G, B]: RGB, k: number): RGB => [R + (255 - R) * k, G + (255 - G) * k, B + (255 - B) * k].map(Math.round) as RGB;
  const run = () => { if (raf == null) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const star = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
    ctx.beginPath(); ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
  };
  /** The arrows' glint: a four-point star when large, a dot when small. */
  const drawGlint = (ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rgb: RGB, a: number) => {
    if (size > 1.5) {
      ctx.fillStyle = rgbaOf(rgb, a * 0.3); star(ctx, x, y, size * 2.8);
      ctx.fillStyle = rgbaOf(rgb, a); star(ctx, x, y, size * 1.3);
    } else {
      ctx.fillStyle = rgbaOf(rgb, a * 0.9); ctx.beginPath(); ctx.arc(x, y, size * 0.7, 0, Math.PI * 2); ctx.fill();
    }
  };
  const twinkleAt = (tw: number, now: number) => 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(tw + now / 170)), 2);
  const pickColor = (colors: RGB[]): RGB => {
    const roll = Math.random();
    return roll < 0.45 ? WARM : roll < 0.7 ? WHITE : colors[(Math.random() * colors.length) | 0] ?? WHITE;
  };

  const frame = (now: number) => {
    if (!c2d) { raf = null; return; }
    const C: TrailConfig = { ...TRAIL_DEFAULTS, ...config };
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    c2d.clearRect(0, 0, canvas.width, canvas.height);
    c2d.globalCompositeOperation = "lighter";
    const K = C.brightness;

    for (let i = lit.length - 1; i >= 0; i--) {
      const e = lit[i], t = (now - e.start) / C.duration;
      if (t < 0) continue;
      if (t >= 1) { lit.splice(i, 1); continue; }
      const L = edgeLength(e.box), r = Math.min(e.box.r, e.box.w / 2, e.box.h / 2);
      const uMax = ((e.box.h / 2 - r + (Math.PI * r / 2) * C.reach) / L) * C.span;
      // pos 0 → 1 runs the whole side, top end to bottom end.
      const along = (pos: number) => {
        const side: 1 | -1 = pos < 0.5 ? -1 : 1, u = Math.abs(pos - 0.5) * 2 * uMax;
        return edgePoint(e.box, side, e.end === "left" ? u : 1 - u);
      };
      const a = Math.pow(t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88, 1.4) * K * e.k;

      // The lit edge: a soft glow and a fine bright line, fading toward the corners.
      const steps = 24;
      for (const [w, k] of [[C.glowWidth, 0.14], [1.3, 0.7]] as const) {
        c2d.lineWidth = w; c2d.lineCap = "round";
        let prev = along(0);
        for (let j = 1; j <= steps; j++) {
          const pos = j / steps, pt = along(pos), f = Math.pow(Math.sin(Math.PI * (pos - 0.5 / steps)), 0.8);
          c2d.strokeStyle = rgbaOf(f > 0.75 ? [255, 246, 225] : e.rgb, a * k * f);
          c2d.beginPath(); c2d.moveTo(prev.x, prev.y); c2d.lineTo(pt.x, pt.y); c2d.stroke();
          prev = pt;
        }
      }

      // Glitter shed all along the edge, drifting out to the side.
      let n = C.sparkRate * dt * (a / K);
      while (n > 0) {
        if (Math.random() < n) {
          const pos = 0.5 + (Math.random() - 0.5) * Math.random() * 1.9, pt = along(Math.max(0, Math.min(1, pos))), roll = Math.random();
          const off = (Math.random() - 0.3) * C.sparkSpread * 2 * (e.inward ? -1 : 1);
          glints.push({
            x: pt.x + pt.nx * off, y: pt.y + pt.ny * off,
            vx: e.driftX * C.drift * (0.3 + Math.random() * 0.9) * (0.5 + e.k * 0.5),
            vy: -C.float * Math.random() + (Math.random() - 0.5) * 2.5,
            born: now, life: C.sparkLife[0] + Math.random() * (C.sparkLife[1] - C.sparkLife[0]),
            size: 0.6 + Math.pow(Math.random(), 2.2) * 2.2, tw: Math.random() * 6.28,
            rgb: roll < 0.45 ? [255, 238, 200] : roll < 0.7 ? [255, 255, 255] : e.rgb,
          });
        }
        n -= 1;
      }
    }

    // Streaks: a bright head pulls inward, its tail following behind, then the whole streak fades.
    for (let i = streaks.length - 1; i >= 0; i--) {
      const st = streaks[i], s = st.s, t = (now - st.start) / s.duration;
      if (t < 0) continue;
      if (t >= 1) { streaks.splice(i, 1); continue; }
      const q = t * (1 + s.tail);
      const head = easeOut(q) * st.reach, tailD = easeOut(q - s.tail) * st.reach;
      if (head - tailD < 0.5) continue;
      const a = Math.min(1, t / 0.08) * Math.pow(1 - t, 0.9) * s.brightness;
      const hx = st.x0 + st.dir * head, hy = st.y0 + head * st.slope;
      const tx = st.x0 + st.dir * tailD, ty = st.y0 + tailD * st.slope;
      const hot = toWhite(st.rgb, 0.55);
      for (const [w, k] of [[s.glow, 0.22], [s.thickness, 1]] as const) {
        const g = c2d.createLinearGradient(tx, ty, hx, hy);
        g.addColorStop(0, rgbaOf(st.rgb, 0));
        g.addColorStop(0.65, rgbaOf(st.rgb, a * k * 0.7));
        g.addColorStop(1, rgbaOf(hot, a * k));
        c2d.strokeStyle = g; c2d.lineWidth = w; c2d.lineCap = "round";
        c2d.beginPath(); c2d.moveTo(tx, ty); c2d.lineTo(hx, hy); c2d.stroke();
      }
      c2d.fillStyle = rgbaOf(hot, a * 0.9); star(c2d, hx, hy, 1.6 + s.thickness);
      if (Math.random() < s.sparkle * dt * (a / Math.max(0.01, s.brightness))) {
        glints.push({ x: hx, y: hy, vx: st.dir * (4 + Math.random() * 10), vy: -C.float * Math.random() + (Math.random() - 0.5) * 3,
          born: now, life: C.sparkLife[0] + Math.random() * (C.sparkLife[1] - C.sparkLife[0]),
          size: 0.6 + Math.pow(Math.random(), 2.2) * 2.2, tw: Math.random() * 6.28, rgb: Math.random() < 0.5 ? [255, 238, 200] : st.rgb });
      }
    }

    // ── Stream: new glitter on the button's top edge, each glint in its own lane up to the hero's bottom edge ──
    const SC: StreamConfig = { ...STREAM_DEFAULTS, ...streamCfg };
    if (streamOn && getFrom && getTo) {
      streamAcc += (SC.idleRate + SC.rate * streamLevel) * dt;
      let guard = 0;
      while (streamAcc >= 1 && guard++ < 12) {
        streamAcc -= 1;
        const f = getFrom(), t = getTo();
        if (!f || !t) break;
        if (motes.length >= SC.maxGlints) { streamAcc = 0; break; }
        const fr = Math.min(f.r, f.w / 2), tr = Math.min(t.r, t.w / 2);
        // Its lane: k across the button, kt across the hero (crossed strands land on the other side).
        const k = Math.random() - 0.5, crossed = Math.random() < SC.cross;
        const kt = Math.max(-0.5, Math.min(0.5, (crossed ? -k : k) + (Math.random() - 0.5) * SC.lane));
        const x0 = f.x + f.w / 2 + k * SC.emitSpan * (f.w - 2 * fr), y0 = f.y - (Math.random() - 0.3) * SC.spread * 2;
        // The hero's bottom: its straight edge and both rounded corners (the lower outline, without the sides' straight parts).
        const sideLen = t.h / 2 - tr, L = edgeLength(t), uLo = sideLen / L, uHi = 1 - sideLen / L;
        const tp = edgePoint(t, 1, 0.5 + kt * SC.landSpan * (uHi - uLo));
        const sw = (Math.random() - 0.5) * SC.swirl, lift = 18 + Math.random() * 40;
        motes.push({
          x0, y0, tx: tp.x, ty: tp.y, tnx: tp.nx, tny: tp.ny,
          c1x: x0 + sw, c1y: y0 - lift - Math.random() * 20,
          c2x: tp.x - sw * 0.6, c2y: tp.y + 50 + Math.random() * 70,
          born: now, life: (SC.flight[0] + Math.random() * (SC.flight[1] - SC.flight[0])) * (1 - 0.25 * streamLevel),
          size: 0.6 + Math.pow(Math.random(), 2.2) * 2.2, rgb: pickColor(streamColors),
          tw: Math.random() * 6.28, wf: 0.6 + Math.random() * 1.2, wp: Math.random() * 6.28,
        });
      }
    }
    for (let i = motes.length - 1; i >= 0; i--) {
      const m = motes[i], u = (now - m.born) / m.life;
      if (u >= 1) {
        // Arrived: it stays just inside the hero's edge a while, drifting in as it fades.
        motes.splice(i, 1);
        if (recv.length < SC.maxRecv) {
          const off = (Math.random() * 0.85 + 0.15) * SC.recvSpread, sp = SC.recvDrift * (0.3 + Math.random() * 0.9);
          recv.push({
            x: m.tx - m.tnx * off, y: m.ty - m.tny * off,
            vx: -m.tnx * sp + (Math.random() - 0.5) * 2.5, vy: -m.tny * sp - Math.random() * 2,
            born: now, life: SC.recvLife[0] + Math.random() * (SC.recvLife[1] - SC.recvLife[0]),
            size: m.size * 0.88, tw: m.tw, rgb: m.rgb,
          });
        }
        landE = Math.min(1, landE + SC.landStep);
        continue;
      }
      // Leaves slowly, pulled in faster as it nears; wanders a little on its own; calms just before it lands.
      const p = Math.pow(u, SC.pull), q = 1 - p;
      const x = q * q * q * m.x0 + 3 * q * q * p * m.c1x + 3 * q * p * p * m.c2x + p * p * p * m.tx;
      const y = q * q * q * m.y0 + 3 * q * q * p * m.c1y + 3 * q * p * p * m.c2y + p * p * p * m.ty;
      const wob = SC.wander * (1 - p) * Math.min(1, u * 3), t2 = (now - m.born) / 1000;
      const gx = x + Math.sin(m.wp + t2 * m.wf * 2.1) * wob, gy = y + Math.cos(m.wp * 1.3 + t2 * m.wf * 1.7) * wob * 0.6;
      const calmK = SC.calm > 0 ? Math.max(0, Math.min(1, (p - (1 - SC.calm)) / SC.calm)) : 0, ease = calmK * calmK * (3 - 2 * calmK);
      const life = (u < 0.12 ? u / 0.12 : 1) * (1 - ease);
      const tw = twinkleAt(m.tw, now);
      drawGlint(c2d, gx, gy, m.size * (1 - 0.12 * p) * (1 - 0.3 * ease), m.rgb, life * (tw + (0.7 - tw) * ease) * SC.brightness);
    }

    // ── Orbit: sparkles gathering all round a box's edge, drifting in as they fade ──
    const ob = getOrbit ? getOrbit() : null;
    if (orbitOn && ob) {
      orbitAcc += SC.orbitRate * orbitLevel * dt;
      let guard = 0;
      while (orbitAcc >= 1 && guard++ < 10) {
        orbitAcc -= 1;
        if (orb.length >= SC.maxOrbit) { orbitAcc = 0; break; }
        orb.push({
          q: Math.random(), sp: SC.orbitSpeed * (0.6 + Math.random() * 0.8), off: (Math.random() * 0.85 + 0.15) * SC.orbitSpread,
          dr: SC.orbitDrift * (0.3 + Math.random() * 0.9), wx: (Math.random() - 0.5) * 2.5,
          born: now, life: SC.orbitLife[0] + Math.random() * (SC.orbitLife[1] - SC.orbitLife[0]),
          size: 0.6 + Math.pow(Math.random(), 2.2) * 2.2, tw: Math.random() * 6.28, rgb: pickColor(orbitColors),
        });
      }
    }
    for (let i = orb.length - 1; i >= 0; i--) {
      const g = orb[i], age = (now - g.born) / g.life;
      if (age >= 1 || !ob) { orb.splice(i, 1); continue; }
      g.q = (g.q + g.sp * dt) % 1;
      const t2 = (now - g.born) / 1000, inn = g.off + g.dr * t2;
      const pt = loopPoint(ob, g.q);
      const life = age < 0.08 ? age / 0.08 : Math.pow(1 - (age - 0.08) / 0.92, 1.3);
      drawGlint(c2d, pt.x - pt.nx * inn + g.wx * t2, pt.y - pt.ny * inn - t2 * 1.5, g.size, g.rgb, life * twinkleAt(g.tw, now) * SC.brightness);
    }

    // The glitter gathered on the hero's edge.
    for (let i = recv.length - 1; i >= 0; i--) {
      const g = recv[i], age = (now - g.born) / g.life;
      if (age >= 1) { recv.splice(i, 1); continue; }
      g.x += g.vx * dt; g.y += g.vy * dt; g.vx *= 0.99; g.vy *= 0.99;
      drawGlint(c2d, g.x, g.y, g.size, g.rgb, Math.pow(1 - age, 1.3) * twinkleAt(g.tw, now) * SC.brightness);
    }

    // A quiet, wide warm glow inside the hero's lower part, building slowly as glitter is absorbed.
    const tBox = getTo ? getTo() : null;
    if (landE > 0.005 && tBox) {
      const R = (tBox.w * SC.landWidth) / 2;
      c2d.save(); c2d.translate(tBox.x + tBox.w / 2, tBox.y + tBox.h - 20); c2d.scale(1, 0.34);
      const g = c2d.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, rgbaOf([236, 210, 150], landE * SC.landGlow));
      g.addColorStop(0.55, rgbaOf([236, 201, 128], landE * SC.landGlow * 0.35));
      g.addColorStop(1, rgbaOf([236, 201, 128], 0));
      c2d.fillStyle = g; c2d.beginPath(); c2d.arc(0, 0, R, 0, Math.PI * 2); c2d.fill(); c2d.restore();
      landE *= Math.exp(-dt * SC.landFade);
    }

    for (let i = glints.length - 1; i >= 0; i--) {
      const p = glints[i], age = (now - p.born) / p.life;
      if (age >= 1) { glints.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.99; p.vy *= 0.99;
      const life = age < 0.12 ? age / 0.12 : Math.pow(1 - (age - 0.12) / 0.88, 1.3);
      const twinkle = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(p.tw + now / 170)), 2);
      const al = life * twinkle * K;
      if (p.size > 1.5) {
        c2d.fillStyle = rgbaOf(p.rgb, al * 0.3); star(c2d, p.x, p.y, p.size * 2.8);
        c2d.fillStyle = rgbaOf(p.rgb, al); star(c2d, p.x, p.y, p.size * 1.3);
      } else {
        c2d.fillStyle = rgbaOf(p.rgb, al * 0.9); c2d.beginPath(); c2d.arc(p.x, p.y, p.size * 0.7, 0, Math.PI * 2); c2d.fill();
      }
    }
    c2d.globalCompositeOperation = "source-over";
    if (lit.length || glints.length || streaks.length || motes.length || recv.length || orb.length || streamOn || orbitOn || landE > 0.005) {
      raf = requestAnimationFrame(frame);
    } else { c2d.clearRect(0, 0, canvas.width, canvas.height); raf = null; }
  };

  return {
    canvas,
    fit() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const W = Math.round(rect.width * dpr), H = Math.round(rect.height * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      return rect;
    },
    launch(edges) {
      if (!c2d) return;
      const now = performance.now();
      edges.forEach((e) => lit.push({ ...e, start: now }));
      run();
    },
    streaks(box, end, rgb, config = {}) {
      if (!c2d) return;
      const s: StreakConfig = { ...STREAK_DEFAULTS, ...config };
      const n = Math.max(1, Math.round(s.count)), now = performance.now();
      const top = box.y + box.h * (0.5 - s.span / 2), slot = (box.h * s.span) / n;
      const dir: 1 | -1 = end === "left" ? 1 : -1, x0 = end === "left" ? box.x : box.x + box.w;
      const shuffled = Array.from({ length: n }, (_, i) => i).sort(() => Math.random() - 0.5);
      for (let i = 0; i < n; i++) {
        const step = n > 1 ? i / (n - 1) : 0;
        const order = s.order === "bottom-up" ? 1 - step
          : s.order === "middle-out" ? Math.abs(step - 0.5) * 2
          : s.order === "random" ? shuffled[i] / Math.max(1, n - 1) : step;
        const y0 = top + slot * (i + 0.5 + (Math.random() - 0.5) * s.jitter);
        const tilt = ((Math.random() * 2 - 1) * s.tilt * Math.PI) / 180;
        streaks.push({
          x0, y0, dir, rgb, s,
          slope: Math.tan(tilt),
          reach: box.w * s.reach * (1 - s.reachVar * Math.random()),
          start: now + order * s.cascade,
        });
      }
      run();
    },
    stream(from, to, colors, cfg = {}) {
      if (!c2d) return;
      streamCfg = cfg; getFrom = from; getTo = to; streamColors = colors.length ? colors : [WHITE];
      streamOn = true; streamAcc = 0;
      run();
    },
    setStreamLevel(level) { streamLevel = Math.max(0, Math.min(1, level)); },
    stopStream() { streamOn = false; streamLevel = 0; },
    orbit(box, colors, cfg) {
      if (!c2d) return;
      if (cfg) streamCfg = cfg;
      getOrbit = box; orbitColors = colors.length ? colors : [WHITE]; orbitOn = true; orbitAcc = 0;
      run();
    },
    setOrbitLevel(level) { orbitLevel = Math.max(0, Math.min(1, level)); },
    stopOrbit() { orbitOn = false; orbitLevel = 0; },
    destroy() {
      if (raf != null) cancelAnimationFrame(raf);
      raf = null;
      lit.length = 0;
      glints.length = 0;
      streaks.length = 0;
      motes.length = 0; recv.length = 0; orb.length = 0;
      streamOn = false; orbitOn = false; landE = 0;
    },
  };
}