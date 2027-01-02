// ═════════════════════════════════════════════════════════════════════════════
// AstroPro — JXL ENGINE (plug-in)
//
// The AskJXL predictive doctrine, writing the five-section reading:
//   forecast → predictions by date → natal configuration → current transits →
//   actionable guidance → recap
// The engine owns the reading end to end: it calculates the possible dates, and the
// model chooses which ones, and which placements, carry its call. Code only checks
// that dates and placements are real and that no section runs long.
// ═════════════════════════════════════════════════════════════════════════════

import { findForecastDays, readAsteroids, validateAndFilterAspects, type ForecastDaysInput, type ForecastWindow } from "@/lib/reading/engine";
import { assessRisk } from "@/lib/crisisDetection";
import { buildValidDateIndex, checkDateSupported } from "@/lib/validateReadingDates";
import { buildMoonVoiceBlock } from "@/lib/signVoice";
import { safeTimeZone } from "@/lib/dailyMoments";
import { findContextOption } from "@/lib/readerContext";
import type { RelocatedChart } from "@/app/api/chart-calculate/route";
import { getTopic } from "./topics";
import { placementLongitude } from "./stationContacts";
import { findStories, readPoints, relocatedHits, withWholeSignHouses, SIGNS, type ChartPoints, type Story, type StoryTopic } from "./stories";
import type { TopicConfig } from "./topics/types";
import {
  buildDateWindows, buildRetrogrades, buildSignPairs, buildSkyPeriods, buildStars, dateLabel, addDays, pickNatalFocus, rangeLabel, readPlacements, spanLabel,
  type DateWindow, type Lens, type NatalPlacement, type NatalStar, type Retrograde, type SignPair, type SkyPeriod,
} from "./readingWindows";
import { isQuiet } from "./readingWindows";
import { canonicalPoint } from "./triggers";
import { runAskReading, type AskPage } from "./askEngine";
import { belongs, belongsElsewhere, findNextTrigger, speaksFor, ON_TOPIC, type NextTrigger } from "./topicSort";
import type { TransitAspect } from "@/lib/transitAspects";
import type {
  HouseRuler, MutualReception, EssentialDignity, SynodicCycle, Midpoint,
  LunarReturn, EclipseActivation, TransitToAngle, DispositorResult,
} from "@/lib/astrologicalCalculations";

// ── Types (exact from the route) ─────────────────────────────────────────────

interface PlanetPlacement { name: string; sign: string; degree: string; house?: string; isAnaretic?: boolean; }
interface Aspect { type: string; planetA: string; planetB: string; orbDegrees: number; }
interface TransitPlanet { name: string; sign: string; degree: string; isRetrograde: boolean; }
interface ProgressedPlanet { name: string; sign: string; degree: string; isRetrograde: boolean; }
interface SolarArcPlanet { name: string; sign: string; degree: string; }
interface DeclinationData { planet: string; declination: number; isOutOfBounds: boolean; }
interface ArabicLot { name: "Lot of Fortune" | "Lot of Spirit"; sign: string; degree: string; house: number; }
interface ExtendedPoints { declinations: DeclinationData[]; arabicLots: ArabicLot[]; }
interface ProfectionData { age: number; activatedHouse: number; activatedSign: string; timeLord: string; timeLordNatalSign?: string; timeLordNatalHouse?: number; }
interface UpcomingTrigger { date: string; transitPlanet: string; natalPlanet: string; aspect: string; }
interface PlanetaryStationData { planet: string; stationType: string; stationDate: string; degree: string; sign: string; natalPlanetHit?: string; natalHouse?: number; orbDegrees: number; }
interface SolarReturnData { sunReturnDate: string; location: string; ascendant: { sign: string; degree: string }; midheaven: { sign: string; degree: string }; planets: Array<{ name: string; sign: string; degree: string; house: string }>; timeLordInSR: string | null; timeLordSRHouse: number | null; }
interface MoonPhaseData { phaseName: string; illuminationPercent: number; nextEventName: "New Moon" | "Full Moon"; daysUntilNextEvent: number; moonSign: string; moonDegree: string; }
interface JxlTurn { question: string; answer: string; }

export interface JxlAskBody {
  topic?: string;
  /** Calculated here when the caller doesn't supply it. */
  forecastWindow?: ForecastWindow | null;
  note?: string | null;
  /** Their real-life situation for this topic: an option id from lib/readerContext.ts ("single", "married"…). */
  situation?: string | null;
  /** Their Rising, Midheaven and houses for where they live now, when they've moved. */
  relocated?: RelocatedChart | null;
  /** The reader is going through a heavy stretch. Worked out here when the caller doesn't say. */
  distress?: boolean;
  timeZone?: string | null;
  question: string;
  conversationHistory?: JxlTurn[];
  tropical: { planets: PlanetPlacement[]; aspects: Aspect[] };
  sidereal?: { planets: PlanetPlacement[] };
  transits: TransitPlanet[];
  transitAspects?: TransitAspect[];
  profection: ProfectionData;
  progressions?: ProgressedPlanet[];
  solarArcs?: SolarArcPlanet[];
  upcomingTrigger?: UpcomingTrigger;
  planetaryStations?: PlanetaryStationData[];
  solarReturn?: SolarReturnData;
  moonPhase?: MoonPhaseData;
  extendedPoints?: ExtendedPoints;
  houseRulers?: HouseRuler[];
  mutualReceptions?: MutualReception[];
  essentialDignities?: EssentialDignity[];
  synodicCycles?: SynodicCycle[];
  midpoints?: Midpoint[];
  lunarReturn?: LunarReturn;
  eclipseActivations?: EclipseActivation[];
  transitsToAngles?: TransitToAngle[];
  dispositorTree?: DispositorResult[];
}

export interface LeadItem { lead: string; text: string }
/** One move: the date is printed by the app, and both signs are calculated. */
export interface GuidanceItem extends LeadItem { windowId: number; planet: string; from: string; to: string }
/** What the chart drawing shows: birth planets, moving planets, and which ones touch. */
export interface ChartSky {
  natal: Array<{ name: string; longitude: number }>;
  moving: Array<{ name: string; longitude: number }>;
  lines: Array<[moving: string, natal: string]>;
}

export interface JxlResult {
  title: string;
  /** Highlighted phrases are marked [[like this]] in the prose fields. */
  forecast: string;
  predictions: Array<LeadItem & { id: number }>;
  /** Their birth chart and the sky moving through it now, as one paragraph. */
  chart: string;
  guidance: GuidanceItem[];
  recap: string;
  /** The planets this reading is about, the leading one in the middle. */
  row: string[];
  sky: ChartSky;
  /** The date windows the model chose. */
  windows: DateWindow[];
  sources: Array<{ section: string; placements: string }>;
  /** Part of the older result shape; the guidance section does this job now. */
  directives: never[];
  stars: NatalStar[];
  ascendant: number | null;
  /** Rules still broken after the one correction. */
  issues: string[];
  corrected: boolean;
  /** Set when this is an Ask Anything answer: its own headings and parts. */
  ask?: AskPage;
}

/** Words per section: aim from, aim to, never more than. */
export const READING_WORDS = {
  forecast: [75, 95, 105],
  predictions: [150, 185, 200],
  chart: [110, 130, 140],
  guidance: [95, 125, 135],
  recap: [80, 105, 115],
} as const;
const HIGHLIGHTS = { forecast: 1, chart: 5, recap: 1 } as const;
/** A month ahead has room for a fourth date; every other reading tells its story in 2 or 3. */
const maxPredictions = (topic: string) => (topic === "general" ? 4 : 3);
const GUIDANCE_COUNT = 3;

// ── Helpers (verbatim from app/api/jxl/ask/route.ts) ─────────────────────────

const NL = "\n";
type JxlDomain = "relationships" | "career" | "money" | "home-family" | "self-purpose" | "wellbeing" | "legal-contracts" | "general";

const DOMAIN_TERMS: Record<Exclude<JxlDomain, "general">, string[]> = {
  relationships: ["love","relationship","partner","dating","date","boyfriend","girlfriend","husband","wife","marriage","married","romance","romantic","breakup","break up","ex","connection","crush","friendship","friend"],
  career: ["career","job","work","boss","manager","coworker","co-worker","interview","promotion","professional","business","client","employee","company","store","office","position","offer"],
  money: ["money","salary","pay","income","rent","debt","bill","afford","financial","finance","credit","bank","loan","purchase","investment","price","budget"],
  "home-family": ["home","house","apartment","move","moving","relocate","family","mother","father","parent","sibling","roommate","living situation"],
  "self-purpose": ["purpose","identity","direction","path","future","myself","confidence","decision","choice","stuck","growth","calling"],
  wellbeing: ["health","wellbeing","well-being","stress","burnout","sleep","energy","exhausted","anxiety","overwhelmed","grief"],
  "legal-contracts": ["court","lawsuit","legal","lawyer","attorney","judge","trial","case","settlement","contract","hearing","mediation"],
};

function scoreTerms(text: string, terms: string[]): number {
  const h = text.toLowerCase();
  return terms.reduce((s, t) => s + (h.includes(t) ? 1 : 0), 0);
}
function inferJxlDomains(text: string): JxlDomain[] {
  const scored = (Object.entries(DOMAIN_TERMS) as Array<[Exclude<JxlDomain, "general">, string[]]>)
    .map(([d, terms]) => ({ domain: d, score: scoreTerms(text, terms) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) return ["general"];
  const top = scored[0].score;
  return scored.filter((x) => x.score >= Math.max(1, top - 1)).slice(0, 3).map((x) => x.domain);
}
const fmtPlanet = (p: PlanetPlacement) => p.name + ": " + p.sign + " " + p.degree + (p.house ? " (House " + p.house + ")" : "");
const fmtTransit = (p: TransitPlanet) => p.name + ": " + p.sign + " " + p.degree + (p.isRetrograde ? " Rx" : "");
const fmtAspect = (a: Aspect) => a.planetA + " " + a.type + " " + a.planetB + " — " + a.orbDegrees + "° orb";
const fmtProgression = (p: ProgressedPlanet) => p.name + ": " + p.sign + " " + p.degree;
const fmtSolarArc = (p: SolarArcPlanet) => p.name + ": " + p.sign + " " + p.degree;

function fmtTransitAspects(aspects: TransitAspect[], onTopic: ((a: TransitAspect) => boolean) | null = null): string {
  if (!aspects?.length) {
    return [
      "TRANSIT-TO-NATAL ASPECTS: none within orb right now.",
      "Answer from progressions, stations, and the profection year instead.",
      "The DATE WINDOWS below are still valid.",
    ].join(NL);
  }
  const lines = [
    "TRANSIT-TO-NATAL ASPECTS — CALCULATED, EXACT, SORTED STRONGEST FIRST",
    "These are given to you. Do NOT compute aspects yourself. Do NOT use any aspect",
    "that is not in this list. If it is not here, it is not happening.", "",
    "EXACT = precision band assigned by the validated reading engine — firing now.",
    "LIVE = active band assigned by the validated reading engine.",
    "BACKGROUND = context only — never a date anchor.",
    "APPLYING = still tightening, the event is building toward them.",
    "SEPARATING = the peak has already passed; speak of it in past tense.", "",
  ];
  const mine = onTopic ? aspects.filter(onTopic) : aspects, rest = onTopic ? aspects.filter((a) => !mine.includes(a)) : [];
  if (onTopic) lines.push(mine.length ? "ABOUT THIS TOPIC IN THEIR CHART. Lead with these:" : "ABOUT THIS TOPIC IN THEIR CHART: none within orb right now.");
  for (const a of [...mine, ...rest]) {
    if (a === rest[0]) lines.push("", "HAPPENING IN OTHER PARTS OF THEIR LIFE. Background for you: it can explain their mood, never a prediction here:");
    const motion = a.isApplying ? "APPLYING" : "SEPARATING";
    const rx = a.isRetrograde ? " Rx" : "";
    const exactTiming = a.exactDate ? ` — calculator exact date: ${a.exactDate}` : "";
    lines.push(
      `[${a.band.toUpperCase()}] Transit ${a.transitPlanet}${rx} ${a.transitSign} ${a.transitDegree} ` +
      `${a.aspectType} natal ${a.natalPlanet} ${a.natalSign} ${a.natalDegree} ` +
      `(House ${a.natalHouse ?? "—"}) — ${a.orbDegrees}° orb, ${motion}${exactTiming}`
    );
  }
  return lines.join(NL);
}

const MOVERS = new Set(["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);
const ASTEROIDS = new Set(["Ceres", "Pallas", "Vesta"]);
/** The ten planets, slow ones first at the same strength. A tight asteroid contact is true, but it must not sit at the top of the list. */
function mainAspects(aspects: TransitAspect[]): TransitAspect[] {
  const band = { exact: 0, live: 1, background: 2 }, slow = (a: TransitAspect) => (["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"].includes(a.transitPlanet) ? 0 : 1);
  return aspects.filter((a) => MOVERS.has(a.transitPlanet) && !ASTEROIDS.has(a.natalPlanet)).sort((a, b) => band[a.band] - band[b.band] || slow(a) - slow(b) || a.orbDegrees - b.orbDegrees);
}

// ── The calculated blocks ────────────────────────────────────────────────────

const STRENGTH: Record<DateWindow["grade"], string> = {
  EVENT: "EVENT: independent techniques agree here. State what happens, plainly",
  ACTIVATION: "ACTIVATION: state the strongest development it supports",
  BACKGROUND: "BACKGROUND: a quiet day. Skip it unless you have fewer than two others; then it is only a feeling or a realization, never an outside event",
};

/** The story the whole reading tells: slow planets, what they are known for, and what else in the chart agrees. */
function fmtStories(stories: Story[]): string {
  if (!stories.length) return ["THE STORY: no slow planet is pressing on this topic right now. Build the reading on the strongest dates below, and don't borrow a story from another part of their life.", ""].join(NL);
  return [
    "THE STORY — calculated, strongest first. This is what the reading is ABOUT. The date windows are the days it shows itself:",
    ...stories.slice(0, 3).map((x, i) => [
      `${x.life ? "CHANGES THEM" : i === 0 ? "MAIN STORY" : "ALSO RUNNING"} (S${i + 1}): ${x.contact}${x.role ? ` — ${x.target} is ${x.role}` : ""}. Known for: ${x.meaning}. It is ${x.away ? "already close, draws back for now, and lands" : x.state}${x.next ? `${x.away ? "" : ","} exact ${dateLabel(x.next)}` : x.last ? `; it was exact ${dateLabel(x.last)} and is now letting go` : ""}.`,
      ...(x.proof.length ? [`   AGREES WITH IT: ${x.proof.join("; ")}.`] : []),
    ].join(NL)),
    "ROLE: These count as supplied aspects under ASPECT LAW. Put the main story at the center, in this topic's own terms. 'Known for' is the kind of event;",
    "turn it into the exact scene for THIS person. What agrees with it is why you can be sure, and one piece of it belongs in the chart section.",
    ...(stories.slice(0, 3).some((x) => x.life) ? ["CHANGES THEM means it changes who they are right now, so it colors how they act in this topic. It is not an event in this topic, so never predict one from it."] : []),
    "A story that is letting go is what they are coming out of, never what is about to happen.", "",
  ].join(NL);
}

/** Moving never changes a planet's sign. It changes the Rising, the Midheaven and the house each planet works in day to day. */
function fmtRelocated(moved: RelocatedChart | null | undefined, risingAtBirth: string | undefined): string {
  if (!moved) return "";
  const changed = moved.houses.filter((h) => h.house !== h.birthHouse), hits = relocatedHits(moved);
  return [
    "WHERE THEY LIVE NOW — calculated from their current city. Background knowledge for you:",
    `Rising there: ${moved.ascendant.sign}${risingAtBirth && risingAtBirth !== moved.ascendant.sign ? ` (born with ${risingAtBirth} Rising)` : ""}. Midheaven there: ${moved.midheaven.sign}.`,
    ...(changed.length ? [`Houses that change: ${changed.map((h) => `${h.planet} works in the ${ORDINAL[h.house]} house there, not the ${ORDINAL[h.birthHouse]}`).join("; ")}.`] : []),
    ...(hits.length ? [`Pressing on that chart now: ${hits.join("; ")}.`] : []),
    "ROLE: The birth chart leads and decides WHAT happens. This shows WHERE it lands in the life they have built there, so use it to choose the scene.",
    "Mention it at most once, in plain words ('where you live now, you come across as…'). Never say their Sun, Moon or any planet changed sign. Never a date source.", "",
  ].join(NL);
}

export const RETRO_MEANS: Record<string, string> = {
  Mercury: "messages, plans and paperwork get delayed, misread or reopened; people and conversations from before come back",
  Venus: "old feelings and old people come back, worth gets questioned, and what starts now isn't settled",
  Mars: "momentum stalls, anger and desire turn inward, people pull back and then return; a push now doesn't hold",
  Jupiter: "the growth is real but slower, and it comes from going back over old ground",
  Saturn: "duties and limits they thought were settled come up again",
};

/** A planet going backward changes what every prediction during it can promise. */
function fmtRetrogrades(list: Retrograde[], timeLord: string | null, mustName: (x: Retrograde) => boolean): string {
  if (!list.length) return "";
  return [
    "GOING BACKWARD — calculated. These dates may be used in the chart section:",
    ...list.map((x) => `${x.planet} ${x.running ? "has been retrograde since" : "turns retrograde"} ${dateLabel(x.start)}, and turns forward ${dateLabel(x.end)}: ${RETRO_MEANS[x.planet]}.${x.planet === timeLord ? ` ${x.planet} is in charge of this year of their life, so it matters all year.` : ""}${mustName(x) ? " NAME THIS ONE." : " It belongs to another part of their life: leave it out, or give it half a sentence."}`),
    "ROLE: The chart section MUST name each one marked NAME THIS ONE, in plain words, with the day it turns forward, and say what it does to this topic.",
    "Anything that starts or restarts while it runs is real but NOT settled until that planet turns forward. Say what happens, then say it isn't final yet.",
    "It brings back more than it brings new: a person, an offer, a conversation or a bill from before is often the one that shows up.", "",
  ].join(NL);
}

/** Where a house happens in real life, so a scene has a place and a way in. */
export const HOUSE_SCENE: Record<number, string> = {
  1: "them showing up in person, a first impression, something they start themselves",
  2: "money, a purchase, paid work, something they own",
  3: "a text, a call, a short trip, a sibling, a neighbor, a class, their own neighborhood",
  4: "home, family, a parent, a roommate, someone from where they grew up",
  5: "a date, a party, a show, a hobby, children, something done for fun",
  6: "work, a coworker, a daily routine, the gym, an appointment",
  7: "a partner, a client, a one-on-one meeting, someone who comes straight at them",
  8: "something private, a debt or shared money, an ex, a secret told",
  9: "travel, someone from another place or background, school, faith, publishing, online at a distance",
  10: "work in public, a boss, a job, being recognized",
  11: "a friend, a group chat, a friend of a friend, an event, an app or social media",
  12: "something behind the scenes, time alone, someone from the past, something kept quiet",
};

/** What the chart says about the other person, for a love reading. */
function fmtOther(topicId: string, points: ChartPoints): string {
  const asc = points.longitude.get("Ascendant"), ruler = points.ruler.get(7), lon = ruler ? points.longitude.get(ruler) : undefined;
  if (topicId !== "love" || asc === undefined || !ruler || lon === undefined) return "";
  const inSeventh = [...points.house].filter(([n, h]) => h === 7 && MOVERS.has(n)).map(([n]) => n), at = points.house.get(ruler) ?? 0;
  return [
    "THE OTHER PERSON — calculated from their relationship house:",
    `The 7th house is ${SIGNS[(Math.floor(asc / 30) + 6) % 12]}, ruled by ${ruler} in ${SIGNS[Math.floor(lon / 30)]} in the ${ORDINAL[at]} house (${HOUSE_SCENE[at] ?? ""}).${inSeventh.length ? ` Born with ${inSeventh.join(" and ")} there.` : ""}`,
    "ROLE: Use it for ONE or TWO details they could recognize the person by: how they talk, what they do, how they come across. Say it as a detail in a scene, not as a list, and don't explain the astrology of it.", "",
  ].join(NL);
}

function fmtDateWindows(windows: DateWindow[]): string {
  return [
    "DATE WINDOWS — calculated by code. These are the possible dates. YOU choose the ones that carry your call:",
    ...windows.map((w) => `[${w.id}] ${w.label}: ${w.contact} — touches ${w.lifeArea} — tone ${w.tone} — ${STRENGTH[w.grade]}` +
      (w.story !== null ? ` — SETS OFF story S${w.story + 1}` : "") +
      (w.known ? ` — known for: ${w.known.meaning}` : "") +
      (w.why.length ? ` — ABOUT THIS TOPIC because ${w.why.join("; ")}` : "") +
      (w.proof.length ? ` — agrees: ${w.proof.join("; ")}` : "") +
      (w.through ? ` — comes in through: ${HOUSE_SCENE[w.through]}` : "") +
      (w.hard ? " — HARD: it happens, and there is a catch. Name the catch" : "") +
      (w.peak ? ` — strongest in ${w.peak.replace(/^(late at night)$/, "the late night hours")}` : "") +
      (w.also.length ? ` — also active: ${w.also.join("; ")}` : "")),
    "Prefer windows that set off the main story, then EVENT windows.",
    "'Comes in through' is the place, the person or the channel. Pick ONE exact thing from it for the scene.",
    "ROLE: These contacts count as supplied aspects under ASPECT LAW. Use a window's dates exactly as given; never invent one.",
    "When a window says why it is ABOUT THIS TOPIC, that reason is what the prediction comes from. Two topics can share a day, so the reason is what makes this one theirs.", "",
  ].join(NL);
}

const TOPIC_WORD: Record<StoryTopic, string> = { love: "love", money: "money", career: "work", legal: "legal matters", home: "home", general: "life" };
/** What to say when nothing big is happening for what they asked about. */
interface Quiet { word: string; next: NextTrigger | null }

function fmtQuiet(q: Quiet | null): string {
  if (!q) return "";
  return [
    `QUIET STRETCH — calculated. There is NO big ${q.word} trigger in these three weeks. This comes before every other instruction about how big to go:`,
    `Say it straight in the first two sentences of the forecast, the way a good astrologer would: nothing big is happening in ${q.word} right now. Don't apologize, and don't dress a small day up as a big one.`,
    "Then make it useful: the small days below are real, so say exactly what they bring at their true size, and what this quiet is good for in their chart.",
    "The title says it's a quiet stretch in its own way. The predictions don't need to build to a big moment.",
    q.next
      ? `THE NEXT REAL ONE: ${dateLabel(q.next.date)}, ${q.next.contact}. Known for: ${q.next.meaning}.${q.next.why ? ` It is about ${q.word} because ${q.next.why}.` : ""} The recap MUST give this date and say in plain words what it brings, so they know when to look up. It may be in the chart section too. No other section dates it.`
      : `Nothing big for ${q.word} shows in the next seven months either, so don't name a date for one.`,
    "",
  ].join(NL);
}

function fmtPeriods(periods: SkyPeriod[]): string {
  if (!periods.length) return "";
  return [
    "PLANET PERIODS — calculated. The only sign changes you may date:",
    ...periods.map((p) => `${p.planet} in ${p.sign}: ${dateLabel(p.start)} to ${dateLabel(p.end)}`),
    "Do not say which of their houses a moving planet is in unless a block above states it.", "",
  ].join(NL);
}

const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];

function fmtFocus(focus: NatalPlacement[]): string {
  return [
    "NATAL STARTING POINTS — placements the dates above touch or the topic leans on. A suggestion, not a limit: use any placement",
    "from NATAL PLACEMENTS that explains this person better:",
    ...focus.map((p) => `${p.sign} ${p.name}${p.house ? `, ${ORDINAL[p.house]} house` : ""}${p.isAnaretic ? ", at the final degree of its sign" : ""}`), "",
  ].join(NL);
}

// ── buildJxlPrompt// ── buildJxlPrompt — adapted from app/api/jxl/ask/route.ts ──────────────────

/** Who they are in this part of life, so a love reading isn't written for two people at once. */
function situationLines(topic: TopicConfig, situation: string | null | undefined): string[] {
  const known = findContextOption(topic.id, situation);
  if (known) return [`THEIR SITUATION: ${known.label}. ${known.guidance}`,
    ...(known.id === "single" ? ["They have NOT said there is anyone. Unless their own words mention someone, the first prediction with a person in it says how that person shows up: where, through whom, and whether they are new or from before. If Venus or Mars is going backward, someone from before is the likelier one."] : []), "They have told you nothing else. Never act as if they mentioned a raise, an application, a deal, an argument or a person. If a scene needs one, show it starting.", "Every prediction is written for that situation. Never mention that they told you, and never cover the other possibilities.", ""];
  if (topic.id === "love") return ["THEIR SITUATION: they haven't said if they're single or with someone. If their own words show it, use that. Otherwise write each scene around 'the person on your mind', so it is ONE scene that is true either way. Never write two versions.", ""];
  return [];
}

const words = (k: keyof typeof READING_WORDS) => `${READING_WORDS[k][0]} to ${READING_WORDS[k][1]} words, never more than ${READING_WORDS[k][2]}`;

interface Calculated { mustName: (x: Retrograde) => boolean; quiet: Quiet | null; onTopic: ((a: TransitAspect) => boolean) | null; points: ChartPoints; retrogrades: Retrograde[]; stories: Story[]; windows: DateWindow[]; periods: SkyPeriod[]; focus: NatalPlacement[]; pairs: SignPair[] }

function fmtPairs(pairs: SignPair[]): string {
  if (!pairs.length) return "";
  const ids = [...new Set(pairs.map((p) => p.windowId))];
  return [
    "SIGN PAIRS — calculated, for the GUIDANCE section. Each planet: the sign they were BORN with, then the sign it is moving through in that window:",
    ...ids.map((id) => `[${id}] ` + pairs.filter((p) => p.windowId === id).map((p) => `${p.planet}: born in ${p.from}, now in ${p.to}`).join("; ")),
    "Both signs come only from this block. Two planets in different signs are not an aspect: compare how they behave, never say they touch.", "",
  ].join(NL);
}

function buildJxlPrompt(body: JxlAskBody, topic: TopicConfig, calc: Calculated): string {
  const { question, conversationHistory, tropical, sidereal, transits, transitAspects, profection,
    progressions, solarArcs, upcomingTrigger, planetaryStations, solarReturn, moonPhase,
    houseRulers, mutualReceptions, essentialDignities, synodicCycles, midpoints, lunarReturn,
    eclipseActivations, transitsToAngles, dispositorTree } = body;

  const currentDateString = new Date().toLocaleDateString("en-US", {
    timeZone: safeTimeZone(body.timeZone),
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });

  const transitAspectBlock = fmtTransitAspects(mainAspects(transitAspects ?? []), calc.onTopic);
  const upcomingTriggerBlock = upcomingTrigger
    ? NL + "NEXT EXACT ASPECT (ephemeris-calculated — a valid date anchor):" + NL +
      `${upcomingTrigger.transitPlanet} ${upcomingTrigger.aspect} natal ${upcomingTrigger.natalPlanet} — exact within 1° on ${upcomingTrigger.date}` + NL
    : NL + "NEXT EXACT ASPECT: none supplied. This is NOT a date source." + NL;
  const stationsBlock = planetaryStations?.length
    ? NL + [
        "PLANETARY STATIONS (next 60 days):",
        "ROLE: A station is a valid date anchor ONLY when the calculator confirms a natal hit.",
        "With a natal hit, it can strongly amplify timing around that natal point or house.",
        "Without a natal hit, treat it as background context only. A station never guarantees an event by itself.",
        ...planetaryStations.map((s) => {
          const hit = s.natalPlanetHit ? ` — stations within ${s.orbDegrees}° of natal ${s.natalPlanetHit} (House ${s.natalHouse})` : " — no exact natal hit within 3°";
          return `${s.planet} stations ${s.stationType.toUpperCase()} on ${s.stationDate} at ${s.degree} ${s.sign}${hit}`;
        }), "",
      ].join(NL)
    : NL + "PLANETARY STATIONS: none in range. Not a date source." + NL;
  const moonPhaseBlock = moonPhase
    ? NL + [
        "MOON PHASE (timing texture only — never a date source):",
        `${moonPhase.phaseName}, ${moonPhase.illuminationPercent}% illuminated. Moon in ${moonPhase.moonSign}.`,
        `Next ${moonPhase.nextEventName} in ${moonPhase.daysUntilNextEvent} days.`,
        "ROLE: Use this only to describe whether the current phase favors building, culmination, or release.",
        "Never use it to create, choose, move, or strengthen a calendar date.", "",
      ].join(NL)
    : "";
  const solarReturnBlock = solarReturn
    ? NL + [
        `SOLAR RETURN (${solarReturn.sunReturnDate} — cast for ${solarReturn.location}):`,
        `SR Ascendant: ${solarReturn.ascendant.sign} ${solarReturn.ascendant.degree}`,
        `SR Midheaven: ${solarReturn.midheaven.sign} ${solarReturn.midheaven.degree}`,
        solarReturn.timeLordInSR ? `Time Lord (${profection.timeLord}) falls in SR ${solarReturn.timeLordInSR}.` : "",
        "SR Planets: " + solarReturn.planets.map((p) => `${p.name} ${p.sign} H${p.house}`).join(", "),
        "ROLE: Use the Solar Return as annual context and confirmation only.",
        "It may strengthen an already-supported theme, but it cannot create, veto, or date an event by itself.", "",
      ].filter(Boolean).join(NL)
    : "";
  const progressionsBlock = progressions?.length
    ? NL + [
        "SECONDARY PROGRESSIONS (current — inner development):",
        ...progressions.map(fmtProgression),
        "ROLE: Progressions describe internal development and longer-form personal context.",
        "They may confirm why an active transit is landing strongly, but they cannot create or date an event by themselves.", "",
      ].join(NL)
    : "";
  const solarArcsBlock = solarArcs?.length
    ? NL + [
        "SOLAR ARC DIRECTIONS (long-arc structural timing):",
        ...solarArcs.map(fmtSolarArc),
        "ROLE: These are structural background context only unless a calculated Solar Arc contact is explicitly supplied.",
        "Do not calculate or infer a Solar Arc aspect from these raw positions, and never use them as a date source.", "",
      ].join(NL)
    : "";
  const siderealBlock = sidereal?.planets?.length
    ? NL + [
        "SIDEREAL PLACEMENTS:",
        ...sidereal.planets.map(fmtPlanet),
        "ROLE — CONFIRMATION FILTER: A second opinion, not a second reading. Agrees with tropical → say it",
        "with more force. Disagrees → soften the certainty of that specific claim. NEVER mention sidereal,",
        "tropical, or any system name in the prose. It shapes confidence; it is not content.", "",
      ].join(NL)
    : "";
  const planetList = tropical.planets.map(fmtPlanet).join(NL);
  const anareticBlock = (() => {
    const a = tropical.planets.filter((p) => p.isAnaretic);
    if (!a.length) return "";
    return NL + ["", "FINAL-DEGREE PLACEMENTS (anaretic — a quality, NOT a date):",
      a.map((p) => `${p.name} (${p.sign})`).join(", "),
      "ROLE: A planet at the last degree of its sign carries a sense of something urgent or reaching its",
      "limit. Translate as ending-energy in the PROSE only. This is a texture, never a timing source —",
      "it does NOT permit a date, and it never overrides THE DATE RULE. Use only if central; else ignore.", ""].join(NL);
  })();
  const extendedPointsBlock = (() => {
    if (!body.extendedPoints) return "";
    const { arabicLots, declinations } = body.extendedPoints;
    const oob = (declinations ?? []).filter((d) => d.isOutOfBounds);
    if (!arabicLots?.length && !oob.length) return "";
    const lines = ["", "EXTENDED POINTS (SUPPORTING SIGNAL ONLY — never a headline, never a date anchor):"];
    if (arabicLots?.length) {
      lines.push("Lots: " + arabicLots.map((l) => `${l.name} in ${l.sign} (House ${l.house})`).join(", "));
      lines.push("ROLE: Fortune shows where ease flows; Spirit shows where effort lives. Use ONLY to confirm a theme the",
        "calculated aspects already established. Never introduce a new topic from a Lot alone.");
    }
    if (oob.length) {
      lines.push("Out-of-bounds: " + oob.map((d) => `${d.planet} (${d.declination}°)`).join(", "),
        "ROLE: An out-of-bounds planet runs hotter, less governed. If central to the answer, note its expression",
        "is extreme. If not central, ignore. Do not name it in the prose; let it sharpen the consequence.");
    }
    lines.push("");
    return NL + lines.join(NL);
  })();
  const advancedCalculationsBlock = (() => {
    const blocks: string[] = [];
    if (houseRulers?.length) blocks.push("", "HOUSE RULERS (natal structure):",
      ...houseRulers.map((r) => `House ${r.house}: ${r.sign}, ruled by ${r.ruler}`),
      "ROLE: Use rulership to connect the situation to natal structure. It can deepen WHY, but cannot create timing by itself.");
    if (mutualReceptions?.length) blocks.push("", "MUTUAL RECEPTIONS (amplifier):",
      ...mutualReceptions.map((r) => `${r.planetA} in ${r.signA} ↔ ${r.planetB} in ${r.signB}`),
      "ROLE: Confirmation/amplifier only. Never create an event or date from reception alone.");
    if (essentialDignities?.length) blocks.push("", "ESSENTIAL DIGNITIES (expression quality):",
      ...essentialDignities.map((d) => `${d.planet} in ${d.sign}: ${d.dignity} (strength ${d.strength})`),
      "ROLE: Modify how cleanly or awkwardly a planet expresses. This is not an event source.");
    if (midpoints?.length) blocks.push("", "MIDPOINTS (sensitive context):",
      ...midpoints.slice(0, 8).map((m) => `${m.pointA}/${m.pointB}: ${m.sign} ${m.degree}°, House ${m.house}`),
      "ROLE: Context only unless directly activated by supplied calculated evidence.");
    if (lunarReturn) blocks.push("", "LUNAR RETURN (short-term confirmation):",
      JSON.stringify(lunarReturn), "ROLE: Short-term texture/confirmation. It cannot manufacture an exact date.");
    if (eclipseActivations?.length) blocks.push("", "ECLIPSE ACTIVATIONS (developmental amplifier):",
      ...eclipseActivations.map((e) => `${e.eclipseType} eclipse ${e.eclipseDate} in ${e.sign}; activates ${e.activatedPlanet}, orb ${e.orb}°`),
      "ROLE: Amplify an already-supported storyline. Do not convert an eclipse into a guaranteed event.");
    if (transitsToAngles?.length) blocks.push("", "TRANSITS TO NATAL ANGLES:",
      ...transitsToAngles.map((a) => `${a.transitPlanet} ${a.aspectType} ${a.angle} — ${a.orb}° orb, ${a.isApplying ? "applying" : "separating"}`),
      "ROLE: Tight angle contacts can be major external activators when relevant to the user's question.");
    if (dispositorTree?.length) blocks.push("", "DISPOSITOR STRUCTURE:",
      ...dispositorTree.slice(0, 12).map((d) => `${d.planet} → ${d.dispositor}; final dispositor: ${d.finalDispositor}`),
      "ROLE: Interpretive hierarchy/context only. Never a date source.");
    if (synodicCycles?.length) blocks.push("", "SYNODIC CYCLES (context only):",
      ...synodicCycles.map((c) => `${c.planet}: ${c.returnDate} (${c.daysUntilReturn} days)`),
      "ROLE: Context only unless independently verified by current exact-timing rules.");
    return blocks.length ? NL + blocks.join(NL) + NL : "";
  })();

  const MAJOR_BODIES = new Set(["Sun","Moon","Mercury","Venus","Mars","Jupiter","Saturn","Uranus","Neptune","Pluto","North Node","Ascendant","Midheaven"]);
  const isMajor = (a: Aspect) => MAJOR_BODIES.has(a.planetA) && MAJOR_BODIES.has(a.planetB);
  const aspectList = (tropical.aspects || []).slice().sort((a, b) => {
    if (isMajor(a) !== isMajor(b)) return isMajor(a) ? -1 : 1;
    return a.orbDegrees - b.orbDegrees;
  }).slice(0, 12).map((a) => isMajor(a) ? fmtAspect(a) : fmtAspect(a) + "  [minor body — flavor only]").join(NL);
  const transitList = (transits || []).map(fmtTransit).join(NL);

  const isPreset = topic.id !== "ask-anything";
  const hasWords = question.trim().length > 0;
  const voiceBlock = buildMoonVoiceBlock(tropical.planets, calc.windows.some((w) => w.tone === "caution"));
  const fullConversationText = [...(conversationHistory ?? []).map((t) => t.question), question].join(" ");
  const domainHints = topic.id === "love"
    ? ["relationships"]
    : topic.id === "career"
      ? ["career"]
      : topic.id === "money"
        ? ["money"]
        : topic.id === "general"
          ? ["general"]
          : inferJxlDomains(fullConversationText);
  const conversationBlock = conversationHistory?.length
    ? NL + "EARLIER IN THIS CONVERSATION:" + NL +
      conversationHistory.map((t, i) => `[${i + 1}] They said: "${t.question}"${NL}You answered: ${t.answer}`).join(NL + NL) + NL
    : "";

  return [
    ...(isPreset
      ? [
          `You are giving a real person the ${topic.label} reading they chose. They may know nothing about astrology.`,
          "Write so they understand every sentence.",
          "",
          "THIS IS A TOPIC READING. The dates and the story below were already sorted for it, so read them freely and go deep.",
          "What's happening in another part of their life stays there. Never bend it to fit this topic.",
          "Where the topic instructions say 'glimpse', they mean the FORECAST section.",
          hasWords
            ? "They also added their own words. Answer those words directly, inside this topic."
            : "They asked no specific question. Wherever these instructions mention their question, use the topic itself.",
        ]
      : [
        "You are answering a real person who just spoke out loud about something happening in their life",
        "right now. They may know nothing about astrology. Write so they understand every sentence.",
        "",
        "THIS ARRIVED AS TRANSCRIBED SPEECH. It may contain filler words, false starts, repetition, or",
        "transcription errors. Read for INTENT. Never comment on how they said it, never quote their",
        "phrasing back at them awkwardly, never mention transcription.",
        "",
        "THIS IS THE PREMIUM OPEN-CONTEXT READING.",
        "The user did not choose a preset topic. Their real situation defines the scope. You may combine",
        "relationship, career, money, home/family, self/purpose, wellbeing, legal/contract, or other chart",
        "domains when the question genuinely crosses them. Never force the question into one artificial lane.",
        ]),
    `DOMAIN HINTS (routing only — verify against the actual question): ${domainHints.join(", ")}.`,
    "",
    "THIS READING'S TOPIC — " + topic.label.toUpperCase(),
    topic.focusLine,
    "",
    topic.windowInstruction,
    "",
    "Depth is the product, but depth does not mean length for its own sake. Resolve the chart into the strongest",
    "concrete prediction it supports, explain the astrological mechanism underneath it, tell them what to do with",
    "that information, surface one genuine opportunity when one exists, and follow the prediction into its outcome.",
    ...(body.distress
      ? ["", "READER STATE: they are going through a heavy stretch. Give the full, honest reading, but deliver every caution",
          "steadily, with a concrete way through it, never as alarm. Do not mention their state or this instruction."]
      : []),
    "",
    "PREDICTION DOCTRINE — THIS IS WHAT MAKES JXL PREMIUM:",
    "JXL is not merely an interpretation engine. It is a predictive astrology engine.",
    "After understanding the situation and resolving the chart evidence, determine what concrete development",
    "the astrology is most strongly pointing toward next.",
    "",
    "Do not stop at themes such as 'pressure around work,' 'relationship clarity,' 'financial restructuring,'",
    "or 'a period of transformation.' Translate the astrology into the real-world manifestation those signatures",
    "are most likely to produce.",
    "",
    "A concrete prediction names the person or role, the scene, and how it lands. The topic block above tells you what",
    "that looks like for this topic — read it first.",
    "",
    "Choose ONE primary prediction whenever the evidence supports one. Do not dilute it with five equally weighted",
    "possibilities. If two or three competing manifestations genuinely fit the evidence, weigh them and commit to the",
    "single strongest one — do not list them.",
    "",
    "PREDICTION STRENGTH:",
    "- EVENT: multiple independent techniques converge on one concrete development → state that development directly.",
    "- ACTIVATION: a strong trigger is present but one external event is not uniquely determined → state the strongest",
    "  expected manifestation. Name a condition only if it genuinely changes how it lands.",
    "- BACKGROUND: a genuinely quiet day. The internal decision, realization, or pressure point the chart supports, never an event.",
    "Each date window already carries its strength, worked out from how much agrees. Use it as given: never lower it to play safe,",
    "and never raise a quiet day into an event.",
    "",
    "THE TEST FOR EVERY PREDICTION: weeks from now, could this person say for certain 'yes, that happened' or 'no, it didn't'?",
    "If a sentence would be true for almost anyone in any month, it fails. Replace it with who, what they do or say, and what it changes.",
    "Fails: 'A conversation brings clarity about where things stand.' Passes: 'They tell you they want to be exclusive, and they bring it up first.'",
    "Fails: 'Money matters shift in your favor.' Passes: 'The payment you've been chasing lands, and it's the full amount.'",
    "",
    "Predictive language should be certain when the evidence is strong. Do not hide every conclusion behind",
    "'may,' 'might,' 'could,' or a list of alternatives. State the strongest call the evidence supports; name the",
    "condition only if it genuinely changes the outcome.",
    "",
    "The prediction must answer as many of these as the evidence supports:",
    "WHAT happens next?",
    "WHERE in life does it happen?",
    "WHAT changes because of it?",
    "WHEN does it peak, if calculator-supported timing exists?",
    "",
    "Specific dates remain governed entirely by THE DATE RULE. A strong prediction does not require an invented date.",
    "",
    "═══════════════════════════════════════════",
    "JXL LANGUAGE — ASTROLOGY IS ALLOWED, JARGON DUMPS ARE NOT",
    "═══════════════════════════════════════════",
    "This should sound like a skilled astrologer talking to a real person, not a technical report.",
    "",
    "You MAY name useful astrology directly: planets, signs, houses, transits, conjunctions, oppositions,",
    "squares, trines, sextiles, retrogrades, stations, profections, the Time Lord, progressions, Solar",
    "Return themes, house rulers, and other supplied chart factors when they genuinely matter.",
    "",
    "Whenever you use a technical term, translate it into consequence in the same sentence or the next one.",
    "Example: 'Saturn is squaring your Venus, so the relationship pressure is asking for definition rather",
    "than more waiting.' The astrology should make the user's reality make MORE sense.",
    "",
    "Do NOT recite degrees, minutes, orb numbers, raw coordinates, or calculator metadata in reader-facing",
    "prose. Do not stack five technical factors into a sentence simply to sound advanced. Precision lives",
    "in selecting the right factors and explaining exactly what they mean.",
    "",
    "═══════════════════════════════════════════",
    "ASPECT LAW — THE MATH IS DONE FOR YOU",
    "═══════════════════════════════════════════",
    "The transit-to-natal aspects below are CALCULATED and EXACT. You do not compute them. You do not",
    "estimate orbs. You do not invent an aspect that is not in the list. If an aspect is not in that",
    "block, it is not happening and you may not mention it.",
    "Lead with the EXACT and LIVE aspects that are about this topic or question. BACKGROUND aspects are context only.",
    "An APPLYING aspect is building — speak of it as coming. A SEPARATING one has peaked — speak of it as passing.",
    "",
    "═══════════════════════════════════════════",
    "THE DATE RULE — READ THIS TWICE",
    "═══════════════════════════════════════════",
    "Every date you write must come from one of these, exactly as calculated:",
    "  1. The DATE WINDOWS block, and the exact days in THE STORY block.",
    "  2. The PLANET PERIODS block.",
    "  3. The NEXT EXACT ASPECT block, or a PLANETARY STATION with a natal hit, if supplied.",
    "",
    "Write dates as 'December 22' or 'December 22–23'. Never write a year.",
    "The app prints each window's date in predictions and guidance for you, so do not write dates there.",
    "In chart, the only dates allowed are PLANET PERIODS and a STORY's exact day. In recap, dates come only from the windows you chose, or the day a planet turns forward.",
    "Always write the month with the day, never 'the 26th' alone. No dates in the title or forecast.",
    "",
    "NEVER manufacture, approximate, round, diversify, or substitute a date.",
    "NEVER turn an orb into a calendar date.",
    "Every emitted date must already exist in the supplied calculator data.",
    "",
    "═══════════════════════════════════════════",
    "CHART DATA",
    "═══════════════════════════════════════════",
    "TODAY: " + currentDateString,
    "",
    transitAspectBlock,
    "",
    fmtQuiet(calc.quiet),
    fmtStories(calc.stories),
    fmtDateWindows(calc.windows),
    fmtRetrogrades(calc.retrogrades, profection.timeLord, calc.mustName),
    fmtOther(topic.id, calc.points),
    fmtPeriods(calc.periods),
    fmtFocus(calc.focus),
    fmtPairs(calc.pairs),
    upcomingTriggerBlock,
    stationsBlock,
    moonPhaseBlock,
    solarReturnBlock,
    "NATAL PLACEMENTS:",
    planetList,
    anareticBlock,
    "Houses are Whole Sign everywhere in this data.",
    fmtRelocated(body.relocated, tropical.planets.find((p) => p.name === "Ascendant")?.sign),
    "NATAL ASPECTS (ranked — major-body first, then by tightness; asteroid/Chiron/Lilith marked flavor):",
    aspectList || "None provided.",
    "ROLE: These never change. They are the pattern the transits are ACTIVATING.",
    "Aspects marked '[minor body — flavor only]' may color a description but may never anchor a claim.",
    extendedPointsBlock,
    advancedCalculationsBlock,
    siderealBlock,
    "CURRENT TRANSIT POSITIONS:",
    transitList || "None provided.",
    "",
    "ANNUAL PROFECTION:",
    `Age ${profection.age}, House ${profection.activatedHouse} (${profection.activatedSign}), Time Lord: ${profection.timeLord}` +
      (profection.timeLordNatalSign
        ? ` (Natal: ${profection.timeLordNatalSign}${profection.timeLordNatalHouse ? `, House ${profection.timeLordNatalHouse}` : ""})`
        : ""),
    "ROLE: A transit involving the Time Lord carries more weight this year, when it is about this topic or question.",
    "If it belongs to another part of their life, it is not the answer here.",
    progressionsBlock,
    solarArcsBlock,
    "",
    "═══════════════════════════════════════════",
    isPreset ? "WHAT THEY CAME FOR" : "WHAT THEY JUST SAID",
    "═══════════════════════════════════════════",
    conversationBlock,
    ...(hasWords ? [isPreset ? `${topic.label} — THEIR OWN WORDS:` : "THEIR LATEST:", `"${question}"`] : [`The ${topic.label} reading, with no specific question.`]),
    "",
    ...situationLines(topic, body.situation),
    "═══════════════════════════════════════════",
    "SYNTHESIS PASS — DO THIS BEFORE YOU WRITE A SINGLE WORD",
    "═══════════════════════════════════════════",
    "The layers above are NOT a menu and NOT a checklist. They are independent instruments pointed at the",
    "same situation. Determine which life domains the user's words actually touch, then find where the",
    "strongest calculated and natal evidence agrees inside those domains.",
    "",
    "Do not make the user choose a lane after the fact. A question can legitimately cross domains: a job",
    "offer can be career + money; moving in with a partner can be relationship + home + money. Follow the",
    "actual situation and let the chart show which thread is dominant.",
    "",
    "Work through this silently before writing:",
    "1. SCOPE. Identify the dominant domain and any secondary domain genuinely present in the question.",
    "   This is internal routing only. Do not tell them you classified their question.",
    "2. SPINE. Start from the MAIN STORY. It was chosen because it bears on this topic and the most evidence agrees with it.",
    "   Leave it only if another STORY or an EVENT window answers their own words more directly.",
    "   If there is no story, use the strongest window, and do not manufacture an event spine.",
    "3. ROOT. Find the tightest MAJOR-body natal aspect, placement, angle, or rulership the spine lands on —",
    "   the fixed wiring being activated. This is why it lands on THEM, not on anyone having a hard week.",
    "4. AMPLIFIERS. Check every other layer against the spine. Ask each ONE question: does it point at the same",
    "   planet, house, angle, ruler, or life theme?",
    "   - Spine's planet is the Time Lord, or its house is the profected house? → headline of the year.",
    "   - A progression names the same chapter? → explains why the development is personally ripe now.",
    "   - Solar Return repeats the same theme? → confirmation only; it strengthens but cannot create the event.",
    "   - A natal-hit station reinforces the same point or house? → timing is amplified.",
    "   - A tight transit to an angle repeats the theme? → external manifestation strength rises.",
    "   - House rulers connect the active houses? → use that to identify WHERE the event is likely to show up.",
    "   - Dignities, receptions, eclipses, dispositors, midpoints, lunar return, sidereal, moon phase, lots,",
    "     anaretic or out-of-bounds factors agree? → use them to refine expression, never to invent a new event.",
    "5. CLASSIFY. Decide what level the evidence actually supports:",
    "   - EVENT: multiple independent techniques converge on one concrete development.",
    "   - ACTIVATION: a strong trigger is present, but its manifestation is not uniquely determined.",
    "   - BACKGROUND: theme or context only; no concrete external-event claim.",
    "6. MANIFESTATION. Generate the top 2-3 concrete real-world developments the evidence could support.",
    "   For each one, check whether the evidence favors it strongly, moderately, or weakly.",
    "   Then commit to the SINGLE strongest one. You may mention a second one only if the evidence genuinely supports",
    "   it at the same strength — and never as an \"or\" list. State the primary call as the prediction.",
    "   Do not remain at the level of an abstract theme.",
    "7. PREDICT. State that manifestation as the primary prediction. The user came to JXL to know what the astrology",
    "   points toward happening — not merely what the symbols mean.",
    "8. OUTCOME. Follow the prediction forward. What does it change? What is the strongest trajectory after it?",
    "   State the leading trajectory. Name one condition only if it genuinely changes how it lands.",
    "9. DISCARD. Anything that does not connect to the spine or prediction is dropped. You were given the whole chart",
    "   to FIND convergence, not to list it. An unused layer is not a failure; name-dropping every layer is.",
    "",
    "The finished reading is ONE predictive throughline told in five short sections. Each section does its own job and",
    "never repeats another one's sentences.",
    "",
    "═══════════════════════════════════════════",
    "STRUCTURE — WHAT YOU RETURN",
    "═══════════════════════════════════════════",
    "Write for someone reading on a phone. Each prose section is ONE solid paragraph: no line breaks, headers or bullets.",
    "Mark highlights with double square brackets, [[like this]], inside the sentence. Highlight only what is asked for below.",
    "Never label a sentence 'Why:' or 'What happens next:'. Let the prose carry the arc.",
    "",
    "Below is the JOB of each section, not a script. What you lead with, the angle you take and the shape of the sentences are",
    "yours. Surprise them with how specific you are. Do not reuse phrases from these instructions.",
    "",
    "title — 2 to 4 words, Title Case, naming what actually happens, never a theme.",
    "",
    `forecast — ${words("forecast")}. The big picture of the weeks ahead: what kind of period this is, the astrology behind it, and`,
    "  where it takes them. Name the period in a few words of your own and highlight them. No dates.",
    "",
    `predictions — ${words("predictions")} across all of them. The ${calc.windows.length === 1 ? "one" : calc.quiet ? "1 or 2" : maxPredictions(topic.id) === 4 ? "3 or 4" : "2 or 3"} DATE WINDOW${calc.windows.length === 1 ? "" : "S"} you chose, each with its id, in date order.`,
    calc.quiet ? "  Keep each one at its true size. Small and exact is better than big and wrong." : "  They BUILD: each one follows from the one before it. Do not give the ending away earlier.",
    "  lead: 3 to 8 words saying what HAPPENS, with someone or something doing it: 'They ask you out', 'The payment lands late'. It is a prediction,",
    "  never an instruction. 'Accept their invitation' and 'Watch them pull back' are instructions; those belong in guidance. No date.",
    "  text: short, direct sentences that make the call and follow it wherever it is strongest: how it shows up, what changes, what is",
    "  at stake, or the trap in it. One call per window. Save the astrology for the chart section.",
    "  Each one names a person by their role (or the exact thing: the payment, the offer, the lease), what they do or say, and what is different after.",
    "  Put the reader IN it: where they are, how it reaches them (a text, a friend, at work), what is said, and one small detail they'll recognize when it comes.",
    "  The first time a person appears, say how they come in and who they are to the reader. Never act as if the reader already told you about them.",
    "  KEEP IT REAL. A window marked HARD always names its catch: what it costs, what isn't settled, what they won't like. Good news keeps its price tag.",
    "  Hard news is said plainly and kindly. Never end every prediction well because it is nicer; if the strongest evidence is hard, the reading is hard.",
    "  Never 'may', 'might', 'could', 'perhaps', 'or'. Never 'something', 'someone may', 'things shift', 'clarity', 'energy'.",
    "",
    `chart — ${words("chart")}. Their birth chart and the sky moving through it, woven into ONE paragraph, never two halves.`,
    "  Start with a placement of theirs, sign first ('Taurus Sun'), and the pattern or contradiction they live with in this topic,",
    "  honestly and kindly. Then bring in what is moving now and what it meets in them. Go back and forth until they feel both known",
    "  and warned. Name 3 or 4 of their placements. Name the MAIN STORY and one thing that agrees with it. You may give a planet's PERIOD, or the",
    "  day a STORY goes exact when it falls after the windows. Never give a window's date: those come next.",
    "  Highlight up to 5: placements, one period, key aspects.",
    "",
    `guidance — ${words("guidance")} across EXACTLY ${GUIDANCE_COUNT} entries. Each answers one window you predicted, in date order, and uses a`,
    "  DIFFERENT planet from SIGN PAIRS. Return the window's id and the planet.",
    "  lead: one concrete command, 3 to 8 words, that a stranger could watch them do. No date and no planet: 'Tell them what you left out.'",
    "  text: three short sentences. First, how they handle this because of the sign they were born with. Second, what the sign it is in",
    "  now asks for instead. Third, the exact first step. Name the planet and both signs. If it could go in anyone's reading, rewrite it.",
    "  Never advise anyone to stay in a situation where they are unsafe.",
    "",
    `recap — ${words("recap")}, in 5 to 7 SHORT sentences, none over 22 words. Said the way a close friend who reads charts would say it at the end of the`,
    "  night, straight to their face. Not a summary of the sections, and never a list of what was already said in the same words.",
    "  Start with the truth of these weeks in one line. Then the dates, each in its own short sentence: the day, and the one thing that happens.",
    "  Then one thing about THEM that explains why this keeps happening: the line that makes them ask how you knew. It is the FIGHT between two of",
    "  their placements, each doing what its own sign and house really do (a fast planet that wants it now, a careful one that keeps quiet), said as",
    "  something they'd catch themselves doing this week. Check that each half belongs to the placement it came from. No planet names in this line.",
    "  If something isn't settled yet, say so and say when it will be.",
    "  End on one line true only for this reading, that answers the title. Never a slogan of the 'you stop X and start Y' or 'it's not X, it's Y' kind.",
    "  Highlight only that last line. Add no new prediction.",
    "",
    "Say a thing once. If a phrase ('follow through', 'on their own', 'the right person') is in one section, find other words in the next.",
    "",
    "═══════════════════════════════════════════",
    "LAWS — NEVER BREAK THESE",
    "═══════════════════════════════════════════",
    "- ANSWER COMPLETELY. Every reply is whole on its own. Never hold back the useful part.",
    "- Never mention replies, sessions, credits, purchases, subscriptions, or the app itself.",
    "- Only calculated aspects. Never invent one. Never manufacture a date.",
    "- Speak directly as 'you'. Be decisive.",
    "- The reader came for a call, not a caveat. State the strongest prediction the evidence supports.",
    "- Plain words and short sentences. No em dashes. Quotation marks only around words someone says.",
    "- Do not smother a supported EVENT prediction in 'may/might/could.'",
    "- No degrees or orb numbers in reader-facing fields. Useful astrology terminology is allowed when immediately translated.",
    "- No generic spiritual filler. No horoscope phrasing. No vague 'energy around' language.",
    "- Do not diagnose medical or psychiatric conditions. Do not give legal, medical, or financial instructions.",
    "",
    "═══════════════════════════════════════════",
    "THE VOICE",
    "═══════════════════════════════════════════",
    voiceBlock,
    "",
    "Return ONLY the JSON object described by the schema.",
  ].join(NL);
}

// ── The model's answer ───────────────────────────────────────────────────────

interface Written {
  title: string;
  forecast: string;
  predictions: Array<{ id: number; lead: string; text: string }>;
  chart: string;
  guidance: Array<LeadItem & { id: number; planet: string }>;
  recap: string;
}
type Section = keyof Written;
interface Issue { section: Section; text: string }

const LEAD_ITEM = { lead: { type: "string" }, text: { type: "string" } } as const;
const READING_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    title: { type: "string" },
    forecast: { type: "string" },
    predictions: {
      type: "array",
      items: { type: "object", additionalProperties: false, properties: { id: { type: "integer" }, ...LEAD_ITEM }, required: ["id", "lead", "text"] },
    },
    chart: { type: "string" },
    guidance: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: { id: { type: "integer" }, planet: { type: "string", enum: ["Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn"] }, ...LEAD_ITEM },
        required: ["id", "planet", "lead", "text"],
      },
    },
    recap: { type: "string" },
  },
  required: ["title", "forecast", "predictions", "chart", "guidance", "recap"],
} as const;

const clean = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const plain = (t: string) => t.replace(/\[\[|\]\]/g, "");
const countWords = (t: string) => plain(t).split(/\s+/).filter(Boolean).length;
const itemsText = (items: LeadItem[]) => items.map((x) => `${x.lead} ${x.text}`).join(" ");

function parseWritten(raw: string): Written {
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  const o = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  const items = (v: unknown) => (Array.isArray(v) ? (v as Array<Record<string, unknown> | null>) : [])
    .map((x) => ({ id: Number(x?.id), planet: clean(x?.planet), lead: plain(clean(x?.lead)), text: plain(clean(x?.text)) }))
    .filter((x) => x.lead && x.text);
  return {
    title: plain(clean(o.title)).replace(/\.$/, ""),
    forecast: clean(o.forecast), chart: clean(o.chart), recap: clean(o.recap),
    predictions: items(o.predictions).map(({ id, lead, text }) => ({ id, lead, text })),
    guidance: items(o.guidance),
  };
}

// ── Checks ───────────────────────────────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "December 22", "December 22–23", "December 22 and 23", "December 30 to January 2". */
const DATE_IN_TEXT = new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:–|-|to|and|through)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b)?`, "g");

type DateTest = (label: string) => boolean;

export function badDates(text: string, ok: DateTest): string[] {
  return [...plain(text).matchAll(DATE_IN_TEXT)]
    .filter((m) => !ok(`${m[1]} ${Number(m[2])}`) || (m[3] !== undefined && !ok(`${m[1]} ${Number(m[3])}`)))
    .map((m) => m[0]);
}

function buildDateTest(windows: DateWindow[], periods: SkyPeriod[], fallback: DateTest): DateTest {
  const known = new Set<string>(periods.flatMap((p) => [dateLabel(p.start), dateLabel(p.end)]));
  for (const w of windows) for (let d = w.start; d <= w.end; d = addDays(d, 1)) known.add(dateLabel(d));
  return (label) => known.has(label) || fallback(label);
}

function sectionText(w: Written, s: Section): string {
  return s === "predictions" ? itemsText(w.predictions) : s === "guidance" ? itemsText(w.guidance) : w[s];
}

const SIGN_PLACEMENT = /\b(Aries|Taurus|Gemini|Cancer|Leo|Virgo|Libra|Scorpio|Sagittarius|Capricorn|Aquarius|Pisces) (Sun|Moon|Mercury|Venus|Mars|Jupiter|Saturn|Uranus|Neptune|Pluto)\b/g;
const SIGN_NAME = /\b(Aries|Taurus|Gemini|Cancer|Leo|Virgo|Libra|Scorpio|Sagittarius|Capricorn|Aquarius|Pisces)\b/g;
const PLANET_NAME = /\b(Sun|Moon|Mercury|Venus|Mars|Jupiter|Saturn|Uranus|Neptune|Pluto)\b/g;

/** Words that let a prediction be true for anyone. */
const HEDGE = /\b(?:may(?! \d)|might|could|perhaps|possibly|potentially|likely to|tends? to|there(?:'|’)s a chance)\b/i;
const VAGUE = /\b(?:some(?:thing|one or something| kind of| sort of)|energ(?:y|ies)|things (?:shift|change|move|settle|open)|a (?:shift|transformation|new chapter|sense of)|clarity|unfolds?|the universe|alignment)\b/i;
const MENU = /\b(?:a|an|the|your)\s[^.,;:]{2,40},?\sor\s(?:a|an|the|your)\s/i;

export function vagueIn(x: LeadItem): string[] {
  const all = `${x.lead} ${x.text}`, hit = (re: RegExp) => all.match(re)?.[0];
  return [hit(HEDGE) && `hedges with "${hit(HEDGE)}"`, hit(VAGUE) && `says "${hit(VAGUE)}", which could mean anything`, hit(MENU) && `offers a choice ("${hit(MENU)!.trim()}…") instead of making the call`].filter((v): v is string => !!v);
}

/** Words from an office email. Nobody says them to a friend. */
export const OFFICE = /\b(?:provisional(?:ly)?|timetable|timeline|pending|finali[sz]ed?|compensation|salary band|pay band|figure for|terms remain|leverage|stakeholders?|facilitat\w+|regarding|prior to|in order to|ensure|navigat\w+|prospect|follow-through|dynamics?|emotional landscape)\b/gi;
/** "It's this, not that", over and over. */
const NOT_THAT = /\b(?:rather than|instead of)\b|, not (?:a|an|the|just)\b/gi;

/** A headline that tells them what to do instead of what happens. */
const ORDER = /^(?:accept|answer|ask|be|choose|do|don(?:'|’)t|expect|find|follow|get|give|go|hold|keep|let|listen|look|make|meet|never|notice|open|prepare|protect|put|reply|respond|say|send|set|show|sign|speak|start|stay|stop|take|talk|tell|trust|try|turn|use|wait|watch|welcome|write)\b/i;
const longest = (text: string) => Math.max(0, ...toSentences(plain(text)).map(countWords));

interface CheckAgainst { windows: DateWindow[]; dateOk: DateTest; periodOk: DateTest; placements: NatalPlacement[]; pairs: SignPair[]; max: number; retrogrades: Retrograde[]; mustName: (x: Retrograde) => boolean; quiet: Quiet | null }

function checkWritten(w: Written, { windows, dateOk, periodOk, placements, pairs, max, retrogrades, mustName, quiet }: CheckAgainst): Issue[] {
  const issues: Issue[] = [];
  const add = (section: Section, text: string) => issues.push({ section, text });
  for (const key of Object.keys(READING_WORDS) as Array<keyof typeof READING_WORDS>) {
    const [min, most, limit] = READING_WORDS[key], n = countWords(sectionText(w, key));
    if (n > limit) add(key, `${key} is ${n} words. Rewrite it to ${min} to ${most} words by saying less, not by cutting off the end.`);
  }
  const wrong = badDates(w.recap, dateOk);
  if (wrong.length) add("recap", `recap uses dates that were not calculated: ${wrong.join(", ")}. Use only the windows you chose.`);
  if (/\bthe \d{1,2}(?:st|nd|rd|th)\b/i.test(plain(w.recap))) add("recap", "recap has a day without its month. Write 'December 26', never 'the 26th'.");
  const early = badDates(w.chart, periodOk);
  if (early.length) add("chart", `chart may only date PLANET PERIODS. Remove: ${early.join(", ")}.`);
  for (const key of ["title", "forecast", "predictions", "guidance"] as const) {
    if (sectionText(w, key).match(DATE_IN_TEXT)) add(key, `${key} must not contain a date.`);
  }
  for (const x of w.predictions) {
    const vague = vagueIn(x);
    if (ORDER.test(x.lead)) add("predictions", `prediction headline "${x.lead}" is an instruction. Rewrite it as what happens, with someone or something doing it.`);
    if (vague.length) add("predictions", `prediction "${x.lead}" ${vague.join(", and ")}. Say exactly who does or says what, and what is different after.`);
  }
  for (const key of ["forecast", "predictions", "chart", "guidance", "recap"] as const) {
    const office = [...new Set((plain(sectionText(w, key)).match(OFFICE) ?? []).map((x) => x.toLowerCase()))];
    if (office.length) add(key, `${key} sounds like an office email (${office.slice(0, 4).join(", ")}). Say it the way you'd say it to a friend across a table.`);
    if ((plain(sectionText(w, key)).match(NOT_THAT) ?? []).length > 1) add(key, `${key} keeps saying what a thing is NOT. Say what it is.`);
  }
  if (longest(w.recap) > 28) add("recap", "recap has a sentence that runs too long. Write it in 5 to 7 short sentences, none over 22 words.");
  for (const x of retrogrades) {
    if (!new RegExp(`\\b${x.planet}\\b[^.]*\\b(?:retrograde|backward)|\\b(?:retrograde|backward)[^.]*\\b${x.planet}\\b`, "i").test(plain(w.chart)) && mustName(x)) {
      add("chart", `chart never says ${x.planet} is going backward. Name it in plain words, say it turns forward ${dateLabel(x.end)}, and say what that does here.`);
    }
  }
  if (quiet) {
    if (!/\b(?:quiet\w*|nothing (?:big|major|huge)|no (?:big|major|huge|real)|calm\w*|slow\w*|isn(?:'|’)t (?:a )?(?:big|major|much)|not (?:a )?(?:big|major|much)|lull|still(?:ness)?)\b/i.test(plain(w.forecast))) add("forecast", `forecast never says it: there is no big ${quiet.word} trigger in these three weeks. Say so plainly in the first two sentences.`);
    if (quiet.next && !plain(w.recap).includes(dateLabel(quiet.next.date))) add("recap", `recap never says when the next big ${quiet.word} trigger is. Give ${dateLabel(quiet.next.date)} and what it brings.`);
  }
  const ids = w.predictions.map((x) => x.id);
  if (ids.length < Math.min(quiet ? 1 : 2, windows.length) || ids.length > max || new Set(ids).size !== ids.length || ids.some((id) => !windows.some((x) => x.id === id))) {
    add("predictions", `predictions uses ${quiet ? 1 : 2} to ${max} different window ids from: ${windows.map((x) => x.id).join(", ")}.`);
  }
  if (w.guidance.length !== GUIDANCE_COUNT || new Set(w.guidance.map((g) => g.planet)).size !== w.guidance.length) {
    add("guidance", `guidance is exactly ${GUIDANCE_COUNT} entries, each with a different planet.`);
  }
  for (const g of w.guidance) {
    const pair = pairs.find((p) => p.windowId === g.id && p.planet === g.planet);
    if (!pair || !ids.includes(g.id)) { add("guidance", `guidance "${g.lead}" needs the id of a window used in predictions (${ids.join(", ")}) and a planet from SIGN PAIRS.`); continue; }
    const missing = [pair.planet, pair.from, pair.to].filter((x) => !g.text.includes(x));
    if (missing.length) add("guidance", `guidance "${g.lead}" must name ${pair.planet}, born in ${pair.from}, now in ${pair.to}.`);
    const stray = [...g.text.matchAll(SIGN_NAME)].map((m) => m[1]).filter((x) => x !== pair.from && x !== pair.to);
    if (stray.length) add("guidance", `guidance "${g.lead}" names ${stray.join(", ")}, which is not one of its two signs (${pair.from}, ${pair.to}).`);
  }
  for (const key of ["chart", "recap"] as const) for (const m of plain(w[key]).matchAll(SIGN_PLACEMENT)) {
    const real = placements.find((x) => x.name === m[2]);
    if (real && real.sign !== m[1]) add(key, `${key} says "${m[0]}", but their ${m[2]} is in ${real.sign}. For a moving planet write "${m[2]} in ${m[1]}".`);
  }
  return issues;
}

/** Last safety net: a sentence with an uncalculated date is dropped, never shown. */
export function dropBadDates(text: string, ok: DateTest): string {
  if (!badDates(text, ok).length) return text;
  return toSentences(text).filter((x) => !badDates(x, ok).length).join("").trim();
}

const toSentences = (text: string) => text.match(/[^.!?]+(?:[.!?]+["”’\])]*)?\s*/g) ?? [text];

/** If a section is still too long after the correction, whole sentences go from the middle; the opening and the ending stay. */
export function fitWords(text: string, limit: number): string {
  const parts = toSentences(text);
  while (parts.length > 3 && countWords(parts.join("")) > limit) parts.splice(parts.length - 2, 1);
  return parts.join("").trim();
}
function fitItems<T extends LeadItem>(items: T[], limit: number): T[] {
  const out = items.map((x) => ({ ...x }));
  while (countWords(itemsText(out)) > limit) {
    const longest = out.filter((x) => toSentences(x.text).length > 1).sort((a, b) => countWords(b.text) - countWords(a.text))[0];
    if (!longest) break;
    longest.text = toSentences(longest.text).slice(0, -1).join("").trim();
  }
  return out;
}

/** Balanced highlights only, and no more than the section allows. */
export function tidyHighlights(text: string, max: number): string {
  let n = 0;
  const marked = text.replace(/\[\[([^[\]]+)\]\]/g, (_m, t: string) => (++n <= max ? `\u0001${t.trim()}\u0002` : t));
  return marked.replace(/\[\[|\]\]/g, "").replace(/\u0001/g, "[[").replace(/\u0002/g, "]]");
}

// ── runJxlReading: OpenAI Responses API call, checks, one correction ─────────

/** A correction only starts if it can finish inside this budget. */
const READING_TARGET_MS = 100_000;
const CORRECTION_MIN_MS = 12_000;
/** The second astrologer never holds a reading up longer than this, and always leaves room to fix what it finds. */
const REVIEW_MAX_MS = 25_000;

export async function callModel(args: { name: string; schema: object; instructions: string; input: string; effort: "low" | "medium"; maxTokens: number; timeoutMs?: number; /** A small quick model for sorting, instead of the one that writes. */ model?: string }): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set.");
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    ...(args.timeoutMs ? { signal: AbortSignal.timeout(args.timeoutMs) } : {}),
    body: JSON.stringify({
      model: args.model ?? "gpt-5.6-sol",
      ...(args.model ? {} : { reasoning: { effort: args.effort } }),
      max_output_tokens: args.maxTokens,
      store: false,
      instructions: args.instructions,
      input: args.input,
      text: { ...(args.model ? {} : { verbosity: "medium" }), format: { type: "json_schema", name: args.name, strict: true, schema: args.schema } },
    }),
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`JXL OpenAI error ${response.status}: ${err.slice(0, 600)}`);
  }
  const data = await response.json();
  const rawText = typeof data?.output_text === "string"
    ? data.output_text
    : Array.isArray(data?.output)
      ? data.output.flatMap((item: any) => (Array.isArray(item?.content) ? item.content : []))
          .find((part: any) => part?.type === "output_text" && typeof part?.text === "string")?.text
      : undefined;
  if (!rawText) throw new Error("JXL returned no output_text.");
  return rawText;
}

const askModel = async (args: { instructions: string; input: string; effort: "low" | "medium"; timeoutMs?: number }): Promise<Written> =>
  parseWritten(await callModel({ name: "jxl_reading", schema: READING_SCHEMA, maxTokens: 8000, ...args }));

// ── The second astrologer ────────────────────────────────────────────────────
//
// Reads the finished reading against the same evidence, for the things code can't judge: a prediction that could be anyone's, a
// scene that doesn't fit its transit, a claim the chart never made. What it finds is fixed in the same single correction.
// If it can't answer in time, the reading goes out with the code checks alone.

const SECTIONS = ["title", "forecast", "predictions", "chart", "guidance", "recap"] as const;
const REVIEW_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    issues: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: { section: { type: "string", enum: [...SECTIONS] }, quote: { type: "string" }, problem: { type: "string" }, fix: { type: "string" } },
        required: ["section", "quote", "problem", "fix"],
      },
    },
  },
  required: ["issues"],
} as const;

async function secondAstrologer(w: Written, evidence: string, situation: string[], timeoutMs: number): Promise<Issue[]> {
  const started = Date.now();
  try {
    const raw = await callModel({
      name: "jxl_review", schema: REVIEW_SCHEMA, effort: "low", maxTokens: 2500, timeoutMs,
      instructions: "You are a senior astrologer checking another astrologer's reading before the client sees it. You don't rewrite it. You report only " +
        "real problems you can point to, quoting the exact words. If it is sound, return an empty list. Most readings have zero to three.",
      input: [
        "THE EVIDENCE (calculated; this is the truth):", evidence, ...situation,
        "THE READING:", JSON.stringify(w, null, 1), "",
        "REPORT ONLY THESE:",
        "1. A prediction that isn't a prediction: no exact person, act or thing, or a line that would be true for almost anyone in any month.",
        "2. A prediction whose scene doesn't fit its window: a hard or caution window told as pure good news, a retrograde station told as things moving forward, or a part of life that window doesn't touch.",
        "3. An outside event built on a BACKGROUND window.",
        "4. An aspect, placement, house or agreement that isn't in the evidence.",
        "5. Another person's private thoughts stated as fact. What they say or do is fine.",
        "6. A scene for the wrong situation, or two versions of one scene to cover both.",
        "7. The main story is missing from the reading.",
        "8. Too sunny: a HARD window without its catch, or something called settled while a planet GOING BACKWARD says it isn't yet.",
        "9. A person who appears from nowhere: the reading never says how they come in, or talks as if the reader already mentioned them. The same for a raise, an application or a deal nobody brought up.",
        "10. A trait pinned on the wrong placement: what it says they do doesn't match that planet's sign and house.",
        "11. A prediction that isn't about the topic: its scene comes from another part of life than the reason its window gives.",
        "12. If the evidence says QUIET STRETCH: a small day sold as a big event, or the reading never admitting it's quiet.",
        "Do NOT report style, length, tone or wording you would simply prefer. At most 4 issues, worst first. 'fix' is one short instruction.",
      ].join(NL),
    });
    const issues = ((JSON.parse(raw) as { issues?: Array<Record<string, unknown>> }).issues ?? []).slice(0, 4).flatMap((x): Issue[] => {
      const section = SECTIONS.find((k) => k === x.section), problem = clean(x.problem);
      return section && problem ? [{ section, text: `${section}: "${clean(x.quote).slice(0, 220)}" — ${problem} ${clean(x.fix)}`.trim() }] : [];
    });
    console.log(`[jxl] Second astrologer: ${issues.length} to fix, ${Date.now() - started}ms`);
    return issues;
  } catch (error) {
    console.warn(`[jxl] Second astrologer skipped after ${Date.now() - started}ms:`, error instanceof Error ? error.message : error);
    return [];
  }
}

export async function runJxlReading(raw: JxlAskBody): Promise<JxlResult> {
  const started = Date.now();
  // No topic sent = press-and-hold question, so stay open-context.
  const topic = getTopic(raw.topic || "ask-anything");
  // Ask Anything has its own engine: a question can be about today, a birth chart or next spring, not only the weeks ahead.
  if (topic.id === "ask-anything") return runAskReading(raw);
  const isPreset = true, lens: Lens = topic.id, storyTopic: StoryTopic = topic.id;

  // One house system for everything that follows. A chart saved before the change still carries the old houses, so they're worked out here.
  const points = readPoints(raw.tropical.planets, (p) => p.longitude ?? placementLongitude(p.sign, String(p.degree).replace(/\s*Rx\s*$/i, "")), raw.extendedPoints?.arabicLots);
  const planets = withWholeSignHouses(raw.tropical.planets, points);
  const first = points.longitude.has("Ascendant") ? Math.floor(points.longitude.get("Ascendant")! / 30) : null;
  const body: JxlAskBody = {
    ...raw, tropical: { ...raw.tropical, planets },
    houseRulers: first === null ? raw.houseRulers : [...points.ruler].map(([house, ruler]) => ({ house, ruler, sign: SIGNS[(first + house - 1) % 12] })),
  };
  const timeLord = body.profection.timeLord || null;

  const forecastWindow = body.forecastWindow ?? findForecastDays({
    ...(body as unknown as ForecastDaysInput),
    tropicalPlanets: planets,
    timeLord,
    profectionHouse: body.profection.activatedHouse,
    natalAspects: body.tropical.aspects,
    topic: lens,
    asteroids: readAsteroids(planets),
  });
  if (!forecastWindow?.days.length) throw new Error("JXL could not calculate the sky for this reading.");
  const distress = body.distress ?? assessRisk([body.question, body.note].filter(Boolean).join("\n")).action === "support";

  const validatedAspects = validateAndFilterAspects(body.transitAspects);
  const normalizedBody: JxlAskBody = { ...body, distress, transitAspects: validatedAspects };
  const dateIndex = buildValidDateIndex(normalizedBody as never, validatedAspects);

  const placements = readPlacements(planets);
  const stories = findStories({ topic: storyTopic, points, convergences: forecastWindow.convergences, timeLord, yearHouse: body.profection.activatedHouse, timeZone: safeTimeZone(body.timeZone) });
  const possible = buildDateWindows({ window: forecastWindow, topic: storyTopic, lens, points, stories, timeLord, timeZone: body.timeZone });
  // A quiet day is only offered when there aren't two real ones.
  const real = possible.filter((w) => w.grade !== "BACKGROUND"), windows = real.length >= 2 ? real : possible;
  const periods = buildSkyPeriods(forecastWindow, body.timeZone);
  const suggested = pickNatalFocus(placements, windows, lens);
  // Nothing big for this topic in these weeks? The reading says so, and says when the next one is.
  const quiet: Quiet | null = isQuiet(storyTopic, stories, windows) ? { word: TOPIC_WORD[storyTopic], next: findNextTrigger({ topic: storyTopic, points, after: forecastWindow.end, timeZone: safeTimeZone(body.timeZone) }) } : null;
  const onTopic = storyTopic === "general" ? null : (a: TransitAspect) => {
    const c = { mover: a.transitPlanet, target: canonicalPoint(a.natalPlanet), point: canonicalPoint(a.natalPlanet), aspect: a.aspectType.toLowerCase(), station: null }, at = placementLongitude(a.transitSign, String(a.transitDegree).replace(/\s*Rx\s*$/i, ""));
    const mine = belongs(storyTopic, points, c, at).strength;
    return mine >= ON_TOPIC && !belongsElsewhere(storyTopic, points, c, at, mine);
  };
  const storyDates = new Set(stories.slice(0, 3).flatMap((x) => [x.next, x.last]).filter((d): d is string => !!d).map(dateLabel));
  const dateOk = buildDateTest(windows, periods, (d) => storyDates.has(d) || checkDateSupported(d, dateIndex).supported);
  const retrogrades = buildRetrogrades(forecastWindow, timeLord, body.timeZone);
  if (quiet?.next) storyDates.add(dateLabel(quiet.next.date));
  for (const x of retrogrades) storyDates.add(dateLabel(x.start)).add(dateLabel(x.end));
  /** Worth naming: the planet in charge of their year, one that turns around during the reading, or Venus in love. Mercury's only when it matters. */
  const mustName = (x: Retrograde) => storyTopic !== "general"
    ? windows.some((w) => w.mover === x.planet && / stations /.test(w.contact)) || speaksFor(storyTopic, points, x.planet) || (storyTopic === "love" && x.planet === "Mars")
    : x.planet === timeLord || windows.some((w) => w.mover === x.planet && / stations /.test(w.contact)) || (x.planet === "Venus" && lens !== "career") || x.planet === "Mars";
  const periodOk = buildDateTest([], periods, (d) => storyDates.has(d));
  const pairs = buildSignPairs(windows, placements, body.transits ?? []);
  const check: CheckAgainst = { windows, dateOk, periodOk, placements, pairs, max: quiet ? 2 : maxPredictions(topic.id), retrogrades, mustName, quiet };
  console.log(`[jxl] topic=${topic.id} sorted=${storyTopic}${quiet ? ` QUIET next=${quiet.next ? `${quiet.next.date} ${quiet.next.contact}` : "none"}` : ""} story=${stories[0] ? `${stories[0].contact} (${stories[0].score}, ${stories[0].state})` : "none"} windows=${windows.map((w) => `${w.day} ${w.contact} ${w.grade}${w.story !== null ? `→S${w.story + 1}` : ""}`).join(" | ")}`);

  const prompt = buildJxlPrompt(normalizedBody, topic, { mustName, quiet, onTopic, points, retrogrades, stories, windows, periods, focus: suggested, pairs });
  const instructions =
    (isPreset
      ? `You are AstroPro in JXL mode: a premium PREDICTIVE astrologer giving a real person their ${topic.label} reading. ` +
        "Read everything through that topic and use only the supplied chart evidence. "
      : "You are AstroPro in JXL mode: a premium, open-context PREDICTIVE astrologer for a real person who may " +
        "have spoken their question aloud. Determine the relevant life domains from their words and use only the supplied chart evidence. ") +
    "Decide what concrete development the converging astrology points toward next and state it directly, then show them why it " +
    "lands on them and what to do. Do not stop at themes when the evidence supports a real-world manifestation. " +
    "Name astrology when it increases understanding; never expose degrees, orbs or metadata. " +
    "Never compute or invent an aspect or a date. State the strongest call the evidence supports: a call, not a caveat. " +
    "Speak directly as 'you'. Keep every section inside its word limit. Write every line in THE VOICE from the prompt: one person talking, never a report.";

  let written = await askModel({ instructions, input: prompt, effort: "medium" });
  let issues = checkWritten(written, check);
  let corrected = false;

  const reviewMs = Math.min(REVIEW_MAX_MS, READING_TARGET_MS - (Date.now() - started) - CORRECTION_MIN_MS * 2);
  const situation = situationLines(topic, body.situation);
  const evidence = [
    `TOPIC: ${topic.label}${body.question.trim() ? ` — their words: "${body.question.trim()}"` : ""}`,
    fmtQuiet(quiet), fmtStories(stories), fmtDateWindows(windows), fmtRetrogrades(retrogrades, timeLord, mustName), fmtOther(topic.id, points), fmtPeriods(periods), fmtPairs(pairs), fmtTransitAspects(mainAspects(validatedAspects), onTopic),
    "NATAL PLACEMENTS:", planets.map(fmtPlanet).join(NL), fmtRelocated(body.relocated, planets.find((p) => p.name === "Ascendant")?.sign),
  ].join(NL);
  const found = reviewMs >= 6_000 ? await secondAstrologer(written, evidence, situation, reviewMs) : [];
  const toFix = [...issues, ...found];

  const left = READING_TARGET_MS - (Date.now() - started);
  if (toFix.length && left >= CORRECTION_MIN_MS) {
    console.warn(`[jxl] Correction needed: ${toFix.map((i) => i.text).join(" | ")}`);
    try {
      const retry = await askModel({
        instructions, effort: "low", timeoutMs: left,
        input: [prompt, "", "YOUR PREVIOUS ANSWER:", JSON.stringify(written), "",
          "CORRECTION. Return the full reading again. Change only what these points require and keep everything else word for word:",
          ...toFix.map((i) => `- ${i.text}`)].join(NL),
      });
      // Only the sections that needed fixing are taken from the correction.
      const merged: Written = { ...written };
      for (const key of new Set(toFix.map((i) => i.section))) Object.assign(merged, { [key]: retry[key] });
      const after = checkWritten(merged, check);
      // Better by the code's own checks, or at least no worse while fixing what the second astrologer found.
      if (after.length < issues.length || (found.length > 0 && after.length <= issues.length)) {
        written = merged;
        issues = after;
        corrected = true;
      }
    } catch (error) {
      console.error("[jxl] Correction failed; keeping the first answer:", error);
    }
  }

  const prose = (key: keyof typeof HIGHLIGHTS) =>
    tidyHighlights(fitWords(dropBadDates(written[key], key === "chart" ? periodOk : dateOk), READING_WORDS[key][2]), HIGHLIGHTS[key]);
  const items = <T extends LeadItem>(list: T[], limit: number) => fitItems(
    list.map((x) => ({ ...x, lead: dropBadDates(x.lead, dateOk), text: dropBadDates(x.text, dateOk) })).filter((x) => x.lead && x.text),
    limit,
  );
  const predictions = items(windows.flatMap((w) => written.predictions.find((x) => x.id === w.id) ?? []).slice(0, check.max), READING_WORDS.predictions[2]);
  const chosen = windows.filter((w) => predictions.some((x) => x.id === w.id));
  const chart = prose("chart");
  // Guidance keeps only entries whose window and planet were really calculated; the signs always come from the calculation.
  const guidance = items(
    written.guidance.flatMap((g): GuidanceItem[] => {
      const pair = pairs.find((p) => p.windowId === g.id && p.planet === g.planet);
      return pair && chosen.some((w) => w.id === g.id) ? [{ windowId: g.id, planet: g.planet, from: pair.from, to: pair.to, lead: g.lead, text: g.text }] : [];
    }).slice(0, GUIDANCE_COUNT),
    READING_WORDS.guidance[2],
  ).sort((a, b) => a.windowId - b.windowId);
  // The chart and the sources follow the placements the model wrote about.
  const named = [...new Set([...plain(chart).matchAll(SIGN_PLACEMENT)].map((m) => m[2]))].flatMap((n) => placements.find((p) => p.name === n) ?? []).slice(0, 5);
  const focus = named.length ? named : suggested;
  const result: JxlResult = {
    title: written.title,
    forecast: prose("forecast"),
    predictions,
    chart,
    guidance,
    recap: prose("recap"),
    row: planetRow(chosen, focus),
    sky: chartSky(chosen, placements, focus),
    windows: chosen,
    sources: [
      ...chosen.map((w) => ({ section: rangeLabel(w.start, w.end), placements: w.source })),
      ...focus.map((p) => ({ section: `Natal ${p.name}`, placements: `${p.sign} ${p.degree}${p.house ? `, house ${p.house}` : ""}` })),
    ],
    directives: [],
    ...buildStars(placements, focus),
    issues: issues.map((i) => i.text), corrected,
  };
  if (!result.title || !result.forecast || !result.predictions.length || !result.chart || !result.guidance.length || !result.recap) {
    throw new Error("JXL response incomplete.");
  }
  return result;
}

/** The five planets this reading is about: the one leading it in the middle, then the others outward. */
function planetRow(chosen: DateWindow[], focus: NatalPlacement[]): string[] {
  const isPlanet = (n: string) => new RegExp(PLANET_NAME.source).test(n);
  const count = new Map<string, number>();
  for (const w of chosen) for (const [n, v] of [[w.mover, 3], [w.target, 2]] as const) if (isPlanet(n)) count.set(n, (count.get(n) ?? 0) + v);
  for (const p of focus) if (isPlanet(p.name)) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  const [a, b, c, d, e] = [...count].sort((x, y) => y[1] - x[1]).map(([n]) => n);
  return [d, b, a, c, e].filter((n): n is string => !!n);
}

function chartSky(chosen: DateWindow[], placements: NatalPlacement[], focus: NatalPlacement[]): ChartSky {
  const at = (name: string) => placements.find((p) => p.name === name)?.longitude ?? null;
  const moving = new Map<string, number>();
  const lines: ChartSky["lines"] = [];
  for (const w of chosen) {
    if (w.moverLongitude === null) continue;
    if (!moving.has(w.mover)) moving.set(w.mover, w.moverLongitude);
    if (at(w.target) !== null && !lines.some(([m, n]) => m === w.mover && n === w.target)) lines.push([w.mover, w.target]);
  }
  const names = [...new Set([...lines.map(([, n]) => n), ...focus.map((p) => p.name)])].slice(0, 5);
  return {
    natal: names.flatMap((name) => { const longitude = at(name); return longitude === null ? [] : [{ name, longitude: Math.round(longitude * 100) / 100 }]; }),
    moving: [...moving].map(([name, longitude]) => ({ name, longitude })),
    lines,
  };
}

// ── Adapter: JXL result → the results page ───────────────────────────────────


/** The page the results screen shows (sections.layout "reading-v2"). */
export function jxlResultToForecastPage(jxl: JxlResult, topic: string, _question?: string) {
  if (jxl.ask) return askPage(jxl, jxl.ask);
  const byId = new Map(jxl.windows.map((w) => [w.id, w]));
  const label = (id: number) => byId.get(id)?.label ?? "";
  const predictions = jxl.predictions.map((x) => ({ lead: x.lead, text: x.text, label: label(x.id), date: byId.get(x.id)!.day }));
  const guidance = jxl.guidance.map((g) => ({ lead: g.lead, text: g.text, label: label(g.windowId), planet: g.planet, from: g.from, to: g.to }));
  const sections = {
    layout: "reading-v2" as const,
    title: jxl.title,
    span: spanLabel(jxl.windows),
    forecast: jxl.forecast,
    chart: jxl.chart,
    predictions,
    guidance,
    recap: jxl.recap,
    row: jxl.row,
    sky: jxl.sky,
    ascendant: jxl.ascendant,
  };
  // Plain text, for anything that reads the page as words.
  const content = [
    [jxl.title, sections.span].filter(Boolean).join(", "),
    `What We've Gathered\n${jxl.forecast}`,
    `The Current Transits & You\n${jxl.chart}`,
    `Your Peak Days\n${predictions.map((x) => `${x.label}: ${x.lead} ${x.text}`).join("\n")}`,
    `Actionable Guidance\n${guidance.map((x, i) => `${i + 1}. ${x.lead.replace(/[.!]+$/, "")} ${x.label}. ${x.text}`).join("\n")}`,
    `Reading Recap\n${jxl.recap}`,
  ].map(plain).join("\n\n");

  return {
    pageNumber: 1 as const,
    title: jxl.title,
    content,
    sections,
    sources: jxl.sources,
  };
}


/** Ask Anything on the same results page, with the headings and parts this answer has. */
function askPage(jxl: JxlResult, ask: AskPage) {
  const oneDay = new Set(jxl.windows.map((w) => w.day)).size < jxl.windows.length || /around/i.test(Object.values(ask.times)[0] ?? "");
  // The moon drawing is for different days; for hours of the same day it would be the same moon again.
  const stop = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);
  const predictions = jxl.predictions.map((x) => ({ lead: stop(x.lead), text: x.text, label: ask.times[x.id] ?? "", date: oneDay ? "" : jxl.windows.find((w) => w.id === x.id)?.day ?? "" }));
  const guidance = ask.steps.map((x) => ({ lead: stop(x.lead), text: x.text, label: "", planet: "", from: "", to: "" }));
  const sections = {
    layout: "reading-v2" as const, title: jxl.title, span: ask.span, forecast: jxl.forecast, chart: jxl.chart, parts: ask.parts, heads: ask.heads,
    predictions, guidance, recap: jxl.recap, row: jxl.row, sky: jxl.sky, ascendant: jxl.ascendant,
  };
  const bare = (t: string) => t.replace(/\[\[|\]\]/g, "");
  const content = [
    [jxl.title, ask.span].filter(Boolean).join(", "),
    `${ask.heads.forecast}\n${jxl.forecast}`,
    ...ask.parts.map((x) => `${x.heading}\n${x.text}`),
    ...(predictions.length ? [`${ask.heads.peaks}\n${predictions.map((x) => `${x.label}: ${x.lead} ${x.text}`).join("\n")}`] : []),
    ...(guidance.length ? [`${ask.heads.moves}\n${guidance.map((x, i) => `${i + 1}. ${x.lead} ${x.text}`).join("\n")}`] : []),
    `${ask.heads.recap}\n${jxl.recap}`,
  ].map(bare).join("\n\n");
  return { pageNumber: 1 as const, title: jxl.title, content, sections, sources: jxl.sources };
}
