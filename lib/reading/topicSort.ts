// lib/reading/topicSort.ts
// ═════════════════════════════════════════════════════════════════════════════
// WHICH PART OF LIFE A TRANSIT BELONGS TO
//
// handler.ts picks the topic, and each topic file (topics/love.ts, money.ts, career.ts…) says what it OWNS: its points,
// its houses and their rulers. This reads that, and decides whether a transit is really about love, money or work in THIS
// chart. A strong day that belongs to another part of life stays out, however strong it is. That's what keeps a Love
// reading and a Money reading from landing on the same dates.
//
// When nothing big is happening for a topic, it says so, and finds the next day something is. Server-only (Swiss Ephemeris).
// ═════════════════════════════════════════════════════════════════════════════

import { TOPICS } from "./topics";
import { LEGAL_OWNS, HOME_OWNS } from "./topics/askAnything";
import type { TopicOwns } from "./topics/types";
import { signatureOf, type ChartPoints, type StoryTopic } from "./stories";

const DAY_MS = 86_400_000;
const FLAGS = 4 | 256;
const signed = (a: number, b: number) => ((((a - b + 540) % 360) + 360) % 360) - 180;
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n > 3 && n < 21 ? 0 : n % 10] ?? "th"}`;
/** An asteroid or a node in a house is real, but it isn't what a date hangs on. */
const PLANETS = new Set(["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);
const SLOW = new Set(["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);

/** Null for What's Coming and open questions: those read the whole chart. */
export const OWNS: Record<StoryTopic, TopicOwns | null> = {
  love: TOPICS.love.owns ?? null, money: TOPICS.money.owns ?? null, career: TOPICS.career.owns ?? null,
  legal: LEGAL_OWNS, home: HOME_OWNS, general: null,
};
/** Enough to be a date in this topic's reading, and enough to be a big one. */
export const ON_TOPIC = 4, BIG = 6;

export interface Belongs { /** 0 to about 12. */ strength: number; /** Why it's about this topic, for the reading: "Mars rules your 2nd house (money you earn)". */ why: string[] }
interface Contact { mover: string; target: string; point: string; aspect: string; station: string | null }

/** The houses a planet rules in this chart. */
const rules = (points: ChartPoints, planet: string) => [...points.ruler].filter(([, r]) => r === planet).map(([h]) => h);

/** How much a transit is about a topic in this chart. `moverLon` is where the moving planet is that day. */
export function belongs(topic: StoryTopic, points: ChartPoints, c: Contact, moverLon: number | null): Belongs {
  const owns = OWNS[topic];
  return owns ? belongsTo(owns, topic, points, c, moverLon) : { strength: ON_TOPIC, why: [] };
}

/** The same, for any part of life (Ask Anything has more of them). `table` is the trigger library to read with, if it has one. */
export function belongsTo(owns: TopicOwns, table: StoryTopic | null, points: ChartPoints, c: Contact, moverLon: number | null): Belongs {
  let strength = 0;
  const why: string[] = [];
  const add = (n: number, says: string) => { strength += n; if (!why.includes(says)) why.push(says); };
  const house = (h: number) => owns.houses.find(([n]) => n === h);

  // What the trigger library says. Its "life weather" changes the person, so it isn't a love or money event by itself.
  const known = table ? signatureOf(table, points, c) : null;
  if (known && !/^(life|amp)\./.test(known.trigger.id)) add(known.trigger.weight, known.trigger.label);

  // The point it touches.
  const axis = owns.points.find((p) => p === c.point || p === c.target);
  if (axis) add(5, `${axis} speaks for this`);
  else if (c.aspect !== "conjunction" && !c.station && owns.points.includes("Descendant") && c.target === "Ascendant" && (SLOW.has(c.mover) || c.mover === "Venus" || c.mover === "Mars")) add(4, "it reaches the Descendant too, where partners are");
  for (const h of rules(points, c.target)) { const own = house(h); if (own) add(own[1], `${c.target} rules your ${ordinal(h)} house (${own[2]})`); }
  const at = points.house.get(c.target), sits = at ? house(at) : undefined;
  if (sits && PLANETS.has(c.target)) add(sits[1] - 1, `${c.target} is in your ${ordinal(at!)} house (${sits[2]})`);

  // The planet that's moving: what it runs, and the part of life it's walking through. A planet that stops there counts most.
  for (const h of rules(points, c.mover)) { const own = house(h); if (own) add(c.station ? own[1] + 1 : 1, `${c.mover} rules your ${ordinal(h)} house (${own[2]})`); }
  const asc = points.longitude.get("Ascendant");
  if (asc !== undefined && moverLon !== null) {
    const h = ((Math.floor(moverLon / 30) - Math.floor(asc / 30) + 12) % 12) + 1, own = house(h);
    if (own) add(c.station ? own[1] + 1 : 1, `${c.mover} is moving through your ${ordinal(h)} house (${own[2]})`);
  }
  return { strength: Math.round(strength * 10) / 10, why };
}

/** True when a planet itself speaks for this topic in this chart: it's one of its points, rules one of its houses, or was born in one. */
export function speaksFor(topic: StoryTopic, points: ChartPoints, planet: string): boolean {
  const owns = OWNS[topic];
  if (!owns) return true;
  const mine = (h: number | undefined) => owns.houses.some(([n]) => n === h);
  return owns.points.includes(planet) || rules(points, planet).some(mine) || mine(points.house.get(planet));
}

const RIVALS: StoryTopic[] = ["love", "money", "career"];
/**
 * True when another topic has the better claim to this day. A quick planet's day goes to the one topic it says the most about.
 * A planet stopping, or a slow one arriving, can really be about two parts of life at once, so it stays if this claim is a big one.
 */
export function belongsElsewhere(topic: StoryTopic, points: ChartPoints, c: Contact, moverLon: number | null, own: number): boolean {
  const event = !!c.station || SLOW.has(c.mover);
  if (!RIVALS.includes(topic) || (event && own >= BIG)) return false;
  return RIVALS.some((t) => { const theirs = t === topic ? 0 : belongs(t, points, c, moverLon).strength; return event ? theirs >= own + 2 : theirs > own; });
}

export interface NextTrigger { /** YYYY-MM-DD */ date: string; contact: string; label: string; meaning: string; why: string }

const ANGLES: Array<[string, number[]]> = [["conjunction", [0]], ["opposition", [180]], ["square", [90, -90]], ["trine", [120, -120]], ["sextile", [60, -60]]];
const WORD: Record<string, string> = { conjunction: "conjunct", opposition: "opposite", square: "square", trine: "trine", sextile: "sextile" };

/** The next day something big happens for this topic, after the reading ends. Looks about seven months ahead. */
export function findNextTrigger(args: { topic: StoryTopic; points: ChartPoints; after: string; timeZone: string }): NextTrigger | null {
  const { topic, points } = args;
  if (!OWNS[topic]) return null;
  let swe: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    swe = require("swisseph");
  } catch { return null; }
  const ids: Record<string, number> = { Sun: swe.SE_SUN, Mercury: swe.SE_MERCURY, Venus: swe.SE_VENUS, Mars: swe.SE_MARS, Jupiter: swe.SE_JUPITER, Saturn: swe.SE_SATURN, Uranus: swe.SE_URANUS, Neptune: swe.SE_NEPTUNE, Pluto: swe.SE_PLUTO };
  const from = Date.parse(`${args.after}T12:00:00Z`) + DAY_MS, DAYS = 210;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: args.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const sky = Object.entries(ids).map(([planet, id]) => ({ planet, at: Array.from({ length: DAYS + 1 }, (_, i) => { const r = swe.swe_calc_ut((from + i * DAY_MS) / DAY_MS + 2440587.5, id, FLAGS); return { lon: r.longitude as number, speed: r.longitudeSpeed as number }; }) }));
  const names = [...points.longitude.keys()];
  let small: NextTrigger | null = null;
  /** A big one months away doesn't help much if something good comes sooner. */
  const SOON = 75;
  const big = (c: Contact, lon: number, when: number, contact: string): NextTrigger | null => {
    const known = signatureOf(topic, points, c), b = belongs(topic, points, c, lon);
    if (!known || /^(life|amp)\./.test(known.trigger.id) || known.trigger.weight < (c.station ? 4 : BIG - 1) || b.strength < BIG) return null;
    const hit = { date: day.format(new Date(when)), contact, label: known.trigger.label, meaning: known.trigger.meaning, why: b.why.filter((w) => w !== known.trigger.label)[0] ?? "" };
    // A quick planet's good day is kept only in case nothing bigger comes.
    if (!c.station && !SLOW.has(c.mover) && known.trigger.weight < BIG) { small ??= hit; return null; }
    return small && when - from > SOON * DAY_MS ? small : hit;
  };
  for (let i = 0; i < DAYS; i++) for (const { planet, at } of sky) {
    const a = at[i], b = at[i + 1];
    const stops = a.speed * b.speed < 0 && planet !== "Sun";
    for (const target of names) {
      const goal = points.longitude.get(target)!;
      for (const [aspect, offs] of ANGLES) for (const off of offs) {
        const ea = signed(a.lon, goal + off), eb = signed(b.lon, goal + off);
        if (stops && off % 90 === 0 && Math.abs(ea) <= 2) {
          const hit = big({ mover: planet, target, point: target, aspect, station: b.speed < 0 ? "retrograde" : "direct" }, a.lon, from + (i + .5) * DAY_MS, `${planet} ${b.speed < 0 ? "turns retrograde" : "turns forward"} ${WORD[aspect]} your ${target}`);
          if (hit) return hit;
        } else if ((ea < 0) !== (eb < 0) && Math.abs(ea - eb) < 20 && planet !== target) {
          const hit = big({ mover: planet, target, point: target, aspect, station: null }, a.lon, from + (i + Math.abs(ea) / (Math.abs(ea) + Math.abs(eb) || 1)) * DAY_MS, `${planet} ${WORD[aspect]} your ${target}`);
          if (hit) return hit;
        }
      }
    }
  }
  return small;
}

