// app/api/founder/offer/route.ts
//
// GET  → FounderStatus for the signed-in user (is the offer live, the price, spots claimed).
// POST → { action }:
//   "arm"         after the first reading (Home on the results page). Makes the offer pending if this
//                 is a first-time user.
//   "last_chance" first tap on Exit: the rate drops to the last-chance price.
//   "dismiss"     second tap on Exit, swiping away from Credits, or closing the app. Ends the offer for good.
//
// "dismiss" also arrives via navigator.sendBeacon (text/plain body), so the body is parsed as text.

import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import {
  founderOfferCanArm,
  founderOfferIsLive,
  founderProgramOpen,
  founderSpotsClaimed,
  founderStatusFor,
  FOUNDER,
} from "@/lib/founder";

type Action = "arm" | "last_chance" | "dismiss";

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const status = await founderStatusFor(user.publicMetadata as Record<string, unknown>);

  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let action: Action | undefined;
  try {
    const parsed = JSON.parse(await request.text()) as { action?: Action };
    action = parsed.action;
  } catch {
    action = undefined;
  }

  if (action !== "arm" && action !== "last_chance" && action !== "dismiss") {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const meta = user.publicMetadata as Record<string, unknown>;
  const now = new Date().toISOString();

  if (action === "arm") {
    if (
      founderOfferCanArm(meta) &&
      founderProgramOpen() &&
      (await founderSpotsClaimed()) < FOUNDER.totalSpots
    ) {
      const armed = { ...meta, founderOffer: "pending", founderOfferArmedAt: now };
      await client.users.updateUserMetadata(userId, { publicMetadata: armed });
      return NextResponse.json(await founderStatusFor(armed));
    }
    return NextResponse.json(await founderStatusFor(meta));
  }

  if (!founderOfferIsLive(meta)) {
    return NextResponse.json({ live: false });
  }

  if (action === "last_chance") {
    if (meta.founderLastChance !== true) {
      await client.users.updateUserMetadata(userId, {
        publicMetadata: { ...meta, founderLastChance: true },
      });
    }
    return NextResponse.json({ live: true, priceCents: FOUNDER.lastChanceCents });
  }

  // dismiss
  await client.users.updateUserMetadata(userId, {
    publicMetadata: { ...meta, founderOffer: "used", founderOfferEndedAt: now },
  });
  return NextResponse.json({ live: false });
}
