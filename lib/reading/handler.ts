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
  type ForecastAnswer,
  REVIEW_SYSTEM,
  buildReviewPrompt,
  parseReview,
  applyReview,
  ANSWER_SYSTEM,
  buildAnswerPrompt,
  parseAnswer,
  checkAnswer,
  sanitizeAnswer,
} from "./engine";

// ═════════════════════════════════════════════════════════════════════════════
// READING HANDLER (forecast-v11)
//
// Built the way the daily horoscope route works:
//   code finds the days + convergence (Swiss Ephemeris + full calculation stack)
//   → the model writes the words at the grade the evidence supports
//     — from the chart ALONE: it is never shown what the reader wrote
//   → code checks them → ONE corrected retry if needed
//   → a second reading compares every prediction with its own day's evidence and corrects what doesn't match
//   → what the reader asked is answered last, from the finished predictions and nothing else
//   → code assembles the page (dates, key flags, tones, confidence, sources).
// The model can't add, move or drop a date, and a question can't bend a prediction: it arrives after they're written.
// ═════════════════════════════════════════════════════════════════════════════

const CREDITS_PER_READING = 1;

// ── TIME BUDGET ──
// The preparing screen holds a 54-second minimum and waits as long as the reading needs after that. Accuracy comes
// first: every step below may run, as long as the whole reading ends well inside the function's own limit
// (maxDuration in app/api/readings/route.ts, 300 seconds).
const READING_TARGET_MS = 200_000;
/** A retry for quality issues only runs if at least this much budget is left. A broken reply always retries. */
const RETRY_MIN_MS = 8_000;
const RETRY_TIMEOUT_MS = 60_000;
/** The review runs again after it corrects something, to check its own corrections. */
const REVIEW_ROUNDS = 2;
const REVIEW_MIN_MS = 25_000;
const REVIEW_TIMEOUT_MS = 60_000;
const ANSWER_TIMEOUT_MS = 45_000;
/** Time always kept for answering what they asked. */
const ANSWER_RESERVE_MS = 45_000;
/** While the reading is written, a space is sent this often: iPhones drop a request that stays silent for 60 seconds. */
const KEEPALIVE_MS = 10_000;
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

// ── Keeping the line open ──────────────────────────────────────────────────────

/**
 * Sends the headers at once, a space every KEEPALIVE_MS while `work` runs, then its JSON (JSON allows spaces in front,
 * so response.json() reads it as usual). The status is already sent by then, so a failure arrives as { error } in the body.
 */
function streamJson(work: () => Promise<unknown>): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => { try { controller.enqueue(encoder.encode(text)); } catch { /* the reader left */ } };
      send(" ");
      timer = setInterval(() => send(" "), KEEPALIVE_MS);
      let body: unknown;
      try {
        body = await work();
      } catch (error) {
        console.error("[readings] Error:", error);
        body = { error: "Something went wrong. Please try again." };
      }
      clearInterval(timer);
      send(JSON.stringify(body));
      try { controller.close(); } catch { /* already closed */ }
    },
    cancel() { if (timer) clearInterval(timer); },
  });
  return new Response(stream, {
    status: 201,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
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
    // Their own words never reach the predictions; they are answered afterwards, for every topic: what they wrote in the context window, or the Ask Anything question.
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

    // Everything from here takes a while, so it runs behind an open line.
    return streamJson(async () => {

    // ── THE WORDS (model), from the chart alone ──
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
    let reviewMs = 0;
    let answerMs = 0;
    // Which models write this reading: set READING_MODEL / READING_RETRY_MODEL / READING_EFFORT (see models.ts).
    const models = readingModels();
    console.log(`[readings] models ${models.label}`);

    const logTiming = (outcome: string, issuesLeft = 0) =>
      console.log(
        `[readings:timing] topic=${topic} days=${window.days.length} grade=${window.grade} daysMs=${daysMs} claudeMs=${claudeMs} ` +
          `retryMs=${retryMs} reviewMs=${reviewMs} answerMs=${answerMs} issuesLeft=${issuesLeft} totalMs=${elapsed()} status=${status.join("+") || outcome} ${models.label}`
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
      return { error: "Failed to generate reading." };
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
      return { error: "Failed to parse reading. Please try again." };
    }

    const effort = models.effort ? { effort: models.effort } : {};

    // ── THE REVIEW: every prediction against its own evidence ──
    // Corrections are only taken when they break no writing rule (applyReview). If the review itself fails, the
    // checked reading still goes out, marked as not reviewed.
    let reviewed = false;
    const corrected = new Set<string>();
    let mismatches: string[] = [];
    const tReview = Date.now();
    const reserve = theirWords ? ANSWER_RESERVE_MS : 0;
    for (let round = 0; round < REVIEW_ROUNDS && READING_TARGET_MS - reserve - elapsed() >= REVIEW_MIN_MS; round++) {
      try {
        const reviewText = await generateReadingText(models.main, {
          system: REVIEW_SYSTEM,
          prompt: buildReviewPrompt(result, input),
          maxTokens: MAX_TOKENS,
          webSearch: false,
          timeoutMs: Math.min(REVIEW_TIMEOUT_MS, READING_TARGET_MS - reserve - elapsed()),
          ...effort,
        });
        const outcome = applyReview(result, parseReview(extractJsonObject(reviewText), input), input);
        result = outcome.result;
        mismatches = outcome.open;
        reviewed = true;
        outcome.changed.forEach((c) => corrected.add(c));
        if (!outcome.changed.length) break;   // nothing (more) to correct
      } catch (reviewError) {
        console.error("[readings] Review failed:", reviewError);
        break;
      }
    }
    reviewMs = Date.now() - tReview;
    status.push(reviewed ? (corrected.size ? `reviewed-corrected(${[...corrected].join(",")})` : "reviewed-clean") : "not-reviewed");
    if (mismatches.length) console.warn(`[readings] Review left open: ${mismatches.join(" | ")}`);
    issues = checkForecast(result, input);
    const finished = sanitizeForecast(result, input);

    // ── WHAT THEY ASKED, answered from the finished reading ──
    let answer: ForecastAnswer | null = null;
    if (theirWords) {
      const tAnswer = Date.now();
      let fix: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const answerText = await generateReadingText(models.main, {
            system: ANSWER_SYSTEM,
            prompt: buildAnswerPrompt(finished, input, fix),
            maxTokens: 1500,
            webSearch: false,
            timeoutMs: ANSWER_TIMEOUT_MS,
            ...effort,
          });
          const written = parseAnswer(extractJsonObject(answerText));
          const answerIssues = checkAnswer(written, input);
          answer = sanitizeAnswer(written, input);   // the best so far; stray dates are removed either way
          if (!answerIssues.length) break;
          console.warn(`[readings] Answer needs correction: ${answerIssues.join(" | ")}`);
          fix = `${answerIssues.map((i) => `- ${i}`).join("\n")}\n\nYOUR PREVIOUS ANSWER:\n${JSON.stringify(written)}`;
        } catch (answerError) {
          console.error("[readings] Answer failed:", answerError);
        }
      }
      answerMs = Date.now() - tAnswer;
      status.push(answer ? `answered-${answer.speaks}` : "not-answered");
      // Ask Anything IS its question: never charge for one that went unanswered.
      if (!answer && topic === "ask-anything") {
        logTiming("no-answer");
        return { error: "We couldn't finish answering your question. Please try again." };
      }
    }

    // ── ASSEMBLE (code) ──
    const page = assembleForecast(input, finished, answer);
    if (!page.sections.days.length) {
      logTiming("no-days");
      return { error: "Failed to build your reading. Please try again." };
    }
    // Remaining issues don't sink a paid reading, but they are logged.
    if (issues.length) console.warn(`[readings] Delivered with unresolved issues: ${issues.join(" | ")}`);
    if (result.basis) console.log(`[readings] basis: ${result.basis}`);

    // ── SUCCESS ──
    logTiming("pass", issues.length);
    const careNote = getCareNote(risk);
    const shownDays = page.sections.days;
    return {
        reading: {
          id: crypto.randomUUID(),
          pages: [page],
          topic: body.topic,
          question: body.question,
          ...(note ? { note } : {}),
          status: "complete",
          engine: "forecast-v11",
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
            reviewed,
            reviewIssues: corrected.size + mismatches.length,
            reviewFixed: corrected.size > 0,
            answered: answer?.speaks ?? null,
          },
        },
        careNote,
    };
    });
  } catch (error) {
    console.error("[readings] Error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}