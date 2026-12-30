// lib/founder.ts
//
// First Founders Offer: AstroPlus at a locked monthly rate for first-time users, shown once, right
// after their first reading. Server-only (it reads the database).
//
//   • Offered once per account. Leaving the offer (Exit, swiping away, closing the app) ends it for good.
//   • The rate is locked by Stripe for as long as the subscription stays active. Cancelling ends it;
//     coming back later means the regular price, and the offer is never shown again.
//   • Limited to FOUNDER.totalSpots founders, and to the founding window if FOUNDER_PROGRAM_ENDS_AT is set.

import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { founderMemberships } from "@/lib/db/schema";
import { PRICES } from "@/lib/pricing";
import type { FounderStatus, FounderTier } from "@/lib/founderTypes";

export const FOUNDER = {
  /** Paused while the new Credits page and prices settle in. Set to false to bring the offer back. */
  paused: true as boolean,

  totalSpots: 500,

  /** Founders who joined before the founder_memberships table existed: you and your first subscriber. */
  baselineClaimed: 2,

  founderCents: PRICES.founderMonthly,
  lastChanceCents: PRICES.founderLastChance,

  /** Shown crossed out above the founders rate. */
  wasPriceCents: [PRICES.astroPlusXLMonthly, PRICES.astroPlusMonthly],

  /** Optional end of the founding window, e.g. "2027-01-08T08:00:00Z". Unset = open until spots run out. */
  endsAt: process.env.FOUNDER_PROGRAM_ENDS_AT || null,

  /** After Become a Member is tapped, the offer stays open this long, so backing out of Stripe doesn't lose it. */
  checkoutGraceMs: 60 * 60 * 1000,
} as const;

type Meta = Record<string, unknown>;

export function founderProgramOpen(now = new Date()): boolean {
  if (FOUNDER.paused) return false;
  if (!FOUNDER.endsAt) return true;
  const end = new Date(FOUNDER.endsAt);
  return Number.isNaN(end.getTime()) || now < end;
}

export async function founderSpotsClaimed(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(founderMemberships);
  return FOUNDER.baselineClaimed + Number(row?.n ?? 0);
}

function isMember(meta: Meta): boolean {
  return meta.isSubscribed === true || meta.membershipStatus === "active";
}

/**
 * First-time user who may be offered the founders rate: never offered before, never subscribed,
 * and this is their first reading.
 *
 * NOTE: `readingsCompleted` is the field /api/user/credits returns. If it lives under another name in
 * publicMetadata, change it here.
 */
export function founderOfferCanArm(meta: Meta): boolean {
  if (meta.founderOffer) return false;
  if (isMember(meta)) return false;
  if (meta.subscriptionStartedAt) return false;
  const completed = Number(meta.readingsCompleted ?? 0);
  return completed <= 1;
}

/** Whether the offer is open for this user right now (ignores spots/window; check those separately). */
export function founderOfferIsLive(meta: Meta, now = Date.now()): boolean {
  if (isMember(meta)) return false;
  if (meta.founderOffer === "pending") return true;
  if (meta.founderOffer === "checkout") {
    const at = Date.parse(String(meta.founderCheckoutAt ?? ""));
    return Number.isFinite(at) && now - at < FOUNDER.checkoutGraceMs;
  }
  return false;
}

export function founderTierFor(meta: Meta): FounderTier {
  return meta.founderLastChance === true ? "last_chance" : "founder";
}

export function founderPriceFor(meta: Meta): number {
  return founderTierFor(meta) === "last_chance" ? FOUNDER.lastChanceCents : FOUNDER.founderCents;
}

export async function founderStatusFor(meta: Meta): Promise<FounderStatus> {
  const claimed = await founderSpotsClaimed();
  const live =
    founderOfferIsLive(meta) &&
    founderProgramOpen() &&
    claimed < FOUNDER.totalSpots;

  return {
    live,
    priceCents: founderPriceFor(meta),
    founderCents: FOUNDER.founderCents,
    lastChanceCents: FOUNDER.lastChanceCents,
    lastChance: meta.founderLastChance === true,
    wasPriceCents: [...FOUNDER.wasPriceCents],
    claimed,
    total: FOUNDER.totalSpots,
  };
}
