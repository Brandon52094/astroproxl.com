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

import { findForecastDays, validateAndFilterAspects, type ForecastDaysInput, type ForecastWindow } from "@/lib/reading/engine";
import { assessRisk } from "@/lib/crisisDetection";
import { buildValidDateIndex, checkDateSupported } from "@/lib/validateReadingDates";
import { buildVoiceCalibrationBlock } from "@/lib/signVoice";
import { safeTimeZone } from "@/lib/dailyMoments";
import { getTopic } from "./topics";
import type { TopicConfig } from "./topics/types";
import {
  buildDateWindows, buildSignPairs, buildSkyPeriods, buildStars, dateLabel, addDays, pickNatalFocus, rangeLabel, readPlacements, spanLabel,
  type DateWindow, type Lens, type NatalPlacement, type NatalStar, type SignPair, type SkyPeriod,
} from "./readingWindows";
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
}

/** Words per section: aim from, aim to, never more than. */
export const READING_WORDS = {
  forecast: [75, 95, 105],
  predictions: [110, 135, 145],
  chart: [110, 130, 140],
  guidance: [95, 125, 135],
  recap: [115, 130, 142],
} as const;
const HIGHLIGHTS = { forecast: 1, chart: 5, recap: 1 } as const;
/** A month ahead has room for a fourth date; every other reading tells its story in 2 or 3. */
const maxPredictions = (topic: string) => (topic === "general" ? 4 : 3);
const GUIDANCE_COUNT = 3;

// ── Helpers (verbatim from app/api/jxl/ask/route.ts) ─────────────────────────

const NL = "\n";
type VoiceTopic = "love" | "career" | "money" | "general";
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
function inferVoiceTopic(text: string): VoiceTopic {
  const scores: Record<Exclude<VoiceTopic, "general">, number> = {
    love: scoreTerms(text, DOMAIN_TERMS.relationships),
    career: scoreTerms(text, DOMAIN_TERMS.career),
    money: scoreTerms(text, DOMAIN_TERMS.money),
  };
  const ranked = (Object.entries(scores) as Array<[Exclude<VoiceTopic, "general">, number]>).sort((a, b) => b[1] - a[1]);
  return ranked[0][1] > 0 ? ranked[0][0] : "general";
}
const fmtPlanet = (p: PlanetPlacement) => p.name + ": " + p.sign + " " + p.degree + (p.house ? " (House " + p.house + ")" : "");
const fmtTransit = (p: TransitPlanet) => p.name + ": " + p.sign + " " + p.degree + (p.isRetrograde ? " Rx" : "");
const fmtAspect = (a: Aspect) => a.planetA + " " + a.type + " " + a.planetB + " — " + a.orbDegrees + "° orb";
const fmtProgression = (p: ProgressedPlanet) => p.name + ": " + p.sign + " " + p.degree;
const fmtSolarArc = (p: SolarArcPlanet) => p.name + ": " + p.sign + " " + p.degree;

function fmtTransitAspects(aspects: TransitAspect[]): string {
  if (!aspects?.length) {
    return [
      "TRANSIT-TO-NATAL ASPECTS: none within orb right now.",
      "Answer from progressions, stations, and the profection year instead.",
      "The DATE WINDOWS below are still valid.",
    ].join(NL);
  }
  const lines = [
    "TRANSIT-TO-NATAL ASPECTS — CALCULATED, EXACT, SORTED TIGHTEST FIRST",
    "These are given to you. Do NOT compute aspects yourself. Do NOT use any aspect",
    "that is not in this list. If it is not here, it is not happening.", "",
    "EXACT = precision band assigned by the validated reading engine — firing now.",
    "LIVE = active band assigned by the validated reading engine — lead with these.",
    "BACKGROUND = context only — never a date anchor.",
    "APPLYING = still tightening, the event is building toward them.",
    "SEPARATING = the peak has already passed; speak of it in past tense.", "",
  ];
  for (const a of aspects) {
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

// ── The calculated blocks ────────────────────────────────────────────────────

const STRENGTH: Record<DateWindow["grade"], string> = {
  EVENT: "EVENT: state what happens, plainly",
  ACTIVATION: "ACTIVATION: state the strongest development it supports",
  BACKGROUND: "BACKGROUND: an inner shift, realization or pressure; never an outside event",
};

function fmtDateWindows(windows: DateWindow[]): string {
  return [
    "DATE WINDOWS — calculated by code. These are the possible dates. YOU choose the ones that carry your call:",
    ...windows.map((w) => `[${w.id}] ${w.label}: ${w.contact} — touches ${w.lifeArea} — tone ${w.tone} — ${STRENGTH[w.grade]}` +
      (w.also.length ? ` — also active: ${w.also.join("; ")}` : "")),
    "ROLE: These contacts count as supplied aspects under ASPECT LAW. Use a window's dates exactly as given; never invent one.",
    "Read each one through THIS topic or question: how it shows up there, not in some other part of life.", "",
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

const words = (k: keyof typeof READING_WORDS) => `${READING_WORDS[k][0]} to ${READING_WORDS[k][1]} words, never more than ${READING_WORDS[k][2]}`;

interface Calculated { windows: DateWindow[]; periods: SkyPeriod[]; focus: NatalPlacement[]; pairs: SignPair[] }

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

  const transitAspectBlock = fmtTransitAspects(transitAspects ?? []);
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

  const rootQuestion = conversationHistory?.[0]?.question ?? question;
  const isPreset = topic.id !== "ask-anything";
  const hasWords = question.trim().length > 0;
  const voiceTopic: VoiceTopic = topic.id === "ask-anything" ? inferVoiceTopic(rootQuestion) : topic.id;
  const houseSigns = Object.fromEntries((houseRulers ?? []).map(({ house, sign }) => [house, sign])) as Partial<Record<number, string>>;
  const voiceCalibrationBlock = buildVoiceCalibrationBlock(voiceTopic, {
    planets: tropical.planets.map((p) => ({ name: p.name, sign: p.sign })),
    houseSigns,
  });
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
          "THIS IS A TOPIC READING. The topic below is the lens for the whole reading: read every signal through it.",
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
    "- BACKGROUND: use ONLY when no strong trigger exists at all. If there is any exact or live transit that bears on",
    "  the question, treat it as at least ACTIVATION — do not retreat to BACKGROUND to play safe. When it does apply,",
    "  predict the internal decision, realization, or pressure point the chart actually supports. Do not invent an event",
    "  with no evidence behind it.",
    "Do not choose BACKGROUND to avoid risk. BACKGROUND exists for the days/readings where the chart is genuinely quiet,",
    "not as a hedge when the reading feels uncertain.",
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
    "Lead with EXACT and LIVE aspects. BACKGROUND aspects are context only.",
    "An APPLYING aspect is building — speak of it as coming. A SEPARATING one has peaked — speak of it as passing.",
    "",
    "═══════════════════════════════════════════",
    "THE DATE RULE — READ THIS TWICE",
    "═══════════════════════════════════════════",
    "Every date you write must come from one of these, exactly as calculated:",
    "  1. The DATE WINDOWS block.",
    "  2. The PLANET PERIODS block.",
    "  3. The NEXT EXACT ASPECT block, or a PLANETARY STATION with a natal hit, if supplied.",
    "",
    "Write dates as 'December 22' or 'December 22–23'. Never write a year.",
    "The app prints each window's date in predictions and guidance for you, so do not write dates there.",
    "In chart, the only dates allowed are PLANET PERIODS. In recap, dates come only from the windows you chose.",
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
    voiceCalibrationBlock,
    "",
    transitAspectBlock,
    "",
    fmtDateWindows(calc.windows),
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
    "",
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
    "ROLE: Any transit involving the Time Lord is AMPLIFIED — it carries more weight this year than it",
    "otherwise would. If your answer rests on a Time Lord transit, that is the strongest answer available.",
    progressionsBlock,
    solarArcsBlock,
    "",
    "═══════════════════════════════════════════",
    isPreset ? "WHAT THEY CAME FOR" : "WHAT THEY JUST SAID",
    "═══════════════════════════════════════════",
    conversationBlock,
    ...(hasWords ? [isPreset ? `${topic.label} — THEIR OWN WORDS:` : "THEIR LATEST:", `"${question}"`] : [`The ${topic.label} reading, with no specific question.`]),
    "",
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
    "2. SPINE. Choose the strongest VALIDATED signal that directly bears on what they asked.",
    "   Prefer an exact calculator-dated trigger or natal-hit station when it is genuinely relevant;",
    "   otherwise use the tightest EXACT or LIVE transit-to-natal aspect.",
    "   If no strong signal directly bears on the question, do not manufacture an event spine.",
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
    `predictions — ${words("predictions")} across all of them. The ${maxPredictions(topic.id) === 4 ? "3 or 4" : "2 or 3"} DATE WINDOWS you chose, each with its id, in date order.`,
    "  They BUILD: each one follows from the one before it, and the last is the biggest moment. Do not give the ending away earlier.",
    "  lead: a short, plain statement of what happens. No date.",
    "  text: short, direct sentences that make the call and follow it wherever it is strongest: how it shows up, what changes, what is",
    "  at stake, or the trap in it. One call per window. Save the astrology for the chart section.",
    "  For love, speak to someone with a partner and someone single unless they told you which.",
    "",
    `chart — ${words("chart")}. Their birth chart and the sky moving through it, woven into ONE paragraph, never two halves.`,
    "  Start with a placement of theirs, sign first ('Taurus Sun'), and the pattern or contradiction they live with in this topic,",
    "  honestly and kindly. Then bring in what is moving now and what it meets in them. Go back and forth until they feel both known",
    "  and warned. Name 3 or 4 of their placements. You may give a planet's PERIOD. Never give a window's date: those come next.",
    "  Highlight up to 5: placements, one period, key aspects.",
    "",
    `guidance — ${words("guidance")} across EXACTLY ${GUIDANCE_COUNT} entries. Each answers one window you predicted, in date order, and uses a`,
    "  DIFFERENT planet from SIGN PAIRS. Return the window's id and the planet.",
    "  lead: one concrete command, 3 to 8 words, that a stranger could watch them do. No date and no planet: 'Tell them what you left out.'",
    "  text: three short sentences. First, how they handle this because of the sign they were born with. Second, what the sign it is in",
    "  now asks for instead. Third, the exact first step. Name the planet and both signs. If it could go in anyone's reading, rewrite it.",
    "  Never advise anyone to stay in a situation where they are unsafe.",
    "",
    `recap — ${words("recap")}. Bring it home. Pull the ONE most important thing from each section, in order: the period, the pattern in`,
    "  them, the dates, the moves. Then say what it was really about. It should land like the end of a story, not a list.",
    "  End on one line that answers or turns the title, true only for this reading. Never a slogan of the 'you stop X and start Y' or",
    "  'it's not X, it's Y' kind. Highlight only that last line. Add no new prediction.",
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
    "TONE — PRIMARY COMPATIBILITY VOICE + JXL DEPTH",
    "═══════════════════════════════════════════",
    "The VOICE CALIBRATION block above already selected ONE primary compatibility voice. Keep that same voice.",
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

function badDates(text: string, ok: DateTest): string[] {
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

interface CheckAgainst { windows: DateWindow[]; dateOk: DateTest; periodOk: DateTest; placements: NatalPlacement[]; pairs: SignPair[]; max: number }

function checkWritten(w: Written, { windows, dateOk, periodOk, placements, pairs, max }: CheckAgainst): Issue[] {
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
  const ids = w.predictions.map((x) => x.id);
  if (ids.length < Math.min(2, windows.length) || ids.length > max || new Set(ids).size !== ids.length || ids.some((id) => !windows.some((x) => x.id === id))) {
    add("predictions", `predictions uses 2 to ${max} different window ids from: ${windows.map((x) => x.id).join(", ")}.`);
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
function dropBadDates(text: string, ok: DateTest): string {
  if (!badDates(text, ok).length) return text;
  return toSentences(text).filter((x) => !badDates(x, ok).length).join("").trim();
}

const toSentences = (text: string) => text.match(/[^.!?]+(?:[.!?]+["”’\])]*)?\s*/g) ?? [text];

/** If a section is still too long after the correction, whole sentences go from the middle; the opening and the ending stay. */
function fitWords(text: string, limit: number): string {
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
function tidyHighlights(text: string, max: number): string {
  let n = 0;
  const marked = text.replace(/\[\[([^[\]]+)\]\]/g, (_m, t: string) => (++n <= max ? `\u0001${t.trim()}\u0002` : t));
  return marked.replace(/\[\[|\]\]/g, "").replace(/\u0001/g, "[[").replace(/\u0002/g, "]]");
}

// ── runJxlReading: OpenAI Responses API call, checks, one correction ─────────

/** A correction only starts if it can finish inside this budget. */
const READING_TARGET_MS = 55_000;
const CORRECTION_MIN_MS = 12_000;

async function askModel(args: { instructions: string; input: string; effort: "low" | "medium"; timeoutMs?: number }): Promise<Written> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set.");
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    ...(args.timeoutMs ? { signal: AbortSignal.timeout(args.timeoutMs) } : {}),
    body: JSON.stringify({
      model: "gpt-5.6-sol",
      reasoning: { effort: args.effort },
      max_output_tokens: 8000,
      store: false,
      instructions: args.instructions,
      input: args.input,
      text: { verbosity: "medium", format: { type: "json_schema", name: "jxl_reading", strict: true, schema: READING_SCHEMA } },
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
  return parseWritten(rawText);
}

const LENS_OF_DOMAIN: Partial<Record<JxlDomain, Lens>> = { relationships: "love", money: "money", career: "career" };

export async function runJxlReading(body: JxlAskBody): Promise<JxlResult> {
  const started = Date.now();
  const forecastWindow = body.forecastWindow ?? findForecastDays({
    ...(body as unknown as ForecastDaysInput),
    tropicalPlanets: body.tropical.planets,
    timeLord: body.profection.timeLord,
    profectionHouse: body.profection.activatedHouse,
    natalAspects: body.tropical.aspects,
    topic: getTopic(body.topic || "ask-anything").id,
  });
  if (!forecastWindow?.days.length) throw new Error("JXL could not calculate the sky for this reading.");
  const distress = body.distress ?? assessRisk([body.question, body.note].filter(Boolean).join("\n")).action === "support";

  const validatedAspects = validateAndFilterAspects(body.transitAspects);
  const normalizedBody: JxlAskBody = { ...body, distress, transitAspects: validatedAspects };
  const dateIndex = buildValidDateIndex(normalizedBody as never, validatedAspects);
  // No topic sent = press-and-hold question, so stay open-context.
  const topic = getTopic(body.topic || "ask-anything");
  const isPreset = topic.id !== "ask-anything";
  const lens: Lens = topic.id === "ask-anything" ? LENS_OF_DOMAIN[inferJxlDomains(body.question)[0]] ?? "general" : topic.id;

  const placements = readPlacements(body.tropical.planets);
  const windows = buildDateWindows({ window: forecastWindow, topic, lens, planets: body.tropical.planets, timeZone: body.timeZone });
  const periods = buildSkyPeriods(forecastWindow, body.timeZone);
  const suggested = pickNatalFocus(placements, windows, lens);
  const dateOk = buildDateTest(windows, periods, (d) => checkDateSupported(d, dateIndex).supported);
  const periodOk = buildDateTest([], periods, () => false);
  const pairs = buildSignPairs(windows, placements, body.transits ?? []);
  const check: CheckAgainst = { windows, dateOk, periodOk, placements, pairs, max: maxPredictions(topic.id) };

  const prompt = buildJxlPrompt(normalizedBody, topic, { windows, periods, focus: suggested, pairs });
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
    "Speak directly as 'you'. Keep every section inside its word limit. Preserve the primary compatibility voice supplied in the prompt.";

  let written = await askModel({ instructions, input: prompt, effort: "medium" });
  let issues = checkWritten(written, check);
  let corrected = false;

  const left = READING_TARGET_MS - (Date.now() - started);
  if (issues.length && left >= CORRECTION_MIN_MS) {
    console.warn(`[jxl] Correction needed: ${issues.map((i) => i.text).join(" | ")}`);
    try {
      const retry = await askModel({
        instructions, effort: "low", timeoutMs: left,
        input: [prompt, "", "YOUR PREVIOUS ANSWER:", JSON.stringify(written), "",
          "CORRECTION. Return the full reading again. Change only what these points require and keep everything else word for word:",
          ...issues.map((i) => `- ${i.text}`)].join(NL),
      });
      // Only the sections that needed fixing are taken from the correction.
      const merged: Written = { ...written };
      for (const key of new Set(issues.map((i) => i.section))) Object.assign(merged, { [key]: retry[key] });
      const after = checkWritten(merged, check);
      if (after.length < issues.length) {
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
