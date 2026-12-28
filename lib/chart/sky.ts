/**
 * Where the planets are on any date from 1950 to 2099, worked out on the phone with no server call.
 * skyData.ts holds positions made with the Swiss Ephemeris (tropical); this file reads between them.
 * Checked against the Swiss Ephemeris itself: never more than 0.2 of an arcminute away.
 */
const DAY = 864e5;
const START = Date.UTC(1950, 0, 1), END = Date.UTC(2100, 0, 1);
/** Days between stored positions, in the order they sit in the file. */
const STEP: Array<[string, number]> = [["Sun", 8], ["Moon", 1], ["Mercury", 3], ["Venus", 6], ["Mars", 8], ["Jupiter", 16], ["Saturn", 16], ["Uranus", 16], ["Neptune", 16], ["Pluto", 16]];
const FULL = 16777216, HALF = FULL / 2;

export interface Sky {
  /** First and last moment it knows. */
  min: number; max: number;
  names: string[];
  /** Longitude in degrees, 0–360, at a moment (ms). */
  lon: (name: string, ms: number) => number;
  /** Degrees per day; below 0 means retrograde. */
  speed: (name: string, ms: number) => number;
}

function read(buffer: ArrayBuffer): Sky {
  const bytes = new Uint8Array(buffer), table: Record<string, { step: number; at: Int32Array }> = {};
  let o = 0;
  for (const [name, step] of STEP) {
    const n = Math.ceil((END - START) / DAY / step) + 6, at = new Int32Array(n);
    for (let i = 0; i < n; i++, o += 3) at[i] = bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16);
    table[name] = { step, at };
  }
  if (o !== bytes.length) throw new Error("skyData.ts is not the size it should be");
  // Six neighbouring positions, joined by a smooth curve.
  const lon = (name: string, ms: number) => {
    const { step, at } = table[name], p = (ms - START) / DAY / step + 2, i = Math.floor(p), f = p - i, base = at[i];
    let sum = 0;
    for (let j = -2; j <= 3; j++) {
      const d = ((at[i + j] - base + HALF + FULL) % FULL) - HALF;
      let w = 1;
      for (let k = -2; k <= 3; k++) if (k !== j) w *= (f - k) / (j - k);
      sum += w * d;
    }
    return ((((base + sum) / FULL) * 360) % 360 + 360) % 360;
  };
  const speed = (name: string, ms: number) => {
    const d = lon(name, ms + DAY / 8) - lon(name, ms - DAY / 8);
    return (((d + 540) % 360) - 180) * 4;
  };
  return { min: START + 10 * DAY, max: END - 10 * DAY, names: STEP.map(([n]) => n), lon, speed };
}

let loading: Promise<Sky> | null = null;
/** Loads once and is shared. If it fails, the next call tries again. */
export function loadSky(): Promise<Sky> {
  loading ??= import("./skyData") // fetched only when the chart opens, so the app itself stays light
    .then(({ default: text }) => { const raw = atob(text), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i); return read(bytes.buffer); })
    .catch((e) => { loading = null; throw e; });
  return loading;
}
