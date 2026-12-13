/**
 * RIBBON SPARKLES — glitter that drifts off the hero's elemental balance ribbon (the "E.B" line), each glint in
 * the element colour of the spot it came from. Gentle and constant, like the reading button's edge glitter when
 * you tap ‹ ›, but slow enough to sit quietly in the background.
 *
 * The canvas covers the hero card; `ribbon()` says where the ribbon is inside it (CSS px). `config` is read on
 * every frame, so changing its values retunes it live.
 */

export type RGB = [number, number, number];

export interface SparkleConfig {
  rate: number;        // glints per second along the whole ribbon (0 = none)
  drift: number;       // how far they float off the line (px/s)
  brightness: number;  // overall strength (0–1.5)
  size: number;        // glint size multiplier
  life: [number, number]; // how long each glint lingers (ms)
}

export const SPARKLE_DEFAULTS: SparkleConfig = {
  rate: 9,
  drift: 7,
  brightness: 0.75,
  size: 1,
  life: [1400, 3400],
};

export interface RibbonSparkles {
  readonly canvas: HTMLCanvasElement;
  start(): void;
  stop(): void;
  destroy(): void;
}

type Glint = { x: number; y: number; vx: number; vy: number; born: number; life: number; size: number; tw: number; rgb: RGB };

export function createRibbonSparkles(
  canvas: HTMLCanvasElement,
  opts: {
    /** The ribbon inside the canvas (CSS px): its left end, centre line and length. */
    ribbon: () => { x: number; y: number; w: number } | null;
    /** The element colour at a point along the ribbon (0 = left end, 1 = right end). */
    colorAt: (t: number) => RGB;
    config?: Partial<SparkleConfig>;
  },
): RibbonSparkles {
  const c2d = canvas.getContext("2d");
  const glints: Glint[] = [];
  let raf: number | null = null, last = 0, dpr = 1, running = false, sizedAt = -1e9;

  const rgbaOf = ([R, G, B]: RGB, a: number) => `rgba(${R},${G},${B},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  const toWhite = ([R, G, B]: RGB, k: number): RGB => [R + (255 - R) * k, G + (255 - G) * k, B + (255 - B) * k].map(Math.round) as RGB;
  const star = (x: number, y: number, r: number) => {
    if (!c2d) return;
    c2d.beginPath(); c2d.moveTo(x, y - r);
    c2d.quadraticCurveTo(x, y, x + r, y); c2d.quadraticCurveTo(x, y, x, y + r);
    c2d.quadraticCurveTo(x, y, x - r, y); c2d.quadraticCurveTo(x, y, x, y - r); c2d.fill();
  };
  const fit = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  };

  const frame = (now: number) => {
    if (!c2d) { raf = null; return; }
    const C: SparkleConfig = { ...SPARKLE_DEFAULTS, ...opts.config };
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (now - sizedAt > 1000) { fit(); sizedAt = now; }   // follow size changes without a resize observer
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    c2d.clearRect(0, 0, canvas.width, canvas.height);
    c2d.globalCompositeOperation = "lighter";

    // New glints along the ribbon (fewer towards its fading ends).
    const rb = running ? opts.ribbon() : null;
    if (rb && rb.w > 0 && glints.length < 70) {
      let n = C.rate * dt;
      while (n > 0) {
        if (Math.random() < n) {
          const t = 0.06 + 0.88 * (0.5 + (Math.random() - 0.5) * Math.sqrt(Math.random()));
          const up = Math.random() < 0.5 ? -1 : 1;
          const base = opts.colorAt(t);
          glints.push({
            x: rb.x + rb.w * t, y: rb.y + (Math.random() - 0.5) * 2,
            vx: (Math.random() - 0.5) * C.drift * 0.7, vy: up * C.drift * (0.35 + Math.random() * 0.8) - 1.2,
            born: now, life: C.life[0] + Math.random() * (C.life[1] - C.life[0]),
            size: (0.5 + Math.pow(Math.random(), 2.2) * 1.9) * C.size, tw: Math.random() * 6.28,
            rgb: Math.random() < 0.35 ? toWhite(base, 0.65) : toWhite(base, 0.15),
          });
        }
        n -= 1;
      }
    }

    for (let i = glints.length - 1; i >= 0; i--) {
      const p = glints[i], age = (now - p.born) / p.life;
      if (age >= 1) { glints.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.985; p.vy *= 0.985;
      const life = age < 0.15 ? age / 0.15 : Math.pow(1 - (age - 0.15) / 0.85, 1.4);
      const twinkle = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(p.tw + now / 260)), 2);
      const a = life * twinkle * C.brightness;
      if (p.size > 1.3) {
        c2d.fillStyle = rgbaOf(p.rgb, a * 0.28); star(p.x, p.y, p.size * 2.8);
        c2d.fillStyle = rgbaOf(p.rgb, a); star(p.x, p.y, p.size * 1.2);
      } else {
        c2d.fillStyle = rgbaOf(p.rgb, a * 0.9); c2d.beginPath(); c2d.arc(p.x, p.y, p.size * 0.7, 0, Math.PI * 2); c2d.fill();
      }
    }
    c2d.globalCompositeOperation = "source-over";
    if (running || glints.length) raf = requestAnimationFrame(frame);
    else { c2d.clearRect(0, 0, canvas.width, canvas.height); raf = null; }
  };

  return {
    canvas,
    start() {
      running = true;
      if (raf == null) { fit(); sizedAt = performance.now(); last = performance.now(); raf = requestAnimationFrame(frame); }
    },
    stop() { running = false; },   // glints already out fade away on their own
    destroy() {
      running = false;
      if (raf != null) cancelAnimationFrame(raf);
      raf = null;
      glints.length = 0;
    },
  };
}

/** The element colour at a point along the elemental balance ribbon, matching its gradient (shares = counts). */
export function elementColorAt(stops: Array<{ at: number; rgb: RGB }>, t: number): RGB {
  if (!stops.length) return [255, 255, 255];
  if (t <= stops[0].at) return stops[0].rgb;
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i].at) {
      const a = stops[i - 1], b = stops[i], k = (t - a.at) / (b.at - a.at || 1);
      return [0, 1, 2].map((j) => Math.round(a.rgb[j] + (b.rgb[j] - a.rgb[j]) * k)) as RGB;
    }
  }
  return stops[stops.length - 1].rgb;
}