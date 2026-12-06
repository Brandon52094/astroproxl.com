import { generateOpenAIText } from "@/lib/ai/openai";
import { NextRequest, NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { assessRisk, getSafeResponse, getCareNote } from "@/lib/crisisDetection";
import { buildValidDateIndex, findUnsupportedMarkers } from "@/lib/validateReadingDates";
import {
  buildReadingPrompt,
  computeReadingEvidence,
  validateAndFilterAspects,
  type ReadingRequestBody,
  type ReadingPage,
} from "./engine";
import {
  validateReadingPage,
  stripUnsupportedDateMarkers,
  extractJsonObject,
  type ReadingCheck,
} from "./validateReading";
import { getTopic } from "./topics";
import {
  type MembershipPlan,
  isMembershipPlan,
  getMembershipEntitlements,
} from "@/lib/paywallConfig";

const CREDITS_PER_READING = 1;

const DEFAULT_SYSTEM =
  "You are AstroPro, a precision predictive astrologer. " +
  "Use the complete supplied astrology data holistically to answer the user's actual question. " +
  "Be direct, specific, predictive, concise, and personally relevant. " +
  "Translate the astrology into recognizable real-life developments rather than a technical report. " +
  "Follow the reading structure and output format supplied in the prompt.";

const RETRY_SYSTEM =
  "You are correcting specific problems in an existing AstroPro reading. " +
  "Use the PREVIOUS READING supplied in the correction prompt as the text to repair. " +
  "Fix ONLY the problems listed. Preserve the reading's interpretation, predictions, wording, specificity, and voice everywhere else. " +
  "Do not rewrite or reinterpret the astrology. " +
  "Output raw JSON only.";

function buildSystemPrompt(topicSystem?: string) {
  if (!topicSystem?.trim()) {
    return `${DEFAULT_SYSTEM} Output raw JSON only.`;
  }

  return DEFAULT_SYSTEM + " " + topicSystem.trim() + " Output raw JSON only.";
}

export async function handleReading(request: NextRequest) {
  try {
    const body = (await request.json()) as ReadingRequestBody;

    // ── VALIDATE REQUEST STRUCTURE ──
    if (!body || typeof body.question !== "string") {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    // ── CRISIS CHECK ──
    const risk = assessRisk(body.question);
    if (risk.action === "block_crisis" || risk.action === "block_emergency") {
      const safe = getSafeResponse(risk);
      return NextResponse.json({
        reading: {
          id: crypto.randomUUID(),
          pages: [
            {
              pageNumber: 1,
              title: safe.title,
              content: safe.answer + "\n\n" + safe.confirmation,
              sources: [],
            },
          ],
          topic: body?.topic ?? "general",
          question: body?.question ?? "",
          status: "complete",
          isSafeResponse: true,
          riskLevel: risk.level,
        },
      });
    }

    // ── VALIDATE REQUIRED FIELDS ──
    if (
      !body.topic ||
      !body.question.trim() ||
      !body.tropical ||
      !body.transits ||
      !body.profection
    ) {
      return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
    }

    const isAskAnything =
      body.topic === "ask-anything";

    // ── ELIGIBILITY CHECK ──

    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const client = await clerkClient();
    const user = await client.users.getUser(userId);
    const metadata = user.publicMetadata;

    // ── Resolve effective membership ─────────────────────────────────────────────

    const membershipStatus =
      metadata?.membershipStatus as string | undefined;

    const manualMembership =
      metadata?.manualMembership === true;

    const storedPaidPlan =
      metadata?.membershipPlan;

    const storedManualPlan =
      metadata?.manualMembershipPlan;

    const paidMembershipPlan: MembershipPlan | null =
      membershipStatus === "active"
        ? isMembershipPlan(storedPaidPlan)
          ? storedPaidPlan
          // Legacy paid membership was unlimited.
          : "plus_xl"
        : null;

    const manualMembershipPlan: MembershipPlan | null =
      manualMembership
        ? isMembershipPlan(storedManualPlan)
          ? storedManualPlan
          // Existing manually comped users retain full access.
          : "plus_xl"
        : null;

    const effectiveMembershipPlan: MembershipPlan | null =
      manualMembership
        ? manualMembershipPlan
        : paidMembershipPlan;

    const entitlements =
      effectiveMembershipPlan
        ? getMembershipEntitlements(effectiveMembershipPlan)
        : null;

    // ── Access allowance ─────────────────────────────────────────────────────────

    const credits =
      Number(metadata?.credits ?? 0);

    const jxlCredits =
      Number(metadata?.jxlCredits ?? 0);

    const membershipReadingsUsed =
      Number(metadata?.membershipReadingsUsed ?? 0);

    const membershipJxlUsed =
      Number(metadata?.membershipJxlUsed ?? 0);

    const readingAllowance =
      entitlements?.readingsPerMonth ?? null;

    const jxlAllowance =
      entitlements?.jxlPerMonth ?? null;

    // ── Regular Reading access ───────────────────────────────────────────────────

    const hasIncludedMembershipReading =
      effectiveMembershipPlan !== null &&
      (
        readingAllowance === null ||
        membershipReadingsUsed < readingAllowance
      );

    const hasPurchasedReadingCredit =
      credits >= CREDITS_PER_READING;

    const hasRegularReadingAccess =
      hasIncludedMembershipReading ||
      hasPurchasedReadingCredit;

    // ── Ask Anything / JXL access ────────────────────────────────────────────────

    const hasIncludedMembershipJxl =
      effectiveMembershipPlan !== null &&
      (
        jxlAllowance === null ||
        membershipJxlUsed < jxlAllowance
      );

    const hasPurchasedJxlCredit =
      jxlCredits > 0;

    const hasJxlAccess =
      hasIncludedMembershipJxl ||
      hasPurchasedJxlCredit;

    // ── Final access decision ────────────────────────────────────────────────────

    const hasReadingAccess =
      isAskAnything
        ? hasJxlAccess
        : hasRegularReadingAccess;

    if (!hasReadingAccess) {
      return NextResponse.json(
        {
          error: isAskAnything
            ? effectiveMembershipPlan === "plus"
              ? "You've used all 12 Astro Plus JXL sessions for this billing cycle. Purchase JXL access or upgrade to Astro Plus XL."
              : "You need JXL access to use Ask Anything."
            : effectiveMembershipPlan === "plus"
              ? "You've used all 16 Astro Plus readings for this billing cycle. Purchase a Reading or upgrade to Astro Plus XL."
              : "Insufficient credits. Purchase a Reading or subscribe.",

          code: isAskAnything
            ? "NO_JXL_ACCESS"
            : "NO_READING_ACCESS",
        },
        {
          status: 403,
        }
      );
    }

    // ── VALIDATE ASPECTS ──
    const validatedAspects = validateAndFilterAspects(body.transitAspects);

    // ── BUILD NORMALIZED REQUEST ──
    const readingBody: ReadingRequestBody = {
      ...body,
      transitAspects: validatedAspects,
    };

    // ── RESOLVE TOPIC ──
    const topic = getTopic(body.topic);

    // ── BUILD PROMPT & DATE INDEX ──
    // MEDIUM-tier distress: the full reading still happens; the engine is told
    // to deliver cautions steadily, and a care note is attached below it.
    const prompt = buildReadingPrompt(readingBody, topic, validatedAspects, {
      distress: risk.action === "support",
    });
    const { confidenceTier } = computeReadingEvidence(readingBody, topic, validatedAspects);
    const dateIndex = buildValidDateIndex(readingBody, validatedAspects);

    // ── DEBUG LOGGING ──
    console.log("[DEBUG] === DATE PROVENANCE INDEX ===");
    console.log(`[IDX] count=${dateIndex.dates.length}`);
    console.log(
      "[IDX] anchors:",
      dateIndex.dates.map((d) => ({
        date: d.raw,
        source: d.source,
      }))
    );
    console.log("[DEBUG] Transit aspects:", validatedAspects.length);
    console.log(
      "[DEBUG] Exact dated transit aspects:",
      validatedAspects
        .filter((a) => a.exactDate)
        .map((a) => ({
          transit: a.transitPlanet,
          aspect: a.aspectType,
          natal: a.natalPlanet,
          date: a.exactDate,
          applying: a.isApplying,
          orb: a.orbDegrees,
        }))
    );
    console.log(
      "[DEBUG] Exact angle dates:",
      readingBody.transitsToAngles
        ?.filter((a) => a.exactDate)
        .map((a) => ({
          transit: a.transitPlanet,
          angle: a.angle,
          aspect: a.aspectType,
          date: a.exactDate,
        })) ?? []
    );
    console.log("[DEBUG] Upcoming trigger:", readingBody.upcomingTrigger?.date ?? "none");
    console.log(
      "[DEBUG] Planetary stations with dates:",
      readingBody.planetaryStations?.filter((s) => s.stationDate).map((s) => s.stationDate) ?? []
    );
    console.log("[DEBUG] =============================");

    // ── GENERATE READING WITH GPT-5.6 LUNA ──
     let rawText: string;

    try {
      rawText = await generateOpenAIText({
        system: buildSystemPrompt(topic.system),
        prompt,
        // Fuller readings (~650-900 words) plus JSON + sources need headroom; reasoning
        // models also spend output tokens before writing. Truncation = parse failure.
        maxTokens: Math.max(topic.maxTokens ?? 0, 7000),
        // Off on purpose: every fact in a reading must come from the supplied
        // chart data. Web results can introduce outside "facts" and dates.
        webSearch: false,
      });
    } catch (error) {
      console.error("[readings] OpenAI Luna error:", error);
      return NextResponse.json(
        { error: "Failed to generate reading." },
        { status: 502 }
      );
    }

    // ── PARSE RESPONSE ──
    try {
      const parsed = JSON.parse(extractJsonObject(rawText)) as { pages: ReadingPage[] };

      if (!parsed.pages?.length) {
        return NextResponse.json({ error: "Invalid reading structure." }, { status: 422 });
      }

      const checkPages = (list: ReadingPage[]): ReadingCheck =>
        list
          .map((pg) => validateReadingPage(pg, { confidenceTier, promptText: prompt }))
          .reduce<ReadingCheck>((acc, c) => ({ hard: [...acc.hard, ...c.hard], soft: [...acc.soft, ...c.soft] }), {
            hard: [],
            soft: [],
          });

      let pages = parsed.pages;
      let unsupported = pages.flatMap((pg) => findUnsupportedMarkers(pg.content ?? "", dateIndex));
      let check = checkPages(pages);

      // ── ONE TARGETED CORRECTION: unsupported dates and/or broken product rules ──
      if (unsupported.length > 0 || check.hard.length > 0) {
        console.warn(
          `[readings] Correction needed — dates: ${unsupported.join(" | ") || "ok"} — rules: ${check.hard.join(" | ") || "ok"}`
        );

        const approvedDates =
          dateIndex.dates.length > 0
            ? dateIndex.dates.map((d) => `  - ${d.raw} [${d.source}]`).join("\n")
            : "  - NONE";

        const problems = [
          ...unsupported.map((d) => `- Unsupported date marker: ${d}. Replace it with an approved date that genuinely fits, or remove the marker. Do not move the prediction to fit a date.`),
          ...check.hard.map((h) => `- ${h}`),
        ].join("\n");

        const correctionMessage =
          prompt +
          "\n\n═══════════════════════════════════════════" +
          "\nCORRECTION — HARD RULE" +
          "\n═══════════════════════════════════════════" +
          "\nThe previous response broke these rules:" +
          "\n" + problems +
          "\n\nPREVIOUS READING TO CORRECT:" +
          "\n" + rawText +
          "\n\nThe ONLY approved date anchors are:" +
          "\n" + approvedDates +
          "\n\nCorrect the PREVIOUS READING above. Fix only the listed problems and the minimum surrounding text needed to keep it natural." +
          "\nPreserve the interpretation, predictions, structure, wording, specificity, and voice everywhere else." +
          "\nIf there are no approved dates, the corrected reading must contain no [[DATE: ...]] markers.";

        try {
          const retryText = await generateOpenAIText({
            system: RETRY_SYSTEM,
            prompt: correctionMessage,
            maxTokens: Math.max(topic.maxTokens ?? 0, 7000),
          });

          if (retryText) {
            const retryParsed = JSON.parse(extractJsonObject(retryText)) as { pages: ReadingPage[] };

            if (retryParsed.pages?.length) {
              const retryUnsupported = retryParsed.pages.flatMap((pg) =>
                findUnsupportedMarkers(pg.content ?? "", dateIndex)
              );
              const retryCheck = checkPages(retryParsed.pages);

              // Accept the correction only if it is strictly no worse on both counts.
              if (
                retryUnsupported.length <= unsupported.length &&
                retryCheck.hard.length <= check.hard.length &&
                retryUnsupported.length + retryCheck.hard.length < unsupported.length + check.hard.length
              ) {
                pages = retryParsed.pages;
                unsupported = retryUnsupported;
                check = retryCheck;
              }
            }
          }
        } catch (retryError) {
          console.error("[readings] Correction retry failed:", retryError);
        }
      }

      // ── FINAL DATE PROVENANCE CHECK ──
      // Salvage before failing: strip only the markers the validator flagged,
      // then RE-VALIDATE against the same index. We hard-fail only if stripping
      // did not actually clear the problem — one stubborn invented date no
      // longer sinks an otherwise-supported reading.
      if (unsupported.length > 0) {
        console.warn(
          `[readings] Stripping unsupported dates: ${unsupported.join(" | ")}`
        );

        pages = pages.map((pg) => ({
          ...pg,
          content: stripUnsupportedDateMarkers(pg.content ?? "", unsupported),
        }));

        const recheck = pages.flatMap((pg) =>
          findUnsupportedMarkers(pg.content ?? "", dateIndex)
        );

        if (recheck.length > 0) {
          console.error(
            `[readings] Date provenance FAILED after strip: ${recheck.join(" | ")}`
          );

          return NextResponse.json(
            { error: "Could not verify timing. Please try again." },
            { status: 422 }
          );
        }
      }

      // Remaining rule problems don't sink a paid reading, but they are logged
      // so prompt drift is visible.
      if (check.hard.length > 0) {
        console.error(`[readings] Delivered with unresolved rule issues: ${check.hard.join(" | ")}`);
      }
      if (check.soft.length > 0) {
        console.warn(`[readings] Quality notes: ${check.soft.join(" | ")}`);
      }

      // ── SUCCESS ──
      const careNote = getCareNote(risk);
      return NextResponse.json(
        {
          reading: {
            id: crypto.randomUUID(),
            pages,
            topic: body.topic,
            question: body.question,
            status: "complete",
            // Inside the reading so it is stored and shown with it.
            careNote,
          },
          careNote,
        },
        { status: 201 }
      );
    } catch (parseErr) {
      console.error("[readings] Parse error:", parseErr);

      return NextResponse.json(
        { error: "Failed to parse reading. Please try again." },
        { status: 422 }
      );
    }
  } catch (error) {
    console.error("[readings] Error:", error);

    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}