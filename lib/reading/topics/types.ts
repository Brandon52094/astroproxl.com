export type TopicId =
  | "love"
  | "money"
  | "career"
  | "general"
  | "ask-anything";

/**
 * What makes a transit belong to this topic (read by lib/reading/topicSort.ts).
 * points: the places in the chart that speak for it. houses: [house, how much it counts, what it is in plain words];
 * a house's ruler and the planets born in it count too.
 */
export interface TopicOwns { points: string[]; houses: Array<[number, number, string]> }

export interface TopicConfig {
  id: TopicId;
  label: string;

  // ── the filters lifted verbatim out of the old switch statements ──
  relevantPlanets: Set<string>;
  relevantHouses: Set<number>;
  relevantAspects: Set<string>;
  relevantAngles: Set<string>; // ← ADD THIS
  /** Which transits are this topic's. Without it, the whole chart is read. */
  owns?: TopicOwns;
  focusLine: string;         // was topicFocusMap[topic]
  windowInstruction: string; // was getTopicWindowInstruction(topic)

  // ── optional per-topic overrides (UNSET = current behavior) ──
  // Fill these in when you start perfecting each reading independently.
  system?: string;
  temperature?: number;
  maxTokens?: number;
}