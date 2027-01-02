// lib/reading/askEngine.ts
// ═════════════════════════════════════════════════════════════════════════════
// ASK ANYTHING
//
// Its own engine, because a question can be about anything: today, a birth chart, next spring, a person, a decision, why last
// year was so hard. The topic readings always look three weeks ahead and always bring dates. This one doesn't.
//
//   1. understand()   what are they asking, and about WHEN? (a quick model call, with a plain-code backup)
//   2. gather()       only the astrology for that: the day itself with its hours, a longer stretch, the months ahead for
//                     "when will…", or the birth chart alone
//   3. write          the answer first, then whatever parts this question needs. Nothing is there just to fill a slot
//   4. check          it answers what was asked, in the time they asked about, with only what was calculated
//
// jxlEngine.ts hands every "ask-anything" question here, so handler.ts doesn't change. Server-only (Swiss Ephemeris).
// ═════════════════════════════════════════════════════════════════════════════

import { assessRisk } from "@/lib/crisisDetection";
import { buildMoonVoiceBlock } from "@/lib/signVoice";
import { safeTimeZone } from "@/lib/dailyMoments";
import { badDates, callModel, dropBadDates, fitWords, OFFICE, tidyHighlights, vagueIn, HOUSE_SCENE, RETRO_MEANS, type ChartSky, type JxlAskBody, type JxlResult } from "./jxlEngine";
import { buildStars, buildRetrogrades, dateLabel, addDays, rangeLabel, readPlacements, type DateWindow, type NatalPlacement } from "./readingWindows";
import type { ForecastWindow } from "./engine";
import { placementLongitude } from "./stationContacts";
import { findStories, readPoints, signatureOf, withWholeSignHouses, SIGNS, type ChartPoints, type Story, type StoryTopic } from "./stories";
import { belongsTo, OWNS } from "./topicSort";
import type { TopicOwns } from "./topics/types";

const NL = "\n", DAY_MS = 86_400_000, FLAGS = 4 | 256;
const msToJd = (ms: number) => ms / DAY_MS + 2440587.5;
const norm = (l: number) => ((l % 360) + 360) % 360;
const signed = (a: number, b: number) => ((((a - b + 540) % 360) + 360) % 360) - 180;
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n > 3 && n < 21 ? 0 : n % 10] ?? "th"}`;
const clean = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const plain = (t: string) => t.replace(/\[\[|\]\]/g, "");
const count = (t: string) => plain(t).split(/\s+/).filter(Boolean).length;

// ── 1. What they're asking ───────────────────────────────────────────────────

/**
 * day      one day, or a few in a row: today, tonight, tomorrow, this weekend
 * stretch  a longer time they named, ahead or behind: this month, 2027, last summer
 * timing   they want to know WHEN something happens
 * chart    who they are: their birth chart, a placement, a pattern, their purpose
 * open     anything else: a person, a decision, a feeling, how something works for them
 */
export type AskKind = "day" | "stretch" | "timing" | "chart" | "open";
export type AskArea = "love" | "money" | "career" | "home" | "legal" | "family" | "friends" | "body" | "travel" | "learning" | "creative" | "self" | "spirit";
export interface Ask { kind: AskKind; /** YYYY-MM-DD, their own dates. Empty for timing, chart and open. */ from: string; to: string; areas: AskArea[]; depth: "short" | "full" | "deep"; /** What they want answered, in one plain sentence. */ wants: string }

const AREAS: AskArea[] = ["love", "money", "career", "home", "legal", "family", "friends", "body", "travel", "learning", "creative", "self", "spirit"];
/** The houses for the parts of life that have no topic of their own. */
const AREA_OWNS: Record<Exclude<AskArea, "love" | "money" | "career" | "home" | "legal">, TopicOwns> = {
  family: { points: ["Imum Coeli"], houses: [[4, 5, "home and family"], [5, 4, "children"], [3, 2, "siblings"]] },
  friends: { points: [], houses: [[11, 5, "friends and community"], [3, 2, "the people around you"]] },
  body: { points: ["Ascendant"], houses: [[1, 4, "your body"], [6, 5, "daily health and routine"], [12, 3, "rest"]] },
  travel: { points: [], houses: [[9, 5, "travel"], [3, 4, "short trips"]] },
  learning: { points: [], houses: [[9, 5, "study and teaching"], [3, 4, "learning and writing"]] },
  creative: { points: ["Venus"], houses: [[5, 5, "creativity"], [3, 2, "writing and voice"]] },
  self: { points: ["Sun", "Ascendant"], houses: [[1, 5, "who you are"]] },
  spirit: { points: ["Moon"], houses: [[12, 5, "the inner life"], [9, 4, "belief"], [8, 2, "what's hidden"]] },
};
const TABLE: Partial<Record<AskArea, StoryTopic>> = { love: "love", money: "money", career: "career", home: "home", family: "home", legal: "legal" };
const ownsOf = (a: AskArea): TopicOwns | null => OWNS[a as StoryTopic] ?? AREA_OWNS[a as keyof typeof AREA_OWNS] ?? null;

const ASK_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    kind: { type: "string", enum: ["day", "stretch", "timing", "chart", "open"] },
    from: { type: "string" }, to: { type: "string" },
    areas: { type: "array", items: { type: "string", enum: AREAS } },
    depth: { type: "string", enum: ["short", "full", "deep"] },
    wants: { type: "string" },
  },
  required: ["kind", "from", "to", "areas", "depth", "wants"],
} as const;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T12:00:00Z`)) && addDays(v, 0) === v;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS);

/** A time they named outright. Plain code is surer about "today" than any model, so this wins when it finds one. */
export function namedDay(q: string, today: string): { from: string; to: string } | null {
  const t = q.toLowerCase(), on = (n: number, len = 0) => ({ from: addDays(today, n), to: addDays(today, n + len) });
  // "These days" and "today's world" aren't a day, and neither is a day they're only comparing with.
  const now = /\b(?:today|tonight|right now|this (?:morning|afternoon|evening)|rest of (?:the|my) day)\b/.test(t.replace(/today'?s (?:world|society|age)/g, "")) ||
    // "How's my day" is today, unless they name another one.
    (/\bmy day\b/.test(t) && !/\b(?:yesterday|last|ago|was|went|did|on|birthday)\b/.test(t) && !WEEKDAYS.some((d) => t.includes(d)));
  const wider = /\b(?:week|weeks|month|months|year|years|season|lately|career|life)\b/.test(t) || MONTHS.some((m) => m !== "may" && t.includes(m));
  if (/\bday before yesterday\b/.test(t)) return on(-2);
  if (/\b(?:yesterday|last night)\b/.test(t) && !wider) return /\b(?:today|tonight)\b/.test(t) ? on(-1, 1) : on(-1);
  if (/\bday after tomorrow\b/.test(t)) return on(2);
  if (/\btomorrow\b/.test(t)) return /\btoday\b/.test(t) ? on(0, 1) : on(1);
  if (now && !wider) return on(0);
  const d = weekday(today);
  if (/\bthis weekend\b/.test(t)) return d === 0 ? on(0) : d === 6 ? on(0, 1) : on(6 - d, 1);
  return null;
}

/** When the quick model can't be reached, this is close enough to answer well. */
function guess(q: string, today: string): Ask {
  const t = q.toLowerCase(), has = (re: RegExp) => re.test(t), day = namedDay(q, today);
  const areas = ([
    ["love", /\b(love|relationship|partner|dating|boyfriend|girlfriend|husband|wife|marriage|married|ex|crush|romance|soulmate|men|man|women|woman|guys?|he|she|him|her)\b/], ["money", /\b(money|income|pay|paid|debt|rent|financ\w*|rich|wealth\w*|savings?)\b/],
    ["career", /\b(career|job|work|boss|promotion|business|interview|client|launch)\b/], ["home", /\b(home|house|apartment|move|moving|relocate)\b/], ["legal", /\b(court|lawsuit|legal|lawyer|judge|contract|custody)\b/],
    ["family", /\b(family|mom|mother|dad|father|son|daughter|kids?|children|sister|brother)\b/], ["friends", /\b(friends?|friendship|community)\b/], ["body", /\b(health|body|energy|tired|sleep|sick|workout)\b/],
    ["travel", /\b(travel|trip|vacation|abroad)\b/], ["learning", /\b(school|study|degree|exam|class|teach\w*)\b/], ["creative", /\b(creative|art|music|write|writing|video|content)\b/], ["spirit", /\b(spiritual\w*|faith|god|dreams?|intuition|karma)\b/],
    ["self", /\b(myself|purpose|who am i|personality|confidence|identity)\b/],
  ] as Array<[AskArea, RegExp]>).filter(([, re]) => has(re)).map(([a]) => a).slice(0, 3);
  const base = { areas, depth: has(/\b(deep|deeper|everything|full|detail\w*|dive|break ?down)\b/) ? "deep" as const : "full" as const, wants: q };
  if (day) return { ...base, kind: "day", ...day };
  if (has(/\b(?:birth ?chart|natal|my chart|placements?|who am i|my purpose|my (?:sun|moon|rising|venus|mars|mercury|jupiter|saturn|uranus|neptune|pluto|ascendant|midheaven)\b(?! return))/) && !has(/\b(?:when|week|month|transit\w*|coming)\b/)) return { ...base, kind: "chart", from: "", to: "" };
  if (has(/^\s*when\b|\bwhen (?:will|do|can|should|is|does|am)\b|\bhow (?:soon|long)\b|\bwhat (?:day|date|month)\b/)) return { ...base, kind: "timing", from: "", to: "" };
  if (has(/\bnext week\b/)) { const n = 7 - ((weekday(today) + 6) % 7); return { ...base, kind: "stretch", from: addDays(today, n), to: addDays(today, n + 6) }; }
  if (has(/\bthis week\b/)) return { ...base, kind: "stretch", from: today, to: addDays(today, 6) };
  if (has(/\bthis month\b/)) return { ...base, kind: "stretch", from: today, to: monthEnd(today) };
  if (has(/\bnext month\b/)) { const a = addDays(monthEnd(today), 1); return { ...base, kind: "stretch", from: a, to: monthEnd(a) }; }
  if (has(/\bthis year\b/)) return { ...base, kind: "stretch", from: today, to: `${today.slice(0, 4)}-12-31` };
  return { ...base, kind: "open", from: "", to: "" };
}
function monthEnd(iso: string): string { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10); }

/** Keeps what the model said only when it makes sense, and never lets it move "today". */
export function settle(raw: Partial<Ask> | null, q: string, today: string): Ask {
  const back = guess(q, today);
  if (!raw || !["day", "stretch", "timing", "chart", "open"].includes(String(raw.kind))) return back;
  const day = namedDay(q, today);
  const ask: Ask = {
    kind: raw.kind as AskKind, from: clean(raw.from), to: clean(raw.to),
    areas: (Array.isArray(raw.areas) ? raw.areas : []).filter((a): a is AskArea => AREAS.includes(a as AskArea)).slice(0, 3),
    depth: raw.depth === "short" || raw.depth === "deep" ? raw.depth : "full", wants: clean(raw.wants) || q,
  };
  if (day) return { ...ask, kind: "day", ...day };
  if (ask.kind === "day" || ask.kind === "stretch") {
    if (!isDay(ask.from)) return back.kind === "day" || back.kind === "stretch" ? { ...back, areas: ask.areas, depth: ask.depth, wants: ask.wants } : { ...ask, kind: "open", from: "", to: "" };
    if (!isDay(ask.to) || ask.to < ask.from) ask.to = ask.from;
    const span = daysBetween(ask.from, ask.to);
    if (span > 400) ask.to = addDays(ask.from, 400);
    ask.kind = span <= 3 ? "day" : "stretch";
    return ask;
  }
  return { ...ask, from: "", to: "" };
}

async function understand(question: string, history: string[], today: string): Promise<Ask> {
  try {
    const raw = await callModel({
      name: "ask_route", schema: ASK_SCHEMA, effort: "low", maxTokens: 400, timeoutMs: 8_000, model: process.env.DAILY_HOROSCOPE_MODEL || "gpt-4o-mini",
      instructions: "You sort questions for an astrologer. You never answer them. Read for what the person really wants, and for WHEN they mean.",
      input: [
        `TODAY is ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][weekday(today)]}, ${today}.`,
        ...(history.length ? ["EARLIER THEY ASKED:", ...history.slice(-3).map((h) => `- ${h}`)] : []),
        `THEY SAID: "${question}"`, "",
        "kind:",
        "  day = about one day, or up to four days in a row (today, tonight, yesterday, Friday, this weekend, their birthday)",
        "  stretch = about a longer time they named, in the future or the past (this week, March, this year, last summer)",
        "  timing = they want to know WHEN something will happen, or the best day to do it",
        "  chart = about who they are: their birth chart, a placement, a gift, a pattern, their purpose. No time involved",
        "  open = anything else: a decision, a person, a feeling, a worry, why something keeps happening, how an astrology idea works for them",
        "from, to = YYYY-MM-DD for day and stretch. Empty for the others. 'This week' starts today. Only use a time they really named.",
        "areas = up to three parts of life it is about. Empty when it is about everything.",
        "depth = short for a quick question, deep when they ask for a deep dive, everything, or a full breakdown, full otherwise.",
        "wants = one plain sentence: what they want answered.",
      ].join(NL),
    });
    return settle(JSON.parse(raw) as Partial<Ask>, question, today);
  } catch (error) {
    console.warn("[ask] Sorting fell back to code:", error instanceof Error ? error.message : error);
    return settle(null, question, today);
  }
}

// ── 2. The astrology for that ────────────────────────────────────────────────

const BODIES = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
const TARGETS = [...BODIES, "Ascendant", "Midheaven", "North Node", "Chiron"];
const SLOW = new Set(["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"]);
const ASPECTS: Array<[string, number[], string]> = [["conjunction", [0], "conjunct"], ["opposition", [180], "opposite"], ["square", [90, -90], "square"], ["trine", [120, -120], "trine"], ["sextile", [60, -60], "sextile"]];

interface Sky { lon: (planet: string, ms: number) => number; speed: (planet: string, ms: number) => number }
function openSky(): Sky {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
  const swe = require("swisseph");
  const at = (planet: string, ms: number) => swe.swe_calc_ut(msToJd(ms), swe[`SE_${planet.toUpperCase()}`], FLAGS);
  return { lon: (p, ms) => at(p, ms).longitude as number, speed: (p, ms) => at(p, ms).longitudeSpeed as number };
}

/** Midnight at the start of a day, where they are. */
function startOf(iso: string, timeZone: string): number {
  const noon = Date.parse(`${iso}T12:00:00Z`);
  const wall = (ms: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute); };
  const midnight = Date.parse(`${iso}T00:00:00Z`), first = midnight - (wall(noon) - noon);
  return first - (wall(first) - midnight);
}

interface Hit {
  id: number; at: number; date: string; time: string; mover: string; target: string; aspect: string; station: "retrograde" | "direct" | null;
  contact: string; /** What it is known for. */ known: string; /** Why it's about what they asked. */ why: string; strength: number; hard: boolean; house: number | null; lon: number;
}

const WEIGHT: Record<string, number> = { Moon: 1, Mercury: 2, Sun: 3, Venus: 3, Mars: 4, Jupiter: 6, Saturn: 7, Uranus: 7, Neptune: 6, Pluto: 7 };

/** Every exact contact between two moments. The Moon is only worth reading when the time is short. */
function findHits(args: { sky: Sky; points: ChartPoints; from: number; to: number; timeZone: string; areas: AskArea[]; moon: boolean; timeLord: string | null }): Hit[] {
  const { sky, points, from, to, timeZone, areas, timeLord } = args, asc = points.longitude.get("Ascendant");
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }), clock = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const houseOf = (lon: number) => (asc === undefined ? null : ((Math.floor(lon / 30) - Math.floor(asc / 30) + 12) % 12) + 1);
  const out: Hit[] = [];
  const add = (at: number, mover: string, target: string, aspect: string, word: string, station: Hit["station"]) => {
    const lon = sky.lon(mover, at), opposite = aspect === "opposition" ? ({ Ascendant: "Descendant", Midheaven: "Imum Coeli" } as Record<string, string>)[target] : undefined;
    const c = { mover, target, point: opposite ?? target, aspect, station };
    const says = areas.map((a) => { const o = ownsOf(a); return o ? belongsTo(o, TABLE[a] ?? null, points, c, lon) : { strength: 0, why: [] as string[] }; }).sort((a, b) => b.strength - a.strength)[0];
    const tables = areas.flatMap((a) => TABLE[a] ?? []), known = (tables.length ? tables : ["general" as StoryTopic]).map((t) => signatureOf(t, points, c)).find((k) => k !== null) ?? null;
    out.push({
      id: 0, at, date: day.format(new Date(at)), time: clock.format(new Date(Math.round(at / 300_000) * 300_000)), mover, target, aspect, station, lon,
      contact: station ? `${mover} ${station === "retrograde" ? "turns retrograde" : "turns forward"} ${word} your ${target}` : opposite ? `${mover} on your ${opposite}` : `${mover} ${word} your ${target}`,
      known: known?.trigger.meaning ?? "", why: says?.why.filter((w) => w !== known?.trigger.label).slice(0, 2).join("; ") ?? "",
      strength: WEIGHT[mover] + (station ? 4 : 0) + (known?.trigger.weight ?? 0) * .6 + (says?.strength ?? 0) * (areas.length ? 1.2 : 0) + (timeLord && (mover === timeLord || target === timeLord) ? 2 : 0) + (/Ascendant|Midheaven|Sun|Moon/.test(target) ? 1 : 0) - (/Node|Chiron|Uranus|Neptune|Pluto/.test(target) ? 2 : 0),
      hard: !!station || aspect === "square" || (aspect === "opposition" && (!opposite || ["Mars", "Saturn", "Uranus", "Neptune", "Pluto"].includes(mover))), house: houseOf(lon),
    });
  };
  for (const mover of BODIES) {
    if (mover === "Moon" && !args.moon) continue;
    const step = mover === "Moon" ? DAY_MS / 12 : DAY_MS / 2, n = Math.ceil((to - from) / step);
    const ts = Array.from({ length: n + 1 }, (_, i) => Math.min(from + i * step, to)), lons = ts.map((t) => sky.lon(mover, t)), speeds = SLOW.has(mover) || ["Mercury", "Venus", "Mars"].includes(mover) ? ts.map((t) => sky.speed(mover, t)) : null;
    for (let i = 0; i < n; i++) {
      if (speeds && speeds[i] * speeds[i + 1] < 0) {
        let a = ts[i], b = ts[i + 1]; for (let k = 0; k < 18; k++) { const m = (a + b) / 2; if (sky.speed(mover, m) * speeds[i] > 0) a = m; else b = m; }
        const lon = sky.lon(mover, a);
        const near = TARGETS.filter((t) => points.longitude.has(t)).flatMap((t) => ASPECTS.filter(([x]) => x !== "sextile").flatMap(([x, offs, w]) => offs.map((o) => ({ t, x, w, orb: Math.abs(signed(lon, points.longitude.get(t)! + o)) })))).filter((x) => x.orb <= 2.5).sort((p, q) => p.orb - q.orb)[0];
        if (near) add(a, mover, near.t, near.x, near.w, speeds[i] > 0 ? "retrograde" : "direct");
      }
      for (const target of TARGETS) {
        const goal = points.longitude.get(target);
        if (goal === undefined || (target === mover && !SLOW.has(mover))) continue;
        for (const [aspect, offs, word] of ASPECTS) for (const off of offs) {
          const ea = signed(lons[i], goal + off), eb = signed(lons[i + 1], goal + off);
          if ((ea < 0) === (eb < 0) || Math.abs(ea - eb) > 30) continue;
          let a = ts[i], b = ts[i + 1]; for (let k = 0; k < 18; k++) { const m = (a + b) / 2; if ((signed(sky.lon(mover, m), goal + off) < 0) === (ea < 0)) a = m; else b = m; }
          add(a, mover, target, aspect, word, null);
        }
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The strongest, spread out, in date order, numbered for the writer. */
function best(hits: Hit[], limit: number, apart: number): Hit[] {
  const out: Hit[] = [];
  for (const h of [...hits].sort((a, b) => b.strength - a.strength)) {
    if (out.length >= limit) break;
    if (out.every((x) => Math.abs(x.at - h.at) >= apart) && !out.some((x) => x.contact === h.contact && Math.abs(x.at - h.at) < 20 * DAY_MS)) out.push(h);
  }
  return out.sort((a, b) => a.at - b.at).map((h, i) => ({ ...h, id: i + 1 }));
}

const RULERS = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
const EXALTED: Record<string, number> = { Sun: 0, Moon: 1, Mercury: 5, Venus: 11, Mars: 9, Jupiter: 3, Saturn: 6 };
const HOUSE_IS = ["", "self, body, how they come across", "money, what they own, self-worth", "talking, writing, siblings, neighborhood", "home, family, roots, private life", "romance, creativity, children, fun", "daily work, health, routine", "partners, one-on-one relationships, open rivals", "intimacy, shared money, debts, loss, secrets", "travel, study, law, faith, publishing", "career, reputation, public life", "friends, groups, hopes, audience", "rest, solitude, hidden things, the inner life"];

/** The whole birth chart, worked out the way an astrologer lays it out before talking. */
function fmtNatal(points: ChartPoints, planets: JxlAskBody["tropical"]["planets"], full: boolean): string {
  const lon = (n: string) => points.longitude.get(n), sign = (n: string) => Math.floor(lon(n)! / 30), have = BODIES.filter((n) => points.longitude.has(n));
  const state = (n: string) => RULERS[sign(n)] === n ? "at home in its own sign" : EXALTED[n] === sign(n) ? "exalted" : RULERS[(sign(n) + 6) % 12] === n ? "in the sign opposite its own, so it works harder" : EXALTED[n] !== undefined && (EXALTED[n] + 6) % 12 === sign(n) ? "in its fall" : "";
  const row = (n: string) => `${SIGNS[sign(n)]} ${n}${points.house.has(n) && n !== "Ascendant" ? `, ${ordinal(points.house.get(n)!)} house` : ""}${state(n) ? `, ${state(n)}` : ""}${/Rx/i.test(String(planets.find((p) => p.name === n)?.degree ?? "")) ? ", born retrograde" : ""}${lon(n)! % 30 >= 29 ? ", at the last degree of its sign" : ""}`;
  const aspects = have.concat(["Ascendant", "Midheaven"].filter((n) => points.longitude.has(n))).flatMap((a, i, all) => all.slice(i + 1).flatMap((b) => ASPECTS.flatMap(([x, offs, w]) => offs.map((o) => ({ a, b, w, hard: x === "square" || x === "opposition", orb: Math.abs(signed(lon(a)!, lon(b)! + o)), x }))))).filter((x) => x.orb <= (x.x === "sextile" ? 3.5 : 6) && !(SLOW.has(x.a) && SLOW.has(x.b) && !["Jupiter", "Saturn"].includes(x.a))).sort((p, q) => p.orb - q.orb);
  const lines = ["THEIR BIRTH CHART (whole sign houses; calculated, so nothing here needs checking):"];
  if (points.longitude.has("Ascendant")) { const first = sign("Ascendant"), lord = RULERS[first]; lines.push(`${SIGNS[first]} Rising. Chart ruler: ${lord ? `${lord} in ${SIGNS[sign(lord)]}, ${ordinal(points.house.get(lord) ?? 1)} house` : ""}.`); }
  lines.push(...have.map(row));
  for (const n of ["North Node", "Chiron", "Lot of Fortune"]) if (points.longitude.has(n)) lines.push(`${SIGNS[sign(n)]} ${n}${points.house.has(n) ? `, ${ordinal(points.house.get(n)!)} house` : ""}`);
  lines.push("", "HOW THEIR PLANETS TALK TO EACH OTHER (closest first):", ...aspects.slice(0, full ? 16 : 9).map((x) => `${x.a} ${x.w} ${x.b}${x.orb < 1.5 ? " (very close)" : ""}${x.hard ? " (friction)" : ""}`));
  if (points.ruler.size) {
    lines.push("", "WHO RUNS EACH PART OF LIFE:", ...[...points.ruler].map(([h, r]) => { const inside = have.filter((n) => points.house.get(n) === h); return `${ordinal(h)} house (${HOUSE_IS[h]}): ${SIGNS[(sign("Ascendant") + h - 1) % 12]}, run by ${r} from the ${ordinal(points.house.get(r) ?? 1)} house${inside.length ? `. Born with ${inside.join(", ")} here` : ""}`; }));
  } else lines.push("", "No birth time, so there are no houses or Rising sign. Never mention one.");
  if (full) {
    const tally = (k: number, names: string[]) => names.map((t, i) => `${t} ${have.filter((n) => (k === 4 ? sign(n) % 4 : sign(n) % 3) === i).length}`).join(", ");
    lines.push("", `BALANCE: ${tally(4, ["fire", "earth", "air", "water"])}. ${tally(3, ["starts things", "holds steady", "adapts"])}.`);
  }
  return lines.join(NL);
}

/** Age, house and ruling planet of the year they were in on a given day. */
function yearOf(birthDate: unknown, iso: string, points: ChartPoints): { age: number; house: number; lord: string; ends: string } | null {
  const m = clean(birthDate).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) ?? (() => { const x = clean(birthDate).match(/^(\d{4})-(\d{2})-(\d{2})/); return x ? [x[0], x[2], x[3], x[1]] : null; })();
  if (!m || !points.ruler.size) return null;
  const [y, mo, d] = iso.split("-").map(Number), before = mo < Number(m[1]) || (mo === Number(m[1]) && d < Number(m[2])), age = y - Number(m[3]) - (before ? 1 : 0);
  if (age < 0 || age > 120) return null;
  const house = (age % 12) + 1;
  return { age, house, lord: points.ruler.get(house)!, ends: `${y + (before ? 0 : 1)}-${String(m[1]).padStart(2, "0")}-${String(m[2]).padStart(2, "0")}` };
}

interface Evidence { text: string; hits: Hit[]; dateOk: (label: string) => boolean; stories: Story[]; sky: Sky; at: number }

function gather(ask: Ask, body: JxlAskBody & { birthDate?: string }, points: ChartPoints, today: string, timeZone: string, now: number): Evidence {
  const sky = openSky(), allowed = new Set<string>();
  const allow = (from: string, to: string) => { for (let d = from, i = 0; d <= to && i < 420; d = addDays(d, 1), i++) allowed.add(dateLabel(d)); };
  const isNow = ask.kind === "open" || ask.kind === "timing" || ask.kind === "chart";
  const from = ask.kind === "day" || ask.kind === "stretch" ? startOf(ask.from, timeZone) : now, to = ask.kind === "day" || ask.kind === "stretch" ? startOf(addDays(ask.to, 1), timeZone) : now + (ask.kind === "timing" ? 365 : 30) * DAY_MS;
  const middle = isNow ? now : (from + to) / 2, midDay = isNow ? today : addDays(ask.from, Math.floor(daysBetween(ask.from, ask.to) / 2));
  const year = yearOf(body.birthDate, midDay, points) ?? { age: body.profection.age, house: body.profection.activatedHouse, lord: body.profection.timeLord, ends: "" };
  const lines: string[] = [fmtNatal(points, body.tropical.planets, ask.kind === "chart" || ask.depth === "deep"), ""];
  const areaLines = ask.areas.flatMap((a) => { const o = ownsOf(a); return o && points.ruler.size ? [`${a}: ${o.houses.map(([h, , w]) => `${ordinal(h)} house (${w}), run by ${points.ruler.get(h)}`).join("; ")}`] : []; });
  if (areaLines.length) lines.push("WHERE THEIR QUESTION LIVES IN THE CHART:", ...areaLines, "");
  if (ask.kind === "chart") {
    lines.push(`THE YEAR THEY'RE IN: age ${year.age}, a ${ordinal(year.house)} house year (${HOUSE_IS[year.house]}), run by ${year.lord}. Background only.`);
    return { text: lines.join(NL), hits: [], dateOk: () => false, stories: [], sky, at: now };
  }

  lines.push(`THE YEAR ${ask.kind === "day" || ask.kind === "stretch" ? "THEY WERE OR WILL BE IN THEN" : "THEY'RE IN"}: age ${year.age}, a ${ordinal(year.house)} house year (${HOUSE_IS[year.house]}), run by ${year.lord}.`, "");
  const span = Math.max(1, Math.round((to - from) / DAY_MS)), single = ask.kind === "day";
  // What the slow planets are doing to them around then: the weather the whole answer sits in.
  const storyTopics = [...new Set<StoryTopic>([...ask.areas.flatMap((a) => TABLE[a] ?? []), "general"])];
  const stories = storyTopics.flatMap((topic) => findStories({ topic, points, convergences: [], timeLord: year.lord, yearHouse: year.house, timeZone, now: single ? from : isNow ? now : from, days: single ? 1 : isNow ? 30 : Math.min(span, 240) })).filter((x, i, all) => all.findIndex((y) => y.contact === x.contact) === i && !(single && x.orb > 2.5)).slice(0, 5);
  if (stories.length) {
    lines.push("THE BIGGER STORY THEY'RE INSIDE (slow planets on their chart):", ...stories.map((x) => `- ${x.contact}${x.role ? ` (${x.role})` : ""}: ${x.meaning}. ${x.state === "passing" ? "Letting go now" : x.state === "building" ? "Building" : "At its strongest"}${single ? "" : x.next ? `, exact ${dateLabel(x.next)}, ${x.next.slice(0, 4)}` : x.last ? `, was exact ${dateLabel(x.last)}, ${x.last.slice(0, 4)}` : ""}.`), "");
    if (!single) for (const x of stories) for (const d of [x.next, x.last]) if (d && (ask.kind !== "stretch" || (d >= ask.from && d <= ask.to))) allowed.add(dateLabel(d));
  }
  const back = buildRetrogrades({ end: single || ask.kind === "stretch" ? ask.to : addDays(today, 30) } as ForecastWindow, year.lord, timeZone, single || ask.kind === "stretch" ? from : now).filter((x) => x.running || (!single && x.start <= (ask.to || addDays(today, 30))));
  if (back.length) { lines.push("GOING BACKWARD:", ...back.map((x) => `- ${x.planet}${single ? "" : `, ${dateLabel(x.start)} to ${dateLabel(x.end)}`}: ${RETRO_MEANS[x.planet]}`), ""); if (!single) for (const x of back) { allowed.add(dateLabel(x.start)); allowed.add(dateLabel(x.end)); } }

  const hits0 = findHits({ sky, points, from, to, timeZone, areas: ask.areas, moon: span <= 8, timeLord: year.lord });
  let hits: Hit[];
  if (single) {
    // What already happened today explains the day so far. Only what's still ahead is offered as a moment to watch.
    const gone = hits0.filter((h) => h.at < now && h.date >= today), ahead = hits0.filter((h) => h.at >= now || h.date < today);
    if (ask.from <= today && ask.to >= today) lines.push(`RIGHT NOW it is ${new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(now))} where they are. Advice is for the hours they have left, never for a time that has passed.`, "");
    if (gone.length) lines.push("EARLIER TODAY, already behind them (it can explain how the day has felt):", ...best(gone, 3, 20 * 60_000).map((h) => `- about ${h.time}: ${h.contact}${h.known ? `. Known for: ${h.known}` : ""}`), "");
    hits = best(ahead, span === 1 ? 6 : 8, 20 * 60_000);
    allow(ask.from, ask.to);
    const moonAt = (ms: number) => { const l = sky.lon("Moon", ms); return Math.floor(l / 30); }, asc = points.longitude.get("Ascendant");
    for (let d = ask.from; d <= ask.to; d = addDays(d, 1)) {
      const a = startOf(d, timeZone), b = startOf(addDays(d, 1), timeZone), noon = (a + b) / 2, m0 = moonAt(a), m1 = moonAt(b - 1000), phase = norm(sky.lon("Moon", noon) - sky.lon("Sun", noon));
      const house = (s: number) => asc === undefined ? "" : ` in their ${ordinal(((s - Math.floor(asc / 30) + 12) % 12) + 1)} house (${HOUSE_IS[((s - Math.floor(asc / 30) + 12) % 12) + 1]})`;
      let turn = ""; if (m0 !== m1) { let x = a, y = b; for (let k = 0; k < 18; k++) { const m = (x + y) / 2; if (moonAt(m) === m0) x = m; else y = m; } turn = `, then ${SIGNS[m1]}${house(m1)} from about ${new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(Math.round(x / 300_000) * 300_000))}`; }
      lines.push(`THE SKY ON ${dateLabel(d).toUpperCase()}${d === today ? " (TODAY)" : ""}:`, `Moon in ${SIGNS[m0]}${house(m0)}${turn}. ${phase < 12 || phase > 348 ? "New Moon" : Math.abs(phase - 180) < 12 ? "Full Moon" : phase < 180 ? "The Moon is growing" : "The Moon is shrinking"}.`,
        ...["Sun", "Mercury", "Venus", "Mars"].map((p) => `${p} in ${SIGNS[Math.floor(sky.lon(p, noon) / 30)]}${house(Math.floor(sky.lon(p, noon) / 30))}${p !== "Sun" && sky.speed(p, noon) < 0 ? ", going backward" : ""}`), "");
    }
  } else if (ask.kind === "stretch") hits = best(hits0.filter((h) => h.strength >= 6), span > 120 ? 8 : 6, Math.max(1.5, Math.min(18, span / 14)) * DAY_MS);
  else if (ask.kind === "timing") hits = best(hits0.filter((h) => h.strength >= 9 && (!ask.areas.length || h.why)), 7, 9 * DAY_MS);
  else hits = best(hits0.filter((h) => h.strength >= 7 && (!ask.areas.length || h.why)), 4, 3 * DAY_MS);
  for (const h of hits) allowed.add(dateLabel(h.date));
  if (hits.length) lines.push(single ? "WHAT'S EXACT, HOUR BY HOUR:" : ask.kind === "timing" ? "THE DAYS AHEAD THAT COULD ANSWER IT (strongest marked):" : ask.kind === "stretch" ? "THE DAYS THAT MATTER IN THAT TIME:" : "COMING DAYS THAT TOUCH THIS (only if a date helps the answer):",
    ...hits.map((h) => `[${h.id}] ${single && ask.from === ask.to ? "" : `${dateLabel(h.date)}${h.date.slice(0, 4) === today.slice(0, 4) ? "" : `, ${h.date.slice(0, 4)}`}${single ? ", " : ""}`}${single ? `about ${h.time}` : ""}: ${h.contact}${h.known ? `. Known for: ${h.known}` : ""}${h.why ? `. About their question because ${h.why}` : ""}${h.house && !single ? `. Comes in through: ${HOUSE_SCENE[h.house]}` : ""}${h.hard ? ". HARD: there's a catch" : ""}${!single && h.strength === Math.max(...hits.map((x) => x.strength)) ? ". STRONGEST" : ""}`), "");
  else if (ask.kind !== "open") lines.push("NOTHING BIG IS EXACT IN THAT TIME. Say so plainly, and answer from the bigger story and their chart.", "");
  return { text: lines.join(NL), hits, dateOk: (l) => allowed.has(l), stories, sky, at: middle };
}

// ── 3. The answer ────────────────────────────────────────────────────────────

interface Written { title: string; answer: string; parts: Array<{ heading: string; text: string }>; dates: Array<{ id: number; lead: string; text: string }>; steps: Array<{ lead: string; text: string }>; closing: string }
const ITEM = (extra: object, required: string[]) => ({ type: "array", items: { type: "object", additionalProperties: false, properties: { ...extra, text: { type: "string" } }, required: [...required, "text"] } });
const ANSWER_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    title: { type: "string" }, answer: { type: "string" },
    parts: ITEM({ heading: { type: "string" } }, ["heading"]),
    dates: ITEM({ id: { type: "integer" }, lead: { type: "string" } }, ["id", "lead"]),
    steps: ITEM({ lead: { type: "string" } }, ["lead"]),
    closing: { type: "string" },
  },
  required: ["title", "answer", "parts", "dates", "steps", "closing"],
} as const;

/** Words for the whole answer, how many parts, and the most words in any one part. */
const SIZE = { short: { words: [180, 280], parts: [1, 2], part: 90 }, full: { words: [380, 560], parts: [2, 3], part: 120 }, deep: { words: [750, 1050], parts: [5, 7], part: 150 } } as const;

const WHEN: Record<AskKind, (a: Ask, today: string) => string[]> = {
  day: (a, today) => a.to < today ? [
    `They are asking about ${a.to === addDays(today, -1) && a.from === a.to ? `YESTERDAY, ${dateLabel(a.from)}` : rangeLabel(a.from, a.to)}. It already happened, and they know how it went. They want to see whether you can tell.`,
    "Past tense, all of it. Call the day: its mood, what most likely happened, who or what it came through, and when it shifted. Commit to it, because they can check every word. Never say 'you may have' or ask them how it went.",
    "Stay inside that day. No advice, nothing about what's coming. Put the moments that mattered in dates, using their ids (the app prints the time).",
    "If it was an ordinary day in their chart, say so, and say what was quietly true about it. Don't invent a drama.",
  ] : [
    `They are asking about ${a.from === a.to ? `${a.from === today ? "TODAY" : dateLabel(a.from)}, and only that day` : `${rangeLabel(a.from, a.to)}, and only those days`}.`,
    "Stay inside it. No other date, no 'next week', no 'in two weeks', no 'soon'. The slow planets are the backdrop: say what they mean for that day, not where they're headed.",
    "Make it usable by the hour: what the next hours are for, when it turns, when to say it and when to leave it. Put the moments that matter in dates, using their ids (the app prints the time).",
  ],
  stretch: (a, today) => [`They are asking about ${rangeLabel(a.from, a.to)}${a.to < today ? ". It's over, so tell them what it was about and why it felt that way, in the past tense. No advice for a time that has passed" : ""}. Stay inside that time.`, "Tell it as one story with a shape, then put the days that carry it in dates, using their ids."],
  timing: () => ["They want to know WHEN. The first sentence names the day or the time it happens, and you commit to it. Put the best one to three days in dates, using their ids.", "If the chart doesn't show it in the next year, say that first, then say what it does show."],
  chart: () => ["They are asking about WHO THEY ARE. This is their birth chart, so nothing in it expires. No dates, no predictions, and nothing about what's coming. dates is empty.", "Don't list placements. Find the two or three things that run this person, show how they pull on each other, and show what that looks like on an ordinary Tuesday."],
  open: () => ["They didn't ask about a time. Answer the question itself. Leave dates empty unless one of the coming days really changes the answer, and then use one or two at most, by id."],
};

function buildPrompt(ask: Ask, ev: Evidence, body: JxlAskBody, question: string, today: string, distress: boolean): string {
  const s = SIZE[ask.depth], hard = ev.hits.some((h) => h.hard) || distress, past = (ask.kind === "stretch" || ask.kind === "day") && ask.to < today;
  return [
    "WHAT THEY ASKED (spoken out loud, so read past the stumbles and never comment on how they said it):", `"${question}"`,
    `What they want: ${ask.wants}`,
    ...(body.conversationHistory?.length ? ["", "EARLIER IN THIS CONVERSATION:", ...body.conversationHistory.slice(-3).map((t) => `They said: "${t.question}"${NL}You answered: ${t.answer.slice(0, 900)}`)] : []),
    "", `Today is ${dateLabel(today)}, ${today.slice(0, 4)}.`,
    ...WHEN[ask.kind](ask, today), "",
    "═══ THE ASTROLOGY ═══", ev.text,
    "═══ HOW TO ANSWER ═══",
    "You have their whole chart. Go wherever the real answer is. There's no set shape and no list to get through: choose the few things that truly explain this, and go deep on those.",
    "Answer the question in the first two sentences, straight, before any astrology. Then show them why it's true for THEM. They should finish with nothing left to wonder about.",
    "Depth is saying the thing under the thing: what they do without noticing, what it costs them, what it's been protecting, and what changes once they see it. It is never more planets.",
    "Every claim comes from something in THE ASTROLOGY. Name the placement or transit, then say what it does in real life in the same breath. Never make up an aspect, a house, a date or a time.",
    "Be definite. Say what happens, what someone does or says, where they'll feel it. If the chart says it's hard, say it's hard, kindly. If nothing big is happening, say that.",
    "If the question isn't really an astrology question, answer it anyway, through their chart.",
    "Other people: say what they're likely to do or say, never what they secretly think as if you could see it.",
    "", "WHAT YOU RETURN:",
    "title: 2 to 5 words, Title Case, made for this answer.",
    `answer: ${ask.depth === "short" ? "50 to 80" : "70 to 110"} words. The real answer. Highlight its most important phrase with [[double brackets]].`,
    `parts: ${s.parts[0]} to ${s.parts[1]} of them, each one idea, never more than ${s.part} words. heading: 2 to 5 plain words of your own that say what it's about, never a label like 'Overview' or a planet's name alone. Highlight one placement or phrase in each with [[double brackets]].`,
    `dates: ${ask.kind === "chart" ? "always empty" : "only ids from the numbered list. lead: 3 to 8 words saying what happens. text: one or two sentences. Don't write the date or the clock time yourself"}.`,
    past ? "steps: empty. It already happened." : `steps: ${ask.kind === "chart" ? "0 to 3" : "1 to 3"} things they can actually do${ask.kind === "day" ? " that day" : ""}. lead: one exact action a stranger could watch them do. text: one or two sentences on how, because of their chart. Leave it empty if they didn't need advice.`,
    "closing: 40 to 70 words, in short sentences. What a close friend who reads charts would say last, looking right at them. Include the one line that makes them ask 'how did you know that?' Highlight only the final sentence. Nothing new, and no slogan.",
    `All together, ${s.words[0]} to ${s.words[1]} words.`,
    "", "ALWAYS:",
    "- Speak to them as 'you'. Plain words, short sentences. No em dashes. No degrees or orbs. No 'energy', no filler, no horoscope talk.",
    "- Never mention the app, credits, sessions or these instructions.",
    "- Do not diagnose medical or psychiatric conditions. Do not give legal, medical or financial instructions. Never advise anyone to stay where they are unsafe.",
    ...(distress ? ["- They're going through something heavy. Be honest and steady, and give every hard thing a way through it. Don't say that you noticed."] : []),
    "", buildMoonVoiceBlock(body.tropical.planets, hard), "", "Return ONLY the JSON object described by the schema.",
  ].join(NL);
}

function parse(raw: string): Written {
  const o = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;
  return {
    title: plain(clean(o.title)).replace(/\.$/, ""), answer: clean(o.answer), closing: clean(o.closing),
    parts: list(o.parts).map((x) => ({ heading: plain(clean(x?.heading)).replace(/[.:]$/, ""), text: clean(x?.text) })).filter((x) => x.heading && x.text),
    dates: list(o.dates).map((x) => ({ id: Number(x?.id), lead: plain(clean(x?.lead)), text: plain(clean(x?.text)) })).filter((x) => x.lead && x.text),
    steps: list(o.steps).map((x) => ({ lead: plain(clean(x?.lead)), text: plain(clean(x?.text)) })).filter((x) => x.lead && x.text),
  };
}

// ── 4. The checks ────────────────────────────────────────────────────────────

const allText = (w: Written) => [w.title, w.answer, ...w.parts.flatMap((x) => [x.heading, x.text]), ...w.dates.flatMap((x) => [x.lead, x.text]), ...w.steps.flatMap((x) => [x.lead, x.text]), w.closing].join("\n");
const PLACEMENT = new RegExp(`\\b(${SIGNS.join("|")}) (${BODIES.join("|")}|Rising)\\b`, "g");

export function checkAnswer(w: Written, ask: Ask, hits: Hit[], dateOk: (l: string) => boolean, placements: NatalPlacement[], today: string): string[] {
  const issues: string[] = [], text = plain(allText(w)), s = SIZE[ask.depth], words = count(text);
  if (!w.title || !w.answer || !w.closing || !w.parts.length) issues.push("A section is missing. Return title, answer, at least one part, and closing.");
  const wrong = [...new Set(badDates(text, dateOk))];
  if (wrong.length) issues.push(ask.kind === "chart" ? `It gives dates (${wrong.join(", ")}). They asked who they are, so take every date out.` : `It uses dates that don't belong: ${wrong.join(", ")}. ${ask.kind === "day" ? `They asked only about ${rangeLabel(ask.from, ask.to)}.` : "Use only the calculated ones."}`);
  if (ask.kind === "day") { const m = text.match(/\b(?:next (?:week|month|year)|in (?:a|two|three|few|the coming) (?:few )?(?:weeks?|months?)|(?:the )?(?:coming|next (?:few|two|three)) (?:weeks?|months?)|later this (?:month|year))\b/i); if (m) issues.push(`"${m[0]}" leaves the day they asked about. Bring it back to ${ask.from === today && ask.to === today ? "today" : rangeLabel(ask.from, ask.to)}.`); }
  if (ask.kind === "chart" && w.dates.length) issues.push("dates must be empty: this is about who they are.");
  const ids = w.dates.map((d) => d.id);
  if (ids.some((id) => !hits.some((h) => h.id === id)) || new Set(ids).size !== ids.length) issues.push(hits.length ? `dates may only use these ids, once each: ${hits.map((h) => h.id).join(", ")}.` : "dates must be empty: nothing is exact in that time.");
  if (ask.kind === "timing" && hits.length && !w.dates.length) issues.push("They asked WHEN. Put at least one numbered day in dates.");
  for (const d of w.dates) { const v = vagueIn(d); if (v.length) issues.push(`date "${d.lead}" ${v.join(", and ")}. Say exactly what happens.`); }
  for (const m of text.matchAll(PLACEMENT)) {
    const real = placements.find((p) => p.name === (m[2] === "Rising" ? "Ascendant" : m[2]));
    if (real && real.sign !== m[1]) issues.push(`It says "${m[0]}", but theirs is in ${real.sign}. For a planet moving in the sky, write "${m[2]} in ${m[1]}".`);
  }
  if (!placements.some((p) => p.name === "Ascendant") && /\b(?:Rising|Ascendant|\d(?:st|nd|rd|th) house)\b/i.test(text)) issues.push("There's no birth time, so there can't be a Rising sign or houses. Take them out.");
  const office = [...new Set((text.match(OFFICE) ?? []).map((x) => x.toLowerCase()))];
  if (office.length > 1) issues.push(`It sounds like an office email (${office.slice(0, 4).join(", ")}). Say it the way you'd say it to a friend.`);
  if (words > s.words[1] * 1.2) issues.push(`It's ${words} words. Bring it to ${s.words[0]} to ${s.words[1]} by saying less, not by cutting off the end.`);
  if (words < s.words[0] * .7) issues.push(`It's only ${words} words, too thin for what they asked. Go deeper on what's already there, to ${s.words[0]} to ${s.words[1]}.`);
  return issues;
}

const REVIEW = { type: "object", additionalProperties: false, properties: { issues: { type: "array", items: { type: "string" } } }, required: ["issues"] } as const;

async function review(w: Written, ask: Ask, question: string, evidence: string, timeoutMs: number): Promise<string[]> {
  try {
    const raw = await callModel({
      name: "ask_review", schema: REVIEW, effort: "low", maxTokens: 2000, timeoutMs,
      instructions: "You are a senior astrologer reading another astrologer's answer before the client does. You don't rewrite it. Report only real problems, quoting the exact words and saying how to fix each. Most answers have none to two. If it's sound, return an empty list.",
      input: [`THE CLIENT ASKED: "${question}"`, `They want: ${ask.wants}`, "", evidence, "", "THE ANSWER:", JSON.stringify(w, null, 1), "", "REPORT ONLY:",
        "1. It doesn't answer what they asked, or it answers a different question, or the answer isn't in the first two sentences.",
        "2. It talks about a different time than the one they asked about.",
        "3. A placement, aspect, house or event that isn't in the evidence, or a trait that doesn't fit that placement.",
        "4. A line that would be true for almost anyone.",
        "5. Another person's private thoughts stated as fact.",
        "6. Something hard made to sound sunny, or a small thing sold as a big one.",
        "Never report style, length or wording you'd simply prefer. At most 4, worst first."].join(NL),
    });
    return ((JSON.parse(raw) as { issues?: unknown[] }).issues ?? []).map(clean).filter(Boolean).slice(0, 4);
  } catch (error) { console.warn("[ask] Review skipped:", error instanceof Error ? error.message : error); return []; }
}

// ── All of it ────────────────────────────────────────────────────────────────

const TARGET_MS = 95_000, FIX_MS = 15_000;

export interface AskPage { heads: { forecast: string; chart: string; peaks: string; moves: string; recap: string }; parts: Array<{ heading: string; text: string }>; steps: Array<{ lead: string; text: string }>; times: Record<number, string>; span: string }

export async function runAskReading(raw: JxlAskBody & { birthDate?: string }): Promise<JxlResult> {
  const started = Date.now(), timeZone = safeTimeZone(raw.timeZone);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(started));
  const points = readPoints(raw.tropical.planets, (p) => p.longitude ?? placementLongitude(p.sign, String(p.degree).replace(/\s*Rx\s*$/i, "")), raw.extendedPoints?.arabicLots);
  const planets = withWholeSignHouses(raw.tropical.planets, points), body = { ...raw, tropical: { ...raw.tropical, planets } }, placements = readPlacements(planets);
  const question = raw.question.trim() || "What do I most need to know right now?";
  const distress = raw.distress ?? assessRisk([question, raw.note].filter(Boolean).join("\n")).action === "support";

  const ask = await understand(question, (raw.conversationHistory ?? []).map((t) => t.question), today);
  const ev = gather(ask, body, points, today, timeZone, started);
  console.log(`[ask] kind=${ask.kind}${ask.from ? ` ${ask.from}..${ask.to}` : ""} areas=${ask.areas.join(",") || "all"} depth=${ask.depth} hits=${ev.hits.length} sorted in ${Date.now() - started}ms`);

  const prompt = buildPrompt(ask, ev, body, question, today, distress);
  const instructions = "You are AstroPro: a gifted working astrologer, talking to one real person who just asked you something. You are direct, warm and exact, and you know their chart by heart. " +
    "Answer what they asked, about the time they asked about, using only the astrology you were given. Return the JSON described by the schema.";
  const write = async (input: string, effort: "low" | "medium", timeoutMs?: number) => parse(await callModel({ name: "ask_answer", schema: ANSWER_SCHEMA, maxTokens: 9000, instructions, input, effort, timeoutMs }));
  const check = (w: Written) => checkAnswer(w, ask, ev.hits, ev.dateOk, placements, today);

  let written = await write(prompt, "medium"), issues = check(written), corrected = false;
  const reviewMs = Math.min(22_000, TARGET_MS - (Date.now() - started) - FIX_MS * 2);
  const found = reviewMs >= 6_000 ? await review(written, ask, question, ev.text, reviewMs) : [], left = TARGET_MS - (Date.now() - started);
  if (issues.length + found.length && left >= FIX_MS) {
    console.warn(`[ask] Correction: ${[...issues, ...found].join(" | ")}`);
    try {
      const again = await write([prompt, "", "YOUR PREVIOUS ANSWER:", JSON.stringify(written), "", "CORRECTION. Return the full answer again. Change only what these points need, and keep the rest word for word:", ...[...issues, ...found].map((i) => `- ${i}`)].join(NL), "low", left);
      const after = check(again);
      if (after.length < issues.length || (found.length > 0 && after.length <= issues.length)) { written = again; issues = after; corrected = true; }
    } catch (error) { console.error("[ask] Correction failed; keeping the first answer:", error); }
  }

  // Last net: a sentence with a date that was never calculated is dropped, never shown.
  const tidy = (t: string, marks: number, limit: number) => tidyHighlights(fitWords(dropBadDates(t, ev.dateOk), limit), marks);
  const s = SIZE[ask.depth], single = ask.kind === "day", oneDay = single && ask.from === ask.to;
  const dates = ask.kind === "chart" ? [] : written.dates.filter((d, i, all) => ev.hits.some((h) => h.id === d.id) && all.findIndex((x) => x.id === d.id) === i).map((d) => ({ ...d, lead: dropBadDates(d.lead, ev.dateOk), text: dropBadDates(d.text, ev.dateOk) })).filter((d) => d.lead && d.text).sort((a, b) => a.id - b.id).slice(0, 5);
  const chosen = dates.map((d) => ev.hits.find((h) => h.id === d.id)!);
  const parts = written.parts.slice(0, s.parts[1] + 1).map((x) => ({ heading: x.heading, text: tidy(x.text, 2, Math.round(s.part * 1.3)) })).filter((x) => x.text);
  const answer = tidy(written.answer, 1, 150), closing = tidy(written.closing, 1, 95);
  if (!written.title || !answer || !parts.length || !closing) throw new Error("Ask Anything response incomplete.");

  // The drawing and the sources follow what the answer really talked about.
  const said = plain(allText(written)), named = (n: string) => new RegExp(`\\b${n}\\b`).test(said);
  const focus = [...new Set([...chosen.map((h) => h.target), ...[...said.matchAll(PLACEMENT)].map((m) => m[2]), ...BODIES.filter(named), ...(ask.kind === "chart" ? ["Sun", "Moon", points.ruler.get(1) ?? "Mercury", "Venus", "Mars"] : [])])].flatMap((n) => placements.find((p) => p.name === n && BODIES.includes(n)) ?? []).slice(0, 5);
  const movers: Array<[string, number, string]> = ask.kind === "chart" ? [] : [...chosen.map((h): [string, number, string] => [h.mover, h.lon, h.target]), ...ev.stories.filter((x) => BODIES.includes(x.mover) && named(x.mover)).map((x): [string, number, string] => [x.mover, ev.sky.lon(x.mover, ev.at), x.target])];
  const moving = [...new Map(movers.map(([m, lon]) => [m, lon])).entries()].slice(0, 4), shown = new Set(moving.map(([m]) => m)), natalNames = [...new Set([...movers.filter(([m]) => shown.has(m)).map(([, , t]) => t).filter((t) => BODIES.includes(t)), ...focus.map((p) => p.name)])].slice(0, 5);
  const at = (n: string) => placements.find((p) => p.name === n)?.longitude ?? null, round = (n: number) => Math.round(n * 100) / 100;
  const sky: ChartSky = {
    natal: natalNames.flatMap((name) => { const longitude = at(name); return longitude === null ? [] : [{ name, longitude: round(longitude) }]; }),
    moving: moving.map(([name, longitude]) => ({ name, longitude: round(longitude) })),
    lines: movers.filter(([m, , t], i, all) => shown.has(m) && natalNames.includes(t) && all.findIndex((x) => x[0] === m && x[2] === t) === i).map(([m, , t]): [string, string] => [m, t]),
  };
  const tally = new Map<string, number>(); for (const n of [...moving.map(([m]) => m), ...natalNames, ...focus.map((p) => p.name)]) tally.set(n, (tally.get(n) ?? 0) + 1);
  const [a, b, c, d, e] = [...tally].sort((x, y) => y[1] - x[1]).map(([n]) => n);
  const windows = chosen.map((h): DateWindow => ({
    id: h.id, start: h.date, end: h.date, label: dateLabel(h.date), contact: h.contact, target: h.target, lifeArea: "", tone: h.hard ? "caution" : "opportunity", grade: "ACTIVATION",
    source: `Transit ${h.contact.replace(" your ", " natal ")}, exact on ${dateLabel(h.date)} at ${h.time}`, also: [], mover: h.mover, moverLongitude: round(h.lon), day: h.date, story: null, known: null, proof: [], peak: null, through: h.house, hard: h.hard, why: [], onTopic: 0, weight: 0,
  }));
  const page: AskPage = {
    heads: {
      forecast: "Your Answer", chart: ask.kind === "chart" ? "Your Chart, Up Close" : oneDay ? (ask.from === today ? "Today’s Sky & You" : ask.from === addDays(today, -1) ? "Yesterday’s Sky & You" : "That Day’s Sky & You") : "The Astrology Behind It",
      peaks: single ? (ask.to < today ? "The Moments That Mattered" : "Moments to Watch") : chosen.length === 1 ? "The Day to Know" : "The Days to Know", moves: "What to Do", recap: "Before You Go",
    },
    parts, steps: (ask.to && ask.to < today ? [] : written.steps).slice(0, 3).map((x) => ({ lead: dropBadDates(x.lead, ev.dateOk), text: dropBadDates(x.text, ev.dateOk) })).filter((x) => x.lead && x.text),
    times: Object.fromEntries(chosen.map((h) => [h.id, oneDay ? `Around ${h.time}` : single ? `${dateLabel(h.date)}, around ${h.time}` : dateLabel(h.date)])),
    span: ask.kind === "day" || ask.kind === "stretch" ? rangeLabel(ask.from, ask.to) : "",
  };
  return {
    title: written.title, forecast: answer, predictions: dates, chart: parts.map((x) => x.text).join(" "), guidance: [], recap: closing,
    row: [d, b, a, c, e].filter((n): n is string => !!n), sky, windows,
    sources: [
      ...windows.map((w) => ({ section: page.times[w.id], placements: w.source })),
      ...(ask.kind === "chart" ? [] : ev.stories.filter((x) => named(x.mover)).slice(0, 3).map((x) => ({ section: "In the background", placements: `Transit ${x.contact.replace(" your ", " natal ")}` }))),
      ...focus.map((p) => ({ section: `Natal ${p.name}`, placements: `${p.sign} ${p.degree}${p.house ? `, house ${p.house}` : ""}` })),
    ],
    directives: [], ...buildStars(placements, focus), issues, corrected, ask: page,
  };
}
