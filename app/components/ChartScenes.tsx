"use client";

import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { loadSky } from "@/lib/chart/sky";
import { mountOrbits } from "@/lib/chart/orbits";
import { makeCycle, type Slide } from "@/lib/chart/placementHero";
import { readBirthDate } from "@/lib/chart/birthday";
import TodaySkyPanel from "./TodaySkyPanel";
import AstroFriends from "./AstroFriends";

/**
 * THE CHART — one page the reader scrolls through. Sits inside BirthChartPanel.
 *
 *   Charts        who they are. At the top, one thing at a time: chart ruler, profection year, Midheaven, North Node,
 *                 Fortune, Vertex, Chiron, Lilith (lib/chart/placementHero.ts). Under it, every placement by house; tap one
 *                 and it opens to "Coming soon", where an astrologer's writing about it will go.
 *   Wheel         what today's sky is doing to them, on a path for every planet (lib/chart/orbits.ts).
 *   Today's Sky   what is happening up there (TodaySkyPanel.tsx).
 *   Astro Friends (AstroFriends.tsx) opens over it all from the second button.
 *
 * A friend's chart is this same page without Today's Sky, which is never shared: it opens on their birthday at the wheel.
 *
 * The buttons settle at the bottom of the screen. The first one always says where a tap goes next: Wheel, Today, then
 * Return, back to the top. The Chart tab always opens at the top.
 *
 * Everything is laid out on a sheet 440 wide and then scaled to the screen. It leaves room for the pager's tab bar
 * (TABBAR) and the phone's own safe areas. Where the planets are on a date comes from lib/chart/sky.ts (1950 to 2099).
 */

export interface ScenePlacement { name: string; lon: number; rx: boolean }
export interface ChartScenesProps {
  /** Birth planets, Sun to Pluto. */
  planets: ScenePlacement[];
  /** Null when the birth time isn't known: no houses, Rising or Midheaven are drawn then. */
  asc: number | null;
  mc: number | null;
  /** As the reader typed it. Only the date is used, for the profection year and the wheel's Birthday. */
  birth?: { date: string; time: string; place: string };
  /** The points the chart came with: North Node, Vertex, Part of Fortune, Chiron, Lilith. Any may be missing. */
  points?: Record<string, number>;
  active: boolean;
  /** Replaces what the share button does: sending the reader's private link. */
  onShare?: () => void;
  /** True while a friend's chart is over this one: it rests, and stays where it was. */
  covered?: boolean;
  /** Opens a friend's chart from the Friends page. */
  onOpenFriend?: (link: string) => void;
  /** Set when this chart is a friend's. The second button is called `back`. tabs: the app's tab bar is under it. */
  friend?: { name: string; back: string; onBack: () => void; tabs: boolean };
}

/** Height of the tab bar in PagerContainer (.tabbar), without the safe area. Keep them the same. */
const TABS = 56;
const PICS = "/reading";
const RISING = "Rising";

/* ── Vocabulary ─────────────────────────────────────────────────────── */
const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
/** The colour each planet glows in. */
const HUE: Record<string, string> = {
  Sun: "#fbd27f", Moon: "#d3cdea", Mercury: "#c5bccf", Venus: "#f7cdb4", Mars: "#f0866c",
  Jupiter: "#e9c3a0", Saturn: "#ecc793", Uranus: "#bfe6ea", Neptune: "#8fb0f5", Pluto: "#dcb8a4",
};
/** The planet that rules each Rising sign (traditional), Aries to Pisces. */
const RULERS = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
/** By element: Fire, Earth, Air, Water. */
const ELEMENT = ["#FDBA74", "#6EE7B7", "#E2E8F0", "#93C5FD"];
const norm = (a: number) => ((a % 360) + 360) % 360;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const signOf = (l: number) => Math.floor(norm(l) / 30);
const colorOf = (l: number) => ELEMENT[signOf(l) % 4];
const ordinal = (n: number) => n + (["th", "st", "nd", "rd"][n % 10 < 4 && (n < 11 || n > 13) ? n % 10 : 0]);
const degrees = (l: number) => { const d = norm(l) % 30; return `${Math.floor(d)}°${String(Math.floor(((d % 1) + 1e-9) * 60)).padStart(2, "0")}′`; };
/** The Rising picture: a small sun on the horizon. */
const sunrise = (id: string) => `<svg viewBox="0 0 44 44" class="rise" aria-hidden="true"><defs>
<radialGradient id="${id}a" cx=".5" cy="1" r="1"><stop stop-color="#fff3d2"/><stop offset=".22" stop-color="#ffd992"/><stop offset=".55" stop-color="#c97f6a" stop-opacity=".75"/><stop offset="1" stop-color="#27306b" stop-opacity=".9"/></radialGradient>
<radialGradient id="${id}b"><stop stop-color="#ffd992" stop-opacity=".5"/><stop offset="1" stop-color="#ffd992" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}c"><stop stop-color="#ffe9bd" stop-opacity="0"/><stop offset=".5" stop-color="#fff6df"/><stop offset="1" stop-color="#ffe9bd" stop-opacity="0"/></linearGradient>
<clipPath id="${id}d"><path d="M9.5 22a12.5 12.5 0 0 1 25 0z"/></clipPath></defs>
<circle class="halo" cx="22" cy="22" r="21" fill="url(#${id}b)"/><path d="M9.5 22a12.5 12.5 0 0 1 25 0z" fill="url(#${id}a)"/><path d="M9.5 22a12.5 12.5 0 0 0 25 0z" fill="#0a0f2b"/>
<g clip-path="url(#${id}d)"><circle class="sun" cx="22" cy="22" r="5.5" fill="#fff8e6"/></g><path d="M4 22h36" stroke="url(#${id}c)" stroke-width="1.3"/></svg>`;

/* ── The turning planet ─────────────────────────────────────────────── */
interface Surface { w: number; h: number; d: Uint8ClampedArray }
/** [tilt, seconds for one turn, brightness]. Saturn has no surface to turn: it rocks on its rings. */
const SPIN: Record<string, [number, number, number]> = {
  Sun: [-7, 30, 1.06], Moon: [-5, 26, 1.15], Mercury: [-4, 26, 1.08], Venus: [-8, -26, 1.25], Mars: [-14, 22, 1.3],
  Jupiter: [-7, 17, 1.2], Uranus: [-60, 24, 1.15], Neptune: [-20, 20, 1.2], Pluto: [-12, 26, 1.15],
};
const picture = (src: string) => new Promise<HTMLImageElement | null>((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
async function surface(name: string): Promise<Surface | null> {
  const i = await picture(`${PICS}/tex-${name}.webp`);
  if (!i) return null;
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return null;
  c.width = i.width; c.height = i.height; x.drawImage(i, 0, 0);
  return { w: i.width, h: i.height, d: x.getImageData(0, 0, i.width, i.height).data };
}
/** part: only the rows between from and to are worked out; high: how far up the light comes from (0.56 is the usual). */
function makeGlobe(name: string, tex: Surface, D: number, part?: { from: number; to: number; high: number }) {
  const c = document.createElement("canvas"); c.width = c.height = D;
  const x = c.getContext("2d")!, im = x.createImageData(D, D), out = im.data;
  const [tilt, turn, gain] = SPIN[name] ?? [-18, 22, 1.2], a = (tilt * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), sun = name === "Sun", R = D / 2 - 0.5;
  const ease = (p: number, q: number, v: number) => { const k = Math.max(0, Math.min(1, (v - p) / (q - p))); return k * k * (3 - 2 * k); };
  const px: number[][] = [];
  for (let j = Math.floor(part?.from ?? 0), end = Math.min(D, Math.ceil(part?.to ?? D)); j < end; j++) for (let i = 0; i < D; i++) {
    const X = (i + 0.5 - D / 2) / R, Y = (j + 0.5 - D / 2) / R, r = Math.hypot(X, Y);
    if (r > 1.03) continue;
    const z = Math.sqrt(Math.max(0, 1 - r * r)), qx = X * ca + Y * sa, qy = -X * sa + Y * ca;
    const lat = Math.asin(Math.max(-1, Math.min(1, qy))), lon = Math.atan2(qx, z), d = X * -0.52 + Y * -(part?.high ?? 0.56) + z * 0.65;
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


/** Saturn has no surface picture, so its cloud bands are painted. */
function saturnBands(): Surface {
  const w = 256, h = 256, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = (x / w) * Math.PI * 2, v = y / h + 0.004 * Math.sin(a * 3 + y * 0.09), k = 0.8 + 0.13 * Math.sin(v * 70) + 0.07 * Math.sin(v * 171 + 1) + 0.03 * Math.sin(a * 5 + v * 90);
    const i = (y * w + x) * 4; d[i] = 236 * k; d[i + 1] = 208 * k; d[i + 2] = 160 * k; d[i + 3] = 255;
  }
  return { w, h, d };
}
/** Which year of life this is, by birthday: 0 until the first one. */
function ageOn(birthDate: string, day: Date): number | null {
  const d = readBirthDate(birthDate);
  if (!d) return null;
  const age = day.getFullYear() - d[0] - (day.getMonth() + 1 < d[1] || (day.getMonth() + 1 === d[1] && day.getDate() < d[2]) ? 1 : 0);
  return age >= 0 && age < 130 ? age : null;
}

/* ═══════════════════════════════════════════════════════════════════════
   THE ENGINE — draws and moves everything. React only puts the empty stage on screen.
   ═══════════════════════════════════════════════════════════════════════ */
interface Engine { setActive: (on: boolean, stay: boolean) => void; closeFriends: () => void; destroy: () => void }
/** "3:45 PM" from the time as it was typed. */
const clock = (t: string) => { const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t.trim()); return m ? `${Number(m[1]) % 12 || 12}:${m[2]} ${Number(m[1]) < 12 ? "AM" : "PM"}` : t; };
const plainText = (t: string) => t.replace(/[<>&"]/g, "");

function createEngine(root: HTMLDivElement, props: Pick<ChartScenesProps, "planets" | "asc" | "mc" | "birth" | "points">, uid: string, who: { name: string; tabs: boolean } | null, onFriends: (open: boolean) => void): Engine {
  const TABBAR = who && !who.tabs ? 30 : TABS, whose = who ? `${plainText(who.name)}’s` : "";
  /** "Your calling" for the reader, "Ava’s calling" for a friend. */
  const my = (t: string) => (who ? `${whose} ${t.replace(/^Your /, "").replace(/^(Chart|Profection)/, (w) => w.toLowerCase())}` : t);
  const $ = <T extends Element = HTMLElement>(q: string) => root.querySelector(q) as unknown as T;
  const $$ = <T extends Element = HTMLElement>(q: string) => Array.from(root.querySelectorAll(q)) as unknown as T[];
  const stop = new AbortController(), signal = stop.signal;
  const listen = (el: EventTarget, type: string, fn: (e: never) => void, o: AddEventListenerOptions = {}) => el.addEventListener(type, fn as unknown as EventListener, { ...o, signal });
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const natal: Record<string, number> = Object.fromEntries(props.planets.map((p) => [p.name, p.lon]));
  const natalRx = new Set(props.planets.filter((p) => p.rx).map((p) => p.name));
  const { asc, mc } = props, timed = asc !== null;
  const left = asc ?? 0; // Rising, or the start of Aries
  const risingSign = signOf(left);
  const house = (l: number) => (timed ? ((signOf(l) - risingSign + 12) % 12) + 1 : null); // whole-sign houses
  const fit = $<HTMLDivElement>(".sheet"), scroller = $<HTMLDivElement>(".page"), acts = $<HTMLElement>(".acts"), ring = $<HTMLElement>(".ob"), below = $<HTMLElement>(".below");
  const pals = root.querySelector<HTMLElement>(".friends"); // not on a friend's chart
  let active = false, friends = false, opened: string | null = null;

  /* ── Placements ── */
  interface Row { n: string; l: number; h: number | null }
  const rows: Row[] = [...(timed ? [{ n: RISING, l: left, h: 1 }] : []), ...props.planets.map((p) => ({ n: p.name, l: p.lon, h: house(p.lon) }))];
  if (timed) rows.sort((a, b) => (a.h ?? 0) - (b.h ?? 0) || (a.n === RISING ? -1 : b.n === RISING ? 1 : a.l - b.l));
  $(".rows").innerHTML = rows.map((r, i) => {
    const first = !i || (timed && rows[i - 1].h !== r.h);
    return `<div class="item${first && i ? " hl" : ""}" data-n="${r.n}"><button type="button" class="row" aria-expanded="false"><span class="h">${first && r.h ? r.h : ""}</span>${r.n === RISING ? sunrise(`${uid}r`) : `<img class="rp" src="${PICS}/${r.n}.webp" alt="" draggable="false" style="--h:${HUE[r.n]}">`}`
      + `<span class="n"><span>${r.n}</span></span><span class="s" style="color:${colorOf(r.l)}">${SIGNS[signOf(r.l)]}</span><span class="g">${degrees(r.l)}${natalRx.has(r.n) ? "<em> r</em>" : ""}</span></button>`
      // The astrologer's writing will go here, the full width of the lines, in place of these two words
      + `<div class="drop" inert><div class="in"><div class="soon"><span>Coming soon</span></div></div></div></div>`;
  }).join("");
  // The profile above the list
  const slides: Slide[] = [];
  {
    const add = (eye: string, name: string, l: number | null | undefined, art: string, sub?: string) => {
      if (l === null || l === undefined || !Number.isFinite(l)) return;
      const h = house(l);
      slides.push({ eye: eye === "Fated meetings" ? eye : my(eye), name, sign: SIGNS[signOf(l)], color: colorOf(l), art, sub: sub ?? [degrees(l), h ? `${ordinal(h)} house` : ""].filter(Boolean).join(" · ") });
    };
    const at = props.points ?? {}, ruler = timed ? RULERS[risingSign] : "Sun", age = ageOn(props.birth?.date ?? "", new Date());
    add(timed ? "Chart ruler" : "Your Sun", ruler, natal[ruler], ruler, timed ? `Rules ${who ? "their" : "your"} ${SIGNS[risingSign]} Rising · ${ordinal(house(natal[ruler]) ?? 1)} house` : who ? degrees(natal[ruler]) : "Add a birth time to see your chart ruler");
    if (who && props.birth?.time) { // only sent to someone they chose as a Reader
      const d = readBirthDate(props.birth.date);
      if (d) slides.push({ eye: my("Your birth"), name: new Date(d[0], d[1] - 1, d[2]).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }), plain: true, sign: "", color: "#fff", art: "Moon", sub: [clock(plainText(props.birth.time)), plainText(props.birth.place).split(",").slice(0, 2).join(",")].filter(Boolean).join(" · ") });
    }
    if (timed && age !== null) { // one house a year, starting from Rising
      const h = age % 12, sign = (risingSign + h) % 12;
      slides.push({ eye: my("Profection year"), name: `${ordinal(h + 1)} house`, plain: true, sign: SIGNS[sign], color: ELEMENT[sign % 4], art: RULERS[sign], sub: `Age ${age} · ${RULERS[sign]} rules this year` });
    }
    if (timed) add("Your calling", "Midheaven", mc, "mc");
    add("Your direction", "North Node", at["North Node"], "node");
    if (timed) {
      // Fortune: from the Sun to the Moon by day, the Moon to the Sun by night, counted from Rising
      const day = ((natal.Sun - left + 360) % 360) >= 180, d = (natal.Moon - natal.Sun) * (day ? 1 : -1);
      add("Your luck", "Fortune", at["Part of Fortune"] ?? (((left + d) % 360) + 360) % 360, "fortune");
      add("Fated meetings", "Vertex", at.Vertex, "vertex");
    }
    add("Your healing", "Chiron", at.Chiron, "chiron");
    add("Your wild side", "Lilith", at.Lilith, "lilith");
  }
  const heroBtn = $<HTMLButtonElement>(".hero");
  const hero = makeCycle($<HTMLCanvasElement>(".heropic"), heroBtn, $(".dots"), slides, (n) => (n === "Saturn" ? Promise.resolve(saturnBands()) : surface(n)), makeGlobe, still);
  let heroT = 0, heroLast = 0;
  void hero.ready.then(() => { if (signal.aborted) return; hero.draw(heroT, still); $(".heropic").classList.add("on"); });
  listen(heroBtn, "click", () => hero.next());
  const list = $<HTMLDivElement>(".rows"), itemOf = (n: string) => $(`.item[data-n="${n}"]`);
  listen(list, "click", (e: MouseEvent) => {
    const t = e.target as Element, n = t.closest<HTMLElement>(".item")?.dataset.n;
    if (!n) return;
    if (t.closest(".row")) unfold(opened === n ? null : n);
  });
  listen(list, "scroll", () => shade());
  for (const type of ["touchmove", "wheel"]) listen(list, type, () => closeSoon(), { passive: true });

  const orbits = mountOrbits(ring, { natal, asc, mc, born: readBirthDate(props.birth?.date ?? ""), sky: loadSky(), pics: PICS, still, of: whose || undefined });

  /* ── Layout: worked out for the screen it is on ── */
  let sheetScale = 1, rowH = 46;
  const setTop = (q: string, v: number) => { $(q).style.top = `${v}px`; };
  function layout() {
    const W = root.clientWidth, H = root.clientHeight;
    if (!W || !H) return;
    const pad = getComputedStyle($(".insets")), insetT = parseFloat(pad.paddingTop) || 0, insetB = parseFloat(pad.paddingBottom) || 0, room = H - insetT - insetB - TABBAR;
    const k = sheetScale = Math.min(W / 440, room / (W > 520 ? 800 : 666)); // wide screens keep the phone's proportions
    const sheetH = H / k, top = insetT / k, spare = room / k - 666, tall = top > 20;
    fit.style.height = `${sheetH}px`; fit.style.transform = `scale(${k})`;
    const base = sheetH - (TABBAR + insetB) / k - 44 - spare * 0.07;
    // Placements
    const hi = top + (tall ? 12 : 0), air = Math.min(1, spare / 100), from = hi + 248 + 22 * air, h = base - 6 - from, small = (240 + 22 * air) / 262;
    setTop(".hero", hi + 44 * small); setTop(".heropic", hi - 70 * small); // the words over the planet, then the list
    // The list is drawn a little smaller than the space it has
    const tight = 0.94 - 0.04 * air, end = from + (h + 6) * tight, tabs = sheetH - (TABBAR + insetB) / k + 12 / k;
    const lead = Math.max(18, (tabs - end - 34) * 0.28); // the buttons stay close to the list, which leaves room under them
    setTop(".dots", end + lead / 2 - 2); // the dots sit between the list and the buttons
    barRest = end + lead + Math.max(0, Math.min(8, (tabs - end - lead - 58) * 0.3)); barLow = Math.max(barRest, tabs - 12 / k - 35); safeTop = top;
    $(".bar").style.transform = `scale(${k})`;
    if (pals) { // it ends just above the buttons, wherever they were left
      palTop = top + (tall ? 18 : 20) + Math.max(0, Math.min(26, spare * 0.18));
      pals.style.transform = `scale(${k})`; pals.style.top = `${palTop * k}px`;
    }
    // Then the wheel, whose first words show above the tabs, and Today's Sky under it. Each one's stop leaves it just below the status bar.
    const eye = top + (tall ? 30 : 14), one = barRest + 34 + Math.max(8, Math.min(18, (tabs - barRest - 50) / 2)), space = barLow - 26 - eye, two = one + Math.max(space, orbits.fit(space)) + (who ? 4 : 62);
    ring.style.transform = below.style.transform = `scale(${k})`; ring.style.top = `${one * k}px`; below.style.top = `${two * k}px`; below.style.paddingBottom = `${sheetH - barLow + 22}px`;
    stops = [0, (one - eye) * k, who ? Infinity : (two - eye) * k];
    if (who && !touched) scroller.scrollTop = stops[1]; // a friend's opens at the wheel
    scrolled();
    list.style.transform = `scale(${tight})`; list.style.setProperty("--edge", `${260 - 204 / tight}px`); // the same edges as Today's Sky, 16 from each side
    heroBtn.style.transform = $(".heropic").style.transform = small < 0.999 ? `scale(${small})` : "";
    rowH = Math.min(62, h / rows.length);
    // The scroller starts a little above the first row, so that row's glow isn't cut
    const before = 12 + (h - rows.length * rowH) * 0.5;
    list.style.top = `${from - 12 * tight}px`; list.style.height = `${h + 18}px`; list.style.paddingTop = `${before}px`;
    list.style.setProperty("--row", `${rowH}px`); list.style.setProperty("--rs", String(Math.min(1.25, rowH / 46)));
    shade();
  }

  /* ── Scrolling. The buttons settle just above the tabs, the page fades out behind them, and the first one says what comes next. ── */
  let barRest = 794, barLow = 831, safeTop = 62, stops = [0, 754, 1500], part = 0, sunk = false, swap = 0, gliding = 0;
  const WORDS = who ? ["Wheel", "Charts"] : ["Wheel", "Today", "Return"];
  let palTop = 80, touched = false;
  function scrolled() {
    const px = scroller.scrollTop, t = px / sheetScale, m = Math.min(1, t / 70), y = mix(barRest, barLow, m), v = (n: string, p: number) => scroller.style.setProperty(n, `${(p * sheetScale).toFixed(1)}px`);
    acts.style.transform = `translateY(${(y - 10).toFixed(1)}px)`;
    v("--fade-a", mix(-40, safeTop - 20, m)); v("--fade-z", mix(-1, safeTop + (safeTop > 20 ? 7 : 16), m)); v("--fade-b", y - 30 * m); v("--fade-c", y + 1 - 6 * m); v("--fade-d", y + 36); v("--fade-e", y + 46); v("--fade-f", barLow + 23); v("--fade-g", barLow + 34); scroller.style.setProperty("--fade-u", String(who && !who.tabs ? 0 : 1 - m));
    if (sunk !== t > 330) { sunk = t > 330; run(); }
    const now = px < stops[1] * 0.55 ? 0 : px < (stops[1] + stops[2]) / 2 + 40 ? 1 : 2;
    if (now !== part) {
      part = now; window.clearTimeout(swap);
      const word = $(".next span"); word.style.opacity = "0";
      swap = window.setTimeout(() => { word.textContent = friends ? "Charts" : WORDS[part]; word.style.opacity = ""; }, 160);
    }
    arrive();
  }
  /** Astro Friends fades in over the chart, and back out to the same spot. */
  function showFriends(yes: boolean) {
    if (!pals || yes === friends) return;
    onFriends(yes); if (yes) pals.style.height = `${mix(barRest, barLow, Math.min(1, scroller.scrollTop / sheetScale / 70)) - 12 - palTop}px`;
    friends = yes; cancelAnimationFrame(gliding); root.classList.toggle("fr", yes);
    scroller.toggleAttribute("inert", yes); pals.toggleAttribute("inert", !yes); $(".pals").setAttribute("aria-pressed", String(yes));
    window.clearTimeout(swap); $(".next span").textContent = yes ? "Charts" : WORDS[part];
    run(); arrive();
  }
  /** Each part's planets fade in when the reader gets to it. */
  function arrive() {
    const px = scroller.scrollTop, k = sheetScale;
    orbits.show(active && !friends && px > stops[1] * 0.45 && px < stops[2] - 200 * k);
    below.classList.toggle("here", active && !friends && px > Math.min(stops[2] - 330 * k, scroller.scrollHeight - scroller.clientHeight - 60 * k));
  }
  function glideTo(to: number) {
    touched = true;
    cancelAnimationFrame(gliding);
    const from = scroller.scrollTop, end = Math.min(to, scroller.scrollHeight - scroller.clientHeight), t0 = performance.now(), D = still ? 1 : Math.min(1300, 500 + Math.abs(end - from) * 0.7);
    const f = (now: number) => { const u = Math.min(1, Math.max(0, (now - t0) / D)); scroller.scrollTop = from + (end - from) * (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2); if (u < 1) gliding = requestAnimationFrame(f); };
    gliding = requestAnimationFrame(f);
  }
  for (const type of ["touchstart", "wheel"]) listen(scroller, type, () => { touched = true; cancelAnimationFrame(gliding); }, { passive: true });
  listen(scroller, "scroll", () => scrolled(), { passive: true });
  listen($(".next"), "click", () => (friends ? showFriends(false) : glideTo(stops[(part + 1) % WORDS.length])));
  if (pals) listen($(".pals"), "click", () => showFriends(true));
  // A tap on anything that isn't a button moves the words on, so nobody has to reach for the top
  listen(scroller, "click", (e: MouseEvent) => { if ((e.target as Element).closest("button, .item, .below, .hit2, .when2")) return; if (part === 0) hero.next(); else if (part === 1) orbits.next(); });
  /** The list fades out where there is more of it. */
  function shade() {
    list.classList.toggle("up", list.scrollTop > 2);
    list.classList.toggle("down", opened !== null && list.scrollHeight - list.scrollTop - list.clientHeight > 2);
  }
  let foldRaf = 0, closeTimer = 0;
  /** "Coming soon" closes by itself after 3 seconds, counted again if the reader is moving the list. Take this out when there is writing to read. */
  const closeSoon = () => { window.clearTimeout(closeTimer); if (opened !== null) closeTimer = window.setTimeout(() => unfold(null), 3000); };
  /** Opens one placement and closes the other. The rest of the list makes room, and scrolls if it must. */
  function unfold(n: string | null) {
    const before = list.scrollTop;
    for (const i of $$(".item")) {
      const on = i.dataset.n === n;
      i.classList.toggle("open", on); $$(`.item[data-n="${i.dataset.n}"] .row`)[0].setAttribute("aria-expanded", String(on)); $$(`.item[data-n="${i.dataset.n}"] .drop`)[0].toggleAttribute("inert", !on);
    }
    opened = n; closeSoon(); if (n) list.classList.add("long"); // it stays scrollable until it has closed
   
    const it = n ? itemOf(n) : null, began = performance.now();
    cancelAnimationFrame(foldRaf);
    const follow = () => { // keep the opened one in view while it grows, or glide back to the top as it closes
      const k = still ? 1 : Math.min(1, (performance.now() - began) / 520), e = 1 - (1 - k) ** 3;
      if (it) list.scrollTop = Math.max(Math.min(before, it.offsetTop - 14), it.offsetTop + it.offsetHeight + 30 - list.clientHeight);
      else list.scrollTop = before * (1 - e);
      shade();
      if (k < 1) foldRaf = requestAnimationFrame(follow); else if (!it) list.classList.remove("long");
    };
    follow();
  }
  /* ── The top of Placements turns ── */
  let raf = 0;
  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    if (t - heroLast < 45) return; // it turns slowly, so 20 times a second is plenty and kinder to the battery
    heroT += heroLast ? Math.min(0.06, (t - heroLast) / 1000) : 0; heroLast = t; hero.draw(heroT);
  }
  /** Turns only while someone can see it. */
  function run() { cancelAnimationFrame(raf); heroLast = 0; if (active && !friends && !still && !sunk) raf = requestAnimationFrame(frame); }

  /* ── Start ── */
  const ro = new ResizeObserver(layout); ro.observe(root);
  void document.fonts?.ready.then(() => { if (!signal.aborted) layout(); });
  layout();

  let away = 0;
  if (who) orbits.startAtBirth();
  return {
    closeFriends() { scroller.scrollTop = 0; showFriends(false); },
    setActive(on, stay) {
      window.clearTimeout(away);
      if (on !== active) { active = on; run(); arrive(); }
      if (!on && !stay && !who) away = window.setTimeout(() => { showFriends(false); scroller.scrollTop = 0; scrolled(); }, 700); // the Chart tab always opens at the top
    },
    destroy() {
      stop.abort(); hero.stop(); orbits.destroy(); ro.disconnect();
      for (const r of [foldRaf, raf, gliding]) cancelAnimationFrame(r);
      for (const t of [closeTimer, swap, away]) window.clearTimeout(t);
    },
  };
}

/* ═══════════════════════════════════════════════════════════════════════
   THE STAGE
   ═══════════════════════════════════════════════════════════════════════ */

function ChartScenes({ planets, asc, mc, birth, points, active, onShare, covered = false, onOpenFriend, friend }: ChartScenesProps) {
  const root = useRef<HTMLDivElement>(null), engine = useRef<Engine | null>(null), on = useRef([active, covered]), uid = useRef(`ac${Math.random().toString(36).slice(2, 7)}`);
  const share = useRef<() => void>(() => {}), [tell, setTell] = useState<ReactNode>(null);
  const [palsOpen, setPalsOpen] = useState(false), name = friend?.name, tabs = friend?.tabs ?? true;
  on.current = [active && !covered, covered];
  useEffect(() => {
    if (!root.current || !planets.length) return;
    const e = createEngine(root.current, { planets, asc, mc, birth, points }, uid.current, name === undefined ? null : { name, tabs }, setPalsOpen);
    engine.current = e; e.setActive(on.current[0], on.current[1]);
    return () => { e.destroy(); engine.current = null; };
  }, [planets, asc, mc, birth, points, name, tabs]);
  useEffect(() => { engine.current?.setActive(active && !covered, covered); }, [active, covered]);

  return (
    <div className="ac" ref={root}>
      <style jsx global>{`
        .ac { --d: var(--font-display), "Cormorant Garamond", Georgia, serif; --caps: var(--font-caps), Cinzel, Georgia, serif; --ui: var(--font-sans, ui-sans-serif, system-ui, -apple-system, sans-serif); --gold: #F1D694; position: absolute; inset: 0; overflow: hidden; overflow: clip; color: #dfe6f2; font-variant-numeric: lining-nums; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; -webkit-touch-callout: none; }
        .ac *, .ac *::before, .ac *::after { box-sizing: border-box; font-variant-numeric: lining-nums !important; }
        .ac p, .ac h2 { margin: 0; }
        .ac button { appearance: none; margin: 0; border: 0; background: none; font-family: var(--d); cursor: pointer; }
        .ac button:focus-visible, .ac .text:focus-visible { outline: 1.5px solid var(--gold); outline-offset: 2px; border-radius: 10px; }
        .ac img { max-width: none; }
        .ac .insets { position: absolute; visibility: hidden; pointer-events: none; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
        .ac .page { position: absolute; inset: 0; overflow: hidden; scrollbar-width: none; overscroll-behavior: contain; } .ac .page::-webkit-scrollbar { display: none; }
        .ac .page { overflow-x: hidden; overflow-y: auto; touch-action: pan-y; -webkit-overflow-scrolling: touch;
          -webkit-mask-image: linear-gradient(transparent var(--fade-a), #000 var(--fade-z), #000 var(--fade-b), transparent var(--fade-c), transparent var(--fade-d), rgba(0,0,0,var(--fade-u)) var(--fade-e), rgba(0,0,0,var(--fade-u)) var(--fade-f), transparent var(--fade-g)); mask-image: linear-gradient(transparent var(--fade-a), #000 var(--fade-z), #000 var(--fade-b), transparent var(--fade-c), transparent var(--fade-d), rgba(0,0,0,var(--fade-u)) var(--fade-e), rgba(0,0,0,var(--fade-u)) var(--fade-f), transparent var(--fade-g)); }
        .ac .below { position: absolute; left: 50%; width: 440px; margin-left: -220px; transform-origin: 50% 0; }
        .ac .bar { position: absolute; left: 50%; top: 0; width: 440px; height: 0; margin-left: -220px; transform-origin: 50% 0; z-index: 6; }
        .ac .sheet { position: absolute; left: 50%; top: 0; width: 440px; height: 956px; margin-left: -220px; transform-origin: 50% 0; }
        .ac .tint { position: absolute; inset: 0 -60px; pointer-events: none; background: radial-gradient(75% 36% at 50% 27%, var(--el, transparent), transparent 72%); opacity: .06; }
        .ac .veil { position: absolute; inset: 0; pointer-events: none; background: rgba(4,6,17,.14); }

        /* Shared with Your Day: gold spaced capitals */
        .ac .eye { display: block; font: 500 10.5px/1.3 var(--caps); letter-spacing: .24em; margin-right: -.24em !important; text-transform: uppercase; white-space: nowrap; color: rgba(241,214,148,.92); }

        .ac .rise { overflow: visible; fill: none; }
        /* Placements */
        .ac .list { position: absolute; inset: 0; }
        .ac .heropic { position: absolute; left: -60px; max-width: none; pointer-events: none; opacity: 0; transition: opacity 1.1s ease-in-out; transform-origin: 280px 0; } .ac .heropic.on { opacity: 1; } .ac .heropic.off { opacity: 0; }
        .ac .hero { position: absolute; left: 0; width: 440px; height: 219px; padding: 0; color: #fff; transform-origin: 220px 0; }
        .ac .hero .say { position: absolute; left: 0; width: 440px; top: 47px; text-align: center; text-shadow: 0 1px 2px rgba(4,6,17,.75), 0 0 12px rgba(4,6,17,.85), 0 0 26px rgba(4,6,17,.6); transition: opacity 1.1s ease-in-out; } .ac .hero .say.off { opacity: 0; }
        .ac .hero .t { display: inline-flex; gap: .25em; margin: 6px 0 5px; white-space: nowrap; font: 500 36px/42px var(--d); } .ac .hero .t b { font-weight: 500; } .ac .hero .say .eye { display: block; }
        .ac .hero .u { display: block; white-space: nowrap; font: 400 13px/1.4 var(--ui); letter-spacing: .02em; color: #D6DEEA; }
        .ac .dots { position: absolute; left: 50%; translate: -50% 0; display: flex; gap: 8px; pointer-events: none; } .ac .dots i { width: 4px; height: 4px; border-radius: 50%; background: #94A3B8; opacity: .38; transition: opacity .4s, background .4s; } .ac .dots .on { background: var(--gold); opacity: 1; }
        .ac .rows { position: absolute; left: -40px; width: 520px; transform-origin: 260px 0; overflow: hidden; scrollbar-width: none; } .ac .rows::-webkit-scrollbar { display: none; }
        .ac .rows.long { overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding-bottom: 14px; }
        .ac .rows.down { -webkit-mask-image: linear-gradient(#000 calc(100% - 60px), transparent); mask-image: linear-gradient(#000 calc(100% - 60px), transparent); }
        .ac .rows.up { -webkit-mask-image: linear-gradient(transparent, #000 40px); mask-image: linear-gradient(transparent, #000 40px); }
        .ac .rows.up.down { -webkit-mask-image: linear-gradient(transparent, #000 40px, #000 calc(100% - 60px), transparent); mask-image: linear-gradient(transparent, #000 40px, #000 calc(100% - 60px), transparent); }
        .ac .item { position: relative; }
        .ac .row { position: relative; margin-left: var(--edge, 0px) !important; width: calc(520px - 2 * var(--edge, 0px)); height: var(--row, 44px); display: flex; align-items: center; padding: 0; font: 500 22px var(--d); color: #eef2f9; text-align: left; }
        .ac .rp { position: absolute; left: 36px; top: 50%; width: 56px; height: 56px; margin-top: -28px; max-width: none; transform: scale(calc(.88 * var(--rs, 1))); filter: drop-shadow(0 0 7px var(--h)); }
        /* What opens under a placement */
        .ac .drop { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows .52s cubic-bezier(.22,1,.36,1), opacity .3s; } .ac .open .drop { grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows .52s cubic-bezier(.22,1,.36,1), opacity .6s .08s; }
        .ac .drop .in { position: relative; min-height: 0; overflow: hidden; }
        .ac .drop .soon { display: grid; place-items: center; height: 112px; margin: 5px var(--edge, 0px) 17px; border: 1px solid rgba(203,213,225,.2); border-radius: 12px; font: 500 14px/1.4 var(--caps); letter-spacing: .16em; text-indent: .16em; text-transform: uppercase; }
        /* One slow sweep of light across the words once the box is open */
        .ac .soon span { color: transparent; background: linear-gradient(105deg, #E3C47C 0 42%, #FFFDF4 50%, #E3C47C 58% 100%) 100% 0 / 300% 100%; -webkit-background-clip: text; background-clip: text; } .ac .open .soon span { animation: acShimmer 2.3s .3s linear both; }
        @keyframes acShimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }
        .ac .row .h { width: 46px; font-size: 27px; color: var(--gold); }
        .ac .row .n { width: 136px; margin-left: 54px; font: 500 13px/1.4 var(--caps); letter-spacing: .13em; text-transform: uppercase; color: #E2E8F0; transition: color .35s; }
        .ac .row:active .n, .ac .open .row .n { color: var(--gold); }
        .ac .row .s { width: 106px; font-size: 23px; } .ac .row .g { margin-left: auto; font: 400 13px var(--ui); letter-spacing: .03em; color: #94A3B8; white-space: nowrap; }
        .ac .row .rise { position: absolute; left: 42px; width: 44px; height: 44px; transform: scale(var(--rs, 1)); }
        .ac .hl::before { content: ""; position: absolute; top: 0; left: 50%; width: 318px; height: 1px; margin-left: -159px; background: rgba(203,213,225,.14); }

        /* The wheel */
        .ac .ob { position: absolute; left: 50%; width: 440px; height: 0; margin-left: -220px; transform-origin: 50% 0; }
        .ac .ob .art { position: absolute; overflow: visible; aspect-ratio: 1; height: auto; } .ac .ob .art image { pointer-events: none; } .ac .ob .sg { fill: none; stroke: #7484A0; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; } .ac .ob text { font: 500 9.5px var(--caps); letter-spacing: .14em; text-anchor: middle; } .ac .ob .hit2 { fill: transparent; cursor: pointer; }
        .ac .ob .worlds { opacity: 0; transition: opacity .35s; } .ac .ob.here .worlds { opacity: 1; transition: opacity 1.5s ease .1s; } .ac .ob .now { pointer-events: none; transition: opacity .6s; } .ac .ob.off .now { opacity: 0; }
        .ac .ob .grow { stroke-dasharray: 1 1.1; animation: obGrow 1.3s cubic-bezier(.4,0,.2,1) both; } .ac .ob .late { animation: obIn .6s 1s both; } @keyframes obGrow { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } } @keyframes obIn { from { opacity: 0; } }
        .ac .ob .say { position: absolute; left: 0; top: 0; width: 440px; padding: 0; text-align: center; color: #fff; transition: opacity .6s; } .ac .ob.here.off .say { opacity: 0; } .ac .ob .say > span { display: block; white-space: nowrap; } .ac .ob em { font-style: normal; color: var(--gold); }
        .ac .ob .e { font: 500 10.5px/1.4 var(--caps); letter-spacing: .2em; text-indent: .2em; text-transform: uppercase; color: var(--gold); } .ac .ob .h { margin: 5px 0 4px; font: 500 32px/37px var(--d); } .ac .ob .s { font: 400 13px/19px var(--ui); color: #A9B6CB; }
        .ac .ob .dots2 { position: absolute; left: 0; right: 0; top: 100px; display: flex; justify-content: center; gap: 8px; pointer-events: none; } .ac .dots2 i { width: 4px; height: 4px; border-radius: 50%; background: #94A3B8; opacity: .38; transition: opacity .4s, background .4s; } .ac .dots2 .on { background: var(--gold); opacity: 1; }
        .ac .ob .when2 { position: absolute; left: 0; right: 0; height: 44px; display: flex; justify-content: center; align-items: center; gap: 26px; } .ac .ob .arr2 { width: 44px; height: 44px; padding: 0; display: grid; place-items: center; touch-action: manipulation; } .ac .arr2 svg { width: 20px; height: 20px; fill: none; stroke: #94A3B8; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
        .ac .ob .day2 { display: flex; } .ac .ob .day2 button { padding: 0 4.5px; font: 500 23px/44px var(--d); color: #CBD5E1; transition: color .3s; touch-action: manipulation; } .ac .ob .day2 button[aria-pressed="true"] { color: var(--gold); }
        .ac .ob .jump { position: absolute; left: 50%; transform: translateX(-50%); min-width: 120px; height: 28px; padding: 0 14px; white-space: nowrap; font: 500 10.5px/1.4 var(--caps); letter-spacing: .17em; text-indent: .17em; text-transform: uppercase; color: var(--gold); } .ac .ob .jump::before { content: ""; position: absolute; inset: 0 0 -10px; } .ac .no-sky .when2, .ac .no-sky .jump { display: none; }
        /* Today's Sky: its Moon and planets fade in when the reader gets there */
        .ac .below .mn img, .ac .below .pic image { opacity: 0; transition: opacity .35s; } .ac .below.here .mn img, .ac .below.here .pic image { opacity: 1; transition: opacity 1.5s ease .15s; }

        /* Astro Friends */
        .ac .page { transition: opacity .45s; } .ac.fr .page { opacity: 0; pointer-events: none; }
        .ac .friends { position: absolute; left: 50%; width: 440px; margin-left: -220px; transform-origin: 50% 0; opacity: 0; pointer-events: none; transition: opacity .45s; } .ac.fr .friends { opacity: 1; pointer-events: auto; transition: opacity .8s .15s; }

        /* The buttons */
        .ac .acts { position: absolute; left: 0; right: 0; top: 0; pointer-events: none; height: 44px; display: flex; justify-content: center; align-items: flex-end; gap: 10px; transition: opacity .45s; }
        .ac .acts > * { pointer-events: auto; } .ac .join span { transition: opacity .16s; }
        .ac .join { display: flex; width: 236px; height: 34px; border: 1px solid rgba(203,213,225,.2); border-radius: 9px; }
        .ac .acts button { position: relative; flex: 1; height: 100%; padding: 0; font: 500 11px var(--caps); letter-spacing: .15em; text-transform: uppercase; color: #D3DBE8; transition: color .4s, text-shadow .4s; } .ac .acts button::before { content: ""; position: absolute; inset: -6px 0; }
        .ac .join button + button { border-left: 1px solid rgba(203,213,225,.2); } 
        .ac:not(.fr) .acts .next, .ac.fr .acts .pals { color: #fff; text-shadow: 0 0 6px rgba(255,255,255,.6), 0 0 16px rgba(226,235,255,.6), 0 0 30px rgba(200,216,255,.4); }
        .ac .acts .ic { position: absolute !important; bottom: 0; left: calc(50% + 128px); flex: none; display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid rgba(203,213,225,.2); border-radius: 50%; }
        .ac .acts .tell { position: absolute; left: 50%; bottom: 46px; transform: translateX(-50%); padding: 9px 16px; border: 1px solid rgba(203,213,225,.22); border-radius: 12px; background: #0a1029; white-space: nowrap; font: 400 13px/18px var(--ui); color: #E2E8F0; animation: afIn .5s; } .ac .tell b { font-weight: 600; letter-spacing: .08em; color: var(--gold); } .ac .tell a { color: var(--gold); text-underline-offset: 4px; }
        .ac .acts svg { width: 16px; height: 16px; fill: none; stroke: #D3DBE8; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
        @media (prefers-reduced-motion: reduce) { .ac *, .ac *::before, .ac *::after { transition: none !important; animation: none !important; } }
      `}</style>
      <div className="insets" aria-hidden="true" />
      <div className="veil" />
      <div className="page">
      <div className="sheet">
        <div className="tint" />
        <section className="list" aria-label="Placements">
          <canvas className="heropic" aria-hidden="true" />
          <button type="button" className="hero" />
          <span className="dots" aria-hidden="true" />
          <div className="rows" />
        </section>
      </div>
      <section className="ob" aria-label="The wheel" />
      <div className="below">{!friend && <TodaySkyPanel isActive={active && !covered} />}</div>
      </div>
      {!friend && <AstroFriends open={palsOpen && active && !covered} chart={{ planets, asc, mc, birth, points }} onYou={() => engine.current?.closeFriends()} onOpen={onOpenFriend} onScreen={active && !covered} share={share} onTell={setTell} />}
      <div className="bar">
        <nav className="acts" aria-label="Chart pages">
          <div className="join">
            <button type="button" className="next"><span>Wheel</span></button>
            {friend ? <button type="button" onClick={friend.onBack}>{friend.back}</button> : <button type="button" className="pals" aria-pressed="false">Friends</button>}
          </div>
          {tell && <p className="tell" role="status">{tell}</p>}
          {!friend && <button type="button" className="ic" aria-label="Share your chart" onClick={() => (onShare ?? share.current)()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg></button>}
        </nav>
      </div>
    </div>
  );
}

export default React.memo(ChartScenes);
