// lib/billing.ts
//
// Stripe's own page for changing the card, seeing receipts or canceling AstroPlus. Server only.

import type Stripe from "stripe";

const ENDED = ["canceled", "incomplete_expired"];

/** Stripe needs to know what the page may offer. Uses yours if the account has one, otherwise makes a simple one. */
async function portalConfiguration(stripe: Stripe): Promise<string> {
  const { data } = await stripe.billingPortal.configurations.list({ active: true, limit: 1 });
  if (data[0]?.features.subscription_cancel.enabled) return data[0].id;
  const made = await stripe.billingPortal.configurations.create({
    business_profile: { headline: "Your AstroPlus plan" },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      // They keep what they paid for until the end of the month or year.
      subscription_cancel: { enabled: true, mode: "at_period_end" },
    },
  });
  return made.id;
}

/** Where a member manages their plan, or null when that subscription has already ended. */
export async function manageUrlFor(stripe: Stripe, subscriptionId: string, returnUrl: string): Promise<string | null> {
  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe.subscriptions.retrieve(subscriptionId);
  } catch (error) {
    if ((error as { code?: string }).code === "resource_missing") return null; // e.g. one from test mode
    throw error;
  }
  if (ENDED.includes(subscription.status)) return null;
  const customer = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const session = await stripe.billingPortal.sessions.create({
    customer,
    return_url: returnUrl,
    configuration: await portalConfiguration(stripe),
  });
  return session.url;
}
