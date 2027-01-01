// FILE: app/components/DailyPanel.tsx
"use client";

import { CONTEXT_OPTIONS, CONTEXT_QUESTIONS, clearReaderContext, loadReaderContext, saveReaderContext } from "@/lib/readerContext";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useReducedMotion } from "framer-motion";
import { Heart, Wallet, Briefcase, Mic, ChevronLeft, ChevronRight } from "lucide-react";
import { loadChart, ensureFreshChart, localDayKey } from "@/lib/chartStore";
import ReadingAmbience from "@/app/components/ReadingAmbience";
import type { UserStatus, ReadingIntake, StartReadingResult, SkyState } from "./PagerContainer";
import { READING_THEMES, type ThemeKey } from "@/app/components/ReadingAmbience";
import { startReadingHandoff } from "@/lib/readingHandoff";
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
 * Reading buttons: press and hold 3s. Everything else fades to dark and the reading's symbols (ReadingAmbience) arrive at
 * 50%, while the hero empties and grows into the context window, down to where "Tap to reveal" sits (or as far as the
 * keyboard allows). The button's colour drains upward as a line of the same colour climbs the hero from the bottom, round
 * both sides, and closes at the top as the window opens. Letting go early runs it all back.
 *   · The keyboard comes up as they lift their finger (phones only allow it inside a touch) and stays until Cancel.
 *   · One button sits under the window: "Skip Context", then "Begin Reading" once something is written. It becomes the
 *     preparing screen's orb (lib/readingHandoff). No credits: Stripe checkout opens instead, and their words are kept.
 *   · What's Coming is the open reading: anything goes, so it has no context window. Its hold ends in the reading itself,
 *     and the reading button becomes the orb.
 *   · Cancel closes the window back into the day. What they wrote is kept while the app is open.
 *   · What they wrote is saved as the intake's `context`; the preparing page sends it to the engine as `note`.
 *
 * The voice slide (Ask Anything, the premium feature) changes the atmosphere: arriving on it, everything fades except the
 * hero's empty frame, the arrows and the mic button; the sky turns to aurora and the tab bar steps aside.
 *   · The microphone: their first press of the mic button asks the phone; once they allow it, that choice is saved on this
 *     phone (MIC_PREF_KEY) and from then on the microphone opens by itself when they arrive on the slide. Swiping away
 *     closes it (MIC_OFF_RELEASES), so the mic indicator goes out; leaving Your Day or the app going to the background closes
 *     it too. Holds use the open microphone. Never opened for people without voice access; a refusal is saved, so arriving
 *     stops asking (a press of the mic button can still ask), and a block in Settings shows "allow it in Settings".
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

declare global {
  interface Window {
    ttq?: { track: (event: string, params?: Record<string, unknown>) => void };
  }
}

/* ── Types ─────────────────────────────────────────────────────────── */
// The pager owns the account status, starting readings (and checkout), the fade to black, the sky's moods and
// the reader's day; this panel asks for them through these props.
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
  /** Saves the intake and opens the reading, or the embedded checkout when there are no credits. */
  onStartReading?: (intake: ReadingIntake, options?: { route?: string; checkCredits?: boolean; until?: Promise<unknown> }) => Promise<StartReadingResult>;
  /** Tells the pager's sky what's happening here (a hold, someone asking aloud, the voice slide). */
  onSkyState?: (state: SkyState | null) => void;
  /** Fades the whole app to black (a reading is opening) or back. */
  onBlackout?: (on: boolean) => void;
  /** Today on the reader's clock ("YYYY-MM-DD"), from the pager. A change means a new day: the horoscope reseals. */
  localDay?: string;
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
/* ── The context window ── */
const CTX_CLOSE_MS = 700;          // Cancel (or letting go early): the window settles back down (--close-ms)
const CTX_PAST_REVEAL = 16;        // the open window ends this far past the middle of "Tap to reveal" (px)
const CTX_BAR_ROOM = 60;           // room under the window for its button, above the keyboard (px)
const CTX_MAX_LENGTH = 600;        // as many characters as the engine reads (NOTE_MAX in lib/reading/handler.ts)
const KEYBOARD_GUESS = 0.42;       // the keyboard's share of the screen until we've seen it once
const KEYBOARD_KEY = "astroproxl:keyboard-height";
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
// true: swiping off the voice slide closes the microphone, so the phone's mic indicator goes out. Their saved choice stays
// on, and coming back opens it again by itself. (false keeps it open but silent: no re-opening, but the indicator stays.)
const MIC_OFF_RELEASES = true;
/** Their microphone choice, saved on this phone. Saved "on" the first time they allow it (their first press of the mic
 *  button): from then on the microphone opens by itself on arriving at the voice slide. Never allowed, or refused: the
 *  app doesn't ask on arrival; only a press of the mic button asks. */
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
    description: "What to expect in the next three weeks.",
    defaultQuestion: "What is coming for me in the next three weeks?",
    colors: { bg: "rgba(49, 46, 129, 0.22)", border: "rgba(139, 92, 246, 0.76)", glow: "rgba(139, 92, 246, 0.22)", text: "#C4B5FD" },
  },
  {
    id: "money",
    title: "Money",
    icon: Wallet,
    description: "Income, stability, opportunities, and financial timing",
    defaultQuestion: "What is coming for me with money over the next three weeks?",
    colors: { bg: "rgba(20, 83, 45, 0.22)", border: "rgba(52, 211, 153, 0.74)", glow: "rgba(34, 197, 94, 0.22)", text: "#86EFAC" },
  },
  {
    id: "love",
    title: "Love",
    icon: Heart,
    description: "Relationships, romance, or emotional patterns",
    defaultQuestion: "What is coming for me in love over the next three weeks?",
    colors: { bg: "rgba(131, 24, 67, 0.18)", border: "rgba(251, 113, 133, 0.78)", glow: "rgba(244, 114, 182, 0.20)", text: "#FDA4AF" },
  },
  {
    id: "career",
    title: "Career",
    icon: Briefcase,
    description: "Work, recognition, direction, and next steps",
    defaultQuestion: "What is coming for me in my career over the next three weeks?",
    colors: { bg: "rgba(30, 58, 138, 0.22)", border: "rgba(147, 197, 253, 0.76)", glow: "rgba(59, 130, 246, 0.22)", text: "#93C5FD" },
  },
];
/** The context window's call to action, and an example of how specific to be, for each reading. */
const CTX_SUB = "Share what’s happening, or ask what you want to know.";
const CTX_FOOT = "A sentence or two is plenty.";
/** The readings that open the context window. What's Coming doesn't: it takes whatever the chart brings forward. */
type ContextArea = Exclude<AreaId, "other">;
const takesContext = (area: AreaId | null): area is ContextArea => area !== null && area !== "other";
const CTX_COPY: Record<ContextArea, { headline: string; example: string }> = {
  money: { headline: "Get specific about money", example: "I’m waiting on a client to pay me. When will it come through?" },
  love: { headline: "Get specific about love", example: "We’ve been dating three months and he’s gone quiet. Will I hear from him?" },
  career: { headline: "Get specific about your career", example: "I have a second interview coming up. How will it go?" },
};
// Slides 0–3 are the readings (What's Coming first); the mic is the last slide.
const SLIDE_COUNT = AREAS.length + 1;
const MIC_SLIDE = AREAS.length;

/* ── Vocabulary ────────────────────────────────────────────────────── */
// U+FE0E forces text presentation so iOS never swaps these for emoji.
const T = "\uFE0E";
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

/** Tonight's moon, drawn with the same pictures as the readings' Peak Days (public/reading/moon-00…35.webp: one for every
 *  10° of the cycle, 0 new, 18 full). Waning shadows fall on the right, as seen from the northern hemisphere. */
function TonightMoon({ illumination, waxing, size }: { illumination: number; waxing: boolean; size: number }) {
  const lit = Math.min(1, Math.max(0, illumination / 100));
  const half = (Math.acos(1 - 2 * lit) * 180) / Math.PI;   // 0 new … 180 full
  const picture = Math.round((waxing ? half : 360 - half) / 10) % 36;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/reading/moon-${String(picture).padStart(2, "0")}.webp`}
      alt=""
      width={size}
      height={size}
      draggable={false}
      style={{ display: "block", width: size, height: size, transform: "scale(1.03)", filter: `drop-shadow(0 0 ${Math.round(size * 0.2)}px rgba(255, 226, 214, ${(0.12 + 0.4 * lit).toFixed(2)}))` }}
    />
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
  onStartReading,
  onSkyState,
  onBlackout,
  localDay,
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
  const userStatus = propUserStatus ?? null;
  const [lockedFeaturePrompt, setLockedFeaturePrompt] = useState<LockedFeature | null>(null);
  const lockedFeatureAttemptsRef = useRef<Record<LockedFeature, number>>({ context: 0, voice: 0, guidance: 0 });

  /* ── Carousel (mic + readings) ── */
  const [slide, setSlide] = useState(0);
  const [prevSlide, setPrevSlide] = useState<number | null>(null);
  const [slideDir, setSlideDir] = useState(1);
  const [engaged, setEngaged] = useState({ prev: false, next: false });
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
  const [ambienceArea, setAmbienceArea] = useState<AreaId | null>(null);
  const [isCreatingReading, setIsCreatingReading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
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

  /* ── The context window (opened by the hold) ── */
  const [ctxArea, setCtxArea] = useState<AreaId | null>(null);   // the reading whose window is open
  const [directArea, setDirectArea] = useState<AreaId | null>(null);   // held to the end, no window: its button is the orb now
  const [ctxHeld, setCtxHeld] = useState(false);                 // open, but their finger is still on the button
  const [ctxClosing, setCtxClosing] = useState(false);           // settling back into the day
  const [ctxLeaving, setCtxLeaving] = useState(false);           // its button is becoming the preparing screen's orb
  const [ctxDrafts, setCtxDrafts] = useState<Partial<Record<AreaId, string>>>({});
  const [ctxWho, setCtxWho] = useState<Partial<Record<ContextArea, string>>>({});   // "single", "employed"…
  const ctxAreaRef = useRef<AreaId | null>(null);                // the same as ctxArea, readable inside a touch
  const ctxInputRef = useRef<HTMLTextAreaElement | null>(null);
  const ctxBeginRef = useRef<HTMLButtonElement | null>(null);
  const ctxCloseTimerRef = useRef<number | null>(null);
  const heroRestRef = useRef(0);                                 // the hero's own height, while the window is open or moving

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
  // Their saved microphone choice (read on the client, after the first render).
  const [micPref, setMicPref] = useState(false);
  useEffect(() => { setMicPref(readMicPref()); }, []);
  const micPrefRef = useRef(micPref);
  micPrefRef.current = micPref;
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

  // Make sure a fresh chart exists (lib/chartStore recalculates from the account's birth data if needed).
  useEffect(() => {
    let cancelled = false;
    void ensureFreshChart(() => { if (!cancelled) setChartStatus("recalculating"); }).then((result) => {
      if (cancelled) return;
      if (result === "no-chart") router.push("/chart-data");
      else setChartStatus(result === "ready" ? "ready" : "error");
    });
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
  const seenDayRef = useRef(localDay);
  useEffect(() => {
    if (localDay === undefined || localDay === seenDayRef.current) return;
    seenDayRef.current = localDay;
    newDayRef.current();
  }, [localDay]);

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
  const engage = useCallback((key: "prev" | "next", ms = ENGAGE_MS) => {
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
          // They said no: saved, so arriving on the slide stops asking (a press of the mic button still can).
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

  /** Sparkles gather round the hero's edge while they type, fed by keystrokes; none when they pause. */
  const startTypeSparkle = useCallback((colors: RGB[]) => {
    getVoiceTrail()?.orbit(() => boxIn(streamCanvasRef.current, heroRef.current, HERO_RADIUS), colors, VOICE_STREAM);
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
  }, [getVoiceTrail]);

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
    setVoiceNavigating(true);
    // Ask Anything access was checked before the question was asked (hasVoiceReadingAccess).
    void onStartReading?.(
      { topic: "ask-anything", area: "ask-anything", question: spokenQuestion, timeframeType: "month", timeframeValue: "next-45-days" },
      { route: "/reading/preparing?source=voice", checkCredits: false },
    );
  }, [onStartReading, vsReset]);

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
  const startAskHold = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);

    if (!hasVoiceReadingAccess) { handleLockedFeature("voice"); return; }
    if (isTranscribingAsk || sendingRef.current || voiceStageRef.current === "sent") return;

    // The microphone isn't open: their first press ever (this asks the phone, inside the tap), or it was closed
    // (back from the background, or Your Day reopened on this slide). Allowed → saved on this phone, so from now on
    // it opens by itself on arriving at the slide. They hold again to speak.
    const stream = liveMic();
    if (!stream) {
      if (micPermRef.current === "denied") return;   // the stage already shows "Allow it in Settings"
      void ensureMic().then((s) => {
        if (s) {
          saveMicPref(true);
          setMicPref(true);
          setAskError("Microphone on · hold to speak");
        }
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
    attachAnalyser, clearVsTimers, clearWords, ensureMic, handleLockedFeature, hasVoiceReadingAccess, isTranscribingAsk, liveMic,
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
    startTypeSparkle(streamColors());
  }, [hasVoiceReadingAccess, handleLockedFeature, clearVsTimers, clearWords, startTypeSparkle, streamColors]);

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
    setSelectedArea(null);
  }, [clearHoldTimers]);

  /* ── The context window ── */

  /** How tall the open window is: down to "Tap to reveal", or as far as the keyboard and its button allow. */
  const ctxHeight = useCallback((): number => {
    const root = rootRef.current, hero = heroRef.current;
    if (!root || !hero) return 0;
    const horo = root.querySelector<HTMLElement>(".dp-horo"), text = root.querySelector<HTMLElement>(".dp-horo-text");
    const reveal = horo && text ? horo.offsetTop + text.offsetTop + text.offsetHeight / 2 + CTX_PAST_REVEAL : root.clientHeight * 0.6;
    let keyboard = kbInset;
    if (!keyboard && window.matchMedia?.("(pointer: coarse)").matches) {
      // Not up yet (or put away): plan for the height it had last time, so the window doesn't jump when it arrives.
      try { keyboard = Number(window.localStorage.getItem(KEYBOARD_KEY)) || 0; } catch { /* storage unavailable */ }
      if (!keyboard) keyboard = Math.round(window.innerHeight * KEYBOARD_GUESS);
    }
    const bottom = Math.min(reveal, window.innerHeight - root.getBoundingClientRect().top - keyboard - CTX_BAR_ROOM);
    return Math.round(Math.max(150, bottom - hero.offsetTop));
  }, [kbInset]);

  // The hero grows with the hold, stays open, and settles back. It keeps its place in the page: a negative margin takes
  // back exactly what it grows by, so nothing under it moves. (Timings: .dp-today in app/globals.css.)
  useLayoutEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;
    const set = (h: number) => {
      hero.style.height = `${h}px`;
      hero.style.marginBottom = `${heroRestRef.current - h}px`;
    };
    if (takesContext(holdingArea) || ctxArea) {
      if (!heroRestRef.current) {
        heroRestRef.current = hero.offsetHeight;
        set(heroRestRef.current);
        void hero.offsetHeight;   // start from here, so the growth animates
      }
      set(ctxHeight());
    } else if (heroRestRef.current) {
      if (ctxClosing) set(heroRestRef.current);
      else {
        hero.style.height = "";
        hero.style.marginBottom = "";
        heroRestRef.current = 0;
      }
    }
  }, [holdingArea, ctxArea, ctxClosing, ctxHeight]);

  /** The writing box is as tall as its words (or, empty, as its example), up to the room there is. */
  const fitCtx = useCallback(() => {
    const el = ctxInputRef.current, box = el?.parentElement;
    if (!el || !box) return;
    const empty = !el.value;
    el.style.height = "auto";
    if (empty) el.value = el.placeholder;
    const h = el.scrollHeight;
    if (empty) el.value = "";
    el.style.height = `${Math.min(h, box.clientHeight || h)}px`;
  }, []);
  useEffect(() => {
    if (!ctxArea) return;
    fitCtx();
    const box = ctxInputRef.current?.parentElement;   // the window is still settling, or the keyboard changed size
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => fitCtx());
    ro.observe(box);
    return () => ro.disconnect();
  }, [ctxArea, fitCtx]);

  useEffect(() => {
    if (!takesContext(ctxArea)) return;
    const kept = loadReaderContext(ctxArea)?.status;
    setCtxWho((w) => ({ ...w, [ctxArea]: kept }));
  }, [ctxArea]);
  const pickWho = useCallback((area: ContextArea, id: string) => {
    triggerHaptic();
    const next = ctxWho[area] === id ? undefined : id;
    if (next) saveReaderContext(area, next); else clearReaderContext(area);
    setCtxWho((w) => ({ ...w, [area]: next }));
  }, [ctxWho]);

  /** Brings the keyboard up. Only works inside a touch, which is why it waits for them to lift their finger. */
  const focusCtx = useCallback(() => ctxInputRef.current?.focus({ preventScroll: true }), []);

  const openContext = useCallback((areaId: AreaId, held: boolean) => {
    clearHoldTimers();
    if (ctxCloseTimerRef.current) window.clearTimeout(ctxCloseTimerRef.current);
    ctxAreaRef.current = areaId;
    setHoldingArea(null);
    setSelectedArea(null);
    setCtxClosing(false);
    setSubmitError(null);
    setAmbienceArea(areaId);
    setCtxHeld(held);
    setCtxArea(areaId);
    triggerHaptic();
    router.prefetch("/reading/preparing");   // ready by the time the orb lands
  }, [clearHoldTimers, router]);

  /** Cancel, letting go early, or leaving the page: everything runs back into the day. What they wrote is kept. */
  const closeContext = useCallback(() => {
    ctxAreaRef.current = null;
    ctxInputRef.current?.blur();
    stopTyping();
    resetHoldVisuals();
    setCtxArea(null);
    setCtxHeld(false);
    setCtxLeaving(false);
    setCtxClosing(true);
    if (ctxCloseTimerRef.current) window.clearTimeout(ctxCloseTimerRef.current);
    ctxCloseTimerRef.current = window.setTimeout(() => setCtxClosing(false), CTX_CLOSE_MS + 350);
  }, [resetHoldVisuals, stopTyping]);
  useEffect(() => () => { if (ctxCloseTimerRef.current) window.clearTimeout(ctxCloseTimerRef.current); }, []);

  // "Skip Context" / "Begin Reading": the button becomes the preparing screen's orb while the credits are checked.
  // What's Coming has no window: its own reading button (`direct`) does the same at the end of the hold.
  const beginReading = useCallback(async (direct?: { areaId: AreaId; button: HTMLElement }) => {
    const areaId = direct?.areaId ?? ctxAreaRef.current, button = direct?.button ?? ctxBeginRef.current;
    if (!areaId || !button || sendingRef.current || !onStartReading) return;
    const words = direct ? "" : (ctxInputRef.current?.value ?? "").trim();
    const from = button.getBoundingClientRect();   // before the keyboard starts to go
    sendingRef.current = true;
    setIsCreatingReading(true);
    setSubmitError(null);
    triggerHaptic();
    trackTtq("AddToCart", { content_id: areaId });
    ctxInputRef.current?.blur();
    stopTyping();
    // Out of credits (as far as we know): checkout opens, so there's nothing to fly to.
    const canRead = !userStatus || userStatus.isSubscribed || userStatus.credits >= 1;
    const handoff = canRead
      ? startReadingHandoff({ from, label: direct ? "" : button.textContent ?? "", theme: READING_THEMES[areaId], reduceMotion: !!shouldReduceMotion })
      : null;
    if (direct) {
      clearHoldTimers();
      setHoldingArea(null);
      setSelectedArea(null);
      setDirectArea(areaId);
      setAmbienceArea(areaId);
      router.prefetch("/reading/preparing");
    } else setCtxLeaving(!!handoff);
    const topic = areaId === "love" ? "love" : areaId === "career" ? "career" : areaId === "money" ? "money" : "general";
    const result = await onStartReading(
      {
        topic,
        area: areaId,
        question: AREAS.find((a) => a.id === areaId)?.defaultQuestion || "What is coming for me in the next three weeks?",
        context: words || null,
        timeframeType: "month",
        timeframeValue: "next-45-days",
      },
      { until: handoff?.landed },
    );
    // "started": the reading (or Stripe) is opening; stay as we are. Checkout or an error: back to the window, words kept.
    if (result !== "started") {
      handoff?.cancel();
      setCtxLeaving(false);
      sendingRef.current = false;
      if (direct) { setDirectArea(null); resetHoldVisuals(); }
      if (typeof result === "object") setSubmitError(result.error);
    }
    setIsCreatingReading(false);
  }, [clearHoldTimers, onStartReading, resetHoldVisuals, router, shouldReduceMotion, stopTyping, userStatus]);

  const beginHold = useCallback((areaId: AreaId, button: HTMLElement) => {
    if (sendingRef.current || !canBeginRef.current) return;
    if (ctxCloseTimerRef.current) window.clearTimeout(ctxCloseTimerRef.current);
    setCtxClosing(false);
    setHoldingArea(areaId); // starts the one continuous fade (.focus-hold), and the hero growing
    triggerHaptic();
    holdTimersRef.current.push(
      window.setTimeout(() => triggerHaptic(), HOLD_STEP_MS),
      window.setTimeout(() => triggerHaptic(), HOLD_STEP_MS * 2),
      window.setTimeout(() => setAmbienceArea(areaId), HOLD_AMBIENCE_MS),
      window.setTimeout(() => {
        if (takesContext(areaId)) openContext(areaId, true);
        else void beginReading({ areaId, button });
      }, HOLD_TOTAL_MS),
    );
  }, [beginReading, openContext]);

  const voiceVisualActive = voiceJourneyActive || askHolding || isTranscribingAsk || voiceNavigating;
  const voiceVisualActiveRef = useRef(voiceVisualActive);
  voiceVisualActiveRef.current = voiceVisualActive;

  const handleTilePointerDown = (event: React.PointerEvent<HTMLButtonElement>, areaId: AreaId) => {
    if (sendingRef.current || ctxAreaRef.current || voiceVisualActiveRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pressStartRef.current = Date.now();
    clearHoldTimers();
    setSubmitError(null);
    setSelectedArea(areaId);
    trackTtq("ViewContent", { content_id: areaId, content_name: AREAS.find((a) => a.id === areaId)?.title });
    const button = event.currentTarget;
    armTimerRef.current = window.setTimeout(() => beginHold(areaId, button), HOLD_ARM_MS);
  };

  const handleTilePointerUp = (areaId: AreaId, cancelled = false) => {
    if (sendingRef.current) return;
    if (ctxAreaRef.current) { setCtxHeld(false); return; }   // let go after it opened: the keyboard rises (onRootUp)
    if (takesContext(holdingArea)) { closeContext(); return; }             // let go early: it all runs back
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

  // Keyboard: first press chooses the reading, second press opens its context window (or begins What’s Coming).
  const handleTileKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, areaId: AreaId) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (sendingRef.current || ctxAreaRef.current || !canBeginRef.current) return;
    if (selectedArea === areaId) {
      if (takesContext(areaId)) { openContext(areaId, false); window.setTimeout(focusCtx, 60); }
      else void beginReading({ areaId, button: event.currentTarget });
    }
    else setSelectedArea(areaId);
  };

  useEffect(() => () => clearHoldTimers(), [clearHoldTimers]);

  // While the window is open the keyboard stays: lifting their finger after the hold brings it up, and touching anywhere
  // but its buttons keeps it (or brings it back, if the phone's own bar put it away). iOS counts touchend as the touch.
  const onRootUp = (event: React.SyntheticEvent) => {
    if (!ctxAreaRef.current || sendingRef.current) return;
    if ((event.target as HTMLElement).closest?.(".ctx-bar, .ctx-who")) return;
    focusCtx();
  };

  // Going offscreen in the pager: turn the mic off and drop any hold that hasn't been sent.
  useEffect(() => {
    if (isActive) return;
    cancelAskHold();
    releaseMicStream();
    if (sendingRef.current) return;
    if (ctxAreaRef.current) closeContext();
    else resetHoldVisuals();
  }, [isActive, cancelAskHold, releaseMicStream, resetHoldVisuals, closeContext]);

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
  sparklePausedRef.current = sendingRef.current || voiceVisualActiveRef.current || !!holdingArea || !!ctxArea || !!directArea;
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
    if (sendingRef.current || ctxAreaRef.current || voiceVisualActiveRef.current || holdingArea) return;
    setPrevSlide(slide);
    setSlideDir(dir);
    const next = (slide + dir + SLIDE_COUNT) % SLIDE_COUNT;
    setSlide(next);
    launchTrail(dir, next === MIC_SLIDE ? MIC_TRAIL_HEX : AREAS[next].colors.text);
    setSubmitError(null);
    // The voice slide is the microphone's toggle: arriving switches it on. Asked for here, inside the tap, as the old
    // toggle did: iOS treats a request that comes straight from a tap differently from one made later on a timer.
    // (Leaving switches it off: see the voice-mode effects.) Once refused, arriving doesn't ask again.
    // Only once they've allowed it (saved on this phone): otherwise arriving never asks.
    if (next === MIC_SLIDE && hasVoiceReadingAccess && micPrefRef.current && micPermRef.current !== "denied") void ensureMic();
  }, [slide, holdingArea, launchTrail, hasVoiceReadingAccess, ensureMic]);

  /* ════════════════ Pager signals ════════════════ */

  // The pager dims the sky to black during a hold (stars stay), and brings in the aurora for voice.
  const focusActive = !!holdingArea || !!ctxArea || !!directArea;
  // The voice slide: on it (and Your Day on screen), the page fades to the hero's empty frame, the arrows and the mic, and the
  // pager brings in the aurora and steps the tab bar aside (<html data-astro-voice-mode>).
  const voiceMode = isActive && slide === MIC_SLIDE && natal.length > 0;
  voiceModeRef.current = voiceMode;
  // Voice: "holding" while the button is held, "on" while transcribing / opening.
  const skyVoice: SkyState["voice"] = askHolding ? "holding" : voiceJourneyActive || isTranscribingAsk || voiceNavigating ? "on" : null;
  useEffect(() => { onSkyState?.({ focus: focusActive, voice: skyVoice, voiceMode }); }, [onSkyState, focusActive, skyVoice, voiceMode]);
  useEffect(() => () => onSkyState?.(null), [onSkyState]);
  // The fade to black while a voice question opens. (A held reading goes by the orb instead: lib/readingHandoff.)
  useEffect(() => { onBlackout?.(voiceNavigating); }, [onBlackout, voiceNavigating]);
  useEffect(() => () => onBlackout?.(false), [onBlackout]);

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
      if (!e.persisted) return;
      if (ctxAreaRef.current) { sendingRef.current = false; closeContext(); }
      else if (sendingRef.current) { sendingRef.current = false; setDirectArea(null); resetHoldVisuals(); }
      if (voiceStageRef.current !== "sent" || askHoldingRef.current) return;
      setVoiceNavigating(false);
      setVoiceJourneyActive(false);
      vsReset();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [vsReset, closeContext, resetHoldVisuals]);

  // Typing: Cancel / Ask ride just above the keyboard. iOS doesn't shrink the page for the keyboard, so its height is read
  // from visualViewport.
  const typingAnywhere = voiceStage === "typing" || !!ctxArea;
  useEffect(() => {
    if (!typingAnywhere) { setKbInset(0); return; }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const h = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKbInset(h);
      if (h > 120) { try { window.localStorage.setItem(KEYBOARD_KEY, String(h)); } catch { /* storage unavailable */ } }
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); };
  }, [typingAnywhere]);
  useLayoutEffect(() => { if (voiceStage === "typing") fitDraft(); }, [voiceStage, fitDraft]);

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
      // Timings the stylesheet (app/globals.css, "Your Day") reads, so they stay in step with the code.
      "--hold-ms": `${HOLD_TOTAL_MS}ms`,
      "--close-ms": `${CTX_CLOSE_MS}ms`,
      "--reveal-ms": `${GUIDANCE_OPEN_MS - GUIDANCE_UNSEAL_MS}ms`,
    } as React.CSSProperties;
  }, [find, profColors, elementCounts]);
  useEffect(() => {
    sunRgbRef.current = rgbOf(colorsOf(find("Sun")?.sign)?.bar ?? FALLBACK.sun);
  }, [find]);

  // One short line above the button for anything the user needs to know.
  // (With the context window open, a problem shows in the window instead.)
  const note = ctxArea ? null :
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
  // The context window's words, for the reading on screen (What’s Coming and the mic slide have none).
  const slideArea = onMic ? null : AREAS[slide].id;
  const ctxAreaId: ContextArea = takesContext(slideArea) ? slideArea : "love";
  const ctxHasWords = !!ctxDrafts[ctxAreaId]?.trim() || !!ctxWho[ctxAreaId];   // either one is context

  /* ════════════════ Render ════════════════ */

  return (
    <div
      ref={rootRef}
      data-fill={HERO_FILL}
      data-glow={HERO_GLOW_STYLE}
      data-vs={voiceStage}
      className={`dp ${revealed ? "is-revealed" : ""} ${settled ? "is-settled" : ""} ${isPwa ? "is-pwa" : ""} ${focusActive ? "focus-hold" : ""} ${takesContext(holdingArea) ? "is-growing" : ""} ${(takesContext(holdingArea) || ctxArea) && !ctxLeaving ? "is-lining" : ""} ${takesContext(holdingArea ?? ctxArea ?? selectedArea) ? "has-ctx" : ""} ${ctxArea ? "ctx-open" : ""} ${ctxArea && !ctxHeld ? "is-writing" : ""} ${ctxClosing ? "ctx-closing" : ""} ${ctxLeaving ? "ctx-leaving" : ""} ${ambienceArea ? "ambience-on" : ""} ${voiceVisualActive ? "voice-on" : ""} ${voiceMode ? "voice-mode" : ""} ${askHolding ? "receiving" : ""}`}
      style={{ ...accentStyle, "--combo": comboHex } as React.CSSProperties}
      data-no-swipe={ctxArea ? "" : undefined}
      onPointerUp={onRootUp}
      onTouchEnd={onRootUp}
      onMouseDown={(e) => { if (ctxAreaRef.current && !(e.target as HTMLElement).closest?.("textarea")) e.preventDefault(); }}
    >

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

              {/* The context window: what the hero becomes when a reading button is held. */}
              <div className="ctx-stage" aria-hidden={!ctxArea}>
                <h2 className="dp-display ctx-head">{CTX_COPY[ctxAreaId].headline}</h2>
                <p className="ctx-sub">{CTX_SUB}</p>
                <div className="ctx-body">
                  <textarea
                    key={ctxAreaId}
                    ref={ctxInputRef}
                    rows={1}
                    defaultValue={ctxDrafts[ctxAreaId] ?? ""}
                    placeholder={`“${CTX_COPY[ctxAreaId].example}”`}
                    aria-label={CTX_COPY[ctxAreaId].headline}
                    maxLength={CTX_MAX_LENGTH}
                    tabIndex={ctxArea ? 0 : -1}
                    data-no-swipe
                    onFocus={() => startTypeSparkle([rgbOf(comboHex)])}
                    onBlur={stopTyping}
                    onInput={(e) => {
                      const words = e.currentTarget.value;
                      setCtxDrafts((d) => ({ ...d, [ctxAreaId]: words }));
                      fitCtx();
                      typeLevelRef.current = Math.min(1, typeLevelRef.current + TYPE_FEED);
                    }}
                    onKeyDown={(e) => { if (e.key === "Escape") closeContext(); }}
                  />
                </div>
                {/* Where they are in this part of life: one tap, kept for a month (lib/readerContext). Tapping it again takes it back. */}
                <div className="ctx-who" role="group" aria-label={CONTEXT_QUESTIONS[ctxAreaId]}>
                  {CONTEXT_OPTIONS[ctxAreaId].map((o) => (
                    <button key={o.id} type="button" tabIndex={ctxArea ? 0 : -1} aria-label={o.label} aria-pressed={ctxWho[ctxAreaId] === o.id} onClick={() => pickWho(ctxAreaId, o.id)}>{o.short ?? o.label}</button>
                  ))}
                </div>
                <p className="ctx-foot" role="status">{ctxArea && submitError ? submitError : CTX_FOOT}</p>
              </div>
            </div>
            {/* The line of colour that climbs the window as the button's own colour drains. */}
            <div className="ctx-line" aria-hidden="true"><i /></div>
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
                  <TonightMoon illumination={moonPhase.illuminationPercent} waxing={waxing} size={43} />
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
                    directArea === area.id ? "is-gone" : "",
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

            {/* The voice slide: a faint line under the mic button. */}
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

      {/* The context window's button, centred under it and just above the keyboard; Cancel sits quietly to its left. */}
      {portalReady && createPortal(
        <div
          className={`ctx-bar ${ctxArea && !ctxHeld && !ctxLeaving ? "is-on" : ""} ${ctxLeaving ? "is-gone" : ""}`}
          style={{ "--kb": `${kbInset}px`, "--combo": comboHex } as React.CSSProperties}
          aria-hidden={!ctxArea}
        >
          {/* preventDefault on press keeps the keyboard up until the tap lands. */}
          <button type="button" className="ctx-cancel" tabIndex={ctxArea ? 0 : -1}
            onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
            onClick={() => { if (!sendingRef.current) closeContext(); }}>Cancel</button>
          <button ref={ctxBeginRef} type="button" className={`ctx-begin ${ctxHasWords ? "" : "is-skip"}`} tabIndex={ctxArea ? 0 : -1}
            onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
            onClick={() => void beginReading()}>{ctxHasWords ? "Begin Reading" : "Skip Context"}</button>
        </div>,
        document.body,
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

    </div>
  );
}