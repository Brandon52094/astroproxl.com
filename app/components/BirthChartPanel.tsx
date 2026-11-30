"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { loadChart, saveChart, isSkyFresh } from "@/lib/chartStore";

/**
 * BIRTH CHART — its own panel in PagerContainer.
 *
 *   Chart (first screen)   the 3D chart wheel, centred on the screen: today's sky on the outer ring,
 *                          a quiet date drum, tap a planet for a short description at the top.
 *   List                   every placement once (sign, degree, house), centred on the screen;
 *                          scrolls only on screens too short to fit it.
 *   [ wheel ] [ share ]    centred ON the bottom edge. The wheel button flips between chart and list.
 *
 * One file, two parts: THE CHART WHEEL (the 3D wheel, date drum and note) and THE PANEL (at the end).
 *
 * Frame tokens match DailyPanel / ReadingIntakeScreen (top: safe-area + 6px + swipe line;
 * bottom: safe-area + 10px + caption gap + 14px). Keep them in step.
 *
 * The sky dimming for this panel (40%) is done by PagerContainer, not here.
 * This panel also owns the transit refresh that used to live in TodaySkyPanel.
 */

interface UserStatus {
  credits: number;
  isSubscribed: boolean;
  readingsCompleted: number;
  onCooldown: boolean;
  cooldownExpiresAt: string | null;
  canBypass: boolean;
}

interface BirthChartPanelProps {
  userStatus?: UserStatus | null;
  /** True while this panel is the one on screen. */
  isActive?: boolean;
  /** Share handler. Until private links exist, the default shares the Big Three as text. */
  onShare?: () => void;
}

interface NatalPlacement { name: string; sign: string; degree: string; house?: number; isRetrograde?: boolean }
interface UpgradeChartPoint { name: string; sign: string; degree: string; house: string; isRetrograde?: boolean }
interface NatalAspect { type: string; planetA: string; planetB: string; orbDegrees: number }
interface TransitPlanet { name: string; sign: string; degree: string; isRetrograde: boolean; house?: number }
interface ChartData {
  tropical?: { planets?: NatalPlacement[]; aspects?: NatalAspect[] };
  upgradeChartPoints?: UpgradeChartPoint[];
  transits?: TransitPlanet[];
}

type ViewMode = "list" | "wheel";
type ElementName = "Fire" | "Earth" | "Air" | "Water";

/* ── Vocabulary ─────────────────────────────────────────────────────── */
// U+FE0E forces text presentation so iOS never swaps these for emoji.
const T = "︎";
const GLYPHS: Record<string, string> = {
  Sun: `☉${T}`, Moon: `☽${T}`, Mercury: `☿${T}`, Venus: `♀${T}`, Mars: `♂${T}`,
  Jupiter: `♃${T}`, Saturn: `♄${T}`, Uranus: `♅${T}`, Neptune: `♆${T}`, Pluto: `♇${T}`,
  Chiron: `⚷${T}`, Lilith: `⚸${T}`, "North Node": `☊${T}`, "South Node": `☋${T}`,
  Ascendant: `↑${T}`, Descendant: `↓${T}`, MC: "MC", IC: "IC", Vertex: "Vx", "Part of Fortune": `⊗${T}`,
};
const TEXT_GLYPHS = ["MC", "IC", "Vertex"];
const DISPLAY_NAMES: Record<string, string> = { Ascendant: "Rising", MC: "Midheaven" };

const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const SIGN_ELEMENTS: Record<string, ElementName> = {
  Aries: "Fire", Leo: "Fire", Sagittarius: "Fire",
  Taurus: "Earth", Virgo: "Earth", Capricorn: "Earth",
  Gemini: "Air", Libra: "Air", Aquarius: "Air",
  Cancer: "Water", Scorpio: "Water", Pisces: "Water",
};
const LIST_COLORS: Record<ElementName, { border: string; glow: string; text: string; bar: string }> = {
  Fire:  { border: "rgba(249, 115, 22, 0.75)", glow: "rgba(239, 68, 68, 0.28)",  text: "#FDBA74", bar: "#F97316" },
  Earth: { border: "rgba(52, 211, 153, 0.65)", glow: "rgba(16, 185, 129, 0.24)", text: "#6EE7B7", bar: "#34D399" },
  Air:   { border: "rgba(186, 230, 253, 0.60)", glow: "rgba(125, 211, 252, 0.22)", text: "#BAE6FD", bar: "#7DD3FC" },
  Water: { border: "rgba(96, 165, 250, 0.70)",  glow: "rgba(59, 130, 246, 0.26)",  text: "#93C5FD", bar: "#60A5FA" },
};
const LIST_NEUTRAL = { border: "rgba(255,255,255,.12)", glow: "rgba(255,255,255,.12)", text: "#CBD5E1", bar: "#94A3B8" };

// The list runs Sun (first) → North Node (last), once.
const LIST_ORDER = ["Sun", "Moon", "Ascendant", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron", "North Node"];

/* ── Helpers ────────────────────────────────────────────────────────── */
const elementOf = (sign?: string): ElementName | null => (sign ? SIGN_ELEMENTS[sign] ?? null : null);
const listColorsOf = (sign?: string) => { const el = elementOf(sign); return el ? LIST_COLORS[el] : LIST_NEUTRAL; };
const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"]; const v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };

/** Every placement gets a house. When the chart data leaves one out, count whole-sign houses from the
 *  Rising sign (the same system the wheel draws). The Ascendant is the 1st; the Midheaven has none. */
function withHouses(list: NatalPlacement[]): NatalPlacement[] {
  const ascSign = SIGNS.indexOf(list.find((p) => p.name === "Ascendant" || p.name === "Rising")?.sign ?? "");
  if (ascSign < 0) return list;
  return list.map((p) => {
    if (p.house || p.name === "MC" || p.name === "Midheaven") return p;
    const i = SIGNS.indexOf(p.sign);
    return i < 0 ? p : { ...p, house: ((i - ascSign + 12) % 12) + 1 };
  });
}

// Kept outside the component so the panel comes back where the user left it.
const panelMemory: { mode: ViewMode; selected: string | null } = { mode: "wheel", selected: null }; // opens on the chart

/* ═══════════════════════════════════════════════════════════════════════════
   THE CHART WHEEL — the 3D wheel, the date drum and the placement note.
   ═══════════════════════════════════════════════════════════════════════════ */
interface PanelData { natal: NatalPlacement[]; aspects: NatalAspect[]; transits: TransitPlanet[] }

type AspectType = "trine" | "sextile" | "conjunction" | "square" | "opposition";

const SIGN_GLYPHS = ["♈", "♉", "♊", "♋", "♌", "♍", "♎", "♏", "♐", "♑", "♒", "♓"].map((g) => g + T);
interface Palette { border: string; glow: string; text: string; bar: string }
const ELEMENT_COLORS: Record<ElementName, Palette> = {
  Fire:  { border: "rgba(249,115,22,.75)", glow: "rgba(239,68,68,.45)",  text: "#FDBA74", bar: "#F97316" },
  Earth: { border: "rgba(52,211,153,.65)", glow: "rgba(16,185,129,.4)",  text: "#6EE7B7", bar: "#34D399" },
  Air:   { border: "rgba(186,230,253,.6)", glow: "rgba(125,211,252,.38)", text: "#BAE6FD", bar: "#7DD3FC" },
  Water: { border: "rgba(96,165,250,.7)",  glow: "rgba(59,130,246,.42)",  text: "#93C5FD", bar: "#60A5FA" },
};
const NEUTRAL: Palette = { border: "rgba(255,255,255,.2)", glow: "rgba(255,255,255,.15)", text: "#CBD5E1", bar: "#94A3B8" };
const ASPECT_STYLE: Record<AspectType, { label: string; glyph: string; color: string; angle: number; orb: number; gist: string }> = {
  trine:       { label: "Trine",       glyph: `△${T}`, color: "#6EE7B7", angle: 120, orb: 7, gist: "an easy flow — natural talent that can be taken for granted" },
  sextile:     { label: "Sextile",     glyph: `⚹${T}`, color: "#A7F3D0", angle: 60,  orb: 5, gist: "an open door — support that rewards a little effort" },
  conjunction: { label: "Conjunction", glyph: `☌${T}`, color: "#FCD34D", angle: 0,   orb: 8, gist: "a fusion — the two act as one, for better and worse" },
  square:      { label: "Square",      glyph: `□${T}`, color: "#FDBA74", angle: 90,  orb: 7, gist: "friction — tension that pushes you to grow" },
  opposition:  { label: "Opposition",  glyph: `☍${T}`, color: "#F87171", angle: 180, orb: 8, gist: "a tug-of-war — two sides asking to be balanced" },
};
const isAspectType = (t: string): t is AspectType => t in ASPECT_STYLE;
const TRANSIT_ORBS: Array<[AspectType, number]> = [["conjunction", 3], ["opposition", 3], ["square", 3], ["trine", 3], ["sextile", 2]];
const WHEEL_POINTS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron", "North Node"];
const CONTACT_POINTS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Ascendant"];
const TOP_CONTACTS = 5;

/* Placement copy. The short note on page 2 is built from three parts: how the planet acts + the sign's style +
   the house's area of life. Swap in your own copy (e.g. chartMeanings) when it's ready. */
const THEME: Record<string, string> = {
  Sun: "Core self", Moon: "Emotions & needs", Ascendant: "How you meet the world", Mercury: "Mind & voice", Venus: "Love & values",
  Mars: "Drive & desire", Jupiter: "Growth & luck", Saturn: "Structure & lessons", Uranus: "Change & freedom", Neptune: "Dreams & intuition",
  Pluto: "Power & rebirth", Chiron: "Wounds & healing", "North Node": "Life direction", MC: "Calling & reputation",
};
const ACTS: Record<string, string> = {
  Sun: "You shine", Moon: "You find comfort", Mercury: "You think and speak", Venus: "You love", Mars: "You go after what you want", Jupiter: "You grow",
  Saturn: "You build, and are tested", Uranus: "You break free", Neptune: "You dream", Pluto: "You transform", Chiron: "You heal, and help others heal",
  "North Node": "You're called to grow", Ascendant: "You meet the world", MC: "You make your mark",
};
const STYLE: Record<string, string> = {
  Aries: "boldly and on instinct", Taurus: "steadily, through the senses", Gemini: "curiously, through words and ideas", Cancer: "protectively, through feeling",
  Leo: "warmly, with heart and pride", Virgo: "carefully, through craft and service", Libra: "gracefully, through balance and partnership",
  Scorpio: "intensely, beneath the surface", Sagittarius: "freely, in search of meaning", Capricorn: "patiently, with quiet ambition",
  Aquarius: "independently, with an eye on the bigger picture", Pisces: "softly, through imagination and empathy",
};
const AREA: Record<number, string> = {
  1: "most visibly in how you meet the world", 2: "mostly around money and self-worth", 3: "mostly in conversation, learning and everyday surroundings",
  4: "mostly at home and among family", 5: "mostly in creativity, romance and play", 6: "mostly in daily work, health and routine",
  7: "mostly through close partnerships", 8: "mostly in intimacy, shared resources and deep change", 9: "mostly through travel, study and belief",
  10: "most visibly in career and public life", 11: "mostly among friends, groups and future hopes", 12: "mostly behind the scenes, in solitude and the unconscious",
};
const RULER: Record<string, string> = {
  Aries: "Mars", Taurus: "Venus", Gemini: "Mercury", Cancer: "the Moon", Leo: "the Sun", Virgo: "Mercury", Libra: "Venus", Scorpio: "Mars",
  Sagittarius: "Jupiter", Capricorn: "Saturn", Aquarius: "Saturn", Pisces: "Jupiter",
};
const TRANSIT_VERB: Record<AspectType, string> = { conjunction: "Meets", opposition: "Opposes", square: "Squares", trine: "Trines", sextile: "Sextiles" };

/* ── Helpers ────────────────────────────────────────────────────────── */
const norm = (l: number) => ((l % 360) + 360) % 360;
const mod = (a: number, n: number) => ((a % n) + n) % n;
const signOf = (l: number) => SIGNS[Math.floor(norm(l) / 30)];
const colorsOf = (sign?: string | null): Palette => (sign && SIGN_ELEMENTS[sign] ? ELEMENT_COLORS[SIGN_ELEMENTS[sign]] : NEUTRAL);
const dn = (n: string) => DISPLAY_NAMES[n] ?? n;
const lerp = (a: number, b: number, m: number) => a + (b - a) * m;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
type V3 = [number, number, number];
const lerp3 = (a: V3, b: V3, m: number): V3 => [lerp(a[0], b[0], m), lerp(a[1], b[1], m), lerp(a[2], b[2], m)];
function parseDegree(value?: string): number | null {
  if (!value) return null;
  const parts = value.match(/\d+(?:\.\d+)?/g);
  if (!parts) return null;
  return parseFloat(parts[0]) + (parts[1] && /°/.test(value) ? parseFloat(parts[1]) / 60 : 0);
}
function toLongitude(sign?: string, degree?: string): number | null {
  const i = sign ? SIGNS.indexOf(sign) : -1;
  const d = parseDegree(degree);
  return i < 0 || d === null ? null : i * 30 + d;
}
function fmtDeg(lon: number): string {
  const w = ((lon % 30) + 30) % 30;
  let d = Math.floor(w), m = Math.round((w - d) * 60);
  if (m === 60) { d += 1; m = 0; }
  return `${d}°${String(m).padStart(2, "0")}′`;
}
function angleBetween(a: number, b: number) { let d = Math.abs(a - b) % 360; if (d > 180) d = 360 - d; return d; }
function spread<P extends { lon: number }>(items: P[], min: number): Array<P & { at: number }> {
  const out = items.map((p) => ({ ...p, at: p.lon }));
  for (let k = 0; k < 80; k++) {
    out.sort((a, b) => a.at - b.at);
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[i], b = out[(i + 1) % out.length];
      const gap = (b.at - a.at + 360) % 360;
      if (out.length > 1 && gap < min) { const push = (min - gap) / 2 + 0.01; a.at -= push; b.at += push; moved = true; }
    }
    out.forEach((it) => { it.at = norm(it.at); });
    if (!moved) break;
  }
  return out;
}

/* ── The chart, worked out once from the data (shared by pages 2 and 3) ── */
interface WheelPoint { name: string; lon: number; rx: boolean }
interface LonAspect { a: WheelPoint; b: WheelPoint; type: AspectType; orb: number }
interface Chart {
  find: (n: string) => NatalPlacement | undefined;
  lonOf: (n: string) => number | null;
  asc: number; mc: number | null; ascSign: number;
  houseOf: (lon: number) => number;
  points: WheelPoint[];
  aspects: LonAspect[];
}
function readChart(natal: NatalPlacement[], rawAspects: NatalAspect[]): Chart {
  const find = (n: string) => natal.find((p) => p.name === n || (n === "MC" && p.name === "Midheaven") || (n === "Ascendant" && p.name === "Rising"));
  const lonOf = (n: string) => { const p = find(n); return p ? toLongitude(p.sign, p.degree) : null; };
  const asc = lonOf("Ascendant") ?? 0;
  const ascSign = Math.floor(norm(asc) / 30);
  const houseOf = (lon: number) => ((Math.floor(norm(lon) / 30) - ascSign + 12) % 12) + 1; // whole sign
  const points: WheelPoint[] = WHEEL_POINTS.flatMap((n) => { const p = find(n); const lon = lonOf(n); return p && lon !== null ? [{ name: n, lon, rx: !!p.isRetrograde }] : []; });
  const byName = (n: string) => points.find((p) => p.name === n);
  // The chart's own aspects; worked out here only if the chart has none.
  const aspects: LonAspect[] = rawAspects.flatMap((x) => {
    const type = x.type?.toLowerCase(); const a = byName(x.planetA), b = byName(x.planetB);
    return type && isAspectType(type) && a && b ? [{ a, b, type, orb: x.orbDegrees }] : [];
  });
  if (!aspects.length) {
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
      const d = angleBetween(points[i].lon, points[j].lon);
      for (const type of Object.keys(ASPECT_STYLE) as AspectType[]) {
        const o = Math.abs(d - ASPECT_STYLE[type].angle);
        if (o <= ASPECT_STYLE[type].orb) { aspects.push({ a: points[i], b: points[j], type, orb: o }); break; }
      }
    }
  }
  return { find, lonOf, asc, mc: lonOf("MC"), ascSign, houseOf, points, aspects };
}

// The wheel's own state, kept outside React so it comes back where the user left it.
const wheelMemory: {
  selected: string | null;
  picked: { y: number; m: number; d: number } | null; // null = today
  introDone: boolean;
} = { selected: null, picked: null, introDone: false };

/* ═══════════════════════════════════════════════════════════════════════
   ENGINE — the 3D wheel, the date drum and the placement note.
   ═══════════════════════════════════════════════════════════════════════ */
interface ChartEls {
  stage: HTMLDivElement; scaler: HTMLDivElement; wheel: HTMLDivElement; note: HTMLDivElement;
  picker: HTMLDivElement; colM: HTMLDivElement; colD: HTMLDivElement; colY: HTMLDivElement; reset: HTMLButtonElement;
}
interface ChartEngine { setActive: (on: boolean) => void; destroy: () => void }
interface Pin { name: string; stem: HTMLDivElement; bb: HTMLDivElement }
type LayerName = "core" | "planet" | "house" | "zodiac" | "transit";
interface Contact { transit: WheelPoint; natal: { name: string; lon: number }; type: AspectType; orb: number }
interface Scene {
  wheel: HTMLDivElement;
  layers: Record<"base" | LayerName, HTMLDivElement>;
  walls: Array<{ el: HTMLDivElement; lo: LayerName | "base"; hi: LayerName; t: number }>;
  slabs: Array<{ el: HTMLDivElement; k: number }>;
  pins: Pin[]; tpins: Pin[];
  contacts: Array<{ el: HTMLDivElement; c: Contact | null }>;
  angles: Array<{ lon: number; bb: HTMLDivElement }>;
  aspEls: Element[];
}
interface Geo { z: Record<LayerName, number>; natal: Record<string, { base: V3; top: V3 }>; transit: Record<string, { base: V3; top: V3 }> }

// Geometry: a 480×480 world, the same radii as the classic wheel.
const C = 240, R0 = 160, R1 = 133, R2 = 113, R3 = 62, RG = 184, RT = 214, RM = (RG + RT) / 2;
const lv = (g: number): Record<LayerName, number> => ({ core: 0.35 * g, planet: g, house: 1.7 * g, zodiac: 2.45 * g, transit: 3.9 * g });
type Mode = "flat" | "depth";
// "flat" is only the first frame of the intro; "depth" is the view: tipped back, rings lifted just enough to separate.
const MODES: Record<Mode, { z: Record<LayerName, number>; stem: number; tstem: number; bob: number; tilt: number }> = {
  flat:  { z: lv(0),  stem: 0,  tstem: 0, bob: 0,   tilt: 0 },
  depth: { z: lv(12), stem: 14, tstem: 6, bob: 1.2, tilt: 30 },
};
const TIER_INSET = [23, 46], TIER_LIFT = [0, 7]; // crowded planets: inner row sits further in, and a little higher
/* PROTOTYPE MOTION: today's sky is moved to the picked date at each planet's average daily speed (°/day);
   retrograde planets run backwards at about half speed. Good for days to weeks, drifts over months.
   For real positions, replace skyAt() with day-by-day transits from /api/chart-calculate. */
const SPEED: Record<string, number> = { Sun: 0.9856, Moon: 13.176, Mercury: 1.38, Venus: 1.2, Mars: 0.524, Jupiter: 0.083, Saturn: 0.0335, Uranus: 0.0117, Neptune: 0.006, Pluto: 0.004, Chiron: 0.02, "North Node": -0.053 };
const NOTE_BAND = 150, WHEEL_H = 462, WHEEL_W = 512; // tallest note; wheel incl. its MC/IC and AC/DC labels
const ROW = 28, STEP_DEG = 24, IDLE_MS = 2600;

function createChartEngine(data: PanelData, chart: Chart, els: ChartEls, opts: { uid: string; reduce: boolean; tilt?: number; onSelect: (n: string | null) => void }): ChartEngine {
  const { uid, reduce } = opts;
  const TILT = opts.tilt ?? MODES.depth.tilt; // 0 = facing you straight on
  const wheelH = lerp(WHEEL_W, WHEEL_H, Math.min(1, TILT / 30)); // a flat wheel is as tall as it is wide
  const { asc, mc, ascSign, houseOf, points, aspects } = chart;
  const ac = new AbortController(); // every listener below is removed by destroy()
  const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, type: K, fn: (e: HTMLElementEventMap[K]) => void, o: AddEventListenerOptions = {}) =>
    el.addEventListener(type, fn as EventListener, { ...o, signal: ac.signal });

  /* ── Today's sky, and the sky on any picked day ── */
  const transitsToday: WheelPoint[] = data.transits.flatMap((t) => { const lon = toLongitude(t.sign, t.degree); return lon === null ? [] : [{ name: t.name, lon, rx: !!t.isRetrograde }]; });
  const skyAt = (day: number): WheelPoint[] => transitsToday.map((t) => {
    const v = SPEED[t.name] ?? 0, dir = t.rx && t.name !== "North Node" ? -0.5 : 1;
    return { ...t, lon: norm(t.lon + v * dir * day) };
  });
  const targets = CONTACT_POINTS.flatMap((n) => { const lon = chart.lonOf(n); return lon === null ? [] : [{ name: n, lon }]; });
  const tightContacts = (sky: WheelPoint[]): Contact[] => {
    const out: Contact[] = [];
    sky.filter((t) => t.name !== "Moon" && !t.name.includes("Node")).forEach((t) => targets.forEach((n) => {
      const d = angleBetween(t.lon, n.lon);
      for (const [type, orb] of TRANSIT_ORBS) {
        const o = Math.abs(d - ASPECT_STYLE[type].angle);
        if (o <= orb) { out.push({ transit: t, natal: n, type, orb: o }); break; }
      }
    }));
    return out.sort((x, y) => x.orb - y.orb);
  };
  let day = 0, transits = transitsToday, contacts = tightContacts(transits), topContacts = contacts.slice(0, TOP_CONTACTS);
  const hitColor = (n: string) => { const c = topContacts.find((h) => h.transit.name === n); return c ? ASPECT_STYLE[c.type].color : null; };

  // Crowded planets alternate between two rows.
  const natalSpread = (() => {
    const out = spread(points, 12.5).sort((a, b) => a.at - b.at).map((p) => ({ ...p, tier: 0 }));
    out.forEach((p, i) => {
      if (i === 0 || out.length < 2) return;
      const prev = out[i - 1];
      p.tier = (p.at - prev.at + 360) % 360 < 21 && prev.tier === 0 ? 1 : 0;
    });
    return out;
  })();
  let transitSpread = spread(transits, 10);
  const lifts: Record<string, { v: number; to: number }> = Object.fromEntries(points.map((p) => [p.name, { v: 0, to: 0 }]));

  const th = (lon: number) => ((180 + (lon - asc)) * Math.PI) / 180;
  const P = (lon: number, r: number): [number, number] => [C + r * Math.cos(th(lon)), C - r * Math.sin(th(lon))];
  const f = (n: number) => n.toFixed(2);

  function geom(mode: Mode, t: number): Geo {
    const M = MODES[mode], bob = Math.sin(t / 1500) * M.bob;
    const z = { ...M.z, transit: M.z.transit + bob };
    const natal: Geo["natal"] = {}, transit: Geo["transit"] = {};
    natalSpread.forEach((p) => {
      const lift = M.stem > 0 ? lifts[p.name].v : 0, rise = M.stem > 0 ? TIER_LIFT[p.tier] : 0;
      const [bx, by] = P(p.lon, R2 - 6), [tx, ty] = P(p.at, R2 - TIER_INSET[p.tier]);
      natal[p.name] = { base: [bx, by, z.planet], top: [tx, ty, z.planet + M.stem + rise + lift] };
    });
    transitSpread.forEach((p) => {
      const [bx, by] = P(p.lon, RG + 4), [tx, ty] = P(p.at, RM + 2);
      transit[p.name] = { base: [bx, by, z.transit], top: [tx, ty, z.transit + M.tstem] };
    });
    return { z, natal, transit };
  }
  function blend(A: Geo, B: Geo, m: number): Geo {
    if (m >= 1) return B;
    const z = {} as Record<LayerName, number>;
    (Object.keys(A.z) as LayerName[]).forEach((k) => { z[k] = lerp(A.z[k], B.z[k], m); });
    const natal: Geo["natal"] = {}, transit: Geo["transit"] = {};
    for (const k in A.natal) natal[k] = { base: lerp3(A.natal[k].base, B.natal[k].base, m), top: lerp3(A.natal[k].top, B.natal[k].top, m) };
    for (const k in B.transit) transit[k] = A.transit[k] ? { base: lerp3(A.transit[k].base, B.transit[k].base, m), top: lerp3(A.transit[k].top, B.transit[k].top, m) } : B.transit[k];
    return { z, natal, transit };
  }

  /* ── SVG layers ── */
  const svgOpen = (extra = "") => `<svg viewBox="0 0 480 480" width="480" height="480" xmlns="http://www.w3.org/2000/svg">${extra}`;
  const annulus = (ro: number, ri: number) =>
    `M ${C - ro} ${C} A ${ro} ${ro} 0 1 0 ${C + ro} ${C} A ${ro} ${ro} 0 1 0 ${C - ro} ${C} Z M ${C - ri} ${C} A ${ri} ${ri} 0 1 1 ${C + ri} ${C} A ${ri} ${ri} 0 1 1 ${C - ri} ${C} Z`;
  const SVG = {
    base: (() => {
      let s = svgOpen(`<defs><radialGradient id="${uid}plate"><stop offset="0%" stop-color="#0E1532"/><stop offset="100%" stop-color="#060918"/></radialGradient></defs>`);
      s += `<circle cx="${C}" cy="${C}" r="${R0 + 3}" fill="url(#${uid}plate)" stroke="rgba(255,255,255,.14)"/>`;
      const axis = (lon: number, strong: boolean) => {
        const [x0, y0] = P(lon, RT + 2), [x1, y1] = P(lon + 180, RT + 2);
        s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="rgba(241,214,148,${strong ? 0.45 : 0.25})" stroke-width="${strong ? 1.2 : 0.9}" ${strong ? "" : 'stroke-dasharray="3 3"'}/>`;
      };
      if (mc !== null) axis(mc, false);
      axis(asc, true);
      return s + "</svg>";
    })(),
    core: (() => {
      let s = svgOpen(`<defs><radialGradient id="${uid}core"><stop offset="0%" stop-color="rgba(241,214,148,.22)"/><stop offset="60%" stop-color="rgba(110,90,200,.06)"/><stop offset="100%" stop-color="rgba(0,0,0,0)"/></radialGradient></defs>`);
      s += `<circle cx="${C}" cy="${C}" r="${R3}" fill="rgba(3,5,16,.72)" stroke="rgba(255,255,255,.12)"/><circle cx="${C}" cy="${C}" r="${R3 - 2}" fill="url(#${uid}core)"/>`;
      aspects.forEach(({ a, b, type }, i) => {
        const st = ASPECT_STYLE[type];
        if (st.angle === 0) {
          const [m0, n0] = P(a.lon, R3 - 4), [m1, n1] = P(b.lon, R3 - 4);
          s += `<path class="asp" data-i="${i}" d="M ${f(m0)} ${f(n0)} A ${R3 - 4} ${R3 - 4} 0 0 ${(b.lon - a.lon + 360) % 360 < 180 ? 0 : 1} ${f(m1)} ${f(n1)}" fill="none" stroke="${st.color}" stroke-width="2.2" stroke-linecap="round" stroke-opacity=".85"/>`;
        } else {
          const [x0, y0] = P(a.lon, R3), [x1, y1] = P(b.lon, R3);
          s += `<line class="asp" data-i="${i}" x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="${st.color}" stroke-opacity=".6" stroke-width="1"/>`;
        }
      });
      return s + "</svg>";
    })(),
    planet: (() => {
      let s = svgOpen() + `<path d="${annulus(R2, R3)}" fill-rule="evenodd" fill="rgba(12,18,44,.62)" stroke="rgba(255,255,255,.10)"/>`;
      points.forEach((p) => {
        const e = colorsOf(signOf(p.lon)), [x0, y0] = P(p.lon, R2), [x1, y1] = P(p.lon, R2 - 6);
        s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="${e.text}" stroke-width="1.3"/><circle cx="${f(x1)}" cy="${f(y1)}" r="1.8" fill="${e.text}"/>`;
      });
      return s + "</svg>";
    })(),
    house: (() => {
      let s = svgOpen() + `<path d="${annulus(R1, R2)}" fill-rule="evenodd" fill="rgba(16,24,58,.55)" stroke="rgba(255,255,255,.10)"/>`;
      for (let i = 0; i < 12; i++) {
        const a = i * 30, [x0, y0] = P(a, R1), [x1, y1] = P(a, R2), [hx, hy] = P(a + 15, (R1 + R2) / 2);
        s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="rgba(255,255,255,.08)"/>`;
        s += `<text x="${f(hx)}" y="${f(hy)}" fill="${i === ascSign ? "#F1D694" : "#64748B"}" font-size="8.5" text-anchor="middle" dominant-baseline="central" font-family="var(--font-sans, Inter, sans-serif)">${((i - ascSign + 12) % 12) + 1}</text>`;
      }
      for (let d = 0; d < 360; d += 5) {
        const [x0, y0] = P(d, R1), [x1, y1] = P(d, R1 - (d % 10 === 0 ? 4 : 2.5));
        s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="rgba(255,255,255,.2)" stroke-width=".8"/>`;
      }
      return s + "</svg>";
    })(),
    zodiac: (() => {
      let s = svgOpen();
      for (let i = 0; i < 12; i++) {
        const e = ELEMENT_COLORS[SIGN_ELEMENTS[SIGNS[i]]], a = i * 30, b = a + 30;
        const [ox0, oy0] = P(a, R0), [ox1, oy1] = P(b, R0), [ix1, iy1] = P(b, R1), [ix0, iy0] = P(a, R1), [gx, gy] = P(a + 15, (R0 + R1) / 2);
        s += `<path d="M ${f(ox0)} ${f(oy0)} A ${R0} ${R0} 0 0 0 ${f(ox1)} ${f(oy1)} L ${f(ix1)} ${f(iy1)} A ${R1} ${R1} 0 0 1 ${f(ix0)} ${f(iy0)} Z" fill="${e.bar}" fill-opacity="${i === ascSign ? 0.24 : 0.1}" stroke="rgba(6,9,24,.9)" stroke-width="1"/>`;
        s += `<text x="${f(gx)}" y="${f(gy)}" fill="${e.text}" font-size="15" text-anchor="middle" dominant-baseline="central" style="filter:drop-shadow(0 0 4px ${e.glow})">${SIGN_GLYPHS[i]}</text>`;
      }
      return s + `<circle cx="${C}" cy="${C}" r="${R0}" fill="none" stroke="rgba(241,214,148,.35)"/><circle cx="${C}" cy="${C}" r="${R1}" fill="none" stroke="rgba(255,255,255,.16)"/></svg>`;
    })(),
    transit: (() => {
      let s = svgOpen() + `<path d="${annulus(RT, RG)}" fill-rule="evenodd" fill="rgba(241,214,148,.035)" stroke="rgba(241,214,148,.22)"/>`;
      for (let i = 0; i < 12; i++) { const [x0, y0] = P(i * 30, RG), [x1, y1] = P(i * 30, RG + 3); s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="rgba(255,255,255,.18)"/>`; }
      return s + "</svg>";
    })(),
  };

  /* ── Scene ── */
  let suppressClick = false;
  let selected: string | null = wheelMemory.selected && points.some((p) => p.name === wheelMemory.selected) ? wheelMemory.selected : null;
  let selectedTransit: string | null = null;

  const wheel = els.wheel;
  wheel.innerHTML = "";
  const add = (cls: string, html = "") => { const d = document.createElement("div"); d.className = cls; if (html) d.innerHTML = html; wheel.appendChild(d); return d; };
  const ring = (cls: string, r: number, border: string) => {
    const d = add(`ring ${cls}`);
    d.style.cssText = `left:${C - r}px;top:${C - r}px;width:${2 * r}px;height:${2 * r}px;border:1px solid ${border}`;
    return d;
  };
  const line3d = (cls: string) => add(`ln ${cls}`, "<i></i><i></i>");
  const billboard = (cls: string, onClick?: () => void) => {
    const d = add(`bb ${cls}`);
    if (onClick) on(d, "click", (e) => { e.stopPropagation(); if (!suppressClick) onClick(); });
    return d;
  };
  const token = (glyph: string) => { const t = document.createElement("div"); t.className = "tok"; t.textContent = glyph; return t; };

  add("shadow");
  const layers = { base: add("layer", SVG.base) } as Scene["layers"];
  const walls: Scene["walls"] = [];
  const wall = (r: number, lo: LayerName | "base", hi: LayerName, n: number, rgb: string, a0: number, a1: number) => {
    for (let k = 0; k < n; k++) { const t = k / (n - 1); walls.push({ el: ring("wall", r, `rgba(${rgb},${(a0 + (a1 - a0) * t).toFixed(3)})`), lo, hi, t }); }
  };
  wall(R0, "base", "zodiac", 12, "147,197,253", 0.03, 0.16);
  wall(R1, "house", "zodiac", 5, "241,214,148", 0.04, 0.14);
  wall(R2, "planet", "house", 5, "147,197,253", 0.04, 0.12);
  wall(R3, "core", "planet", 5, "147,197,253", 0.05, 0.14);
  layers.core = add("layer", SVG.core);
  layers.planet = add("layer", SVG.planet);
  layers.house = add("layer", SVG.house);
  const slabs: Scene["slabs"] = [];
  for (let k = 5; k >= 1; k--) {
    slabs.push({ el: ring("slab", R0, `rgba(241,214,148,${0.05 + 0.02 * (5 - k)})`), k });
    slabs.push({ el: ring("slab", R1, `rgba(241,214,148,${0.04 + 0.015 * (5 - k)})`), k });
  }
  layers.zodiac = add("layer", SVG.zodiac);
  layers.transit = add("layer", SVG.transit);

  const pins: Pin[] = natalSpread.map((p) => {
    const e = colorsOf(signOf(p.lon));
    const stem = line3d("stem"); stem.style.color = e.text; stem.style.opacity = ".55";
    const bb = billboard("natal", () => selectNatal(p.name));
    const tok = token(GLYPHS[p.name] ?? "•");
    tok.style.setProperty("--el", e.border); tok.style.setProperty("--glow", e.glow); tok.style.setProperty("--tx", e.text);
    const house = chart.find(p.name)?.house ?? houseOf(p.lon);
    const d = document.createElement("div"); d.className = "d"; d.textContent = `${fmtDeg(p.lon)}${p.rx ? "℞" : ""} · ${ordinal(house)}`; // degree and house
    bb.append(tok, d);
    bb.setAttribute("role", "button"); bb.setAttribute("aria-label", `${dn(p.name)} in ${signOf(p.lon)}`);
    return { name: p.name, stem, bb };
  });
  const tpins: Pin[] = transitSpread.map((p) => {
    const stem = line3d(`stem${p.name === "Moon" ? " moon" : ""}`);
    const bb = billboard("tr", () => selectTransit(p.name));
    bb.dataset.name = p.name;
    bb.appendChild(token(GLYPHS[p.name] ?? "•"));
    bb.setAttribute("role", "button"); bb.setAttribute("aria-label", `${p.name} in today's sky`);
    return { name: p.name, stem, bb };
  });
  const contactPool = Array.from({ length: TOP_CONTACTS }, () => ({ el: line3d("contact off"), c: null as Contact | null }));
  const angleDefs: Array<[number, string]> = [[asc, "AC"], [asc + 180, "DC"], ...(mc !== null ? ([[mc, "MC"], [mc + 180, "IC"]] as Array<[number, string]>) : [])];
  const angles = angleDefs.map(([lon, lab]) => {
    const bb = billboard("ang");
    const b = document.createElement("b"); b.textContent = lab;
    const d = document.createElement("div"); d.className = "d"; d.textContent = fmtDeg(norm(lon));
    bb.append(b, d);
    return { lon, bb };
  });
  const S: Scene = { wheel, layers, walls, slabs, pins, tpins, contacts: contactPool, angles, aspEls: Array.from(layers.core.querySelectorAll(".asp")) };

  function setLine(el: HTMLDivElement, a: V3, b: V3) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], h = Math.hypot(dx, dy), L = Math.hypot(h, dz) || 0.001;
    el.style.width = `${L}px`;
    el.style.transform = `translate3d(${a[0]}px,${a[1]}px,${a[2]}px) rotateZ(${(Math.atan2(dy, dx) * 180) / Math.PI}deg) rotateY(${(-Math.atan2(dz, h) * 180) / Math.PI}deg)`;
  }
  function applyScene(G: Geo, tilt: number) {
    S.wheel.style.transform = `rotateX(${tilt}deg)`;
    const face = `rotateX(${-tilt}deg) translate(-50%,-50%)`;
    const place = (bb: HTMLDivElement, p: V3, dz: number) => { bb.style.transform = `translate3d(${p[0]}px,${p[1]}px,${p[2] + dz}px) ${face}`; };
    const zOf = (n: LayerName | "base") => (n === "base" ? 0 : G.z[n]);
    (["core", "planet", "house", "zodiac", "transit"] as LayerName[]).forEach((k) => { S.layers[k].style.transform = `translateZ(${G.z[k]}px)`; });
    S.walls.forEach((w) => { w.el.style.transform = `translateZ(${lerp(zOf(w.lo), zOf(w.hi), w.t)}px)`; });
    S.slabs.forEach((s) => { s.el.style.transform = `translateZ(${G.z.zodiac - s.k * 1.6}px)`; });
    S.pins.forEach((p) => { const g = G.natal[p.name]; setLine(p.stem, g.base, g.top); place(p.bb, g.top, 10); });
    S.tpins.forEach((p) => { const g = G.transit[p.name]; if (!g) return; setLine(p.stem, g.base, g.top); place(p.bb, g.top, 9); });
    S.contacts.forEach(({ el, c }) => {
      if (!c) return;
      const from = G.transit[c.transit.name]?.top, nat = G.natal[c.natal.name];
      if (!from) return;
      const to: V3 = nat ? nat.top : ([...P(c.natal.lon, R1 + 4), G.z.zodiac] as V3);
      setLine(el, [from[0], from[1], from[2] + 4], [to[0], to[1], to[2] + 6]);
    });
    S.angles.forEach((a) => place(a.bb, [...P(a.lon, RT + 16), G.z.zodiac] as V3, 4));
  }

  /* ── Selection, and the note at the top ── */
  function selectNatal(n: string) { selectedTransit = null; selected = selected === n ? null : n; wheelMemory.selected = selected; opts.onSelect(selected); applyIso(); }
  function selectTransit(n: string) { selected = null; wheelMemory.selected = null; opts.onSelect(null); selectedTransit = selectedTransit === n ? null : n; applyIso(); }
  function clearSel() { selected = null; selectedTransit = null; wheelMemory.selected = null; opts.onSelect(null); applyIso(); }

  function applyIso() {
    const isolating = !!(selected || selectedTransit);
    const related = new Set<string>();
    if (selected) { related.add(selected); aspects.forEach(({ a, b }) => { if (a.name === selected) related.add(b.name); if (b.name === selected) related.add(a.name); }); }
    if (selectedTransit) contacts.filter((x) => x.transit.name === selectedTransit).forEach((x) => related.add(x.natal.name));
    const aspOn = (a: LonAspect) => !!selected && (a.a.name === selected || a.b.name === selected);
    points.forEach((p) => { lifts[p.name].to = p.name === selected ? 22 : isolating && related.has(p.name) ? 9 : 0; });
    S.aspEls.forEach((el) => {
      const a = aspects[Number((el as SVGElement).dataset.i)], hot = aspOn(a);
      el.classList.toggle("dim", isolating && !hot);
      if (el.tagName === "line") { el.setAttribute("stroke-width", hot ? "1.8" : "1"); el.setAttribute("stroke-opacity", hot ? ".95" : ".6"); }
    });
    S.pins.forEach((p) => {
      const lit = !isolating || related.has(p.name);
      p.bb.classList.toggle("dim", !lit); p.stem.classList.toggle("dim", !lit);
      p.bb.classList.toggle("sel", p.name === selected); p.bb.classList.toggle("rel", !!selected && related.has(p.name));
    });
    S.tpins.forEach((p) => { const lit = !selectedTransit || p.name === selectedTransit; p.bb.classList.toggle("dim", !lit); p.stem.classList.toggle("dim", !lit); p.bb.classList.toggle("sel", p.name === selectedTransit); });
    S.contacts.forEach(({ el, c }) => el.classList.toggle("dim", !!c && isolating && !(c.transit.name === selectedTransit || c.natal.name === selected)));
    renderNote();
  }

  let noteKey = "";
  const NOW = new Date(), DAY_MS = 864e5;
  function renderNote() {
    const glyph = (n: string, color: string) => `<span class="g" style="color:${color}">${GLYPHS[n] ?? "•"}</span>`;
    const aspLine = (items: Array<{ type: AspectType; label: string; orb: number }>) =>
      items.length ? `<div class="asp-line">${items.map((x) => `<span style="color:${ASPECT_STYLE[x.type].color}">${ASPECT_STYLE[x.type].glyph}</span> ${esc(x.label)} <em>${fmtDeg(x.orb)}</em>`).join(" &nbsp;·&nbsp; ")}</div>` : "";
    let key = "", html = "";
    if (selected) {
      const p = points.find((x) => x.name === selected)!, sign = signOf(p.lon), h = chart.find(selected)?.house ?? houseOf(p.lon), c = colorsOf(sign);
      key = `n|${selected}`;
      html = `<div class="eyebrow">${esc(dn(selected))}${THEME[selected] ? ` · ${THEME[selected]}` : ""}</div>`
        + `<div class="title">${glyph(selected, c.text)}<span class="sign" style="color:${c.text}">${sign}</span></div>`
        + `<div class="sub">${fmtDeg(p.lon)}${p.rx ? " ℞" : ""} · ${ordinal(h)} house · ruled by ${RULER[sign]}</div>`
        + (ACTS[selected] ? `<div class="body">${ACTS[selected]} ${STYLE[sign]}, ${AREA[h]}.</div>` : "")
        + aspLine(aspects.filter(({ a, b }) => a.name === selected || b.name === selected).map(({ a, b, type, orb }) => ({ type, label: dn(a.name === selected ? b.name : a.name), orb })));
    } else if (selectedTransit) {
      const t = transits.find((x) => x.name === selectedTransit);
      if (t) {
        const sign = signOf(t.lon), mine = contacts.filter((x) => x.transit.name === selectedTransit);
        const when = Math.abs(day) < 0.5 ? "Today" : new Date(NOW.getTime() + day * DAY_MS).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
        key = `t|${selectedTransit}`;
        html = `<div class="eyebrow">${esc(dn(selectedTransit))} · ${when}</div>`
          + `<div class="title">${glyph(selectedTransit, hitColor(selectedTransit) ?? "#E2E8F0")}<span class="sign">${sign}</span></div>`
          + `<div class="sub">${fmtDeg(t.lon)}${t.rx ? " ℞" : ""} · passing your ${ordinal(houseOf(t.lon))} house</div>`
          + `<div class="body">${mine.length
            ? mine.slice(0, 2).map((x, i) => `${i ? TRANSIT_VERB[x.type].toLowerCase() : TRANSIT_VERB[x.type]} your ${esc(dn(x.natal.name))}`).join(" and ") + "."
            : "No tight contact with your chart on this day."}</div>`
          + aspLine(mine.map((x) => ({ type: x.type, label: dn(x.natal.name), orb: x.orb })));
      }
    }
    if (!html) { els.note.classList.remove("on"); noteKey = ""; return; }
    els.note.innerHTML = html;
    if (key !== noteKey) { els.note.classList.remove("on"); void els.note.offsetWidth; noteKey = key; } // a new placement: replay the rise-in
    els.note.classList.add("on");
  }

  /* ── Moving the sky to a day ── */
  function setDay(d: number) {
    day = d;
    transits = skyAt(day);
    transitSpread = spread(transits, 10);
    contacts = tightContacts(transits);
    topContacts = contacts.slice(0, TOP_CONTACTS);
    S.contacts.forEach((slot, i) => {
      slot.c = topContacts[i] ?? null;
      slot.el.classList.toggle("off", !slot.c);
      if (slot.c) slot.el.style.color = ASPECT_STYLE[slot.c.type].color;
    });
    S.tpins.forEach((p) => {
      const hc = hitColor(p.name);
      p.bb.classList.toggle("hit", !!hc);
      if (hc) p.bb.style.setProperty("--hit", hc); else p.bb.style.removeProperty("--hit");
      p.stem.style.color = hc ?? "rgba(226,232,240,.4)";
    });
    applyIso();
  }

  /* ── Intro: the flat wheel tips back into depth (first visit only) ── */
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const MORPH_MS = reduce ? 1 : 1100;
  const firstRun = !wheelMemory.introDone && !reduce;
  let mix = firstRun ? 0 : 1, mixT0 = 0;
  let introTimer: number | undefined, introStarted = !firstRun;
  if (!firstRun) wheelMemory.introDone = true;
  // The tip-back plays the first time page 2 is actually on screen.
  const scheduleIntro = () => {
    if (introStarted || introTimer !== undefined) return;
    introTimer = window.setTimeout(() => { wheelMemory.introDone = true; introStarted = true; mixT0 = performance.now(); }, 300);
  };

  /* ── Fit: centre the wheel on the screen, clear of the note and the date ── */
  // Measured from layout sizes (offset*), not on-screen boxes, so an entrance animation that tilts or scales
  // the page can't fool it into the wrong size.
  const fit = () => {
    const W = els.stage.clientWidth, H = els.stage.clientHeight;
    if (!W || !H) return;
    const noteBand = els.note.offsetTop + NOTE_BAND;
    const dateBand = H - els.picker.offsetTop + 22;
    const kCentred = Math.min(W / WHEEL_W, (H - 2 * Math.max(noteBand, dateBand)) / wheelH);
    const kGap = Math.min(W / WHEEL_W, (H - noteBand - dateBand) / wheelH);
    const centred = kCentred >= kGap * 0.85; // very short screens (iPhone SE in Safari) centre in the gap instead
    els.scaler.style.top = centred ? "50%" : `${noteBand + (H - noteBand - dateBand) / 2}px`;
    els.scaler.style.transform = `scale(${Math.max(0.4, centred ? kCentred : kGap)})`;
  };
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
  ro?.observe(els.stage);

  /* ── Taps: a swipe is never a tap (it belongs to a pager) ── */
  let pressing = false, sx = 0, sy = 0;
  on(els.stage, "pointerdown", (e) => { pressing = true; suppressClick = false; sx = e.clientX; sy = e.clientY; });
  on(window, "pointermove", (e) => { if (pressing && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) suppressClick = true; });
  on(window, "pointerup", () => { pressing = false; });
  on(window, "pointercancel", () => { pressing = false; });
  on(els.stage, "click", () => { if (!suppressClick) clearSel(); });

  /* ── Date drum: month · day · year ── */
  const YEAR0 = NOW.getFullYear() - 2, YEARS = 8; // two years back, five ahead
  const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: "long" }));
  const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
  const range = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
  interface Col {
    labels: string[]; items: HTMLDivElement[]; pos: number; target: number | null; vel: number;
    drag: { y: number; pos: number; ly: number; lt: number; moved: boolean } | null;
    setLabels: (l: string[]) => void; value: () => number; glide: (i: number) => void; glideToValue: (v: number) => void; step: (dt: number) => void;
  }
  function makeCol(el: HTMLDivElement, labels: string[], start: number, loop: boolean): Col {
    const SPAN = 5;
    el.textContent = "";
    const c: Col = {
      labels: [], items: [], pos: start, target: null, vel: 0, drag: null,
      setLabels: () => {}, value: () => 0, glide: () => {}, glideToValue: () => {}, step: () => {},
    };
    const n = () => c.labels.length;
    const clamp = (i: number) => (loop ? i : Math.max(0, Math.min(n() - 1, i)));
    c.value = () => mod(Math.round(c.target ?? c.pos), n() || 1);
    c.setLabels = (list) => {
      const keep = c.labels.length ? c.value() : start;
      c.labels = list;
      if (!c.items.length) {
        c.items = Array.from({ length: loop ? SPAN * 2 + 1 : list.length }, () => { const d = document.createElement("div"); d.className = "it"; el.appendChild(d); return d; });
      }
      if (!loop) c.items.forEach((d, i) => { d.textContent = list[i]; });
      // month length changed (28–31): keep the same day, or the last day if it no longer exists
      const want = Math.min(keep, n() - 1), shift = want - mod(Math.round(c.target ?? c.pos), n());
      if (shift) { c.pos += shift; if (c.target !== null) c.target += shift; }
    };
    c.glide = (i) => { c.target = clamp(i); };
    c.glideToValue = (v) => {
      const cur = Math.round(c.target ?? c.pos);
      let d = v - mod(cur, n());
      if (loop && Math.abs(d) > n() / 2) d -= Math.sign(d) * n();
      c.glide(cur + d);
    };
    c.setLabels(labels);
    on(el, "pointerdown", (e) => {
      e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("on"); wake();
      c.drag = { y: e.clientY, pos: c.pos, ly: e.clientY, lt: performance.now(), moved: false }; c.target = null; c.vel = 0;
      wheel.classList.add("scrubbing");
    });
    on(el, "pointermove", (e) => {
      const g = c.drag; if (!g) return;
      if (Math.abs(e.clientY - g.y) > 4) g.moved = true;
      const max = n() - 1, p = g.pos - (e.clientY - g.y) / ROW;
      c.pos = loop ? p : p < 0 ? p * 0.3 : p > max ? max + (p - max) * 0.3 : p; // soft resistance at the ends
      const now = performance.now();
      c.vel = ((-(e.clientY - g.ly) / ROW) / Math.max(1, now - g.lt)) * 1000; g.ly = e.clientY; g.lt = now;
    });
    const end = (e: PointerEvent) => {
      const g = c.drag; if (!g) return;
      c.drag = null; el.classList.remove("on"); wheel.classList.remove("scrubbing"); wake();
      if (!g.moved) { const r = el.getBoundingClientRect(); c.glide(Math.round(c.pos + (e.clientY - (r.top + r.height / 2)) / ROW)); return; } // tap a row
      c.glide(Math.round(c.pos + c.vel * 0.22)); // a flick carries on, then settles
    };
    on(el, "pointerup", end); on(el, "pointercancel", end);
    on(el, "keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); wake(); c.glide(Math.round(c.target ?? c.pos) + 1); }
      if (e.key === "ArrowUp") { e.preventDefault(); wake(); c.glide(Math.round(c.target ?? c.pos) - 1); }
    });
    const place = (it: HTMLDivElement, i: number) => { // the drum: rows tilt away and fade as they roll off the band
      const a = (i - c.pos) * STEP_DEG;
      if (Math.abs(a) > 84) { it.style.visibility = "hidden"; return; }
      it.style.visibility = "";
      const rad = (a * Math.PI) / 180, isMid = i === Math.round(c.pos);
      it.style.transform = `translateY(${Math.sin(rad) * ROW * 2.5}px) rotateX(${-a}deg) scale(${0.92 + 0.08 * Math.cos(rad)})`;
      it.style.setProperty("--o", String(Math.max(0, Math.cos(rad) ** 2.2) * (isMid ? 1 : 0.55)));
      it.classList.toggle("mid", isMid);
    };
    c.step = (dt) => {
      if (!c.drag && c.target !== null) {
        const d = c.target - c.pos;
        c.pos = Math.abs(d) < 0.002 ? c.target : c.pos + d * Math.min(1, dt * 10);
        if (c.pos === c.target) c.target = null;
      }
      if (loop) {
        const base = Math.round(c.pos);
        c.items.forEach((it, k) => { const i = base + k - SPAN; it.textContent = c.labels[mod(i, n())]; place(it, i); });
      } else c.items.forEach((it, i) => place(it, i));
    };
    return c;
  }
  const start = wheelMemory.picked ?? { y: NOW.getFullYear(), m: NOW.getMonth(), d: NOW.getDate() };
  const colM = makeCol(els.colM, MONTHS, start.m, true);
  const colY = makeCol(els.colY, Array.from({ length: YEARS }, (_, i) => String(YEAR0 + i)), Math.max(0, Math.min(YEARS - 1, start.y - YEAR0)), false);
  const colD = makeCol(els.colD, range(daysIn(start.y, start.m)), start.d - 1, true);
  const COLS = [colM, colD, colY];
  const pickedOffset = () => {
    const y = YEAR0 + colY.value(), m = colM.value(), n = daysIn(y, m);
    if (colD.labels.length !== n) colD.setLabels(range(n)); // 28–31 days
    const d = Math.min(colD.value() + 1, n);
    return { offset: (new Date(y, m, d, NOW.getHours(), NOW.getMinutes()).getTime() - NOW.getTime()) / DAY_MS, y, m, d };
  };
  on(els.reset, "pointerdown", (e) => e.stopPropagation());
  on(els.reset, "click", () => {
    wake();
    colY.glideToValue(NOW.getFullYear() - YEAR0); colM.glideToValue(NOW.getMonth());
    pickedOffset(); // size the day column for today's month first, then aim the day
    colD.glideToValue(NOW.getDate() - 1);
  });

  // Quiet when not in use: after a moment the drum fades to just the date. Any touch brings it back.
  let idle = false, idleK = 1, idleTimer: number | undefined;
  function wake() {
    idle = false; window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(function settle() { if (COLS.some((c) => c.drag || c.target !== null)) idleTimer = window.setTimeout(settle, 600); else idle = true; }, IDLE_MS);
  }
  (["pointerdown", "keydown", "focusin"] as const).forEach((t) => on(els.picker, t, wake));
  on(els.picker, "pointermove", (e) => { if (e.pointerType === "mouse") wake(); });
  wake();

  let lastKey = "";
  function stepPicker(dt: number) {
    COLS.forEach((c) => c.step(dt));
    const { offset, y, m, d } = pickedOffset();
    const gap = offset - day; // the sky glides to the picked date
    if (Math.abs(gap) > 1e-4) setDay(Math.abs(gap) < 0.002 ? offset : day + gap * Math.min(1, dt * 6));
    const key = `${y}-${m}-${d}`;
    if (key !== lastKey) {
      if (lastKey && COLS.some((c) => c.drag)) navigator.vibrate?.(4);
      lastKey = key;
      const isToday = Math.abs(offset) < 0.5;
      wheelMemory.picked = isToday ? null : { y, m, d };
      els.picker.classList.toggle("away", !isToday);
      els.picker.setAttribute("aria-label", `Date: ${new Date(y, m, d).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}`);
    }
    idleK += ((idle ? 0 : 1) - idleK) * Math.min(1, dt * (idle ? 1.6 : 6));
    els.picker.style.setProperty("--sub", idleK.toFixed(3));
    els.picker.style.setProperty("--main", (0.42 + 0.58 * idleK).toFixed(3));
  }

  /* ── Loop ── */
  let raf = 0, active = false, lastNow = performance.now();
  function frame(now: number) {
    const dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
    stepPicker(dt);
    if (introStarted && mix < 1) mix = Math.min(1, (now - mixT0) / MORPH_MS);
    for (const k in lifts) lifts[k].v += (lifts[k].to - lifts[k].v) * 0.14;
    const t = reduce ? 0 : now, e = ease(mix);
    applyScene(blend(geom("flat", t), geom("depth", t), e), lerp(MODES.flat.tilt, TILT, e));
    raf = requestAnimationFrame(frame);
  }
  function setActive(onScreen: boolean) {
    if (onScreen === active) return;
    active = onScreen;
    if (onScreen) { lastNow = performance.now(); fit(); scheduleIntro(); raf = requestAnimationFrame(frame); }
    else cancelAnimationFrame(raf);
  }

  // First paint, so the page is never blank while it slides in.
  const startOffset = pickedOffset().offset;
  setDay(startOffset);
  COLS.forEach((c) => c.step(0));
  fit();
  applyScene(mix >= 1 ? geom("depth", 0) : geom("flat", 0), mix >= 1 ? TILT : 0);

  return {
    setActive,
    destroy() {
      setActive(false);
      ac.abort();
      ro?.disconnect();
      window.clearTimeout(introTimer); window.clearTimeout(idleTimer);
      wheel.innerHTML = "";
    },
  };
}

/* ── The view ───────────────────────────────────────────────────────── */
function ChartPage({ data, chart, active, onSelect, tilt }: { data: PanelData; chart: Chart; active: boolean; onSelect: (n: string | null) => void; tilt?: number }) {
  const uid = `b2${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const r = {
    stage: useRef<HTMLDivElement>(null), scaler: useRef<HTMLDivElement>(null), wheel: useRef<HTMLDivElement>(null), note: useRef<HTMLDivElement>(null),
    picker: useRef<HTMLDivElement>(null), colM: useRef<HTMLDivElement>(null), colD: useRef<HTMLDivElement>(null), colY: useRef<HTMLDivElement>(null),
    reset: useRef<HTMLButtonElement>(null),
  };
  const engineRef = useRef<ChartEngine | null>(null);
  const activeRef = useRef(active);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const els = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.current]));
    if (Object.values(els).some((v) => !v)) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const engine = createChartEngine(data, chart, els as unknown as ChartEls, { uid, reduce, tilt, onSelect: (n) => onSelectRef.current(n) });
    engineRef.current = engine;
    engine.setActive(activeRef.current);
    return () => { engine.destroy(); engineRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, chart, uid, tilt]);

  useEffect(() => { activeRef.current = active; engineRef.current?.setActive(active); }, [active]);

  return (
    <div className="b2c">
      <div className="stage" ref={r.stage} role="img" aria-label="Your birth chart with today's sky on the outer ring. Tap a planet for a short description.">
        <div className="scaler" ref={r.scaler}><div className="wheel" ref={r.wheel} /></div>
      </div>
      <div className="note" ref={r.note} aria-live="polite" />
      <div className="picker" ref={r.picker} data-no-swipe>
        <div className="drum">
          <div className="col m" ref={r.colM} tabIndex={0} role="spinbutton" aria-label="Month" />
          <div className="col d" ref={r.colD} tabIndex={0} role="spinbutton" aria-label="Day" />
          <div className="col y" ref={r.colY} tabIndex={0} role="spinbutton" aria-label="Year" />
        </div>
        <button className="reset" ref={r.reset} type="button" aria-label="Back to today">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" /><path d="M3.5 4v4.5H8" /></svg>
        </button>
      </div>
    </div>
  );
}


interface ChartWheel3DProps {
  natal: NatalPlacement[];
  aspects: NatalAspect[];
  transits: TransitPlanet[];
  /** True while the wheel is on screen: the animation loop only runs then. */
  active: boolean;
  /** Called with the planet tapped on the wheel (null when cleared). */
  onSelect?: (name: string | null) => void;
  /** Degrees the wheel leans back. 0 = facing you, a perfect circle. */
  tilt?: number;
}

function ChartWheel3D({ natal, aspects, transits, active, onSelect, tilt = 0 }: ChartWheel3DProps) {
  const data = useMemo<PanelData>(() => ({ natal, aspects, transits }), [natal, aspects, transits]);
  const chart = useMemo(() => readChart(natal, aspects), [natal, aspects]);
  const noop = useMemo(() => () => {}, []);
  return (
    <div className="b2">
      <style jsx global>{`
        .b2 {
          --b2-display: var(--font-display), "Cormorant Garamond", Georgia, serif;
          --b2-caps: var(--font-caps), Cinzel, Georgia, serif;
          --b2-gold: rgba(241, 214, 148, 0.9);
          --s100: #F1F5F9; --s200: #E2E8F0; --s300: #CBD5E1; --s400: #94A3B8; --s500: #64748B; --s600: #475569;
          --note-top: calc(env(safe-area-inset-top) + 14px);
          --picker-bottom: calc(env(safe-area-inset-bottom) + 72px); /* clears the panel's two buttons */
          position: absolute; inset: 0; box-sizing: border-box; overflow: hidden;
          color: var(--s100); font-family: var(--font-sans, ui-sans-serif, system-ui, sans-serif); -webkit-tap-highlight-color: transparent;
        }
        .b2 * { box-sizing: border-box; }

        .b2 .b2c { position: absolute; inset: 0; max-width: 430px; margin: 0 auto; }
        .b2 .stage { position: absolute; inset: 0; perspective: 1150px; perspective-origin: 50% 46%; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
        .b2 .scaler { position: absolute; left: 50%; top: 50%; width: 480px; height: 480px; margin: -240px 0 0 -240px; transform-style: preserve-3d; }
        .b2 .wheel { position: absolute; inset: 0; transform-style: preserve-3d; }
        .b2 .layer { position: absolute; inset: 0; transform-style: preserve-3d; pointer-events: none; }
        .b2 .layer svg { position: absolute; inset: 0; overflow: visible; display: block; }
        .b2 .ring { position: absolute; border-radius: 50%; pointer-events: none; }
        .b2 .shadow { position: absolute; left: 40px; top: 40px; width: 400px; height: 400px; border-radius: 50%; pointer-events: none;
          background: radial-gradient(circle, rgba(0,0,0,.6) 0%, rgba(0,0,0,.35) 45%, transparent 70%); filter: blur(14px); transform: translateZ(-2px); }
        .b2 .ln { position: absolute; left: 0; top: -0.6px; height: 1.2px; transform-origin: 0 50%; transform-style: preserve-3d; pointer-events: none; transition: opacity .3s ease; }
        .b2 .ln i { position: absolute; inset: 0; background: currentColor; }
        .b2 .ln i + i { transform: rotateX(90deg); } /* two crossed ribbons: never edge-on */
        .b2 .ln.contact { opacity: .9; }
        .b2 .ln.contact i { background: repeating-linear-gradient(90deg, currentColor 0 3px, transparent 3px 6px); }
        .b2 .ln.dim { opacity: .07; }
        .b2 .ln.off { opacity: 0 !important; }
        .b2 .bb { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; white-space: nowrap; cursor: pointer; transition: opacity .3s ease; }
        .b2 .bb.dim { opacity: .16; }
        .b2 .tok { width: 23px; height: 23px; border-radius: 50%; display: grid; place-items: center; font-size: 13.5px; line-height: 1;
          background: radial-gradient(circle at 35% 30%, rgba(30,40,80,.95), rgba(6,9,24,.92) 70%);
          border: 1px solid var(--el, rgba(255,255,255,.3));
          box-shadow: 0 0 10px var(--glow, transparent), inset 0 1px 0 rgba(255,255,255,.12), 0 4px 8px rgba(0,0,0,.5);
          color: var(--tx, #E2E8F0); transition: transform .3s cubic-bezier(.22,1,.36,1), box-shadow .3s; }
        .b2 .bb.sel .tok { transform: scale(1.22); box-shadow: 0 0 18px var(--glow), 0 0 4px var(--tx), inset 0 1px 0 rgba(255,255,255,.2); }
        .b2 .bb .d { margin-top: 1px; font-size: 7px; color: var(--s400); font-variant-numeric: tabular-nums; text-shadow: 0 1px 3px #000; }
        .b2 .bb.natal .d { opacity: 0; transition: opacity .3s; } /* degrees only for a tapped planet and its partners */
        .b2 .bb.natal.sel .d, .b2 .bb.natal.rel .d { opacity: 1; }
        .b2 .bb.tr .tok { width: 19px; height: 19px; font-size: 11.5px; background: radial-gradient(circle at 35% 30%, rgba(60,55,40,.9), rgba(12,10,6,.9) 70%); border-color: rgba(226,232,240,.35); }
        .b2 .bb.tr.hit .tok { border-color: var(--hit); color: var(--hit); box-shadow: 0 0 12px var(--hit); }
        .b2 .wheel.scrubbing .bb.tr[data-name="Moon"], .b2 .wheel.scrubbing .stem.moon { opacity: .25; } /* the Moon laps the chart in a month */
        .b2 .bb.ang { cursor: default; pointer-events: none; }
        .b2 .bb.ang b { font-family: var(--b2-caps); font-size: 9px; font-weight: 600; letter-spacing: 1px; color: rgba(241,214,148,.95); text-shadow: 0 0 8px rgba(0,0,0,.9); }
        .b2 .asp { transition: opacity .25s ease; }
        .b2 .asp.dim { opacity: .06; }

        .b2 .note { position: absolute; left: 50%; top: var(--note-top); z-index: 4; width: min(330px, 88%); transform: translate(-50%, -6px); text-align: center; pointer-events: none;
          opacity: 0; transition: opacity .35s ease, transform .45s cubic-bezier(.22,1,.36,1); }
        .b2 .note.on { opacity: 1; transform: translate(-50%, 0); }
        .b2 .note .eyebrow { font-family: var(--b2-caps); font-size: 8px; font-weight: 500; letter-spacing: .28em; text-transform: uppercase; color: var(--b2-gold); }
        .b2 .note .title { margin-top: 5px; display: flex; align-items: baseline; justify-content: center; gap: 8px; }
        .b2 .note .title .g { font-size: 17px; line-height: 1; }
        .b2 .note .title .sign { font-family: var(--b2-display); font-size: 24px; font-weight: 500; line-height: 1; }
        .b2 .note .sub { margin-top: 4px; font-size: 10px; letter-spacing: .02em; color: var(--s500); font-variant-numeric: tabular-nums; }
        .b2 .note .body { margin-top: 8px; font-family: var(--b2-display); font-size: 15.5px; line-height: 1.35; color: var(--s200); }
        .b2 .note .asp-line { margin-top: 7px; font-size: 10px; line-height: 1.6; color: var(--s400); }
        .b2 .note .asp-line em { font-style: normal; color: var(--s600); font-variant-numeric: tabular-nums; }

        .b2 .picker { position: absolute; left: 50%; bottom: var(--picker-bottom); z-index: 4; width: min(232px, 64%); margin-left: max(-116px, -32%); user-select: none; -webkit-user-select: none; --sub: 1; --main: 1; }
        .b2 .drum { position: relative; height: 104px; display: grid; grid-template-columns: 1.7fr .7fr 1fr; gap: 2px;
          -webkit-mask-image: linear-gradient(transparent, #000 34%, #000 66%, transparent); mask-image: linear-gradient(transparent, #000 34%, #000 66%, transparent); }
        .b2 .drum::before, .b2 .drum::after { content: ""; position: absolute; left: 4%; right: 4%; height: 1px; pointer-events: none; opacity: var(--sub);
          background: linear-gradient(90deg, transparent, rgba(241,214,148,.32) 25%, rgba(241,214,148,.32) 75%, transparent); }
        .b2 .drum::before { top: calc(50% - 14px); } .b2 .drum::after { top: calc(50% + 14px); }
        .b2 .col { position: relative; height: 100%; perspective: 360px; touch-action: none; cursor: grab; outline: none; }
        .b2 .col.on { cursor: grabbing; }
        .b2 .col .it { position: absolute; left: 0; right: 0; top: 50%; height: 28px; margin-top: -14px; display: flex; align-items: center;
          font-family: var(--b2-display); font-size: 18px; font-weight: 500; color: var(--s500); white-space: nowrap; backface-visibility: hidden; will-change: transform, opacity;
          opacity: calc(var(--o, 1) * var(--sub)); }
        .b2 .col.m .it { justify-content: flex-start; padding-left: 4px; }
        .b2 .col.d .it { justify-content: center; font-variant-numeric: lining-nums tabular-nums; }
        .b2 .col.y .it { justify-content: flex-end; padding-right: 4px; font-variant-numeric: lining-nums tabular-nums; }
        .b2 .col .it.mid { color: var(--s100); opacity: calc(var(--o, 1) * var(--main)); text-shadow: 0 0 14px rgba(241,214,148,.2); }
        .b2 .col:focus-visible .it.mid { color: #F1D694; }
        .b2 .reset { position: absolute; top: 50%; right: -42px; width: 28px; height: 28px; margin-top: -14px; border-radius: 50%; padding: 0; cursor: pointer;
          display: grid; place-items: center; color: var(--b2-gold); background: rgba(5,8,22,.4); border: 1px solid rgba(241,214,148,.3);
          box-shadow: 0 0 12px rgba(241,214,148,.12); opacity: 0; transform: scale(.7); pointer-events: none;
          transition: opacity .35s ease, transform .35s cubic-bezier(.22,1.4,.36,1); }
        .b2 .reset svg { width: 13px; height: 13px; }
        .b2 .picker.away .reset { opacity: calc(.35 + .65 * var(--sub)); transform: none; pointer-events: auto; }
      `}</style>
      <ChartPage data={data} chart={chart} active={active} tilt={tilt} onSelect={onSelect ?? noop} />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE PANEL
   ═══════════════════════════════════════════════════════════════════════════ */
/* ── Icons ──────────────────────────────────────────────────────────── */
const IconWheel = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" />
    <path d="M12 3v4.5M12 16.5V21M3 12h4.5M16.5 12H21M5.6 5.6l3.2 3.2M15.2 15.2l3.2 3.2M18.4 5.6l-3.2 3.2M8.8 15.2l-3.2 3.2" />
  </svg>
);
const IconShare = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3v12" /><path d="M7.5 7.5 12 3l4.5 4.5" /><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </svg>
);

/* ── Panel ──────────────────────────────────────────────────────────── */
export default function BirthChartPanel({ isActive = true, onShare }: BirthChartPanelProps) {
  const [natal, setNatal] = useState<NatalPlacement[]>([]);
  const [natalAspects, setNatalAspects] = useState<NatalAspect[]>([]);
  const [transits, setTransits] = useState<TransitPlanet[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [mode, setModeState] = useState<ViewMode>(panelMemory.mode);
  const [selected, setSelectedState] = useState<string | null>(panelMemory.selected);
  const [leaving, setLeaving] = useState(false);
  const [entering, setEntering] = useState(false);

  const setSelected = (n: string | null) => { panelMemory.selected = n; setSelectedState(n); };

  /* Load the chart (retry briefly while it is being calculated). */
  useEffect(() => {
    let cancelled = false;
    const tryLoad = () => {
      const chart = loadChart();
      if (!chart?.chartData) return false;
      const data = chart.chartData as unknown as ChartData;
      const upgrade = data.upgradeChartPoints ?? [];
      setNatal(withHouses(
        upgrade.length
          ? upgrade.map((p) => ({ name: p.name, sign: p.sign, degree: p.degree, house: p.house ? Number(p.house) : undefined, isRetrograde: p.isRetrograde }))
          : data.tropical?.planets ?? [],
      ));
      setNatalAspects(data.tropical?.aspects ?? []);
      setTransits(data.transits ?? []);
      setIsLoading(false);
      return true;
    };
    if (tryLoad()) return;
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      if (cancelled || tryLoad() || attempts > 20) {
        clearInterval(interval);
        if (attempts > 20) setIsLoading(false);
      }
    }, 250);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  /* Keep today's transits fresh (moved here from TodaySkyPanel, which left the pager). */
  useEffect(() => {
    let cancelled = false;
    const refreshSky = async () => {
      const chart = loadChart();
      if (!chart?.chartData) return;
      try {
        const response = await fetch("/api/chart-calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            birthDate: chart.birthDate,
            birthTime: chart.birthTime,
            birthPlace: chart.birthPlace,
            lat: chart.lat,
            lng: chart.lng,
            timezone: chart.timezone,
            ...(typeof chart.currentLat === "number" && typeof chart.currentLng === "number"
              ? { currentLat: chart.currentLat, currentLng: chart.currentLng }
              : {}),
          }),
        });
        const freshData = await response.json();
        if (!response.ok || !freshData?.success || cancelled) return;
        if (Array.isArray(freshData.transits)) setTransits(freshData.transits);
        saveChart({
          birthDate: chart.birthDate,
          birthTime: chart.birthTime,
          birthPlace: chart.birthPlace,
          lat: chart.lat,
          lng: chart.lng,
          timezone: chart.timezone,
          currentLat: chart.currentLat,
          currentLng: chart.currentLng,
          currentPlace: chart.currentPlace ?? "",
          currentTimezone: chart.currentTimezone ?? "",
          chartData: freshData,
        });
      } catch (error) {
        console.error("Failed to refresh today's transits", error);
      }
    };
    if (!isSkyFresh()) void refreshSky();
    const onVisible = () => { if (document.visibilityState === "visible" && !isSkyFresh()) void refreshSky(); };
    const onFocus = () => { if (!isSkyFresh()) void refreshSky(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  /* ── Derived ── */
  const find = useCallback((n: string) => natal.find((p) => p.name === n || (n === "MC" && p.name === "Midheaven")), [natal]);
  const listRows = useMemo(() => LIST_ORDER.map((n) => find(n)).filter((p): p is NatalPlacement => !!p), [find]);

  /* ── View switching: lift out, rise in ── */
  const toggleMode = () => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(() => {
      const next: ViewMode = mode === "list" ? "wheel" : "list";
      panelMemory.mode = next;
      setModeState(next);
      setLeaving(false);
      setEntering(true);
      window.setTimeout(() => setEntering(false), 560);
    }, 200);
  };

  const share = async () => {
    if (onShare) { onShare(); return; }
    const big3 = ["Sun", "Moon", "Ascendant"].map((n) => { const p = find(n); return p ? `${DISPLAY_NAMES[n] ?? n} ${p.sign}` : null; }).filter(Boolean).join(" · ");
    const data = { title: "My birth chart", text: big3 ? `My Big Three: ${big3}` : "My birth chart" };
    try {
      if (navigator.share) await navigator.share(data);
      else await navigator.clipboard.writeText(data.text);
    } catch { /* closing the share sheet isn't an error */ }
  };

  if (isLoading) {
    return (
      <div className="bc bc-center">
        <p className="bc-quiet">Casting your chart…</p>
        <style jsx global>{`.bc-center { display: flex; align-items: center; justify-content: center; height: 100%; } .bc-quiet { font-size: 13px; color: #94A3B8; }`}</style>
      </div>
    );
  }

  const hasChart = natal.length > 0;
  const isWheel = mode === "wheel";

  return (
    <div className={`bc${isWheel ? " bc-wheel-mode" : ""}`}>
      <style jsx global>{`
        .bc {
          --bc-display: var(--font-display), "Cormorant Garamond", Georgia, serif;
          --bc-caps: var(--font-caps), Cinzel, Georgia, serif;
          --s100: #F1F5F9; --s200: #E2E8F0; --s300: #CBD5E1; --s400: #94A3B8; --s500: #64748B; --s600: #475569;
          /* Frame — keep in step with DailyPanel / ReadingIntakeScreen */
          --swipe-h: 32px;
          --cap-mt: 14px;
          --gap: 12px;
          --row-h: 44px;
          position: relative;
          box-sizing: border-box;
          height: 100%;
          width: 100%;
          max-width: 430px;
          margin: 0 auto;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          gap: var(--gap);
          padding:
            calc(env(safe-area-inset-top) + 6px + var(--swipe-h))
            clamp(12px, 4vw, 16px)
            calc(env(safe-area-inset-bottom) + 10px + var(--cap-mt) + 14px);
          color: var(--s100);
          font-family: var(--font-sans, ui-sans-serif, system-ui, sans-serif);
        }
        .bc * { box-sizing: border-box; }
        :where(.bc) :where(p, h2) { margin: 0; }

        /* View area + hand-off */
        .bc-area { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; will-change: transform, opacity; }
        .bc-area.leaving { transition: transform .2s ease-in, opacity .2s ease-in; transform: translateY(-18px); opacity: 0; }
        @keyframes bcRiseIn { from { transform: translateY(26px); opacity: 0; } to { transform: none; opacity: 1; } }
        @keyframes bcRiseTurnIn { from { transform: translateY(30px) rotate(-16deg) scale(.96); opacity: 0; } to { transform: none; opacity: 1; } }
        .bc-area.entering { animation: bcRiseIn .42s cubic-bezier(.22,1,.36,1) both; }
        .bc-area.entering .bc-wheel { animation: bcRiseTurnIn .55s cubic-bezier(.22,1,.36,1) both; }

        /* Chart: fills the whole page edge to edge so it centres on the screen. The area it sits in starts below
           the top strip and stops above the buttons, so it stretches back out by exactly those amounts. */
        .bc-wheel { position: absolute;
          left: calc(-1 * clamp(12px, 4vw, 16px)); right: calc(-1 * clamp(12px, 4vw, 16px));
          top: calc(-1 * (env(safe-area-inset-top) + 6px + var(--swipe-h)));
          bottom: calc(-1 * (27px + env(safe-area-inset-bottom) + 24px + var(--cap-mt))); }

        /* List: each placement once, centred on the screen; scrolls only if a short screen can't fit it */
        .bc-list { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; scrollbar-width: none;
          /* the space below the list (buttons) is taller than the space above it (top strip): even them out */
          padding-top: max(0px, calc(27px + 24px + var(--cap-mt) + env(safe-area-inset-bottom) - env(safe-area-inset-top) - 6px - var(--swipe-h))); }
        .bc-list::-webkit-scrollbar { display: none; }
        .bc-list::before, .bc-list::after { content: ""; flex: 1 0 0; }
        .bc-row { flex: 0 0 var(--row-h); height: var(--row-h); border-bottom: 1px solid rgba(255,255,255,.05); }
        .bc-row:first-child { border-top: 1px solid rgba(255,255,255,.05); }
        .bc-row-btn { display: flex; align-items: center; gap: 12px; width: 100%; height: 100%; padding: 0 4px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background .2s; }
        .bc-row.sel .bc-row-btn { background: linear-gradient(90deg, rgba(255,255,255,.055), transparent 80%); }
        .bc-r-glyph { width: 30px; flex-shrink: 0; text-align: center; font-size: 19px; line-height: 1; }
        .bc-r-glyph.txt { font-family: var(--bc-display); font-weight: 500; }
        .bc-r-name { width: 104px; flex-shrink: 0; font-family: var(--bc-caps); font-size: 10.5px; font-weight: 500; letter-spacing: .08em; text-transform: uppercase; color: var(--s300); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .bc-row.sel .bc-r-name { color: #fff; }
        .bc-r-sign { min-width: 0; flex: 1; font-family: var(--bc-display); font-size: 19px; font-weight: 500; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .bc-r-deg { flex-shrink: 0; white-space: nowrap; font-size: 12.5px; font-weight: 300; color: var(--s400); font-variant-numeric: tabular-nums; }
        .bc-r-deg .h { margin-left: 4px; color: var(--s500); }
        .bc-rx { margin-left: 3px; color: rgba(252,211,77,.8); }

        /* Buttons — the Profection symbol box, smaller and white, centred ON the bottom edge, above the chart */
        .bc-actions { position: relative; z-index: 6; flex-shrink: 0; height: 0; margin-top: calc(19px + 8px - var(--gap)); overflow: visible; display: flex; align-items: center; justify-content: center; gap: 14px; }
        .bc-btn { width: 38px; height: 38px; border-radius: 12px; border: 1px solid rgba(255,255,255,.55); background: rgba(0,0,0,.25); color: #F8FAFC;
          box-shadow: 0 0 14px rgba(255,255,255,.12), inset 0 0 10px rgba(255,255,255,.08); display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;
          transition: background .25s ease, color .25s ease, box-shadow .25s ease; }
        .bc-btn:active { filter: brightness(1.15); }
        .bc-btn[aria-pressed="true"] { background: rgba(248,250,252,.94); color: #070A18; box-shadow: 0 0 18px rgba(255,255,255,.28); }

        .bc-empty { margin: auto; padding: 32px 0; text-align: center; font-size: 13px; line-height: 1.6; color: var(--s400); }

        /* Short screens — same steps as Your Day */
        @media (max-height: 870px) { .bc { --swipe-h: 28px; --cap-mt: 12px; } }
        @media (max-height: 760px) { .bc { --row-h: 42px; } }
        @media (max-height: 680px) { .bc { --gap: 10px; --cap-mt: 10px; --row-h: 40px; } }
        @media (max-height: 560px) { .bc { --swipe-h: 26px; --row-h: 36px; } }

        @media (prefers-reduced-motion: reduce) {
          .bc-area.leaving { transform: none; }
          .bc-area.entering, .bc-area.entering .bc-wheel { animation: none !important; }
        }
      `}</style>

      {!hasChart ? (
        <p className="bc-empty">Enter your birth details to reveal your chart.</p>
      ) : (
        <>
          <div className={`bc-area${leaving ? " leaving" : ""}${entering ? " entering" : ""}`}>
            {isWheel ? (
              <section className="bc-wheel" aria-label="Chart wheel">
                <ChartWheel3D
                  natal={natal}
                  aspects={natalAspects}
                  transits={transits}
                  active={isActive && isWheel && !leaving}
                  onSelect={(n) => { if (n) setSelected(n); }} // the list comes back on the planet tapped here
                />
              </section>
            ) : (
              <div className="bc-list" role="list" aria-label="Placements">
                {listRows.map((p) => {
                  const c = listColorsOf(p.sign);
                  const sel = selected === p.name;
                  return (
                    <div key={p.name} className={`bc-row${sel ? " sel" : ""}`} role="listitem">
                      <button type="button" className="bc-row-btn" aria-pressed={sel} onClick={() => setSelected(sel ? null : p.name)}>
                        <span className={`bc-r-glyph${TEXT_GLYPHS.includes(p.name) ? " txt" : ""}`} style={{ color: c.text, textShadow: sel ? `0 0 12px ${c.glow}, 0 0 4px ${c.glow}` : "none" }}>{GLYPHS[p.name] ?? "•"}</span>
                        <span className="bc-r-name">{DISPLAY_NAMES[p.name] ?? p.name}</span>
                        <span className="bc-r-sign" style={{ color: c.text }}>{p.sign}</span>
                        <span className="bc-r-deg">
                          {p.degree}
                          {p.isRetrograde ? <span className="bc-rx">℞</span> : null}
                          {p.house ? <span className="h">· {ordinal(p.house)}</span> : null}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bc-actions">
            <button type="button" className="bc-btn" aria-pressed={isWheel} aria-label={isWheel ? "Show placement list" : "Show chart wheel"} onClick={toggleMode}>
              <IconWheel />
            </button>
            <button type="button" className="bc-btn" aria-label="Share your chart" onClick={() => void share()}>
              <IconShare />
            </button>
          </div>
        </>
      )}
    </div>
  );
}