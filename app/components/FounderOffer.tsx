"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MEMBERSHIP_PLANS, formatUsd } from "@/lib/paywallConfig";
import { loadChart } from "@/lib/chartStore";
import type { FounderStatus } from "@/lib/founderTypes";

/**
 * FIRST FOUNDERS OFFER — shown once, in place of the membership card, right after a first reading.
 *
 *   AstroPro^XL
 *   The Astrology Engine in your pocket
 *   ~~$18.99~~ ~~$9.99~~            ← $18.99 is there on load; each is struck as the next fades in
 *   $5.99/m                         ← comes into focus as the old prices dim
 *   The Founders Offer              ← gold sweep
 *   Expires When You Exit
 *   FOUNDER SPOTS        2 / 500 claimed   ← counts up, bar fills
 *   ◯ Unlimited Readings   🎙 12 Ask Anything / mo
 *   ☀ Voice Readings       ✎ Add Your Context
 *   ── ✦ ──  BECOME A MEMBER        ← engraved, pulses; the whole lower card is one tap to Stripe
 *   ( Exit )                        ← 1st tap: red, price drops to $5.00, "Expires" becomes the big line
 *                                     2nd tap: the offer ends for good
 *
 * The card takes the colours of the member's element (Sun sign): Fire, Earth, Air or Water; Gold Night
 * when there's no chart. Leaving the offer (Exit, swiping away from Credits, closing the app) ends it.
 */

type Element = "fire" | "earth" | "air" | "water";

const SIGN_ELEMENT: Record<string, Element> = {
  Aries: "fire", Leo: "fire", Sagittarius: "fire",
  Taurus: "earth", Virgo: "earth", Capricorn: "earth",
  Gemini: "air", Libra: "air", Aquarius: "air",
  Cancer: "water", Scorpio: "water", Pisces: "water",
};

function sunElement(): Element | null {
  try {
    const data = loadChart()?.chartData as unknown as {
      upgradeChartPoints?: Array<{ name: string; sign: string }>;
      tropical?: { planets?: Array<{ name: string; sign: string }> };
    } | undefined;
    const points = data?.upgradeChartPoints?.length ? data.upgradeChartPoints : data?.tropical?.planets ?? [];
    const sun = points.find((p) => p.name === "Sun");
    return sun ? SIGN_ELEMENT[sun.sign] ?? null : null;
  } catch {
    return null;
  }
}

/* ── Icons ── */
const ICON_PROPS = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const Orb = () => (<svg {...ICON_PROPS}><circle cx="12" cy="10" r="7" /><path d="M8.4 15.9 7 19.5h10l-1.4-3.6" /><path d="M5.5 19.5h13" /><path d="M8.6 7.6a3.8 3.8 0 0 1 2.4-1.9" /></svg>);
const Mic = () => (<svg {...ICON_PROPS}><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><path d="M12 19v3" /></svg>);
const Speaker = () => (<svg {...ICON_PROPS}><path d="M11 5 6 9H2v6h4l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></svg>);
const Pen = () => (<svg {...ICON_PROPS}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);

/* Waves behind Become a Member: four layers, each SVG twice the card's width so the slide loops. */
const wave = (y: number, amp: number, period: number) => {
  let d = `M0 ${y} Q${period / 2} ${y - amp} ${period} ${y}`;
  for (let x = period * 2; x <= 800; x += period) d += ` T${x} ${y}`;
  return `${d} V60 H0 Z`;
};
const WAVES = [wave(24, 16, 200), wave(26, 12, 100), wave(28, 14, 200), wave(30, 10, 100)];

/* Twinkling stars, placed deterministically so server and client render the same. */
const STARS = Array.from({ length: 46 }, (_, i) => {
  const r = (n: number) => Math.abs((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1);
  return { x: r(1) * 100, y: r(2) * 100, s: 1 + r(3) * 1.6, d: 2.5 + r(4) * 4, w: r(6) * 5, gold: r(5) < 0.3 };
});

export default function FounderOffer({
  offer,
  isActive,
  onClosed,
}: {
  offer: FounderStatus;
  /** True while the Credits panel is on screen. Swiping away ends the offer. */
  isActive: boolean;
  /** Called once the offer has ended (Exit or swiped away), so Credits shows the regular membership card. */
  onClosed: () => void;
}) {
  const [element, setElement] = useState<Element | null>(null);
  const [play, setPlay] = useState(false);
  const [lastChance, setLastChance] = useState(offer.lastChance);
  const [priceShown, setPriceShown] = useState(offer.lastChance ? offer.lastChanceCents : offer.founderCents);
  const [swapping, setSwapping] = useState(false);
  const [gone, setGone] = useState(false);
  const [going, setGoing] = useState(false);
  const [error, setError] = useState("");
  const [spots, setSpots] = useState(offer.claimed);

  const endedRef = useRef(false);
  const leavingForCheckoutRef = useRef(false);
  const wasActiveRef = useRef(false);

  const plus = MEMBERSHIP_PLANS.plus.entitlements;
  const features = useMemo(
    () => [
      { icon: <Orb />, label: plus.readingsPerMonth === null ? "Unlimited Readings" : `${plus.readingsPerMonth} Readings / mo` },
      { icon: <Mic />, label: plus.jxlPerMonth === null ? "Unlimited Ask Anything" : `${plus.jxlPerMonth} Ask Anything / mo` },
      ...(plus.voiceReading ? [{ icon: <Speaker />, label: "Voice Readings" }] : []),
      ...(plus.addContext ? [{ icon: <Pen />, label: "Add Your Context" }] : []),
    ].slice(0, 4),
    [plus],
  );

  /* ── Arrival: element theme, the price-drop sequence, the spots count-up ── */
  useEffect(() => {
    setElement(sunElement());
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    setPlay(true);
    setSpots(0);
    let raf = 0;
    const start = performance.now() + 3950;
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / 1300));
      setSpots(Math.round(offer.claimed * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [offer.claimed]);

  /* ── Ending the offer ── */
  const end = useCallback((viaBeacon = false) => {
    if (endedRef.current) return;
    endedRef.current = true;
    const body = JSON.stringify({ action: "dismiss" });
    if (viaBeacon && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/api/founder/offer", body);
      return;
    }
    void fetch("/api/founder/offer", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }, []);

  // Swiping away from Credits ends it.
  useEffect(() => {
    if (isActive) { wasActiveRef.current = true; return; }
    if (!wasActiveRef.current || leavingForCheckoutRef.current) return;
    end();
    onClosed();
  }, [isActive, end, onClosed]);

  // Closing the app or leaving the page ends it (unless they're on their way to Stripe).
  useEffect(() => {
    const onPageHide = () => { if (!leavingForCheckoutRef.current) end(true); };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [end]);

  /* ── Exit: first tap = last chance, second tap = gone ── */
  const handleExit = () => {
    if (!lastChance) {
      setLastChance(true);
      setSwapping(true);
      window.setTimeout(() => setPriceShown(offer.lastChanceCents), 320);
      window.setTimeout(() => setSwapping(false), 700);
      try { navigator.vibrate?.([10, 40, 10]); } catch { /* optional */ }
      void fetch("/api/founder/offer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "last_chance" }) }).catch(() => {});
      return;
    }
    end();
    setGone(true);
    window.setTimeout(onClosed, 520);
  };

  /* ── Become a Member → Stripe ── */
  const checkout = async () => {
    if (going || gone) return;
    setGoing(true);
    setError("");
    leavingForCheckoutRef.current = true;
    try { navigator.vibrate?.(10); } catch { /* optional */ }
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Back to Your Day; from there the pager reopens the offer if they back out of Stripe.
        body: JSON.stringify({ mode: "founder", returnUrl: `${window.location.origin}/` }),
      });
      const data = await res.json().catch(() => null);
      if (data?.url) { window.location.href = data.url; return; }
      setError(data?.error || "Couldn't start checkout. Try again.");
    } catch {
      setError("Couldn't reach checkout. Check your connection and try again.");
    }
    leavingForCheckoutRef.current = false;
    setGoing(false);
  };

  const fill = Math.min(100, (offer.claimed / offer.total) * 100);

  return (
    <>
      <style>{css}</style>
      <section
        className={`fo${play ? " play" : ""}${lastChance ? " last" : ""}${gone ? " gone" : ""}${going ? " going" : ""}`}
        data-theme={element ?? undefined}
        aria-label="First Founders Offer"
        style={{ "--fill": `${fill}%` } as React.CSSProperties}
      >
        <div className="fo-aura" aria-hidden="true" />
        <div className="fo-ring">
          <div className="fo-face">
            <div className="fo-stars" aria-hidden="true">
              {STARS.map((st, i) => (
                <i
                  key={i}
                  className={st.gold ? "g" : undefined}
                  style={{ left: `${st.x.toFixed(1)}%`, top: `${st.y.toFixed(1)}%`, "--s": `${st.s.toFixed(1)}px`, "--d": `${st.d.toFixed(1)}s`, "--w": `${st.w.toFixed(1)}s` } as React.CSSProperties}
                />
              ))}
            </div>

            <div className="fo-body">
              <div className="fo-hero">
                <h2>AstroPro<sup>XL</sup></h2>
                <p className="fo-tag"><em>The Astrology Engine</em> in your pocket</p>
              </div>

              <div className="fo-price" aria-label={`Was ${offer.wasPriceCents.map(formatUsd).join(", then ")}. Founders rate: ${formatUsd(priceShown)} a month.`}>
                <div className="fo-old" aria-hidden="true">
                  {offer.wasPriceCents.map((c, i) => (
                    <span key={c} className={i === 0 ? "a" : "b"}>{formatUsd(c)}</span>
                  ))}
                </div>
                <p className="fo-new" aria-hidden="true">
                  <span className="fo-num">
                    <span className={`fo-val${swapping ? " swap" : ""}`}>{formatUsd(priceShown)}</span>
                    <span className="fo-m">/m</span>
                  </span>
                </p>
              </div>

              <div className="fo-offer">
                <p className="fo-why"><span>The Founders Offer</span></p>
                <p className="fo-exp">Expires When You Exit</p>
              </div>

              <div className="fo-spots">
                <div className="fo-spots-row">
                  <span>Founder spots</span>
                  <b>{spots} / {offer.total} claimed</b>
                </div>
                <div className="fo-bar" aria-hidden="true"><i /></div>
              </div>

              <ul className="fo-grid" aria-label={`${MEMBERSHIP_PLANS.plus.name} includes`} onClick={checkout}>
                {features.map((f, k) => (
                  <li key={f.label} style={{ "--k": k } as React.CSSProperties}>{f.icon}<span>{f.label}</span></li>
                ))}
              </ul>
            </div>

            <div className="fo-bottom" onClick={checkout}>
              <div className="fo-waves" aria-hidden="true">
                {WAVES.map((d, i) => (
                  <svg key={i} className={`w${i + 1}`} viewBox="0 0 800 60" preserveAspectRatio="none"><path d={d} /></svg>
                ))}
              </div>
              <button type="button" className="fo-cta" disabled={going} aria-label={`Become a member at ${formatUsd(priceShown)} a month`}>
                <span className="fo-orn" aria-hidden="true">✦</span>
                <span className="fo-cta-text">{going ? "One moment…" : "Become a Member"}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {!gone && (
        <button
          type="button"
          className={`fo-exit${lastChance ? " armed" : ""}`}
          onClick={handleExit}
          aria-label={lastChance ? "Exit. Tap again to leave the offer" : "Exit"}
        >
          Exit
        </button>
      )}
      {error && <p className="fo-error" role="alert">{error}</p>}
    </>
  );
}

/* Matches the approved preview (Founder's Rate Credits Panel). Typefaces come from layout.tsx via .cp. */
const css = `
  @property --fo-ang { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
  @keyframes foOrbit { to { --fo-ang: 360deg; } }
  @keyframes foBreathe { 0%, 100% { opacity: .75; } 50% { opacity: 1; } }
  @keyframes foFade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes foStrike { to { transform: scaleX(1); } }
  @keyframes foSoft { from { opacity: 1; } to { opacity: .7; } }
  @keyframes foDim { from { opacity: .7; } to { opacity: .18; } }
  @keyframes foReveal {
    0% { opacity: 0; filter: blur(10px); text-shadow: 0 0 0 rgba(var(--acc-rgb), 0); }
    55% { opacity: 1; filter: blur(1px); text-shadow: 0 0 60px rgba(var(--acc-rgb), .9); }
    100% { opacity: 1; filter: blur(0); text-shadow: 0 0 34px rgba(var(--acc-rgb), .5); }
  }
  @keyframes foSweep { 0%, 35% { background-position: 120% 0; } 75%, 100% { background-position: -20% 0; } }
  @keyframes foBar { from { width: 0; } to { width: var(--fill); } }
  @keyframes foTwinkle { 0%, 100% { opacity: .15; } 50% { opacity: .85; } }
  @keyframes foWave { from { transform: translateX(0); } to { transform: translateX(-50%); } }
  @keyframes foPulse {
    0%, 100% { transform: scale(1); filter: drop-shadow(0 1px 0 rgba(0,0,0,.6)) drop-shadow(0 0 12px rgba(var(--cta-rgb), .30)); }
    50% { transform: scale(1.035); filter: drop-shadow(0 1px 0 rgba(0,0,0,.6)) drop-shadow(0 0 22px rgba(var(--cta-rgb), .6)); }
  }
  @keyframes foSwap { 0% { opacity: 1; filter: blur(0); } 45%, 55% { opacity: 0; filter: blur(8px); } 100% { opacity: 1; filter: blur(0); } }

  /* ── Themes: Gold Night (no chart) + the four elements ── */
  .fo {
    position: relative; z-index: 2;
    --acc: #F1D694; --acc-hi: #FFF8E4; --acc-lo: #C9A35A; --acc-rgb: 241,214,148;
    --cta-a: #ECFDF5; --cta-b: #86EFAC; --cta-c: #10B981; --cta-rgb: 52,211,153;
    --face: radial-gradient(90% 70% at 50% 120%, rgba(218,183,104,.20), transparent 62%), radial-gradient(circle at 50% -60%, rgba(255,255,255,.10), transparent 66%), linear-gradient(145deg, rgba(19,18,24,.97), rgba(7,10,21,.98));
    --ring: conic-gradient(from var(--fo-ang), rgba(255,255,255,.94), rgba(255,255,255,.7) 54deg, #F1D694 96deg, #DAB768 135deg, #F1D694 176deg, rgba(255,255,255,.96) 226deg, rgba(193,151,67,.86) 296deg, rgba(255,255,255,.94));
    --aura: conic-gradient(from var(--fo-ang), rgba(255,255,255,.7), rgba(255,239,195,.35) 60deg, #DAB768 115deg, #F1D694 150deg, rgba(255,255,255,.3) 175deg, rgba(255,255,255,.8) 228deg, rgba(193,151,67,.8) 296deg, rgba(255,255,255,.7));
    --w1: rgba(217,170,90,.12); --w2: rgba(180,135,60,.20); --w3: rgba(110,80,35,.40); --w4: rgba(110,80,35,.55);
  }
  .fo[data-theme="water"] {
    --acc: #93C5FD; --acc-hi: #E0F2FE; --acc-lo: #60A5FA; --acc-rgb: 147,197,253;
    --face: radial-gradient(90% 70% at 50% 120%, rgba(96,165,250,.22), transparent 62%), radial-gradient(70% 50% at 20% 0%, rgba(37,99,235,.18), transparent 70%), linear-gradient(145deg, #0e1b3a, #060c20);
    --ring: conic-gradient(from var(--fo-ang), rgba(255,255,255,.94), rgba(255,255,255,.7) 54deg, #93C5FD 96deg, #60A5FA 135deg, #93C5FD 176deg, rgba(255,255,255,.96) 226deg, rgba(59,130,246,.85) 296deg, rgba(255,255,255,.94));
    --aura: conic-gradient(from var(--fo-ang), rgba(255,255,255,.7), rgba(191,219,254,.4) 60deg, #60A5FA 115deg, #93C5FD 150deg, rgba(255,255,255,.3) 175deg, rgba(255,255,255,.8) 228deg, rgba(59,130,246,.85) 296deg, rgba(255,255,255,.7));
    --w1: rgba(37,99,235,.20); --w2: rgba(29,78,216,.34); --w3: rgba(30,64,175,.55); --w4: rgba(30,58,160,.62);
  }
  .fo[data-theme="earth"] {
    --acc: #6EE7B7; --acc-hi: #D1FAE5; --acc-lo: #34D399; --acc-rgb: 110,231,183;
    --cta-a: #FFF6DC; --cta-b: #F1D694; --cta-c: #C9A35A; --cta-rgb: 241,214,148;
    --face: radial-gradient(90% 70% at 50% 120%, rgba(52,211,153,.20), transparent 62%), radial-gradient(70% 50% at 80% 0%, rgba(16,185,129,.12), transparent 70%), linear-gradient(145deg, #0d2620, #061310);
    --ring: conic-gradient(from var(--fo-ang), rgba(255,255,255,.94), rgba(255,255,255,.7) 54deg, #6EE7B7 96deg, #34D399 135deg, #6EE7B7 176deg, rgba(255,255,255,.96) 226deg, rgba(16,185,129,.85) 296deg, rgba(255,255,255,.94));
    --aura: conic-gradient(from var(--fo-ang), rgba(255,255,255,.7), rgba(209,250,229,.4) 60deg, #34D399 115deg, #6EE7B7 150deg, rgba(255,255,255,.3) 175deg, rgba(255,255,255,.8) 228deg, rgba(16,185,129,.85) 296deg, rgba(255,255,255,.7));
    --w1: rgba(16,185,129,.16); --w2: rgba(5,150,105,.28); --w3: rgba(6,95,70,.52); --w4: rgba(6,95,70,.66);
  }
  .fo[data-theme="fire"] {
    --acc: #FDBA74; --acc-hi: #FFEDD5; --acc-lo: #F97316; --acc-rgb: 253,186,116;
    --cta-a: #FFFBEB; --cta-b: #FDE68A; --cta-c: #F59E0B; --cta-rgb: 251,191,36;
    --face: radial-gradient(90% 70% at 50% 120%, rgba(249,115,22,.20), transparent 62%), radial-gradient(70% 50% at 80% 0%, rgba(239,68,68,.12), transparent 70%), linear-gradient(145deg, #26120f, #120807);
    --ring: conic-gradient(from var(--fo-ang), rgba(255,255,255,.94), rgba(255,255,255,.7) 54deg, #FDBA74 96deg, #F97316 135deg, #FDBA74 176deg, rgba(255,255,255,.96) 226deg, rgba(234,88,12,.85) 296deg, rgba(255,255,255,.94));
    --aura: conic-gradient(from var(--fo-ang), rgba(255,255,255,.7), rgba(254,215,170,.4) 60deg, #F97316 115deg, #FDBA74 150deg, rgba(255,255,255,.3) 175deg, rgba(255,255,255,.8) 228deg, rgba(234,88,12,.85) 296deg, rgba(255,255,255,.7));
    --w1: rgba(234,88,12,.18); --w2: rgba(194,65,12,.30); --w3: rgba(124,45,18,.55); --w4: rgba(124,45,18,.66);
  }
  .fo[data-theme="air"] {
    --acc: #BAE6FD; --acc-hi: #F0F9FF; --acc-lo: #7DD3FC; --acc-rgb: 186,230,253;
    --cta-a: #FFFFFF; --cta-b: #E0F2FE; --cta-c: #7DD3FC; --cta-rgb: 186,230,253;
    --face: radial-gradient(90% 70% at 50% 120%, rgba(125,211,252,.16), transparent 62%), radial-gradient(circle at 50% -60%, rgba(255,255,255,.12), transparent 66%), linear-gradient(145deg, #182030, #0b0f19);
    --ring: conic-gradient(from var(--fo-ang), rgba(255,255,255,.94), rgba(255,255,255,.7) 54deg, #BAE6FD 96deg, #7DD3FC 135deg, #BAE6FD 176deg, rgba(255,255,255,.96) 226deg, rgba(148,163,184,.85) 296deg, rgba(255,255,255,.94));
    --aura: conic-gradient(from var(--fo-ang), rgba(255,255,255,.7), rgba(224,242,254,.45) 60deg, #7DD3FC 115deg, #BAE6FD 150deg, rgba(255,255,255,.3) 175deg, rgba(255,255,255,.8) 228deg, rgba(148,163,184,.85) 296deg, rgba(255,255,255,.7));
    --w1: rgba(148,163,184,.16); --w2: rgba(100,116,139,.28); --w3: rgba(71,85,105,.50); --w4: rgba(51,65,85,.66);
  }

  /* ── Card ── */
  .fo.gone { opacity: 0; transform: translateY(-8px); transition: opacity .5s ease, transform .5s ease; pointer-events: none; }
  .fo-aura { position: absolute; inset: -4px; border-radius: 28px; background: var(--aura); filter: blur(14px); transform: scale(1.02); animation: foOrbit 8s linear infinite, foBreathe 4.5s ease-in-out infinite; }
  .fo-ring { position: relative; isolation: isolate; border-radius: 24px; box-shadow: 0 16px 38px rgba(0,0,0,.46); }
  .fo-ring::before { content: ""; position: absolute; inset: -1.25px; z-index: -1; border-radius: 25.25px; background: var(--ring); animation: foOrbit 8s linear infinite; }
  .fo-face { position: relative; display: flex; flex-direction: column; border-radius: 24px; padding: 20px 18px 0; background: var(--face); min-height: 72dvh; }
  .fo-face > *:not(.fo-stars) { position: relative; z-index: 1; }

  .fo-stars { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; pointer-events: none; z-index: 0; }
  .fo-stars i { position: absolute; width: var(--s); height: var(--s); border-radius: 50%; background: #fff; opacity: .2; box-shadow: 0 0 4px rgba(255,255,255,.6);
    animation: foTwinkle var(--d) ease-in-out var(--w) infinite; }
  .fo-stars i.g { background: var(--acc-hi); box-shadow: 0 0 5px rgba(var(--acc-rgb), .8); }

  /* Even spacing top to bottom, so the feature rows sit midway between "Expires" and the star. */
  .fo-body { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: space-evenly; gap: 14px; padding: 6px 0 16px; }

  .fo-hero { text-align: center; }
  .fo-hero h2 { margin: 0; font-size: 46px; font-weight: 600; line-height: 1; letter-spacing: .01em; color: #fff; text-shadow: 0 0 28px rgba(var(--acc-rgb), .35); }
  .fo-hero sup { font-size: .42em; font-weight: 600; vertical-align: 0; position: relative; top: -.92em; margin-left: 1px; letter-spacing: .04em; color: var(--acc); }
  .fo-tag { margin-top: 6px !important; font-size: 19px; color: #d9d2bf; white-space: nowrap; }
  .fo-tag em { font-style: italic; color: var(--acc); text-shadow: 0 0 14px rgba(var(--acc-rgb), .3); }

  .fo-price { text-align: center; }
  .fo-old { display: flex; justify-content: center; gap: 28px; }
  .fo-old span { position: relative; font-size: 30px; font-weight: 500; color: #cbd5e1; font-variant-numeric: lining-nums; opacity: .18; }
  .fo-old span::after { content: ""; position: absolute; left: -4px; right: -4px; top: 52%; height: 2px; border-radius: 2px; background: #fca5a5; transform: scaleX(1); transform-origin: left; }
  .fo-new { margin-top: 6px !important; font-size: 84px; font-weight: 500; line-height: 1; color: #fff; font-variant-numeric: lining-nums; text-shadow: 0 0 34px rgba(var(--acc-rgb), .5); }
  .fo-num { position: relative; display: inline-block; }
  .fo-val { display: inline-block; }
  .fo-val.swap { animation: foSwap .7s ease; }
  /* /m hangs off the right edge so the price itself stays centred. */
  .fo-m { position: absolute; left: 100%; bottom: .14em; margin-left: 1px; font-size: 19px; line-height: 1; font-weight: 500; letter-spacing: .02em; color: rgba(var(--acc-rgb), .75); text-shadow: none; }

  .fo-offer { text-align: center; }
  .fo-why { font-size: 27px; font-weight: 600; color: var(--acc); letter-spacing: .01em; transition: font-size .6s cubic-bezier(.22,1,.36,1); }
  .fo-why span { background: linear-gradient(100deg, var(--acc-lo) 0%, var(--acc) 38%, var(--acc-hi) 47%, #fff 50%, var(--acc-hi) 53%, var(--acc) 62%, var(--acc-lo) 100%);
    background-size: 250% 100%; background-position: 120% 0; -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 0 10px rgba(var(--acc-rgb), .35)); animation: foSweep 4s cubic-bezier(.45,0,.25,1) 4.2s infinite; }
  .fo-exp { margin-top: 6px !important; font-size: 17px; font-style: italic; letter-spacing: .02em; color: #fca5a5; text-shadow: 0 0 10px rgba(248,113,113,.25); transition: font-size .6s cubic-bezier(.22,1,.36,1); }
  .fo.last .fo-why { font-size: 17px; }
  .fo.last .fo-exp { font-size: 27px; }

  .fo-spots { margin: 0 6px; }
  .fo-spots-row { display: flex; justify-content: space-between; align-items: baseline; }
  .fo-spots-row > span { font-family: var(--caps); font-size: 9.5px; font-weight: 600; letter-spacing: .22em; text-transform: uppercase; color: var(--muted); }
  .fo-spots-row b { font-size: 17px; font-weight: 600; color: var(--acc); font-variant-numeric: lining-nums tabular-nums; }
  .fo-bar { margin-top: 7px; height: 4px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: hidden; }
  .fo-bar i { display: block; height: 100%; width: var(--fill); min-width: 6px; border-radius: 4px; background: linear-gradient(90deg, var(--acc-lo), var(--acc-hi)); box-shadow: 0 0 10px rgba(var(--acc-rgb), .55); }

  .fo-grid { list-style: none; margin: 0 -6px; padding: 0; display: grid; grid-template-columns: auto auto; justify-content: center; gap: 12px clamp(12px, 4vw, 22px); cursor: pointer; }
  .fo-grid li { display: flex; align-items: center; gap: 8px; font-size: clamp(14.5px, 4.1vw, 16.5px); line-height: 1.2; color: #E2E8F0; white-space: nowrap; }
  .fo-grid svg { width: 18px; height: 18px; flex: none; color: var(--acc); filter: drop-shadow(0 0 5px rgba(var(--acc-rgb), .35)); }

  /* ── Bottom: waves + Become a Member (the whole strip is one tap target) ── */
  .fo-bottom { position: relative; margin: 0 -18px; border-radius: 0 0 24px 24px; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .fo-waves { position: absolute; left: 0; right: 0; bottom: 0; height: 120px; overflow: hidden; border-radius: 0 0 24px 24px; pointer-events: none;
    -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 55%); mask-image: linear-gradient(180deg, transparent 0, #000 55%); }
  .fo-waves svg { position: absolute; left: 0; bottom: 0; width: 200%; filter: blur(2px); }
  .fo-waves .w1 { height: 100%; fill: var(--w1); animation: foWave 18s linear infinite reverse; filter: blur(3px); }
  .fo-waves .w2 { height: 80%; fill: var(--w2); animation: foWave 13s linear infinite; }
  .fo-waves .w3 { height: 58%; fill: var(--w3); animation: foWave 10s linear infinite reverse; }
  .fo-waves .w4 { height: 36%; fill: var(--w4); animation: foWave 8s linear infinite; filter: blur(1.5px); }

  .fo-cta { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; gap: 10px; width: 100%; padding: 0 0 24px; border: 0; background: transparent; cursor: pointer; transition: filter .3s; }
  .fo-cta:active { filter: brightness(1.18); }
  .fo-cta:disabled { cursor: default; }
  .fo-cta:focus-visible { outline: 2px solid rgba(var(--acc-rgb), .8); outline-offset: -6px; border-radius: 0 0 24px 24px; }
  .fo-orn { display: flex; align-items: center; gap: 12px; font-size: 12px; line-height: 1; color: var(--acc); text-shadow: 0 0 10px rgba(var(--acc-rgb), .7); }
  .fo-orn::before, .fo-orn::after { content: ""; width: 46px; height: 1px; background: linear-gradient(90deg, transparent, rgba(var(--acc-rgb), .6)); }
  .fo-orn::after { transform: scaleX(-1); }
  .fo-cta-text { font-family: var(--caps); font-size: clamp(20px, 6.2vw, 25px); font-weight: 600; letter-spacing: .09em; text-transform: uppercase; white-space: nowrap;
    background: linear-gradient(180deg, var(--cta-a) 0%, var(--cta-b) 45%, var(--cta-c) 100%); -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 1px 0 rgba(0,0,0,.6)) drop-shadow(0 0 12px rgba(var(--cta-rgb), .30)); animation: foPulse 2.6s ease-in-out infinite; }
  .fo.going .fo-cta-text { animation: none; filter: brightness(1.25) drop-shadow(0 0 22px rgba(var(--cta-rgb), .7)); }

  /* ── Exit ── */
  .fo-exit { position: relative; z-index: 2; align-self: center; margin-top: -2px; height: 38px; padding: 0 20px; border-radius: 999px; cursor: pointer;
    border: 1px solid rgba(255,255,255,.10); background: rgba(255,255,255,.02); color: #7c8aa3;
    font-family: var(--caps); font-size: 9.5px; font-weight: 600; letter-spacing: .26em; text-transform: uppercase; transition: color .35s, border-color .35s, background .35s, box-shadow .35s; }
  .fo-exit.armed { color: #fecaca; border-color: rgba(248,113,113,.7); background: rgba(127,29,29,.35); box-shadow: 0 0 16px rgba(248,113,113,.3); }
  .fo-error { position: relative; z-index: 2; text-align: center; font-family: var(--caps); font-size: 9.5px; letter-spacing: .16em; text-transform: uppercase; color: #fca5a5; }

  /* ── Arrival sequence (only when motion is allowed) ──
     $18.99 is there on load → struck as $9.99 fades in → $9.99 struck → a held beat → $5.99 comes into focus
     while both dim → /m → The Founders Offer → Expires → spots count up → features → Become a Member. */
  .fo.play .fo-old .a::after, .fo.play .fo-old .b::after { transform: scaleX(0); }
  .fo.play .fo-old .a { opacity: 1; animation: foSoft .5s ease .6s forwards, foDim 1s ease 2.25s forwards; }
  .fo.play .fo-old .a::after { animation: foStrike .5s cubic-bezier(.2,.7,.3,1) .6s forwards; }
  .fo.play .fo-old .b { opacity: 0; animation: foFade .6s ease .6s forwards, foSoft .5s ease 1.5s forwards, foDim 1s ease 2.25s forwards; }
  .fo.play .fo-old .b::after { animation: foStrike .5s cubic-bezier(.2,.7,.3,1) 1.5s forwards; }
  .fo.play .fo-new { opacity: 0; animation: foReveal 1.1s cubic-bezier(.25,.1,.25,1) 2.25s forwards; }
  .fo.play .fo-m { opacity: 0; animation: foFade .6s ease 2.95s forwards; }
  .fo.play .fo-why { opacity: 0; animation: foFade .6s ease 3.15s forwards; }
  .fo.play .fo-exp { opacity: 0; animation: foFade .5s ease 3.45s forwards; }
  .fo.play .fo-spots { opacity: 0; animation: foFade .5s ease 3.8s forwards; }
  .fo.play .fo-bar i { animation: foBar 1.3s cubic-bezier(.22,1,.36,1) 3.95s both; }
  .fo.play .fo-grid li { opacity: 0; animation: foFade .5s ease calc(4.5s + var(--k) * .14s) forwards; }
  .fo.play .fo-cta { opacity: 0; animation: foFade .8s ease 5.2s forwards; }
  .fo.play .fo-cta-text { animation-delay: 6s; }

  @media (prefers-reduced-motion: reduce) {
    .fo-aura, .fo-ring::before, .fo-stars i, .fo-why span, .fo-waves svg, .fo-cta-text, .fo-val.swap { animation: none !important; }
    .fo.gone, .fo-why, .fo-exp { transition: none !important; }
  }
`;
