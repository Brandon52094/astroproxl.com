/**
 * readerContext.ts — the reader's real-life situation per topic
 * ("Single", "In a relationship", "Self-employed", …).
 *
 * Asked once per topic, remembered on the device for CONTEXT_MAX_AGE_DAYS,
 * then asked again (situations change). The server only accepts the ids
 * listed here, so nothing free-typed ever reaches the prompt.
 */

export type ContextTopic = "love" | "money" | "career";

export interface ContextOption {
  id: string;
  label: string;
  /** For the row in the context window, where five have to fit on one line. */
  short?: string;
  /** How the reading should frame predictions for this situation. */
  guidance: string;
}

export const CONTEXT_QUESTIONS: Record<ContextTopic, string> = {
  love: "Where are you in love right now?",
  money: "What's your money situation?",
  career: "Where are you in your work life?",
};

export const CONTEXT_OPTIONS: Record<ContextTopic, ContextOption[]> = {
  love: [
    { id: "single", label: "Single", guidance: "No current partner. Predictions are about meeting someone, attraction, dating, or a past person resurfacing. Never invent a current partner." },
    { id: "dating", label: "Dating", guidance: "Seeing someone without full commitment yet. Predictions are about where this connection is going: defining it, deepening it, or it fading." },
    { id: "relationship", label: "In a relationship", short: "Taken", guidance: "Has a committed partner. Predictions are about THIS partner and the relationship itself: closeness, conflict, commitment steps, shared plans." },
    { id: "married", label: "Married", guidance: "Married or long-term partnered. Predictions are about the marriage: the partner, shared life, home, money and family decisions, renewal or strain." },
    { id: "complicated", label: "It's complicated", short: "Complicated", guidance: "An unclear situation: an ex, an on-and-off connection, or more than one person. Predictions name the unresolved dynamic and what forces clarity." },
  ],
  money: [
    { id: "employed", label: "Employed", guidance: "Earns a salary. Money predictions are about pay, raises, bonuses, workplace money, spending and savings." },
    { id: "self-employed", label: "Self-employed", guidance: "Runs their own income. Money predictions are about clients, deals, invoices, sales, pricing and cash flow." },
    { id: "between-jobs", label: "Between jobs", guidance: "No regular income right now. Money predictions are about new income arriving, offers, support, and managing the gap." },
    { id: "building", label: "Building savings", short: "Saving", guidance: "Focused on saving, debt or investing. Money predictions are about growth, payoffs, purchases, debts and financial decisions." },
  ],
  career: [
    { id: "employed", label: "Employed", guidance: "Has a job. Career predictions are about this job: the boss, the team, recognition, promotion, pressure, or deciding to leave." },
    { id: "job-hunting", label: "Job hunting", guidance: "Looking for work. Career predictions are about applications, interviews, offers, contacts and timing of a new role." },
    { id: "own-business", label: "Own business", guidance: "Runs a business. Career predictions are about the business: growth, clients, partners, launches, setbacks and visibility." },
    { id: "changing-paths", label: "Changing paths", guidance: "Moving to a new field. Career predictions are about the transition: learning, first openings, doubts, and the moment the shift becomes real." },
  ],
};

export interface ReaderContext {
  topic: ContextTopic;
  /** An option id, or "skipped". */
  status: string;
}

export const CONTEXT_MAX_AGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const storageKey = (topic: ContextTopic) => `astroproxl:context:${topic}`;

export function isContextTopic(value: unknown): value is ContextTopic {
  return value === "love" || value === "money" || value === "career";
}

/** Server-side: the option for a topic + id, or null for anything unknown. */
export function findContextOption(topic: unknown, status: unknown): ContextOption | null {
  if (!isContextTopic(topic) || typeof status !== "string") return null;
  return CONTEXT_OPTIONS[topic].find((o) => o.id === status) ?? null;
}

/** Saved choice for a topic, or null when missing / older than the max age. */
export function loadReaderContext(topic: ContextTopic): ReaderContext | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey(topic));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { status?: unknown; savedAt?: unknown };
    const savedAt = new Date(String(parsed.savedAt)).getTime();
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > CONTEXT_MAX_AGE_DAYS * DAY_MS) return null;
    if (parsed.status !== "skipped" && !findContextOption(topic, parsed.status)) return null;
    return { topic, status: String(parsed.status) };
  } catch {
    return null;
  }
}

/** They took their answer back. */
export function clearReaderContext(topic: ContextTopic): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(storageKey(topic)); } catch { /* nothing was kept */ }
}

export function saveReaderContext(topic: ContextTopic, status: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(topic), JSON.stringify({ status, savedAt: new Date().toISOString() }));
  } catch {
    // Storage unavailable: the reading still works, just without the context.
  }
}