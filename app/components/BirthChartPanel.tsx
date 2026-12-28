"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Jost } from "next/font/google";
import { loadChart, saveChart, isSkyFresh, readerTimeZone } from "@/lib/chartStore";
import ChartScenes, { type ChartScenesProps, type ScenePlacement } from "./ChartScenes";
import FriendChart, { type FriendSees } from "./FriendChart";

// Labels on the share card (spaced capitals). Cormorant comes from --font-display.
const jost = Jost({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jost", display: "swap" });

/**
 * BIRTH CHART — its own panel in PagerContainer.
 *
 *   The page itself (placements, the wheel, Today's Sky) is in ChartScenes.tsx.
 *   This file loads the reader's chart, keeps today's transits fresh, and makes the share image (1080×1920).
 *
 *   Share opens the share sheet with the image.
 *   The sky behind it all, and how dark it gets here (40%), belong to PagerContainer.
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
  /** Share handler. The default shares a snapshot image of the chart (falls back to the Big Three as text). */
  onShare?: () => void;
}

interface NatalPlacement { name: string; sign: string; degree: string; house?: number; isRetrograde?: boolean }
interface UpgradeChartPoint { name: string; sign: string; degree: string; house: string; isRetrograde?: boolean }
interface ChartData {
  tropical?: { planets?: NatalPlacement[] };
  upgradeChartPoints?: UpgradeChartPoint[];
}

type ElementName = "Fire" | "Earth" | "Air" | "Water";

/* ── Vocabulary ─────────────────────────────────────────────────────── */
// U+FE0E forces text presentation so iOS never swaps these for emoji.
const T = "\uFE0E"; // written as a code so copying the file can't lose it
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

const PLANETS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
/** The points shown at the top of Placements, and the other names a chart may give them. */
const POINTS: Record<string, string[]> = { "North Node": ["True Node", "Mean Node", "True North Node"], "Part of Fortune": ["Fortune", "Lot of Fortune"], Vertex: [], Chiron: [], Lilith: ["Black Moon Lilith", "Mean Lilith"] };
const norm = (l: number) => ((l % 360) + 360) % 360;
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

/* ── The chart, worked out once from the data ── */
interface Chart {
  find: (n: string) => NatalPlacement | undefined;
  lonOf: (n: string) => number | null;
  houseOf: (lon: number) => number;
}
function readChart(natal: NatalPlacement[]): Chart {
  const find = (n: string) => natal.find((p) => p.name === n || (n === "MC" && p.name === "Midheaven") || (n === "Ascendant" && p.name === "Rising"));
  const lonOf = (n: string) => { const p = find(n); return p ? toLongitude(p.sign, p.degree) : null; };
  const ascSign = Math.floor(norm(lonOf("Ascendant") ?? 0) / 30);
  return { find, lonOf, houseOf: (lon) => ((Math.floor(norm(lon) / 30) - ascSign + 12) % 12) + 1 }; // whole sign
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE SHARE CARD — a 1080×1920 image (story size), drawn on a canvas:
   the hero, the elemental balance and the signs · placements · houses table.
   No birth date, time or place on it.
   ═══════════════════════════════════════════════════════════════════════════ */
const SIGN_RULERS: Record<string, string> = {
  Aries: "Mars", Taurus: "Venus", Gemini: "Mercury", Cancer: "Moon", Leo: "Sun", Virgo: "Mercury",
  Libra: "Venus", Scorpio: "Mars", Sagittarius: "Jupiter", Capricorn: "Saturn", Aquarius: "Saturn", Pisces: "Jupiter",
};
// Same set as Daily's element bar, so the two screens always agree.
const ELEMENT_BALANCE_ORDER = ["Sun", "Moon", "Ascendant", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
const ELEMENT_ORDER: ElementName[] = ["Fire", "Earth", "Air", "Water"];
const GLYPH_FONT = `"Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", "Noto Sans Symbols", "DejaVu Sans", sans-serif`;
const GOLD = "241,214,148";

function elementCounts(natal: NatalPlacement[]): Record<ElementName, number> {
  const counts: Record<ElementName, number> = { Fire: 0, Earth: 0, Air: 0, Water: 0 };
  natal.forEach((p) => { if (!ELEMENT_BALANCE_ORDER.includes(p.name)) return; const el = elementOf(p.sign); if (el) counts[el] += 1; });
  return counts;
}
const rgbOf = (hex: string) => { const v = parseInt(hex.slice(1), 16); return `${(v >> 16) & 255},${(v >> 8) & 255},${v & 255}`; };

interface CardFonts { display: string; label: string }
/** The page's fonts as canvas font-family lists (next/font gives hashed names). */
function readCardFonts(): CardFonts {
  const cs = getComputedStyle(document.body);
  const display = cs.getPropertyValue("--font-display").trim();
  return {
    display: `${display ? display + ", " : ""}"Cormorant Garamond", Georgia, serif`,
    label: `${jost.style.fontFamily}, Jost, "Helvetica Neue", sans-serif`,
  };
}

/** Rows sorted 1st → 12th house (the Ascendant first in the 1st), grouped by house and sign.
 */
interface PlacementGroup { h: number; sign: string; firstSign: boolean; rows: NatalPlacement[] }
function placementGroups(chart: Chart): PlacementGroup[] {
  const houseOfP = (p: NatalPlacement) => p.house ?? chart.houseOf(toLongitude(p.sign, p.degree) ?? 0);
  const rows = LIST_ORDER.map((n) => chart.find(n)).filter((p): p is NatalPlacement => !!p)
    .map((p) => ({ p, h: houseOfP(p), lon: toLongitude(p.sign, p.degree) ?? 0 }))
    .sort((a, b) => a.h - b.h || (a.p.name === "Ascendant" ? -1 : b.p.name === "Ascendant" ? 1 : 0) || ((a.lon - b.lon + 540) % 360) - 180);
  const out: PlacementGroup[] = [];
  rows.forEach(({ p, h }) => {
    const g = out[out.length - 1];
    if (g && g.h === h && g.sign === p.sign) g.rows.push(p);
    else out.push({ h, sign: p.sign, firstSign: !g || g.sign !== p.sign, rows: [p] });
  });
  return out;
}
/** Mix a share of an element colour into white (the table's "element whisper"). */
function whisper(hex: string, share: number): string {
  const v = parseInt(hex.slice(1), 16), mix = (ch: number, w: number) => Math.round(w + (ch - w) * share);
  return `rgb(${mix((v >> 16) & 255, 241)},${mix((v >> 8) & 255, 245)},${mix(v & 255, 249)})`;
}

/** The share card: hero, elemental balance, signs · placements · houses, 1080×1920. */
async function renderShareCard(natal: NatalPlacement[], chart: Chart, fonts: CardFonts, footer: string): Promise<Blob | null> {
  const W = 1080, H = 1920;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d");
  if (!c) return null;
  try {
    await Promise.all([
      document.fonts.load(`500 80px ${fonts.display}`), document.fonts.load(`300 60px ${fonts.display}`),
      document.fonts.load(`500 28px ${fonts.label}`), document.fonts.load(`400 28px ${fonts.label}`),
    ]);
  } catch { /* system fonts are fine */ }

  /* helpers */
  const spaced = (s: string, x: number, y: number, font: string, color: string, spacing: number, align: CanvasTextAlign = "center") => {
    c.font = font; c.fillStyle = color; c.textAlign = "left"; c.textBaseline = "alphabetic";
    const chars = [...s], widths = chars.map((ch) => c.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
    let at = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
    chars.forEach((ch, i) => { c.fillText(ch, at, y); at += widths[i] + spacing; });
  };
  const text = (s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "center", base: CanvasTextBaseline = "alphabetic") => {
    c.font = font; c.fillStyle = color; c.textAlign = align; c.textBaseline = base; c.fillText(s, x, y);
  };
  const shadowed = (color: string, blur: number, fn: () => void, dy = 0) => { c.save(); c.shadowColor = color; c.shadowBlur = blur; c.shadowOffsetY = dy; fn(); c.restore(); };
  const deep = (fn: () => void) => { shadowed("rgba(0,0,0,.9)", 10, fn, 4); shadowed("rgba(0,0,0,.6)", 40, fn, 10); };
  const hline = (y: number, x0: number, x1: number, color: string, fade = false) => {
    if (fade) { const g = c.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.24, color); g.addColorStop(0.76, color); g.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = g; }
    else c.fillStyle = color;
    c.fillRect(x0, y, x1 - x0, 2);
  };
  const SLATE4 = "rgba(148,163,184,.95)", SLATE5 = "#64748B";

  /* sky */
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0E1438"); bg.addColorStop(0.5, "#070B21"); bg.addColorStop(1, "#03040C");
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    const x = rnd() * W, y = rnd() * H, r = rnd() < 0.08 ? 2.2 : 0.7 + rnd() * 1.1;
    c.globalAlpha = 0.18 + rnd() * 0.55; c.fillStyle = "#fff"; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }
  c.globalAlpha = 1;

  const L = 90, R = W - 90, CW = R - L; // content column (the table's width)
  const find = chart.find, sun = find("Sun"), moon = find("Moon"), asc = find("Ascendant");
  const rulerName = asc ? SIGN_RULERS[asc.sign] : undefined, ruler = rulerName ? find(rulerName) : undefined;
  const rc = ruler ? listColorsOf(ruler.sign) : null;

  /* ── Hero band: chart ruler + Big Three, sides open into the sky ── */
  const hy0 = 120, hy1 = 600;
  // glow pools under the band: Sun left, Rising right, Moon below
  ([[0.2, 0.62, sun], [0.8, 0.66, asc], [0.5, 0.95, moon]] as Array<[number, number, NatalPlacement | undefined]>).forEach(([fx, fy, p]) => {
    const x = W * fx, y = hy0 + (hy1 - hy0) * fy, g = c.createRadialGradient(x, y, 0, x, y, 340);
    g.addColorStop(0, `rgba(${rgbOf(listColorsOf(p?.sign).bar)},.24)`); g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g; c.fillRect(0, hy0 - 100, W, hy1 - hy0 + 360);
  });
  { // the band, fading out at both sides
    const g = c.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, "rgba(6,9,22,0)"); g.addColorStop(0.2, "rgba(6,9,22,.82)"); g.addColorStop(0.8, "rgba(6,9,22,.82)"); g.addColorStop(1, "rgba(6,9,22,0)");
    c.fillStyle = g; c.fillRect(0, hy0, W, hy1 - hy0);
    if (rc) { const t = c.createRadialGradient(W * 0.22, hy0, 0, W * 0.22, hy0, 620); t.addColorStop(0, `rgba(${rgbOf(rc.bar)},.18)`); t.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = t; c.fillRect(0, hy0, W, hy1 - hy0); }
    hline(hy0, 0, W, "rgba(255,255,255,.16)", true); hline(hy1, 0, W, "rgba(255,255,255,.16)", true);
  }
  if (ruler && rulerName && rc) {
    const bx = L + 6, by = 168, bs = 120, br = 38;
    shadowed(rc.glow, 44, () => {
      c.beginPath(); c.moveTo(bx + br, by); c.arcTo(bx + bs, by, bx + bs, by + bs, br); c.arcTo(bx + bs, by + bs, bx, by + bs, br); c.arcTo(bx, by + bs, bx, by, br); c.arcTo(bx, by, bx + bs, by, br); c.closePath();
      c.fillStyle = "rgba(0,0,0,.35)"; c.fill(); c.strokeStyle = rc.border; c.lineWidth = 2.5; c.stroke();
    });
    text(GLYPHS[rulerName] ?? "", bx + bs / 2, by + bs / 2 + 2, `54px ${GLYPH_FONT}`, rc.text, "center", "middle");
    const tx = (bx + bs + R) / 2 + 10;
    spaced("CHART RULER", tx, 196, `500 23px ${fonts.label}`, `rgba(${GOLD},.9)`, 7);
    deep(() => text(`${rulerName} in ${ruler.sign}`, tx, 268, `500 72px ${fonts.display}`, rc.text));
    text(`${ordinal(ruler.house ?? chart.houseOf(toLongitude(ruler.sign, ruler.degree) ?? 0))} house · rules your rising`, tx, 314, `400 28px ${fonts.label}`, SLATE4);
  }
  hline(352, L, R, "rgba(255,255,255,.07)");
  ([["Sun", "Sun", sun], ["Moon", "Moon", moon], ["Rising", "Ascendant", asc]] as Array<[string, string, NatalPlacement | undefined]>).forEach(([label, name, p], i) => {
    const x = L + CW / 6 + (CW / 3) * i;
    spaced(`${GLYPHS[name]} ${label.toUpperCase()}`, x, 410, `500 21px ${fonts.label}`, SLATE5, 5);
    deep(() => text(p?.sign ?? "—", x, 488, `500 62px ${fonts.display}`, listColorsOf(p?.sign).text));
    text(p?.degree ?? "", x, 534, `400 28px ${fonts.label}`, SLATE4);
    if (i) { const g = c.createLinearGradient(0, 380, 0, 560); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,.14)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(L + (CW / 3) * i, 380, 2, 180); }
  });

  /* ── Elemental balance: alchemy symbols with halos ── */
  const counts = elementCounts(natal);
  const sym = (el: ElementName, x: number, y: number, s: number) => {
    const up = el === "Fire" || el === "Air";
    c.beginPath();
    if (up) { c.moveTo(x, y - s * 0.55); c.lineTo(x + s * 0.5, y + s * 0.38); c.lineTo(x - s * 0.5, y + s * 0.38); }
    else { c.moveTo(x, y + s * 0.55); c.lineTo(x + s * 0.5, y - s * 0.38); c.lineTo(x - s * 0.5, y - s * 0.38); }
    c.closePath();
    if (el === "Air") { c.moveTo(x - s * 0.3, y + s * 0.06); c.lineTo(x + s * 0.3, y + s * 0.06); }
    if (el === "Earth") { c.moveTo(x - s * 0.3, y - s * 0.06); c.lineTo(x + s * 0.3, y - s * 0.06); }
    c.stroke();
  };
  spaced("ELEMENTAL BALANCE", W / 2, 680, `500 22px ${fonts.label}`, `rgba(${GOLD},.85)`, 7);
  ELEMENT_ORDER.forEach((el, i) => {
    const x = L + CW / 8 + (CW / 4) * i, y = 740, col = LIST_COLORS[el];
    c.globalAlpha = counts[el] ? 1 : 0.4;
    const halo = c.createRadialGradient(x, y, 0, x, y, 74);
    halo.addColorStop(0, `rgba(${rgbOf(col.bar)},.42)`); halo.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = halo; c.fillRect(x - 80, y - 80, 160, 160);
    shadowed(col.glow, 18, () => { c.strokeStyle = col.text; c.lineWidth = 3.2; c.lineJoin = "round"; sym(el, x, y, 50); });
    shadowed(col.glow, 24, () => text(String(counts[el]), x, 836, `400 58px ${fonts.display}`, whisper(col.text, 0.45)));
    spaced(el.toUpperCase(), x, 874, `500 19px ${fonts.label}`, SLATE4, 5);
    c.globalAlpha = 1;
  });

  /* ── Divider, labels, table ── */
  const ty0 = 930;
  hline(ty0, L, R, `rgba(${GOLD},.42)`);
  const col1 = L + 30, col2 = L + CW * 0.28, colR = R - 26;
  spaced("SIGNS", col1, ty0 + 44, `500 22px ${fonts.label}`, `rgba(${GOLD},.6)`, 7, "left");
  spaced("PLACEMENTS", col2, ty0 + 44, `500 22px ${fonts.label}`, `rgba(${GOLD},.6)`, 7, "left");
  spaced("HOUSES", colR, ty0 + 44, `500 22px ${fonts.label}`, `rgba(${GOLD},.6)`, 7, "right");
  const groups = placementGroups(chart), rowCount = groups.reduce((n, g) => n + g.rows.length, 0);
  const tTop = ty0 + 66, tBottom = footer ? 1820 : 1860, rh = Math.min(76, (tBottom - tTop) / Math.max(1, rowCount));
  hline(tTop, L, R, "rgba(255,255,255,.11)");
  let y = tTop;
  groups.forEach((g, gi) => {
    const gh = g.rows.length * rh;
    if (g.firstSign) deep(() => text(g.sign, col1, y + rh / 2 + 2, `500 46px ${fonts.display}`, whisper(listColorsOf(g.sign).text, 0.4), "left", "middle"));
    g.rows.forEach((p, j) => {
      const cy = y + rh * j + rh / 2;
      text(GLYPHS[p.name] ?? "•", col2 + 16, cy + 1, `${TEXT_GLYPHS.includes(p.name) ? `600 30px ${fonts.display}` : `36px ${GLYPH_FONT}`}`, SLATE4, "center", "middle");
      c.textBaseline = "middle";
      spaced(p.name.toUpperCase(), col2 + 52, cy + 10, `500 28px ${fonts.label}`, "#E2E8F0", 4.5, "left");
      text(`${p.degree}${p.isRetrograde ? " ℞" : ""}`, colR - 110, cy, `400 25px ${fonts.label}`, SLATE5, "right", "middle");
    });
    text(String(g.h), colR, y + gh - rh / 2 + 4, `300 64px ${fonts.display}`, `rgba(${GOLD},.92)`, "right", "middle");
    y += gh;
    hline(y, L, R, "rgba(255,255,255,.11)");
    if (gi === groups.length - 1) hline(y, L, R, "rgba(255,255,255,.11)");
  });

  if (footer) spaced(footer.toUpperCase(), W / 2, 1880, `500 17px ${fonts.label}`, "rgba(100,116,139,.8)", 6);

  return new Promise((resolve) => cv.toBlob((b) => resolve(b), "image/png"));
}
/* ═══════════════════════════════════════════════════════════════════════════
   THE PANEL
   ═══════════════════════════════════════════════════════════════════════════ */
/* ── Panel ──────────────────────────────────────────────────────────── */
export default function BirthChartPanel({ isActive = true, onShare }: BirthChartPanelProps) {
  const [natal, setNatal] = useState<NatalPlacement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [birth, setBirth] = useState<ChartScenesProps["birth"]>();
  const [timed, setTimed] = useState(true); // false when the birth time isn't known
  const [sharing, setSharing] = useState(false);
  /* A friend's chart, open over the reader's own. It closes when they leave the tab. */
  const [friend, setFriend] = useState<FriendSees | null>(null);
  const openFriend = useCallback((link: string) => {
    void fetch(`/api/friends/chart?link=${encodeURIComponent(link)}`).then((r) => r.json()).then((d: { chart?: FriendSees }) => { if (d.chart) setFriend(d.chart); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (isActive) return;
    const id = window.setTimeout(() => setFriend(null), 700);
    return () => window.clearTimeout(id);
  }, [isActive]);

  /* Load the chart (retry briefly while it is being calculated). */
  useEffect(() => {
    let cancelled = false;
    const tryLoad = () => {
      const chart = loadChart();
      if (!chart?.chartData) return false;
      const data = chart.chartData as unknown as ChartData;
      const upgrade = data.upgradeChartPoints ?? [];
      // The server marks a planet that was retrograde at birth inside its degree: 7°21' Rx
      const place = (p: NatalPlacement | UpgradeChartPoint): NatalPlacement => ({ name: p.name, sign: p.sign, degree: p.degree.replace(/\s*Rx$/i, ""), house: p.house ? Number(p.house) : undefined, isRetrograde: p.isRetrograde || /Rx$/i.test(p.degree) });
      setNatal(withHouses((upgrade.length ? upgrade : data.tropical?.planets ?? []).map(place)));
      setTimed(chart.birthTime !== "");
      setBirth({ date: chart.birthDate ?? "", time: chart.birthTime ?? "", place: chart.birthPlace ?? "" });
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

  /* Keep today's transits fresh: saving tells Today's Sky to read them again. */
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
            readerTimeZone: readerTimeZone(), // so dates are the reader's own calendar days
            ...(typeof chart.currentLat === "number" && typeof chart.currentLng === "number"
              ? { currentLat: chart.currentLat, currentLng: chart.currentLng }
              : {}),
          }),
        });
        const freshData = await response.json();
        if (!response.ok || !freshData?.success || cancelled) return;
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

  /* ── What the pages draw ── */
  const chart = useMemo(() => readChart(natal), [natal]);
  const planets = useMemo<ScenePlacement[]>(() => PLANETS.flatMap((name) => {
    const lon = chart.lonOf(name);
    return lon === null ? [] : [{ name, lon, rx: !!chart.find(name)?.isRetrograde }];
  }), [chart]);
  const asc = timed ? chart.lonOf("Ascendant") : null, mc = timed ? chart.lonOf("MC") : null;
  const points = useMemo(() => Object.fromEntries(Object.entries(POINTS).flatMap(([name, also]) => {
    const found = [name, ...also].map((n) => chart.lonOf(n)).find((l) => l !== null);
    return found === undefined || found === null ? [] : [[name, found]];
  })) as Record<string, number>, [chart]);

  /* ── Share: a snapshot image ──
     The card is drawn ahead of time (when the panel is on screen), so the share sheet can open
     straight from the tap — iOS only allows it while the tap is still "fresh". */
  const cardRef = useRef<{ key: string; file: File } | null>(null);
  const cardKey = useMemo(() => natal.map((p) => `${p.name}:${p.sign}:${p.degree}`).join("|"), [natal]);
  const prepareCard = useCallback(async (): Promise<File | null> => {
    if (cardRef.current?.key === cardKey) return cardRef.current.file;
    try {
      const blob = await renderShareCard(natal, chart, readCardFonts(), window.location.host);
      if (!blob) return null;
      const file = new File([blob], "my-birth-chart.png", { type: "image/png" });
      cardRef.current = { key: cardKey, file };
      return file;
    } catch (error) {
      console.error("Couldn't draw the share card", error);
      return null;
    }
  }, [natal, chart, cardKey]);
  useEffect(() => {
    if (!isActive || !natal.length) return;
    const id = window.setTimeout(() => { void prepareCard(); }, 900);
    return () => window.clearTimeout(id);
  }, [isActive, natal.length, prepareCard]);

  const shareText = () => {
    const big3 = ["Sun", "Moon", "Ascendant"].map((n) => { const p = chart.find(n); return p ? `${DISPLAY_NAMES[n] ?? n} ${p.sign}` : null; }).filter(Boolean).join(" · ");
    return { title: "My birth chart", text: big3 ? `My Big Three: ${big3}` : "My birth chart" };
  };
  const share = async () => {
    if (onShare) { onShare(); return; }
    if (sharing) return;
    setSharing(true);
    try {
      const cached = cardRef.current?.key === cardKey ? cardRef.current.file : null;
      const file = cached ?? (await prepareCard());
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "My birth chart" });
      } else if (file) {
        // Desktop browsers: download the image instead.
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      } else if (navigator.share) {
        await navigator.share(shareText());
      } else {
        await navigator.clipboard.writeText(shareText().text);
      }
    } catch (error) {
      // Closing the share sheet isn't an error. If iOS refused because the tap went stale, offer text instead.
      if ((error as DOMException)?.name === "NotAllowedError" && navigator.share) {
        try { await navigator.share(shareText()); } catch { /* closed */ }
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className={`bc ${jost.variable}`}>
      <style jsx global>{`
        .bc { position: relative; box-sizing: border-box; width: 100%; height: 100%; overflow: hidden; }
        .bc-quiet { position: absolute; left: 32px; right: 32px; top: 46%; margin: 0; text-align: center; font: italic 500 19px/1.4 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #a9b6d1; }
        .bc-own { position: absolute; inset: 0; transition: opacity .5s; } .bc-own.away { opacity: 0; } .bc-friend { position: absolute; inset: 0; animation: bcIn .7s .15s both; } @keyframes bcIn { from { opacity: 0; } }
      `}</style>
      {isLoading ? <p className="bc-quiet">Casting your chart…</p>
        : !planets.length ? <p className="bc-quiet">Enter your birth details to see your chart.</p>
        : <div className={friend ? "bc-own away" : "bc-own"} inert={!!friend}><ChartScenes planets={planets} asc={asc} mc={mc} birth={birth} points={points} active={isActive} covered={!!friend} onOpenFriend={openFriend} sharing={sharing} onShare={() => void share()} /></div>}
      {friend && <div className="bc-friend"><FriendChart chart={friend} active={isActive} tabs back="Friends" onBack={() => setFriend(null)} /></div>}
    </div>
  );
}
