// lib/reading/stories.ts
// ═════════════════════════════════════════════════════════════════════════════
// WHAT THE READING IS ABOUT
//
// The topics say it themselves: slow planets carry the story, and the fast ones are the days it shows itself, "never the
// story on their own." This finds the story. It runs the TRIGGER LIBRARY (triggers.ts) against the sky for the whole window,
// so a slow planet sitting on a natal point counts even when its exact day is outside the three weeks. Then it gathers what
// else in the chart points at the same place (progressions, solar arcs, eclipses, the planet of the year).
//
// readingWindows.ts then picks the days that set a story off. Server-only (Swiss Ephemeris).
// ═════════════════════════════════════════════════════════════════════════════

import { getKnownEclipses } from "@/lib/eclipseData";
import type { RelocatedChart } from "@/app/api/chart-calculate/route";
import type { Convergence } from "./engine";
import { canonicalPoint, LIFE_WEATHER, TOPIC_TRIGGERS, LEGAL_TRIGGERS, MOVES_TRIGGERS, type Trigger } from "./triggers";

const DAY_MS = 86_400_000;
const FLAGS = 4 | 256;
const msToJd = (ms: number) => ms / DAY_MS + 2440587.5;
const signed = (a: number, b: number) => ((((a - b + 540) % 360) + 360) % 360) - 180;
const norm = (l: number) => ((l % 360) + 360) % 360;

export const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const RULER: Record<string, string> = {
  Aries: "Mars", Taurus: "Venus", Gemini: "Mercury", Cancer: "Moon", Leo: "Sun", Virgo: "Mercury",
  Libra: "Venus", Scorpio: "Mars", Sagittarius: "Jupiter", Capricorn: "Saturn", Aquarius: "Saturn", Pisces: "Jupiter",
};
const SLOW = new Set(["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);
const ANGLES: Record<string, number[]> = { conjunction: [0], opposition: [180], square: [90, -90], trine: [120, -120], sextile: [60, -60] };
const OPPOSITE: Record<string, string> = { Ascendant: "Descendant", Descendant: "Ascendant", Midheaven: "Imum Coeli", "Imum Coeli": "Midheaven" };
/** A planet on one end of an axis is also on the other, so both ends count as the same place. */
export const samePlace = (a: string, b: string) => a === b || OPPOSITE[a] === b;

export type StoryTopic = "love" | "money" | "career" | "general" | "legal" | "home";

const unique = (list: Trigger[]) => [...new Map(list.map((t) => [t.id, t])).values()];
const TABLES: Record<StoryTopic, Trigger[]> = {
  love: TOPIC_TRIGGERS.love, money: TOPIC_TRIGGERS.money, career: TOPIC_TRIGGERS.career,
  general: unique([...TOPIC_TRIGGERS.general, ...MOVES_TRIGGERS]),
  legal: unique([...LIFE_WEATHER, ...LEGAL_TRIGGERS]),
  home: unique([...LIFE_WEATHER, ...MOVES_TRIGGERS]),
};

/** What a slow planet does to a point the library has no signature for. */
const SLOW_MEANS: Record<string, { label: string; meaning: string; lean: Trigger["lean"] }> = {
  Jupiter: { label: "Room to grow", meaning: "more room, more support and a real yes reach this part of them", lean: "opportunity-leaning" },
  Saturn: { label: "The test", meaning: "a limit, a duty or a hard truth has to be faced, and what holds up is built to last", lean: "caution-leaning" },
  Uranus: { label: "The sudden change", meaning: "what felt fixed changes fast, and staying the same stops being an option", lean: "turning point" },
  Neptune: { label: "The fog", meaning: "longing or confusion blurs the facts, and the truth is slow to show itself", lean: "caution-leaning" },
  Pluto: { label: "The power shift", meaning: "control changes hands, and what comes out of it can't go back to how it was", lean: "turning point" },
};
/** The points that speak for a topic even without a house to rule, for those signatures. */
const TOPIC_CORE: Record<StoryTopic, string[]> = {
  love: ["Venus", "Descendant"], money: ["Jupiter"], career: ["Midheaven"],
  general: ["Midheaven", "Venus", "Mars", "Mercury"], legal: ["Mercury", "Saturn", "Midheaven"], home: ["Imum Coeli", "Moon"],
};

export type StoryState = "building" | "at its peak" | "passing";

export interface Story {
  /** "Jupiter trine your Mars" */
  contact: string;
  mover: string;
  target: string;
  aspect: string;
  label: string;
  meaning: string;
  lean: string;
  /** "ruler of your 2nd house" — why this point speaks for the topic. */
  role: string;
  orb: number;
  state: StoryState;
  /** Close now but drawing away first (retrograde), before it comes back to land. */
  away: boolean;
  /** YYYY-MM-DD. The next exact day, when there is one within about eleven months; and the last one behind us. */
  next: string | null;
  last: string | null;
  /** What else in the chart points at the same place. */
  proof: string[];
  score: number;
  /** It changes the person, so it colors this topic, but it isn't an event in it. */
  life: boolean;
}

/** A library signature matched to one contact: what a day's transit is known for. */
export interface Signature { trigger: Trigger; role: string }

export interface ChartPoints { longitude: Map<string, number>; house: Map<string, number>; ruler: Map<number, string> }

type RawPlanet = { name: string; sign: string; degree: string; house?: string | number; longitude?: number };

const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n > 3 && n < 21 ? 0 : n % 10] ?? "th"}`;

/** Every natal point with its Whole Sign house, and who rules each house. Older saved charts carry other houses; these are always worked out here. */
export function readPoints(planets: RawPlanet[], lonOf: (p: RawPlanet) => number | null, lots: Array<{ name: string; sign: string; degree: string }> = []): ChartPoints {
  const longitude = new Map<string, number>(), house = new Map<string, number>(), ruler = new Map<number, string>();
  for (const p of [...planets, ...lots]) { const lon = lonOf(p); if (lon !== null && Number.isFinite(lon)) longitude.set(canonicalPoint(p.name), norm(lon)); }
  for (const [a, b] of [["Ascendant", "Descendant"], ["Midheaven", "Imum Coeli"]]) { const lon = longitude.get(a); if (lon !== undefined) longitude.set(b, norm(lon + 180)); }
  const asc = longitude.get("Ascendant");
  if (asc !== undefined) {
    const first = Math.floor(asc / 30);
    for (const [name, lon] of longitude) house.set(name, ((Math.floor(lon / 30) - first + 12) % 12) + 1);
    house.set("Midheaven", 10); house.set("Imum Coeli", 4); house.set("Ascendant", 1); house.set("Descendant", 7);
    for (let h = 1; h <= 12; h++) ruler.set(h, RULER[SIGNS[(first + h - 1) % 12]]);
  }
  return { longitude, house, ruler };
}

/** The same planets, each in its Whole Sign house. */
export function withWholeSignHouses<T extends RawPlanet>(planets: T[], points: ChartPoints): T[] {
  return planets.map((p) => { const h = points.house.get(canonicalPoint(p.name)); return h ? { ...p, house: String(h) } : p; });
}

function targetsOf(t: Trigger, points: ChartPoints): Map<string, string> {
  const out = new Map<string, string>();
  const add = (name: string, role: string) => { const n = canonicalPoint(name), had = out.get(n); if (points.longitude.has(n)) out.set(n, [had, role].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(" and ")); };
  for (const q of t.targets) {
    if (q.kind === "point") q.names.forEach((n) => add(n, ""));
    else if (q.kind === "ruler") q.houses.forEach((h) => { const r = points.ruler.get(h); if (r) add(r, `ruler of your ${ordinal(h)} house`); });
    else for (const [n, h] of points.house) if (q.houses.includes(h)) add(n, `in your ${ordinal(h)} house`);
  }
  return out;
}

/** What the library says about one dated contact, in this topic. The heaviest signature wins. */
export function signatureOf(topic: StoryTopic, points: ChartPoints, c: { mover: string; target: string; point: string; aspect: string; station: string | null }): Signature | null {
  let best: Signature | null = null;
  for (const t of TABLES[topic]) {
    if (!t.transit.includes(c.mover) || !(c.station ? t.aspects.includes("station") : true)) continue;
    const at = targetsOf(t, points);
    // "opposite your Ascendant" is a planet on the Descendant, and the library names it that way.
    const hit = at.has(c.target) && (c.station || t.aspects.includes(c.aspect)) ? c.target : !c.station && c.point !== c.target && at.has(c.point) && t.aspects.includes("conjunction") ? c.point : null;
    if (hit !== null && (!best || t.weight > best.trigger.weight)) best = { trigger: t, role: at.get(hit) ?? "" };
  }
  return best;
}

const WORD: Record<string, string> = { conjunction: "conjunct", opposition: "opposite", square: "square", trine: "trine", sextile: "sextile" };

export function findStories(args: {
  topic: StoryTopic; points: ChartPoints; convergences: Convergence[]; timeLord: string | null; yearHouse: number | null;
  timeZone: string; now?: number; days?: number;
}): Story[] {
  let swe: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    swe = require("swisseph");
  } catch { return []; }
  const { topic, points, convergences, timeLord, yearHouse } = args, now = args.now ?? Date.now(), span = args.days ?? 21;
  const ids: Record<string, number> = { Jupiter: swe.SE_JUPITER, Saturn: swe.SE_SATURN, Uranus: swe.SE_URANUS, Neptune: swe.SE_NEPTUNE, Pluto: swe.SE_PLUTO };
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: args.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const track = new Map<string, number[]>();
  /** Where a slow planet is at noon-to-noon steps, from 300 days back to 330 days on. */
  const BACK = 300, AHEAD = 330;
  const path = (planet: string) => {
    let p = track.get(planet);
    if (!p) { p = Array.from({ length: BACK + AHEAD + 1 }, (_, i) => swe.swe_calc_ut(msToJd(now + (i - BACK) * DAY_MS), ids[planet], FLAGS).longitude as number); track.set(planet, p); }
    return p;
  };

  const proofFor = (target: string, mover: string): string[] => {
    const out = convergences.filter((c) => samePlace(c.target, target)).flatMap((c) => c.hits)
      .filter((h) => h.technique === "progression" || h.technique === "solarArc").sort((a, b) => a.orb - b.orb)
      .filter((h, i, all) => all.findIndex((x) => x.technique === h.technique) === i).map((h) => h.contact);
    if (timeLord && target === timeLord) out.push(`${target} is the planet in charge of this year of their life`);
    else if (timeLord && mover === timeLord) out.push(`${mover} is the planet in charge of this year of their life`);
    if (yearHouse !== null && points.house.get(target) === yearHouse && target !== timeLord) out.push(`it lands in the ${ordinal(yearHouse)} house, the part of life this year is about`);
    return out;
  };

  const found = new Map<string, Story>();
  const keep = (s: Story) => { const key = `${s.mover}|${s.aspect}|${s.target}`, had = found.get(key); if (!had || s.score > had.score) found.set(key, s); };

  // The library first; then any slow planet close to a point that matters here, or to the planet in charge of their year.
  const first = points.ruler.get(1), whole = topic === "general",
    // The planet of the year and the chart ruler matter to the whole life. Letting them into every topic gave every topic the same story.
    open = [...new Set([...TOPIC_CORE[topic], ...(whole && timeLord ? [timeLord] : []), ...(whole && first ? [first] : [])])];
  const general = Object.entries(SLOW_MEANS).map(([planet, m]): Trigger => ({ id: `slow.${planet}`, ...m, transit: [planet], aspects: Object.keys(ANGLES), targets: [{ kind: "point", names: open }], maxOrb: 1.5, weight: 4.5 }));
  for (const t of [...TABLES[topic], ...general]) {
    const at = targetsOf(t, points);
    for (const mover of t.transit.filter((m) => SLOW.has(m))) for (const [target, role] of at) {
      if (mover === target && !t.aspects.includes("conjunction")) continue;
      for (const aspect of t.aspects) for (const off of ANGLES[aspect] ?? []) {
        const goal = points.longitude.get(target)! + off, p = path(mover), err = (i: number) => signed(p[i], goal);
        let orb = 99; for (let i = BACK; i <= BACK + span; i++) orb = Math.min(orb, Math.abs(err(i)));
        if (orb > t.maxOrb) continue;
        let last: number | null = null, next: number | null = null;
        for (let i = 0; i < p.length - 1; i++) { const a = err(i), b = err(i + 1); if ((a < 0) === (b < 0) || Math.abs(a - b) > 20) continue; const ms = now + (i - BACK + a / (a - b)) * DAY_MS; if (ms < now) last = ms; else if (next === null) next = ms; }
        // Close now, or about to be: that's the story. Behind them for good: it's what they're coming out of.
        const state: StoryState = orb <= .5 ? "at its peak" : next !== null ? "building" : "passing";
        const proof = proofFor(target, mover), life = !whole && /^(?:life|amp)\./.test(t.id), tight = 1 - .55 * Math.min(1, orb / t.maxOrb);
        const score = t.weight * tight * (life ? .5 : 1) * (state === "passing" ? .55 : state === "building" && next! - now > 150 * DAY_MS && orb > 1.5 ? .75 : 1) + Math.min(4, proof.length * 1.4);
        keep({
          contact: `${mover} ${WORD[aspect]} your ${target}`, mover, target, aspect, label: t.label, meaning: t.meaning, lean: t.lean, role, orb: Math.round(orb * 100) / 100, state, life,
          away: next !== null && next - now > 45 * DAY_MS && Math.abs(err(BACK + span)) > Math.abs(err(BACK)) + .2,
          next: next === null ? null : day.format(new Date(next)), last: last === null ? null : day.format(new Date(last)), proof, score: Math.round(score * 10) / 10,
        });
      }
    }
    if (t.aspects.includes("eclipse")) for (const e of getKnownEclipses(new Date(now))) {
      const at0 = SIGNS.indexOf(e.sign) * 30 + e.degree, away = (Date.parse(`${e.date}T12:00:00Z`) - now) / DAY_MS;
      for (const [target, role] of at) for (const aspect of ["conjunction", "opposition"]) {
        const orb = Math.abs(signed(at0, points.longitude.get(target)! + ANGLES[aspect][0]));
        // Lunar eclipses count for about half as long as solar ones.
        if (orb > t.maxOrb || (e.type === "Lunar" && Math.abs(away) > 95) || (aspect === "opposition" && OPPOSITE[target])) continue;
        const proof = proofFor(target, ""), state: StoryState = Math.abs(away) <= 14 ? "at its peak" : away > 0 ? "building" : "passing";
        keep({
          contact: `${e.type === "Solar" ? "a solar" : "a lunar"} eclipse ${aspect === "conjunction" ? "on" : "opposite"} your ${target}`, mover: `${e.type} eclipse`, target, aspect, label: t.label, meaning: t.meaning, lean: t.lean, role,
          orb: Math.round(orb * 100) / 100, state, life: !whole && /^(?:life|amp)\./.test(t.id), away: false, next: away >= 0 ? e.date : null, last: away < 0 ? e.date : null, proof,
          score: Math.round((t.weight * (!whole && /^(?:life|amp)\./.test(t.id) ? .5 : 1) * (1 - .5 * orb / t.maxOrb) * (Math.abs(away) > 60 ? .6 : 1) + Math.min(4, proof.length * 1.4)) * 10) / 10,
        });
      }
    }
  }
  // One story per place in the chart, strongest first.
  const out: Story[] = [];
  for (const s of [...found.values()].sort((a, b) => b.score - a.score)) if (s.score >= 2.5 && !out.some((x) => samePlace(x.target, s.target) && (x.label === s.label || x.mover === s.mover))) out.push(s);
  return out.slice(0, 4);
}

/** Slow planets within 2° of the Rising or Midheaven for where they live now. */
export function relocatedHits(relocated: RelocatedChart | null | undefined, now = Date.now()): string[] {
  if (!relocated) return [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    const swe = require("swisseph");
    return ([["Jupiter", swe.SE_JUPITER], ["Saturn", swe.SE_SATURN], ["Uranus", swe.SE_URANUS], ["Neptune", swe.SE_NEPTUNE], ["Pluto", swe.SE_PLUTO]] as Array<[string, number]>).flatMap(([planet, id]) => {
      const lon = swe.swe_calc_ut(msToJd(now), id, FLAGS).longitude as number;
      return ([["Rising", relocated.ascendant.longitude], ["Midheaven", relocated.midheaven.longitude]] as Array<[string, number]>).flatMap(([name, at]) =>
        Object.entries(ANGLES).flatMap(([aspect, offs]) => ["conjunction", "opposition", "square"].includes(aspect) && offs.some((o) => Math.abs(signed(lon, at + o)) <= 2) ? [`${planet} ${WORD[aspect]} the ${name} where they live now`] : []));
    });
  } catch { return []; }
}
