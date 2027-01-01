// FILE: app/reading/preparing/page.tsx
"use client";

import React, { useEffect, useLayoutEffect, useState, useRef, Suspense } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useRouter, useSearchParams } from "next/navigation";
import { loadChart, loadIntake, saveReading, isChartFresh, isSkyFresh, refreshSky, readerTimeZone } from "@/lib/chartStore";
import type { ReadingPage } from "@/lib/chartStore";
import { isContextTopic, loadReaderContext } from "@/lib/readerContext";
import ReadingAmbience, { READING_THEMES, resolveThemeKey } from "@/app/components/ReadingAmbience";
import type { ThemeKey } from "@/app/components/ReadingAmbience";
import { claimReadingHandoff, hasReadingHandoff } from "@/lib/readingHandoff";

// Rotating line under the heading. Every line names a check the engine really
// runs for this reading (in roughly the order it happens) — never a step it skips.
// The asteroid line is swapped out when the chart has no asteroids to read (see loadingMessages).
const LOADING_MESSAGES = [
  "Mapping your natal chart — the exact sky you were born under, down to the degree and the house.",
  "Locating your profection year and Time Lord, the planet steering this chapter of your life.",
  "Measuring the next three weeks of transits against your chart, to the minute.",
  "Checking planetary stations — and which way each planet is turning.",
  "Cross-checking every date against your progressions, solar arcs, eclipses and Solar Return.",
  "Consulting the asteroids tied to your question, and timing each date by the Moon’s passage.",
  "Finding the strongest signal in your chart — the one development that matters most right now.",
  "Writing your reading in clear, personal language, so every insight lands.",
  "A second astrologer is reviewing every prediction against your chart.",
];
/** Shown last, only when they wrote or asked something: it is answered from the finished reading. */
const ANSWER_LINE = "Answering what you asked, from what your chart shows.";
const ASTEROID_LINE = 5;
const NO_ASTEROID_LINE = "Timing each date by the Moon’s passage through your chart.";
/**
 * The lines for this reading: the asteroids are only named when the chart has some (lib/reading/engine.ts,
 * readAsteroids), and the last line is only there when they wrote or asked something.
 */
function loadingMessages(): string[] {
  const lines = chartLines();
  try {
    const intake = loadIntake();
    if (intake?.context?.trim() || intake?.topic === "ask-anything") return [...lines, ANSWER_LINE];
  } catch { /* storage unavailable */ }
  return lines;
}
function chartLines(): string[] {
  try {
    const chart = loadChart()?.chartData as { tropical?: { planets?: Array<{ name: string }> } } | undefined;
    if (chart?.tropical?.planets?.some((p) => /^(ceres|pallas|juno|vesta)$/i.test(p.name))) return LOADING_MESSAGES;
  } catch { /* storage unavailable */ }
  return LOADING_MESSAGES.map((line, i) => (i === ASTEROID_LINE ? NO_ASTEROID_LINE : line));
}

// The reading takes at least MIN_PREPARE_MS on screen (the server spends that
// time on real checks). The lines are paced so the last one
// arrives a few seconds before the counter finishes.
const MIN_PREPARE_MS = 54_000;
const MAX_ESTIMATE_MS = 180_000;
/** The first time, before there is any history: written, checked by the second astrologer, and corrected. */
const FIRST_ESTIMATE_MS = 75_000;
/** Never quicker than this per line; a longer reading spreads its lines out (see the rotating line below). */
const MESSAGE_INTERVAL_MS = 6_000;
/** The finish: count the last stretch up to 100, then hold it so it's seen. */
const FINISH_STEP_MS = 90;
const FINISH_HOLD_MS = 900;

// refreshSky() and readerTimeZone() live in lib/chartStore (shared with Your Day's chart refresh).

function PreparingPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Arriving from Your Day's context window: its button has become this page's orb (lib/readingHandoff). The page
  // takes the orb over and its words fade in around it, instead of the usual fade in from black.
  const [fromOrb] = useState(hasReadingHandoff);
  const [orbHere, setOrbHere] = useState(!fromOrb);
  const orbRef = useRef<HTMLDivElement | null>(null);
  const [messages] = useState(loadingMessages);
  const [messageIndex, setMessageIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [hasEntered, setHasEntered] = useState(false);
  const [themeKey, setThemeKey] = useState<ThemeKey>(() => {
    if (!fromOrb) return "default";
    try { return resolveThemeKey(loadIntake()); } catch { return "default"; }
  });
  const [estimatedDuration, setEstimatedDuration] = useState<number>(FIRST_ESTIMATE_MS);
  const [isFinishing, setIsFinishing] = useState(false);
  const finishingRef = useRef(false);
  const hasStarted = useRef(false);
  const shouldReduceMotion = useReducedMotion();
  const theme = READING_THEMES[themeKey];
  const stars = React.useMemo(
    () =>
      Array.from({ length: 28 }).map((_, i) => {
        const left = `${(i * 37) % 100}%`;
        const top = `${(i * 19 + 13) % 100}%`;
        const size = i % 7 === 0 ? 2 : 1;
        const opacity = i % 5 === 0 ? 0.72 : 0.34;
        const delay = (i * 0.37) % 4;
        return { left, top, size, opacity, delay, id: i };
      }),
    []
  );

  // ── 0. Pick the theme, then fade in from the intake screen's black ──
  useEffect(() => {
    try {
      setThemeKey(resolveThemeKey(loadIntake()));
    } catch {
      // Keep the default theme
    }
    const frame = window.requestAnimationFrame(() => setHasEntered(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    if (!fromOrb || !orbRef.current) return;
    let gone = false;
    void claimReadingHandoff(orbRef.current).then(() => { if (!gone) setOrbHere(true); });
    return () => { gone = true; };
  }, [fromOrb]);
  /** Around the orb, each part rises in after the last. */
  const arrive = (i: number) =>
    fromOrb && !shouldReduceMotion
      ? { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.7, delay: 0.05 + i * 0.11, ease: [0.22, 1, 0.36, 1] as const } }
      : {};

  // ── 1. Load rolling average duration on mount ──
  useEffect(() => {
    try {
      const historyJson = localStorage.getItem("reading_speed_history");
      if (historyJson) {
        const history: number[] = JSON.parse(historyJson);
        if (history.length > 0) {
          const avg = history.reduce((a, b) => a + b, 0) / history.length;
          // Never shorter than the minimum hold, never longer than three minutes.
          setEstimatedDuration(Math.min(Math.max(avg, MIN_PREPARE_MS), MAX_ESTIMATE_MS));
        }
      }
    } catch {
      // Fallback to default
    }
  }, []);

  // ── 2. Smooth progress runner ──
  useEffect(() => {
    const startTime = Date.now();
    const progressInterval = setInterval(() => {
      if (finishingRef.current) return; // the finish count-up owns the number now
      const elapsed = Date.now() - startTime;
      const percentage = Math.min(Math.floor((elapsed / estimatedDuration) * 95), 95);
      setProgress(percentage);
    }, 250);

    return () => clearInterval(progressInterval);
  }, [estimatedDuration]);

  // ── 3. Rotating line under the heading ──
  useEffect(() => {
    const interval = setInterval(() => {
      setMessageIndex((prev) =>
        prev < messages.length - 1 ? prev + 1 : prev
      );
    }, Math.max(MESSAGE_INTERVAL_MS, (estimatedDuration * 0.9) / messages.length));

    return () => clearInterval(interval);
  }, [messages, estimatedDuration]);

  // ── 4. Handle payment cancellation ──
  useEffect(() => {
    const paymentStatus = searchParams.get("payment");
    if (paymentStatus === "cancelled") {
      router.replace("/reading/intake");
      return;
    }

    if (searchParams.get("payment")) {
      window.history.replaceState({}, "", "/reading/preparing");
    }
  }, [searchParams, router]);

  // ── 5. Generate reading with timing tracking ──
  useEffect(() => {
    if (hasStarted.current) return;

    const paymentStatus = searchParams.get("payment");
    if (paymentStatus === "cancelled") return;

    hasStarted.current = true;

    async function generateReading() {
      const startTime = Date.now();

      try {
        let chart = loadChart();
        const intake = loadIntake();

        if (!chart || !isChartFresh()) {
          router.push("/chart-data");
          return;
        }

        if (!intake) {
          router.push("/reading/intake");
          return;
        }

        // Keep time-sensitive chart layers fresh for BOTH regular readings and Ask Anything.
        // Also refresh when the stored dates were computed for another time zone
        // (or before the calculator recorded one), so every date is the reader's day.
        const datesZone = (chart.chartData as { readerTimeZone?: string } | undefined)?.readerTimeZone;
        if (!isSkyFresh() || datesZone !== readerTimeZone()) {
          chart = await refreshSky(chart);
        }

        // All reading topics, including Ask Anything, use the shared reading engine.
        // getTopic("ask-anything") resolves to the open-context Ask Anything config.
        const response = await fetch("/api/readings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            // ── USER QUESTION ──
            topic: intake.topic,
            question: intake.question,
            timeframeType: intake.timeframeType,
            timeframeValue: intake.timeframeValue,
            // What they wrote in Your Day's context window (optional). The handler reads it as `note`: the reading
            // answers it first, then writes each day around it. (It used to be sent as `context`, which nothing read.)
            note: intake.context ?? null,
            // "Single", "Married", "Job hunting"… picked in the same window, so every prediction is written for their real life.
            situation: isContextTopic(intake.topic) ? loadReaderContext(intake.topic)?.status ?? null : null,

            // ── READER'S TIME ZONE: so "today" is their today, not the server's ──
            timeZone: readerTimeZone(),

            // ── BIRTH DATA ──
            birthDate: chart.birthDate,
            birthTime: chart.birthTime,
            birthPlace: chart.birthPlace,

            // ── CORE CHART ──
            tropical: chart.chartData.tropical,
            sidereal: chart.chartData.sidereal,

            // ── CURRENT SKY ──
            transits: chart.chartData.transits,
            transitAspects: chart.chartData.transitAspects,

            // ── PRIMARY PREDICTIVE TECHNIQUES ──
            profection: chart.chartData.profection,
            progressions: chart.chartData.progressions,
            solarArcs: chart.chartData.solarArcs,
            upcomingTrigger: chart.chartData.upcomingTrigger,
            planetaryStations: chart.chartData.planetaryStations,
            solarReturn: chart.chartData.solarReturn,

            // ── SHORT-TERM / SUPPORTING DATA ──
            moonPhase: chart.chartData.moonPhase,
            extendedPoints: chart.chartData.extendedPoints,

            // ── ADVANCED CALCULATIONS ──
            houseRulers: chart.chartData.houseRulers,
            mutualReceptions: chart.chartData.mutualReceptions,
            essentialDignities: chart.chartData.essentialDignities,
            synodicCycles: chart.chartData.synodicCycles,
            midpoints: chart.chartData.midpoints,
            lunarReturn: chart.chartData.lunarReturn,
            eclipseActivations: chart.chartData.eclipseActivations,
            transitsToAngles: chart.chartData.transitsToAngles,
            dispositorTree: chart.chartData.dispositorTree,

            // ── WHERE THEY LIVE NOW: their Rising, Midheaven and houses there (only when they've moved) ──
            relocated: (chart.chartData as { relocated?: unknown }).relocated ?? null,
          }),
        });

        // (The server keeps the line open with spaces while it writes; JSON ignores them.)
        const data = await response.json();

        if (!response.ok || !data.reading) {
          if (response.status === 403) {
            router.replace("/reading/intake?openCredits=1");
            return;
          }
          throw new Error(data.error ?? "Failed to generate reading.");
        }

        // ── 6. Hold to the minimum, then record the duration ──
        // A reading that comes back early waits out the rest of MIN_PREPARE_MS
        // (the progress keeps moving), so the reveal lands at a steady pace.
        // Never for a crisis-support response: that goes straight through.
        const isSupport = data.reading.isSafeResponse === true;
        const remaining = MIN_PREPARE_MS - (Date.now() - startTime);
        if (!isSupport && remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
        const actualDuration = Date.now() - startTime;
        try {
          const historyJson = localStorage.getItem("reading_speed_history");
          const history: number[] = historyJson ? JSON.parse(historyJson) : [];
          const updatedHistory = [...history, actualDuration].slice(-3); // Keep last 3
          localStorage.setItem("reading_speed_history", JSON.stringify(updatedHistory));
        } catch {
          // Ignore storage errors
        }

        // isSafeResponse keeps crisis replies on the plain support screen (no survey, no paywall);
        // careNote is the quiet support line shown under the reading.
        saveReading({
          id: data.reading.id,
          pages: data.reading.pages as ReadingPage[],
          topic: intake.topic,
          question: intake.question,
          generatedAt: new Date().toISOString(),
          isSafeResponse: data.reading.isSafeResponse === true,
          careNote: typeof data.reading.careNote === "string" ? data.reading.careNote : null,
        } as Parameters<typeof saveReading>[0]);

        // The finish: count up to 100 from wherever the counter is, hold 100 so
        // it is actually seen, then ease out to the reading.
        finishingRef.current = true;
        setIsFinishing(true);
        await new Promise<void>((resolve) => {
          if (shouldReduceMotion) {
            setProgress(100);
            resolve();
            return;
          }
          const tick = setInterval(() => {
            setProgress((p) => {
              const next = Math.min(100, p + 1);
              if (next >= 100) {
                clearInterval(tick);
                resolve();
              }
              return next;
            });
          }, FINISH_STEP_MS);
        });
        await new Promise((resolve) => setTimeout(resolve, shouldReduceMotion ? 200 : FINISH_HOLD_MS));

        setIsFadingOut(true);
        setTimeout(() => {
          router.replace("/reading/results");
        }, shouldReduceMotion ? 160 : 1200);

      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Something went wrong. Please try again."
        );
      }
    }

    generateReading();
  }, [router, searchParams, shouldReduceMotion]);

  return (
    <div
      className="prep relative h-screen bg-[#050816] text-slate-100 flex items-center justify-center overflow-hidden"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        touchAction: "manipulation",
        WebkitOverflowScrolling: "touch",
        "--c": `rgb(${theme.c})`,
        "--l": `rgb(${theme.l})`,
      } as React.CSSProperties}
    >
      <style jsx>{`
        /* Typefaces come from layout.tsx (same as the intake screen). */
        .prep {
          --display: var(--font-display), "Cormorant Garamond", Georgia, serif;
          --caps: var(--font-caps), Cinzel, Georgia, serif;
        }

        .wash {
          position: absolute;
          inset: 0;
          background:
            radial-gradient(circle at 50% 18%, color-mix(in srgb, var(--c) 12%, transparent), transparent 34%),
            radial-gradient(circle at 85% 82%, color-mix(in srgb, var(--l) 7%, transparent), transparent 28%),
            linear-gradient(180deg, #061120 0%, #050816 44%, #040611 100%);
        }

        .eyebrow {
          margin: 0 0 14px;
          font-family: var(--caps);
          font-size: 10.5px;
          font-weight: 500;
          letter-spacing: 0.28em;
          text-transform: uppercase;
          color: color-mix(in srgb, var(--l) 85%, transparent);
        }
        .title {
          margin: 0;
          font-family: var(--display);
          font-size: 34px;
          font-weight: 400;
          line-height: 1.1;
          letter-spacing: 0.005em;
          color: #fff;
        }
        .rotator {
          margin: 14px auto 0;
          max-width: 22rem;
          min-height: 69px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .rotator-line {
          margin: 0;
          font-size: 13.5px;
          font-weight: 300;
          line-height: 23px;
          letter-spacing: 0.01em;
          color: #94a3b8;
        }
        .orb-number {
          font-family: var(--display);
          font-size: 52px;
          font-weight: 300;
          line-height: 1;
          font-variant-numeric: lining-nums tabular-nums;
          color: #fff;
        }

        /* Ask Anything: the mic button's orbiting gold/pearl edge + breathing aura */
        @property --voice-angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
        @keyframes voiceOrbit { to { --voice-angle: 360deg; } }
        @keyframes voiceBreathe { 0%, 100% { opacity: 0.28; } 50% { opacity: 0.46; } }
        .gold-ring,
        .gold-aura {
          position: absolute;
          border-radius: 9999px;
          pointer-events: none;
          background: conic-gradient(
            from var(--voice-angle),
            rgba(255,255,255,0.94),
            rgba(255,255,255,0.6) 54deg,
            rgba(218,183,104,0.88) 112deg,
            rgba(255,239,195,0.82) 172deg,
            rgba(255,255,255,0.96) 226deg,
            rgba(193,151,67,0.86) 296deg,
            rgba(255,255,255,0.94)
          );
          animation: voiceOrbit 8s linear infinite;
        }
        .gold-ring {
          inset: -14px;
          padding: 1.25px;
          opacity: 0.9;
          -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
          -webkit-mask-composite: xor;
          mask-composite: exclude;
          filter: drop-shadow(0 0 6px rgba(218,183,104,0.4));
        }
        .gold-aura {
          inset: -22px;
          filter: blur(18px);
          animation: voiceOrbit 8s linear infinite, voiceBreathe 4.5s ease-in-out infinite;
        }

        .card-tag {
          margin: 12px 0 0;
          font-family: var(--display);
          font-size: 18px;
          line-height: 22px;
          color: #fff;
        }
        .card-enjoy {
          margin: 2px 0 0;
          font-size: 11.5px;
          color: color-mix(in srgb, var(--l) 80%, transparent);
        }

        .err-title {
          font-family: var(--display);
          font-size: 28px;
          font-weight: 400;
          line-height: 1.15;
        }

        @media (prefers-reduced-motion: reduce) {
          .gold-ring, .gold-aura { animation: none; }
          .gold-aura { opacity: 0.36; }
        }
      `}</style>

      <div className="pointer-events-none absolute inset-0">
        <div className="wash" />

        <motion.div
          className="absolute left-1/2 top-[42%] h-[24rem] w-[24rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
          animate={
            shouldReduceMotion
              ? undefined
              : { opacity: [0.14, 0.26, 0.14], scale: [1, 1.05, 1] }
          }
          transition={
            shouldReduceMotion
              ? undefined
              : { duration: 8, repeat: Infinity, ease: "easeInOut" }
          }
          style={{
            background: `radial-gradient(circle, rgba(${theme.c},0.28), transparent 70%)`,
          }}
        />

        {stars.map((star) => (
          <motion.span
            key={star.id}
            className="absolute rounded-full bg-white"
            style={{
              left: star.left,
              top: star.top,
              width: star.size,
              height: star.size,
              opacity: star.opacity,
            }}
            animate={
              shouldReduceMotion
                ? undefined
                : {
                    opacity: [star.opacity * 0.4, Math.min(1, star.opacity * 1.6), star.opacity * 0.4],
                    scale: [1, 1.6, 1],
                  }
            }
            transition={
              shouldReduceMotion
                ? undefined
                : {
                    duration: 2.6 + (star.id % 5) * 0.6,
                    repeat: Infinity,
                    ease: "easeInOut",
                    delay: star.delay,
                  }
            }
          />
        ))}

        {/* Themed symbols — shared with the intake screen's press-and-hold */}
        <ReadingAmbience themeKey={themeKey} visible={!fromOrb || hasEntered} />
      </div>

      <div className="relative z-10 mx-auto w-full max-w-md px-6 text-center">
        <AnimatePresence mode="wait">
          {error ? (
            <motion.div
              key="error"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-rose-300/20 bg-rose-500/10">
                <span className="text-2xl">✕</span>
              </div>
              <div className="space-y-2">
                <h1 className="err-title text-white">
                  Something interrupted the reading
                </h1>
                <p className="text-sm leading-6 text-slate-400">
                  {error}
                </p>
              </div>
              <button
                onClick={() => router.push("/reading/intake")}
                className="h-12 w-full rounded-2xl text-sm font-medium text-slate-950 transition hover:brightness-110"
                style={{ backgroundColor: `rgb(${theme.l})` }}
              >
                Try again
              </button>
            </motion.div>
          ) : (
            <motion.div
              key="loading"
              initial={fromOrb ? false : { opacity: 0, y: 18 }}
              animate={
                isFadingOut
                  ? { opacity: 0, y: -6, scale: 0.98 }
                  : { opacity: 1, y: 0, scale: 1 }
              }
              transition={
                isFadingOut
                  ? { duration: shouldReduceMotion ? 0.1 : 0.6, ease: [0.4, 0, 0.2, 1] }
                  : { duration: 0.6, delay: shouldReduceMotion ? 0 : 0.15 }
              }
              className="flex flex-col items-center"
            >
              {/* Eyebrow + heading + rotating line */}
              <motion.div {...arrive(0)}><p className="eyebrow">AstroProXL · {theme.label}</p></motion.div>
              <motion.div {...arrive(1)}><h1 className="title">Calculating Your Reading</h1></motion.div>
              <motion.div {...arrive(2)}><div className="rotator" aria-live="polite">
                <AnimatePresence mode="wait">
                  <motion.p
                    key={messageIndex}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.4 }}
                    className="rotator-line"
                  >
                    {messages[messageIndex]}
                  </motion.p>
                </AnimatePresence>
              </div></motion.div>

              {/* Orb with live number */}
              <div ref={orbRef} className="relative mx-auto my-14 h-36 w-36" style={orbHere ? undefined : { visibility: "hidden" }}>
                {themeKey === "ask" && (
                  <>
                    <span className="gold-aura" aria-hidden="true" />
                    <span className="gold-ring" aria-hidden="true" />
                  </>
                )}
                <motion.div
                  className="absolute inset-0 rounded-full"
                  style={{ backgroundColor: `rgba(${theme.c},0.2)` }}
                  animate={{ scale: [1, 1.12, 1] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                />
                <motion.div
                  className="absolute inset-[0.85rem] rounded-full"
                  style={{ backgroundColor: `rgba(${theme.c},0.3)` }}
                  animate={{ scale: [1, 1.12, 1] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut", delay: 0.3 }}
                />
                <motion.div
                  className="absolute inset-[1.7rem] rounded-full"
                  style={{ backgroundColor: `rgba(${theme.l},0.4)` }}
                  animate={{ scale: [1, 1.12, 1] }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut", delay: 0.6 }}
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="orb-number">
                    {progress < 95 || isFinishing ? progress : "…"}
                  </span>
                </div>
              </div>

              {/* Info card */}
              <motion.div {...arrive(3)} className="w-full rounded-[20px] border border-white/10 bg-white/[0.03] px-5 py-4">
                <p className="text-xs font-light leading-[22px] tracking-[0.01em] text-slate-400">
                  Most readings are general, copy-and-paste, and basic.{" "}
                  <span className="text-slate-200">AstroProXL is deeply personal.</span>{" "}
                  It reads your chart from every major angle and merges it with the
                  current transits to deliver calculated predictions.
                </p>
                <p className="card-tag">
                  The Astrology Engine, in your <em>pocket</em>.
                </p>
                <p className="card-enjoy">Please enjoy your reading!</p>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Black layer: fades out on arrival (matching the intake's fade to black; not when the orb brought us here),
          and back in once the reading is ready, a beat after the content eases out. */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[100] bg-black"
        initial={{ opacity: fromOrb ? 0 : 1 }}
        animate={{ opacity: isFadingOut || (!hasEntered && !fromOrb) ? 1 : 0 }}
        transition={
          isFadingOut
            ? { duration: shouldReduceMotion ? 0.14 : 1.0, delay: shouldReduceMotion ? 0 : 0.15, ease: [0.65, 0, 0.35, 1] }
            : { duration: shouldReduceMotion ? 0.12 : 0.7, ease: [0.22, 1, 0.36, 1] }
        }
      />
    </div>
  );
}

export default function PreparingPage() {
  return (
    // Plain black so the handoff from the intake's fade-to-black stays seamless.
    <Suspense fallback={<div className="h-screen bg-black" />}>
      <PreparingPageInner />
    </Suspense>
  );
}