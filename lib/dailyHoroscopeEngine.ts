// AstroProXL — daily horoscope engine (Today's Guidance on Your Day)
//
// Small on purpose: a compact snapshot of today's sky against the user's chart, read
// through their profection year. ONE paragraph, about 85 words:
//
//   1. sky    — what today's strongest contact stirs up, in plain real-life terms
//   2. why    — why it lands for THEM: tied to this year's theme ("…and because this is your year of…")
//   3. move   — one concrete thing to do, with the reality check folded in ("So…, but…")
//   4. bridge — one honest line pointing at today's timed moment (no time, no fear)
//   5. locked — the moment itself: the exact local time and what to do (members only)
//
// sky + why + move are free (45–55 words). The bridge and locked sentence exist ONLY when
// the server found a real exact moment in the rest of the reader's day (lib/dailyMoments.ts);
// otherwise both are empty and the guidance is shown in full, with no lock.
//
// No astrology terms in the text. The astrology behind the day goes in `basis` (not shown;
// kept for logs and later features).

import type { DailyMoment } from "./dailyMoments";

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
  /** The reader's IANA time zone (for today's moment). */
  timeZone?: string | null;
  /** Today's exact moment, computed by the route. Null on a day with none left. */
  moment?: DailyMoment | null;
}

export interface DailyHoroscopeResult {
  urgency: DailyUrgency;
  sky: string;
  why: string;
  move: string;
  /** Points at today's moment without giving it away. Empty when there is no moment. */
  bridge: string;
  /** The moment: its time and what to do. Members only. Empty when there is no moment. */
  locked: string;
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
    bridge: { type: "string" },
    locked: { type: "string" },
    basis: { type: "string" },
  },
  required: ["urgency", "sky", "why", "move", "bridge", "locked", "basis"],
} as const;

/** The free part (sky + why + move) fills the card's window without overflowing it. */
export const DAILY_WORD_TARGET = { min: 45, max: 55, hardMax: 62 } as const;
export const BRIDGE_MAX_WORDS = 15;
export const LOCKED_MAX_WORDS = 25;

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

  const moment = input.moment ?? null;
  const momentEvidence = moment
    ? {
        time: moment.time,
        partOfDay: moment.partOfDay,
        whatItTouches: moment.lifeArea,
        lean: moment.lean,
        touchesTheirYear: moment.touchesYear,
        contact: moment.contact,
      }
    : null;

  return [
    "You are AstroPro Daily, a precise personal astrologer writing one person's guidance for today.",
    "This is a short daily, not a full reading. It must feel advanced and specific in very little space.",
    "",
    "WHAT TO DECIDE (silently, before writing)",
    "1. Today's trigger: the strongest contact in todaysTrigger. That is today's headline: what it stirs up in real life (a conversation, a decision, a mood, money, a person, a push).",
    "2. The link to their year: yourYear.theme is what this whole year of their life is about. Today matters because of how the trigger meets that theme. If todayTouchesTheYearRuler is true, today is a day that moves their year forward: say so plainly.",
    "3. The one move, and its reality check (from any pressure in the trigger or the season).",
    ...(momentEvidence
      ? ["4. Today's moment (todaysMoment): the exact time today when it peaks. It is told ONLY in the locked sentence."]
      : []),
    "",
    "WRITE THREE LINKED SENTENCES (sky, why, move), then the bridge and locked fields",
    "sky    — what today brings, as a recognizable real-life situation. Specific, never vague.",
    "why    — why it lands for them: connect it to their year in plain words (e.g. 'And because this is your year of building what you want people to see, how you handle it counts for more than usual.').",
    "move   — one concrete action, then the reality check joined with 'but' (e.g. 'So finish one thing worth showing before evening, but hold off on big promises.').",
    ...(momentEvidence
      ? [
          `bridge — ONE short sentence (at most ${BRIDGE_MAX_WORDS} words) that points honestly at today's moment without giving it away: what it will show or decide (e.g. 'One moment tonight tells you how it's landing.'). No clock time, no warning words (careful, beware, risk, danger, watch out), no fear, no hype. It must be true: the locked sentence delivers it.`,
          `locked — ONE sentence (at most ${LOCKED_MAX_WORDS} words) that starts with the time exactly as given ('Around ${moment!.time}, …') and says what happens and what to do with it (e.g. 'Around 9:40 PM, something about your work puts you in view; note who reaches out, and reply tomorrow morning.'). Concrete, useful, no astrology words.`,
        ]
      : [
          'bridge — "" (empty: there is no timed moment left today).',
          'locked — "" (empty).',
        ]),
    "",
    "sky, why and move read as ONE flowing paragraph: each picks up from the last ('And because', 'So', 'but', 'which means'). The bridge follows straight on. Vary the opening: do not start with 'Today' every day.",
    `LENGTH: ${DAILY_WORD_TARGET.min}-${DAILY_WORD_TARGET.max} words across sky, why and move. Every sentence does one job; nothing decorative.`,
    "",
    "LANGUAGE",
    "Plain, warm, direct, second person. NO planet names, signs, aspects, houses, degrees, 'transit', 'retrograde', 'chart', 'cosmic', 'universe' or 'energy' in any field the reader sees (sky, why, move, bridge, locked).",
    "No clichés ('trust the process', 'lean into', 'the stars align', 'divine timing'). No therapy language. No fear: name pressure plainly and give the way through.",
    "Use only the supplied astrology. Do not invent events, other people's private thoughts, danger or certainty the evidence doesn't show.",
    "",
    "URGENCY",
    "\"urgent\" only for an unusually exact, consequential pressure; \"important\" for a day that calls for extra attention; \"steady\" for ordinary practical guidance; \"supportive\" when the strongest pattern is constructive. Never manufacture urgency.",
    "",
    "BASIS (not shown to the user): one line naming the contact(s), today's moment and year factor you used, e.g. 'Moon square natal Mercury (0.4°, building); moment: Sun conjunction natal Midheaven 9:40 PM; Year: house 10, Time Lord Saturn'.",
    "",
    ...(correction ? ["CORRECTION — your previous answer broke these rules; fix them:", correction, ""] : []),
    "ASTROLOGICAL EVIDENCE",
    JSON.stringify({ ...evidence, todaysMoment: momentEvidence }),
    "",
    "OUTPUT — VALID JSON ONLY",
    momentEvidence
      ? `{"urgency":"steady","sky":"…","why":"…","move":"…","bridge":"…","locked":"Around ${moment!.time}, …","basis":"…"}`
      : '{"urgency":"steady","sky":"…","why":"…","move":"…","bridge":"","locked":"","basis":"…"}',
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
const FEAR_WORDS = /\b(careful|beware|warning|danger|dangerous|risk|risky|watch out|threat|don't miss|before it's too late)\b/i;

export function checkDailyHoroscope(result: DailyHoroscopeResult, moment?: DailyMoment | null): string[] {
  const issues: string[] = [];
  const text = [result.sky, result.why, result.move].join(" ");
  const shown = [text, result.bridge, result.locked].join(" ");
  const astro = shown.match(ASTRO_TERMS);
  if (astro) issues.push(`Remove astrology terms from what the reader sees (found "${astro[0]}"). Say what it means in real life instead.`);
  const cliche = shown.match(CLICHES);
  if (cliche) issues.push(`Remove the cliché "${cliche[0]}" and say something specific instead.`);
  const words = wordCount(text);
  if (words > DAILY_WORD_TARGET.hardMax) issues.push(`sky, why and move are ${words} words; keep them within ${DAILY_WORD_TARGET.min}-${DAILY_WORD_TARGET.max} words.`);
  if (words < 30) issues.push(`sky, why and move are only ${words} words; write ${DAILY_WORD_TARGET.min}-${DAILY_WORD_TARGET.max} words so it feels complete.`);
  if (/\?\s*$/.test(result.move.trim())) issues.push("End the move on a statement, not a question.");

  if (moment) {
    const bw = wordCount(result.bridge), lw = wordCount(result.locked);
    if (!bw) issues.push("Write the bridge: one short sentence pointing at today's moment.");
    if (bw > BRIDGE_MAX_WORDS) issues.push(`The bridge is ${bw} words; keep it to ${BRIDGE_MAX_WORDS} or fewer.`);
    if (/\d/.test(result.bridge)) issues.push("Keep the clock time out of the bridge; it belongs in the locked sentence.");
    const fear = result.bridge.match(FEAR_WORDS);
    if (fear) issues.push(`The bridge uses a warning word ("${fear[0]}"); point at the moment honestly instead.`);
    if (!lw) issues.push("Write the locked sentence with today's time and what to do.");
    if (lw > LOCKED_MAX_WORDS) issues.push(`The locked sentence is ${lw} words; keep it to ${LOCKED_MAX_WORDS} or fewer.`);
    const clock = moment.time.replace(/\s*(AM|PM)$/i, "");
    if (lw && !result.locked.includes(clock)) issues.push(`The locked sentence must give the time exactly as supplied: "${moment.time}".`);
  }
  return issues;
}

/** The free part (sky, why, move) as one flowing paragraph. */
export function formatDailyHoroscope(result: DailyHoroscopeResult): string {
  return [result.sky, result.why, result.move].map(cleanSentence).filter(Boolean).join(" ");
}

/** The bridge and locked sentence, cleaned; both null when there is no moment. */
export function formatDailyMoment(result: DailyHoroscopeResult, moment?: DailyMoment | null): { bridge: string | null; locked: string | null } {
  if (!moment) return { bridge: null, locked: null };
  const bridge = cleanSentence(result.bridge);
  const locked = cleanSentence(result.locked);
  return bridge && locked ? { bridge, locked } : { bridge: null, locked: null };
}

// Decoy words for the blur. Non-members never receive the real locked sentence:
// this filler has the same length, so the blur looks the same, and reveals nothing.
const DECOY = "around the hour when something about your plans comes back into view and the right person reaches out so note it and answer with care once you have slept on what they are asking for".split(" ");
export function teaserFor(locked: string): string {
  const n = Math.max(8, Math.min(30, wordCount(locked)));
  const words = Array.from({ length: n }, (_, i) => DECOY[i % DECOY.length]);
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

export function parseDailyHoroscopeResponse(raw: string): DailyHoroscopeResult {
  const parsed = JSON.parse(raw) as Partial<DailyHoroscopeResult>;
  const allowedUrgency: DailyUrgency[] = ["urgent", "important", "steady", "supportive"];

  if (
    !parsed.urgency ||
    !allowedUrgency.includes(parsed.urgency) ||
    !parsed.sky?.trim() ||
    !parsed.why?.trim() ||
    !parsed.move?.trim()
  ) {
    throw new Error("Daily horoscope response is missing a required field.");
  }

  return {
    urgency: parsed.urgency,
    sky: parsed.sky.trim(),
    why: parsed.why.trim(),
    move: parsed.move.trim(),
    bridge: (parsed.bridge ?? "").trim(),
    locked: (parsed.locked ?? "").trim(),
    basis: (parsed.basis ?? "").trim(),
  };
}

/** One cached result per user/chart and local calendar day. */
export function dailyHoroscopeCacheKey(userId: string, localDate: string): string {
  return `astroproxl:daily-horoscope:${userId}:${localDate}`;
}