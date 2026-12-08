import { pgTable, text, timestamp, uuid, boolean, integer } from "drizzle-orm/pg-core";

// ─── REFERRAL SYSTEM ──────────────────────────────────────────────────────────

// One row per user who has a referral code. Code is unique and indexed for
// fast lookup at checkout time — "who owns code XYZ123" needs to be cheap.
export const referralCodes = pgTable("referral_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  ownerUserId: text("owner_user_id").notNull().unique(), // Clerk user ID — one code per user
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// One row per successful redemption. Ties a purchase back to the code that
// was used, so we can grant the reward exactly once per purchase and audit
// it later if something looks off.
export const referralRedemptions = pgTable("referral_redemptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  codeId: uuid("code_id").notNull().references(() => referralCodes.id),
  referredUserId: text("referred_user_id").notNull(), // Clerk user ID of the buyer
  stripeSessionId: text("stripe_session_id").notNull().unique(), // idempotency guard
  rewardCreditsGranted: integer("reward_credits_granted").notNull().default(0),
  rewarded: boolean("rewarded").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ─── STRIPE FULFILLMENT LEDGER ──────────────────────────────────────────────

// One row per Stripe object that has already fulfilled a purchase or renewal.
// The UNIQUE stripeObjectId prevents webhook retries from granting the same
// Reading / JXL / reply purchase twice.
export const stripeFulfillments = pgTable("stripe_fulfillments", {
  id: uuid("id").primaryKey().defaultRandom(),

  stripeObjectId: text("stripe_object_id").notNull().unique(),

  eventType: text("event_type").notNull(),

  userId: text("user_id"),

  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ─── READING ANALYTICS ───────────────────────────────────────────────────────

// Privacy-safe product analytics only.
// Never stores the user's question, reading text, birth data, or chart data.
export const readingAnalytics = pgTable("reading_analytics", {
  id: uuid("id").primaryKey().defaultRandom(),

  userId: text("user_id").notNull(),
  readingId: text("reading_id").notNull(),

  eventType: text("event_type").notNull(),
  topic: text("topic").notNull(),

  membershipPlan: text("membership_plan"),

  usedMembershipAllowance:
    boolean("used_membership_allowance"),

  usedPurchasedCredit:
    boolean("used_purchased_credit"),

  source: text("source"),

  feedbackRating: text("feedback_rating"),

  createdAt:
    timestamp("created_at")
      .notNull()
      .defaultNow(),
});

// ─── FIRST FOUNDERS OFFER ────────────────────────────────────────────────────

// One row per founder: a user who subscribed at the founders rate. The spots
// counter is FOUNDER.baselineClaimed (lib/founder.ts) + the number of rows, so a
// spot stays claimed even after its founder cancels. The UNIQUE userId means a
// webhook retry can't add the same founder twice, and nobody can be a founder twice.
export const founderMemberships = pgTable("founder_memberships", {
  id: uuid("id").primaryKey().defaultRandom(),

  userId: text("user_id").notNull().unique(), // Clerk user ID

  stripeSubscriptionId: text("stripe_subscription_id").notNull(),
  stripeSessionId: text("stripe_session_id").notNull(),

  priceCents: integer("price_cents").notNull(), // 599, or 500 for the last-chance rate
  tier: text("tier").notNull(), // "founder" | "last_chance"

  createdAt: timestamp("created_at").notNull().defaultNow(),

  // Set when the founder's subscription ends. The founders rate can't be claimed again.
  endedAt: timestamp("ended_at"),
});
