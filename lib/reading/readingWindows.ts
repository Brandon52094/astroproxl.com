// FILE: lib/reading/readingWindows.ts
// ═════════════════════════════════════════════════════════════════════════════
// The calculated half of the reading: the dates it can choose from, the planet
// periods it may mention, and natal placements to start from. The model picks among
// the dates; it never makes one up.
// ═════════════════════════════════════════════════════════════════════════════

import { plainContact, type EvidenceGrade, type DayTone, type ForecastContact, type ForecastWindow } from "./engine";
import { canonicalPoint } from "./triggers";
import { placementLongitude } from "./stationContacts";
import { safeTimeZone } from "@/lib/dailyMoments";
import type { TopicConfig } from "./topics/types";

const DAY_MS = 86_400_000;
const FLAGS = 4 | 256;
const msToJd = (ms: number) => ms / DAY_MS + 2440587.5;
const signed = (a: number, b: number) => ((((a - b + 540) % 360) + 360) % 360) - 180;
/** How many possible dates the model gets to choose from. */
const MAX_WINDOWS = 5;
/** A date window covers the days a transit is within this many degrees of exact. */
const WINDOW_ORB = 1;

const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const MAJOR = new Set(["conjunction", "opposition", "square", "trine", "sextile"]);
const SLOW = new Set(["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);

export type Lens = "love" | "money" | "career" | "general";

/** The points that speak for each topic, most telling first. */
const LENS_POINTS: Record<Lens, string[]> = {
  love: ["Venus", "Moon", "Mars", "Descendant", "Ascendant"],
  money: ["Venus", "Jupiter", "Saturn"],
  career: ["Midheaven", "Sun", "Saturn", "Mars"],
  general: [],
};
/** Which natal placements fill the natal section after the ones the transits hit. */
const LENS_NATAL: Record<Lens, string[]> = {
  love: ["Venus", "Moon", "Mars", "Sun"],
  money: ["Venus", "Jupiter", "Saturn", "Sun"],
  career: ["Sun", "Saturn", "Mars", "Mercury"],
  general: ["Sun", "Moon", "Mercury", "Venus"],
};
const PLANETS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];

export interface DateWindow {
  id: number;
  /** YYYY-MM-DD, the reader's local dates. */
  start: string;
  end: string;
  label: string;
  contact: string;
  target: string;
  lifeArea: string;
  tone: DayTone;
  grade: EvidenceGrade;
  source: string;
  /** Other transits active on the same day. */
  also: string[];
  /** The moving planet, and where it is on the exact day (0–360), for the chart drawing. */
  mover: string;
  moverLongitude: number | null;
  /** The exact day, YYYY-MM-DD. */
  day: string;
}
/** A personal planet on a window's day: their birth sign, and the sign it is moving through then. */
export interface SignPair { windowId: number; planet: string; from: string; to: string }
export interface SkyPeriod { planet: string; sign: string; start: string; end: string }
export interface NatalPlacement { name: string; sign: string; degree: string; house: number | null; longitude: number | null; isAnaretic: boolean }
export interface NatalStar { name: string; longitude: number; shown: boolean }

type RawPlanet = { name: string; sign: string; degree: string; house?: string | number; longitude?: number; isAnaretic?: boolean };

// ── Dates in words ───────────────────────────────────────────────────────────

const monthOf = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
const dayOf = (iso: string) => Number(iso.slice(8, 10));
export const dateLabel = (iso: string) => `${monthOf(iso)} ${dayOf(iso)}`;
export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
/** "December 22", "December 22–23" or "December 30–January 1". */
export function rangeLabel(start: string, end: string): string {
  if (start === end) return dateLabel(start);
  return start.slice(0, 7) === end.slice(0, 7) ? `${dateLabel(start)}–${dayOf(end)}` : `${dateLabel(start)}–${dateLabel(end)}`;
}
/** The line under the title: "December 22 – 30" or "December 28 – January 11". */
export function spanLabel(windows: DateWindow[]): string {
  if (!windows.length) return "";
  const start = windows[0].start, end = windows[windows.length - 1].end;
  if (start === end) return dateLabel(start);
  return start.slice(0, 7) === end.slice(0, 7) ? `${dateLabel(start)} – ${dayOf(end)}` : `${dateLabel(start)} – ${dateLabel(end)}`;
}

// ── Ephemeris ────────────────────────────────────────────────────────────────

type LonAt = (planet: string, ms: number) => number | null;

function loadEphemeris(): LonAt | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    const swe = require("swisseph");
    const ids: Record<string, number> = {
      Sun: swe.SE_SUN, Moon: swe.SE_MOON, Mercury: swe.SE_MERCURY, Venus: swe.SE_VENUS, Mars: swe.SE_MARS,
      Jupiter: swe.SE_JUPITER, Saturn: swe.SE_SATURN, Uranus: swe.SE_URANUS, Neptune: swe.SE_NEPTUNE, Pluto: swe.SE_PLUTO,
    };
    return (planet, ms) => {
      if (ids[planet] === undefined) return null;
      const r = swe.swe_calc_ut(msToJd(ms), ids[planet], FLAGS);
      return r && !r.error && Number.isFinite(r.longitude) ? r.longitude : null;
    };
  } catch {
    return null;
  }
}

const localDate = (timeZone: string) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return (ms: number) => f.format(new Date(ms));
};

// ── The date windows ─────────────────────────────────────────────────────────

const houseNumber = (v: string | number | undefined): number | null => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d]/g, ""));
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null;
};

export function buildDateWindows(args: {
  window: ForecastWindow; topic: TopicConfig; lens: Lens; planets: RawPlanet[]; timeZone?: string | null;
}): DateWindow[] {
  const { window, topic, lens, planets } = args;
  const lonAt = loadEphemeris();
  const toDate = localDate(safeTimeZone(args.timeZone));
  const houses = new Map(planets.map((p) => [canonicalPoint(p.name), houseNumber(p.house)] as const));
  const core = new Set(LENS_POINTS[lens]);
  const topicHouses = lens === "general" ? null : topic.relevantHouses;

  const fit = (c: ForecastContact): number => {
    const house = houses.get(c.target) ?? null;
    return (core.has(c.point) || core.has(c.target) ? 3 : 0) + (house !== null && topicHouses?.has(house) ? 2 : 0) + (core.has(c.mover) ? 1 : 0);
  };
  // Every usable contact on every day, strongest for this topic first. An exact contact beats one that is only in orb.
  const ranked = window.days
    .flatMap((day) => {
      const usable = day.contacts.filter((c) => !c.moon && (c.station || MAJOR.has(c.aspect)));
      return (usable.length ? usable : day.contacts.slice(0, 1)).map((contact) => ({
        day, contact, value: contact.score + fit(contact) * 1.5 + (contact.band === "exact" ? 4 : 0) + day.score * 0.25,
      }));
    })
    .sort((a, b) => b.value - a.value);
  // One contact per day, and never the same transit twice.
  const picked: typeof ranked = [];
  const nameOf = (c: ForecastContact) => `${c.mover}|${c.target}|${c.station ?? c.aspect}`;
  for (const x of ranked) {
    if (picked.length >= MAX_WINDOWS) break;
    if (!picked.some((y) => y.day === x.day || nameOf(y.contact) === nameOf(x.contact))) picked.push(x);
  }
  picked.sort((a, b) => a.day.date.localeCompare(b.day.date));

  const spans = picked.map(({ day, contact: c }) => {
    let start = day.date, end = day.date;
    if (c.station) {
      start = addDays(day.date, -1);
      end = addDays(day.date, 1);
    } else if (c.band === "exact" && lonAt) {
      const exact = lonAt(c.mover, c.at);
      const cap = SLOW.has(c.mover) ? 1 : 2;
      if (exact !== null) {
        const reach = (dir: 1 | -1) => {
          let last = c.at;
          for (let h = 6; h <= cap * 24; h += 6) {
            const at = c.at + dir * h * 3_600_000;
            const lon = lonAt(c.mover, at);
            if (lon === null || Math.abs(signed(lon, exact)) > WINDOW_ORB) break;
            last = at;
          }
          return toDate(last);
        };
        start = reach(-1);
        end = reach(1);
      }
    }
    return { start: start < window.start ? window.start : start, end };
  });
  // Windows never overlap: each keeps its own exact day.
  for (let i = 1; i < spans.length; i++) {
    const day = picked[i].day.date;
    if (spans[i - 1].end >= day) spans[i - 1].end = addDays(day, -1);
    if (spans[i].start <= spans[i - 1].end) spans[i].start = addDays(spans[i - 1].end, 1);
  }

  return picked.map(({ day, contact: c }, i) => {
    const { start, end } = spans[i];
    const isLead = c === day.contacts[0];
    return {
      id: i + 1, start, end, label: rangeLabel(start, end),
      contact: plainContact(c), target: c.target, lifeArea: c.lifeArea, tone: c.tone,
      // An exact or live major transit is at least ACTIVATION. BACKGROUND is only for a genuinely quiet day.
      grade: isLead && day.grade === "EVENT" ? "EVENT" : !c.moon && (c.station || MAJOR.has(c.aspect)) ? "ACTIVATION" : "BACKGROUND",
      source: `Transit ${plainContact(c).replace(" your ", " natal ")}, ${
        c.band === "exact" ? `exact on ${dateLabel(day.date)}${c.time ? ` at ${c.time}` : ""}` : `in effect on ${dateLabel(day.date)}`
      }`,
      mover: c.mover,
      moverLongitude: (() => { const lon = lonAt?.(c.mover, c.at); return typeof lon === "number" ? Math.round(lon * 100) / 100 : null; })(),
      day: day.date,
      also: day.contacts.filter((x) => x !== c && !x.moon && (x.station || MAJOR.has(x.aspect))).slice(0, 2).map(plainContact),
    };
  });
}

// ── Planet periods: when each personal planet is in a sign ───────────────────

export function buildSkyPeriods(window: ForecastWindow, timeZone?: string | null, now = Date.now()): SkyPeriod[] {
  const lonAt = loadEphemeris();
  if (!lonAt) return [];
  const toDate = localDate(safeTimeZone(timeZone));
  const last = Date.parse(`${window.end}T23:59:59Z`);
  const signAt = (planet: string, ms: number) => {
    const lon = lonAt(planet, ms);
    return lon === null ? null : Math.floor(lon / 30) % 12;
  };
  /** The moment a planet leaves its sign, going forward or back from `from`. */
  const edge = (planet: string, from: number, dir: 1 | -1): number | null => {
    const sign = signAt(planet, from);
    let inside = from;
    for (let d = 1; d <= 400; d++) {
      const at = from + dir * d * DAY_MS;
      if (signAt(planet, at) === sign) { inside = at; continue; }
      let a = inside, b = at;
      for (let k = 0; k < 20; k++) {
        const mid = (a + b) / 2;
        if (signAt(planet, mid) === sign) a = mid; else b = mid;
      }
      return b;
    }
    return null;
  };
  const periods: SkyPeriod[] = [];
  for (const planet of ["Mercury", "Venus", "Mars"]) {
    let at = now;
    for (let i = 0; i < 3 && at <= last; i++) {
      const sign = signAt(planet, at), from = edge(planet, at, -1), to = edge(planet, at, 1);
      if (sign === null || from === null || to === null) break;
      periods.push({ planet, sign: SIGNS[sign], start: toDate(from), end: toDate(to) });
      at = to + 3_600_000;
    }
  }
  return periods;
}

/** The planets the guidance may use, with both signs worked out for each window. The Moon changes sign too often to be one of them. */
const GUIDE_PLANETS = ["Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn"];

export function buildSignPairs(windows: DateWindow[], placements: NatalPlacement[], current: Array<{ name: string; sign: string }> = []): SignPair[] {
  const lonAt = loadEphemeris();
  return windows.flatMap((w) => GUIDE_PLANETS.flatMap((planet) => {
    const from = placements.find((p) => p.name === planet)?.sign;
    const lon = lonAt?.(planet, Date.parse(`${w.day}T12:00:00Z`)) ?? null;
    const to = lon !== null ? SIGNS[Math.floor(lon / 30) % 12] : current.find((p) => canonicalPoint(p.name) === planet)?.sign;
    return from && to && SIGNS.includes(from) && SIGNS.includes(to) ? [{ windowId: w.id, planet, from, to }] : [];
  }));
}

// ── Natal placements ─────────────────────────────────────────────────────────

export function readPlacements(planets: RawPlanet[]): NatalPlacement[] {
  return planets.map((p) => {
    const degree = String(p.degree ?? "").replace(/\s*Rx\s*$/i, "");
    const longitude = typeof p.longitude === "number" && Number.isFinite(p.longitude)
      ? ((p.longitude % 360) + 360) % 360
      : placementLongitude(p.sign, degree);
    return {
      name: canonicalPoint(p.name), sign: p.sign, degree, house: houseNumber(p.house),
      longitude: longitude !== null && Number.isFinite(longitude) ? longitude : null, isAnaretic: p.isAnaretic === true,
    };
  });
}

/** Up to four placements: the ones the reading's transits hit first, then the ones that speak for the topic. */
export function pickNatalFocus(placements: NatalPlacement[], windows: DateWindow[], lens: Lens): NatalPlacement[] {
  const names = [...new Set([...windows.map((w) => w.target).filter((t) => PLANETS.includes(t)), ...LENS_NATAL[lens]])];
  return names.flatMap((n) => placements.find((p) => p.name === n) ?? []).slice(0, 4);
}

/** The constellation: the placements the natal section names, plus enough others to draw a shape. */
export function buildStars(placements: NatalPlacement[], focus: NatalPlacement[]): { stars: NatalStar[]; ascendant: number | null } {
  const shown = new Set(focus.map((p) => p.name));
  const order = [...shown, ...["Saturn", "Jupiter", "Pluto", "Mercury", "Mars", "Venus", "Moon", "Sun"].filter((n) => !shown.has(n))];
  const stars = order
    .flatMap((n) => placements.find((p) => p.name === n && p.longitude !== null) ?? [])
    .slice(0, 7)
    .map((p) => ({ name: p.name, longitude: Math.round(p.longitude! * 100) / 100, shown: shown.has(p.name) }));
  return { stars, ascendant: placements.find((p) => p.name === "Ascendant")?.longitude ?? null };
}
