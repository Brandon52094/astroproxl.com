/**
 * TRIGGER LIBRARY — known transit-to-natal event signatures, per topic.
 *
 * Each trigger is a well-known signature: transiting planet(s), aspect(s),
 * a natal point / house ruler / house, a max orb and a weight. The engine
 * matches every trigger against the calculator's data, then STACKS hits whose
 * exact dates fall within a few days of each other.
 *
 *   One trigger alone  → texture.
 *   Two stacked        → a building window.
 *   Three or more      → a PEAK window: it leads the reading.
 *
 * Every hit keeps its data line, so each prediction is traceable.
 * Triggers never create dates: a date only comes from a calculator exact date
 * (transit aspect, angle contact or station) already in the request.
 *
 * To tune a reading, edit the tables below — weights, orbs and targets.
 *
 * House-based targets (rulers, planets in a house) use whatever house system
 * produced houseRulers and the natal house numbers. Placidus and Whole Sign
 * can give different rulers, so keep both from the same system.
 */

import type { TransitAspect } from "@/lib/transitAspects";
import type { TopicId } from "./topics/types";
import type { ReadingRequestBody, WindowLean } from "./engine";
import { natalLongitudes, stationContacts } from "./stationContacts";

// ============================================================
// TYPES
// ============================================================

type Target =
  | { kind: "point"; names: string[] }   // a natal planet, point or angle by name
  | { kind: "ruler"; houses: number[] }  // the natal ruler of these houses (from houseRulers)
  | { kind: "house"; houses: number[] }; // any natal planet sitting in these houses

export interface Trigger {
  id: string;
  /** Short name shown to the model and in logs. */
  label: string;
  /** The real-life development this signature is known for. */
  meaning: string;
  /** Transiting (or stationing) planets. */
  transit: string[];
  /** Aspects that count. Use ["station"] for station triggers. */
  aspects: string[];
  targets: Target[];
  /** Max orb in degrees. */
  maxOrb: number;
  /** 1–10. How strongly this signature points to a real event. */
  weight: number;
  lean: WindowLean;
}

export interface TriggerHit {
  triggerId: string;
  label: string;
  meaning: string;
  /** Weight adjusted for orb tightness and applying motion. */
  score: number;
  lean: WindowLean;
  /** Calculator exact date, only when inside the forward window. */
  date?: string;
  /** Same physical contact = same key, so one fact is never counted twice. */
  contactKey: string;
  /** Data line, copied into sources. */
  evidence: string;
}

export interface TriggerStack {
  tier: "peak" | "building" | "single";
  /** Date of the heaviest contact in the stack — the one offered to the reading. */
  anchorDate: string;
  firstDate: string;
  lastDate: string;
  /** Distinct contacts in the stack. */
  contacts: number;
  score: number;
  lean: WindowLean;
  labels: string[];
  hits: TriggerHit[];
}

export interface TriggerReport {
  topicId: TopicId;
  hits: TriggerHit[];
  /** Peaks first, then building, then singles; strongest first within each. */
  stacks: TriggerStack[];
  peaks: TriggerStack[];
  /** Active signatures with no usable date: theme only, never a date. */
  undated: TriggerHit[];
}

// ============================================================
// SETTINGS
// ============================================================

/** Hits whose exact dates fall within this many days form one stack. */
export const STACK_WINDOW_DAYS = 3;
/** Distinct contacts needed for a PEAK. */
export const PEAK_MIN_CONTACTS = 3;

// ============================================================
// BUILDING BLOCKS
// ============================================================

const ALL = ["conjunction", "sextile", "square", "trine", "opposition"];
const CONJ = ["conjunction"];
const EASY = ["conjunction", "trine", "sextile"];
const HARD = ["conjunction", "square", "opposition"];
const NODE = ["conjunction", "opposition"];
const STATION = ["station"];
const ECLIPSE = ["eclipse"];

const point = (...names: string[]): Target => ({ kind: "point", names });
const ruler = (...houses: number[]): Target => ({ kind: "ruler", houses });
const inHouse = (...houses: number[]): Target => ({ kind: "house", houses });

const PERSONAL = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Ascendant", "Midheaven"];

const LUMINARIES_AND_ASC = ["Sun", "Moon", "Ascendant"];

// LIFE WEATHER — slow planets on the Sun, Moon or Ascendant. These shape the
// whole person, so every topic carries them; the reading shows how they land
// in that topic. (Added to every table through AMPLIFIERS.)
const LIFE_WEATHER: Trigger[] = [
  {
    id: "life.uranus-awakening",
    label: "Reinvention",
    meaning: "a break from an old pattern: a sudden need for freedom and honesty, and whatever no longer fits changes fast or ends",
    transit: ["Uranus"],
    aspects: HARD,
    targets: [point(...LUMINARIES_AND_ASC)],
    maxOrb: 3,
    weight: 8,
    lean: "turning point",
  },
  {
    id: "life.saturn-reality",
    label: "Reality check",
    meaning: "a season of tests and responsibility: what is solid gets built, what is not gets exposed",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [point(...LUMINARIES_AND_ASC)],
    maxOrb: 2.5,
    weight: 7,
    lean: "caution-leaning",
  },
  {
    id: "life.pluto-transformation",
    label: "Deep transformation",
    meaning: "an all-the-way-down change: power, control and old attachments are confronted and remade",
    transit: ["Pluto"],
    aspects: HARD,
    targets: [point(...LUMINARIES_AND_ASC)],
    maxOrb: 2,
    weight: 8,
    lean: "turning point",
  },
  {
    id: "life.neptune-dissolve",
    label: "Fog and surrender",
    meaning: "certainty dissolves: idealism, confusion or exhaustion; what is real takes longer to see",
    transit: ["Neptune"],
    aspects: HARD,
    targets: [point(...LUMINARIES_AND_ASC)],
    maxOrb: 2,
    weight: 5,
    lean: "caution-leaning",
  },
  {
    id: "life.jupiter-growth",
    label: "Growth season",
    meaning: "a widening: confidence, opportunity and support grow, and a bigger version of life opens",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [point(...LUMINARIES_AND_ASC)],
    maxOrb: 2.5,
    weight: 6,
    lean: "opportunity-leaning",
  },
  {
    id: "life.eclipse",
    label: "Eclipse activation",
    meaning: "an eclipse lands on a core point: a sudden opening or ending around this date, with effects unfolding over the following months",
    transit: ["Eclipse"],
    aspects: ECLIPSE,
    targets: [point("Sun", "Moon", "Ascendant", "Midheaven", "Descendant", "Imum Coeli")],
    maxOrb: 3,
    weight: 6,
    lean: "turning point",
  },
  {
    id: "life.slow-station",
    label: "Major turning point",
    meaning: "a slow planet stops on a core point of the chart: the change it has been building locks in around this date",
    transit: ["Saturn", "Uranus", "Neptune", "Pluto"],
    aspects: STATION,
    targets: [point("Sun", "Moon", "Ascendant", "Midheaven")],
    maxOrb: 3,
    weight: 8,
    lean: "turning point",
  },
];

// Shared timing amplifiers and life weather (added to every topic table).
const AMPLIFIERS: Trigger[] = [
  ...LIFE_WEATHER,
  {
    id: "amp.benefic-node",
    label: "Fated timing",
    meaning: "a benefit or meeting that feels destined, arriving on schedule rather than by effort",
    transit: ["Venus", "Jupiter"],
    aspects: NODE,
    targets: [point("North Node")],
    maxOrb: 1.5,
    weight: 3,
    lean: "opportunity-leaning",
  },
];

// ============================================================
// MONEY
// ============================================================

export const MONEY_TRIGGERS: Trigger[] = [
  {
    id: "money.uranus-breakaway",
    label: "Sudden money or breakaway",
    meaning: "an abrupt change in income: an unexpected payment, a sudden loss, or breaking away from a money source",
    transit: ["Uranus"],
    aspects: CONJ,
    targets: [point("Sun", "Venus"), ruler(2, 8)],
    maxOrb: 2,
    weight: 8,
    lean: "turning point",
  },
  {
    id: "money.uranus-unexpected",
    label: "Unexpected money",
    meaning: "money arrives from an unusual or surprising source: a side gig, an unplanned payment, a lucky break",
    transit: ["Uranus"],
    aspects: ["trine", "sextile"],
    targets: [point("Sun", "Venus"), ruler(2, 8)],
    maxOrb: 2,
    weight: 5,
    lean: "opportunity-leaning",
  },
  {
    id: "money.windfall-to-jupiter",
    label: "Benefit or windfall",
    meaning: "money, a gift or a favorable deal arrives; generosity flows toward you",
    transit: ["Venus", "Sun"],
    aspects: EASY,
    targets: [point("Jupiter")],
    maxOrb: 1.5,
    weight: 5,
    lean: "opportunity-leaning",
  },
  {
    id: "money.jupiter-windfall",
    label: "Benefit or windfall",
    meaning: "a clear financial gain or expansion: a raise, a bonus, a better deal or a payout",
    transit: ["Jupiter"],
    aspects: ALL,
    targets: [point("Venus", "Sun")],
    maxOrb: 2,
    weight: 7,
    lean: "opportunity-leaning",
  },
  {
    id: "money.jupiter-money-rulers",
    label: "Income expands",
    meaning: "earnings (2nd) or shared money, loans and payouts (8th) grow",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [ruler(2, 8)],
    maxOrb: 2,
    weight: 7,
    lean: "opportunity-leaning",
  },
  {
    // Fires when Jupiter conjoins a natal planet that sits in the 2nd or 8th.
    // (Transits in a reading carry no house, so "Jupiter moving through the
    // 2nd" can't be checked until the calculator adds a house to each transit.)
    id: "money.jupiter-money-house-planets",
    label: "Growth reaches your money houses",
    meaning: "growth in income or shared resources, through the part of life that natal planet rules",
    transit: ["Jupiter"],
    aspects: CONJ,
    targets: [inHouse(2, 8)],
    maxOrb: 3,
    weight: 5,
    lean: "opportunity-leaning",
  },
  {
    id: "money.saturn-squeeze",
    label: "Financial squeeze",
    meaning: "money tightens: a budget limit, a delayed payment or a cost that must be faced",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [point("Venus"), ruler(2)],
    maxOrb: 2,
    weight: 6,
    lean: "caution-leaning",
  },
  {
    id: "money.saturn-debt",
    label: "Obligation comes due",
    meaning: "a debt, tax, loan or shared financial obligation demands attention",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [ruler(8)],
    maxOrb: 2,
    weight: 5,
    lean: "caution-leaning",
  },
  {
    id: "money.pluto-shared",
    label: "Shared money transforms",
    meaning: "a settlement, inheritance, restructure or power shift over joint money",
    transit: ["Pluto"],
    aspects: ALL,
    targets: [point("Venus"), ruler(8)],
    maxOrb: 1.5,
    weight: 6,
    lean: "turning point",
  },
  {
    id: "money.fortune",
    label: "Luck point activated",
    meaning: "a good-fortune moment around resources and material wellbeing",
    transit: ["Venus", "Jupiter"],
    aspects: EASY,
    targets: [point("Lot of Fortune")],
    maxOrb: 1.5,
    weight: 4,
    lean: "opportunity-leaning",
  },
  {
    id: "money.payday-timing",
    label: "Income-day timing",
    meaning: "a short window when money matters move: a payment, a purchase, a negotiation",
    transit: ["Sun", "Venus", "Mars"],
    aspects: CONJ,
    targets: [ruler(2)],
    maxOrb: 1,
    weight: 3,
    lean: "mixed",
  },
  {
    id: "money.benefic-station",
    label: "Money turning point",
    meaning: "a financial matter reaches a pivot and changes direction",
    transit: ["Venus", "Jupiter"],
    aspects: STATION,
    targets: [point("Venus", "Jupiter", "Sun"), ruler(2, 8)],
    maxOrb: 2,
    weight: 5,
    lean: "turning point",
  },
  {
    id: "money.mars-station",
    label: "Spending push reverses",
    meaning: "a money push changes direction: an impulse purchase or bold financial move needs a second look before it goes ahead",
    transit: ["Mars"],
    aspects: STATION,
    targets: [point("Venus"), ruler(2, 8)],
    maxOrb: 3,
    weight: 4,
    lean: "caution-leaning",
  },
  {
    id: "money.saturn-station",
    label: "Money decision point",
    meaning: "a financial decision that can no longer be postponed",
    transit: ["Saturn"],
    aspects: STATION,
    targets: [point(...PERSONAL), ruler(2, 8)],
    maxOrb: 2,
    weight: 5,
    lean: "caution-leaning",
  },
  ...AMPLIFIERS,
];

// ============================================================
// LOVE
// ============================================================

export const LOVE_TRIGGERS: Trigger[] = [
  {
    id: "love.venus-angle",
    label: "Romantic opening",
    meaning: "attraction becomes visible: someone notices you, a meeting, a date or a warm reconnection",
    transit: ["Venus"],
    aspects: CONJ,
    targets: [point("Descendant", "Ascendant")],
    maxOrb: 2,
    weight: 6,
    lean: "opportunity-leaning",
  },
  {
    id: "love.jupiter-descendant",
    label: "Relationship expands",
    meaning: "a partnership grows: commitment, moving forward, or meeting someone significant",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [point("Descendant")],
    maxOrb: 2,
    weight: 8,
    lean: "opportunity-leaning",
  },
  {
    id: "love.jupiter-7th-ruler",
    label: "Commitment step",
    meaning: "a partner or relationship gets bigger and more serious: an offer, a plan, a yes",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [ruler(7)],
    maxOrb: 2,
    weight: 7,
    lean: "opportunity-leaning",
  },
  {
    id: "love.romance-5th-ruler",
    label: "New romance",
    meaning: "dating, flirtation and fun pick up; a new romantic interest",
    transit: ["Venus", "Jupiter"],
    aspects: EASY,
    targets: [ruler(5)],
    maxOrb: 1.5,
    weight: 5,
    lean: "opportunity-leaning",
  },
  {
    id: "love.chemistry",
    label: "Chemistry spike",
    meaning: "strong physical attraction and momentum; someone makes a move",
    transit: ["Mars", "Venus"],
    aspects: EASY,
    targets: [point("Venus", "Mars")],
    maxOrb: 1.5,
    weight: 5,
    lean: "opportunity-leaning",
  },
  {
    id: "love.saturn-test",
    label: "Commitment test",
    meaning: "a relationship must be defined, made serious or ended; distance or a hard conversation",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [point("Venus", "Descendant"), ruler(7)],
    maxOrb: 2,
    weight: 7,
    lean: "caution-leaning",
  },
  {
    id: "love.uranus-shock",
    label: "Sudden relationship change",
    meaning: "an abrupt start, break or surprise in love; someone appears or leaves unexpectedly",
    transit: ["Uranus"],
    aspects: HARD,
    targets: [point("Venus", "Descendant"), ruler(7)],
    maxOrb: 2,
    weight: 8,
    lean: "turning point",
  },
  {
    id: "love.pluto-depth",
    label: "Intense bond",
    meaning: "an all-or-nothing connection, jealousy or a power struggle; a relationship transforms",
    transit: ["Pluto"],
    aspects: HARD,
    targets: [point("Venus"), ruler(7, 8)],
    maxOrb: 1.5,
    weight: 7,
    lean: "turning point",
  },
  {
    id: "love.neptune-fog",
    label: "Unclear signals",
    meaning: "idealizing someone, mixed messages or something hidden; verify before committing",
    transit: ["Neptune"],
    aspects: HARD,
    targets: [point("Venus"), ruler(7)],
    maxOrb: 1.5,
    weight: 4,
    lean: "caution-leaning",
  },
  {
    id: "love.mars-conflict",
    label: "Friction with a partner",
    meaning: "an argument, impatience or a confrontation with a partner",
    transit: ["Mars"],
    aspects: HARD,
    targets: [ruler(7), point("Descendant")],
    maxOrb: 1,
    weight: 4,
    lean: "caution-leaning",
  },
  {
    id: "love.lilith",
    label: "Raw attraction",
    meaning: "magnetic, uncomfortable attraction or desire surfaces; something untamed in love asks to be admitted",
    transit: ["Venus", "Mars"],
    aspects: ["conjunction", "opposition", "square"],
    targets: [point("Lilith")],
    maxOrb: 1.5,
    weight: 4,
    lean: "mixed",
  },
  {
    id: "love.venus-jupiter",
    label: "Warmth and generosity",
    meaning: "affection flows easily: a generous gesture, a lovely date, or feeling wanted",
    transit: ["Venus"],
    aspects: EASY,
    targets: [point("Jupiter")],
    maxOrb: 3,
    weight: 4,
    lean: "opportunity-leaning",
  },
  {
    id: "love.sun-venus",
    label: "Visible in love",
    meaning: "a short window where you are noticed and warmth comes easily",
    transit: ["Sun"],
    aspects: CONJ,
    targets: [point("Venus")],
    maxOrb: 1,
    weight: 3,
    lean: "opportunity-leaning",
  },
  {
    id: "love.juno",
    label: "Commitment question",
    meaning: "the commitment or marriage question comes up and asks for an answer",
    transit: ["Venus", "Jupiter", "Saturn"],
    aspects: CONJ,
    targets: [point("Juno")],
    maxOrb: 1.5,
    weight: 4,
    lean: "turning point",
  },
  {
    id: "love.venus-station",
    label: "Relationship turning point",
    meaning: "a relationship changes direction; an ex returns or feelings are reassessed",
    transit: ["Venus"],
    aspects: STATION,
    targets: [point("Venus", "Mars", "Descendant", "Ascendant"), ruler(5, 7)],
    maxOrb: 2,
    weight: 6,
    lean: "turning point",
  },
  {
    id: "love.mars-station",
    label: "Relationship pressure point",
    meaning: "a relationship issue stops and demands attention: a conflict comes to a head, plans pause, or how you and a partner move forward gets renegotiated",
    transit: ["Mars"],
    aspects: STATION,
    targets: [point("Descendant", "Venus", "Ascendant"), ruler(7)],
    maxOrb: 3,
    weight: 5,
    lean: "caution-leaning",
  },
  {
    id: "love.saturn-station",
    label: "Relationship decision point",
    meaning: "a decision about a relationship that can no longer be delayed",
    transit: ["Saturn"],
    aspects: STATION,
    targets: [point("Venus", "Moon", "Descendant"), ruler(7)],
    maxOrb: 2,
    weight: 5,
    lean: "caution-leaning",
  },
  ...AMPLIFIERS,
];

// ============================================================
// CAREER
// ============================================================

export const CAREER_TRIGGERS: Trigger[] = [
  {
    id: "career.jupiter-mc",
    label: "Promotion or recognition",
    meaning: "a step up: a promotion, an offer, public recognition or a bigger role",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [point("Midheaven")],
    maxOrb: 2,
    weight: 8,
    lean: "opportunity-leaning",
  },
  {
    id: "career.saturn-mc",
    label: "Responsibility or career test",
    meaning: "more responsibility, a performance test, a hard boss, or a role that must be restructured",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [point("Midheaven")],
    maxOrb: 2,
    weight: 8,
    lean: "turning point",
  },
  {
    id: "career.uranus-mc",
    label: "Sudden role change",
    meaning: "an abrupt career shift: a surprise offer, a restructure, a layoff or a decision to leave",
    transit: ["Uranus"],
    aspects: HARD,
    targets: [point("Midheaven"), ruler(10)],
    maxOrb: 2,
    weight: 8,
    lean: "turning point",
  },
  {
    id: "career.jupiter-10th-ruler",
    label: "Career opportunity",
    meaning: "an opening for advancement or a better position",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [ruler(10), point("Sun")],
    maxOrb: 2,
    weight: 7,
    lean: "opportunity-leaning",
  },
  {
    id: "career.saturn-earned",
    label: "Earned authority",
    meaning: "steady work is recognized; a lasting, structural step forward",
    transit: ["Saturn"],
    aspects: ["trine", "sextile"],
    targets: [point("Sun"), ruler(10)],
    maxOrb: 2,
    weight: 5,
    lean: "opportunity-leaning",
  },
  {
    id: "career.saturn-pressure",
    label: "Pressure from authority",
    meaning: "scrutiny from a boss or institution; workload and expectations rise",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [point("Sun"), ruler(10)],
    maxOrb: 2,
    weight: 6,
    lean: "caution-leaning",
  },
  {
    id: "career.pluto-power",
    label: "Power shift at work",
    meaning: "a change of leadership, a power struggle, or a complete transformation of the role",
    transit: ["Pluto"],
    aspects: ALL,
    targets: [point("Midheaven"), ruler(10)],
    maxOrb: 1.5,
    weight: 7,
    lean: "turning point",
  },
  {
    id: "career.6th-shift",
    label: "Job conditions shift",
    meaning: "daily work changes: workload, team, schedule or a job change",
    transit: ["Saturn", "Uranus"],
    aspects: HARD,
    targets: [ruler(6)],
    maxOrb: 2,
    weight: 4,
    lean: "caution-leaning",
  },
  {
    id: "career.sun-mc",
    label: "Visibility day",
    meaning: "a short window to be seen: a presentation, an interview, a review",
    transit: ["Sun"],
    aspects: CONJ,
    targets: [point("Midheaven")],
    maxOrb: 1,
    weight: 3,
    lean: "opportunity-leaning",
  },
  {
    id: "career.mars-mc",
    label: "Push day",
    meaning: "a short window for initiative, a pitch or a confrontation at work",
    transit: ["Mars"],
    aspects: CONJ,
    targets: [point("Midheaven"), ruler(10)],
    maxOrb: 1,
    weight: 3,
    lean: "mixed",
  },
  {
    id: "career.slow-station",
    label: "Career turning point",
    meaning: "a career matter pivots: a decision, a review or a direction change",
    transit: ["Saturn", "Jupiter"],
    aspects: STATION,
    targets: [point("Sun", "Midheaven"), ruler(10)],
    maxOrb: 2,
    weight: 6,
    lean: "turning point",
  },
  {
    id: "career.mars-station",
    label: "Work drive turns",
    meaning: "momentum at work stalls or restarts: a push meets resistance, a project pauses, or a conflict with authority has to be handled",
    transit: ["Mars"],
    aspects: STATION,
    targets: [point("Midheaven", "Sun"), ruler(10, 6)],
    maxOrb: 3,
    weight: 4,
    lean: "turning point",
  },
  {
    id: "career.mercury-station",
    label: "Contracts pause",
    meaning: "paperwork, negotiations or communications at work stall and get revisited",
    transit: ["Mercury"],
    aspects: STATION,
    targets: [point("Mercury", "Midheaven"), ruler(10)],
    maxOrb: 2,
    weight: 3,
    lean: "mixed",
  },
  ...AMPLIFIERS,
];

// ============================================================
// LEGAL + MOVES — ready for Ask Anything (not wired to a topic yet)
// ============================================================

export const LEGAL_TRIGGERS: Trigger[] = [
  {
    id: "legal.jupiter-win",
    label: "Favorable ruling",
    meaning: "a decision, judgment or official outcome goes your way",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [point("Sun", "Midheaven"), ruler(9, 10)],
    maxOrb: 2,
    weight: 7,
    lean: "opportunity-leaning",
  },
  {
    id: "legal.opponent-strong",
    label: "Opponent strengthened",
    meaning: "the other side gains ground or support (7th ruler = the opponent)",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [ruler(7)],
    maxOrb: 2,
    weight: 5,
    lean: "caution-leaning",
  },
  {
    id: "legal.opponent-blocked",
    label: "Opponent constrained",
    meaning: "the other side meets limits, delays or a ruling against them",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [ruler(7)],
    maxOrb: 2,
    weight: 5,
    lean: "opportunity-leaning",
  },
  {
    id: "legal.saturn-station",
    label: "Key decision point",
    meaning: "a hearing, deadline or ruling that locks the matter in",
    transit: ["Saturn"],
    aspects: STATION,
    targets: [point(...PERSONAL)],
    maxOrb: 2,
    weight: 6,
    lean: "turning point",
  },
  {
    id: "legal.mars-dispute",
    label: "Dispute escalates",
    meaning: "conflict sharpens; a filing, a demand or a confrontation",
    transit: ["Mars"],
    aspects: HARD,
    targets: [ruler(9, 7)],
    maxOrb: 1,
    weight: 4,
    lean: "caution-leaning",
  },
  ...AMPLIFIERS,
];

export const MOVES_TRIGGERS: Trigger[] = [
  {
    id: "moves.uranus-ic",
    label: "Sudden move",
    meaning: "an abrupt change of home or living situation",
    transit: ["Uranus"],
    aspects: HARD,
    targets: [point("Imum Coeli"), ruler(4)],
    maxOrb: 2,
    weight: 8,
    lean: "turning point",
  },
  {
    id: "moves.jupiter-ic",
    label: "Home expands",
    meaning: "a bigger or better home, a purchase, or family growth",
    transit: ["Jupiter"],
    aspects: EASY,
    targets: [point("Imum Coeli"), ruler(4)],
    maxOrb: 2,
    weight: 7,
    lean: "opportunity-leaning",
  },
  {
    id: "moves.saturn-ic",
    label: "Home pressure",
    meaning: "a lease, repair, family duty or housing limit must be dealt with",
    transit: ["Saturn"],
    aspects: HARD,
    targets: [point("Imum Coeli"), ruler(4)],
    maxOrb: 2,
    weight: 6,
    lean: "caution-leaning",
  },
  {
    id: "moves.mars-ic",
    label: "Moving day energy",
    meaning: "a short window of action at home: packing, repairs, a household push",
    transit: ["Mars"],
    aspects: CONJ,
    targets: [point("Imum Coeli")],
    maxOrb: 1,
    weight: 3,
    lean: "mixed",
  },
  ...AMPLIFIERS,
];

// ============================================================
// TOPIC → TABLE
// ============================================================

const dedupeById = (list: Trigger[]) => [...new Map(list.map((t) => [t.id, t])).values()];

export const TOPIC_TRIGGERS: Record<TopicId, Trigger[]> = {
  love: LOVE_TRIGGERS,
  money: MONEY_TRIGGERS,
  career: CAREER_TRIGGERS,
  // What's Coming reads the whole chart: every life-area table at once.
  general: dedupeById([...LOVE_TRIGGERS, ...MONEY_TRIGGERS, ...CAREER_TRIGGERS]),
  // Ask Anything gets its own question-routed design later.
  "ask-anything": [],
};

// ============================================================
// MATCHING
// ============================================================

const DAY_MS = 24 * 60 * 60 * 1000;

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function rulersOf(house: number, body: ReadingRequestBody): string[] {
  const entry = body.houseRulers?.find((h) => Number(h.house) === house);
  if (!entry?.ruler) return [];
  return String(entry.ruler)
    .split(/\s*(?:\/|,|&|\band\b)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Natal point name → its roles for this trigger ("ruler of your 2nd house", …). */
function resolveTargets(trigger: Trigger, body: ReadingRequestBody): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const add = (rawName: string, role?: string) => {
    const name = canonicalPoint(rawName);
    const roles = map.get(name) ?? [];
    if (role && !roles.includes(role)) roles.push(role);
    map.set(name, roles);
  };
  for (const t of trigger.targets) {
    if (t.kind === "point") t.names.forEach((n) => add(n));
    else if (t.kind === "ruler") {
      for (const h of t.houses) rulersOf(h, body).forEach((r) => add(r, `ruler of your ${ordinal(h)} house`));
    } else {
      for (const p of body.tropical?.planets ?? []) {
        const house = Number(p.house);
        if (p.house && t.houses.includes(house)) add(p.name, `in your ${ordinal(house)} house`);
      }
    }
  }
  return map;
}

// Calculators name the same point differently. Everything is matched on the
// canonical name, so "IC", "True Node" or "Part of Fortune" still fire.
const POINT_ALIASES: Record<string, string> = {
  ic: "Imum Coeli", "imum coeli": "Imum Coeli",
  mc: "Midheaven", "medium coeli": "Midheaven", midheaven: "Midheaven",
  asc: "Ascendant", ascendant: "Ascendant", rising: "Ascendant",
  dsc: "Descendant", desc: "Descendant", descendant: "Descendant",
  "north node": "North Node", "true node": "North Node", "mean node": "North Node",
  "true north node": "North Node", "mean north node": "North Node", node: "North Node", "nn": "North Node",
  "lot of fortune": "Lot of Fortune", "part of fortune": "Lot of Fortune", fortune: "Lot of Fortune",
  "pars fortuna": "Lot of Fortune",
};
export function canonicalPoint(name: string | null | undefined): string {
  const raw = String(name ?? "").trim();
  return POINT_ALIASES[raw.toLowerCase()] ?? raw;
}

const describe = (name: string, roles: string[] = []) => (roles.length ? `${name} (${roles.join(", ")})` : name);

function scoreHit(weight: number, orb: number, maxOrb: number, applying?: boolean) {
  const tightness = 1 - 0.4 * Math.min(1, Math.max(0, orb) / maxOrb);
  return Math.round(weight * tightness * (applying ? 1.1 : 1) * 10) / 10;
}

interface MatchOptions {
  /** True when a calculator date is inside the reading's forward window. */
  inWindow: (date: string) => boolean;
  parseDate: (date: string) => Date | null;
}

function findHits(
  triggers: Trigger[],
  body: ReadingRequestBody,
  aspects: TransitAspect[],
  opts: MatchOptions
): TriggerHit[] {
  const hits: TriggerHit[] = [];
  const natalLon = natalLongitudes(body);
  // Calculator dates can arrive as string, null or undefined.
  const usable = (d?: string | null) => (d && opts.inWindow(d) ? d : undefined);

  for (const trigger of triggers) {
    const targets = resolveTargets(trigger, body);
    if (targets.size === 0) continue;
    const perTrigger = new Map<string, TriggerHit>();
    const keep = (hit: TriggerHit) => {
      const prev = perTrigger.get(hit.contactKey);
      if (!prev || (!prev.date && hit.date) || hit.score > prev.score) perTrigger.set(hit.contactKey, hit);
    };
    const base = { triggerId: trigger.id, label: trigger.label, meaning: trigger.meaning, lean: trigger.lean };

    if (trigger.aspects.includes("eclipse")) {
      // Eclipse activations from the calculator: { eclipseDate, eclipseType, activatedPlanet, orb? }.
      for (const raw of (body.eclipseActivations ?? []) as unknown[]) {
        const e = (raw ?? {}) as Record<string, unknown>;
        const hitName = canonicalPoint(typeof e.activatedPlanet === "string" ? e.activatedPlanet : "");
        const date = typeof e.eclipseDate === "string" ? e.eclipseDate : undefined;
        if (!hitName || !targets.has(hitName) || !date) continue;
        const orbRaw = typeof e.orb === "number" ? e.orb : typeof e.orbDegrees === "number" ? e.orbDegrees : null;
        const orb = orbRaw === null ? 0 : Math.abs(orbRaw);
        if (orb > trigger.maxOrb) continue;
        const kind = typeof e.eclipseType === "string" ? `${e.eclipseType} eclipse` : "Eclipse";
        keep({
          ...base,
          score: scoreHit(trigger.weight, orb, trigger.maxOrb),
          date: usable(date),
          contactKey: `eclipse|${date}|${hitName}`,
          evidence: `${kind} on ${date} activates natal ${describe(hitName, targets.get(hitName))}${orbRaw === null ? "" : ` — ${orb}° orb`}`,
        });
      }
    } else if (trigger.aspects.includes("station")) {
      for (const s of body.planetaryStations ?? []) {
        if (!trigger.transit.includes(s.planet)) continue;
        // Every natal point the station is on OR in tight aspect to (stationContacts.ts).
        for (const c of stationContacts(s, natalLon)) {
          const hit = canonicalPoint(c.natal);
          if (!targets.has(hit) || c.orb > trigger.maxOrb) continue;
          const how = c.aspect === "conjunction" ? `${c.orb}° from` : `${c.aspect} (${c.orb}°)`;
          keep({
            ...base,
            score: Math.round(scoreHit(trigger.weight, c.orb, trigger.maxOrb) * c.factor * 10) / 10,
            date: usable(s.stationDate),
            contactKey: `${s.planet}|station|${hit}`,
            evidence: `${s.planet} stations ${s.stationType} on ${s.stationDate} — ${how} natal ${describe(c.natal, targets.get(hit))}`,
          });
        }
      }
    } else {
      // Transit-to-natal aspects.
      for (const a of aspects) {
        const aspect = a.aspectType?.toLowerCase() ?? "";
        if (!trigger.transit.includes(a.transitPlanet) || !trigger.aspects.includes(aspect)) continue;
        const natal = canonicalPoint(a.natalPlanet);
        const orb = Math.abs(a.orbDegrees);
        if (!targets.has(natal) || orb > trigger.maxOrb) continue;
        const rx = a.isRetrograde ? " Rx" : "";
        keep({
          ...base,
          score: scoreHit(trigger.weight, orb, trigger.maxOrb, a.isApplying),
          date: usable(a.exactDate),
          contactKey: `${a.transitPlanet}|${aspect}|${natal}`,
          evidence: `Transit ${a.transitPlanet}${rx} ${aspect} natal ${describe(a.natalPlanet, targets.get(natal))} — ${a.orbDegrees}° orb${a.exactDate ? ` — exact on ${a.exactDate}` : ""}`,
        });
      }
      // Transits to angles (same contact key, so never double-counted).
      for (const t of body.transitsToAngles ?? []) {
        const aspect = t.aspectType?.toLowerCase() ?? "";
        if (!trigger.transit.includes(t.transitPlanet) || !trigger.aspects.includes(aspect)) continue;
        const angle = canonicalPoint(t.angle);
        const orb = Math.abs(t.orb);
        if (!targets.has(angle) || orb > trigger.maxOrb) continue;
        keep({
          ...base,
          score: scoreHit(trigger.weight, orb, trigger.maxOrb, t.isApplying),
          date: usable(t.exactDate),
          contactKey: `${t.transitPlanet}|${aspect}|${angle}`,
          evidence: `Transit ${t.transitPlanet} ${aspect} ${t.angle} — ${t.orb}° orb${t.exactDate ? ` — exact on ${t.exactDate}` : ""}`,
        });
      }
    }
    hits.push(...perTrigger.values());
  }
  return hits;
}

// ============================================================
// STACKING
// ============================================================

/** One entry per contact: its best-scoring hit, with every label that matched it. */
function bestPerContact(hits: TriggerHit[]): Array<{ best: TriggerHit; labels: string[] }> {
  const byKey = new Map<string, TriggerHit[]>();
  for (const h of hits) byKey.set(h.contactKey, [...(byKey.get(h.contactKey) ?? []), h]);
  return [...byKey.values()].map((group) => {
    const best = group.reduce((a, b) => (b.score > a.score ? b : a));
    return { best, labels: [...new Set(group.map((h) => h.label))] };
  });
}

function stackLean(contacts: Array<{ best: TriggerHit }>): WindowLean {
  let up = 0, down = 0, turn = 0;
  for (const { best } of contacts) {
    if (best.lean === "opportunity-leaning") up += best.score;
    else if (best.lean === "caution-leaning") down += best.score;
    else if (best.lean === "turning point") turn += best.score;
  }
  if (turn >= Math.max(up, down) && turn > 0) return "turning point";
  if (up > 0 && down > 0 && Math.min(up, down) / Math.max(up, down) > 0.5) return "mixed";
  if (up > down) return "opportunity-leaning";
  if (down > up) return "caution-leaning";
  return "mixed";
}

function buildStacks(hits: TriggerHit[], parseDate: MatchOptions["parseDate"]): TriggerStack[] {
  const dated = hits
    .filter((h) => h.date)
    .map((h) => ({ h, t: parseDate(h.date!)?.getTime() }))
    .filter((x): x is { h: TriggerHit; t: number } => typeof x.t === "number")
    .sort((a, b) => a.t - b.t);

  const clusters: Array<typeof dated> = [];
  for (const item of dated) {
    const current = clusters[clusters.length - 1];
    if (current && item.t - current[0].t <= STACK_WINDOW_DAYS * DAY_MS) current.push(item);
    else clusters.push([item]);
  }

  const order = { peak: 0, building: 1, single: 2 } as const;
  return clusters
    .map((cluster) => {
      const clusterHits = cluster.map((c) => c.h);
      const contacts = bestPerContact(clusterHits);
      const anchor = contacts.reduce((a, b) => (b.best.score > a.best.score ? b : a)).best;
      const tier: TriggerStack["tier"] =
        contacts.length >= PEAK_MIN_CONTACTS ? "peak" : contacts.length === 2 ? "building" : "single";
      return {
        tier,
        anchorDate: anchor.date!,
        firstDate: cluster[0].h.date!,
        lastDate: cluster[cluster.length - 1].h.date!,
        contacts: contacts.length,
        score: Math.round(contacts.reduce((n, c) => n + c.best.score, 0) * 10) / 10,
        lean: stackLean(contacts),
        labels: [...new Set(contacts.flatMap((c) => c.labels))],
        hits: contacts.map((c) => c.best),
      };
    })
    .sort((a, b) => order[a.tier] - order[b.tier] || b.score - a.score);
}

function bestPerContactSorted(hits: TriggerHit[]): TriggerHit[] {
  return bestPerContact(hits)
    .map((c) => c.best)
    .sort((a, b) => b.score - a.score);
}

// ============================================================
// PUBLIC API
// ============================================================

export function buildTriggerReport(
  body: ReadingRequestBody,
  topicId: TopicId,
  aspects: TransitAspect[],
  opts: MatchOptions
): TriggerReport {
  const triggers = TOPIC_TRIGGERS[topicId] ?? [];
  if (triggers.length === 0) return { topicId, hits: [], stacks: [], peaks: [], undated: [] };

  const hits = findHits(triggers, body, aspects, opts);
  const stacks = buildStacks(hits, opts.parseDate);
  const undated = bestPerContact(hits.filter((h) => !h.date))
    .map((c) => c.best)
    .sort((a, b) => b.score - a.score);

  console.log(
    `[triggers] topic=${topicId} hits=${hits.length} peaks=${stacks.filter((s) => s.tier === "peak").length} ` +
      `building=${stacks.filter((s) => s.tier === "building").length} undated=${undated.length}`
  );

  return { topicId, hits, stacks, peaks: stacks.filter((s) => s.tier === "peak"), undated };
}

/** Prompt block for the reading. */
export function formatTriggerSection(report: TriggerReport): string[] {
  const lines = [
    "═══════════════════════════════════════════",
    "TRIGGER LIBRARY — KNOWN EVENT SIGNATURES",
    "═══════════════════════════════════════════",
    "",
    "Each signature below is a well-known transit pattern for this topic, matched against this chart by the calculator.",
    "One signature alone is background. Several landing within a few days of each other is the signal.",
    "",
  ];

  if (report.hits.length === 0) {
    return [...lines, "No library signatures are active for this topic right now. Do not invent one.", ""];
  }

  const hitLine = (h: TriggerHit) => [`  • ${h.label} — ${h.meaning}`, `      ${h.evidence}`];
  const isLifeWeather = (h: TriggerHit) => h.triggerId.startsWith("life.");

  // Life weather first: it is the season the reader is living in.
  const weather = bestPerContactSorted(report.hits.filter(isLifeWeather));
  if (weather.length) {
    lines.push(
      "THE SEASON YOU'RE IN — LIFE WEATHER (the main story, whether or not it has a date):",
      ...weather.slice(0, 4).flatMap(hitLine),
      ""
    );
  }
  const range = (s: TriggerStack) => (s.firstDate === s.lastDate ? s.anchorDate : `${s.firstDate} to ${s.lastDate}`);

  report.peaks.slice(0, 3).forEach((s, i) => {
    lines.push(
      `PEAK WINDOW ${i + 1} — around ${s.anchorDate} (${range(s)}) · ${s.contacts} signatures stacked · score ${s.score} · ${s.lean}`,
      ...s.hits.flatMap(hitLine),
      ""
    );
  });

  const building = report.stacks.filter((s) => s.tier === "building").slice(0, 3);
  if (building.length) {
    lines.push("BUILDING WINDOWS (2 signatures — real, but secondary to any peak):");
    for (const s of building) {
      lines.push(`  Around ${s.anchorDate} (${range(s)}) · score ${s.score} · ${s.lean}`, ...s.hits.flatMap(hitLine));
    }
    lines.push("");
  }

  const singles = report.stacks
    .filter((s) => s.tier === "single" && !s.hits.every(isLifeWeather))
    .slice(0, 4);
  if (singles.length) {
    lines.push("SINGLE DATED SIGNATURES (texture; use only if nothing stronger covers that date):");
    for (const s of singles) lines.push(...s.hits.filter((h) => !isLifeWeather(h)).flatMap(hitLine));
    lines.push("");
  }

  const undated = report.undated.filter((h) => !isLifeWeather(h));
  if (undated.length) {
    lines.push("ACTIVE WITHOUT A DATE (theme of the season — never a date):");
    for (const h of undated.slice(0, 5)) lines.push(...hitLine(h));
    lines.push("");
  }

  lines.push(
    "HOW TO USE THE SIGNATURES:",
    "  - A PEAK WINDOW is the main storyline. Lead the glimpse with it, and use its anchor date first in \"dates\".",
    "  - Read a stack as ONE event: combine its meanings into the single concrete development they describe together (e.g. a windfall signature + a sudden-change signature = an unexpected payout).",
    "  - Name the event in plain life terms. The signature names and the astrology go in sources only.",
    "  - If a window's signatures pull in opposite directions, say both sides honestly: what opens, and what it costs.",
    "  - A single fast signature is texture. A life-weather signature (Reinvention, Reality check, Deep transformation, Growth season, Major turning point) is the season the reader is living in: name it, and show how it lands in THIS topic.",
    "  - Refer to a stack in the text by its anchor date (\"around [[DATE: anchor]]\"), or as a range that starts on it. Other dates inside a stack's data lines are for sources only.",
    "  - Sources: for a peak or building date, add one entry per signature in it, copying its data line verbatim.",
    ""
  );
  return lines;
}