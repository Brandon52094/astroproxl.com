// lib/credits.ts
//
// What a person holds, and how a purchase or a finished reading changes it. Stored in Clerk publicMetadata:
//
//   credits         Readings left
//   jxlCredits      how many of those Readings can be asked by voice (never more than credits)
//   replyCredits    Follow Ups left
//   memberPassDays  days of Members they've been given and haven't started
//   balanceModel    2 once the balances mean the above
//
// Before this, a voice session was its own purchase and every Reading came with replies. upgradeBalances() turns
// those older balances into the new ones once, so nobody loses anything they paid for.

import type { ReadingPack } from "@/lib/paywallConfig";

type Meta = Record<string, unknown>;

export interface Balances {
  credits: number;
  jxlCredits: number;
  replyCredits: number;
  memberPassDays: number;
  balanceModel: 2;
}

const count = (v: unknown) => {
  const n = Math.floor(Number(v ?? 0));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function upgradeBalances(meta: Meta | null | undefined): Balances {
  const credits = count(meta?.credits), voice = count(meta?.jxlCredits), replies = count(meta?.replyCredits);
  const memberPassDays = count(meta?.memberPassDays);
  if (meta?.balanceModel === 2) {
    return { credits, jxlCredits: Math.min(voice, credits), replyCredits: replies, memberPassDays, balanceModel: 2 };
  }
  // Each old voice session becomes a Reading with voice. Its 2 replies, and the 1 with every old Reading, become Follow Ups.
  return {
    credits: credits + voice,
    jxlCredits: voice,
    replyCredits: replies + credits + voice * 2,
    memberPassDays,
    balanceModel: 2,
  };
}

/** True when the stored numbers alone would turn away someone who has a Reading (an old voice session, not yet upgraded). */
export function needsUpgradeNow(meta: Meta | null | undefined): boolean {
  return meta?.balanceModel !== 2 && count(meta?.jxlCredits) > 0;
}

export interface Grant { readings?: number; voice?: number; followUps?: number; memberDays?: number }

/** Adds a purchase or a gift. */
export function addToBalances(meta: Meta | null | undefined, grant: Grant): Balances {
  const b = upgradeBalances(meta);
  const credits = b.credits + count(grant.readings);
  return {
    credits,
    jxlCredits: Math.min(b.jxlCredits + count(grant.voice), credits),
    replyCredits: b.replyCredits + count(grant.followUps),
    memberPassDays: b.memberPassDays + count(grant.memberDays),
    balanceModel: 2,
  };
}

/** One Reading used. By voice it uses one that has voice; otherwise the ones without voice go first. Null: none to use. */
export function useOneReading(meta: Meta | null | undefined, byVoice: boolean): Balances | null {
  const b = upgradeBalances(meta);
  if (b.credits < 1 || (byVoice && b.jxlCredits < 1)) return null;
  const credits = b.credits - 1;
  return { ...b, credits, jxlCredits: byVoice ? b.jxlCredits - 1 : Math.min(b.jxlCredits, credits) };
}

export const grantForPack = (pack: ReadingPack): Grant =>
  ({ readings: pack.readings, voice: pack.voice, followUps: pack.followUps, memberDays: pack.memberDays });
