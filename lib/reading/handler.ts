// FILE: lib/reading/handler.ts
import { NextRequest, NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { assessRisk, getSafeResponse, getCareNote } from "@/lib/crisisDetection";
import {
  type MembershipPlan,
  isMembershipPlan,
  getMembershipEntitlements,
} from "@/lib/paywallConfig";
import {
  type ReadingRequestBody,
  type ForecastTopic,
  FORECAST_TOPICS,
  findForecastDays,
} from "./engine";
import { runJxlReading, jxlResultToReadingPage, type JxlAskBody, type JxlResult } from "./jxlEngine";

// ═════════════════════════════════════════════════════════════════════════════
// READING HANDLER (JXL)
//
// Every topic is written by the JXL engine:
//   engine.ts finds the days + convergence (Swiss Ephemeris)
//   → readingWindows.ts turns them into date ranges and picks the natal placements
//   → jxlEngine.ts writes the six sections, and checks their lengths and dates
//   → the results screen shows them (sections.layout "reading-v1").
// ═════════════════════════════════════════════════════════════════════════════

const CREDITS_PER_READING = 1;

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
      console.error("[readings] Ephemeris unavailable; cannot build the reading.");
      return NextResponse.json({ error: "We couldn't calculate your sky right now. Please try again." }, { status: 503 });
    }
    if (!window.days.length) {
      console.error(`[readings] No forecast days found (contacts=${window.contactsFound}).`);
      return NextResponse.json({ error: "Could not build your reading. Please try again." }, { status: 422 });
    }
    const daysMs = elapsed();

    // Ask Anything: the question is theirs. Preset topics: only the note is; body.question is the picker's text.
    const theirWords = (topic === "ask-anything" ? [body.question.trim(), note] : [note]).filter(Boolean).join("\n\n");

    let jxl: JxlResult;
    const tJxl = Date.now();
    try {
      jxl = await runJxlReading({
        ...(body as unknown as JxlAskBody),
        topic,
        question: theirWords,
        forecastWindow: window,
        distress: risk.action === "support",
      });
    } catch (error) {
      console.error(`[readings] JXL error after ${Date.now() - tJxl}ms:`, error);
      return NextResponse.json({ error: "Failed to generate reading." }, { status: 502 });
    }
    const page = jxlResultToReadingPage(jxl, topic);

    console.log(
      `[readings:timing] engine=jxl topic=${topic} windows=${jxl.windows.map((w) => w.label).join(",")} grade=${window.grade} ` +
        `daysMs=${daysMs} jxlMs=${Date.now() - tJxl} totalMs=${elapsed()} corrected=${jxl.corrected} issuesLeft=${jxl.issues.length}`
    );
    if (jxl.issues.length) console.warn(`[readings] Delivered with unresolved issues: ${jxl.issues.join(" | ")}`);
    const careNote = getCareNote(risk);
    return NextResponse.json(
      {
        reading: {
          id: crypto.randomUUID(),
          pages: [page],
          topic: body.topic,
          question: body.question,
          ...(note ? { note } : {}),
          status: "complete",
          engine: "jxl",
          careNote,
          checks: {
            model: "jxl",
            contactsFound: window.contactsFound,
            days: jxl.predictions.length,
            keyDays: jxl.predictions.length,
            highConfidence: jxl.windows.filter((w) => w.grade === "EVENT").length,
            evidenceGrade: window.grade,
            spine: window.spine ? `${window.spine.target} (${window.spine.count})` : null,
            corrected: jxl.corrected,
            issuesLeft: jxl.issues.length,
            datedWindows: jxl.windows.length,
            crossConfirmed: 0,
            moonTimed: 0,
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