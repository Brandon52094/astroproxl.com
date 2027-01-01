import { NextResponse } from "next/server";
import { currentUser } from "@clerk/nextjs/server";

/**
 * Who can see inside Members. Everyone else sees Coming Soon.
 * In Railway, MEMBERS_OPEN_TO is a list of sign-in emails with commas between them, or the word everyone.
 * Without it, nobody gets in.
 */
export async function GET() {
  const list = (process.env.MEMBERS_OPEN_TO ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  let open = false;
  try {
    const user = list.length ? await currentUser() : null;
    open = !!user && (list.includes("everyone") || user.emailAddresses.some((e) => e.verification?.status === "verified" && list.includes(e.emailAddress.toLowerCase())));
  } catch (e) { console.error("[members]", e); }
  return NextResponse.json({ open }, { headers: { "Cache-Control": "no-store" } });
}
