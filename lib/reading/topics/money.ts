import type { TopicConfig } from "./types";

export const money: TopicConfig = {
  id: "money",
  label: "Money",
  // base (+ Pluto, Vesta for money)
  relevantPlanets: new Set(["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Pluto", "Vesta"]),
  relevantHouses: new Set([2, 6, 8, 10, 11]),
  relevantAspects: new Set(["conjunction", "opposition", "square", "trine", "sextile"]),
  relevantAngles: new Set(["Imum Coeli", "Ascendant", "Midheaven"]),
  owns: {
    points: ["Lot of Fortune"],
    houses: [[2, 5, "money you earn"], [8, 4, "shared money, debts and payouts"]],
  },
  focusLine: "MONEY & FINANCES — where money comes from, where it goes, and what is about to move",
  windowInstruction: [
    "MONEY READING — what carries the story, strongest first:",
    "  - Slow planets on natal Venus, Jupiter, or the ruler of the 2nd or 8th house: the money event itself — Jupiter a gain or raise, Saturn a squeeze or obligation, Uranus a sudden change of source, Pluto a settlement, payout or power shift over shared money.",
    "  - Slow planets on the Sun, Moon or Ascendant (life weather): the reader is changing, so their earning and spending change too. Show how it lands in money.",
    "  - Stations on Venus, Jupiter or a money-house ruler: the turning point — a payment lands, a deal reverses, a decision can no longer wait.",
    "  - Vesta contacts: income earned through sustained, focused effort.",
    "  - Transiting Venus, Sun, Mars, Mercury or Moon: the DAYS when money moves — a payment, a purchase, an invoice, a negotiation. Never the story on their own.",
    "",
    "WHAT A MONEY PREDICTION NAMES:",
    "  - The source: pay, a client, a deal, a debt, a partner's money, an unexpected payment.",
    "  - The concrete event: what arrives, is offered, owed, cut, signed or spent.",
    "  - How it lands: more, less, delayed, or restructured, and what to do about it.",
    "",
    "NATAL LENS: read the natal Venus, Jupiter, Saturn and the 2nd and 8th houses to say how this reader earns, spends and protects money, and why this period hits them the way it does.",
    "",
    "Do not invent a money event from a love or career signal. Life-weather transits are the exception: say how they change the reader's finances.",
  ].join("\n"),
};