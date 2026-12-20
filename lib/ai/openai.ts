type OpenAITextRequest = {
  system: string;
  prompt: string;
  maxTokens?: number;
  webSearch?: boolean;
  /** Defaults to OPENAI_MODEL. */
  model?: string;
  /** Reasoning effort. Defaults to "medium"; null = don't send the setting. */
  effort?: "minimal" | "low" | "medium" | "high" | null;
  /** Abort the request after this many ms (throws). */
  timeoutMs?: number;
};

/** The usual OpenAI model (readings can switch to it with READING_MODEL=gpt; see lib/reading/models.ts). */
export const OPENAI_MODEL = "gpt-5.6-terra";
const EFFORT = "medium";

export async function generateOpenAIText({
  system,
  prompt,
  maxTokens = 8000, // ── EDIT: Raised default ceiling
  webSearch = false,
  model = OPENAI_MODEL,
  effort,
  timeoutMs,
}: OpenAITextRequest): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured.");
  }

  const effortToSend = effort === undefined ? EFFORT : effort;
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const tCall = Date.now();
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        instructions: system,
        input: prompt,
        max_output_tokens: maxTokens,
        // ── EDIT: Reasoning knobs ──
        ...(effortToSend ? { reasoning: { effort: effortToSend } } : {}),
        text: { verbosity: "high" },
        // ── EDIT: Optional web search ──
        ...(webSearch
          ? {
              tools: [{ type: "web_search" }],
              tool_choice: "auto",
            }
          : {}),
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("[openai] Luna API error:", errorText);
      throw new Error(
        `OpenAI request failed with status ${response.status}.`
      );
    }

    const data = await response.json();

    // One line per API call, like lib/ai/claude.ts.
    console.log(
      `[openai] model=${data?.model ?? model} effort=${effortToSend ?? "default"} max_tokens=${maxTokens} ` +
        `status=${data?.status} input_tokens=${data?.usage?.input_tokens ?? "?"} ` +
        `output_tokens=${data?.usage?.output_tokens ?? "?"} ms=${Date.now() - tCall}`
    );
    if (data?.status === "incomplete") {
      console.warn(`[openai] Reply incomplete (${data?.incomplete_details?.reason ?? "unknown reason"}); it may be cut off.`);
    }

    if (typeof data.output_text === "string" && data.output_text.trim()) {
      return data.output_text.trim();
    }

    const text = data.output
      ?.flatMap((item: any) => item.content ?? [])
      ?.filter((item: any) => item.type === "output_text")
      ?.map((item: any) => item.text)
      ?.join("");

    if (!text?.trim()) {
      throw new Error("Luna returned no text.");
    }

    return text.trim();
  } finally {
    if (timer) clearTimeout(timer);
  }
}