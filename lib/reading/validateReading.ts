// lib/reading/validateReading.ts
//
// Post-generation checks for a reading. The prompt ASKS for these rules; this
// file ENFORCES them.
//
//   hard → the reading breaks a product rule. The handler asks the model for one
//          targeted correction. If that still fails, the reading is delivered
//          anyway (with dates already verified) and the failure is logged —
//          a paid reading is never thrown away for a style problem.
//   soft → quality drift. Logged only, so you can see which rules the model
//          keeps breaking and tighten the prompt.
//
// Date provenance is NOT checked here — validateReadingDates.ts owns that and
// stays the single source of truth for which dates are approved.

import type { ReadingPage, ReadingSections } from "./engine";

export interface ReadingCheck {
  hard: string[];
  soft: string[];
}

export interface ValidateOptions {
  confidenceTier?: "HIGH" | "MODERATE" | "THEMATIC";
  /** The full prompt sent to the model. Used to confirm Sources are verbatim. */
  promptText?: string;
}

const PARTS: Array<{ n: number; title: string; pattern: string }> = [
  { n: 1, title: "The Prediction", pattern: "The Prediction" },
  { n: 2, title: "Where You Are Now", pattern: "Where You Are Now" },
  { n: 3, title: "Why This Is Active Now", pattern: "Why This Is Active(?: Now)?" },
  { n: 4, title: "How This Is Most Likely To Show Up", pattern: "How This Is Most Likely To Show Up" },
  { n: 5, title: "Dated Windows", pattern: "Dated Windows" },
  { n: 6, title: "The Directive", pattern: "The Directive" },
  { n: 7, title: "Bottom Line", pattern: "Bottom Line" },
];

const WORD_RANGES = {
  HIGH: [450, 1150],
  MODERATE: [380, 1000],
  THEMATIC: [250, 800],
} as const;

const DATE_LEAD = /^\s*\[\[\s*DATE\s*:\s*([^\]]+)\]\]/i;
// Product mechanics only. Plain English is allowed: "give yourself credit",
// "an upgrade in how you're treated" and "replying" are not product talk.
const PRODUCT_MECHANICS =
  /\b(?:(?:reading|reply|jxl|purchased?|extra|free)\s+credits?|credits?\s+(?:left|remaining|balance)|subscriptions?|subscribe\s+(?:to|now)|free\s+repl(?:y|ies)|paywall|membership|astro\s*plus|plus\s*xl|upgrade\s+(?:to|your\s+(?:plan|membership|account)|now))\b/i;
const CHAKRA = /\bchakras?\b|\bthird eye\b|\bsolar plexus\b|\bsacral\b/i;
const TECHNICAL = /\d+(?:\.\d+)?\s*°|\b\d+\s*degrees?\b|\borbs?\b|\bapplying\b|\bseparating\b|\banaretic\b/i;
const CLICHES =
  /\b(the universe is (?:asking|telling|calling)|trust the process|lean into (?:this|the) energy|everything happens for a reason|divine timing|cosmic (?:shift|energy))\b/i;
const HEDGES = /\b(may|might|could|perhaps|possibly|potentially)\b/gi;

function headerRegex(part: (typeof PARTS)[number]): RegExp {
  return new RegExp(
    `(^|\\n)[ \\t]*(?:#{1,6}[ \\t]*)?(?:\\*\\*)?(?:Part[ \\t]*${part.n}[ \\t]*[:—–-][ \\t]*)?${part.pattern}\\b`,
    "i",
  );
}

/** Splits content into the seven parts by header position. Missing parts are absent. */
export function splitParts(content: string): Map<number, string> {
  const found: Array<{ n: number; index: number; headerEnd: number }> = [];
  for (const part of PARTS) {
    const m = headerRegex(part).exec(content);
    if (m) found.push({ n: part.n, index: m.index, headerEnd: m.index + m[0].length });
  }
  found.sort((a, b) => a.index - b.index);
  const out = new Map<number, string>();
  found.forEach((f, i) => {
    const end = i + 1 < found.length ? found[i + 1].index : content.length;
    out.set(f.n, content.slice(f.headerEnd, end).replace(/^[ \t]*[:—–-]?/, "").trim());
  });
  return out;
}

export function validateReadingPage(page: ReadingPage, options: ValidateOptions = {}): ReadingCheck {
  const hard: string[] = [];
  const soft: string[] = [];
  const content = typeof page?.content === "string" ? page.content : "";

  if (!content.trim()) {
    return { hard: ["The reading content is empty."], soft };
  }

  // ── Structure: all seven parts, in order ──
  const positions: number[] = [];
  for (const part of PARTS) {
    const m = headerRegex(part).exec(content);
    if (!m) hard.push(`Missing section: Part ${part.n} — ${part.title}.`);
    else positions.push(m.index);
  }
  if (positions.length === PARTS.length && positions.some((p, i) => i > 0 && p < positions[i - 1])) {
    hard.push("The seven sections are out of order. Use Part 1 through Part 7 in sequence.");
  }

  const parts = splitParts(content);

  // ── Part 1: FOCUS headline ──
  const part1 = parts.get(1) ?? "";
  const focus = /^\s*FOCUS\s*:\s*(.+)$/im.exec(part1);
  if (!focus) {
    hard.push("Part 1 must begin with a line starting 'FOCUS:' followed by a short headline.");
  } else if (focus[1].trim().length > 55) {
    soft.push(`FOCUS headline is ${focus[1].trim().length} characters (limit 55).`);
  }

  // ── Part 5: windows ──
  const part5 = parts.get(5) ?? "";
  const windowDates: string[] = [];
  const blocks = part5.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const lead = DATE_LEAD.exec(lines[i]);
      if (!lead) continue;
      windowDates.push(lead[1].trim().toLowerCase());
      const rest = lines.slice(i + 1, i + 3).join("\n");
      if (!/(?:—|-|–)\s*(Opportunity|Caution)\s*:/i.test(lines[i])) {
        soft.push(`Window "${lead[1].trim()}" is not tagged Opportunity or Caution.`);
      }
      if (!/^Why\s*:/im.test(rest) || !/^Do\s*:/im.test(rest)) {
        soft.push(`Window "${lead[1].trim()}" is missing its Why: or Do: line.`);
      }
    }
  }
  const dupes = windowDates.filter((d, i) => windowDates.indexOf(d) !== i);
  if (dupes.length) {
    hard.push(`Dated windows reuse a date (${[...new Set(dupes)].join(", ")}). Each window needs a different date.`);
  }

  // ── Part 6: directives ──
  const part6Lines = (parts.get(6) ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (part6Lines.length < 1) hard.push("Part 6 — The Directive has no actions.");
  else if (part6Lines.length > 4) soft.push(`The Directive has ${part6Lines.length} lines (expected 2-3).`);

  // ── Part 7: ends with a continuation question ──
  const part7 = (parts.get(7) ?? "").trim();
  if (part7 && !/\?["'”’)]*\s*$/.test(part7)) {
    hard.push("Bottom Line must end with a continuation question (ending in '?').");
  }

  // ── Forbidden content ──
  if (PRODUCT_MECHANICS.test(content)) {
    hard.push("The reading mentions credits, subscriptions, replies or upgrades. Remove all product mechanics.");
  }
  if (CHAKRA.test(content)) {
    hard.push("The reading mentions chakras or energy-healing terms. Remove them.");
  }

  // ── Quality drift (soft) ──
  if (TECHNICAL.test(content)) soft.push("Technical terms (degrees, orbs, applying/separating) appear in the prose.");
  if (CLICHES.test(content)) soft.push("Horoscope clichés appear in the prose.");

  const words = content.split(/\s+/).filter(Boolean).length;
  const hedges = (content.match(HEDGES) ?? []).length;
  if (words > 0 && hedges / words > 0.012) {
    soft.push(`Heavy hedging: ${hedges} uses of may/might/could in ${words} words.`);
  }
  if (options.confidenceTier) {
    const [min, max] = WORD_RANGES[options.confidenceTier];
    if (words < min || words > max) soft.push(`Length ${words} words is outside ${min}-${max} for ${options.confidenceTier}.`);
  }

  // ── Sources should be copied verbatim from the data blocks ──
  if (options.promptText && Array.isArray(page.sources)) {
    const haystack = normalise(options.promptText);
    const notFound = page.sources.filter((src) => {
      const line = normalise(String(src?.placements ?? ""));
      return line.length > 0 && !haystack.includes(line);
    });
    if (notFound.length) soft.push(`${notFound.length} source line(s) are not verbatim from the data.`);
  }

  return { hard, soft };
}

// ── v2: sections returned as separate fields ─────────────────────────────────

const V2_WORD_RANGES = {
  HIGH: [380, 840],
  MODERATE: [330, 780],
  THEMATIC: [240, 660],
} as const;

/** Astrology words that must stay in Sources, never in the reading prose. */
const ASTRO_TERMS =
  /\b(Mercury|Venus|Mars|Jupiter|Saturn|Uranus|Neptune|Pluto|Chiron|retrograde|trine|sextile|quincunx|conjunct(?:ion)?|Midheaven|Ascendant|Descendant|natal|transit(?:ing|s)?|profection|Time Lord)\b/i;
const GENERIC_FOLLOWUP = /\b(would you like to know more|any (?:other )?questions|want to know more\?$)/i;

const REQUIRED_FIELDS: Array<[keyof ReadingSections, string]> = [
  ["focus", "focus (the headline)"],
  ["glimpse", "glimpse (The First Glimpse)"],
  ["unfolds", "unfolds (Your Key Dates)"],
  ["signs", "signs (When You'll Know)"],
  ["favor", "favor (What's in Your Favor)"],
  ["moves", "moves (Take Action)"],
  ["habit", "habit (the personal close of Take Action)"],
  ["bottomLine", "bottomLine (Reading Recap)"],
  ["finale", "finale (the two closing lines)"],
  ["followupQuestion", "followupQuestion (the suggested follow-up)"],
];

export function validateReadingSections(
  sections: ReadingSections,
  sources: ReadingPage["sources"],
  options: ValidateOptions = {},
): ReadingCheck {
  const hard: string[] = [];
  const soft: string[] = [];

  for (const [field, label] of REQUIRED_FIELDS) {
    const value = sections[field];
    if (typeof value !== "string" || !value.trim()) hard.push(`Missing field: ${label}.`);
  }

  const prose = [
    sections.focus, sections.glimpse, sections.unfolds, sections.signs, sections.favor ?? "", sections.moves,
    sections.caution ?? "", sections.habit, sections.bottomLine, sections.finale ?? "", sections.followupQuestion,
    ...sections.dates.map((d) => d.label),
  ].filter(Boolean).join("\n\n");

  // ── Dates card ──
  if (sections.dates.length > 3) soft.push(`The dates card has ${sections.dates.length} dates; it shows at most 3 (extra dates are dropped).`);
  const seen = new Set<string>();
  for (const d of sections.dates) {
    const key = d.date.toLowerCase();
    if (seen.has(key)) hard.push(`The dates list repeats ${d.date}. Each date appears once.`);
    seen.add(key);
    if (!prose.toLowerCase().includes(key)) soft.push(`Date ${d.date} is in the strip but not mentioned in the text.`);
  }
  if (sections.caution && !sections.dates.some((d) => d.tag === "caution")) {
    soft.push("There is a caution paragraph but no caution date in the dates list.");
  }

  // ── Product rules ──
  if (ASTRO_TERMS.test(prose)) {
    const term = prose.match(ASTRO_TERMS)?.[0];
    hard.push(`Astrology term "${term}" appears in the reading. Keep planets, aspects and chart terms in sources only; describe the real-life effect instead.`);
  }
  if (PRODUCT_MECHANICS.test(prose)) hard.push("The reading mentions credits, subscriptions, replies or upgrades. Remove all product mechanics.");
  if (CHAKRA.test(prose)) hard.push("The reading mentions chakras or energy-healing terms. Remove them.");
  if (GENERIC_FOLLOWUP.test(sections.followupQuestion)) {
    hard.push("followupQuestion is generic. Make it a specific next step tied to a date or moment in this reading, starting with 'Find out…', 'Want to know why…' or 'See whether…'.");
  }

  // ── Shape (soft) ──
  if (sections.focus.length > 55) soft.push(`focus is ${sections.focus.length} characters (limit 55).`);
  if (sections.glimpse && !/\bbut\b/i.test(sections.glimpse)) soft.push("glimpse has no 'but' reality check.");
  if (sections.followupQuestion && !/^(find out|want to know|see whether)\b/i.test(sections.followupQuestion)) {
    soft.push("followupQuestion does not open with 'Find out', 'Want to know' or 'See whether'.");
  }
  if (/\?\s*$/.test(sections.bottomLine)) soft.push("bottomLine ends with a question; it should land on a statement.");
  if (sections.finale) {
    const lines = sections.finale.split("\n").map((l) => l.trim()).filter(Boolean);
    const finaleWords = sections.finale.split(/\s+/).filter(Boolean).length;
    if (lines.length !== 2) soft.push(`finale has ${lines.length} line(s); it should be exactly two short lines.`);
    if (finaleWords > 12) soft.push(`finale is ${finaleWords} words (limit 12).`);
    if (/\?/.test(sections.finale) || /\[\[\s*DATE/i.test(sections.finale)) soft.push("finale contains a question or a date; it should be two plain closing lines.");
  }
  if (sections.favor && /\[\[\s*DATE/i.test(sections.favor)) soft.push("favor contains a date; dates belong in Key Dates or Take Action.");
  if (/^\s*[-•*\d]+[.)]?\s/m.test(prose)) soft.push("List formatting appears inside a field.");

  // ── Quality drift (soft) ──
  if (TECHNICAL.test(prose)) soft.push("Technical terms (degrees, orbs, applying/separating) appear in the prose.");
  if (CLICHES.test(prose)) soft.push("Horoscope clichés appear in the prose.");
  const words = prose.split(/\s+/).filter(Boolean).length;
  const hedges = (prose.match(HEDGES) ?? []).length;
  if (words > 0 && hedges / words > 0.012) soft.push(`Heavy hedging: ${hedges} uses of may/might/could in ${words} words.`);
  if (options.confidenceTier) {
    const [min, max] = V2_WORD_RANGES[options.confidenceTier];
    if (words < min || words > max) soft.push(`Length ${words} words is outside ${min}-${max} for ${options.confidenceTier}.`);
  }

  if (options.promptText && Array.isArray(sources)) {
    const haystack = normalise(options.promptText);
    const notFound = sources.filter((src) => {
      const line = normalise(String(src?.placements ?? ""));
      return line.length > 0 && !haystack.includes(line);
    });
    if (notFound.length) soft.push(`${notFound.length} source line(s) are not verbatim from the data.`);
  }

  return { hard, soft };
}

function normalise(s: string): string {
  return s.replace(/^[\s•\-–—]+/, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Strip specific [[DATE: ...]] markers the date validator flagged, keeping the
 * surrounding prose. Driven entirely by findUnsupportedMarkers output, so it
 * can never disagree with the provenance check. (Moved here from the handler
 * so the follow-up route can share it.)
 */
export function stripUnsupportedDateMarkers(content: string, badDateTexts: string[]): string {
  let out = content;

  for (const bad of badDateTexts) {
    const inner = bad
      .replace(/^\[\[\s*DATE\s*:\s*/i, "")
      .replace(/\]\]$/, "")
      .trim();
    if (!inner) continue;

    const esc = inner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const marker = `\\[\\[\\s*DATE\\s*:\\s*${esc}\\s*\\]\\]`;
    // "on / around / by [[DATE]]" → "soon", so the sentence still reads:
    // "The offer arrives on [[DATE: X]]" → "The offer arrives soon".
    out = out.replace(
      new RegExp(`\\b(on|around|by|near|from|after|before|until)\\s+${marker}`, "gi"),
      (_m, prep: string) => (prep[0] === prep[0].toUpperCase() ? "Soon" : "soon"),
    );
    // Any other occurrence (e.g. a window's leading "[[DATE: X]] —") is removed.
    out = out.replace(new RegExp(`[ \\t]*${marker}[ \\t]*[—–-]?[ \\t]*`, "gi"), " ");
  }

  return out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}

/** Pulls the JSON object out of a model reply (handles code fences and preamble). */
export function extractJsonObject(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) cleaned = cleaned.slice(cleaned.indexOf("\n") + 1);
  if (cleaned.endsWith("```")) cleaned = cleaned.slice(0, cleaned.lastIndexOf("```"));
  cleaned = cleaned.trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  return start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned;
}