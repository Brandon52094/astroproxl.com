"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { loadReading, loadChart, clearIntake, type StoredReading } from "@/lib/chartStore";
import { getSavedReading, saveReadingLocally } from "@/lib/savedReadingsStore";
import ReadingAmbience, { resolveThemeKey } from "@/app/components/ReadingAmbience";
import type { ThemeKey } from "@/app/components/ReadingAmbience";
import { PRICING, formatUsd } from "@/lib/paywallConfig";
import { FOUNDER_HANDOFF_KEY } from "@/lib/founderTypes";

/**
 * READING RESULTS
 *
 * The six-section reading (engine jxl, pages[0].sections.layout === "reading-v1"):
 *
 *   ♥ LOVE  ·  a large title  ·  its dates          ← no card; their placements drawn as a constellation behind it
 *   Your Love Forecast                              ← every section: divider, italic title, one paragraph
 *   Specific Predictions by Date                    ← numbered, a highlighted lead line then the detail
 *   Your Natal Love Configuration                   ← the constellation again, with the named placements labelled
 *   Current Transits vs. Your Natal Chart
 *   Actionable Guidance                             ← numbered, like the predictions
 *   Reading Recap                                   ← then a fine line and Astrological Sources
 *
 * Readings saved before it keep the layouts below.
 *
 * The forecast (engine forecast-v4, pages[0].sections.days):
 *
 *   ┌ [ ♥ LOVE ]  headline  ─────  Your Key Dates: Dec 22 · Dec 27 · Jan 2 ┐   ← one headed card, one sweep
 *   The First Glimpse                   ← the synopsis (the direct answer first when they asked something)
 *   The dated readings                  ← one per featured day, in the closing's layout:
 *       ── ♥ ──  TURNING POINT  ·  The Question Gets Asked  ·  SUNDAY · DECEMBER 27TH
 *       ♥ PREDICTION  Mercury opposite your Venus ────     ← the lead: a heartbeat heart (✦ elsewhere),
 *                                                           shimmering gold label, fading hairline
 *       WORKING FOR YOU  Sun trine your Mars   (with a natal read of the reader)
 *       PUSHING AGAINST YOU  Moon square your Saturn
 *       ACTION  **Ask plainly.** how
 *   Reading Recap                       ← its two finale lines as the title, a few paragraphs, a fine line,
 *                                         then Astrological Sources as its footnote
 *   Ask about your reading              ← always open: "1 reply included · ask about any day", one field + send
 *   [ Save reading ]  (⌂) · sign-off
 *
 * Older forecast readings (forecast-v1/v3: one `text` per day, closing support/pressure/direction) open in the
 * same layout: the day's text as its Prediction, and the old closing as the recap's paragraphs.
 * Listen is hidden for now (SHOW_LISTEN).
 *
 * Older readings (v2 sections, or plain text) keep the layout below:
 *
 *   [ ♥ LOVE ]                          ← topic pill, glowing
 *   The Slow Burn Finally Says Its Name ← focus (hero card, one shine on load)
 *          (🔊)                          ← Listen: members, "Coming Soon"
 *   The First Glimpse                   ← glimpse ("but" in the topic colour, segue in italics)
 *   Your Key Dates                      ← dates card (≤3, tap to jump) + unfolds, dates as pills
 *   When You'll Know                    ← signs
 *   What's in Your Favor                ← favor
 *   Take Action                         ← moves · caution (warm warning tone) · habit
 *   ── ✦ ── Reading Recap               ← bottomLine (italic), revealed once, then the two-line finale
 *   Ask about your reading · [ Save reading ]  (⌂) · Astrological Sources ⌄ (shared with the forecast)
 *
 * Each topic sets the mood (colours, sky, pace) on the Aurora fill: Love is still and rose, Money is
 * forest and gold, Career is clear night blue, What's Coming lavender, Ask Anything gold.
 *
 * Readings from the v2 engine carry `pages[0].sections`. Older saved readings only have plain-text
 * `content`; they are mapped onto the same layout (sections they don't have are simply skipped).
 */

/** Where the Home button goes (Your Day). */
const HOME_ROUTE = "/";
/** Listen ("Coming Soon" for members) is hidden for now; set true to bring it back. */
const SHOW_LISTEN = false;

/** Where the constellation shows in the six-section reading: "both", "title", "natal" or "off". */
const CONSTELLATION: "both" | "title" | "natal" | "off" = "both";

/** Replies a buyer can add in one go from the paywall. */
const REPLY_QTY_MAX = 10;

interface FollowupEntry {
  id: string;
  question: string;
  title: string;
  content: string;
  /** Quiet care line from the crisis check (MEDIUM tier). */
  careNote?: string | null;
  /** A crisis response, not a reading. */
  isSafeResponse?: boolean;
}

interface UserCredits {
  credits: number;
  isSubscribed: boolean;
  freeRepliesRemaining: number;
  /** Purchased replies: the universal balance used once a reading's included reply is spent. */
  replyCredits: number;
  /** Members: replies included per conversation (4 for Astro Plus, 8 for Plus XL). */
  repliesPerConversation: number | null;
}

interface ViewDate {
  date: string;
  label: string;
  tag: "opportunity" | "caution";
}

/** The v2 sections, as the page renders them. */
interface ViewSections {
  focus: string;
  glimpse: string;
  unfolds: string;
  dates: ViewDate[];
  signs: string;
  favor: string;
  moves: string;
  caution: string | null;
  habit: string;
  bottomLine: string;
  finale: string;
  followupQuestion: string;
}

/** The forecast (engine forecast-v4): `days` in place of the v2 sections. */
type DayTone = "opportunity" | "caution" | "turning" | "steady";

/** A part of a dated reading: its contact (the transit behind it) and its text. */
interface DayPart {
  contact: string;
  text: string;
}

interface ForecastDayView {
  /** YYYY-MM-DD, the reader's local date. */
  date: string;
  key: boolean;
  tone: DayTone;
  confidence: "HIGH" | "MODERATE" | null;
  /** Key dates only: 2–3 words for the dates card. */
  label: string;
  headline: string;
  prediction: DayPart;
  support: DayPart | null;
  pressure: DayPart | null;
  action: { call: string; how: string } | null;
}

interface ForecastView {
  focus: string;
  glimpse: string;
  days: ForecastDayView[];
  closing: {
    /** The recap's title: two lines separated by "\n". */
    finale: string;
    /** The Reading Recap, in paragraphs. */
    recap: string[];
  };
  followupQuestion: string;
}

/** The six-section reading (engine jxl). [[Double brackets]] in the prose mark its highlights. */
interface LeadItem { lead: string; text: string }
interface NatalStar { name: string; longitude: number; shown: boolean }
interface SixPartView {
  title: string;
  span: string;
  headings: Record<"forecast" | "predictions" | "natal" | "transits" | "guidance" | "recap", string>;
  forecast: string;
  predictions: LeadItem[];
  natal: string;
  transits: string;
  guidance: LeadItem[];
  recap: string;
  stars: NatalStar[];
  ascendant: number | null;
}

// ── Topic themes ──────────────────────────────────────────────────────────────

interface SkyConfig {
  drift: number; // parallax speed multiplier
  twinkle: number; // twinkle speed multiplier
  density: number; // share of stars drawn
  star: string; // rgb of the drifting stars
  twinkleRgb: string; // rgb of the twinkling stars
  glows: number; // soft distant glows
  glowRgb: string;
  shooters: boolean;
}

interface TopicTheme {
  label: string;
  icon: "heart" | "wallet" | null;
  vars: Record<string, string>;
  sky: SkyConfig;
}

const CLEAR_SKY: SkyConfig = { drift: 1, twinkle: 1, density: 1, star: "219,234,254", twinkleRgb: "226,232,240", glows: 0, glowRgb: "255,255,255", shooters: true };

const THEMES: Record<string, TopicTheme> = {
  career: {
    label: "Career",
    icon: null,
    vars: {
      "--accent": "#93C5FD", "--t1": "147,197,253", "--t2": "96,165,250",
      "--bg-a": "#080f25", "--bg-b": "#070c1c", "--bg-c": "#060918", "--bg-d": "#020309",
      "--card-a": "10,13,28", "--card-b": "5,8,20", "--metal": "241,214,148", "--metal-hi": "#F6E3B4",
      "--caution": "252,165,165", "--pill-bg": "#0b1430", "--txt": "#d2dbe8", "--txt-hi": "#eef2f9",
      "--muted-c": "#7f8ea8", "--label-c": "#b9c5d8", "--sky-muted": "#aab9d0",
    },
    sky: CLEAR_SKY,
  },
  love: {
    label: "Love",
    icon: "heart",
    vars: {
      "--accent": "#FDA4AF", "--t1": "253,164,175", "--t2": "196,181,253",
      "--bg-a": "#160c24", "--bg-b": "#110a1e", "--bg-c": "#0c0817", "--bg-d": "#040208",
      "--card-a": "24,13,32", "--card-b": "12,7,20", "--metal": "247,200,190", "--metal-hi": "#FBD9D3",
      "--caution": "246,195,139", "--pill-bg": "#1c0f22", "--txt": "#e6d9e2", "--txt-hi": "#f5ebef",
      "--muted-c": "#a08aa0", "--label-c": "#d2c0cf", "--sky-muted": "#c9b3c4",
    },
    // Still space: fewer stars, barely drifting, a slow blush twinkle, a few soft distant glows.
    sky: { drift: 0.18, twinkle: 0.45, density: 0.65, star: "255,226,234", twinkleRgb: "255,238,244", glows: 6, glowRgb: "253,180,195", shooters: false },
  },
  money: {
    label: "Money",
    icon: "wallet",
    vars: {
      "--accent": "#86EFAC", "--t1": "134,239,172", "--t2": "241,214,148",
      "--bg-a": "#07170f", "--bg-b": "#06130d", "--bg-c": "#050f0b", "--bg-d": "#020604",
      "--card-a": "9,22,16", "--card-b": "4,12,9", "--metal": "241,214,148", "--metal-hi": "#F6E3B4",
      "--caution": "253,186,116", "--pill-bg": "#08190f", "--txt": "#d6e4da", "--txt-hi": "#eef6f0",
      "--muted-c": "#86a090", "--label-c": "#c3d6c9", "--sky-muted": "#a9c2b2",
    },
    sky: { drift: 0.45, twinkle: 0.7, density: 0.8, star: "222,246,230", twinkleRgb: "255,240,205", glows: 4, glowRgb: "241,214,148", shooters: true },
  },
  general: {
    label: "What's Coming",
    icon: null,
    vars: {
      "--accent": "#C4B5FD", "--t1": "196,181,253", "--t2": "147,197,253",
      "--bg-a": "#0e0c25", "--bg-b": "#0b0a1e", "--bg-c": "#090818", "--bg-d": "#030209",
      "--card-a": "16,13,34", "--card-b": "8,7,20", "--metal": "241,214,148", "--metal-hi": "#F6E3B4",
      "--caution": "252,165,165", "--pill-bg": "#130f2c", "--txt": "#dcd9ec", "--txt-hi": "#f0eef9",
      "--muted-c": "#8c86a8", "--label-c": "#c6c0dc", "--sky-muted": "#b3acd0",
    },
    sky: CLEAR_SKY,
  },
  "ask-anything": {
    label: "Ask Anything",
    icon: null,
    vars: {
      "--accent": "#F1D694", "--t1": "241,214,148", "--t2": "196,181,253",
      "--bg-a": "#0c0f22", "--bg-b": "#0a0c1c", "--bg-c": "#080916", "--bg-d": "#020308",
      "--card-a": "14,15,28", "--card-b": "7,8,18", "--metal": "241,214,148", "--metal-hi": "#F6E3B4",
      "--caution": "252,165,165", "--pill-bg": "#14131f", "--txt": "#dfdccf", "--txt-hi": "#f6f2e6",
      "--muted-c": "#8f8a78", "--label-c": "#cfc8b0", "--sky-muted": "#bdb59a",
    },
    sky: { ...CLEAR_SKY, star: "255,244,220", twinkleRgb: "255,240,205" },
  },
};

function themeFor(topic: string | undefined): TopicTheme {
  const key = (topic ?? "").toLowerCase();
  if (key === "whats-coming" || key === "other") return THEMES.general;
  return THEMES[key] ?? THEMES.general;
}

/**
 * The reading's themed symbols (Love: the heart stars), the same ones the press-and-hold on Your Day and the
 * preparing screen show, so they carry from the hold through preparing into the reading. Resolved the way the
 * preparing screen resolves them (from the intake: topic + area), so saved readings match too.
 */
function ambienceKeyFor(reading: { topic?: string; question?: string } | null): ThemeKey {
  try {
    const topic = (reading?.topic ?? "").toLowerCase();
    const area = topic === "general" || topic === "whats-coming" ? "other" : topic;
    return resolveThemeKey({ topic, area, question: reading?.question ?? "" } as unknown as Parameters<typeof resolveThemeKey>[0]);
  } catch {
    return "default" as ThemeKey;
  }
}

// ── Starfield (fixed behind the page), paced by the topic ─────────────────────

function ResultsStarfield({ reduceMotion = false, sky }: { reduceMotion?: boolean; sky: SkyConfig }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    type PStar = { x: number; y: number; r: number };
    type TStar = { x: number; y: number; r: number; ph: number; sp: number };
    type Glow = { x: number; y: number; r: number; ph: number };
    type Shooter = { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; len: number };

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const counts = [26, 16, 9].map((n) => Math.ceil(n * sky.density));
    const speeds = [0.04, 0.09, 0.16];
    const sizes = [0.5, 0.8, 1.2];
    const alphas = [0.28, 0.5, 0.75];
    const parallax: PStar[][] = counts.map((n, layer) =>
      Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * sizes[layer] + 0.3 })),
    );
    const twinkling: TStar[] = Array.from({ length: Math.ceil(34 * sky.density) }, () => ({
      x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.4, ph: Math.random() * Math.PI * 2, sp: Math.random() * 0.025 + 0.008,
    }));
    const glows: Glow[] = Array.from({ length: sky.glows }, () => ({ x: Math.random(), y: Math.random() * 0.9, r: 10 + Math.random() * 16, ph: Math.random() * 6.28 }));

    const shooters: Shooter[] = [];
    let tick = 0;
    let nextShoot = 360;
    let raf = 0;
    let running = !document.hidden;

    const frame = () => {
      if (!running) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      for (const g of glows) {
        g.ph += 0.004;
        const a = 0.05 + (Math.sin(g.ph) + 1) * 0.03;
        const gradient = ctx.createRadialGradient(g.x * w, g.y * h, 0, g.x * w, g.y * h, g.r);
        gradient.addColorStop(0, `rgba(${sky.glowRgb},${a})`);
        gradient.addColorStop(1, `rgba(${sky.glowRgb},0)`);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(g.x * w, g.y * h, g.r, 0, Math.PI * 2);
        ctx.fill();
      }

      parallax.forEach((layer, l) => {
        for (const star of layer) {
          star.x -= (speeds[l] * sky.drift) / w;
          if (star.x < 0) { star.x = 1; star.y = Math.random(); }
          ctx.fillStyle = `rgba(${sky.star},${alphas[l]})`;
          ctx.beginPath();
          ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      for (const star of twinkling) {
        star.ph += star.sp * sky.twinkle;
        const t = (Math.sin(star.ph) + 1) / 2;
        ctx.fillStyle = `rgba(${sky.twinkleRgb},${0.2 + t * 0.6})`;
        ctx.beginPath();
        ctx.arc(star.x * w, star.y * h, star.r * (0.7 + t * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }

      if (sky.shooters) {
        tick++;
        if (tick >= nextShoot) {
          shooters.push({
            x: Math.random() * w * 0.7, y: Math.random() * h * 0.35,
            vx: Math.random() * 2 + 3, vy: Math.random() * 1.5 + 1.5,
            life: 0, maxLife: 60 + Math.random() * 20, len: Math.random() * 40 + 50,
          });
          nextShoot = tick + 360 + Math.random() * 240;
        }
        for (let i = shooters.length - 1; i >= 0; i--) {
          const s = shooters[i];
          s.x += s.vx; s.y += s.vy; s.life++;
          let fade = 1;
          if (s.life < 10) fade = s.life / 10;
          else if (s.life > s.maxLife - 15) fade = Math.max(0, (s.maxLife - s.life) / 15);
          const mag = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
          const tailX = s.x - (s.vx / mag) * s.len;
          const tailY = s.y - (s.vy / mag) * s.len;
          const gradient = ctx.createLinearGradient(s.x, s.y, tailX, tailY);
          gradient.addColorStop(0, `rgba(${sky.twinkleRgb},${0.9 * fade})`);
          gradient.addColorStop(1, `rgba(${sky.star},0)`);
          ctx.strokeStyle = gradient;
          ctx.lineWidth = 1.6;
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(tailX, tailY); ctx.stroke();
          ctx.fillStyle = `rgba(255,255,255,${0.95 * fade})`;
          ctx.beginPath(); ctx.arc(s.x, s.y, 1.5, 0, Math.PI * 2); ctx.fill();
          if (s.life >= s.maxLife || s.x > w + 60 || s.y > h + 60) shooters.splice(i, 1);
        }
      }

      if (!reduceMotion) raf = requestAnimationFrame(frame);
    };
    frame();

    const handleVisibility = () => {
      running = !document.hidden;
      cancelAnimationFrame(raf);
      if (running) frame();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [reduceMotion, sky]);

  return <canvas ref={canvasRef} aria-hidden="true" className="rr-stars" />;
}

// ── Sections: v2 (from the engine) and legacy (plain text, older saved readings) ──

function str(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/** Like str(), but keeps line breaks: the dated blocks in unfolds and caution are line-based. */
function strLines(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\\n/g, "\n")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function readSections(raw: unknown): ViewSections | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const dates: ViewDate[] = Array.isArray(r.dates)
    ? (r.dates as unknown[])
        .map((d) => {
          const o = (d ?? {}) as Record<string, unknown>;
          const date = str(o.date).replace(/^\[\[\s*DATE\s*:\s*/i, "").replace(/\]\]$/, "").trim();
          const tag = str(o.tag).toLowerCase();
          if (!date || (tag !== "opportunity" && tag !== "caution")) return null;
          return { date, label: str(o.label) || (tag === "caution" ? "Heads up" : "Opportunity"), tag } as ViewDate;
        })
        .filter((d): d is ViewDate => d !== null)
        .slice(0, 3)
    : [];
  const caution = strLines(r.caution);
  const finale = typeof r.finale === "string"
    ? r.finale.replace(/\\n/g, "\n").split(/\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 2).join("\n")
    : "";
  const s: ViewSections = {
    focus: str(r.focus), glimpse: str(r.glimpse), unfolds: strLines(r.unfolds), dates,
    signs: str(r.signs), favor: str(r.favor), moves: str(r.moves),
    caution: caution && caution.toLowerCase() !== "null" ? caution : null,
    habit: str(r.habit), bottomLine: str(r.bottomLine), finale, followupQuestion: str(r.followupQuestion),
  };
  return s.glimpse || s.bottomLine ? s : null;
}

const TONES = new Set<DayTone>(["opportunity", "caution", "turning", "steady"]);

/** A part ({ contact, text }) when it has text, else null. */
function readPart(x: unknown): DayPart | null {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  return str(o.text) ? { contact: str(o.contact), text: str(o.text) } : null;
}

/**
 * A forecast reading's sections, or null when this is an older reading (no `days`).
 * forecast-v4 days carry prediction / support / pressure / action and the closing a `recap`; older forecasts
 * (one `text` per day, closing support / pressure / direction) are mapped onto the same layout.
 */
function readForecast(raw: unknown): ForecastView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.days)) return null;
  const days = (r.days as unknown[])
    .map((d) => {
      const o = (d ?? {}) as Record<string, unknown>;
      const date = str(o.date);
      const prediction = readPart(o.prediction) ?? (str(o.text) ? { contact: str(o.contact), text: str(o.text) } : null);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !prediction) return null;
      const tone = str(o.tone) as DayTone;
      const confidence = str(o.confidence).toUpperCase();
      const a = (o.action && typeof o.action === "object" ? o.action : {}) as Record<string, unknown>;
      return {
        date,
        key: o.key === true,
        tone: TONES.has(tone) ? tone : "steady",
        confidence: confidence === "HIGH" || confidence === "MODERATE" ? confidence : null,
        label: str(o.label),
        headline: str(o.headline),
        prediction,
        support: readPart(o.support),
        pressure: readPart(o.pressure),
        action: str(a.call) || str(a.how) ? { call: str(a.call), how: str(a.how) } : null,
      } as ForecastDayView;
    })
    .filter((d): d is ForecastDayView => d !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) return null;

  const c = (r.closing ?? {}) as Record<string, unknown>;
  const finale = typeof c.finale === "string"
    ? c.finale.replace(/\\n/g, "\n").split(/\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 2).join("\n")
    : "";
  let recap = Array.isArray(c.recap) ? (c.recap as unknown[]).map(str).filter(Boolean) : [];
  if (!recap.length) {
    // An older forecast: its closing (working for you · pushing against you · direction) becomes the recap.
    const support = readPart(c.support);
    const pressure = readPart(c.pressure);
    const balance = (pressure && c.pressure && typeof c.pressure === "object" ? (c.pressure as Record<string, unknown>).balance : null) as Record<string, unknown> | null;
    const call = balance ? str(balance.call).replace(/[.]+$/, "") : "";
    recap = [
      support ? `${support.contact ? `${support.contact}: ` : ""}${support.text}` : "",
      pressure ? `${pressure.contact ? `${pressure.contact}: ` : ""}${pressure.text}${call ? ` ${call}.` : ""}${balance && str(balance.how) ? ` ${str(balance.how)}` : ""}` : "",
      str(c.direction),
    ].filter(Boolean);
  }
  return { focus: str(r.focus), glimpse: str(r.glimpse), days, closing: { finale, recap }, followupQuestion: str(r.followupQuestion) };
}

/** The six-section reading, or null for every earlier kind. */
function readSixPart(raw: unknown): SixPartView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.layout !== "reading-v1") return null;
  const items = (v: unknown): LeadItem[] => (Array.isArray(v) ? (v as Array<Record<string, unknown> | null>) : [])
    .map((x) => ({ lead: str(x?.lead), text: str(x?.text) }))
    .filter((x) => x.lead || x.text);
  const h = (r.headings && typeof r.headings === "object" ? r.headings : {}) as Record<string, unknown>;
  const view: SixPartView = {
    title: str(r.title),
    span: str(r.span),
    headings: {
      forecast: str(h.forecast) || "Your Forecast",
      predictions: str(h.predictions) || "Specific Predictions by Date",
      natal: str(h.natal) || "Your Natal Configuration",
      transits: strLines(h.transits) || "Current Transits vs.\nYour Natal Chart",
      guidance: str(h.guidance) || "Actionable Guidance",
      recap: str(h.recap) || "Reading Recap",
    },
    forecast: str(r.forecast),
    predictions: items(r.predictions),
    natal: str(r.natal),
    transits: str(r.transits),
    guidance: items(r.guidance),
    recap: str(r.recap),
    stars: (Array.isArray(r.stars) ? (r.stars as Array<Record<string, unknown> | null>) : [])
      .filter((x) => typeof x?.name === "string" && typeof x?.longitude === "number" && Number.isFinite(x.longitude))
      .map((x) => ({ name: x!.name as string, longitude: x!.longitude as number, shown: x!.shown === true })),
    ascendant: typeof r.ascendant === "number" && Number.isFinite(r.ascendant) ? r.ascendant : null,
  };
  return view.forecast ? view : null;
}

const LEGACY_HEADERS = [
  "The First Glimpse", "When It Unfolds", "The Turning Point", "Turning Point", "What's in Your Favor",
  "Confirmation", "The Prediction", "Where You Are Now", "Why This Is Happening", "Why This Is Active Now",
  "Why This Is Active", "What Happens Next", "How This Is Most Likely To Show Up", "Dated Windows", "Timing",
  "The Directive", "Your Move", "Bottom Line",
] as const;
type LegacyBucket = "glimpse" | "unfolds" | "signs" | "favor" | "moves" | "bottomLine";
const LEGACY_BUCKET: Record<string, LegacyBucket> = {
  "When It Unfolds": "unfolds", "Dated Windows": "unfolds", "Timing": "unfolds",
  "The Turning Point": "signs", "Turning Point": "signs", "What Happens Next": "signs", "How This Is Most Likely To Show Up": "signs",
  "What's in Your Favor": "favor",
  "The Directive": "moves", "Your Move": "moves",
  "Bottom Line": "bottomLine",
};
const DATE_LEAD_RE = /^\s*\[\[DATE:\s*([^\]]+)\]\]\s*[—–-]?\s*/i;
const WINDOW_TAG_RE = /^\s*(opportunity|caution)\s*:\s*/i;
/** Old directive lines: "DROP: …", "EXECUTE BY [[DATE: X]]: …", "LOCK IN BY [[DATE: X]]: …". */
const DIRECTIVE_RE = /^\s*(?:DROP|(?:EXECUTE|LOCK\s+IN)\s+BY\s+((?:\[\[[^\]]*\]\]|[^:\n])+?))\s*:\s*/i;

/** Older plain-text readings, mapped onto the v2 layout. */
function legacyToSections(content: string, title: string): ViewSections {
  const buckets: Record<LegacyBucket, string[]> = { glimpse: [], unfolds: [], signs: [], favor: [], moves: [], bottomLine: [] };
  const dates: ViewDate[] = [];
  let focus = "";
  let bucket: LegacyBucket = "glimpse";

  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  for (const rawLine of lines) {
    let line = rawLine.trim().replace(/^#{1,6}\s+/, "").replace(/\*\*/g, "").replace(/^Part\s*\d+\s*[:—–-]\s*/i, "");
    if (!line) continue;
    const header = LEGACY_HEADERS.find((h) => new RegExp(`^${h.replace(/'/g, "['’]")}\\s*[:—–-]?\\s*$`, "i").test(line)
      || new RegExp(`^${h.replace(/'/g, "['’]")}\\s*[:—–-]\\s+`, "i").test(line));
    if (header) {
      bucket = LEGACY_BUCKET[header] ?? "glimpse";
      line = line.replace(new RegExp(`^${header.replace(/'/g, "['’]")}\\s*[:—–-]?\\s*`, "i"), "");
      if (!line) continue;
    }
    const f = line.match(/^FOCUS\s*:\s*(.+)$/i);
    if (f) { focus = f[1].trim(); continue; }

    if (bucket === "unfolds") {
      const d = line.match(DATE_LEAD_RE);
      if (d) {
        const rest = line.slice(d[0].length);
        const tag = rest.match(WINDOW_TAG_RE);
        if (dates.length < 3) dates.push({ date: d[1].trim(), label: tag ? (tag[1].toLowerCase() === "caution" ? "Heads up" : "Opportunity") : "Key date", tag: tag?.[1].toLowerCase() === "caution" ? "caution" : "opportunity" });
        const said = rest.replace(WINDOW_TAG_RE, "").trim();
        buckets.unfolds.push(`On [[DATE: ${d[1].trim()}]], ${said.charAt(0).toLowerCase()}${said.slice(1)}`);
        continue;
      }
      buckets.unfolds.push(line.replace(/^(Why|Do)\s*:\s*/i, ""));
      continue;
    }
    if (bucket === "moves") {
      const item = line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "");
      const directive = item.match(DIRECTIVE_RE);
      const by = directive?.[1]?.trim();
      const text = directive ? item.slice(directive[0].length) : item.replace(DATE_LEAD_RE, (_m, d: string) => `By [[DATE: ${d.trim()}]], `);
      buckets.moves.push(by ? `By ${by}, ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text);
      continue;
    }
    buckets[bucket].push(line);
  }

  const join = (parts: string[]) => parts.join(" ").replace(/\s+/g, " ").trim();
  return {
    focus: focus || title,
    glimpse: join(buckets.glimpse),
    unfolds: join(buckets.unfolds),
    dates,
    signs: join(buckets.signs),
    favor: join(buckets.favor),
    moves: join(buckets.moves),
    caution: null,
    habit: "",
    bottomLine: join(buckets.bottomLine),
    finale: "",
    followupQuestion: "",
  };
}

// ── Text helpers ──────────────────────────────────────────────────────────────

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function hashKey(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** "December 14" → { mon: "Dec", day: "14" }; "December 20-24" → day "20–24". */
function splitDate(date: string): { mon: string; day: string } | null {
  // ISO from the calculator: "2026-12-14" → Dec 14 (also "2026-12-14 to 2026-12-18").
  const iso = date.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s*(?:to|[-–—])\s*\d{4}-\d{1,2}-(\d{1,2}))?/);
  if (iso) {
    const mi = Number(iso[2]) - 1;
    if (mi < 0 || mi > 11) return null;
    const mon = MONTHS[mi].slice(0, 3).replace(/^./, (c) => c.toUpperCase());
    const d1 = String(Number(iso[3]));
    return { mon, day: iso[4] ? `${d1}–${Number(iso[4])}` : d1 };
  }
  const m = date.trim().match(/^([A-Za-z]{3,})\.?\s+(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?/);
  if (!m) return null;
  const idx = MONTHS.findIndex((name) => name.startsWith(m[1].toLowerCase().slice(0, 3)));
  if (idx < 0) return null;
  const mon = MONTHS[idx].slice(0, 3).replace(/^./, (c) => c.toUpperCase());
  return { mon, day: m[3] ? `${m[2]}–${m[3]}` : m[2] };
}

function shortDate(date: string): string {
  const d = splitDate(date);
  return d ? `${d.mon} ${d.day}` : date;
}

function dateKey(date: string): string {
  const d = splitDate(date);
  return (d ? `${d.mon}${d.day}` : date).toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Sentences, keeping their punctuation and spacing. */
function sentences(text: string): string[] {
  return text.match(/[^.!?]+(?:[.!?]+["”’)]*)?\s*/g) ?? [text];
}

/** Text with [[DATE: X]] markers as pills (caution pills in the warning tone). */
function withPills(text: string, caution = false): React.ReactNode[] {
  return text.split(/(\[\[\s*DATE\s*:\s*[^\]]+\]\])/gi).map((part, i) => {
    const m = part.match(/\[\[\s*DATE\s*:\s*([^\]]+)\]\]/i);
    if (!m) return <React.Fragment key={i}>{part}</React.Fragment>;
    return <span key={i} className={`date-pill${caution ? " caution" : ""}`}>{shortDate(m[1])}</span>;
  });
}

/** First "but" in the topic colour, and a closing "Here's how…" line in italics. */
function GlimpseText({ text }: { text: string }) {
  const all = sentences(text);
  const last = all[all.length - 1] ?? "";
  const segue = /^\s*here'?s how\b/i.test(last) ? last : "";
  const body = segue ? all.slice(0, -1).join("") : text;
  const parts = body.split(/\bbut\b/);
  return (
    <>
      {parts.length > 1 ? (
        <>
          {withPills(parts[0])}
          <em className="but">but</em>
          {withPills(parts.slice(1).join("but"))}
        </>
      ) : (
        withPills(body)
      )}
      {segue && <span className="segue">{segue.trim()}</span>}
    </>
  );
}

/** Sentences that carry a date become anchors the dates card can jump to. */
function AnchoredText({ text, caution = false }: { text: string; caution?: boolean }) {
  return (
    <>
      {sentences(text).map((sentence, i) => {
        const m = sentence.match(/\[\[\s*DATE\s*:\s*([^\]]+)\]\]/i);
        return m ? (
          <span key={i} className="hl" data-date={dateKey(m[1])}>{withPills(sentence, caution)}</span>
        ) : (
          <React.Fragment key={i}>{withPills(sentence, caution)}</React.Fragment>
        );
      })}
    </>
  );
}

/** A source line that carries a calendar date ("exact on …", "stations direct on …", "on December 11, 2026"). */
const DATED_SOURCE_RE = /\bon\s+(?:[A-Z][a-z]+\s+\d{1,2}\b|\d{4}-\d{2}-\d{2})/;

const TIMING_LEAD = /^(This week|This weekend|Today|Tonight|Tomorrow|Next week|Right now|Over the next few days)\b/;

/** A Take Action move: its opening timing ("This week") in the topic colour. */
function MoveText({ text }: { text: string }) {
  const lead = text.match(TIMING_LEAD);
  if (!lead) return <AnchoredText text={text} />;
  return (
    <>
      <span className="when">{lead[0]}</span>
      <AnchoredText text={text.slice(lead[0].length)} />
    </>
  );
}

/** The caution: its first clause (up to the first comma after the date) in the warning tone. */
function CautionText({ text }: { text: string }) {
  const marker = text.search(/\]\]/);
  const comma = text.indexOf(",", marker >= 0 ? marker : 0);
  if (comma < 0) return <span className="cold"><AnchoredText text={text} caution /></span>;
  return (
    <>
      <span className="cold"><AnchoredText text={text.slice(0, comma + 1)} caution /></span>
      <AnchoredText text={text.slice(comma + 1)} />
    </>
  );
}

// ── Prediction blocks (engine v2.1) ───────────────────────────────────────────
//
//   [[DATE: Dec 14]] · Opportunity · HIGH
//   What happens: …
//   Why: …
//   Do: …
//
// A header whose date was removed by the safety net reads "Soon · Opportunity · HIGH".
// Text outside a block (e.g. the closing "After that:" line) renders as normal prose.
// Readings without blocks (older v2 readings) fall back to the old paragraph view.

type BlockKind = "opportunity" | "turning" | "caution";

interface PredictionBlock {
  date: string | null;
  kind: BlockKind;
  confidence: string | null;
  rows: Array<{ label: "What happens" | "Why" | "Do" | null; text: string }>;
}

type BlockPiece = { type: "block"; block: PredictionBlock } | { type: "text"; text: string };

const BLOCK_HEADER_RE =
  /^\s*(?:\[\[\s*DATE\s*:\s*([^\]]+)\]\]|soon)\s*[·•|—–-]\s*(opportunity|turning\s*point|caution)\b(?:\s*[·•|—–-]\s*(high|moderate|thematic)\b)?\s*$/i;
const BLOCK_ROW_RE = /^\s*(What happens|Why|Do)\s*:\s*/i;

/**
 * The model sometimes writes a block on ONE line ("[[DATE: X]] · Opportunity · HIGH What happens: … Why: … Do: …").
 * Put each part on its own line first, so a one-line block still renders as a block.
 */
function normalizeBlockText(text: string): string {
  return text
    .replace(/\s*(\[\[\s*DATE\s*:[^\]]+\]\]\s*[·•|]\s*(?:Opportunity|Turning\s*point|Caution)\b)/gi, "\n\n$1")
    .replace(/\b(HIGH|MODERATE|THEMATIC)\s+(?=What happens\s*:)/g, "$1\n")
    .replace(/\s+(What happens|Why|Do|After that)\s*:\s*/g, (_m, label: string) => `\n${label}: `)
    .replace(/^\n+/, "");
}

function parseBlocks(input: string): BlockPiece[] {
  const text = normalizeBlockText(input);
  const pieces: BlockPiece[] = [];
  let current: PredictionBlock | null = null;
  const pushText = (line: string) => {
    const last = pieces[pieces.length - 1];
    if (last?.type === "text") last.text += " " + line;
    else pieces.push({ type: "text", text: line });
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) { current = null; continue; }
    const h = line.match(BLOCK_HEADER_RE);
    if (h) {
      const kindWord = h[2].toLowerCase();
      current = {
        date: h[1]?.trim() ?? null,
        kind: kindWord.startsWith("caution") ? "caution" : kindWord.startsWith("turning") ? "turning" : "opportunity",
        confidence: h[3] ? h[3].toUpperCase() : null,
        rows: [],
      };
      pieces.push({ type: "block", block: current });
      continue;
    }
    const row = line.match(BLOCK_ROW_RE);
    if (current && row) {
      const label = row[1].toLowerCase() === "why" ? "Why" : row[1].toLowerCase() === "do" ? "Do" : "What happens";
      current.rows.push({ label, text: line.slice(row[0].length) });
    } else if (current && current.rows.length > 0 && !/^after that\s*:/i.test(line)) {
      // A wrapped continuation of the previous row.
      current.rows[current.rows.length - 1].text += " " + line;
    } else {
      current = null;
      pushText(line);
    }
  }
  return pieces;
}

function hasBlocks(text: string | null | undefined): boolean {
  return !!text && parseBlocks(text).some((p) => p.type === "block");
}

const KIND_LABEL: Record<BlockKind, string> = { opportunity: "Opportunity", turning: "Turning point", caution: "Caution" };

function PredictionBlocks({ text }: { text: string }) {
  return (
    <div className="pblocks">
      {parseBlocks(text).map((piece, i) => {
        if (piece.type === "text") {
          const after = piece.text.match(/^after that\s*:\s*/i);
          return (
            <p key={i} className="flowtext pb-after">
              {after ? <><span className="when">After that:</span> <AnchoredText text={piece.text.slice(after[0].length)} /></> : <AnchoredText text={piece.text} />}
            </p>
          );
        }
        const b = piece.block;
        const caution = b.kind === "caution";
        return (
          <article
            key={i}
            className={`pblock ${b.kind}`}
            data-date={b.date ? dateKey(b.date) : undefined}
            aria-label={`${b.date ? shortDate(b.date) : "Soon"}: ${KIND_LABEL[b.kind]}${b.confidence ? `, ${b.confidence.toLowerCase()} confidence` : ""}`}
          >
            <header className="pb-head">
              {b.date ? <span className={`date-pill${caution ? " caution" : ""}`}>{shortDate(b.date)}</span> : <span className="date-pill">Soon</span>}
              <span className="pb-kind">{KIND_LABEL[b.kind]}</span>
              {b.confidence && <span className={`pb-conf ${b.confidence.toLowerCase()}`}>{b.confidence === "HIGH" ? "High confidence" : b.confidence === "MODERATE" ? "Likely" : "Theme"}</span>}
            </header>
            {b.rows.map((r, j) => (
              <p key={j} className={`pb-row${r.label === "Why" ? " why" : ""}${r.label === "Do" ? " do" : ""}`}>
                {r.label && <span className="pb-label">{r.label === "What happens" ? "What happens" : r.label}</span>}
                <span className="pb-text">{withPills(r.text, caution)}</span>
              </p>
            ))}
          </article>
        );
      })}
    </div>
  );
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** Adds `seen` once an element first comes into view (for one-time reveals). Returns a callback ref,
 *  so it works for elements that only appear after the reading has loaded. */
function useSeenOnce<T extends HTMLElement>(threshold: number): [(el: T | null) => void, boolean] {
  const [el, setEl] = useState<T | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [el, seen, threshold]);
  return [setEl, seen];
}

const HEART = "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z";

function TopicIcon({ icon }: { icon: TopicTheme["icon"] }) {
  if (icon === "heart") return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={HEART} /></svg>;
  if (icon === "wallet")
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
        <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
      </svg>
    );
  return null;
}

function Ornament({ heart }: { heart: boolean }) {
  return heart ? (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" style={{ verticalAlign: -1 }} aria-hidden="true"><path d={HEART} /></svg>
  ) : (
    <>✦</>
  );
}

// ── The dated readings ────────────────────────────────────────────────────────

const TONE_LABEL: Record<DayTone, string> = { opportunity: "Opportunity", caution: "Caution", turning: "Turning point", steady: "The day" };
/** Local midnight of a YYYY-MM-DD date (calendar arithmetic only). */
const dayOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"]; const v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
/** "Sunday · December 27th" */
function dayLine(iso: string): string {
  const d = new Date(dayOf(iso));
  return `${d.toLocaleDateString("en-US", { weekday: "long" })} · ${d.toLocaleDateString("en-US", { month: "long" })} ${ordinal(d.getDate())}`;
}

/** A labelled part of a dated reading: Working for you / Pushing against you. */
function DayPartView({ kind, label, part }: { kind: "for" | "against"; label: string; part: DayPart }) {
  return (
    <div className={`cp ${kind}`}>
      <p className="cp-label">{label}{part.contact && <span className="cp-contact">{part.contact}</span>}</p>
      <p className="flowtext"><AnchoredText text={part.text} caution={kind === "against"} /></p>
    </div>
  );
}

/**
 * One dated reading, in the closing's layout: the tone, the headline (the main header), the date, then
 * Prediction (the lead, marked), Working for you, Pushing against you and Action. Reveals once, like the recap.
 */
function DayReading({ day, heart, reduceMotion }: { day: ForecastDayView; heart: boolean; reduceMotion: boolean }) {
  const [ref, seen] = useSeenOnce<HTMLElement>(0.25);
  const caution = day.tone === "caution";
  return (
    <section
      ref={ref}
      className={`part landing closing day-land ${day.tone}${reduceMotion ? "" : " armed"}${seen ? " seen" : ""}`}
      data-date={dateKey(day.date)}
      aria-label={`${TONE_LABEL[day.tone]}: ${day.headline}, ${dayLine(day.date)}`}
    >
      <div className="finale-orn" aria-hidden="true"><i /><b><Ornament heart={heart} /></b><i /></div>
      <p className={`dl-date ${caution ? "against" : "for"}`}>{TONE_LABEL[day.tone]}</p>
      {day.headline && <h2 className="finale-head">{day.headline}</h2>}
      <p className="dl-day">{dayLine(day.date)}</p>

      {/* The Prediction: the lead of the day, marked without a container. */}
      <div className="cp prediction">
        <p className="cp-label">
          <span className={`pred-star${heart ? " heart" : ""}`} aria-hidden="true">
            {heart ? <svg viewBox="0 0 24 24" fill="currentColor"><path d={HEART} /></svg> : "✦"}
          </span>
          <span className="pred-word">Prediction</span>
          {day.prediction.contact && <span className="cp-contact">{day.prediction.contact}</span>}
          <i className="pred-rule" aria-hidden="true" />
        </p>
        <p className="flowtext">{withPills(day.prediction.text)}</p>
      </div>

      {day.support && <DayPartView kind="for" label="Working for you" part={day.support} />}
      {day.pressure && <DayPartView kind="against" label="Pushing against you" part={day.pressure} />}
      {day.action && (
        <div className="cp action">
          <p className="cp-label">Action</p>
          <p className="flowtext">
            {day.action.call && <b>{day.action.call.replace(/[.]+$/, "")}.</b>}{day.action.call && day.action.how ? " " : ""}
            {day.action.how && <AnchoredText text={day.action.how} />}
          </p>
        </div>
      )}
    </section>
  );
}

// ── The six-section reading ───────────────────────────────────────────────────

/** Prose with its [[highlights]] in the topic colour. */
function Highlighted({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\[\[[^[\]]+\]\])/g).map((part, i) =>
        part.startsWith("[[") ? <span key={i} className="mark">{part.slice(2, -2)}</span> : <React.Fragment key={i}>{part}</React.Fragment>,
      )}
    </>
  );
}

function LeadList({ items }: { items: LeadItem[] }) {
  return (
    <ol className="guide">
      {items.map((x, i) => (
        <li key={i}><span className="mark">{x.lead}</span> {x.text}</li>
      ))}
    </ol>
  );
}

/** One section: divider, italic title, content. Sweeps in once, as it comes into view. */
function ReadingSection({ title, heart, reduceMotion, last = false, children }: {
  title: string; heart: boolean; reduceMotion: boolean; last?: boolean; children: React.ReactNode;
}) {
  const [ref, seen] = useSeenOnce<HTMLElement>(0.12);
  return (
    <section ref={ref} className={`part landing closing${last ? " last" : ""}${reduceMotion ? "" : " armed"}${seen ? " seen" : ""}`}>
      <div className="finale-orn" aria-hidden="true"><i /><b><Ornament heart={heart} /></b><i /></div>
      <h2 className="finale-head">
        {title.split("\n").map((line, i) => <React.Fragment key={i}>{i > 0 && <br />}{line}</React.Fragment>)}
      </h2>
      {children}
    </section>
  );
}

/** How far each planet sits from the centre and how large its star is, so the shape reads as a constellation. */
const STAR_LOOK: Record<string, [number, number]> = {
  Sun: [0.7, 4.6], Moon: [0.78, 4], Mercury: [0.86, 2.8], Venus: [0.95, 3.6], Mars: [0.98, 3.4],
  Jupiter: [0.98, 2.6], Saturn: [0.8, 2.2], Uranus: [0.88, 2.2], Neptune: [0.74, 2.2], Pluto: [0.68, 2.2],
};

/** The reader's placements at their real angles around the chart (the Ascendant is on the left). */
function Constellation({ stars, ascendant, labelled }: { stars: NatalStar[]; ascendant: number | null; labelled: boolean }) {
  if (stars.length < 3) return null;
  const [w, h, cx, cy, rx, ry] = labelled ? [300, 190, 150, 95, 122, 70] : [400, 320, 200, 178, 186, 122];
  // Draw round the chart, leaving the widest gap open so the line never closes on itself.
  const sorted = [...stars].sort((a, b) => a.longitude - b.longitude);
  let first = 0, widest = -1;
  sorted.forEach((s, i) => {
    const before = sorted[(i + sorted.length - 1) % sorted.length];
    const gap = (s.longitude - before.longitude + 360) % 360;
    if (gap > widest) { widest = gap; first = i; }
  });
  const points = [...sorted.slice(first), ...sorted.slice(0, first)].map((s) => {
    const [distance, size] = STAR_LOOK[s.name] ?? [0.85, 2.4];
    const angle = ((180 + s.longitude - (ascendant ?? 0)) * Math.PI) / 180;
    return { ...s, size, x: cx + Math.cos(angle) * rx * distance, y: cy - Math.sin(angle) * ry * distance };
  });
  // Labels on the same side keep clear of each other when planets sit close together.
  const labels = points.filter((q) => labelled && q.shown).map((q) => {
    // Near the top the line runs sideways, so the name sits above its star.
    const above = q.y < cy - 30;
    return { name: q.name, above, left: q.x < cx, x: above ? q.x : q.x + (q.x < cx ? -11 : 11), y: above ? q.y - 13 : q.y + 5 };
  });
  for (const left of [true, false]) {
    const side = labels.filter((l) => !l.above && l.left === left).sort((a, b) => a.y - b.y);
    for (let i = 1; i < side.length; i++) if (Math.abs(side[i].x - side[i - 1].x) < 60) side[i].y = Math.max(side[i].y, side[i - 1].y + 17);
  }
  return (
    <svg
      className={`con ${labelled ? "named" : "back"}`}
      viewBox={`0 0 ${w} ${h}`}
      {...(labelled ? { role: "img", "aria-label": `Your chart as a constellation: ${labels.map((l) => l.name).join(", ")}` } : { "aria-hidden": true })}
    >
      <path className="ln" pathLength={1} d={points.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join("")} />
      {points.map((q, i) => (
        <g key={q.name} className="st" style={{ "--i": i } as React.CSSProperties}>
          <circle cx={q.x} cy={q.y} r={q.size * 3.2} className="halo" />
          <circle cx={q.x} cy={q.y} r={q.size * (labelled ? 0.8 : 1)} className={q.shown ? "on" : undefined} />
        </g>
      ))}
      {labels.map((l) => (
        <text key={l.name} x={l.x} y={l.y} textAnchor={l.above ? "middle" : l.left ? "end" : "start"}>{l.name}</text>
      ))}
    </svg>
  );
}

/** The large title: 60px, smaller only when its longest word wouldn't fit the screen. */
function titleSize(title: string): string {
  const longest = Math.max(1, ...title.split(/\s+/).map((x) => x.length));
  return `min(60px, 15.5vw, calc(min(100vw - 36px, 424px) / ${(longest * 0.54).toFixed(2)}))`;
}

function SixPartHero({ view, theme }: { view: SixPartView; theme: TopicTheme }) {
  return (
    <section className="hero hx">
      {(CONSTELLATION === "both" || CONSTELLATION === "title") && <Constellation stars={view.stars} ascendant={view.ascendant} labelled={false} />}
      <span className={`pill${theme.icon ? " has-icon" : ""}`}><TopicIcon icon={theme.icon} />{theme.label}</span>
      <h1 className="focus" style={{ fontSize: titleSize(view.title) }}>{view.title}</h1>
      {view.span && <p className="span">{view.span}</p>}
    </section>
  );
}

function SixPartReading({ view, heart, reduceMotion, sources }: { view: SixPartView; heart: boolean; reduceMotion: boolean; sources: React.ReactNode }) {
  const shared = { heart, reduceMotion };
  return (
    <>
      <ReadingSection title={view.headings.forecast} {...shared}><p className="flowtext"><Highlighted text={view.forecast} /></p></ReadingSection>
      {view.predictions.length > 0 && <ReadingSection title={view.headings.predictions} {...shared}><LeadList items={view.predictions} /></ReadingSection>}
      {view.natal && (
        <ReadingSection title={view.headings.natal} {...shared}>
          {(CONSTELLATION === "both" || CONSTELLATION === "natal") && <Constellation stars={view.stars} ascendant={view.ascendant} labelled />}
          <p className="flowtext"><Highlighted text={view.natal} /></p>
        </ReadingSection>
      )}
      {view.transits && <ReadingSection title={view.headings.transits} {...shared}><p className="flowtext"><Highlighted text={view.transits} /></p></ReadingSection>}
      {view.guidance.length > 0 && <ReadingSection title={view.headings.guidance} {...shared}><LeadList items={view.guidance} /></ReadingSection>}
      <ReadingSection title={view.headings.recap} last {...shared}>
        {view.recap && <p className="flowtext"><Highlighted text={view.recap} /></p>}
        <div className="recap-rule" aria-hidden="true" />
        {sources}
      </ReadingSection>
    </>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ReadingResultsPage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [hasEntered, setHasEntered] = useState(false);
  const [reading, setReading] = useState<StoredReading | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showSources, setShowSources] = useState(false);
  const [followups, setFollowups] = useState<FollowupEntry[]>([]);
  const [followupQuestion, setFollowupQuestion] = useState("");
  const [isGeneratingFollowup, setIsGeneratingFollowup] = useState(false);
  const [followupError, setFollowupError] = useState<string | null>(null);
  const [creditsRefresh, setCreditsRefresh] = useState(0);
  const [credits, setCredits] = useState<UserCredits | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [viewingSavedReading, setViewingSavedReading] = useState(false);
  const [listenOpen, setListenOpen] = useState(false);
  const [listenTried, setListenTried] = useState(false);

  // ── Reply system state ──
  const [freeRepliesUsed, setFreeRepliesUsed] = useState(0);
  const [replyCreditsRemaining, setReplyCreditsRemaining] = useState<number | null>(null);
  const [showPaywall, setShowPaywall] = useState(false);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [justPurchased, setJustPurchased] = useState(false);
  const [replyQty, setReplyQty] = useState(1);

  const followupEndRef = useRef<HTMLDivElement | null>(null);
  const askInputRef = useRef<HTMLTextAreaElement | null>(null);
  const hasMarkedComplete = useRef(false);
  const listenTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [datesRef, datesSeen] = useSeenOnce<HTMLDivElement>(0.6);
  const [recapRef, recapSeen] = useSeenOnce<HTMLElement>(0.25);
  const [askRef, askSeen] = useSeenOnce<HTMLDivElement>(0.6);

  const readingKey = useMemo(() => {
    const p = reading?.pages?.[0];
    return p ? hashKey(p.title + "::" + p.content) : "";
  }, [reading]);

  useEffect(() => {
    let cancelled = false;
    const openReading = async () => {
      try {
        const savedId = new URLSearchParams(window.location.search).get("saved");
        if (savedId) {
          setViewingSavedReading(true);
          const saved = await getSavedReading(savedId);
          if (!saved) {
            router.replace("/readings");
            return;
          }
          if (!cancelled) {
            setReading(saved.reading);
            setFollowups(saved.followups ?? []);
          }
          return;
        }
        const stored = loadReading();
        if (!stored) {
          router.replace("/reading/intake");
          return;
        }
        if (!cancelled) setReading(stored);
      } catch {
        // The recovery view below handles an unreadable stored reading.
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void openReading();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (isLoading || !reading) return;
    const frame = window.requestAnimationFrame(() => setHasEntered(true));
    return () => window.cancelAnimationFrame(frame);
  }, [isLoading, reading]);

  useEffect(() => {
    if (!reading || !readingKey || viewingSavedReading) return;
    if ((reading as { isSafeResponse?: boolean }).isSafeResponse) {
      hasMarkedComplete.current = true;
      return;
    }
    const completedFlag = "dfp_reading_done_" + readingKey;
    try {
      if (localStorage.getItem(completedFlag) === "1") {
        hasMarkedComplete.current = true;
        return;
      }
    } catch {
      // localStorage unavailable — fall through to the in-session guard.
    }
    if (!hasMarkedComplete.current) {
      hasMarkedComplete.current = true;
      fetch("/api/user/reading-complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: reading.topic }),
      })
        .then((res) => {
          if (!res.ok) throw new Error("reading-complete failed");
          try {
            localStorage.setItem(completedFlag, "1");
          } catch {
            // ignore persistence failure
          }
        })
        .catch(() => {
          hasMarkedComplete.current = false;
        });
    }
  }, [reading, readingKey, viewingSavedReading]);

  useEffect(() => {
    if (!reading || !readingKey) return;
    try {
      const prev = localStorage.getItem("dfp_last_reading_key") ?? "";
      if (prev && prev !== readingKey) {
        localStorage.removeItem(`dfp_followups_${prev}`);
        localStorage.removeItem(`dfp_free_used_${prev}`);
        localStorage.removeItem(`dfp_paywall_${prev}`);
      }
      localStorage.setItem("dfp_last_reading_key", readingKey);
    } catch {
      // ignore
    }
    try {
      const used = Number(localStorage.getItem(`dfp_free_used_${readingKey}`) ?? 0);
      setFreeRepliesUsed(Number.isFinite(used) ? Math.max(0, used) : 0);
    } catch {
      setFreeRepliesUsed(0);
    }
    try {
      const raw = localStorage.getItem(`dfp_followups_${readingKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed))
          setFollowups(
            parsed.filter(
              (entry): entry is FollowupEntry =>
                !!entry && typeof entry.id === "string" && typeof entry.question === "string" &&
                typeof entry.title === "string" && typeof entry.content === "string",
            ),
          );
      }
    } catch {
      // ignore malformed cache
    }

    let cameFromSuccess = false;
    try {
      const params = new URLSearchParams(window.location.search);
      const returnedMode = params.get("mode");
      cameFromSuccess =
        params.get("payment") === "success" &&
        (returnedMode === "cart" || returnedMode === "reply_pack");
    } catch {
      // ignore
    }
    if (cameFromSuccess) {
      setJustPurchased(true);
      setShowPaywall(false);
      try {
        localStorage.removeItem(`dfp_paywall_${readingKey}`);
      } catch {
        // ignore
      }
    } else {
      try {
        setShowPaywall(localStorage.getItem(`dfp_paywall_${readingKey}`) === "1");
      } catch {
        setShowPaywall(false);
      }
    }
    try {
      // Drop only the checkout params, so ?saved=… survives the return from Stripe.
      const url = new URL(window.location.href);
      if (url.searchParams.has("payment")) {
        ["payment", "mode", "plan"].forEach((key) => url.searchParams.delete(key));
        window.history.replaceState({}, "", url.pathname + url.search);
      }
    } catch {
      // ignore
    }
    setReplyCreditsRemaining(null);
  }, [reading, readingKey]);

  useEffect(() => {
    const fetchCredits = async () => {
      try {
        const res = await fetch("/api/user/credits");
        if (!res.ok) return;
        const data = await res.json();
        setCredits({
          credits: Number(data.credits ?? 0),
          isSubscribed: data.isSubscribed === true,
          freeRepliesRemaining: Number(data.freeRepliesRemaining ?? 0),
          replyCredits: Number(data.replyCredits ?? 0),
          repliesPerConversation:
            typeof data.membershipEntitlements?.repliesPerConversation === "number"
              ? data.membershipEntitlements.repliesPerConversation
              : null,
        });
      } catch {
        // silent
      }
    };
    fetchCredits();
  }, [followups.length, creditsRefresh]);

  useEffect(() => () => clearTimeout(listenTimer.current), []);

  const page = reading?.pages?.[0] ?? null;
  const theme = themeFor(reading?.topic);
  const ambienceKey = useMemo(() => ambienceKeyFor(reading as { topic?: string; question?: string } | null), [reading]);

  const sixPart = useMemo<SixPartView | null>(() => (page ? readSixPart((page as { sections?: unknown }).sections) : null), [page]);
  const forecast = useMemo<ForecastView | null>(() => (page && !sixPart ? readForecast((page as { sections?: unknown }).sections) : null), [page, sixPart]);
  const view = useMemo<ViewSections | null>(() => {
    if (!page || forecast || sixPart) return null;
    return readSections((page as { sections?: unknown }).sections) ?? (page.content ? legacyToSections(page.content, page.title) : null);
  }, [page, forecast, sixPart]);

  const readingCareNote = (() => {
    const note = (reading as { careNote?: unknown } | null)?.careNote;
    return typeof note === "string" && note.trim() ? note : null;
  })();
  const isSafeResponse = (reading as { isSafeResponse?: boolean } | null)?.isSafeResponse === true;
  const suggestedQuestion = forecast?.followupQuestion || view?.followupQuestion || "";

  const handleSaveReading = async () => {
    if (!reading || !page || isDownloading) return;
    setIsDownloading(true);
    setDownloaded(false);
    setSaveError(null);
    try {
      await saveReadingLocally({
        id: `reading-${readingKey}`,
        savedAt: new Date().toISOString(),
        topic: reading.topic || "Reading",
        title: page.title || "Your Reading",
        reading,
        followups,
      });
      setDownloaded(true);
    } catch {
      setSaveError("This reading could not be saved. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleFollowup = async () => {
    const question = followupQuestion.trim();
    if (!question || isGeneratingFollowup || !reading || !page) return;
    setIsGeneratingFollowup(true);
    setFollowupError(null);
    try {
      const chart = loadChart();
      if (!chart?.chartData) {
        setFollowupError("Chart data missing. Please recalculate your chart.");
        return;
      }
      const conversationHistory = followups.map((f) => `Q: ${f.question}\nA: ${f.content}`).join("\n\n");
      const response = await fetch("/api/readings/followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          originalReading: page.content,
          originalTitle: page.title,
          topic: reading.topic,
          tropical: chart.chartData.tropical,
          sidereal: chart.chartData.sidereal,
          transits: chart.chartData.transits,
          transitAspects: chart.chartData.transitAspects,
          profection: chart.chartData.profection,
          progressions: chart.chartData.progressions,
          solarArcs: chart.chartData.solarArcs,
          upcomingTrigger: chart.chartData.upcomingTrigger,
          planetaryStations: chart.chartData.planetaryStations,
          solarReturn: chart.chartData.solarReturn,
          moonPhase: chart.chartData.moonPhase,
          extendedPoints: chart.chartData.extendedPoints,
          houseRulers: chart.chartData.houseRulers,
          mutualReceptions: chart.chartData.mutualReceptions,
          synodicCycles: chart.chartData.synodicCycles,
          midpoints: chart.chartData.midpoints,
          transitsToAngles: chart.chartData.transitsToAngles,
          essentialDignities: chart.chartData.essentialDignities,
          lunarReturn: chart.chartData.lunarReturn,
          eclipseActivations: chart.chartData.eclipseActivations,
          dispositorTree: chart.chartData.dispositorTree,
          conversationHistory: conversationHistory || undefined,
          freeRepliesUsed,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 402 || data.code === "NEEDS_REPLY_PACK" || data.code === "NEEDS_REPLY_CREDITS") {
        if (typeof data.includedRepliesUsed === "number") setFreeRepliesUsed(data.includedRepliesUsed);
          setShowPaywall(true);
          try {
            if (readingKey) localStorage.setItem(`dfp_paywall_${readingKey}`, "1");
          } catch {
            // ignore
          }
          return;
        }
        setFollowupError(data.error || "Something went wrong. Please try again.");
        return;
      }
      if (typeof data.content !== "string" || !data.content.trim()) {
        setFollowupError("The reply came back empty. Please try again.");
        return;
      }
      const meta = data.replyMeta;
      // The follow-up route reports `usedIncludedReply`; `usedFreeReply` is the old name.
      // The server keeps the real count; follow it when it's sent (older responses: count locally).
      if (typeof meta?.includedRepliesUsed === "number" || meta?.usedIncludedReply || meta?.usedFreeReply) {
        const nextUsed = typeof meta?.includedRepliesUsed === "number" ? meta.includedRepliesUsed : freeRepliesUsed + 1;
        setFreeRepliesUsed(nextUsed);
        try {
          if (readingKey) localStorage.setItem(`dfp_free_used_${readingKey}`, String(nextUsed));
        } catch {
          // ignore
        }
      }
      if (meta && typeof meta.replyCreditsRemaining === "number") setReplyCreditsRemaining(meta.replyCreditsRemaining);
      setShowPaywall(false);
      try {
        if (readingKey) localStorage.removeItem(`dfp_paywall_${readingKey}`);
      } catch {
        // ignore
      }
      const newEntry: FollowupEntry = {
        id: crypto.randomUUID(),
        question,
        title: typeof data.title === "string" ? data.title : "Going Deeper",
        content: data.content,
        careNote: typeof data.careNote === "string" ? data.careNote : null,
        isSafeResponse: data.isSafeResponse === true,
      };
      const nextFollowups = [...followups, newEntry];
      setFollowups(nextFollowups);
      try {
        if (readingKey) localStorage.setItem(`dfp_followups_${readingKey}`, JSON.stringify(nextFollowups));
      } catch {
        // ignore
      }
      setFollowupQuestion("");
      setTimeout(() => {
        followupEndRef.current?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "end",
        });
      }, 120);
    } catch {
      setFollowupError("Something went wrong. Please try again.");
    } finally {
      setIsGeneratingFollowup(false);
    }
  };

  /** Where Stripe sends the buyer back: this same reading (saved readings keep their ?saved=id). */
  const checkoutReturnUrl = () => {
    const url = new URL(window.location.href);
    ["payment", "mode", "plan"].forEach((key) => url.searchParams.delete(key));
    return url.toString();
  };

  const goToCheckout = async (body: Record<string, unknown>) => {
    if (isPurchasing) return;
    setIsPurchasing(true);
    setFollowupError(null);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, returnUrl: checkoutReturnUrl() }),
      });
      const data = await res.json();
      if (data?.url) {
        window.location.href = data.url;
        return;
      }
      setFollowupError(data?.error || "Couldn't start checkout. Please try again.");
    } catch {
      setFollowupError("Couldn't start checkout. Please try again.");
    }
    setIsPurchasing(false);
  };

  /** Surplus replies: the same $1-each cart the Credits panel uses. */
  const handleBuyReplies = () => goToCheckout({ mode: "cart", items: [{ id: "replies", quantity: replyQty }] });
  const handleSubscribe = () => goToCheckout({ mode: "subscription", membershipPlan: "plus" });

  /** Done on a crisis response, or the recovery view. */
  const handleDone = () => {
    if (viewingSavedReading) {
      router.push("/readings");
      return;
    }
    clearIntake();
    router.push("/reading/intake");
  };

  /** Home: back to Your Day. After a first reading this also arms the First Founders Offer. */
  const handleHome = async () => {
    if (!viewingSavedReading) {
      clearIntake();
      try {
        const res = await fetch("/api/founder/offer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "arm" }),
        });
        const status = res.ok ? await res.json() : null;
        // Hand the offer to the home screen so it opens straight onto Credits, without a jump.
        if (status?.live) sessionStorage.setItem(FOUNDER_HANDOFF_KEY, JSON.stringify(status));
      } catch {
        // No offer is fine; Home still works.
      }
    }
    router.push(HOME_ROUTE);
  };

  /** The question field grows with its text, up to a few lines. */
  const fitAsk = () => {
    const el = askInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };
  useEffect(fitAsk, [followupQuestion]);

  const toggleListen = () => {
    setListenTried(true);
    setListenOpen((open) => {
      const next = !open;
      clearTimeout(listenTimer.current);
      if (next) listenTimer.current = setTimeout(() => setListenOpen(false), 3500);
      return next;
    });
  };

  const jumpToDate = useCallback((key: string) => {
    const el = document.querySelector<HTMLElement>(`.rr [data-date="${key}"]`);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3;
    window.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
    el.classList.add("flash");
    window.setTimeout(() => el.classList.remove("flash"), 1800);
  }, [reduceMotion]);

  if (isLoading) {
    return <div className="min-h-screen bg-black" aria-label="Loading your reading" />;
  }
  if (!reading || !page || typeof page.content !== "string" || !page.content.trim() || (!view && !forecast && !sixPart)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4" style={{ background: "#0a0e27", color: "#e2e8f0" }}>
        <p>This reading couldn’t load.</p>
        <button type="button" onClick={handleDone} className="rounded-xl border border-teal-400/30 px-5 py-3 text-teal-200">
          Start a new reading
        </button>
      </div>
    );
  }

  // ── Crisis response: plain and human, never framed as a chart reading ──
  if (isSafeResponse) {
    return (
      <div className="safe-response" role="main">
        <style>{safeCss}</style>
        <div className="safe-inner">
          <h1 className="safe-title">{page.title}</h1>
          {page.content.split(/\n{2,}/).map((para, i) => (
            <p key={i} className="safe-copy">{para}</p>
          ))}
          <button type="button" className="safe-done" onClick={handleDone}>Done</button>
        </div>
      </div>
    );
  }

  // Replies: each reading includes its own (1 for a Signature Reading, 2 for Ask Anything; members get their
  // plan's allowance). After that, replies come from the purchased balance, $1 each.
  const isSubscribed = credits?.isSubscribed === true;
  const isAskAnything = (reading.topic || "").toLowerCase() === "ask-anything";
  const includedReplies = isSubscribed
    ? credits?.repliesPerConversation ?? 4
    : isAskAnything ? PRICING.jxl.includedReplies : PRICING.reading.includedReplies;
  const includedLeft = Math.max(0, includedReplies - freeRepliesUsed);
  const replyBalance = replyCreditsRemaining ?? credits?.replyCredits ?? null;
  const outOfReplies = includedLeft <= 0 && replyBalance !== null && replyBalance <= 0;
  const paywallVisible = showPaywall || outOfReplies;
  const replyPrice = PRICING.replies.priceEach;

  const heartOrnament = theme.icon === "heart";
  const finaleText = forecast ? forecast.closing.finale : view?.finale ?? "";
  const finaleLines = finaleText ? finaleText.split("\n") : [];
  const hasTakeAction = !!(view && (view.moves || view.caution || view.habit));
  // The forecast's key dates head the page, inside the headline card.
  const keyDays = forecast ? forecast.days.filter((d) => d.key).slice(0, 3) : [];
  const hasKeyCard = keyDays.length > 0;
  const lastKey = keyDays[keyDays.length - 1];
  const askPlaceholder = lastKey
    ? `e.g. What happens after ${shortDate(lastKey.date)}?`
    : suggestedQuestion || "Ask about your reading…";
  const hasRecap = !!forecast && forecast.closing.recap.length > 0;

  // Astrological Sources: the recap's footnote in a forecast; at the end of the page otherwise.
  const sourcesBlock = (extra = "") =>
    page.sources && page.sources.length > 0 ? (
      <div className={`sources${extra}`}>
        <button type="button" className="src-btn" aria-expanded={showSources} aria-controls="rr-sources" onClick={() => setShowSources((s) => !s)}>
          Astrological Sources
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
        <div id="rr-sources" className={`src-list${showSources ? " open" : ""}`}>
          <div>
            {page.sources.map((src, i) => (
              <div key={i} className="src">
                <b>
                  {src.section}
                  {DATED_SOURCE_RE.test(src.placements) && <span>⚡ dated</span>}
                </b>
                <p>{src.placements}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    ) : null;

  const listenButton = (
    <button
      type="button"
      className={`listen${listenOpen ? " open" : ""}${listenTried ? " tried" : ""}`}
      aria-expanded={listenOpen}
      aria-label="Listen to this reading. Members only."
      onClick={toggleListen}
    >
      <span className="listen-ico" aria-hidden="true">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none">
          <defs>
            <linearGradient id="rr-listen" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFF1CC" />
              <stop offset="1" stopColor="#D2AE67" />
            </linearGradient>
          </defs>
          <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" fill="url(#rr-listen)" />
          <g stroke="url(#rr-listen)" strokeWidth="1.8" strokeLinecap="round">
            <path d="M15.5 9a4.2 4.2 0 0 1 0 6" />
            <path d="M18.3 6.3a8 8 0 0 1 0 11.4" />
          </g>
        </svg>
      </span>
      <span className="listen-label" aria-hidden="true">
        Coming Soon
        <svg className="member" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
          <path d="M3 18h18l-1.5-9-4.5 4-3-7-3 7-4.5-4L3 18Zm0 2h18v1.5H3V20Z" />
        </svg>
      </span>
    </button>
  );

  return (
    <div className={`rr${reduceMotion ? " reduce" : ""}`} data-topic={(reading.topic || "general").toLowerCase()} style={theme.vars as React.CSSProperties}>
      <style>{css}</style>
      <ResultsStarfield reduceMotion={reduceMotion} sky={theme.sky} />
      {/* The topic's symbols (Love: the heart stars), fixed behind the reading like the stars. */}
      <div className="rr-ambience" aria-hidden="true">
        <ReadingAmbience themeKey={ambienceKey} />
      </div>
      <motion.main
        className="rr-flow"
        initial={false}
        animate={{ opacity: hasEntered ? 1 : 0 }}
        transition={{ duration: reduceMotion ? 0.12 : 0.78, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* ── Hero: one headed card. For a forecast, the key dates sit inside it under a divider that
             carries Listen; otherwise Listen sits on the card's bottom edge. ── */}
        {sixPart ? <SixPartHero view={sixPart} theme={theme} /> : (
        <section className="hero">
          <div className={`opening${hasKeyCard ? " has-dates" : ""}`}>
            <span className={`pill${theme.icon ? " has-icon" : ""}`}>
              <TopicIcon icon={theme.icon} />
              {theme.label}
            </span>
            <h1 className="focus">{forecast?.focus || view?.focus || page.title}</h1>
            {hasKeyCard && (
              <>
                <div className={`hero-split${SHOW_LISTEN ? "" : " no-listen"}`}><i aria-hidden="true" />{SHOW_LISTEN && listenButton}<i aria-hidden="true" /></div>
                <h2 className="dates-head">Your Key Dates</h2>
                <div ref={datesRef} className={`dates-in${datesSeen ? " seen" : ""}`} role="list" aria-label="Your key dates">
                  {keyDays.map((d, i) => {
                    const parts = splitDate(d.date);
                    const caution = d.tone === "caution";
                    const label = d.label || d.headline;
                    return (
                      <React.Fragment key={d.date}>
                        {i > 0 && <span className="dc-div" aria-hidden="true" />}
                        <button
                          type="button"
                          role="listitem"
                          className={`date-cell${caution ? " caution" : ""}`}
                          onClick={() => jumpToDate(dateKey(d.date))}
                          aria-label={`${shortDate(d.date)}: ${label}, ${TONE_LABEL[d.tone].toLowerCase()}`}
                        >
                          {parts ? (
                            <>
                              <span className="dc-m">{parts.mon}</span>
                              <span className="dc-d">{parts.day}</span>
                            </>
                          ) : (
                            <span className="dc-d small">{d.date}</span>
                          )}
                          <span className="dc-l">{label}</span>
                          <span className="dc-t">{TONE_LABEL[d.tone]}</span>
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          {SHOW_LISTEN && !hasKeyCard && <div className="listen-row">{listenButton}</div>}
          <span className="sr-only" aria-live="polite">
            {listenOpen ? "Listening to your reading is coming soon for members." : ""}
          </span>
        </section>
        )}

        {sixPart ? (
          <SixPartReading view={sixPart} heart={heartOrnament} reduceMotion={reduceMotion} sources={sourcesBlock(" recap-sources")} />
        ) : forecast ? (
          <>
            {/* ── The First Glimpse: the synopsis ── */}
            {forecast.glimpse && (
              <section className="part">
                <h2>The First Glimpse</h2>
                <p className="flowtext"><GlimpseText text={forecast.glimpse} /></p>
              </section>
            )}

            {/* ── The dated readings ── */}
            {forecast.days.map((d) => (
              <DayReading key={d.date} day={d} heart={heartOrnament} reduceMotion={reduceMotion} />
            ))}

            {/* ── Reading Recap: the two finale lines as its title, a few paragraphs, a fine line, then the sources ── */}
            {hasRecap && (
              <section ref={recapRef} className={`part landing closing recap${reduceMotion ? "" : " armed"}${recapSeen ? " seen" : ""}`}>
                <div className="finale-orn" aria-hidden="true"><i /><b><Ornament heart={heartOrnament} /></b><i /></div>
                <p className="recap-label">Reading Recap</p>
                {finaleLines.length > 0 && (
                  <h2 className="finale-head">
                    {finaleLines.map((line, i) => (
                      <React.Fragment key={i}>{i > 0 && <br />}{line}</React.Fragment>
                    ))}
                  </h2>
                )}
                {forecast.closing.recap.map((para, i) => (
                  <p key={i} className="flowtext"><AnchoredText text={para} /></p>
                ))}
                <div className="recap-rule" aria-hidden="true" />
                {sourcesBlock(" recap-sources")}
              </section>
            )}
          </>
        ) : view && (
          <>
        {/* ── The First Glimpse ── */}
        {view!.glimpse && (
          <section className="part">
            <h2>The First Glimpse</h2>
            <p className="flowtext"><GlimpseText text={view!.glimpse} /></p>
          </section>
        )}

        {/* ── Your Key Dates ── */}
        {(view!.dates.length > 0 || view!.unfolds) && (
          <section className="part">
            <h2>Your Key Dates</h2>
            {view!.dates.length > 0 && (
              <div className="dates-card" role="list" aria-label="Your dates">
                <div ref={datesRef} className={`dates-in${datesSeen ? " seen" : ""}`}>
                  {view!.dates.map((d, i) => {
                    const parts = splitDate(d.date);
                    return (
                      <React.Fragment key={d.date}>
                        {i > 0 && <span className="dc-div" aria-hidden="true" />}
                        <button
                          type="button"
                          role="listitem"
                          className={`date-cell${d.tag === "caution" ? " caution" : ""}`}
                          onClick={() => jumpToDate(dateKey(d.date))}
                          aria-label={`${d.date}: ${d.label}, ${d.tag === "caution" ? "caution" : "opportunity"}`}
                        >
                          {parts ? (
                            <>
                              <span className="dc-m">{parts.mon}</span>
                              <span className="dc-d">{parts.day}</span>
                            </>
                          ) : (
                            <span className="dc-d small">{d.date}</span>
                          )}
                          <span className="dc-l">{d.label}</span>
                          <span className="dc-t">{d.tag === "caution" ? "Caution" : "Opportunity"}</span>
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}
            {view!.unfolds && (hasBlocks(view!.unfolds)
              ? <PredictionBlocks text={view!.unfolds} />
              : <p className="flowtext"><AnchoredText text={view!.unfolds.replace(/\s*\n+\s*/g, " ")} /></p>)}
          </section>
        )}

        {/* ── When You'll Know ── */}
        {view!.signs && (
          <section className="part">
            <h2>When You&apos;ll Know</h2>
            <p className="flowtext">{withPills(view!.signs)}</p>
          </section>
        )}

        {/* ── What's in Your Favor ── */}
        {view!.favor && (
          <section className="part">
            <h2>What&apos;s in Your Favor</h2>
            <p className="flowtext">{withPills(view!.favor)}</p>
          </section>
        )}

        {/* ── Take Action ── */}
        {hasTakeAction && (
          <section className="part">
            <h2>Take Action</h2>
            {view!.moves && <p className="flowtext move"><MoveText text={view!.moves} /></p>}
            {view!.caution && (hasBlocks(view!.caution)
              ? <div className="move"><PredictionBlocks text={view!.caution} /></div>
              : <p className="flowtext move"><CautionText text={view!.caution.replace(/\s*\n+\s*/g, " ")} /></p>)}
            {view!.habit && <p className="flowtext move habit">{withPills(view!.habit)}</p>}
          </section>
        )}

        {/* ── Reading Recap: the grand ending ── */}
        {view!.bottomLine && (
          <section ref={recapRef} className={`part landing${reduceMotion ? "" : " armed"}${recapSeen ? " seen" : ""}`}>
            <div className="finale-orn" aria-hidden="true"><i /><b><Ornament heart={heartOrnament} /></b><i /></div>
            <h2>Reading Recap</h2>
            <p className="flowtext">{withPills(view!.bottomLine)}</p>
            {finaleLines.length > 0 && (
              <p className="finale">
                {finaleLines.map((line, i) => (
                  <React.Fragment key={i}>{i > 0 && <br />}{line}</React.Fragment>
                ))}
              </p>
            )}
            <div className="finale-mark" aria-hidden="true"><Ornament heart={heartOrnament} /></div>
          </section>
        )}
          </>
        )}

        {readingCareNote && <p className="care-note">{readingCareNote}</p>}

        {/* ── Want to Know More? (follow-ups) ── */}
        <section className="more">
          {followups.map((f) => (
            <div key={f.id} className="fu">
              <p className="fu-q">&ldquo;{f.question}&rdquo;</p>
              <h3>{f.title}</h3>
              <div className="fu-a">
                {f.isSafeResponse
                  ? f.content
                  : f.content.split(/\n{2,}/).map((para, i) => <p key={i} className="flowtext">{withPills(para)}</p>)}
              </div>
              {f.careNote && <p className="care-note">{f.careNote}</p>}
            </div>
          ))}
          <div ref={followupEndRef} />

          {justPurchased && (
            <p className="purchase-success">✓ Replies added. Ask away.</p>
          )}

          {/* Always open, saying plainly what they get. */}
          <div ref={askRef} className={`ask-card open${askSeen ? " seen" : ""}`}>
            <div className="ask-head">
              <h2 className="ask-title">{paywallVisible ? "Keep the conversation going" : "Ask about your reading"}</h2>
              <p className="ask-sub">
                {paywallVisible ? (
                  <>
                    {includedReplies === 1 ? "You've used this reading's reply" : `You've used your ${includedReplies} included replies`}
                    {" · "}extra replies are {formatUsd(replyPrice)} each
                  </>
                ) : includedLeft > 0 ? (
                  <><b>{includedLeft} {includedLeft === 1 ? "reply" : "replies"} included</b> · ask about any day</>
                ) : (
                  <>Ask about any day · {replyBalance === 1 ? "1 reply left" : `${replyBalance ?? 0} replies left`}</>
                )}
              </p>
            </div>
            <div className="ask-body">
              {paywallVisible ? (
                <div className="paywall">
                  <div className="reply-qty" role="group" aria-label="How many replies">
                    <button type="button" aria-label="One fewer reply" disabled={replyQty <= 1 || isPurchasing} onClick={() => setReplyQty((q) => Math.max(1, q - 1))}>−</button>
                    <span aria-live="polite">{replyQty}</span>
                    <button type="button" aria-label="One more reply" disabled={replyQty >= REPLY_QTY_MAX || isPurchasing} onClick={() => setReplyQty((q) => Math.min(REPLY_QTY_MAX, q + 1))}>+</button>
                  </div>
                  <button type="button" className="ask" onClick={handleBuyReplies} disabled={isPurchasing}>
                    {isPurchasing
                      ? "Opening checkout…"
                      : `Get ${replyQty} ${replyQty === 1 ? "reply" : "replies"} · ${formatUsd(replyPrice * replyQty)}`}
                  </button>
                  {!isSubscribed && (
                    <button type="button" className="paywall-link" onClick={handleSubscribe} disabled={isPurchasing}>
                      or join Astro Plus for 4 replies with every reading
                    </button>
                  )}
                </div>
              ) : (
                <div className="ask-inline">
                  <textarea
                    ref={askInputRef}
                    rows={1}
                    aria-label="Your question"
                    value={followupQuestion}
                    onChange={(e) => setFollowupQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void handleFollowup();
                      }
                    }}
                    placeholder={followups.length ? "Ask another question…" : askPlaceholder}
                    disabled={isGeneratingFollowup}
                  />
                  <button
                    type="button"
                    className={`ask-send${isGeneratingFollowup ? " busy" : ""}`}
                    aria-label={isGeneratingFollowup ? "Reading the sky…" : "Ask"}
                    onClick={handleFollowup}
                    disabled={isGeneratingFollowup || !followupQuestion.trim()}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>
                  </button>
                </div>
              )}
              {followupError && <p className="ask-error" role="alert">{followupError}</p>}
            </div>
          </div>
        </section>

        {/* ── Save + Home ── */}
        <div className="end">
          <div className="end-row">
            <button
              type="button"
              className={`save${downloaded || viewingSavedReading ? " saved" : ""}`}
              onClick={handleSaveReading}
              disabled={viewingSavedReading || isDownloading || downloaded}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
              <span>{viewingSavedReading || downloaded ? "Saved" : isDownloading ? "Saving…" : "Save reading"}</span>
            </button>
            <button type="button" className="home" aria-label="Home" onClick={handleHome}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></svg>
            </button>
          </div>
          <p className="status-line" aria-live="polite">{downloaded ? "Saved to Your Readings" : ""}</p>
          {saveError && <p className="end-error" role="alert">{saveError}</p>}
        </div>

        {/* ── Astrological Sources (older readings; a forecast carries them under its recap) ── */}
        {!hasRecap && !sixPart && sourcesBlock()}

        <p className="signoff" aria-hidden="true">AstroPro XL</p>
      </motion.main>

    </div>
  );
}

const safeCss = `
  .safe-response { min-height: 100dvh; background: #070c1c; color: #e2e8f0; display: flex; align-items: center; justify-content: center; padding: calc(env(safe-area-inset-top) + 48px) 24px calc(env(safe-area-inset-bottom) + 48px); }
  .safe-inner { width: 100%; max-width: 34rem; }
  .safe-title { margin: 0 0 24px; font: 400 clamp(28px, 6vw, 36px)/1.2 Georgia, serif; color: #f2f5fa; }
  .safe-copy { margin: 0 0 18px; font: 17px/1.8 Georgia, serif; color: #d4deeb; white-space: pre-wrap; }
  .safe-done { margin-top: 18px; height: 48px; padding: 0 28px; border-radius: 16px; border: 1px solid rgba(141,165,200,0.46); background: rgba(18,31,54,0.98); color: #eef3fb; font: 700 15px ui-sans-serif, system-ui; cursor: pointer; }
  .safe-done:focus-visible { outline: 2px solid #93c5fd; outline-offset: 4px; }
`;

/* Matches the approved preview (Reading Results v2, Aurora fill). Typefaces come from layout.tsx. */
const css = `
  .rr {
    --display: var(--font-display), "Cormorant Garamond", Georgia, serif;
    --caps: var(--font-caps), Cinzel, Georgia, serif;
    position: relative; min-height: 100dvh; color: #e2e8f0; overflow-x: clip;
    background:
      radial-gradient(60% 9% at 20% 4%, rgba(var(--t1), .22), transparent 75%),
      radial-gradient(70% 10% at 85% 9%, rgba(var(--t2), .16), transparent 75%),
      radial-gradient(80% 8% at 30% 30%, rgba(var(--t2), .09), transparent 75%),
      radial-gradient(70% 9% at 80% 48%, rgba(var(--t1), .10), transparent 75%),
      radial-gradient(80% 8% at 20% 68%, rgba(var(--t2), .08), transparent 75%),
      radial-gradient(90% 9% at 70% 86%, rgba(var(--t1), .09), transparent 75%),
      linear-gradient(180deg, var(--bg-a), var(--bg-b) 40%, var(--bg-c) 75%, var(--bg-d));
  }
  .rr *, .rr *::before, .rr *::after { box-sizing: border-box; }
  .rr-stars { position: fixed; inset: 0; z-index: 0; pointer-events: none; }
  /* The themed symbols: fixed to the screen, over the stars and under the reading. */
  .rr-ambience { position: fixed; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; }
  .rr-flow { position: relative; z-index: 1; max-width: 460px; margin: 0 auto; padding: 0 18px calc(env(safe-area-inset-bottom) + 72px); }

  /* hero */
  .rr .hero { position: relative; padding: calc(env(safe-area-inset-top) + 16px) 0 18px; }
  .rr .opening {
    position: relative; overflow: hidden; padding: 22px 20px 40px; border-radius: 22px; border: 1px solid rgba(255,255,255,.14);
    background: linear-gradient(135deg, rgba(var(--t1), .16), rgba(var(--t2), .10) 55%, rgba(var(--t1), .06)), rgba(var(--card-b), .55);
    -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
    box-shadow: 0 18px 50px rgba(var(--t1), .12), 0 0 40px rgba(var(--t2), .08);
  }
  .rr .opening::after {
    content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 45%; pointer-events: none;
    background: linear-gradient(105deg, transparent, rgba(255,255,255,.07) 45%, rgba(255,255,255,.13) 50%, rgba(255,255,255,.07) 55%, transparent);
    transform: translateX(-140%) skewX(-18deg); animation: rrShine 1.6s ease-in-out .5s 1 both;
  }
  .rr[data-topic="love"] .opening::after { animation-duration: 2.6s; }
  @keyframes rrShine { to { transform: translateX(260%) skewX(-18deg); } }
  .rr .opening > * { position: relative; z-index: 1; }
  .rr .pill {
    display: table; margin: 0 auto 18px; padding: 5px 16px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--accent) 55%, transparent);
    background: var(--pill-bg); font: 600 10px/1.4 var(--caps); letter-spacing: .26em; text-transform: uppercase; color: var(--accent); white-space: nowrap;
    box-shadow: 0 0 18px rgba(var(--t1), .22), 0 0 42px rgba(var(--t1), .14), inset 0 0 10px rgba(var(--t1), .14);
    animation: rrPill 4s ease-in-out infinite;
  }
  .rr[data-topic="love"] .pill { animation-duration: 7s; }
  .rr .pill.has-icon { display: flex; align-items: center; gap: 8px; width: max-content; }
  .rr .pill svg { display: block; width: 12px; height: 12px; filter: drop-shadow(0 0 5px rgba(var(--t1), .7)); }
  @keyframes rrPill {
    0%, 100% { box-shadow: 0 0 14px rgba(var(--t1), .22), inset 0 0 8px rgba(var(--t1), .14); }
    50% { box-shadow: 0 0 26px rgba(var(--t1), .22), 0 0 50px rgba(var(--t1), .16), inset 0 0 12px rgba(var(--t1), .14); }
  }
  .rr .focus {
    margin: 0; text-align: center; font: 500 36px/1.08 var(--display); letter-spacing: -.01em; color: #fff; text-wrap: balance;
    text-shadow: 0 2px 5px rgba(0,0,0,.9), 0 5px 18px rgba(0,0,0,.72), 0 0 36px rgba(0,0,0,.55);
  }

  /* Listen (members): centred on the hero card's bottom edge, gentle pulse until first tap */
  .rr .listen-row { position: absolute; left: 50%; top: calc(100% - 49px); transform: translateX(-50%); z-index: 6; display: flex; }
  .rr .listen {
    position: relative; height: 40px; width: 40px; padding: 1px; border: 0; border-radius: 13px; display: flex; align-items: center; overflow: hidden; cursor: pointer;
    background: linear-gradient(150deg, rgba(255,241,204,.8), rgba(241,214,148,.18) 40%, rgba(255,255,255,.08) 60%, rgba(241,214,148,.65));
    box-shadow: 0 0 18px rgba(218,183,104,.20), 0 10px 26px rgba(0,0,0,.5); transition: width .5s cubic-bezier(.22,1,.36,1), box-shadow .4s ease;
  }
  .rr .listen::before { content: ""; position: absolute; inset: 1px; border-radius: 12px; background: radial-gradient(90% 90% at 50% 0%, rgba(241,214,148,.16), transparent 65%), linear-gradient(170deg, rgba(18,18,28,.98), rgba(7,8,16,.99)); }
  .rr .listen > * { position: relative; }
  .rr .listen.open { width: 168px; box-shadow: 0 0 26px rgba(218,183,104,.30), 0 10px 26px rgba(0,0,0,.5); }
  .rr .listen:not(.open):not(.tried) { animation: rrListen 2.8s ease-in-out infinite; }
  @keyframes rrListen {
    0%, 100% { transform: scale(1); box-shadow: 0 0 14px rgba(218,183,104,.16), 0 8px 22px rgba(0,0,0,.5); }
    50% { transform: scale(1.06); box-shadow: 0 0 26px rgba(241,214,148,.38), 0 0 0 4px rgba(241,214,148,.08), 0 8px 22px rgba(0,0,0,.5); }
  }
  .rr .listen-ico { flex: none; width: 38px; height: 38px; display: grid; place-items: center; }
  .rr .listen-ico svg { filter: drop-shadow(0 0 5px rgba(241,214,148,.35)); }
  .rr .listen-label {
    display: flex; align-items: center; gap: 8px; white-space: nowrap; padding-right: 14px; opacity: 0; transform: translateX(-6px);
    font: 600 10px var(--caps); letter-spacing: .2em; text-transform: uppercase; color: #F6E3B4; transition: opacity .25s ease, transform .3s ease;
  }
  .rr .listen.open .listen-label { opacity: 1; transform: none; transition: opacity .35s ease .18s, transform .45s cubic-bezier(.22,1,.36,1) .12s; }
  .rr .listen-label .member { color: #F1D694; filter: drop-shadow(0 0 6px rgba(241,214,148,.5)); }
  .rr .listen:active { transform: scale(.97); }
  .rr .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* sections */
  .rr .part { padding: 0 0 34px; }
  .rr .part h2 {
    margin: 0 0 14px; text-align: center; text-wrap: balance; color: #f2f5fa; font: 500 27px/1.25 var(--display);
    text-shadow: 0 2px 5px rgba(0,0,0,.9), 0 5px 18px rgba(0,0,0,.72), 0 0 36px rgba(0,0,0,.55);
  }
  .rr .flowtext { margin: 0; color: var(--txt); font: 500 19px/1.7 var(--display); text-align: justify; text-align-last: left; hyphens: manual; -webkit-hyphens: manual; }
  .rr .flowtext + .flowtext { margin-top: 16px; }
  .rr .part .move + .move { margin-top: 12px; }
  .rr .but { font-style: normal; font-weight: 600; color: var(--accent); }
  .rr .segue { font-style: italic; color: var(--sky-muted); }
  .rr .when { color: var(--accent); font-weight: 600; white-space: nowrap; }
  .rr .cold { color: color-mix(in srgb, rgb(var(--caution)) 70%, #fff); }
  .rr .habit { color: var(--txt-hi); }
  .rr .hl { border-radius: 6px; transition: background-color .8s ease, box-shadow .8s ease; }
  .rr .hl.flash { background-color: rgba(var(--t1), .14); box-shadow: 0 0 0 4px rgba(var(--t1), .14); }
  .rr .cold .hl.flash { background-color: rgba(var(--caution), .1); box-shadow: 0 0 0 6px rgba(var(--caution), .1); }
  .rr .date-pill {
    display: inline-block; padding: 1px 9px 0; margin: 0 1px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--accent) 55%, transparent);
    background: var(--pill-bg); font: 600 10.5px/1.75 var(--caps); letter-spacing: .16em; text-transform: uppercase; color: var(--accent);
    box-shadow: 0 0 12px rgba(var(--t1), .22), inset 0 0 8px rgba(var(--t1), .14); vertical-align: 2px; white-space: nowrap; font-style: normal;
  }
  .rr .date-pill.caution { border-color: rgba(var(--caution), .55); color: rgb(var(--caution)); box-shadow: 0 0 12px rgba(var(--caution), .2), inset 0 0 8px rgba(var(--caution), .08); }

  /* prediction blocks */
  .rr .pblocks { display: flex; flex-direction: column; gap: 14px; }
  .rr .pblock {
    padding: 14px 16px 12px; border-radius: 18px; border: 1px solid rgba(255,255,255,.10);
    background: linear-gradient(160deg, rgba(var(--t1), .08), rgba(var(--card-b), .55) 60%); scroll-margin-top: 30vh;
    transition: background-color .8s ease, box-shadow .8s ease;
  }
  .rr .pblock.caution { border-color: rgba(var(--caution), .28); background: linear-gradient(160deg, rgba(var(--caution), .08), rgba(var(--card-b), .55) 60%); }
  .rr .pblock.flash { box-shadow: 0 0 0 4px rgba(var(--t1), .16); }
  .rr .pblock.caution.flash { box-shadow: 0 0 0 4px rgba(var(--caution), .14); }
  .rr .pb-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; }
  .rr .pb-kind { font: 600 9.5px var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--accent); }
  .rr .pblock.caution .pb-kind { color: rgb(var(--caution)); }
  .rr .pb-conf { margin-left: auto; font: 600 8.5px var(--caps); letter-spacing: .18em; text-transform: uppercase; color: var(--muted-c); }
  .rr .pb-conf.high { color: var(--metal-hi); }
  .rr .pb-row { margin: 6px 0 0; font: 500 18px/1.55 var(--display); color: var(--txt); }
  .rr .pb-row.why { font-size: 16px; color: var(--sky-muted); font-style: italic; }
  .rr .pb-row.do { color: var(--txt-hi); }
  .rr .pb-label { margin-right: 8px; font: 600 9px var(--caps); letter-spacing: .18em; text-transform: uppercase; color: var(--label-c); font-style: normal; vertical-align: 2px; }
  .rr .pb-after { margin-top: 16px; }

  /* dates card: one connected card, built like the Big Three */
  .rr .dates-card { margin: 0 0 20px; padding: 1px; border-radius: 22px; background: rgba(255,255,255,.10); box-shadow: 0 0 22px rgba(var(--t1), .16), 0 18px 46px rgba(var(--t1), .12), 0 30px 70px rgba(0,0,0,.35); }
  .rr .dates-in {
    position: relative; display: flex; overflow: hidden; border-radius: 21px;
    background: linear-gradient(90deg, rgba(var(--t1), .12), rgba(var(--t2), .08) 50%, rgba(var(--t1), .12)), rgba(var(--card-b), .6);
    -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
  }
  .rr .dates-in::after {
    content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 45%; pointer-events: none;
    background: linear-gradient(105deg, transparent, rgba(255,255,255,.08) 45%, rgba(255,255,255,.14) 50%, rgba(255,255,255,.08) 55%, transparent);
    transform: translateX(-140%) skewX(-18deg);
  }
  .rr .dates-in.seen::after { animation: rrShine 1.4s ease-in-out .15s 1 both; }
  .rr .date-cell { flex: 1; min-width: 0; min-height: 104px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; padding: 12px 4px; border: 0; background: none; color: inherit; cursor: pointer; position: relative; z-index: 1; }
  .rr .date-cell:active { transform: scale(.97); }
  .rr .dc-div { width: 1px; align-self: stretch; margin: 16px 0; background: linear-gradient(180deg, transparent, rgba(255,255,255,.14), transparent); }
  .rr .dc-m { font: 500 9px var(--caps); letter-spacing: .22em; text-transform: uppercase; color: var(--muted-c); }
  .rr .dc-d { margin-top: 2px; font: 500 34px/1 var(--display); color: #fff; }
  .rr .dc-d.small { font-size: 18px; }
  .rr .dc-l { margin-top: 3px; font: 500 14px/1.2 var(--display); color: var(--label-c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .rr .dc-t { margin-top: 5px; font: 600 8px var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--accent); text-shadow: 0 0 8px rgba(var(--t1), .6); }
  .rr .date-cell.caution .dc-t { color: rgb(var(--caution)); text-shadow: 0 0 8px rgba(var(--caution), .45); }

  /* Reading Recap: the grand ending */
  .rr .part.landing { position: relative; padding-top: 18px; padding-bottom: 44px; isolation: isolate; }
  .rr .part.landing::before {
    content: ""; position: absolute; left: -18px; right: -18px; top: -10px; bottom: 0; z-index: -1; pointer-events: none; opacity: 0; transition: opacity 2.2s ease;
    background: radial-gradient(70% 55% at 50% 38%, rgba(var(--metal), .10), transparent 70%), radial-gradient(90% 60% at 50% 70%, rgba(var(--t1), .10), transparent 72%);
  }
  .rr .part.landing.seen::before { opacity: 1; }
  .rr .finale-orn, .rr .ornament { display: flex; align-items: center; justify-content: center; gap: 14px; }
  .rr .finale-orn { margin: 0 0 14px; }
  .rr .ornament { margin: 40px 0 6px; }
  .rr .finale-orn i, .rr .ornament i { width: 70px; height: 1px; background: linear-gradient(90deg, transparent, rgba(var(--metal), .6)); }
  .rr .finale-orn i:last-child, .rr .ornament i:last-child { transform: scaleX(-1); }
  .rr .finale-orn b, .rr .ornament b, .rr .finale-mark { font-weight: 400; font-size: 12px; color: rgba(var(--metal), .9); text-shadow: 0 0 12px rgba(var(--t1), .5); }
  .rr .part.landing h2 { color: var(--metal-hi); }
  .rr .part.landing .flowtext { font-size: 20px; font-style: italic; color: var(--txt-hi); }
  .rr .finale {
    margin: 28px 0 0; text-align: center; font: italic 500 28px/1.3 var(--display); color: color-mix(in srgb, var(--metal-hi) 35%, #fff);
    text-shadow: 0 0 24px rgba(var(--metal), .35), 0 2px 6px rgba(0,0,0,.8);
  }
  .rr .finale-mark { margin-top: 14px; display: flex; justify-content: center; }
  @keyframes rrSweep { from { -webkit-mask-position: 0 100%; mask-position: 0 100%; } to { -webkit-mask-position: 0 0; mask-position: 0 0; } }
  .rr .part.landing.armed .flowtext, .rr .part.landing.armed .finale, .rr .part.landing.armed .finale-mark {
    -webkit-mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); mask-image: linear-gradient(#000 0 42%, transparent 58% 100%);
    -webkit-mask-size: 100% 240%; mask-size: 100% 240%; -webkit-mask-position: 0 100%; mask-position: 0 100%;
  }
  .rr .part.landing.armed.seen .flowtext { animation: rrSweep 2.4s cubic-bezier(.33,0,.2,1) .2s both; }
  .rr .part.landing.armed.seen .finale { animation: rrSweep 1.6s cubic-bezier(.33,0,.2,1) 1.9s both; }
  .rr .part.landing.armed.seen .finale-mark { animation: rrSweep 1s ease 2.9s both; }
  .rr .care-note { margin: 0 0 24px; padding: 14px 16px; border-radius: 16px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.03); font: italic 500 17px/1.5 var(--display); color: var(--label-c); }

  /* follow-ups */
  .rr .more { margin-top: 6px; }
  .rr .fu { margin: 0 0 26px; }
  .rr .fu-q { margin: 0 0 8px; font: italic 500 16px/1.5 var(--display); color: var(--muted-c); }
  .rr .fu h3 { margin: 0 0 8px; font: 500 22px/1.25 var(--display); color: #fff; }
  .rr .purchase-success { margin: 0 0 14px; text-align: center; font: 600 10px var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--accent); }
  .rr .ask-card {
    position: relative; padding: 1px; border-radius: 22px;
    background: linear-gradient(150deg, rgba(var(--metal), .55), rgba(var(--metal), .12) 35%, rgba(255,255,255,.08) 60%, rgba(var(--metal), .45));
    box-shadow: 0 0 26px rgba(var(--metal), .10), 0 20px 48px rgba(0,0,0,.45);
  }
  .rr .ask-card::before { content: ""; position: absolute; inset: 1px; border-radius: 21px; background: radial-gradient(80% 120% at 50% 0%, rgba(var(--t1), .09), transparent 60%), linear-gradient(170deg, rgba(var(--card-a), .98), rgba(var(--card-b), .98)); }
  .rr .ask-card > * { position: relative; }
  .rr .ask-card:not(.open) { animation: rrAskGlow 4.5s ease-in-out infinite; }
  .rr[data-topic="love"] .ask-card:not(.open) { animation-duration: 6s; }
  @keyframes rrAskGlow { 0%, 100% { box-shadow: 0 0 22px rgba(var(--metal), .08), 0 20px 48px rgba(0,0,0,.45); } 50% { box-shadow: 0 0 34px rgba(var(--metal), .2), 0 20px 48px rgba(0,0,0,.45); } }
  .rr .ask-open {
    display: flex; align-items: center; justify-content: center; gap: 14px; width: 100%; min-height: 76px; padding: 18px; border: 0; background: none; cursor: pointer;
    font: 500 25px/1.3 var(--display); filter: drop-shadow(0 2px 5px rgba(0,0,0,.85)) drop-shadow(0 5px 16px rgba(0,0,0,.6));
  }
  .rr .ask-card.open .ask-open { padding-bottom: 12px; cursor: default; }
  .rr .ask-open span {
    background: linear-gradient(90deg, rgba(var(--metal), .8) 40%, #FFF6EC 50%, rgba(var(--metal), .8) 60%); background-size: 250% 100%;
    -webkit-background-clip: text; background-clip: text; color: transparent; background-position: 100% 0;
  }
  .rr .ask-card.seen .ask-open span { animation: rrShim 2.4s ease-in-out .2s 1 both; }
  @keyframes rrShim { from { background-position: 100% 0; } to { background-position: 0 0; } }
  .rr .ask-open .orn { font-style: normal; font-size: 10px; color: rgba(var(--metal), .9); }
  .rr .ask-body { padding: 0 16px 16px; }
  .rr .ask-field { position: relative; }
  .rr .ask-field textarea {
    display: block; width: 100%; min-height: 96px; padding: 14px 48px 14px 16px; border-radius: 14px; border: 1px solid rgba(var(--metal), .24);
    background: rgba(var(--card-b), .75); color: #f2f5fa; font: italic 500 19px/1.55 var(--display); resize: none; outline: none;
  }
  .rr .ask-field textarea:focus { border-color: rgba(var(--metal), .5); }
  .rr .ask-field textarea::placeholder { color: var(--muted-c); font-style: italic; }
  .rr .ask-clear { position: absolute; top: 4px; right: 4px; width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 12px; background: none; color: var(--muted-c); cursor: pointer; }
  .rr .ask {
    margin-top: 12px; width: 100%; height: 50px; border-radius: 999px; border: 1px solid rgba(var(--metal), .45); cursor: pointer;
    background: linear-gradient(180deg, rgba(var(--metal), .16), rgba(var(--metal), .06)); color: var(--metal-hi); font: 600 11px var(--caps); letter-spacing: .26em; text-transform: uppercase;
  }
  .rr .ask:disabled { opacity: .4; cursor: default; }
  .rr .ask-error { margin: 10px 0 0; text-align: center; font-size: 12px; color: #fca5a5; }
  .rr .paywall { text-align: center; }
  .rr .paywall-title { margin: 0; font: 500 21px/1.3 var(--display); color: #fff; }
  .rr .paywall-sub { margin: 6px 0 0; font: 500 16px/1.4 var(--display); color: var(--label-c); }
  .rr .paywall-link { margin-top: 10px; min-height: 40px; border: 0; background: none; color: var(--muted-c); font: italic 500 15px var(--display); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }

  /* sources */
  .rr .sources { text-align: center; padding-top: 6px; }
  .rr .src-btn { margin: 0 auto; padding: 8px 14px; min-height: 44px; border: 0; background: transparent; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; font: 600 10px var(--caps); letter-spacing: .26em; text-transform: uppercase; color: #8e9ab0; }
  .rr .src-btn svg { transition: transform .3s; }
  .rr .src-btn[aria-expanded="true"] { color: color-mix(in srgb, var(--accent) 60%, #fff); }
  .rr .src-btn[aria-expanded="true"] svg { transform: rotate(180deg); }
  .rr .src-list { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .22s ease-out; text-align: left; }
  .rr .src-list.open { grid-template-rows: 1fr; }
  .rr .src-list > div { overflow: hidden; }
  .rr .src { margin-top: 10px; border-radius: 12px; background: rgba(0,0,0,.25); padding: 10px 14px; }
  .rr .src b { display: block; font: 600 10px ui-sans-serif, system-ui; letter-spacing: .14em; text-transform: uppercase; color: rgba(94,234,212,.8); }
  .rr .src b span { margin-left: 8px; font-size: 9px; color: rgba(250,204,21,.6); }
  .rr .src p { margin: 4px 0 0; font-size: 12px; line-height: 20px; color: #94a3b8; }

  /* save + home */
  .rr .end { margin-top: 22px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
  .rr .end-row { display: flex; flex-direction: column; align-items: center; gap: 14px; width: 100%; }
  .rr .save {
    width: min(100%, 220px); height: 54px; border-radius: 999px; display: flex; align-items: center; justify-content: center; gap: 8px; cursor: pointer;
    border: 1px solid rgba(var(--metal), .5); color: var(--metal-hi); font: 600 11px var(--caps); letter-spacing: .24em; text-transform: uppercase;
    background: radial-gradient(90% 140% at 50% -40%, rgba(var(--metal), .2), transparent 60%), linear-gradient(180deg, rgba(var(--card-a), .95), rgba(var(--card-b), .95));
    box-shadow: 0 0 22px rgba(var(--metal), .14), inset 0 1px 0 rgba(255,246,236,.12);
  }
  .rr .save svg { color: rgba(var(--metal), .9); }
  .rr .save.saved { border-color: rgba(var(--metal), .75); box-shadow: 0 0 30px rgba(var(--metal), .24), inset 0 1px 0 rgba(255,246,236,.16); cursor: default; }
  .rr .save.saved svg { fill: currentColor; }
  .rr .home { width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center; padding: 0; cursor: pointer; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.03); color: #c9d3e2; }
  .rr .home:active { transform: scale(.96); }
  .rr .status-line { min-height: 17px; margin: 0; font: 500 10px var(--caps); letter-spacing: .2em; text-transform: uppercase; color: rgba(var(--metal), .75); }
  .rr .end-error { margin: 0; font-size: 12px; color: #fca5a5; }
  .rr .signoff { margin: 18px 0 0; font: 500 10px var(--caps); letter-spacing: .42em; text-transform: uppercase; color: rgba(148,163,184,.35); text-align: center; }

  /* paywall: how many replies */
  .rr .reply-qty { margin: 14px auto 0; display: flex; align-items: center; justify-content: center; gap: 6px; }
  .rr .reply-qty button { width: 44px; height: 44px; border-radius: 50%; border: 1px solid rgba(var(--metal), .3); background: rgba(var(--metal), .04); color: var(--metal-hi); font: 500 22px/1 var(--display); cursor: pointer; }
  .rr .reply-qty button:disabled { opacity: .3; cursor: default; }
  .rr .reply-qty span { min-width: 34px; text-align: center; font: 500 26px/1 var(--display); color: #fff; font-variant-numeric: lining-nums tabular-nums; }

  /* ── The forecast: one headed card (the key dates inside, Listen on the divider) ── */
  .rr .opening.has-dates { padding-bottom: 0; }
  .rr .hero-split { display: flex; align-items: center; gap: 12px; margin: 22px 0 2px; }
  .rr .hero-split i { flex: 1; height: 1px; background: linear-gradient(90deg, transparent, rgba(255,255,255,.18)); }
  .rr .hero-split i:last-child { transform: scaleX(-1); }
  .rr .hero-split .listen { flex: none; }
  .rr .hero-split.no-listen { gap: 0; }
  /* One sweep on the hero: the card's own shine crosses the dates too, so the row has none of its own. */
  .rr .opening .dates-in::after { display: none; }
  .rr .dates-head { margin: 14px 0 0; text-align: center; color: #f2f5fa; font: 500 24px/1.25 var(--display);
    text-shadow: 0 2px 5px rgba(0,0,0,.9), 0 5px 18px rgba(0,0,0,.72), 0 0 36px rgba(0,0,0,.55); }
  .rr .opening .dates-in { margin: 0 -20px; border-radius: 0; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
  .rr .opening .dc-div { margin: 18px 0; }

  /* ── Your Compass: working for you · pushing against you · your direction ── */
  .rr .part.landing.closing .flowtext { font-size: 19px; font-style: normal; color: var(--txt); }
  .rr .cp + .cp { margin-top: 18px; }
  .rr .cp-label { margin: 0 0 4px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; font: 600 9.5px var(--caps); letter-spacing: .2em; text-transform: uppercase; color: var(--accent); }
  .rr .cp.against .cp-label { color: rgb(var(--caution)); }
  .rr .cp.direction .cp-label { color: var(--metal-hi); }
  .rr .cp-contact { font: italic 500 15px/1.3 var(--display); letter-spacing: 0; text-transform: none; color: var(--sky-muted); }
  .rr .part.landing.closing .bal-how { margin-top: 10px; }
  .rr .bal-how b { font-weight: 600; color: var(--metal-hi); }
  .rr .cp.direction { margin-top: 22px; }
  /* The closing's title: its two finale lines (e.g. "Say what you want. / Let it be met."). */
  .rr .part.landing.closing h2.finale-head {
    margin: 0 0 22px; text-align: center; font: italic 500 28px/1.3 var(--display); color: color-mix(in srgb, var(--metal-hi) 35%, #fff);
    text-shadow: 0 0 24px rgba(var(--metal), .35), 0 2px 6px rgba(0,0,0,.8);
  }
  .rr .part.landing.closing.armed h2.finale-head {
    -webkit-mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); mask-image: linear-gradient(#000 0 42%, transparent 58% 100%);
    -webkit-mask-size: 100% 240%; mask-size: 100% 240%; -webkit-mask-position: 0 100%; mask-position: 0 100%;
  }
  .rr .part.landing.closing.armed.seen h2.finale-head { animation: rrSweep 1.6s cubic-bezier(.33,0,.2,1) .1s both; }
  .rr .part.landing.closing.armed.seen .flowtext { animation-delay: .9s; }
  .rr .part.landing.closing.armed.seen .finale-mark { animation-delay: 2.6s; }

  /* Ask about your reading: a title, one line, one message-style field. */
  .rr .ask-card .ask-head { padding: 20px 18px 0; text-align: center; }
  .rr .ask-title { margin: 0; font: 500 25px/1.2 var(--display); color: #fff; text-shadow: 0 2px 5px rgba(0,0,0,.8); }
  .rr .ask-sub { margin: 6px 0 0; font: 500 15.5px/1.45 var(--display); color: var(--label-c); }
  .rr .ask-sub b { font-weight: 600; color: var(--metal-hi); }
  .rr .ask-card .ask-body { padding: 14px; }
  .rr .ask-card .paywall .reply-qty { margin-top: 0; }
  .rr .ask-inline { display: flex; align-items: flex-end; gap: 8px; padding: 6px 6px 6px 16px; border-radius: 26px;
    border: 1px solid rgba(var(--metal), .28); background: rgba(var(--card-b), .75); transition: border-color .2s ease; }
  .rr .ask-inline:focus-within { border-color: rgba(var(--metal), .55); }
  .rr .ask-inline textarea { flex: 1; min-width: 0; min-height: 26px; max-height: 160px; margin: 0; padding: 8px 0; border: 0; outline: none; resize: none; overflow-y: auto;
    background: none; color: #f2f5fa; font: italic 500 18px/1.45 var(--display); }
  .rr .ask-inline textarea::placeholder { color: var(--muted-c); }
  .rr .ask-send { flex: none; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 50%; cursor: pointer;
    border: 1px solid rgba(var(--metal), .5); background: linear-gradient(180deg, rgba(var(--metal), .22), rgba(var(--metal), .08)); color: var(--metal-hi);
    transition: opacity .2s ease, transform .15s ease; }
  .rr .ask-send:disabled { opacity: .35; cursor: default; }
  .rr .ask-send:not(:disabled):active { transform: scale(.94); }
  .rr .ask-send.busy svg { animation: rrBusy 1s ease-in-out infinite; }
  @keyframes rrBusy { 0%, 100% { transform: translateY(1px); opacity: .6; } 50% { transform: translateY(-2px); opacity: 1; } }

  /* The end: Save and Home on one row; Sources below as quiet reference; then the sign-off. */
  .rr .rr-flow > .end { margin-top: 30px; gap: 6px; }
  .rr .end > .end-row { flex-direction: row; justify-content: center; gap: 12px; }
  .rr .end-row > .save { width: auto; padding: 0 26px; }
  .rr .rr-flow > .sources { padding-top: 4px; }
  .rr .rr-flow > .signoff { margin-top: 26px; }
  .rr .part.landing.closing .cp.direction .flowtext { font-size: 21px; line-height: 1.55; font-style: italic; color: var(--txt-hi); }

  /* ── The dated readings: each day in the closing's layout ── */
  .rr .part.landing.day-land { margin-top: 10px; }
  /* The glow stays inside each day, so stacked landings don't show a cut edge. */
  .rr .part.landing.day-land::before { top: 0; background: radial-gradient(60% 38% at 50% 40%, rgba(var(--metal), .08), transparent 70%), radial-gradient(75% 40% at 50% 58%, rgba(var(--t1), .09), transparent 72%); }
  .rr .part.landing.day-land .dl-date { margin: 0 0 8px; text-align: center; font: 600 10px var(--caps); letter-spacing: .24em; text-transform: uppercase; color: var(--accent); text-shadow: 0 0 10px rgba(var(--t1), .45); }
  .rr .part.landing.day-land .dl-date.against { color: rgb(var(--caution)); text-shadow: 0 0 10px rgba(var(--caution), .35); }
  .rr .part.landing.day-land.armed .dl-date { -webkit-mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); -webkit-mask-size: 100% 240%; mask-size: 100% 240%; -webkit-mask-position: 0 100%; mask-position: 0 100%; }
  .rr .part.landing.day-land.armed.seen .dl-date { animation: rrSweep 1.2s cubic-bezier(.33,0,.2,1) 0s both; }
  .rr .part.landing.day-land.armed.seen .flowtext.bal-how { animation-delay: 1.6s; }
  .rr .part.landing.day-land.caution .bal-how b { color: color-mix(in srgb, rgb(var(--caution)) 55%, #fff); }
  .rr .part.landing.day-land::after { content: ""; position: absolute; inset: 0 -10px; border-radius: 22px; pointer-events: none; box-shadow: 0 0 0 0 transparent; transition: box-shadow .5s ease; }
  .rr .part.landing.day-land.flash::after { box-shadow: 0 0 0 2px rgba(var(--t1), .22), 0 0 40px rgba(var(--t1), .12); }
  .rr .part.landing.day-land.caution.flash::after { box-shadow: 0 0 0 2px rgba(var(--caution), .22), 0 0 40px rgba(var(--caution), .10); }
  /* The headline stays the main header; the date sits under it at the small-caps size, clearly readable. */
  .rr .part.landing.day-land .finale-head { margin-bottom: 10px; }
  .rr .dl-day { margin: 0 0 26px; text-align: center; font: 600 10.5px var(--caps); letter-spacing: .26em; text-transform: uppercase; color: var(--txt-hi);
    text-shadow: 0 0 10px rgba(var(--t1), .35); }
  .rr .part.landing.day-land .dl-date { margin-bottom: 10px; font-size: 10.5px; letter-spacing: .3em; }
  .rr .part.landing.day-land.armed .dl-day { -webkit-mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); -webkit-mask-size: 100% 240%; mask-size: 100% 240%; -webkit-mask-position: 0 100%; mask-position: 0 100%; }
  .rr .part.landing.day-land.armed.seen .dl-day { animation: rrSweep 1.4s cubic-bezier(.33,0,.2,1) .5s both; }
  /* Reading Recap: one concluding piece, in paragraphs. */
  .rr .recap-label { margin: 0 0 10px; text-align: center; font: 600 10px var(--caps); letter-spacing: .3em; text-transform: uppercase; color: var(--metal-hi); }
  .rr .part.landing.closing.recap .flowtext + .flowtext { margin-top: 16px; }
  .rr .part.landing.closing.recap .flowtext:last-of-type { font-style: italic; color: var(--txt-hi); }
  /* The recap ends on a fine line, with the sources as its footnote. */
  .rr .recap-rule { height: 1px; margin: 30px 0 4px; background: linear-gradient(90deg, transparent, rgba(var(--metal), .45) 30%, rgba(var(--metal), .45) 70%, transparent); }
  .rr .recap-sources { margin-top: 0; }
  .rr .part.landing.closing.recap { padding-bottom: 26px; }
  /* Each dated reading: Prediction leads (white label, italic text), Action in gold like Your direction. */
  .rr .part.landing.day-land .finale-head { margin-bottom: 24px; }
  /* The Prediction: the lead of each day. No container: a twinkling star, the word in shimmering gold,
     a hairline that fades toward the edge, and the text a touch larger with a faint glow. */
  .rr .cp.prediction .cp-label { align-items: center; flex-wrap: nowrap; gap: 8px; margin-bottom: 8px; }
  .rr .cp.prediction .cp-contact { white-space: nowrap; }
  .rr .pred-star { font-size: 10px; letter-spacing: 0; color: var(--metal-hi); text-shadow: 0 0 8px rgba(var(--metal), .9), 0 0 16px rgba(var(--t1), .6);
    animation: predTwinkle 3.2s ease-in-out infinite; }
  /* Love: a heart in place of the star, with a soft heartbeat. */
  .rr .pred-star.heart { display: inline-flex; animation-name: predBeat; animation-duration: 2.6s; filter: drop-shadow(0 0 5px rgba(var(--metal), .9)) drop-shadow(0 0 10px rgba(var(--t1), .7)); text-shadow: none; }
  .rr .pred-star.heart svg { width: 11px; height: 11px; }
  @keyframes predBeat { 0%, 100% { transform: scale(.9); opacity: .8; } 12% { transform: scale(1.18); opacity: 1; } 24% { transform: scale(.96); } 36% { transform: scale(1.1); opacity: 1; } 60% { transform: scale(.92); opacity: .85; } }
  @keyframes predTwinkle { 0%, 100% { opacity: .65; transform: scale(.9) rotate(0deg); } 50% { opacity: 1; transform: scale(1.2) rotate(20deg); } }
  .rr .pred-word { font-size: 10.5px; letter-spacing: .3em;
    background: linear-gradient(90deg, var(--metal-hi) 0%, var(--metal-hi) 38%, #fff 50%, var(--metal-hi) 62%, var(--metal-hi) 100%);
    background-size: 260% 100%; background-position: 100% 0; -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 0 6px rgba(var(--metal), .45)); animation: predShine 6s ease-in-out 1.2s infinite; }
  @keyframes predShine { 0%, 55% { background-position: 100% 0; } 85%, 100% { background-position: 0 0; } }
  .rr .pred-rule { flex: 1; min-width: 16px; height: 1px; margin-left: 4px; background: linear-gradient(90deg, rgba(var(--metal), .6), rgba(var(--t1), .25) 40%, transparent); }
  .rr .part.landing.closing .cp.prediction .flowtext { font-style: italic; font-size: 21px; line-height: 1.6; color: #fff; text-shadow: 0 0 22px rgba(var(--t1), .22); }
  @media (prefers-reduced-motion: reduce) { .rr .pred-star, .rr .pred-word { animation: none !important; } }
  .rr .cp.action .cp-label { color: var(--metal-hi); }
  .rr .cp.action b { font-weight: 600; color: var(--metal-hi); }
  .rr .part.landing.day-land.caution .cp.action b { color: color-mix(in srgb, rgb(var(--caution)) 55%, #fff); }
  .rr .cp.action { margin-top: 22px; }
  @media (prefers-reduced-motion: reduce) { .rr .part.landing.day-land .dl-day { -webkit-mask-image: none !important; mask-image: none !important; } .rr .part.landing.day-land .dl-date { -webkit-mask-image: none !important; mask-image: none !important; } }

  /* ── The six-section reading ── */
  .rr .hero.hx { padding: calc(env(safe-area-inset-top) + 46px) 0 34px; text-align: center; isolation: isolate; }
  .rr .hx .pill { margin-bottom: 24px; }
  .rr .hx .focus { line-height: 1.02; }
  .rr .hx .span { margin: 22px 0 0; font: italic 500 21px/1.3 var(--display); font-variant-numeric: lining-nums; color: var(--accent); }
  .rr .mark { color: var(--accent); font-weight: 600; font-variant-numeric: lining-nums; }
  .rr .guide { list-style: none; counter-reset: g; margin: 0; padding: 0; }
  .rr .guide li { position: relative; counter-increment: g; padding-left: 30px; font: 500 19px/1.6 var(--display); color: var(--txt-hi); }
  .rr .guide li + li { margin-top: 18px; }
  .rr .guide li::before { content: counter(g); position: absolute; left: 0; top: -1px; font: 500 25px/1.3 var(--display); font-variant-numeric: lining-nums; color: rgba(var(--metal), .85); }
  .rr .part.landing.closing.last { padding-bottom: 26px; }
  .rr .part.landing.armed .guide { -webkit-mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); mask-image: linear-gradient(#000 0 42%, transparent 58% 100%); -webkit-mask-size: 100% 240%; mask-size: 100% 240%; -webkit-mask-position: 0 100%; mask-position: 0 100%; }
  .rr .part.landing.armed.seen .guide { animation: rrSweep 2.4s cubic-bezier(.33,0,.2,1) .7s both; }
  /* Their placements as a constellation: the line draws itself and the stars come up along it. */
  .rr .con { display: block; overflow: visible; }
  .rr .con.back { position: absolute; z-index: -1; left: 50%; top: calc(env(safe-area-inset-top) - 26px); width: min(420px, 104%); transform: translateX(-50%); opacity: .5; pointer-events: none; }
  .rr .con.named { width: min(300px, 100%); margin: -4px auto 18px; }
  .rr .con .ln { fill: none; stroke: rgba(var(--metal), .55); stroke-width: 1; stroke-dasharray: 1; animation: conLine 3.2s cubic-bezier(.4,0,.2,1) .3s both; }
  .rr .con circle { fill: rgba(var(--metal), .85); }
  .rr .con circle.on { fill: var(--metal-hi); }
  .rr .con circle.halo { fill: rgba(var(--t1), .13); }
  .rr .con .st { animation: conStar .7s ease calc(.3s + var(--i) * .4s) both; }
  .rr .con text { font: italic 500 17px var(--display); fill: var(--label-c); animation: conStar 1s ease 2.4s both; }
  .rr .part.landing.armed:not(.seen) .con * { animation-play-state: paused; }
  @keyframes conLine { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
  @keyframes conStar { from { opacity: 0; } to { opacity: 1; } }

  .rr button:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }

  @media (prefers-reduced-motion: reduce) {
    .rr *, .rr *::before, .rr *::after { animation: none !important; transition: none !important; }
    .rr .part.landing .flowtext, .rr .part.landing .finale, .rr .part.landing .finale-mark, .rr .part.landing .guide { -webkit-mask-image: none !important; mask-image: none !important; }
  }
`;