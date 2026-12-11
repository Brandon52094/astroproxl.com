/**
 * today.ts — "today" in the READER's time zone.
 *
 * The server runs on UTC. After 4 PM Pacific, UTC is already tomorrow, so a
 * server-clock "today" drops the reader's own today from the reading window
 * and prints the wrong date in the prompt. The browser sends its IANA zone
 * (e.g. "America/Los_Angeles"); everything that asks "is this date in the
 * window?" uses the helpers here, so the engine and the date validator agree.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** A usable IANA zone, or undefined (= UTC) for anything missing or invalid. */
export function safeTimeZone(zone: unknown): string | undefined {
  if (typeof zone !== "string" || !zone.trim() || zone.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/** Midnight (as a UTC timestamp) of the reader's current calendar day. */
export function readerTodayUTC(zone?: string | null, now: Date = new Date()): number {
  const tz = safeTimeZone(zone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

/** Whole days from the reader's today to a calendar day given as a UTC midnight. */
export function daysFromReaderToday(dayUTC: number, zone?: string | null, now: Date = new Date()): number {
  return Math.round((dayUTC - readerTodayUTC(zone, now)) / DAY_MS);
}

/** "Thursday, December 10, 2026" in the reader's zone. */
export function readerTodayLabel(zone?: string | null, now: Date = new Date()): string {
  return now.toLocaleDateString("en-US", {
    timeZone: safeTimeZone(zone) ?? "UTC",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}