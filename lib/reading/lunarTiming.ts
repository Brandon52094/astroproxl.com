// lib/reading/lunarTiming.ts
//
// Narrows each approved date to a time of day, using the classic technique:
// the transiting Moon is the trigger that sets off a slower contact. On the
// date's own calendar day (in the reader's time zone) we find the moment the
// Moon conjoins, opposes, squares, trines or sextiles either the natal point
// being contacted or the transiting planet making the contact.
//
// The Moon only TIMES a date the engine already approved. It never creates a
// date and never changes which dates are used. If no crossing falls on that
// day, the date simply has no peak and the reading gives no time of day.
//
// Server-only (uses the Swiss Ephemeris native module, Moshier flag, so no
// ephemeris files are needed).

import type { DatedWindowEvidence, ReadingRequestBody } from "./engine";
import { natalLongitudes, canonicalPoint } from "./stationContacts";

const SPEED_MOSHIER = 4 | 256;
const DAY_MS = 86_400_000;
const JD_UNIX_EPOCH = 2440587.5;

const MOON_ASPECTS = [
  { name: "conjunct", angle: 0, rank: 5 },
  { name: "opposite", angle: 180, rank: 4 },
  { name: "square", angle: 90, rank: 3 },
  { name: "trine", angle: 120, rank: 2 },
  { name: "sextile", angle: 60, rank: 1 },
] as const;

const msToJd = (ms: number) => ms / DAY_MS + JD_UNIX_EPOCH;
const jdToMs = (jd: number) => (jd - JD_UNIX_EPOCH) * DAY_MS;
const signed = (a: number, b: number) => ((a - b + 540) % 360) - 180;

/** Minutes the zone is ahead of UTC at this instant (e.g. -480 for Pacific in winter). */
function tzOffsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - utcMs) / 60000);
}

function partOfDay(hour: number): string {
  if (hour < 5) return "the early hours";
  if (hour < 12) return "the morning";
  if (hour < 17) return "the afternoon";
  if (hour < 21) return "the evening";
  return "late at night";
}

function safeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/**
 * Sets `peak` on each window whose calendar day contains a Moon crossing.
 * `dayStartUTC(date)` must return the UTC midnight of the window's calendar
 * date (the engine's own date parser), so both agree on which day it is.
 * Returns how many windows were timed.
 */
export function addLunarPeaks(
  windows: DatedWindowEvidence[],
  body: ReadingRequestBody,
  dayStartUTC: (rawDate: string) => number | null,
  now: Date = new Date()
): number {
  let swisseph: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    swisseph = require("swisseph");
  } catch (err) {
    console.warn("[lunarTiming] Swiss Ephemeris unavailable; skipping Moon timing.", err);
    return 0;
  }

  const ids: Record<string, number> = {
    Sun: swisseph.SE_SUN, Mercury: swisseph.SE_MERCURY, Venus: swisseph.SE_VENUS, Mars: swisseph.SE_MARS,
    Jupiter: swisseph.SE_JUPITER, Saturn: swisseph.SE_SATURN, Uranus: swisseph.SE_URANUS,
    Neptune: swisseph.SE_NEPTUNE, Pluto: swisseph.SE_PLUTO, "North Node": swisseph.SE_TRUE_NODE,
  };
  const lonAt = (jd: number, id: number): number | null => {
    const r = swisseph.swe_calc_ut(jd, id, SPEED_MOSHIER);
    return r && !r.error && Number.isFinite(r.longitude) ? r.longitude : null;
  };

  const tz = safeZone(body.timeZone);
  const natal = natalLongitudes(body);
  let timed = 0;

  for (const w of windows) {
    try {
      const dayUTC = dayStartUTC(w.date);
      if (dayUTC === null) continue;
      // Local midnight → next local midnight, for the reader.
      const startMs = dayUTC - tzOffsetMinutes(dayUTC + DAY_MS / 2, tz) * 60000;
      const endMs = startMs + DAY_MS;
      const centerMs = w.jd !== undefined ? jdToMs(w.jd) : startMs + DAY_MS / 2;

      // Targets: each natal point (fixed) and each transiting planet (moving).
      type Target = { label: string; lonAt: (jd: number) => number | null };
      const targets: Target[] = [];
      for (const [transit, point] of w.pairs) {
        const p = canonicalPoint(point);
        const nl = natal.get(p);
        if (nl !== undefined && !targets.some((t) => t.label === `your natal ${p}`)) {
          targets.push({ label: `your natal ${p}`, lonAt: () => nl });
        }
        const id = ids[transit];
        if (id !== undefined && transit !== "Moon" && !targets.some((t) => t.label === `transiting ${transit}`)) {
          targets.push({ label: `transiting ${transit}`, lonAt: (jd) => lonAt(jd, id) });
        }
      }
      if (!targets.length) continue;

      let best: { ms: number; rank: number; text: string } | null = null;
      const step = 1 / 48; // 30 minutes
      const jd0 = msToJd(startMs);
      const jd1 = msToJd(endMs);

      for (const target of targets) {
        for (const asp of MOON_ASPECTS) {
          const branches = asp.angle === 0 || asp.angle === 180 ? [asp.angle] : [asp.angle, -asp.angle];
          for (const off of branches) {
            const err = (jd: number) => {
              const moon = lonAt(jd, swisseph.SE_MOON);
              const tl = target.lonAt(jd);
              return moon === null || tl === null ? null : signed(moon, tl + off);
            };
            let a = jd0;
            let ea = err(a);
            for (let b = jd0 + step; b <= jd1 + 1e-9 && ea !== null; b += step) {
              const eb = err(b);
              if (eb === null) break;
              if (ea * eb <= 0 && Math.abs(ea - eb) < 30) {
                let lo = a, hi = b, elo = ea;
                for (let i = 0; i < 25; i++) {
                  const mid = (lo + hi) / 2;
                  const em = err(mid);
                  if (em === null) break;
                  if (elo * em <= 0) hi = mid;
                  else { lo = mid; elo = em; }
                }
                const ms = jdToMs((lo + hi) / 2);
                // Only moments still ahead of the reader (a peak earlier today is gone).
                if (ms >= Math.max(startMs, now.getTime()) && ms < endMs) {
                  const better =
                    !best || asp.rank > best.rank || (asp.rank === best.rank && Math.abs(ms - centerMs) < Math.abs(best.ms - centerMs));
                  if (better) best = { ms, rank: asp.rank, text: `Moon ${asp.name} ${target.label}` };
                }
              }
              a = b;
              ea = eb;
            }
          }
        }
      }

      if (best) {
        const local = new Date(best.ms + tzOffsetMinutes(best.ms, tz) * 60000);
        const hour = local.getUTCHours();
        const clock = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(best.ms));
        w.peak = `${partOfDay(hour)} — ${best.text} at ${clock}`;
        timed++;
      }
    } catch (err) {
      console.warn(`[lunarTiming] Could not time ${w.date}:`, err);
    }
  }
  return timed;
}