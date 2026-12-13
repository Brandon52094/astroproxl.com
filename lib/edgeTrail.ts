/**
 * EDGE TRAIL — a lit edge that sheds glitter, plus streaks that pull out from it, drawn on a canvas.
 *
 * Shared by:
 *   • Your Day's reading switch — tapping ‹ / › lights the button's side edges.
 *   • The pager — changing page lights the screen's left or right edge and sends streaks
 *     pulling out from it, one after another from the top down.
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

export interface EdgeTrail {
  readonly canvas: HTMLCanvasElement;
  /** Matches the canvas to its on-screen size; returns its rect so boxes can be placed in it. */
  fit(): DOMRect;
  launch(edges: TrailEdge[]): void;
  /** Streaks pulling inward from the box's left or right side. */
  streaks(box: TrailBox, end: "left" | "right", rgb: RGB, config?: Partial<StreakConfig>): void;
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

type Streak = { x0: number; y0: number; dir: 1 | -1; slope: number; reach: number; start: number; s: StreakConfig; rgb: RGB };
type Glint = { x: number; y: number; vx: number; vy: number; born: number; life: number; size: number; tw: number; rgb: RGB };

/** `config` is read on every frame, so changing its values retunes a trail that is already running. */
export function createEdgeTrail(canvas: HTMLCanvasElement, config: Partial<TrailConfig> = {}): EdgeTrail {
  const c2d = canvas.getContext("2d");
  const lit: (TrailEdge & { start: number })[] = [];
  const glints: Glint[] = [];
  const streaks: Streak[] = [];
  let raf: number | null = null;
  let last = 0;
  let dpr = 1;

  const rgbaOf = ([R, G, B]: RGB, a: number) => `rgba(${R},${G},${B},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
  const toWhite = ([R, G, B]: RGB, k: number): RGB => [R + (255 - R) * k, G + (255 - G) * k, B + (255 - B) * k].map(Math.round) as RGB;
  const run = () => { if (raf == null) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const star = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
    ctx.beginPath(); ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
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
    if (lit.length || glints.length || streaks.length) raf = requestAnimationFrame(frame);
    else { c2d.clearRect(0, 0, canvas.width, canvas.height); raf = null; }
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
    destroy() {
      if (raf != null) cancelAnimationFrame(raf);
      raf = null;
      lit.length = 0;
      glints.length = 0;
      streaks.length = 0;
    },
  };
}