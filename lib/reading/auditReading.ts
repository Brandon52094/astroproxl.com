// lib/reading/auditReading.ts
//
// The second astrologer. After the reading is written, a fast model checks it
// against the evidence the engine actually computed — the things a code
// validator can't judge because they are about MEANING:
//
//   - a Why: line naming a contact that isn't on that date
//   - a retrograde station read as forward movement (or the reverse)
//   - a hard / caution-leaning contact told as pure good news, or the reverse
//   - a confirmation or a time of day claimed but not in the evidence
//   - another person's private thoughts stated as fact; medical/legal/financial
//     instructions
//
// Its high-severity findings are fixed in the SAME single correction pass the
// validator already uses, so the reader never waits for two rewrites.

import { generateClaudeText, FAST_MODEL } from "@/lib/ai/claude";
import { extractJsonObject } from "./validateReading";
import type { ReadingSections, ReadingPage } from "./engine";

export interface AuditIssue {
  field: string;
  quote: string;
  problem: string;
  fix: string;
  severity: "high" | "low";
}

const AUDIT_SYSTEM =
  "You are a senior astrologer checking a junior astrologer's reading against the chart evidence before it reaches the client. " +
  "You do not rewrite the reading. You report only concrete, checkable problems, quoting the exact words. " +
  "If the reading is sound, return an empty list. Output raw JSON only.";

function buildAuditPrompt(question: string, sections: ReadingSections, sources: ReadingPage["sources"], evidenceContext: string): string {
  return [
    "CLIENT QUESTION:",
    JSON.stringify(question),
    "",
    "CHART EVIDENCE (computed by the ephemeris engine — this is the truth):",
    evidenceContext,
    "",
    "THE READING TO CHECK (JSON):",
    JSON.stringify({ sections, sources }, null, 1),
    "",
    "CHECK ONLY THESE, and only report a problem you can point to in the text:",
    "1. Every Why: line names a contact (planet, aspect, natal point) that appears for THAT date in the evidence. A wrong planet, aspect, natal point or date pairing is high severity.",
    "2. Station direction matches the evidence exactly: a RETROGRADE station is a turn backward (review, delay, reversal), never 'turning forward', 'resuming' or 'momentum returns'. A DIRECT station is the reverse. Any mismatch is high severity.",
    "3. The event fits the contact: a caution-leaning date (hard aspect, malefic, retrograde station) must not be told as pure gain, and an opportunity-leaning date must not be told as a crisis. Clear contradictions are high severity.",
    "4. Each block's header confidence (HIGH/MODERATE) equals the confidence listed for that date. Mismatch is high severity.",
    "5. 'Confirmed by' / 'echoed by' claims and any time of day (morning, evening…) appear in that date's evidence. An invented one is high severity.",
    "6. Another person's private thoughts, feelings or intentions stated as fact; or a diagnosis, legal advice or financial instruction. High severity.",
    "7. The glimpse does not actually answer the client's question; or a prediction is generic (no concrete who/what). Low severity.",
    "",
    "Do NOT report style, length, wording preferences, or anything not in this list.",
    "",
    "Return JSON only, at most 6 issues, most important first:",
    '{ "issues": [ { "field": "unfolds", "quote": "exact words from the reading", "problem": "what is wrong, citing the evidence", "fix": "the minimal correction", "severity": "high" } ] }',
  ].join("\n");
}

export async function auditReading(args: {
  question: string;
  sections: ReadingSections;
  sources: ReadingPage["sources"];
  evidenceContext: string;
  timeoutMs: number;
}): Promise<{ issues: AuditIssue[]; ms: number; ok: boolean }> {
  const t0 = Date.now();
  try {
    const raw = await generateClaudeText({
      system: AUDIT_SYSTEM,
      prompt: buildAuditPrompt(args.question, args.sections, args.sources, args.evidenceContext),
      maxTokens: 1500,
      model: FAST_MODEL,
      effort: null,
      timeoutMs: args.timeoutMs,
    });
    const parsed = JSON.parse(extractJsonObject(raw)) as { issues?: unknown };
    const issues = (Array.isArray(parsed.issues) ? parsed.issues : [])
      .map((i) => (i ?? {}) as Record<string, unknown>)
      .filter((i) => typeof i.problem === "string" && i.problem.trim())
      .map((i) => ({
        field: String(i.field ?? ""),
        quote: String(i.quote ?? "").slice(0, 300),
        problem: String(i.problem),
        fix: String(i.fix ?? ""),
        severity: i.severity === "high" ? "high" : "low",
      }) as AuditIssue)
      .slice(0, 6);
    return { issues, ms: Date.now() - t0, ok: true };
  } catch (err) {
    console.warn(`[audit] Skipped after ${Date.now() - t0}ms:`, err instanceof Error ? err.message : err);
    return { issues: [], ms: Date.now() - t0, ok: false };
  }
}

/** One problem line for the shared correction message. */
export function auditIssueLine(i: AuditIssue): string {
  return `- Review (${i.field}): "${i.quote}" — ${i.problem}${i.fix ? ` Fix: ${i.fix}` : ""}`;
}