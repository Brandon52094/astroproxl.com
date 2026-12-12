// lib/reading/eventMapping.ts
//
// Planet–aspect–target → concrete event. Gives the model a fixed vocabulary of
// real occurrences for "What happens:", so it translates a contact into a
// call, an offer or a decision instead of improvising a mood.
//
// The TRIGGER LIBRARY (triggers.ts) is matched against this chart and wins
// wherever it covers a contact. This table is the fallback for contacts the
// library does not cover. Edit the lines here to tune the event wording.

import type { TopicId } from "./topics/types";

type MappingKey = "love" | "money" | "career" | "health";

export const EVENT_MAPPING: Record<MappingKey, string[]> = {
  love: [
    "Venus conjunct/trine/sextile Jupiter or Venus → Generous move, invitation, compliment, date, or someone making clear effort.",
    "Venus conjunct/trine/sextile Descendant or 7th ruler → Visible attraction, new romantic interest, or a warm reconnection.",
    "Mars hard aspect or station on Descendant / Venus / 7th ruler → Partner pushes back, an argument breaks out, plans stall, or a decision is forced.",
    "Saturn hard aspect or station on Venus / Descendant / 7th ruler → Define-the-relationship talk, distance, cold shoulder, or a commitment test.",
    "Uranus hard aspect to Venus / Descendant / 7th ruler → Sudden confession, abrupt breakup, surprise meeting, or unexpected change in status.",
    "Pluto hard aspect to Venus / 7th or 8th ruler → Power struggle, jealousy, secret exposed, or an all-or-nothing conversation.",
    "Jupiter easy aspect to Descendant / 5th or 7th ruler → Relationship levels up: moving forward, exclusivity, travel together, or meeting someone significant.",
  ],
  money: [
    "Venus or Jupiter easy aspect to 2nd/8th ruler, Jupiter, or Venus → Raise, bonus, refund, client payment, gift, or favorable deal.",
    "Uranus conjunct/hard aspect to Sun, Venus, or 2nd/8th ruler → Unexpected payout, sudden expense, or abrupt shift in an income stream.",
    "Saturn hard aspect or station on Venus or 2nd/8th ruler → Delayed payment, bill/tax due, budget squeeze, or a rate/cost limit you must face.",
    "Mars hard aspect or station on Venus or 2nd/8th ruler → Impulse spend, dispute over money, or a financial push that needs a second look.",
    "Pluto aspect to Venus or 8th ruler → Debt restructure, settlement, contract buyout, or a shift in shared finances.",
  ],
  career: [
    "Jupiter easy aspect to Midheaven, Sun, or 10th ruler → Offer, promotion, public praise, new client, or a bigger scope.",
    "Saturn hard aspect or station on Midheaven, Sun, or 10th ruler → Performance review, added workload, scrutiny from a boss, or a role restructure.",
    "Uranus hard aspect to Midheaven or 10th ruler → Surprise offer, sudden org change, role pivot, or deciding to walk away.",
    "Mars conjunct/hard aspect or station on Midheaven or 10th/6th ruler → Pitch, confrontation with leadership, deadline crunch, or a project stalling/restarting.",
    "Mercury station on Midheaven, Mercury, or 10th ruler → Contract revision, delayed reply, miscommunication, or revisiting an old offer.",
    "Pluto aspect to Midheaven or 10th ruler → Leadership shakeup, office politics, or a complete overhaul of your role.",
  ],
  // Energy and routine only — never a diagnosis, illness or injury (see REAL-WORLD LIMITS).
  health: [
    "Mars hard aspect or station on Ascendant, Sun, Moon, or 6th ruler → Stress and burnout spike, tension, or overdoing it — pace your output.",
    "Saturn hard aspect or station on Ascendant, Sun, Moon, or 6th ruler → Fatigue, a heavy schedule, or a clear signal to tighten sleep and routine.",
    "Jupiter easy aspect to Ascendant, Sun, or 6th ruler → Energy rebound, strength gains, or a new routine or recovery plan clicking into place.",
    "Neptune hard aspect to Ascendant, Sun, or Moon → Low stamina, brain fog, or poor sleep — prioritise rest, and check anything physical with a professional.",
  ],
};

const TOPIC_TABLES: Record<TopicId, MappingKey[]> = {
  love: ["love"],
  money: ["money"],
  career: ["career"],
  general: ["love", "money", "career", "health"],
  "ask-anything": ["love", "money", "career", "health"],
};

/** Prompt block for this topic. Empty when the topic has no table. */
export function buildEventMappingBlock(topicId: TopicId): string[] {
  const keys = TOPIC_TABLES[topicId] ?? [];
  if (keys.length === 0) return [];
  const multi = keys.length > 1;
  return [
    "═══════════════════════════════════════════",
    "EVENT MAPPING — CONTACT → CONCRETE EVENT",
    "═══════════════════════════════════════════",
    "",
    "Pull the concrete event in \"What happens:\" directly from the matching contact below, adapted to the reader's chart and question.",
    "Where a TRIGGER LIBRARY signature above covers the same contact, use the signature's meaning; this table covers the rest.",
    "Use a line only when its contact actually appears in the data above. Never pick an event first and find a contact to fit it.",
    "",
    ...keys.flatMap((k) => [
      ...(multi ? [`${k.toUpperCase()}:`] : []),
      ...EVENT_MAPPING[k].map((line) => `  - ${line}`),
      ...(multi ? [""] : []),
    ]),
    "",
  ];
}