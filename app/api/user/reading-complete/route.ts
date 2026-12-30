import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { logReadingCompleted } from "@/lib/analytics/readingAnalytics";
import {
  type MembershipPlan,
  isMembershipPlan,
  getMembershipEntitlements,
} from "@/lib/paywallConfig";
import { upgradeBalances, useOneReading } from "@/lib/credits";

export async function POST(request: Request) {
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    // ── Topic / mode ─────────────────────────────────────────────────────────

    const body = await request.json().catch(() => ({}));

    const topic =
      typeof body?.topic === "string"
        ? body.topic
        : "general";

    const readingId =
      typeof body?.readingId === "string" &&
      body.readingId.trim()
        ? body.readingId.trim()
        : null;

    const isAskAnything =
      topic === "ask-anything";

    const client = await clerkClient();
    const user = await client.users.getUser(userId);
    const metadata = user.publicMetadata;

    // ── Overall reading count ────────────────────────────────────────────────

    const current =
      Number(metadata?.readingsCompleted ?? 0);

    const next = current + 1;

    // ── Resolve effective membership ─────────────────────────────────────────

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
          : "plus_xl"
        : null;

    const manualMembershipPlan: MembershipPlan | null =
      manualMembership
        ? isMembershipPlan(storedManualPlan)
          ? storedManualPlan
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

    const hasMembershipAccess =
      effectiveMembershipPlan !== null;

    // ── Usage buckets ─────────────────────────────────────────────────────────

    const currentMembershipReadingsUsed =
      Number(metadata?.membershipReadingsUsed ?? 0);

    const currentMembershipJxlUsed =
      Number(metadata?.membershipJxlUsed ?? 0);

    const readingAllowance =
      entitlements?.readingsPerMonth ?? null;

    const jxlAllowance =
      entitlements?.jxlPerMonth ?? null;

    // ── Included membership allowance ────────────────────────────────────────

    const hasIncludedMemberReading =
      hasMembershipAccess &&
      (
        readingAllowance === null ||
        currentMembershipReadingsUsed < readingAllowance
      );

    const hasIncludedMemberJxl =
      hasMembershipAccess &&
      (
        jxlAllowance === null ||
        currentMembershipJxlUsed < jxlAllowance
      );

    // ── Purchased balances ────────────────────────────────────────────────────

    const balances = upgradeBalances(metadata);
    const currentCredits = balances.credits;
    const currentJxlCredits = balances.jxlCredits;

    // ── Decide which bucket this completion uses ─────────────────────────────

    const usesIncludedMembership =
      isAskAnything
        ? hasIncludedMemberJxl
        : hasIncludedMemberReading;

    const shouldSpendPurchasedCredit =
      !usesIncludedMembership;

    // A Reading by voice uses one Reading that has voice; any other Reading uses one without voice first.
    const spent = shouldSpendPurchasedCredit
      ? useOneReading(metadata, isAskAnything)
      : balances;

    if (!spent) {
      return NextResponse.json(
        {
          error: isAskAnything
            ? "No Reading with voice available to complete this one."
            : "No Reading credit available to complete this reading.",
        },
        {
          status: 403,
        }
      );
    }

    // ── New balances / usage ──────────────────────────────────────────────────

    const newMembershipReadingsUsed =
      !isAskAnything && hasIncludedMemberReading
        ? currentMembershipReadingsUsed + 1
        : currentMembershipReadingsUsed;

    const newMembershipJxlUsed =
      isAskAnything && hasIncludedMemberJxl
        ? currentMembershipJxlUsed + 1
        : currentMembershipJxlUsed;

    const newCredits = spent.credits;
    const newJxlCredits = spent.jxlCredits;

    await client.users.updateUserMetadata(userId, {
      publicMetadata: {
        ...metadata,
        readingsCompleted: next,
        firstReadingUsed: true,
        ...spent,
        membershipReadingsUsed: newMembershipReadingsUsed,
        membershipJxlUsed: newMembershipJxlUsed,
        freeRepliesRemaining: 0, // retired: Follow Ups are replyCredits
      },
    });

    // Analytics is observational and must never break accounting.
    if (readingId) {
      try {
        await logReadingCompleted({
          userId,
          readingId,
          topic,
          membershipPlan: effectiveMembershipPlan,
          usedMembershipAllowance: usesIncludedMembership,
          usedPurchasedCredit: shouldSpendPurchasedCredit,
        });
      } catch (analyticsError) {
        console.error(
          "[reading-complete] Analytics logging failed:",
          analyticsError
        );
      }
    }

    console.log(
      `[reading-complete] ${userId}` +
        ` — topic: ${topic}` +
        ` — readingsCompleted: ${current} → ${next}` +
        (effectiveMembershipPlan
          ? ` — plan: ${effectiveMembershipPlan}`
          : " — non-member") +
        (usesIncludedMembership
          ? isAskAnything
            ? ` — membership JXL (${currentMembershipJxlUsed} → ${newMembershipJxlUsed})`
            : ` — membership reading (${currentMembershipReadingsUsed} → ${newMembershipReadingsUsed})`
          : "") +
        (shouldSpendPurchasedCredit
          ? ` — used 1 Reading (${currentCredits} → ${newCredits}, with voice ${currentJxlCredits} → ${newJxlCredits})`
          : "")
    );

    return NextResponse.json({
      readingsCompleted: next,
      topic,
      isAskAnything,
      creditsRemaining: newCredits,
      jxlCreditsRemaining: newJxlCredits,
      membershipPlan: effectiveMembershipPlan,
      membershipReadingsUsed: newMembershipReadingsUsed,
      membershipJxlUsed: newMembershipJxlUsed,
      membershipReadingAllowance: readingAllowance,
      membershipJxlAllowance: jxlAllowance,
      usedMembershipAllowance: usesIncludedMembership,
      usedCredit: shouldSpendPurchasedCredit,
      usedJxlCredit:
        isAskAnything &&
        shouldSpendPurchasedCredit,
    });
  } catch (error) {
    console.error(
      "[reading-complete] Error:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Failed to record reading completion.",
      },
      {
        status: 500,
      }
    );
  }
}
