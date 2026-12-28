"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { loadChart, SKY_UPDATED_EVENT } from "@/lib/chartStore";
import { loadSky, type Sky } from "@/lib/chart/sky";
import { readBirthDate } from "@/lib/chart/birthday";
import { loopPicture, retrogrades, type Retrograde } from "@/lib/chart/retrograde";

/**
 * TODAY'S SKY — v5. The lower half of the Chart page (ChartScenes.tsx shows it under the placements).
 *
 *   HERO → Sun season + Moon, with the Moon as she looks today and the next New or Full Moon
 *   Retrogrades   each planet that is retrograde now, on the path it really draws across the sky. They take turns;
 *                 a tap shows the next. When none is, the planet that turns next.
 *   Time Lord     the planet that rules this year of life, with the year filling up around it, birthday to birthday
 *   Transits      the full list. It moves by itself; a finger or the wheel scrolls it without moving the page.
 *
 * It does NOT fetch. BirthChartPanel refreshes the chart and saves it; this reads the saved chart again when
 * SKY_UPDATED_EVENT fires, and each time it comes on screen. The Moon's picture and the retrogrades come from
 * lib/chart/sky.ts, so they are right for this very moment.
 *
 * Laid out 440 wide; ChartScenes scales it to the screen. MoonDisc is also used by Your Day, so keep it here.
 */
interface TransitPlanet { name: string; sign: string; degree: string; isRetrograde: boolean; house?: number }
interface MoonPhaseData { phaseName: string; illuminationPercent: number; nextEventName: "New Moon" | "Full Moon"; daysUntilNextEvent: number; moonSign: string; moonDegree: string }
interface ProfectionData { profectionYear: number; age: number; activatedSign: string; timeLord: string }
interface Point { name: string; sign: string }
interface SavedSky { transits: TransitPlanet[]; moon: MoonPhaseData | null; year: ProfectionData | null; birthDate: string }

const T = "\uFE0E"; // text presentation, so iOS never swaps these for emoji
const GLYPHS: Record<string, string> = {
  Sun: `☉${T}`, Moon: `☽${T}`, Mercury: `☿${T}`, Venus: `♀${T}`, Mars: `♂${T}`, Jupiter: `♃${T}`, Saturn: `♄${T}`, Uranus: `♅${T}`, Neptune: `♆${T}`, Pluto: `♇${T}`,
  "North Node": `☊${T}`, "South Node": `☋${T}`, Chiron: `⚷${T}`, Vesta: `⚶${T}`, Juno: `⚵${T}`, Ceres: `⚳${T}`, Pallas: `⚴${T}`, Lilith: `⚸${T}`,
};
const ORDER = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "North Node", "South Node", "Chiron", "Lilith", "Ceres", "Pallas", "Juno", "Vesta"];
const rank = (n: string) => { const i = ORDER.indexOf(n); return i < 0 ? 99 : i; };
const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
/** By element: Fire, Earth, Air, Water. The same colors as the placements above. */
const COLORS: Array<[string, string]> = [["#FDBA74", "rgba(239,68,68,.28)"], ["#6EE7B7", "rgba(16,185,129,.24)"], ["#E2E8F0", "rgba(125,211,252,.22)"], ["#93C5FD", "rgba(59,130,246,.26)"]];
const colorsOf = (sign?: string) => { const i = SIGNS.indexOf(sign ?? ""); return i < 0 ? ["#CBD5E1", "transparent"] : COLORS[i % 4]; };
/** The light around each planet. */
const LIGHT: Record<string, string> = { Sun: "#FBD27F", Moon: "#BECDF0", Mercury: "#C5BCCF", Venus: "#F0CDA0", Mars: "#EB7850", Jupiter: "#F1D694", Saturn: "#ECD0A0", Uranus: "#A5E8EE", Neptune: "#8FB0F5", Pluto: "#DCB8A4" };
const PICS = "/reading";
const DAY = 864e5;
const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
const tidy = (d: string) => d.replace(/['’]/g, "′"); // the same minute mark as the placements
const dateOf = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric" });

/* ── SVG moon drawn from the real illumination percent (also used by Your Day's Today's Sky) ── */
export function MoonDisc({ illumination, waxing, size = 108 }: { illumination: number; waxing: boolean; size?: number }) {
  // A gradient id of its own, so two moons on screen at once never share one.
  const gradientId = `moonlit${useId().replace(/:/g, "")}`;
  const f = Math.min(1, Math.max(0, illumination / 100));
  const r = 46;
  const c = 50;
  const top = `${c} ${c - r}`;
  const bottom = `${c} ${c + r}`;
  const rx = Math.abs(1 - 2 * f) * r;
  const outerSweep = waxing ? 1 : 0;
  const terminatorSweep = f >= 0.5 ? (waxing ? 1 : 0) : (waxing ? 0 : 1);
  const litPath = `M ${top} A ${r} ${r} 0 0 ${outerSweep} ${bottom} A ${rx} ${r} 0 0 ${terminatorSweep} ${top}`;

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={gradientId} cx="38%" cy="34%" r="75%">
          <stop offset="0%" stopColor="#F1EFF7" />
          <stop offset="55%" stopColor="#C9C7D6" />
          <stop offset="100%" stopColor="#9A98AC" />
        </radialGradient>
      </defs>
      <circle cx={c} cy={c} r={r} fill="#151A30" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
      {f > 0.995 ? (
        <circle cx={c} cy={c} r={r} fill={`url(#${gradientId})`} />
      ) : f > 0.005 ? (
        <path d={litPath} fill={`url(#${gradientId})`} />
      ) : null}
      <circle cx="38" cy="40" r="7" fill="rgba(0,0,0,0.10)" />
      <circle cx="60" cy="58" r="5" fill="rgba(0,0,0,0.09)" />
      <circle cx="52" cy="30" r="3.5" fill="rgba(0,0,0,0.08)" />
      <circle cx="42" cy="66" r="4" fill="rgba(0,0,0,0.08)" />
    </svg>
  );
}


function readSaved(): SavedSky {
  const chart = loadChart(), data = chart?.chartData as unknown as { transits?: TransitPlanet[]; moonPhase?: MoonPhaseData; profection?: ProfectionData; upgradeChartPoints?: Point[]; tropical?: { planets?: Point[] } } | undefined;
  const rising = chart?.birthTime ? [...(data?.upgradeChartPoints ?? []), ...(data?.tropical?.planets ?? [])].find((p) => p.name === "Ascendant" || p.name === "Rising") : undefined, first = SIGNS.indexOf(rising?.sign ?? "");
  // Whole-sign houses from Rising, the same as the wheel
  const houseOf = (sign: string) => { const i = SIGNS.indexOf(sign); return first < 0 || i < 0 ? undefined : ((i - first + 12) % 12) + 1; };
  const year = data?.profection;
  return {
    transits: (data?.transits ?? []).map((p) => ({ ...p, house: houseOf(p.sign) })).sort((a, b) => rank(a.name) - rank(b.name)),
    moon: data?.moonPhase ?? null,
    // Without a birth time there is no Rising sign to count houses or years from
    year: chart?.birthTime && year?.timeLord && typeof year.profectionYear === "number" ? year : null,
    birthDate: chart?.birthDate ?? "",
  };
}
/** The birthday behind us and the one ahead, on the reader's own calendar. */
function birthdays(birthDate: string, now: Date): [number, number] | null {
  const d = readBirthDate(birthDate);
  if (!d) return null;
  const on = (y: number) => new Date(y, d[1] - 1, d[2]).getTime(), y = now.getFullYear(), here = on(y) <= now.getTime();
  return here ? [on(y), on(y + 1)] : [on(y - 1), on(y)];
}

/** The next New or Full Moon, whichever comes first, and how many calendar days away it is. */
function nextMoon(sky: Sky, ms: number): { name: string; days: number } {
  const ahead = (t: number) => (sky.lon("Moon", t) - sky.lon("Sun", t) + 360) % 360, a = ahead(ms), full = a < 180;
  let t = ms + (((full ? 180 : 360) - a) / 12.19) * DAY;
  for (let k = 0; k < 8; k++) t -= ((((ahead(t) - (full ? 180 : 0) + 540) % 360) - 180) / 12.19) * DAY;
  const noon = (v: number) => new Date(v).setHours(12, 0, 0, 0);
  return { name: full ? "Full Moon" : "New Moon", days: Math.max(0, Math.round((noon(t) - noon(ms)) / DAY)) };
}

/* ── Retrogrades ───────────────────────────────────────────────────── */
function Loop({ sky, r, ms, id }: { sky: Sky; r: Retrograde; ms: number; id: string }) {
  const p = useMemo(() => loopPicture(sky, r, ms), [sky, r, ms]);
  return (
    <svg className="pic" viewBox="0 0 166 110" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="10" x2="156"><stop offset="0" stopColor="#CBD5E1" stopOpacity="0" /><stop offset=".22" stopColor="#CBD5E1" stopOpacity=".42" /><stop offset=".78" stopColor="#CBD5E1" stopOpacity=".42" /><stop offset="1" stopColor="#CBD5E1" stopOpacity="0" /></linearGradient>
        <radialGradient id={`${id}r`}><stop offset="0" stopColor={LIGHT[r.name]} stopOpacity=".5" /><stop offset="1" stopColor={LIGHT[r.name]} stopOpacity="0" /></radialGradient>
      </defs>
      <g fill="none" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
        <path d={p.before} stroke={`url(#${id}g)`} /><path d={p.after} stroke={`url(#${id}g)`} />
        <path d={p.back} stroke="#F1D694" strokeWidth="5" opacity=".13" /><path d={p.back} stroke="#F1D694" strokeWidth="1.5" />
      </g>
      <circle cx={p.start[0]} cy={p.start[1]} r="2" fill="#F1D694" /><circle cx={p.end[0]} cy={p.end[1]} r="2" fill="#050816" stroke="#F1D694" strokeWidth="1.1" />
      <circle className="run" r="1.9" fill="#fff" opacity="0"><animateMotion dur="7s" repeatCount="indefinite" path={p.back} /><animate attributeName="opacity" dur="7s" repeatCount="indefinite" values="0;1;1;0" keyTimes="0;.12;.88;1" /></circle>
      <circle cx={p.planet[0]} cy={p.planet[1]} r="25" fill={`url(#${id}r)`} /><image href={`${PICS}/${r.name}.webp`} x={p.planet[0] - 21} y={p.planet[1] - 21} width="42" height="42" />
    </svg>
  );
}
/** Seconds each planet stays, and the fade between them. */
const STAY = 8000, FADE = 800;
function Retrogrades({ sky, ms, transits, active, id }: { sky: Sky | null; ms: number; transits: TransitPlanet[]; active: boolean; id: string }) {
  const list = useMemo(() => (sky ? retrogrades(sky, ms) : []), [sky, ms]);
  const [at, setAt] = useState(0), [off, setOff] = useState(false), [taps, setTaps] = useState(0);
  const fade = useRef(0), many = list.length > 1;
  const next = useCallback(() => {
    window.clearTimeout(fade.current); setOff(true);
    fade.current = window.setTimeout(() => { setAt((n) => n + 1); setOff(false); }, FADE);
  }, []);
  useEffect(() => { // counted again after a tap
    if (!many || !active) return;
    const t = window.setInterval(next, STAY);
    return () => window.clearInterval(t);
  }, [many, active, next, taps]);
  useEffect(() => () => window.clearTimeout(fade.current), []);

  const i = list.length ? at % list.length : 0, r = list[i];
  let inside: React.ReactNode;
  if (sky && r) {
    const sign = SIGNS[Math.floor(sky.lon(r.name, r.now ? ms : r.from) / 30)];
    inside = <><Loop key={r.name} sky={sky} r={r} ms={ms} id={id} /><h3>{r.name}</h3><small>{r.now ? `Retrograde in ${sign}` : "Next to turn"}<br />{r.now ? `direct ${dateOf(r.to)}` : `retrograde ${dateOf(r.from)}`}</small></>;
  } else { // the sky map hasn't loaded: the names, as the chart has them
    const names = transits.filter((t) => t.isRetrograde && !t.name.includes("Node")).map((t) => t.name);
    inside = <><div className="pic" style={{ aspectRatio: "166 / 110" }} /><h3>{names.length || "None"}</h3><small>{names.length ? names.join(", ") : "Every planet is direct"}</small></>;
  }
  const card = <><span className="ch">Retrogrades</span><span className={`turn${off ? " off" : ""}`}>{inside}</span>{many && <span className="dd" aria-hidden="true">{list.map((x, k) => <i key={x.name} className={k === i ? "on" : ""} />)}</span>}</>;
  return many ? <button type="button" className="card" onClick={() => { next(); setTaps((n) => n + 1); }}>{card}</button> : <div className="card">{card}</div>;
}

/* ── Time Lord ─────────────────────────────────────────────────────── */
function TimeLord({ year, birthDate, ms, active, id }: { year: ProfectionData | null; birthDate: string; ms: number; active: boolean; id: string }) {
  const card = useRef<HTMLDivElement>(null), [seen, setSeen] = useState(false);
  useEffect(() => { // the year fills up when the reader gets to it, once each visit
    if (!active || !card.current) { setSeen(false); return; }
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); eye.disconnect(); } }, { threshold: 0.6 });
    eye.observe(card.current);
    return () => eye.disconnect();
  }, [active]);
  const span = birthdays(birthDate, new Date(ms)), R = 47;
  const f = year && span ? Math.min(0.999, Math.max(0.004, (ms - span[0]) / (span[1] - span[0]))) : 0;
  const a = f * 2 * Math.PI - Math.PI / 2, x = 83 + R * Math.cos(a), y = 55 + R * Math.sin(a), arc = `M83 ${55 - R}A${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
  const light = LIGHT[year?.timeLord ?? ""] ?? "#94A3B8";
  return (
    <div className={`card year${seen ? " go" : ""}`} ref={card}>
      <span className="ch">Time Lord</span>
      <svg className="pic" viewBox="0 0 166 110" aria-hidden="true">
        <defs>
          <radialGradient id={`${id}l`}><stop offset="0" stopColor={light} stopOpacity=".42" /><stop offset="1" stopColor={light} stopOpacity="0" /></radialGradient>
          <radialGradient id={`${id}s`}><stop offset="0" stopColor="#fff" /><stop offset=".25" stopColor="#F6E3B4" stopOpacity=".85" /><stop offset="1" stopColor="#F1D694" stopOpacity="0" /></radialGradient>
        </defs>
        {year && <circle cx="83" cy="55" r="44" fill={`url(#${id}l)`} />}
        <g fill="none">
          <circle cx="83" cy="55" r={R} stroke="rgba(203,213,225,.2)" />
          {Array.from({ length: 12 }, (_, i) => { const b = (i * Math.PI) / 6 - Math.PI / 2, c = Math.cos(b), s = Math.sin(b), p = (v: number) => v.toFixed(2); return <path key={i} d={`M${p(83 + c * (R - 3))} ${p(55 + s * (R - 3))}L${p(83 + c * (R + 3))} ${p(55 + s * (R + 3))}`} stroke="rgba(203,213,225,.32)" />; })}
          {f > 0 && <><path className="arc" pathLength={1} d={arc} stroke="#F1D694" strokeWidth="5" opacity=".13" /><path className="arc" pathLength={1} d={arc} stroke="#F1D694" strokeWidth="1.6" /></>}
        </g>
        {year && <image href={`${PICS}/${year.timeLord}.webp`} x="45" y="17" width="76" height="76" />}
        {f > 0 && <g className="spark" style={{ "--back": `${(-f * 360).toFixed(2)}deg` } as React.CSSProperties}><circle cx={x} cy={y} r="8" fill={`url(#${id}s)`} /></g>}
      </svg>
      <h3>{year?.timeLord ?? "—"}</h3>
      <small>{year ? <>{ordinal(year.profectionYear)} house year{span && <><br />until {dateOf(span[1])}</>}</> : <>Add a birth time<br />to see yours</>}</small>
    </div>
  );
}

/* ── Transits ──────────────────────────────────────────────────────── */
/** Height of a row, how many show, and how fast the list moves by itself (px a second).
 *  After a touch it rests for REST, then takes EASE to get back up to speed (ms). */
const ROW = 52, SHOWN = 5, DRIFT = 14, REST = 2800, EASE = 2200;
function Transits({ transits, lord, active }: { transits: TransitPlanet[]; lord?: string; active: boolean }) {
  const box = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), at = useRef(0);
  const count = transits.length, loops = count > SHOWN;
  useEffect(() => {
    const el = box.current, list = track.current;
    if (!el || !list || !loops) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches, all = count * ROW, stop = new AbortController(), o = { signal: stop.signal };
    let raf = 0, last = 0, push = 0, wait = 0; // push: what a flick leaves behind, px a second. wait: stays put until then.
    let finger: { id: number; x: number; y: number; at: number; ly: number; lt: number; axis: "" | "x" | "y"; k: number } | null = null;
    const show = () => { at.current = ((at.current % all) + all) % all; list.style.transform = `translate3d(0,${-at.current}px,0)`; };
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t;
      if (finger) return;
      if (Math.abs(push) > DRIFT) { at.current += push * dt; push *= Math.exp(-3.2 * dt); wait = t + REST; }
      else if (t > wait && !still) at.current += DRIFT * (wait ? Math.min(1, (t - wait) / EASE) : 1) * dt;
      else return;
      show();
    };
    el.addEventListener("pointerdown", (e) => {
      if (finger || (e.pointerType === "mouse" && e.button)) return;
      push = 0; finger = { id: e.pointerId, x: e.clientX, y: e.clientY, at: at.current, ly: e.clientY, lt: e.timeStamp, axis: "", k: el.getBoundingClientRect().height / el.offsetHeight || 1 };
    }, o);
    window.addEventListener("pointermove", (e) => {
      const g = finger;
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.axis) { if (Math.hypot(dx, dy) < 6) return; g.axis = Math.abs(dx) > Math.abs(dy) * 1.4 ? "x" : "y"; } // sideways still turns the page
      if (g.axis === "x") return;
      at.current = g.at - dy / g.k; show();
      const gone = Math.max(1, e.timeStamp - g.lt);
      push = push * 0.4 + ((-(e.clientY - g.ly) / g.k / gone) * 1000) * 0.6; g.ly = e.clientY; g.lt = e.timeStamp;
    }, o);
    for (const type of ["pointerup", "pointercancel"] as const) window.addEventListener(type, (e) => {
      if (!finger || e.pointerId !== finger.id) return;
      if (e.timeStamp - finger.lt > 90 || finger.axis !== "y") push = 0; // held still before letting go
      push = Math.max(-2200, Math.min(2200, push)); finger = null; wait = performance.now() + REST;
    }, o);
    el.addEventListener("wheel", (e) => { // the list moves, the page doesn't
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.ctrlKey) return;
      e.preventDefault(); push = 0; at.current += e.deltaY * (e.deltaMode ? 16 : 1); wait = performance.now() + REST; show();
    }, { ...o, passive: false });
    show(); if (active) raf = requestAnimationFrame(frame);
    return () => { stop.abort(); cancelAnimationFrame(raf); };
  }, [loops, count, active]);

  const row = (p: TransitPlanet, key: string, twin = false) => {
    const [text, glow] = colorsOf(p.sign);
    return (
      <div key={key} className={`t${p.name === lord ? " tl" : ""}`} aria-hidden={twin || undefined}>
        <span className="gl" style={{ color: text, textShadow: `0 0 10px ${glow}` }} aria-hidden="true">{GLYPHS[p.name] ?? "•"}</span>
        <span className="nm">{p.name}</span><span className="sg" style={{ color: text }}>{p.sign}</span>
        <span className="dg">{tidy(p.degree)}{p.isRetrograde && <b aria-label="retrograde">℞</b>}</span>
      </div>
    );
  };
  return (
    <section className="tr" aria-label="Transits">
      <div className="th">Transits</div>
      {count ? <div className={`vp${loops ? " loops" : ""}`} ref={box}><div ref={track}>{transits.map((p) => row(p, p.name))}{loops && transits.map((p) => row(p, `${p.name}-2`, true))}</div></div>
        : <p className="none">Calculate your chart to see today’s transits.</p>}
    </section>
  );
}

/* ── The page ──────────────────────────────────────────────────────── */
export default function TodaySkyPanel({ isActive = true }: { /** True while it is on screen: things only move then. */ isActive?: boolean }) {
  const id = `ts${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [saved, setSaved] = useState<SavedSky>({ transits: [], moon: null, year: null, birthDate: "" });
  const [sky, setSky] = useState<Sky | null>(null);
  const [ms, setMs] = useState(() => Date.now());

  useEffect(() => {
    const read = () => { setSaved(readSaved()); setMs(Date.now()); };
    read();
    window.addEventListener(SKY_UPDATED_EVENT, read);
    return () => window.removeEventListener(SKY_UPDATED_EVENT, read);
  }, []);
  useEffect(() => { // each time it comes on screen, and every ten minutes while it stays there
    if (!isActive) return;
    const read = () => { if (!document.hidden) { setSaved(readSaved()); setMs(Date.now()); } };
    read();
    const t = window.setInterval(read, 6e5);
    document.addEventListener("visibilitychange", read);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", read); };
  }, [isActive]);
  useEffect(() => {
    let gone = false;
    loadSky().then((s) => { if (!gone) setSky(s); }).catch((e) => console.error("Couldn't load the sky map", e));
    return () => { gone = true; };
  }, []);

  const { transits, moon, year, birthDate } = saved;
  const find = (n: string) => transits.find((p) => p.name === n), sun = find("Sun"), luna = find("Moon");
  // The Moon as she looks now: 36 pictures, one for every 10° she is ahead of the Sun
  let ahead: number | null = null;
  if (sky) ahead = (sky.lon("Moon", ms) - sky.lon("Sun", ms) + 360) % 360;
  else if (moon) { const half = (Math.acos(1 - (2 * Math.min(100, Math.max(0, moon.illuminationPercent))) / 100) * 180) / Math.PI; ahead = moon.nextEventName === "Full Moon" ? half : (360 - half) % 360; }
  const next = sky ? nextMoon(sky, ms) : moon ? { name: moon.nextEventName, days: Math.round(moon.daysUntilNextEvent) } : null;

  const place = (label: string, glyph: string, sign: string | undefined, p?: TransitPlanet, degree = p?.degree) => (
    <div>
      <p className="lab">{glyph} {label}</p>
      <p className="big" style={{ color: colorsOf(sign)[0] }}>{sign ?? "—"}</p>
      {degree && <p className="det">{tidy(degree)}{p?.house ? <i> · {ordinal(p.house)} house</i> : null}</p>}
    </div>
  );
  return (
    <div className="ts">
      <style jsx global>{`
        .ts { --d: var(--font-display), "Cormorant Garamond", Georgia, serif; --caps: var(--font-caps), Cinzel, Georgia, serif; --ui: var(--font-sans, ui-sans-serif, system-ui, -apple-system, sans-serif); --gold: #F1D694; width: 440px; padding: 0 16px; color: #E2E8F0; font: 400 13px/1.45 var(--ui); text-align: left; -webkit-user-select: none; user-select: none; }
        .ts, .ts * { box-sizing: border-box; font-variant-numeric: lining-nums; } .ts p, .ts h2, .ts h3 { margin: 0; }
        .ts .eye { text-align: center; font: 500 12px/1.4 var(--caps); letter-spacing: .18em; margin-right: -.18em; text-transform: uppercase; color: var(--gold); }
        .ts .day { margin-top: 6px; text-align: center; font: 500 10.5px/1.5 var(--caps); letter-spacing: .2em; margin-right: -.2em; text-transform: uppercase; color: #94A3B8; }
        .ts .top { display: flex; align-items: center; justify-content: space-between; margin-top: 20px; } .ts .top > div:first-child > div + div { margin-top: 16px; }
        .ts .lab { font: 500 10.5px/1.5 var(--caps); letter-spacing: .17em; text-transform: uppercase; color: #94A3B8; }
        .ts .big { font: 500 36px/42px var(--d); } .ts .det { margin-top: 2px; font-size: 13px; color: #A9B6CB; } .ts .det i { font-style: normal; color: #8290A8; }
        .ts .val { font: 500 19px/1.25 var(--d); color: #E2E8F0; }
        .ts .mn { text-align: center; } .ts .mn img { display: block; width: 138px; height: 138px; margin: 0 auto 4px; filter: drop-shadow(0 0 20px rgba(190,205,240,.28)); }
        .ts .ph { display: flex; justify-content: space-between; margin-top: 20px; padding-top: 12px; border-top: 1px solid rgba(203,213,225,.1); } .ts .ph > div + div { text-align: right; }
        .ts .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 24px 0 12px; }
        .ts .card { position: relative; display: block; width: 100%; margin: 0; padding: 15px 15px 17px; border: 1px solid rgba(203,213,225,.2); border-radius: 14px; background: none; color: inherit; font: inherit; text-align: center; -webkit-tap-highlight-color: transparent; }
        .ts button.card { cursor: pointer; touch-action: manipulation; } .ts button.card:focus-visible { outline: 1.5px solid var(--gold); outline-offset: 2px; }
        .ts .ch { display: block; margin-bottom: 8px; font: 500 10.5px/1.4 var(--caps); letter-spacing: .15em; margin-right: -.15em; text-transform: uppercase; color: var(--gold); }
        .ts .pic { display: block; width: 100%; height: auto; overflow: visible; }
        .ts h3 { margin-top: 7px; font: 500 27px/31px var(--d); color: #fff; } .ts small { display: block; margin-top: 4px; font-size: 13px; line-height: 19px; color: #A9B6CB; }
        .ts .turn { display: block; transition: opacity ${FADE}ms; } .ts .turn.off { opacity: 0; }
        .ts .arc { stroke-dasharray: 1 1.1; stroke-dashoffset: 1; } .ts .spark { transform-origin: 83px 55px; transform: rotate(var(--back)); }
        .ts .go .arc { stroke-dashoffset: 0; transition: stroke-dashoffset 2.4s cubic-bezier(.4,0,.2,1) .25s; } .ts .go .spark { transform: rotate(0deg); transition: transform 2.4s cubic-bezier(.4,0,.2,1) .25s; }
        .ts .dd { position: absolute; left: 0; right: 0; bottom: 7px; display: flex; justify-content: center; gap: 6px; } .ts .dd i { width: 3px; height: 3px; border-radius: 50%; background: #94A3B8; opacity: .4; transition: .4s; } .ts .dd .on { background: var(--gold); opacity: 1; }
        .ts .tr { overflow: hidden; border: 1px solid rgba(203,213,225,.2); border-radius: 14px; }
        .ts .th { padding: 13px; text-align: center; font: 500 12px/1.4 var(--caps); letter-spacing: .17em; text-indent: .17em; text-transform: uppercase; color: var(--gold); border-bottom: 1px solid rgba(203,213,225,.1); background: radial-gradient(circle at 18% 0%, rgba(96,165,250,.1), transparent 44%), linear-gradient(145deg, rgba(17,29,52,.92), rgba(8,13,28,.88)); }
        .ts .vp { max-height: ${ROW * SHOWN}px; overflow: hidden; padding: 0 16px; } .ts .vp.loops { height: ${ROW * SHOWN}px; touch-action: none; cursor: grab; } .ts .vp.loops:active { cursor: grabbing; } .ts .vp > div { will-change: transform; }
        .ts .t { display: flex; align-items: center; gap: 12px; height: ${ROW}px; border-bottom: 1px solid rgba(203,213,225,.08); }
        .ts .t .gl { width: 32px; text-align: center; font-size: 20px; } .ts .t .nm { width: 112px; font: 500 11.7px/1.4 var(--caps); letter-spacing: .13em; text-transform: uppercase; color: #E2E8F0; } .ts .tl .nm { color: var(--gold); }
        .ts .t .sg { flex: 1; font: 500 20.5px/1 var(--d); } .ts .t .dg { font-size: 12.5px; letter-spacing: .03em; color: #94A3B8; } .ts .t .dg b { margin-left: 4px; font-weight: 400; color: rgba(252,211,77,.85); }
        .ts .none { padding: 20px 16px; text-align: center; color: #94A3B8; }
        @media (prefers-reduced-motion: reduce) { .ts .run { display: none; } .ts .go .arc, .ts .go .spark, .ts .turn { transition: none; } }
      `}</style>
      <h2 className="eye">Today’s Sky</h2>
      <p className="day" suppressHydrationWarning>{new Date(ms).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>
      <div className="top">
        <div>
          {place("Sun Season", GLYPHS.Sun, sun?.sign, sun)}
          {place("Moon", GLYPHS.Moon, luna?.sign ?? moon?.moonSign, luna, luna?.degree ?? moon?.moonDegree)}
        </div>
        {ahead !== null && (
          <div className="mn">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${PICS}/moon-${String(Math.round(ahead / 10) % 36).padStart(2, "0")}.webp`} alt={`The Moon today${moon ? `, ${moon.phaseName}` : ""}`} draggable={false} />
            {next && <><p className="lab">{next.name}</p><p className="val">{next.days < 1 ? "today" : next.days < 2 ? "tomorrow" : `in ${next.days} days`}</p></>}
          </div>
        )}
      </div>
      {moon && <div className="ph"><div><p className="lab">Phase</p><p className="val">{moon.phaseName}</p></div><div><p className="lab">Illumination</p><p className="val">{moon.illuminationPercent}%</p></div></div>}
      <div className="two">
        <Retrogrades sky={sky} ms={ms} transits={transits} active={isActive} id={id} />
        <TimeLord year={year} birthDate={birthDate} ms={ms} active={isActive} id={id} />
      </div>
      <Transits transits={transits} lord={year?.timeLord} active={isActive} />
    </div>
  );
}
