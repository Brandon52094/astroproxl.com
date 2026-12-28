import type { Sky } from "./sky";

/**
 * RETROGRADES — which planets are moving backwards, until when, and the path each one really draws across the sky
 * while it does. Longitudes come from lib/chart/sky.ts; heights above or below the Sun's path are worked out here from
 * each planet's orbit (JPL's published elements), which is plenty for a drawing.
 */
const DAY = 864e5;
/** The planets that can turn back, fastest first. The Sun and Moon never do. */
export const TURNING = ["Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];

/** [size, stretch, tilt, longitude, nearest point, node] in 2000, then how much each changes in a century. */
const ORBIT: Record<string, number[]> = {
  Mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  Venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
  Earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
  Mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  Jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  Saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  Uranus: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503, -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
  Neptune: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
  Pluto: [39.48211675, 0.2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684, -0.00031596, 0.0000517, 0.00004818, 145.20780515, -0.04062942, -0.01183482],
};
const RAD = Math.PI / 180;
/** Where a planet is around the Sun. */
function around(name: string, ms: number): [number, number, number] {
  const T = (ms / DAY - 10957.5) / 36525, o = ORBIT[name], v = [0, 1, 2, 3, 4, 5].map((i) => o[i] + o[i + 6] * T);
  const [a, e, i, L, peri, node] = v, M = (L - peri) * RAD, w = (peri - node) * RAD, n = node * RAD, t = i * RAD;
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 7; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const u = x * Math.cos(w) - y * Math.sin(w), q = x * Math.sin(w) + y * Math.cos(w);
  return [u * Math.cos(n) - q * Math.sin(n) * Math.cos(t), u * Math.sin(n) + q * Math.cos(n) * Math.cos(t), q * Math.sin(t)];
}
/** Degrees above (or below) the Sun's path, seen from Earth. */
export function latitude(name: string, ms: number): number {
  const p = around(name, ms), g = around("Earth", ms), d = p.map((v, k) => v - g[k]);
  return Math.atan2(d[2], Math.hypot(d[0], d[1])) / RAD;
}

export interface Retrograde {
  name: string;
  /** The moments it turns back, and forward again (ms). */
  from: number; to: number;
  /** False when it hasn't started yet. */
  now: boolean;
}
/** The first turn after a moment, looking up to `days` ahead (or behind, when days is negative). */
function turn(sky: Sky, name: string, ms: number, days: number): number | null {
  const step = (days < 0 ? -2 : 2) * DAY, end = ms + days * DAY, back = sky.speed(name, ms) < 0;
  for (let a = ms; days < 0 ? a > end : a < end; a += step) {
    let b = a + step;
    if (b < sky.min || b > sky.max) return null;
    if (sky.speed(name, b) < 0 === back) continue;
    for (let k = 0; k < 24; k++) { const m = (a + b) / 2; if (sky.speed(name, m) < 0 === back) a = m; else b = m; }
    return (a + b) / 2;
  }
  return null;
}
/** Every planet that is retrograde at a moment. If none is, the one that turns next. */
export function retrogrades(sky: Sky, ms: number): Retrograde[] {
  const on = TURNING.flatMap((name): Retrograde[] => {
    if (sky.speed(name, ms) >= 0) return [];
    const from = turn(sky, name, ms, -220), to = turn(sky, name, ms, 220);
    return from === null || to === null ? [] : [{ name, from, to, now: true }];
  });
  if (on.length) return on;
  let next: Retrograde | null = null;
  for (const name of TURNING) {
    const from = turn(sky, name, ms, next ? (next.from - ms) / DAY : 800);
    if (from === null || (next && from >= next.from)) continue;
    const to = turn(sky, name, from + DAY, 220);
    if (to !== null) next = { name, from, to, now: false };
  }
  return next ? [next] : [];
}

type Point = [number, number];
export interface LoopPicture { before: string; back: string; after: string; start: Point; end: Point; planet: Point }
/**
 * The path as SVG lines in a box, east on the left as it is in the sky. It is far wider than it is tall, so its height
 * is stretched until the shape can be seen.
 */
export function loopPicture(sky: Sky, r: Retrograde, ms: number, box = { x: 10, y: 22, w: 146, h: 66 }): LoopPicture {
  const N = 90, pad = (r.to - r.from) * 0.62, t0 = r.from - pad, all = r.to - r.from + 2 * pad, base = sky.lon(r.name, r.from);
  const raw = Array.from({ length: N + 1 }, (_, i): Point => { const t = t0 + (all * i) / N; return [((sky.lon(r.name, t) - base + 540) % 360) - 180, latitude(r.name, t)]; });
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pts = raw.map(([x, y]): Point => [box.x + box.w - ((x - x0) / (x1 - x0)) * box.w, box.y + box.h - ((y - y0) / (y1 - y0 || 1)) * box.h]);
  const spot = (t: number) => Math.max(0, Math.min(N, ((t - t0) / all) * N));
  const at = (s: number): Point => { const i = Math.min(N - 1, Math.floor(s)), f = s - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; };
  const line = (a: number, b: number) => { const out = [at(a)]; for (let i = Math.ceil(a + 0.01); i < b; i++) out.push(pts[i]); out.push(at(b)); return `M${out.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L")}`; };
  const a = spot(r.from), z = spot(r.to);
  return { before: line(0, a), back: line(a, z), after: line(z, N), start: at(a), end: at(z), planet: at(r.now ? spot(ms) : a) };
}
