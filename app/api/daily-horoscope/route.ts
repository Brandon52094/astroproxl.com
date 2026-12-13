import { NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import {
  buildDailyHoroscopePrompt,
  parseDailyHoroscopeResponse,
  formatDailyHoroscope,
  formatDailyMoment,
  teaserFor,
  checkDailyHoroscope,
  DAILY_HOROSCOPE_SCHEMA,
  type DailyHoroscopeInput,
  type DailyHoroscopeResult,
} from "@/lib/dailyHoroscopeEngine";
import { findDailyMoment, safeTimeZone } from "@/lib/dailyMoments";

/**
 * New accounts see the full guidance, moment included, for their first days:
 * someone who has watched a timed call land is far more likely to want tomorrow's.
 */
const FREE_TASTE_DAYS = 7;

type DailyAccess = "member" | "taste" | "locked";

/**
 * Who may read the locked sentence. Same membership rule as the reading engine
 * (lib/reading/handler.ts): an active paid plan or a manual membership.
 * Signed out or unknown → locked (the free part is still shown).
 */
async function resolveAccess(): Promise<DailyAccess> {
  try {
    const { userId } = await auth();
    if (!userId) return "locked";
    const client = await clerkClient();
    const user = await client.users.getUser(userId);
    const meta = (user.publicMetadata ?? {}) as Record<string, unknown>;
    if (meta.membershipStatus === "active" || meta.manualMembership === true) return "member";
    const createdAt = typeof user.createdAt === "number" ? user.createdAt : Date.parse(String(user.createdAt));
    if (Number.isFinite(createdAt) && Date.now() - createdAt < FREE_TASTE_DAYS * 86_400_000) return "taste";
    return "locked";
  } catch (err) {
    console.warn("[daily-horoscope] Could not check membership; treating as locked.", err);
    return "locked";
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type OpenAITextContent = {
  type?: string;
  text?: string;
};

type OpenAIResponsePayload = {
  status?: "completed" | "incomplete" | "failed";
  incomplete_details?: { reason?: string };
  output_text?: string;
  output?: Array<{
    content?: Array<OpenAITextContent & { refusal?: string }>;
  }>;
  error?: { message?: string };
};

function extractOutputText(payload: OpenAIResponsePayload): string {
  if (typeof payload.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text.trim();
  }

  return (payload.output ?? [])
    .flatMap((item) => item.content ?? [])
    .filter((content) => content.type === "output_text" && typeof content.text === "string")
    .map((content) => content.text!.trim())
    .filter(Boolean)
    .join("\n");
}

async function generate(apiKey: string, prompt: string): Promise<DailyHoroscopeResult> {
  const openAIResponse = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      // This is intentionally a small, non-reasoning model. The task is a
      // short structured synthesis, so it is faster and cheaper than using
      // the full reading model and does not spend the output allowance on
      // hidden reasoning tokens.
      model: process.env.DAILY_HOROSCOPE_MODEL || "gpt-4o-mini",
      input: prompt,
      max_output_tokens: 500,
      store: false,
      text: {
        format: {
          type: "json_schema",
          name: "daily_horoscope",
          strict: true,
          schema: DAILY_HOROSCOPE_SCHEMA,
        },
      },
    }),
  });

  const payload = await openAIResponse.json() as OpenAIResponsePayload;
  if (!openAIResponse.ok) {
    throw new Error(payload.error?.message || "The horoscope service did not complete the request.");
  }

  if (payload.status === "incomplete") {
    throw new Error(
      `The horoscope response was incomplete${payload.incomplete_details?.reason ? `: ${payload.incomplete_details.reason}` : ""}.`
    );
  }

  const refusal = (payload.output ?? [])
    .flatMap((item) => item.content ?? [])
    .find((content) => typeof content.refusal === "string")?.refusal;
  if (refusal) throw new Error("The horoscope request was refused by the model.");

  const raw = extractOutputText(payload);
  if (!raw) throw new Error("The horoscope service returned an empty response.");

  return parseDailyHoroscopeResponse(raw);
}

export async function POST(request: Request) {
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Daily horoscope generation is not configured yet." },
        { status: 503 }
      );
    }

    const body = await request.json() as Partial<DailyHoroscopeInput> & { timeZone?: string | null };
    if (!body.localDate || !Array.isArray(body.tropicalPlanets) || body.tropicalPlanets.length === 0) {
      return NextResponse.json(
        { error: "A saved birth chart is required to prepare today’s horoscope." },
        { status: 400 }
      );
    }

    const timeZone = safeTimeZone(body.timeZone);
    const [access, moment] = await Promise.all([
      resolveAccess(),
      // The rest of the reader's day: the strongest exact moment, or null.
      Promise.resolve(
        findDailyMoment({
          localDate: body.localDate,
          timeZone,
          tropicalPlanets: body.tropicalPlanets,
          timeLord: body.profection?.timeLord ?? null,
        })
      ),
    ]);

    const input: DailyHoroscopeInput = {
      localDate: body.localDate,
      tropicalPlanets: body.tropicalPlanets,
      currentTransits: Array.isArray(body.currentTransits) ? body.currentTransits : [],
      transitAspects: Array.isArray(body.transitAspects) ? body.transitAspects : [],
      ...(body.profection ? { profection: body.profection } : {}),
      ...(body.moonPhase ? { moonPhase: body.moonPhase } : {}),
      timeZone,
      moment,
    };

    // One attempt, then one corrected retry if the text breaks the rules (astrology terms,
    // clichés, a length that won't fit the card). The retry is kept only if it is no worse.
    let result = await generate(apiKey, buildDailyHoroscopePrompt(input));
    let issues = checkDailyHoroscope(result, moment);
    if (issues.length > 0) {
      try {
        const retry = await generate(apiKey, buildDailyHoroscopePrompt(input, issues.map((i) => `- ${i}`).join("\n")));
        const retryIssues = checkDailyHoroscope(retry, moment);
        if (retryIssues.length <= issues.length) { result = retry; issues = retryIssues; }
      } catch (retryError) {
        console.warn("Daily horoscope retry failed; keeping the first answer", retryError);
      }
    }
    if (issues.length > 0) console.warn("[daily-horoscope] shown with issues:", issues.join(" | "));
    // The lock exists only when there is a real moment AND the model wrote both lines.
    const { bridge, locked } = formatDailyMoment(result, moment);
    const unlocked = access === "member" || access === "taste";
    console.log(
      `[daily-horoscope] ${input.localDate} urgency=${result.urgency} moment=${moment ? `${moment.time} ${moment.contact}` : "none"} access=${access} basis=${result.basis}`
    );

    return NextResponse.json({
      // The free part (sky, why, move). Older clients show only this.
      horoscope: formatDailyHoroscope(result),
      // Points at today's moment; null on a day with no moment left (then nothing is locked).
      bridge,
      // The real moment: only for members (and new accounts' first days). Never sent otherwise.
      locked: locked && unlocked ? locked : null,
      // For everyone else: filler of the same length, for the gold blur. It reveals nothing.
      teaser: locked && !unlocked ? teaserFor(locked) : null,
      access: locked ? access : "open",
      urgency: result.urgency,
      localDate: input.localDate,
    });
  } catch (error) {
    console.error("Daily horoscope generation failed", error);
    const message = error instanceof Error ? error.message : "Unknown horoscope error";
    return NextResponse.json(
      {
        error: process.env.NODE_ENV === "production"
          ? "Today’s horoscope could not be prepared. Please try again."
          : `Today’s horoscope could not be prepared: ${message}`,
      },
      { status: 500 }
    );
  }
}