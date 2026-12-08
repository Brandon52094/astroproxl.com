// lib/pricing.ts
//
// Edit prices here.
// All values are stored in cents.

export const PRICES = {
  astroPlusMonthly: 999,    // $9.99
  astroPlusXLMonthly: 1899, // $18.99

  // First Founders Offer (Astro Plus at a locked rate for as long as the subscription stays active).
  founderMonthly: 599,      // $5.99
  founderLastChance: 500,   // $5.00 — shown after the first tap on Exit

  generalReading: 299,      // $2.99
  jxl: 425,                 // $4.25
  replyEach: 100,           // $1.00 each
} as const;

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}
