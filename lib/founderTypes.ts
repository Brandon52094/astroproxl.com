// lib/founderTypes.ts
//
// Shared between the server and the browser (no server-only imports here).

/**
 * Where a user is with the First Founders Offer, stored in Clerk publicMetadata.founderOffer.
 *
 *   (unset)    never offered
 *   "pending"  armed after their first reading; the Credits panel will show the offer
 *   "checkout" they tapped Become a Member; the offer stays open for a short grace period
 *              so backing out of Stripe doesn't lose it
 *   "used"     they left the offer (Exit, swiped away, closed the app). It never comes back.
 *   "claimed"  they subscribed at the founders rate
 */
export type FounderOfferState = "pending" | "checkout" | "used" | "claimed";

export type FounderTier = "founder" | "last_chance";

/** What GET /api/founder/offer returns. */
export interface FounderStatus {
  live: boolean;
  /** The rate they'd pay right now (the last-chance rate once Exit has been tapped once). */
  priceCents: number;
  founderCents: number;
  lastChanceCents: number;
  lastChance: boolean;
  /** Prices shown crossed out above the founders rate, in order. */
  wasPriceCents: number[];
  claimed: number;
  total: number;
}

/** sessionStorage key: the results page hands the armed offer to the pager, so Credits opens instantly. */
export const FOUNDER_HANDOFF_KEY = "aproxl:founder-offer";
