// ═════════════════════════════════════════════════════════════════════════════
// AstroPro — JXL ENGINE (the main reading engine)
//
// Prediction-first, astrology named and translated, exact calculator dates.
// Topic-aware via lib/reading/topics (getTopic). SignVoice tone calibration
// passed in as a pre-built block from the handler. Outputs the reading shape:
// Intro → Your Natal Configuration (one line per placement, then the core
// contradiction) → Current Planetary Transits (titled) → Specific Predictions by
// Date (titled) → Actionable Guidance → sources. About 1,000 words in all.
// ═════════════════════════════════════════════════════════════════════════════

import { getTopic } from "./topics";
import type { TopicConfig } from "./topics/types";
import { validateAndFilterAspects } from "./engine";
import { buildValidDateIndex, checkDateSupported } from "@/lib/validateReadingDates";
import type { TransitAspect } from "@/lib/transitAspects";

// ── Types ────────────────────────────────────────────────────────────────────

export interface JxlEngineBody {
  question: string;
  tropical: {
    planets: Array<{ name: string; sign: string; degree: string; house?: string; isAnaretic?: boolean }>;
    aspects: Array<{ type: string; planetA: string; planetB: string; orbDegrees: number }>;
  };
  sidereal?: { planets: Array<{ name: string; sign: string; degree: string }> };
  transits: Array<{ name: string; sign: string; degree: string; isRetrograde: boolean }>;
  transitAspects?: TransitAspect[];
  profection: {
    age: number; activatedHouse: number; activatedSign: string; timeLord: string;
    timeLordNatalSign?: string; timeLordNatalHouse?: number;
  };
  progressions?: Array<{ name: string; sign: string; degree: string; isRetrograde?: boolean }>;
  solarArcs?: Array<{ name: string; sign: string; degree: string }>;
  upcomingTrigger?: { date: string; transitPlanet: string; natalPlanet: string; aspect: string };
  planetaryStations?: Array<{ planet: string; stationType: string; stationDate: string; degree: string; sign: string; natalPlanetHit?: string; natalHouse?: number; orbDegrees: number }>;
  solarReturn?: { sunReturnDate: string; location: string; ascendant: { sign: string; degree: string }; midheaven: { sign: string; degree: string }; planets: Array<{ name: string; sign: string; degree: string; house: string }>; timeLordInSR: string | null; timeLordSRHouse: number | null };
  moonPhase?: { phaseName: string; illuminationPercent: number; nextEventName: "New Moon" | "Full Moon"; daysUntilNextEvent: number; moonSign: string; moonDegree: string };
  extendedPoints?: { declinations: Array<{ planet: string; declination: number; isOutOfBounds: boolean }>; arabicLots: Array<{ name: string; sign: string; degree: string; house: number }> };
  houseRulers?: Array<{ house: number; sign: string; ruler: string }>;
  mutualReceptions?: Array<{ planetA: string; signA: string; planetB: string; signB: string }>;
  essentialDignities?: Array<{ planet: string; sign: string; dignity: string; strength: number }>;
  synodicCycles?: Array<{ planet: string; returnDate: string; daysUntilReturn: number }>;
  midpoints?: Array<{ pointA: string; pointB: string; sign: string; degree: string; house: number }>;
  lunarReturn?: { date: string; moonSign: string; moonDegree: string; daysUntil: number };
  eclipseActivations?: Array<{ eclipseDate: string; eclipseType: "Solar" | "Lunar"; degree: number; sign: string; activatedPlanet: string; orb: number; durationMonths: number }>;
  transitsToAngles?: Array<{ angle: "Ascendant" | "Midheaven" | "Descendant" | "Imum Coeli"; angleDegree: number; angleSign: string; transitPlanet: string; transitDegree: number; transitSign: string; aspectType: string; orb: number; isApplying: boolean; exactDate?: string; exactJulianDay?: number }>;
  dispositorTree?: Array<{ planet: string; dispositor: string; finalDispositor: string }>;
  timeZone?: string | null;
}

export interface JxlPrediction {
  /** The first (or only) day, from the calculator. "" when it couldn't be verified. */
  date: string;
  /** The last day of a window, only when it is also a calculator date. */
  endDate: string | null;
  time: string | null;
  /** 2–3 words for the key dates card. */
  label: string;
  headline: string;
  text: string;
}

/** A bold lead-in and its text: a natal placement, a transit, or a directive. */
export interface JxlItem {
  lead: string;
  text: string;
}

export interface JxlSections {
  kind: "jxl";
  focus: string;
  intro: string;
  natalConfig: { opening: string; placements: JxlItem[]; contradiction: string };
  transits: JxlItem[];
  predictions: JxlPrediction[];
  guidance: JxlItem[];
  /** Ask Anything only; "" in topic readings. */
  confirmation: string;
  /** No longer written (kept empty so older code that reads it still works). */
  recap: {
    finale: string;
    paragraphs: string[];
  };
  followupQuestion: string;
  mode: "topic" | "ask";
}

export interface JxlPage {
  pageNumber: 1;
  title: string;
  content: string;
  sections: JxlSections;
  sources: Array<{ section: string; placements: string }>;
}

export interface JxlEngineInput {
  body: JxlEngineBody;
  topic: string;
  voiceBlock: string;
}

// ── Formatting helpers ───────────────────────────────────────────────────────

const NL = "\n";

const MAJOR_BODIES = new Set([
  "Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn",
  "Uranus", "Neptune", "Pluto", "North Node", "Ascendant", "Midheaven",
]);

function fmtPlanet(p: { name: string; sign: string; degree: string; house?: string }): string {
  return `${p.name}: ${p.sign} ${p.degree}${p.house ? ` (House ${p.house})` : ""}`;
}

function fmtAspect(a: { planetA: string; planetB: string; type: string; orbDegrees: number }): string {
  return `${a.planetA} ${a.type} ${a.planetB} — ${a.orbDegrees}° orb`;
}

function fmtTransitAspects(aspects: TransitAspect[]): string {
  if (!aspects?.length) {
    return [
      "TRANSIT-TO-NATAL ASPECTS: none within orb right now.",
      "Answer from progressions, stations, and the profection year instead.",
      "With no aspects in orb, there is very likely NO date to give. Return an empty predictions array",
      "unless a station or the next exact aspect below supplies a real date.",
    ].join(NL);
  }
  const lines = [
    "TRANSIT-TO-NATAL ASPECTS — CALCULATED, EXACT, SORTED TIGHTEST FIRST",
    "These are given to you. Do NOT compute aspects yourself. Do NOT use any aspect",
    "that is not in this list. If it is not here, it is not happening.",
    "",
    "EXACT = precision band assigned by the validated engine — firing now.",
    "LIVE = active band — lead with these.",
    "BACKGROUND = context only — never a date anchor.",
    "APPLYING = still tightening; the event is building.",
    "SEPARATING = the peak has passed; speak of it in past tense.",
    "",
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

// ── Topic-specific heading suffixes ──────────────────────────────────────────

function topicLabel(topic: TopicConfig): string {
  if (topic.id === "general") return "Configuration";
  if (topic.id === "ask-anything") return "Configuration";
  return `${topic.label} Configuration`;
}

function topicNatalHeading(topic: TopicConfig): string {
  if (topic.id === "general" || topic.id === "ask-anything") return "Your Natal Configuration (Direct Reading)";
  return `Your Natal ${topic.label} Configuration (Direct Reading)`;
}

// ── Length: hard caps behind the prompt's word targets ───────────────────────

const MAX_PLACEMENTS = 5;
const MAX_TRANSITS = 4;
const MAX_PREDICTIONS = 3;
const MAX_GUIDANCE = 4;

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A sortable time for "December 23", "December 23, 2026" or "2026-12-23". Year-less dates mean the next one. */
function dateValue(date: string): number {
  const iso = date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const m = date.match(/([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  const month = m ? MONTH_NAMES.indexOf(m[1].slice(0, 3).toLowerCase()) : -1;
  if (!m || month < 0) return Number.MAX_SAFE_INTEGER;
  if (m[3]) return Date.UTC(Number(m[3]), month, Number(m[2]));
  const now = Date.now();
  const year = new Date(now).getUTCFullYear();
  const value = Date.UTC(year, month, Number(m[2]));
  // More than ~2 months behind us: it's next year's (a January date in a December reading).
  return value < now - 60 * 86_400_000 ? Date.UTC(year + 1, month, Number(m[2])) : value;
}

// ── Prompt builder ───────────────────────────────────────────────────────────

function buildJxlPrompt(
  body: JxlEngineBody,
  topic: TopicConfig,
  voiceBlock: string,
  mode: "topic" | "ask",
): string {
  const {
    question, tropical, sidereal, transits, transitAspects, profection,
    progressions, solarArcs, upcomingTrigger, planetaryStations, solarReturn, moonPhase,
    houseRulers, mutualReceptions, essentialDignities, synodicCycles, midpoints, lunarReturn,
    eclipseActivations, transitsToAngles, dispositorTree,
  } = body;

  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });

  const isAsk = mode === "ask";
  const natalHeading = topicNatalHeading(topic);
  const contLine = topic.id === "love"
    ? "Core contradiction:"
    : topic.id === "money"
      ? "Core contradiction:"
      : topic.id === "career"
        ? "Core contradiction:"
        : "Core contradiction:";

  const structureBlock = isAsk
    ? [
        "═══════════════════════════════════════════",
        "STRUCTURE — WHAT YOU RETURN (ASK ANYTHING)",
        "═══════════════════════════════════════════",
        "",
        "TITLE — 2 to 4 words. Sharp, specific to what they actually asked.",
        "",
        "ANSWER — exactly 3 substantial, flowing paragraphs separated by \\n\\n. No headers. No bullets.",
        "  Paragraph 1 — THE PREDICTION: Open with the concrete development the astrology points toward. Answer their question immediately. Make the call first.",
        "  Paragraph 2 — WHY THIS HAPPENS: The two to four chart factors that make this prediction specific to THIS person — natal pattern, house/rulership, Time Lord, progression, Solar Return, angle activation, station, or other converging evidence.",
        "  Paragraph 3 — WHAT HAPPENS NEXT: Follow the development forward. What changes, how it unfolds, what to do with it, the strongest supported outcome.",
        "",
        "WHERE EACH PART GOES:",
        "  Paragraph 1 → `intro`.",
        "  Paragraph 2 → `natalConfig.opening`. Leave `placements` empty and `contradiction` an empty string.",
        "  Paragraph 3 → `transits` as ONE item with an empty `lead`.",
        "  `predictions`: 0 or 1 dated window, only if the chart supplies one. `guidance`: 0 or 1 directive.",
        "  `confirmation`: one warm sentence naming what they already sense.",
      ].join(NL)
    : [
        "═══════════════════════════════════════════",
        "STRUCTURE — WHAT YOU RETURN",
        "═══════════════════════════════════════════",
        "",
        "You write the reading in FIVE parts, returned as structured JSON.",
        "LENGTH IS A HARD LIMIT: about 1,000 words in total, never more than 1,050. Stay inside each part's limit.",
        "Say each thing once. Do not restate a placement, a transit or a date's meaning in a second part.",
        "Every sentence tells the reader something about them or their weeks. Cut anything else.",
        "",
        "TITLE — 2 to 4 words. Sharp. The name of the season they are entering.",
        "",
        "1. `intro` — 3 sentences, 70 words at most. THE PREDICTION.",
        "   Sentence 1: 'In the next few weeks, your [topic] life enters a [name-the-season] window.'",
        "   Sentence 2: the one or two transits driving it and the natal placements they hit.",
        "   Sentence 3: what this period is NOT, and what it really is.",
        "   Do not list the dates here. They appear in a card above the intro.",
        "",
        `2. \`natalConfig\` — 210 words at most in total. Heading the reader sees: "${natalHeading}".`,
        "   - `opening`: 2 short sentences. First, the three placements that matter most for this topic, with their",
        "     degrees copied exactly from NATAL PLACEMENTS. Then the combination in quotes: This is a \"[trait] + [trait] + [trait]\" combination.",
        "   - `placements`: 3 or 4 items, one per placement, 40 words at most each.",
        "     `lead` is the placement: 'Sun in Taurus (third house)'. Write the house only if it was supplied.",
        "     `text` is what this person actually does because of it, for THIS topic: the need, then the catch.",
        "   - `contradiction`: one or two sentences, 30 words at most, setting the placements against each other",
        "     ('Taurus wants stability, Gemini wants novelty…') and landing on how that shows in them.",
        "     Do not write the words 'Core contradiction'; the page adds them.",
        "   No transits in this part.",
        "",
        "3. `transits` — 2 to 4 items, 260 words at most in total. Heading: 'Current Planetary Transits vs. Your Natal Chart'.",
        "   One item per transit that matters for this topic, strongest first, 65 words at most each.",
        "   `lead` names it: 'Venus square Pluto', or with its date when the calculator supplied one: 'Mercury square Saturn (December 27)'.",
        "   `text`: what it touches in their natal chart, then what that does in real life.",
        "",
        "4. `predictions` — up to 3 dated calls, 70 words at most each. Heading: 'Specific Predictions by Date'.",
        "   - `date`: exact, from the calculator, e.g. 'December 23'.",
        "   - `endDate`: only when a SECOND calculator date closes the same development, e.g. 'December 26'. Otherwise null.",
        "     Never stretch one date into a range.",
        "   - `time`: the clock time if the calculator supplied one, otherwise null.",
        "   - `label`: 2 or 3 words for the key dates card, e.g. 'Words Misfire'.",
        "   - `headline`: 2 to 6 words naming what happens, e.g. 'Communication misfires'.",
        "   - `text`: the concrete event and what changes because of it. Do not repeat the date or the headline.",
        "     In love readings you don't know their status: you may write 'If you have a partner: …' and 'If single: …'.",
        "   Every prediction is committed. No 'may/might/could.' Fewer than 3 is fine when the calculator supplies fewer dates.",
        "",
        "5. `guidance` — 3 or 4 directives, 65 words at most each. Heading: 'Actionable Guidance'. Direct, no softening.",
        "   - `lead`: the instruction itself as one full sentence, e.g. 'Do not use chatting to replace true expression.'",
        "   - `text`: why, from their chart, then how to catch themselves when the old pattern pulls.",
        "   Tie them to the natal placements and the dates already given.",
        "",
        "`confirmation`: return an empty string.",
      ].join(NL);

  return [
    `You are AstroPro, a precision personal astrologer. Read this person's complete natal chart against the exact current positions of the planets and deliver a direct, specific ${topic.label} reading.`,
    "",
    "═══════════════════════════════════════════",
    `THIS READING'S TOPIC — ${topic.label.toUpperCase()}`,
    "═══════════════════════════════════════════",
    "",
    topic.focusLine,
    "",
    topic.windowInstruction,
    "",
    "═══════════════════════════════════════════",
    "VOICE BY SECTION",
    "═══════════════════════════════════════════",
    "",
    voiceBlock,
    "",
    "The voice notes set TONE only. If they name sections or lengths that differ from STRUCTURE below, STRUCTURE wins.",
    "",
    "═══════════════════════════════════════════",
    "LAWS — NEVER BREAK THESE",
    "═══════════════════════════════════════════",
    "",
    "- ANSWER COMPLETELY. Every reply is whole on its own. Never hold back the useful part.",
    "- Never mention replies, sessions, credits, purchases, subscriptions, or the app itself.",
    "- Only calculated aspects. Never invent one. Never manufacture a date.",
    "- Speak directly as 'you'. Be decisive, but match certainty to EVENT, ACTIVATION, or BACKGROUND.",
    "- Prediction-first does not mean fabrication. Never claim 100% certainty from astrology.",
    "- Do not smother a supported EVENT prediction in 'may/might/could.'",
    "- No orb numbers in reader-facing fields, and no degrees except in `natalConfig.opening`. Useful astrology terminology is allowed when immediately translated into lived meaning.",
    "- No generic spiritual filler. No horoscope phrasing. No vague 'energy around' language.",
    "- Do not diagnose medical or psychiatric conditions. Do not give legal, medical, or financial instructions.",
    "",
    "═══════════════════════════════════════════",
    "THE DATE RULE — READ THIS TWICE",
    "═══════════════════════════════════════════",
    "",
    "Every specific date you return must trace directly to a calculator-supplied exact date from:",
    "  1. The NEXT EXACT ASPECT block, if one was supplied.",
    "  2. A PLANETARY STATION with a natal hit.",
    "  3. An EXACT or LIVE calculated aspect that includes a calculator exact date.",
    "",
    "Zero dates is a CORRECT and COMMON answer. NEVER manufacture, approximate, or substitute a date.",
    "NEVER turn an orb into a calendar date. Every emitted date must already exist in the supplied calculator data.",
    "",
    "═══════════════════════════════════════════",
    "CHART DATA",
    "═══════════════════════════════════════════",
    "",
    `TODAY: ${today}`,
    "",
    "TRANSIT-TO-NATAL ASPECTS (calculated, exact, sorted tightest first):",
    fmtTransitAspects(transitAspects ?? []),
    "",
    upcomingTrigger
      ? `NEXT EXACT ASPECT (valid date anchor): ${upcomingTrigger.transitPlanet} ${upcomingTrigger.aspect} natal ${upcomingTrigger.natalPlanet} — exact within 1° on ${upcomingTrigger.date}`
      : "NEXT EXACT ASPECT: none supplied. This is NOT a date source.",
    "",
    planetaryStations?.length
      ? ["PLANETARY STATIONS (next 60 days):", "A station is a valid date anchor ONLY when the calculator confirms a natal hit.", ...planetaryStations.map((s) => `${s.planet} stations ${s.stationType.toUpperCase()} on ${s.stationDate} at ${s.degree} ${s.sign}${s.natalPlanetHit ? ` — stations within ${s.orbDegrees}° of natal ${s.natalPlanetHit} (House ${s.natalHouse})` : " — no exact natal hit within 3°"}`)].join(NL)
      : "PLANETARY STATIONS: none in range. Not a date source.",
    "",
    "NATAL PLACEMENTS:",
    ...tropical.planets.map(fmtPlanet),
    "",
    "NATAL ASPECTS (ranked — major-body first, then by tightness):",
    (tropical.aspects ?? []).slice().sort((a, b) => {
      const aMajor = MAJOR_BODIES.has(a.planetA) && MAJOR_BODIES.has(a.planetB);
      const bMajor = MAJOR_BODIES.has(b.planetA) && MAJOR_BODIES.has(b.planetB);
      if (aMajor !== bMajor) return aMajor ? -1 : 1;
      return a.orbDegrees - b.orbDegrees;
    }).slice(0, 12).map(fmtAspect).join(NL) || "None provided.",
    "",
    "CURRENT TRANSIT POSITIONS:",
    ...(transits ?? []).map((p) => `${p.name}: ${p.sign} ${p.degree}${p.isRetrograde ? " Rx" : ""}`),
    "",
    "ANNUAL PROFECTION:",
    `Age ${profection.age}, House ${profection.activatedHouse} (${profection.activatedSign}), Time Lord: ${profection.timeLord}` +
      (profection.timeLordNatalSign ? ` (Natal: ${profection.timeLordNatalSign}${profection.timeLordNatalHouse ? `, House ${profection.timeLordNatalHouse}` : ""})` : ""),
    "ROLE: Any transit involving the Time Lord is AMPLIFIED — it carries more weight this year.",
    "",
    progressions?.length ? `SECONDARY PROGRESSIONS: ${progressions.map((p) => `${p.name}: ${p.sign} ${p.degree}`).join(", ")}` : "",
    solarArcs?.length ? `SOLAR ARC DIRECTIONS: ${solarArcs.map((s) => `${s.name}: ${s.sign} ${s.degree}`).join(", ")}` : "",
    solarReturn ? `SOLAR RETURN (${solarReturn.sunReturnDate}, cast for ${solarReturn.location}): Asc ${solarReturn.ascendant.sign} ${solarReturn.ascendant.degree}; MC ${solarReturn.midheaven.sign} ${solarReturn.midheaven.degree}; Time Lord in SR: ${solarReturn.timeLordInSR ?? "not prominent"}; SR planets: ${solarReturn.planets.map((p) => `${p.name} ${p.sign} H${p.house}`).join(", ")}` : "",
    moonPhase ? `MOON PHASE: ${moonPhase.phaseName}, ${moonPhase.illuminationPercent}% illuminated; Moon in ${moonPhase.moonSign}; next ${moonPhase.nextEventName} in ${moonPhase.daysUntilNextEvent} days.` : "",
    eclipseActivations?.length ? `ECLIPSE ACTIVATIONS: ${eclipseActivations.map((e) => `${e.eclipseType} eclipse ${e.eclipseDate} in ${e.sign} activates ${e.activatedPlanet} (orb ${e.orb}°)`).join("; ")}` : "",
    transitsToAngles?.length ? `TRANSITS TO ANGLES: ${transitsToAngles.map((a) => `${a.transitPlanet} ${a.aspectType} ${a.angle} — ${a.orb}° orb${a.isApplying ? ", applying" : ", separating"}`).join("; ")}` : "",
    lunarReturn ? `LUNAR RETURN: ${lunarReturn.date} in ${lunarReturn.moonSign}` : "",
    houseRulers?.length ? `HOUSE RULERS: ${houseRulers.map((h) => `House ${h.house} (${h.sign}) → ${h.ruler}`).join("; ")}` : "",
    mutualReceptions?.length ? `MUTUAL RECEPTIONS: ${mutualReceptions.map((m) => `${m.planetA} in ${m.signA} ↔ ${m.planetB} in ${m.signB}`).join("; ")}` : "",
    essentialDignities?.length ? `ESSENTIAL DIGNITIES: ${essentialDignities.map((d) => `${d.planet} in ${d.sign}: ${d.dignity}`).join("; ")}` : "",
    midpoints?.length ? `MIDPOINTS: ${midpoints.slice(0, 8).map((m) => `${m.pointA}/${m.pointB}: ${m.sign} ${m.degree}°, House ${m.house}`).join("; ")}` : "",
    dispositorTree?.length ? `DISPOSITORS: ${dispositorTree.slice(0, 12).map((d) => `${d.planet} → ${d.dispositor} (final: ${d.finalDispositor})`).join("; ")}` : "",
    "",
    "═══════════════════════════════════════════",
    isAsk ? "WHAT THEY ASKED" : "WHAT THIS READING IS ABOUT",
    "═══════════════════════════════════════════",
    "",
    isAsk
      ? `THEIR QUESTION: "${question}"`
      : `They picked the topic "${topic.label}" and did not ask a specific question. Read the whole chart through the ${topic.label} lens. The intro names the season. Every section stays inside the topic.`,
    "",
    structureBlock,
    "",
    "Return ONLY a valid JSON object — no markdown, no code fences, no preamble:",
    '{"title":"Two To Four Words","answer":{"intro":"...","natalConfig":{"opening":"...","placements":[{"lead":"...","text":"..."}],"contradiction":"..."},"transits":[{"lead":"...","text":"..."}],"predictions":[{"date":"December 23","endDate":null,"time":null,"label":"...","headline":"...","text":"..."}],"guidance":[{"lead":"...","text":"..."}]},"sources":[{"factor":"The timing","placements":"..."}],"confirmation":""}',
  ].join(NL);
}

// ── Main engine function ─────────────────────────────────────────────────────

const ITEM_LIST_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    properties: { lead: { type: "string" }, text: { type: "string" } },
    required: ["lead", "text"],
  },
};

export async function runJxlReading(input: JxlEngineInput): Promise<JxlPage> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set.");

  const topic = getTopic(input.topic);
  const mode: "topic" | "ask" = topic.id === "ask-anything" ? "ask" : "topic";
  const validatedAspects = validateAndFilterAspects(input.body.transitAspects);

  const prompt = buildJxlPrompt(input.body, topic, input.voiceBlock, mode);
  const dateIndex = buildValidDateIndex({ ...input.body, transitAspects: validatedAspects } as never, validatedAspects);

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "gpt-5.6-sol",
      reasoning: { effort: "medium" },
      max_output_tokens: 6500,
      store: false,
      instructions:
        "You are AstroPro in JXL mode: a premium, open-context PREDICTIVE astrologer for a real person. " +
        "Follow the topic lens exactly. State the concrete development first, then explain why the astrology supports it, " +
        "then follow it forward. Useful astrology terminology is encouraged when immediately translated; never dump orbs or metadata. Keep to the word limits in STRUCTURE. " +
        "Never compute or invent an aspect. A date is allowed only when it traces to supplied calculator evidence. " +
        "Match certainty to EVENT/ACTIVATION/BACKGROUND. Never claim 100% certainty. " +
        "Preserve the per-section voice from the VOICE BY SECTION block. Answer completely. Speak directly as 'you'.",
      input: prompt,
      text: {
        verbosity: "low",
        format: {
          type: "json_schema",
          name: "jxl_reading",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              title: { type: "string" },
              answer: {
                type: "object",
                additionalProperties: false,
                properties: {
                  intro: { type: "string" },
                  natalConfig: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      opening: { type: "string" },
                      placements: ITEM_LIST_SCHEMA,
                      contradiction: { type: "string" },
                    },
                    required: ["opening", "placements", "contradiction"],
                  },
                  transits: ITEM_LIST_SCHEMA,
                  predictions: {
                    type: "array",
                    items: {
                      type: "object",
                      additionalProperties: false,
                      properties: {
                        date: { type: "string" },
                        endDate: { type: ["string", "null"] },
                        time: { type: ["string", "null"] },
                        label: { type: "string" },
                        headline: { type: "string" },
                        text: { type: "string" },
                      },
                      required: ["date", "endDate", "time", "label", "headline", "text"],
                    },
                  },
                  guidance: ITEM_LIST_SCHEMA,
                },
                required: ["intro", "natalConfig", "transits", "predictions", "guidance"],
              },
              sources: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: { factor: { type: "string" }, placements: { type: "string" } },
                  required: ["factor", "placements"],
                },
              },
              confirmation: { type: "string" },
            },
            required: ["title", "answer", "sources", "confirmation"],
          },
        },
      },
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`JXL OpenAI error ${response.status}: ${err.slice(0, 600)}`);
  }

  const openAiData = await response.json();
  const rawText = typeof openAiData?.output_text === "string"
    ? openAiData.output_text
    : Array.isArray(openAiData?.output)
      ? openAiData.output.flatMap((item: any) => (Array.isArray(item?.content) ? item.content : []))
          .find((part: any) => part?.type === "output_text" && typeof part?.text === "string")?.text
      : undefined;
  if (!rawText) throw new Error("JXL returned no output_text.");

  let cleaned = rawText.trim();
  if (cleaned.startsWith("```")) cleaned = cleaned.slice(cleaned.indexOf("\n") + 1);
  if (cleaned.endsWith("```")) cleaned = cleaned.slice(0, cleaned.lastIndexOf("```"));
  cleaned = cleaned.trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) cleaned = cleaned.slice(start, end + 1);

  const parsed = JSON.parse(cleaned) as {
    title?: string;
    answer?: {
      intro?: string;
      natalConfig?: { opening?: string; placements?: Array<Partial<JxlItem>>; contradiction?: string };
      transits?: Array<Partial<JxlItem>>;
      predictions?: Array<{ date?: string; endDate?: string | null; time?: string | null; label?: string; headline?: string; text?: string }>;
      guidance?: Array<Partial<JxlItem>>;
    };
    sources?: Array<{ factor?: string; placements?: string }>;
    confirmation?: string;
  };

  if (!parsed.title || !parsed.answer) throw new Error("JXL response incomplete.");

  const isPlaceholder = (d: unknown): boolean => {
    if (typeof d !== "string") return true;
    const t = d.trim().toLowerCase();
    return t === "" || ["null", "none", "n/a", "na", "tbd", "unknown"].includes(t);
  };

  const clean = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
  const items = (list: Array<Partial<JxlItem>> | undefined, max: number): JxlItem[] =>
    (list ?? [])
      .map((item) => ({ lead: clean(item?.lead).replace(/\s*:$/, ""), text: clean(item?.text) }))
      .filter((item) => item.text)
      .slice(0, max);

  // Date provenance guard: a date the calculator doesn't support is removed (the page shows "Soon").
  const verified = (date: unknown): string =>
    !isPlaceholder(date) && checkDateSupported(clean(date), dateIndex).supported ? clean(date) : "";
  const predictions: JxlPrediction[] = (parsed.answer.predictions ?? [])
    .map((p) => {
      const date = verified(p?.date);
      const end = date ? verified(p?.endDate) : "";
      return {
        date,
        endDate: end && dateValue(end) > dateValue(date) ? end : null,
        time: isPlaceholder(p?.time) ? null : clean(p?.time),
        label: clean(p?.label),
        headline: clean(p?.headline),
        text: clean(p?.text),
      };
    })
    .filter((p) => p.text)
    // Calendar order (December before January), undated last.
    .sort((a, b) => (a.date ? dateValue(a.date) : Infinity) === (b.date ? dateValue(b.date) : Infinity)
      ? 0
      : (a.date ? dateValue(a.date) : Infinity) < (b.date ? dateValue(b.date) : Infinity) ? -1 : 1)
    .slice(0, MAX_PREDICTIONS);

  const sources = (parsed.sources ?? [])
    .filter((s) => typeof s?.factor === "string" && s.factor.trim() && typeof s?.placements === "string" && s.placements.trim())
    .map((s) => ({ section: (s.factor as string).trim(), placements: (s.placements as string).trim() }));

  const sections: JxlSections = {
    kind: "jxl",
    focus: parsed.title,
    intro: (parsed.answer.intro ?? "").trim(),
    natalConfig: {
      opening: clean(parsed.answer.natalConfig?.opening),
      placements: items(parsed.answer.natalConfig?.placements, MAX_PLACEMENTS),
      contradiction: clean(parsed.answer.natalConfig?.contradiction).replace(/^core contradiction\s*:\s*/i, ""),
    },
    transits: items(parsed.answer.transits, MAX_TRANSITS),
    predictions,
    guidance: items(parsed.answer.guidance, MAX_GUIDANCE),
    confirmation: mode === "ask" ? clean(parsed.confirmation) : "",
    recap: { finale: "", paragraphs: [] },
    followupQuestion: "",
    mode,
  };

  // Plain text of the reading: the follow-up replies are written from this.
  const line = (item: JxlItem) => (item.lead ? `${item.lead}: ${item.text}` : item.text);
  const content = [
    sections.focus,
    sections.intro,
    [
      sections.natalConfig.opening,
      ...sections.natalConfig.placements.map(line),
      sections.natalConfig.contradiction ? `Core contradiction: ${sections.natalConfig.contradiction}` : "",
    ].filter(Boolean).join("\n"),
    sections.transits.map(line).join("\n"),
    sections.predictions
      .map((p) => {
        const when = `${p.date || "Soon"}${p.endDate ? ` to ${p.endDate}` : ""}${p.time ? `, ${p.time}` : ""}`;
        return `${when}: ${p.headline ? `${p.headline.replace(/[.]+$/, "")}. ` : ""}${p.text}`;
      })
      .join("\n"),
    sections.guidance.map((g) => (g.lead ? `${g.lead} ${g.text}` : g.text)).join("\n"),
    sections.confirmation,
  ].filter(Boolean).join("\n\n");

  return {
    pageNumber: 1,
    title: sections.focus || "Your Reading",
    content,
    sections,
    sources,
  };
}