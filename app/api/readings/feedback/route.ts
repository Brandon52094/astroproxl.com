import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { Pool } from "pg";
import { createHash } from "node:crypto";

/**
 * READING FEEDBACK
 *
 * POST /api/readings/feedback
 *   { readingId, topic, meta?: { engineVersion?, spine?, confidence? },
 *     answers?: { glimpse?, clarity?, bestPart?, willAct?, missed? },
 *     dates?: [{ date: "YYYY-MM-DD", label?, tag?, outcome }] }
 *   Saves whatever is sent and merges it with earlier answers for the same reading, so every tap can
 *   save on its own (people who stop after two questions still count).
 *   With { complete: true }: once all four tap questions are answered for this reading, the response
 *   carries the 25% code: { ok: true, code }. The code is the Stripe promotion code in the
 *   SURVEY_PROMO_CODE environment variable (create it in Stripe with "once per customer").
 *
 * GET /api/readings/feedback?readingId=…
 *   → { answers, dates } already given for that reading, so the survey can show "thank you" or pre-fill.
 *
 * Database: the Railway Postgres your app already uses, through DATABASE_URL (the `pg` package).
 *
 * People are stored only as a one-way hash of their Clerk id: answers can be grouped per person
 * (no double counting) but not traced back to an account.
 */

const GLIMPSE = ["spot_on", "close", "not_really"] as const;
const CLARITY = ["very", "mostly", "confusing"] as const;
const BEST_PART = ["dates", "know", "favor", "action", "recap"] as const;
const WILL_ACT = ["yes", "maybe", "no"] as const;
const OUTCOME = ["yes", "partly", "not_yet", "no"] as const;
const MAX_MISSED = 500;
const MAX_DATES = 6;

type Choice<T extends readonly string[]> = T[number];

interface FeedbackBody {
  readingId?: unknown;
  topic?: unknown;
  meta?: { engineVersion?: unknown; spine?: unknown; confidence?: unknown };
  answers?: { glimpse?: unknown; clarity?: unknown; bestPart?: unknown; willAct?: unknown; missed?: unknown };
  dates?: Array<{ date?: unknown; label?: unknown; tag?: unknown; outcome?: unknown }>;
  complete?: unknown;
}

function pick<T extends readonly string[]>(value: unknown, allowed: T): Choice<T> | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as Choice<T>) : null;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.replace(/\s+/g, " ").trim().slice(0, max);
  return t || null;
}

function userHash(userId: string) {
  const salt = process.env.FEEDBACK_SALT ?? "astroproxl-feedback";
  return createHash("sha256").update(`${salt}:${userId}`).digest("hex").slice(0, 40);
}

/** A key date can only be rated once it has passed (one day of grace for time zones). */
function isRateableDate(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const tomorrow = new Date();
  tomorrow.setUTCHours(0, 0, 0, 0);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return d.getTime() <= tomorrow.getTime();
}

// One shared connection pool per server instance (reused across requests and hot reloads).
const globalForDb = globalThis as unknown as { feedbackPool?: Pool };
function db(): Pool {
  if (!globalForDb.feedbackPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalForDb.feedbackPool = new Pool({
      connectionString: url,
      max: 3,
      // Railway's private network needs no SSL; its public URL does.
      ssl: /proxy\.rlwy\.net|sslmode=require/.test(url) ? { rejectUnauthorized: false } : undefined,
    });
  }
  return globalForDb.feedbackPool;
}

// Create the tables on first use (cheap no-ops after that). Same statements as db/001_reading_feedback.sql.
let tablesReady: Promise<void> | null = null;
function ensureTables() {
  tablesReady ??= (async () => {
    await db().query(`CREATE TABLE IF NOT EXISTS reading_feedback (
      id BIGSERIAL PRIMARY KEY, reading_id TEXT NOT NULL, user_hash TEXT NOT NULL, topic TEXT NOT NULL,
      glimpse TEXT CHECK (glimpse IN ('spot_on','close','not_really')),
      clarity TEXT CHECK (clarity IN ('very','mostly','confusing')),
      best_part TEXT CHECK (best_part IN ('dates','know','favor','action','recap')),
      will_act TEXT CHECK (will_act IN ('yes','maybe','no')),
      missed TEXT, engine_version TEXT, spine TEXT, confidence TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (reading_id, user_hash))`);
    await db().query(`CREATE TABLE IF NOT EXISTS reading_date_feedback (
      id BIGSERIAL PRIMARY KEY, reading_id TEXT NOT NULL, user_hash TEXT NOT NULL, topic TEXT NOT NULL,
      key_date DATE NOT NULL, label TEXT, tag TEXT,
      outcome TEXT NOT NULL CHECK (outcome IN ('yes','partly','not_yet','no')),
      engine_version TEXT, confidence TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (reading_id, user_hash, key_date))`);
  })().catch((err) => { tablesReady = null; throw err; });
  return tablesReady;
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in to leave feedback." }, { status: 401 });

  let body: FeedbackBody;
  try {
    body = (await request.json()) as FeedbackBody;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const readingId = text(body.readingId, 100);
  const topic = text(body.topic, 40)?.toLowerCase() ?? null;
  if (!readingId || !topic) return NextResponse.json({ error: "readingId and topic are required." }, { status: 400 });

  const who = userHash(userId);
  const engineVersion = text(body.meta?.engineVersion, 40);
  const spine = text(body.meta?.spine, 60);
  const confidence = text(body.meta?.confidence, 20);

  const a = body.answers ?? {};
  const glimpse = pick(a.glimpse, GLIMPSE);
  const clarity = pick(a.clarity, CLARITY);
  const bestPart = pick(a.bestPart, BEST_PART);
  const willAct = pick(a.willAct, WILL_ACT);
  const missed = text(a.missed, MAX_MISSED);

  const dates = (Array.isArray(body.dates) ? body.dates : [])
    .slice(0, MAX_DATES)
    .map((d) => ({
      date: typeof d?.date === "string" ? d.date : "",
      label: text(d?.label, 60),
      tag: text(d?.tag, 30),
      outcome: pick(d?.outcome, OUTCOME),
    }))
    .filter((d): d is typeof d & { outcome: Choice<typeof OUTCOME> } => !!d.outcome && isRateableDate(d.date));

  const hasAnswers = glimpse || clarity || bestPart || willAct || missed;
  const complete = body.complete === true;
  if (!hasAnswers && dates.length === 0 && !complete) {
    return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  }

  try {
    await ensureTables();

    if (hasAnswers) {
      // Merge: a field sent now replaces the old one; fields not sent keep their earlier answer.
      await db().query(`
        INSERT INTO reading_feedback
          (reading_id, user_hash, topic, glimpse, clarity, best_part, will_act, missed, engine_version, spine, confidence)
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (reading_id, user_hash) DO UPDATE SET
          glimpse        = COALESCE(EXCLUDED.glimpse,        reading_feedback.glimpse),
          clarity        = COALESCE(EXCLUDED.clarity,        reading_feedback.clarity),
          best_part      = COALESCE(EXCLUDED.best_part,      reading_feedback.best_part),
          will_act       = COALESCE(EXCLUDED.will_act,       reading_feedback.will_act),
          missed         = COALESCE(EXCLUDED.missed,         reading_feedback.missed),
          engine_version = COALESCE(EXCLUDED.engine_version, reading_feedback.engine_version),
          spine          = COALESCE(EXCLUDED.spine,          reading_feedback.spine),
          confidence     = COALESCE(EXCLUDED.confidence,     reading_feedback.confidence),
          updated_at     = now()`, [readingId, who, topic, glimpse, clarity, bestPart, willAct, missed, engineVersion, spine, confidence]);
    }

    for (const d of dates) {
      await db().query(`
        INSERT INTO reading_date_feedback
          (reading_id, user_hash, topic, key_date, label, tag, outcome, engine_version, confidence)
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (reading_id, user_hash, key_date) DO UPDATE SET
          outcome = EXCLUDED.outcome, updated_at = now()`, [readingId, who, topic, d.date, d.label, d.tag, d.outcome, engineVersion, confidence]);
    }

    if (!complete) return NextResponse.json({ ok: true });

    // The code is only handed out once all four tap questions are answered for this reading.
    const row = await db().query(`
      SELECT glimpse, clarity, best_part, will_act FROM reading_feedback
      WHERE reading_id = $1 AND user_hash = $2 LIMIT 1`, [readingId, who]);
    const r = row.rows[0];
    const finished = !!(r && r.glimpse && r.clarity && r.best_part && r.will_act);
    const code = finished ? process.env.SURVEY_PROMO_CODE?.trim() || null : null;
    return NextResponse.json({ ok: true, code });
  } catch (err) {
    console.error("[feedback] save failed", err);
    return NextResponse.json({ error: "Feedback could not be saved right now." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ answers: null, dates: [] });

  const readingId = text(new URL(request.url).searchParams.get("readingId"), 100);
  if (!readingId) return NextResponse.json({ error: "readingId is required." }, { status: 400 });

  try {
    await ensureTables();
    const who = userHash(userId);
    const main = await db().query(`
      SELECT glimpse, clarity, best_part, will_act, missed
      FROM reading_feedback WHERE reading_id = $1 AND user_hash = $2 LIMIT 1`, [readingId, who]);
    const rated = await db().query(`
      SELECT to_char(key_date, 'YYYY-MM-DD') AS date, outcome
      FROM reading_date_feedback WHERE reading_id = $1 AND user_hash = $2`, [readingId, who]);
    const row = main.rows[0];
    return NextResponse.json({
      answers: row
        ? { glimpse: row.glimpse, clarity: row.clarity, bestPart: row.best_part, willAct: row.will_act, missed: row.missed }
        : null,
      dates: rated.rows.map((r) => ({ date: r.date as string, outcome: r.outcome as string })),
    });
  } catch (err) {
    console.error("[feedback] load failed", err);
    return NextResponse.json({ answers: null, dates: [] });
  }
}