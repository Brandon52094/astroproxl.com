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
  readAsteroids,
} from "./engine";

// ═════════════════════════════════════════════════════════════════════════════
// READING HANDLER (forecast-v10)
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
// The preparing screen holds a 54-second minimum; the server aims to be done by ~52s.
const READING_TARGET_MS = 52_000;
/** A retry for quality issues only runs if at least this much budget is left. A broken reply always retries. */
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

/** null when the user may read; otherwise the response to send. Unchanged rules. */
async function accessDenied(isAskAnything: boolean): Promise<NextResponse | null> {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const metadata = user.publicMetadata;

  // ── Resolve effective membership ──
  const membershipStatus = metadata?.membershipStatus as string | undefined;
  const manualMembership = metadata?.manualMembership === true;
  const storedPaidPlan = metadata?.membershipPlan;
  const storedManualPlan = metadata?.manualMembershipPlan;

  const paidMembershipPlan: MembershipPlan | null =
    membershipStatus === "active"
      ? isMembershipPlan(storedPaidPlan)
        ? storedPaidPlan
        : // Legacy paid membership was unlimited.
          "plus_xl"
      : null;

  const manualMembershipPlan: MembershipPlan | null =
    manualMembership
      ? isMembershipPlan(storedManualPlan)
        ? storedManualPlan
        : // Existing manually comped users retain full access.
          "plus_xl"
      : null;

  const effectiveMembershipPlan: MembershipPlan | null = manualMembership ? manualMembershipPlan : paidMembershipPlan;
  const entitlements = effectiveMembershipPlan ? getMembershipEntitlements(effectiveMembershipPlan) : null;

  // ── Access allowance ──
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

/**
 * The request: the shared reading body, plus `note`, what they wrote in Your Day's context window before the
 * reading began (optional, for every topic, open to everyone).
 */
type ReadingBody = ReadingRequestBody & { note?: string | null };
const NOTE_MAX = 600;

export async function handleReading(request: NextRequest) {
  try {
    const body = (await request.json()) as ReadingBody;
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, NOTE_MAX) : "";

    // ── VALIDATE REQUEST STRUCTURE ──
    if (!body || typeof body.question !== "string") {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    // ── CRISIS CHECK ── (their question and anything they wrote in the context window)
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

    // ── VALIDATE REQUIRED FIELDS ──
    // The forecast computes the sky itself, so it needs the natal chart and the profection year;
    // the full calculation stack (progressions, solarArcs, stations, angles, SR, eclipses) is used
    // when present to detect convergence and grade the evidence.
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

    // ── ELIGIBILITY CHECK ──
    const denied = await accessDenied(topic === "ask-anything");
    if (denied) return denied;

    // ── THE DAYS (code) ──
    const tStart = Date.now();
    const elapsed = () => Date.now() - tStart;
    // The natal asteroids, wherever the chart lists them.
    const asteroids = readAsteroids((body as { extendedPoints?: unknown }).extendedPoints, body.tropical.planets);
    const window = findForecastDays({
      tropicalPlanets: body.tropical.planets,
      timeZone: body.timeZone,
      timeLord: body.profection.timeLord,
      profectionHouse: body.profection.activatedHouse,
      topic,
      // Full evidential stack — enables convergence detection + evidence grading.
      progressions: body.progressions,
      solarArcs: body.solarArcs,
      planetaryStations: body.planetaryStations,
      transitsToAngles: body.transitsToAngles,
      solarReturn: body.solarReturn,
      eclipseActivations: body.eclipseActivations,
      lunarReturn: body.lunarReturn,
      natalAspects: body.tropical.aspects,
      asteroids,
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

    // MEDIUM-tier distress: the full forecast still happens; cautions are delivered steadily, and a care
    // note is attached below it.
    // Their own words reach every topic: what they wrote in the context window, or the Ask Anything question.
    // (Topic readings carry an automatic default question from the intake; that one is not theirs.)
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
      // Full evidential stack — passed through to the prompt so the model can cite convergence.
      progressions: body.progressions,
      solarArcs: body.solarArcs,
      planetaryStations: body.planetaryStations,
      transitsToAngles: body.transitsToAngles,
      solarReturn: body.solarReturn,
      eclipseActivations: body.eclipseActivations,
      lunarReturn: body.lunarReturn,
      natalAspects: body.tropical.aspects,
      asteroids,
    };

    console.log(
      `[readings] window ${window.start}→${window.end} grade=${window.grade} spine=${
        window.spine ? `${window.spine.target}(${window.spine.count})${window.spine.exactDate ? `@${window.spine.exactDate}` : ""}` : "none"
      } contacts=${window.contactsFound} asteroids=${asteroids.map((a) => a.name).join(",") || "none"} days=` +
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

    // ── THE WORDS (model) ──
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
    // Which models write this reading: set READING_MODEL / READING_RETRY_MODEL / READING_EFFORT (see models.ts).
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
        // Off on purpose: every fact in a reading must come from the supplied chart data.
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

    // ── ONE CORRECTED RETRY (as the daily horoscope does) ──
    // A broken reply (unreadable, or days missing) always retries; quality issues only while there is time.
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
          // Targeted edits go to the retry model (fast by default): seconds, not half a minute.
          effort: null,
          timeoutMs: Math.min(RETRY_TIMEOUT_MS, Math.max(RETRY_MIN_MS, READING_TARGET_MS - elapsed())),
          webSearch: false,
        });
        const retry = read(retryText);
        const retryIssues = retry ? checkForecast(retry, input) : null;
        // Accept only a readable reply that is better: fewer problems, and no more missing days.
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

    // ── ASSEMBLE (code) ──
    const page = assembleForecast(input, sanitizeForecast(result, input));
    if (!page.sections.days.length) {
      logTiming("no-days");
      return NextResponse.json({ error: "Failed to build your reading. Please try again." }, { status: 422 });
    }
    // Remaining issues don't sink a paid reading, but they are logged.
    if (issues.length) console.warn(`[readings] Delivered with unresolved issues: ${issues.join(" | ")}`);
    if (result.basis) console.log(`[readings] basis: ${result.basis}`);

    // ── SUCCESS ──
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
          engine: "forecast-v10",
          // Inside the reading so it is stored and shown with it.
          careNote,
          // What the preparation actually did (for the preparing/results screens and analytics).
          checks: {
            model: models.label,
            contactsFound: window.contactsFound,
            days: shownDays.length,
            keyDays: shownDays.filter((d) => d.key).length,
            highConfidence: shownDays.filter((d) => d.confidence === "HIGH").length,
            evidenceGrade: window.grade,
            asteroids: asteroids.map((a) => a.name),
            spine: window.spine ? `${window.spine.target} (${window.spine.count})` : null,
            corrected: status.includes("retried-accepted"),
            issuesLeft: issues.length,
            // Older field names, kept for screens that read them: every day is exact to the minute.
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