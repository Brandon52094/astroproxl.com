// lib/dailyMoments.ts
//
// Today's timed moment for the daily horoscope. Scans the REST of the reader's
// local day (from now until their midnight) with the Swiss Ephemeris and finds
// the moments a fast planet or the Moon lands exactly on a key point of their
// chart, or a planet stations right on one. The strongest becomes the locked
// sentence's timing ("around 9:40 PM").
//
// Honesty rule: if nothing exact happens in the rest of the day, there is NO
// moment, and the horoscope is shown in full with no lock. A paywall that
// sometimes hides nothing would cost more trust than it earns.
//
// Server-only (Swiss Ephemeris native module, Moshier flag: no ephemeris files).

import { placementLongitude, canonicalPoint } from "@/lib/reading/stationContacts";

export interface DailyMoment {
  /** Local clock time, rounded to 5 minutes: "9:40 PM". */
  time: string;
  /** "the morning" | "the afternoon" | "the evening" | "late tonight" … */
  partOfDay: string;
  /** For the logs / basis: "Sun conjunction natal Midheaven". */
  contact: string;
  /** The part of life the contact touches, in plain words. */
  lifeArea: string;
  lean: "opportunity" | "pressure" | "turning point";
  /** The planet running their year is involved. */
  touchesYear: boolean;
  /** UTC ms of the exact moment. */
  at: number;
  score: number;
}

const FLAGS = 4 | 256; // Moshier + speed
const DAY_MS = 86_400_000;
const JD_UNIX = 2440587.5;
const msToJd = (ms: number) => ms / DAY_MS + JD_UNIX;
const jdToMs = (jd: number) => (jd - JD_UNIX) * DAY_MS;
const signed = (a: number, b: number) => ((a - b + 540) % 360) - 180;

const FAST = ["Sun", "Mercury", "Venus", "Mars"] as const;
const STATIONERS = ["Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"] as const;
const TARGETS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Ascendant", "Midheaven"];

const ASPECTS = [
  { name: "conjunction", angle: 0, weight: 2, hard: true },
  { name: "opposition", angle: 180, weight: 2, hard: true },
  { name: "square", angle: 90, weight: 1, hard: true },
  { name: "trine", angle: 120, weight: 0.5, hard: false },
  { name: "sextile", angle: 60, weight: 0.5, hard: false },
] as const;

/** Each natal point as a part of life, in plain words. */
const POINT_LIFE: Record<string, string> = {
  Sun: "your drive and how you shine",
  Moon: "your feelings, home and what you need",
  Mercury: "messages, conversations and decisions",
  Venus: "relationships, money and what you enjoy",
  Mars: "your energy, effort and how you push",
  Jupiter: "growth, luck and the bigger picture",
  Saturn: "responsibilities, limits and commitments",
  Ascendant: "how you come across and the way you start things",
  Midheaven: "your work, reputation and being seen",
};

function tzOffsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Math.round((Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) - utcMs) / 60000);
}

export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function partOfDay(hour: number): string {
  if (hour < 5) return "late tonight";
  if (hour < 12) return "the morning";
  if (hour < 17) return "the afternoon";
  if (hour < 21) return "the evening";
  return "tonight";
}

export interface DailyMomentInput {
  /** YYYY-MM-DD, the reader's local date. */
  localDate: string;
  timeZone?: string | null;
  /** `longitude` (exact, from the calculator) is used when present; the sign + degree text is a fallback
   *  that is only accurate to the arc-minute (up to ~24 minutes of clock time for a Sun contact). */
  tropicalPlanets: Array<{ name: string; sign: string; degree: string; longitude?: number }>;
  timeLord?: string | null;
  now?: Date;
}

/** The strongest exact moment in the rest of the reader's day, or null. */
export function findDailyMoment(input: DailyMomentInput): DailyMoment | null {
  let swisseph: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    swisseph = require("swisseph");
  } catch (err) {
    console.warn("[dailyMoments] Swiss Ephemeris unavailable:", err);
    return null;
  }
  const ids: Record<string, number> = {
    Sun: swisseph.SE_SUN, Moon: swisseph.SE_MOON, Mercury: swisseph.SE_MERCURY, Venus: swisseph.SE_VENUS,
    Mars: swisseph.SE_MARS, Jupiter: swisseph.SE_JUPITER, Saturn: swisseph.SE_SATURN, Uranus: swisseph.SE_URANUS,
    Neptune: swisseph.SE_NEPTUNE, Pluto: swisseph.SE_PLUTO,
  };
  const calc = (jd: number, name: string): { lon: number; speed: number } | null => {
    const r = swisseph.swe_calc_ut(jd, ids[name], FLAGS);
    return r && !r.error && Number.isFinite(r.longitude) ? { lon: r.longitude, speed: r.longitudeSpeed } : null;
  };

  const tz = safeTimeZone(input.timeZone);
  const now = input.now ?? new Date();
  const timeLord = canonicalPoint(input.timeLord ?? "");

  // The reader's local day: [max(now, local midnight), next local midnight).
  const [y, m, d] = input.localDate.split("-").map(Number);
  if (!y || !m || !d) return null;
  const dayUTC = Date.UTC(y, m - 1, d);
  const startOfDay = dayUTC - tzOffsetMinutes(dayUTC + DAY_MS / 2, tz) * 60000;
  const start = Math.max(startOfDay, now.getTime());
  const end = startOfDay + DAY_MS;
  if (end - start < 15 * 60000) return null;

  // Natal targets: personal points, the angles, and the planet running their year.
  const natal = new Map<string, number>();
  for (const p of input.tropicalPlanets) {
    const name = canonicalPoint(p.name);
    const lon =
      typeof p.longitude === "number" && Number.isFinite(p.longitude)
        ? ((p.longitude % 360) + 360) % 360
        : placementLongitude(p.sign, String(p.degree).replace(/\s*Rx\s*$/i, ""));
    if (lon !== null) natal.set(name, lon);
  }
  const targetNames = [...new Set([...TARGETS, timeLord].filter((t) => t && natal.has(t)))];

  const found: DailyMoment[] = [];
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  const hourIn = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" });
  const describe = (at: number) => {
    const rounded = Math.round(at / 300000) * 300000; // nearest 5 minutes
    return { time: fmt.format(new Date(rounded)), partOfDay: partOfDay(Number(hourIn.format(new Date(at)))) };
  };

  // 1. Exact contacts: fast planets (any major aspect) and the Moon (meetings only).
  const STEP = 1 / 72; // 20 minutes
  const jd0 = msToJd(start);
  const jd1 = msToJd(end);
  const movers: Array<{ name: string; aspects: typeof ASPECTS[number][]; targets: string[] }> = [
    ...FAST.map((name) => ({ name, aspects: [...ASPECTS], targets: targetNames })),
    {
      name: "Moon",
      aspects: ASPECTS.filter((a) => a.name === "conjunction" || a.name === "opposition" || a.name === "square"),
      targets: targetNames.filter((t) => ["Sun", "Moon", "Ascendant", "Midheaven"].includes(t) || t === timeLord),
    },
  ];
  for (const mover of movers) {
    for (const target of mover.targets) {
      if (target === mover.name) continue; // a planet on its own natal place is its return, not a daily moment
      const tLon = natal.get(target)!;
      for (const asp of mover.aspects) {
        const branches = asp.angle === 0 || asp.angle === 180 ? [asp.angle] : [asp.angle, -asp.angle];
        for (const off of branches) {
          const err = (jd: number) => {
            const c = calc(jd, mover.name);
            return c ? signed(c.lon, tLon + off) : null;
          };
          let a = jd0;
          let ea = err(a);
          for (let b = jd0 + STEP; ea !== null && a < jd1; b = Math.min(b + STEP, jd1)) {
            const eb = err(b);
            if (eb === null) break;
            if (ea * eb <= 0 && Math.abs(ea - eb) < 30) {
              let lo = a, hi = b, elo = ea;
              for (let i = 0; i < 30; i++) {
                const mid = (lo + hi) / 2;
                const em = err(mid);
                if (em === null) break;
                if (elo * em <= 0) hi = mid;
                else { lo = mid; elo = em; }
              }
              const at = jdToMs((lo + hi) / 2);
              if (at >= start && at < end) {
                const isYear = target === timeLord || mover.name === timeLord;
                const isAngle = target === "Ascendant" || target === "Midheaven";
                const score =
                  (mover.name === "Moon" ? 2 : 3) + asp.weight + (isYear ? 3 : 0) + (isAngle ? 3 : 0) +
                  (target === "Sun" || target === "Moon" ? 1 : 0);
                const lean: DailyMoment["lean"] =
                  asp.hard ? (asp.name === "conjunction" && (mover.name === "Venus" || mover.name === "Sun") ? "opportunity" : "pressure") : "opportunity";
                found.push({
                  ...describe(at),
                  contact: `${mover.name} ${asp.name} natal ${target}`,
                  lifeArea: POINT_LIFE[target] ?? "your day",
                  lean, touchesYear: isYear, at, score,
                });
              }
            }
            if (b >= jd1) break;
            a = b;
            ea = eb;
          }
        }
      }
    }
  }

  // 2. Stations in the rest of the day, landing on (or tightly aspecting) a key point.
  for (const name of STATIONERS) {
    let a = jd0;
    let sa = calc(a, name)?.speed;
    for (let b = jd0 + STEP * 3; sa !== undefined && a < jd1; b = Math.min(b + STEP * 3, jd1)) {
      const sb = calc(b, name)?.speed;
      if (sb === undefined) break;
      if (sa * sb <= 0) {
        let lo = a, hi = b, slo = sa;
        for (let i = 0; i < 30; i++) {
          const mid = (lo + hi) / 2;
          const sm = calc(mid, name)?.speed;
          if (sm === undefined) break;
          if (slo * sm <= 0) hi = mid;
          else { lo = mid; slo = sm; }
        }
        const jd = (lo + hi) / 2;
        const lon = calc(jd, name)?.lon;
        const turnsRetro = sa > 0;
        if (lon !== undefined) {
          for (const target of targetNames) {
            for (const asp of ASPECTS) {
              const orb = Math.abs(Math.abs(signed(lon, natal.get(target)!)) - asp.angle);
              if (orb > (asp.angle === 0 ? 3 : 1.5)) continue;
              const at = jdToMs(jd);
              const isYear = target === timeLord || name === timeLord;
              found.push({
                ...describe(at),
                contact: `${name} stations ${turnsRetro ? "retrograde" : "direct"} ${asp.name === "conjunction" ? "on" : `${asp.name} to`} natal ${target} (${orb.toFixed(2)}°)`,
                lifeArea: POINT_LIFE[target] ?? "your day",
                lean: "turning point",
                touchesYear: isYear,
                at,
                score: 4 + asp.weight + (isYear ? 3 : 0) + (target === "Ascendant" || target === "Midheaven" ? 3 : 0),
              });
            }
          }
        }
      }
      if (b >= jd1) break;
      a = b;
      sa = sb;
    }
  }

  if (!found.length) return null;
  // Strongest first; between equals, the sooner one.
  found.sort((p, q) => q.score - p.score || p.at - q.at);
  return found[0];
}