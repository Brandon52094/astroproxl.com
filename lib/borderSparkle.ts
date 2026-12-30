/**
 * borderSparkle: a soft, always-on sparkle around a rounded box's border (the reading button on the Your Day panel).
 *
 * Tiny sparkles twinkle in and out at random all the way round the border; nothing travels. They stay within a few
 * pixels of the edge and drift slightly outward as they fade. The colour follows the current reading (setColor).
 * It pauses while `paused()` returns true (a hold, voice, sending) and while the tab is hidden, and does nothing for
 * people who prefer reduced motion (the caller skips creating it).
 *
 * The canvas should sit over the box with some margin around it (the same canvas box as the arrow trail's).
 */

export interface BorderSparkleOptions {
  /** The box whose border sparkles. */
  box: () => HTMLElement | null;
  /** Corner radius of the box, in px. */
  radius: number;
  /** True while it should rest (no new sparkles; the ones showing fade out). */
  paused?: () => boolean;
  /** Starting colour, "#RRGGBB". */
  color?: string;
  /** Sparkles per second (default RATE). */
  rate?: number;
}

export interface BorderSparkle {
  canvas: HTMLCanvasElement;
  setColor(hex: string): void;
  destroy(): void;
}

/* How it looks. Rates are sparkles per second. */
const RATE = 32;                        // was 16: twice the resting sparkle
const LIFE_MIN = 900, LIFE_MAX = 2300;   // ms
const SIZE_MIN = 0.5, SIZE_MAX = 1.25;   // px (core radius)
const DRIFT = 4.5;                       // px outward over a sparkle's life
const PEAK_MIN = 0.4, PEAK_MAX = 0.95;   // brightest alpha (was 0.3–0.85)
const WHITE_SHARE = 0.35;                // share of near-white sparkles among the coloured ones
const MAX_SPARKLES = 120;

interface Spark { x: number; y: number; nx: number; ny: number; born: number; life: number; size: number; drift: number; peak: number; white: boolean }
interface Geo { x: number; y: number; w: number; h: number; r: number; segs: number[]; len: number }

const rgbOf = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toward = (rgb: [number, number, number], k: number) => rgb.map((v) => Math.round(v + (255 - v) * k)).join(",");

export function createBorderSparkle(canvas: HTMLCanvasElement, opts: BorderSparkleOptions): BorderSparkle {
  const ctx = canvas.getContext("2d");
  let W = 0, H = 0, dpr = 1, geo: Geo | null = null, sparks: Spark[] = [];
  let rgb = rgbOf(opts.color ?? "#E2E8F0"), col = toward(rgb, 0.2), colW = toward(rgb, 0.85);
  let raf = 0, last = performance.now(), acc = 0, alive = true;

  function fit() {
    const el = opts.box(); if (!el) { geo = null; return; }
    const cr = canvas.getBoundingClientRect(), br = el.getBoundingClientRect();
    if (!cr.width || !br.width) { geo = null; return; }
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cr.width !== W || cr.height !== H) { W = cr.width; H = cr.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    const r = Math.min(opts.radius, br.height / 2), w = br.width - 1, h = br.height - 1;
    const sw = w - 2 * r, sh = h - 2 * r, arc = (Math.PI * r) / 2, segs = [sw, arc, sh, arc, sw, arc, sh, arc];
    geo = { x: br.left - cr.left + 0.5, y: br.top - cr.top + 0.5, w, h, r, segs, len: 2 * sw + 2 * sh + 4 * arc };
  }

  /** A point on the border at u (0..1, clockwise from the top edge's left end) and its outward normal. */
  function at(g: Geo, u: number): [number, number, number, number] {
    let d = (((u % 1) + 1) % 1) * g.len, i = 0;
    while (i < 7 && d > g.segs[i]) { d -= g.segs[i]; i++; }
    const { r, x: L, y: T } = g, R = g.x + g.w, B = g.y + g.h;
    const corner = (cx: number, cy: number, a0: number): [number, number, number, number] => {
      const a = a0 + d / r; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a), Math.sin(a)];
    };
    switch (i) {
      case 0: return [L + r + d, T, 0, -1];
      case 1: return corner(R - r, T + r, -Math.PI / 2);
      case 2: return [R, T + r + d, 1, 0];
      case 3: return corner(R - r, B - r, 0);
      case 4: return [R - r - d, B, 0, 1];
      case 5: return corner(L + r, B - r, Math.PI / 2);
      case 6: return [L, B - r - d, -1, 0];
      default: return corner(L + r, T + r, Math.PI);
    }
  }

  function spawn(g: Geo, now: number) {
    if (sparks.length >= MAX_SPARKLES) return;
    const [x, y, nx, ny] = at(g, Math.random()), out = Math.random() * 2.2 - 0.6;
    sparks.push({
      x: x + nx * out, y: y + ny * out, nx, ny, born: now,
      life: LIFE_MIN + Math.random() * (LIFE_MAX - LIFE_MIN),
      size: SIZE_MIN + Math.random() * (SIZE_MAX - SIZE_MIN),
      drift: DRIFT * (0.4 + Math.random() * 0.6),
      peak: PEAK_MIN + Math.random() * (PEAK_MAX - PEAK_MIN),
      white: Math.random() < WHITE_SHARE,
    });
  }

  function frame(now: number) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(64, now - last); last = now;
    if (document.hidden || !ctx) return;
    if (!geo) { fit(); if (!geo) return; }
    const g = geo;
    if (!opts.paused?.()) {
      acc += ((opts.rate ?? RATE) * dt) / 1000;
      while (acc >= 1) { acc--; spawn(g, now); }
    } else acc = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!sparks.length) return;
    ctx.globalCompositeOperation = "lighter";
    sparks = sparks.filter((p) => {
      const t = (now - p.born) / p.life; if (t >= 1) return false;
      const a = p.peak * Math.sin(Math.PI * t) * (0.75 + 0.25 * Math.sin(now / 90 + p.born));
      const d = p.drift * t, x = p.x + p.nx * d, y = p.y + p.ny * d - t * 1.5, c = p.white ? colW : col;
      ctx.fillStyle = `rgba(${c},${a * 0.22})`; ctx.beginPath(); ctx.arc(x, y, p.size * 3, 0, 6.2832); ctx.fill();
      ctx.fillStyle = `rgba(${c},${a})`; ctx.beginPath(); ctx.arc(x, y, p.size, 0, 6.2832); ctx.fill();
      return true;
    });
    ctx.globalCompositeOperation = "source-over";
  }

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => fit()) : null;
  const el = opts.box(); if (el) ro?.observe(el);
  ro?.observe(canvas);
  window.addEventListener("resize", fit);
  fit();
  raf = requestAnimationFrame(frame);

  return {
    canvas,
    setColor(hex: string) { rgb = rgbOf(hex); col = toward(rgb, 0.2); colW = toward(rgb, 0.85); },
    destroy() {
      alive = false; cancelAnimationFrame(raf); ro?.disconnect(); window.removeEventListener("resize", fit);
      ctx?.clearRect(0, 0, canvas.width, canvas.height); sparks = [];
    },
  };
}