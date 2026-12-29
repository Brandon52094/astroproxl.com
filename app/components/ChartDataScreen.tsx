"use client";

import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useRouter, useSearchParams } from "next/navigation";

import type { ChartCalculateResponse } from "@/app/api/chart-calculate/route";
import { loadSky, type Sky } from "@/lib/chart/sky";
import { loadChart, saveChart } from "@/lib/chartStore";
import { dawnOver, dusk, GLOW_MASK, GLOW_SIZE } from "@/lib/firstLight";

type Step = "birthday" | "time" | "location" | "terms";

type ResolvedPlace = {
  label: string;
  lat: number;
  lon: number;
  timezone: string;
};

declare global {
  interface Window {
    ttq?: {
      track: (event: string, params?: Record<string, unknown>) => void;
    };
  }
}

const STEPS: Step[] = ["birthday", "time", "location", "terms"];

function normalizeBirthDate(raw: string): string {
  const s = raw.trim();
  const digits = s.replace(/[-/.\s]/g, "");

  if (/^\d{8}$/.test(digits)) {
    const firstFour = Number(digits.slice(0, 4));

    if (firstFour >= 1900 && firstFour <= 2099) {
      return `${digits.slice(4, 6)}/${digits.slice(6, 8)}/${digits.slice(0, 4)}`;
    }

    return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
  }

  const mdy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (mdy) {
    return `${mdy[1].padStart(2, "0")}/${mdy[2].padStart(2, "0")}/${mdy[3]}`;
  }

  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    return `${iso[2].padStart(2, "0")}/${iso[3].padStart(2, "0")}/${iso[1]}`;
  }

  if (/^\d{6}$/.test(digits)) {
    const yy = Number(digits.slice(4, 6));
    const year = yy > 30 ? `19${digits.slice(4, 6)}` : `20${digits.slice(4, 6)}`;
    return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${year}`;
  }

  return s;
}

function birthDateLooksValid(raw: string): boolean {
  const normalized = normalizeBirthDate(raw);
  const match = normalized.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return false;

  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);

  if (year < 1900 || year > new Date().getFullYear()) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/* ── The two lines they fill in ──────────────────────────────────────
   MM / DD / YYYY and HH : MM AM / PM stay on the page; each number takes the place of a letter.
   State holds only the numbers: "09101994", "0640". */
const digitsOf = (v: string) => v.replace(/\D/g, "");
/** A 9 can only be September, a 4 can only be the 4th: fill in the zero for them. */
function tidyDate(d: string): string {
  if (d[0] > "1") d = "0" + d;
  if (d.length > 2 && d[2] > "3") d = d.slice(0, 2) + "0" + d.slice(2);
  return d.slice(0, 8);
}
function tidyTime(d: string): string {
  if (d[0] > "1") d = "0" + d;
  if (Number(d.slice(0, 2)) > 12) d = "0" + d;
  if (d.slice(0, 2) === "00") d = "0";
  return d[2] > "5" ? d.slice(0, 2) : d.slice(0, 4);
}
/** Three numbers can only be one thing: 1 00 is 1:00. */
function wholeTime(d: string): string {
  return d.length === 3 && d[1] <= "5" ? "0" + d : d;
}
type Half = "" | "AM" | "PM";
/** "6:40 AM" as saved → the numbers and the half of the day. */
function readTime(saved: string): { digits: string; half: Half } {
  const m = saved.trim().match(/^(\d{1,2}):(\d{2})\s*([ap])?/i);
  if (!m) return { digits: "", half: "" };
  let h = Number(m[1]), half: Half = m[3] ? (/p/i.test(m[3]) ? "PM" : "AM") : "";
  if (!half) { half = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; }
  return h < 1 || h > 12 ? { digits: "", half: "" } : { digits: String(h).padStart(2, "0") + m[2], half };
}

/* ── Their colour ────────────────────────────────────────────────────
   One for each sign, in the family of its element: fire warm, earth green, air sky, water deep. INK is for the numbers,
   LIGHT (clearer) for the glow behind them. */
const INK = ["#DB4A38", "#2F9E6E", "#38A3C7", "#4A79B8", "#DD9112", "#5FA44E", "#7E8FE3", "#8A3F86", "#CF6A1E", "#2E7460", "#2F86D6", "#6E62CC"];
const LIGHT = ["#FF5A45", "#35C98A", "#35BFEF", "#4A8DF0", "#FFB01F", "#7BD15F", "#8796FF", "#C04FC4", "#FF8A2B", "#2FAF8E", "#2E9BFF", "#7F6CFF"];
/** Where the colour shows: "glow" = behind black numbers, "numbers" = only the numbers, "both". */
const COLOR_IN = "both" as "glow" | "numbers" | "both";

/** The Sun's sign that day, from the real sky; the usual dates until the sky has loaded. */
function sunSign(sky: Sky | null, month: number, day: number, year: number): number {
  if (sky) {
    const at = Math.max(sky.min, Math.min(sky.max, Date.UTC(year, month - 1, day, 12)));
    return Math.floor(sky.lon("Sun", at) / 30) % 12;
  }
  const starts = [20, 19, 21, 20, 21, 21, 23, 23, 23, 23, 22, 22];
  return (month + 8 + (day >= starts[month - 1] ? 1 : 0)) % 12;
}
/** The month leaves two signs open; the day settles it; the year checks it against the real sky. */
function signsFor(sky: Sky | null, d: string): [number, number] | null {
  const month = Number(d.slice(0, 2)), day = Number(d.slice(2, 4));
  if (d.length < 2 || month < 1 || month > 12) return null;
  if (d.length < 4 || day < 1 || day > 31) return [sunSign(sky, month, 3, 2000), sunSign(sky, month, 28, 2000)];
  const sign = sunSign(sky, month, day, d.length === 8 ? Number(d.slice(4)) : 2000);
  return [sign, sign];
}
function mix(a: string, b: string, t: number): string {
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), x = rgb(a), y = rgb(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join()})`;
}

/** One line to fill in: the letters, the numbers over them, and a caret, on top of an invisible box that takes the typing. */
function FillIn({ mask, slots, digits, half, onChange, onHalf, onEnter, label, ink, children }: {
  mask: string; slots: number[]; digits: string; half?: Half; onChange: (raw: string, removing: boolean) => void; onHalf?: (half: Half) => void;
  onEnter: (event: React.KeyboardEvent<HTMLInputElement>) => void; label: string; ink: (slot: number) => string | undefined; children?: React.ReactNode;
}) {
  const [on, setOn] = useState(false);
  const input = useRef<HTMLInputElement>(null), line = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<Record<string, number>>({});
  // Measured once in the page's own font, so each letter can hand its place to a number smoothly.
  useLayoutEffect(() => {
    const measure = () => {
      const el = line.current, x = document.createElement("canvas").getContext("2d");
      if (!el || !x) return;
      const c = getComputedStyle(el), size = parseFloat(c.fontSize), track = parseFloat(c.letterSpacing) || 0, next: Record<string, number> = {};
      x.font = `${c.fontWeight} ${size}px ${c.fontFamily}`;
      for (const ch of new Set(mask + "0")) next[ch] = (x.measureText(ch).width + track) / size;
      setWide(next);
    };
    measure();
    let gone = false;
    void document.fonts?.ready.then(() => { if (!gone) measure(); });
    return () => { gone = true; };
  }, [mask]);
  const toEnd = () => { const n = input.current?.value.length ?? 0; input.current?.setSelectionRange(n, n); };
  const filled = digits.length, last = slots[slots.length - 1];

  return (
    <div ref={line} className="cd-fill">
      <div aria-hidden="true">
        {[...mask].map((ch, k) => {
          const d = slots.indexOf(k);
          const before = slots.filter((s) => s < k).length;
          const done = d >= 0 ? d < filled : filled >= before && before > 0;
          const show = d >= 0 && done ? digits[d] : ch, w = wide[/\d/.test(show) ? "0" : ch];
          const caret = on && (filled < slots.length ? k === slots[filled] : k === last);
          return (
            <span key={k} className={(done ? "is-in" : "") + (caret ? (filled < slots.length ? " cur" : " cur end") : "")}
              style={{ width: w ? `${w}em` : undefined, color: done ? ink(k) : undefined }}>{show}</span>
          );
        })}
      </div>
      <input ref={input} autoFocus type="text" inputMode="numeric" autoComplete="off" value={digits} aria-label={label}
        onChange={(event) => {
          const raw = event.target.value, letter = raw.match(/[ap]/i);
          if (letter && onHalf) onHalf(letter[0].toLowerCase() === "a" ? "AM" : "PM");
          if (raw !== digits) onChange(raw, raw.length < digits.length);
        }}
        onKeyDown={onEnter} onSelect={toEnd} onClick={toEnd} onFocus={() => setOn(true)} onBlur={() => setOn(false)} />
      {children}
      {half !== undefined && <span className="sr-only" role="status">{half}</span>}
    </div>
  );
}

function ChartDataScreenContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const shouldReduceMotion = useReducedMotion();

  const [step, setStep] = useState<Step>("birthday");
  // The numbers they've typed: "09101994" and "0640", with AM or PM beside it.
  const [dateDigits, setDateDigits] = useState("");
  const [timeDigits, setTimeDigits] = useState("");
  const [half, setHalf] = useState<Half>("");
  const [reopened, setReopened] = useState(false);   // tapped their AM/PM again: show both
  const birthDate = dateDigits;
  const birthTime = timeDigits.length === 4 && half ? `${Number(timeDigits.slice(0, 2))}:${timeDigits.slice(2)} ${half}` : "";
  const [birthPlace, setBirthPlace] = useState("");
  const [resolvedPlace, setResolvedPlace] = useState<ResolvedPlace | null>(null);

  const [currentPlace, setCurrentPlace] = useState("");
  const [resolvedCurrentPlace, setResolvedCurrentPlace] = useState<ResolvedPlace | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sky, setSky] = useState<Sky | null>(null);
  const [ready, setReady] = useState(false);
  const glowRef = useRef<HTMLElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // The daylight that brought them here from sign-in lets go, and the page fades in.
  useEffect(() => {
    const came = dawnOver();
    const id = window.setTimeout(() => setReady(true), came ? 120 : 0);
    void loadSky().then(setSky).catch(() => { /* the usual dates are close enough */ });
    return () => window.clearTimeout(id);
  }, []);

  // While the keyboard is up, centre the question in the space above it so Continue is never covered.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const el = boxRef.current;
      if (!el) return;
      const up = vv.scale < 1.05 && window.innerHeight - vv.height > 120;
      el.style.top = up ? `${vv.offsetTop}px` : "";
      el.style.height = up ? `${vv.height}px` : "";
      el.classList.toggle("is-up", up);
    };
    fit();
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);

  const stepIndex = STEPS.indexOf(step);

  useEffect(() => {
    const saved = loadChart();
    if (!saved) return;

    if (birthDateLooksValid(saved.birthDate ?? "")) setDateDigits(digitsOf(normalizeBirthDate(saved.birthDate ?? "")));
    const time = readTime(saved.birthTime ?? "");
    setTimeDigits(time.digits);
    setHalf(time.half);
    setBirthPlace(saved.birthPlace ?? "");

    if (saved.birthPlace) {
      setResolvedPlace({
        label: saved.birthPlace,
        lat: saved.lat,
        lon: saved.lng,
        timezone: saved.timezone,
      });
    }

    if (saved.currentPlace) {
      setCurrentPlace(saved.currentPlace);
    }

    if (
      typeof saved.currentLat === "number" &&
      typeof saved.currentLng === "number"
    ) {
      setResolvedCurrentPlace({
        label: saved.currentPlace ?? "",
        lat: saved.currentLat,
        lon: saved.currentLng,
        timezone: saved.currentTimezone ?? "",
      });
    }

    // A recalc intentionally begins from the first detail so the user can edit it.
    if (searchParams.get("recalculate") === "true") {
      setStep("birthday");
    }
  }, [searchParams]);

  const resolvePlace = useCallback(
    async (query: string, required: boolean): Promise<ResolvedPlace | null> => {
      const trimmed = query.trim();
      if (!trimmed) return null;

      try {
        const response = await fetch("/api/places/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: trimmed }),
        });

        const data = await response.json();
        if (!response.ok || !data?.place) {
          if (required) throw new Error("Location not found.");
          return null;
        }

        return {
          label: data.place.label,
          lat: data.place.lat,
          lon: data.place.lon,
          timezone: data.place.timezone ?? "UTC",
        };
      } catch (err) {
        if (required) throw err;
        return null;
      }
    },
    []
  );

  const calculateAndContinue = useCallback(async () => {
    if (!resolvedPlace) return;

    setBusy(true);
    setError(null);
    const signs = signsFor(sky, dateDigits);
    const light = dusk(signs ? glowRef.current : null, LIGHT[signs ? signs[1] : 0]);

    const normalizedDate = normalizeBirthDate(birthDate);

    try {
      let current = resolvedCurrentPlace;

      // Current location is optional. Resolve it quietly if the user typed one.
      if (currentPlace.trim() && !current) {
        current = await resolvePlace(currentPlace, false);
        if (current) {
          setResolvedCurrentPlace(current);
          setCurrentPlace(current.label);
        }
      }

      const response = await fetch("/api/chart-calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          birthDate: normalizedDate,
          birthTime: birthTime.trim(),
          birthPlace: resolvedPlace.label,
          lat: resolvedPlace.lat,
          lng: resolvedPlace.lon,
          timezone: resolvedPlace.timezone,
          ...(current
            ? {
                currentLat: current.lat,
                currentLng: current.lon,
              }
            : {}),
        }),
      });

      const data: ChartCalculateResponse = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error ?? "Chart calculation failed.");
      }

      saveChart({
        birthDate: normalizedDate,
        birthTime: birthTime.trim(),
        birthPlace: resolvedPlace.label,
        lat: resolvedPlace.lat,
        lng: resolvedPlace.lon,
        timezone: resolvedPlace.timezone,
        currentLat: current?.lat,
        currentLng: current?.lon,
        currentPlace: current?.label ?? "",
        currentTimezone: current?.timezone ?? "",
        chartData: data,
      });

      await fetch("/api/user/save-chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          birthDate: normalizedDate,
          birthTime: birthTime.trim(),
          birthPlace: resolvedPlace.label,
          lat: resolvedPlace.lat,
          lng: resolvedPlace.lon,
          timezone: resolvedPlace.timezone,
        }),
      });

      try {
        const alreadyFired = localStorage.getItem("ttq_registration_fired");
        if (!alreadyFired && typeof window !== "undefined" && window.ttq) {
          window.ttq.track("CompleteRegistration");
          localStorage.setItem("ttq_registration_fired", "1");
        }
      } catch {
        // Analytics must never interrupt onboarding.
      }

      router.prefetch("/reading/intake");
      await light.fall();
      router.push("/reading/intake");
    } catch (err) {
      light.cancel();
      setError(err instanceof Error ? err.message : "Please try again.");
      setBusy(false);
    }
  }, [
    birthDate,
    birthTime,
    currentPlace,
    dateDigits,
    resolvedCurrentPlace,
    resolvedPlace,
    resolvePlace,
    router,
    sky,
  ]);

  const advance = useCallback(async () => {
    if (busy) return;
    setError(null);

    if (step === "birthday") {
      if (birthDate.length < 8 || !birthDateLooksValid(birthDate)) {
        setError("Enter a valid birthday.");
        return;
      }

      setStep("time");
      return;
    }

    if (step === "time") {
      const four = wholeTime(timeDigits);
      if (four.length < 4) {
        setError("Enter your birth time.");
        return;
      }
      if (four !== timeDigits) setTimeDigits(four);
      if (!half) {
        setError("Choose AM or PM.");
        return;
      }

      setStep("location");
      return;
    }

    if (step === "location") {
      if (!birthPlace.trim()) {
        setError("Enter your birth location.");
        return;
      }

      setBusy(true);

      try {
        let birth = resolvedPlace;
        if (!birth) {
          birth = await resolvePlace(birthPlace, true);
        }

        if (!birth) {
          setError("Location not found.");
          return;
        }

        setResolvedPlace(birth);
        setBirthPlace(birth.label);

        if (currentPlace.trim()) {
          const current = await resolvePlace(currentPlace, false);
          if (current) {
            setResolvedCurrentPlace(current);
            setCurrentPlace(current.label);
          }
        }

        setStep("terms");
      } catch {
        setResolvedPlace(null);
        setError("Location not found.");
      } finally {
        setBusy(false);
      }
      return;
    }

    await calculateAndContinue();
  }, [
    birthDate,
    birthPlace,
    busy,
    calculateAndContinue,
    currentPlace,
    half,
    resolvedPlace,
    resolvePlace,
    step,
    timeDigits,
  ]);

  const goBack = useCallback(() => {
    if (busy) return;
    setError(null);

    if (stepIndex <= 0) {
      router.back();
      return;
    }

    setStep(STEPS[stepIndex - 1]);
  }, [busy, router, stepIndex]);

  const transition = useMemo(
    () => ({ duration: shouldReduceMotion ? 0 : 0.18, ease: "easeOut" as const }),
    [shouldReduceMotion]
  );

  const handleEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void advance();
  };

  const signs = useMemo(() => signsFor(sky, dateDigits), [sky, dateDigits]);
  const settled = !!signs && signs[0] === signs[1], whole = settled && dateDigits.length === 8 && birthDateLooksValid(dateDigits);
  // Where the Sun was at that hour, as on a birth chart: rising on the left, high at noon, setting on the right, underneath at midnight.
  const sunAt = useMemo(() => {
    if (!birthTime) return null;
    const hour = (Number(timeDigits.slice(0, 2)) % 12) + (half === "PM" ? 12 : 0) + Number(timeDigits.slice(2)) / 60;
    const a = ((hour - 6) / 24) * 2 * Math.PI;
    return { x: -Math.cos(a) * 34, y: -Math.sin(a) * 26, lit: 0.215 + 0.05 * Math.sin(a) };
  }, [birthTime, half, timeDigits]);
  const showGlow = COLOR_IN !== "numbers" && !!signs;
  const place = step === "terms" ? 0.8 : 1;
  const glowStyle = (side: 0 | 1): React.CSSProperties => ({
    backgroundColor: signs ? LIGHT[signs[side]] : "transparent",
    opacity: !showGlow ? 0 : !settled ? 0.24 : !whole ? 0.12 : step === "terms" ? (sunAt?.lit ?? 0.17) * 0.85 : sunAt?.lit ?? 0.17,
    transform: !settled
      ? `translate(${side ? 34 : -34}vw,0) scale(1)`
      : `translate(${((sunAt?.x ?? 0) * place).toFixed(1)}vw,${((sunAt?.y ?? 0) * place).toFixed(1)}vh) scale(${step === "terms" ? 1.4 : whole ? 1.18 : 1})`,
  });
  const inkAt = (typed: number, dateLine: boolean) => (k: number): string | undefined => {
    if (!signs || COLOR_IN === "glow") return undefined;
    return mix(INK[signs[0]], INK[signs[1]], signs[0] === signs[1] || !dateLine ? 1 : Math.min(1, k / (typed > 2 ? 5 : 1)));
  };
  const caret = signs ? INK[signs[1]] : "#0f766e";
  const pickHalf = (next: Half) => {
    setError(null);
    const four = timeDigits.length === 2 ? timeDigits + "00" : timeDigits === "1" ? "0100" : wholeTime(timeDigits);
    if (half === next && !reopened && four === timeDigits) { setReopened(true); return; }
    setTimeDigits(four);
    setReopened(false);
    setHalf(next);
  };
  const chosen = !!half && !reopened;

  return (
    <main className={"cd" + (ready ? " is-ready" : "")} style={{ "--caret": caret } as React.CSSProperties}>
      {/* In a box of its own: the glow reaches past the edges, and focusing a field must never slide the page over to it. */}
      <div className="cd-light" aria-hidden="true">
        <i className={"cd-glow" + (sunAt ? " is-moving" : "")} style={glowStyle(0)} />
        <i className={"cd-glow" + (sunAt ? " is-moving" : "")} style={glowStyle(1)} ref={glowRef} />
      </div>
      <button
        type="button"
        onClick={goBack}
        aria-label="Back"
        className="absolute left-5 top-[max(1.25rem,env(safe-area-inset-top))] z-20 flex h-11 w-11 items-center justify-center text-[27px] font-light text-[#111111] transition-opacity hover:opacity-60"
      >
        ‹
      </button>

      <div ref={boxRef} className="cd-box">
        <AnimatePresence mode="wait" initial={false}>
          <motion.section
            key={step}
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0 }}
            transition={transition}
            className="flex w-full max-w-2xl flex-col items-center text-center"
          >
            {step === "birthday" && (
              <>
                <h1 className="text-[18px] font-medium tracking-[-0.01em] text-[#111111]">
                  Birthday
                </h1>
                <FillIn
                  mask="MM / DD / YYYY"
                  slots={[0, 1, 5, 6, 10, 11, 12, 13]}
                  digits={dateDigits}
                  label="Birthday, month day year"
                  ink={inkAt(dateDigits.length, true)}
                  onEnter={handleEnter}
                  onChange={(raw, removing) => {
                    setError(null);
                    // "4/" means the 4th month, already finished.
                    const d = digitsOf(raw), closed = /\d\/$/.test(raw) && (d.length === 1 || d.length === 3);
                    setDateDigits(removing ? d : tidyDate(closed ? d.slice(0, -1) + "0" + d.slice(-1) : d));
                  }}
                />
              </>
            )}

            {step === "time" && (
              <>
                <h1 className="text-[18px] font-medium tracking-[-0.01em] text-[#111111]">
                  Birth time
                </h1>
                <FillIn
                  mask="HH : MM"
                  slots={[0, 1, 5, 6]}
                  digits={timeDigits}
                  half={half}
                  label="Birth time, hour and minutes"
                  ink={inkAt(0, false)}
                  onEnter={handleEnter}
                  onHalf={(next) => { setError(null); setReopened(false); setHalf(next); }}
                  onChange={(raw, removing) => {
                    setError(null);
                    const d = digitsOf(raw), closed = /^\d[:\s]$/.test(raw);
                    setTimeDigits(removing ? d : tidyTime(closed ? "0" + d : d));
                  }}
                >
                  <span className="cd-half">
                    {(["AM", "PM"] as const).map((name, k) => (
                      <React.Fragment key={name}>
                        {k === 1 && <i aria-hidden="true" className={chosen ? "is-out" : ""}>{" / "}</i>}
                        <button type="button" onClick={() => pickHalf(name)} aria-pressed={half === name}
                          className={chosen && half !== name ? "is-out" : ""} tabIndex={chosen && half !== name ? -1 : 0}
                          style={{ color: half === name ? inkAt(0, false)(0) ?? "#111111" : undefined }}>{name}</button>
                      </React.Fragment>
                    ))}
                  </span>
                </FillIn>
              </>
            )}

            {step === "location" && (
              <>
                <h1 className="text-[18px] font-medium tracking-[-0.01em] text-[#111111]">
                  Birth location
                </h1>
                <input
                  autoFocus
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  value={birthPlace}
                  onChange={(event) => {
                    setBirthPlace(event.target.value);
                    setResolvedPlace(null);
                  }}
                  onKeyDown={handleEnter}
                  placeholder="City"
                  aria-label="Birth location"
                  className="mt-7 w-full bg-transparent text-center text-[clamp(34px,8vw,52px)] font-normal tracking-[-0.04em] text-[#111111] caret-[var(--caret)] outline-none placeholder:text-[#B5B5B5]"
                />

                <div className="mt-12 w-full">
                  <p className="text-[13px] font-medium text-[#777777]">
                    Current location <span className="font-normal text-[#AAAAAA]">optional</span>
                  </p>
                  <input
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    value={currentPlace}
                    onChange={(event) => {
                      setCurrentPlace(event.target.value);
                      setResolvedCurrentPlace(null);
                    }}
                    onKeyDown={handleEnter}
                    placeholder="City"
                    aria-label="Current location optional"
                    className="mt-3 w-full bg-transparent text-center text-[24px] font-normal tracking-[-0.03em] text-[#111111] caret-[var(--caret)] outline-none placeholder:text-[#C1C1C1]"
                  />
                </div>
              </>
            )}

            {step === "terms" && (
              <div className="max-w-md">
                <p className="text-[20px] leading-8 tracking-[-0.02em] text-[#333333]">
                  By continuing, you agree to the{" "}
                  <button
                    type="button"
                    onClick={() => window.open("/terms", "_blank")}
                    className="underline decoration-[#999999] underline-offset-4 transition-opacity hover:opacity-60"
                  >
                    Terms
                  </button>
                  .
                </p>
              </div>
            )}

            {error && (
              <p className="mt-7 text-[13px] font-medium text-[#A33A3A]" role="alert">
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={() => void advance()}
              disabled={busy}
              className="mt-12 min-h-11 px-4 text-[15px] font-medium tracking-[-0.01em] text-[#111111] transition-opacity hover:opacity-55 disabled:opacity-35"
            >
              {busy ? "…" : step === "terms" ? "Continue" : "Continue →"}
            </button>
          </motion.section>
        </AnimatePresence>
      </div>
      <style jsx global>{`
        .cd-light { position: absolute; inset: 0; overflow: hidden; overflow: clip; pointer-events: none; }
        .cd { position: fixed; inset: 0; overflow: hidden; overflow: clip; background: #fff; color: #111; }
        .cd-glow { position: absolute; left: 50%; top: 46%; width: ${GLOW_SIZE}px; height: ${GLOW_SIZE}px; margin: -${GLOW_SIZE / 2}px 0 0 -${GLOW_SIZE / 2}px; border-radius: 50%; pointer-events: none; -webkit-mask-image: ${GLOW_MASK}; mask-image: ${GLOW_MASK}; transition: opacity 1.1s ease, background-color 1.1s ease, transform 1.4s cubic-bezier(.3,0,.2,1); }
        .cd-glow.is-moving { transition-duration: 1.1s, 1.1s, 2s; }
        .cd-box { position: absolute; left: 0; right: 0; top: 0; height: 100%; display: flex; align-items: center; justify-content: center; padding: max(4.5rem, env(safe-area-inset-top)) 28px max(calc(4.5rem + 4vh), env(safe-area-inset-bottom)); opacity: 0; transition: opacity .9s ease; }
        .cd-box.is-up { padding-bottom: 20px; }
        .cd.is-ready .cd-box { opacity: 1; }
        .cd-fill { position: relative; display: flex; justify-content: center; margin-top: 28px; font-size: clamp(32px, 9vw, 54px); line-height: 1.5; letter-spacing: -.04em; white-space: pre; color: #B5B5B5; }
        .cd-fill > div { display: flex; }
        .cd-fill > div > span { position: relative; display: inline-block; text-align: center; transition: width .16s ease-out, color .7s ease; }
        .cd-fill .is-in { color: #111; }
        .cd-fill .cur::before { content: ""; position: absolute; left: -2px; top: .24em; width: 2px; height: 1.02em; background: var(--caret); animation: cd-blink 1.1s steps(1) infinite; }
        .cd-fill .cur.end::before { left: auto; right: -3px; }
        .cd-fill > input { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; border: 0; opacity: 0; font-size: 34px; cursor: text; }
        .cd-half { position: relative; z-index: 1; display: inline-flex; margin-left: .3em; }
        .cd-half button { max-width: 2em; padding: 0; border: 0; overflow: hidden; background: none; font: inherit; letter-spacing: inherit; color: inherit; cursor: pointer; transition: color .7s ease, opacity .4s ease, max-width .45s cubic-bezier(.3,0,.2,1); }
        .cd-half i { max-width: 1em; overflow: hidden; font-style: normal; transition: opacity .4s ease, max-width .45s cubic-bezier(.3,0,.2,1); }
        .cd-half .is-out { max-width: 0; opacity: 0; }
        @keyframes cd-blink { 50% { opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .cd *, .cd-box { transition: none !important; } }
      `}</style>
    </main>
  );
}

export default function ChartDataScreen() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] bg-white" />
      }
    >
      <ChartDataScreenContent />
    </Suspense>
  );
}
