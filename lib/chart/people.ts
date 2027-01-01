import { loadChart, type StoredChart } from "@/lib/chartStore";
import { linesFor, wrap } from "./astromap";
import { CITIES } from "./cities";
import { COUNTRIES } from "./countries";
import { loadSky } from "./sky";

/**
 * WHO THE MEMBERS PAGE IS ABOUT: the reader, from the chart already on their phone; an Astro Friend, from the chart that friend
 * shared; or someone new, worked out here from a birthday. Nothing typed on the page is saved.
 */
const SIGNS = "Aries Taurus Gemini Cancer Leo Virgo Libra Scorpio Sagittarius Capricorn Aquarius Pisces".split(" ");
const TEN = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];

/** What Synergy needs to know about a person. */
export interface Who { key: string; /** Where each of the ten planets is, in degrees from 0 to 360. */ lon: Record<string, number>; /** Their Rising sign, 0 to 11, when it's known. */ rising: number | null; /** Their Moon changed signs that day, and there's no birth time to settle it. */ moonWaits: boolean }
export interface Reader { /** Changes when their birth details do. */ key: string; who: Who; /** The minute they were born, for the Map. Null when the time isn't known or the year is too early for it. */ birth: number | null; why: "time" | "year" | null; zone: string; /** The country the Map stays in, and what to call it. */ country: { code: string; name: string } | null; /** The closest city to where they are. */ city: string | null }

const ZONE = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
/** A clock time somewhere on Earth, as a moment. Summer time is settled by the place's own rules for that year. */
export function momentIn(zone: string, y: number, m: number, d: number, h: number, min: number): number {
  const wall = Date.UTC(y, m - 1, d, h, min);
  let f: Intl.DateTimeFormat;
  try { f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }); } catch { return wall; }
  const ahead = (ms: number) => { const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms; };
  const first = wall - ahead(wall);
  return wall - ahead(first);
}
const dateOf = (s: string): [number, number, number] | null => { const p = s.trim().split(/[-/.\s]+/).map(Number); if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return null; return p[0] > 31 ? [p[0], p[1], p[2]] : [p[2], p[0], p[1]]; };
const timeOf = (s: string): [number, number] | null => { const t = s.trim().match(/^(\d{1,2}):?(\d{2})\s*(am|pm)?$/i); if (!t) return null; let h = Number(t[1]); if (/pm/i.test(t[3] ?? "") && h !== 12) h += 12; if (/am/i.test(t[3] ?? "") && h === 12) h = 0; return h > 23 || Number(t[2]) > 59 ? null : [h, Number(t[2])]; };

interface Placement { name: string; sign: string; degree: string }
const degreeOf = (p?: Placement) => { const i = p ? SIGNS.indexOf(p.sign) : -1, n = p?.degree.match(/\d+(?:\.\d+)?/g); return i < 0 || !n ? null : i * 30 + Number(n[0]) + (n[1] && /°/.test(p!.degree) ? Number(n[1]) / 60 : 0); };
const near = (lat: unknown, lon: unknown) => { const y = Number(lat), x = Number(lon); if (lat == null || lon == null || !Number.isFinite(y) || !Number.isFinite(x) || (!x && !y)) return null; const off = (c: (typeof CITIES)[number]) => Math.hypot(c[2] - y, wrap(c[1] - x) * Math.cos(y * Math.PI / 180)); const c = CITIES.reduce((a, b) => off(b) < off(a) ? b : a); return off(c) < 6 ? c : null; };

/** Short enough to sit next to Global. */
const called = (code: string) => { const n = code === "US" ? "America" : code === "GB" ? "The UK" : COUNTRIES[code]?.[0] ?? code; return n.length > 13 ? "My country" : n; };
/** The reader, from the chart on this phone. Null when there isn't one yet. */
export function readerFrom(c: StoredChart | null = loadChart()): Reader | null {
  const data = c?.chartData as unknown as { tropical?: { planets?: Placement[] }; upgradeChartPoints?: Placement[] } | undefined;
  if (!c || !data) return null;
  const list = data.upgradeChartPoints?.length ? data.upgradeChartPoints : data.tropical?.planets ?? [], at = (...names: string[]) => degreeOf(list.find((p) => names.includes(p.name)));
  const lon: Record<string, number> = {}; for (const n of TEN) { const l = at(n); if (l === null) return null; lon[n] = l; }
  const asc = at("Ascendant", "Rising"), day = dateOf(c.birthDate ?? ""), time = timeOf(c.birthTime ?? ""), key = [c.birthDate, c.birthTime, c.lat, c.lng, c.currentLat, c.currentLng].join("|");
  const birth = day && time ? momentIn(c.timezone, ...day, ...time) : null, early = birth !== null && new Date(birth).getUTCFullYear() < 1950;
  const here = near(c.currentLat, c.currentLng) ?? near(c.lat, c.lng), code = here?.[3], many = code ? CITIES.filter((x) => x[3] === code).length > 4 : false;
  return { key, who: { key, lon, rising: asc === null || !time ? null : Math.floor(asc / 30) % 12, moonWaits: false }, birth: early ? null : birth, why: birth === null ? "time" : early ? "year" : null, zone: c.timezone || ZONE(),
    country: code && many ? { code, name: called(code) } : null, city: here?.[0] ?? null };
}

/** An Astro Friend, from the chart they share. */
export function friendFrom(link: string, c: { planets?: Array<{ name: string; lon: number }>; asc?: number | null }): Who | null {
  const lon = Object.fromEntries((c.planets ?? []).map((p) => [p.name, p.lon]));
  return TEN.every((n) => typeof lon[n] === "number") ? { key: link, lon, rising: typeof c.asc === "number" ? Math.floor(c.asc / 30) % 12 : null, moonWaits: false } : null;
}

/** Someone new. A birthday is enough; the time counts once there's a place to go with it, because that settles the time zone. */
export async function someoneFrom(day: [number, number, number], time: [number, number] | null, zone: string, spot: { lat: number; lon: number } | null): Promise<Who> {
  const sky = await loadSky(), sure = time !== null && spot !== null, at = momentIn(zone, ...day, ...(time ?? [12, 0])), dawn = momentIn(zone, ...day, 0, 0), sign = (ms: number) => Math.floor(sky.lon("Moon", ms) / 30);
  return { key: `${day.join("-")} ${at} ${spot?.lat ?? ""}`, lon: Object.fromEntries(TEN.map((n) => [n, sky.lon(n, at)])), rising: sure ? (await linesFor(at)).rising(spot.lon, spot.lat) : null, moonWaits: !sure && sign(dawn) !== sign(dawn + 864e5) };
}
/** The app's own place finder: where a city is, and its time zone. Null when it can't find it. */
export async function findPlace(query: string): Promise<{ label: string; lat: number; lon: number; zone: string } | null> {
  const r = await fetch("/api/places/geocode", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query }) }), d = (await r.json()) as { place?: { label?: string; lat: number; lon: number; timezone?: string } };
  return r.ok && d.place && d.place.timezone ? { label: d.place.label ?? query, lat: Number(d.place.lat), lon: Number(d.place.lon), zone: d.place.timezone } : null;
}
