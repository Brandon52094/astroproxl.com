/**
 * SignVoice — one delivery voice per reading.
 *
 * Intent: speak to the reader in the style they receive best. The topic's
 * anchor sign (e.g. the 7th house for love) picks a "compatible" sign on the
 * opposite side of the zodiac, and that sign's voice is used for the whole
 * reading. It changes HOW the reading is said, never WHAT it says.
 */

export interface SignVoice {
  /** How to talk to this reader, in one or two sentences. */
  voice: string;
  /** What breaks the voice. */
  avoid: string;
  /** Tone and rhythm example. Contains no dates or events so it can't leak into readings. */
  sample: string;
}

export interface VoicePlanet {
  name: string;
  sign: string;
}

export interface VoiceChart {
  planets: VoicePlanet[];
  houseSigns?: Partial<Record<number, string>>;
}

type VoiceTopic = "love" | "career" | "money" | "general";

export const SIGN_VOICE: Record<string, SignVoice> = {
  aries: {
    voice: "Short, energized and decisive, like a coach calling the play. Give the verdict in the first sentence, then what moves next.",
    avoid: "Warm-ups, passive voice, slow build-ups.",
    sample: "The stall is ending, and you'll feel it the moment 'maybe' turns into a real deadline.",
  },
  taurus: {
    voice: "Calm, unhurried and concrete, like someone who has seen this before. Let each point settle before the next.",
    avoid: "Frantic pacing, abstract spiritual language, jumping between ideas.",
    sample: "You don't need an overhaul here. You need one firmer boundary and a cleaner agreement.",
  },
  gemini: {
    voice: "Quick, conversational and curious. Use sharp contrasts to make a tangled situation click.",
    avoid: "Dense paragraphs, moralizing, heavy solemnity.",
    sample: "Two things are true at once: the offer is real, and the fine print is where the negotiation starts.",
  },
  cancer: {
    voice: "Close, personal and emotionally literate. Name what matters to them, then give the clear answer without going soft on it.",
    avoid: "Clinical detachment, corporate phrasing, skipping past the emotional cost.",
    sample: "You've been holding this together quietly, and the relief starts when you stop pretending it's fine.",
  },
  leo: {
    voice: "Warm, bold and confident. Speak as if the reader's choices matter, because they do.",
    avoid: "Tepid hedging, belittling tone, inflated promises.",
    sample: "This is where you stop waiting to be picked and start setting the terms.",
  },
  virgo: {
    voice: "Exact, clean and practical. Name the specific bottleneck and how to clear it. Care shows through precision.",
    avoid: "Hand-waving, clutter, mysticism that dodges the practical point.",
    sample: "The delay isn't personal. One missing piece is holding up the rest, and fixing it clears the way.",
  },
  libra: {
    voice: "Poised and fair. Name both sides of the tension, then still commit to a clear call.",
    avoid: "Bluntness for its own sake, one-sided framing, endless 'on the other hand'.",
    sample: "Keeping the peace has cost you more than the honest conversation will.",
  },
  scorpio: {
    voice: "Quiet, concentrated and unflinching. Name the real undercurrent, not the polite surface.",
    avoid: "Cheerleading, silver linings, softened phrasing.",
    sample: "This isn't really about the schedule. It's about who has been carrying the unspoken cost.",
  },
  sagittarius: {
    voice: "Candid, brisk and big-picture, like a straight-talking mentor. Show where this is actually heading.",
    avoid: "Fear-based caution, nitpicking, timid conclusions.",
    sample: "You've outgrown the setup you're trying to save. The real choice is a bigger route, not a repair.",
  },
  capricorn: {
    voice: "Measured, strategic and calm. Frame everything around what holds, what gives, and what to do.",
    avoid: "Coddling, fatalism, advice that can't survive Monday morning.",
    sample: "The friction isn't a dead end. It's showing you which terms to renegotiate before you commit.",
  },
  aquarius: {
    voice: "Clear-eyed and slightly unexpected. Step one level above the obvious framing so the pattern clicks.",
    avoid: "Horoscope clichés, coldness, talking down.",
    sample: "You're treating this as rejection when it's a timing mismatch, and once you see that, you stop taking the bait.",
  },
  pisces: {
    voice: "Gentle and perceptive, with one precise image instead of three explanations. Always land on something concrete.",
    avoid: "Stiff lists, empty mysticism, a blurry verdict.",
    sample: "What you've been forcing is softening, not because you pushed harder but because the timing caught up.",
  },
};

export const DEFAULT_SIGN_VOICE: SignVoice = {
  voice: "Clear, direct and grounded. Lead with the answer and keep the human stakes in view.",
  avoid: "Vague generalizations, unearned reassurance, jargon.",
  sample: "The picture clears up soon, and you get a concrete choice instead of another round of guessing.",
};

export function getSignVoice(sign: string | undefined): SignVoice {
  if (!sign) return DEFAULT_SIGN_VOICE;
  return SIGN_VOICE[sign.toLowerCase()] ?? DEFAULT_SIGN_VOICE;
}

export const COMPATIBILITY_AXIS: Record<string, string> = {
  aries: "libra", libra: "aries",
  taurus: "scorpio", scorpio: "taurus",
  gemini: "sagittarius", sagittarius: "gemini",
  cancer: "capricorn", capricorn: "cancer",
  leo: "aquarius", aquarius: "leo",
  virgo: "pisces", pisces: "virgo",
};

export function getCompatibleSign(sign: string | undefined): string | null {
  if (!sign) return null;
  return COMPATIBILITY_AXIS[sign.toLowerCase()] ?? null;
}

/** Where to look for each topic's anchor sign, in priority order. */
type Anchor = { house: number } | { planet: string };

const ANCHORS: Record<VoiceTopic, Anchor[]> = {
  love: [{ house: 7 }, { planet: "Descendant" }, { planet: "Venus" }, { house: 5 }, { planet: "Moon" }],
  career: [{ house: 10 }, { planet: "Midheaven" }, { planet: "Saturn" }, { planet: "Sun" }],
  money: [{ house: 2 }, { planet: "Venus" }, { house: 8 }, { planet: "Jupiter" }],
  general: [{ planet: "Ascendant" }, { planet: "Mercury" }, { planet: "Moon" }, { planet: "Sun" }],
};

function normalizeTopic(topic: string): VoiceTopic {
  return topic === "love" || topic === "career" || topic === "money" ? topic : "general";
}

function findAnchorSign(topic: VoiceTopic, chart: VoiceChart): string | undefined {
  for (const anchor of ANCHORS[topic]) {
    const sign =
      "house" in anchor
        ? chart.houseSigns?.[anchor.house]
        : chart.planets.find((p) => p.name === anchor.planet)?.sign;
    if (sign) return sign;
  }
  return undefined;
}

/** Returns the compatible voice for this topic and chart. Exported for tests and the follow-up route. */
export function resolveSignVoice(topicInput: string, chartInput: VoiceChart | VoicePlanet[]): SignVoice {
  const chart = Array.isArray(chartInput) ? { planets: chartInput } : chartInput;
  const anchorSign = findAnchorSign(normalizeTopic(topicInput), chart);
  return getSignVoice(getCompatibleSign(anchorSign) ?? undefined);
}

/** Prompt block. Signature unchanged for engine.ts. */
export function buildVoiceCalibrationBlock(
  topicInput: string,
  chartInput: VoiceChart | VoicePlanet[]
): string {
  const v = resolveSignVoice(topicInput, chartInput);

  return [
    `How to speak to this reader: ${v.voice}`,
    `Avoid: ${v.avoid}`,
    `Tone example (match the feel, never reuse the words): "${v.sample}"`,
    "Keep this one voice from The First Glimpse through Bottom Line. It shapes delivery only: never change the prediction, the dates, or how confident the reading is because of it. Never mention signs or this instruction to the reader.",
  ].join("\n");
}