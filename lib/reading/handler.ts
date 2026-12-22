// FILE: lib/reading/handler.ts
import { readingModels, generateReadingText } from "./models";
import { NextRequest, NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { assessRisk, getSafeResponse, getCareNote } from "@/lib/crisisDetection";
import { extractJsonObject } from "./validateReading";
import {
  type MembershipPlan,
  isMembershipPlan,
  getMembershipEntitlements,
} from "@/lib/paywallConfig";
import {
  type ReadingRequestBody,
  type ForecastTopic,
  type ForecastInput,
  type ForecastModelResult,
  FORECAST_TOPICS,
  findForecastDays,
  pickCompass,
  buildForecastPrompt,
  checkForecast,
  parseForecastResponse,
  sanitizeForecast,
  assembleForecast,
} from "./engine";

// ═════════════════════════════════════════════════════════════════════════════
// READING HANDLER (forecast-v9)
//
// Built the way the daily horoscope route works:
//   code finds the days + convergence (Swiss Ephemeris + full calculation stack)
//   → the model writes the words at the grade the evidence supports
//   → code checks them → ONE corrected retry if needed
//   → code assembles the page (dates, key flags, tones, confidence, sources).
// The model can't add, move or drop a date, so there is no date-provenance pass
// and no second-astrologer review: the checks run in code, as the horoscope's do.
// ═════════════════════════════════════════════════════════════════════════════

const CREDITS_PER_READING = 1;

// ── TIME BUDGET ──
const READING_TARGET_MS = 52_000;
const RETRY_MIN_MS = 8_000;
const RETRY_TIMEOUT_MS = 25_000;
const MAX_TOKENS = 7000;

const FORECAST_SYSTEM =
  "You are AstroPro, a precision personal astrologer. Read the exact current positions of the planets against this " +
  "person's complete natal chart — placements, sign, degree, house, profection year and Time Lord — and deliver " +
  "direct, specific, stated predictions about their life by day, in any area they ask about: love, career, money, " +
  "health, spiritual growth. Analyze transits, aspects and the natal chart, and on every call reference the exact " +
  "current movements and how they interact with this person's astrology. State outcomes with the certainty of a " +
  "precision astrologer: match how declarative you are to the evidence grade supplied (EVENT = declarative, " +
  "ACTIVATION = expected manifestation plus condition, BACKGROUND = internal shift), never hedge into 'may, might, " +
  "could, perhaps, possibly,' and never justify your certainty to the reader. Lead with the event, then the timing. " +
  "No 'or' menus. No technique names, convergence counts, orbs or degrees in the reader-facing prediction — the " +
  "reader paid for the call, not the audit. The days are already chosen by code — never add, move or drop a day. " +
  "Output raw JSON only — no markdown, no code fences, no commentary.";

const RETRY_SYSTEM =
  "You are correcting an AstroPro forecast. Fix ONLY the problems listed in the CORRECTION; keep every other " +
  "word, prediction and day exactly as in the previous answer, except where the correction requires rewriting that " +
  "field. Output raw JSON only.";

// ── Access ─────────────────────────────────────────────────────────────────────

async function accessDenied(isAskAnything: boolean): Promise<NextResponse | null> {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const metadata = user.publicMetadata;

  const membershipStatus = metadata?.membershipStatus as string | undefined;
  const manualMembership = metadata?.manualMembership === true;
  const storedPaidPlan = metadata?.membershipPlan;
  const storedManualPlan = metadata?.manualMembershipPlan;

  const paidMembershipPlan: MembershipPlan | null =
    membershipStatus === "active"
      ? isMembershipPlan(storedPaidPlan)
        ? storedPaidPlan
        : "plus_xl"
      : null;

  const manualMembershipPlan: MembershipPlan | null =
    manualMembership
      ? isMembershipPlan(storedManualPlan)
        ? storedManualPlan
        : "plus_xl"
      : null;

  const effectiveMembershipPlan: MembershipPlan | null = manualMembership ? manualMembershipPlan : paidMembershipPlan;
  const entitlements = effectiveMembershipPlan ? getMembershipEntitlements(effectiveMembershipPlan) : null;

  const credits = Number(metadata?.credits ?? 0);
  const jxlCredits = Number(metadata?.jxlCredits ?? 0);
  const membershipReadingsUsed = Number(metadata?.membershipReadingsUsed ?? 0);
  const membershipJxlUsed = Number(metadata?.membershipJxlUsed ?? 0);
  const readingAllowance = entitlements?.readingsPerMonth ?? null;
  const jxlAllowance = entitlements?.jxlPerMonth ?? null;

  const hasRegularReadingAccess =
    (effectiveMembershipPlan !== null && (readingAllowance === null || membershipReadingsUsed < readingAllowance)) ||
    credits >= CREDITS_PER_READING;

  const hasJxlAccess =
    (effectiveMembershipPlan !== null && (jxlAllowance === null || membershipJxlUsed < jxlAllowance)) ||
    jxlCredits > 0;

  if (isAskAnything ? hasJxlAccess : hasRegularReadingAccess) return null;

  return NextResponse.json(
    {
      error: isAskAnything
        ? effectiveMembershipPlan === "plus"
          ? "You've used all 12 Astro Plus JXL sessions for this billing cycle. Purchase JXL access or upgrade to Astro Plus XL."
          : "You need JXL access to use Ask Anything."
        : effectiveMembershipPlan === "plus"
          ? "You've used all 16 Astro Plus readings for this billing cycle. Purchase a Reading or upgrade to Astro Plus XL."
          : "Insufficient credits. Purchase a Reading or subscribe.",
      code: isAskAnything ? "NO_JXL_ACCESS" : "NO_READING_ACCESS",
    },
    { status: 403 }
  );
}

// ── Handler ────────────────────────────────────────────────────────────────────

type ReadingBody = ReadingRequestBody & { note?: string | null };
const NOTE_MAX = 600;

export async function handleReading(request: NextRequest) {
  try {
    const body = (await request.json()) as ReadingBody;
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, NOTE_MAX) : "";

    if (!body || typeof body.question !== "string") {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    const risk = assessRisk([body.question, note].filter(Boolean).join("\n"));
    if (risk.action === "block_crisis" || risk.action === "block_emergency") {
      const safe = getSafeResponse(risk);
      return NextResponse.json({
        reading: {
          id: crypto.randomUUID(),
          pages: [{ pageNumber: 1, title: safe.title, content: safe.answer + "\n\n" + safe.confirmation, sources: [] }],
          topic: body?.topic ?? "general",
          question: body?.question ?? "",
          status: "complete",
          isSafeResponse: true,
          riskLevel: risk.level,
        },
      });
    }

    if (
      !body.topic ||
      !body.question.trim() ||
      !body.tropical?.planets?.length ||
      !body.profection?.timeLord
    ) {
      return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
    }
    if (!FORECAST_TOPICS.has(body.topic)) {
      return NextResponse.json({ error: "Unknown topic." }, { status: 400 });
    }
    const topic = body.topic as ForecastTopic;

    const denied = await accessDenied(topic === "ask-anything");
    if (denied) return denied;

    const tStart = Date.now();
    const elapsed = () => Date.now() - tStart;
    const window = findForecastDays({
      tropicalPlanets: body.tropical.planets,
      timeZone: body.timeZone,
      timeLord: body.profection.timeLord,
      profectionHouse: body.profection.activatedHouse,
      topic,
      progressions: body.progressions,
      solarArcs: body.solarArcs,
      planetaryStations: body.planetaryStations,
      transitsToAngles: body.transitsToAngles,
      solarReturn: body.solarReturn,
      eclipseActivations: body.eclipseActivations,
      lunarReturn: body.lunarReturn,
      natalAspects: body.tropical.aspects,
    });
    if (!window) {
      console.error("[readings] Ephemeris unavailable; cannot build the forecast.");
      return NextResponse.json({ error: "We couldn't calculate your sky right now. Please try again." }, { status: 503 });
    }
    if (!window.days.length) {
      console.error(`[readings] No forecast days found (contacts=${window.contactsFound}).`);
      return NextResponse.json({ error: "Could not build your forecast. Please try again." }, { status: 422 });
    }
    const daysMs = elapsed();

    const theirWords = note || (topic === "ask-anything" ? body.question.trim() : "") || null;
    const input: ForecastInput = {
      topic,
      question: theirWords,
      window,
      profection: body.profection,
      compass: pickCompass(body.transitAspects ?? [], body.profection.timeLord),
      distress: risk.action === "support",
      moonPhase: body.moonPhase ?? null,
      natal: body.tropical.planets,
      progressions: body.progressions,
      solarArcs: body.solarArcs,
      planetaryStations: body.planetaryStations,
      transitsToAngles: body.transitsToAngles,
      solarReturn: body.solarReturn,
      eclipseActivations: body.eclipseActivations,
      lunarReturn: body.lunarReturn,
      natalAspects: body.tropical.aspects,
    };

    console.log(
      `[readings] window ${window.start}→${window.end} grade=${window.grade} spine=${
        window.spine ? `${window.spine.target}(${window.spine.count})${window.spine.exactDate ? `@${window.spine.exactDate}` : ""}` : "none"
      } contacts=${window.contactsFound} days=` +
        window.days
          .map(
            (d) =>
              `${d.date}${d.key ? "*" : ""}[${d.tone}/${d.confidence}/${d.grade}/${d.score}${
                d.touchesYear ? "/year" : ""
              }${d.inYearArea ? "/yearArea" : ""}] ${d.contacts[0]?.contact ?? ""}`
          )
          .join(" | ") +
        ` support=${input.compass.support?.contact ?? "none"} pressure=${input.compass.pressure?.contact ?? "none"}`
    );

    const read = (text: string | null | undefined): ForecastModelResult | null => {
      if (!text) return null;
      try {
        return parseForecastResponse(extractJsonObject(text));
      } catch (err) {
        console.warn("[readings] Could not read the forecast reply:", err);
        return null;
      }
    };

    const status: string[] = [];
    let claudeMs = 0;
    let retryMs = 0;
    const models = readingModels();
    console.log(`[readings] models ${models.label}`);

    const logTiming = (outcome: string, issuesLeft = 0) =>
      console.log(
        `[readings:timing] topic=${topic} days=${window.days.length} grade=${window.grade} daysMs=${daysMs} claudeMs=${claudeMs} ` +
          `retryMs=${retryMs} issuesLeft=${issuesLeft} totalMs=${elapsed()} status=${status.join("+") || outcome} ${models.label}`
      );

    let rawText: string;
    const tClaude = Date.now();
    try {
      rawText = await generateReadingText(models.main, {
        system: FORECAST_SYSTEM,
        prompt: buildForecastPrompt(input),
        maxTokens: MAX_TOKENS,
        webSearch: false,
        ...(models.effort ? { effort: models.effort } : {}),
      });
      claudeMs = Date.now() - tClaude;
    } catch (error) {
      console.error(`[readings] Model error after ${Date.now() - tClaude}ms:`, error);
      return NextResponse.json({ error: "Failed to generate reading." }, { status: 502 });
    }

    let result = read(rawText);
    let issues = result ? checkForecast(result, input) : ["Your answer was not valid JSON in the required shape. Return the full forecast as raw JSON."];

    const broken = !result || issues.some((i) => i.startsWith("Write an entry for every day"));
    if (issues.length && (broken || READING_TARGET_MS - elapsed() >= RETRY_MIN_MS)) {
      console.warn(`[readings] Correction needed: ${issues.join(" | ")}`);
      const correction =
        issues.map((i) => `- ${i}`).join("\n") +
        (result
          ? "\n\nYOUR PREVIOUS ANSWER (keep everything not listed above exactly as it is):\n" + JSON.stringify(result)
          : "");
      const tRetry = Date.now();
      try {
        const retryText = await generateReadingText(models.retry, {
          system: result ? RETRY_SYSTEM : FORECAST_SYSTEM,
          prompt: buildForecastPrompt(input, correction),
          maxTokens: MAX_TOKENS,
          effort: null,
          timeoutMs: Math.min(RETRY_TIMEOUT_MS, Math.max(RETRY_MIN_MS, READING_TARGET_MS - elapsed())),
          webSearch: false,
        });
        const retry = read(retryText);
        const retryIssues = retry ? checkForecast(retry, input) : null;
        const missingCount = (list: string[]) => list.filter((i) => i.startsWith("Write an entry for every day")).length;
        if (retry && retryIssues && (!result || (retryIssues.length < issues.length && missingCount(retryIssues) <= missingCount(issues)))) {
          result = retry;
          issues = retryIssues;
          status.push("retried-accepted");
        } else {
          status.push("retried-rejected");
        }
      } catch (retryError) {
        console.error("[readings] Correction retry failed:", retryError);
        status.push("retried-failed");
      }
      retryMs = Date.now() - tRetry;
    }

    if (!result) {
      logTiming("parse-error");
      return NextResponse.json({ error: "Failed to parse reading. Please try again." }, { status: 422 });
    }

    const page = assembleForecast(input, sanitizeForecast(result, input));
    if (!page.sections.days.length) {
      logTiming("no-days");
      return NextResponse.json({ error: "Failed to build your reading. Please try again." }, { status: 422 });
    }
    if (issues.length) console.warn(`[readings] Delivered with unresolved issues: ${issues.join(" | ")}`);
    if (result.basis) console.log(`[readings] basis: ${result.basis}`);

    logTiming("pass", issues.length);
    const careNote = getCareNote(risk);
    const shownDays = page.sections.days;
    return NextResponse.json(
      {
        reading: {
          id: crypto.randomUUID(),
          pages: [page],
          topic: body.topic,
          question: body.question,
          ...(note ? { note } : {}),
          status: "complete",
          engine: "forecast-v9",
          careNote,
          checks: {
            model: models.label,
            contactsFound: window.contactsFound,
            days: shownDays.length,
            keyDays: shownDays.filter((d) => d.key).length,
            highConfidence: shownDays.filter((d) => d.confidence === "HIGH").length,
            evidenceGrade: window.grade,
            spine: window.spine ? `${window.spine.target} (${window.spine.count})` : null,
            corrected: status.includes("retried-accepted"),
            issuesLeft: issues.length,
            datedWindows: shownDays.length,
            crossConfirmed: shownDays.filter((d) => d.confidence === "HIGH").length,
            moonTimed: shownDays.length,
            reviewed: false,
            reviewIssues: 0,
            reviewFixed: false,
          },
        },
        careNote,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[readings] Error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}