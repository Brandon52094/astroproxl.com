import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { sql } from "drizzle-orm";
import { isCode, isLink, letIn, makePass, mayTry, PASS_DAYS, passIsGood, passName, q, seen, tables, type Level } from "@/lib/friends";

/**
 * ASTRO FRIENDS, one friend's chart. Open to people without an account, so everything is checked here.
 *   GET  ?link=…          the chart if they may see it, otherwise { locked, name, planet }
 *   POST { link, code }   the chart if the code is right. Someone signed in is remembered.
 */
const answer = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const find = async (link: string) => (await q(sql`SELECT user_id, link, code, name, planet, chart FROM astro_friend_charts WHERE link = ${link}`))[0];
const GONE = { error: "This link doesn't open a chart." };

export async function GET(request: NextRequest) {
  const link = request.nextUrl.searchParams.get("link");
  if (!isLink(link)) return answer(GONE, 404);
  try {
    await tables();
    const { userId } = await auth(), row = await find(link);
    if (!row) return answer(GONE, 404);
    const signedIn = !!userId;
    if (userId === row.user_id) return answer({ signedIn, chart: seen(row, "Own") });
    const level = userId ? (await q(sql`SELECT level FROM astro_friend_access WHERE owner_id = ${row.user_id} AND viewer_id = ${userId}`))[0]?.level : null;
    if (level === "Friend" || level === "Reader") return answer({ signedIn, chart: seen(row, level as Level) });
    if (level !== "Removed" && passIsGood(request.cookies.get(passName(link))?.value, link, String(row.code))) {
      if (userId) await letIn(String(row.user_id), userId); // they gave the code, then signed up
      const res = answer({ signedIn, chart: seen(row, "Friend") });
      if (userId) res.cookies.delete(passName(link));
      return res;
    }
    return answer({ signedIn, locked: true, name: row.name ?? "A friend", planet: row.planet });
  } catch (e) {
    console.error("[friends]", e);
    return answer({ error: "Couldn't open this right now." }, 500);
  }
}

export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => null)) as { link?: unknown; code?: unknown } | null;
  if (!isLink(b?.link) || !isCode(b?.code)) return answer(GONE, 404);
  const { link, code } = b as { link: string; code: string };
  try {
    await tables();
    const { userId } = await auth(), row = await find(link);
    if (!row) return answer(GONE, 404);
    const signedIn = !!userId;
    if (userId === row.user_id) return answer({ signedIn, chart: seen(row, "Own") });
    const tries = await mayTry(link, request, userId);
    if (!tries.ok) return answer({ error: "Too many tries. Give it a while, then try again." }, 429);
    if (code !== row.code) return answer({ error: "That code isn’t right. Try again." }, 403);
    await tries.forgive();
    if (userId) {
      await letIn(String(row.user_id), userId);
      const now = (await q(sql`SELECT level FROM astro_friend_access WHERE owner_id = ${row.user_id} AND viewer_id = ${userId}`))[0]?.level;
      return answer({ signedIn, chart: seen(row, now === "Reader" ? "Reader" : "Friend") });
    }
    const res = answer({ signedIn, chart: seen(row, "Friend") });
    res.cookies.set(passName(link), makePass(link, code), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: PASS_DAYS * 86400 });
    return res;
  } catch (e) {
    console.error("[friends]", e);
    return answer({ error: "Couldn't open this right now." }, 500);
  }
}
