import { aspectOf, crossing, linesIn, passing, type Birth, type Line } from "./astromap";
import { PARTS, partOf, type Side } from "./mapText";
import { EASE_IT, WAKE_IT } from "./mapTips";

/**
 * HOW STRONGLY A PLACE IS FELT. Distance from the line does most of it. Then the birth chart (is this the planet that rules
 * it, is it at home in its sign, was it on an angle, does it have a close aspect) and the place itself (other lines, a
 * crossing on the same latitude) can move it, about one step at most. Strong isn't the same as easy, so that's said apart.
 */
export interface Reason { says: string; up: boolean }
export interface Force { /** 0 to 100. */ points: number; word: string; /** Good or bad, straight. */ verdict: string; visit: { answer: string; because: string }; move: { answer: string; because: string }; why: Reason[] }
const SIGN = "Aries Taurus Gemini Cancer Leo Virgo Libra Scorpio Sagittarius Capricorn Aquarius Pisces".split(" ");
/** Who rules each sign, old and new. */
const RULERS = [["Mars"], ["Venus"], ["Mercury"], ["Moon"], ["Sun"], ["Mercury"], ["Venus"], ["Mars", "Pluto"], ["Jupiter"], ["Saturn"], ["Saturn", "Uranus"], ["Jupiter", "Neptune"]];
/** Exalted in. The sign across from it is its fall. */
const EXALTED: Record<string, number> = { Sun: 0, Moon: 1, Mercury: 5, Venus: 11, Mars: 9, Jupiter: 3, Saturn: 6 };
/** What most planets get anyway, so an ordinary one moves nothing. */
const USUAL = 9, LIMIT = 20;
/** In one sign for years, so their sign, and their aspects to each other, belong to everyone born around then. */
const SLOW = ["Uranus", "Neptune", "Pluto"];
const KIND: Record<string, number> = { Venus: 2, Jupiter: 2, Sun: 1, Moon: 1, Mercury: 1, "North Node": 1, Uranus: 0, Neptune: 0, Chiron: -1, Mars: -1, Saturn: -1, Pluto: -1 };

/** How well each planet holds up when it's every day and not a trip. */
const STAYS: Record<string, number> = { Sun: 2, Moon: 2, Venus: 2, Jupiter: 2, Mercury: 1, "North Node": 1, Saturn: 0, Mars: 0, Uranus: -1, Neptune: -1, Pluto: -1, Chiron: -1 };

/** What the birth chart alone says about a planet: how loud it is, and how kindly it's placed. */
function natalForce(b: Birth, rising: number | null, planet: string) {
  const why: Reason[] = [], name = /Sun|Moon|Node/.test(planet) ? `Your ${planet}` : planet, sign = b.sign[planet], across = (sign + 6) % 12; let points = 0, kind = 0;
  const add = (n: number, says: string) => { points += n; why.push({ says, up: n > 0 }); };
  if (rising !== null && RULERS[rising].includes(planet)) add(12, `${name} rules your chart`);
  if (SLOW.includes(planet)) { /* their sign says nothing about one person */ }
  else if (RULERS[sign].includes(planet)) { add(8, `${name} is at home in ${SIGN[sign]}`); kind++; } else if (EXALTED[planet] === sign) { add(6, `${name} is at its best in ${SIGN[sign]}`); kind++; }
  else if (RULERS[across].includes(planet)) { add(-6, `${name} has to work harder in ${SIGN[sign]}`); kind--; } else if (EXALTED[planet] === across) { add(-6, `${name} is uneasy in ${SIGN[sign]}`); kind--; }
  const house = rising === null ? 0 : (sign - rising + 12) % 12 + 1; if ([1, 4, 7, 10].includes(house)) add(5, `${name} is in a strong house in your birth chart`);
  const a = aspectOf(b.lon, planet); if (a && !(SLOW.includes(planet) && SLOW.includes(a.to))) { if (a.off < 2.5) add(5, `${name} closely ${a.kind} your ${a.to}`); kind += a.tense ? -1 : 1; }
  return { points, kind, why };
}
/** For choosing between lines: what the chart adds to each planet, in points. */
export const loudness = (b: Birth, rising: number | null) => { const seen = new Map<string, number>(); return (planet: string) => { let n = seen.get(planet); if (n === undefined) seen.set(planet, n = natalForce(b, rising, planet).points); return n; }; };

export function forceOf(b: Birth, rising: number | null, line: Line, p: { lon: number; lat: number; miles: number }): Force {
  const m = p.miles, base = m <= 300 ? 100 - m / 4 : Math.max(0, 25 - (m - 300) / 8), natal = natalForce(b, rising, line.planet), why: Reason[] = [{ says: m < 5 ? "Right on the line" : `${Math.round(m).toLocaleString("en-US")} miles from the line`, up: m < 200 }, ...natal.why];
  let extra = natal.points, kind = KIND[line.planet] + natal.kind;
  const near = passing(b.lines, line, p).filter((l) => l.miles < 150); if (near.length) { extra += Math.min(9, near.length * 4); why.push({ says: `Your ${near.map((l) => l.planet).filter((x, i, all) => all.indexOf(x) === i).join(" and ")} ${near.length > 1 ? "lines run" : "line runs"} close by too`, up: true }); kind += near.some((l) => KIND[l.planet] === 2) ? 1 : near.some((l) => KIND[l.planet] < 0) ? -1 : 0; }
  const c = crossing(b.lines, line.planet, p.lat); if (c && m <= 300) { extra += c.miles < 35 ? 7 : 4; why.push({ says: `It crosses your ${c.planet} line on this latitude`, up: true }); }
  const points = m > 500 ? 0 : Math.round(Math.max(1, Math.min(100, base + Math.max(-LIMIT, Math.min(LIMIT, extra - USUAL)))));
  const word = m > 500 ? "Too far to feel" : points >= 84 ? "Very strong" : points >= 50 ? "Strong" : points >= 25 ? "Gentle" : "Faint";
  // Straight answers. A place that barely touches them is called that, whatever planet it is.
  if (m > 300) return { points, why, word, verdict: "Nothing special for you", visit: { answer: "Up to you.", because: "The map won’t help you or hurt you here." }, move: { answer: "Not for the astrology.", because: "Nothing here is strong enough to pull you. Decide on work, money and who you know there." } };
  const stay = STAYS[line.planet] + natal.kind + (line.planet === "Saturn" && line.angle === "overhead" ? 1 : 0) + (near.some((l) => KIND[l.planet] === 2) ? 1 : 0) - (near.some((l) => l.planet !== "Mars" && KIND[l.planet] < 0) ? 1 : 0);
  return { points, why, word, verdict: kind >= 3 ? "Great for you" : kind >= 1 ? "Good for you" : kind === 0 ? "Good and bad" : kind >= -2 ? "Hard on you" : "Rough on you",
    visit: kind <= -3 ? { answer: "Skip it.", because: "You’d come home more tired than you left." } : kind < 0 ? { answer: "Yes, but keep it short.", because: "" } : { answer: "Yes.", because: "" },
    move: stay >= 2 ? { answer: "Yes.", because: "This is one of the good ones for you." } : stay >= 0 ? { answer: "For a while.", because: "Give it a year or two, get what you came for, then decide." } : { answer: "No.", because: "It would wear you down." } };;
}

export interface Part { side: Side; /** The sign it runs on there. */ at: number; points: number; name: string; word: "Great" | "Good" | "Quiet" | "Hard"; says: string; /** What to do about it, when it's hard or quiet. */ tip: string }
/**
 * Love, work, money, home and friends in one city, each called good or hard. It looks at the lines that matter for each one,
 * their planets in that house there, and how the planet that rules the house is doing in their chart.
 */
export function partsOf(b: Birth, rising: number | null, p: { lon: number; lat: number }): Part[] {
  const up = b.rising(p.lon, p.lat), good: Record<string, number> = { Venus: 2, Jupiter: 2, Sun: 1, Moon: 1, Mercury: 1, Mars: -1, Saturn: -1 };
  return PARTS.map(([side, name, area]) => {
    const { at, says } = partOf(side, up), living = Object.keys(good).filter((x) => b.sign[x] === at); let n = living.reduce((t, x) => t + good[x], 0);
    const lines = linesIn(b.lines, area, p), best = lines.find((l) => KIND[l.planet] > 0), worst = lines.find((l) => KIND[l.planet] < 0); if (best) n += best.miles < 150 ? 2 : 1; if (worst) n -= 1;
    const ruler = RULERS[at][0]; n += Math.sign(natalForce(b, null, ruler).kind);
    const near = best ?? worst, why = near ? ` Your ${near.planet} line is ${Math.round(near.miles)} miles away.` : living.length ? ` Your ${living.slice(0, 2).join(" and ")} ${living.length > 1 ? "land" : "lands"} here.` : "";
    return { side, at, points: n, name, word: n >= 3 ? "Great" : n >= 1 ? "Good" : n === 0 ? "Quiet" : "Hard", says: says + why, tip: n < 0 ? EASE_IT[side][at] : n === 0 ? WAKE_IT[side][at % 4] : "" };
  });
}
