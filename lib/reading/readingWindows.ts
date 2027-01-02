// FILE: lib/reading/readingWindows.ts
// ═════════════════════════════════════════════════════════════════════════════
// The calculated half of the reading: the dates it can choose from, the planet
// periods it may mention, and natal placements to start from. The model picks among
// the dates; it never makes one up.
//
// A date earns its place by setting off one of the reading's stories (stories.ts), or by being a known event signature
// in the trigger library. A quick transit that is neither only fills a gap, and says so (BACKGROUND).
// ═════════════════════════════════════════════════════════════════════════════

import { plainContact, type EvidenceGrade, type DayTone, type ForecastContact, type ForecastWindow } from "./engine";
import { canonicalPoint } from "./triggers";
import { placementLongitude } from "./stationContacts";
import { safeTimeZone } from "@/lib/dailyMoments";
import { samePlace, signatureOf, type ChartPoints, type Story, type StoryTopic } from "./stories";
import { belongs, belongsElsewhere, BIG, ON_TOPIC } from "./topicSort";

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
/** Real points, but never what a reading hangs on by themselves. */
const MINOR_TARGETS = new Set(["South Node", "North Node", "Chiron", "Uranus", "Neptune", "Pluto", "Lilith", "Ceres", "Pallas", "Juno", "Vesta"]);
const HARD = new Set(["conjunction", "opposition", "square"]);
const SLOW = new Set(["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);

export type Lens = "love" | "money" | "career" | "general";

/** The points that speak for each topic, most telling first. */
const LENS_POINTS: Record<Lens, string[]> = {
  love: ["Venus", "Moon", "Mars", "Descendant", "Ascendant"],
  money: ["Venus", "Jupiter", "Saturn"],
  career: ["Midheaven", "Sun", "Saturn", "Mars"],
  general: [],
};
/** The houses each topic happens in (Whole Sign). */
const LENS_HOUSES: Record<Lens, Set<number>> = { love: new Set([5, 7, 8]), money: new Set([2, 8]), career: new Set([6, 10]), general: new Set() };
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
  /** The story this day sets off, as its place in the list of stories; null when it stands alone. */
  story: number | null;
  /** What the trigger library knows this transit for, in this topic. */
  known: { label: string; meaning: string } | null;
  /** What slower techniques say about the same point. */
  proof: string[];
  /** When the Moon sets it off that day, e.g. "the evening". */
  peak: string | null;
  /** The Whole Sign house the moving planet is in that day: where in their life it comes from. */
  through: number | null;
  /** A square, an opposition or a planet stopping: it happens, but it costs something. */
  hard: boolean;
  /** Why this day is about this topic in this chart. Empty when the whole chart is being read. */
  why: string[];
  /** How much it is about this topic: 6 and up is a big one. */
  onTopic: number;
  /** The library's weight for it, 0 when it has no signature. */
  weight: number;
}
/** A planet going backward during the reading, or about to. Dates are the reader's own. */
export interface Retrograde { planet: string; start: string; end: string; running: boolean }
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
  window: ForecastWindow; topic: StoryTopic; lens: Lens; points: ChartPoints; stories: Story[]; timeLord?: string | null; timeZone?: string | null;
}): DateWindow[] {
  const { window, topic, lens, points, stories, timeLord } = args;
  const lonAt = loadEphemeris();
  const toDate = localDate(safeTimeZone(args.timeZone));
  const core = new Set(LENS_POINTS[lens]);

  /** What this contact is worth to this reading: its own strength, what it is known for, and the story it belongs to. */
  const weigh = (day: ForecastWindow["days"][number], contact: ForecastContact) => {
    const known = signatureOf(topic, points, contact);
    const k = stories.findIndex((x) => x.state !== "passing" && (samePlace(x.target, contact.target) || (contact.mover === x.mover && contact.target === x.target)));
    const agree = window.convergences.find((c) => samePlace(c.target, contact.target));
    const ofYear = !!timeLord && (contact.mover === timeLord || contact.target === timeLord);
    const value = contact.score + (known ? known.trigger.weight : 0) + (k >= 0 ? 2 + stories[k].score * (k === 0 ? .6 : .4) : 0) + (agree ? 1.5 : 0) +
      (core.has(contact.point) || core.has(contact.target) ? 3 : 0) + (LENS_HOUSES[lens].has(points.house.get(contact.point) ?? 0) ? 2 : 0) + (contact.station ? (ofYear ? 7 : 2) : 0) - (MINOR_TARGETS.has(contact.target) && !known ? 3 : 0);
    const mine = belongs(topic, points, contact, lonAt?.(contact.mover, contact.at) ?? null);
    // In a topic reading, how much the day is about that topic decides first. How loud it is in the sky comes second.
    // A planet stopping, or a slow one arriving, is the event. The Sun or Mercury passing the same spot is a day it shows.
    const pull = contact.station ? 1.6 : SLOW.has(contact.mover) ? 1.5 : contact.mover === "Venus" || contact.mover === "Mars" ? 1 : .7;
    const ranked = topic === "general" ? value : mine.strength * 3 * pull + value * .5;
    return { day, contact, known, story: k >= 0 ? k : null, agree, ofYear, value: ranked, mine };
  };
  // Only contacts that are exact, or a planet turning around, on that day. In orb isn't a date.
  const ranked = window.allDays
    .flatMap((day) => day.contacts.filter((c) => !c.moon && c.band === "exact" && (c.station || MAJOR.has(c.aspect))).map((c) => weigh(day, c)))
    .filter((x) => x.mine.strength >= ON_TOPIC && !belongsElsewhere(topic, points, x.contact, lonAt?.(x.contact.mover, x.contact.at) ?? null, x.mine.strength))
    .sort((a, b) => b.value - a.value || a.contact.at - b.contact.at);
  const picked: typeof ranked = [];
  const apart = (x: (typeof ranked)[number], days: number) => picked.every((y) => Math.abs(Date.parse(y.day.date) - Date.parse(x.day.date)) >= days * DAY_MS);
  const fresh = (x: (typeof ranked)[number]) => !picked.some((y) => y.contact.mover === x.contact.mover && y.contact.station === x.contact.station && samePlace(y.contact.target, x.contact.target)) &&
    !(x.contact.station && picked.some((y) => y.contact.station && y.contact.mover === x.contact.mover)) && picked.filter((y) => samePlace(y.contact.target, x.contact.target)).length < 2;
  // The day that best sets off the main story comes first; then the strongest that are left.
  const day = (x: (typeof ranked)[number]) => Date.parse(x.day.date);
  const lead = stories[0]?.score >= 5 ? ranked.find((x) => x.story === 0 && (topic === "general" || !ranked.some((y) => y.value > x.value && Math.abs(day(y) - day(x)) < 3 * DAY_MS))) : undefined;
  if (lead) picked.push(lead);
  for (const gap of [3, 2]) for (const x of ranked) {
    if (picked.length >= MAX_WINDOWS) break;
    // A weak day isn't added just to reach a number.
    if (picked.length >= 3 && x.value < ranked[0].value * .45) break;
    if (!picked.includes(x) && apart(x, gap) && fresh(x)) picked.push(x);
  }
  if (!picked.length) {
    // Nothing of this topic's is exact in these weeks. The day the Moon or a quick planet brushes it is a small one, and is called that.
    const small = window.allDays.flatMap((day) => day.contacts.filter((c) => c.band === "exact" && (c.station || MAJOR.has(c.aspect))).map((c) => weigh(day, c))).sort((a, b) => b.mine.strength - a.mine.strength || b.value - a.value)[0];
    const day = window.days[0];
    if (small) picked.push(small); else if (day?.contacts[0]) picked.push(weigh(day, day.contacts[0]));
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

  return picked.map(({ day, contact: c, known, story, agree, ofYear, mine }, i) => {
    const { start, end } = spans[i];
    const slower = agree ? agree.hits.filter((h) => h.technique === "progression" || h.technique === "solarArc").sort((a, b) => a.orb - b.orb).filter((h, n, all) => all.findIndex((x) => x.technique === h.technique) === n).map((h) => h.contact) : [];
    const proof = [...slower, ...(ofYear ? [`${timeLord} is the planet in charge of this year of their life`] : [])];
    const main = story !== null ? stories[story] : null, strong = (known && known.trigger.weight >= 6) || !!c.station || SLOW.has(c.mover);
    // EVENT needs something to happen AND slower techniques agreeing on the same point. One good transit alone is an ACTIVATION.
    const grade: EvidenceGrade = c.moon || mine.strength < ON_TOPIC ? "BACKGROUND" : ((main && main.state !== "passing" && main.proof.length >= 2) || (strong && proof.length >= 1)) ? "EVENT" : main || known || ofYear || (topic !== "general" && mine.strength >= ON_TOPIC) || (core.has(c.target) && HARD.has(c.aspect)) ? "ACTIVATION" : "BACKGROUND";
    const moon = day.contacts.find((x) => x.moon && x.band === "exact" && samePlace(x.target, c.target)) ?? null;
    return {
      id: i + 1, start, end, label: rangeLabel(start, end),
      contact: plainContact(c), target: c.target, lifeArea: c.lifeArea, tone: c.tone,
      grade,
      source: `Transit ${plainContact(c).replace(" your ", " natal ")}, ${
        c.band === "exact" ? `exact on ${dateLabel(day.date)}${c.time ? ` at ${c.time}` : ""}` : `in effect on ${dateLabel(day.date)}`
      }`,
      mover: c.mover,
      moverLongitude: (() => { const lon = lonAt?.(c.mover, c.at); return typeof lon === "number" ? Math.round(lon * 100) / 100 : null; })(),
      day: day.date,
      also: day.contacts.filter((x) => x !== c && !x.moon && (x.station || MAJOR.has(x.aspect))).slice(0, 2).map(plainContact),
      story, known: known && { label: known.trigger.label, meaning: known.trigger.meaning }, proof, peak: moon?.partOfDay ?? null,
      through: (() => { const lon = lonAt?.(c.mover, c.at), asc = points.longitude.get("Ascendant"); return typeof lon === "number" && asc !== undefined ? ((Math.floor(lon / 30) - Math.floor(asc / 30) + 12) % 12) + 1 : null; })(),
      hard: !!c.station || c.aspect === "square" || c.aspect === "opposition",
      why: mine.why.filter((x) => x !== known?.trigger.label).slice(0, 2), onTopic: mine.strength, weight: known && !/^(?:life|amp)\./.test(known.trigger.id) ? known.trigger.weight : 0,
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

/** Mercury, Venus and Mars (and the planet in charge of their year) going backward at any point in the window, with both turning days. */
export function buildRetrogrades(window: ForecastWindow, timeLord?: string | null, timeZone?: string | null, now = Date.now()): Retrograde[] {
  const lonAt = loadEphemeris();
  if (!lonAt) return [];
  const toDate = localDate(safeTimeZone(timeZone)), last = Date.parse(`${window.end}T23:59:59Z`);
  const back = (planet: string, ms: number) => { const a = lonAt(planet, ms - 3_600_000), b = lonAt(planet, ms + 3_600_000); return a !== null && b !== null && signed(b, a) < 0; };
  /** The day it turns, looking forward or back from a moment inside (or before) the retrograde. */
  const turn = (planet: string, from: number, dir: 1 | -1, want: boolean): number | null => {
    for (let d = 1; d <= 260; d++) {
      if (back(planet, from + dir * d * DAY_MS) !== want) continue;
      let a = from + dir * (d - 1) * DAY_MS, b = from + dir * d * DAY_MS;
      for (let k = 0; k < 16; k++) { const mid = (a + b) / 2; if (back(planet, mid) === want) b = mid; else a = mid; }
      return b;
    }
    return null;
  };
  const planets = [...new Set(["Mercury", "Venus", "Mars", ...(timeLord && PLANETS.includes(timeLord) ? [timeLord] : [])])].filter((p) => p !== "Sun" && p !== "Moon");
  return planets.flatMap((planet): Retrograde[] => {
    const running = back(planet, now), start = running ? turn(planet, now, -1, false) : turn(planet, now, 1, true);
    if (start === null || (!running && start > last)) return [];
    const end = turn(planet, running ? now : start + DAY_MS, 1, false);
    return end === null ? [] : [{ planet, start: toDate(start), end: toDate(end), running }];
  });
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


/**
 * Is this topic busy, or quiet? Busy takes a slow story that's really about it, or a day that is a big one for it:
 * a planet stopping, or a signature the library gives real weight. A quick planet passing by isn't a big trigger.
 */
export function isQuiet(topic: StoryTopic, stories: Story[], windows: DateWindow[]): boolean {
  if (topic === "general") return false;
  const story = stories.some((x) => !x.life && x.state !== "passing" && x.score >= 4.5 && (x.state === "at its peak" || x.orb <= 1.5));
  return !story && !windows.some((w) => w.onTopic >= BIG && (/ stations /.test(w.contact) || SLOW.has(w.mover) || w.weight >= 6));
}
