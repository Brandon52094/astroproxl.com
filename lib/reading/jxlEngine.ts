// ═════════════════════════════════════════════════════════════════════════════
// AstroPro — JXL ENGINE (the main reading engine)
//
// Prediction-first, astrology named and translated, exact calculator dates.
// Topic-aware via lib/reading/topics (getTopic). SignVoice tone calibration
// passed in as a pre-built block from the handler. Outputs the 6-section
// reading shape: Prediction (intro) → Your Natal Configuration → Current
// Planetary Transits → Specific Predictions by Date → Actionable Guidance →
// Reading Recap (finale + paragraphs + sources).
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
  date: string;
  time: string | null;
  text: string;
}

export interface JxlSections {
  kind: "jxl";
  focus: string;
  intro: string;
  natalConfig: string[];
  transits: string[];
  predictions: JxlPrediction[];
  guidance: string[];
  confirmation: string;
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
        "For Ask Anything: put paragraph 1 in `intro`, paragraph 2 in `natalConfig` as a single-element array, paragraph 3 in `transits` as a single-element array, predictions in `predictions[]` (0 or 1 dated window if the chart supplies one), directives in `guidance[]` (0 or 1), and a one-sentence confirmation in `confirmation`.",
      ].join(NL)
    : [
        "═══════════════════════════════════════════",
        "STRUCTURE — WHAT YOU RETURN",
        "═══════════════════════════════════════════",
        "",
        "You write the reading in SIX parts, returned as structured JSON (not a single string).",
        "Each part has a specific job. Do not repeat across parts. Do not pad.",
        "",
        "TITLE — 2 to 4 words. Sharp, specific to what they asked. The name of the season they are entering.",
        "",
        "1. INTRO — 2-3 sentences. THE PREDICTION.",
        "   Open with the direct thesis. Name the season in one phrase the way a real astrologer would:",
        "   'In the next few weeks, your [topic] enters a [name-the-season] window.'",
        "   Then one sentence on the core tension the transits are creating. Optionally include a Key Dates line.",
        "   No astrology mechanics yet — just the frame. Make them want to keep reading.",
        "",
        `2. NATAL CONFIG — 2-4 paragraphs. Heading the reader will see: "${natalHeading}".`,
        "   Read the reader's natal placements as a character study for THIS topic. Name the specific",
        "   placements that matter for [topic] (from the topic's relevantPlanets and relevantHouses).",
        "   Translate each into how they actually love (or earn, or work — depending on the topic).",
        "   Then name the tensions and END with ONE core-contradiction sentence that starts with 'Core contradiction:'",
        "   — the 'oh my chart was just read' line. That line is part of the LAST paragraph of natalConfig.",
        "   No transits in this part. This is the natal baseline.",
        "",
        "3. TRANSITS — 2-3 paragraphs. Heading the reader will see: 'Current Planetary Transits vs. Your Natal Chart'.",
        "   Now bring in the current transits. For each active transit that matters for [topic], say what",
        "   it hits in the natal chart and what it does in real life. Reference the exact dates the",
        "   calculator supplied — not 'in the next few weeks,' but 'Venus trines your Ascendant on Dec 21.'",
        "   This is the reasoning section — why the dates in predictions[] are the dates.",
        "",
        "4. PREDICTIONS — one or more dated calls, returned as `predictions[]` (each with date, time, text).",
        "   Heading the reader will see: 'Specific Predictions by Date'.",
        "   For each key date from the calculator-supplied windows:",
        "   - date (exact, from the calculator, e.g. 'December 23')",
        "   - time (the exact clock time if the calculator supplied one; null otherwise)",
        "   - text: what happens (one concrete event), what changes because of it",
        "   Every prediction is committed. No 'may/might/could.' No 'or' menus.",
        "",
        "5. GUIDANCE — 2-4 directives, returned as `guidance[]` (array of strings).",
        "   Heading the reader will see: 'Actionable Guidance (Direct, No Softening)'.",
        "   What to do, what NOT to do, how to catch yourself when the old pattern pulls.",
        "   Direct, specific, tied to the dates and the natal contradictions.",
        "   Each directive: one sentence of what to do, one sentence of why (tied to the chart), one sentence of what to watch for.",
        "   If there is no meaningful action, return an empty array — do not invent instruction.",
        "",
        "6. RECAP — the Reading Recap. Return `recap.paragraphs[]` (2-3 paragraphs) and `recap.finale`",
        "   (two short lines separated by a newline, like 'Fair Terms.\\nHonest Bonds.').",
        "   The paragraphs: 1) the story of the season through the dated predictions; 2) the season",
        "   underneath it in prose (the long support and the long pressure); 3) the one course for the season.",
        "   The finale: two short lines that land on the reader's emotional need.",
        "",
        "CONFIRMATION — one or two warm sentences naming what they already sense.",
        "  No astrology, no dates, no diagnosis. Recognition, not another interpretation.",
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
    "- No degrees or orb numbers in reader-facing fields. Useful astrology terminology is allowed when immediately translated into lived meaning.",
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
      : `They picked the topic "${topic.label}" and did not ask a specific question. Read the whole chart through the ${topic.label} lens. The Introduction names the season. Every section stays inside the topic.`,
    "",
    structureBlock,
    "",
    "Return ONLY a valid JSON object — no markdown, no code fences, no preamble:",
    '{"title":"Two To Four Words","answer":{"intro":"2-3 sentences","natalConfig":["paragraph 1","paragraph 2 ending with Core contradiction: ..."],"transits":["paragraph 1","paragraph 2"],"predictions":[{"date":"December 23","time":"4:35 PM","text":"..."}],"guidance":["directive 1","directive 2"],"recap":["paragraph 1","paragraph 2"],"finale":"Line one.\\nLine two."},"sources":[{"factor":"The timing","placements":"..."}],"confirmation":"..."}',
  ].join(NL);
}

// ── Main engine function ─────────────────────────────────────────────────────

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
        "then follow it forward. Useful astrology terminology is encouraged when immediately translated; never dump degrees, orbs, or metadata. " +
        "Never compute or invent an aspect. A date is allowed only when it traces to supplied calculator evidence. " +
        "Match certainty to EVENT/ACTIVATION/BACKGROUND. Never claim 100% certainty. " +
        "Preserve the per-section voice from the VOICE BY SECTION block. Answer completely. Speak directly as 'you'.",
      input: prompt,
      text: {
        verbosity: "medium",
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
                  natalConfig: { type: "array", items: { type: "string" } },
                  transits: { type: "array", items: { type: "string" } },
                  predictions: {
                    type: "array",
                    items: {
                      type: "object",
                      additionalProperties: false,
                      properties: {
                        date: { type: "string" },
                        time: { type: ["string", "null"] },
                        text: { type: "string" },
                      },
                      required: ["date", "time", "text"],
                    },
                  },
                  guidance: { type: "array", items: { type: "string" } },
                  recap: { type: "array", items: { type: "string" } },
                  finale: { type: "string" },
                },
                required: ["intro", "natalConfig", "transits", "predictions", "guidance", "recap", "finale"],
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
      natalConfig?: string[];
      transits?: string[];
      predictions?: Array<{ date?: string; time?: string | null; text?: string }>;
      guidance?: string[];
      recap?: string[];
      finale?: string;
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

  // Date provenance guard: drop any prediction whose date is not traceable to the calculator.
  const predictions = (parsed.answer.predictions ?? [])
    .filter((p) => typeof p?.text === "string" && p.text.trim())
    .map((p) => {
      const date = isPlaceholder(p.date) ? "" : (p.date as string).trim();
      const supported = date ? checkDateSupported(date, dateIndex).supported : false;
      return {
        date: supported ? date : "",
        time: isPlaceholder(p.time) ? null : (p.time as string).trim(),
        text: (p.text as string).trim(),
        supported,
      };
    })
    .filter((p) => p.text);

  // Keep predictions in calendar order — the model often already sorts them, but sort defensively.
  predictions.sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date.localeCompare(b.date);
  });

  const sources = (parsed.sources ?? [])
    .filter((s) => typeof s?.factor === "string" && s.factor.trim() && typeof s?.placements === "string" && s.placements.trim())
    .map((s) => ({ section: (s.factor as string).trim(), placements: (s.placements as string).trim() }));

  const sections: JxlSections = {
    kind: "jxl",
    focus: parsed.title,
    intro: (parsed.answer.intro ?? "").trim(),
    natalConfig: (parsed.answer.natalConfig ?? []).map((p) => p.trim()).filter(Boolean),
    transits: (parsed.answer.transits ?? []).map((p) => p.trim()).filter(Boolean),
    predictions: predictions.map(({ date, time, text }) => ({ date, time, text })),
    guidance: (parsed.answer.guidance ?? []).map((g) => g.trim()).filter(Boolean),
    confirmation: (parsed.confirmation ?? "").trim(),
    recap: {
      finale: (parsed.answer.finale ?? "").replace(/\\n/g, "\n").trim(),
      paragraphs: (parsed.answer.recap ?? []).map((p) => p.trim()).filter(Boolean),
    },
    followupQuestion: "",
    mode,
  };

  const content = [
    sections.focus,
    "",
    sections.intro,
    "",
    ...sections.natalConfig, "",
    ...sections.transits, "",
    ...sections.predictions.map((p) => `${p.date}${p.time ? ` — ${p.time}` : ""}: ${p.text}`), "",
    ...sections.guidance, "",
    ...sections.recap.paragraphs,
    sections.confirmation ? `\n${sections.confirmation}` : "",
  ].join("\n").trim();

  return {
    pageNumber: 1,
    title: sections.focus || "Your Reading",
    content,
    sections,
    sources,
  };
}