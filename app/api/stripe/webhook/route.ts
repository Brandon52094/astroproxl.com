import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { trackServerPurchase } from "@/lib/tiktokEvents";
import { recordRedemption, REFERRAL_REWARD_CREDITS } from "@/lib/referrals";
import { db } from "@/lib/db";
import { stripeFulfillments, founderMemberships } from "@/lib/db/schema";
import { addToBalances, type Grant } from "@/lib/credits";
import {
  type MembershipStatus,
  type MembershipPlan,
  isMembershipPlan,
} from "@/lib/paywallConfig";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

/* ─────────────────────────────────────────────
   Referral reward
   Buyer gets the referral discount at checkout.
   Referrer gets 1 free regular Reading here.
───────────────────────────────────────────── */

async function processReferralReward(
  session: Stripe.Checkout.Session,
  client: Awaited<ReturnType<typeof clerkClient>>
) {
  const codeId = session.metadata?.referralCodeId;
  const ownerUserId = session.metadata?.referralOwnerUserId;
  const referredUserId = session.metadata?.userId;

  if (!codeId || !ownerUserId || !referredUserId) return;

  const isNewRedemption = await recordRedemption({
    codeId,
    referredUserId,
    stripeSessionId: session.id,
    rewardCreditsGranted: REFERRAL_REWARD_CREDITS,
  });

  if (!isNewRedemption) {
    console.log(
      `[webhook] referral — session ${session.id} already redeemed, skipping reward.`
    );
    return;
  }

  try {
    const owner = await client.users.getUser(ownerUserId);
    await client.users.updateUserMetadata(ownerUserId, {
      publicMetadata: { ...addToBalances(owner.publicMetadata, { readings: REFERRAL_REWARD_CREDITS }) },
    });

    console.log(
      `[webhook] referral — granted ${REFERRAL_REWARD_CREDITS} reading credit(s) ` +
        `to referrer ${ownerUserId} for referring ${referredUserId}`
    );
  } catch (err) {
    console.error(
      "[webhook] CRITICAL — referral redemption recorded but reward grant failed.",
      {
        ownerUserId,
        referredUserId,
        sessionId: session.id,
        error: String(err),
      }
    );
  }
}

/* ─────────────────────────────────────────────
   General Stripe fulfillment idempotency
   Prevents a retried Checkout Session / invoice
   from granting the same purchase twice.
───────────────────────────────────────────── */

async function claimFulfillment(args: {
  stripeObjectId: string;
  eventType: string;
  userId?: string | null;
}): Promise<boolean> {
  const inserted = await db
    .insert(stripeFulfillments)
    .values({
      stripeObjectId: args.stripeObjectId,
      eventType: args.eventType,
      userId: args.userId ?? null,
    })
    .onConflictDoNothing({
      target: stripeFulfillments.stripeObjectId,
    })
    .returning({ id: stripeFulfillments.id });

  return inserted.length > 0;
}

async function releaseFulfillment(stripeObjectId: string) {
  await db
    .delete(stripeFulfillments)
    .where(eq(stripeFulfillments.stripeObjectId, stripeObjectId));
}

/* ─────────────────────────────────────────────
   First Founders Offer
   A founder keeps the rate only while the subscription stays active. When it ends, the founder row is
   closed and publicMetadata.isFounder goes false. founderOffer stays "claimed", so the offer can never be
   shown or claimed again; coming back means the regular price.
───────────────────────────────────────────── */

function isFounderSubscription(subscription: Stripe.Subscription): boolean {
  return subscription.metadata?.founder === "true";
}

async function closeFounderMembership(userId: string) {
  await db
    .update(founderMemberships)
    .set({ endedAt: new Date() })
    .where(eq(founderMemberships.userId, userId));
}

/* ─────────────────────────────────────────────
   Normalize Stripe's detailed status into the
   3 membership states AstroProXL actually uses.
───────────────────────────────────────────── */

function normalizeMembershipStatus(
  subscription: Stripe.Subscription
): MembershipStatus {
  if (
    subscription.status === "active" ||
    subscription.status === "trialing"
  ) {
    return "active";
  }

  if (subscription.status === "canceled") {
    return "canceled";
  }

  // past_due, unpaid, incomplete, incomplete_expired, paused, etc.
  // are intentionally collapsed into the app's simple "paused" state.
  return "paused";
}

async function syncSubscriptionState(subscription: Stripe.Subscription) {
  const userId = subscription.metadata?.userId;

  if (!userId) {
    console.error(
      "[webhook] subscription sync — no userId on Stripe subscription",
      subscription.id
    );
    return;
  }

  const membershipStatus = normalizeMembershipStatus(subscription);

  const rawMembershipPlan =
    subscription.metadata?.membershipPlan;

  const membershipPlan: MembershipPlan | undefined =
    isMembershipPlan(rawMembershipPlan)
      ? rawMembershipPlan
      : undefined;

  const client = await clerkClient();
  const user = await client.users.getUser(userId);

  // Preserve the existing Clerk plan when Stripe has no valid new plan.
  // Protects legacy subscriptions from being overwritten with undefined.
  const existingMembershipPlan: MembershipPlan | undefined =
    isMembershipPlan(user.publicMetadata?.membershipPlan)
      ? (user.publicMetadata.membershipPlan as MembershipPlan)
      : undefined;

  const resolvedMembershipPlan =
    membershipPlan ?? existingMembershipPlan;

  await client.users.updateUserMetadata(userId, {
    publicMetadata: {
      ...user.publicMetadata,

      membershipStatus,
      isSubscribed: membershipStatus === "active",

      membershipPlan: resolvedMembershipPlan,

      subscriptionId:
        membershipStatus === "canceled"
          ? undefined
          : subscription.id,

      // Retired tier system.
      subscriptionTier: undefined,

      ...(membershipStatus === "canceled"
        ? {
            subscriptionCancelledAt:
              new Date().toISOString(),
          }
        : {}),

      ...(membershipStatus === "canceled" && isFounderSubscription(subscription)
        ? {
            isFounder: false,
            founderEndedAt: new Date().toISOString(),
          }
        : {}),
    },
  });

  if (membershipStatus === "canceled" && isFounderSubscription(subscription)) {
    await closeFounderMembership(userId);
  }

  console.log(
    `[webhook] subscription sync — ${userId}: ${membershipStatus}` +
      (resolvedMembershipPlan
        ? ` (${resolvedMembershipPlan})`
        : "")
  );
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "No signature" }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err) {
    console.error("[webhook] Signature verification failed:", err);

    return NextResponse.json(
      { error: "Invalid signature" },
      { status: 400 }
    );
  }

  console.log("[webhook] event type:", event.type);

  /* ═══════════════════════════════════════════
     CHECKOUT COMPLETE
  ═══════════════════════════════════════════ */

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;

    const userId = session.metadata?.userId;

    const mode = session.metadata?.mode as
      | "pack"
      | "one_time"
      | "subscription"
      | "jxl_session"
      | "followup"
      | "reply_pack"
      | "bundle_pack"
      | "cart"
      | undefined;

    if (!userId || !mode) {
      console.error("[webhook] Missing userId or mode in metadata");

      return NextResponse.json(
        { error: "Missing metadata" },
        { status: 400 }
      );
    }

    const claimed = await claimFulfillment({
      stripeObjectId: session.id,
      eventType: event.type,
      userId,
    });

    if (!claimed) {
      console.log(
        `[webhook] checkout — ${session.id} already fulfilled, skipping.`
      );

      return NextResponse.json({ received: true });
    }

    try {
      const client = await clerkClient();
      const user = await client.users.getUser(userId);
      const meta = user.publicMetadata;
      const userEmail = user.emailAddresses[0]?.emailAddress;

      /** The person's balances with this purchase added. */
      const add = (grant: Grant) => addToBalances(meta, grant);

      await trackServerPurchase({
        email: userEmail,
        amountCents: session.amount_total ?? 0,
        currency: (session.currency ?? "usd").toUpperCase(),
        eventId: session.id,
        platform: "pwa",
      });

      /* ── Readings, from the Credits page ── */

      if (mode === "pack") {
        const m = session.metadata ?? {};
        const grant: Grant = {
          readings: Number(m.grantReadings ?? 0),
          voice: Number(m.grantVoice ?? 0),
          followUps: Number(m.grantFollowUps ?? 0),
          memberDays: Number(m.grantMemberDays ?? 0),
        };
        if (!((grant.readings ?? 0) >= 1)) throw new Error("Pack checkout completed without any Readings to grant.");

        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...add(grant),
            firstReadingUsed: true,
            firstPaidReadingUsed: true,
            lastPurchaseAt: new Date().toISOString(),
            lastPackReadings: grant.readings,
          },
        });

        console.log(
          `[webhook] pack — ${userId}: +${grant.readings} Reading(s), voice ${grant.voice}, ` +
            `Follow Ups ${grant.followUps}, Members days ${grant.memberDays}`
        );

      /* ── One regular Reading ── */

      } else if (mode === "one_time") {
        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...meta,
            ...add({ readings: 1 }),
            firstReadingUsed: true,
            firstPaidReadingUsed: true,
            lastPurchaseAt: new Date().toISOString(),
          },
        });

        console.log(
          `[webhook] one_time — +1 reading credit to ${userId}`
        );

      /* ── Membership started ── */

      } else if (mode === "subscription") {
        const stripeSubscriptionId = session.subscription as string | null;

        if (!stripeSubscriptionId) {
          throw new Error(
            "Subscription checkout completed without a subscription ID."
          );
        }

        const rawMembershipPlan =
          session.metadata?.membershipPlan;

        if (!isMembershipPlan(rawMembershipPlan)) {
          throw new Error(
            `Subscription checkout completed with invalid membershipPlan: ${rawMembershipPlan}`
          );
        }

        const membershipPlan: MembershipPlan =
          rawMembershipPlan;

        const isFounder = session.metadata?.founder === "true";
        const founderPriceCents = Number(session.metadata?.founderPriceCents ?? 0);
        const founderTier = session.metadata?.founderTier === "last_chance" ? "last_chance" : "founder";

        if (isFounder) {
          // One row per founder; a retried webhook is a no-op.
          await db
            .insert(founderMemberships)
            .values({
              userId,
              stripeSubscriptionId,
              stripeSessionId: session.id,
              priceCents: founderPriceCents,
              tier: founderTier,
            })
            .onConflictDoNothing({ target: founderMemberships.userId });
        }

        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...meta,

            ...(isFounder
              ? {
                  founderOffer: "claimed",
                  isFounder: true,
                  founderPriceCents,
                  founderTier,
                  founderSince: new Date().toISOString(),
                }
              : {}),

            membershipStatus: "active",
            isSubscribed: true,

            membershipPlan,

            subscriptionId: stripeSubscriptionId,

            // New billing-cycle usage starts at zero.
            membershipReadingsUsed: 0,
            membershipJxlUsed: 0,

            // Retired tier field.
            subscriptionTier: undefined,

            subscriptionStartedAt:
              (meta?.subscriptionStartedAt as string | undefined) ??
              new Date().toISOString(),

            lastPurchaseAt: new Date().toISOString(),

            // Downloads are free for everyone, but preserve compatibility.
            downloadUnlocked: true,
          },
        });

        console.log(
          `[webhook] subscription — active ${membershipPlan} membership for ${userId}` +
            (isFounder ? ` (founders rate ${founderPriceCents}¢)` : "")
        );

      /* ── One JXL ── */

      } else if (mode === "jxl_session") {
        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...meta,
            ...add({ readings: 1, voice: 1 }),
            firstJxlUsed: true,
            lastPurchaseAt: new Date().toISOString(),
          },
        });

        console.log(
          `[webhook] jxl_session — +1 JXL credit to ${userId}`
        );

      /* ── Universal reply credits ── */

      } else if (mode === "reply_pack") {
        const grant = Math.max(
          0,
          Number(session.metadata?.replyCredits ?? 0)
        );

        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...meta,
            ...add({ followUps: grant }),
            lastPurchaseAt: new Date().toISOString(),
          },
        });

        console.log(
          `[webhook] reply_pack — +${grant} universal reply credits to ${userId}`
        );

      /* ── Legacy bundle compatibility ── */

      } else if (mode === "bundle_pack") {
        const creditsToGrant = Math.max(
          0,
          Number(session.metadata?.credits ?? 0)
        );

        const jxlToGrant = Math.max(
          0,
          Number(session.metadata?.jxlCredits ?? 0)
        );

        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...meta,
            ...add({ readings: creditsToGrant + jxlToGrant, voice: jxlToGrant }),
            lastPurchaseAt: new Date().toISOString(),
          },
        });

        console.log(
          `[webhook] bundle_pack — granted ${creditsToGrant} readings + ` +
            `${jxlToGrant} JXL to ${userId}`
        );

      /* ── Credits-panel cart ── */

      } else if (mode === "cart") {
        const readingGrant = Math.max(
          0,
          Number(session.metadata?.grantCredits ?? 0)
        );

        const jxlGrant = Math.max(
          0,
          Number(session.metadata?.grantJxlCredits ?? 0)
        );

        const replyGrant = Math.max(
          0,
          Number(session.metadata?.grantReplyCredits ?? 0)
        );

        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...meta,

            ...add({ readings: readingGrant + jxlGrant, voice: jxlGrant, followUps: replyGrant }),

            ...(readingGrant > 0
              ? {
                  firstReadingUsed: true,
                  firstPaidReadingUsed: true,
                }
              : {}),

            ...(jxlGrant > 0
              ? {
                  firstJxlUsed: true,
                }
              : {}),

            lastPurchaseAt: new Date().toISOString(),
          },
        });

        console.log(
          `[webhook] cart — ${userId}: ` +
            `+${readingGrant} reading(s), ` +
            `+${jxlGrant} JXL, ` +
            `+${replyGrant} universal reply/replies`
        );

      /* ── Legacy followup fallback ── */

      } else if (mode === "followup") {
        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...meta,
            ...add({ followUps: 1 }),
            lastPurchaseAt: new Date().toISOString(),
          },
        });

        console.log(
          `[webhook] followup — +1 universal reply credit to ${userId}`
        );
      }

      await processReferralReward(session, client);

    } catch (err) {
      // Remove the claim so Stripe's retry can attempt fulfillment again.
      try {
        await releaseFulfillment(session.id);
      } catch (releaseError) {
        console.error(
          "[webhook] CRITICAL — could not release failed fulfillment claim.",
          {
            sessionId: session.id,
            error: String(releaseError),
          }
        );
      }

      console.error(
        "[webhook] CRITICAL — Stripe charged but fulfillment failed.",
        {
          userId,
          mode,
          sessionId: session.id,
          amount: session.amount_total,
          error: String(err),
          timestamp: new Date().toISOString(),
        }
      );

      return NextResponse.json(
        { error: "Failed to update user" },
        { status: 500 }
      );
    }
  }

  /* ═══════════════════════════════════════════
     SUCCESSFUL SUBSCRIPTION INVOICE
     Successful recurring subscription invoice.
     Reset monthly membership usage for the new billing cycle.
     Purchased credits remain untouched.
  ═══════════════════════════════════════════ */

  if (event.type === "invoice.payment_succeeded") {
    const invoice = event.data.object as Stripe.Invoice;

    // Where the subscription is named depends on the Stripe API version: on the invoice, or under its parent.
    const named = invoice as unknown as {
      subscription?: string | { id: string } | null;
      parent?: { subscription_details?: { subscription?: string | { id: string } | null } | null } | null;
    };
    const subRef = named.subscription ?? named.parent?.subscription_details?.subscription;
    const subId = typeof subRef === "string" ? subRef : subRef?.id;

    if (!subId) {
      return NextResponse.json({ received: true });
    }

    // The initial subscription was already activated by checkout.session.completed.
    if (invoice.billing_reason === "subscription_create") {
      console.log(
        "[webhook] invoice — first subscription invoice, skipping duplicate activation."
      );

      return NextResponse.json({ received: true });
    }

    const claimed = await claimFulfillment({
      stripeObjectId: invoice.id,
      eventType: event.type,
    });

    if (!claimed) {
      console.log(
        `[webhook] invoice — ${invoice.id} already handled, skipping.`
      );

      return NextResponse.json({ received: true });
    }

    try {
      const subscription = await stripe.subscriptions.retrieve(subId);
      const userId = subscription.metadata?.userId;

      if (!userId) {
        console.error(
          "[webhook] renewal — no userId on subscription",
          subId
        );

        return NextResponse.json({ received: true });
      }

      const rawMembershipPlan =
        subscription.metadata?.membershipPlan;

      const membershipPlan: MembershipPlan | undefined =
        isMembershipPlan(rawMembershipPlan)
          ? rawMembershipPlan
          : undefined;

      const client = await clerkClient();
      const user = await client.users.getUser(userId);

      // Preserve the existing Clerk plan when Stripe has no valid new plan.
      const existingMembershipPlan: MembershipPlan | undefined =
        isMembershipPlan(user.publicMetadata?.membershipPlan)
          ? (user.publicMetadata.membershipPlan as MembershipPlan)
          : undefined;

      const resolvedMembershipPlan =
        membershipPlan ?? existingMembershipPlan;

      await client.users.updateUserMetadata(userId, {
        publicMetadata: {
          ...user.publicMetadata,

          membershipStatus: "active",
          isSubscribed: true,

          membershipPlan: resolvedMembershipPlan,

          subscriptionId: subscription.id,

          subscriptionTier: undefined,

          // New billing cycle begins.
          membershipReadingsUsed: 0,
          membershipJxlUsed: 0,

          lastRenewalAt: new Date().toISOString(),
        },
      });

      console.log(
        `[webhook] renewal — membership remains active for ${userId}` +
          (resolvedMembershipPlan
            ? ` (${resolvedMembershipPlan})`
            : "")
      );

    } catch (err) {
      try {
        await releaseFulfillment(invoice.id);
      } catch {}

      console.error(
        "[webhook] CRITICAL — renewal membership sync failed.",
        {
          subId,
          invoiceId: invoice.id,
          error: String(err),
          timestamp: new Date().toISOString(),
        }
      );

      return NextResponse.json(
        { error: "Renewal sync failed" },
        { status: 500 }
      );
    }
  }

  /* ═══════════════════════════════════════════
     SUBSCRIPTION STATUS CHANGE
  ═══════════════════════════════════════════ */

  if (event.type === "customer.subscription.updated") {
    const subscription = event.data.object as Stripe.Subscription;

    try {
      await syncSubscriptionState(subscription);
    } catch (err) {
      console.error(
        "[webhook] CRITICAL — subscription update sync failed.",
        {
          subscriptionId: subscription.id,
          error: String(err),
          timestamp: new Date().toISOString(),
        }
      );

      return NextResponse.json(
        { error: "Failed to sync subscription" },
        { status: 500 }
      );
    }
  }

  /* ═══════════════════════════════════════════
     SUBSCRIPTION DELETED / CANCELED
  ═══════════════════════════════════════════ */

  if (event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const userId = subscription.metadata?.userId;

    if (userId) {
      try {
        const client = await clerkClient();
        const user = await client.users.getUser(userId);

        await client.users.updateUserMetadata(userId, {
          publicMetadata: {
            ...user.publicMetadata,

            membershipStatus: "canceled",
            isSubscribed: false,

            membershipPlan: undefined,

            subscriptionId: undefined,
            subscriptionTier: undefined,

            subscriptionCancelledAt: new Date().toISOString(),

            ...(isFounderSubscription(subscription)
              ? {
                  isFounder: false,
                  founderEndedAt: new Date().toISOString(),
                }
              : {}),

            // NOTE: manualMembership is intentionally left untouched so
            // a manually-comped beta user keeps access after cancellation.
          },
        });

        if (isFounderSubscription(subscription)) {
          await closeFounderMembership(userId);
        }

        console.log(
          `[webhook] subscription canceled for ${userId}`
        );

      } catch (err) {
        console.error(
          "[webhook] CRITICAL — failed to update canceled subscription.",
          {
            userId,
            subscriptionId: subscription.id,
            error: String(err),
            timestamp: new Date().toISOString(),
          }
        );

        return NextResponse.json(
          { error: "Failed to update subscription" },
          { status: 500 }
        );
      }
    }
  }

  return NextResponse.json({ received: true });
}