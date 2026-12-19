"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Heart, Wallet, Briefcase, Mic, ChevronLeft, ChevronRight } from "lucide-react";
import { loadStripe } from "@stripe/stripe-js";
import { EmbeddedCheckoutProvider, EmbeddedCheckout } from "@stripe/react-stripe-js";
import {
  loadChart,
  saveChart,
  isChartFresh,
  saveIntake,
  clearIntake,
  clearReading,
} from "@/lib/chartStore";
import { PRICING } from "@/lib/paywallConfig";
import ReadingAmbience from "@/app/components/ReadingAmbience";
import type { ThemeKey } from "@/app/components/ReadingAmbience";
import { createEdgeTrail, type EdgeTrail, type TrailBox, type TrailConfig, type StreamConfig, type RGB } from "@/lib/edgeTrail";
import { createBorderSparkle, type BorderSparkle } from "@/lib/borderSparkle";

/**
 * YOUR DAY — the daily panel and the reading intake in one screen.
 * Replaces ReadingIntakeScreen: every reading path it offered starts here.
 *
 *   Profection Year + Big Three     (hero, hugging the top, just under the status bar / Dynamic Island)
 *     + Elemental Balance           (the hero's bottom section: the ribbon, with each element's name and count under
 *                                    its colour; the leading element brighter)
 *   Today's Sky                     (no container: Sun season · the moon tonight · Moon sign; the next lunation and
 *                                    retrogrades live on the Sky page)
 *   Today's Horoscope               (24px under Today's Sky. "Today's Horoscope" and the date stay fixed at the top; sealed,
 *                                    the words are blurred with "Tap to reveal" in their middle; tapped, they come into
 *                                    focus where they are. 8-line window, the last line fades, the rest scrolls; seals
 *                                    itself again after GUIDANCE_RESEAL_MS untouched)
 *   Select Reading + the button     (gold; the one shimmer that repeats. Midway between the horoscope and the tab bar;
 *                                    a soft sparkle lives on the button's border, and the arrows send a trail along it)
 *   ‹  What's Coming · Money · Love · Career · Mic  ›   (arrows glow until first used)
 *   Today · Readings · Chart · Sky · Credits   (the tab bar: it belongs to the pager (PagerContainer), so it stays put
 *                                    as the pages move)
 *
 * Colour: "Select Reading" and the arrows are gold; each reading button keeps its own colour, and a soft glow
 * behind the button takes it too (--combo).
 *
 * Reading buttons: press and hold 3s. Everything else fades to dark, the reading's
 * symbols (ReadingAmbience) arrive at 50%, the button flashes, the screen fades to
 * black and /reading/preparing takes over (or Stripe checkout if there are no credits).
 *
 * The voice slide (Ask Anything, the premium feature) changes the atmosphere: arriving on it, everything fades except the
 * hero's empty frame, the arrows and the mic button; the sky turns to aurora and the tab bar steps aside.
 *   · The slide is the microphone's toggle (it replaces the old toggle button): the arrow tap that lands on it switches the
 *     microphone on, as tapping the toggle did; leaving the slide mutes it but keeps it open (as the old toggle's mic stayed
 *     open on the other slides), so coming back never asks again; leaving Your Day or the app going to the background
 *     closes it. Holds use the open microphone. Never switched on for people without voice
 *     access, and never asked for again once refused (the Permissions API says so); a refusal shows "allow it in Settings".
 *   · Press and hold to speak; swipe up cancels. While they speak, the button's top edge sheds glitter that rises, the
 *     strands crossing through the middle, and is absorbed along the hero's bottom edge (lib/edgeTrail stream): more with
 *     a louder voice, none when they stop. The hero breathes a warm light while receiving; their words appear in it,
 *     soft while still a guess and coming into focus when confirmed (four lines at most; the earliest glide off the top).
 *     Browser speech recognition first, Whisper as backup.
 *   · "or type it instead" (under the button): the hero becomes the text box, sparkles gather round its edge while they
 *     type (none in pauses), and Cancel / Ask sit just above the keyboard.
 *
 * The panel fills its pager slot (height: 100%) and never scrolls the page.
 */

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!);

declare global {
  interface Window {
    ttq?: { track: (event: string, params?: Record<string, unknown>) => void };
  }
}

/* ── Types ─────────────────────────────────────────────────────────── */
interface UserStatus {
  credits: number;
  jxlCredits?: number;
  isSubscribed: boolean;
  membershipJxlUsed?: number;
  membershipEntitlements?: { jxlPerMonth: number | null; addContext: boolean } | null;
}

interface DailyPanelProps {
  userStatus?: UserStatus | null;
  /** True while this panel is the one on screen. Going offscreen turns the mic off and cancels any hold. */
  isActive?: boolean;
  /** Opens Credits with intent (second tap on a locked feature). "guidance" = the daily members line. */
  onOpenCredits?: (intent: "context" | "voice" | "guidance") => void;
  dailyHoroscope?: string | null;
  onOpenHoroscope?: () => Promise<string | null | void> | string | null | void;
  /** Accepted so the pager can pass the same props it gave ReadingIntakeScreen; not shown here. */
  onSwipeLeft?: () => void;
}

interface NatalPlacement { name: string; sign: string; degree: string; house?: number }
interface UpgradeChartPoint { name: string; sign: string; degree: string; house: string }
interface TransitPlanet { name: string; sign: string; degree: string; isRetrograde: boolean; house?: number }
interface MoonPhaseData {
  phaseName: string;
  illuminationPercent: number;
  nextEventName: "New Moon" | "Full Moon";
  daysUntilNextEvent: number;
  moonSign: string;
  moonDegree: string;
}
interface ProfectionData { profectionYear: number; age: number; activatedSign: string; activatedHouse?: number; timeLord: string }
type LockedFeature = "context" | "voice" | "guidance";

/* ── Minimal SpeechRecognition typings (not in every TS DOM lib) ── */
interface AskSpeechAlternative { readonly transcript: string }
interface AskSpeechResult { readonly isFinal: boolean; readonly length: number; [index: number]: AskSpeechAlternative }
interface AskSpeechResultList { readonly length: number; [index: number]: AskSpeechResult }
interface AskSpeechEvent extends Event { readonly results: AskSpeechResultList }
interface AskSpeechErrorEvent extends Event { readonly error: string }
interface AskSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: AskSpeechEvent) => void) | null;
  onerror: ((e: AskSpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognition(): (new () => AskSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => AskSpeechRecognition;
    webkitSpeechRecognition?: new () => AskSpeechRecognition;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/* ── Timing ────────────────────────────────────────────────────────── */
// Press-and-hold: a short grace period keeps taps from darkening the screen, then
// one continuous fade over the full hold. Haptic ticks mark each second.
const HOLD_ARM_MS = 220;
const HOLD_STEP_MS = 1000;
const HOLD_TOTAL_MS = 3000;
// The reading's themed symbols arrive halfway through the hold.
const HOLD_AMBIENCE_MS = Math.round(HOLD_TOTAL_MS * 0.5);
const ASK_MIN_HOLD_MS = 450;
const ENGAGE_MS = 2000; // arrows / toggle stay in focus this long after a touch
// The horoscope: the reveal takes its time (the text comes into focus top to bottom).
const GUIDANCE_UNSEAL_MS = 650;   // the title and date have mostly glided up; the text starts to come into focus
const GUIDANCE_OPEN_MS = 4650;    // reveal finished: the text comes into focus over the difference (4s)
const GUIDANCE_RESEAL_MS = 30000; // open this long without a touch or scroll → back to "Tap to reveal"
const GUIDANCE_RETURN_MS = 1700;  // the text blurs back and the seal fades in
/* ── Reading switch: swipe shimmer ────────────────────────────────── */
// Tapping an arrow "swipes" the button in place: its side edges light and shed glitter (lib/edgeTrail,
// shared with the pager's screen-edge shimmer). › trails out on the left, ‹ on the right; the other
// edge only glints faintly.
const BUTTON_TRAIL: Partial<TrailConfig> = {}; // the shared defaults were tuned on this button
const BUTTON_RADIUS = 20;      // the button's corner radius (px)
const BUTTON_LEAD = 0.4;       // brightness of the leading edge, relative to the trailing edge
const ARROWS_USED_KEY = "astroproxl:arrows-used";

/* ── The voice slide ───────────────────────────────────────────────── */
/** Sliding off the voice slide: true = the microphone is fully switched off (the orange dot goes out), exactly as the old
 *  toggle's "off" did; coming back switches it on again. false = it's only muted (the dot stays until leaving Your Day),
 *  for phones that ask again after a full switch-off. */
// true: swiping off the voice slide closes the microphone, so the phone's mic indicator goes out. Their saved toggle stays
// on, and coming back opens it again by itself. (false keeps it open but silent: no re-opening, but the indicator stays.)
const MIC_OFF_RELEASES = true;
/** The mic toggle's setting, saved on this phone. On: the microphone opens by itself on arriving at the voice slide
 *  (muted when they swipe away). Off (or never switched on): the app never asks; only the toggle turns it on. */
const MIC_PREF_KEY = "astroproxl:mic-on";
const readMicPref = () => { try { return window.localStorage.getItem(MIC_PREF_KEY) === "1"; } catch { return false; } };
const saveMicPref = (on: boolean) => { try { window.localStorage.setItem(MIC_PREF_KEY, on ? "1" : "0"); } catch { /* storage unavailable */ } };
const MIC_TRAIL_HEX = "#E2E8F0"; // the mic slide's colour: the reading combo is white here; gold is kept for the horoscope and members
// The voice level (Reading Intake's mechanics: auto-gain loudness, fast attack / slower release). It drives the stream.
const VOICE = {
  attack: 0.45,
  release: 0.12,
  noiseGate: 0.012,
  gold: [236, 201, 128] as RGB,
};
/** The stream and the typing sparkle (lib/edgeTrail). Empty = edgeTrail's STREAM_DEFAULTS, which are the values tuned in
 *  the preview. To change them, paste the preview's "Copy settings" output here. */
const VOICE_STREAM: Partial<StreamConfig> = {};
const TYPE_FEED = 0.35;         // how much each keystroke feeds the typing sparkle (0–1)
const TYPE_DECAY = 1.8;         // how quickly it fades when they pause (per second)
const SHORT_HOLD_MS = 1500;     // "Hold a little longer" shows this long
const VS_PROMPT = "Hold the button and say what’s actually going on.";
const HERO_RADIUS = 22;         // the hero card's corner radius, for the stream's landing edge and the typing sparkle
const VS_SETTLE_MS = 1300;      // a heard word stays soft (a guess, still made of light) this long, then comes into focus
const SEND_PAUSE_MS = 700;      // the question rests in the hero with "Reading the sky…" this long before the reading opens
type VoiceStage = "idle" | "listening" | "sent" | "short" | "typing";
type VsWord = { w: string; born: number; soft: boolean };

/* ── Readings ──────────────────────────────────────────────────────── */
function CrystalBall({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="10" r="7" />
      <path d="M8.4 15.9 7 19.5h10l-1.4-3.6" />
      <path d="M5.5 19.5h13" />
      <path d="M8.6 7.6a3.8 3.8 0 0 1 2.4-1.9" />
      <path d="m14 9.2.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5Z" />
    </svg>
  );
}

type AreaId = "love" | "money" | "career" | "other";
interface Area {
  id: AreaId;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  defaultQuestion: string;
  colors: { bg: string; border: string; glow: string; text: string };
}
const AREAS: Area[] = [
  {
    id: "other",
    title: "What’s Coming",
    icon: CrystalBall,
    description: "What to expect in the next 30–45 days.",
    defaultQuestion: "What is coming for me in the next 30–45 days?",
    colors: { bg: "rgba(49, 46, 129, 0.22)", border: "rgba(139, 92, 246, 0.76)", glow: "rgba(139, 92, 246, 0.22)", text: "#C4B5FD" },
  },
  {
    id: "money",
    title: "Money",
    icon: Wallet,
    description: "Income, stability, opportunities, and financial timing",
    defaultQuestion: "What is coming for me with money over the next 30–45 days?",
    colors: { bg: "rgba(20, 83, 45, 0.22)", border: "rgba(52, 211, 153, 0.74)", glow: "rgba(34, 197, 94, 0.22)", text: "#86EFAC" },
  },
  {
    id: "love",
    title: "Love",
    icon: Heart,
    description: "Relationships, romance, or emotional patterns",
    defaultQuestion: "What is coming for me in love over the next 30–45 days?",
    colors: { bg: "rgba(131, 24, 67, 0.18)", border: "rgba(251, 113, 133, 0.78)", glow: "rgba(244, 114, 182, 0.20)", text: "#FDA4AF" },
  },
  {
    id: "career",
    title: "Career",
    icon: Briefcase,
    description: "Work, recognition, direction, and next steps",
    defaultQuestion: "What is coming for me in my career over the next 30–45 days?",
    colors: { bg: "rgba(30, 58, 138, 0.22)", border: "rgba(147, 197, 253, 0.76)", glow: "rgba(59, 130, 246, 0.22)", text: "#93C5FD" },
  },
];
// Slides 0–3 are the readings (What's Coming first); the mic is the last slide.
const SLIDE_COUNT = AREAS.length + 1;
const MIC_SLIDE = AREAS.length;

/* ── Vocabulary ────────────────────────────────────────────────────── */
// U+FE0E forces text presentation so iOS never swaps these for emoji.
const T = "︎";
const GLYPHS: Record<string, string> = {
  Sun: `☉${T}`, Moon: `☽${T}`, Mercury: `☿${T}`, Venus: `♀${T}`, Mars: `♂${T}`,
  Jupiter: `♃${T}`, Saturn: `♄${T}`, Uranus: `♅${T}`, Neptune: `♆${T}`, Pluto: `♇${T}`,
};
const SIGN_RULERS: Record<string, string> = {
  Aries: "Mars", Taurus: "Venus", Gemini: "Mercury", Cancer: "Moon",
  Leo: "Sun", Virgo: "Mercury", Libra: "Venus", Scorpio: "Mars",
  Sagittarius: "Jupiter", Capricorn: "Saturn", Aquarius: "Saturn", Pisces: "Jupiter",
};
// Keep element balance anchored to the original natal set (no angles or calculated points).
const ELEMENT_BALANCE_ORDER = ["Sun", "Moon", "Ascendant", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];

type Element = "Fire" | "Earth" | "Air" | "Water";
const SIGN_ELEMENTS: Record<string, Element> = {
  Aries: "Fire", Leo: "Fire", Sagittarius: "Fire",
  Taurus: "Earth", Virgo: "Earth", Capricorn: "Earth",
  Gemini: "Air", Libra: "Air", Aquarius: "Air",
  Cancer: "Water", Scorpio: "Water", Pisces: "Water",
};
const ELEMENT_COLORS: Record<Element, { border: string; glow: string; text: string; bar: string }> = {
  Fire:  { border: "rgba(249, 115, 22, 0.75)", glow: "rgba(239, 68, 68, 0.28)",  text: "#FDBA74", bar: "#F97316" },
  Earth: { border: "rgba(52, 211, 153, 0.65)", glow: "rgba(16, 185, 129, 0.24)", text: "#6EE7B7", bar: "#34D399" },
  Air:   { border: "rgba(226, 232, 240, 0.60)", glow: "rgba(213, 222, 234, 0.22)", text: "#E2E8F0", bar: "#D5DEEA" },   // silver, so it doesn't blend into Water
  Water: { border: "rgba(96, 165, 250, 0.70)",  glow: "rgba(59, 130, 246, 0.26)",  text: "#93C5FD", bar: "#60A5FA" },
};
const ELEMENT_ORDER: Element[] = ["Fire", "Earth", "Air", "Water"];
const NEUTRAL = "#94A3B8";
// Without a chart the Big Three accents fall back to gold / indigo / teal.
const FALLBACK = { sun: "#DAB768", sunText: "#F1D694", moon: "#818CF8", rise: "#5EEAD4", prof: "#DAB768" };
// Hero glow strength (Reading Intake used 0.65).
const HERO_GLOW = 0.55;
/** The hero's fill (see .dp-card-in::before): "none" keeps the plain card; or
 *  "pools" | "horizon" | "crown" | "wash" | "columns" | "nebula". */
const HERO_FILL: "none" | "pools" | "horizon" | "crown" | "wash" | "columns" | "nebula" = "none";
/** The light around the hero (see [data-glow]): "soft" (the chart colours under the card) | "off" | "strong" |
 *  "elements" (the edge drawn in the elemental blend, glowing) | "gold" (a fine gold rim and halo). */
const HERO_GLOW_STYLE: "soft" | "off" | "strong" | "elements" | "gold" = "soft";

const elementOf = (sign?: string): Element | null => (sign ? SIGN_ELEMENTS[sign] ?? null : null);
const colorsOf = (sign?: string) => { const el = elementOf(sign); return el ? ELEMENT_COLORS[el] : null; };
const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"]; const v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
const rulerPhrase = (planet: string) => (planet === "Sun" || planet === "Moon" ? `the ${planet}` : planet);
function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(hex: string, alpha: number) {
  const [r, g, b] = rgbOf(hex);
  return `rgba(${r},${g},${b},${+alpha.toFixed(3)})`;
}

// Element bar: each element holds its own color through the middle of its share and blends into its
// neighbours across the boundaries, so the bar reads as one merged ribbon.
function elementGradient(counts: Record<Element, number>): string {
  const present = ELEMENT_ORDER.filter((el) => counts[el] > 0);
  const total = present.reduce((n, el) => n + counts[el], 0) || 1;
  let at = 0;
  const stops = present.flatMap((el) => {
    const w = (counts[el] / total) * 100, c = ELEMENT_COLORS[el].bar, start = at;
    at += w;
    return [`${c} ${(start + w * 0.3).toFixed(1)}%`, `${c} ${(start + w * 0.7).toFixed(1)}%`];
  });
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

function localDayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
const HOROSCOPE_KEY_PREFIX = "astroproxl:daily-horoscope:v2:";
const horoscopeKey = (day = localDayKey()) => `${HOROSCOPE_KEY_PREFIX}${day}`;
/** Removes cached horoscopes from earlier days (one is stored per day). */
function pruneOldHoroscopes(): void {
  try {
    const keep = horoscopeKey(), stale: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(HOROSCOPE_KEY_PREFIX) && k !== keep) stale.push(k);
    }
    stale.forEach((k) => window.localStorage.removeItem(k));
  } catch { /* storage unavailable */ }
}

/** Today's horoscope as the route returns it. `access` says whose copy this is. */
interface DailyGuidance {
  /** The free part: three linked sentences. */
  text: string;
  /** Points at today's timed moment; null when there is none (then nothing is locked). */
  bridge: string | null;
  /** The moment itself: members (and new accounts' first days) only. */
  locked: string | null;
  /** Same-length filler for the gold blur, for everyone else. Reveals nothing. */
  teaser: string | null;
  access: "member" | "taste" | "locked" | "open";
}
function readGuidance(raw: unknown): DailyGuidance | null {
  if (typeof raw === "string") return raw.trim() ? { text: raw.trim(), bridge: null, locked: null, teaser: null, access: "open" } : null;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.horoscope === "string" ? r.horoscope.trim() : typeof r.text === "string" ? r.text.trim() : "";
  if (!text) return null;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const access = r.access === "member" || r.access === "taste" || r.access === "locked" ? r.access : "open";
  return { text, bridge: str(r.bridge), locked: str(r.locked), teaser: str(r.teaser), access };
}

function CrownIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 18h18l-1.5-9-4.5 4-3-7-3 7-4.5-4L3 18Zm0 2h18v1.5H3V20Z" />
    </svg>
  );
}


let hapticSwitch: HTMLLabelElement | null = null;
function triggerHaptic(pattern: number | number[] = 12) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") { navigator.vibrate(pattern); return; }
    // iOS has no vibrate: flipping a hidden switch control gives a light tap (iOS 18+; only during a touch). From JxlPanel.
    if (typeof document === "undefined") return;
    if (!hapticSwitch || !hapticSwitch.isConnected) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      input.tabIndex = -1;
      label.setAttribute("aria-hidden", "true");
      label.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
      label.appendChild(input);
      document.body.appendChild(label);
      hapticSwitch = label;
    }
    hapticSwitch.click();
  } catch {
    // Haptics are optional.
  }
}

/** An element's rounded box in a canvas's coordinates (for lib/edgeTrail), optionally inset (to sit on a border line). */
function boxIn(canvas: HTMLCanvasElement | null, el: HTMLElement | null, r: number, inset = 0): TrailBox | null {
  if (!canvas || !el) return null;
  const c = canvas.getBoundingClientRect(), b = el.getBoundingClientRect();
  if (!b.width || !b.height) return null;
  return { x: b.left - c.left + inset, y: b.top - c.top + inset, w: b.width - 2 * inset, h: b.height - 2 * inset, r };
}

function trackTtq(event: string, params?: Record<string, unknown>) {
  try {
    if (typeof window !== "undefined" && window.ttq) window.ttq.track(event, params);
  } catch {
    // silent
  }
}

function readStatus(d: Record<string, unknown>): UserStatus {
  return {
    credits: Number(d.credits ?? 0),
    jxlCredits: Number(d.jxlCredits ?? 0),
    isSubscribed: d.isSubscribed === true,
    membershipJxlUsed: Number(d.membershipJxlUsed ?? 0),
    membershipEntitlements: (d.membershipEntitlements as UserStatus["membershipEntitlements"]) ?? null,
  };
}


/* ── Moon drawn from the real illumination percent ── */
function MoonDisc({ illumination, waxing, size = 46 }: { illumination: number; waxing: boolean; size?: number }) {
  const gradientId = useId().replace(/:/g, "");
  const f = Math.min(1, Math.max(0, illumination / 100));
  const r = 46, c = 50;
  const top = `${c} ${c - r}`, bottom = `${c} ${c + r}`;
  const rx = Math.abs(1 - 2 * f) * r;
  const outerSweep = waxing ? 1 : 0;
  const terminatorSweep = f >= 0.5 ? (waxing ? 1 : 0) : (waxing ? 0 : 1);
  const litPath = `M ${top} A ${r} ${r} 0 0 ${outerSweep} ${bottom} A ${rx} ${r} 0 0 ${terminatorSweep} ${top}`;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`dpMoon${gradientId}`} cx="38%" cy="34%" r="75%">
          <stop offset="0%" stopColor="#F1EFF7" />
          <stop offset="55%" stopColor="#C9C7D6" />
          <stop offset="100%" stopColor="#9A98AC" />
        </radialGradient>
      </defs>
      <circle cx={c} cy={c} r={r} fill="#151A30" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
      {f > 0.995 ? (
        <circle cx={c} cy={c} r={r} fill={`url(#dpMoon${gradientId})`} />
      ) : f > 0.005 ? (
        <path d={litPath} fill={`url(#dpMoon${gradientId})`} />
      ) : null}
      <circle cx="38" cy="40" r="7" fill="rgba(0,0,0,0.10)" />
      <circle cx="60" cy="58" r="5" fill="rgba(0,0,0,0.09)" />
      <circle cx="52" cy="30" r="3.5" fill="rgba(0,0,0,0.08)" />
    </svg>
  );
}

/** Sealed horoscope: a stand-in paragraph (same face, size and line height) blurred behind the title, so the glimpse reads as
 *  words. It says nothing about the day; the real text replaces it under the blur when it arrives. */
const GHOST_TEXT =
  "The sky shifts gently today, and something you have been holding loosens its grip. A conversation, a small choice, a quiet moment alone could matter more than it seems. Let the day show you where your energy wants to go before you decide what it should be. Small steps count, and the patience you show yourself now pays back later this week.";

/** The blurred members teaser runs about one line longer than the server's teaser (its opening words again), so on tall
 *  phones the text ends a line lower and the gap above "Select Reading" doesn't open up. It's decorative and hidden
 *  from screen readers, so nothing new is revealed. */
function veilText(teaser: string): string {
  const extra = teaser.split(" ").reduce((acc, w) => (acc.length + w.length < 52 ? (acc ? `${acc} ${w}` : w) : acc), "");
  return extra ? `${teaser} ${extra}` : teaser;
}

/* ══════════════════════════════════════════════════════════════════ */
export default function DailyPanel({
  userStatus: propUserStatus,
  isActive = true,
  onOpenCredits,
  dailyHoroscope: horoscopeProp,
  onOpenHoroscope,
}: DailyPanelProps) {
  const router = useRouter();
  const shouldReduceMotion = useReducedMotion();

  /* ── Chart ── */
  const [chartStatus, setChartStatus] = useState<"checking" | "ready" | "recalculating" | "error">("checking");
  const [natal, setNatal] = useState<NatalPlacement[]>([]);
  const [transits, setTransits] = useState<TransitPlanet[]>([]);
  const [moonPhase, setMoonPhase] = useState<MoonPhaseData | null>(null);
  const [profection, setProfection] = useState<ProfectionData | null>(null);
  const [chartRead, setChartRead] = useState(false);

  /* ── Horoscope ── */
  const [guidanceData, setGuidanceData] = useState<DailyGuidance | null>(null);
  const horoscope = guidanceData?.text ?? null;
  const [horoAtEnd, setHoroAtEnd] = useState(false);
  const veilRef = useRef<HTMLSpanElement | null>(null);
  const sealRef = useRef<HTMLButtonElement | null>(null);
  const [horoscopeLoading, setHoroscopeLoading] = useState(false);
  const [horoscopeError, setHoroscopeError] = useState<string | null>(null);
  const [dateLine, setDateLine] = useState(""); // "Sunday, December 13": built on the client only
  useEffect(() => { setDateLine(new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })); }, []);
  // sealed → (tap) → waiting (still loading) → revealing → open. Opened once, it stays open for the day.
  const [guidance, setGuidance] = useState<"sealed" | "waiting" | "revealing" | "open">("sealed");
  const [unsealed, setUnsealed] = useState(false);
  const [returning, setReturning] = useState(false); // sealing itself again after being open a while
  const guidanceTimersRef = useRef<number[]>([]);
  const resealTimerRef = useRef<number | null>(null);
  const horoBodyRef = useRef<HTMLParagraphElement | null>(null);

  /* ── Credits ── */
  const [userStatus, setUserStatus] = useState<UserStatus | null>(propUserStatus || null);
  useEffect(() => { if (propUserStatus) setUserStatus(propUserStatus); }, [propUserStatus]);
  const [lockedFeaturePrompt, setLockedFeaturePrompt] = useState<LockedFeature | null>(null);
  const lockedFeatureAttemptsRef = useRef<Record<LockedFeature, number>>({ context: 0, voice: 0, guidance: 0 });

  /* ── Carousel (mic + readings) ── */
  const [slide, setSlide] = useState(0);
  const [prevSlide, setPrevSlide] = useState<number | null>(null);
  const [slideDir, setSlideDir] = useState(1);
  const [engaged, setEngaged] = useState({ prev: false, next: false, toggle: false });
  const [tapped, setTapped] = useState({ prev: false, next: false });
  // The arrows glow until the user has used them once (remembered on this device).
  const [arrowsHint, setArrowsHint] = useState(false);
  useEffect(() => {
    try { setArrowsHint(window.localStorage.getItem(ARROWS_USED_KEY) !== "1"); } catch { setArrowsHint(true); }
  }, []);
  const markArrowsUsed = useCallback(() => {
    setArrowsHint(false);
    try { window.localStorage.setItem(ARROWS_USED_KEY, "1"); } catch { /* storage unavailable */ }
  }, []);
  const engageTimersRef = useRef<Record<string, number>>({});

  /* ── Reading hold ── */
  const [selectedArea, setSelectedArea] = useState<AreaId | null>(null);
  const [holdingArea, setHoldingArea] = useState<AreaId | null>(null);
  const [teaseArea, setTeaseArea] = useState<AreaId | null>(null);
  const [sentArea, setSentArea] = useState<AreaId | null>(null);
  const [ambienceArea, setAmbienceArea] = useState<AreaId | null>(null);
  const [readingFade, setReadingFade] = useState(false);
  const [isCreatingReading, setIsCreatingReading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => { setPortalReady(true); }, []);
  // Installed app (PWA): older iOS reports it only through navigator.standalone.
  const [isPwa, setIsPwa] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    setIsPwa(nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true);
  }, []);
  const holdTimersRef = useRef<number[]>([]);
  const armTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef(0);
  const sendingRef = useRef(false);

  /* ── Voice ── */
  const [askHolding, setAskHolding] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [isTranscribingAsk, setIsTranscribingAsk] = useState(false);
  const [voiceJourneyActive, setVoiceJourneyActive] = useState(false);
  const [voiceNavigating, setVoiceNavigating] = useState(false);
  const askHoldingRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const askHoldStartRef = useRef(0);
  const askPointerStartYRef = useRef(0);
  const askCancelledRef = useRef(false);
  const meterStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const voiceRafRef = useRef<number | null>(null);
  const recognitionRef = useRef<AskSpeechRecognition | null>(null);
  const transcriptRef = useRef("");      // everything heard so far this hold (never shown)
  const speechBaseRef = useRef("");      // text kept across an automatic restart
  const speechStoppingRef = useRef(false);
  const didSubmitVoiceRef = useRef(false);
  const lastSpeechAtRef = useRef(0);
  const holdSeqRef = useRef(0);           // each hold's number (a microphone that arrives after its hold ended isn't attached to it)
  const micSeqRef = useRef(0);            // bumped when the microphone is let go: one still on its way is switched off on arrival
  const micAskRef = useRef<Promise<MediaStream | null> | null>(null);
  const [micState, setMicState] = useState<"idle" | "on" | "denied" | "unavailable">("idle");
  // The toggle's saved setting (read on the client, after the first render).
  const [micPref, setMicPref] = useState(false);
  useEffect(() => { setMicPref(readMicPref()); }, []);
  const micPrefRef = useRef(micPref);
  micPrefRef.current = micPref;
  const [micNudge, setMicNudge] = useState(false);
  const micStateRef = useRef(micState);
  micStateRef.current = micState;

  /* ── The voice slide's stage (the hero) ── */
  const [voiceStage, setVoiceStage] = useState<VoiceStage>("idle");
  const voiceStageRef = useRef(voiceStage);
  voiceStageRef.current = voiceStage;
  const [vsStatus, setVsStatus] = useState("Reading the sky…");
  const vsWordsRef = useRef<VsWord[]>([]);   // the words shown in the hero (the render reads them; vsTick redraws)
  const [vsTick, setVsTick] = useState(0);
  const bumpWords = useCallback(() => setVsTick((t) => t + 1), []);
  const vsTimersRef = useRef<number[]>([]);
  const vsLineHRef = useRef(0);
  const [draft, setDraft] = useState("");
  const [kbInset, setKbInset] = useState(0);
  const typeRafRef = useRef<number | null>(null);
  const typeLevelRef = useRef(0);
  const voiceTrailRef = useRef<EdgeTrail | null>(null);

  /* ── DOM ── */
  const rootRef = useRef<HTMLDivElement | null>(null);
  const askBoxRef = useRef<HTMLDivElement | null>(null);
  const streamCanvasRef = useRef<HTMLCanvasElement | null>(null);   // the voice slide's glitter (stream + typing sparkle)
  const heroRef = useRef<HTMLElement | null>(null);
  const vsTextRef = useRef<HTMLDivElement | null>(null);
  const vsLineRef = useRef<HTMLParagraphElement | null>(null);
  const draftRef = useRef<HTMLTextAreaElement | null>(null);

  /* ════════════════ Chart ════════════════ */

  // Make sure a fresh chart exists (recalculate from the saved birth data if needed).
  useEffect(() => {
    let cancelled = false;
    async function ensureChart() {
      if (isChartFresh()) { setChartStatus("ready"); return; }
      try {
        const response = await fetch("/api/user/get-chart");
        const data = await response.json();
        if (cancelled) return;
        if (!data.chart) { router.push("/chart-data"); return; }
        setChartStatus("recalculating");
        const calcResponse = await fetch("/api/chart-calculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            birthDate: data.chart.birthDate,
            birthTime: data.chart.birthTime,
            birthPlace: data.chart.birthPlace,
            lat: data.chart.lat,
            lng: data.chart.lng,
            timezone: data.chart.timezone,
          }),
        });
        const calcData = await calcResponse.json();
        if (cancelled) return;
        if (!calcResponse.ok || !calcData.success) { setChartStatus("error"); return; }
        saveChart({
          birthDate: data.chart.birthDate,
          birthTime: data.chart.birthTime,
          birthPlace: data.chart.birthPlace,
          lat: data.chart.lat,
          lng: data.chart.lng,
          timezone: data.chart.timezone,
          currentLat: data.chart.currentLat ?? undefined,
          currentLng: data.chart.currentLng ?? undefined,
          currentPlace: data.chart.currentPlace ?? "",
          currentTimezone: data.chart.currentTimezone ?? "",
          chartData: calcData,
        });
        setChartStatus("ready");
      } catch {
        if (!cancelled) setChartStatus("error");
      }
    }
    void ensureChart();
    return () => { cancelled = true; };
  }, [router]);

  // Read the stored chart once it's ready.
  useEffect(() => {
    if (chartStatus !== "ready") return;
    try {
      const data = loadChart()?.chartData as unknown as {
        tropical?: { planets?: NatalPlacement[] };
        upgradeChartPoints?: UpgradeChartPoint[];
        transits?: TransitPlanet[];
        moonPhase?: MoonPhaseData;
        profection?: ProfectionData;
      } | undefined;
      if (!data) return;
      const upgrade = data.upgradeChartPoints ?? [];
      setNatal(
        upgrade.length
          ? upgrade.map((p) => ({ name: p.name, sign: p.sign, degree: p.degree, house: p.house ? Number(p.house) : undefined }))
          : data.tropical?.planets ?? [],
      );
      setTransits(data.transits ?? []);
      setMoonPhase(data.moonPhase ?? null);
      setProfection(data.profection ?? null);
    } catch {
      setChartStatus("error");
    } finally {
      setChartRead(true);
    }
  }, [chartStatus]);

  /* ════════════════ Horoscope ════════════════ */

  useEffect(() => {
    try {
      const cached = window.localStorage.getItem(horoscopeKey());
      if (cached) setGuidanceData(readGuidance(JSON.parse(cached)));
    } catch { /* storage unavailable or an old format */ }
    pruneOldHoroscopes();
  }, []);

  // A horoscope passed in from the parent wins and is cached for the day.
  useEffect(() => {
    const g = readGuidance(horoscopeProp);
    if (!g) return;
    setGuidanceData(g);
    try { window.localStorage.setItem(horoscopeKey(), JSON.stringify(g)); } catch { /* storage unavailable */ }
  }, [horoscopeProp]);

  const fetchHoroscope = useCallback(async () => {
    if (horoscopeLoading) return;
    setHoroscopeLoading(true);
    setHoroscopeError(null);
    const day = localDayKey();   // the day this horoscope is for, even if it arrives after midnight
    try {
      let result: DailyGuidance | null = null;
      if (onOpenHoroscope) {
        // The parent's path returns text only, so it never carries the members line.
        result = readGuidance(await onOpenHoroscope());
      } else {
        const chartData = loadChart()?.chartData as unknown as {
          tropical?: { planets?: unknown[] };
          transits?: unknown[];
          transitAspects?: unknown[];
          profection?: unknown;
          moonPhase?: unknown;
        } | undefined;
        if (!chartData?.tropical?.planets?.length) throw new Error("Your chart is still loading. Please try again.");
        const response = await fetch("/api/daily-horoscope", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            localDate: day,
            tropicalPlanets: chartData.tropical.planets,
            currentTransits: chartData.transits ?? [],
            transitAspects: chartData.transitAspects ?? [],
            profection: chartData.profection ?? null,
            moonPhase: chartData.moonPhase ?? null,
            // Today's moment is timed in the reader's own clock.
            timeZone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })(),
          }),
        });
        const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
        if (!response.ok) throw new Error((payload?.error as string | undefined) || "Today’s horoscope could not be prepared.");
        result = readGuidance(payload);
      }
      if (result) {
        try { window.localStorage.setItem(horoscopeKey(day), JSON.stringify(result)); } catch { /* storage unavailable */ }
        // The day turned over while it was being written: keep it cached for that day, but don't show it today.
        if (localDayKey() !== day) return;
        setGuidanceData(result);
      } else if (!onOpenHoroscope) {
        throw new Error("Today’s horoscope returned without a message. Please try again.");
      }
    } catch (error) {
      setHoroscopeError(error instanceof Error ? error.message : "Today’s horoscope could not be prepared.");
    } finally {
      setHoroscopeLoading(false);
    }
  }, [horoscopeLoading, onOpenHoroscope]);

  // The horoscope is generated only when the seal is tapped (see tapSeal); once fetched it is
  // cached in localStorage for the rest of the day.

  /* ── Horoscope: tap to reveal ── */
  useEffect(() => {
    const timers = guidanceTimersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      if (resealTimerRef.current) window.clearTimeout(resealTimerRef.current);
    };
  }, []);

  // Back to "Tap to reveal": the text blurs back, the heading fades, the centered seal fades in.
  const resealGuidance = useCallback(() => {
    if (resealTimerRef.current) { window.clearTimeout(resealTimerRef.current); resealTimerRef.current = null; }
    guidanceTimersRef.current.forEach((id) => window.clearTimeout(id));
    guidanceTimersRef.current = [];
    const reduce = !!shouldReduceMotion;
    setReturning(!reduce);
    setUnsealed(false);
    setGuidance("sealed");
    guidanceTimersRef.current.push(window.setTimeout(() => {
      if (horoBodyRef.current) horoBodyRef.current.scrollTop = 0;
      setReturning(false);
    }, reduce ? 0 : GUIDANCE_RETURN_MS));
  }, [shouldReduceMotion]);

  // A new day on the reader's own clock (midnight, or a new time zone after travel): yesterday's horoscope is
  // put away and the section seals again, ready for today's. Checked at the next midnight and whenever the app
  // comes back to the front, since a sleeping phone can miss the timer.
  const newDayRef = useRef<() => void>(() => {});
  useEffect(() => {
    newDayRef.current = () => {
      setGuidanceData(null);
      setHoroscopeError(null);
      try {
        const cached = window.localStorage.getItem(horoscopeKey());
        if (cached) setGuidanceData(readGuidance(JSON.parse(cached)));
      } catch { /* storage unavailable or an old format */ }
      pruneOldHoroscopes();
      resealGuidance();
    };
  }, [resealGuidance]);
  useEffect(() => {
    let day = localDayKey(), timer = 0;
    const check = () => {
      const now = localDayKey();
      if (now !== day) { day = now; newDayRef.current(); }
      schedule();
    };
    const schedule = () => {
      window.clearTimeout(timer);
      const n = new Date(), next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 2);
      timer = window.setTimeout(check, Math.min(next.getTime() - n.getTime(), 3600000));
    };
    const onVisibility = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", check);
    schedule();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", check);
    };
  }, []);

  // While open, any touch or scroll on the horoscope restarts the clock, so it never closes mid-read.
  const armReseal = useCallback(() => {
    if (resealTimerRef.current) window.clearTimeout(resealTimerRef.current);
    resealTimerRef.current = window.setTimeout(resealGuidance, GUIDANCE_RESEAL_MS);
  }, [resealGuidance]);
  useEffect(() => {
    if (guidance === "open") armReseal();
    else if (resealTimerRef.current) { window.clearTimeout(resealTimerRef.current); resealTimerRef.current = null; }
  }, [guidance, armReseal]);
  const onGuidanceActivity = useCallback(() => { if (guidance === "open") armReseal(); }, [guidance, armReseal]);
  // Going offscreen closes it right away (no animation), so the next visit starts sealed.
  useEffect(() => { if (!isActive && guidance === "open") resealGuidance(); }, [isActive, guidance, resealGuidance]);

  // "Tap to reveal" fades and the horoscope comes into focus where it is (the title and date stay put above it).
  const startReveal = useCallback(() => {
    setReturning(false);
    setGuidance("revealing");
    triggerHaptic(8);
    const reduce = !!shouldReduceMotion;
    guidanceTimersRef.current.push(
      window.setTimeout(() => setUnsealed(true), reduce ? 0 : GUIDANCE_UNSEAL_MS),
      window.setTimeout(() => setGuidance("open"), reduce ? 50 : GUIDANCE_OPEN_MS),
    );
  }, [shouldReduceMotion]);

  const tapSeal = useCallback(() => {
    if (guidance === "revealing" || guidance === "open") return;
    if (horoscope) { startReveal(); return; }
    // Not generated yet: start it now (or retry if the last try failed) and wait as long as it takes.
    setGuidance("waiting");
    if (!horoscopeLoading) void fetchHoroscope();
  }, [guidance, horoscope, horoscopeLoading, fetchHoroscope, startReveal]);

  // Arrived while the user was waiting → reveal.
  useEffect(() => {
    if (guidance === "waiting" && horoscope) startReveal();
  }, [guidance, horoscope, startReveal]);

  /* ── The members line: crown centered over the gold blur, inside the same paragraph ── */
  const placeSeal = useCallback(() => {
    const body = horoBodyRef.current, veil = veilRef.current, seal = sealRef.current;
    if (!body || !veil || !seal) return;
    const all = Array.from(veil.getClientRects());
    if (!all.length) return;
    // The first blurred line shares its line with the bridge: center over the full lines below it.
    const rects = all.length > 1 ? all.slice(1) : all;
    const box = body.getBoundingClientRect();
    const top = Math.min(...rects.map((r) => r.top)), bottom = Math.max(...rects.map((r) => r.bottom));
    seal.style.top = `${(top + bottom) / 2 - box.top + body.scrollTop}px`;
    seal.style.left = `${box.width / 2}px`;
  }, []);
  const checkHoroEnd = useCallback(() => {
    const body = horoBodyRef.current;
    if (body) setHoroAtEnd(body.scrollHeight - body.scrollTop - body.clientHeight < 2);
  }, []);
  useEffect(() => {
    if (!guidanceData?.teaser) return;
    placeSeal();
    checkHoroEnd();
    let cancelled = false;
    try { void document.fonts?.ready.then(() => { if (!cancelled) { placeSeal(); checkHoroEnd(); } }); } catch { /* fonts API missing */ }
    window.addEventListener("resize", placeSeal);
    return () => { cancelled = true; window.removeEventListener("resize", placeSeal); };
  }, [guidanceData, guidance, unsealed, placeSeal, checkHoroEnd]);


  /* ════════════════ Credits ════════════════ */

  const fetchInFlight = useRef(false);
  const fetchStatus = useCallback(async () => {
    if (fetchInFlight.current) return;
    fetchInFlight.current = true;
    try {
      const response = await fetch("/api/user/credits");
      const data = await response.json();
      setUserStatus(readStatus(data));
    } catch { /* keep the last known status */ }
    finally { window.setTimeout(() => { fetchInFlight.current = false; }, 2000); }
  }, []);

  useEffect(() => { void fetchStatus(); }, [fetchStatus]);

  // Coming back from checkout in another tab: refresh a few times while the webhook lands.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      void fetchStatus();
      window.setTimeout(() => void fetchStatus(), 2000);
      window.setTimeout(() => void fetchStatus(), 5000);
      window.setTimeout(() => void fetchStatus(), 10000);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [fetchStatus]);

  // Joined during the day? The cached horoscope is the locked copy: drop it so the next
  // open fetches the member's version.
  useEffect(() => {
    if (!userStatus?.isSubscribed || guidanceData?.access !== "locked") return;
    try { window.localStorage.removeItem(horoscopeKey()); } catch { /* storage unavailable */ }
    setGuidanceData(null);
    resealGuidance();
  }, [userStatus?.isSubscribed, guidanceData?.access, resealGuidance]);

  const jxlAllowance = userStatus?.membershipEntitlements?.jxlPerMonth ?? null;
  const hasIncludedVoiceReading =
    userStatus?.isSubscribed === true &&
    (jxlAllowance === null || Number(userStatus?.membershipJxlUsed ?? 0) < jxlAllowance);
  const hasPurchasedVoiceReading = Number(userStatus?.jxlCredits ?? 0) > 0;
  const hasVoiceReadingAccess = hasIncludedVoiceReading || hasPurchasedVoiceReading;

  // First attempt explains what's needed; the second opens Credits with intent.
  const handleLockedFeature = useCallback((feature: LockedFeature) => {
    const nextAttempt = lockedFeatureAttemptsRef.current[feature] + 1;
    lockedFeatureAttemptsRef.current[feature] = nextAttempt;
    if (nextAttempt < 2) {
      setLockedFeaturePrompt(feature);
      window.setTimeout(() => setLockedFeaturePrompt((current) => (current === feature ? null : current)), 3200);
      return;
    }
    lockedFeatureAttemptsRef.current[feature] = 0;
    setLockedFeaturePrompt(null);
    onOpenCredits?.(feature);
  }, [onOpenCredits]);

  // The members crown uses the same lock as voice: first tap explains, second opens Credits.
  const sealHint = lockedFeaturePrompt === "guidance";
  const tapMembersSeal = useCallback(() => {
    onGuidanceActivity();
    if (lockedFeaturePrompt !== "guidance") triggerHaptic(8);
    handleLockedFeature("guidance");
  }, [lockedFeaturePrompt, handleLockedFeature, onGuidanceActivity]);

  /* ════════════════ Arrows / toggle focus ════════════════ */

  // Only the control being touched comes into focus, then it settles back.
  const engage = useCallback((key: "prev" | "next" | "toggle", ms = ENGAGE_MS) => {
    setEngaged((e) => (e[key] ? e : { ...e, [key]: true }));
    window.clearTimeout(engageTimersRef.current[key]);
    engageTimersRef.current[key] = window.setTimeout(() => setEngaged((e) => ({ ...e, [key]: false })), ms);
  }, []);
  const flashArrow = useCallback((key: "prev" | "next") => {
    setTapped((t) => ({ ...t, [key]: true }));
    window.clearTimeout(engageTimersRef.current[`tap-${key}`]);
    engageTimersRef.current[`tap-${key}`] = window.setTimeout(() => setTapped((t) => ({ ...t, [key]: false })), 160);
  }, []);
  useEffect(() => {
    const timers = engageTimersRef.current;
    return () => Object.values(timers).forEach((id) => window.clearTimeout(id));
  }, []);

  /* ════════════════ Voice ════════════════ */

  const stopSpeechRecognition = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (!rec) return;
    speechStoppingRef.current = true;
    try {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.stop();
    } catch { /* already stopped */ }
  }, []);

  const stopAskRecorder = useCallback((discard = false) => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (discard) askCancelledRef.current = true;
    try { if (recorder.state !== "inactive") recorder.stop(); } catch { /* already stopped */ }
  }, []);

  /* ── The stage in the hero ── */

  const clearVsTimers = useCallback(() => {
    vsTimersRef.current.forEach((id) => window.clearTimeout(id));
    vsTimersRef.current = [];
  }, []);
  const clearWords = useCallback(() => { vsWordsRef.current = []; bumpWords(); }, [bumpWords]);
  /** Back to the resting prompt. */
  const vsReset = useCallback(() => { clearVsTimers(); clearWords(); setVoiceStage("idle"); }, [clearVsTimers, clearWords]);
  /** Shows what's been heard: each word keeps the moment it first appeared, so a corrected guess stays soft until it settles. */
  const showHeard = useCallback((text: string) => {
    const now = performance.now(), prev = vsWordsRef.current;
    vsWordsRef.current = text.split(/\s+/).filter(Boolean).map((w, i) => {
      const born = prev[i]?.born ?? now;
      return { w, born, soft: now - born < VS_SETTLE_MS };
    });
    bumpWords();
  }, [bumpWords]);
  /** Words that have been soft long enough come into focus (checked every frame while listening). */
  const settleDue = useCallback((now: number) => {
    const words = vsWordsRef.current;
    if (!words.some((x) => x.soft && now - x.born >= VS_SETTLE_MS)) return;
    vsWordsRef.current = words.map((x) => (x.soft && now - x.born >= VS_SETTLE_MS ? { ...x, soft: false } : x));
    bumpWords();
  }, [bumpWords]);
  const settleAll = useCallback((text?: string) => {
    vsWordsRef.current = text != null
      ? text.split(/\s+/).filter(Boolean).map((w) => ({ w, born: 0, soft: false }))
      : vsWordsRef.current.map((x) => ({ ...x, soft: false }));
    bumpWords();
  }, [bumpWords]);

  // A new line: the text glides up into place instead of jumping (the earliest line dissolves into the top).
  useLayoutEffect(() => {
    const line = vsLineRef.current, box = vsTextRef.current;
    if (!line || !box) { vsLineHRef.current = 0; return; }
    const h = line.offsetHeight, h0 = vsLineHRef.current;
    vsLineHRef.current = h;
    box.classList.toggle("is-long", h > box.clientHeight + 1);
    const grew = h - h0;
    if (grew > 2 && h0 > 0 && !shouldReduceMotion) {
      line.style.transition = "none";
      line.style.transform = `translateY(${grew}px)`;
      void line.offsetHeight;
      line.style.transition = "transform .55s cubic-bezier(.22,1,.36,1)";
      line.style.transform = "";
    }
  }, [vsTick, voiceStage, shouldReduceMotion]);

  /* ── The glitter (lib/edgeTrail on the voice slide's own canvas) ── */

  // Sun colour, one of the stream's tints. Kept in a ref so a running stream reads the latest.
  const sunRgbRef = useRef<RGB>(rgbOf(FALLBACK.sun));
  const streamColors = useCallback((): RGB[] => [VOICE.gold, [255, 246, 225], [255, 255, 255], sunRgbRef.current], []);
  const getVoiceTrail = useCallback((): EdgeTrail | null => {
    const canvas = streamCanvasRef.current;
    if (!canvas || shouldReduceMotion) return null;   // Reduce Motion: no glitter; the stage still works
    let trail = voiceTrailRef.current;
    if (trail?.canvas !== canvas) {
      trail?.destroy();
      trail = voiceTrailRef.current = createEdgeTrail(canvas);
    }
    trail.fit();
    return trail;
  }, [shouldReduceMotion]);
  useEffect(() => () => { voiceTrailRef.current?.destroy(); voiceTrailRef.current = null; }, []);

  const stopVoiceFx = useCallback(() => {
    if (voiceRafRef.current != null) {
      cancelAnimationFrame(voiceRafRef.current);
      voiceRafRef.current = null;
    }
    voiceTrailRef.current?.stopStream();   // what's in the air still arrives and fades on the hero's edge
    try { analyserRef.current?.disconnect(); } catch { /* ignore */ }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  /* ── The microphone ── */

  // Off: leaving the voice slide or Your Day, the app going to the background, or unmount. (Not between holds.)
  // Bumping micSeq also switches off a microphone that's still on its way (left the slide while the prompt was open).
  const releaseMicStream = useCallback(() => {
    micSeqRef.current += 1;
    micAskRef.current = null;
    const stream = meterStreamRef.current;
    meterStreamRef.current = null;
    stream?.getTracks().forEach((track) => { try { track.stop(); } catch { /* ignore */ } });
    setMicState((s) => (s === "on" ? "idle" : s));
  }, []);

  // What the browser remembers about the microphone for this site ("granted" | "denied" | "prompt"), where the
  // Permissions API can say. "denied" → never ask again on arrival; a change in Settings is picked up live.
  const micPermRef = useRef<PermissionState | "unknown">("unknown");
  const voiceModeRef = useRef(false);   // on the voice slide right now (set during render, below)
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const apply = (state: PermissionState) => {
      micPermRef.current = state;
      if (state === "denied") setMicState("denied");
      else setMicState((s) => (s === "denied" ? "idle" : s));
    };
    try {
      void navigator.permissions?.query({ name: "microphone" as PermissionName }).then((st) => {
        if (cancelled) return;
        status = st;
        apply(st.state);
        st.onchange = () => apply(st.state);
      }).catch(() => { /* not supported for the microphone here */ });
    } catch { /* Permissions API missing */ }
    return () => { cancelled = true; if (status) status.onchange = null; };
  }, []);

  // Unmutes the open microphone at the start of a hold (a track left disabled would record silence).
  const setMicLive = useCallback((on: boolean) => {
    meterStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = on; });
  }, []);

  const liveMic = useCallback((): MediaStream | null => {
    const stream = meterStreamRef.current;
    return stream && stream.getAudioTracks().some((track) => track.readyState === "live") ? stream : null;
  }, []);

  // The microphone, kept open while on the voice slide: the stream already open, or asked for (always from a tap: the
  // arrow that lands on the slide, or a press of the mic button if it's off).
  const ensureMic = useCallback((): Promise<MediaStream | null> => {
    const live = liveMic();
    if (live) { setMicLive(true); return Promise.resolve(live); }
    if (micAskRef.current) return micAskRef.current;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicState("unavailable");
      return Promise.resolve(null);
    }
    const seq = micSeqRef.current;
    let ask: Promise<MediaStream | null> | null = null;
    ask = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (seq !== micSeqRef.current) {   // let go while it was on its way
          stream.getTracks().forEach((track) => track.stop());
          return null;
        }
        if (!stream.getAudioTracks().some((track) => track.readyState === "live")) {
          stream.getTracks().forEach((track) => track.stop());
          setMicState("unavailable");
          return null;
        }
        stream.getAudioTracks().forEach((track) => {
          // The system took the microphone away: end any hold quietly; the next arrival or hold asks again.
          track.onended = () => {
            if (meterStreamRef.current !== stream) return;
            meterStreamRef.current = null;
            if (!askHoldingRef.current) return;
            stopSpeechRecognition();
            stopAskRecorder(true);
            stopVoiceFx();
            askHoldingRef.current = false;
            setAskHolding(false);
            setVoiceJourneyActive(false);
            vsReset();
          };
        });
        meterStreamRef.current = stream;
        // Arrived after they'd already left the slide (the prompt was still open): keep it, muted, for next time.
        if (!voiceModeRef.current) stream.getAudioTracks().forEach((track) => { track.enabled = false; });
        micPermRef.current = "granted";
        setMicState("on");
        return stream;
      } catch (err) {
        const name = (err as { name?: string } | null)?.name;
        const denied = name === "NotAllowedError" || name === "SecurityError";
        if (denied) {
          micPermRef.current = "denied";
          // They said no: the toggle goes back off (saved), so the slide stops asking.
          saveMicPref(false);
          setMicPref(false);
        }
        setMicState(denied ? "denied" : "unavailable");
        return null;
      } finally {
        if (micAskRef.current === ask) micAskRef.current = null;
      }
    })();
    micAskRef.current = ask;
    return ask;
  }, [liveMic, setMicLive, stopVoiceFx, stopAskRecorder, stopSpeechRecognition, vsReset]);

  const disconnectMicrophone = useCallback(() => {
    const wasHolding = askHoldingRef.current;
    stopSpeechRecognition();
    stopAskRecorder(true);
    stopVoiceFx();
    releaseMicStream();
    askHoldingRef.current = false;
    setAskHolding(false);
    if (wasHolding) { setVoiceJourneyActive(false); vsReset(); }
  }, [stopVoiceFx, stopAskRecorder, stopSpeechRecognition, releaseMicStream, vsReset]);

  // iOS only lets an AudioContext run if it's created (or resumed) during a tap: made in the press,
  // the microphone is attached to it once it's there (attachAnalyser).
  const primeAnalyser = useCallback(() => {
    try {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      void ctx.resume?.().catch(() => {});
      audioCtxRef.current = ctx;
      analyserRef.current = null;
    } catch {
      audioCtxRef.current = null;
      analyserRef.current = null;
    }
  }, []);
  const attachAnalyser = useCallback((stream: MediaStream) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.5;
      source.connect(analyser);
      analyserRef.current = analyser;
    } catch {
      analyserRef.current = null;
    }
  }, []);

  // While held: the voice level (Reading Intake's mechanics) drives the stream, and heard words settle into focus.
  // Starts at once; the level stays 0 until the microphone is attached, so the stars only come with the voice.
  const startVoiceFx = useCallback(() => {
    if (voiceRafRef.current != null) cancelAnimationFrame(voiceRafRef.current);
    void audioCtxRef.current?.resume?.().catch(() => {});
    getVoiceTrail()?.stream(
      () => boxIn(streamCanvasRef.current, askBoxRef.current, BUTTON_RADIUS, 0.6),   // the button's border line
      () => boxIn(streamCanvasRef.current, heroRef.current, HERO_RADIUS),
      streamColors(),
      VOICE_STREAM,
    );
    let level = 0, peak = 0.06, silentFrames = 0;
    let timeData = new Uint8Array(0);
    const frame = (now: number) => {
      if (!askHoldingRef.current) { voiceRafRef.current = null; return; }
      const analyser = analyserRef.current;
      let target = 0, rms = 0;
      if (analyser) {
        if (timeData.length !== analyser.fftSize) timeData = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(timeData);
        let sum = 0;
        for (let i = 0; i < timeData.length; i++) { const v = (timeData[i] - 128) / 128; sum += v * v; }
        rms = Math.sqrt(sum / timeData.length);
      }
      if (rms < 0.002) {
        // Digital silence: on some phones speech recognition takes the microphone. If words are still
        // arriving, the stream keeps coming with them.
        silentFrames += 1;
        const speaking = now - lastSpeechAtRef.current < 700;
        target = (silentFrames > 30 || !analyser) && speaking
          ? 0.45 + 0.4 * Math.abs(Math.sin(now / 110)) * (0.6 + Math.random() * 0.4)
          : 0;
      } else {
        silentFrames = 0;
        peak = Math.max(rms, peak * 0.996, 0.02);                       // auto-gain: quiet voices still move it
        target = rms < VOICE.noiseGate ? 0 : Math.pow(Math.min(1, rms / peak), 0.75);
      }
      level += (target - level) * (target > level ? VOICE.attack : VOICE.release);
      voiceTrailRef.current?.setStreamLevel(level);
      settleDue(now);
      voiceRafRef.current = requestAnimationFrame(frame);
    };
    voiceRafRef.current = requestAnimationFrame(frame);
  }, [getVoiceTrail, settleDue, streamColors]);

  /* ── Typing ("or type it instead"): the hero becomes the text box ── */

  const stopTyping = useCallback(() => {
    if (typeRafRef.current != null) cancelAnimationFrame(typeRafRef.current);
    typeRafRef.current = null;
    typeLevelRef.current = 0;
    voiceTrailRef.current?.stopOrbit();
    draftRef.current?.blur();
  }, []);
  useEffect(() => () => { if (typeRafRef.current != null) cancelAnimationFrame(typeRafRef.current); }, []);

  // The text box grows with the text, so typing stays centred in the hero like spoken words.
  const fitDraft = useCallback(() => {
    const el = draftRef.current, box = el?.parentElement;
    if (!el || !box) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, box.clientHeight || el.scrollHeight)}px`;
  }, []);

  /* ════════════════ Sending ════════════════ */

  const submitAskAnything = useCallback((transcript: string) => {
    const spokenQuestion = transcript.trim();
    if (spokenQuestion.length < 2) {
      setVoiceJourneyActive(false);
      setVoiceNavigating(false);
      vsReset();
      setAskError("We didn't catch that. Hold the button and try again.");
      return;
    }
    clearIntake();
    clearReading();
    localStorage.removeItem("dfp_followup_return");
    localStorage.removeItem("dfp_followup_question");
    saveIntake({
      topic: "ask-anything",
      area: "ask-anything",
      question: spokenQuestion,
      timeframeType: "month",
      timeframeValue: "next-45-days",
    });
    setVoiceNavigating(true);
    router.push("/reading/preparing?source=voice");
  }, [router, vsReset]);

  // The question rests in the hero, in focus, with "Reading the sky…", then the reading opens.
  const sendFromStage = useCallback((question: string) => {
    didSubmitVoiceRef.current = true;
    setVsStatus("Reading the sky…");
    setVoiceStage("sent");
    setVoiceJourneyActive(true);
    vsTimersRef.current.push(window.setTimeout(() => submitAskAnything(question), SEND_PAUSE_MS));
  }, [submitAskAnything]);

  const transcribeAskAudio = useCallback(async (blob: Blob) => {
    if (blob.size === 0) {
      setVoiceJourneyActive(false);
      setVoiceNavigating(false);
      vsReset();
      setAskError("We didn't catch that. Hold the button and try again.");
      return;
    }
    setIsTranscribingAsk(true);
    setAskError(null);
    try {
      const form = new FormData();
      form.append("audio", blob, "speech");
      const response = await fetch("/api/jxl/transcribe", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok || typeof data?.text !== "string" || !data.text.trim()) {
        setVoiceJourneyActive(false);
        setVoiceNavigating(false);
        vsReset();
        setAskError(data?.error || "Couldn't hear that clearly. Try again.");
        return;
      }
      if (!didSubmitVoiceRef.current) {
        settleAll(data.text);
        sendFromStage(data.text);
      }
    } catch {
      setVoiceJourneyActive(false);
      setVoiceNavigating(false);
      vsReset();
      setAskError("Something went wrong with voice input. Try again.");
    } finally {
      setIsTranscribingAsk(false);
    }
  }, [sendFromStage, settleAll, vsReset]);

  // Must run synchronously inside the press handler so browsers allow it.
  const startSpeechRecognition = useCallback((): boolean => {
    const SR = getSpeechRecognition();
    if (!SR) return false;
    let rec: AskSpeechRecognition;
    try { rec = new SR(); } catch { return false; }
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      lastSpeechAtRef.current = performance.now();
      let heard = "";
      for (let i = 0; i < event.results.length; i++) heard += " " + event.results[i][0].transcript;
      transcriptRef.current = (speechBaseRef.current + " " + heard).replace(/\s+/g, " ").trim();
      if (askHoldingRef.current) showHeard(transcriptRef.current);
    };
    rec.onerror = (event) => {
      // Blocked or failing: stop quietly. The backup recording still has the audio.
      if (event.error !== "no-speech" && event.error !== "aborted") speechStoppingRef.current = true;
    };
    rec.onend = () => {
      // Some browsers end recognition after a pause even mid-hold; pick it back up.
      if (askHoldingRef.current && !speechStoppingRef.current && recognitionRef.current === rec) {
        speechBaseRef.current = transcriptRef.current;
        try { rec.start(); return; } catch { /* the recording backup covers the rest */ }
      }
      if (recognitionRef.current === rec) recognitionRef.current = null;
    };
    try { rec.start(); } catch { return false; }
    speechStoppingRef.current = false;
    recognitionRef.current = rec;
    return true;
  }, [showHeard]);

  // Press and hold the mic: speech recognition starts at once (so the first words are caught) and the hero becomes the stage;
  // the microphone (already open since arriving on the slide) feeds the stream and the backup recording.
  /* ── The mic toggle (under the mic button): its on/off is saved on this phone ── */

  // The toggle shakes (and the phone buzzes) to say "turn me on first".
  const nudgeMicToggle = useCallback(() => {
    setMicNudge(false);
    window.requestAnimationFrame(() => setMicNudge(true));
    triggerHaptic([10, 40, 10]);
  }, []);

  const [micConnecting, setMicConnecting] = useState(false);
  const toggleMicrophone = useCallback(() => {
    if (!hasVoiceReadingAccess) { handleLockedFeature("voice"); return; }
    if (micPrefRef.current) {
      // Off: saved, the microphone closes, and the slide stops opening it.
      if (askHoldingRef.current) return;
      saveMicPref(false);
      setMicPref(false);
      releaseMicStream();
      triggerHaptic(8);
      return;
    }
    // On: asks the phone once (inside this tap), and is saved only if they allow it.
    setMicConnecting(true);
    setAskError(null);
    void ensureMic().then((s) => {
      setMicConnecting(false);
      if (s) {
        saveMicPref(true);
        setMicPref(true);
        engage("toggle", 450);   // the knob finishes sliding, then the toggle settles back, faded and soft
        triggerHaptic(8);
      } else if (micStateRef.current === "unavailable") {
        setAskError("The microphone isn't available right now.");
      }
    });
  }, [hasVoiceReadingAccess, handleLockedFeature, releaseMicStream, ensureMic, engage]);

  const startAskHold = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);

    if (!hasVoiceReadingAccess) { handleLockedFeature("voice"); return; }
    if (isTranscribingAsk || sendingRef.current || voiceStageRef.current === "sent") return;

    // The toggle is off: it shakes to say "turn me on first" (the press never asks for the microphone itself).
    if (!micPrefRef.current) { nudgeMicToggle(); return; }

    // The toggle is on but the microphone was closed (back from the background, or Your Day reopened on this slide):
    // this press opens it again and says how that went.
    const stream = liveMic();
    if (!stream) {
      if (micPermRef.current === "denied") return;   // the stage already shows "Allow it in Settings"
      void ensureMic().then((s) => {
        if (s) setAskError("Microphone on · hold to speak");
        else if (micStateRef.current === "unavailable") setAskError("The microphone isn't available right now.");
      });
      return;
    }
    setMicLive(true);

    if (voiceStageRef.current === "typing") stopTyping();
    clearVsTimers();
    setAskError(null);
    askPointerStartYRef.current = e.clientY;
    askCancelledRef.current = false;
    audioChunksRef.current = [];
    transcriptRef.current = "";
    speechBaseRef.current = "";
    didSubmitVoiceRef.current = false;
    stopSpeechRecognition();
    lastSpeechAtRef.current = 0;

    // The level meter: made during the press so iOS lets it run.
    primeAnalyser();
    attachAnalyser(stream);

    // 1) Browser speech recognition, started right away so the first words are caught.
    const speechStarted = startSpeechRecognition();

    // 2) Backup recording for Whisper.
    let recorder: MediaRecorder | null = null;
    if (typeof MediaRecorder !== "undefined") {
      const preferredType = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      try {
        recorder = preferredType ? new MediaRecorder(stream, { mimeType: preferredType }) : new MediaRecorder(stream);
      } catch {
        recorder = null;
      }
    }
    if (!speechStarted && !recorder) {
      setAskError("Voice input isn't available in this browser yet.");
      return;
    }
    if (recorder) {
      const rec = recorder;
      mediaRecorderRef.current = rec;
      rec.ondataavailable = (event) => { if (event.data.size > 0) audioChunksRef.current.push(event.data); };
      rec.onerror = () => {
        // The backup failed; speech recognition (if running) can still carry the hold.
        if (mediaRecorderRef.current === rec) mediaRecorderRef.current = null;
        if (!recognitionRef.current) {
          askCancelledRef.current = true;
          askHoldingRef.current = false;
          setAskHolding(false);
          setVoiceJourneyActive(false);
          setVoiceNavigating(false);
          stopVoiceFx();
          vsReset();
          setAskError("Voice recording was interrupted. Try again.");
        }
      };
      rec.onstop = () => {
        if (mediaRecorderRef.current === rec) mediaRecorderRef.current = null;
        const cancelled = askCancelledRef.current;
        askCancelledRef.current = false;
        const mimeType =
          rec.mimeType ||
          (audioChunksRef.current[0] instanceof Blob ? (audioChunksRef.current[0] as Blob).type : "") ||
          "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        audioChunksRef.current = [];
        // Only reached when the browser didn't catch the question: send it to Whisper.
        if (cancelled || didSubmitVoiceRef.current) return;
        void transcribeAskAudio(blob);
      };
    }

    setVoiceJourneyActive(true);
    setVoiceNavigating(false);
    askHoldStartRef.current = Date.now();
    askHoldingRef.current = true;
    setAskHolding(true);
    clearWords();
    setVoiceStage("listening");
    triggerHaptic();
    holdSeqRef.current += 1;

    if (recorder) {
      try {
        recorder.start(250);
      } catch {
        mediaRecorderRef.current = null;
        if (!speechStarted) {
          askHoldingRef.current = false;
          setAskHolding(false);
          setVoiceJourneyActive(false);
          vsReset();
          setAskError("Voice recording couldn't start. Try again.");
          return;
        }
      }
    }
    startVoiceFx();
  }, [
    attachAnalyser, clearVsTimers, clearWords, ensureMic, handleLockedFeature, hasVoiceReadingAccess, isTranscribingAsk, liveMic, nudgeMicToggle,
    primeAnalyser, setMicLive, startSpeechRecognition, startVoiceFx, stopSpeechRecognition, stopTyping, stopVoiceFx, transcribeAskAudio, vsReset,
  ]);

  const cancelAskHold = useCallback(() => {
    if (!askHoldingRef.current) return;
    askCancelledRef.current = true;
    askHoldingRef.current = false;
    setAskHolding(false);
    setVoiceJourneyActive(false);
    setVoiceNavigating(false);
    setAskError(null);
    stopVoiceFx();
    stopSpeechRecognition();
    stopAskRecorder(true);
    vsReset();
    triggerHaptic();
  }, [stopVoiceFx, stopAskRecorder, stopSpeechRecognition, vsReset]);

  const moveAskHold = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (!askHoldingRef.current || askCancelledRef.current) return;
    if (askPointerStartYRef.current - e.clientY >= 56) cancelAskHold(); // swipe up to cancel
  }, [cancelAskHold]);

  const endAskHold = useCallback(() => {
    if (askCancelledRef.current || !askHoldingRef.current) return;
    const elapsed = Date.now() - askHoldStartRef.current;
    askHoldingRef.current = false;
    setAskHolding(false);
    triggerHaptic();
    stopVoiceFx();

    // Take what the browser heard before stopping it.
    const heard = transcriptRef.current.trim();
    stopSpeechRecognition();

    if (elapsed < ASK_MIN_HOLD_MS) {
      askCancelledRef.current = true;
      setVoiceJourneyActive(false);
      setVoiceNavigating(false);
      stopAskRecorder(true);
      vsReset();
      setVoiceStage("short");   // "Hold a little longer"
      vsTimersRef.current.push(window.setTimeout(() => setVoiceStage((st) => (st === "short" ? "idle" : st)), SHORT_HOLD_MS));
      return;
    }
    if (heard.length >= 2) {
      // The browser caught it: the last guesses come into focus, then it's sent (the backup recording is discarded).
      didSubmitVoiceRef.current = true;
      stopAskRecorder(true);
      settleAll(heard);
      sendFromStage(heard);
      return;
    }
    if (mediaRecorderRef.current) {
      // The recorder's onstop sends the full recording to Whisper (stopping it first keeps every last word).
      clearWords();
      setVsStatus("Listening back…");
      setVoiceStage("sent");
      stopAskRecorder(false);
      return;
    }
    setVoiceJourneyActive(false);
    setVoiceNavigating(false);
    vsReset();
    setAskError("We didn't catch that. Hold the button and try again.");
  }, [stopVoiceFx, stopAskRecorder, stopSpeechRecognition, settleAll, sendFromStage, clearWords, vsReset]);

  /* ── Typing: start, keystrokes, cancel, send ── */

  const startTyping = useCallback(() => {
    if (!hasVoiceReadingAccess) { handleLockedFeature("voice"); return; }
    if (askHoldingRef.current || voiceStageRef.current === "sent" || sendingRef.current) return;
    clearVsTimers();
    clearWords();
    setAskError(null);
    setDraft("");
    setVoiceStage("typing");
    // Focus inside the tap, so iOS opens the keyboard (the box is always in the page, just invisible until now).
    draftRef.current?.focus({ preventScroll: true });
    // Sparkles gather round the hero's edge while they type, fed by keystrokes; none when they pause.
    getVoiceTrail()?.orbit(() => boxIn(streamCanvasRef.current, heroRef.current, HERO_RADIUS), streamColors(), VOICE_STREAM);
    typeLevelRef.current = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      typeLevelRef.current *= Math.exp(-dt * TYPE_DECAY);
      voiceTrailRef.current?.setOrbitLevel(typeLevelRef.current);
      typeRafRef.current = requestAnimationFrame(loop);
    };
    if (typeRafRef.current != null) cancelAnimationFrame(typeRafRef.current);
    typeRafRef.current = requestAnimationFrame(loop);
  }, [hasVoiceReadingAccess, handleLockedFeature, clearVsTimers, clearWords, getVoiceTrail, streamColors]);

  const onDraftChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value);
    fitDraft();
    typeLevelRef.current = Math.min(1, typeLevelRef.current + TYPE_FEED);
  }, [fitDraft]);

  const cancelTyping = useCallback(() => {
    stopTyping();
    setDraft("");
    setVoiceStage("idle");
  }, [stopTyping]);

  const submitTyped = useCallback((e?: React.FormEvent) => {
    e?.preventDefault();
    const question = (draftRef.current?.value ?? draft).trim();
    if (question.length < 2 || voiceStageRef.current !== "typing") return;
    stopTyping();
    settleAll(question);
    sendFromStage(question);
  }, [draft, stopTyping, settleAll, sendFromStage]);

  // Turn the mic off when the page is hidden or left.
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === "hidden") disconnectMicrophone(); };
    const onPageHide = () => disconnectMicrophone();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      releaseMicStream();
    };
  }, [disconnectMicrophone, releaseMicStream]);

  // Returning from the back/forward cache: blur whatever was focused so the mic
  // button's animated border doesn't repaint incorrectly on iOS Safari.
  useEffect(() => {
    const reset = () => {
      if (document.visibilityState !== "visible") return;
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    };
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("pageshow", reset);
    return () => {
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("pageshow", reset);
    };
  }, []);

  // Error / prompt lines clear themselves after a moment.
  useEffect(() => {
    if (!askError) return;
    const id = window.setTimeout(() => setAskError(null), 4200);
    return () => window.clearTimeout(id);
  }, [askError]);

  /* ════════════════ Readings: press and hold ════════════════ */

  const canBegin = chartStatus === "ready" && !isCreatingReading;
  const canBeginRef = useRef(canBegin);
  useEffect(() => { canBeginRef.current = canBegin; }, [canBegin]);

  const clearHoldTimers = useCallback(() => {
    holdTimersRef.current.forEach((id) => window.clearTimeout(id));
    holdTimersRef.current = [];
    if (armTimerRef.current) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
  }, []);

  // Back to the resting state (release, checkout, errors, going offscreen).
  const resetHoldVisuals = useCallback(() => {
    clearHoldTimers();
    sendingRef.current = false;
    setAmbienceArea(null);
    setHoldingArea(null);
    setSentArea(null);
    setReadingFade(false);
    setSelectedArea(null);
  }, [clearHoldTimers]);

  const handleStartReading = useCallback(async (areaId: AreaId) => {
    if (!canBeginRef.current) { resetHoldVisuals(); return; }
    setIsCreatingReading(true);
    setSubmitError(null);
    trackTtq("AddToCart", { content_id: areaId });
    try {
      clearIntake();
      clearReading();
      localStorage.removeItem("dfp_followup_return");
      localStorage.removeItem("dfp_followup_question");
      const topic = areaId === "love" ? "love" : areaId === "career" ? "career" : areaId === "money" ? "money" : "general";
      const areaCfg = AREAS.find((a) => a.id === areaId);
      saveIntake({
        topic: topic as "love" | "career" | "money" | "general",
        area: areaId,
        question: areaCfg?.defaultQuestion || "What is coming for me in the next 30–45 days?",
        timeframeType: "month",
        timeframeValue: "next-45-days",
      });

      let status: UserStatus | null = null;
      try {
        const res = await fetch("/api/user/credits", { cache: "no-store" });
        if (res.ok) {
          status = readStatus(await res.json());
          setUserStatus(status);
        }
      } catch { /* handled below */ }

      if (!status) {
        setSubmitError("Couldn't verify your credits. Please try again.");
        resetHoldVisuals();
        return;
      }

      const CREDITS_PER_READING = 1;
      if (status.credits >= CREDITS_PER_READING || status.isSubscribed) {
        router.push("/reading/preparing");
        return;
      }

      trackTtq("InitiateCheckout", { content_id: areaId, value: PRICING.reading.price / 100, currency: "USD" });
      const checkoutRes = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "one_time",
          // Only satisfies the route's returnUrl guard; the embedded flow stays in the app.
          returnUrl: window.location.origin + "/reading/preparing",
        }),
      });
      const checkoutData = await checkoutRes.json();
      if (checkoutData?.clientSecret) {
        setClientSecret(checkoutData.clientSecret);
        resetHoldVisuals();
        return;
      }
      if (checkoutData?.url) {
        window.location.href = checkoutData.url;
        return;
      }
      setSubmitError("Couldn't start checkout. Please try again.");
      resetHoldVisuals();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Something went wrong");
      resetHoldVisuals();
    } finally {
      setIsCreatingReading(false);
    }
  }, [resetHoldVisuals, router]);

  const completeHold = useCallback((areaId: AreaId) => {
    clearHoldTimers();
    sendingRef.current = true;
    setHoldingArea(null);
    setSentArea(areaId);
    setAmbienceArea(areaId);
    triggerHaptic();
    // The button flashes, then the screen fades to black while the reading starts.
    holdTimersRef.current.push(window.setTimeout(() => setReadingFade(true), 420));
    void handleStartReading(areaId);
  }, [clearHoldTimers, handleStartReading]);

  const beginHold = useCallback((areaId: AreaId) => {
    if (sendingRef.current || !canBeginRef.current) return;
    setHoldingArea(areaId); // starts the one continuous fade (.focus-hold)
    triggerHaptic();
    holdTimersRef.current.push(
      window.setTimeout(() => triggerHaptic(), HOLD_STEP_MS),
      window.setTimeout(() => triggerHaptic(), HOLD_STEP_MS * 2),
      window.setTimeout(() => setAmbienceArea(areaId), HOLD_AMBIENCE_MS),
      window.setTimeout(() => completeHold(areaId), HOLD_TOTAL_MS),
    );
  }, [completeHold]);

  const voiceVisualActive = voiceJourneyActive || askHolding || isTranscribingAsk || voiceNavigating;
  const voiceVisualActiveRef = useRef(voiceVisualActive);
  voiceVisualActiveRef.current = voiceVisualActive;

  const handleTilePointerDown = (event: React.PointerEvent<HTMLButtonElement>, areaId: AreaId) => {
    if (sendingRef.current || voiceVisualActiveRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pressStartRef.current = Date.now();
    clearHoldTimers();
    setSubmitError(null);
    setSelectedArea(areaId);
    trackTtq("ViewContent", { content_id: areaId, content_name: AREAS.find((a) => a.id === areaId)?.title });
    armTimerRef.current = window.setTimeout(() => beginHold(areaId), HOLD_ARM_MS);
  };

  const handleTilePointerUp = (areaId: AreaId, cancelled = false) => {
    if (sendingRef.current) return;
    const quickTap = !cancelled && Date.now() - pressStartRef.current < HOLD_ARM_MS;
    clearHoldTimers();
    setAmbienceArea(null);
    setHoldingArea(null);
    setSelectedArea(null);
    if (quickTap && !shouldReduceMotion) {
      // A quick tap shows how to begin: the ring starts tracing, then slides back.
      setTeaseArea(null);
      window.requestAnimationFrame(() => setTeaseArea(areaId));
      window.setTimeout(() => setTeaseArea((current) => (current === areaId ? null : current)), 1150);
    }
  };

  // Keyboard: first press chooses the reading, second press begins it.
  const handleTileKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, areaId: AreaId) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (sendingRef.current || !canBeginRef.current) return;
    if (selectedArea === areaId) completeHold(areaId);
    else setSelectedArea(areaId);
  };

  useEffect(() => () => clearHoldTimers(), [clearHoldTimers]);

  // Going offscreen in the pager: turn the mic off and drop any hold that hasn't been sent.
  useEffect(() => {
    if (isActive) return;
    cancelAskHold();
    releaseMicStream();
    if (!sendingRef.current) resetHoldVisuals();
  }, [isActive, cancelAskHold, releaseMicStream, resetHoldVisuals]);

  /* ════════════════ Carousel ════════════════ */

  // Edge shimmer on switch (lib/edgeTrail). Created on first use: the canvas only exists once the chart is in.
  const trailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailRef = useRef<EdgeTrail | null>(null);
  useEffect(() => () => trailRef.current?.destroy(), []);

  // A soft sparkle that lives on the button's border (lib/borderSparkle), in the current reading's colour. It rests during
  // a hold, voice or sending, while the page is off screen, and for Reduce Motion.
  const sparkleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sparkleRef = useRef<BorderSparkle | null>(null);
  const sparklePausedRef = useRef(false);
  sparklePausedRef.current = sendingRef.current || voiceVisualActiveRef.current || !!holdingArea;
  const comboHex = slide === MIC_SLIDE ? MIC_TRAIL_HEX : AREAS[slide].colors.text;
  const comboHexRef = useRef(comboHex);
  comboHexRef.current = comboHex;
  useEffect(() => {
    const canvas = sparkleCanvasRef.current;
    if (!canvas || !isActive || shouldReduceMotion) return;
    const sp = (sparkleRef.current = createBorderSparkle(canvas, {
      box: () => askBoxRef.current,
      radius: BUTTON_RADIUS,
      paused: () => sparklePausedRef.current,
      color: comboHexRef.current,
    }));
    return () => { sp.destroy(); sparkleRef.current = null; };
  }, [isActive, shouldReduceMotion, natal.length]);   // the canvas only exists once the chart is in
  useEffect(() => { sparkleRef.current?.setColor(comboHex); }, [comboHex]);

  const launchTrail = useCallback((dir: 1 | -1, hex: string) => {
    if (shouldReduceMotion) return;
    const canvas = trailCanvasRef.current, box = askBoxRef.current;
    if (!canvas || !box) return;
    let trail = trailRef.current;
    if (trail?.canvas !== canvas) {
      trail?.destroy();
      trail = trailRef.current = createEdgeTrail(canvas, BUTTON_TRAIL);
    }
    const cr = trail.fit(), br = box.getBoundingClientRect();
    // The button's border line (its 1.25px stroke), in canvas coordinates.
    const edge = { x: br.left - cr.left + 0.6, y: br.top - cr.top + 0.6, w: br.width - 1.2, h: br.height - 1.2, r: BUTTON_RADIUS };
    const rgb = rgbOf(hex), driftX = dir === 1 ? -1 : 1;
    // › (dir 1) trails out on the left, ‹ (dir -1) on the right.
    trail.launch([
      { box: edge, end: dir === 1 ? "left" : "right", k: 1, driftX, rgb },
      { box: edge, end: dir === 1 ? "right" : "left", k: BUTTON_LEAD, driftX, rgb },
    ]);
  }, [shouldReduceMotion]);

  const go = useCallback((dir: 1 | -1) => {
    if (sendingRef.current || voiceVisualActiveRef.current || holdingArea) return;
    setPrevSlide(slide);
    setSlideDir(dir);
    const next = (slide + dir + SLIDE_COUNT) % SLIDE_COUNT;
    setSlide(next);
    launchTrail(dir, next === MIC_SLIDE ? MIC_TRAIL_HEX : AREAS[next].colors.text);
    setSubmitError(null);
    // The voice slide is the microphone's toggle: arriving switches it on. Asked for here, inside the tap, as the old
    // toggle did: iOS treats a request that comes straight from a tap differently from one made later on a timer.
    // (Leaving switches it off: see the voice-mode effects.) Once refused, arriving doesn't ask again.
    // Only when their saved toggle is on: otherwise arriving never asks.
    if (next === MIC_SLIDE && hasVoiceReadingAccess && micPrefRef.current && micPermRef.current !== "denied") void ensureMic();
  }, [slide, holdingArea, launchTrail, hasVoiceReadingAccess, ensureMic]);

  /* ════════════════ Pager signals ════════════════ */

  // The pager fades the sky behind the stars to black during a hold (stars stay).
  const focusActive = !!holdingArea || !!sentArea;
  useEffect(() => {
    const root = document.documentElement;
    if (focusActive) root.dataset.astroFocus = "hold";
    else delete root.dataset.astroFocus;
    return () => { delete root.dataset.astroFocus; };
  }, [focusActive]);

  // Voice: "holding" while the button is held, "on" while transcribing / opening.
  useEffect(() => {
    const root = document.documentElement;
    if (askHolding) root.dataset.astroVoice = "holding";
    else if (voiceJourneyActive || isTranscribingAsk || voiceNavigating) root.dataset.astroVoice = "on";
    else delete root.dataset.astroVoice;
    return () => { delete root.dataset.astroVoice; };
  }, [askHolding, voiceJourneyActive, isTranscribingAsk, voiceNavigating]);

  // The voice slide: on it (and Your Day on screen), the page fades to the hero's empty frame, the arrows and the mic, and the
  // pager brings in the aurora and steps the tab bar aside (<html data-astro-voice-mode>).
  const voiceMode = isActive && slide === MIC_SLIDE && natal.length > 0;
  voiceModeRef.current = voiceMode;
  useEffect(() => {
    const root = document.documentElement;
    if (voiceMode) root.dataset.astroVoiceMode = "on";
    else delete root.dataset.astroVoiceMode;
    return () => { delete root.dataset.astroVoiceMode; };
  }, [voiceMode]);

  // The voice slide is the microphone's toggle (the old toggle button's job). On: the arrow tap that lands here (see go()),
  // the same kind of tap the toggle was. Off: leaving the slide mutes it but keeps it open, as the old toggle's mic stayed
  // open on the other slides: on iPhone a fully closed microphone asks again when reopened. Leaving Your Day or the app
  // going to the background closes it, as before. Never switched on for people without voice access. If it's off while on
  // the slide (back from the background, or Your Day reopened on this slide), pressing the mic button switches it on.
  useEffect(() => {
    if (voiceMode) return;
    if (askHoldingRef.current) cancelAskHold();
    if (MIC_OFF_RELEASES) releaseMicStream();
    else setMicLive(false);
  }, [voiceMode, cancelAskHold, setMicLive, releaseMicStream]);

  // Leaving the voice slide puts the stage back to its resting prompt.
  useEffect(() => {
    if (voiceMode) return;
    if (voiceStageRef.current === "typing") { stopTyping(); setDraft(""); setVoiceStage("idle"); }
    else if (voiceStageRef.current === "short") setVoiceStage("idle");
  }, [voiceMode, stopTyping]);
  useEffect(() => () => clearVsTimers(), [clearVsTimers]);
  // Back from the reading through the back/forward cache: the stage starts fresh.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted || voiceStageRef.current !== "sent" || askHoldingRef.current) return;
      setVoiceNavigating(false);
      setVoiceJourneyActive(false);
      vsReset();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [vsReset]);

  // Typing: Cancel / Ask ride just above the keyboard. iOS doesn't shrink the page for the keyboard, so its height is read
  // from visualViewport.
  useEffect(() => {
    if (voiceStage !== "typing") { setKbInset(0); return; }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setKbInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); };
  }, [voiceStage]);
  useLayoutEffect(() => { if (voiceStage === "typing") fitDraft(); }, [voiceStage, fitDraft]);

  // The pager owns the viewport and vertical scrolling. Hide only the panel's scrollbar
  // (locking <html>/<body> freezes a stale visual viewport on iOS Safari).
  useEffect(() => {
    const panel = rootRef.current?.closest<HTMLElement>("[data-pager-panel]");
    if (!panel) return;
    panel.classList.add("astro-intake-panel-no-scrollbar");
    panel.style.minHeight = "100%";
    void panel.offsetHeight;
    return () => {
      panel.classList.remove("astro-intake-panel-no-scrollbar");
      panel.style.minHeight = "";
    };
  }, []);

  // Reading ambience: the held reading's symbols from 50% of the hold, or the gold Ask
  // theme once a voice question is sent. Keep the last theme so it fades out, not vanishes.
  const ambienceKey: ThemeKey | null = ambienceArea
    ? (ambienceArea as ThemeKey)
    : voiceNavigating
      ? "ask"
      : null;
  const lastAmbienceKeyRef = useRef<ThemeKey>("default");
  if (ambienceKey) lastAmbienceKeyRef.current = ambienceKey;

  /* ════════════════ Derived chart view ════════════════ */

  const find = useCallback((n: string) => natal.find((p) => p.name === n), [natal]);
  const bigThree = useMemo(
    () => [
      { label: "Sun", p: find("Sun") },
      { label: "Moon", p: find("Moon") },
      { label: "Rising", p: find("Ascendant") },
    ],
    [find],
  );

  const elementCounts = useMemo(() => {
    const counts: Record<Element, number> = { Fire: 0, Earth: 0, Air: 0, Water: 0 };
    natal.forEach((p) => {
      if (!ELEMENT_BALANCE_ORDER.includes(p.name)) return;
      const el = elementOf(p.sign);
      if (el) counts[el] += 1;
    });
    return counts;
  }, [natal]);
  // The element with the most placements (the first in order on a tie): its name is brighter under the ribbon.
  const leadElement = useMemo(
    () => ELEMENT_ORDER.reduce<Element | null>((m, el) => (elementCounts[el] > 0 && (!m || elementCounts[el] > elementCounts[m]) ? el : m), null),
    [elementCounts],
  );

  const sunNow = transits.find((p) => p.name === "Sun");
  const moonNow = transits.find((p) => p.name === "Moon");
  const moonSign = moonPhase?.moonSign ?? moonNow?.sign;
  const waxing = moonPhase?.nextEventName === "Full Moon";

  const profSign = profection?.activatedSign ?? "";
  const profColors = colorsOf(profSign);
  const profRuler = profection?.timeLord || SIGN_RULERS[profSign] || "";
  const profHouse =
    typeof profection?.activatedHouse === "number"
      ? profection.activatedHouse
      : typeof profection?.profectionYear === "number"
        ? profection.profectionYear
        : null;

  // Accents: hero glow (Sun left, Rising right, Moon underneath), profection tint, mic edge + the voice stream tinted with the Sun's color.
  const accentStyle = useMemo(() => {
    const sun = colorsOf(find("Sun")?.sign);
    const moon = colorsOf(find("Moon")?.sign);
    const rise = colorsOf(find("Ascendant")?.sign);
    const sunBar = sun?.bar ?? FALLBACK.sun, sunText = sun?.text ?? FALLBACK.sunText;
    const moonBar = moon?.bar ?? FALLBACK.moon, riseBar = rise?.bar ?? FALLBACK.rise;
    const k = HERO_GLOW;
    return {
      "--hero-shadow": `-16px 20px 46px ${rgba(sunBar, 0.30 * k)}, 16px 24px 52px ${rgba(riseBar, 0.24 * k)}, 0 38px 84px ${rgba(moonBar, 0.26 * k)}`,
      "--prof-tint": rgba(profColors?.bar ?? FALLBACK.prof, 0.20),
      "--prof-c": profColors?.bar ?? FALLBACK.prof,
      "--ask-ring": `conic-gradient(from var(--voice-angle), rgba(255,255,255,0.94) 0deg, rgba(255,255,255,0.74) 54deg, ${sunText} 96deg, ${sunBar} 135deg, ${sunText} 176deg, rgba(255,255,255,0.96) 226deg, rgba(148,163,184,0.86) 296deg, rgba(255,255,255,0.94) 360deg)`,
      "--ask-aura": `conic-gradient(from var(--voice-glow-angle), rgba(255,255,255,0.75), rgba(255,255,255,0.35) 60deg, ${sunBar} 115deg, ${sunText} 150deg, rgba(255,255,255,0.30) 175deg, rgba(255,255,255,0.80) 228deg, rgba(148,163,184,0.80) 296deg, rgba(255,255,255,0.75))`,
      "--ask-glow": `0 0 18px rgba(255,255,255,0.16), 0 0 22px ${rgba(sunBar, 0.16)}`,
      "--ask-sun": rgba(sunBar, 0.22),
      // The chart portrait in the hero: the Big Three's element colours and the elemental balance blend.
      "--sun-c": sunBar,
      "--moon-c": moonBar,
      "--rise-c": riseBar,
      "--el-grad": elementGradient(elementCounts),
    } as React.CSSProperties;
  }, [find, profColors, elementCounts]);
  useEffect(() => {
    sunRgbRef.current = rgbOf(colorsOf(find("Sun")?.sign)?.bar ?? FALLBACK.sun);
  }, [find]);

  // One short line above the button for anything the user needs to know.
  const note =
    submitError ??
    (askError && !voiceVisualActive && !voiceMode ? askError : null) ??
    (lockedFeaturePrompt === "voice" ? "Asking by voice needs credits · tap again" : null) ??
    (chartStatus === "error" ? "Chart unavailable · Try again later" : null);

  const isLoading = chartStatus !== "error" && !chartRead;

  // The hero's resting line on the voice slide: "Hold a little longer", an error, the Settings note, or the prompt.
  void vsTick;   // the stage's words live in a ref; vsTick is what redraws them
  const vsWords = vsWordsRef.current;
  const stagePrompt =
    voiceStage === "short" ? "Hold a little longer"
    : askError ? askError
    : micState === "denied" && hasVoiceReadingAccess ? "Your microphone is off for this app. Allow it in Settings to ask aloud, or type it instead."
    : !micPref && hasVoiceReadingAccess ? "Turn the microphone on below, then hold the button and say what’s actually going on."
    : VS_PROMPT;

  // Landing reveal: the panel starts invisible (also in the server HTML, so nothing can flash)
  // and fades in as one layer once the content is in place. A short buffer lets the display
  // fonts arrive first, so no text swaps mid-fade; it never waits longer than REVEAL_FONT_CAP_MS.
  const REVEAL_FONT_CAP_MS = 350;
  const [revealed, setRevealed] = useState(false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (isLoading || revealed) return;
    let done = false;
    let raf = 0;
    const show = () => {
      if (done) return;
      done = true;
      // Two frames: the content has been laid out and painted (invisibly) before the fade starts.
      raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => setRevealed(true)); });
    };
    const cap = window.setTimeout(show, REVEAL_FONT_CAP_MS);
    try { void document.fonts?.ready.then(show); } catch { show(); }
    return () => { done = true; window.clearTimeout(cap); cancelAnimationFrame(raf); };
  }, [isLoading, revealed]);
  // Once the fade is over, drop the compositing hint so the panel's own animations aren't affected.
  useEffect(() => {
    if (!revealed) return;
    const id = window.setTimeout(() => setSettled(true), 900);
    return () => window.clearTimeout(id);
  }, [revealed]);
  const hasChart = natal.length > 0;
  const onMic = slide === MIC_SLIDE;

  /* ════════════════ Render ════════════════ */

  return (
    <div
      ref={rootRef}
      data-fill={HERO_FILL}
      data-glow={HERO_GLOW_STYLE}
      data-vs={voiceStage}
      className={`dp ${revealed ? "is-revealed" : ""} ${settled ? "is-settled" : ""} ${isPwa ? "is-pwa" : ""} ${focusActive ? "focus-hold" : ""} ${ambienceArea ? "ambience-on" : ""} ${voiceVisualActive ? "voice-on" : ""} ${voiceMode ? "voice-mode" : ""} ${askHolding ? "receiving" : ""}`}
      style={accentStyle}
    >
      <style jsx global>{`
        .astro-intake-panel-no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .astro-intake-panel-no-scrollbar::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }

        .dp {
          --dp-display: var(--font-display), "Cormorant Garamond", Georgia, serif;
          --dp-caps: var(--font-caps), Cinzel, Georgia, serif;
          --dp-gold: rgba(241, 214, 148, 0.9);
          --s100: #F1F5F9; --s200: #E2E8F0; --s300: #CBD5E1; --s400: #94A3B8; --s500: #64748B; --s600: #475569;
          --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
          --ease-soft: cubic-bezier(0.4, 0, 0.2, 1);
          --ease-hold: cubic-bezier(0.37, 0, 0.63, 1);
          position: relative;
          box-sizing: border-box;
          height: 100%;
          width: 100%;
          max-width: 430px;
          margin: 0 auto;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          gap: 12px;
          /* Space above the hero: the safe area (the status bar / Dynamic Island in the installed app),
             then --top-gap, then --top-adjust (a fine-tune, tuned in the preview). The hero hugs the top. */
          --top-gap: 16px;   /* was 6px: the section sits 10px lower (taken from .dp-ask's padding-top) */
          --top-adjust: 0px;
          --cap-mt: 14px;
          --box-h: 110px;   /* the reading button's height; smaller on short screens */
          --pad-x: clamp(12px, 4vw, 16px);   /* side padding */
          --toggle-above: 14px;              /* space between the reading button and the tab bar */
          --toggle-below: 6px;               /* space under the slider */
          --toggle-strip: 64px;              /* the strip at the bottom that the pager's tab bar sits in (above the safe area) */
          padding:
            calc(env(safe-area-inset-top) + var(--top-gap) + var(--top-adjust))
            var(--pad-x)
            calc(env(safe-area-inset-bottom) + var(--toggle-strip));   /* room for the pager's tab bar */
          /* Spare height: shared between the top (above the hero), above the button group, above the element
             bar and above Big Three (the auto margins below). The hero and the horoscope stay together. */
          color: var(--s100);
          font-family: var(--font-sans, ui-sans-serif, system-ui, sans-serif);
        }
        .dp * { box-sizing: border-box; }

        /* Landing reveal: one opacity fade on the whole panel (a single composited layer, so it stays
           smooth on iPhone). Opacity only: animating blur over this many glows is what stutters. */
        .dp { opacity: 0; transition: opacity .8s cubic-bezier(.25, .1, .25, 1); will-change: opacity; }
        .dp.is-revealed { opacity: 1; }
        .dp.is-settled { will-change: auto; }
        :where(.dp) :where(p, h2) { margin: 0; }
        .dp-display { font-family: var(--dp-display); }
        .dp-caps { font-family: var(--dp-caps); text-transform: uppercase; }
        .dp-tap { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }

        .dp-card { flex-shrink: 0; padding: 1.5px; border-radius: 22px; background: linear-gradient(160deg, rgba(255,255,255,.16), rgba(255,255,255,.06) 50%, rgba(255,255,255,.12)); }
        .dp-card-in { position: relative; border-radius: 20.5px; overflow: hidden; background: linear-gradient(170deg, rgba(10,13,28,.97), rgba(5,8,20,.97)); }

        /* ── Hero: hairline edge, profection tint from the top-left, Big Three glow ── */
        /* ── The hero as a portrait of the chart, in the person's own colours, almost still:
             · the edge: their elemental balance blend (the Elemental Balance ribbon's colours, in proportion), softly
             · the profection year's colour from the top-left corner
             · a pool of each Big Three sign's element colour under its column (Sun · Moon · Rising)
             · the Elemental Balance ribbon lights the card: a wide, soft halo in the same blend, breathing very slowly
           --chart-fill scales the Big Three pools, --chart-glow the ribbon's halo (0 = off), --chart-edge the edge. ── */
        .dp { --chart-fill: .65; --chart-glow: .65; --chart-edge: .2; }
        .dp-today { position: relative; padding: 1px; background: rgba(255,255,255,.07); box-shadow: var(--hero-shadow); transition: box-shadow .8s var(--ease-out); }
        .dp-today::before { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
          background: var(--el-grad, transparent); opacity: var(--chart-edge); }
        .dp-today .dp-card-in {
          position: relative; padding: 9px 14px 8px; border-radius: 21px;
          background:
            radial-gradient(90% 120% at 0% 0%, var(--prof-tint, transparent), transparent 60%),
            linear-gradient(170deg, rgba(10,13,28,.97), rgba(5,8,20,.97));
        }
        .dp-today .dp-prof, .dp-today .hero-eb, .dp-today .dp-b3-row { position: relative; z-index: 1; }

        /* The fill: a layer of the person's chart colours inside the card, under its content. HERO_FILL picks the
           style (data-fill on .dp); --chart-fill sets its strength.
             pools    each Big Three sign's colour glowing under its column
             wash     the elemental blend as a soft diagonal wash, strongest at the bottom
             columns  each Big Three colour rising as a soft curtain through its column
             nebula   profection · Sun · Moon · Rising drifting together as soft clouds
             horizon  the elemental blend glowing along the bottom edge, like a sunrise
             crown    the profection year's colour lighting the card from the top */
        .dp-today .dp-card-in::before { content: ""; position: absolute; inset: 0; z-index: 0; pointer-events: none; border-radius: inherit; }
        .dp[data-fill="pools"] .dp-today .dp-card-in::before {
          background:
            radial-gradient(28% 34% at 16.7% 62%, color-mix(in srgb, var(--sun-c) 26%, transparent), transparent 100%),
            radial-gradient(28% 34% at 50% 62%, color-mix(in srgb, var(--moon-c) 26%, transparent), transparent 100%),
            radial-gradient(28% 34% at 83.3% 62%, color-mix(in srgb, var(--rise-c) 26%, transparent), transparent 100%);
          opacity: var(--chart-fill);
        }
        .dp[data-fill="crown"] .dp-today .dp-card-in::before {
          background: radial-gradient(75% 60% at 50% 0%, color-mix(in srgb, var(--prof-c) 34%, transparent), transparent 100%);
          opacity: var(--chart-fill);
        }
        .dp[data-fill="wash"] .dp-today .dp-card-in::before {
          background: var(--el-grad); filter: saturate(1.1);
          -webkit-mask-image: linear-gradient(15deg, #000 0%, rgba(0,0,0,.5) 45%, rgba(0,0,0,.12) 100%);
          mask-image: linear-gradient(15deg, #000 0%, rgba(0,0,0,.5) 45%, rgba(0,0,0,.12) 100%);
          opacity: calc(.3 * var(--chart-fill));
        }
        .dp[data-fill="columns"] .dp-today .dp-card-in::before {
          inset: -10px;
          background:
            linear-gradient(to top, color-mix(in srgb, var(--sun-c) 46%, transparent), transparent 78%) 0 0 / 33.4% 100% no-repeat,
            linear-gradient(to top, color-mix(in srgb, var(--moon-c) 46%, transparent), transparent 78%) 50% 0 / 33.4% 100% no-repeat,
            linear-gradient(to top, color-mix(in srgb, var(--rise-c) 46%, transparent), transparent 78%) 100% 0 / 33.4% 100% no-repeat;
          filter: blur(14px); opacity: calc(.7 * var(--chart-fill));
        }
        .dp[data-fill="nebula"] .dp-today .dp-card-in::before {
          inset: -14px;
          background:
            radial-gradient(38% 46% at 80% 18%, color-mix(in srgb, var(--sun-c) 40%, transparent), transparent 100%),
            radial-gradient(44% 50% at 24% 74%, color-mix(in srgb, var(--moon-c) 40%, transparent), transparent 100%),
            radial-gradient(36% 44% at 84% 86%, color-mix(in srgb, var(--rise-c) 40%, transparent), transparent 100%),
            radial-gradient(30% 36% at 52% 46%, color-mix(in srgb, var(--sun-c) 18%, color-mix(in srgb, var(--moon-c) 50%, transparent)), transparent 100%);
          filter: blur(16px) saturate(1.15); opacity: calc(.6 * var(--chart-fill));
        }
        .dp[data-fill="horizon"] .dp-today .dp-card-in::before {
          background: var(--el-grad); filter: saturate(1.15);
          -webkit-mask-image: linear-gradient(to top, #000 0%, rgba(0,0,0,.45) 16%, rgba(0,0,0,.12) 38%, transparent 62%);
          mask-image: linear-gradient(to top, #000 0%, rgba(0,0,0,.45) 16%, rgba(0,0,0,.12) 38%, transparent 62%);
          opacity: calc(.55 * var(--chart-fill));
        }
        /* The light around the hero: HERO_GLOW_STYLE picks it (data-glow on .dp).
             soft      the chart colours under the card (--hero-shadow)
             off       no outer glow and no ribbon halo
             strong    the same, about twice as present, and a brighter ribbon halo
             elements  the card's edge drawn in the elemental blend, with a soft glow of it around the card
             gold      a fine gold rim and a warm gold halo */
        .dp[data-glow="off"] .dp-today { box-shadow: none; }
        .dp[data-glow="off"] .dp-today .dp-ebar::after { display: none; }
        .dp[data-glow="strong"] { --chart-glow: 1.1; }
        .dp[data-glow="strong"] .dp-today { box-shadow: var(--hero-shadow), var(--hero-shadow); }
        .dp[data-glow="elements"] .dp-today::before { opacity: .7; }
        .dp[data-glow="elements"] .dp-today { box-shadow: 0 0 22px -2px color-mix(in srgb, var(--sun-c) 30%, transparent), 0 18px 46px -6px color-mix(in srgb, var(--moon-c) 34%, transparent), var(--hero-shadow); }
        .dp[data-glow="gold"] .dp-today { background: linear-gradient(160deg, rgba(241,214,148,.55), rgba(241,214,148,.12) 40%, rgba(241,214,148,.12) 60%, rgba(241,214,148,.45));
          box-shadow: 0 0 26px -4px rgba(241,214,148,.28), 0 22px 56px -10px rgba(241,214,148,.18); }
        .dp[data-glow="gold"] .dp-today::before { opacity: 0; }
        /* The ribbon's halo: the same blend, wide and soft, so the ribbon seems to light the card. */
        .dp-today .dp-ebar::after { content: ""; position: absolute; left: -2%; right: -2%; top: -46px; bottom: -46px; z-index: -1; pointer-events: none;
          background: var(--grad); filter: saturate(1.2); opacity: calc(.2 * var(--chart-glow));
          /* A soft oval, fading to nothing on every side (no hard edges). */
          -webkit-mask-image: radial-gradient(50% 50% at 50% 50%, #000 0%, rgba(0,0,0,.55) 38%, rgba(0,0,0,.18) 68%, transparent 100%);
          mask-image: radial-gradient(50% 50% at 50% 50%, #000 0%, rgba(0,0,0,.55) 38%, rgba(0,0,0,.18) 68%, transparent 100%);
          animation: chartBreath 9s ease-in-out infinite; }
        @keyframes chartBreath { 0%, 100% { opacity: calc(.14 * var(--chart-glow)); } 50% { opacity: calc(.26 * var(--chart-glow)); } }
        .dp-prof { position: relative; height: 88px; padding: 0 58px 2px; display: flex; align-items: center; justify-content: center; }
        .dp-symbol { position: absolute; left: 2px; top: 50%; margin-top: -23px; width: 46px; height: 46px; border-radius: 14px; border: 1px solid rgba(255,255,255,.12); background: rgba(0,0,0,.2); display: flex; align-items: center; justify-content: center; font-family: var(--dp-display); font-size: 21px; }
        .dp-prof-text { min-width: 0; text-align: center; }
        .dp-eyebrow { font-size: 8.5px; font-weight: 500; letter-spacing: .28em; color: var(--dp-gold); white-space: nowrap; }
        .dp-prof-title { margin-top: 2px !important; font-size: 28px; font-weight: 500; line-height: 1.05; color: #fff; }
        .dp-prof-sub { margin-top: 3px !important; font-size: 10.5px; color: var(--s400); white-space: nowrap; }
        /* Today's Sky: the original block (Sun season · the moon tonight · Moon sign) on its own under the hero, no container,
           about 15% smaller than it was inside the card. The next lunation and retrogrades live on the Sky page. */
        .dp-sky { flex-shrink: 0; padding: 0 4px; margin-top: 2px; }
        .dp-sky .dp-eyebrow { text-align: center; font-size: 9.5px; letter-spacing: .3em; }
        .dp-sky-row { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 10px; margin-top: 6px; }
        .dp-sky-col { min-width: 0; text-align: center; }
        .dp-sky-label { font-size: 7.2px; font-weight: 600; letter-spacing: .18em; color: var(--s500); white-space: nowrap; }
        .dp-sky-sign { margin-top: 1px !important; font-size: 20.6px; font-weight: 500; line-height: 1.05; }
        .dp-sky-detail { margin-top: 1px !important; font-size: 9.9px; color: var(--s400); white-space: nowrap; font-variant-numeric: tabular-nums; }
        .dp-moon { display: flex; flex-direction: column; align-items: center; filter: drop-shadow(0 0 16px rgba(226,223,240,.16)); }
        .dp-moon svg { width: 43px; height: 43px; }
        .dp-moon-pct { margin-top: 1px !important; font-size: 8.8px; color: var(--s400); font-variant-numeric: tabular-nums; }
        /* Elemental Balance: the hero's bottom section, under a fine line. A gold title, the ribbon, then each element's
           name and count under its colour, each as wide as its share; the leading element brighter. */
        .hero-eb { margin-top: 2px; padding: 11px 4px 5px; border-top: 1px solid rgba(255,255,255,.06); }
        .heb-title { text-align: center; font-size: 7.5px; font-weight: 500; letter-spacing: .26em; color: var(--dp-gold); }
        .hero-eb .dp-ebar { height: 3px; margin: 9px 2px 7px; }
        .hero-eb .dp-eglow { top: -7px; bottom: -7px; }
        /* Small caps lines keep their natural line height (not the page's 1.5), so these sections stay compact. */
        .heb-title, .dp-sky .dp-eyebrow, .dp-sky-label, .dp-sky-detail, .dp-moon-pct, .dp-horo-date { line-height: normal; }
        .heb-names { display: flex; gap: 4px; }
        .heb-names span { flex: var(--n) 1 0; min-width: 0; text-align: center; font-size: 7.5px; font-weight: 500; letter-spacing: .14em; line-height: 1.2;
          white-space: nowrap; overflow: hidden; opacity: .7; }
        .heb-names span.is-lead { opacity: 1; font-weight: 600; text-shadow: 0 0 8px currentColor; }

        /* ── Horoscope: "Today's Horoscope" and the date stay fixed at the top. Sealed, the words under them are blurred with
           "Tap to reveal" in their middle; tapped, the words come into focus where they are. 8-line window; the last line
           fades, the rest scrolls. ── */
        /* It sits a fixed step (two gaps, 24px) under Today's Sky. Tall screens give their extra height to the horoscope
           text first, then share what's left equally above and below the reading combo (.dp-space, .dp-space-below). */
        .dp-space { flex: 1 1 0; min-height: 0; }
        .dp-space-above { flex: 0 0 0; }
        .dp-horo { position: relative; flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
          --guide-shadow: 0 2px 5px rgba(0,0,0,.9), 0 5px 18px rgba(0,0,0,.72), 0 0 36px rgba(0,0,0,.55); }
        /* --reveal-ms: how long the blurred text takes to come into focus (GUIDANCE_OPEN_MS − GUIDANCE_UNSEAL_MS). */
        .dp-horo { --reveal-ms: ${GUIDANCE_OPEN_MS - GUIDANCE_UNSEAL_MS}ms; }
        .dp-horo-head { flex-shrink: 0; }
        .dp-horo-text { position: relative; flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; }
        /* A constant height (8 lines), sealed or open, so the reading combo below never moves when the horoscope opens. */
        .dp-horo-text { height: calc(8px + 8 * 1.42 * 16.5px); }
        .dp-horo-title { text-align: center; padding: 0 2px; font-size: 22px; font-weight: 500; line-height: 1.05; color: #fff; text-shadow: var(--guide-shadow); }
        .dp-horo-date { margin-top: 4px !important; min-height: 11px; text-align: center; padding: 0 2px; font-size: 8.5px; font-weight: 600; letter-spacing: .22em; color: var(--dp-gold);
          text-shadow: 0 1px 4px rgba(0,0,0,.85), 0 2px 10px rgba(0,0,0,.6), 0 0 16px rgba(0,0,0,.5); }
        .dp-horo-veil { position: relative; min-height: 0; display: flex; flex-direction: column; filter: blur(0); transition: opacity 1.6s ease, filter 1.6s ease; }

        /* Sealed: a soft, blurred glimpse of words. The text area is the button: tap it and it resolves. */
        .dp-horo.is-sealed .dp-horo-veil { opacity: .46; filter: blur(2.8px); min-height: 0; overflow: hidden; pointer-events: none; user-select: none; -webkit-user-select: none;
          -webkit-mask-image: linear-gradient(#000 calc(100% - 14px), transparent); mask-image: linear-gradient(#000 calc(100% - 14px), transparent); }
        .dp-horo-ghost { margin-top: 0; padding: 0 2px; transition: opacity .9s ease; }
        .dp-horo-ghost-text { margin: 0; font-size: 16.5px; line-height: 1.42; color: var(--s200); max-height: calc(7 * 1.42em); overflow: hidden;
          -webkit-mask-image: linear-gradient(#000 calc(5.6 * 1.42em), transparent); mask-image: linear-gradient(#000 calc(5.6 * 1.42em), transparent); }
        /* First tap, before the horoscope has loaded: the stand-in melts away while the text arrives under it. */
        .dp-horo-ghost.is-gone { position: absolute; top: 0; left: 0; right: 0; opacity: 0; pointer-events: none; }
        .dp-horo-seal {
          position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; padding: 0;
          border: 0; background: none; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; touch-action: manipulation;
        }
        .dp-horo.is-open .dp-horo-seal { display: none; }
        .seal-hint { display: flex; align-items: center; gap: 8px; font-family: var(--dp-caps); font-size: 9.5px; font-weight: 600; letter-spacing: .3em; text-transform: uppercase; transition: opacity .3s ease; }
        .seal-hint::before, .seal-hint::after { content: "✦"; font-size: 8px; color: rgba(241,214,148,.7); animation: sealTwinkle 2.6s ease-in-out infinite; }
        .seal-hint::after { animation-delay: 1.3s; }
        .seal-hint span {
          background: linear-gradient(90deg, rgba(226,232,240,.6) 0%, rgba(226,232,240,.6) 40%, #FFF6DC 50%, rgba(226,232,240,.6) 60%, rgba(226,232,240,.6) 100%);
          background-size: 250% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: sealShimmer 4.5s ease-in-out infinite;
        }
        .dp-horo.is-waiting .seal-hint span { animation-duration: 2.8s; }
        .seal-error { margin-top: 10px; max-width: 280px; text-align: center; font-family: var(--dp-display); font-style: italic; font-size: 14px; color: var(--s400); }
        @keyframes sealTwinkle { 0%, 100% { opacity: .35; transform: scale(.85); } 50% { opacity: 1; transform: scale(1.15); } }
        @keyframes sealShimmer { 0%, 30% { background-position: 100% 0; } 70%, 100% { background-position: 0 0; } }
        /* Reveal: "Tap to reveal" fades; the blurred words come into focus where they are, like a lens settling (the blur
           clears a little ahead of the brightness). */
        .dp-horo.is-revealing .seal-hint, .dp-horo.is-revealing .seal-error { opacity: 0; }
        .dp-horo.is-revealing:not(.is-sealed) .dp-horo-veil {
          transition: filter var(--reveal-ms) cubic-bezier(.22,.61,.36,1), opacity var(--reveal-ms) cubic-bezier(.45,.05,.35,1);
        }
        /* Sealing itself again: "Tap to reveal" fades back in. */
        @keyframes sealReturn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .dp-horo.is-returning .dp-horo-seal { animation: sealReturn 1.2s var(--ease-out) .5s both; }
        .dp-horo-body {
          margin-top: 8px !important; flex: 0 1 auto; min-height: 0; max-height: calc(8 * 1.42em); overflow-y: auto; scrollbar-width: none; padding: 0 2px;
          font-size: 16.5px; line-height: 1.42; color: var(--s200);
          /* the last line fades out, wherever the room ends */
          -webkit-mask-image: linear-gradient(#000 calc(100% - .8em), transparent); mask-image: linear-gradient(#000 calc(100% - .8em), transparent);
        }
        .dp-horo-body::-webkit-scrollbar { display: none; }
        /* At the end of the text nothing fades, so the members line is never half-hidden. */
        .dp-horo-body { position: relative; }
        .dp-horo-body.is-end { -webkit-mask-image: none; mask-image: none; }
        .dp-bridge { font-style: italic; color: #F6E3B4; }
        /* Non-members: the paragraph keeps going in blurred gold (filler from the server). */
        @keyframes veilGlow { 0%, 100% { opacity: .78; } 50% { opacity: 1; } }
        .dp-veil { filter: blur(4px); color: #F1D694; user-select: none; -webkit-user-select: none; pointer-events: none;
          text-shadow: 0 0 10px rgba(218,183,104,.75), 0 0 2px rgba(255,246,220,.6); animation: veilGlow 4.5s ease-in-out infinite; }
        @keyframes crownGlow {
          0%, 100% { filter: drop-shadow(0 0 4px rgba(241,214,148,.7)) drop-shadow(0 0 10px rgba(218,183,104,.45)); }
          50% { filter: drop-shadow(0 0 6px rgba(255,246,220,.95)) drop-shadow(0 0 18px rgba(218,183,104,.7)); }
        }
        .dp-seal { position: absolute; top: 0; left: 50%; transform: translate(-50%, -50%); min-width: 44px; min-height: 44px; padding: 0 6px;
          display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; border: 0; background: none; cursor: pointer;
          color: #F6E3B4; -webkit-tap-highlight-color: transparent; touch-action: manipulation; font-style: normal; }
        .dp-seal-crown { display: flex; animation: crownGlow 3.6s ease-in-out infinite; }
        .dp-seal-label { font-family: var(--dp-caps); font-size: 8.5px; font-weight: 600; letter-spacing: .3em; text-transform: uppercase; white-space: nowrap;
          text-shadow: 0 1px 6px rgba(0,0,0,.9); --px-slot: 2; --px-shimmer-base: rgba(241,214,148,.8); }
        .dp-seal.is-hint .dp-seal-label { letter-spacing: .14em; }
        .dp-seal:focus-visible { outline: 2px solid #F1D694; outline-offset: 4px; border-radius: 12px; }
        /* Members: the moment, clear, in soft gold with a small crown. */
        .dp-mem-line { color: #F6E3B4; }
        .dp-mem-crown { display: inline-flex; margin-right: 5px; color: #F1D694; vertical-align: -1px; filter: drop-shadow(0 0 4px rgba(241,214,148,.6)); }
        .dp-horo-status { margin-top: 10px !important; text-align: center; font-family: var(--dp-display); font-style: italic; font-size: 15px; color: var(--s400); }
        .dp-retry { border: 0; background: none; padding: 0; color: inherit; font: inherit; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }

        /* ── Button row: at the bottom, just above the page slider ── */
        /* --combo-lift raises the button off the bottom strip. padding-top holds "Get a Reading"
           (and the message line that takes its place when there is one). */
        /* The reading combo shifts together: --combo is the current slide's colour (white on the mic, the
           reading's own colour on the others). "Get a Reading", its lines, the arrows, the message line and a
           soft glow behind the button all take it, and blend from one colour to the next. */
        @property --combo { syntax: "<color>"; inherits: true; initial-value: #E2E8F0; }
        .dp-ask { position: relative; z-index: 2; flex: 0 0 auto; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; margin-bottom: -1px;
          --combo-lift: 6px; padding-top: 42px; /* was 52px: 10px given to the top gap */ padding-bottom: var(--combo-lift);
          --combo-blend: .7s;   /* how long the colours take to blend on a switch */
          --combo-glow: 14%;    /* strength of the glow behind the button */
          transition: --combo var(--combo-blend) var(--ease-soft); }
        .dp-ask::before {
          content: ""; position: absolute; left: -12%; right: -12%; bottom: -10px; height: calc(var(--box-h) + 130px); z-index: -1; pointer-events: none;
          background: radial-gradient(58% 52% at 50% 60%, color-mix(in srgb, var(--combo) var(--combo-glow), transparent), transparent 72%);
          opacity: .7; transition: opacity .7s var(--ease-soft);
        }
        .dp.focus-hold .dp-ask::before, .dp.voice-on .dp-ask::before { opacity: 0; }
        .dp-switch { position: relative; width: 100%; display: flex; justify-content: center; }
        .ask-box { position: relative; flex-shrink: 0; width: 75%; max-width: 340px; height: var(--box-h); transition: transform .18s var(--ease-out); }
        .dp-note {
          position: absolute; left: 0; right: 0; bottom: calc(var(--box-h) + 14px + var(--combo-lift) + 8px); padding: 0 12px;
          text-align: center; font-family: var(--dp-caps); font-size: 9.5px; font-weight: 500; letter-spacing: .2em; text-transform: uppercase;
          color: color-mix(in srgb, var(--combo) 85%, transparent); pointer-events: none; opacity: 0; transform: translateY(4px); transition: opacity .4s ease, transform .4s ease;
        }
        .dp-note.is-on { opacity: 1; transform: none; }

        /* "Get a Reading": the display face in the reading's colour (--combo), with lines either side.
           The one shimmer that keeps sweeping (.px-repeat). Gives way to any message (.dp-note). */
        .dp-pick {
          position: absolute; left: 0; right: 0; bottom: calc(var(--box-h) + 14px + var(--combo-lift));
          display: flex; align-items: center; justify-content: center; gap: 16px; pointer-events: none;
          font-family: var(--dp-display); font-size: 32px; font-weight: 500; line-height: 1.05; letter-spacing: .02em;
          transition: opacity .4s ease;
        }
        .dp-pick.is-hidden { opacity: 0 !important; }
        .dp-pick::before, .dp-pick::after { content: ""; width: 44px; height: 1px; background: linear-gradient(90deg, transparent, rgba(241,214,148,.5)); }
        .dp-pick::after { transform: scaleX(-1); }
        /* "Select Reading" and the arrows stay gold (the original's warmth); each reading button keeps its own colour. */
        .dp-pick span { --px-slot: 3; --px-shimmer-base: rgba(241,214,148,.72); --px-shimmer-hi: #FFF6DC; }


        .dp-slide {
          position: absolute; inset: 0; opacity: 0; visibility: hidden; pointer-events: none;
          transform: translateX(var(--off, 18px)) scale(.98);
          transition: opacity .38s var(--ease-out), transform .45s var(--ease-out), visibility 0s linear .45s;
        }
        .dp-slide.is-current { opacity: 1; visibility: visible; pointer-events: auto; transform: none; transition: opacity .38s var(--ease-out), transform .45s var(--ease-out), visibility 0s; }

        /* Switching readings: the side edges shimmer as if the button were swiped (canvas, above the button, never takes touches). */
        .dp-trail { position: absolute; left: -16px; top: -44px; width: calc(100% + 32px); height: calc(100% + 88px); pointer-events: none; z-index: 3; }

        /* Arrows + toggle rest faded and softly blurred; only the one being touched comes into focus. */
        .dp-arrow {
          position: absolute; top: 50%; width: 44px; height: var(--box-h); margin-top: calc(var(--box-h) / -2); padding: 0; border: 0; background: none; cursor: pointer;
          display: flex; align-items: center; justify-content: center; color: #F6E3B4;
        }
        /* Bigger, white and softly glowing, so it's clear the button row slides. */
        .dp-arrow svg { width: 28px; height: 28px; filter: drop-shadow(0 0 5px rgba(241,214,148,.6)) drop-shadow(0 0 14px rgba(241,214,148,.25)); }
        .dp-arrow.prev { right: calc(50% + min(35%, 160px) - 2px); --nudge: -3px; }
        .dp-arrow.next { left: calc(50% + min(35%, 160px) - 2px); --nudge: 3px; }
        .dp-ask .dp-arrow { opacity: .92; transition: opacity .9s var(--ease-soft), transform .7s var(--ease-soft); }
        .dp-ask .dp-arrow.is-engaged { opacity: 1; transition-duration: .25s; }
        .dp-ask .dp-arrow.is-tapped { opacity: 1; transition-duration: .12s; }
        .dp-arrow.prev.is-tapped { transform: translateX(-3px); }
        .dp-arrow.next.is-tapped { transform: translateX(3px); }
        .dp-ask .dp-arrow:focus-visible { outline: none; opacity: 1; filter: none; }
        /* Until the arrows have been used once, they glow softly so people know they're there. */
        @keyframes arrowGlow {
          0%, 100% { opacity: .7; filter: drop-shadow(0 0 2px color-mix(in srgb, var(--combo) 35%, transparent)) drop-shadow(0 0 6px color-mix(in srgb, var(--combo) 14%, transparent)); transform: translateX(0); }
          50%      { opacity: 1;  filter: drop-shadow(0 0 5px color-mix(in srgb, var(--combo) 75%, transparent)) drop-shadow(0 0 14px color-mix(in srgb, var(--combo) 30%, transparent)); transform: translateX(var(--nudge)); }
        }
        .dp-ask .dp-arrow.is-hint { opacity: 1; filter: none; }
        .dp-arrow.is-hint svg { color: color-mix(in srgb, var(--combo) 55%, #fff); animation: arrowGlow 2.8s ease-in-out infinite; }

        /* ── Mic button (Ask Anything) ── */
        @property --voice-angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
        @property --voice-glow-angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
        @keyframes voiceOrbit { to { --voice-angle: 360deg; } }
        @keyframes voiceGlowOrbit { to { --voice-glow-angle: 360deg; } }
        @keyframes voiceGlowBreathe { 0%, 100% { opacity: .45; } 50% { opacity: .7; } }
        @keyframes askMicBreathe {
          0%, 100% { transform: scale(1); box-shadow: 0 0 12px rgba(255,255,255,.08), 0 0 22px rgba(255,255,255,.06); }
          50% { transform: scale(1.035); box-shadow: 0 0 18px rgba(255,255,255,.12), 0 0 28px rgba(255,255,255,.08); }
        }
        .slide-mic::before {
          content: ""; position: absolute; inset: 0; border-radius: 24px; z-index: 0; pointer-events: none;
          background: var(--ask-aura); filter: blur(16px); opacity: .55; transform: scale(1.04);
          animation: voiceGlowOrbit 8s linear infinite, voiceGlowBreathe 4.5s ease-in-out infinite;
        }
        .ask-premium {
          position: relative; z-index: 1; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
          overflow: hidden; isolation: isolate; cursor: pointer; touch-action: none;
          user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
          border: 1.25px solid transparent; border-radius: 20px; padding: 0;
          background:
            radial-gradient(90% 120% at 50% 130%, var(--ask-sun), transparent 62%) padding-box,
            radial-gradient(circle at 50% -70%, rgba(255,255,255,.11), transparent 66%) padding-box,
            linear-gradient(145deg, rgba(19,18,24,.96), rgba(7,10,21,.97)) padding-box,
            var(--ask-ring) border-box;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.10), 0 0 0 1px rgba(255,255,255,.10), var(--ask-glow), 0 0 36px rgba(255,255,255,.10), 0 16px 38px rgba(0,0,0,.46);
          animation: voiceOrbit 8s linear infinite;
          transition: transform .7s var(--ease-out);
        }
        .ask-premium:hover, .ask-premium:focus-visible { transform: translateY(-1px); outline: none; }
        .ask-premium:active { transform: translateY(0); }
        .ask-mic-halo {
          display: flex; width: 57px; height: 57px; align-items: center; justify-content: center; border-radius: 9999px;
          border: 1px solid rgba(255,255,255,.22);
          background: radial-gradient(circle at 50% 35%, rgba(255,255,255,.055), transparent 56%), linear-gradient(145deg, rgba(15,16,23,.98), rgba(7,9,18,.99));
          box-shadow: inset 0 1px 0 rgba(255,255,255,.07), 0 0 14px rgba(255,255,255,.08);
          animation: askMicBreathe 3.4s ease-in-out infinite;
        }
        .ask-mic-halo svg { width: 24px; height: 24px; color: rgba(248,250,252,.96); filter: drop-shadow(0 0 6px rgba(255,255,255,.16)); }


        /* ── Reading buttons: built like the mic, each in its own color. An opaque face, a slowly orbiting
           ring, a soft glow from below, and a breathing aura behind (.slide-read::before). ── */
        .slide-read::before {
          content: ""; position: absolute; inset: 0; border-radius: 24px; z-index: 0; pointer-events: none;
          background: conic-gradient(from var(--voice-glow-angle), rgba(255,255,255,.55), color-mix(in srgb, var(--t) 45%, transparent) 60deg, var(--t) 115deg, color-mix(in srgb, var(--t) 80%, #fff) 150deg, rgba(255,255,255,.25) 175deg, rgba(255,255,255,.6) 228deg, var(--t) 296deg, rgba(255,255,255,.55));
          filter: blur(16px); opacity: .5; transform: scale(1.04);
          animation: voiceGlowOrbit 8s linear infinite, voiceGlowBreathe 4.5s ease-in-out infinite;
        }
        .dp-tile {
          position: relative; z-index: 1; overflow: hidden; width: 100%; height: 100%; padding: 0;
          display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px;
          border-radius: 20px; border: 1.25px solid transparent; cursor: pointer;
          background:
            radial-gradient(90% 120% at 50% 130%, color-mix(in srgb, var(--t) 22%, transparent), transparent 62%) padding-box,
            radial-gradient(circle at 50% -40%, color-mix(in srgb, var(--t) 14%, transparent), transparent 64%) padding-box,
            linear-gradient(145deg, rgba(19,18,24,.96), rgba(7,10,21,.97)) padding-box,
            conic-gradient(from var(--voice-angle), rgba(255,255,255,.9) 0deg, rgba(255,255,255,.62) 54deg, var(--t) 100deg, color-mix(in srgb, var(--t) 70%, #000) 140deg, var(--t) 180deg, rgba(255,255,255,.92) 228deg, color-mix(in srgb, var(--t) 60%, #fff) 296deg, rgba(255,255,255,.9) 360deg) border-box;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.10), 0 0 0 1px rgba(255,255,255,.06), 0 0 18px var(--g), 0 0 34px rgba(255,255,255,.06), 0 16px 38px rgba(0,0,0,.46);
          animation: voiceOrbit 8s linear infinite;
          user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
          transition: border-color .9s var(--ease-soft), box-shadow .9s var(--ease-soft), transform .9s var(--ease-soft);
        }
        .dp-tile > * { position: relative; z-index: 1; }
        .dp-tile .tile-icon { width: 26px; height: 26px; color: color-mix(in srgb, var(--t) 55%, rgba(203,213,225,.7)); transition: color .9s var(--ease-out), filter .9s var(--ease-out); }
        .dp-tile .tile-label { font-family: var(--dp-display); font-size: 21.5px; font-weight: 600; line-height: 1; letter-spacing: .015em; color: rgba(226,232,240,.86); transition: color .9s var(--ease-out); }
        .dp-tile.is-on {
          border-color: var(--b);
          background:
            linear-gradient(var(--bg), var(--bg)) padding-box,
            radial-gradient(90% 120% at 50% 130%, color-mix(in srgb, var(--t) 22%, transparent), transparent 62%) padding-box,
            linear-gradient(145deg, rgba(19,18,24,.96), rgba(7,10,21,.97)) padding-box,
            conic-gradient(from var(--voice-angle), rgba(255,255,255,.9) 0deg, var(--t) 100deg, rgba(255,255,255,.92) 228deg, rgba(255,255,255,.9) 360deg) border-box;
          box-shadow: 0 0 0 1px var(--b), 0 0 18px 2px var(--g), 0 0 34px 5px var(--g), 0 18px 34px rgba(0,0,0,.78);
          transition-duration: .5s;
        }
        .dp-tile.is-on .tile-icon { color: var(--t); filter: drop-shadow(0 0 7px var(--g)); transition-duration: .5s; }
        .dp-tile.is-on .tile-label { color: var(--t); transition-duration: .5s; }
        .dp-tile::after { content: ""; position: absolute; inset: 0; z-index: 0; background: linear-gradient(0deg, var(--g), transparent 110%); transform: scaleY(0); transform-origin: bottom; transition: transform .3s ease; }
        .dp-tile.is-holding::after { transform: scaleY(1); transition: transform ${HOLD_TOTAL_MS}ms linear; }
        @property --hold-progress { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
        .dp-tile::before {
          content: ""; position: absolute; inset: 0; z-index: 2; border-radius: inherit; padding: 2px; pointer-events: none;
          background: conic-gradient(from 0deg, var(--t) var(--hold-progress), transparent 0);
          -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
          opacity: 0; --hold-progress: 0deg; transition: --hold-progress .35s ease, opacity .3s ease;
        }
        .dp-tile.is-holding::before { opacity: 1; --hold-progress: 360deg; transition: --hold-progress ${HOLD_TOTAL_MS}ms linear, opacity .2s ease; }
        @keyframes tileTease { 0% { --hold-progress: 0deg; opacity: 1; } 45% { --hold-progress: 165deg; opacity: 1; } 80% { --hold-progress: 0deg; opacity: 1; } 100% { --hold-progress: 0deg; opacity: 0; } }
        .dp-tile.is-tease::before { background: conic-gradient(from 0deg, rgba(255,255,255,.95) var(--hold-progress), transparent 0); animation: tileTease 1.1s var(--ease-out); }
        @keyframes holdPulse {
          0%, 100% { transform: scale(1.025); box-shadow: 0 0 0 1px var(--b), 0 0 18px 2px var(--g), 0 0 36px 6px var(--g), 0 18px 34px rgba(0,0,0,.78); }
          50% { transform: scale(1.05); box-shadow: 0 0 0 1px var(--b), 0 0 32px 8px var(--g), 0 0 70px 18px var(--g), 0 18px 34px rgba(0,0,0,.78); }
        }
        /* The ring keeps orbiting under the hold's pulse. */
        .dp-tile.is-holding { animation: holdPulse 1s ease-in-out infinite, voiceOrbit 8s linear infinite; }
        .dp.ambience-on .dp-tile.is-holding { animation-duration: .6s, 8s; }
        @keyframes sendFlash { 0% { transform: scale(1.05); } 40% { transform: scale(1.1); box-shadow: 0 0 0 2px #fff, 0 0 50px 16px var(--g), 0 0 120px 40px var(--g); } 100% { transform: scale(1.02); opacity: 0; } }
        .dp-tile.is-sent { animation: sendFlash .6s var(--ease-out) forwards; }
        .dp-tile.is-sent::before { opacity: 1; --hold-progress: 360deg; }

        /* ── Elemental Balance (in the hero, as its divider): one continuous ribbon whose colors blend into each
           other (share = count), open fading ends, and a soft glow above and below that adds no layout height. ── */
        .dp-ebar { position: relative; height: 4px; transform-origin: center; animation: dpGrowX 1s var(--ease-out) both; }
        .dp-ebar > span { position: absolute; left: 0; right: 0; pointer-events: none; }
        .dp-eglow { top: -9px; bottom: -9px; background: var(--grad); filter: blur(3px) saturate(1.3);
          -webkit-mask-image: linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent), linear-gradient(transparent, #000 50%, transparent);
          -webkit-mask-composite: source-in;
          mask-image: linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent), linear-gradient(transparent, #000 50%, transparent);
          mask-composite: intersect;
          opacity: .6; animation: dpGlowBreath 3.6s ease-in-out 1s infinite; }
        .dp-ecore { top: 0; bottom: 0; border-radius: 4px;
          background: linear-gradient(180deg, rgba(255,255,255,.35), transparent 70%), var(--grad);
          --px-slot: 1;
          box-shadow: 0 0 6px rgba(255,255,255,.08);
          -webkit-mask-image: linear-gradient(90deg, transparent, #000 9%, #000 91%, transparent); mask-image: linear-gradient(90deg, transparent, #000 9%, #000 91%, transparent); }
        @keyframes dpGlowBreath { 0%, 100% { opacity: .5; transform: scaleY(.9); } 50% { opacity: .95; transform: scaleY(1.15); } }
        /* Installed app (PWA): a roomier bottom above the home indicator. */
        @keyframes dpGrowX { from { transform: scaleX(0); opacity: 0; } to { transform: scaleX(1); opacity: 1; } }
        @keyframes dpFadeUp { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }

        /* ── Big Three: in the hero, under the profection year. Sun / Moon / Rising, the sign
           and the degree. The divider lines stop short of the top and bottom (.dp-vdiv's margin). ── */
        /* The profection year and the Big Three get the same height; Elemental Balance is the card's bottom section. */
        .dp-b3-row { display: flex; height: 88px; padding: 0; border-top: 1px solid rgba(255,255,255,.06); }
        .dp-b3-cell { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
        .dp-vdiv { width: 1px; align-self: stretch; margin: 14px 0; background: linear-gradient(180deg, transparent, rgba(255,255,255,.14), transparent); }
        .dp-b3-label { font-size: 8.5px; font-weight: 500; letter-spacing: .2em; color: var(--s500); }
        .dp-b3-sign { margin-top: 3px !important; font-size: clamp(19px, 5.6vw, 23px); font-weight: 600; line-height: 1.05; color: #fff; }
        .dp-b3-deg { margin-top: 1px !important; font-size: 10.5px; color: var(--s400); font-variant-numeric: tabular-nums; }

        .dp-empty { margin: auto; padding: 32px 0; text-align: center; font-size: 13px; line-height: 1.6; color: var(--s400); }
        .dp-center { align-items: center; justify-content: center; }
        .dp-quiet { font-size: 13px; color: var(--s400); }

        /* ── Hold to begin: everything but the held button fades to dark over the hold ── */
        .dp-fade { transition: opacity .7s var(--ease-soft), box-shadow .7s var(--ease-soft); }
        .dp.focus-hold .dp-fade { opacity: 0 !important; pointer-events: none; transition: opacity ${HOLD_TOTAL_MS}ms var(--ease-hold), box-shadow ${HOLD_TOTAL_MS}ms var(--ease-hold); }

        /* ── Voice: everything else fades while asking; the hero stays as the stage ── */
        .dp.voice-on .dp-fade { opacity: 0 !important; pointer-events: none; transition: opacity .6s var(--ease-soft); }
        .dp.voice-on .dp-today.dp-fade { opacity: 1 !important; pointer-events: auto; }
        /* The mic button no longer swells with the voice: the hero is what responds. */
        .dp.voice-on .ask-box { transform: none; }
        .dp.voice-on .slide-mic::before { opacity: .55; filter: blur(16px); }
        .voice-stream { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; pointer-events: none; opacity: 0; transition: opacity .5s var(--ease-soft); }
        .dp.voice-mode .voice-stream { opacity: 1; }

        /* ── The voice slide: only the hero's empty frame, the arrows and the mic button stay ── */
        .dp-today .dp-card-in > * { transition: opacity .7s var(--ease-soft); }
        /* Fade out, then switch off (visibility), so no browser can leave a stale copy painted (Safari did with Today’s Sky).
           Coming back, visibility returns at once and the fade-in runs. */
        .dp.voice-mode .dp-today .dp-card-in > *:not(.dp-vstage) { opacity: 0; visibility: hidden; transition: opacity .7s var(--ease-soft), visibility 0s linear .7s; }
        /* Today’s Sky fades as one layer (its moon has its own glow layer; without this Safari can fade the moon but leave the text). */
        .dp-sky { will-change: opacity; }
        .dp.voice-mode .dp-sky, .dp.voice-mode .dp-horo, .dp.voice-mode .dp-pick { opacity: 0 !important; visibility: hidden; pointer-events: none;
          transition: opacity .7s var(--ease-soft), visibility 0s linear .7s !important; }
        .dp.voice-mode .dp-ask::before { opacity: 0; }

        /* The hero as the stage: the prompt, then the words as they're heard, then "Reading the sky…". */
        .dp-vstage { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;
          padding: 16px 22px; text-align: center; opacity: 0; visibility: hidden; pointer-events: none;
          transition: opacity .7s var(--ease-soft), visibility 0s linear .7s; }
        .dp.voice-mode .dp-vstage { opacity: 1; visibility: visible; pointer-events: auto; transition: opacity .7s var(--ease-soft) .25s, visibility 0s; }
        .vs-prompt { max-width: 250px; font-family: var(--dp-display); font-style: italic; font-size: 16.5px; line-height: 1.5; color: var(--s400); animation: dpFadeUp .6s ease-out both; }
        .vs-listen { font-family: var(--dp-display); font-style: italic; font-size: 17px; color: rgba(226,232,240,.55); animation: vsBreathe 2.4s ease-in-out infinite; }
        @keyframes vsBreathe { 0%, 100% { opacity: .45; } 50% { opacity: .85; } }
        /* Four lines at most; the earliest dissolve off the top. */
        .vs-text { width: 100%; max-height: min(100%, calc(4 * 1.38 * 21px)); min-height: 0; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; }
        .vs-text.is-long { -webkit-mask-image: linear-gradient(transparent, rgba(0,0,0,.35) 14%, #000 34%); mask-image: linear-gradient(transparent, rgba(0,0,0,.35) 14%, #000 34%); }
        .vs-line { font-family: var(--dp-display); font-size: 21px; line-height: 1.38; color: #EEF2FF; }
        /* A word still being guessed: soft and gold, as if still made of light. Then it comes into focus. */
        .vs-w { display: inline; transition: filter .7s ease, opacity .7s ease, color .7s ease, text-shadow .7s ease; }
        .vs-w.i { filter: blur(2.2px); opacity: .6; color: #F6E3B4; text-shadow: 0 0 10px rgba(241,214,148,.6); }
        @keyframes vsIn { from { opacity: 0; filter: blur(7px); } }
        .vs-w.new { animation: vsIn .5s ease-out both; }
        .vs-status { margin-top: 10px !important; font-family: var(--dp-caps); font-size: 9px; font-weight: 600; letter-spacing: .3em; text-transform: uppercase; color: var(--dp-gold);
          animation: vsBreathe 1.8s ease-in-out infinite; }

        /* Typing goes straight into the hero: no box of its own, the same lettering as spoken words. The box is always in the
           page (so it can take focus inside the tap); until typing it's invisible and out of the way. */
        .vs-compose { position: absolute; left: 22px; right: 22px; top: 50%; height: 1px; overflow: hidden; opacity: 0; pointer-events: none; }
        .vs-compose.is-on { position: static; width: 100%; height: 100%; overflow: visible; opacity: 1; pointer-events: auto;
          display: flex; flex-direction: column; align-items: stretch; justify-content: center; }
        .vs-compose textarea { width: 100%; max-height: 100%; overflow-y: auto; scrollbar-width: none; resize: none; padding: 0; margin: 0; border: 0; border-radius: 0;
          background: none; outline: none; text-align: center; color: #EEF2FF; caret-color: #F1D694; font-family: var(--dp-display); font-size: 21px; line-height: 1.38;
          -webkit-appearance: none; appearance: none; }
        .vs-compose textarea::-webkit-scrollbar { display: none; }
        .vs-compose textarea::placeholder { color: rgba(148,163,184,.55); font-style: italic; font-size: 17px; }

        /* "or type it instead": a faint line under the mic button, on the voice slide only. */
        .dp-type { position: absolute; left: 50%; top: calc(100% + 36px); transform: translateX(-50%); min-height: 30px; padding: 4px 12px; border: 0; background: none; cursor: pointer;
          font-size: 12.5px; color: rgba(148,163,184,.6); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(148,163,184,.3); white-space: nowrap;
          opacity: 0; pointer-events: none; transition: opacity .5s var(--ease-soft); -webkit-tap-highlight-color: transparent; }
        .dp.voice-mode .dp-type { opacity: 1; pointer-events: auto; }
        .dp.voice-on .dp-type, .dp[data-vs="typing"] .dp-type { opacity: 0 !important; pointer-events: none; }

        /* The mic toggle: under the mic button, on the voice slide only (the old toggle's look). Its on/off is saved on
           the phone. It steps aside while they speak or type. */
        .mic-ready-toggle {
          position: absolute; left: 50%; top: calc(100% + 8px); width: 62px; height: 26px; margin-left: -31px; padding: 0; cursor: pointer;
          border-radius: 9999px; border: 1px solid rgba(203,213,225,.14);
          background: radial-gradient(circle at 12% 50%, rgba(255,255,255,.055), transparent 42%), linear-gradient(90deg, rgba(15,19,34,.94), rgba(5,8,19,.98));
          box-shadow: inset 0 1px 0 rgba(255,255,255,.055), 0 12px 28px rgba(0,0,0,.38);
          opacity: 0; pointer-events: none; transition: opacity .5s var(--ease-soft), border-color .4s ease, box-shadow .4s ease;
          -webkit-tap-highlight-color: transparent;
        }
        /* As the old toggle: off, it's clear (it's what they need to touch); on, once the knob has slid across it settles
           back faded and softly blurred, still there to turn off. A touch brings it into focus for a moment. */
        .dp.voice-mode .mic-ready-toggle { opacity: .9; filter: none; pointer-events: auto;
          transition: opacity .9s var(--ease-soft), filter .9s var(--ease-soft), border-color .4s ease, box-shadow .4s ease; }
        .dp.voice-mode .mic-ready-toggle[data-enabled="true"] { opacity: .4; filter: blur(1.2px); }
        .dp.voice-mode .mic-ready-toggle.is-engaged { opacity: .9; filter: none; transition-duration: .25s; }
        .dp.voice-on .mic-ready-toggle, .dp[data-vs="typing"] .mic-ready-toggle { opacity: 0 !important; pointer-events: none; }
        .mic-ready-toggle:disabled { cursor: wait; }
        .mic-ready-toggle[data-enabled="true"] { border-color: rgba(255,255,255,.3); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 0 12px rgba(255,255,255,.12), 0 12px 28px rgba(0,0,0,.38); }
        @keyframes micNeedsYou {
          0%, 100% { transform: translateX(0) rotate(0); } 12% { transform: translateX(-3px) rotate(-2deg); } 25% { transform: translateX(3px) rotate(2deg); }
          37% { transform: translateX(-3px) rotate(-1.5deg); } 50% { transform: translateX(2.4px) rotate(1deg); } 62% { transform: translateX(-1.5px); } 75% { transform: translateX(.9px); }
        }
        .dp.voice-mode .mic-ready-toggle.is-nudging {
          opacity: 1; border-color: rgba(255,255,255,.45);
          box-shadow: inset 0 1px 0 rgba(255,255,255,.055), 0 0 14px rgba(255,255,255,.22), 0 12px 28px rgba(0,0,0,.38);
          animation: micNeedsYou 560ms cubic-bezier(.36,.07,.19,.97) 1;
        }
        .mic-ready-knob {
          position: absolute; top: 50%; width: 16px; height: 16px; border-radius: 9999px; transform: translateY(-50%);
          background: linear-gradient(145deg, rgba(226,232,240,.96), rgba(148,163,184,.88));
          box-shadow: inset 0 1px 0 rgba(255,255,255,.62), 0 0 0 1px rgba(255,255,255,.08), 0 3px 9px rgba(0,0,0,.46);
          transition: left 420ms var(--ease-out), background 420ms var(--ease-out), box-shadow 420ms var(--ease-out);
        }
        .mic-ready-toggle[data-enabled="false"] .mic-ready-knob { left: 5px; }
        .mic-ready-toggle[data-enabled="true"] .mic-ready-knob {
          left: 39px; background: linear-gradient(145deg, #ffffff, rgba(226,232,240,.96));
          box-shadow: inset 0 1px 0 rgba(255,255,255,.8), 0 0 0 1px rgba(255,255,255,.14), 0 0 10px rgba(255,255,255,.28), 0 3px 9px rgba(0,0,0,.42);
        }

        /* Cancel / Ask: a bar just above the keyboard (portaled to <body>; --kb is the keyboard's height from visualViewport). */
        .vs-askbar { position: fixed; z-index: 9990; left: 0; right: 0; bottom: max(calc(var(--kb, 0px) + 8px), calc(env(safe-area-inset-bottom) + 8px));
          display: flex; align-items: center; justify-content: space-between; padding: 0 clamp(12px, 4vw, 16px);
          opacity: 0; pointer-events: none; transform: translateY(10px); transition: opacity .3s ease, transform .35s cubic-bezier(.22,1,.36,1), bottom .35s cubic-bezier(.22,1,.36,1); }
        .vs-askbar.is-on { opacity: 1; pointer-events: auto; transform: none; }
        .vs-back { min-height: 44px; padding: 0 10px; border: 0; background: none; color: #94A3B8; font-size: 14px; cursor: pointer; -webkit-tap-highlight-color: transparent; }
        .vs-ask { min-width: 104px; height: 44px; border-radius: 999px; border: 1px solid rgba(241,214,148,.55); background: rgba(241,214,148,.12); color: #F6E3B4;
          font-size: 11px; font-weight: 600; letter-spacing: .24em; text-transform: uppercase; cursor: pointer; transition: opacity .3s ease; -webkit-tap-highlight-color: transparent; }
        .vs-ask:disabled { opacity: .4; cursor: default; }

        /* Typing: a soft aura breathing behind the hero (no ring on its edge; edgeTrail's sparkle band is on the edge). */
        .dp-today { isolation: isolate; }
        .dp-today .dp-card-in { z-index: 1; }
        .hero-aura-wrap { position: absolute; inset: 0; z-index: -1; pointer-events: none; opacity: 0; transition: opacity .8s var(--ease-soft); }
        .dp[data-vs="typing"].voice-mode .hero-aura-wrap { opacity: 1; }
        .hero-aura { position: absolute; inset: -4px; border-radius: 28px;
          background: conic-gradient(from var(--voice-glow-angle), rgba(255,255,255,.55), rgba(241,214,148,.3) 60deg, #F1D694 115deg, rgba(255,246,220,.8) 150deg,
            rgba(255,255,255,.25) 175deg, rgba(255,255,255,.6) 228deg, #DAB768 296deg, rgba(255,255,255,.55));
          filter: blur(20px); opacity: .45; transform: scale(1.02);
          animation: voiceGlowOrbit 10s linear infinite, voiceGlowBreathe 4.5s ease-in-out infinite; }

        /* The hero, receiving (while they speak): a slow, warm breath of light around it. */
        .dp-today::after { content: ""; position: absolute; inset: -1px; z-index: 3; border-radius: inherit; pointer-events: none;
          opacity: 0; transition: opacity 1.2s var(--ease-soft); animation: heroReceive 2.8s ease-in-out infinite; }
        .dp.receiving .dp-today::after { opacity: 1; }
        @keyframes heroReceive {
          0%, 100% { box-shadow: 0 0 14px rgba(241,214,148,.08), 0 8px 30px -10px rgba(241,214,148,.10), inset 0 -16px 26px -20px rgba(241,214,148,.12); }
          50%      { box-shadow: 0 0 26px rgba(241,214,148,.22), 0 12px 46px -8px rgba(241,214,148,.22), inset 0 -22px 34px -20px rgba(241,214,148,.30); }
        }

        /* Short screens: the horoscope absorbs the difference. */
        @media (max-height: 870px) { .dp { --cap-mt: 12px; } }
        /* Shorter screens (Safari with its toolbars): the reading button grows less, so the horoscope keeps its room. */
        @media (max-height: 760px) { .dp { --box-h: 100px; } }
        /* Mid-height (iPhone 15 / 16 in Safari with its toolbars): Today's Sky tightens up a little so the
           horoscope keeps all 7 lines. */
        /* Short screens (iPhone SE, small Androids in the browser): a compact hero and button so
           the horoscope keeps room to breathe. */
        @media (max-height: 680px) {
          .dp { gap: 8px; --cap-mt: 10px; --top-gap: 6px; --box-h: 86px; }
          .dp-today .dp-card-in { padding: 7px 12px 6px; }
          .dp-prof { height: 66px; }
          .dp-symbol { width: 40px; height: 40px; margin-top: -20px; font-size: 18px; border-radius: 12px; }
          .dp-prof-title { font-size: 24px; }
          .dp-b3-row { height: 68px; }
          .hero-eb { padding-top: 7px; }
          .hero-eb .dp-ebar { margin: 7px 2px 5px; }
          .dp-vdiv { margin: 10px 0; }
          .dp-sky .dp-eyebrow { font-size: 8.5px; }
          .dp-sky-sign { font-size: 18px; }
          .dp-moon svg { width: 35px; height: 35px; }
          .dp-moon-pct { display: none; }
          .dp-ask { padding-top: 40px; }
          .dp-pick { font-size: 26px; }
          .ask-mic-halo { width: 50px; height: 50px; }
          .dp-ask { margin-bottom: -10px; }
          .dp-b3-sign { font-size: 19px; }
        }
        /* Very short (iPhone SE in Safari with its toolbars showing). */
        @media (max-height: 600px) {
          .dp { gap: 6px; --top-gap: 4px; }
          .dp-prof-sub { display: none; }
        }

        @media (prefers-reduced-motion: reduce) {
          .dp-today .dp-ebar::after { animation: none; }
          .dp-ask { transition: none; }
          .dp { transition-duration: .3s; }
          .dp-ebar, .dp-eglow, .dp-ecore { animation: none !important; }
          .dp-tile, .dp-tile::before, .dp-slide, .dp-arrow { animation: none !important; transition: none !important; }
          .ask-premium, .slide-mic::before, .slide-read::before, .ask-mic-halo { animation: none !important; }
          .dp-arrow.is-hint svg { animation: none !important; }
          .mic-ready-toggle.is-nudging { animation: none !important; }
          .mic-ready-knob { transition: none !important; }
          .dp-veil, .dp-seal-crown { animation: none !important; }
          .dp-trail { display: none; }
          .dp-horo-veil, .seal-hint { transition: none !important; }
          .seal-hint span, .seal-hint::before, .seal-hint::after { animation: none !important; }
          .dp-horo.is-returning .dp-horo-seal { animation: none !important; }
          .dp-horo.is-revealing:not(.is-sealed) .dp-horo-veil, .dp-horo-ghost { transition: none !important; }
          .hero-aura { animation: none; }
          .dp-today::after { animation: none; box-shadow: 0 0 20px rgba(241,214,148,.14); }
          .vs-w, .vs-w.new, .vs-prompt, .vs-listen, .vs-status { animation: none !important; transition: none !important; }
          .dp-today .dp-card-in > * { transition: none; }
        }
      `}</style>

      {/* The held reading's themed symbols (or the gold Ask theme), behind everything.
          Same component and spots as the preparing screen, so the hand-off is seamless. */}
      <ReadingAmbience themeKey={ambienceKey ?? lastAmbienceKeyRef.current} visible={!!ambienceKey} glow />

      {/* The voice slide's glitter (full panel): the stream from the button to the hero, and the hero's sparkle while typing. */}
      <canvas ref={streamCanvasRef} className="voice-stream" aria-hidden="true" />

      {isLoading ? (
        // Nothing while the chart loads: just the starfield behind the panel.
        <div className="dp-empty" aria-busy="true" />
      ) : !hasChart ? (
        <p className="dp-empty">
          {chartStatus === "error" ? "Your chart couldn’t be loaded. Please try again shortly." : "Enter your birth details to reveal your day."}
        </p>
      ) : (
        <>
          {/* ── Profection Year + Today's Sky ── */}
          <section ref={heroRef} className="dp-card dp-today dp-fade" aria-label="Profection year and Big Three">
            {/* Typing: a soft aura breathing behind the hero. */}
            <div className="hero-aura-wrap" aria-hidden="true"><div className="hero-aura" /></div>
            <div className="dp-card-in">
              <div className="dp-prof">
                <div
                  className="dp-symbol px-shine"
                  aria-hidden="true"
                  style={profColors ? { borderColor: profColors.border, boxShadow: `0 0 18px ${profColors.glow}, inset 0 0 12px ${profColors.glow}` } : undefined}
                >
                  <span style={{ color: profColors?.text ?? NEUTRAL }}>{GLYPHS[profRuler] ?? "✦"}</span>
                </div>
                <div className="dp-prof-text">
                  <p className="dp-caps dp-eyebrow">Profection Year</p>
                  <p className="dp-display dp-prof-title" style={{ color: profColors?.text ?? "#fff" }}>{profSign || "—"}</p>
                  <p className="dp-prof-sub">
                    {profHouse ? `${ordinal(profHouse)} house` : ""}
                    {profHouse && profRuler ? " · " : ""}
                    {profRuler ? `ruled by ${rulerPhrase(profRuler)}` : ""}
                  </p>
                </div>
              </div>

              <div className="dp-b3-row">
                {bigThree.map(({ label, p }, i) => {
                  const c = colorsOf(p?.sign);
                  return (
                    <React.Fragment key={label}>
                      {i > 0 && <span className="dp-vdiv" aria-hidden="true" />}
                      <div className="dp-b3-cell">
                        <p className="dp-caps dp-b3-label">{label}</p>
                        <p className="dp-display dp-b3-sign" style={{ color: c?.text ?? "#fff" }}>{p?.sign ?? "—"}</p>
                        <p className="dp-b3-deg">{p?.degree ?? ""}</p>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Elemental Balance: the hero's bottom section. The ribbon, then each element's name and count under its
                  colour (as wide as its share of the ribbon); the leading element is brighter. */}
              <div
                className="hero-eb"
                role="img"
                aria-label={`Elemental balance: ${ELEMENT_ORDER.map((el) => `${el} ${elementCounts[el]}`).join(", ")}`}
              >
                <p className="dp-caps heb-title" aria-hidden="true">Elemental Balance</p>
                <div className="dp-ebar" aria-hidden="true" style={{ "--grad": elementGradient(elementCounts) } as React.CSSProperties}>
                  <span className="dp-eglow" />
                  <span className="dp-ecore px-shine" />
                </div>
                <div className="heb-names" aria-hidden="true">
                  {ELEMENT_ORDER.filter((el) => elementCounts[el] > 0).map((el) => (
                    <span
                      key={el}
                      className={`dp-caps ${el === leadElement ? "is-lead" : ""}`}
                      style={{ "--n": elementCounts[el], color: ELEMENT_COLORS[el].text } as React.CSSProperties}
                    >
                      {el} {elementCounts[el]}
                    </span>
                  ))}
                </div>
              </div>

              {/* The voice slide's stage: the prompt, then the words as they're heard, then "Reading the sky…"; or the text box. */}
              <div className="dp-vstage" aria-live="polite" aria-hidden={!voiceMode}>
                {(voiceStage === "idle" || voiceStage === "short") && (
                  <p key={stagePrompt} className="vs-prompt">{stagePrompt}</p>
                )}
                {voiceStage === "listening" && vsWords.length === 0 && <p className="vs-listen">Listening…</p>}
                {(voiceStage === "listening" || voiceStage === "sent") && vsWords.length > 0 && (
                  <div ref={vsTextRef} className="vs-text">
                    <p ref={vsLineRef} className="vs-line">
                      {vsWords.map((x, i) => (
                        <React.Fragment key={i}>
                          {i > 0 ? " " : ""}
                          <span className={`vs-w new ${x.soft ? "i" : ""}`}>{x.w}</span>
                        </React.Fragment>
                      ))}
                    </p>
                  </div>
                )}
                {voiceStage === "sent" && <p className="vs-status">{vsStatus}</p>}
                {/* Always in the page (invisible until typing) so it can take focus inside the tap and iOS opens the keyboard. */}
                <form className={`vs-compose ${voiceStage === "typing" ? "is-on" : ""}`} onSubmit={submitTyped} aria-hidden={voiceStage !== "typing"}>
                  <textarea
                    ref={draftRef}
                    rows={1}
                    value={draft}
                    onChange={onDraftChange}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitTyped(); } }}
                    placeholder="What’s actually going on?"
                    aria-label="Your question"
                    enterKeyHint="send"
                    maxLength={600}
                    tabIndex={voiceStage === "typing" ? 0 : -1}
                    data-no-swipe
                  />
                </form>
              </div>
            </div>
          </section>

          {/* ── Today's Sky: on its own under the hero, no container. The next lunation and retrogrades live on the Sky page. ── */}
          <section className="dp-sky dp-fade" aria-label="Today's sky">
            <p className="dp-caps dp-eyebrow">Today’s Sky</p>
            <div className="dp-sky-row">
              <div className="dp-sky-col">
                <p className="dp-caps dp-sky-label">{GLYPHS.Sun} Sun Season</p>
                <p className="dp-display dp-sky-sign" style={{ color: colorsOf(sunNow?.sign)?.text ?? "#fff" }}>{sunNow?.sign ?? "—"}</p>
                <p className="dp-sky-detail">{sunNow?.degree ?? ""}</p>
              </div>
              {moonPhase ? (
                <div className="dp-moon">
                  <MoonDisc illumination={moonPhase.illuminationPercent} waxing={waxing} size={43} />
                  <p className="dp-moon-pct">{moonPhase.illuminationPercent}%</p>
                </div>
              ) : (
                <span aria-hidden="true" />
              )}
              <div className="dp-sky-col">
                <p className="dp-caps dp-sky-label">{GLYPHS.Moon} Moon</p>
                <p className="dp-display dp-sky-sign" style={{ color: colorsOf(moonSign)?.text ?? "#fff" }}>{moonSign ?? "—"}</p>
                <p className="dp-sky-detail">{moonPhase?.phaseName ?? moonNow?.degree ?? ""}</p>
              </div>
            </div>
          </section>

          {/* Today's Horoscope sits a fixed step under Today's Sky. */}
          <div className="dp-space dp-space-above" aria-hidden="true" />

          {/* ── Horoscope (tap to reveal) ── */}
          <section
            className={[
              "dp-horo dp-fade",
              guidance === "sealed" || guidance === "waiting" || (guidance === "revealing" && !unsealed) ? "is-sealed" : "",
              guidance === "waiting" ? "is-waiting" : "",
              guidance === "revealing" ? "is-revealing" : "",
              guidance === "open" ? "is-open" : "",
              returning ? "is-returning" : "",
            ].join(" ")}
            aria-live="polite"
            onPointerDown={onGuidanceActivity}
            onWheel={onGuidanceActivity}
            onTouchMove={onGuidanceActivity}
          >
            {/* The title and date: fixed at the top, sealed or open. */}
            <div className="dp-horo-head">
              <h2 className="dp-display dp-horo-title">Today’s Horoscope</h2>
              <p className="dp-caps dp-horo-date">{dateLine}</p>
            </div>
            {/* The text, and (sealed) the "Tap to reveal" button over it. */}
            <div className="dp-horo-text">
            <div className="dp-horo-veil" aria-hidden={guidance !== "open" && guidance !== "revealing"}>
              {/* A stand-in paragraph until the horoscope arrives; then it melts away under the real text (same element, so it fades). */}
              {guidance !== "open" && (
                <div className={`dp-horo-ghost ${horoscope ? "is-gone" : ""}`} aria-hidden="true">
                  <p className="dp-display dp-horo-ghost-text">{GHOST_TEXT}</p>
                </div>
              )}
              {horoscope && guidanceData ? (
                <p
                  ref={horoBodyRef}
                  className={`dp-display dp-horo-body ${guidanceData.teaser && horoAtEnd ? "is-end" : ""}`}
                  onScroll={() => { onGuidanceActivity(); if (guidanceData.teaser) checkHoroEnd(); }}
                >
                  {guidanceData.text}
                  {guidanceData.bridge && <> <span className="dp-bridge">{guidanceData.bridge}</span></>}
                  {guidanceData.locked && guidanceData.bridge && (
                    // Members: the moment, unblurred, marked as theirs.
                    <> <span className="dp-mem-line"><span className="dp-mem-crown"><CrownIcon size={13} /></span>{guidanceData.locked}</span></>
                  )}
                  {guidanceData.teaser && guidanceData.bridge && (
                    <>
                      {" "}
                      <span ref={veilRef} className="dp-veil" aria-hidden="true">{veilText(guidanceData.teaser)}</span>
                      <button
                        ref={sealRef}
                        type="button"
                        data-no-swipe
                        className={`dp-seal ${sealHint ? "is-hint" : ""}`}
                        onClick={tapMembersSeal}
                        aria-label="Members only: today’s exact timing. Tap to learn more."
                      >
                        <span className="dp-seal-crown"><CrownIcon size={26} /></span>
                        <span className="dp-seal-label px-shimmer-text">{sealHint ? "Members see the exact time · tap again" : "Members"}</span>
                      </button>
                    </>
                  )}
                </p>
              ) : guidance !== "open" ? null : horoscopeError ? (
                <p className="dp-horo-status">
                  {horoscopeError}{" "}
                  <button type="button" className="dp-retry" onClick={() => void fetchHoroscope()}>Try again</button>
                </p>
              ) : (
                <p className="dp-horo-status">Preparing today’s horoscope…</p>
              )}
            </div>
            {guidance !== "open" && (
              <button
                type="button"
                data-no-swipe
                className="dp-horo-seal"
                onClick={tapSeal}
                aria-label={guidance === "waiting" ? "Today’s horoscope is being prepared" : "Reveal today’s horoscope"}
              >
                <span className="seal-hint">
                  <span>{guidance === "waiting" ? (horoscopeError && !horoscopeLoading ? "Tap to try again" : "Reading today’s sky") : "Tap to reveal"}</span>
                </span>
                {guidance === "waiting" && horoscopeError && !horoscopeLoading && (
                  <span className="seal-error">{horoscopeError}</span>
                )}
              </button>
            )}
            </div>
          </section>

          <div className="dp-space" aria-hidden="true" />

          {/* ── Mic + readings ── */}
          <section
            className="dp-ask"
            aria-label="Ask anything or choose a reading"
            style={{ "--combo": onMic ? MIC_TRAIL_HEX : AREAS[slide].colors.text } as React.CSSProperties}
          >
            <p className={`dp-note ${note ? "is-on" : ""}`} role="status" aria-live="polite">{note ?? ""}</p>
            <p className={`dp-pick dp-fade ${note ? "is-hidden" : ""}`} aria-hidden="true"><span className="px-shimmer-text px-repeat">Select Reading</span></p>

            <div className="dp-switch">
              <button
                type="button"
                data-no-swipe
                className={`dp-arrow prev dp-fade dp-tap ${arrowsHint ? "is-hint" : ""} ${engaged.prev ? "is-engaged" : ""} ${tapped.prev ? "is-tapped" : ""}`}
                aria-label="Previous"
                onPointerDown={() => engage("prev")}
                onFocus={() => engage("prev")}
                onClick={() => { markArrowsUsed(); flashArrow("prev"); go(-1); }}
              >
                <ChevronLeft strokeWidth={2.2} aria-hidden="true" />
              </button>

              <canvas ref={trailCanvasRef} className="dp-trail" aria-hidden="true" />
              <canvas ref={sparkleCanvasRef} className="dp-trail" aria-hidden="true" />
              <div ref={askBoxRef} className="ask-box">
                {/* Last slide: the mic */}
                <div
                  className={`dp-slide slide-mic ${onMic ? "is-current" : ""}`}
                  style={{ "--off": `${(prevSlide === MIC_SLIDE ? -slideDir : slideDir) * 18}px` } as React.CSSProperties}
                  aria-hidden={!onMic}
                >
                  <button
                    type="button"
                    data-no-swipe
                    tabIndex={onMic ? 0 : -1}
                    onPointerDown={startAskHold}
                    onPointerMove={moveAskHold}
                    onPointerUp={endAskHold}
                    onPointerCancel={endAskHold}
                    onContextMenu={(e) => e.preventDefault()}
                    onDragStart={(e) => e.preventDefault()}
                    className="ask-premium"
                    aria-label="Ask anything. Press and hold to speak. Swipe up to cancel."
                  >
                    <span className="ask-mic-halo"><Mic aria-hidden="true" /></span>
                  </button>
                </div>

                {/* Slides 0–3: the readings */}
                {AREAS.map((area, i) => {
                  const index = i;
                  const current = slide === index;
                  const Icon = area.icon;
                  const c = area.colors;
                  const classes = [
                    "dp-tile",
                    selectedArea === area.id ? "is-on" : "",
                    holdingArea === area.id ? "is-holding" : "",
                    teaseArea === area.id ? "is-tease" : "",
                    sentArea === area.id ? "is-sent" : "",
                  ].join(" ");
                  return (
                    <div
                      key={area.id}
                      className={`dp-slide slide-read ${current ? "is-current" : ""}`}
                      style={{ "--off": `${(prevSlide === index ? -slideDir : slideDir) * 18}px`, "--t": c.text, "--g": c.glow } as React.CSSProperties}
                      aria-hidden={!current}
                    >
                      <button
                        type="button"
                        data-no-swipe
                        tabIndex={current ? 0 : -1}
                        className={classes}
                        aria-pressed={selectedArea === area.id}
                        aria-label={`${area.title}. ${area.description}. Press and hold to begin.`}
                        onPointerDown={(e) => handleTilePointerDown(e, area.id)}
                        onPointerUp={() => handleTilePointerUp(area.id)}
                        onPointerCancel={() => handleTilePointerUp(area.id, true)}
                        onKeyDown={(e) => handleTileKeyDown(e, area.id)}
                        onContextMenu={(e) => e.preventDefault()}
                        style={{ "--t": c.text, "--b": c.border, "--bg": c.bg, "--g": c.glow } as React.CSSProperties}
                      >
                        <Icon className="tile-icon" />
                        <span className="tile-label">{area.title}</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                data-no-swipe
                className={`dp-arrow next dp-fade dp-tap ${arrowsHint ? "is-hint" : ""} ${engaged.next ? "is-engaged" : ""} ${tapped.next ? "is-tapped" : ""}`}
                aria-label="Next"
                onPointerDown={() => engage("next")}
                onFocus={() => engage("next")}
                onClick={() => { markArrowsUsed(); flashArrow("next"); go(1); }}
              >
                <ChevronRight strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>

            {/* The voice slide: the mic toggle under the button (its setting is saved on this phone), then "or type it instead". */}
            <button
              type="button"
              data-no-swipe
              className={`mic-ready-toggle dp-tap ${micNudge ? "is-nudging" : ""} ${engaged.toggle ? "is-engaged" : ""}`}
              onPointerDown={() => engage("toggle")}
              data-enabled={micPref ? "true" : "false"}
              aria-pressed={micPref}
              aria-label={micPref ? "Turn microphone off" : "Turn microphone on"}
              aria-hidden={!voiceMode}
              tabIndex={voiceMode ? 0 : -1}
              onClick={toggleMicrophone}
              onAnimationEnd={() => setMicNudge(false)}
              disabled={micConnecting || isTranscribingAsk}
            >
              <span className="mic-ready-knob" />
            </button>
            <button
              type="button"
              data-no-swipe
              className="dp-type"
              tabIndex={voiceMode && voiceStage !== "typing" ? 0 : -1}
              aria-hidden={!voiceMode}
              onClick={startTyping}
            >
              or type it instead
            </button>
          </section>

          {/* Spare height on tall phones is shared equally above and below the reading combo. */}
          <div className="dp-space dp-space-below" aria-hidden="true" />
        </>
      )}

      {/* Typing: Cancel / Ask just above the keyboard (--kb, from visualViewport). */}
      {portalReady && createPortal(
        <div
          className={`vs-askbar ${voiceStage === "typing" && voiceMode ? "is-on" : ""}`}
          style={{ "--kb": `${kbInset}px` } as React.CSSProperties}
          aria-hidden={voiceStage !== "typing"}
        >
          {/* preventDefault on press keeps the text box focused (the keyboard doesn't drop before the tap lands). */}
          <button type="button" className="vs-back" tabIndex={voiceStage === "typing" ? 0 : -1}
            onPointerDown={(e) => e.preventDefault()} onClick={cancelTyping}>Cancel</button>
          <button type="button" className="vs-ask" tabIndex={voiceStage === "typing" ? 0 : -1} disabled={draft.trim().length < 2}
            onPointerDown={(e) => e.preventDefault()} onClick={() => submitTyped()}>Ask</button>
        </div>,
        document.body,
      )}

      {/* Full-screen fade to black when a reading (held button or voice) is opening. */}
      {portalReady && createPortal(
        <motion.div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[9998] bg-black"
          initial={false}
          animate={{ opacity: voiceNavigating || readingFade ? 1 : 0 }}
          transition={{ duration: shouldReduceMotion ? 0.08 : 0.5, ease: [0.22, 1, 0.36, 1] }}
        />,
        document.body,
      )}

      {/* Embedded Stripe checkout (no credits). */}
      {clientSecret && portalReady && createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(4,6,17,0.85)", backdropFilter: "blur(6px)", display: "flex", alignItems: "flex-start", justifyContent: "center", overflowY: "auto", padding: "24px 16px calc(24px + env(safe-area-inset-bottom))" }}>
          <div style={{ width: "100%", maxWidth: 480 }}>
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
              <button
                type="button"
                onClick={() => { setClientSecret(null); setIsCreatingReading(false); }}
                style={{ background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)", color: "#e2e8f0", borderRadius: 9999, width: 36, height: 36, cursor: "pointer", fontSize: 18, lineHeight: 1 }}
                aria-label="Close checkout"
              >
                ✕
              </button>
            </div>
            <div style={{ borderRadius: 16, overflow: "hidden", background: "#fff" }}>
              <EmbeddedCheckoutProvider
                stripe={stripePromise}
                options={{
                  clientSecret,
                  onComplete: async () => {
                    // Wait for the webhook to grant the reading credit, then continue.
                    for (let i = 0; i < 10; i++) {
                      try {
                        const res = await fetch("/api/user/credits", { cache: "no-store" });
                        const d = await res.json();
                        if (Number(d.credits ?? 0) >= 1 || d.isSubscribed === true) break;
                      } catch { /* retry */ }
                      await new Promise((r) => setTimeout(r, 800));
                    }
                    setClientSecret(null);
                    router.push("/reading/preparing");
                  },
                }}
              >
                <EmbeddedCheckout />
              </EmbeddedCheckoutProvider>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}