import { generateClaudeText, FAST_MODEL } from "@/lib/ai/claude";
import { addLunarPeaks } from "./lunarTiming";
import { auditReading, auditIssueLine, type AuditIssue } from "./auditReading";
import { NextRequest, NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { assessRisk, getSafeResponse, getCareNote } from "@/lib/crisisDetection";
import {
  buildIndexFromEvidence,
  findUnsupportedMarkers,
  findUnsupportedMonthMentions,
  findUnsupportedPlainDates,
  stripUnsupportedPlainDates,
} from "@/lib/validateReadingDates";
import { readerTodayUTC } from "./today";
import {
  buildReadingPrompt,
  computeReadingEvidence,
  validateAndFilterAspects,
  reconcileStationDirections,
  type ReadingRequestBody,
  type ReadingPage,
  type ReadingSections,
  buildAuditContext,
  windowDayStartUTC,
} from "./engine";
import {
  validateReadingPage,
  validateReadingSections,
  stripUnsupportedDateMarkers,
  extractJsonObject,
  type ReadingCheck,
} from "./validateReading";
import {
  normalizeSections,
  collectMarkerText,
  stripUnsupportedFromSections,
  sectionsToLegacyContent,
} from "./readingSections";
import { getTopic } from "./topics";
import {
  type MembershipPlan,
  isMembershipPlan,
  getMembershipEntitlements,
} from "@/lib/paywallConfig";

const CREDITS_PER_READING = 1;

// ── TIME BUDGET ──
// Readers start to feel impatient around 54 seconds. The preparing screen holds
// a 45-second minimum; the server aims to be done by ~50s, spending the time on
// real checks (second-astrologer review, one combined correction pass).
const READING_TARGET_MS = 50_000;
/** Review only runs if at least this much budget is left for it. */
const AUDIT_MIN_MS = 4_000;
const AUDIT_MAX_MS = 14_000;
/** Review-only fixes (no rule broken) run only if the correction can still land near the target. */
const REVIEW_FIX_CUTOFF_MS = 40_000;
const CORRECTION_TIMEOUT_MS = 25_000;

const DEFAULT_SYSTEM =
  "You are AstroPro, a precision predictive astrologer giving one person direct, unfiltered predictions from their own chart and the current sky. " +
  "Answer the question they actually asked, first. " +
  "Every prediction is a specific real-life event on an approved date, and you name the planetary contact driving it in plain words (e.g. 'Venus trine your natal Jupiter'). " +
  "State outcomes plainly. No hedging, no therapy-style reflection, no padding, no horoscope clichés. Do not soften difficult predictions, and do not inflate easy ones. " +
  "Use only the supplied chart data and approved dates; never invent a contact, an event the data does not support, or a date. " +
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

    // ── TIMING ──
    const tEvidence = Date.now();

    // ── VALIDATE ASPECTS ──
    const validatedAspects = validateAndFilterAspects(body.transitAspects);

    // ── BUILD NORMALIZED REQUEST ──
    // Station labels are cross-checked against current motion: a planet moving
    // direct now can only station retrograde next. Wrong labels are corrected.
    const { stations: checkedStations, corrections: stationCorrections } = reconcileStationDirections(body);
    for (const c of stationCorrections) console.warn(`[readings] Station direction: ${c}`);
    const readingBody: ReadingRequestBody = {
      ...body,
      transitAspects: validatedAspects,
      planetaryStations: checkedStations,
    };

    // ── RESOLVE TOPIC ──
    const topic = getTopic(body.topic);

    // ── BUILD PROMPT & DATE INDEX ──
    // MEDIUM-tier distress: the full reading still happens; the engine is told
    // to deliver cautions steadily, and a care note is attached below it.
    // Evidence is computed ONCE and handed to the prompt builder, so the prompt,
    // the date index and the validator all use the same dates and the same "now".
    const now = new Date();
    const evidence = computeReadingEvidence(readingBody, topic, validatedAspects, now);
    // Moon timing: narrows each approved date to a time of day (never adds a date).
    const lunarTimed = addLunarPeaks(evidence.datedWindows, readingBody, (d) => windowDayStartUTC(d, now), now);
    const confirmedDates = evidence.datedWindows.filter((w) => w.confirmations.length > 0).length;
    console.log(`[checks] dates=${evidence.datedWindows.length} crossConfirmed=${confirmedDates} moonTimed=${lunarTimed}`);
    const prompt = buildReadingPrompt(readingBody, topic, validatedAspects, {
      distress: risk.action === "support",
      evidence,
      now,
    });
    const { confidenceTier } = evidence;
    // Used by the validator to stop an all-caution dates card when better dates exist.
    const poolHasOpportunity = evidence.datedWindows.some((w) => w.lean !== "caution-leaning");
    // ONE approved list: exactly the dates the engine offered the model.
    const dateIndex = buildIndexFromEvidence(evidence.datedWindows);
    const readerMonth = new Date(readerTodayUTC(readingBody.timeZone)).getUTCMonth() + 1;
    const evidenceMs = Date.now() - tEvidence;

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
    // Raw, as the chart calculator sent them, so a mislabelled direction
    // (retrograde tagged "direct") or a missing angle name is visible.
    console.log(
      "[DEBUG] Planetary stations (raw):",
      JSON.stringify(readingBody.planetaryStations ?? [])
    );
    console.log(
      "[DEBUG] Dated windows:",
      evidence.datedWindows.map((w) => `${w.date} [${w.kind}/${w.lean}/${w.strength}] ${w.trigger}`)
    );
    // One-line health check of what arrived, so a dropped channel is obvious.
    console.log(
      `[DEBUG] Payload: aspects=${body.transitAspects?.length ?? 0} angles=${body.transitsToAngles?.length ?? 0} ` +
        `stations=${body.planetaryStations?.length ?? 0} trigger=${body.upcomingTrigger?.date ?? "none"} ` +
        `context=${body.context?.status ?? "none"} timeZone=${body.timeZone ?? "none"} stationFixes=${stationCorrections.length}`
    );
    console.log("[DEBUG] =============================");

    // ── GENERATE READING WITH CLAUDE ──
    let rawText: string;
    const tClaude = Date.now();
    let claudeMs = 0;

    try {
      rawText = await generateClaudeText({
        system: buildSystemPrompt(topic.system),
        prompt,
        // Fuller readings (~650-900 words) plus JSON + sources need headroom; reasoning
        // models also spend output tokens before writing. Truncation = parse failure.
        maxTokens: Math.max(topic.maxTokens ?? 0, 7000),
        // Off on purpose: every fact in a reading must come from the supplied
        // chart data. Web results can introduce outside "facts" and dates.
        webSearch: false,
      });
      claudeMs = Date.now() - tClaude;
    } catch (error) {
      console.error(`[readings] Claude error after ${Date.now() - tClaude}ms:`, error);
      return NextResponse.json(
        { error: "Failed to generate reading." },
        { status: 502 }
      );
    }

    // ── PARSE + CHECK RESPONSE ──
    let validateMs = 0;
    let retryMs = 0;
    let auditMs = 0;
    let auditIssues: AuditIssue[] = [];
    let auditFixed = false;
    const elapsed = () => Date.now() - tEvidence;
    const status: string[] = [];
    // One summary line per reading, whatever the outcome.
    const logTiming = (outcome: string) =>
      console.log(
        `[readings:timing] topic=${body.topic} tier=${confidenceTier} dates=${dateIndex.dates.length} ` +
          `evidenceMs=${evidenceMs} claudeMs=${claudeMs} validateMs=${validateMs} retryMs=${retryMs} ` +
          `auditMs=${auditMs} auditIssues=${auditIssues.length} totalMs=${elapsed()} status=${status.join("+") || outcome}`
      );
    try {
      type Evaluated = {
        page: ReadingPage;
        sections: ReadingSections | null;
        unsupported: string[];
        check: ReadingCheck;
      };

      // Reads one model reply into a page, finds unsupported dates across every
      // field, and runs the v2 checks (or the legacy text checks if the model
      // ignored the sections format).
      const evaluate = (text: string): Evaluated | null => {
        const parsed = JSON.parse(extractJsonObject(text)) as {
          pages?: Array<Partial<ReadingPage> & { sections?: unknown }>;
        };
        const raw = parsed.pages?.[0];
        if (!raw) return null;

        const sources = Array.isArray(raw.sources) ? raw.sources : [];
        const sections = normalizeSections(raw.sections);

        if (sections) {
          const text = collectMarkerText(sections);
          const check = validateReadingSections(sections, sources, { confidenceTier, promptText: prompt, poolHasOpportunity });
          // Dates written in plain words (e.g. in the recap) must be approved too.
          // Scan every written field directly, so no field can be missed.
          const allProse = [
            sections.focus, sections.glimpse, sections.unfolds, sections.signs, sections.favor,
            sections.moves, sections.caution, sections.habit, sections.bottomLine, sections.finale,
            sections.followupQuestion, ...sections.dates.map((d) => d.label),
          ].filter((v): v is string => typeof v === "string").join("\n");
          for (const d of findUnsupportedPlainDates(allProse, dateIndex)) {
            check.hard.push(`The date "${d}" is written out but is not an approved date. Use an approved date or remove it.`);
          }
          // A bare month ("builds toward February") is a timing claim too.
          for (const m of findUnsupportedMonthMentions(allProse, dateIndex, readerMonth)) {
            check.hard.push(`The reading points to ${m}, but no approved date falls in ${m}. Remove the month or tie it to an approved date.`);
          }
          return {
            page: { pageNumber: 1, title: sections.focus || "Your Reading", content: "", sections, sources },
            sections,
            unsupported: [...new Set(findUnsupportedMarkers(text, dateIndex))],
            check,
          };
        }

        const content = typeof raw.content === "string" ? raw.content : "";
        if (!content.trim()) return null;
        const legacyPage: ReadingPage = { pageNumber: 1, title: raw.title || "Your Reading", content, sources };
        const legacyCheck = validateReadingPage(legacyPage, { confidenceTier, promptText: prompt });
        return {
          page: legacyPage,
          sections: null,
          unsupported: [...new Set(findUnsupportedMarkers(content, dateIndex))],
          check: {
            hard: ["Return the reading in the required \"sections\" JSON format.", ...legacyCheck.hard],
            soft: legacyCheck.soft,
          },
        };
      };

      const tValidate = Date.now();
      let result = evaluate(rawText);
      validateMs = Date.now() - tValidate;
      if (!result) {
        logTiming("invalid-structure");
        return NextResponse.json({ error: "Invalid reading structure." }, { status: 422 });
      }

      // ── SECOND ASTROLOGER: review the meaning against the evidence ──
      const auditBudget = Math.min(AUDIT_MAX_MS, READING_TARGET_MS - elapsed() - 2_000);
      if (result.sections && auditBudget >= AUDIT_MIN_MS) {
        const audit = await auditReading({
          question: body.question,
          sections: result.sections,
          sources: result.page.sources,
          evidenceContext: buildAuditContext(readingBody, evidence),
          timeoutMs: auditBudget,
        });
        auditMs = audit.ms;
        auditIssues = audit.issues;
        status.push(audit.ok ? "audited" : "audit-skipped");
        if (auditIssues.length) {
          console.warn(`[readings] Review found: ${auditIssues.map((i) => `[${i.severity}] ${i.field}: ${i.problem}`).join(" | ")}`);
        }
      } else {
        status.push("audit-no-time");
      }
      const reviewFixes = auditIssues.filter((i) => i.severity === "high");
      const ruleProblems = result.unsupported.length > 0 || result.check.hard.length > 0;
      const runReviewFix = reviewFixes.length > 0 && (ruleProblems || elapsed() < REVIEW_FIX_CUTOFF_MS);

      // ── ONE TARGETED CORRECTION: unsupported dates, broken rules and review findings, together ──
      if (ruleProblems || runReviewFix) {
        console.warn(
          `[readings] Correction needed — dates: ${result.unsupported.join(" | ") || "ok"} — rules: ${result.check.hard.join(" | ") || "ok"} — review: ${runReviewFix ? reviewFixes.length : 0}`
        );

        const approvedDates =
          dateIndex.dates.length > 0
            ? dateIndex.dates.map((d) => `  - ${d.raw} [${d.source}]`).join("\n")
            : "  - NONE";

        const problems = [
          ...result.unsupported.map(
            (d) =>
              `- Unsupported date: ${d}. Replace it with an approved date that genuinely fits, or remove it (from the text and from "dates"). Do not move the prediction to fit a date.`
          ),
          ...result.check.hard.map((h) => `- ${h}`),
          ...(runReviewFix ? reviewFixes.map(auditIssueLine) : []),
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
          "\nPreserve the interpretation, predictions, wording, specificity, and voice everywhere else." +
          "\nReturn the full reading in the required sections JSON format." +
          "\nIf there are no approved dates, the corrected reading must contain no [[DATE: ...]] markers and an empty dates list.";

        const tRetry = Date.now();
        try {
          // Targeted edits, so the fast model does them: seconds, not half a minute.
          const retryText = await generateClaudeText({
            system: RETRY_SYSTEM,
            prompt: correctionMessage,
            maxTokens: Math.max(topic.maxTokens ?? 0, 7000),
            model: FAST_MODEL,
            effort: null,
            timeoutMs: CORRECTION_TIMEOUT_MS,
          });

          const retry = retryText ? evaluate(retryText) : null;
          const before = result.unsupported.length + result.check.hard.length;
          const after = retry ? retry.unsupported.length + retry.check.hard.length : Infinity;
          // Accept only if no check got worse, AND it either fixed a rule problem
          // or (review-only) came back fully clean. The review's own findings
          // can't be re-measured by code, so a clean pass is the bar.
          if (
            retry &&
            retry.unsupported.length <= result.unsupported.length &&
            retry.check.hard.length <= result.check.hard.length &&
            (after < before || (runReviewFix && after === 0))
          ) {
            result = retry;
            auditFixed = runReviewFix;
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

      // ── FINAL DATE PROVENANCE CHECK ──
      // Salvage before failing: strip only the dates the validator flagged, then
      // re-validate against the same index.
      let { page } = result;
      if (result.unsupported.length > 0) {
        console.warn(`[readings] Stripping unsupported dates: ${result.unsupported.join(" | ")}`);
        status.push("stripped");
        const bad = result.unsupported;

        if (result.sections) {
          const isSupported = (date: string) => findUnsupportedMarkers(`[[DATE: ${date}]]`, dateIndex).length === 0;
          const cleaned = stripUnsupportedFromSections(result.sections, bad, isSupported);
          page = { ...page, sections: cleaned };
        } else {
          page = { ...page, content: stripUnsupportedDateMarkers(page.content, bad) };
        }

        const recheck = page.sections
          ? findUnsupportedMarkers(collectMarkerText(page.sections), dateIndex)
          : findUnsupportedMarkers(page.content, dateIndex);
        if (recheck.length > 0) {
          console.error(`[readings] Date provenance FAILED after strip: ${recheck.join(" | ")}`);
          status.push("failed-dates");
          logTiming("failed-dates");
          return NextResponse.json({ error: "Could not verify timing. Please try again." }, { status: 422 });
        }
      }

      // Plain-written dates ("by December 2") that still aren't approved after the
      // correction are removed, not just logged.
      if (page.sections) {
        const sec = page.sections;
        const fix = (v: string) => stripUnsupportedPlainDates(v, dateIndex);
        const cleaned: ReadingSections = {
          ...sec,
          focus: fix(sec.focus), glimpse: fix(sec.glimpse), unfolds: fix(sec.unfolds), signs: fix(sec.signs),
          favor: fix(sec.favor), moves: fix(sec.moves), caution: sec.caution === null ? null : fix(sec.caution),
          habit: fix(sec.habit), bottomLine: fix(sec.bottomLine), finale: fix(sec.finale),
          followupQuestion: fix(sec.followupQuestion),
          dates: sec.dates.map((d) => ({ ...d, label: fix(d.label) })),
        };
        if (JSON.stringify(cleaned) !== JSON.stringify(sec)) {
          console.warn("[readings] Stripped unsupported plain-written dates.");
          status.push("stripped-plain");
          page = { ...page, sections: cleaned };
        }
      } else if (page.content) {
        const cleaned = stripUnsupportedPlainDates(page.content, dateIndex);
        if (cleaned !== page.content) {
          status.push("stripped-plain");
          page = { ...page, content: cleaned };
        }
      }

      // The plain-text version keeps the current results page, saved readings,
      // downloads and follow-ups working with v2 readings.
      if (page.sections) {
        page = { ...page, title: page.sections.focus || page.title, content: sectionsToLegacyContent(page.sections) };
      }

      // Remaining rule problems don't sink a paid reading, but they are logged.
      if (result.check.hard.length > 0) {
        console.error(`[readings] Delivered with unresolved rule issues: ${result.check.hard.join(" | ")}`);
      }
      if (result.check.soft.length > 0) {
        console.warn(`[readings] Quality notes: ${result.check.soft.join(" | ")}`);
      }

      // ── SUCCESS ──
      logTiming("pass");
      const careNote = getCareNote(risk);
      return NextResponse.json(
        {
          reading: {
            id: crypto.randomUUID(),
            pages: [page],
            topic: body.topic,
            question: body.question,
            status: "complete",
            // Inside the reading so it is stored and shown with it.
            careNote,
            // What the preparation actually did (for the preparing/results screens and analytics).
            checks: {
              datedWindows: evidence.datedWindows.length,
              crossConfirmed: confirmedDates,
              moonTimed: lunarTimed,
              reviewed: auditMs > 0,
              reviewIssues: auditIssues.length,
              reviewFixed: auditFixed,
            },
          },
          careNote,
        },
        { status: 201 }
      );
    } catch (parseErr) {
      console.error("[readings] Parse error:", parseErr);
      status.push("parse-error");
      logTiming("parse-error");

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