"use client";

import { useEffect, useRef, useState } from "react";
import { answer, linesFor, passing, shoreNear, wrap, type Answer, type Line } from "@/lib/chart/astromap";
import { loudness } from "@/lib/chart/mapForce";
import { COAST, LAND } from "@/lib/chart/world";
import type { Landing } from "./MapReading";
import { MARKS } from "./PlanetMark";

/**
 * ASTROCARTOGRAPHY — a globe of light that turns slowly. Ask where to go for something and it spins, comes in close,
 * lands on that planet's line, then goes closer still and marks three places on it or near it. Tap a place to read it.
 *
 * The lines are the person's own: where each planet was rising, overhead or beneath the Earth at the minute they were
 * born. The planet's sign rides at the top of its line.
 * Drag it to turn it. Draws only while on screen. Reduced motion: it goes straight there.
 */
/** What the page suggests asking. */
export const GLOBE_QUESTIONS = ["Where should I go for love?", "What would my love life be like in LA?", "Where would my career take off?", "Where could I start over?", "Would I be popular in New York?", "Where should I go to heal?", "Where would I feel at home?"];
const RAD = Math.PI / 180;
const smooth = (t: number) => t < 0 ? 0 : t > 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10);

export default function AstroGlobe({ birth, rising, on, asked, open = false, tall = false, within, step, onLand, onAway }: { birth: number; /** Their Rising sign, 0 to 11. */ rising: number | null; on: boolean; /** The question they sent; n goes up each time. n 0 or an empty question: back to the whole globe. */ asked: { q: string; n: number }; open?: boolean; /** The answer is pulled up tall, so the globe has lifted. */ tall?: boolean; /** Answers stay in this country unless the question names somewhere else. */ within?: string; /** Up or down the line: n goes up each time. */ step?: { by: number; n: number }; /** Where it has landed, or null. */ onLand?: (at: Landing | null) => void; /** The globe was tapped away from any place. */ onAway?: () => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [found, setFound] = useState<Answer | null>(null), [sel, setSel] = useState(0), [phase, setPhase] = useState<"ask" | "going" | "there">("ask");
  const high = useRef(tall); high.current = tall; const home = useRef(within); home.current = within;
  const go = useRef<(q: string) => void>(() => {}), hop = useRef<(by: number) => void>(() => {}), leave = useRef<() => void>(() => {}), picked = useRef(0);
  picked.current = sel;
  const spots = useRef<number[]>([]), away = useRef(onAway); away.current = onAway;

  useEffect(() => {
    const cv = canvas.current, g = cv?.getContext("2d");
    if (!cv || !g || !on) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches, box = cv.getBoundingClientRect(), dpr = Math.min(2.5, devicePixelRatio || 1), W = cv.offsetWidth || box.width, H = cv.offsetHeight || box.height;
    cv.width = W * dpr; cv.height = H * dpr;
    const n = LAND.length / 2, P = new Float32Array(n * 3), born = new Float32Array(n);
    const vec = (lon: number, lat: number): [number, number, number] => { const c = Math.cos(lat * RAD); return [c * Math.sin(lon * RAD), Math.sin(lat * RAD), c * Math.cos(lon * RAD)]; };
    for (let i = 0; i < n; i++) { P.set(vec(LAND[i * 2] / 10, LAND[i * 2 + 1] / 10), i * 3); born[i] = 300 + 1500 * (0.5 - P[i * 3 + 1] / 2) + ((i * 7919) % 700); }
    const coast = COAST.map((r) => { const a = new Float32Array(r.length / 2 * 3); for (let i = 0; i < r.length / 2; i++) a.set(vec(r[i * 2] / 10, r[i * 2 + 1] / 10), i * 3); return a; });
    const face = `${getComputedStyle(cv).getPropertyValue("--font-display") || "Georgia"}, "Cormorant Garamond", Georgia, serif`, caps = `${getComputedStyle(cv).getPropertyValue("--font-caps") || "Georgia"}, Cinzel, Georgia, serif`;
    // Each line as points on the ball. The one that answers, and any passing close to it.
    type Drawn = { of: Line; parts: Float32Array[]; mark: Path2D; y: number };
    let mine: Drawn | null = null, others: Drawn[] = [], all: Line[] | null = null, loud: ((planet: string) => number) | undefined, dead = false, waiting: string | null = null;
    const draw = (l: Line): Drawn => { const parts: number[][] = [[]]; for (let y = -72; y <= 78; y += .5) { const x = l.at(y); if (x === null) { if (parts[parts.length - 1].length) parts.push([]); } else parts[parts.length - 1].push(...vec(x, y)); } return { of: l, parts: parts.filter((p) => p.length > 3).map((p) => Float32Array.from(p)), mark: new Path2D(MARKS[l.planet]), y: 0 }; };
    void linesFor(birth).then((L) => { if (dead) return; all = L.lines; loud = loudness(L, rising); if (waiting !== null) go.current(waiting); }).catch(() => {});
    const small = open ? Math.min(W * .435, (H - 80) * .47) : Math.min(W, H) * .43, cy0 = H / 2, big = Math.max(W, H) * .78;
    let lon = -40, lat = 14, R = small, cy = cy0, t0 = 0, last = 0, raf = 0, spin = 6, near = 0, close = 0, far = big * 2, landed = 0, roof = 96, lit = 0;
    let pins: Array<{ v: [number, number, number]; name: string; x: number; y: number }> = [], shore: Float32Array[] = [], grains: Float32Array | null = null;
    let trip: { at: number; ms: number; a: number[]; b: number[]; done: () => void } | null = null, drag: { x: number; y: number; moved: number } | null = null, stops: Answer["places"] = [], first = 0, grounds = 0, queued = 0;
    const travel = (b: number[], ms: number, done: () => void) => { trip = { at: 0, ms: still ? 1 : ms, a: [lon, lat, R, cy, near], b, done }; };
    const rest = () => { mine = null; others = []; pins = []; shore = []; grains = null; landed = 0; setFound(null); };
    go.current = (question) => {
      // Asked before it's ready, or while it's still travelling: remember it, and go the moment it can.
      if (!all || trip) { waiting = question; return; }
      waiting = null;
      // Already somewhere: step back to the whole globe first, then go.
      if (near) { setPhase("going"); waiting = question; travel([lon, 14, small, cy0, 0], 1700, rest); return; }
      const a = answer(all, question, home.current, loud), { line, places, start } = a; landed = 0; first = start; stops = places; pins = places.map((p) => ({ v: vec(p.lon, p.lat), name: p.name.split(",")[0], x: 0, y: 0 }));
      mine = draw(line); others = passing(all, line, places[start]).map(draw);
      // Frame the best one with its nearest neighbors on the line.
      const c = places[start], off = (p: typeof c) => Math.hypot(p.lat - c.lat, wrap(p.lon - c.lon) * Math.cos(c.lat * RAD)), set = [...places].sort((a, b) => off(a) - off(b)).filter((p) => off(p) < 11).slice(0, 3);
      const la = set.map((p) => p.lat), lo = set.map((p) => c.lon + wrap(p.lon - c.lon)), my = (Math.min(...la) + Math.max(...la)) / 2, mx = (Math.min(...lo) + Math.max(...lo)) / 2, least = set.length > 1 ? .6 : 2.2;
      const hy = Math.max(least, (Math.max(...la) - Math.min(...la)) / 2) * RAD, hx = Math.max(least, (Math.max(...lo) - Math.min(...lo)) / 2) * RAD * Math.cos(my * RAD);
      far = Math.min(3000, (H / 2 - (open ? 138 : 62)) / hy, (W / 2 - (open ? 96 : 78)) / hx);
      ground(mx, my, 0, 0);
      const to = lon + wrap(mx - lon); // the short way around
      picked.current = start; setFound(a); setSel(start); setPhase("going");
      // One trip: it turns and comes in together, a little longer when it has further to go.
      travel([to, my, far, cy0 + (open ? 20 : 0), 1], 4400 + Math.abs(to - lon) * 7, () => { landed = performance.now(); window.setTimeout(() => { if (!dead) { spots.current = pins.map((p) => p.y); setPhase("there"); } }, still ? 0 : 900); });
    };
    /** The finer shore for where we're landing, and land dots spaced for that height; spanX and spanY when there's a way to go over it. */
    const ground = (mx: number, my: number, spanX: number, spanY: number) => {
      const vy = H * .92 / far / RAD + spanY / 2, vx = W * .92 / far / RAD / Math.cos(my * RAD) + spanX / 2, height = far, turn = ++grounds;
      void shoreNear(mx, my, vx * 1.3, vy * 1.3).then(({ runs, rings }) => {
        if (dead || !mine || turn !== grounds) return; shore = runs.map((r) => { const a = new Float32Array(r.length / 2 * 3); for (let k = 0; k < r.length / 2; k++) a.set(vec(r[k * 2], r[k * 2 + 1]), k * 3); return a; });
        // The dots keep to one grid, so going down the line doesn't make them jump.
        const g: number[] = [], step = 9.5 / height / RAD, row = step * .87, from = Math.ceil((my - vy) / row);
        for (let n = from; n * row < my + vy; n++) { const y = n * row, gap = step / Math.cos(y * RAD), X0 = (Math.ceil((mx - vx) / gap) + (n & 1) / 2) * gap, hits: number[] = [];
          for (const r of rings) for (let k = 0, m = r.length - 2; k < r.length; m = k, k += 2) { const y1 = r[k + 1], y2 = r[m + 1]; if (y1 > y !== y2 > y) hits.push(r[k] + (r[m] - r[k]) * (y - y1) / (y2 - y1)); }
          hits.sort((a, b) => a - b); for (let x = X0, h = 0; x < mx + vx; x += gap) { while (h < hits.length && hits[h] < x) h++; if (h & 1) g.push(...vec(x, y)); } }
        grains = Float32Array.from(g);
      }).catch(() => {});
    };
    hop.current = (by) => {
      if (!all || !near || !landed || !mine) return;
      if (trip) { queued = by; return; }
      const k = Math.max(0, Math.min(stops.length - 1, picked.current + by)), p = stops[k], pin = pins[k]; if (k === picked.current) return;
      const kept = others; others = passing(all, mine.of, p).map((l) => kept.find((o) => o.of.planet === l.planet && o.of.angle === l.angle) ?? draw(l));
      picked.current = k; const there = pin.x > 60 && pin.x < W - 70 && pin.y > (open ? 150 : 50) && pin.y < H - (open ? 150 : 50), to = lon + wrap(p.lon - lon), dy = p.lat - lat;
      spots.current[k] = there ? pin.y : cy0 + (open ? 20 : 0); setSel(k); if (there) return;
      if (Math.abs(dy) < 40) ground((lon + to) / 2, (lat + p.lat) / 2, Math.abs(to - lon), Math.abs(dy)); else ground(p.lon, p.lat, 0, 0);
      travel([to, p.lat, far, cy0 + (open ? 20 : 0), 1], Math.min(3200, 1000 + Math.hypot(to - lon, dy) * 70), () => { const q = queued; queued = 0; if (q) hop.current(q); });
    };
    leave.current = () => { waiting = null; if (trip || !near) return; setPhase("ask"); travel([lon + 24, 14, small, cy0, 0], 2800, rest); };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!t0) t0 = now; const dt = Math.min(50, now - (last || now)); last = now; const age = still ? 1e5 : now - t0 - (open ? 300 : 1500); // the container draws itself first
      if (trip) {
        if (!trip.at) trip.at = now; const k = Math.min(1, (now - trip.at) / trip.ms), turn = smooth(trip.b[4] ? k / .74 : k), zoom = trip.b[4] ? smooth((k - .16) / .84) : smooth(k);
        lon = trip.a[0] + (trip.b[0] - trip.a[0]) * turn; lat = trip.a[1] + (trip.b[1] - trip.a[1]) * turn; R = trip.a[2] * Math.pow(trip.b[2] / trip.a[2], zoom); cy = trip.a[3] + (trip.b[3] - trip.a[3]) * zoom; near = trip.a[4] + (trip.b[4] - trip.a[4]) * zoom;
        if (k === 1) { const d = trip.done; trip = null; lon = wrap(lon); d(); if (waiting !== null) go.current(waiting); }
      } else if (!drag && !near && !still) { spin += (6 - spin) * dt / 900; lon -= spin * dt / 1000; }
      close = Math.max(0, Math.min(1, Math.log(R / big) / Math.log(far / big)));
      const a = lon * RAD, b = lat * RAD, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cx = W / 2;
      const X = (x: number, z: number) => x * ca - z * sa, Zy = (x: number, z: number) => x * sa + z * ca;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const show = Math.max(0, Math.min(1, age / 1200)); if (!show) return;
      // Air, then the ball.
      g.globalAlpha = show; let gr = g.createRadialGradient(cx, cy, R * .96, cx, cy, R * (1.32 - near * .16)); gr.addColorStop(0, "rgba(140,170,255,.30)"); gr.addColorStop(.35, "rgba(120,150,240,.10)"); gr.addColorStop(1, "rgba(120,150,240,0)"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      gr = g.createRadialGradient(cx - R * .42, cy - R * .5, R * .05, cx, cy, R); gr.addColorStop(0, "#1b2650"); gr.addColorStop(.5, "#0c1330"); gr.addColorStop(1, "#050817"); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
      // Coastlines, faint, clearer up close.
      g.globalAlpha = Math.max(0, Math.min(1, (age - 1100) / 1400)); g.lineWidth = .7 + near * .3;
      const wide = 1 - smooth((close - .52) / .33), fine = smooth((close - .5) / .3), grit = smooth((close - .74) / .26);
      for (const [set, ink] of [[coast, wide], [shore, fine]] as Array<[Float32Array[], number]>) { if (!ink) continue; g.strokeStyle = `rgba(190,205,240,${(.16 + near * .22 + close * .12) * ink})`; g.beginPath(); for (const r of set) { let pen = false; for (let i = 0; i < r.length; i += 3) { const x = X(r[i], r[i + 2]), z1 = Zy(r[i], r[i + 2]), y = r[i + 1] * cb - z1 * sb, z = r[i + 1] * sb + z1 * cb; if (z < .04) { pen = false; continue; } const sx = cx + x * R, sy = cy - y * R; if (pen) g.lineTo(sx, sy); else { g.moveTo(sx, sy); pen = true; } } } g.stroke(); }
      // Land, in dots of light: brighter toward the lamp, softer at the edge.
      const lots: number[][] = [[], [], [], [], []];
      if (wide) for (let i = 0; i < n; i++) { if (age < born[i]) continue; const j = i * 3, x = X(P[j], P[j + 2]), z1 = Zy(P[j], P[j + 2]), z = P[j + 1] * sb + z1 * cb; if (z < .02) continue; const y = P[j + 1] * cb - z1 * sb, sx = cx + x * R, sy = cy - y * R; if (sx < -2 || sx > W + 2 || sy < -2 || sy > H + 2) continue; const lit = Math.min(1, z * .62 + (-x * .30 + y * .34) + .14), flash = age < born[i] + 500 ? .4 : 0; lots[Math.max(0, Math.min(4, ((lit + flash) * 4.99) | 0))].push(sx, sy, z); }
      g.globalAlpha = wide || 1; const size = .72 + near * .55;
      lots.forEach((l, k) => { g.fillStyle = `rgba(${206 + k * 8},${214 + k * 6},${238},${.14 + k * .2})`; g.beginPath(); for (let i = 0; i < l.length; i += 3) { const s = size * (.65 + l[i + 2] * .55); g.moveTo(l[i] + s, l[i + 1]); g.arc(l[i], l[i + 1], s, 0, 6.3); } g.fill(); }); g.globalAlpha = 1;
      if (grains && grit) { g.fillStyle = `rgba(214,224,246,${.42 * grit})`; g.beginPath(); for (let i = 0; i < grains.length; i += 3) { const x = X(grains[i], grains[i + 2]), z1 = Zy(grains[i], grains[i + 2]), sx = cx + x * R, sy = cy - (grains[i + 1] * cb - z1 * sb) * R; if (sx < -3 || sx > W + 3 || sy < -3 || sy > H + 3) continue; g.moveTo(sx + 1.15, sy); g.arc(sx, sy, 1.15, 0, 6.3); } g.fill(); }
      // Their lines.
      const trace = (r: Float32Array) => { let pen = false; for (let i = 0; i < r.length; i += 3) { const x = X(r[i], r[i + 2]), z1 = Zy(r[i], r[i + 2]), y = r[i + 1] * cb - z1 * sb, z = r[i + 1] * sb + z1 * cb; if (z < .02) { pen = false; continue; } if (pen) g.lineTo(cx + x * R, cy - y * R); else { g.moveTo(cx + x * R, cy - y * R); pen = true; } } };
      // At rest it's only the Earth. The line draws itself in once they've asked, and goes first when it leaves.
      lit += ((mine && !(trip && !trip.b[4]) ? 1 : 0) - lit) * Math.min(1, dt / (trip && !trip.b[4] ? 260 : 620));
      for (const d of others) if (near) { g.beginPath(); d.parts.forEach(trace); g.strokeStyle = `rgba(206,218,244,${.42 * near * lit})`; g.lineWidth = 1; g.stroke(); }
      if (mine) { g.beginPath(); mine.parts.forEach(trace); for (let w = 1; w <= 7; w++) { g.strokeStyle = `rgba(241,214,148,${.035 * lit})`; g.lineWidth = w * (1.9 + close * 4); g.stroke(); } g.strokeStyle = `rgba(241,214,148,${lit * .95})`; g.lineWidth = 1.5; g.stroke(); }
      // The rim, lit from the upper left.
      gr = g.createLinearGradient(cx - R * .7, cy - R * .7, cx + R * .7, cy + R * .7); gr.addColorStop(0, `rgba(226,234,255,${.62 * show})`); gr.addColorStop(.5, `rgba(170,190,250,${.12 * show})`); gr.addColorStop(1, "rgba(170,190,250,0)"); g.strokeStyle = gr; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R - .5, 0, 7); g.stroke();
      // No container: up close, the land melts into the sky instead of meeting an edge.
      const melt = open ? smooth((R / small - 1) / .28) : 0;
      if (melt) {
        const tall = H / W; g.save(); g.globalCompositeOperation = "destination-in"; g.translate(cx, H / 2); g.scale(1, tall);
        const m = g.createRadialGradient(0, 0, W * .16, 0, 0, W * .5); for (let k = 0; k <= 6; k++) m.addColorStop(k / 6, `rgba(0,0,0,${1 - melt * smooth(k / 6)})`);
        g.fillStyle = m; g.fillRect(-W, -W, W * 2, W * 2); g.restore();
      }
      // Whose line it is: the planet's sign at the top of each one, with its name once it has landed.
      const ceiling = open ? (high.current ? Math.max(40, (pins[picked.current]?.y ?? H / 2) - 100) : 96) : 40; roof += (ceiling - roof) * Math.min(1, dt / 160);
      const signs: Array<{ d: Drawn; x: number; y: number; own: boolean; f: number }> = [];
      for (const d of [...(mine ? [mine] : []), ...others]) {
        const own = d === mine, f = lit * (own ? 1 : near); if (f < .03) continue;
        const top = (cy - R * .84) * (1 - melt) + roof * melt; let px = 0, py = 1e9, was: [number, number] | null = null;
        for (const p of d.parts) { was = null; for (let i = 0; i < p.length; i += 3) { const z1 = Zy(p[i], p[i + 2]), z = p[i + 1] * sb + z1 * cb, x = cx + X(p[i], p[i + 2]) * R, y = cy - (p[i + 1] * cb - z1 * sb) * R; if (z < .1) { was = null; continue; } const at: [number, number] = [x, y]; if (was && (was[1] - top) * (y - top) < 0) { const k = (top - was[1]) / (y - was[1]), xx = was[0] + (x - was[0]) * k; if (xx > 22 && xx < W - 22) { px = xx; py = top; } } else if (y >= top && y < py && x > 22 && x < W - 22 && y < H - 60) { px = x; py = y; } was = at; } }
        if (py < 1e8) signs.push({ d, x: px, y: py, own, f });
      }
      signs.forEach((m, k) => {
        // Two close together: one eases down so both can be read.
        let low = m.y; for (const o of signs.slice(0, k)) if (Math.abs(o.x - m.x) < 30 + near * 44 && Math.abs(o.y - low) < 28) low = o.y + 32;
        m.d.y += (low - m.y - m.d.y) * Math.min(1, dt / 260); m.y += m.d.y;
        const r = m.own ? 13 : 10.5, tone = m.own ? "241,214,148" : "206,218,244";
        g.globalAlpha = m.f; const halo = g.createRadialGradient(m.x, m.y, r * .5, m.x, m.y, r * 1.9); halo.addColorStop(0, "rgba(7,11,28,.96)"); halo.addColorStop(.6, "rgba(7,11,28,.8)"); halo.addColorStop(1, "rgba(7,11,28,0)"); g.fillStyle = halo; g.beginPath(); g.arc(m.x, m.y, r * 1.9, 0, 7); g.fill();
        const u = r / 12; g.save(); g.translate(m.x - 12 * u, m.y - 12 * u); g.scale(u, u); g.lineWidth = 1.35 / u; g.lineCap = g.lineJoin = "round"; if (m.own) { g.shadowColor = "rgba(241,214,148,.8)"; g.shadowBlur = 10; } g.strokeStyle = `rgb(${m.own ? "255,240,205" : tone})`; g.stroke(m.d.mark); g.restore();
        // The line that answers always says its name. The others do when there's room beside them.
        const room = m.own || (!signs.some((o) => o !== m && Math.abs(o.y - m.y) < 20 && Math.abs(o.x - m.x) < 150) && !pins.some((o) => Math.abs(o.y - m.y) < 22 && Math.abs(o.x - m.x) < 130));
        const say = landed && room ? smooth((now - landed - 500) / 700) : 0;
        if (say) { const right = m.x < W - 96; g.globalAlpha = m.f * say * (m.own ? 1 : .85); g.font = `500 ${m.own ? 12 : 10.5}px ${caps}`; if ("letterSpacing" in g) g.letterSpacing = "1.6px"; g.textAlign = right ? "left" : "right"; g.textBaseline = "middle"; g.shadowColor = "rgba(3,6,18,.95)"; g.shadowBlur = 8; g.fillStyle = `rgb(${tone})`; g.fillText(m.d.of.planet.toUpperCase(), m.x + (right ? r + 8 : -r - 8), m.y + .5); g.shadowBlur = 0; if ("letterSpacing" in g) g.letterSpacing = "0px"; }
      }); g.globalAlpha = 1;
      // Where it lands: the best place first, then the other two.
      const going = trip && !trip.b[4] ? 1 - smooth((now - trip.at) / 420) : 1; // leaving: the names go first
      const named: Array<[number, number]> = [];
      if (going) [...pins.keys()].sort((a, b) => +(b === picked.current) - +(a === picked.current) || Math.abs(a - first) - Math.abs(b - first)).forEach((k) => { const p = pins[k], late = Math.min(3, Math.abs(k - first));
        const born = going * (k === first ? Math.max(0, (near - .55) / .45) : landed ? smooth((now - landed - late * 380) / 700) : 0); const z1 = Zy(p.v[0], p.v[2]), depth = p.v[1] * sb + z1 * cb; p.x = -999; p.y = -999; if (depth < .1) return;
        const x = X(p.v[0], p.v[2]), y = p.v[1] * cb - z1 * sb, sx = p.x = cx + x * R, sy = p.y = cy - y * R, mine = k === picked.current, beat = still ? .5 : (now % 2600) / 2600, edge = mine ? 1 : smooth((sy - 112) / 34) * smooth((H - 40 - sy) / 40) * smooth((sx - 14) / 30) * smooth((W - 14 - sx) / 30), f = born * (melt ? edge : 1), glow = mine ? 44 : 22; if (f < .02) return;
        const lg = g.createRadialGradient(sx, sy, 0, sx, sy, glow); lg.addColorStop(0, `rgba(255,236,190,${(mine ? .75 : .4) * f})`); lg.addColorStop(.25, `rgba(241,214,148,${(mine ? .28 : .14) * f})`); lg.addColorStop(1, "rgba(241,214,148,0)"); g.fillStyle = lg; g.fillRect(sx - glow, sy - glow, glow * 2, glow * 2);
        g.lineWidth = 1; if (k && f < 1) { g.strokeStyle = `rgba(255,236,190,${1 - f})`; g.beginPath(); g.arc(sx, sy, 4 + f * 26, 0, 7); g.stroke(); }
        if (mine) { g.strokeStyle = `rgba(255,236,190,${(1 - beat) * .7 * f})`; g.beginPath(); g.arc(sx, sy, 5 + beat * 30, 0, 7); g.stroke(); }
        g.fillStyle = mine ? `rgba(255,250,235,${f})` : `rgba(241,214,148,${f})`; g.beginPath(); g.arc(sx, sy, mine ? 3.6 : 3, 0, 7); g.fill();
        const word = landed ? edge * going * smooth((now - landed - late * 380 - 250) / 700) : 0;
        if (word && (mine || !named.some(([a, b]) => Math.abs(b - sy) < 21 && Math.abs(a - sx) < 104))) { named.push([sx, sy]); g.font = `500 ${mine ? 19 : 17}px ${face}`; const right = sx + 21 + g.measureText(p.name).width < W && !pins.some((o) => o !== p && Math.abs(o.y - sy) < 18 && o.x > sx && o.x - sx < 96); g.textAlign = right ? "left" : "right"; g.textBaseline = "middle"; g.shadowColor = "rgba(3,6,18,.95)"; g.shadowBlur = 8; g.fillStyle = mine ? `rgba(255,255,255,${word})` : `rgba(206,216,236,${.86 * word})`; const tx = sx + (right ? 13 : -13); g.fillText(p.name, tx, sy); g.fillText(p.name, tx, sy); g.shadowBlur = 0; }
      });
    };
    raf = requestAnimationFrame(frame);
    const down = (e: PointerEvent) => { if (trip) return; drag = { x: e.clientX, y: e.clientY, moved: 0 }; cv.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (!drag) return; const moved = drag.moved + Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y), k = 57.3 / R; lon -= (e.clientX - drag.x) * k; lat = Math.max(-60, Math.min(70, lat + (e.clientY - drag.y) * k)); spin = 0; drag = { x: e.clientX, y: e.clientY, moved }; };
    const up = (e: PointerEvent) => {
      if (drag && drag.moved < 8 && landed) { const b = cv.getBoundingClientRect(), s = W / b.width, x = (e.clientX - b.left) * s, y = (e.clientY - b.top) * s; let hit = -1, d = 46; pins.forEach((p, k) => { const q = Math.min(Math.hypot(p.x - x, p.y - y), Math.hypot(p.x + 40 - x, (p.y - y) * 1.4)); if (q < d) { d = q; hit = k; } }); if (hit >= 0) { const by = hit - picked.current; if (by) hop.current(by); } else away.current?.(); }
      drag = null;
    };
    cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", move); cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    return () => { dead = true; cancelAnimationFrame(raf); cv.removeEventListener("pointerdown", down); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up); cv.removeEventListener("pointercancel", up); setPhase("ask"); setFound(null); };
  }, [on, birth, rising, open]);

  useEffect(() => { if (!asked.n) return; if (asked.q.trim()) go.current(asked.q.trim()); else leave.current(); }, [asked]);
  useEffect(() => { if (step?.n) hop.current(step.by); }, [step]);
  const place = phase === "there" ? found?.places[sel] : undefined;
  useEffect(() => { const near = (k: number) => found?.places[k]?.name.split(",")[0]; onLand?.(place && found ? { planet: found.line.planet, angle: found.line.angle, name: place.name, lon: place.lon, lat: place.lat, miles: place.miles, better: found.better, about: found.about, stop: sel + 1, of: found.places.length, first: sel === found.start, before: near(sel - 1), after: near(sel + 1), y: spots.current[sel] ?? 244 } : null); }, [place, found, sel, onLand]);
  return <div className={`ag ${phase}`} data-no-swipe><div className="ag-ball"><canvas ref={canvas} aria-hidden="true" /></div></div>;
}
