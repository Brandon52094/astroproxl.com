import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { sql } from "drizzle-orm";
import { cleanChart, cleanName, clerkName, isCode, isLink, newCode, newLink, planetOf, q, tables } from "@/lib/friends";

/**
 * ASTRO FRIENDS, the reader's own page. Every POST answers with the page as it now is.
 *   { do: "open", chart }              saves their chart and makes their link and code the first time
 *   { do: "me", name, code }           their name for friends, and their code
 *   { do: "level", id, level }         what someone can see: Friend or Reader
 *   { do: "remove", id }               that person can't open their chart any more
 *   { do: "leave", link }              takes a friend off their own list
 */
const page = async (userId: string) => {
  const [me] = await q(sql`SELECT link, code, name FROM astro_friend_charts WHERE user_id = ${userId}`);
  const open = await q(sql`SELECT c.link, COALESCE(c.name, 'A friend') AS name, c.planet FROM astro_friend_access a JOIN astro_friend_charts c ON c.user_id = a.owner_id
    WHERE a.viewer_id = ${userId} AND a.level <> 'Removed' ORDER BY a.id`);
  const theirs = await q(sql`SELECT a.id::text AS id, COALESCE(c.name, a.viewer_name, 'A friend') AS name, COALESCE(c.planet, 'Moon') AS planet, a.level, c.link FROM astro_friend_access a LEFT JOIN astro_friend_charts c ON c.user_id = a.viewer_id
    WHERE a.owner_id = ${userId} AND a.level <> 'Removed' ORDER BY a.id`);
  const mine = new Set(open.map((o) => o.link));
  // A friend's link is only passed on if they already let this reader in
  return { me: me ?? null, open, theirs: theirs.map((t) => ({ ...t, link: mine.has(t.link) ? t.link : null })) };
};

/** The page as it is, saving nothing. The Chart tab asks for it so the share button has the link ready. */
export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    await tables();
    return NextResponse.json(await page(userId), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[friends]", e);
    return NextResponse.json({ error: "Couldn't reach Astro Friends." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const raw = await request.text().catch(() => "");
  let b: Record<string, unknown> = {};
  try { if (raw.length < 8000) b = (JSON.parse(raw) as Record<string, unknown>) ?? {}; } catch { /* answered below */ }
  const bad = () => NextResponse.json({ error: "That didn't work." }, { status: 400 });
  try {
    await tables();
    if (b.do === "open") {
      const chart = cleanChart(b.chart);
      if (!chart) return bad();
      const had = (await q(sql`SELECT name FROM astro_friend_charts WHERE user_id = ${userId}`))[0];
      await q(sql`INSERT INTO astro_friend_charts (user_id, link, code, name, planet, chart) VALUES (${userId}, ${newLink()}, ${newCode()}, ${had?.name ?? (await clerkName())}, ${planetOf(chart)}, ${JSON.stringify(chart)})
        ON CONFLICT (user_id) DO UPDATE SET chart = excluded.chart, planet = excluded.planet, name = COALESCE(astro_friend_charts.name, excluded.name), updated_at = now()`);
    } else if (b.do === "me") {
      const name = cleanName(b.name);
      if (!name || !isCode(b.code)) return bad();
      await q(sql`UPDATE astro_friend_charts SET name = ${name}, code = ${b.code} WHERE user_id = ${userId}`);
    } else if ((b.do === "level" || b.do === "remove") && typeof b.id === "string" && /^\d{1,18}$/.test(b.id)) {
      const level = b.do === "remove" ? "Removed" : b.level === "Reader" ? "Reader" : "Friend";
      await q(sql`UPDATE astro_friend_access SET level = ${level} WHERE id = ${b.id}::bigint AND owner_id = ${userId} AND level <> 'Removed'`);
    } else if (b.do === "leave" && isLink(b.link)) {
      await q(sql`DELETE FROM astro_friend_access a USING astro_friend_charts c WHERE c.link = ${b.link} AND a.owner_id = c.user_id AND a.viewer_id = ${userId} AND a.level <> 'Removed'`);
    } else return bad();
    return NextResponse.json(await page(userId), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[friends]", e);
    return NextResponse.json({ error: "Couldn't reach Astro Friends." }, { status: 500 });
  }
}
