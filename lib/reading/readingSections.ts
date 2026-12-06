// lib/reading/readingSections.ts
//
// Helpers for v2 readings, where the model returns each section as its own
// JSON field (see the OUTPUT FORMAT in engine.ts).
//
// - normalizeSections: turns whatever the model returned into a clean object
//   (or null if the shape is unusable).
// - collectMarkerText: every piece of text that can carry a date, so the
//   existing date validator checks all of it in one pass.
// - stripUnsupportedFromSections: removes dates the validator rejected.
// - sectionsToLegacyContent: a plain-text version the current results page,
//   saved readings and the follow-up route already understand.

import type { ReadingDate, ReadingSections } from "./engine";
import { stripUnsupportedDateMarkers } from "./validateReading";

const TEXT_FIELDS = ["focus", "glimpse", "unfolds", "signs", "moves", "caution", "habit", "bottomLine", "followupQuestion"] as const;
type TextField = (typeof TEXT_FIELDS)[number];

function str(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function normalizeSections(raw: unknown): ReadingSections | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;

  const dates: ReadingDate[] = Array.isArray(r.dates)
    ? (r.dates as unknown[])
        .map((d) => {
          const o = (d ?? {}) as Record<string, unknown>;
          const date = str(o.date).replace(/^\[\[\s*DATE\s*:\s*/i, "").replace(/\]\]$/, "").trim();
          const label = str(o.label);
          const tag = str(o.tag).toLowerCase();
          return date && (tag === "opportunity" || tag === "caution")
            ? { date, label: label || (tag === "caution" ? "Heads up" : "Opportunity"), tag }
            : null;
        })
        .filter((d): d is ReadingDate => d !== null)
    : [];

  const caution = str(r.caution);
  const sections: ReadingSections = {
    focus: str(r.focus),
    glimpse: str(r.glimpse),
    unfolds: str(r.unfolds),
    dates,
    signs: str(r.signs),
    moves: str(r.moves),
    caution: caution && caution.toLowerCase() !== "null" ? caution : null,
    habit: str(r.habit),
    bottomLine: str(r.bottomLine),
    followupQuestion: str(r.followupQuestion),
  };

  // Unusable if the core of the reading is missing entirely.
  return sections.glimpse || sections.bottomLine ? sections : null;
}

/** All text that may contain [[DATE: ...]] markers, plus the strip dates as markers. */
export function collectMarkerText(sections: ReadingSections): string {
  const text = TEXT_FIELDS.map((f) => sections[f] ?? "").join("\n");
  const strip = sections.dates.map((d) => `[[DATE: ${d.date}]]`).join("\n");
  return `${text}\n${strip}`;
}

/** All prose, for content checks (no strip labels). */
export function collectProse(sections: ReadingSections): string {
  return TEXT_FIELDS.map((f) => sections[f] ?? "").filter(Boolean).join("\n\n");
}

/**
 * Remove the dates the validator rejected: strip their markers from every text
 * field and drop them from the dates strip. `isSupported` must use the same
 * date index as the validator.
 */
export function stripUnsupportedFromSections(
  sections: ReadingSections,
  badMarkers: string[],
  isSupported: (date: string) => boolean,
): ReadingSections {
  const out = { ...sections };
  for (const f of TEXT_FIELDS) {
    const value = out[f as TextField];
    if (typeof value === "string" && value) {
      (out as Record<TextField, string | null>)[f] = stripUnsupportedDateMarkers(value, badMarkers);
    }
  }
  out.dates = sections.dates.filter((d) => isSupported(d.date));
  return out;
}

function lowerFirst(s: string): string {
  return /^I\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
}

/**
 * Plain-text reading for the current results page (headers it already
 * recognises), saved readings, downloads and the follow-up route's context.
 */
export function sectionsToLegacyContent(s: ReadingSections): string {
  const parts: string[] = [];
  parts.push(["Part 1: The First Glimpse", s.focus ? `FOCUS: ${s.focus}` : "", s.glimpse].filter(Boolean).join("\n"));
  if (s.unfolds) parts.push(`When It Unfolds\n${s.unfolds}`);
  if (s.signs) parts.push(`The Turning Point\nYou'll know it's starting when ${lowerFirst(s.signs.replace(/^you'?ll know it'?s starting when\s*/i, ""))}`);
  const moves = [s.moves, s.caution, s.habit].filter(Boolean).join("\n");
  if (moves) parts.push(`Your Move\n${moves}`);
  const closing = [s.bottomLine, s.followupQuestion].filter(Boolean).join("\n\n");
  if (closing) parts.push(`Bottom Line\n${closing}`);
  return parts.join("\n\n");
}