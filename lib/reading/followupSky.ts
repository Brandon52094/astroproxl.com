// lib/reading/followupSky.ts
// ═════════════════════════════════════════════════════════════════════════════
// WHAT FOLLOW UP KNOWS ABOUT THE READING IT'S ANSWERING
//
// A Follow Up used to work from its own list of dates, so it could dodge a day the reading had just promised, or answer a
// love question with a money transit. Now it stands on the same ground as the reading:
//   1. every date in the reading (and in the replies so far) is a real one
//   2. the sky is sorted for the same topic, by the same rules (topicSort.ts)
//   3. if the topic is quiet, it knows that too, and knows when the next big day is
// Server-only (Swiss Ephemeris).
// ═════════════════════════════════════════════════════════════════════════════

import { safeTimeZone } from "@/lib/dailyMoments";
import type { TransitAspect } from "@/lib/transitAspects";
import { findForecastDays, type ForecastDaysInput } from "./engine";
import { buildDateWindows, buildRetrogrades, dateLabel, addDays, isQuiet } from "./readingWindows";
import { placementLongitude } from "./stationContacts";
import { findStories, readPoints } from "./stories";
import { belongs, belongsElsewhere, findNextTrigger, ON_TOPIC } from "./topicSort";
import { canonicalPoint } from "./triggers";

const NL = "\n";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DATE = new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:–|—|-|to|and|through)\\s*(?:(${MONTHS.join("|")})\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b)?`, "gi");
const named = (m: string) => MONTHS.find((x) => x.toLowerCase() === m.toLowerCase())!;

/** Every day a piece of writing names, with ranges filled in: "January 16–18" is three days. */
export function daysIn(text: string): string[] {
  return [...text.matchAll(DATE)].flatMap((m) => {
    const first = named(m[1]), from = Number(m[2]);
    if (!m[4]) return [`${first} ${from}`];
    const last = m[3] ? named(m[3]) : first, to = Number(m[4]), year = 2028; // a leap year, so February 29 fits
    const a = Date.UTC(year, MONTHS.indexOf(first), from, 12), b = Date.UTC(MONTHS.indexOf(last) < MONTHS.indexOf(first) ? year + 1 : year, MONTHS.indexOf(last), to, 12), out: string[] = [];
    for (let t = a; t <= b && out.length < 45; t += 86_400_000) { const d = new Date(t); out.push(`${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`); }
    return out.length ? out : [`${first} ${from}`, `${last} ${to}`];
  });
}

export interface FollowupSky { /** For the prompt. */ text: string; /** True when a date, or every day of a range, came from the reading or this list. */ knows: (marker: string) => boolean; /** Is this transit about the reading's topic? Null when the whole chart is open. */ onTopic: ((a: TransitAspect) => boolean) | null }

type Body = Pick<ForecastDaysInput, "progressions" | "solarArcs" | "planetaryStations" | "eclipseActivations"> & {
  topic: string; originalReading: string; conversationHistory?: string; timeZone?: string | null;
  tropical: { planets: Array<{ name: string; sign: string; degree: string; house?: string; longitude?: number }>; aspects?: unknown };
  profection: { timeLord: string; activatedHouse: number };
};

export function readFollowupSky(body: Body): FollowupSky {
  // A day the reader typed in a question isn't a calculated one, so only the answers count.
  const answers = (body.conversationHistory ?? "").split("\n").filter((l) => !/^Q:/.test(l)).join("\n");
  const real = new Set(daysIn(`${body.originalReading}\n${answers}`));
  const knows = (marker: string) => { const d = daysIn(marker); return d.length > 0 && d.every((x) => real.has(x)); };
  const topic = body.topic === "love" || body.topic === "money" || body.topic === "career" ? body.topic : null;
  if (!topic) return { text: "", knows, onTopic: null };
  try {
    const timeZone = safeTimeZone(body.timeZone), timeLord = body.profection.timeLord || null;
    const points = readPoints(body.tropical.planets, (p) => p.longitude ?? placementLongitude(p.sign, String(p.degree).replace(/\s*Rx\s*$/i, "")));
    const window = findForecastDays({ ...(body as unknown as ForecastDaysInput), tropicalPlanets: body.tropical.planets, timeZone, timeLord, profectionHouse: body.profection.activatedHouse, topic });
    if (!window) return { text: "", knows, onTopic: null };
    const stories = findStories({ topic, points, convergences: window.convergences, timeLord, yearHouse: body.profection.activatedHouse, timeZone });
    const windows = buildDateWindows({ window, topic, lens: topic, points, stories, timeLord, timeZone }).filter((w) => w.grade !== "BACKGROUND");
    const next = findNextTrigger({ topic, points, after: window.end, timeZone }), quiet = isQuiet(topic, stories, windows), back = buildRetrogrades(window, timeLord, timeZone);
    for (const w of windows) for (let d = w.start; d <= w.end; d = addDays(d, 1)) real.add(dateLabel(d));
    for (const d of [next?.date, ...stories.slice(0, 3).flatMap((x) => [x.next, x.last]), ...back.flatMap((x) => [x.start, x.end])]) if (d) real.add(dateLabel(d));
    const word = topic === "career" ? "work" : topic;
    const text = [
      `THE SKY, SORTED FOR ${word.toUpperCase()}. The same calculation the reading was written from:`,
      ...(quiet ? [`QUIET: there is no big ${word} trigger in the next three weeks. If the reading said so, stand by it. Never turn a small day into a big one.`] : []),
      ...stories.slice(0, 3).map((x) => `- ${x.life ? "Changes who they are right now" : "The story"}: ${x.contact}${x.role ? ` (${x.role})` : ""}. ${x.meaning}. ${x.state === "passing" ? "Letting go" : x.state === "building" ? "Building" : "At its peak"}${x.next ? `, exact ${dateLabel(x.next)}` : ""}.`),
      ...windows.map((w) => `- ${w.label}: ${w.contact}${w.known ? `. Known for: ${w.known.meaning}` : ""}${w.why.length ? `. About ${word} because ${w.why.join("; ")}` : ""}${w.hard ? ". It comes with a catch" : ""}`),
      ...back.map((x) => `- ${x.planet} is going backward from ${dateLabel(x.start)} to ${dateLabel(x.end)}: what starts in between isn't settled until it turns`),
      ...(next ? [`- The next big one after these weeks: ${dateLabel(next.date)}, ${next.contact}. Known for: ${next.meaning}`] : []),
    ].join(NL);
    return {
      text, knows,
      onTopic: (a) => {
        const target = canonicalPoint(a.natalPlanet), c = { mover: a.transitPlanet, target, point: target, aspect: a.aspectType.toLowerCase(), station: null }, at = placementLongitude(a.transitSign, String(a.transitDegree).replace(/\s*Rx\s*$/i, "")), mine = belongs(topic, points, c, at).strength;
        return mine >= ON_TOPIC && !belongsElsewhere(topic, points, c, at, mine);
      },
    };
  } catch (error) {
    console.warn("[followup] Could not sort the sky; the reading's own dates still count.", error instanceof Error ? error.message : error);
    return { text: "", knows, onTopic: null };
  }
}
