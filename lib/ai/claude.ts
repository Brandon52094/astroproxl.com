type ClaudeTextRequest = {
  system: string;
  prompt: string;
  maxTokens?: number;
  webSearch?: boolean;
  /** Defaults to MODEL. Use FAST_MODEL for the audit and the correction pass. */
  model?: string;
  /** Reasoning effort. Defaults to EFFORT for MODEL; null = don't send the setting. */
  effort?: "low" | "medium" | "high" | null;
  /** Abort the request after this many ms (throws). */
  timeoutMs?: number;
};

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-5-5"; // or "claude-opus-5-5" for the strongest readings
/** Quick, cheap model for the second-astrologer audit and the targeted correction. */
export const FAST_MODEL = "claude-haiku-5-5";
const MAX_CONTINUATIONS = 5; // safety cap for long web-search turns ("pause_turn")
const EFFORT = "medium";

export async function generateClaudeText({
  system,
  prompt,
  maxTokens = 8000,
  webSearch = false,
  model = MODEL,
  effort,
  timeoutMs,
}: ClaudeTextRequest): Promise<string> {
  // The main model keeps its medium effort; other models only get an effort
  // setting when one is passed explicitly.
  const effortToSend = effort === undefined ? (model === MODEL ? EFFORT : null) : effort;
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not configured.");
  }

  const messages: Array<{ role: "user" | "assistant"; content: any }> = [
    { role: "user", content: prompt },
  ];

  let data: any;

  for (let attempt = 0; attempt <= MAX_CONTINUATIONS; attempt++) {
    const tCall = Date.now();
    const response = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        system,
        messages,
        max_tokens: maxTokens,
        // Equivalent of OpenAI's reasoning effort
        ...(effortToSend ? { output_config: { effort: effortToSend } } : {}),
        // Optional web search
        ...(webSearch
          ? {
              tools: [
                { type: "web_search_20260318", name: "web_search", max_uses: 5 },
              ],
            }
          : {}),
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("[claude] Luna API error:", errorText);
      throw new Error(`Claude request failed with status ${response.status}.`);
    }

    data = await response.json();

    // One line per API call: is a slow run long output, a big prompt, or a cut-off?
    console.log(
      `[claude] model=${data?.model ?? model} effort=${effortToSend ?? "default"} max_tokens=${maxTokens} ` +
        `stop_reason=${data?.stop_reason} input_tokens=${data?.usage?.input_tokens ?? "?"} ` +
        `output_tokens=${data?.usage?.output_tokens ?? "?"} ms=${Date.now() - tCall} attempt=${attempt}`
    );

    // Long web-search turns can pause; send the partial turn back to continue.
    if (data.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: data.content });
      continue;
    }
    break;
  }

  if (data?.stop_reason === "max_tokens") {
    console.warn("[claude] Reading hit max_tokens and may be cut off.");
  }

  const blocks: any[] = Array.isArray(data?.content) ? data.content : [];

  // With web search, Claude may write a short "let me look that up" line before
  // searching. Keep only the text written after the last search result.
  let start = 0;
  blocks.forEach((b, i) => {
    if (b.type === "web_search_tool_result") start = i + 1;
  });

  const text = blocks
    .slice(start)
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");

  if (!text.trim()) {
    throw new Error("Luna returned no text.");
  }

  return text.trim();
  } finally {
    if (timer) clearTimeout(timer);
  }
}