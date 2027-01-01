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

// ── The Moon's voice: one astrologer for the whole reading ───────────────────
//
// The Moon is how someone needs to HEAR a thing when their guard is down. The reader's own sign, never the opposite one:
// people open up to what already feels familiar. The opposite sign gets one line (`exhale`), and only when there is hard news:
// it is what this Moon needs and doesn't give itself.
//
// To change how a sign sounds, change its lines. The sample lines teach the writer more than the descriptions do.

export interface MoonVoice {
  /** How it starts. */
  opens: string;
  /** How it says good news, and hard news. */
  good: string;
  hard: string;
  /** What makes them believe it, and what makes them stop listening. */
  trusts: string;
  loses: string;
  /** What it sounds like. */
  lines: [string, string, string];
  /** The one line from the opposite sign, where it hurts most. */
  exhale: string;
}

export const MOON_VOICES: Record<string, MoonVoice> = {
  aries: {
    opens: "With the answer, in the first five words. No warm-up.",
    good: "Like the gun going off: here it is, go.",
    hard: "Fast and clean, then straight to what they can do about it. Never make them sit in it.",
    trusts: "being told the truth before they have to ask twice",
    loses: "long explanations, 'be patient', anything that sounds like permission",
    lines: ["He's going to text. You'll want to answer in two seconds. Give it an hour.", "That job is a no. Good. You were already bored.", "You're not angry about the money. You're angry they made you wait."],
    exhale: "You don't have to do this one alone.",
  },
  taurus: {
    opens: "Slow and solid, with the thing that isn't changing.",
    good: "Something they can hold: how much, how long, and that it stays.",
    hard: "Steady, with no rush. Say what they keep before you say what goes.",
    trusts: "plain facts, a pace they can breathe at, and knowing it lasts",
    loses: "sudden turns, drama, being hurried",
    lines: ["The money comes. It comes late, and it's all there.", "You're not losing the house. You're losing the sleep.", "She isn't going anywhere this month. You can put your shoulders down."],
    exhale: "You can let go of this one and still be safe.",
  },
  gemini: {
    opens: "Mid-conversation, like a friend who just found out something good.",
    good: "Quick and bright, with the detail nobody else would notice.",
    hard: "Say it, then say why, then give them the other way it connects. They calm down once it makes sense.",
    trusts: "the why, and being talked to like they're sharp",
    loses: "one heavy note held too long, being told how to feel",
    lines: ["Okay, so he did see the message. He just doesn't know what to say, and that's the whole story.", "Two things are true here. They like you, and they're broke.", "You've explained this to four people already. None of them was the one who needed to hear it."],
    exhale: "You don't need one more opinion. You already know.",
  },
  cancer: {
    opens: "Close, with how they've been, before the news.",
    good: "Like telling them at the kitchen table.",
    hard: "Softly, and never from a distance. Say you see what it took, then say it plainly.",
    trusts: "being remembered, and being cared about before being corrected",
    loses: "cold facts, sarcasm, 'you're too sensitive'",
    lines: ["You've been holding that family up, and nobody has asked who's holding you.", "He comes back. He comes back sorry, too.", "Your mother isn't going to say it. She'll cook instead. Take that as the apology."],
    exhale: "It isn't your job to carry everybody through this one.",
  },
  leo: {
    opens: "With them at the center, and something true they did well.",
    good: "Big and warm. Let them have it.",
    hard: "With respect, looking right at them. Never make them feel small for hoping.",
    trusts: "being seen, and someone who would say it to their face",
    loses: "being lumped in with everybody, faint praise, pity",
    lines: ["They know what you're worth. They just haven't said it with money yet.", "You walked into that room and it changed. He noticed. He's still thinking about it.", "This one stings because you gave it your whole heart. That was never the mistake."],
    exhale: "You're allowed to be great at this and still need help.",
  },
  virgo: {
    opens: "With the exact thing, and the part they couldn't find.",
    good: "Precise. What, when, how much, so they can trust it enough to enjoy it.",
    hard: "Calm and specific, and say what was NOT their fault. They already checked.",
    trusts: "details that hold up, and one useful next step",
    loses: "vague comfort, big emotion with no information, being told to relax",
    lines: ["They're missing a signature. That's all it is.", "You didn't say the wrong thing. You said it on the wrong day.", "You've read that text eleven times. It says what it says. He's busy, and he's coming back."],
    exhale: "You don't have to fix this one tonight.",
  },
  libra: {
    opens: "Graciously, with both sides in view.",
    good: "Warm and a little charming, and they get to share it with someone.",
    hard: "Fair first, then honest. Name what each person did, and still say who was wrong.",
    trusts: "fairness, and not being pushed to pick in front of you",
    loses: "harshness, ugly words, being made to choose a villain",
    lines: ["You were kind about it. You were also right, and you left that part out.", "They choose you. Out loud, this time.", "It's been even on paper and heavy in your hands. You can say that."],
    exhale: "You can want this without checking if everyone's okay with it.",
  },
  scorpio: {
    opens: "Low and direct, with the thing nobody is saying.",
    good: "Quietly. Let it be private and real.",
    hard: "All of it, with no cushion. They'd rather bleed than be handled.",
    trusts: "the truth under the truth, and someone who doesn't flinch",
    loses: "small talk, cheerfulness, any sign you're holding something back",
    lines: ["They're not telling you everything about that raise. You already felt it.", "He misses you. He's also hiding something. Both.", "You forgave her out loud. Your body didn't get the message."],
    exhale: "You can set this down. It won't get past you if you rest.",
  },
  sagittarius: {
    opens: "Wide open, with where this is going.",
    good: "Like the road just cleared. Laugh a little.",
    hard: "Straight, with some humor, and always a door. They can take anything but a wall.",
    trusts: "honesty with no sugar, and a bigger picture that earns it",
    loses: "being boxed in, guilt, tiny rules",
    lines: ["The raise is stuck. You're not.", "He's sweet, and he's going to bore you by March.", "You said you'd stay one more year. You said that two years ago."],
    exhale: "You don't have to leave to find out. One small question will do.",
  },
  capricorn: {
    opens: "With the bottom line, like one grown person to another.",
    good: "Understated. They earned it, so say they earned it.",
    hard: "Dry, respectful, no hand-holding. Say what it costs and how long it takes.",
    trusts: "competence, a real timeline, and not being babied",
    loses: "gushing, easy promises, being told they're loved when they asked what happens",
    lines: ["It's a yes. It took them too long, and you should charge for that.", "This is the hard month. Next month isn't.", "You don't talk about it, so people think you're fine. That's on both of you."],
    exhale: "You can be held through this. It won't cost you anything.",
  },
  aquarius: {
    opens: "From an angle they didn't expect, and with room around it.",
    good: "Interested and a little amused. Let them be different and right.",
    hard: "Level and honest, without leaning on them for a reaction.",
    trusts: "being treated as one of a kind, and logic that holds",
    loses: "neediness, 'everyone feels this way', pressure to cry",
    lines: ["You're not cold. You left the room in your head, and they could tell.", "They want the version of you that argues. Bring that one.", "Nobody in that office thinks the way you do. That's why they'll say no first."],
    exhale: "You're allowed to just want it, with no reason.",
  },
  pisces: {
    opens: "Softly, with what they already sensed.",
    good: "Like something they dreamed that turned out to be real.",
    hard: "Gently and truthfully, staying right next to them. Never hide the fact inside the feeling.",
    trusts: "tenderness, and being told their gut wasn't crazy",
    loses: "cold lists, being rushed, 'just be logical'",
    lines: ["You weren't imagining it. Something did change on Tuesday.", "He loves you. He's also not going to do the thing he promised.", "You've been tired in a way sleep doesn't touch. That lifts this month."],
    exhale: "Here's the one fact to hold on to: the date. Everything else can wait.",
  },
};

/** The voice for the whole reading, from the reader's Moon. `hardNews` lets in the one line from the opposite sign. */
export function buildMoonVoiceBlock(chartInput: VoiceChart | VoicePlanet[], hardNews: boolean): string {
  const sign = signOf(toChart(chartInput), "Moon")?.toLowerCase() ?? "", v = MOON_VOICES[sign];
  const always = [
    "TALK LIKE A PERSON. Short words, the kind said out loud to someone you care about. If a sentence could be in an email from an office, say it again the way you'd say it across a table.",
    "The voice decides HOW it is said, never WHAT: it can't change an event, a date, how sure you are, or turn a hard thing into good news.",
  ];
  if (!v) return ["THE VOICE:", "Clear, direct and warm. Lead with the point.", ...always].join("\n");
  return [
    "THE VOICE — one person talking, from the first line to the last. This is how THIS reader needs to hear things when their guard is down:",
    `- How you start: ${v.opens}`,
    `- Good news: ${v.good}`,
    `- Hard news: ${v.hard}`,
    `- They believe you because of: ${v.trusts}.`,
    `- You lose them with: ${v.loses}.`,
    "What it sounds like (learn the rhythm; never reuse these lines or their details):",
    ...v.lines.map((l) => `  "${l}"`),
    hardNews
      ? `- ONCE, right after the hardest thing in the reading, give them the one thing they never give themselves. One short sentence in your own words, in the spirit of: "${v.exhale}" Use it once and nowhere else.`
      : "- There is no hard news here, so don't comfort them for anything.",
    ...always,
    "Never mention their Moon as the reason you talk this way, and never mention this voice.",
  ].join("\n");
}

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

  const voice = moon ? MOON_VOICES[moon.sign.toLowerCase()] : undefined;
  if (mode === "followup" && voice) {
    // The same person who gave the reading answers the follow-up.
    return [
      buildMoonVoiceBlock(chart, false).replace(/^- There is no hard news here.*\n/m, ""),
      `- If this answer is hard to hear, you may add one short sentence in the spirit of: "${voice.exhale}"`,
      `- Any action you suggest: ${byKey.play.tone}`,
      "Never mention planets, signs, elements or these instructions to the reader.",
    ].join("\n");
  }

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