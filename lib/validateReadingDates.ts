// From the tiny shared module (not engine.ts), so the engine and this file use
// one window and never import each other.
import { FORWARD_WINDOW_DAYS } from "@/lib/reading/window";
import { readerTodayUTC } from "@/lib/reading/today";
import { natalLongitudes, stationContacts } from "@/lib/reading/stationContacts";

/**
 * validateReadingDates.ts
 *
 * Provenance guard for JXL.
 *
 * THE DATE RULE:
 * The model may return one or more dated windows, but EVERY emitted date
 * must trace to an exact date calculated and supplied by the astrology engine.
 *
 * This file enforces that rule after generation.
 *
 * What this guarantees:
 * every date that survives into a window or dated directive matches an
 * approved calculator-supplied date.
 *
 * What this does NOT do:
 * judge whether the interpretation itself is correct.
 *
 * Valid date sources:
 *   1. upcomingTrigger.date
 *      — exact transit-to-natal aspect
 *
 *   2. planetaryStations[].stationDate
 *      — only when the station is on, or in tight aspect to, a natal point
 *
 *   3. transitAspects[].exactDate
 *      — ephemeris-computed exact transit dates
 *
 *   4. transitsToAngles[].exactDate
 *      — calculator-computed exact angle contacts
 *
 *   5. lunarReturn.date
 *      — exact ephemeris-solved Lunar Return
 *
 *   6. solarReturn.sunReturnDate
 *      — exact ephemeris-solved Solar Return
 *
 *   7. eclipseActivations[].eclipseDate
 *      — chart-activating eclipses supplied by the ephemeris
 */

/** Minimal shape this module needs — a subset of JxlAskBody. */
interface DateProvenanceInput {
  /** The reader's IANA time zone; "today" is their today, matching the engine. */
  timeZone?: string | null;

  upcomingTrigger?: {
    date?: string | null;
    exactJulianDay?: number | null;
    transitPlanet?: string;
    natalPlanet?: string;
    aspect?: string;
  } | null;

  /** Natal placements, so stations in aspect to a natal point can be recognised. */
  tropical?: { planets?: Array<{ name: string; sign: string; degree: string }> } | null;

  planetaryStations?: Array<{
    planet?: string;
    stationDate?: string | null;
    degree?: string | null;
    sign?: string | null;
    natalPlanetHit?: string | null;
    natalHouse?: number | null;
    orbDegrees?: number | null;
  }> | null;

  transitsToAngles?: Array<{
    transitPlanet?: string;
    angle?: string;
    angleSign?: unknown;
    angleDegree?: unknown;
    aspectType?: string;
    orb?: number | null;
    isApplying?: boolean;
    exactDate?: string | null;
    exactJulianDay?: number | null;
  }> | null;

  lunarReturn?: {
    date?: string | null;
    daysUntil?: number | null;
  } | null;

  solarReturn?: {
    sunReturnDate?: string | null;
  } | null;

  eclipseActivations?: Array<{
    eclipseDate?: string | null;
    eclipseType?: string;
    activatedPlanet?: string;
  }> | null;
}

/** Aspect carrying a real, ephemeris-computed exact date. */
interface AspectAnchor {
  transitPlanet?: string;
  natalPlanet?: string;
  exactDate?: string | null;
  daysUntilExact?: number | null;
}

interface ParsedDate {
  month: number; // 1-12
  day: number; // 1-31
  year: number | null; // null when the string carried no year (e.g. "August 3")
}

export interface ValidDate {
  raw: string;
  parsed: ParsedDate | null; // null means the SUPPLIED date failed to parse — logged upstream
  source: string; // e.g. "upcomingTrigger", "station:Mars", "aspect:Venus-Sun"
}

export interface ValidDateIndex {
  dates: ValidDate[];
  /** Supplied dates we couldn't parse. Surfacing these catches an ephemeris
   *  date-format that our parser doesn't understand — a real bug that would
   *  otherwise cause silent false drops. */
  unparseableSupplied: string[];
}

const MS_PER_DAY = 86_400_000;

/**
 * Exact calculator dates should be echoed exactly.
 *
 * Ranges remain supported: a marker such as
 * [[DATE: August 20-August 24]]
 * passes when an approved exact anchor falls inside that range.
 *
 * For single-date markers, however, no ±day drift is allowed.
 */
const DEFAULT_TOLERANCE_DAYS = 0;

/**
 * Longest range a marker may span. Slow-planet windows are ±2 weeks, so 21
 * days covers every legitimate window. Without a cap, "[[DATE: Dec 1 - Jan 31]]"
 * passed because one approved date fell somewhere inside two months.
 */
const MAX_RANGE_DAYS = 21;

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8,
  sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** Lowercase, drop ordinal suffixes and commas, collapse whitespace. */
function scrub(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function norm(month: number, day: number, year: number | null): ParsedDate | null {
  if (!Number.isFinite(month) || month < 1 || month > 12) return null;
  if (!Number.isFinite(day) || day < 1 || day > 31) return null;
  if (year !== null && (year < 1900 || year > 2200)) return null;
  return { month, day, year };
}

/**
 * Parse a loose date string into {month, day, year?}. Handles the formats the
 * model and a typical ephemeris actually emit: "August 3", "August 3, 2026",
 * "Aug 3", "3 August 2026", ISO "2026-08-03", "8/3", "8/3/2026", "8/3/26".
 * Returns null on anything it can't confidently read — the caller treats an
 * unparseable emitted date as unsupported (conservative), and an unparseable
 * supplied date as a logged data-format warning.
 */
export function parseLooseDate(input: string | null | undefined): ParsedDate | null {
  if (!input) return null;
  const s = scrub(input);
  if (!s) return null;

  let m: RegExpMatchArray | null;

  // ISO: 2026-08-03
  m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return norm(+m[2], +m[3], +m[1]);

  // Numeric: 8/3, 8/3/2026, 8/3/26
  m = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
    return norm(+m[1], +m[2], year);
  }

  // Month-name first: "august 3", "aug 3 2026"
  m = s.match(/\b([a-z]{3,9})\s+(\d{1,2})(?:\s+(\d{4}))?\b/);
  if (m && MONTHS[m[1]]) return norm(MONTHS[m[1]], +m[2], m[3] ? +m[3] : null);

  // Day first: "3 august", "3 august 2026"
  m = s.match(/\b(\d{1,2})\s+([a-z]{3,9})(?:\s+(\d{4}))?\b/);
  if (m && MONTHS[m[2]]) return norm(MONTHS[m[2]], +m[1], m[3] ? +m[3] : null);

  return null;
}

/**
 * Smallest absolute day-gap between two parsed dates. When a year is missing on
 * either side we try neighbouring years and take the minimum, so a station on
 * Dec 31 still matches a model "January 1" across the boundary.
 */
function minDayDiff(a: ParsedDate, b: ParsedDate): number {
  const currentYear = new Date().getUTCFullYear();
  const aYears = a.year !== null ? [a.year] : [currentYear - 1, currentYear, currentYear + 1];
  const bYears = b.year !== null ? [b.year] : [currentYear - 1, currentYear, currentYear + 1];
  let best = Infinity;
  for (const ay of aYears) {
    for (const by of bYears) {
      const diff = Math.abs(Date.UTC(ay, a.month - 1, a.day) - Date.UTC(by, b.month - 1, b.day)) / MS_PER_DAY;
      if (diff < best) best = diff;
    }
  }
  return best;
}

/**
 * Does this supplied date fall inside the engine's forward-reading window?
 *
 * Prefers a numeric `daysUntil` when the caller already computed one — it's
 * the same number the engine uses to decide what to include in the reading.
 * Otherwise falls back to parsing the raw date and comparing against today's
 * UTC midnight.
 *
 * The window is inclusive on both ends: today (daysUntil = 0) through
 * FORWARD_WINDOW_DAYS.
 */
function isWithinForwardWindow(
  raw: string | null | undefined,
  daysUntil?: number | null,
  timeZone?: string | null
): boolean {
  if (!raw) return false;

  if (typeof daysUntil === "number" && Number.isFinite(daysUntil)) {
    return daysUntil >= 0 && daysUntil <= FORWARD_WINDOW_DAYS;
  }

  const parsed = parseLooseDate(raw);
  if (!parsed) return false;

  const now = new Date();

  // The reader's today (not the server's UTC day), the same as the engine.
  const todayUTC = readerTodayUTC(timeZone, now);

  const year = parsed.year ?? new Date(todayUTC).getUTCFullYear();

  const anchorUTC = Date.UTC(
    year,
    parsed.month - 1,
    parsed.day
  );

  const gap = (anchorUTC - todayUTC) / MS_PER_DAY;

  return gap >= 0 && gap <= FORWARD_WINDOW_DAYS;
}

/**
 * Collect every date the model is ALLOWED to anchor to, tagged by source.
 * Stations without a natal hit are excluded — per THE DATE RULE they are not a
 * valid anchor.
 */
export function buildValidDateIndex(
  body: DateProvenanceInput,
  aspects: AspectAnchor[] = [],
): ValidDateIndex {
  const dates: ValidDate[] = [];
  const unparseableSupplied: string[] = [];

  const add = (raw: string | null | undefined, source: string) => {
    if (!raw || !raw.trim()) return;
    const parsed = parseLooseDate(raw);
    if (!parsed) unparseableSupplied.push(`${source}="${raw.trim()}"`);
    dates.push({ raw: raw.trim(), parsed, source });
  };

  // Source 1 — NEXT EXACT ASPECT
  if (isWithinForwardWindow(body.upcomingTrigger?.date, null, body.timeZone)) {
    add(body.upcomingTrigger?.date, "upcomingTrigger");
  }

  // Source 2 — stations that touch the chart: on a natal point, or in tight
  // aspect to one (the same rule the engine uses, from stationContacts.ts).
  const natalLon = natalLongitudes(body);
  for (const s of body.planetaryStations ?? []) {
    if (
      s?.stationDate &&
      isWithinForwardWindow(s.stationDate, null, body.timeZone) &&
      (s.natalPlanetHit || stationContacts(s, natalLon).length > 0)
    ) {
      add(s.stationDate, `station:${s.planet ?? "?"}`);
    }
  }

  // Source 3 — transit-to-natal aspect exact dates (ephemeris-computed).
  for (const a of aspects) {
    if (!a?.exactDate) continue;

    if (isWithinForwardWindow(a.exactDate, a.daysUntilExact, body.timeZone)) {
      add(a.exactDate, `aspect:${a.transitPlanet ?? "?"}-${a.natalPlanet ?? "?"}`);
    }
  }

  // Source 4 — exact transit-to-angle contacts.
  //
  // Only calculator-supplied exact dates qualify.
  // The route only attaches exactDate to future/applying contacts;
  // separating contacts therefore cannot manufacture future anchors.
  for (const t of body.transitsToAngles ?? []) {
    if (!t?.exactDate) continue;

    // Keep this consistent with the engine's angle activation threshold.
    if (typeof t.orb === "number" && Math.abs(t.orb) >= 2) {
      continue;
    }
    if (!isWithinForwardWindow(t.exactDate, null, body.timeZone)) continue;

    add(t.exactDate, `angle:${t.transitPlanet ?? "?"}-${t.angle ?? "?"}`);
  }

  // Source 5 — exact Lunar Return.
  //
  // Lunar Return is ephemeris-calculated from the transiting Moon
  // returning to the user's exact natal Moon longitude.
  if (
    body.lunarReturn?.date &&
    isWithinForwardWindow(
      body.lunarReturn.date,
      body.lunarReturn.daysUntil,
      body.timeZone
    )
  ) {
    add(
      body.lunarReturn.date,
      "lunarReturn"
    );
  }

  // Source 6 — exact Solar Return.
  //
  // Only expose it as a dated prediction anchor when it falls inside
  // the same forward-reading window used elsewhere.
  if (
    body.solarReturn?.sunReturnDate &&
    isWithinForwardWindow(
      body.solarReturn.sunReturnDate,
      null,
      body.timeZone
    )
  ) {
    add(
      body.solarReturn.sunReturnDate,
      "solarReturn"
    );
  }

  // Source 7 — eclipse activations.
  //
  // Eclipse dates come from supplied astronomical eclipse data and are
  // only admitted when they activate the user's chart and fall inside
  // the current reading horizon.
  for (const eclipse of body.eclipseActivations ?? []) {
    if (
      eclipse?.eclipseDate &&
      isWithinForwardWindow(eclipse.eclipseDate, null, body.timeZone)
    ) {
      add(
        eclipse.eclipseDate,
        `eclipse:${eclipse.eclipseType ?? "?"}-${eclipse.activatedPlanet ?? "?"}`
      );
    }
  }

  return { dates, unparseableSupplied };
}

/**
 * THE approved list for a reading: exactly the dates the engine offered the
 * model (computeReadingEvidence → datedWindows). Building the index from the
 * engine's own output means the engine and the validator can never disagree —
 * a Moon contact, an off-topic station or a lunar return the engine left out
 * can't slip through here.
 */
export function buildIndexFromEvidence(windows: Array<{ date: string; trigger?: string }>): ValidDateIndex {
  const dates: ValidDate[] = [];
  const unparseableSupplied: string[] = [];
  for (const w of windows) {
    const raw = String(w.date ?? "").trim();
    if (!raw) continue;
    const parsed = parseLooseDate(raw);
    if (!parsed) unparseableSupplied.push(`evidence="${raw}"`);
    dates.push({ raw, parsed, source: w.trigger ? `evidence: ${w.trigger.slice(0, 80)}` : "evidence" });
  }
  return { dates, unparseableSupplied };
}

/**
 * Is an emitted date traceable to a supplied one?
 *
 *   1. When both dates parse, ONLY the parsed comparison counts (within
 *      toleranceDays, 0 by default).
 *   2. When either side fails to parse, the normalized strings must be EQUAL.
 *
 * Substring matching was removed: it accepted "December 2" because
 * "December 20" was approved, and bare "December" or "2026" as well.
 */
export function checkDateSupported(
  dateStr: string | null | undefined,
  index: ValidDateIndex,
  toleranceDays: number = DEFAULT_TOLERANCE_DAYS,
): { supported: boolean; source?: string } {
  if (!dateStr || !dateStr.trim()) return { supported: false };

  const normEmitted = scrub(dateStr);
  const parsedEmitted = parseLooseDate(dateStr);

  for (const v of index.dates) {
    if (parsedEmitted && v.parsed) {
      // Both readable: the calendar dates must match.
      if (minDayDiff(parsedEmitted, v.parsed) <= toleranceDays) {
        return { supported: true, source: v.source };
      }
      continue;
    }
    // One side unreadable: exact normalized text only.
    const normValid = scrub(v.raw);
    if (normValid && normValid === normEmitted) {
      return { supported: true, source: v.source };
    }
  }

  return { supported: false };
}

/* ────────────────────────────────────────────────────────────────────────────
 * INLINE MARKER SUPPORT — for the /api/readings route
 *
 * That route embeds dates in prose as [[DATE: June 28]] or [[DATE: June 28-July 3]]
 * rather than in structured fields. These helpers extract those markers and
 * validate each — including ranges, where support means a supplied anchor date
 * falls inside the range (± tolerance).
 * ──────────────────────────────────────────────────────────────────────────── */

/** Pull the inner text of every [[DATE: ...]] marker in a content string. */
export function extractDateMarkers(content: string): string[] {
  const out: string[] = [];
  const re = /\[\[\s*DATE\s*:\s*([^\]]+?)\s*\]\]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) out.push(m[1].trim());
  return out;
}

function toOrdinalDay(p: ParsedDate, refYear: number): number {
  const y = p.year ?? refYear;
  return Date.UTC(y, p.month - 1, p.day) / MS_PER_DAY;
}

/** Does a supplied anchor fall within [start, end] (± tolerance)? Handles a
 *  missing year on any side and a range that wraps across the year boundary. */
function anchorInRange(anchor: ParsedDate, start: ParsedDate, end: ParsedDate, tolDays: number): boolean {
  const currentYear = new Date().getUTCFullYear();
  const refYear = anchor.year ?? start.year ?? end.year ?? currentYear;
  const a = toOrdinalDay(anchor, refYear);
  const s = toOrdinalDay(start, refYear);
  let e = toOrdinalDay(end, refYear);
  if (e < s) e += 365; // range wraps Dec→Jan
  // Try the anchor in the same, previous, and next year to survive wrap.
  return [a, a + 365, a - 365].some((x) => x >= s - tolDays && x <= e + tolDays);
}

/** Length of a range in days, handling a missing year and a Dec→Jan wrap. */
function rangeSpanDays(start: ParsedDate, end: ParsedDate): number {
  const refYear = start.year ?? end.year ?? new Date().getUTCFullYear();
  const s = toOrdinalDay(start, refYear);
  let e = toOrdinalDay(end, end.year ?? refYear);
  if (e < s) e += 365;
  return e - s;
}

/**
 * Is a single marker's date (or range) traceable to supplied data?
 * Ranges are split on hyphen, en/em dash, or the word "to". This assumes the
 * month-name date format your prompt uses ("June 28-July 3"); a purely numeric
 * "6-28" would be misread as a range, but your prose uses month names.
 */
export function checkMarkerSupported(
  marker: string,
  index: ValidDateIndex,
  toleranceDays: number = DEFAULT_TOLERANCE_DAYS,
): boolean {
  // ISO dates contain hyphens, so they must be handled before the range split
  // below — otherwise "2026-12-14" splits into "2026" / "12" / "14" and an
  // exactly-copied approved date is rejected.
  const isoDates = marker.match(/\d{4}-\d{1,2}-\d{1,2}/g) ?? [];
  if (isoDates.length === 1 && marker.replace(isoDates[0], "").trim() === "") {
    return checkDateSupported(isoDates[0], index, toleranceDays).supported;
  }
  if (isoDates.length === 2) {
    const start = parseLooseDate(isoDates[0]);
    const end = parseLooseDate(isoDates[1]);
    if (!start || !end || rangeSpanDays(start, end) > MAX_RANGE_DAYS) return false;
    return index.dates.some((v) => v.parsed && anchorInRange(v.parsed, start, end, toleranceDays));
  }

  const parts = marker
    .split(/\s*(?:–|—|-|\bto\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    let start = parseLooseDate(parts[0]);
    let end = parseLooseDate(parts[parts.length - 1]);
    // "December 20-24": the end inherits the start's month.
    if (start && !end && /^\d{1,2}$/.test(parts[parts.length - 1])) {
      end = { month: start.month, day: +parts[parts.length - 1], year: start.year };
    }
    if (start && end) {
      if (rangeSpanDays(start, end) > MAX_RANGE_DAYS) return false;
      for (const v of index.dates) {
        if (v.parsed && anchorInRange(v.parsed, start, end, toleranceDays)) return true;
      }
      // A range whose endpoint verbatim-matches an anchor also counts.
      return (
        checkDateSupported(parts[0], index, toleranceDays).supported ||
        checkDateSupported(parts[parts.length - 1], index, toleranceDays).supported
      );
    }
    // One endpoint unparseable — accept if either half is supported on its own.
    return parts.some((p) => checkDateSupported(p, index, toleranceDays).supported);
  }

  return checkDateSupported(marker, index, toleranceDays).supported;
}

/** Every [[DATE: ...]] marker in the content that does NOT trace to supplied data. */
export function findUnsupportedMarkers(
  content: string,
  index: ValidDateIndex,
  toleranceDays: number = DEFAULT_TOLERANCE_DAYS,
): string[] {
  return extractDateMarkers(content).filter((mk) => !checkMarkerSupported(mk, index, toleranceDays));
}
/* ────────────────────────────────────────────────────────────────────────────
 * PLAIN-WORDS DATES — "December 28" written without a [[DATE:]] marker.
 * The recap writes dates in plain words, so those must be checked too.
 * ──────────────────────────────────────────────────────────────────────────── */

const PLAIN_DATE_RE =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*[-–—]\s*\d{1,2})?(?:,?\s+\d{4})?\b/gi;

/** Plain-written dates (outside [[DATE:]] markers) that don't trace to supplied data. */
export function findUnsupportedPlainDates(
  content: string,
  index: ValidDateIndex,
  toleranceDays: number = DEFAULT_TOLERANCE_DAYS,
): string[] {
  const withoutMarkers = content.replace(/\[\[\s*DATE\s*:[^\]]*\]\]/gi, " ");
  const found = withoutMarkers.match(PLAIN_DATE_RE) ?? [];
  return [...new Set(found.map((d) => d.trim()))].filter((d) => !checkMarkerSupported(d, index, toleranceDays));
}

/**
 * Remove plain-written dates that don't trace to supplied data, keeping the
 * sentence readable: "settles by December 2" → "settles soon". The last line of
 * defence after the correction pass, so an invented date in the recap is never
 * delivered (previously it was only logged).
 */
export function stripUnsupportedPlainDates(
  content: string,
  index: ValidDateIndex,
  toleranceDays: number = DEFAULT_TOLERANCE_DAYS,
): string {
  const bad = findUnsupportedPlainDates(content, index, toleranceDays);
  let out = content;
  for (const d of bad) {
    const esc = d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(
      new RegExp(`\\b(on|around|by|near|from|after|before|until)\\s+${esc}`, "gi"),
      (_m, prep: string) => (prep[0] === prep[0].toUpperCase() ? "Soon" : "soon"),
    );
    out = out.replace(new RegExp(`,?\\s*${esc}`, "gi"), "");
  }
  return out.replace(/[ \t]{2,}/g, " ").replace(/\s+([.,;:])/g, "$1");
}

/* ────────────────────────────────────────────────────────────────────────────
 * BARE MONTH NAMES — "builds toward February", "by late January".
 * A month with no day is still a timing claim. It passes only when an approved
 * date falls in that month, or it is the reader's current month. Capitalised
 * names only, so "march forward" isn't caught; "May" is left out (a verb).
 * ──────────────────────────────────────────────────────────────────────────── */

const MONTH_WORD_RE =
  /\b(January|February|March|April|June|July|August|September|October|November|December)\b(?!\.?\s+\d)/g;

/** Month names the reading points to without an approved date in that month. */
export function findUnsupportedMonthMentions(
  content: string,
  index: ValidDateIndex,
  readerMonth: number, // 1-12, from the reader's today
): string[] {
  const text = content.replace(/\[\[\s*DATE\s*:[^\]]*\]\]/gi, " ");
  const okMonths = new Set<number>([readerMonth]);
  for (const v of index.dates) if (v.parsed) okMonths.add(v.parsed.month);
  const bad = new Set<string>();
  for (const m of text.matchAll(MONTH_WORD_RE)) {
    if (!okMonths.has(MONTHS[m[1].toLowerCase()])) bad.add(m[1]);
  }
  return [...bad];
}