/**
 * SignVoice — each section of a reading speaks in the voice of the planet that
 * rules what that section is about.
 *
 *   The First Glimpse              → Sun      (who they are, the core truth)
 *   Your Key Dates                 → Jupiter  (growth, opportunity, good news)
 *   When You'll Know               → Mercury  (noticing, signals, information)
 *   What's in Your Favor           → Venus    (their natural pull, what draws support to them)
 *   Take Action                    → Mars     (action, drive, how they go after things)
 *   Reading Recap + finale         → Moon     (emotional needs, what makes them feel safe)
 *   Suggested follow-up question   → Venus    (what they want and value)
 *
 * RULES
 * - Speak in the reader's OWN sign for each planet, never its opposite. People
 *   follow advice that sounds like their own instinct.
 * - Signs are grouped by element (fire / earth / air / water), so there are four
 *   tones per section — consistent and hard to caricature.
 * - A caution may carry the balancing strength of the opposite sign (the blind
 *   spot), but it is still delivered in the reader's own voice.
 * - The Moon also supplies one emotional NEED, which shapes what the Reading Recap
 *   says, not just how it sounds.
 * - Uses planets only — no houses — so it works without a birth time.
 *
 * Voice shapes delivery only. It never changes the prediction, the dates, or
 * the reading's confidence, and the reader is never told about it.
 */

export interface VoicePlanet {
  name: string;
  sign: string;
}

export interface VoiceChart {
  planets: VoicePlanet[];
  /** Accepted for backwards compatibility; no longer used. */
  houseSigns?: Partial<Record<number, string>>;
}

export type Element = "fire" | "earth" | "air" | "water";

export type ReadingSection = "glimpse" | "unfolds" | "signs" | "favor" | "play" | "landing" | "followup";

export interface SectionVoice {
  section: ReadingSection;
  label: string;
  planet: string;
  sign: string | null;
  element: Element | null;
  tone: string;
}

const ELEMENT_OF: Record<string, Element> = {
  aries: "fire", leo: "fire", sagittarius: "fire",
  taurus: "earth", virgo: "earth", capricorn: "earth",
  gemini: "air", libra: "air", aquarius: "air",
  cancer: "water", scorpio: "water", pisces: "water",
};

const SECTIONS: Array<{ section: ReadingSection; label: string; planet: string; alsoFor: string }> = [
  { section: "glimpse", label: "Prediction", planet: "Sun", alsoFor: "the intro field and the focus headline" },
  { section: "unfolds", label: "Your Natal Configuration", planet: "Moon", alsoFor: "the natalConfig paragraphs and the Core contradiction line" },
  { section: "signs", label: "Current Planetary Transits", planet: "Mercury", alsoFor: "the transits paragraphs" },
  { section: "favor", label: "Specific Predictions by Date", planet: "Mars", alsoFor: "the predictions array" },
  { section: "play", label: "Actionable Guidance", planet: "Jupiter", alsoFor: "the guidance paragraphs" },
  { section: "landing", label: "Reading Recap", planet: "Moon", alsoFor: "the recap paragraphs and the finale lines" },
  { section: "followup", label: "Suggested follow-up question", planet: "Venus", alsoFor: "the followupQuestion field" },
];

const TONES: Record<ReadingSection, Record<Element, string>> = {
  glimpse: {
    fire: "Open with confidence and warmth, like someone backing them. State the season's core truth plainly and make them feel capable of it.",
    earth: "Open steady and grounded. State the core truth as a fact they can build on, with no drama.",
    air: "Open clear and perceptive. Frame the core truth so the whole situation suddenly makes sense.",
    water: "Open with empathy. Name what they have been carrying first, then give the truth gently but without softening it.",
  },
  unfolds: {
    fire: "Name the natal contradictions as strengths and blind spots. End on the contradiction they already half-know, with fire's directness.",
    earth: "Name the natal contradictions steadily — what they need, what they resist — ending on the one they can feel in their body.",
    air: "Name the natal contradictions as a pattern they can suddenly see — ending on the one that makes everything click.",
    water: "Name the natal contradictions gently, as the shape of what they have been carrying — ending on the one they already sensed.",
  },
  signs: {
    fire: "Explain the transits fast and sharp. Each one lands as a clear cause. They will catch it instantly.",
    earth: "Explain the transits step by step with concrete detail. Each one is a real thing that is happening to them, not a symbol.",
    air: "Explain the transits conversationally, connecting the dots so the pattern clicks. Each one is a piece of the picture.",
    water: "Explain the transits gently and intuitively, naming how each one will feel as well as what it will do.",
  },
  favor: {
    fire: "Each prediction is a move: short, direct, decisive. Verb first. Make it feel like a win to go after.",
    earth: "Each prediction is concrete and practical: who, what, when, and what changes. Calm and step by step.",
    air: "Each prediction is strategic and conversational: the smart move and why it works, like planning it with a friend.",
    water: "Each prediction is protective and intuitive: timing, trust, reading the room. Frame each one around what they will feel and how to be ready.",
  },
  play: {
    fire: "Frame each directive as the brave, forward-moving choice — the one that opens the door. Short, direct, worth going after.",
    earth: "Frame each directive as the wise, earned step — the one that builds something lasting. Practical, patient, worth doing.",
    air: "Frame each directive as the smart move — the one that reframes the situation and opens options. Strategic and clear.",
    water: "Frame each directive as the choice that honors what they actually need — the one that protects and heals. Gentle but unflinching.",
  },
  landing: {
    fire: "Land with heart: pride in who they are becoming, ending on a line that lifts them and speaks to what they need to feel free.",
    earth: "Land with steadiness: security and something lasting, ending on a line they can stand on and speaks to what they need to feel safe.",
    air: "Land with perspective: the bigger meaning made clear, ending on a line that reframes everything and speaks to what they need to understand.",
    water: "Land with tenderness: what this means for their heart, ending on a line that feels like being believed in and speaks to what they need to feel held.",
  },
  followup: {
    fire: "Make the suggested question bold and forward-moving: about winning, or what comes next.",
    earth: "Make the suggested question practical: about the outcome, money, security or the concrete next step.",
    air: "Make the suggested question curious: about the other people involved, the why, or the pattern.",
    water: "Make the suggested question personal: how it will feel, or whether it lines up with what they have sensed.",
  },
};

/** How to explain things in a follow-up answer, from the reader's Mercury. */
const EXPLAIN: Record<Element, string> = {
  fire: "Get to the point fast. Answer first, then one sharp reason.",
  earth: "Explain step by step with concrete, practical detail.",
  air: "Explain conversationally, connecting the dots so the pattern clicks.",
  water: "Explain gently and intuitively, naming how it will feel as well as what will happen.",
};

const NEUTRAL_TONE = "Clear, direct and warm. Lead with the point and keep the human stakes in view.";

/** The strength of the opposite sign — used only when a caution calls for restraint. */
const CAUTION_BALANCE: Record<Element, string> = {
  fire: "patience and diplomacy",
  earth: "flexibility and trusting their gut",
  air: "decisiveness and commitment",
  water: "firm boundaries and practical facts",
};

const MOON_NEEDS: Record<string, string> = {
  aries: "to feel free to act and to win on their own terms",
  taurus: "stability, comfort, and knowing it will last",
  gemini: "to understand what is going on and to have options",
  cancer: "security, and to be valued for the care they give",
  leo: "to be seen, appreciated and celebrated",
  virgo: "to feel useful and competent, and that things are in order",
  libra: "harmony, fairness, and to be chosen",
  scorpio: "trust, depth, and knowing the truth",
  sagittarius: "freedom, meaning, and room to grow",
  capricorn: "respect, and to build something that lasts",
  aquarius: "to be themselves, understood and not boxed in",
  pisces: "emotional safety, compassion, and believing it is meant to be",
};

function toChart(input: VoiceChart | VoicePlanet[]): VoiceChart {
  return Array.isArray(input) ? { planets: input } : input;
}

function signOf(chart: VoiceChart, planet: string): string | null {
  const sign = chart.planets.find((p) => p.name === planet)?.sign?.trim();
  return sign ? sign : null;
}

function elementOf(sign: string | null): Element | null {
  return sign ? ELEMENT_OF[sign.toLowerCase()] ?? null : null;
}

/** One tone per section, from the reader's own sign for that section's planet. */
export function resolveSectionVoices(chartInput: VoiceChart | VoicePlanet[]): SectionVoice[] {
  const chart = toChart(chartInput);
  return SECTIONS.map(({ section, label, planet }) => {
    const sign = signOf(chart, planet);
    const element = elementOf(sign);
    return { section, label, planet, sign, element, tone: element ? TONES[section][element] : NEUTRAL_TONE };
  });
}

/** What the reader needs emotionally, from their Moon sign. Null if unknown. */
export function getMoonNeed(chartInput: VoiceChart | VoicePlanet[]): { sign: string; need: string } | null {
  const sign = signOf(toChart(chartInput), "Moon");
  const need = sign ? MOON_NEEDS[sign.toLowerCase()] : undefined;
  return sign && need ? { sign, need } : null;
}

/** The balancing strength a caution may bring in, from the reader's Mars. */
export function getCautionBalance(chartInput: VoiceChart | VoicePlanet[]): string | null {
  const element = elementOf(signOf(toChart(chartInput), "Mars"));
  return element ? CAUTION_BALANCE[element] : null;
}

/**
 * Prompt block. Signature unchanged for engine.ts and the follow-up route.
 * `topicInput` is accepted for compatibility; the voice no longer depends on topic,
 * so one reader always hears one consistent astrologer.
 */
export function buildVoiceCalibrationBlock(
  _topicInput: string,
  chartInput: VoiceChart | VoicePlanet[],
  mode: "reading" | "followup" = "reading",
): string {
  const chart = toChart(chartInput);
  const voices = resolveSectionVoices(chart);
  const moon = getMoonNeed(chart);
  const balance = getCautionBalance(chart);
  const byKey = Object.fromEntries(voices.map((v) => [v.section, v])) as Record<ReadingSection, SectionVoice>;

  if (mode === "followup") {
    // A follow-up is one short answer: speak the way they take in information,
    // move them the way they act, and keep their emotional need in view.
    return [
      "VOICE FOR THIS ANSWER (delivery only — never changes the evidence, dates or confidence):",
      `- How to explain: ${byKey.signs.element ? EXPLAIN[byKey.signs.element] : NEUTRAL_TONE}`,
      `- Any action you suggest: ${byKey.play.tone}`,
      balance ? `- If you advise restraint, bring in ${balance}, still in their own voice.` : "",
      moon ? `- Keep in view what they need emotionally: ${moon.need}.` : "",
      "Never mention planets, signs, elements or these instructions to the reader.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    "VOICE BY SECTION (delivery only — never changes the evidence, dates or confidence):",
    "Each section speaks in the tone of the planet that rules it, in the reader's own sign. Keep one warm, human astrologer throughout; the tone shifts, the person speaking does not.",
    "Tone never changes what a date means: a caution, a retrograde station or a hard contact never sounds like good news, and a turning point never sounds like a guaranteed win. The voice decides HOW it is said, never WHAT.",
    "",
    ...SECTIONS.map(({ section, label, alsoFor }) => `- ${label} (also for ${alsoFor}): ${byKey[section].tone}`),
    "",
    balance
      ? `CAUTIONS: when a caution calls for restraint, bring in ${balance} — the reader's blind spot — but say it in their own Take Action voice.`
      : "CAUTIONS: deliver every caution with a clear way through it.",
    moon
      ? `RECAP NEED: the reader needs ${moon.need}. The Reading Recap stays at two sentences — the answer, then the timeline — and its second sentence is phrased toward this need. The finale's two short lines land on it.`
      : "RECAP: two sentences — the answer, then the timeline, phrased toward what it means for them. The finale is two short lines that land.",
    "Planet and aspect names belong only in the Why: lines (and in sources), exactly as the reading structure says; everywhere else describe the effect in plain words. Never mention elements, tones or these instructions to the reader.",
  ].join("\n");
}

// ── Compatibility shims (the old single-voice API) ───────────────────────────
// Kept so any older import keeps compiling. New code should use
// resolveSectionVoices / buildVoiceCalibrationBlock.

export interface SignVoice {
  voice: string;
  avoid: string;
  sample: string;
}

export const DEFAULT_SIGN_VOICE: SignVoice = {
  voice: NEUTRAL_TONE,
  avoid: "Vague generalizations, unearned reassurance, jargon.",
  sample: "",
};

/** @deprecated Returns the reader's Mercury-based explaining voice. */
export function resolveSignVoice(_topicInput: string, chartInput: VoiceChart | VoicePlanet[]): SignVoice {
  const signs = resolveSectionVoices(chartInput).find((v) => v.section === "signs");
  return signs?.element ? { voice: signs.tone, avoid: DEFAULT_SIGN_VOICE.avoid, sample: "" } : DEFAULT_SIGN_VOICE;
}