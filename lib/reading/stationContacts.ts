/**
stationContacts.ts — which natal points a planetary station touches.
*
A station is strongest ON a natal point, but a station in tight aspect also
counts (Jupiter standing still exactly trine natal Mars is a real turning
point). The calculator only reports one `natalPlanetHit`; this finds every
contact from the station's own degree, so the engine, the trigger library
and the date validator all agree on which stations matter.

This file is a leaf (it imports nothing), so it also owns the two helpers
every other reading file needs: canonicalPoint() and stationDirection().
triggers.ts and engine.ts import them from here, which avoids import cycles.
*/

// ============================================================
// POINT NAMES
// ============================================================

// Calculators name the same point differently. Everything is matched on the
// canonical name, so "IC", "DSC", "True Node" or "Part of Fortune" still fire.
const POINT_ALIASES: Record<string, string> = {
  ic: "Imum Coeli",
  "imum coeli": "Imum Coeli",
  mc: "Midheaven",
  "medium coeli": "Midheaven",
  midheaven: "Midheaven",
  asc: "Ascendant",
  ascendant: "Ascendant",
  rising: "Ascendant",
  dsc: "Descendant",
  desc: "Descendant",
  descendant: "Descendant",
  "north node": "North Node",
  "true node": "North Node",
  "mean node": "North Node",
  "true north node": "North Node",
  "mean north node": "North Node",
  node: "North Node",
  nn: "North Node",
  "lot of fortune": "Lot of Fortune",
  "part of fortune": "Lot of Fortune",
  fortune: "Lot of Fortune",
  "pars fortuna": "Lot of Fortune",
};

export function canonicalPoint(name: string | null | undefined): string {
  const raw = String(name ?? "").trim();
  return POINT_ALIASES[raw.toLowerCase()] ?? raw;
}

// ============================================================
// STATION DIRECTION
// ============================================================
// One reading of stationType everywhere, so a retrograde station can never be
// described as "turning forward". Handles words and the common abbreviations
// (SR / SD / Rx / R / D). A label that says both is logged and treated as
// unknown rather than guessed.

export type StationDirection = "retrograde" | "direct" | "unknown";

export function stationDirection(stationType: string | undefined | null): StationDirection {
  const t = String(stationType ?? "").trim().toLowerCase();
  const saysRetro = /\bretro(?:grade)?\b/.test(t) || /^(?:s\s*r|sr|rx|r)$/.test(t);
  const saysDirect = /\bdirect\b/.test(t) || /^(?:s\s*d|sd|d)$/.test(t);
  if (saysRetro && !saysDirect) return "retrograde";
  if (saysDirect && !saysRetro) return "direct";
  console.warn(`[stations] Unrecognised station direction: ${JSON.stringify(stationType)}`);
  return "unknown";
}

export function stationDirectionLabel(stationType: string | undefined | null): string {
  switch (stationDirection(stationType)) {
    case "retrograde":
      return "stations RETROGRADE (turns backward — review / delay / reversal)";
    case "direct":
      return "stations DIRECT (turns forward — movement resumes)";
    default:
      return `stations (direction unclear: "${stationType}") — do NOT describe a direction`;
  }
}

// ============================================================
// STATION CONTACTS
// ============================================================

const SIGN_INDEX: Record<string, number> = {
  aries: 0,
  taurus: 1,
  gemini: 2,
  cancer: 3,
  leo: 4,
  virgo: 5,
  libra: 6,
  scorpio: 7,
  sagittarius: 8,
  capricorn: 9,
  aquarius: 10,
  pisces: 11,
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
  const idx =
    SIGN_INDEX[
      String(sign ?? "")
        .trim()
        .toLowerCase()
    ];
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
    // Canonical names, so "ASC" / "Rising" still lets the Descendant be derived below.
    if (lon !== null) out.set(canonicalPoint(p.name), lon);
  }
  for (const t of body.transitsToAngles ?? []) {
    const angle = canonicalPoint(t.angle);
    if (!angle || out.has(angle)) continue;
    const lon = placementLongitude(t.angleSign, t.angleDegree);
    if (lon !== null) out.set(angle, lon);
  }
  // Fill the opposite angles when only one of a pair is known.
  const pairs: Array<[string, string]> = [
    ["Ascendant", "Descendant"],
    ["Midheaven", "Imum Coeli"],
  ];
  for (const [a, b] of pairs) {
    if (out.has(a) && !out.has(b)) out.set(b, (out.get(a)! + 180) % 360);
    if (out.has(b) && !out.has(a)) out.set(a, (out.get(b)! + 180) % 360);
  }
  return out;
}

/**
Every natal point this station touches: the calculator's own hit, plus any
point within a station aspect of the station degree. One entry per point
(the tightest aspect wins).
*/
export function stationContacts(station: StationLike, natal: Map<string, number>): StationContact[] {
  const best = new Map<string, StationContact>();
  // Keyed by canonical name, so the calculator's "DSC" hit and the computed
  // "Descendant" contact are one contact, not two.
  const keep = (c: StationContact) => {
    const key = canonicalPoint(c.natal);
    const prev = best.get(key);
    if (!prev || c.factor > prev.factor || (c.factor === prev.factor && c.orb < prev.orb))
      best.set(key, { ...c, natal: key });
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
      // No self-skip: a planet stationing on its OWN natal place (Venus on natal
      // Venus) is one of the strongest station signatures. The old
      // `name === station.planet` skip made love.venus-station's Venus target
      // impossible to hit from the station degree.
      const sep = Math.abs(((lon - natalLon + 540) % 360) - 180);
      for (const a of STATION_ASPECTS) {
        const orb = Math.abs(sep - a.angle);
        if (orb <= a.orb) keep({ natal: name, aspect: a.name, orb: Math.round(orb * 100) / 100, factor: a.factor });
      }
    }
  }
  return [...best.values()];
}