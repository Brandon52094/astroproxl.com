// lib/pricing.ts
//
// Edit prices here.
// All values are stored in cents.

export const PRICES = {
  // Adding Readings: the more they add, the less each one costs.
  readings1: 499,           // $4.99
  readings2: 799,           // $7.99
  readings3: 999,           // $9.99
  readings4: 1199,          // $11.99

  astroPlusMonthly: 1299,   // $12.99 a month
  astroPlusYearly: 12900,   // $129 a year
  astroPlusXLMonthly: 1899, // $18.99 (no longer sold; kept for anyone still on it)

  // First Founders Offer (AstroPlus at a locked rate for as long as the subscription stays active).
  founderMonthly: 599,      // $5.99
  founderLastChance: 500,   // $5.00 — shown after the first tap on Exit

  // Older ways to buy. The Credits page doesn't use these; they stay so an open older page still works.
  generalReading: 499,      // $4.99, the same as 1 Reading
  jxl: 799,                 // a Reading with voice
  replyEach: 100,           // $1.00 each
} as const;

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}
