// AstroProXL — daily horoscope engine (Today's Guidance on Your Day)
//
// Small on purpose: a compact snapshot of today's sky against the user's chart, read
// through their profection year. The model writes FOUR LINKED SENTENCES that build on
// each other, about 55–70 words in all (the card shows ~6 lines before it fades):
//
//   1. sky    — what today's strongest contact stirs up, in plain real-life terms
//   2. why    — why it lands for THEM: tied to this year's theme ("…and because this is your year of…")
//   3. move   — one concrete thing to do, with the reality check folded in ("So…, but…")
//   4. anchor — what is working in their favour today; a quiet, confident close
//
// No astrology terms in the text. The astrology behind the day goes in `basis` (not shown;
// kept for logs and later features).

export type DailyUrgency = "urgent" | "important" | "steady" | "supportive";

export interface DailyPlanet {
  name: string;
  sign: string;
  degree: string;
  house?: string | number;
  longitude?: number;
  isRetrograde?: boolean;
}

export interface DailyTransitAspect {
  transitPlanet: string;
  natalPlanet: string;
  aspectType: string;
  orbDegrees: number;
  isApplying?: boolean;
  exactDate?: string;
  natalHouse?: number;
  band?: "exact" | "live" | "background";
}

export interface DailyProfection {
  age: number;
  activatedHouse: number;
  activatedSign: string;
  timeLord: string;
  timeLordNatalSign?: string;
  timeLordNatalHouse?: number;
}

export interface DailyMoonPhase {
  phaseName: string;
  illuminationPercent: number;
  nextEventName: "New Moon" | "Full Moon";
  daysUntilNextEvent: number;
  moonSign: string;
  moonDegree: string;
}

export interface DailyHoroscopeInput {
  /** Local calendar date in YYYY-MM-DD form. */
  localDate: string;
  tropicalPlanets: DailyPlanet[];
  currentTransits: DailyPlanet[];
  transitAspects: DailyTransitAspect[];
  profection?: DailyProfection;
  moonPhase?: DailyMoonPhase;
}

export interface DailyHoroscopeResult {
  urgency: DailyUrgency;
  sky: string;
  why: string;
  move: string;
  anchor: string;
  /** The astrology behind the day, for logs only (never shown). */
  basis: string;
}

/** Strict JSON schema for the model's reply (used by the route). */
export const DAILY_HOROSCOPE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    urgency: { type: "string", enum: ["urgent", "important", "steady", "supportive"] },
    sky: { type: "string" },
    why: { type: "string" },
    move: { type: "string" },
    anchor: { type: "string" },
    basis: { type: "string" },
  },
  required: ["urgency", "sky", "why", "move", "anchor", "basis"],
} as const;

/** The card shows about six lines (~55–70 words) before it fades. */
export const DAILY_WORD_TARGET = { min: 50, max: 72, hardMax: 85 } as const;

const PERSONAL_POINTS = new Set(["ascendant", "rising", "midheaven", "mc", "sun", "moon", "mercury", "venus", "mars"]);
const FAST_MOVERS = new Set(["moon", "sun", "mercury", "venus", "mars"]);

const TRANSIT_SPEED_WEIGHT: Record<string, number> = {
  moon: 5, sun: 4, mercury: 4, venus: 4, mars: 4, jupiter: 3, saturn: 3, uranus: 2, neptune: 2, pluto: 2,
};

const ASPECT_WEIGHT: Record<string, number> = {
  conjunction: 4, opposition: 4, square: 4, trine: 3, sextile: 2.5, quincunx: 2, semi_sextile: 1.5,
};

/** Each house as a part of life, in plain words (for the year theme and the area today touches). */
const HOUSE_LIFE: Record<number, string> = {
  1: "yourself, how you come across and the fresh start you're making",
  2: "money, what you earn and what you value",
  3: "conversations, messages, siblings and your day-to-day world",
  4: "home, family and the ground under your feet",
  5: "romance, joy, creativity and what you do for love",
  6: "work routines, health habits and being useful",
  7: "partnership, the one-on-one relationships that define you",
  8: "intimacy, shared money and what you're letting go of",
  9: "growth, travel, learning and the bigger picture",
  10: "career, reputation and what you're building in public",
  11: "friends, community and your hopes for the future",
  12: "rest, solitude and what you're healing behind the scenes",
};

function normalize(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function aspectScore(aspect: DailyTransitAspect, timeLord?: string): number {
  const transit = normalize(aspect.transitPlanet);
  const natal = normalize(aspect.natalPlanet);
  const type = normalize(aspect.aspectType);
  const orb = Number.isFinite(aspect.orbDegrees) ? aspect.orbDegrees : 10;
  const lord = normalize(timeLord);

  const transitWeight = TRANSIT_SPEED_WEIGHT[transit] ?? 1;
  const natalWeight = PERSONAL_POINTS.has(natal) ? 4 : 2;
  const typeWeight = ASPECT_WEIGHT[type] ?? 1;
  const closenessWeight = Math.max(0, 4 - orb) * 2;
  const applyingWeight = aspect.isApplying ? 1.25 : 0;
  const exactWeight = aspect.band === "exact" ? 2 : aspect.band === "live" ? 1 : 0;
  // A contact to (or from) the planet that rules their year matters more to them today.
  const yearWeight = lord && (natal === lord || transit === lord) ? 3 : 0;

  return transitWeight + natalWeight + typeWeight + closenessWeight + applyingWeight + exactWeight + yearWeight;
}

function usable(aspects: DailyTransitAspect[]): DailyTransitAspect[] {
  return aspects.filter((a) => a.transitPlanet && a.natalPlanet && a.aspectType && Number.isFinite(a.orbDegrees));
}

/**
 * Up to six aspects, strongest first, keeping a mix of pressure and support.
 * (Kept for compatibility; the prompt uses the split below.)
 */
export function selectDailyAspects(aspects: DailyTransitAspect[], limit = 6, timeLord?: string): DailyTransitAspect[] {
  return usable(aspects).sort((a, b) => aspectScore(b, timeLord) - aspectScore(a, timeLord)).slice(0, limit);
}

/**
 * Today's trigger: fast movers in tight orb (what changes day to day).
 * The season: slower planets on personal points (the backdrop, not today's headline).
 */
function splitDailyAspects(aspects: DailyTransitAspect[], timeLord?: string) {
  const ranked = selectDailyAspects(aspects, aspects.length, timeLord);
  const today = ranked.filter((a) => FAST_MOVERS.has(normalize(a.transitPlanet)) && a.orbDegrees <= 3).slice(0, 4);
  const season = ranked.filter((a) => !FAST_MOVERS.has(normalize(a.transitPlanet)) && a.orbDegrees <= 3).slice(0, 2);
  // A quiet day with nothing tight: fall back to the strongest contacts overall.
  return { today: today.length ? today : ranked.slice(0, 3), season };
}

function compactPlanet(planet: DailyPlanet): Record<string, unknown> {
  return {
    name: planet.name,
    sign: planet.sign,
    degree: planet.degree,
    ...(planet.house !== undefined ? { house: planet.house } : {}),
    ...(planet.isRetrograde ? { retrograde: true } : {}),
  };
}

function compactAspect(a: DailyTransitAspect): Record<string, unknown> {
  return {
    contact: `${a.transitPlanet} ${a.aspectType} natal ${a.natalPlanet}`,
    orb: Math.round(a.orbDegrees * 100) / 100,
    ...(a.isApplying !== undefined ? { motion: a.isApplying ? "building" : "easing" } : {}),
    ...(a.natalHouse ? { lifeArea: HOUSE_LIFE[a.natalHouse] ?? `house ${a.natalHouse}` } : {}),
  };
}

function relevantNatalPlanets(planets: DailyPlanet[]): DailyPlanet[] {
  const preferred = planets.filter((planet) => PERSONAL_POINTS.has(normalize(planet.name)));
  return preferred.length ? preferred : planets.slice(0, 7);
}

function longDate(localDate: string): string {
  const d = new Date(`${localDate}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? localDate
    : d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

export function buildDailyHoroscopePrompt(input: DailyHoroscopeInput, correction?: string): string {
  const p = input.profection;
  const { today, season } = splitDailyAspects(input.transitAspects, p?.timeLord);
  const lord = normalize(p?.timeLord);
  const touchesYear = !!lord && today.some((a) => normalize(a.natalPlanet) === lord || normalize(a.transitPlanet) === lord);

  const year = p
    ? {
        theme: HOUSE_LIFE[p.activatedHouse] ?? `house ${p.activatedHouse}`,
        detail: `Age ${p.age}: profection to house ${p.activatedHouse} (${p.activatedSign}); Time Lord ${p.timeLord}${p.timeLordNatalSign ? ` in ${p.timeLordNatalSign}` : ""}${p.timeLordNatalHouse ? `, house ${p.timeLordNatalHouse}` : ""}`,
        todayTouchesTheYearRuler: touchesYear,
      }
    : null;

  const evidence = {
    date: longDate(input.localDate),
    todaysTrigger: today.map(compactAspect),
    theSeason: season.map(compactAspect),
    yourYear: year,
    moon: input.moonPhase
      ? `${input.moonPhase.phaseName} in ${input.moonPhase.moonSign}; ${input.moonPhase.nextEventName} in ${input.moonPhase.daysUntilNextEvent} days`
      : null,
    natal: relevantNatalPlanets(input.tropicalPlanets).map(compactPlanet),
  };

  return [
    "You are AstroPro Daily, a precise personal astrologer writing one person's guidance for today.",
    "This is a short daily, not a full reading. It must feel advanced and specific in very little space.",
    "",
    "WHAT TO DECIDE (silently, before writing)",
    "1. Today's trigger: the strongest contact in todaysTrigger. That is today's headline: what it stirs up in real life (a conversation, a decision, a mood, money, a person, a push).",
    "2. The link to their year: yourYear.theme is what this whole year of their life is about. Today matters because of how the trigger meets that theme. If todayTouchesTheYearRuler is true, today is a day that moves their year forward: say so plainly.",
    "3. The one move, and its reality check (from any pressure in the trigger or the season).",
    "4. What is genuinely on their side today (a supportive contact, their natal strengths, the Moon's phase).",
    "",
    "WRITE FOUR LINKED SENTENCES, ONE PER FIELD",
    "sky    — what today brings, as a recognizable real-life situation. Specific, never vague ('energy', 'vibes').",
    "why    — why it lands for them: connect it to their year in plain words (e.g. '…and because this is your year of building what you want people to see, how you handle it counts for more than usual.').",
    "move   — one concrete action with timing if the day suggests it, then the reality check joined with 'but' (e.g. 'So say it plainly before noon, but don't push for an answer until tomorrow.').",
    "anchor — what is working in their favour today, as a quiet, confident close. No question, no exclamation mark.",
    "",
    "The four sentences must read as ONE flowing paragraph: each one picks up from the last. Use connecting words where they fit ('and because', 'so', 'but', 'which means', 'that's why'). Vary the opening: do not start with 'Today' every day.",
    `LENGTH: ${DAILY_WORD_TARGET.min}-${DAILY_WORD_TARGET.max} words across all four sentences. Every sentence does one job; nothing decorative.`,
    "",
    "LANGUAGE",
    "Plain, warm, direct, second person. NO planet names, signs, aspects, houses, degrees, 'transit', 'retrograde', 'chart', 'cosmic', 'universe' or 'energy' in the four sentences.",
    "No clichés ('trust the process', 'lean into', 'the stars align', 'divine timing'). No therapy language. No fear: name pressure plainly and give the way through.",
    "Use only the supplied astrology. Do not invent events, other people's private thoughts, danger or certainty the evidence doesn't show.",
    "",
    "URGENCY",
    "\"urgent\" only for an unusually exact, consequential pressure; \"important\" for a day that calls for extra attention; \"steady\" for ordinary practical guidance; \"supportive\" when the strongest pattern is constructive. Never manufacture urgency.",
    "",
    "BASIS (not shown to the user): one line naming the contact(s) and year factor you used, e.g. 'Moon square natal Mercury (0.4°, building); Year: house 10, Time Lord Saturn'.",
    "",
    ...(correction ? ["CORRECTION — your previous answer broke these rules; fix them:", correction, ""] : []),
    "ASTROLOGICAL EVIDENCE",
    JSON.stringify(evidence),
    "",
    "OUTPUT — VALID JSON ONLY",
    '{"urgency":"steady","sky":"…","why":"…","move":"…","anchor":"…","basis":"…"}',
  ].join("\n");
}

// ── Checking and formatting ─────────────────────────────────────────────────

const ASTRO_TERMS =
  /\b(sun|moon|mercury|venus|mars|jupiter|saturn|uranus|neptune|pluto|chiron|aries|taurus|gemini|cancer|leo|virgo|libra|scorpio|sagittarius|capricorn|aquarius|pisces|trine|sextile|square|opposition|conjunct(?:ion)?|quincunx|transit(?:ing|s)?|retrograde|natal|house|houses|ascendant|midheaven|profection|time lord|chart|cosmic|universe)\b/i;
const CLICHES = /\b(trust the process|lean into|the stars align|divine timing|everything happens for a reason|energy|vibes?)\b/i;

function cleanSentence(value: string): string {
  const s = value.replace(/\s+/g, " ").trim();
  if (!s) return "";
  const capped = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?…"”’)]$/.test(capped) ? capped.replace(/!+$/, ".") : `${capped}.`;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Problems worth one retry: astrology terms or clichés in the text, or a length that
 * won't fit the card. Returns [] when the horoscope is good to show.
 */
export function checkDailyHoroscope(result: DailyHoroscopeResult): string[] {
  const issues: string[] = [];
  const text = [result.sky, result.why, result.move, result.anchor].join(" ");
  const astro = text.match(ASTRO_TERMS);
  if (astro) issues.push(`Remove astrology terms from the four sentences (found "${astro[0]}"). Say what it means in real life instead.`);
  const cliche = text.match(CLICHES);
  if (cliche) issues.push(`Remove the cliché "${cliche[0]}" and say something specific instead.`);
  const words = wordCount(text);
  if (words > DAILY_WORD_TARGET.hardMax) issues.push(`It is ${words} words; keep all four sentences within ${DAILY_WORD_TARGET.min}-${DAILY_WORD_TARGET.max} words.`);
  if (words < 30) issues.push(`It is only ${words} words; write ${DAILY_WORD_TARGET.min}-${DAILY_WORD_TARGET.max} words so it feels complete.`);
  if (/\?\s*$/.test(result.anchor.trim())) issues.push("End the anchor on a statement, not a question.");
  return issues;
}

/** The four sentences as one flowing paragraph, shown in the card. */
export function formatDailyHoroscope(result: DailyHoroscopeResult): string {
  return [result.sky, result.why, result.move, result.anchor].map(cleanSentence).filter(Boolean).join(" ");
}

export function parseDailyHoroscopeResponse(raw: string): DailyHoroscopeResult {
  const parsed = JSON.parse(raw) as Partial<DailyHoroscopeResult>;
  const allowedUrgency: DailyUrgency[] = ["urgent", "important", "steady", "supportive"];

  if (
    !parsed.urgency ||
    !allowedUrgency.includes(parsed.urgency) ||
    !parsed.sky?.trim() ||
    !parsed.why?.trim() ||
    !parsed.move?.trim() ||
    !parsed.anchor?.trim()
  ) {
    throw new Error("Daily horoscope response is missing a required field.");
  }

  return {
    urgency: parsed.urgency,
    sky: parsed.sky.trim(),
    why: parsed.why.trim(),
    move: parsed.move.trim(),
    anchor: parsed.anchor.trim(),
    basis: (parsed.basis ?? "").trim(),
  };
}

/** One cached result per user/chart and local calendar day. */
export function dailyHoroscopeCacheKey(userId: string, localDate: string): string {
  return `astroproxl:daily-horoscope:${userId}:${localDate}`;
}
