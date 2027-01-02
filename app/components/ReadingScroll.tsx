"use client";

// FILE: app/components/ReadingScroll.tsx
//
// THE READING, AS ONE SCROLL
//
//   ♥ LOVE · a large title · the five planets in it
//   What We've Gathered               the forecast
//   The Current Transits & You        birth planets inside, moving planets outside, lines where they touch
//   Your Peak Days                    each date fades in with the real moon of that day; the fullest one glows
//   Actionable Guidance               three moves: birth sign, the turning planet, its sign on that date
//   Reading Recap                     then Astrological Sources, Home and Save
//
// The sky darkens and more stars come out the deeper they scroll. Colours come from the page's topic
// variables (--accent, --t1, --metal…). Pictures live in /public/reading.
//
// Opens "reading-v2" (this engine) and "reading-v1" (readings saved before it).

import React, { useEffect, useMemo, useRef, useState } from "react";

const PICS = "/reading";

// ── The reading ──────────────────────────────────────────────────────────────

interface Peak { label: string; lead: string; text: string; date: string | null }
interface Move { label: string; lead: string; text: string; planet: string | null; from: string; to: string }
interface Spot { name: string; longitude: number }
export interface ScrollReading {
  title: string;
  forecast: string;
  chart: string[];
  /** Ask Anything: each idea under its own heading, and headings that fit the question. */
  parts: Array<{ heading: string; text: string }>;
  heads: Partial<Record<"forecast" | "chart" | "peaks" | "moves" | "recap", string>>;
  peaks: Peak[];
  moves: Move[];
  recap: string;
  row: string[];
  natal: Spot[];
  moving: Spot[];
  lines: Array<[string, string]>;
  ascendant: number;
}

const PLANETS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
const HUE: Record<string, string> = {
  Sun: "#fbd27f", Moon: "#d3cdea", Mercury: "#c5bccf", Venus: "#f7cdb4", Mars: "#f0866c",
  Jupiter: "#e9c3a0", Saturn: "#ecc793", Uranus: "#bfe6ea", Neptune: "#8fb0f5", Pluto: "#dcb8a4",
};
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const rows = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const spots = (v: unknown): Spot[] => rows(v)
  .filter((x) => typeof x.name === "string" && typeof x.longitude === "number" && Number.isFinite(x.longitude))
  .map((x) => ({ name: x.name as string, longitude: x.longitude as number }));

/** "December 22–23" → the date closest to when the reading was made (older readings carry no year). */
function guessDate(label: string, near: Date): string | null {
  const m = label.match(/^([A-Za-z]+)\s+(\d{1,2})/);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (!m || month < 0) return null;
  const options = [-1, 0, 1].map((k) => Date.UTC(near.getUTCFullYear() + k, month, Number(m[2]), 12));
  const best = options.sort((a, b) => Math.abs(a - near.getTime()) - Math.abs(b - near.getTime()))[0];
  return new Date(best).toISOString().slice(0, 10);
}

/** Reads pages[0].sections. Returns null for any other layout, so older readings keep their own page. */
export function readScroll(raw: unknown, madeAt: Date = new Date()): ScrollReading | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const v2 = r.layout === "reading-v2";
  if (!v2 && r.layout !== "reading-v1") return null;

  const peaks = rows(r.predictions).map((x): Peak => {
    const lead = text(x.lead);
    if (v2) return { label: text(x.label), lead, text: text(x.text), date: text(x.date) || null };
    const m = lead.match(/^([A-Z][a-z]+ \d{1,2}(?:\s*[–-]\s*(?:[A-Z][a-z]+ )?\d{1,2})?):\s*(.+)$/);
    return { label: m?.[1] ?? "", lead: m?.[2] ?? lead, text: text(x.text), date: m ? guessDate(m[1], madeAt) : null };
  }).filter((x) => x.lead || x.text);

  const moves = rows(r.guidance).map((x): Move => {
    const planet = text(x.planet), from = text(x.from), to = text(x.to);
    const drawn = PLANETS.includes(planet) && !!SIGN[from] && !!SIGN[to];
    return { label: text(x.label), lead: text(x.lead), text: text(x.text), planet: drawn ? planet : null, from, to };
  }).filter((x) => x.lead || x.text);

  const sky = (r.sky && typeof r.sky === "object" ? r.sky : {}) as Record<string, unknown>;
  const stars = rows(r.stars);
  const natal = v2 ? spots(sky.natal) : spots(stars.filter((x) => x.shown === true)).slice(0, 5);
  const view: ScrollReading = {
    title: text(r.title),
    forecast: text(r.forecast),
    chart: (v2 ? [text(r.chart)] : [text(r.natal), text(r.transits)]).filter(Boolean),
    parts: v2 ? rows(r.parts).map((x) => ({ heading: text(x.heading), text: text(x.text) })).filter((x) => x.text) : [],
    heads: Object.fromEntries(Object.entries((r.heads && typeof r.heads === "object" ? r.heads : {}) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1])),
    peaks, moves,
    recap: text(r.recap),
    row: (v2 && Array.isArray(r.row) ? (r.row as unknown[]).filter((x): x is string => typeof x === "string") : natal.map((x) => x.name)).filter((x) => PLANETS.includes(x)).slice(0, 5),
    natal, moving: spots(sky.moving),
    lines: (Array.isArray(sky.lines) ? (sky.lines as unknown[]) : []).filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string"),
    ascendant: typeof r.ascendant === "number" && Number.isFinite(r.ascendant) ? r.ascendant : 0,
  };
  return view.forecast ? view : null;
}

// ── Small pieces ─────────────────────────────────────────────────────────────

const HEART = "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z";

/** Prose with its [[highlights]] in the topic colour. */
function Marked({ children }: { children: string }) {
  return (
    <>
      {children.split(/(\[\[[^[\]]+\]\])/g).map((part, i) =>
        part.startsWith("[[") ? <span key={i} className="rs-mark">{part.slice(2, -2)}</span> : <React.Fragment key={i}>{part}</React.Fragment>)}
    </>
  );
}

function Orn({ heart }: { heart: boolean }) {
  return (
    <div className="rs-orn" aria-hidden="true">
      <i /><b>{heart ? <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d={HEART} /></svg> : "✦"}</b><i />
    </div>
  );
}

/** A section holds still until enough of it is on screen, then plays once. `at` is how far up the screen its top must be. */
function Section({ name, at = 34, children }: { name: string; at?: number; children: React.ReactNode }) {
  const ref = useRef<HTMLElement | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSeen(true); }, { rootMargin: `0px 0px -${at}% 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [at, seen]);
  return <section ref={ref} className={`rs-sec rs-${name}${seen ? " seen" : ""}`}>{children}</section>;
}

/** A planet and its glow, inside a drawing. */
function Orb({ name, x, y, r }: { name: string; x: number; y: number; r: number }) {
  const k = name === "Saturn" ? r * 0.92 : r;
  return (
    <g>
      <circle cx={x} cy={y} r={r * 2.5} fill={`url(#rs-h-${name})`} />
      <image href={`${PICS}/${name}.webp`} x={x - k * 2} y={y - k * 2} width={k * 4} height={k * 4} />
    </g>
  );
}

function OrbGlows({ names }: { names: string[] }) {
  return (
    <defs>
      {[...new Set(names)].map((n) => (
        <radialGradient key={n} id={`rs-h-${n}`}>
          {[0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88, 1].map((s) => (
            <stop key={s} offset={s} stopColor={HUE[n]} stopOpacity={(0.62 * Math.pow(1 - s, 2.1)).toFixed(3)} />
          ))}
        </radialGradient>
      ))}
    </defs>
  );
}

// ── The chart ────────────────────────────────────────────────────────────────

const CX = 180, CY = 122, OUTER = 108, INNER = 70;
const INNER_R: Record<string, number> = { Sun: 13, Saturn: 13, Moon: 11.5, Pluto: 9.5, Mercury: 10 };
const OUTER_R: Record<string, number> = { Sun: 14.5, Venus: 15, Mars: 13, Mercury: 11.5, Pluto: 10 };

/** Planets close together in the sky are nudged apart just enough to be seen. */
function spread(list: Spot[], gap: number): Spot[] {
  const out = list.map((x) => ({ ...x })).sort((a, b) => a.longitude - b.longitude);
  if (out.length < 2) return out;
  for (let k = 0; k < 60; k++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[i], b = out[(i + 1) % out.length];
      const d = (((b.longitude - a.longitude) % 360) + 360) % 360;
      if (d < gap) { a.longitude -= (gap - d) / 2 + 0.05; b.longitude += (gap - d) / 2 + 0.05; moved = true; }
    }
    if (!moved) break;
  }
  return out;
}

function ChartArt({ view }: { view: ScrollReading }) {
  const art = useMemo(() => {
    const pt = (lon: number, d: number): [number, number] => {
      const a = ((180 + lon - view.ascendant) * Math.PI) / 180;
      return [CX + Math.cos(a) * d, CY - Math.sin(a) * d];
    };
    const natal = spread(view.natal, 23).map((p) => ({ ...p, at: pt(p.longitude, INNER), r: INNER_R[p.name] ?? 11 }));
    const moving = spread(view.moving, 17).map((p) => ({ ...p, at: pt(p.longitude, OUTER), r: OUTER_R[p.name] ?? 13 }));
    const lines = view.lines.flatMap(([m, n]) => {
      const a = moving.find((p) => p.name === m), b = natal.find((p) => p.name === n);
      if (!a || !b) return [];
      const [x1, y1] = a.at, [x2, y2] = b.at, d = Math.hypot(x2 - x1, y2 - y1), ra = a.r + 4, rb = b.r + 4;
      if (d < ra + rb + 6) return [];
      const u = (x2 - x1) / d, v = (y2 - y1) / d;
      return [`M${(x1 + u * ra).toFixed(1)} ${(y1 + v * ra).toFixed(1)}L${(x2 - u * rb).toFixed(1)} ${(y2 - v * rb).toFixed(1)}`];
    });
    // Names sit around the edge, left or right of the chart, and never on top of each other.
    const names = [
      ...natal.map((p) => ({ t: `your ${p.name}`, lon: p.longitude, d: OUTER + 10 })),
      ...moving.map((p) => ({ t: p.name, lon: p.longitude, d: OUTER + p.r + 8 })),
    ].map((n) => { const [x, y] = pt(n.lon, n.d); return { t: n.t, x, y: y + 5, right: x >= CX }; });
    for (const right of [true, false]) {
      const side = names.filter((n) => n.right === right).sort((a, b) => a.y - b.y);
      for (let k = 0; k < 40; k++) for (let i = 1; i < side.length; i++) {
        const need = 17 - (side[i].y - side[i - 1].y);
        if (need > 0) { side[i].y += need / 2; side[i - 1].y -= need / 2; }
      }
      // Follow the circle after moving, so a name never lands on a planet.
      for (const n of side) {
        const dy = n.y - 5 - CY, reach = OUTER + 12, x = Math.abs(dy) < reach ? Math.sqrt(reach * reach - dy * dy) : 0;
        n.x = right ? Math.max(n.x, CX + x) : Math.min(n.x, CX - x);
      }
    }
    // Moving planets are wider than the circle, so their neighbours' names step past them.
    for (const n of names) for (const p of moving) {
      if (Math.abs(n.y - 5 - p.at[1]) > p.r + 7) continue;
      const edge = n.right ? p.at[0] + p.r + 7 : p.at[0] - p.r - 7;
      if (n.right === p.at[0] >= CX) n.x = n.right ? Math.max(n.x, edge) : Math.min(n.x, edge);
    }
    return { natal, moving, lines, names };
  }, [view]);

  if (!art.natal.length) return null;
  const planet = (n: string) => PLANETS.includes(n);
  return (
    <svg className="rs-chart" viewBox="0 0 360 252" role="img"
      aria-label={`Your birth chart: ${art.natal.map((p) => p.name).join(", ")}.${art.moving.length ? ` Moving through it now: ${art.moving.map((p) => p.name).join(", ")}.` : ""}`}>
      <OrbGlows names={[...art.natal, ...art.moving].map((p) => p.name).filter(planet)} />
      <circle className="rs-ring" cx={CX} cy={CY} r={OUTER} />
      <circle className="rs-ring in" cx={CX} cy={CY} r={INNER} />
      {art.lines.map((d, i) => <path key={d} className="rs-touch" style={{ "--i": i } as React.CSSProperties} pathLength={1} d={d} />)}
      {art.natal.map((p) => planet(p.name)
        ? <Orb key={p.name} name={p.name} x={p.at[0]} y={p.at[1]} r={p.r} />
        : <path key={p.name} className="rs-point" d={`M${p.at[0]} ${p.at[1] - 7}l3 7-3 7-3-7z`} />)}
      <g className="rs-glide" style={{ transformOrigin: `${CX}px ${CY}px` }}>
        {art.moving.filter((p) => planet(p.name)).map((p) => <Orb key={p.name} name={p.name} x={p.at[0]} y={p.at[1]} r={p.r} />)}
      </g>
      <g className="rs-names">
        {art.names.map((n) => <text key={n.t} x={n.x} y={n.y} textAnchor={n.right ? "start" : "end"}>{n.t}</text>)}
      </g>
    </svg>
  );
}

// ── The moons ────────────────────────────────────────────────────────────────

/** How far the moon is past new, in degrees: 0 new, 90 first quarter, 180 full. */
export function moonAngle(iso: string): number {
  const d = Date.parse(`${iso}T18:00:00Z`) / 86_400_000 + 2440587.5 - 2451545;
  const s = (deg: number) => Math.sin((deg * Math.PI) / 180);
  const L = 218.316 + 13.176396 * d, M = 134.963 + 13.064993 * d, F = 93.272 + 13.22935 * d;
  const Ls = 280.459 + 0.98564736 * d, g = 357.529 + 0.98560028 * d, D = L - Ls;
  const moon = L + 6.289 * s(M) - 1.274 * s(M - 2 * D) + 0.658 * s(2 * D) - 0.186 * s(g) - 0.214 * s(2 * M) - 0.114 * s(2 * F);
  const sun = Ls + 1.915 * s(g) + 0.02 * s(2 * g);
  return (((moon - sun) % 360) + 360) % 360;
}

/** x, y, radius: they climb and grow toward the last date, the way the predictions do. */
const RISE: Record<number, Array<[number, number, number]>> = {
  1: [[202, 66, 46]],
  2: [[112, 92, 28], [286, 60, 46]],
  3: [[58, 104, 21], [164, 82, 31], [310, 58, 48]],
  4: [[40, 106, 17], [118, 92, 23], [212, 75, 31], [334, 54, 45]],
};
const short = (label: string) => label.replace(/\b(January|February|March|April|June|July|August|September|October|November|December)\b/g, (m) => m.slice(0, 3));

function Moons({ peaks }: { peaks: Peak[] }) {
  const moons = peaks.filter((p): p is Peak & { date: string } => !!p.date).slice(0, 4);
  const at = RISE[moons.length];
  if (!at || moons.length !== peaks.length) return null;
  const angle = moons.map((p) => moonAngle(p.date));
  const light = angle.map((a) => (1 - Math.cos((a * Math.PI) / 180)) / 2);
  const brightest = light.indexOf(Math.max(...light));
  const first = at[0], last = at[at.length - 1], second = at[1] ?? last;
  return (
    <svg className="rs-moons" viewBox="0 0 404 142" role="img" aria-label="The moon on each of these dates">
      <defs>
        <linearGradient id="rs-ml"><stop stopColor="#ffe6da" stopOpacity="0" /><stop offset=".2" stopColor="#ffe6da" stopOpacity=".35" /><stop offset="1" stopColor="#ffe6da" stopOpacity=".75" /></linearGradient>
        <radialGradient id="rs-mg"><stop stopColor="#ffece2" stopOpacity=".5" /><stop offset=".4" stopColor="#ffe2d6" stopOpacity=".2" /><stop offset="1" stopColor="#ffe2d6" stopOpacity="0" /></radialGradient>
        <radialGradient id="rs-mp"><stop offset=".36" stopColor="#fff1e6" stopOpacity="0" /><stop offset=".4" stopColor="#fff1e6" stopOpacity=".7" /><stop offset=".52" stopColor="#ffe6d8" stopOpacity=".28" /><stop offset=".75" stopColor="#ffe2d6" stopOpacity=".08" /><stop offset="1" stopColor="#ffe2d6" stopOpacity="0" /></radialGradient>
        <mask id="rs-mm" maskUnits="userSpaceOnUse" x="-40" y="-40" width="560" height="240">
          <rect x="-40" y="-40" width="560" height="240" fill="#fff" />
          {at.map(([x, y, k]) => <circle key={x} cx={x} cy={y} r={k + 5} fill="#000" />)}
        </mask>
      </defs>
      <path className="rs-path" pathLength={1} mask="url(#rs-mm)"
        d={`M-20 ${first[1] + 9}C${first[0] + 40} ${first[1] + 2} ${second[0]} ${second[1] + 4} ${last[0]} ${last[1]}S${last[0] + 90} ${last[1] - 24} 480 ${last[1] - 46}`} />
      {at.map(([x, y, k], i) => (
        <g key={x} className="rs-moon" style={{ "--i": i, transformOrigin: `${x}px ${y}px` } as React.CSSProperties}>
          <circle cx={x} cy={y} r={k * 2.3} fill="url(#rs-mg)" opacity={(0.25 + 0.75 * light[i]).toFixed(2)} />
          {i === brightest && <circle className="rs-pulse" style={{ transformOrigin: `${x}px ${y}px` }} cx={x} cy={y} r={k * 2.5} fill="url(#rs-mp)" />}
          <image href={`${PICS}/moon-${String(Math.round(angle[i] / 10) % 36).padStart(2, "0")}.webp`} x={x - k * 1.03} y={y - k * 1.03} width={k * 2.06} height={k * 2.06} />
          <text x={x} y={y + k + 18} style={{ fontSize: i === at.length - 1 ? 17 : 15 }}>{short(moons[i].label)}</text>
        </g>
      ))}
    </svg>
  );
}

// ── The turning planets ──────────────────────────────────────────────────────

const SIGN: Record<string, string> = {
  Aries: "M12 21V9.5C12 5.5 10 3 7.3 3 5 3 3.5 4.7 3.5 6.8c0 1.9 1.2 3.2 2.9 3.4M12 9.5C12 5.5 14 3 16.7 3 19 3 20.5 4.7 20.5 6.8c0 1.9-1.2 3.2-2.9 3.4",
  Taurus: "M5 3c.6 3.7 3.3 5.6 7 5.6S18.4 6.7 19 3M12 8.6a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4",
  Gemini: "M5 3.5c4.6 2.2 9.4 2.2 14 0M5 20.5c4.6-2.2 9.4-2.2 14 0M9 5v14M15 5v14",
  Cancer: "M20.5 7.6C18 5.3 14.9 4.2 11.6 4.4 7.3 4.6 3.5 6.6 3.5 9.4a2.9 2.9 0 1 0 5.8 0 2.9 2.9 0 0 0-5.8 0M3.5 16.4c2.5 2.3 5.6 3.4 8.9 3.2 4.3-.2 8.1-2.2 8.1-5a2.9 2.9 0 1 0-5.8 0 2.9 2.9 0 0 0 5.8 0",
  Leo: "M10.6 16a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0M9.6 13.8C7.6 11.8 6.4 9.8 6.4 7.7 6.4 5 8.6 3 11.5 3s5.1 2 5.1 4.8c0 3.4-2.9 6.4-2.9 9.8 0 2.1 1 3.4 2.8 3.4 1.3 0 2.3-.6 2.9-1.8",
  Virgo: "M2.6 5.2c1.5 0 2.2 1 2.2 2.6V18M4.8 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7V18M9.9 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7v8.6c0 2.6 1.6 4.4 4.4 4.8M15 11.3c.7-1.7 1.8-2.4 2.9-2.4 1.4 0 2.3 1 2.3 2.5 0 3.3-3.3 6.8-7.3 8.7",
  Libra: "M3 20h18M3 15.6h6.3c-1.7-1.2-2.8-3-2.8-5.1A5.5 5.5 0 0 1 12 5a5.5 5.5 0 0 1 5.5 5.5c0 2.1-1.1 3.9-2.8 5.1H21",
  Scorpio: "M2.6 5.2c1.5 0 2.2 1 2.2 2.6V18M4.8 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7V18M9.9 8.3c.5-2 1.6-3 2.8-3 1.5 0 2.3 1 2.3 2.7v8.6c0 2.2 1.2 3.4 3 3.4 1.6 0 2.8-1 3.3-2.8M18.7 18.3l2.7-1.3 1.2 2.7",
  Sagittarius: "M4.5 19.5 19.2 4.8M10.8 4.5H19.5V13.2M6.6 10.8l6.6 6.6",
  Capricorn: "M3 5c1.8.2 2.8 1.6 2.8 3.8V16M5.8 9c.6-2.6 1.9-4 3.6-4 1.9 0 2.9 1.4 2.9 3.8v7.4c0 2.6-1 4.3-3.2 4.8M12.3 15.6c.4-2.1 1.8-3.4 3.7-3.4 2.1 0 3.6 1.5 3.6 3.6S18.1 19.4 16 19.4c-2 0-3.5-1.4-3.7-3.8",
  Aquarius: "M3 10l3.6-3.4L10.2 10l3.6-3.4L17.4 10 21 6.6M3 17.2l3.6-3.4 3.6 3.4 3.6-3.4 3.6 3.4 3.6-3.4",
  Pisces: "M5.5 3c3.6 5.6 3.6 12.4 0 18M18.5 3c-3.6 5.6-3.6 12.4 0 18M4.5 12h15",
};

/** Tilt in degrees, seconds per turn, brightness. Saturn sways instead of turning, because of its rings. */
const SPIN: Record<string, [number, number, number]> = { Sun: [-7, 34, 1.06], Mercury: [-4, 34, 1.08], Venus: [-8, -30, 1.25], Mars: [-14, 24, 1.3], Jupiter: [-7, 18, 1.2] };

type Surface = { w: number; h: number; d: Uint8ClampedArray };
const surfaces = new Map<string, Promise<Surface | null>>();
const picture = (src: string) => new Promise<HTMLImageElement | null>((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
function surface(name: string): Promise<Surface | null> {
  let p = surfaces.get(name);
  if (!p) {
    p = picture(`${PICS}/tex-${name}.webp`).then((im) => {
      const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
      if (!im || !x) return null;
      c.width = im.width; c.height = im.height; x.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
    }).catch(() => null);
    surfaces.set(name, p);
  }
  return p;
}

/** Works out once where every pixel looks on the surface and how it is lit, then only slides the surface under it. */
function makeGlobe(name: string, tex: Surface, D: number) {
  const c = document.createElement("canvas"); c.width = c.height = D;
  const x = c.getContext("2d")!, im = x.createImageData(D, D), out = im.data;
  const [tilt, turn, gain] = SPIN[name], a = (tilt * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), sun = name === "Sun", R = D / 2 - 0.5;
  const ease = (p: number, q: number, v: number) => { const k = Math.max(0, Math.min(1, (v - p) / (q - p))); return k * k * (3 - 2 * k); };
  const px: number[][] = [];
  for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) {
    const X = (i + 0.5 - D / 2) / R, Y = (j + 0.5 - D / 2) / R, r = Math.hypot(X, Y);
    if (r > 1.03) continue;
    const z = Math.sqrt(Math.max(0, 1 - r * r)), qx = X * ca + Y * sa, qy = -X * sa + Y * ca;
    const lat = Math.asin(Math.max(-1, Math.min(1, qy))), lon = Math.atan2(qx, z), d = X * -0.52 + Y * -0.56 + z * 0.65;
    const rim = Math.min(1, r) ** 7, edge = Math.max(0, Math.min(1, (1 - r) * R + 0.5));
    px.push([
      (j * D + i) * 4, (lon / 6.28318 + 0.5) * tex.w, Math.min(tex.h - 1, Math.max(0, ((lat / 3.14159 + 0.5) * tex.h) | 0)) * tex.w,
      sun ? (0.66 + 0.46 * Math.sqrt(z)) * gain : (0.22 + 0.72 * ease(-0.3, 0.85, d)) * gain,
      sun ? rim * 70 : rim * (0.16 + 0.44 * ease(-0.5, 0.7, d)) * 225,
      255 * edge * (sun ? 1 : Math.min(1, 0.1 + 1.1 * ease(-0.34, 0.55, d) + rim * 0.42)),
    ]);
  }
  return {
    c,
    draw(t: number) {
      const W = tex.w, s = tex.d, off = (((t / turn) % 1) + 1) % 1 * W;
      for (const p of px) {
        const u = (((p[1] - off) % W) + W) % W, a0 = u | 0, f = u - a0, i = (p[2] + a0) * 4, j = (p[2] + ((a0 + 1) % W)) * 4, o = p[0];
        out[o] = (s[i] + (s[j] - s[i]) * f) * p[3] + p[4];
        out[o + 1] = (s[i + 1] + (s[j + 1] - s[i + 1]) * f) * p[3] + p[4] * 0.93;
        out[o + 2] = (s[i + 2] + (s[j + 2] - s[i + 2]) * f) * p[3] + p[4] * 0.88;
        out[o + 3] = p[5];
      }
      x.putImageData(im, 0, 0);
    },
  };
}

/** The planet of one move. Shows a still picture first, then turns while it is on screen. */
function Turning({ name, still }: { name: string; still: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const cv = ref.current, x = cv?.getContext("2d");
    if (still || !cv || !x) return;
    let go = true, raf = 0, last = 0, t = 0, shown = false;
    let globe: ReturnType<typeof makeGlobe> | null = null, extra: HTMLImageElement | null = null;
    const S = 116, q = Math.min(window.devicePixelRatio || 1, 2.5), R = 18.6, m = S / 2;
    cv.width = cv.height = Math.round(S * q);
    const v = parseInt(HUE[name].slice(1), 16), rgb = `${v >> 16},${(v >> 8) & 255},${v & 255}`;
    const frame = (now: number) => {
      if (!go || !shown) return;
      raf = requestAnimationFrame(frame);
      t += last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
      x.setTransform(q, 0, 0, q, 0, 0); x.clearRect(0, 0, S, S);
      const glow = x.createRadialGradient(m, m, 0, m, m, R * 2.9);
      for (let z = 0; z <= 8; z++) glow.addColorStop(z / 8, `rgba(${rgb},${(0.16 * Math.pow(1 - z / 8, 2.5)).toFixed(4)})`);
      x.fillStyle = glow; x.fillRect(0, 0, S, S);
      if (globe) {
        globe.draw(t);
        if (name === "Sun" && extra) for (const [a, k, o] of [[t * 0.05, 0.98, 0.95], [-t * 0.035 + 2, 1.05, 0.5]]) {
          x.save(); x.translate(m, m); x.rotate(a); x.globalAlpha = o; x.drawImage(extra, -R * 2 * k, -R * 2 * k, R * 4 * k, R * 4 * k); x.restore();
        }
        const z = name === "Sun" ? R * 0.885 : R;
        x.drawImage(globe.c, m - z, m - z, z * 2, z * 2);
      } else if (extra) {
        const z = 26;
        x.save(); x.translate(m, m); x.rotate(Math.sin(t * 0.55) * 0.07); x.drawImage(extra, -z, -z, z * 2, z * 2); x.restore();
      }
    };
    const wake = (on: boolean) => { if (on === shown) return; shown = on; last = 0; cancelAnimationFrame(raf); if (on) raf = requestAnimationFrame(frame); };
    let io: IntersectionObserver | null = null;
    void (async () => {
      if (SPIN[name]) {
        const tex = await surface(name);
        if (name === "Sun") extra = await picture(`${PICS}/corona.webp`);
        if (!go || !tex) return;
        globe = makeGlobe(name, tex, Math.round(R * (name === "Sun" ? 1.72 : 2) * q));
      } else {
        extra = await picture(`${PICS}/${name}.webp`);
        if (!go || !extra) return;
      }
      setLive(true);
      if (typeof IntersectionObserver === "undefined") { wake(true); return; }
      io = new IntersectionObserver((e) => wake(e[e.length - 1].isIntersecting));
      io.observe(cv);
    })();
    return () => { go = false; shown = false; cancelAnimationFrame(raf); io?.disconnect(); };
  }, [name, still]);
  return (
    <span className={`rs-turn${live ? " live" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={name === "Saturn" ? "sat" : undefined} src={`${PICS}/${name}.webp`} alt="" draggable={false} />
      <canvas ref={ref} />
    </span>
  );
}

function Glyph({ sign }: { sign: string }) {
  return <svg className="rs-sign" viewBox="0 0 24 24" aria-hidden="true"><path d={SIGN[sign]} /></svg>;
}

function MoveRow({ move, i, still }: { move: Move; i: number; still: boolean }) {
  const lead = move.label ? move.lead.replace(/[.!]+$/, "") : move.lead;
  return (
    <li style={{ "--i": i, "--c": move.planet ? HUE[move.planet] : undefined } as React.CSSProperties}>
      {move.planet && (
        <span className="rs-pair" role="img" aria-label={`Your ${move.planet} in ${move.from}, ${move.planet} moving through ${move.to}`}>
          <Glyph sign={move.from} /><i /><Turning name={move.planet} still={still} /><i /><Glyph sign={move.to} />
        </span>
      )}
      <p><span className="rs-mark">{lead}{move.label && <> <span className="rs-nb">{move.label}.</span></>}</span> {move.text}</p>
    </li>
  );
}

// ── The sky behind it all ────────────────────────────────────────────────────

function DeepSky({ root, star, vars, still }: { root: React.RefObject<HTMLDivElement | null>; star: string; vars: Record<string, string>; still: boolean }) {
  const back = useRef<HTMLDivElement | null>(null), canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const bg = back.current, cv = canvas.current, x = cv?.getContext("2d");
    if (!bg || !cv || !x) return;
    const hex = (k: string) => [1, 3, 5].map((i) => parseInt((vars[k] ?? "#050510").slice(i, i + 2), 16));
    const stops: Array<[number, number[]]> = [[0, hex("--bg-a")], [0.4, hex("--bg-b")], [0.75, hex("--bg-c")], [1, hex("--bg-d")]];
    const tone = (p: number) => {
      const v = Math.max(0, Math.min(1, p)); let i = 0;
      while (i < 2 && v > stops[i + 1][0]) i++;
      const [a, c] = stops[i], [b, d] = stops[i + 1], m = (v - a) / (b - a);
      return `rgb(${c.map((z, k) => (z + (d[k] - z) * m).toFixed(1)).join()})`;
    };
    let W = 0, H = 0, deep = 0, raf = 0, wait = 0;
    const stars = Array.from({ length: 120 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: 0.35 + Math.random() ** 3 * 1.25, t: 0.1 + (0.85 * i) / 120, p: Math.random() * 6.3, s: Math.random() * 0.02 + 0.005 }));
    const paint = () => {
      x.clearRect(0, 0, W, H);
      for (const s of stars) {
        const a = Math.max(0, Math.min(1, (deep - s.t) / 0.12));
        if (!a) continue;
        s.p += s.s;
        x.fillStyle = `rgba(${star},${(a * (0.45 + 0.35 * Math.sin(s.p))).toFixed(3)})`;
        x.beginPath(); x.arc(s.x * W, s.y * H, s.r, 0, 7); x.fill();
      }
    };
    const loop = () => { raf = requestAnimationFrame(loop); if (!document.hidden && deep > 0.1) paint(); };
    const depth = () => {
      wait = 0;
      const r = root.current?.getBoundingClientRect();
      if (!r) return;
      deep = Math.max(0, Math.min(1, -r.top / Math.max(1, r.height - window.innerHeight)));
      bg.style.setProperty("--s1", tone(deep * 0.8)); bg.style.setProperty("--s2", tone(deep * 0.8 + 0.2)); bg.style.setProperty("--gl", (1 - 0.42 * deep).toFixed(3));
      if (still) paint();
    };
    const onScroll = () => { wait ||= requestAnimationFrame(depth); };
    const fit = () => {
      const q = Math.min(window.devicePixelRatio || 1, 2);
      W = cv.clientWidth; H = cv.clientHeight; cv.width = W * q; cv.height = H * q; x.setTransform(q, 0, 0, q, 0, 0);
      depth();
    };
    fit();
    window.addEventListener("resize", fit);
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    if (!still) raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); cancelAnimationFrame(wait); window.removeEventListener("resize", fit); document.removeEventListener("scroll", onScroll, { capture: true }); };
  }, [root, star, vars, still]);
  return <div ref={back} className="rs-sky" aria-hidden="true"><canvas ref={canvas} /></div>;
}

// ── The page ─────────────────────────────────────────────────────────────────

const STAR_WORDS = /\S+/g;
/** 60px, smaller only when the longest word wouldn't fit the screen. */
function titleSize(title: string): string {
  const longest = Math.max(1, ...(title.match(STAR_WORDS) ?? [""]).map((w) => w.length));
  return `min(60px, 15.5vw, calc(min(100vw - 36px, 424px) / ${(longest * 0.54).toFixed(2)}))`;
}

export interface ReadingScrollProps {
  view: ScrollReading;
  heart: boolean;
  /** The topic pill, already drawn by the page. */
  pill: React.ReactNode;
  vars: Record<string, string>;
  star: string;
  reduceMotion: boolean;
  /** Astrological Sources. */
  sources: React.ReactNode;
  saved: boolean;
  saving: boolean;
  saveError: string | null;
  onSave: () => void;
  onHome: () => void;
  /** Anything that belongs between the recap and the buttons: the care note, earlier replies. */
  children?: React.ReactNode;
}

export default function ReadingScroll({ view, heart, pill, vars, star, reduceMotion, sources, saved, saving, saveError, onSave, onHome, children }: ReadingScrollProps) {
  const root = useRef<HTMLDivElement | null>(null);
  return (
    <div ref={root} className={`rs${reduceMotion ? " still" : ""}`}>
      <style>{css}</style>
      <DeepSky root={root} star={star} vars={vars} still={reduceMotion} />
      <div className="rs-in">
        <Section name="first" at={0}>
          {pill}
          <h1 className="rs-title" style={{ fontSize: titleSize(view.title) }}>{view.title}</h1>
          {view.row.length > 0 && (
            <div className="rs-row" role="img" aria-label={`The planets in this reading: ${view.row.join(", ")}`}>
              {view.row.map((n) => (
                <i key={n} style={{ "--c": HUE[n] } as React.CSSProperties}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`${PICS}/${n}.webp`} alt="" draggable={false} />
                </i>
              ))}
            </div>
          )}
          <Orn heart={heart} />
          <h2 className="rs-sub">{view.heads.forecast ?? "What We've Gathered"}</h2>
          <p className="rs-p"><Marked>{view.forecast}</Marked></p>
        </Section>

        {view.chart.length > 0 && (
          <Section name="chartsec">
            <ChartArt view={view} />
            <h2 className="rs-big one">{view.heads.chart ?? "The Current Transits & You"}</h2>
            <Orn heart={heart} />
            {view.parts.length ? (
              <div className="rs-part"><h3>{view.parts[0].heading}</h3><p className="rs-p mid"><Marked>{view.parts[0].text}</Marked></p></div>
            ) : view.chart.map((x, i) => <p key={i} className="rs-p mid"><Marked>{x}</Marked></p>)}
          </Section>
        )}

        {view.parts.slice(1).map((x, i) => (
          <Section key={i} name="part" at={20}>
            <div className="rs-part"><h3>{x.heading}</h3><p className="rs-p mid"><Marked>{x.text}</Marked></p></div>
          </Section>
        ))}

        {view.peaks.length > 0 && (
          <Section name="peaks" at={50}>
            <Moons peaks={view.peaks} />
            <h2 className="rs-big">{view.heads.peaks ?? "Your Peak Days"}</h2>
            <ol className="rs-dates">
              {view.peaks.map((x, i) => (
                <li key={i} style={{ "--i": i } as React.CSSProperties}><span className="rs-mark">{x.label ? `${x.label}: ` : ""}{x.lead}</span> {x.text}</li>
              ))}
            </ol>
          </Section>
        )}

        {view.moves.length > 0 && (
          <Section name="moves" at={50}>
            <h2 className="rs-big two">{view.heads.moves ?? <>Actionable<br />Guidance</>}</h2>
            <ol className="rs-list">{view.moves.map((x, i) => <MoveRow key={i} move={x} i={i} still={reduceMotion} />)}</ol>
          </Section>
        )}

        <Section name="recap">
          <div className="rs-cloud" aria-hidden="true" />
          <h2 className="rs-big two">{view.heads.recap ?? <>Reading<br />Recap</>}</h2>
          <Orn heart={heart} />
          {view.recap && <p className="rs-p recap"><Marked>{view.recap}</Marked></p>}
          {sources}
          <div className="rs-line" aria-hidden="true" />
          {children}
          <div className="rs-end">
            <button type="button" onClick={onHome}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></svg>
              <span>Home</span>
            </button>
            <button type="button" className={saved ? "saved" : undefined} onClick={onSave} disabled={saved || saving}>
              <svg viewBox="0 0 24 24" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeLinejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
              <span aria-live="polite">{saved ? "Saved" : saving ? "Saving…" : "Save"}</span>
            </button>
          </div>
          {saveError && <p className="rs-error" role="alert">{saveError}</p>}
        </Section>
      </div>
    </div>
  );
}

const css = `
  .rr.rr-scroll { background: var(--bg-a); isolation: isolate; }
  .rs { position: relative; }
  .rs, .rs * { font-variant-numeric: lining-nums !important; }
  .rs-sky { position: fixed; inset: 0; z-index: -1; pointer-events: none;
    background: radial-gradient(75% 42% at 18% 4%, rgba(var(--t1), calc(.24*var(--gl,1))), transparent 75%), radial-gradient(80% 45% at 90% 30%, rgba(var(--t2), calc(.17*var(--gl,1))), transparent 75%), radial-gradient(90% 40% at 60% 100%, rgba(var(--t1), calc(.1*var(--gl,1))), transparent 75%), linear-gradient(180deg, var(--s1, var(--bg-a)), var(--s2, var(--bg-b))); }
  .rs-sky canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .rs-in { position: relative; z-index: 1; animation: rsIn .78s cubic-bezier(.22,1,.36,1) both; max-width: 460px; margin: 0 auto; }
  .rs-sec { position: relative; padding: 54px 18px; container-type: inline-size; }
  .rs-first { padding-top: calc(env(safe-area-inset-top) + 74px); text-align: center; }
  .rs-recap { margin-top: 20px; padding-top: 104px; padding-bottom: calc(env(safe-area-inset-bottom) + 44px); }

  .rs h1, .rs h2 { margin: 0; color: #fff; text-align: center; text-shadow: 0 2px 5px rgba(0,0,0,.9), 0 5px 18px rgba(0,0,0,.72); }
  .rs .pill { margin: 0 auto 24px; }
  .rs .rs-title { font-family: var(--display); font-weight: 500; line-height: 1.02; letter-spacing: -.01em; text-wrap: balance; }
  .rs .rs-sub { margin-bottom: 22px; font: italic 500 27px/1.2 var(--display); color: var(--metal-hi); text-shadow: none; }
  .rs .rs-big { font: 500 clamp(38px, 11.2cqw, 49px)/1.04 var(--display); letter-spacing: -.01em; white-space: nowrap; }
  .rs .rs-big.one { margin: 8px -10px 14px; font-size: clamp(27px, 8.35cqw, 37px); }
  .rs .rs-big.two { font-size: 58px; line-height: 1; }
  .rs .rs-recap .rs-big.two { font-size: 66px; line-height: .98; letter-spacing: -.015em; }
  .rs-peaks .rs-big { margin: 4px 0 12px; }
  .rs-moves .rs-big { margin-bottom: 26px; }
  .rs-recap .rs-big { margin-bottom: 20px; }

  .rs-orn { display: flex; align-items: center; justify-content: center; gap: 14px; margin-bottom: 12px; }
  .rs-orn i { width: 70px; height: 1px; background: linear-gradient(90deg, transparent, rgba(var(--metal), .6)); }
  .rs-orn i:last-child { transform: scaleX(-1); }
  .rs-orn b { font-weight: 400; font-size: 12px; line-height: 1; color: rgba(var(--metal), .9); text-shadow: 0 0 12px rgba(var(--t1), .5); }
  .rs-orn svg { display: block; }
  .rs-first .rs-orn { margin: 34px 0 14px; }

  .rs .rs-p { margin: 0; font: 500 19px/1.7 var(--display); color: var(--txt); text-align: justify; text-align-last: left; hyphens: manual; -webkit-hyphens: manual; }
  .rs .rs-p.mid { font-size: 20px; line-height: 1.46; letter-spacing: -.005em; }
  .rs .rs-p.mid + .rs-p.mid { margin-top: 14px; }
  .rs .rs-part h3 { margin: 0 0 10px; font: 500 25px/1.2 var(--display); color: #fff; text-align: center; text-wrap: balance; text-shadow: 0 2px 5px rgba(0,0,0,.9), 0 5px 18px rgba(0,0,0,.72); }
  .rs-sec.rs-part { padding-top: 0; padding-bottom: 40px; }
  .rs .rs-p.recap { position: relative; font-size: 23px; line-height: 1.55; font-style: italic; color: var(--txt-hi); }
  .rs-mark { color: var(--accent); font-weight: 600; }
  .rs-p.recap .rs-mark { font-weight: 500; }
  .rs-nb { white-space: nowrap; }

  .rs-row { display: flex; justify-content: center; height: 40px; margin-top: 28px; }
  .rs-row i { position: relative; width: 40px; height: 40px; }
  .rs-row i::before { content: ""; position: absolute; inset: -24px; border-radius: 50%; background: radial-gradient(closest-side, color-mix(in srgb, var(--c) 42%, transparent), color-mix(in srgb, var(--c) 14%, transparent) 48%, transparent); }
  .rs-row img { position: absolute; left: 50%; top: 50%; width: 58px; height: 58px; max-width: none; transform: translate(-50%, -50%); }

  .rs-chart { display: block; height: 196px; width: auto; max-width: 100%; margin: 0 auto; overflow: visible; }
  .rs-ring { fill: none; stroke: rgba(var(--metal), .34); stroke-width: .8; } .rs-ring.in { stroke: rgba(var(--metal), .2); }
  .rs-point { fill: var(--metal-hi); filter: drop-shadow(0 0 4px rgba(var(--metal), .8)); }
  .rs-touch { fill: none; stroke: var(--accent); stroke-width: 1; stroke-dasharray: 1; opacity: .75; animation: rsDraw 1.4s ease calc(2.6s + var(--i)*.5s) both; }
  .rs-glide { animation: rsGlide 3s cubic-bezier(.2,.6,.2,1) .2s both; }
  .rs-names text { font: italic 500 16px var(--display); fill: var(--label-c); }
  .rs-names { animation: rsIn 1s ease 2.6s both; }

  .rs-moons { display: block; width: 100%; height: auto; overflow: visible; }
  .rs-moons text { font: italic 500 15px var(--display); fill: var(--label-c); text-anchor: middle; }
  .rs-path { fill: none; stroke: url(#rs-ml); stroke-width: 1.1; stroke-dasharray: 1; animation: rsDraw 2.6s cubic-bezier(.4,0,.2,1) .2s both; }
  .rs-moon { animation: rsMoon 1.4s cubic-bezier(.2,.7,.2,1) calc(.4s + var(--i)*.6s) both; }
  .rs-pulse { animation: rsPulse 5.6s ease-in-out infinite; }
  .rs-dates, .rs-list { list-style: none; margin: 0; padding: 0; }
  /* each date's words fade in with its own moon: same start, same length */
  .rs-dates li { font: 500 20px/1.46 var(--display); letter-spacing: -.005em; color: var(--txt-hi); animation: rsIn 1.4s cubic-bezier(.2,.7,.2,1) calc(.4s + var(--i)*.6s) both; }
  .rs-dates li + li { margin-top: 11px; }

  .rs-list li { position: relative; display: flex; align-items: center; gap: 16px; animation: rsIn 1.1s ease calc(.2s + var(--i)*1.15s) both; }
  .rs-list li + li { margin-top: 37px; }
  .rs-list li + li::before { content: ""; position: absolute; left: 0; right: 0; top: -19px; }
  .rs-list li + li::before, .rs-line { height: 1px; background: linear-gradient(90deg, transparent, rgba(var(--metal), .5) 28%, rgba(var(--metal), .5) 72%, transparent); }
  .rs-list p { flex: 1; min-width: 0; margin: 0; font: 500 20px/1.42 var(--display); letter-spacing: -.005em; color: var(--txt-hi); }
  .rs-pair { flex: none; width: 52px; display: flex; flex-direction: column; align-items: center; }
  .rs-pair > i { width: 1px; height: 19px; background: var(--c); opacity: .6; margin: 6px 0; transform-origin: 50% 0; animation: rsGrow .9s ease calc(.7s + var(--i)*1.15s) both; }
  .rs-pair > i:last-of-type { transform-origin: 50% 100%; }
  .rs-sign { width: 27px; height: 27px; }
  .rs-sign path { fill: none; stroke: color-mix(in srgb, var(--c) 45%, #fff); stroke-width: 1.15; stroke-linecap: round; stroke-linejoin: round; }
  .rs-turn { position: relative; width: 38px; height: 38px; }
  .rs-turn img { position: absolute; left: 50%; top: 50%; width: 74px; height: 74px; max-width: none; transform: translate(-50%, -50%); }
  .rs-turn img.sat { width: 52px; height: 52px; }
  .rs-turn canvas { position: absolute; left: 50%; top: 50%; width: 116px; height: 116px; margin: -58px 0 0 -58px; pointer-events: none; }
  .rs-turn.live img { opacity: 0; }

  .rs-cloud { position: absolute; left: 0; right: 0; top: -60px; height: 460px; pointer-events: none; animation: rsIn 2.8s ease .2s both;
    background: radial-gradient(54% 44% at 40% 46%, rgba(var(--t1), .2), transparent), radial-gradient(48% 38% at 66% 60%, rgba(var(--t2), .2), transparent), radial-gradient(34% 26% at 50% 52%, rgba(var(--metal), .13), transparent); }
  .rs-recap > :not(.rs-cloud) { position: relative; }
  .rs .sources { padding: 0; margin-top: 18px; text-align: center; }
  .rs .src-list { transition: grid-template-rows .45s cubic-bezier(.3,0,.2,1), opacity .4s, visibility .45s; opacity: 0; visibility: hidden; text-align: center; }
  .rs .src-list.open { opacity: 1; visibility: visible; }
  .rs .src { margin: 0; padding: 6px 8px; border-radius: 0; background: none; }
  .rs .src b { font: 600 9.5px/1.3 var(--caps); letter-spacing: .17em; color: var(--accent); }
  .rs .src b span { display: none; }
  .rs .src p { margin: 3px 0 0; font: 500 16px/1.25 var(--display); color: var(--txt); text-wrap: balance; }
  .rs-line { margin: 26px 0 0; }
  .rs .care-note, .rs .fu { margin-top: 30px; }

  .rs-end { display: flex; justify-content: center; gap: 52px; margin-top: 40px; }
  .rs-end button { min-width: 64px; min-height: 56px; padding: 0; border: 0; background: none; display: grid; justify-items: center; align-content: center; gap: 8px; cursor: pointer; color: var(--metal-hi); -webkit-tap-highlight-color: transparent; }
  .rs-end button:disabled { cursor: default; }
  .rs-end button:active { opacity: .6; }
  .rs-end button:focus-visible { outline: 2px solid var(--metal-hi); outline-offset: 3px; border-radius: 10px; }
  .rs-end svg { width: 25px; height: 25px; stroke-width: 1.6; }
  .rs-end .saved svg { filter: drop-shadow(0 0 7px rgba(var(--metal), .55)); }
  .rs-end span { font: 500 17px/1 var(--display); color: var(--txt-hi); }
  .rs-error { margin: 14px 0 0; text-align: center; font-size: 13px; color: #fca5a5; }

  /* paragraphs are read in from the top, once */
  .rs-sec .rs-p { -webkit-mask: linear-gradient(#000 0 42%, transparent 58% 100%) 0 100% / 100% 240% no-repeat; mask: linear-gradient(#000 0 42%, transparent 58% 100%) 0 100% / 100% 240% no-repeat; animation: rsSweep 2.4s cubic-bezier(.33,0,.2,1) .7s both; }
  .rs-sec:not(.seen) *, .rs-sec:not(.seen) *::before { animation-play-state: paused !important; }

  @keyframes rsSweep { from { -webkit-mask-position: 0 100%; mask-position: 0 100%; } to { -webkit-mask-position: 0 0; mask-position: 0 0; } }
  @keyframes rsIn { from { opacity: 0; } to { opacity: 1; } }
  @keyframes rsDraw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
  @keyframes rsGrow { from { transform: scaleY(0); } to { transform: none; } }
  @keyframes rsGlide { from { transform: rotate(46deg); } to { transform: none; } }
  @keyframes rsMoon { from { opacity: 0; transform: translateY(12px) scale(.94); } }
  @keyframes rsPulse { 0%, 100% { opacity: .12; transform: scale(.94); } 50% { opacity: .95; transform: scale(1.05); } }
  .rs.still *, .rs.still *::before { animation: none !important; }
  .rs.still .rs-p { -webkit-mask: none; mask: none; }
  .rs.still .rs-pulse { opacity: .5; }
  @media (prefers-reduced-motion: reduce) { .rs *, .rs *::before { animation: none !important; } .rs .rs-p { -webkit-mask: none; mask: none; } .rs-pulse { opacity: .5; } }
`;
