// ─────────────────────────────────────────────────────────────────────────────
// READING MODELS: which model writes the readings (Claude or OpenAI)
//
// Switch models without touching code by setting environment variables (.env.local, or your host's settings):
//
//   READING_MODEL=sonnet          ← the model that writes the reading: a preset name below, or a full model ID
//                                   ("claude-…" goes to Claude, "gpt-…" / "o…" goes to OpenAI)
//   READING_RETRY_MODEL=haiku     ← the model that fixes a reading that failed its checks (optional)
//   READING_EFFORT=medium         ← optional reasoning effort for the main model: low | medium | high
//
// With nothing set, readings run exactly as before: Claude's MODEL (lib/ai/claude.ts) writes them at its usual
// effort, and FAST_MODEL does the retry. Restart the dev server (or redeploy) after changing an env var.
// An OpenAI model needs OPENAI_API_KEY; a Claude model needs ANTHROPIC_API_KEY.
// ─────────────────────────────────────────────────────────────────────────────

import { generateClaudeText, FAST_MODEL } from "@/lib/ai/claude";
import { generateOpenAIText, OPENAI_MODEL } from "@/lib/ai/openai";

type Provider = "claude" | "openai";
type Effort = "low" | "medium" | "high";

/** Short names you can use in READING_MODEL / READING_RETRY_MODEL. Add or change entries here. */
export const MODEL_PRESETS: Record<string, { provider: Provider; model?: string }> = {
  /** Claude's usual model (MODEL in lib/ai/claude.ts), at its usual effort. */
  default: { provider: "claude" },
  /** Claude's fast model (FAST_MODEL in lib/ai/claude.ts). */
  fast: { provider: "claude", model: FAST_MODEL },
  opus: { provider: "claude", model: "claude-opus-5-5" },
  sonnet: { provider: "claude", model: "claude-sonnet-5-5" },
  haiku: { provider: "claude", model: "claude-haiku-5-5" },
  fable: { provider: "claude", model: "claude-fable-5-2" },
  /** OpenAI's usual model (OPENAI_MODEL in lib/ai/openai.ts). */
  gpt: { provider: "openai", model: OPENAI_MODEL },
  openai: { provider: "openai", model: OPENAI_MODEL },
};

export interface ReadingModel {
  provider: Provider;
  /** The model ID, or undefined for the provider's own default. */
  model?: string;
  /** What was asked for ("sonnet", "gpt", or the ID itself). */
  name: string;
}

export interface ReadingModels {
  main: ReadingModel;
  retry: ReadingModel;
  /** Effort for the main call, or undefined to leave it to the provider's default. */
  effort: Effort | undefined;
  /** What was chosen, for logs and the reading's checks. */
  label: string;
}

/** A preset name or a full model ID to a provider + model; anything unknown falls back, with a warning. */
function resolve(value: string | undefined, fallback: string, envName: string): ReadingModel {
  const v = value?.trim();
  const preset = v?.toLowerCase();
  if (!v || !preset) return { ...MODEL_PRESETS[fallback], name: fallback };
  if (MODEL_PRESETS[preset]) return { ...MODEL_PRESETS[preset], name: preset };
  if (preset.startsWith("claude-")) return { provider: "claude", model: v, name: v };
  if (/^(gpt-|o\d)/.test(preset)) return { provider: "openai", model: v, name: v };
  console.warn(
    `[readings] ${envName}="${v}" is not a preset (${Object.keys(MODEL_PRESETS).join(", ")}) ` +
      `or a claude-/gpt- model ID; using "${fallback}".`
  );
  return { ...MODEL_PRESETS[fallback], name: fallback };
}

function readEffort(): Effort | undefined {
  const v = process.env.READING_EFFORT?.trim().toLowerCase();
  if (!v) return undefined;
  if (v === "low" || v === "medium" || v === "high") return v;
  console.warn(`[readings] READING_EFFORT="${v}" should be low, medium or high; using the default.`);
  return undefined;
}

const show = (m: ReadingModel) => `${m.name}${m.model && m.model !== m.name ? ` → ${m.model}` : ""} (${m.provider})`;

/** The models for this reading, read from the environment on each request. */
export function readingModels(): ReadingModels {
  const main = resolve(process.env.READING_MODEL, "default", "READING_MODEL");
  const retry = resolve(process.env.READING_RETRY_MODEL, "fast", "READING_RETRY_MODEL");
  const effort = readEffort();
  return { main, retry, effort, label: `main=${show(main)}${effort ? ` effort=${effort}` : ""} retry=${show(retry)}` };
}

export interface ReadingTextRequest {
  system: string;
  prompt: string;
  maxTokens?: number;
  webSearch?: boolean;
  /** Reasoning effort; undefined = the provider's default, null = don't send it. */
  effort?: Effort | null;
  timeoutMs?: number;
}

/** Writes text with the chosen model, on whichever provider it belongs to. */
export function generateReadingText(m: ReadingModel, req: ReadingTextRequest): Promise<string> {
  const model = m.model ? { model: m.model } : {};
  return m.provider === "openai" ? generateOpenAIText({ ...req, ...model }) : generateClaudeText({ ...req, ...model });
}