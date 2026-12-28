import type { Sky } from "./sky";

/**
 * THE WHEEL — a path for every planet, the Moon's innermost. A birth planet stays where it was the day the reader was
 * born; whatever today's sky is doing to it is drawn as one line, and the words at the top say what it is. They take
 * turns, the strongest first; a tap shows the next. Nothing that isn't touching this chart is shown.
 *
 *   The date      moves by the part in gold (day, month, year). Under it, Birthday runs every planet back to the day
 *                 they were born and shows the connections inside the birth chart instead; Back to today returns.
 *   A planet      tapped, shows how far it has gone since they were born, and when it comes back.
 *
 * Drawn 440 wide inside the element it is given; ChartScenes.tsx scales it and says how much room there is.
 */
export interface OrbitsInput {
  /** Birth planets by name, in degrees 0–360. */
  natal: Record<string, number>;
  /** Null without a birth time: no houses, Rising, Midheaven or Time Lord then, and the Moon is left out of the lines. */
  asc: number | null; mc: number | null;
  /** [year, month 1–12, day], or null if it isn't known. */
  born: [number, number, number] | null;
  sky: Promise<Sky>;
  pics: string;
  still: boolean;
  /** Whose chart it is, for a friend's: "Ava’s". Left out, it says "your". */
  of?: string;
}
export interface Orbits {
  /** Lays it out in this much height (440-wide units) and says how much it used. */
  fit: (room: number) => number;
  /** On screen or not: it fades in and moves only while it is. */
  show: (on: boolean) => void;
  /** The next line, as if its words were tapped. */
  next: () => void;
  /** The next time it is shown it runs back to their birthday first. */
  startAtBirth: () => void;
  destroy: () => void;
}

/** Each sign's symbol, drawn (24 × 24). */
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
const SIGNS = Object.keys(SIGN);
/** The planet that rules each sign (traditional), Aries to Pisces. */
const RULERS = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
/** From the middle out. */
const ORDER = ["Moon", "Mercury", "Venus", "Sun", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
const RING: Record<string, number> = Object.fromEntries(ORDER.map((n, i) => [n, 42 + i * 16]));
/** [word in a sentence, colour, word on its own] */
const ASPECT: Record<number, [string, string, string]> = { 0: ["meets", "#FCD34D", "with"], 60: ["supports", "#A7F3D0", "sextile"], 90: ["squares", "#FDBA74", "square"], 120: ["trines", "#6EE7B7", "trine"], 180: ["opposes", "#F87171", "opposite"] };
const ANGLES = [0, 60, 90, 120, 180];
const RISING = "Rising", MIDHEAVEN = "Midheaven";

/* What hits the most: how close it is, how slow the planet, how personal the point it touches. */
const FROM: Record<string, number> = { Sun: 0.6, Mercury: 0.5, Venus: 0.55, Mars: 0.8, Jupiter: 1, Saturn: 1.1, Uranus: 1.1, Neptune: 1.05, Pluto: 1.15 }; // the Moon would change the list every few hours
const TO: Record<string, number> = { Sun: 1.15, Moon: 1.15, [RISING]: 1.15, [MIDHEAVEN]: 1.05, Mercury: 1, Venus: 1, Mars: 1, Jupiter: 0.9, Saturn: 0.9, Uranus: 0.75, Neptune: 0.75, Pluto: 0.75 };
const KIND: Record<number, number> = { 0: 1.1, 60: 0.5, 90: 1, 120: 0.9, 180: 1 };
/** Degrees either side that still count, and how many are shown at most. */
const ORB = 2.5, MOST = 8;
/** Milliseconds each one stays, how long it holds after a tap, and the fade. */
const STAY = 8000, HOLD = 20000, FADE = 600;

const DAY = 864e5, CX = 220, GOLD = "#F1D694";
const mod = (a: number) => ((a % 360) + 360) % 360;
const near = (a: number) => mod(a + 180) - 180;
const apart = (a: number, b: number) => Math.abs(near(a - b));
const signOf = (l: number) => SIGNS[Math.floor(mod(l) / 30)];
const ordinal = (n: number) => n + (["th", "st", "nd", "rd"][n % 10 < 4 && (n < 11 || n > 13) ? n % 10 : 0]);
const midday = (ms: number) => new Date(ms).setHours(12, 0, 0, 0);
const f = (p: number[]) => p.map((v) => v.toFixed(1)).join(" ");

/** a: the planet moving (or the first of two birth planets). b: the birth planet or angle it touches. */
interface Hit { a: string; b: string; angle: number; off: number; weight: number; birth: boolean }

export function mountOrbits(root: HTMLElement, input: OrbitsInput): Orbits {
  const { natal, asc, mc, born, pics, still } = input, timed = asc !== null, your = input.of ?? "your", their = input.of ? "their" : "your", cap = input.of ?? "Your", left = asc ?? 0, names = ORDER.filter((n) => n in natal);
  const uid = `ob${Math.random().toString(36).slice(2, 7)}`;
  const targets: Record<string, number> = { ...natal, ...(timed ? { [RISING]: left } : {}), ...(timed && mc !== null ? { [MIDHEAVEN]: mc } : {}) };
  if (!timed) delete targets.Moon;
  const house = (l: number) => (timed ? ((Math.floor(mod(l) / 30) - Math.floor(left / 30) + 12) % 12) + 1 : null); // whole-sign houses
  const ruler = timed ? RULERS[Math.floor(left / 30)] : "";
  const birthday = born ? new Date(born[0], born[1] - 1, born[2], 12).getTime() : null;

  /* ── The empty stage ── */
  const arrow = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  root.innerHTML = `<svg class="art" viewBox="0 0 440 440" aria-hidden="true"><defs><radialGradient id="${uid}"><stop offset="0" stop-color="#fff"/><stop offset=".22" stop-color="#F6E3B4" stop-opacity=".9"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/></radialGradient></defs><g class="base"></g><g class="now"></g><g class="worlds"></g><g class="now"></g></svg>`
    + `<button type="button" class="say" aria-label="Next"></button><div class="dots2" aria-hidden="true"></div>`
    + `<div class="when2"><button type="button" class="arr2" aria-label="Back">${arrow("m15 5-7 7 7 7")}</button><div class="day2" role="group" aria-label="Date"></div><button type="button" class="arr2" aria-label="Forward">${arrow("m9 5 7 7-7 7")}</button></div><button type="button" class="jump"></button>`;
  const $ = <T extends Element = HTMLElement>(q: string) => root.querySelector(q) as unknown as T;
  const art = $<SVGSVGElement>(".art"), worlds = $<SVGGElement>(".worlds"), layers = Array.from(root.querySelectorAll<SVGGElement>(".now")), say = $<HTMLButtonElement>(".say"), dots = $(".dots2"), jump = $<HTMLButtonElement>(".jump");
  const stop = new AbortController(), on = (el: Element, fn: (e: MouseEvent) => void) => el.addEventListener("click", fn as EventListener, { signal: stop.signal });

  /* ── Drawing. The middle of the wheel is 220, 220. ── */
  const pt = (l: number, r: number): [number, number] => { const a = ((180 + l - left) * Math.PI) / 180; return [CX + r * Math.cos(a), 220 - r * Math.sin(a)]; };
  const pic = (n: string, [x, y]: number[], s: number) => `<image href="${pics}/${n}.webp" x="${(x - s / 2).toFixed(1)}" y="${(y - s / 2).toFixed(1)}" width="${s}" height="${s}"/>`;
  const path = (n: string, o: number) => `<circle cx="${CX}" cy="220" r="${RING[n]}" fill="none" stroke="#CBD5E1" stroke-opacity="${o}"/>`;
  const light = ([x, y]: number[], r: number, o = 1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${uid})" opacity="${o}"/>`;
  const halo = ([x, y]: number[], c: string, late = true) => `<circle class="${late ? "late" : ""}" cx="${x}" cy="${y}" r="13.5" fill="none" stroke="${c}" stroke-width="1.4"/>`;
  const arc = (a: number, b: number, r: number) => `M${f(pt(a, r))}A${r} ${r} 0 ${mod(b - a) > 180 ? 1 : 0} 0 ${f(pt(b, r))}`;
  const grow = (d: string, c: string) => `<path class="grow" pathLength="1" d="${d}" fill="none" stroke="${c}" stroke-width="6" stroke-opacity=".16"/><path class="grow" pathLength="1" d="${d}" fill="none" stroke="${c}" stroke-width="1.6"/>`;
  /** A line between two spots that stops short of both. */
  const line = (a: number[], b: number[], c: string, ga = 14, gb = 14) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (b[0] - a[0]) / d, y = (b[1] - a[1]) / d; return d < ga + gb + 4 ? "" : grow(`M${f([a[0] + x * ga, a[1] + y * ga])}L${f([b[0] - x * gb, b[1] - y * gb])}`, c); };
  const seat = (n: string) => pt(natal[n], RING[n]);
  const spot = (n: string) => (n in natal ? seat(n) : pt(targets[n], 197));
  {
    let o = light([CX, 220], 15, 0.8) + names.map((n) => path(n, 0.13)).join("");
    for (let i = 0; i < 12; i++) { const [x, y] = pt(i * 30 + 15, 206), k = 0.55; o += `<path d="M${f(pt(i * 30, 200))}L${f(pt(i * 30, 206))}" stroke="#CBD5E1" stroke-opacity=".4"/><path class="sg" transform="translate(${(x - 12 * k).toFixed(1)} ${(y - 12 * k).toFixed(1)}) scale(${k})" d="${SIGN[SIGNS[i]]}"/>`; }
    if (timed) o += `<path d="M${f(pt(left, 188))}L${f(pt(left, 195))}" stroke="${GOLD}" stroke-width="1.5" stroke-linecap="round"/>`;
    $(".base").innerHTML = o;
  }
  /** back: how far each planet still is from its place, in degrees. */
  const settle = (back?: (n: string) => number) => {
    worlds.innerHTML = names.map((n) => { const p = pt(natal[n] + (back?.(n) ?? 0), RING[n]); return pic(n, p, 36) + (back ? "" : `<circle class="hit2" data-n="${n}" cx="${p[0]}" cy="${p[1]}" r="15"/>`); }).join("");
  };
  settle();

  /* ── The sky at a moment ── */
  let sky: Sky | null = null, t = Date.now(), goal = t;
  const lon = (n: string, ms: number) => sky!.lon(n, Math.min(sky!.max, Math.max(sky!.min, ms)));
  const same = (a: number, b: number) => midday(a) === midday(b);
  const isToday = () => same(goal, Date.now()), isBirth = (ms: number) => birthday !== null && same(ms, birthday);
  /** The planet that rules the year of life a moment falls in. */
  const lordOf = (ms: number) => {
    if (!timed || !born) return "";
    const d = new Date(ms), age = d.getFullYear() - born[0] - (d.getMonth() + 1 < born[1] || (d.getMonth() + 1 === born[1] && d.getDate() < born[2]) ? 1 : 0);
    return age < 0 ? "" : RULERS[(Math.floor(left / 30) + age) % 12];
  };
  const birthHits: Hit[] = names.filter((n) => n in targets).flatMap((a, i, all) => all.slice(i + 1).flatMap((b) => ANGLES.flatMap((angle): Hit[] => {
    const off = Math.abs(apart(natal[a], natal[b]) - angle), wide = angle === 60 ? 5 : angle % 180 ? 7 : 8;
    return off > wide ? [] : [{ a, b, angle, off, weight: (TO[a] * TO[b]) ** 2 * KIND[angle] * (1 - off / 9), birth: true }];
  }))).sort((x, y) => y.weight - x.weight);
  function hitsAt(ms: number): Hit[] {
    if (!sky || isBirth(ms)) return birthHits.slice(0, MOST);
    const lord = lordOf(ms), out: Hit[] = [];
    for (const a in FROM) { const l = lon(a, ms); for (const b in targets) for (const angle of ANGLES) {
      const off = Math.abs(apart(l, targets[b]) - angle);
      if (off <= ORB) out.push({ a, b, angle, off, birth: false, weight: FROM[a] * TO[b] * KIND[angle] * (1 - off / 3.2) * (off < 0.12 ? 1.25 : 1) * (a === lord || b === lord ? 1.2 : 1) * (b === ruler ? 1.12 : 1) });
    } }
    return out.sort((x, y) => y.weight - x.weight).slice(0, MOST);
  }
  /** The nearest moment a hit is exact, up to 50 days either way; null if it only comes close. */
  function exact(h: Hit, ms: number): number | null {
    const g = (v: number) => Math.abs(apart(lon(h.a, v), targets[h.b]) - h.angle);
    let best: number | null = null;
    for (const dir of [1, -1]) { // downhill first, so it is this pass and not another one
      let v = ms, was = g(v);
      for (let i = 0; i < 100; i++) { const w = v + (dir * DAY) / 2, now = g(w); if (now > was) break; v = w; was = now; }
      for (let s = DAY / 2; s > 6e4; s /= 2) for (const w of [v - s, v + s]) if (g(w) < was) { was = g(w); v = w; }
      if (was < 0.05 && (best === null || Math.abs(v - ms) < Math.abs(best - ms))) best = v;
    }
    return best;
  }
  const longDate = (ms: number, year = false) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", ...(year ? { year: "numeric" } : {}) });
  function timing(h: Hit) {
    const x = exact(h, t);
    if (x === null) return h.off < 1 ? "Less than 1° away" : `About ${Math.round(h.off)}° away`;
    const d = Math.round((midday(x) - midday(t)) / DAY), real = isToday();
    return d === 0 ? (real ? "Exact today" : "Exact this day") : d === 1 && real ? "Exact tomorrow" : d > 0 ? `Exact ${longDate(x)}` : `Was exact ${longDate(x)}`;
  }
  /** When a planet is next where it was at birth. */
  function comesBack(n: string): number | null {
    const step = ({ Moon: 0.5, Sun: 2, Mercury: 1, Venus: 1, Mars: 3 }[n] ?? 10) * DAY, s = (v: number) => near(lon(n, v) - natal[n]);
    let a = t + DAY, x = s(a);
    while (a + step < sky!.max) {
      const b = a + step, y = s(b);
      if (x * y <= 0 && Math.abs(x - y) < 40) { let lo = a, hi = b; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (s(m) * x <= 0) hi = m; else lo = m; } return hi; }
      a = b; x = y;
    }
    return null;
  }

  /* ── What the lines and the words say ── */
  let hits: Hit[] = [], at = 0, chosen: string | null = null, unit: "Month" | "Day" | "Year" = "Day";
  const put = (under: string, over: string) => { layers[0].innerHTML = under; layers[1].innerHTML = over; };
  /** Today's planet on its path, with a short trail showing which way it is going. */
  function mover(n: string) {
    const l = lon(n, t), R = RING[n], p = pt(l, R), back = sky!.speed(n, Math.min(sky!.max, Math.max(sky!.min, t))) < 0 ? 1 : -1;
    let o = "";
    for (let i = 0; i < 14; i++) { const a = l + back * (i * 3 + 3), b = a + back * 3.3; o += `<path d="${arc(Math.min(a, b), Math.max(a, b), R)}" fill="none" stroke="${GOLD}" stroke-width="1.6" stroke-opacity="${(0.75 * (1 - i / 14) ** 1.5).toFixed(3)}"/>`; }
    return { p, under: path(n, 0.3) + o, over: `${light(p, 21, 0.45)}<circle cx="${p[0]}" cy="${p[1]}" r="12.5" fill="#060a1c"/>${pic(n, p, 37)}<circle cx="${p[0]}" cy="${p[1]}" r="13.5" fill="none" stroke="${GOLD}" stroke-width="1.1"/>` };
  }
  const the = (n: string) => (n === "Sun" || n === "Moon" ? `The ${n}` : n);
  function draw() {
    const h = hits[at], birth = isBirth(t) || !sky;
    let eye = "", title = "", sub = "";
    if (chosen && birth) {
      const n = chosen, mine = birthHits.filter((x) => x.a === n || x.b === n).slice(0, 3), hs = house(natal[n]);
      eye = hs ? `${ordinal(hs)} house` : `${cap} birth chart`; title = `${n} in ${signOf(natal[n])}`;
      sub = mine.map((x) => `<span style="color:${ASPECT[x.angle][1]}">${ASPECT[x.angle][2]} ${x.a === n ? x.b : x.a}</span>`).join(" · ") || "No close connections";
      put(path(n, 0.3) + mine.map((x) => line(seat(n), seat(x.a === n ? x.b : x.a), ASPECT[x.angle][1])).join(""), halo(seat(n), "#fff", false));
    } else if (chosen) {
      const n = chosen, l = lon(n, t), hs = house(natal[n]), back = comesBack(n), home = Math.abs(near(l - natal[n])) < 1.5, soon = back !== null && (n === "Moon" || n === "Sun" || back - t < 700 * DAY);
      eye = [`${n} in ${signOf(natal[n])}`, hs ? `${ordinal(hs)} house` : ""].filter(Boolean).join(" · "); title = home ? `${cap} ${n} return` : `Now in ${signOf(l)}`;
      sub = back !== null ? `Comes back to ${your} ${n} ${soon ? longDate(back, true) : new Date(back).toLocaleDateString("en-US", { month: "long", year: "numeric" })}` : `Takes ${{ Uranus: 84, Neptune: 165, Pluto: 248 }[n] ?? 100} years to come back`;
      put(path(n, 0.3) + grow(arc(natal[n], l, RING[n]), GOLD), light(pt(l, RING[n]), 10) + pic(n, seat(n), 46));
    } else if (!h) {
      eye = isToday() ? "Today" : "This day"; title = "A quiet day"; sub = `Nothing close to ${your} chart`; put("", "");
    } else if (h.birth) {
      eye = `${cap} birth chart`; title = `${h.a} <span style="color:${ASPECT[h.angle][1]}">${ASPECT[h.angle][0]}</span> ${h.b}`; sub = `${h.a} in ${signOf(natal[h.a])} · ${h.b} in ${signOf(natal[h.b])}`;
      const a = seat(h.a), b = seat(h.b), c = ASPECT[h.angle][1];
      put(path(h.a, 0.3) + path(h.b, 0.3) + line(a, b, c), halo(a, c) + halo(b, c));
    } else {
      const c = ASPECT[h.angle][1], m = mover(h.a), b = spot(h.b), inside = h.b in natal, lord = lordOf(t), hs = house(lon(h.a, t));
      eye = timing(h); title = `${h.a} <span style="color:${c}">${ASPECT[h.angle][0]}</span> ${your} ${h.b}`;
      sub = `${the(h.a)} is in ${hs ? `${their} ${ordinal(hs)} house` : signOf(lon(h.a, t))}${lord && (h.a === lord || h.b === lord) ? ` · <em>${their} Time Lord</em>` : ""}`;
      const label = inside ? "" : (() => { const [x, y] = pt(targets[h.b], 180); return `<circle class="late" cx="${b[0]}" cy="${b[1]}" r="4" fill="${c}"/><text class="late" x="${x}" y="${y + 3}" fill="${c}">${h.b === RISING ? "AC" : "MC"}</text>`; })();
      put(m.under + line(m.p, b, c, 15, inside ? 14 : 9), m.over + (inside ? halo(b, c) : label));
    }
    say.innerHTML = `<span class="e">${eye}</span><span class="h">${title}</span><span class="s">${sub}</span>`;
    { // a long name is written smaller, so the line always fits
      const el = say.querySelector<HTMLElement>(".h")!, r = document.createRange(); r.selectNodeContents(el);
      const w = (r.getBoundingClientRect().width / (say.getBoundingClientRect().width || 440)) * 440;
      if (w > 412) el.style.fontSize = `${Math.floor((32 * 412) / w)}px`;
    }
    dots.innerHTML = hits.length > 1 ? hits.map((_, i) => `<i class="${!chosen && i === at ? "on" : ""}"></i>`).join("") : "";
    root.classList.remove("off");
  }
  function dateRow() {
    const d = new Date(goal);
    $(".day2").innerHTML = ([["Month", d.toLocaleDateString("en-US", { month: "long" })], ["Day", d.getDate()], ["Year", d.getFullYear()]] as Array<[string, string | number]>)
      .map(([u, v]) => `<button type="button" data-u="${u}" aria-pressed="${u === unit}" aria-label="Move by ${u.toLowerCase()}: ${v}">${v}</button>`).join("");
    jump.textContent = isToday() ? (birthday === null ? "" : "Birthday") : "Back to today";
  }

  /* ── Moving on ── */
  let visible = false, live = true, cycle = 0, swap = 0, raf = 0;
  const wait = (ms: number) => { window.clearTimeout(cycle); if (visible && (hits.length > 1 || chosen)) cycle = window.setTimeout(() => { turn(() => { if (chosen) chosen = null; else at = (at + 1) % hits.length; }); wait(STAY); }, ms); };
  /** Fades out, changes, fades in. */
  function turn(change: () => void, ms = FADE) { window.clearTimeout(swap); cancelAnimationFrame(raf); root.classList.add("off"); swap = window.setTimeout(() => { change(); draw(); }, still ? 0 : ms); }
  const go = (to: number) => { goal = to; live = isToday(); dateRow(); turn(() => { settle(); t = goal; hits = hitsAt(t); at = 0; chosen = null; }, 420); wait(STAY); };
  function step(d: number) {
    if (!sky) return;
    const v = new Date(goal), day = v.getDate();
    if (unit === "Day") v.setDate(day + d);
    else { v.setDate(1); if (unit === "Month") v.setMonth(v.getMonth() + d); else v.setFullYear(v.getFullYear() + d); v.setDate(Math.min(day, new Date(v.getFullYear(), v.getMonth() + 1, 0).getDate())); }
    if (v.getTime() < sky.min || v.getTime() > sky.max) { if (goal >= sky.min && goal <= sky.max) return; v.setTime(sky.min); }
    go(v.getTime());
  }
  /** Birthday: every planet runs back along its path, from where it is to where it was that day. */
  function home() {
    if (birthday === null || !sky) return;
    const from = Object.fromEntries(names.map((n) => [n, near(lon(n, t) - natal[n])]));
    goal = birthday; live = false; dateRow(); window.clearTimeout(cycle); window.clearTimeout(swap); cancelAnimationFrame(raf); root.classList.add("off"); chosen = null;
    const t0 = performance.now(), D = still ? 1 : 2200;
    const frame = (now: number) => {
      const u = Math.min(1, Math.max(0, (now - t0) / D)), e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
      if (u < 1) { settle((n) => from[n] * (1 - e)); raf = requestAnimationFrame(frame); }
      else { settle(); t = goal; hits = hitsAt(t); at = 0; draw(); wait(STAY); }
    };
    raf = requestAnimationFrame(frame);
  }
  const next = () => { if (hits.length < 2 && !chosen) return; turn(() => { if (chosen) chosen = null; else at = (at + 1) % hits.length; }, 350); wait(HOLD); };
  on(say, next);
  on(worlds, (e) => { const n = (e.target as SVGElement).dataset.n; if (n) { turn(() => { chosen = n === chosen ? null : n; }, 350); wait(HOLD); } });
  const [back, fwd] = Array.from(root.querySelectorAll(".arr2"));
  on(back, () => step(-1)); on(fwd, () => step(1));
  on($(".day2"), (e) => { const u = (e.target as Element).closest<HTMLElement>("[data-u]")?.dataset.u; if (u) { unit = u as typeof unit; dateRow(); } });
  on(jump, () => { if (isToday()) home(); else go(Date.now()); });

  const begin = () => { live = true; t = goal = Date.now(); hits = hitsAt(t); at = 0; chosen = null; dateRow(); draw(); if (!visible) root.classList.add("off"); }; // its words still show under the buttons
  const ready = input.sky.then((s) => { sky = s; }).catch(() => { root.classList.add("no-sky"); }).then(() => { if (!stop.signal.aborted) { begin(); if (visible) wait(STAY); } });
  let first = 0, atBirth = false;
  return {
    fit(room) {
      const total = Math.min(740, room), spare = total - 632, s = Math.min(1, 1 + spare / 430), top = 118 + Math.max(0, spare) * 0.2;
      art.style.width = `${440 * s}px`; art.style.left = `${220 - 220 * s}px`; art.style.top = `${top}px`;
      $(".when2").style.top = `${total - 72}px`; jump.style.top = `${total - 28}px`;
      return total;
    },
    show(yes) {
      if (yes === visible) return;
      visible = yes; root.classList.toggle("here", yes); window.clearTimeout(first); window.clearTimeout(cycle);
      if (yes) { // the planets fade in, then the first line draws
        root.classList.add("off");
        first = window.setTimeout(() => void ready.then(() => { if (!visible || stop.signal.aborted) return; if (atBirth && sky && birthday !== null) { atBirth = false; home(); return; } if (live && !same(t, Date.now())) begin(); else draw(); wait(STAY); }), still ? 0 : 1200);
      } else { window.clearTimeout(swap); cancelAnimationFrame(raf); settle(); if (t !== goal) { t = goal; if (sky) hits = hitsAt(t); at = 0; } chosen = null; root.classList.add("off"); }
    },
    next,
    startAtBirth() { atBirth = true; },
    destroy() { stop.abort(); for (const x of [cycle, swap, first]) window.clearTimeout(x); cancelAnimationFrame(raf); root.textContent = ""; },
  };
}
