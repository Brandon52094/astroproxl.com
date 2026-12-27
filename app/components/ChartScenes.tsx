"use client";

import React, { useEffect, useRef } from "react";
import { loadSky, type Sky } from "@/lib/chart/sky";
import { describe } from "@/lib/chart/placementText";

/**
 * THE CHART'S THREE PAGES — Wheel, Placements and Learn. Sits inside BirthChartPanel.
 *
 *   Wheel        birth planets inside, the sky outside. The date is the control: tap a part of it (day, month,
 *                year, hour) and the arrows move by that much; tap the gold part again to choose any date.
 *                Tap a planet to follow it. Pinch or double tap to zoom. The small icon leans it back into 3D.
 *   Placements   the chosen planet at the top, then every placement by house.
 *   Learn        the chosen planet, large and turning, with its description (lib/chart/placementText.ts).
 *
 * Everything is laid out on a sheet 440 wide and then scaled to the screen, so nothing ever scrolls except a long
 * description. It leaves room for the pager's tab bar (TABBAR) and the phone's own safe areas.
 * Where the planets are on a date comes from lib/chart/sky.ts (1950 to 2099).
 */

export interface ScenePlacement { name: string; lon: number; rx: boolean }
export interface ChartScenesProps {
  /** Birth planets, Sun to Pluto. */
  planets: ScenePlacement[];
  /** Null when the birth time isn't known: no houses, Rising or Midheaven are drawn then. */
  asc: number | null;
  mc: number | null;
  /** Today's planets as the server last gave them; used only if the sky file can't load. */
  today: ScenePlacement[];
  active: boolean;
  sharing: boolean;
  onShare: () => void;
  onEdit: () => void;
}

type Page = "wheel" | "list" | "learn";
type Unit = "Hour" | "Day" | "Week" | "Month" | "Year";

/** Height of the tab bar in PagerContainer (.tabbar), without the safe area. Keep them the same. */
const TABBAR = 56;
const PICS = "/reading";
const DAY = 864e5;
const RISING = "Rising";

/** Kept outside so the panel comes back where the reader left it. */
const memory: { page: Page; picked: string } = { page: "wheel", picked: RISING };

/* ── Vocabulary and drawing ─────────────────────────────────────────── */
/** Each sign's symbol, drawn (24 × 24). */
const SIGN: Record<string, string> = {
  Aries: "M12 21V9.5C12 5.5 10 3 7.3 3 5 3 3.5 4.7 3.5 6.8c0 1.9 1.2 3.2 2.9 3.4M12 9.5C12 5.5 14 3 16.7 3 19 3 20.5 4.7 20.5 6.8c0 1.9-1.2 3.2-2.9 3.4",
  Taurus: "M5 3c.6 3.7 3.3 5.6 7 5.6S18.4 6.7 19 3M12 8.6a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4",
  Gemini: "M5 3.5c4.6 2.2 9.4 2.2 14 0M5 20.5c4.6-2.2 9.4-2.2 14 0M9 5v14M15 5v14",
  Cancer: "M20.5 7.6C18 5.3 14.9 4.2 11.6 4.4 7.3 4.6 3.5 6.6 3.5 9.4a2.9 2.9 0 1 0 5.8 0 2.9 2.9 0 0 0-5.8 0M3.5 16.4c2.5 2.3 5.6 3.4 8.9 3.2 4.3-.2 8.1-2.2 8.1-5a2.9 2.9 0 1 0-5.8 0 2.9 2.9 0 0 0 5.8 0",
  Leo: "M10.6 16a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0M9.6 13.8C7.6 11.8 6.4 9.8 6.4 7.7 6.4 5 8.6 3 11.5 3s5.1 2 5.1 4.8c0 3.4-2.9 6.4-2.9 9.8 0 2.1 1 3.4 2.8 3.4 1.3 0 2.3-.6 2.9-1.8",
  Virgo: "M2.6 5.2c1.5 0 2.2 1 2.2 2.6V18M4.8 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7V18M9.9 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7v8.6c0 2.6 1.6 4.4 4.4 4.8M15 11.3c.7-1.7 1.8-2.4 2.9-2.4 1.4 0 2.3 1 2.3 2.5 0 3.3-3.3 6.8-7.3 8.7",
  Libra: "M3 20h18M3 15.6h6.3c-1.7-1.2-2.8-3-2.8-5.1A5.5 5.5 0 0 1 12 5a5.5 5.5 0 0 1 5.5 5.5c0 2.1-1.1 3.9-2.8 5.1H21",
  Scorpio: "M2.6 5.2c1.5 0 2.2 1 2.2 2.6V18M4.8 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7V18M9.9 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7v8.6c0 2.2 1.2 3.4 3 3.4 1.6 0 2.8-1 3.3-2.8M18.7 18.3l2.7-1.3 1.2 2.7",
  Sagittarius: "M4.5 19.5 19.2 4.8M10.8 4.5H19.5V13.2M6.6 10.8l6.6 6.6",
  Capricorn: "M3 5c1.8.2 2.8 1.6 2.8 3.8V16M5.8 9c.6-2.6 1.9-4 3.6-4 1.9 0 2.9 1.4 2.9 3.8v7.4c0 2.6-1 4.3-3.2 4.8M12.3 15.6c.4-2.1 1.8-3.4 3.7-3.4 2.1 0 3.6 1.5 3.6 3.6S18.1 19.4 16 19.4c-2 0-3.5-1.4-3.7-3.8",
  Aquarius: "M3 10l3.6-3.4L10.2 10l3.6-3.4L17.4 10 21 6.6M3 17.2l3.6-3.4 3.6 3.4 3.6-3.4 3.6 3.4 3.6-3.4",
  Pisces: "M5.5 3c3.6 5.6 3.6 12.4 0 18M18.5 3c-3.6 5.6-3.6 12.4 0 18M4.5 12h15",
};
const SIGNS = Object.keys(SIGN);
/** Each planet's symbol, drawn (24 × 24). */
const PLANET: Record<string, string> = {
  Sun: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 11.6v.8",
  Moon: "M7.5 3.6a8.8 8.8 0 1 1 0 16.8 10.4 10.4 0 0 0 0-16.8",
  Mercury: "M12 6.2a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8M12 15v7M8.8 18.6h6.4M7.6 2.4a4.4 4.4 0 0 0 8.8 0",
  Venus: "M12 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 13v8.4M8.2 17.4h7.6",
  Mars: "M10 8.6a6 6 0 1 0 0 12 6 6 0 0 0 0-12M14.3 10.3 20.4 4M15.4 3.8h5.2V9",
  Jupiter: "M5.4 7c.4-2.300 2-3.600 4-3.600 2.400 0 4 1.700 4 4.200 0 3.600-3 6.600-8 8.800h14.400M16 9.600v11.600",
  Saturn: "M8.600 2.800v14M5.400 6h6.800M8.600 11.600c1-1.700 2.500-2.600 4.200-2.600 2.500 0 4.200 1.700 4.200 4 0 2.400-2 3.700-2 5.800 0 1.400.9 2.300 2.400 2.300.8 0 1.500-.2 2.100-.7",
  Uranus: "M6 3.400v9.200M18 3.400v9.200M6 8h12M12 3.400v11.400M12 14.800a2.900 2.900 0 1 0 0 5.800 2.900 2.900 0 0 0 0-5.800",
  Neptune: "M5 4.200v3.600c0 3.900 2.800 6.400 7 6.400s7-2.500 7-6.400V4.200M12 3.400v18M8.600 18.200h6.800M3.400 6 5 4l1.600 2M17.400 6 19 4l1.600 2M10.400 5 12 3l1.600 2",
  Pluto: "M12 3.600a2.900 2.900 0 1 0 0 5.800 2.900 2.900 0 0 0 0-5.800M5.800 6c0 4.200 2.400 7 6.200 7s6.200-2.800 6.200-7M12 13v8.400M8.400 17.400h7.200",
};
/** The colour each planet glows in. */
const HUE: Record<string, string> = {
  Sun: "#fbd27f", Moon: "#d3cdea", Mercury: "#c5bccf", Venus: "#f7cdb4", Mars: "#f0866c",
  Jupiter: "#e9c3a0", Saturn: "#ecc793", Uranus: "#bfe6ea", Neptune: "#8fb0f5", Pluto: "#dcb8a4",
};
/** By element: Fire, Earth, Air, Water. [line, text] */
const ELEMENT: Array<[string, string]> = [["#F97316", "#FDBA74"], ["#34D399", "#6EE7B7"], ["#D5DEEA", "#E2E8F0"], ["#60A5FA", "#93C5FD"]];
const HOUSES = ["", "how you come across", "money and value", "talking and learning", "home and family", "romance and play", "work and health", "partnership", "closeness and trust", "travel and belief", "career", "friends and the future", "rest and solitude"];
/** Aspects: [colour, symbol, name, how it reads in a sentence]. */
const ASPECT: Record<number, [string, string, string, string]> = {
  0: ["#FCD34D", "M9.5 10a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M12.7 11.3 20 4", "conjunct", "meets"],
  60: ["#A7F3D0", "M12 4v16M5 8l14 8M19 8 5 16", "sextile", "supports"],
  90: ["#FDBA74", "M5 5h14v14H5z", "square", "presses on"],
  120: ["#6EE7B7", "M12 4.5 20.5 19h-17z", "trine", "helps"],
  180: ["#F87171", "M6.5 13a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6M17.5 4.4a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6M8.9 13.9l6.2-4", "opposite", "faces"],
};
const ANGLES = Object.keys(ASPECT).map(Number);
/** How close two birth planets must be to count, by aspect. */
const BIRTH_ORB: Record<number, number> = { 0: 8, 60: 5, 90: 7, 120: 7, 180: 8 };
const UNIT_MS: Record<Unit, number> = { Hour: 36e5, Day: DAY, Week: 7 * DAY, Month: 30.44 * DAY, Year: 365.25 * DAY };

const norm = (a: number) => ((a % 360) + 360) % 360;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const signOf = (l: number) => Math.floor(norm(l) / 30);
const element = (l: number) => ELEMENT[signOf(l) % 4];
const ordinal = (n: number) => n + (["th", "st", "nd", "rd"][n % 10 < 4 && (n < 11 || n > 13) ? n % 10 : 0]);
const degrees = (l: number) => { const d = norm(l) % 30; return `${Math.floor(d)}°${String(Math.floor(((d % 1) + 1e-9) * 60)).padStart(2, "0")}′`; };
const orbText = (k: number) => { const m = Math.round(k * 60); return `${Math.floor(m / 60)}°${String(m % 60).padStart(2, "0")}′`; };
const spoken = (n: string) => (n === "AC" ? RISING : n === "MC" ? "Midheaven" : n);
/** Moves points apart until none are closer than the gap, so crowded planets stay readable. */
function spread(points: Record<string, number>, gap: number | ((at: number) => number)): Record<string, number> {
  const a = Object.entries(points).map(([n, l]) => ({ n, at: l }));
  for (let k = 0; k < 90 && a.length > 1; k++) {
    a.sort((x, y) => x.at - y.at);
    let moved = false;
    a.forEach((x, i) => {
      const y = a[(i + 1) % a.length], g = norm(y.at - x.at), want = typeof gap === "function" ? gap(x.at + g / 2) : gap;
      if (g < want) { const p = (want - g) / 2 + 0.01; x.at -= p; y.at += p; moved = true; }
    });
    a.forEach((x) => { x.at = norm(x.at); });
    if (!moved) break;
  }
  return Object.fromEntries(a.map((x) => [x.n, x.at]));
}

/** The Rising picture: a small sun on the horizon. */
const sunrise = (id: string) => `<svg viewBox="0 0 44 44" class="rise" aria-hidden="true"><defs>
<radialGradient id="${id}a" cx=".5" cy="1" r="1"><stop stop-color="#fff3d2"/><stop offset=".22" stop-color="#ffd992"/><stop offset=".55" stop-color="#c97f6a" stop-opacity=".75"/><stop offset="1" stop-color="#27306b" stop-opacity=".9"/></radialGradient>
<radialGradient id="${id}b"><stop stop-color="#ffd992" stop-opacity=".5"/><stop offset="1" stop-color="#ffd992" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}c"><stop stop-color="#ffe9bd" stop-opacity="0"/><stop offset=".5" stop-color="#fff6df"/><stop offset="1" stop-color="#ffe9bd" stop-opacity="0"/></linearGradient>
<clipPath id="${id}d"><path d="M9.5 22a12.5 12.5 0 0 1 25 0z"/></clipPath></defs>
<circle class="halo" cx="22" cy="22" r="21" fill="url(#${id}b)"/><path d="M9.5 22a12.5 12.5 0 0 1 25 0z" fill="url(#${id}a)"/><path d="M9.5 22a12.5 12.5 0 0 0 25 0z" fill="#0a0f2b"/>
<g clip-path="url(#${id}d)"><circle class="sun" cx="22" cy="22" r="5.5" fill="#fff8e6"/></g><path d="M4 22h36" stroke="url(#${id}c)" stroke-width="1.3"/></svg>`;

/* ── The turning planet ─────────────────────────────────────────────── */
interface Surface { w: number; h: number; d: Uint8ClampedArray }
/** [tilt, seconds for one turn, brightness]. Saturn has no surface to turn: it rocks on its rings. */
const SPIN: Record<string, [number, number, number]> = {
  Sun: [-7, 30, 1.06], Moon: [-5, 26, 1.15], Mercury: [-4, 26, 1.08], Venus: [-8, -26, 1.25], Mars: [-14, 22, 1.3],
  Jupiter: [-7, 17, 1.2], Uranus: [-60, 24, 1.15], Neptune: [-20, 20, 1.2], Pluto: [-12, 26, 1.15],
};
const picture = (src: string) => new Promise<HTMLImageElement | null>((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
async function surface(name: string): Promise<Surface | null> {
  const i = await picture(`${PICS}/tex-${name}.webp`);
  if (!i) return null;
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return null;
  c.width = i.width; c.height = i.height; x.drawImage(i, 0, 0);
  return { w: i.width, h: i.height, d: x.getImageData(0, 0, i.width, i.height).data };
}
function makeGlobe(name: string, tex: Surface, D: number) {
  const c = document.createElement("canvas"); c.width = c.height = D;
  const x = c.getContext("2d")!, im = x.createImageData(D, D), out = im.data;
  const [tilt, turn, gain] = SPIN[name], a = (tilt * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), sun = name === "Sun", R = D / 2 - 0.5;
  const ease = (p: number, q: number, v: number) => { const k = Math.max(0, Math.min(1, (v - p) / (q - p))); return k * k * (3 - 2 * k); };
  const px: number[][] = [];
  for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) {
    const X = (i + 0.5 - D / 2) / R, Y = (j + 0.5 - D / 2) / R, r = Math.hypot(X, Y);
    if (r > 1.03) continue;
    const z = Math.sqrt(Math.max(0, 1 - r * r)), qx = X * ca + Y * sa, qy = -X * sa + Y * ca;
    const lat = Math.asin(Math.max(-1, Math.min(1, qy))), lon = Math.atan2(qx, z), d = X * -0.52 + Y * -0.56 + z * 0.65;
    const rim = Math.min(1, r) ** 7, edge = Math.max(0, Math.min(1, (1 - r) * R + 0.5));
    px.push([
      (j * D + i) * 4, (lon / 6.28318 + 0.5) * tex.w, Math.min(tex.h - 1, Math.max(0, ((lat / 3.14159 + 0.5) * tex.h) | 0)) * tex.w,
      sun ? (0.66 + 0.46 * Math.sqrt(z)) * gain : (0.22 + 0.72 * ease(-0.3, 0.85, d)) * gain,
      sun ? rim * 70 : rim * (0.16 + 0.44 * ease(-0.5, 0.7, d)) * 225,
      255 * edge * (sun ? 1 : Math.min(1, 0.1 + 1.1 * ease(-0.34, 0.55, d) + rim * 0.42)),
    ]);
  }
  return {
    c,
    draw(t: number) {
      const W = tex.w, s = tex.d, off = (((t / turn) % 1) + 1) % 1 * W;
      for (const p of px) {
        const u = (((p[1] - off) % W) + W) % W, a0 = u | 0, f = u - a0, i = (p[2] + a0) * 4, j = (p[2] + ((a0 + 1) % W)) * 4, o = p[0];
        out[o] = (s[i] + (s[j] - s[i]) * f) * p[3] + p[4];
        out[o + 1] = (s[i + 1] + (s[j + 1] - s[i + 1]) * f) * p[3] + p[4] * 0.93;
        out[o + 2] = (s[i + 2] + (s[j + 2] - s[i + 2]) * f) * p[3] + p[4] * 0.88;
        out[o + 3] = p[5];
      }
      x.putImageData(im, 0, 0);
    },
  };
}

/* ═══════════════════════════════════════════════════════════════════════
   THE ENGINE — draws and moves everything. React only puts the empty stage on screen.
   ═══════════════════════════════════════════════════════════════════════ */
interface Aspect { t: string; n: string; a: number; k: number; b: number }
interface Landing { t: string; n: string; a: number; w: number }
interface Engine { setActive: (on: boolean) => void; destroy: () => void }

// The wheel's circles, from outside in: the sky's symbols, signs, ticks, planets, their labels, houses.
const CX = 220, R_SKY = 203, R_RIM = 178, R_TICK = 150, R_PLANET = 130, R_LABEL = 102, R_HOUSE = 77, FAR = 820, LEAN = 49;
const SKY_GAP = 9, STRIP = ["Sun", "Moon", RISING, "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];

function createEngine(root: HTMLDivElement, props: Pick<ChartScenesProps, "planets" | "asc" | "mc" | "today">, uid: string): Engine {
  const $ = <T extends Element = HTMLElement>(q: string) => root.querySelector(q) as unknown as T;
  const $$ = <T extends Element = HTMLElement>(q: string) => Array.from(root.querySelectorAll(q)) as unknown as T[];
  const stop = new AbortController(), signal = stop.signal;
  const listen = (el: EventTarget, type: string, fn: (e: never) => void, o: AddEventListenerOptions = {}) => el.addEventListener(type, fn as unknown as EventListener, { ...o, signal });
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const natal: Record<string, number> = Object.fromEntries(props.planets.map((p) => [p.name, p.lon]));
  const natalRx = new Set(props.planets.filter((p) => p.rx).map((p) => p.name));
  const { asc, mc } = props, timed = asc !== null;
  const left = asc ?? 0; // what sits at the wheel's left edge: Rising, or the start of Aries
  const risingSign = signOf(left);
  const house = (l: number) => (timed ? ((signOf(l) - risingSign + 12) % 12) + 1 : null); // whole-sign houses
  const lonOf = (n: string) => (n === RISING ? left : natal[n]);
  /** What the sky can touch: the birth planets and, with a birth time, Rising and Midheaven. */
  const targets: Record<string, number> = { ...natal, ...(timed ? { AC: left } : {}), ...(timed && mc !== null ? { MC: mc } : {}) };

  const fit = $<HTMLDivElement>(".sheet");
  let page: Page = "wheel", picked = (memory.picked === RISING ? timed : memory.picked in natal) ? memory.picked : timed ? RISING : props.planets[0].name;
  let active = false, flying = false;

  /* ── The sky at a moment ── */
  let sky: Sky | null = null;
  const fallback: Record<string, ScenePlacement> = Object.fromEntries(props.today.filter((p) => p.name in PLANET).map((p) => [p.name, p]));
  const skyNames = () => sky?.names ?? Object.keys(fallback);
  const lon = (n: string, ms: number) => sky?.lon(n, ms) ?? fallback[n].lon;
  const speed = (n: string, ms: number) => sky?.speed(n, ms) ?? (fallback[n].rx ? -1 : 1);
  const within = (v: number) => (sky ? Math.min(sky.max, Math.max(sky.min, v)) : Date.now());
  let now = Date.now(), live = true; // live: on this very moment until the reader moves the date

  /* ── The wheel's geometry: one projection for everything. lean is the wheel tipped back; h is height above it. ── */
  let cy = 410, lean = 0;
  const m01 = () => lean / LEAN, shrink = () => 1 - 0.17 * m01(), drop = () => -4 * m01(), planetH = () => 15 * m01(), skyH = () => 34 * m01();
  const ang = (l: number) => ((180 + l - left) * Math.PI) / 180;
  const project = (x: number, y: number, h = 0): [number, number, number] => {
    const t = (lean * Math.PI) / 180, Y = y * Math.cos(t) - h * Math.sin(t), Z = y * Math.sin(t) + h * Math.cos(t), s = lean ? FAR / (FAR - Z) : 1;
    return [CX + x * s, cy + drop() + Y * s, s];
  };
  const onDisc = (l: number, r: number, h = 0) => project(r * shrink() * Math.cos(ang(l)), -r * shrink() * Math.sin(ang(l)), h);
  const onOrbit = (l: number) => { const r = mix(R_RIM + SKY_GAP, 197, m01()); return project(r * Math.cos(ang(l)), -r * Math.sin(ang(l)), skyH()); };
  const lying = (l: number, r: number) => { // a transform that lays something flat on the disc, in perspective
    const x = r * shrink() * Math.cos(ang(l)), y = -r * shrink() * Math.sin(ang(l)), p = project(x, y), a = project(x + 1, y), b = project(x, y + 1), q = shrink();
    return `matrix(${[(a[0] - p[0]) * q, (a[1] - p[1]) * q, (b[0] - p[0]) * q, (b[1] - p[1]) * q, p[0], p[1]].map((v) => v.toFixed(4))})`;
  };
  const natalAt = spread(targets, 16.6);

  /* ── Aspects ── */
  const apart = (a: number, b: number) => { const d = Math.abs(norm(a) - norm(b)); return d > 180 ? 360 - d : d; };
  const off = (t: string, l: number, branch: number, ms: number) => norm(lon(t, ms) - l - branch + 180) - 180; // signed distance from exact
  function contacts(): Aspect[] {
    const out: Aspect[] = [];
    for (const t of skyNames()) for (const n in targets) for (const a of ANGLES) for (const b of a % 180 ? [a, -a] : [a]) {
      const k = Math.abs(off(t, targets[n], b, now));
      if (k <= (t === "Moon" ? 1 : 3)) out.push({ t, n, a, k, b });
    }
    return out.sort((x, y) => x.k - y.k);
  }
  const birth: Aspect[] = [];
  Object.keys(targets).forEach((p, i, all) => all.slice(i + 1).forEach((q) => {
    const d = apart(targets[p], targets[q]);
    for (const a of ANGLES) { const k = Math.abs(d - a); if (k <= BIRTH_ORB[a]) birth.push({ t: p, n: q, a, k, b: a }); }
  }));
  birth.sort((x, y) => x.k - y.k);

  /* ── Things drawn once ── */
  const css = (l: number) => 90 - (ang(l) * 180) / Math.PI;
  const stops = Array.from({ length: 12 }, (_, i): [number, string] => [norm(css(i * 30 + 15)), ELEMENT[i % 4][0]]).sort((a, b) => a[0] - b[0]);
  const wash = `conic-gradient(${stops[11][1]} ${stops[11][0] - 360}deg,${stops.map((s) => `${s[1]} ${s[0]}deg`).join(",")},${stops[0][1]} ${stops[0][0] + 360}deg)`;
  const band = $(".band"), halo = $(".glow");
  band.style.background = halo.style.background = wash;

  const planetEl: Record<string, HTMLButtonElement> = {}, skyEl: Record<string, HTMLDivElement> = {};
  $(".planets").textContent = ""; $(".orbiters").textContent = "";
  for (const n in natal) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pl"; b.style.setProperty("--h", HUE[n]); b.setAttribute("aria-label", `${n} in ${SIGNS[signOf(natal[n])]}`);
    b.innerHTML = `<img src="${PICS}/${n}.webp" alt="" draggable="false">`;
    listen(b, "click", () => { if (page !== "wheel") pick(n); else if (!moved) follow("n", n); });
    $(".planets").append(b); planetEl[n] = b;
  }
  for (const n of Object.keys(PLANET)) {
    const d = document.createElement("div");
    d.className = "orb"; d.innerHTML = `<img src="${PICS}/${n}.webp" alt="" draggable="false">`;
    $(".orbiters").append(d); skyEl[n] = d;
  }

  /* ── Placements ── */
  interface Row { n: string; l: number; h: number | null }
  const rows: Row[] = [...(timed ? [{ n: RISING, l: left, h: 1 }] : []), ...props.planets.map((p) => ({ n: p.name, l: p.lon, h: house(p.lon) }))];
  if (timed) rows.sort((a, b) => (a.h ?? 0) - (b.h ?? 0) || (a.n === RISING ? -1 : b.n === RISING ? 1 : a.l - b.l));
  const rowY: Record<string, number> = {};
  $(".rows").innerHTML = rows.map((r, i) => {
    const first = !i || (timed && rows[i - 1].h !== r.h);
    return `${first ? `<div class="hl" data-i="${i}"></div>` : ""}<button type="button" class="row" data-n="${r.n}"><span class="h">${first && r.h ? r.h : ""}</span>${r.n === RISING ? sunrise(`${uid}r`) : ""}`
      + `<span class="n"><span>${r.n}</span></span><span class="s" style="color:${element(r.l)[1]}">${SIGNS[signOf(r.l)]}</span><span class="g">${degrees(r.l)}${natalRx.has(r.n) ? "<em> r</em>" : ""}</span></button>`;
  }).join("");
  $(".bigrise").innerHTML = sunrise(`${uid}b`);
  const riseBtn = $<HTMLButtonElement>(".strip-rise");
  riseBtn.innerHTML = sunrise(`${uid}s`); riseBtn.style.display = timed ? "" : "none";
  listen(riseBtn, "click", () => pick(RISING));
  listen($(".rows"), "click", (e: MouseEvent) => { const b = (e.target as Element).closest<HTMLElement>(".row"); if (b?.dataset.n) pick(b.dataset.n); });
  listen($(".lead"), "click", () => go("learn"));

  /* ── Layout: worked out for the screen it is on ── */
  let sheetScale = 1, rowH = 46, stripY = 776, textEnd = 700, lowTop = 650, big: [number, number] = [1, 0];
  const strip = STRIP.filter((n) => n === RISING ? timed : n in natal), stripX = (n: string) => 27 + ((strip.indexOf(n) + 0.5 * (11 - strip.length)) * 38.6);
  const setTop = (q: string, v: number) => { $(q).style.top = `${v}px`; };
  const placeBig = () => { for (const q of [".big", ".bigrise"]) $(q).style.transform = page === "list" ? `translate(-146px,${big[1]}px) scale(.5)` : `scale(${big[0]})`; };
  function layout() {
    const W = root.clientWidth, H = root.clientHeight;
    if (!W || !H) return;
    const pad = getComputedStyle($(".insets")), insetT = parseFloat(pad.paddingTop) || 0, insetB = parseFloat(pad.paddingBottom) || 0, room = H - insetT - insetB - TABBAR;
    const k = sheetScale = Math.min(W / 440, room / (W > 520 ? 800 : 666)); // wide screens keep the phone's proportions
    const sheetH = H / k, top = insetT / k, spare = room / k - 666, tall = top > 20;
    fit.style.height = `${sheetH}px`; fit.style.transform = `scale(${k})`;
    const acts = sheetH - (TABBAR + insetB) / k - 44 - spare * 0.07;
    setTop(".acts", acts);
    // Wheel
    const info = top + 4 + spare * 0.05;
    setTop(".info", info); cy = info + 312 + spare * 0.25; lowTop = cy + 208 + spare * 0.27;
    setTop(".low", lowTop); setTop(".rel", 46 + Math.min(6, spare * 0.05)); setTop(".whole", Math.min(cy + 178, lowTop - 50));
    band.style.top = halo.style.top = `${cy}px`;
    fit.style.setProperty("--m0", `${info + 70}px`); fit.style.setProperty("--m1", `${info + 112}px`); fit.style.setProperty("--m2", `${lowTop - 26}px`); fit.style.setProperty("--m3", `${lowTop + 4}px`);
    // Learn: title, planet with equal space above and below, eight lines of text, a line, the small planets
    stripY = acts - 27; textEnd = stripY - 40;
    const title = top + (tall ? 8 : 12), free = textEnd - title - 82 - 8 * 31.95, dia = Math.min(206, free * 0.66), gap = (free - dia) / 2, by = title + 82 + gap + dia / 2;
    setTop(".big", by); setTop(".bigrise", by); setTop(".words", title); fit.style.setProperty("--pt", `${by + dia / 2 + gap - 3 - title}px`);
    setTop(".ln", stripY - 33); setTop(".strip-rise", stripY); riseBtn.style.left = `${stripX(RISING)}px`;
    // Placements
    const lead = top + (tall ? 6 : 14), from = lead + (tall ? 104 : 98), h = acts - 6 - from;
    big = [dia / 156, lead + 34 - by]; placeBig(); setTop(".lead", lead);
    rowH = Math.min(54, h / rows.length);
    const y0 = from + rowH / 2 + (h - rows.length * rowH) * 0.4;
    $(".list").style.setProperty("--rs", String(Math.min(1.12, rowH / 46)));
    rows.forEach((r, i) => { const b = $(`.row[data-n="${r.n}"]`); rowY[r.n] = y0 + i * rowH; b.style.top = `${rowY[r.n] - rowH / 2}px`; b.style.height = `${rowH}px`; });
    for (const e of $$(".hl")) e.style.top = `${y0 + (Number(e.dataset.i) - 0.5) * rowH}px`;
    zoom = 1; panX = panY = 0;
    place(); fitText(); if (page === "wheel") draw();
  }

  /* ── Pages, and the planets flying between them ── */
  let flyTimer = 0, textTimer = 0;
  function place() {
    riseBtn.classList.toggle("me", picked === RISING);
    $(".bigrise").classList.toggle("on", page !== "wheel" && picked === RISING);
    for (const b of $$(".row")) b.classList.toggle("me", b.dataset.n === picked);
    Object.keys(natal).forEach((n, i) => {
      const [x, y] = page === "list" ? [84, rowY[n]] : page === "wheel" ? onDisc(natalAt[n], R_PLANET) : [stripX(n), stripY], b = planetEl[n];
      b.style.transform = `translate(${x}px,${y}px) scale(${page === "list" ? 0.88 * Math.min(1.12, rowH / 46) : page === "wheel" ? 0.78 : n === picked ? 0.95 : 0.72})`;
      b.style.transitionDelay = still || !flying ? "0s" : `${i * 28}ms`;
      b.classList.toggle("me", n === picked); b.tabIndex = page === "list" ? -1 : 0;
    });
    const [line, text] = element(lonOf(picked));
    fit.style.setProperty("--el", line); fit.style.setProperty("--elt", text);
  }
  const symbol = (d: string) => `<svg class="sym" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  function write() {
    const l = lonOf(picked), sign = SIGNS[signOf(l)], h = house(l), rising = picked === RISING, area = h ? `${ordinal(h)} house, ${HOUSES[h]}` : "";
    const name = rising ? `<b>${sign}</b> Rising` : `${picked} in <b>${sign}</b>`, r = natalRx.has(picked) ? "<em> r</em>" : "";
    $(".words").innerHTML = `<h2><span>${symbol(rising ? SIGN[sign] : PLANET[picked])}${name}</span></h2><p class="meta">${degrees(l)}${r}${area ? `, ${area}` : ""}</p><p class="text" tabindex="0">${describe(picked, sign, h)}</p>`;
    $(".lead").innerHTML = `<span class="t"><span>${name}</span></span><span class="u">${area || degrees(l) + r}</span>`;
    $<HTMLParagraphElement>(".words .text").addEventListener("scroll", fade, { signal, passive: true });
    fitText();
  }
  /** Long names get slightly smaller type; the description gets a whole number of lines. */
  function fitText() {
    for (const [q, size, max] of [[".words h2", 41, 408], [".lead .t", 37, 262]] as Array<[string, number, number]>) {
      const box = $(q), span = box?.firstElementChild as HTMLElement | null;
      if (!span) continue;
      box.style.fontSize = `${size}px`;
      const w = span.offsetWidth;
      if (w > max) box.style.fontSize = `${Math.floor((size * max) / w * 10) / 10}px`;
    }
    const p = $<HTMLParagraphElement>(".words .text");
    if (!p) return;
    const line = parseFloat(getComputedStyle(p).lineHeight) || 32;
    p.style.maxHeight = `${Math.max(3, Math.floor((textEnd - $(".words").offsetTop - p.offsetTop) / line + 0.03)) * line}px`;
    fade();
  }
  function fade() {
    const p = $<HTMLParagraphElement>(".words .text");
    if (!p) return;
    p.classList.toggle("more", p.scrollHeight - p.scrollTop - p.clientHeight > 3); p.classList.toggle("top", p.scrollTop > 3);
  }
  function pick(n: string) {
    if (n === picked) return;
    picked = memory.picked = n; place(); void show(n); run();
    $(".lead").classList.add("out"); $(".words").classList.add("out");
    window.clearTimeout(textTimer);
    textTimer = window.setTimeout(() => { write(); $(".lead").classList.remove("out"); $(".words").classList.remove("out"); }, still ? 0 : 320);
  }
  function go(to: Page, first = false) {
    if (to === page && !first) return;
    page = memory.page = to; zoom = 1; panX = panY = 0; flying = !first;
    window.clearTimeout(flyTimer); flyTimer = window.setTimeout(() => { flying = false; for (const n in planetEl) planetEl[n].style.transitionDelay = "0s"; }, 1500);
    for (const n in planetEl) { planetEl[n].style.transition = ""; planetEl[n].style.opacity = ""; planetEl[n].style.zIndex = ""; }
    for (const [p, c] of [["wheel", "on-wheel"], ["list", "on-list"], ["learn", "on-learn"]]) fit.classList.toggle(c, p === to);
    fit.classList.remove("quiet", "zoomed");
    for (const b of $$(".acts [data-p]")) b.setAttribute("aria-pressed", String(b.dataset.p === to));
    for (const [q, p] of [[".wheel", "wheel"], [".info", "wheel"], [".low", "wheel"], [".whole", "wheel"], [".list", "list"], [".words", "learn"], [".strip-rise", "learn"]]) $(q).toggleAttribute("inert", p !== to);
    place(); placeBig();
    if (to === "wheel") draw(); else { void show(picked); fade(); }
    run();
  }
  for (const b of $$(".acts [data-p]")) listen(b, "click", () => go(b.dataset.p as Page));

  /* ── The wheel, drawn for this moment ── */
  let zoom = 1, panX = 0, panY = 0, unit: Unit = "Day", followed: { w: "s" | "n"; n: string } | null = null, landed: Landing | null = null, chose = false;
  const glyph = (d: string, x: number, y: number, k: number, c: string) => `<path class="gl" stroke="${c}" transform="translate(${x - 12 * k} ${y - 12 * k}) scale(${k})" d="${d}"/>`;
  const loop = (r: number, h = 0) => `M${Array.from({ length: 73 }, (_, i) => onDisc(i * 5, r, h).slice(0, 2).map((v) => v.toFixed(1))).join("L")}Z`;
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const tint = (l: number) => { const u = norm(l - 15) / 30, i = Math.floor(u), a = rgb(ELEMENT[i % 4][0]), b = rgb(ELEMENT[(i + 1) % 4][0]); return a.map((v, k) => Math.round(mix(v, b[k], u - i))); };
  const flat = (p: number[]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

  function disc() {
    const M = m01(); let o = "";
    if (M > 0.02) {
      o += `<path d="${loop(R_RIM * 0.96, -46 * M)}" fill="#3f5fd0" fill-opacity="${0.22 * M}" filter="url(#${uid}wide)"/>`;
      const thick = 15 * M;
      for (let i = 0; i < 180; i++) { // the front edge, in each sign's colour
        const a = i * 2, m = ang(a + 1);
        if (Math.sin(m) > 0.12) continue;
        const lit = 0.42 + 0.3 * Math.max(0, Math.cos(m + 2.2));
        o += `<path d="M${[onDisc(a, R_RIM), onDisc(a + 2.5, R_RIM), onDisc(a + 2.5, R_RIM, -thick), onDisc(a, R_RIM, -thick)].map(flat).join("L")}Z" fill="rgb(${tint(a + 1).map((v) => Math.round(v * lit))})" fill-opacity="${Math.min(1, M * 1.6)}"/>`;
      }
      o += `<path d="${loop(R_RIM)}" fill="url(#${uid}plate)" fill-opacity="${0.92 * M}"/><path d="${loop(R_RIM)}" fill="url(#${uid}sheen)" fill-opacity="${M}"/>`;
      for (let i = 0; i < 120; i++) { const a = onDisc(i * 3, R_RIM), b = onDisc(i * 3 + 3.4, R_RIM); o += `<path d="M${flat(a)}L${flat(b)}" stroke="rgb(${tint(i * 3 + 1.5).map((v) => Math.round(mix(v, 255, 0.25)))})" stroke-width="${1.5 * a[2]}" stroke-opacity="${M}"/>`; }
    }
    for (let i = 0; i < 12; i++) {
      const h = house(i * 30 + 1);
      o += `<path d="M${flat(onDisc(i * 30, R_RIM))}L${flat(onDisc(i * 30, R_HOUSE))}" stroke="#fff" stroke-opacity=".1"/><g transform="${lying(i * 30 + 15, 164)}">${glyph(SIGN[SIGNS[i]], 0, 0, 0.74 + 0.2 * M, ELEMENT[i % 4][1])}</g>`;
      if (h) o += `<g transform="${lying(i * 30 + 15, R_HOUSE - 11)}"><text fill="${h === 1 ? "#F1D694" : "#8390ad"}" style="font-size:${14 + 3 * M}px">${h}</text></g>`;
    }
    for (let i = 0; i < 72; i++) o += `<path d="M${flat(onDisc(i * 5, R_TICK))}L${flat(onDisc(i * 5, R_TICK + (i % 2 ? 3.5 : 6)))}" stroke="#fff" stroke-opacity="${i % 6 ? 0.22 : 0.5}" stroke-width=".9"/>`;
    o += `<path d="${loop(R_TICK)}" fill="none" stroke="#fff" stroke-opacity=".18"/><path d="${loop(R_HOUSE)}" fill="#03050f" fill-opacity=".45" stroke="#fff" stroke-opacity=".16"/>`;
    for (const n of ["AC", "MC"]) if (n in targets) o += `<path d="M${flat(onDisc(targets[n], R_RIM + 5 * (1 - M)))}L${flat(onDisc(targets[n], n === "AC" ? R_HOUSE : R_TICK))}" stroke="#F1D694" stroke-opacity="${n === "AC" ? 0.75 : 0.5}" stroke-width="1.2" ${n === "AC" ? "" : 'stroke-dasharray="3 3"'}/>`;
    return o;
  }
  /** The path the sky's planets travel once the wheel is leaned back; its far half is drawn behind the disc. */
  function orbit(behind: boolean) {
    const M = m01(); let o = "";
    if (M < 0.02) return "";
    for (let i = 0; i < 72; i++) if (Math.sin(ang(i * 5 + 2.5)) > 0 === behind) o += `M${flat(onOrbit(i * 5))}L${flat(onOrbit(i * 5 + 5.3))}`;
    return `<path d="${o}" fill="none" stroke="#F1D694" stroke-opacity="${(behind ? 0.26 : 0.55) * M}" stroke-width="${behind ? 1 : 1.5}"/>`;
  }
  const defs = `<defs><filter id="${uid}soft" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5"/></filter><filter id="${uid}wide" x="-40%" y="-60%" width="180%" height="220%"><feGaussianBlur stdDeviation="16"/></filter>`
    + `<radialGradient id="${uid}plate" cx=".5" cy=".4" r=".62"><stop stop-color="#1a2660"/><stop offset=".6" stop-color="#0e1640"/><stop offset="1" stop-color="#090e2a"/></radialGradient>`
    + `<linearGradient id="${uid}sheen" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="#cfdcff" stop-opacity=".2"/><stop offset=".45" stop-color="#cfdcff" stop-opacity="0"/><stop offset="1" stop-color="#cfdcff" stop-opacity=".06"/></linearGradient></defs>`;

  function draw() {
    const M = m01(), flatK = Math.max(0, 1 - 2.4 * M), deepK = Math.max(0, 2.4 * M - 1.4), close = zoom > 1.35, k = zoom ** -0.42;
    const at: Record<string, number> = Object.fromEntries(skyNames().map((n) => [n, lon(n, now)]));
    const skyAt = spread(at, (l) => (10.6 + M * 3.4 * Math.sin(ang(l)) ** 2) * (close ? 0.86 : 1));
    const all = contacts(), f = followed, mine = all.filter((h) => !f || (f.w === "s" ? h.t : h.n) === f.n), own = f?.w === "n" ? birth.filter((h) => h.t === f.n || h.n === f.n) : [];
    const related = new Set<string>(f ? [f.w + f.n] : []);
    if (f) { for (const h of mine) { related.add(`s${h.t}`); related.add(`n${h.n}`); } for (const h of own) { related.add(`n${h.t}`); related.add(`n${h.n}`); } }
    const faded = (q: string) => (f && !related.has(q) ? ' class="fade"' : ""), short = (l: number) => (close ? degrees(l) : `${Math.floor(norm(l) % 30)}°`);
    const reach = { Hour: 0.03, Day: 0.2, Week: 0.4, Month: 0.6, Year: 0.9 }[unit], lit: Array<[Aspect, number]> = [];
    const heat = (h: Aspect) => (landed && landed.t === h.t && landed.n === h.n && landed.a === h.a ? 1 : h.t !== "Moon" || unit === "Hour" ? Math.exp(-((h.k / reach) ** 2)) : 0);

    let o = defs + orbit(true) + disc();
    if (deepK > 0) for (const n in planetEl) { const [x, y, q] = onDisc(natalAt[n], R_PLANET); o += `<ellipse cx="${x + 5 * q}" cy="${y + 3}" rx="${12 * q}" ry="${6.5 * q}" fill="#01020a" fill-opacity="${0.6 * deepK}"/>`; }
    const beam = (d: string, h: Aspect, g: number, fromSky: boolean, op: number) => {
      const c = ASPECT[h.a][0];
      return (g > 0.06 ? `<path d="${d}" fill="none" stroke="${c}" stroke-width="${2 + 6 * g}" stroke-opacity="${0.75 * g * op}" filter="url(#${uid}soft)"/><path d="${d}" fill="none" stroke="#fff" stroke-width="${1 + 1.1 * g}" stroke-opacity="${0.9 * g * op}"/>` : "")
        + `<path d="${d}" fill="none" stroke="${c}" stroke-width="${f ? 1.6 : 1.15}" ${fromSky && f?.w === "n" && g < 0.3 ? 'stroke-dasharray="4 3.5"' : ""} stroke-opacity="${(f ? 0.95 : 0.35 + 0.5 * (1 - h.k / 3)) * op}"/>`;
    };
    const join = (h: Aspect, fromSky: boolean) => {
      const g = fromSky ? heat(h) : 0, l1 = fromSky ? at[h.t] : targets[h.t];
      if (g > 0.06) lit.push([h, g]);
      if (flatK > 0) {
        const a = onDisc(l1, R_HOUSE - 22), c = onDisc(targets[h.n], R_HOUSE - 22);
        o += h.a === 0 ? `<circle cx="${c[0]}" cy="${c[1]}" r="${3.2 + 3 * g}" fill="${ASPECT[0][0]}" fill-opacity="${flatK}"/>` : beam(`M${flat(a)}L${flat(c)}`, h, g, fromSky, flatK);
      }
      if (deepK > 0 && (f || g > 0.5)) { // leaned back: an arc of light, only for what matters
        const p1 = fromSky ? skyAt[h.t] : natalAt[h.t], a = fromSky ? onOrbit(p1) : onDisc(p1, R_PLANET, planetH()), b = onDisc(natalAt[h.n], R_PLANET, planetH()), r1 = fromSky ? 197 : R_PLANET * shrink(), r2 = R_PLANET * shrink();
        const mx = (r1 * Math.cos(ang(p1)) + r2 * Math.cos(ang(natalAt[h.n]))) / 2, my = -(r1 * Math.sin(ang(p1)) + r2 * Math.sin(ang(natalAt[h.n]))) / 2, top = project(mx * 0.9, my * 0.9, 40 + Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.42);
        o += beam(`M${flat(a)}Q${flat(top)} ${flat(b)}`, h, g, fromSky, deepK);
      }
    };
    for (const h of f ? mine : mine.filter((x) => x.k <= 1 || heat(x) > 0.3)) join(h, true);
    for (const h of own) join(h, false);
    for (const [h, g] of lit) {
      if (M > 0.5 && !f && g < 0.5) continue;
      for (const [x, y, q] of [M > 0.5 ? onOrbit(skyAt[h.t]) : onDisc(skyAt[h.t], R_SKY), onDisc(natalAt[h.n], R_PLANET, planetH())]) o += `<circle cx="${x}" cy="${y}" r="${(11 + 4 * g) * q}" fill="${ASPECT[h.a][0]}" fill-opacity="${0.42 * g}" filter="url(#${uid}soft)"/>`;
    }
    const label = (n: string, [x, y, q]: number[], c: string, c2: string, t: string, gk: number) => `<g transform="translate(${x} ${y}) scale(${k * q})">${glyph(PLANET[n], 0, -8.5, gk, c)}<text y="8.5" fill="${c2}" style="font-size:15px" fill-opacity=".78">${t}</text></g>`;
    for (const n in targets) { // birth
      o += `<g${faded(`n${n}`)}>`;
      if (flatK > 0) {
        o += `<g opacity="${flatK}"><path d="M${flat(onDisc(targets[n], R_TICK))}L${flat(onDisc(natalAt[n], R_PLANET + 11))}" stroke="${element(targets[n])[1]}" stroke-opacity=".3"/>`;
        if (PLANET[n]) o += label(n, onDisc(natalAt[n], R_LABEL), "#fff", "#d3dbec", short(targets[n]), 0.72);
        else { const [x, y] = onDisc(natalAt[n], R_PLANET - 2); o += `<g transform="translate(${x} ${y}) scale(${k})"><text y="-8" fill="#F1D694" style="font-size:16.5px">${n}</text><text y="8.5" fill="#d3dbec" style="font-size:16.5px">${short(targets[n])}</text></g>`; }
        o += "</g>";
      }
      if (deepK > 0) {
        if (PLANET[n]) { const [x, y, q] = onDisc(natalAt[n], R_PLANET, planetH()), c = Math.cos(ang(natalAt[n])), side = Math.abs(c) > 0.86; o += `<g opacity="${deepK}">${glyph(PLANET[n], side ? x - Math.sign(c) * (n === "Saturn" ? 32 : 25) * q : x, side ? y : y - 22 * q, 0.64 * q * k, "#fff")}</g>`; }
        else o += `<g opacity="${deepK}" transform="${lying(targets[n], n === "MC" ? R_TICK - 16 : R_TICK - 20)}"><text fill="#F1D694" style="font-size:17px">${n}</text></g>`;
      }
      o += "</g>";
    }
    o += orbit(false);
    for (const n in at) { // the sky
      const back = speed(n, now) < 0; let hx = -99, hy = -99;
      o += `<g${faded(`s${n}`)}>`;
      if (flatK > 0) {
        const L = onDisc(skyAt[n], R_SKY); [hx, hy] = L;
        o += `<g opacity="${flatK}"><path d="M${flat(onDisc(at[n], R_RIM + 1))}L${flat(onDisc(skyAt[n], R_RIM + 9))}" stroke="#F1D694" stroke-opacity=".7"/>${label(n, L, "#F1D694", "#F1D694", short(at[n]) + (back ? '<tspan fill="#F8A5A5" font-size="13"> r</tspan>' : ""), 0.76)}</g>`;
      }
      if (deepK > 0) {
        const [x, y, q] = onOrbit(skyAt[n]), c = Math.cos(ang(skyAt[n])), front = Math.sin(ang(skyAt[n])) < 0, side = Math.abs(c) > 0.86; [hx, hy] = [x, y];
        o += `<g opacity="${deepK}" transform="translate(${side ? x - Math.sign(c) * (n === "Saturn" ? 40 : 34) * q : x} ${side ? y : y + (front ? 24 : -21) * q}) scale(${Math.min(1.12, q) * k})">${glyph(PLANET[n], -12, 0, 0.56, "#F1D694")}<text x="9" y="1" fill="#F1D694" style="font-size:15.5px">${short(at[n])}</text>${back ? '<text x="25" y="1.5" fill="#F8A5A5" style="font-size:12.5px">r</text>' : ""}</g>`;
      }
      o += `</g><circle class="hit" data-s="${n}" cx="${hx}" cy="${hy}" r="18"/>`;
    }
    $(".art").innerHTML = o;
    for (const e of [band, halo]) e.style.transform = `translate(-50%,-50%) translateY(${drop()}px) perspective(${FAR}px) rotateX(${lean}deg) scale(${shrink()})`;
    $(".zoom").style.transform = `translate(${panX}px,${panY}px) scale(${zoom})`;
    fit.classList.toggle("zoomed", zoom > 1.02);
    for (const n in skyEl) {
      const e = skyEl[n];
      if (!(n in at)) { e.style.opacity = "0"; continue; }
      const [x, y, q] = onOrbit(skyAt[n]);
      e.style.opacity = String(deepK * (f && !related.has(`s${n}`) ? 0.25 : 1)); e.style.transform = `translate(${x}px,${y}px) scale(${0.7 * q})`; e.style.zIndex = String(Math.round(y));
    }
    if (page === "wheel") for (const n in planetEl) {
      const b = planetEl[n]; b.style.opacity = f && !related.has(`n${n}`) ? "0.25" : "";
      if (flying) continue;
      const [x, y, q] = onDisc(natalAt[n], R_PLANET, planetH());
      b.style.transition = "opacity .35s"; b.style.transform = `translate(${x * zoom + panX}px,${y * zoom + panY}px) scale(${0.78 * zoom * k * q * (1 + 0.16 * M)})`; b.style.zIndex = M > 0.1 ? String(Math.round(y / 100)) : "";
    }
    readout(all, mine, own, at); dateRow();
    const mode = zoom > 1.02 ? "out" : lean > 4 ? "flat" : "lean", w = $(".whole");
    if (w.dataset.m !== mode) {
      w.dataset.m = mode; w.setAttribute("aria-label", { out: "Zoom out", flat: "Lay the wheel flat", lean: "See it in 3D" }[mode]);
      w.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${{ out: '<path d="M10 4v6H4M14 20v-6h6M10 10 3.5 3.5M14 14l6.5 6.5"/>', flat: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>', lean: '<ellipse cx="12" cy="12" rx="9.5" ry="4.6"/><ellipse cx="12" cy="12" rx="3.4" ry="1.6"/>' }[mode]}</svg>`;
    }
  }

  /** The words at the top of the wheel. */
  let infoWas = "";
  function readout(all: Aspect[], mine: Aspect[], own: Aspect[], at: Record<string, number>) {
    const item = (h: Aspect, n: string) => `<span><svg viewBox="0 0 24 24" role="img" aria-label="${ASPECT[h.a][2]}" style="color:${ASPECT[h.a][0]}"><path d="${ASPECT[h.a][1]}"/></svg>${spoken(n)} <i>${orbText(h.k)}</i></span>`;
    let html: string;
    if (followed) {
      const { w, n } = followed, l = w === "s" ? at[n] : targets[n], h = house(l), notes = [h ? `${ordinal(h)} house` : "", w === "s" ? (speed(n, now) < 0 ? "retrograde" : "") : natalRx.has(n) ? "retrograde" : ""].filter(Boolean).join(", ");
      const list = w === "s" ? mine.slice(0, 6).map((x) => item(x, x.n)) : own.slice(0, 6).map((x) => item(x, x.t === n ? x.n : x.t));
      html = `<p class="h">${spoken(n)} <i>${w === "s" ? "in the sky" : "at birth"}</i> ${degrees(l)} ${SIGNS[signOf(l)]}</p>${notes ? `<p class="m">${notes}</p>` : ""}<div>${list.join("") || `<em>${w === "s" ? "Not touching your chart closely" : "No close birth connections"}</em>`}</div>`;
    } else {
      const land = landed ?? all.find((h) => h.k < 0.004 && (h.t !== "Moon" || unit === "Hour"));
      if (land) {
        const w = landed?.w ?? now;
        html = `<p class="h">${/Sun|Moon/.test(land.t) ? "The " : ""}${land.t} ${ASPECT[land.a][3]} your ${spoken(land.n)}</p><p class="m">${Math.abs(w - now) > 3e5 ? `exact ${new Date(w).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "exact at this moment"}</p>`;
      } else html = `<p class="m${!chose || zoom > 1.02 ? "" : " gone"}">${zoom > 1.02 ? "Drag to look around." : "Tap a planet to follow it, or part of the date to move by it."}</p>`;
    }
    if (html !== infoWas) { infoWas = html; $(".info").innerHTML = html; }
  }

  /* ── The date is the control ── */
  const dt = $<HTMLInputElement>(".dt"), fine = window.matchMedia("(pointer: fine)").matches;
  const local = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  function dateRow() {
    const d = new Date(now), parts: Record<Unit, string> = {
      Week: d.toLocaleDateString("en-US", { weekday: "short" }), Month: d.toLocaleDateString("en-US", { month: "short" }), Day: `${d.getDate()},`, Year: String(d.getFullYear()), Hour: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
    };
    for (const b of $$<HTMLButtonElement>(".date [data-u]")) {
      const u = b.dataset.u as Unit;
      if (b.textContent !== parts[u]) b.textContent = parts[u];
      b.setAttribute("aria-pressed", String(u === unit));
      if (u === unit) { dt.style.left = `${b.offsetLeft}px`; dt.style.width = `${b.offsetWidth}px`; }
    }
    const rel = $<HTMLButtonElement>(".rel"), gap = now - Date.now(), a = Math.abs(gap);
    let words = "right now";
    if (sky && (now <= sky.min || now >= sky.max)) words = "the sky map ends here";
    else if (a >= 9e5) {
      const [n, w] = a < DAY * 1.5 ? [a / 36e5, "hour"] : a < DAY * 21 ? [a / DAY, "day"] : a < DAY * 60 ? [a / DAY / 7, "week"] : a < DAY * 700 ? [a / DAY / 30.44, "month"] : [a / DAY / 365.25, "year"], q = Math.max(1, Math.round(n as number));
      words = `${q} ${w}${q > 1 ? "s" : ""} ${gap > 0 ? "from now" : "ago"}`;
    }
    const html = a < 9e5 ? words : `${words}<b>return</b>`;
    if (rel.innerHTML !== html) { rel.innerHTML = html; rel.disabled = a < 9e5; }
  }
  const setNow = (v: number) => { now = within(v); if (page === "wheel") draw(); };
  let glideRaf = 0, goal: number | null = null;
  function glide(to: number, ms = 750, stay = false) {
    if (!sky) return;
    cancelAnimationFrame(glideRaf); landed = null; live = stay;
    const from = now, end = goal = within(to), t0 = performance.now(), d = still ? 1 : ms; // goal: where it is heading, for the next tap
    const f = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / d));
      setNow(from + (end - from) * (1 - (1 - k) ** 3));
      if (k < 1) glideRaf = requestAnimationFrame(f); else { now = end; goal = null; settle(); }
    };
    glideRaf = requestAnimationFrame(f);
  }
  /** The nearest moment an aspect is exact, looking about half a step either way. */
  function exactNear(h: Aspect): number | null {
    let best: number | null = null;
    for (const dir of [1, -1]) {
      const s = UNIT_MS[unit] * 0.09 * dir; let p = now, e = off(h.t, targets[h.n], h.b, p);
      for (let i = 0; i < 6; i++) {
        const q = p + s;
        if (!sky || q < sky.min || q > sky.max) break;
        const g = off(h.t, targets[h.n], h.b, q);
        if (e * g <= 0 && Math.abs(e - g) < 40) {
          let x = p, y = q, ex = e;
          for (let j = 0; j < 34; j++) { const m = (x + y) / 2, em = off(h.t, targets[h.n], h.b, m); if (ex * em <= 0) y = m; else { x = m; ex = em; } }
          const w = (x + y) / 2;
          if (best === null || Math.abs(w - now) < Math.abs(best - now)) best = w;
          break;
        }
        p = q; e = g;
      }
    }
    return best;
  }
  /** What becomes exact around the moment they stopped on. */
  function settle() {
    landed = null;
    if (sky && unit !== "Month" && unit !== "Year") for (const h of contacts()) {
      if (h.t === "Moon" && unit !== "Hour") continue;
      const w = exactNear(h);
      if (w !== null && Math.abs(w - now) <= UNIT_MS[unit] / 2 && (!landed || Math.abs(w - now) < Math.abs(landed.w - now))) landed = { t: h.t, n: h.n, a: h.a, w };
    }
    if (page === "wheel") draw();
  }
  function step(d: number, quick = false) {
    if (!sky) return;
    const a = new Date(goal ?? now);
    if (unit === "Hour") a.setTime(a.getTime() + 36e5 * d);
    else if (unit === "Month" || unit === "Year") {
      const day = a.getDate(); a.setDate(1);
      if (unit === "Year") a.setFullYear(a.getFullYear() + d); else a.setMonth(a.getMonth() + d);
      a.setDate(Math.min(day, new Date(a.getFullYear(), a.getMonth() + 1, 0).getDate()));
    } else a.setDate(a.getDate() + d * (unit === "Week" ? 7 : 1));
    glide(a.getTime(), quick ? 240 : 650);
  }
  let holdTimer = 0, repeat = 0;
  const letGo = () => { window.clearTimeout(holdTimer); if (repeat) { window.clearInterval(repeat); repeat = 0; rest(); } };
  for (const [q, d] of [[".back", -1], [".fwd", 1]] as Array<[string, number]>) {
    const b = $(q); let held = false;
    listen(b, "pointerdown", () => { held = false; window.clearTimeout(holdTimer); holdTimer = window.setTimeout(() => { held = true; repeat = window.setInterval(() => step(d, true), 240); }, 480); });
    listen(b, "contextmenu", (e: Event) => e.preventDefault());
    listen(b, "click", () => { if (!held) step(d); held = false; });
  }
  for (const t of ["pointerup", "pointercancel", "blur"]) listen(window, t, letGo);
  for (const b of $$(".date [data-u]")) listen(b, "click", () => { unit = b.dataset.u as Unit; settle(); });
  listen($(".rel"), "click", () => glide(Date.now(), 750, true));
  // Tap the gold part again: the phone's own picker, or typing on a computer.
  const fill = () => { dt.value = local(goal ?? now); }, take = () => { const v = new Date(dt.value).getTime(); if (sky && v >= sky.min && v <= sky.max && Math.abs(v - (goal ?? now)) >= 6e4) glide(v); };
  listen(dt, "focus", () => { fill(); if (fine) $(".date").classList.add("editing"); });
  listen(dt, "change", () => { if (!fine || document.activeElement !== dt) take(); });
  listen(dt, "blur", () => { take(); $(".date").classList.remove("editing"); rest(1200); });
  listen(dt, "keydown", (e: KeyboardEvent) => { if (e.key === "Enter") dt.blur(); if (e.key === "Escape") { fill(); dt.blur(); } });

  /* ── After a choice the small controls go faint; a touch brings them back ── */
  let restTimer = 0;
  const wake = () => { window.clearTimeout(restTimer); fit.classList.remove("quiet"); };
  function rest(ms = 1700) { chose = true; window.clearTimeout(restTimer); restTimer = window.setTimeout(() => { if (page !== "wheel") return; if (fingers.size) rest(900); else fit.classList.add("quiet"); }, ms); }
  listen($(".low"), "pointerdown", wake, { capture: true });
  listen($(".low"), "focusin", (e: FocusEvent) => { if ((e.target as Element).matches(":focus-visible")) wake(); });
  listen($(".low"), "click", (e: MouseEvent) => { if ((e.target as Element).closest("button")) rest(); });

  /* ── Following a planet ── */
  function follow(w: "s" | "n", n: string) { followed = followed?.w === w && followed.n === n ? null : { w, n }; rest(900); draw(); }
  listen($(".art"), "click", (e: MouseEvent) => { const n = (e.target as Element).closest<SVGElement>(".hit")?.dataset.s; if (n && !moved) follow("s", n); });
  listen(root, "click", (e: MouseEvent) => { // tapping the empty sky lets go, and everything opens back up
    if (page !== "wheel" || moved || (e.target as Element).closest("button,input,.hit,.low")) return;
    wake(); if (followed) { followed = null; draw(); }
  });

  /* ── Zoom: pinch, double tap or trackpad; drag to look around ── */
  let moved = false, pinch: { d: number; c: [number, number] } | null = null, lastTap = 0, tapAt = [0, 0];
  const fingers = new Map<number, [number, number]>();
  const spot = (e: { clientX: number; clientY: number }): [number, number] => { const r = fit.getBoundingClientRect(); return [(e.clientX - r.left) / sheetScale, (e.clientY - r.top) / sheetScale]; };
  function bound() {
    if (zoom <= 1) { panX = panY = 0; return; }
    panX = Math.min(CX - 10 * zoom, Math.max(CX - 430 * zoom, panX)); panY = Math.min(cy - (cy - 215) * zoom, Math.max(cy - (cy + 215) * zoom, panY));
  }
  function zoomTo(to: number, x: number, y: number) { const nz = Math.max(1, Math.min(4, to)), wx = (x - panX) / zoom, wy = (y - panY) / zoom; zoom = nz; panX = x - wx * nz; panY = y - wy * nz; bound(); draw(); }
  function zoomGlide(to: number, x: number, y: number) {
    const from = zoom, t0 = performance.now();
    const f = (t: number) => { if (page !== "wheel" || signal.aborted) return; const k = still ? 1 : Math.min(1, Math.max(0, (t - t0) / 420)); zoomTo(from + (to - from) * (1 - (1 - k) ** 3), x, y); if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }
  function leanTo(to: number) {
    const from = lean, t0 = performance.now();
    const f = (t: number) => { if (signal.aborted) return; const k = still ? 1 : Math.min(1, Math.max(0, (t - t0) / 900)); lean = from + (to - from) * (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2); if (page === "wheel") draw(); if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }
  listen($(".whole"), "click", () => { if (zoom > 1.02) zoomGlide(1, CX, cy); else leanTo(lean > 4 ? 0 : LEAN); rest(); });
  listen(root, "pointerdown", (e: PointerEvent) => {
    if (page !== "wheel") return;
    const p = spot(e);
    if (!fingers.size) moved = false;
    if (p[1] > lowTop) return;
    fingers.set(e.pointerId, p); pinch = null;
    const t = performance.now();
    if (fingers.size !== 1 || (e.target as Element).closest(".whole")) return;
    const same = Math.hypot(p[0] - tapAt[0], p[1] - tapAt[1]) < 30; tapAt = p;
    if (same && t - lastTap < 320) { zoomGlide(zoom > 1.1 ? 1 : 2.2, ...p); lastTap = 0; } else lastTap = t;
  });
  listen(window, "pointermove", (e: PointerEvent) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const p = spot(e);
    if (fingers.size === 2) {
      fingers.set(e.pointerId, p);
      const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), c: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (pinch) { panX += c[0] - pinch.c[0]; panY += c[1] - pinch.c[1]; zoomTo((zoom * d) / pinch.d, ...c); }
      pinch = { d, c }; moved = true;
    } else {
      if (!moved && Math.hypot(p[0] - was[0], p[1] - was[1]) < 7) return;
      moved = true; fingers.set(e.pointerId, p);
      if (zoom > 1) { panX += p[0] - was[0]; panY += p[1] - was[1]; bound(); draw(); }
    }
  });
  for (const t of ["pointerup", "pointercancel"]) listen(window, t, (e: PointerEvent) => { if (fingers.delete(e.pointerId) && moved && zoom > 1) rest(900); pinch = null; });
  listen(root, "wheel", (e: WheelEvent) => { if (page !== "wheel" || spot(e)[1] > lowTop) return; e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0025)), ...spot(e)); }, { passive: false });
  for (const t of ["gesturestart", "gesturechange"]) listen(root, t, (e: Event) => e.preventDefault(), { passive: false }); // Safari's own page zoom
  // The pager turns pages on a sideways drag. While zoomed in or pinching, that drag belongs to the wheel.
  let two = false;
  listen(root, "touchstart", (e: TouchEvent) => { if (e.touches.length > 1) two = true; }, { passive: true });
  for (const t of ["touchend", "touchcancel"]) listen(root, t, (e: TouchEvent) => { if (!e.touches.length) two = false; }, { passive: true });
  listen(root, "touchmove", (e: TouchEvent) => { if (page === "wheel" && (two || zoom > 1.02)) e.stopPropagation(); }, { passive: true });
  listen(root, "mousemove", (e: MouseEvent) => { if (page === "wheel" && zoom > 1.02 && e.buttons) e.stopPropagation(); });

  /* ── The planet that turns ── */
  const cv = $<HTMLCanvasElement>(".big"), x = cv.getContext("2d"), q = Math.min((window.devicePixelRatio || 1) * 1.32, 2.9), S = 420, R = 78, mid = S / 2;
  cv.width = cv.height = Math.round(S * q);
  const globes: Record<string, ReturnType<typeof makeGlobe>> = {};
  let shown: string | null = null, wanted: string | null = null, globe: ReturnType<typeof makeGlobe> | null = null, extra: HTMLImageElement | null = null, turnT = 0, lastT = 0, raf = 0;
  async function show(n: string) {
    if (n === wanted) return;
    wanted = n; cv.style.opacity = "0";
    if (n === RISING) return;
    const began = performance.now(); let g: typeof globe = null, e: typeof extra = null;
    if (SPIN[n]) {
      if (!globes[n]) { const s = await surface(n); if (s) globes[n] = makeGlobe(n, s, Math.round(R * (n === "Sun" ? 1.72 : 2) * q)); }
      g = globes[n] ?? null;
      if (n === "Sun") e = await picture(`${PICS}/corona.webp`);
    }
    if (!g) e = await picture(`${PICS}/${n}.webp`); // Saturn, or if a surface didn't load
    window.setTimeout(() => { if (wanted !== n || signal.aborted) return; globe = g; extra = e; shown = n; paint(0); cv.style.opacity = ""; }, still ? 0 : Math.max(0, 380 - (performance.now() - began)));
  }
  function paint(dt2: number) {
    if (!x || !shown) return;
    turnT += dt2;
    const t = turnT, v = parseInt(HUE[shown].slice(1), 16);
    x.setTransform(q, 0, 0, q, 0, 0); x.clearRect(0, 0, S, S);
    const glow = x.createRadialGradient(mid, mid, 0, mid, mid, mid);
    for (let i = 0; i <= 8; i++) glow.addColorStop(i / 8, `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${(0.3 * Math.pow(1 - i / 8, 2.4)).toFixed(4)})`);
    x.fillStyle = glow; x.fillRect(0, 0, S, S);
    x.translate(mid, mid + (still ? 0 : Math.sin(t * 0.75) * 4)); // a slow float
    if (globe) {
      globe.draw(t);
      if (shown === "Sun" && extra) for (const [a, k, o] of [[t * 0.05, 0.98, 0.95], [-t * 0.035 + 2, 1.05, 0.5]]) { x.save(); x.rotate(a); x.globalAlpha = o; x.drawImage(extra, -R * 2 * k, -R * 2 * k, R * 4 * k, R * 4 * k); x.restore(); }
      const z = shown === "Sun" ? R * 0.885 : R;
      x.fillStyle = "#080d22"; x.beginPath(); x.arc(0, 0, z - 0.9, 0, 7); x.fill(); // no stars through its dark side
      x.drawImage(globe.c, -z, -z, z * 2, z * 2);
    } else if (extra) { const z = 139; x.rotate(still ? 0 : Math.sin(t * 0.6) * 0.1); x.drawImage(extra, -z, -z, z * 2, z * 2); }
  }
  function frame(t: number) { raf = requestAnimationFrame(frame); if (globe || extra) paint(lastT ? Math.min(0.05, (t - lastT) / 1000) : 0); lastT = t; }
  /** Turns only while someone can see it. */
  function run() { cancelAnimationFrame(raf); lastT = 0; if (active && !still && page !== "wheel" && picked !== RISING) raf = requestAnimationFrame(frame); }

  /* ── Start ── */
  const ro = new ResizeObserver(layout); ro.observe(root);
  const refresh = () => { if (live && active && !document.hidden) { now = Date.now(); settle(); } };
  listen(document, "visibilitychange", refresh);
  const minute = window.setInterval(refresh, 60000);
  void document.fonts?.ready.then(() => { if (!signal.aborted) layout(); });
  write(); go(memory.page, true); layout();
  const ready = (on: boolean) => { fit.classList.toggle("no-sky", !on); };
  ready(false);
  loadSky().then((s) => { if (signal.aborted) return; sky = s; dt.min = local(s.min); dt.max = local(s.max); fill(); ready(true); settle(); })
    .catch((e) => console.error("Couldn't load the sky map; showing today only", e));

  return {
    setActive(on) { if (on === active) return; active = on; fit.classList.toggle("live", on); run(); refresh(); },
    destroy() {
      stop.abort(); ro.disconnect(); cancelAnimationFrame(raf); cancelAnimationFrame(glideRaf);
      for (const t of [flyTimer, textTimer, holdTimer, restTimer]) window.clearTimeout(t);
      window.clearInterval(repeat); window.clearInterval(minute);
    },
  };
}

/* ═══════════════════════════════════════════════════════════════════════
   THE STAGE
   ═══════════════════════════════════════════════════════════════════════ */
const Arrow = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

function ChartScenes({ planets, asc, mc, today, active, sharing, onShare, onEdit }: ChartScenesProps) {
  const root = useRef<HTMLDivElement>(null), engine = useRef<Engine | null>(null), on = useRef(active), uid = useRef(`ac${Math.random().toString(36).slice(2, 7)}`);
  on.current = active;
  useEffect(() => {
    if (!root.current || !planets.length) return;
    const e = createEngine(root.current, { planets, asc, mc, today }, uid.current);
    engine.current = e; e.setActive(on.current);
    return () => { e.destroy(); engine.current = null; };
    // today is only a fallback, so a refresh of it doesn't rebuild the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planets, asc, mc]);
  useEffect(() => { engine.current?.setActive(active); }, [active]);

  return (
    <div className="ac" ref={root}>
      <style jsx global>{`
        .ac { --d: var(--font-display), "Cormorant Garamond", Georgia, serif; --gold: #F1D694; position: absolute; inset: 0; overflow: hidden; overflow: clip; color: #dfe6f2; font-variant-numeric: lining-nums; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; }
        .ac *, .ac *::before, .ac *::after { box-sizing: border-box; font-variant-numeric: lining-nums !important; }
        .ac p, .ac h2 { margin: 0; }
        .ac button { appearance: none; margin: 0; border: 0; background: none; font-family: var(--d); cursor: pointer; }
        .ac button:focus-visible, .ac .text:focus-visible { outline: 1.5px solid var(--gold); outline-offset: 2px; border-radius: 10px; }
        .ac img { max-width: none; }
        .ac .insets { position: absolute; visibility: hidden; pointer-events: none; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
        .ac .sheet { position: absolute; left: 50%; top: 0; width: 440px; height: 956px; margin-left: -220px; transform-origin: 50% 0; }
        .ac .sheet.on-wheel { touch-action: none; }
        .ac .tint { position: absolute; inset: 0 -60px; pointer-events: none; background: radial-gradient(75% 36% at 50% 27%, var(--el, transparent), transparent 72%); opacity: .15; transition: opacity .8s; }
        .ac .on-wheel .tint { opacity: .05; }
        .ac .veil { position: absolute; inset: 0 -400px; pointer-events: none; background: rgba(4,6,17,.42); opacity: 0; transition: opacity .8s; }
        .ac .on-list .veil, .ac .on-learn .veil { opacity: 1; }

        /* The planet that turns, and Rising's sunrise */
        .ac .big { position: absolute; left: 220px; top: 250px; width: 420px; height: 420px; max-width: none; margin: -210px 0 0 -210px; pointer-events: none; transition: transform 1.15s cubic-bezier(.45,.05,.2,1), opacity .4s; }
        .ac .bigrise { position: absolute; left: 220px; top: 250px; width: 274px; height: 274px; margin: -137px; pointer-events: none; opacity: 0; transition: transform 1.15s cubic-bezier(.45,.05,.2,1), opacity .5s; }
        .ac .bigrise.on { opacity: 1; }
        .ac .on-wheel .big { opacity: 0 !important; }
        .ac .rise { overflow: visible; fill: none; }
        .ac .bigrise .rise { width: 100%; height: 100%; }
        .ac .live .bigrise.on .sun { animation: acRise 11s ease-in-out infinite alternate; }
        .ac .live .bigrise.on .halo { transform-origin: 22px 22px; animation: acHalo 11s ease-in-out infinite alternate; }
        @keyframes acRise { from { transform: translateY(2.6px); } to { transform: translateY(-3.2px); } }
        @keyframes acHalo { from { opacity: .7; transform: scale(.95); } to { opacity: 1; transform: scale(1.06); } }

        /* Learn */
        .ac .words { position: absolute; left: 20px; right: 20px; text-align: center; opacity: 0; pointer-events: none; transition: opacity .35s; }
        .ac .on-learn .words { opacity: 1; pointer-events: auto; transition: opacity .6s .3s; }
        .ac .on-learn .words.out { opacity: 0; transition: opacity .28s; }
        .ac .words h2 { height: 45px; display: flex; align-items: center; justify-content: center; margin: 0 -10px; white-space: nowrap; font: 500 41px/1.1 var(--d); letter-spacing: -.005em; color: #fff; }
        .ac .words h2 b { font-weight: 500; color: var(--elt); }
        .ac .words .sym { display: inline-block; vertical-align: -.09em; width: .74em; height: .74em; margin-right: .24em; fill: none; stroke: var(--gold); stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; overflow: visible; }
        .ac .meta { margin-top: 9px !important; font: italic 500 20px/1.3 var(--d); color: #a9b6d1; white-space: nowrap; }
        .ac .words em, .ac .row em { font-style: normal; font-size: .85em; color: #F8A5A5; }
        .ac .words .text { position: absolute; left: 0; right: 0; top: var(--pt); font: 500 22.5px/1.42 var(--d); color: #e3e9f4; text-align: left; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: none; }
        .ac .words .text::-webkit-scrollbar { display: none; }
        .ac .words .text.more { -webkit-mask-image: linear-gradient(#000 calc(100% - 44px), transparent); mask-image: linear-gradient(#000 calc(100% - 44px), transparent); }
        .ac .words .text.top { -webkit-mask-image: linear-gradient(transparent, #000 24px); mask-image: linear-gradient(transparent, #000 24px); }
        .ac .words .text.more.top { -webkit-mask-image: linear-gradient(transparent, #000 24px, #000 calc(100% - 44px), transparent); mask-image: linear-gradient(transparent, #000 24px, #000 calc(100% - 44px), transparent); }
        .ac .ln { position: absolute; left: 20px; right: 20px; height: 1px; pointer-events: none; opacity: 0; transition: opacity .6s; background: linear-gradient(90deg, transparent, rgba(241,214,148,.3) 25%, rgba(241,214,148,.3) 75%, transparent); }
        .ac .on-learn .ln { opacity: 1; }
        .ac .strip-rise { position: absolute; z-index: 3; width: 38px; height: 56px; margin: -28px -19px !important; padding: 0; opacity: 0; pointer-events: none; transition: opacity .5s, transform .5s; }
        .ac .strip-rise .rise { position: absolute; left: -1px; top: 8px; width: 40px; height: 40px; }
        .ac .on-learn .strip-rise { opacity: .55; pointer-events: auto; }
        .ac .on-learn .strip-rise.me { opacity: 1; transform: scale(1.32); }

        /* Placements */
        .ac .list { position: absolute; inset: 0; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-list .list { opacity: 1; pointer-events: auto; transition: opacity .8s .45s; }
        .ac .lead { position: absolute; left: 28px; width: 398px; height: 76px; padding: 0 0 0 122px; text-align: left; transition: opacity .28s; }
        .ac .lead.out { opacity: 0; }
        .ac .lead .t { display: flex; align-items: center; height: 42px; white-space: nowrap; font: 500 37px/1.1 var(--d); color: #fff; }
        .ac .lead b { font-weight: 500; color: var(--elt); }
        .ac .lead .u { display: block; margin-top: 3px; white-space: nowrap; font: italic 500 19.5px/1.3 var(--d); color: #a9b6d1; }
        .ac .row { position: absolute; left: 28px; width: 384px; height: 44px; display: flex; align-items: center; padding: 0; font: 500 22px var(--d); color: #eef2f9; text-align: left; }
        .ac .row .h { width: 40px; font-size: 27px; color: var(--gold); }
        .ac .row .n { width: 112px; margin-left: 48px; transition: color .35s; }
        .ac .row .n span { padding-bottom: 3px; background: linear-gradient(var(--gold), var(--gold)) 0 100% / 0 1.5px no-repeat; transition: background-size .4s cubic-bezier(.3,0,.2,1); }
        .ac .row.me .n { color: var(--gold); } .ac .row.me .n span { background-size: 100% 1.5px; }
        .ac .row .s { width: 112px; } .ac .row .g { margin-left: auto; font-size: 18px; color: #93a1bd; white-space: nowrap; }
        .ac .row .rise { position: absolute; left: 34px; width: 44px; height: 44px; transform: scale(var(--rs, 1)); }
        .ac .hl { position: absolute; left: 28px; width: 384px; height: 1px; background: linear-gradient(90deg, rgba(241,214,148,.3), rgba(255,255,255,.07) 40%, transparent); }

        /* The planets that fly between pages */
        .ac .pl { position: absolute; left: 0; top: 0; z-index: 3; width: 56px; height: 56px; margin: -28px !important; padding: 0; pointer-events: auto; transition: transform 1.15s cubic-bezier(.45,.05,.2,1), opacity .6s; }
        .ac .pl img, .ac .orb img { position: absolute; left: 0; top: 0; width: 56px; height: 56px; pointer-events: none; }
        .ac .pl img { filter: drop-shadow(0 0 7px var(--h)); }
        .ac .on-learn .pl { width: 38px; margin: -28px -19px !important; opacity: .55; } .ac .on-learn .pl img { left: -9px; }
        .ac .on-learn .pl.me { opacity: 1; }

        /* Wheel */
        .ac .skyclip { position: absolute; inset: 0; pointer-events: none; }
        .ac .zoomed .skyclip { inset: 0 -400px; } .ac .zoomed .skyclip > * { left: 400px; right: 400px; }
        .ac .zoomed .skyclip { -webkit-mask-image: linear-gradient(transparent var(--m0), #000 var(--m1), #000 var(--m2), transparent var(--m3)); mask-image: linear-gradient(transparent var(--m0), #000 var(--m1), #000 var(--m2), transparent var(--m3)); }
        .ac .planets { position: absolute; inset: 0; }
        .ac .wheel { position: absolute; inset: 0; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-wheel .wheel { opacity: 1; transition: opacity .8s .35s; }
        .ac .zoom { position: absolute; inset: 0; transform-origin: 0 0; }
        .ac .ring { position: absolute; left: 50%; border-radius: 50%; pointer-events: none; }
        .ac .band { width: 356px; height: 356px; opacity: .9; -webkit-mask: radial-gradient(closest-side, transparent calc(100% - 2.8px), #000 calc(100% - 1.8px)); mask: radial-gradient(closest-side, transparent calc(100% - 2.8px), #000 calc(100% - 1.8px)); }
        .ac .glow { width: 406px; height: 406px; opacity: .2; filter: blur(9px); -webkit-mask: radial-gradient(closest-side, transparent 72%, #000 85%, transparent 98%); mask: radial-gradient(closest-side, transparent 72%, #000 85%, transparent 98%); }
        .ac .art { position: absolute; left: 0; top: 0; width: 440px; height: 956px; max-width: none; overflow: visible; pointer-events: none; }
        .ac .art .gl { fill: none; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
        .ac .art text { font: 500 14.5px var(--d); text-anchor: middle; dominant-baseline: central; }
        .ac .art g { transition: opacity .35s; } .ac .art .fade { opacity: .2; }
        .ac .on-wheel .hit { pointer-events: auto; cursor: pointer; } .ac .hit { fill: transparent; }
        .ac .orbiters { position: absolute; inset: 0; pointer-events: none; }
        .ac .orb { position: absolute; left: 0; top: 0; width: 56px; height: 56px; margin: -28px; opacity: 0; } .ac .orb img { filter: drop-shadow(0 0 6px rgba(241,214,148,.55)); }
        .ac .info { position: absolute; left: 18px; right: 18px; height: 104px; z-index: 5; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; font: 500 18px/1.3 var(--d); color: #e8edf7; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-wheel .info { opacity: 1; }
        .ac .info .h { font-size: 23px; color: #fff; } .ac .info i, .ac .info em { color: #a9b6d1; }
        .ac .info .m { font-style: italic; color: #a9b6d1; transition: opacity 1.2s; } .ac .info .m.gone { opacity: 0; }
        .ac .info div { margin-top: 5px; display: flex; flex-wrap: wrap; justify-content: center; gap: 1px 15px; }
        .ac .info span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; } .ac .info span i { font-style: normal; }
        .ac .info svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
        .ac .low { position: absolute; left: 0; right: 0; height: 100px; z-index: 5; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-wheel .low { opacity: 1; pointer-events: auto; transition: opacity .8s .35s; }
        .ac .when { position: absolute; left: 10px; right: 10px; top: 0; height: 52px; display: flex; justify-content: space-between; align-items: center; }
        .ac .arr { width: 56px; height: 56px; padding: 0; display: grid; place-items: center; color: var(--gold); touch-action: manipulation; transition: opacity .45s; }
        .ac .arr svg { width: 27px; height: 27px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; transition: transform .18s; }
        .ac .back:active svg { transform: translateX(-4px); } .ac .fwd:active svg { transform: translateX(4px); }
        .ac .date { position: relative; display: flex; align-items: center; white-space: nowrap; }
        .ac .date button { position: relative; height: 52px; padding: 0 5px; font: 500 27px var(--d); color: #fff; touch-action: manipulation; transition: color .3s; }
        .ac .date button[data-u="Hour"] { padding-left: 12px; }
        .ac .date button::after { content: ""; position: absolute; left: 4px; right: 4px; bottom: 6px; height: 1.5px; background: var(--gold); transform: scaleX(0); transition: transform .35s cubic-bezier(.3,0,.2,1); }
        .ac .date button[aria-pressed="true"] { color: var(--gold); } .ac .date button[aria-pressed="true"]::after { transform: none; }
        .ac .dt { position: absolute; top: 0; height: 100%; min-width: 0; padding: 0; border: 0; outline: 0; background: none; opacity: 0; cursor: pointer; text-align: center; font: 500 22px var(--d); color: #fff; color-scheme: dark; appearance: none; -webkit-appearance: none; }
        .ac .editing .dt { opacity: 1; left: 0 !important; width: 100% !important; } .ac .editing button { opacity: 0; }
        .ac .rel { position: absolute; left: 50%; height: 44px; padding: 0 14px; transform: translateX(-50%); font: italic 500 18.5px var(--d) !important; color: #93a1bd; white-space: nowrap; }
        .ac .rel:disabled { cursor: default; } .ac .rel b { margin-left: 12px; font-weight: 500; color: #dfe6f2; }
        .ac .no-sky .when, .ac .no-sky .rel { opacity: .35; pointer-events: none; }
        .ac .whole { position: absolute; right: 14px; z-index: 5; width: 52px; height: 52px; padding: 0; display: grid; place-items: center; color: #b9c5de; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-wheel .whole { opacity: 1; pointer-events: auto; }
        .ac .whole svg { width: 27px; height: 27px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }

        /* The page names */
        .ac .acts { position: absolute; left: 0; right: 0; z-index: 5; display: flex; justify-content: center; gap: 10px; transition: opacity .45s; }
        .ac .acts button { height: 44px; min-width: 44px; padding: 0 10px; font: 500 19px var(--d); color: #8d9ab7; }
        .ac .acts button[aria-pressed="true"] { color: #fff; }
        .ac .acts .ic { display: grid; place-items: center; padding: 0; } .ac .acts .ic + .ic { margin-left: -8px; } .ac .acts .ic[aria-busy="true"] { opacity: .5; }
        .ac .acts svg { width: 19px; height: 19px; fill: none; stroke: #93a1bd; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
        .ac .quiet .acts { opacity: .34; transition: opacity 1.3s; } .ac .quiet .arr, .ac .on-wheel.quiet .whole { opacity: .42; transition: opacity 1.3s; }
        @media (prefers-reduced-motion: reduce) { .ac *, .ac *::before, .ac *::after { transition: none !important; animation: none !important; } }
      `}</style>
      <div className="insets" aria-hidden="true" />
      <div className="sheet on-wheel">
        <div className="tint" />
        <div className="veil" />
        <canvas className="big" aria-hidden="true" />
        <div className="bigrise" aria-hidden="true" />
        <section className="words" aria-label="Learn" aria-live="polite" />
        <div className="ln" />
        <button type="button" className="strip-rise" aria-label="Rising" />
        <section className="list" aria-label="Placements">
          <button type="button" className="lead" />
          <div className="rows" />
        </section>
        <div className="skyclip">
          <div className="planets" />
          <section className="wheel" aria-label="Chart wheel">
            <div className="zoom">
              <div className="ring glow" /><div className="ring band" />
              <svg className="art" viewBox="0 0 440 956" aria-hidden="true" />
              <div className="orbiters" />
            </div>
          </section>
        </div>
        <div className="info" aria-live="polite" />
        <div className="low">
          <div className="when">
            <button type="button" className="arr back" aria-label="Back"><Arrow d="m15 4.5-7.5 7.5 7.5 7.5" /></button>
            <div className="date" role="group" aria-label="Date">
              {["Week", "Month", "Day", "Year", "Hour"].map((u) => <button key={u} type="button" data-u={u} aria-label={`Move by ${u.toLowerCase()}`} />)}
              <input type="datetime-local" className="dt" aria-label="Choose a date and time" />
            </div>
            <button type="button" className="arr fwd" aria-label="Forward"><Arrow d="m9 4.5 7.5 7.5-7.5 7.5" /></button>
          </div>
          <button type="button" className="rel" />
        </div>
        <button type="button" className="whole" />
        <nav className="acts" aria-label="Chart pages">
          <button type="button" data-p="wheel">Wheel</button>
          <button type="button" data-p="list">Placements</button>
          <button type="button" data-p="learn">Learn</button>
          <button type="button" className="ic" aria-label="Edit birth details" onClick={onEdit}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4" /></svg></button>
          <button type="button" className="ic" aria-label="Share your chart" aria-busy={sharing} onClick={onShare}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg></button>
        </nav>
      </div>
    </div>
  );
}

export default React.memo(ChartScenes);
