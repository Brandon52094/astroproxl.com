"use client";

import React, { useEffect, useRef } from "react";
import { loadSky, type Sky } from "@/lib/chart/sky";
import { makeCycle, type Slide } from "@/lib/chart/placementHero";
import { readBirthDate } from "@/lib/chart/birthday";
import TodaySkyPanel from "./TodaySkyPanel";

/**
 * THE CHART'S TWO PAGES — Wheel and Placements. Sits inside BirthChartPanel.
 *
 *   Wheel        (second; Chart always opens on Placements) birth planets inside, the sky outside. The date is the control: tap a part of it (day, month,
 *                year, hour) and the arrows move by that much; tap the gold part again to choose any date.
 *                Tap a planet to follow it. Pinch or double tap to zoom. The small icon leans it back into 3D.
 *   Placements   the reader's profile, one thing at a time — chart ruler,
 *                profection year, Midheaven, North Node, Fortune, Vertex, Chiron, Lilith. Tap for the next
 *                (lib/chart/placementHero.ts). Under it, every placement by house; tap one and it opens to
 *                "Coming soon", where an astrologer's writing about it will go.
 *
 *                Scroll down for Today's Sky (TodaySkyPanel.tsx). The buttons settle at the bottom of the screen while
 *                you do, and Charts becomes Return: one tap back to the top.
 *
 * Everything is laid out on a sheet 440 wide and then scaled to the screen. It leaves room for the pager's tab bar (TABBAR) and the phone's own safe areas.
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
  /** As the reader typed it. Only the date is used, for the profection year. */
  birth?: { date: string; time: string; place: string };
  /** The points the chart came with: North Node, Vertex, Part of Fortune, Chiron, Lilith. Any may be missing. */
  points?: Record<string, number>;
  /** Opens the Friends page. Friends is left off the buttons until this is given. */
  onFriends?: () => void;
  active: boolean;
  sharing: boolean;
  onShare: () => void;
}

type Page = "wheel" | "list";
type Unit = "Hour" | "Day" | "Week" | "Month" | "Year";

/** Height of the tab bar in PagerContainer (.tabbar), without the safe area. Keep them the same. */
const TABBAR = 56;
const PICS = "/reading";
const DAY = 864e5;
const RISING = "Rising";

/** Kept outside so the panel comes back where the reader left it. */
const memory: { page: Page } = { page: "list" };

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
/** The planet that rules each Rising sign (traditional), Aries to Pisces. */
const RULERS = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
/** By element: Fire, Earth, Air, Water. [line, text] */
const ELEMENT: Array<[string, string]> = [["#F97316", "#FDBA74"], ["#34D399", "#6EE7B7"], ["#D5DEEA", "#E2E8F0"], ["#60A5FA", "#93C5FD"]];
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

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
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
/** part: only the rows between from and to are worked out; high: how far up the light comes from (0.56 is the usual). */
function makeGlobe(name: string, tex: Surface, D: number, part?: { from: number; to: number; high: number }) {
  const c = document.createElement("canvas"); c.width = c.height = D;
  const x = c.getContext("2d")!, im = x.createImageData(D, D), out = im.data;
  const [tilt, turn, gain] = SPIN[name] ?? [-18, 22, 1.2], a = (tilt * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), sun = name === "Sun", R = D / 2 - 0.5;
  const ease = (p: number, q: number, v: number) => { const k = Math.max(0, Math.min(1, (v - p) / (q - p))); return k * k * (3 - 2 * k); };
  const px: number[][] = [];
  for (let j = Math.floor(part?.from ?? 0), end = Math.min(D, Math.ceil(part?.to ?? D)); j < end; j++) for (let i = 0; i < D; i++) {
    const X = (i + 0.5 - D / 2) / R, Y = (j + 0.5 - D / 2) / R, r = Math.hypot(X, Y);
    if (r > 1.03) continue;
    const z = Math.sqrt(Math.max(0, 1 - r * r)), qx = X * ca + Y * sa, qy = -X * sa + Y * ca;
    const lat = Math.asin(Math.max(-1, Math.min(1, qy))), lon = Math.atan2(qx, z), d = X * -0.52 + Y * -(part?.high ?? 0.56) + z * 0.65;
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


/** Saturn has no surface picture, so its cloud bands are painted. */
function saturnBands(): Surface {
  const w = 256, h = 256, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = (x / w) * Math.PI * 2, v = y / h + 0.004 * Math.sin(a * 3 + y * 0.09), k = 0.8 + 0.13 * Math.sin(v * 70) + 0.07 * Math.sin(v * 171 + 1) + 0.03 * Math.sin(a * 5 + v * 90);
    const i = (y * w + x) * 4; d[i] = 236 * k; d[i + 1] = 208 * k; d[i + 2] = 160 * k; d[i + 3] = 255;
  }
  return { w, h, d };
}
/** Which year of life this is, by birthday: 0 until the first one. */
function ageOn(birthDate: string, day: Date): number | null {
  const d = readBirthDate(birthDate);
  if (!d) return null;
  const age = day.getFullYear() - d[0] - (day.getMonth() + 1 < d[1] || (day.getMonth() + 1 === d[1] && day.getDate() < d[2]) ? 1 : 0);
  return age >= 0 && age < 130 ? age : null;
}

/* ═══════════════════════════════════════════════════════════════════════
   THE ENGINE — draws and moves everything. React only puts the empty stage on screen.
   ═══════════════════════════════════════════════════════════════════════ */
interface Aspect { t: string; n: string; a: number; k: number; b: number }
interface Landing { t: string; n: string; a: number; w: number }
interface Engine { setActive: (on: boolean) => void; destroy: () => void }

// The wheel's circles, from outside in: the sky's symbols, signs, ticks, planets, their labels, houses.
const CX = 220, R_SKY = 203, R_RIM = 178, R_TICK = 150, R_PLANET = 130, R_LABEL = 102, R_HOUSE = 77, FAR = 820, LEAN = 49;
const SKY_GAP = 9;

function createEngine(root: HTMLDivElement, props: Pick<ChartScenesProps, "planets" | "asc" | "mc" | "today" | "birth" | "points">, uid: string): Engine {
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

  const fit = $<HTMLDivElement>(".sheet"), scroller = $<HTMLDivElement>(".page"), acts = $<HTMLElement>(".acts"), below = $<HTMLElement>(".below");
  const quiet = (on: boolean) => { fit.classList.toggle("quiet", on); acts.classList.toggle("quiet", on); };
  let page: Page = "wheel", opened: string | null = null;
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

  // The light under the glass card: Sun on the left, Rising on the right, Moon beneath — the same as Your Day's hero.
  const rgba = (h: string, a: number) => `rgba(${rgb(h).join(",")},${a})`, barOf = (n: string) => (n in natal || (n === RISING && timed) ? element(lonOf(n))[0] : "#60A5FA");
  fit.style.setProperty("--card-light", `-16px 20px 46px ${rgba(barOf("Sun"), 0.27)}, 16px 24px 52px ${rgba(barOf(RISING), 0.22)}, 0 38px 84px ${rgba(barOf("Moon"), 0.24)}`);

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
    listen(b, "click", () => { if (page === "wheel" && !moved) follow("n", n); });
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
  $(".rows").innerHTML = rows.map((r, i) => {
    const first = !i || (timed && rows[i - 1].h !== r.h);
    return `<div class="item${first && i ? " hl" : ""}" data-n="${r.n}"><button type="button" class="row" aria-expanded="false"><span class="h">${first && r.h ? r.h : ""}</span>${r.n === RISING ? sunrise(`${uid}r`) : `<img class="rp" src="${PICS}/${r.n}.webp" alt="" draggable="false" style="--h:${HUE[r.n]}">`}`
      + `<span class="n"><span>${r.n}</span></span><span class="s" style="color:${element(r.l)[1]}">${SIGNS[signOf(r.l)]}</span><span class="g">${degrees(r.l)}${natalRx.has(r.n) ? "<em> r</em>" : ""}</span></button>`
      // The astrologer's writing will go here, the full width of the lines, in place of these two words
      + `<div class="drop" inert><div class="in"><div class="soon"><span>Coming soon</span></div></div></div></div>`;
  }).join("");
  // The profile above the list
  const slides: Slide[] = [];
  {
    const add = (eye: string, name: string, l: number | null | undefined, art: string, sub?: string) => {
      if (l === null || l === undefined || !Number.isFinite(l)) return;
      const h = house(l);
      slides.push({ eye, name, sign: SIGNS[signOf(l)], color: element(l)[1], art, sub: sub ?? [degrees(l), h ? `${ordinal(h)} house` : ""].filter(Boolean).join(" · ") });
    };
    const at = props.points ?? {}, ruler = timed ? RULERS[risingSign] : "Sun", age = ageOn(props.birth?.date ?? "", new Date());
    add(timed ? "Chart ruler" : "Your Sun", ruler, natal[ruler], ruler, timed ? `Rules your ${SIGNS[risingSign]} Rising · ${ordinal(house(natal[ruler]) ?? 1)} house` : "Add a birth time to see your chart ruler");
    if (timed && age !== null) { // one house a year, starting from Rising
      const h = age % 12, sign = (risingSign + h) % 12;
      slides.push({ eye: "Profection year", name: `${ordinal(h + 1)} house`, plain: true, sign: SIGNS[sign], color: ELEMENT[sign % 4][1], art: RULERS[sign], sub: `Age ${age} · ${RULERS[sign]} rules this year` });
    }
    if (timed) add("Your calling", "Midheaven", mc, "mc");
    add("Your direction", "North Node", at["North Node"], "node");
    if (timed) {
      // Fortune: from the Sun to the Moon by day, the Moon to the Sun by night, counted from Rising
      const day = ((natal.Sun - left + 360) % 360) >= 180, d = (natal.Moon - natal.Sun) * (day ? 1 : -1);
      add("Your luck", "Fortune", at["Part of Fortune"] ?? (((left + d) % 360) + 360) % 360, "fortune");
      add("Fated meetings", "Vertex", at.Vertex, "vertex");
    }
    add("Your healing", "Chiron", at.Chiron, "chiron");
    add("Your wild side", "Lilith", at.Lilith, "lilith");
  }
  const heroBtn = $<HTMLButtonElement>(".hero");
  const hero = makeCycle($<HTMLCanvasElement>(".heropic"), heroBtn, $(".dots"), slides, (n) => (n === "Saturn" ? Promise.resolve(saturnBands()) : surface(n)), makeGlobe, still);
  let heroT = 0, heroLast = 0;
  void hero.ready.then(() => { if (signal.aborted) return; hero.draw(heroT, still); $(".heropic").classList.add("on"); });
  listen(heroBtn, "click", () => hero.next());
  const list = $<HTMLDivElement>(".rows"), itemOf = (n: string) => $(`.item[data-n="${n}"]`);
  listen(list, "click", (e: MouseEvent) => {
    const t = e.target as Element, n = t.closest<HTMLElement>(".item")?.dataset.n;
    if (!n) return;
    if (t.closest(".row")) unfold(opened === n ? null : n);
  });
  listen(list, "scroll", () => shade());
  for (const type of ["touchmove", "wheel"]) listen(list, type, () => closeSoon(), { passive: true });

  /* ── Layout: worked out for the screen it is on ── */
  let barRest = 786, barLow = 826, safeTop = 62;
  let sheetScale = 1, rowH = 46, listTop = 0, tight = 1, lowTop = 650;
  const setTop = (q: string, v: number) => { $(q).style.top = `${v}px`; };
  function layout() {
    const W = root.clientWidth, H = root.clientHeight;
    if (!W || !H) return;
    const pad = getComputedStyle($(".insets")), insetT = parseFloat(pad.paddingTop) || 0, insetB = parseFloat(pad.paddingBottom) || 0, room = H - insetT - insetB - TABBAR;
    const k = sheetScale = Math.min(W / 440, room / (W > 520 ? 800 : 666)); // wide screens keep the phone's proportions
    const sheetH = H / k, top = insetT / k, spare = room / k - 666, tall = top > 20;
    fit.style.height = `${sheetH}px`; fit.style.transform = `scale(${k})`;
    const base = sheetH - (TABBAR + insetB) / k - 44 - spare * 0.07;
    // Wheel
    const info = top + (tall ? 15 : 4) + spare * 0.02;
    setTop(".info", info); cy = info + 312 + spare * 0.25; lowTop = cy + 208 + spare * 0.27;
    setTop(".low", lowTop); setTop(".rel", 46 + Math.min(6, spare * 0.05)); setTop(".whole", Math.min(cy + 178, lowTop - 50));
    band.style.top = halo.style.top = `${cy}px`;
    fit.style.setProperty("--m0", `${info + 70}px`); fit.style.setProperty("--m1", `${info + 112}px`); fit.style.setProperty("--m2", `${lowTop - 26}px`); fit.style.setProperty("--m3", `${lowTop + 4}px`);
    // Placements
    const hi = top + (tall ? 12 : 0), air = Math.min(1, spare / 100), from = hi + 248 + 22 * air, h = base - 6 - from, small = (240 + 22 * air) / 262;
    setTop(".hero", hi + 44 * small); setTop(".heropic", hi - 70 * small); // the words over the planet, then the list
    // The list is drawn a little smaller than the space it has
    tight = 0.94 - 0.04 * air;
    const end = from + (h + 6) * tight, tabs = sheetH - (TABBAR + insetB) / k + 12 / k;
    const lead = Math.max(18, (tabs - end - 34) * 0.28); // the buttons stay close to the list, which leaves room under them
    setTop(".dots", end + lead / 2 - 2); // the dots sit between the list and the buttons
    // Under the buttons, Today's Sky begins: its title shows above the tabs
    barRest = end + lead; barLow = Math.max(barRest, tabs - 12 / k - 40); safeTop = top;
    $(".bar").style.transform = `scale(${k})`; below.style.transform = `scale(${k})`;
    below.style.top = `${(barRest + 34 + Math.max(8, Math.min(18, (tabs - barRest - 34 - 16) / 2))) * k}px`; below.style.paddingBottom = `${sheetH - barLow + 22}px`;
    scrolled();
    list.style.transform = `scale(${tight})`; list.style.setProperty("--edge", `${260 - 204 / tight}px`); // the same edges as Today's Sky, 16 from each side
    heroBtn.style.transform = $(".heropic").style.transform = small < 0.999 ? `scale(${small})` : "";
    rowH = Math.min(62, h / rows.length);
    // The scroller starts a little above the first row, so that row's glow isn't cut
    const before = 12 + (h - rows.length * rowH) * 0.5;
    listTop = from - 12 * tight; list.style.top = `${listTop}px`; list.style.height = `${h + 18}px`; list.style.paddingTop = `${before}px`;
    list.style.setProperty("--row", `${rowH}px`); list.style.setProperty("--rs", String(Math.min(1.25, rowH / 46)));
    shade();
    zoom = 1; panX = panY = 0;
    place(); if (page === "wheel") draw();
  }

  /* ── Pages, and the planets flying between them ── */
  let flyTimer = 0;
  function place() {
    Object.keys(natal).forEach((n, i) => {
      const [x, y] = page === "list" ? [16 + 64 * tight, rowAt(n)] : onDisc(natalAt[n], R_PLANET), b = planetEl[n];
      b.style.transform = `translate(${x}px,${y}px) scale(${page === "list" ? 0.88 * tight * Math.min(1.25, rowH / 46) : 0.78})`;
      b.style.transitionDelay = still || !flying ? "0s" : `${i * 28}ms`;
      b.tabIndex = page === "list" ? -1 : 0;
    });
    const [line, text] = element(lonOf(opened ?? (timed ? RISING : props.planets[0].name)));
    fit.style.setProperty("--el", line); fit.style.setProperty("--elt", text);
  }
  /** The middle of a placement's row on the sheet, wherever the list is scrolled to. */
  const rowAt = (n: string) => listTop + (itemOf(n).offsetTop - list.scrollTop + rowH / 2) * tight;
  /** The buttons stay at the bottom: they settle just above the tabs, the page fades out behind them, and Charts becomes Return. */
  let returning = false, sunk = false, swap = 0;
  function scrolled() {
    const t = page === "list" ? scroller.scrollTop / sheetScale : 0, m = Math.min(1, t / 70), y = mix(barRest, barLow, m), v = (n: string, p: number) => scroller.style.setProperty(n, `${(p * sheetScale).toFixed(1)}px`);
    acts.style.transform = `translateY(${(y - 10).toFixed(1)}px)`;
    v("--fade-a", mix(-40, safeTop - 20, m)); v("--z", mix(-1, safeTop + (safeTop > 20 ? 7 : 16), m)); v("--fade-b", y - 30 * m); v("--fade-c", y + 1 - 6 * m); v("--fade-d", y + 36); v("--fade-e", y + 46); v("--fade-f", barLow + 34); v("--fade-g", barLow + 48); scroller.style.setProperty("--fade-u", String(1 - m));
    if (sunk !== t > 330) { sunk = t > 330; run(); }
    if (returning !== t > 200) {
      returning = t > 200; window.clearTimeout(swap);
      const word = $(".acts [data-p=list] span"); word.style.opacity = "0";
      swap = window.setTimeout(() => { word.textContent = returning ? "Return" : "Charts"; word.style.opacity = ""; }, 160);
    }
  }
  const toTop = () => scroller.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
  listen(scroller, "scroll", () => scrolled(), { passive: true });
  /** The list fades out where there is more of it. */
  function shade() {
    list.classList.toggle("up", list.scrollTop > 2);
    list.classList.toggle("down", opened !== null && list.scrollHeight - list.scrollTop - list.clientHeight > 2);
  }
  let foldRaf = 0, closeTimer = 0;
  /** "Coming soon" closes by itself after 3 seconds, counted again if the reader is moving the list. Take this out when there is writing to read. */
  const closeSoon = () => { window.clearTimeout(closeTimer); if (opened !== null) closeTimer = window.setTimeout(() => unfold(null), 3000); };
  /** Opens one placement and closes the other. The rest of the list makes room, and scrolls if it must. */
  function unfold(n: string | null) {
    const before = list.scrollTop;
    for (const i of $$(".item")) {
      const on = i.dataset.n === n;
      i.classList.toggle("open", on); $$(`.item[data-n="${i.dataset.n}"] .row`)[0].setAttribute("aria-expanded", String(on)); $$(`.item[data-n="${i.dataset.n}"] .drop`)[0].toggleAttribute("inert", !on);
    }
    opened = n; closeSoon(); if (n) list.classList.add("long"); // it stays scrollable until it has closed
   
    const it = n ? itemOf(n) : null, began = performance.now();
    cancelAnimationFrame(foldRaf);
    const follow = () => { // keep the opened one in view while it grows, or glide back to the top as it closes
      const k = still ? 1 : Math.min(1, (performance.now() - began) / 520), e = 1 - (1 - k) ** 3;
      if (it) list.scrollTop = Math.max(Math.min(before, it.offsetTop - 14), it.offsetTop + it.offsetHeight + 30 - list.clientHeight);
      else list.scrollTop = before * (1 - e);
      shade();
      if (k < 1) foldRaf = requestAnimationFrame(follow); else if (!it) list.classList.remove("long");
    };
    follow();
  }
  let awayTimer = 0;
  function go(to: Page, first = false) {
    if (to === page && !first) return;
    if (page === "list" && !first) { // the flying planets start from wherever the list was scrolled to
      for (const n in planetEl) planetEl[n].style.transition = "none";
      place(); void list.offsetWidth; list.scrollTop = 0; unfold(null);
    }
    page = memory.page = to; zoom = 1; panX = panY = 0; flying = !first;
    window.clearTimeout(flyTimer); fit.classList.remove("landed"); flyTimer = window.setTimeout(() => { flying = false; if (page === "list") fit.classList.add("landed"); for (const n in planetEl) planetEl[n].style.transitionDelay = "0s"; }, first ? 0 : 1500);
    for (const n in planetEl) { planetEl[n].style.transition = ""; planetEl[n].style.opacity = ""; planetEl[n].style.zIndex = ""; }
    for (const [p, c] of [["wheel", "on-wheel"], ["list", "on-list"]]) fit.classList.toggle(c, p === to);
    root.classList.toggle("at-list", to === "list"); below.toggleAttribute("inert", to !== "list");
    if (first) scroller.scrollTop = 0; else toTop();
    quiet(false); fit.classList.remove("zoomed");
    for (const b of $$(".acts [data-p]")) b.setAttribute("aria-pressed", String(b.dataset.p === to));
    for (const [q, p] of [[".wheel", "wheel"], [".info", "wheel"], [".low", "wheel"], [".whole", "wheel"], [".list", "list"]]) $(q).toggleAttribute("inert", p !== to);
    place();
    if (to === "wheel") draw();
    run();
  }
  for (const b of $$(".acts [data-p]")) listen(b, "click", () => { if (b.dataset.p === page) { if (page === "list") toTop(); } else go(b.dataset.p as Page); });

  /* ── The wheel, drawn for this moment ── */
  let zoom = 1, panX = 0, panY = 0, unit: Unit = "Day", followed: { w: "s" | "n"; n: string } | null = null, landed: Landing | null = null, chose = false;
  const glyph = (d: string, x: number, y: number, k: number, c: string) => `<path class="gl" stroke="${c}" transform="translate(${x - 12 * k} ${y - 12 * k}) scale(${k})" d="${d}"/>`;
  const loop = (r: number, h = 0) => `M${Array.from({ length: 73 }, (_, i) => onDisc(i * 5, r, h).slice(0, 2).map((v) => v.toFixed(1))).join("L")}Z`;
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
    let html: string, color: [string, string] | null = null;
    if (followed) {
      const { w, n } = followed, l = w === "s" ? at[n] : targets[n], h = house(l);
      const notes = [`${spoken(n)} ${w === "s" ? "in the sky" : "at birth"}`, h ? `${ordinal(h)} house` : "", (w === "s" ? speed(n, now) < 0 : natalRx.has(n)) ? "retrograde" : ""].filter(Boolean).join(" · ");
      const list = w === "s" ? mine.slice(0, 6).map((x) => item(x, x.n)) : own.slice(0, 6).map((x) => item(x, x.t === n ? x.n : x.t));
      color = element(l);
      html = `<p class="eye">${notes}</p><p class="h">${degrees(l)} <b>${SIGNS[signOf(l)]}</b></p><div>${list.join("") || `<em>${w === "s" ? "Not touching your chart closely" : "No close birth connections"}</em>`}</div>`;
    } else {
      const land = landed ?? all.find((h) => h.k < 0.004 && (h.t !== "Moon" || unit === "Hour"));
      if (land) {
        const w = landed?.w ?? now;
        color = element(targets[land.n]);
        html = `<p class="eye">${Math.abs(w - now) > 3e5 ? `Exact ${new Date(w).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Exact at this moment"}</p><p class="h">${/Sun|Moon/.test(land.t) ? "The " : ""}${land.t} ${ASPECT[land.a][3]} your ${spoken(land.n)}</p>`;
      } else html = `<p class="m${!chose || zoom > 1.02 ? "" : " gone"}">${zoom > 1.02 ? "Drag to look around." : "Tap a planet to follow it, or part of the date to move by it."}</p>`;
    }
    if (html !== infoWas) {
      const box = $(".info"); infoWas = html; box.innerHTML = `<div class="in">${html}</div>`; box.classList.toggle("card", !!color);
      if (color) { box.style.setProperty("--el", color[0]); box.style.setProperty("--elt", color[1]); }
    }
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
  const wake = () => { window.clearTimeout(restTimer); quiet(false); };
  function rest(ms = 1700) { chose = true; window.clearTimeout(restTimer); restTimer = window.setTimeout(() => { if (page !== "wheel") return; if (fingers.size) rest(900); else quiet(true); }, ms); }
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

  /* ── The top of Placements turns ── */
  let raf = 0;
  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    if (t - heroLast < 45) return; // it turns slowly, so 20 times a second is plenty and kinder to the battery
    heroT += heroLast ? Math.min(0.06, (t - heroLast) / 1000) : 0; heroLast = t; hero.draw(heroT);
  }
  /** Turns only while someone can see it. */
  function run() { cancelAnimationFrame(raf); heroLast = 0; if (active && !still && !sunk && page === "list") raf = requestAnimationFrame(frame); }

  /* ── Start ── */
  const ro = new ResizeObserver(layout); ro.observe(root);
  const refresh = () => { if (live && active && !document.hidden) { now = Date.now(); settle(); } };
  listen(document, "visibilitychange", refresh);
  const minute = window.setInterval(refresh, 60000);
  void document.fonts?.ready.then(() => { if (!signal.aborted) layout(); });
  go(memory.page, true); layout();
  const ready = (on: boolean) => { fit.classList.toggle("no-sky", !on); };
  ready(false);
  loadSky().then((s) => { if (signal.aborted) return; sky = s; dt.min = local(s.min); dt.max = local(s.max); fill(); ready(true); settle(); })
    .catch((e) => console.error("Couldn't load the sky map; showing today only", e));

  return {
    setActive(on) { if (on === active) return; active = on; fit.classList.toggle("live", on); run(); refresh();
      // Chart always opens at the top of Placements: once the reader has left, it is put back out of sight
      window.clearTimeout(awayTimer); if (!on) awayTimer = window.setTimeout(() => { if (page !== "list") go("list", true); else { scroller.scrollTop = 0; scrolled(); } }, 700);
    },
    destroy() {
      stop.abort(); hero.stop(); ro.disconnect(); cancelAnimationFrame(foldRaf); cancelAnimationFrame(raf); cancelAnimationFrame(glideRaf);
      for (const t of [flyTimer, holdTimer, restTimer, awayTimer, closeTimer, swap]) window.clearTimeout(t);
      window.clearInterval(repeat); window.clearInterval(minute);
    },
  };
}

/* ═══════════════════════════════════════════════════════════════════════
   THE STAGE
   ═══════════════════════════════════════════════════════════════════════ */
const Arrow = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

function ChartScenes({ planets, asc, mc, today, birth, points, onFriends, active, sharing, onShare }: ChartScenesProps) {
  const root = useRef<HTMLDivElement>(null), engine = useRef<Engine | null>(null), on = useRef(active), uid = useRef(`ac${Math.random().toString(36).slice(2, 7)}`);
  on.current = active;
  useEffect(() => {
    if (!root.current || !planets.length) return;
    const e = createEngine(root.current, { planets, asc, mc, today, birth, points }, uid.current);
    engine.current = e; e.setActive(on.current);
    return () => { e.destroy(); engine.current = null; };
    // today is only a fallback, so a refresh of it doesn't rebuild the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planets, asc, mc, birth, points]);
  useEffect(() => { engine.current?.setActive(active); }, [active]);
  useEffect(() => () => { memory.page = "list"; }, []);

  return (
    <div className="ac" ref={root}>
      <style jsx global>{`
        .ac { --d: var(--font-display), "Cormorant Garamond", Georgia, serif; --caps: var(--font-caps), Cinzel, Georgia, serif; --ui: var(--font-sans, ui-sans-serif, system-ui, -apple-system, sans-serif); --gold: #F1D694; position: absolute; inset: 0; overflow: hidden; overflow: clip; color: #dfe6f2; font-variant-numeric: lining-nums; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; }
        .ac *, .ac *::before, .ac *::after { box-sizing: border-box; font-variant-numeric: lining-nums !important; }
        .ac p, .ac h2 { margin: 0; }
        .ac button { appearance: none; margin: 0; border: 0; background: none; font-family: var(--d); cursor: pointer; }
        .ac button:focus-visible, .ac .text:focus-visible { outline: 1.5px solid var(--gold); outline-offset: 2px; border-radius: 10px; }
        .ac img { max-width: none; }
        .ac .insets { position: absolute; visibility: hidden; pointer-events: none; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
        .ac .page { position: absolute; inset: 0; overflow: hidden; scrollbar-width: none; overscroll-behavior: contain; } .ac .page::-webkit-scrollbar { display: none; }
        .ac.at-list .page { overflow-y: auto; touch-action: pan-y; -webkit-overflow-scrolling: touch;
          -webkit-mask-image: linear-gradient(transparent var(--fade-a), #000 var(--z), #000 var(--fade-b), transparent var(--fade-c), transparent var(--fade-d), rgba(0,0,0,var(--fade-u)) var(--fade-e), rgba(0,0,0,var(--fade-u)) var(--fade-f), transparent var(--fade-g)); mask-image: linear-gradient(transparent var(--fade-a), #000 var(--z), #000 var(--fade-b), transparent var(--fade-c), transparent var(--fade-d), rgba(0,0,0,var(--fade-u)) var(--fade-e), rgba(0,0,0,var(--fade-u)) var(--fade-f), transparent var(--fade-g)); }
        .ac .below { position: absolute; left: 50%; width: 440px; margin-left: -220px; transform-origin: 50% 0; opacity: 0; pointer-events: none; transition: opacity .4s; } .ac.at-list .below { opacity: 1; pointer-events: auto; transition: opacity .8s .45s; }
        .ac .bar { position: absolute; left: 50%; top: 0; width: 440px; height: 0; margin-left: -220px; transform-origin: 50% 0; z-index: 6; }
        .ac .sheet { position: absolute; left: 50%; top: 0; width: 440px; height: 956px; margin-left: -220px; transform-origin: 50% 0; }
        .ac .sheet.on-wheel { touch-action: none; }
        .ac .tint { position: absolute; inset: 0 -60px; pointer-events: none; background: radial-gradient(75% 36% at 50% 27%, var(--el, transparent), transparent 72%); opacity: .2; transition: opacity .8s; }
        .ac .on-wheel .tint, .ac .on-list .tint { opacity: .06; }
        .ac .veil { position: absolute; inset: 0; pointer-events: none; background: rgba(4,6,17,.14); opacity: 0; transition: opacity .8s; }
        .ac.at-list .veil { opacity: 1; }

        /* Shared with Your Day: gold spaced capitals, and the glass card lit from beneath */
        .ac .eye { display: block; font: 500 10.5px/1.3 var(--caps); letter-spacing: .24em; margin-right: -.24em !important; text-transform: uppercase; white-space: nowrap; color: rgba(241,214,148,.92); }
        .ac .info::before { content: ""; position: absolute; inset: 0; z-index: -1; border-radius: 22px; border: 1px solid rgba(148,163,184,.2);
          background: radial-gradient(75% 150% at 14% 0%, color-mix(in srgb, var(--el, #60A5FA) 24%, transparent), transparent 66%), linear-gradient(180deg, rgba(11,16,36,.9), rgba(6,8,20,.9)); box-shadow: var(--card-light), inset 0 1px 0 rgba(255,255,255,.06); }

        .ac .rise { overflow: visible; fill: none; }
        /* Placements */
        .ac .list { position: absolute; inset: 0; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-list .list { opacity: 1; pointer-events: auto; transition: opacity .8s .45s; }
        .ac .heropic { position: absolute; left: -60px; max-width: none; pointer-events: none; opacity: 0; transition: opacity 1.1s ease-in-out; transform-origin: 280px 0; } .ac .heropic.on { opacity: 1; } .ac .heropic.off { opacity: 0; }
        .ac .hero { position: absolute; left: 0; width: 440px; height: 219px; padding: 0; color: #fff; transform-origin: 220px 0; }
        .ac .hero .say { position: absolute; left: 0; width: 440px; top: 47px; text-align: center; text-shadow: 0 1px 2px rgba(4,6,17,.75), 0 0 12px rgba(4,6,17,.85), 0 0 26px rgba(4,6,17,.6); transition: opacity 1.1s ease-in-out; } .ac .hero .say.off { opacity: 0; }
        .ac .hero .t { display: inline-flex; gap: .25em; margin: 6px 0 5px; white-space: nowrap; font: 500 36px/42px var(--d); } .ac .hero .t b { font-weight: 500; } .ac .hero .say .eye { display: block; }
        .ac .hero .u { display: block; white-space: nowrap; font: 400 13px/1.4 var(--ui); letter-spacing: .02em; color: #D6DEEA; }
        .ac .dots { position: absolute; left: 50%; translate: -50% 0; display: flex; gap: 8px; pointer-events: none; } .ac .dots i { width: 4px; height: 4px; border-radius: 50%; background: #94A3B8; opacity: .38; transition: opacity .4s, background .4s; } .ac .dots .on { background: var(--gold); opacity: 1; }
        .ac .rows { position: absolute; left: -40px; width: 520px; transform-origin: 260px 0; overflow: hidden; scrollbar-width: none; } .ac .rows::-webkit-scrollbar { display: none; }
        .ac .rows.long { overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding-bottom: 14px; }
        .ac .rows.down { -webkit-mask-image: linear-gradient(#000 calc(100% - 60px), transparent); mask-image: linear-gradient(#000 calc(100% - 60px), transparent); }
        .ac .rows.up { -webkit-mask-image: linear-gradient(transparent, #000 40px); mask-image: linear-gradient(transparent, #000 40px); }
        .ac .rows.up.down { -webkit-mask-image: linear-gradient(transparent, #000 40px, #000 calc(100% - 60px), transparent); mask-image: linear-gradient(transparent, #000 40px, #000 calc(100% - 60px), transparent); }
        .ac .item { position: relative; }
        .ac .row { position: relative; margin-left: var(--edge, 0px) !important; width: calc(520px - 2 * var(--edge, 0px)); height: var(--row, 44px); display: flex; align-items: center; padding: 0; font: 500 22px var(--d); color: #eef2f9; text-align: left; }
        .ac .rp { position: absolute; left: 36px; top: 50%; width: 56px; height: 56px; margin-top: -28px; max-width: none; transform: scale(calc(.88 * var(--rs, 1))); filter: drop-shadow(0 0 7px var(--h)); opacity: 0; } .ac .landed .rp { opacity: 1; }
        /* What opens under a placement */
        .ac .drop { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows .52s cubic-bezier(.22,1,.36,1), opacity .3s; } .ac .open .drop { grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows .52s cubic-bezier(.22,1,.36,1), opacity .6s .08s; }
        .ac .drop .in { position: relative; min-height: 0; overflow: hidden; }
        .ac .drop .soon { display: grid; place-items: center; height: 112px; margin: 5px var(--edge, 0px) 17px; border: 1px solid rgba(203,213,225,.2); border-radius: 12px; font: 500 14px/1.4 var(--caps); letter-spacing: .16em; text-indent: .16em; text-transform: uppercase; }
        /* One slow sweep of light across the words once the box is open */
        .ac .soon span { color: transparent; background: linear-gradient(105deg, #E3C47C 0 42%, #FFFDF4 50%, #E3C47C 58% 100%) 100% 0 / 300% 100%; -webkit-background-clip: text; background-clip: text; } .ac .open .soon span { animation: acShimmer 2.3s .3s linear both; }
        @keyframes acShimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }
        .ac .row .h { width: 46px; font-size: 27px; color: var(--gold); }
        .ac .row .n { width: 136px; margin-left: 54px; font: 500 13px/1.4 var(--caps); letter-spacing: .13em; text-transform: uppercase; color: #E2E8F0; transition: color .35s; }
        .ac .row:active .n, .ac .open .row .n { color: var(--gold); }
        .ac .row .s { width: 106px; font-size: 23px; } .ac .row .g { margin-left: auto; font: 400 13px var(--ui); letter-spacing: .03em; color: #94A3B8; white-space: nowrap; }
        .ac .row .rise { position: absolute; left: 42px; width: 44px; height: 44px; transform: scale(var(--rs, 1)); }
        .ac .hl::before { content: ""; position: absolute; top: 0; left: 50%; width: 318px; height: 1px; margin-left: -159px; background: rgba(203,213,225,.14); }

        /* The planets that fly between pages */
        .ac .pl { position: absolute; left: 0; top: 0; z-index: 3; width: 56px; height: 56px; margin: -28px !important; padding: 0; pointer-events: auto; transition: transform 1.15s cubic-bezier(.45,.05,.2,1), opacity .6s; }
        .ac .pl img, .ac .orb img { position: absolute; left: 0; top: 0; width: 56px; height: 56px; pointer-events: none; }
        .ac .pl img { filter: drop-shadow(0 0 7px var(--h)); }
        .ac .on-list .pl { pointer-events: none; } .ac .landed.on-list .pl { visibility: hidden; }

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
        .ac .info { position: absolute; isolation: isolate; left: 21px; right: 21px; height: 104px; z-index: 5; display: flex; align-items: center; justify-content: center; text-align: center; font: 400 13px/1.55 var(--ui); letter-spacing: .02em; color: #E2E8F0; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-wheel .info { opacity: 1; } .ac .info::before { opacity: 0; transition: opacity .5s; } .ac .info.card::before { opacity: 1; }
        .ac .info .eye { font-size: 9.5px; letter-spacing: .18em; margin-right: -.18em !important; } .ac .info .h { margin-top: 3px; font: 500 27px/1.15 var(--d); letter-spacing: 0; color: #fff; } .ac .info .h b { font-weight: 500; color: var(--elt); } .ac .info i, .ac .info em { font-style: normal; color: #94A3B8; }
        .ac .info .m { color: #94A3B8; transition: opacity 1.2s; } .ac .info .m.gone { opacity: 0; }
        .ac .info .in > div { margin-top: 5px; display: flex; flex-wrap: wrap; justify-content: center; gap: 1px 15px; }
        .ac .info span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; } .ac .info span i { font-style: normal; }
        .ac .info svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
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
        .ac .rel { position: absolute; left: 50%; height: 44px; padding: 0 14px; transform: translateX(-50%); font: 400 13.5px var(--ui) !important; letter-spacing: .02em; color: #94A3B8; white-space: nowrap; }
        .ac .rel:disabled { cursor: default; } .ac .rel b { margin-left: 14px; font: 500 10.5px var(--caps); letter-spacing: .2em; text-transform: uppercase; color: rgba(241,214,148,.92); }
        .ac .no-sky .when, .ac .no-sky .rel { opacity: .35; pointer-events: none; }
        .ac .whole { position: absolute; right: 14px; z-index: 5; width: 52px; height: 52px; padding: 0; display: grid; place-items: center; color: #b9c5de; opacity: 0; pointer-events: none; transition: opacity .5s; }
        .ac .on-wheel .whole { opacity: 1; pointer-events: auto; }
        .ac .whole svg { width: 27px; height: 27px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }

        /* The page names */
        .ac .acts { position: absolute; left: 0; right: 0; top: 0; pointer-events: none; height: 44px; display: flex; justify-content: center; align-items: flex-end; gap: 10px; transition: opacity .45s; }
        .ac .acts > * { pointer-events: auto; } .ac .join span { transition: opacity .16s; }
        .ac .join { display: flex; width: 278px; height: 34px; border: 1px solid rgba(203,213,225,.2); border-radius: 9px; }
        .ac .acts button { position: relative; flex: 1; height: 100%; padding: 0; font: 500 11px var(--caps); letter-spacing: .15em; text-transform: uppercase; color: #D3DBE8; transition: color .4s, text-shadow .4s; } .ac .acts button::before { content: ""; position: absolute; inset: -6px 0; }
        .ac .join button + button { border-left: 1px solid rgba(203,213,225,.2); } 
        .ac .acts button[aria-pressed="true"] { color: #fff; text-shadow: 0 0 6px rgba(255,255,255,.6), 0 0 16px rgba(226,235,255,.6), 0 0 30px rgba(200,216,255,.4); } /* one color for all three; the page you are on glows */
        .ac .acts .ic { flex: none; display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid rgba(203,213,225,.2); border-radius: 50%; } .ac .acts .ic[aria-busy="true"] { opacity: .5; }
        .ac .acts svg { width: 16px; height: 16px; fill: none; stroke: #D3DBE8; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
        .ac .acts.quiet { opacity: .34; transition: opacity 1.3s; } .ac .quiet .arr, .ac .on-wheel.quiet .whole { opacity: .42; transition: opacity 1.3s; }
        @media (prefers-reduced-motion: reduce) { .ac *, .ac *::before, .ac *::after { transition: none !important; animation: none !important; } }
      `}</style>
      <div className="insets" aria-hidden="true" />
      <div className="veil" />
      <div className="page">
      <div className="sheet on-wheel">
        <div className="tint" />
        <section className="list" aria-label="Placements">
          <canvas className="heropic" aria-hidden="true" />
          <button type="button" className="hero" />
          <span className="dots" aria-hidden="true" />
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
      </div>
      <div className="below"><TodaySkyPanel isActive={active} /></div>
      </div>
      <div className="bar">
        <nav className="acts" aria-label="Chart pages">
          <div className="join">
            <button type="button" data-p="list"><span>Charts</span></button>
            <button type="button" data-p="wheel">Wheel</button>
            {onFriends && <button type="button" onClick={onFriends}>Friends</button>}
          </div>
          <button type="button" className="ic" aria-label="Share your chart" aria-busy={sharing} onClick={onShare}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg></button>
        </nav>
      </div>
    </div>
  );
}

export default React.memo(ChartScenes);
