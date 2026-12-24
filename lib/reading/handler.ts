// FILE: lib/reading/handler.ts
import { NextRequest, NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { assessRisk, getSafeResponse, getCareNote } from "@/lib/crisisDetection";
import { buildVoiceCalibrationBlock } from "@/lib/signVoice";
import {
  type MembershipPlan,
  isMembershipPlan,
  getMembershipEntitlements,
} from "@/lib/paywallConfig";
import { getTopic } from "./topics";
import { runJxlReading, type JxlEngineBody } from "./jxlEngine";

// ═════════════════════════════════════════════════════════════════════════════
// READING HANDLER (jxl)
//
// Thin plumbing: auth, credits, crisis check, SignVoice calibration, engine call.
// The engine owns the reading end-to-end — prompt, topic lens, model call,
// date guard, section split, sources, page assembly. The handler does not
// check, sanitize, or reshape the engine's output.
// ═════════════════════════════════════════════════════════════════════════════

const CREDITS_PER_READING = 1;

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
  const paidMembershipPlan: MembershipPlan | null = membershipStatus === "active"
    ? (isMembershipPlan(metadata?.membershipPlan) ? metadata.membershipPlan : "plus_xl")
    : null;
  const manualMembershipPlan: MembershipPlan | null = manualMembership
    ? (isMembershipPlan(metadata?.manualMembershipPlan) ? metadata.manualMembershipPlan : "plus_xl")
    : null;
  const effectiveMembershipPlan = manualMembership ? manualMembershipPlan : paidMembershipPlan;
  const entitlements = effectiveMembershipPlan ? getMembershipEntitlements(effectiveMembershipPlan) : null;

  const credits = Number(metadata?.credits ?? 0);
  const jxlCredits = Number(metadata?.jxlCredits ?? 0);
  const membershipReadingsUsed = Number(metadata?.membershipReadingsUsed ?? 0);
  const membershipJxlUsed = Number(metadata?.membershipJxlUsed ?? 0);
  const readingAllowance = entitlements?.readingsPerMonth ?? null;
  const jxlAllowance = entitlements?.jxlPerMonth ?? null;

  const hasRegular = (effectiveMembershipPlan !== null && (readingAllowance === null || membershipReadingsUsed < readingAllowance)) || credits >= CREDITS_PER_READING;
  const hasJxl = (effectiveMembershipPlan !== null && (jxlAllowance === null || membershipJxlUsed < jxlAllowance)) || jxlCredits > 0;

  if (isAskAnything ? hasJxl : hasRegular) return null;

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

type ReadingBody = JxlEngineBody & {
  topic: string;
  note?: string | null;
  timeZone?: string | null;
};
const NOTE_MAX = 600;

export async function handleReading(request: NextRequest) {
  try {
    const body = (await request.json()) as ReadingBody;
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, NOTE_MAX) : "";

    if (!body || typeof body.question !== "string") {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    // Crisis check — must run before anything else.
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

    if (!body.topic || !body.tropical?.planets?.length || !body.profection?.timeLord) {
      return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
    }

    const denied = await accessDenied(body.topic === "ask-anything");
    if (denied) return denied;

    // Resolve the topic config (love, money, career, general→whatsComing, ask-anything).
    const topic = getTopic(body.topic);

    // Build the SignVoice calibration block from the reader's own signs.
    const voiceBlock = buildVoiceCalibrationBlock(
      topic.id,
      { planets: body.tropical.planets.map((p) => ({ name: p.name, sign: p.sign })) },
    );

    // For Ask Anything, their question is the lens. For topic readings, the topic is the lens
    // and their question (if any) is context.
    const question = topic.id === "ask-anything"
      ? body.question.trim()
      : (note || body.question.trim() || "");

    const page = await runJxlReading({
      body: { ...body, question },
      topic: topic.id,
      voiceBlock,
    });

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
            model: "gpt-5.6-sol",
            topic: topic.id,
            mode: page.sections.mode,
            predictions: page.sections.predictions.length,
            guidance: page.sections.guidance.length,
            sources: page.sources.length,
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