/**
 * stationContacts.ts — which natal points a planetary station touches.
 *
 * A station is strongest ON a natal point, but a station in tight aspect also
 * counts (Jupiter standing still exactly trine natal Mars is a real turning
 * point). The calculator only reports one `natalPlanetHit`; this finds every
 * contact from the station's own degree, so the engine, the trigger library
 * and the date validator all agree on which stations matter.
 */

const SIGN_INDEX: Record<string, number> = {
  aries: 0, taurus: 1, gemini: 2, cancer: 3, leo: 4, virgo: 5,
  libra: 6, scorpio: 7, sagittarius: 8, capricorn: 9, aquarius: 10, pisces: 11,
};

/** Station aspects: the orb each allows, and how much weight it carries vs a conjunction. */
export const STATION_ASPECTS = [
  { name: "conjunction", angle: 0, orb: 3, factor: 1 },
  { name: "opposition", angle: 180, orb: 2, factor: 0.85 },
  { name: "square", angle: 90, orb: 2, factor: 0.85 },
  { name: "trine", angle: 120, orb: 1.5, factor: 0.7 },
  { name: "sextile", angle: 60, orb: 1.5, factor: 0.6 },
] as const;

export interface StationLike {
  planet?: string;
  stationDate?: string | null;
  degree?: string | null;
  sign?: string | null;
  natalPlanetHit?: string | null;
  orbDegrees?: number | null;
}

export interface StationContact {
  /** Natal point name as the calculator names it. */
  natal: string;
  aspect: string;
  orb: number;
  /** Weight relative to a conjunction (1). */
  factor: number;
}

/** "27°01'" + "Leo" → 147.02. Accepts an absolute degree (> 30) without a sign. */
export function placementLongitude(sign: unknown, degree: unknown): number | null {
  const text = String(degree ?? "");
  const m = text.match(/(\d+(?:\.\d+)?)\s*°?(?:\s*(\d+(?:\.\d+)?)\s*')?/);
  if (!m) return null;
  const deg = Number(m[1]) + Number(m[2] ?? 0) / 60;
  if (!Number.isFinite(deg)) return null;
  if (deg >= 30) return ((deg % 360) + 360) % 360;
  const idx = SIGN_INDEX[String(sign ?? "").trim().toLowerCase()];
  return idx === undefined ? null : idx * 30 + deg;
}

/** Natal longitudes by name, from the natal placements plus the angles. */
export function natalLongitudes(body: {
  tropical?: { planets?: Array<{ name: string; sign: string; degree: string }> } | null;
  transitsToAngles?: Array<{ angle?: string; angleSign?: unknown; angleDegree?: unknown }> | null;
}): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of body.tropical?.planets ?? []) {
    const lon = placementLongitude(p.sign, p.degree);
    if (lon !== null) out.set(p.name, lon);
  }
  for (const t of body.transitsToAngles ?? []) {
    if (!t.angle || out.has(t.angle)) continue;
    const lon = placementLongitude(t.angleSign, t.angleDegree);
    if (lon !== null) out.set(t.angle, lon);
  }
  // Fill the opposite angles when only one of a pair is known.
  const pairs: Array<[string, string]> = [["Ascendant", "Descendant"], ["Midheaven", "Imum Coeli"]];
  for (const [a, b] of pairs) {
    if (out.has(a) && !out.has(b)) out.set(b, (out.get(a)! + 180) % 360);
    if (out.has(b) && !out.has(a)) out.set(a, (out.get(b)! + 180) % 360);
  }
  return out;
}

/**
 * Every natal point this station touches: the calculator's own hit, plus any
 * point within a station aspect of the station degree. One entry per point
 * (the tightest aspect wins).
 */
export function stationContacts(station: StationLike, natal: Map<string, number>): StationContact[] {
  const best = new Map<string, StationContact>();
  const keep = (c: StationContact) => {
    const prev = best.get(c.natal);
    if (!prev || c.factor > prev.factor || (c.factor === prev.factor && c.orb < prev.orb)) best.set(c.natal, c);
  };

  if (station.natalPlanetHit) {
    keep({
      natal: station.natalPlanetHit,
      aspect: "conjunction",
      orb: Math.abs(Number(station.orbDegrees ?? 0)) || 0,
      factor: 1,
    });
  }

  const lon = placementLongitude(station.sign, station.degree);
  if (lon !== null) {
    for (const [name, natalLon] of natal) {
      if (name === station.planet) continue;
      const sep = Math.abs(((lon - natalLon + 540) % 360) - 180);
      for (const a of STATION_ASPECTS) {
        const orb = Math.abs(sep - a.angle);
        if (orb <= a.orb) keep({ natal: name, aspect: a.name, orb: Math.round(orb * 100) / 100, factor: a.factor });
      }
    }
  }
  return [...best.values()];
}