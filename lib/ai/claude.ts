type ClaudeTextRequest = {
  system: string;
  prompt: string;
  maxTokens?: number;
  webSearch?: boolean;
};

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-5-5"; // or "claude-opus-5-5" for the strongest readings
const MAX_CONTINUATIONS = 5; // safety cap for long web-search turns ("pause_turn")
const EFFORT = "medium";

export async function generateClaudeText({
  system,
  prompt,
  maxTokens = 8000,
  webSearch = false,
}: ClaudeTextRequest): Promise<string> {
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
        model: MODEL,
        system,
        messages,
        max_tokens: maxTokens,
        // Equivalent of OpenAI's reasoning effort
        output_config: { effort: EFFORT },
        // Optional web search
        ...(webSearch
          ? {
              tools: [
                { type: "web_search_20260318", name: "web_search", max_uses: 5 },
              ],
            }
          : {}),
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("[claude] Luna API error:", errorText);
      throw new Error(`Claude request failed with status ${response.status}.`);
    }

    data = await response.json();

    // One line per API call: is a slow run long output, a big prompt, or a cut-off?
    console.log(
      `[claude] model=${data?.model ?? MODEL} effort=${EFFORT} max_tokens=${maxTokens} ` +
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
}