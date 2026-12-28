import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { currentUser } from "@clerk/nextjs/server";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * ASTRO FRIENDS — the server's side. Used only by app/api/friends (yours) and app/api/friends/chart (a friend's).
 *
 *   A reader's chart is copied here when they open Astro Friends, with a private link and a four-number code.
 *   Opening it takes both. Someone signed in is then remembered, so they need the code once.
 *   Friend   placements, the wheel and the birthday.       Reader   all of that, plus the birth time and place.
 *   What isn't allowed never leaves the server. Today's Sky isn't stored here at all.
 */

export type Level = "Friend" | "Reader";
export interface SharedChart {
  planets: { name: string; lon: number; rx: boolean }[];
  asc: number | null; mc: number | null;
  birth: { date: string; time: string; place: string };
  points: Record<string, number>;
}
type Row = Record<string, string | number | null>;

export async function q(s: SQL): Promise<Row[]> {
  const r = (await db.execute(s)) as unknown;
  return Array.isArray(r) ? (r as Row[]) : ((r as { rows?: Row[] }).rows ?? []);
}

/** Creates the tables the first time (nothing happens after that). */
let made: Promise<void> | null = null;
export function tables() {
  made ??= (async () => {
    await q(sql`CREATE TABLE IF NOT EXISTS astro_friend_charts (user_id TEXT PRIMARY KEY, link TEXT NOT NULL UNIQUE, code TEXT NOT NULL, name TEXT, planet TEXT NOT NULL, chart TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await q(sql`CREATE TABLE IF NOT EXISTS astro_friend_access (id BIGSERIAL PRIMARY KEY, owner_id TEXT NOT NULL, viewer_id TEXT NOT NULL, viewer_name TEXT, level TEXT NOT NULL DEFAULT 'Friend', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (owner_id, viewer_id))`);
    await q(sql`CREATE TABLE IF NOT EXISTS astro_friend_tries (who TEXT PRIMARY KEY, n INT NOT NULL, until TIMESTAMPTZ NOT NULL)`);
  })().catch((e) => { made = null; throw e; });
  return made;
}

/* ── Checking what comes in ── */
const PLANETS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
const POINTS = ["North Node", "Vertex", "Part of Fortune", "Chiron", "Lilith"];
const RULERS = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
const degree = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 360 ? v : null);
const words = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[<>&"`\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
export const cleanName = (v: unknown) => words(v, 24);
export const isLink = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{12}$/.test(v);
export const isCode = (v: unknown): v is string => typeof v === "string" && /^\d{4}$/.test(v);

/** Keeps only what a chart is made of. Null if it isn't one. */
export function cleanChart(v: unknown): SharedChart | null {
  const c = v as Partial<Record<keyof SharedChart, unknown>> | null;
  if (!c || !Array.isArray(c.planets)) return null;
  const planets = PLANETS.flatMap((name) => {
    const p = (c.planets as { name?: unknown; lon?: unknown; rx?: unknown }[]).find((x) => x?.name === name), lon = degree(p?.lon);
    return lon === null ? [] : [{ name, lon, rx: p?.rx === true }];
  });
  if (planets.length < 7) return null;
  const at = (c.points ?? {}) as Record<string, unknown>, b = (c.birth ?? {}) as Record<string, unknown>;
  return {
    planets, asc: degree(c.asc), mc: degree(c.mc),
    birth: { date: words(b.date, 40), time: words(b.time, 20), place: words(b.place, 120) },
    points: Object.fromEntries(POINTS.flatMap((n) => { const l = degree(at[n]); return l === null ? [] : [[n, l]]; })),
  };
}
/** The planet a person is shown as: the ruler of their Rising sign, or the Sun. */
export const planetOf = (c: SharedChart) => (c.asc === null ? "Sun" : RULERS[Math.floor(c.asc / 30)]);
export const newLink = () => randomBytes(9).toString("base64url");
export const newCode = () => String(randomInt(0, 10000)).padStart(4, "0");
export async function clerkName(): Promise<string | null> {
  const u = await currentUser().catch(() => null);
  return cleanName(u?.firstName ?? u?.username ?? "") || null;
}

/* ── Wrong codes ── five in 15 minutes for one person, and 30 a day for one chart, whoever is trying ── */
const bump = async (who: string, minutes: number) => Number((await q(sql`
  INSERT INTO astro_friend_tries (who, n, until) VALUES (${who}, 1, now() + ${minutes}::int * interval '1 minute')
  ON CONFLICT (who) DO UPDATE SET
    n = CASE WHEN astro_friend_tries.until < now() THEN 1 ELSE astro_friend_tries.n + 1 END,
    until = CASE WHEN astro_friend_tries.until < now() THEN excluded.until ELSE astro_friend_tries.until END
  RETURNING n`))[0].n);
/** Counts a try before it is checked, so many at once can't slip through. False: no more tries for now. */
export async function mayTry(link: string, request: Request, userId: string | null) {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0] ?? "";
  const who = `${link}:${createHash("sha256").update(userId ?? ip.trim()).digest("hex").slice(0, 32)}`;
  const ok = (await bump(who, 15)) <= 5 && (await bump(link, 1440)) <= 30;
  return { ok, forgive: async () => { await q(sql`DELETE FROM astro_friend_tries WHERE who = ${who}`); await q(sql`UPDATE astro_friend_tries SET n = GREATEST(0, n - 1) WHERE who = ${link}`); } };
}

/* ── The pass: lets someone who gave the right code but has no account yet come back, for 30 days ── */
export const PASS_DAYS = 30;
export const passName = (link: string) => `af_${link}`;
function sign(link: string, code: string, until: string) {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key) throw new Error("CLERK_SECRET_KEY is not set");
  return createHmac("sha256", key).update(`astro-friends:${link}:${code}:${until}`).digest("base64url");
}
export const makePass = (link: string, code: string) => { const until = String(Date.now() + PASS_DAYS * 864e5); return `${until}.${sign(link, code, until)}`; };
/** Changing the code ends every pass made with the old one. */
export function passIsGood(pass: string | undefined, link: string, code: string) {
  const [until, mark] = (pass ?? "").split(".");
  if (!until || !mark || !(Number(until) > Date.now())) return false;
  const a = Buffer.from(mark), b = Buffer.from(sign(link, code, until));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Whose link this is: the same name its locked page shows. */
export async function nameFor(link: string): Promise<string | null> {
  if (!isLink(link)) return null;
  await tables();
  const n = (await q(sql`SELECT name FROM astro_friend_charts WHERE link = ${link}`))[0]?.name;
  return n ? String(n) : null;
}

/** A chart as someone may see it. */
export function seen(row: Row, level: Level | "Own") {
  const c = JSON.parse(String(row.chart)) as SharedChart;
  return { ...c, name: row.name ? String(row.name) : "A friend", level, birth: level === "Friend" ? { date: c.birth.date, time: "", place: "" } : c.birth };
}
/** Lets someone in. An earlier choice of Reader is kept; someone who was removed starts again as a Friend. */
export async function letIn(ownerId: string, viewerId: string) {
  await q(sql`INSERT INTO astro_friend_access (owner_id, viewer_id, viewer_name) VALUES (${ownerId}, ${viewerId}, ${await clerkName()})
    ON CONFLICT (owner_id, viewer_id) DO UPDATE SET viewer_name = COALESCE(excluded.viewer_name, astro_friend_access.viewer_name), level = CASE WHEN astro_friend_access.level = 'Removed' THEN 'Friend' ELSE astro_friend_access.level END`);
}
