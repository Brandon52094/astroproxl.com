import CHIRON from "./chironData";
import { CITIES } from "./cities";
import { COUNTRIES } from "./countries";
import { loadSky } from "./sky";

/**
 * ASTROCARTOGRAPHY, worked out here from the birth minute: no service, no key, nothing sent anywhere.
 * A planet's four lines are where on Earth it was rising, setting, overhead or beneath at that minute.
 */
export type Angle = "rising" | "setting" | "overhead" | "beneath";
export type At = (lat: number) => number | null;
export interface Line { planet: string; angle: Angle; at: At }
export interface Place { name: string; lon: number; lat: number; miles: number }
export const ANGLES: Angle[] = ["rising", "setting", "overhead", "beneath"];
const RAD = Math.PI / 180;
export const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;

/* How far north or south of the Sun's path a planet sits: mean orbits (Standish, 1800–2050), a small part of a degree.
   a, e, inclination, mean longitude, perihelion, node, then the change in each per century. */
const ORBIT: Record<string, number[]> = {
  Mercury: [.38709927, .20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, .00000037, .00001906, -.00594749, 149472.67411175, .16047689, -.12534081],
  Venus: [.72333566, .00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, .0000039, -.00004107, -.0007889, 58517.81538729, .00268329, -.27769418],
  Earth: [1.00000261, .01671123, -.00001531, 100.46457166, 102.93768193, 0, .00000562, -.00004392, -.01294668, 35999.37244981, .32327364, 0],
  Mars: [1.52371034, .0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, .00001847, .00007882, -.00813131, 19140.30268499, .44441088, -.29257343],
  Jupiter: [5.202887, .04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -.00011607, -.00013253, -.00183714, 3034.74612775, .21252668, .20469106],
  Saturn: [9.53667594, .05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -.0012506, -.00050991, .00193609, 1222.49362201, -.41897216, -.28867794],
  Uranus: [19.18916464, .04725744, .77263783, 313.23810451, 170.9542763, 74.01692503, -.00196176, -.00004397, -.00242939, 428.48202785, .40805281, .04240589],
  Neptune: [30.06992276, .00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, .00026291, .00005105, .00035372, 218.45945325, -.32241464, -.00508664],
  Pluto: [39.48211675, .2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684, -.00031596, .0000517, .00004818, 145.20780515, -.04062942, -.01183482],
};
function spot(name: string, T: number): [number, number, number] {
  const o = ORBIT[name], v = (i: number) => o[i] + o[i + 6] * T, a = v(0), e = v(1), I = v(2) * RAD, O = v(5) * RAD, w = v(4) * RAD - O, M = wrap(v(3) - v(4)) * RAD;
  let E = M; for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I);
  return [(cw * cO - sw * sO * cI) * x + (-sw * cO - cw * sO * cI) * y, (cw * sO + sw * cO * cI) * x + (-sw * sO + cw * cO * cI) * y, sw * Math.sin(I) * x + cw * Math.sin(I) * y];
}
function ecLat(name: string, ms: number): number {
  const T = (ms / 864e5 - 10957.5) / 36525;
  if (name === "Sun") return 0;
  if (name === "Moon") {
    const F = (93.272095 + 483202.0175233 * T) * RAD, D = (297.8501921 + 445267.1114034 * T) * RAD, m = (134.9633964 + 477198.8675055 * T) * RAD;
    return 5.128122 * Math.sin(F) + .280602 * Math.sin(m + F) + .277693 * Math.sin(m - F) + .173237 * Math.sin(2 * D - F) + .055413 * Math.sin(2 * D - m + F) + .046271 * Math.sin(2 * D - m - F) + .032573 * Math.sin(2 * D + F) + .017198 * Math.sin(2 * m + F);
  }
  const p = spot(name, T), q = spot("Earth", T), x = p[0] - q[0], y = p[1] - q[1];
  return Math.atan2(p[2] - q[2], Math.hypot(x, y)) / RAD;
}

/** Chiron and the North Node, [longitude, latitude]: the two points the planet table doesn't hold. */
let chiron: DataView | null = null;
function point(name: string, ms: number): [number, number] {
  const d = ms / 864e5 - 10957.5, T = d / 36525;
  if (name === "North Node") { const r = (a: number, b: number) => (a + b * T) * RAD, D = r(297.8501921, 445267.1114034), M = r(357.5291092, 35999.0502909), m = r(134.9633964, 477198.8675055), F = r(93.272095, 483202.0175233); return [125.0445479 - 1934.1362891 * T + .0020754 * T * T - 1.4979 * Math.sin(2 * (D - F)) - .15 * Math.sin(M) - .1226 * Math.sin(2 * D) + .1176 * Math.sin(2 * F) - .0801 * Math.sin(2 * (m - F)), 0]; }
  chiron ??= (() => { const raw = atob(CHIRON), b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); return new DataView(b.buffer); })();
  const t = chiron, x = (ms - Date.UTC(1950, 0, 1)) / 864e5 / 32 + 2, i = Math.floor(x), f = x - i, mix = (get: (k: number) => number) => { const a = get(i), w = [-f * (f - 1) * (f - 2) / 6, (f + 1) * (f - 1) * (f - 2) / 2, -(f + 1) * f * (f - 2) / 2, (f + 1) * f * (f - 1) / 6]; return a + w.reduce((sum, v, k) => sum + v * (get(i + k - 1) - a), 0); }, base = t.getUint16(i * 4, true);
  return [mix((k) => { const v = t.getUint16(k * 4, true); return v + Math.round((base - v) / 65536) * 65536; }) / 65536 * 360, mix((k) => t.getInt16(k * 4 + 2, true)) / 1000];
}
const turn = (x: number) => ((x % 360) + 360) % 360;

/** The four lines of every planet, Chiron and the North Node, for a birth minute; where each was in the zodiac; and the Rising sign anywhere. */
export interface Birth { lines: Line[]; sign: Record<string, number>; lon: Record<string, number>; /** The Rising sign, 0 to 11, for someone born that same minute somewhere else: a relocated chart. */ rising: (lon: number, lat: number) => number }
export async function linesFor(birth: number): Promise<Birth> {
  const sky = await loadSky(), T = (birth / 864e5 - 10957.5) / 36525, gmst = 280.46061837 + 360.98564736629 * (birth / 864e5 - 10957.5), e = (23.4392911 - .0130042 * T) * RAD, lines: Line[] = [], sign: Record<string, number> = {}, lon: Record<string, number> = {};
  for (const planet of [...sky.names, "Chiron", "North Node"]) {
    const own = planet === "Chiron" || planet === "North Node" ? point(planet, birth) : [sky.lon(planet, birth), ecLat(planet, birth)], deg = turn(own[0]), l = deg * RAD, b = own[1] * RAD; lon[planet] = deg; sign[planet] = Math.floor(deg / 30) % 12;
    const ra = Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)) / RAD, dec = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
    const side = (s: number): At => (lat) => { const c = -Math.tan(lat * RAD) * Math.tan(dec); return Math.abs(c) >= 1 ? null : wrap(ra + s * Math.acos(c) / RAD - gmst); };
    lines.push({ planet, angle: "rising", at: side(-1) }, { planet, angle: "setting", at: side(1) }, { planet, angle: "overhead", at: () => wrap(ra - gmst) }, { planet, angle: "beneath", at: () => wrap(ra - gmst + 180) });
  }
  const rising = (x: number, y: number) => { const r = (gmst + x) * RAD, f = Math.max(-66, Math.min(66, y)) * RAD; return Math.floor(turn(Math.atan2(Math.cos(r), -(Math.sin(r) * Math.cos(e) + Math.tan(f) * Math.sin(e))) / RAD) / 30); };
  return { lines, sign, lon, rising };
}
/** Miles from a place to the closest point of a line. */
export function milesTo(at: At, lon: number, lat: number): number {
  const near = (y: number) => { const x = Math.abs(y) > 84 ? null : at(y); return x === null ? 1e5 : Math.hypot(y - lat, wrap(lon - x) * Math.cos((lat + y) / 2 * RAD)) * 69.1; };
  let best = 1e5, y0 = lat; for (let d = -12; d <= 12; d += 1) { const m = near(lat + d); if (m < best) { best = m; y0 = lat + d; } }
  for (let d = -1; d <= 1; d += .05) best = Math.min(best, near(y0 + d));
  return best;
}

/* ---- What they asked ---- */
/** What a question is about: an area of life, or a planet they named. */
export interface Theme { area: Area | null; lines: Array<[string, Angle, number]> }
export type Area = "love" | "marriage" | "career" | "known" | "money" | "home" | "friends" | "luck" | "self" | "heal" | "purpose" | "new" | "change" | "spirit" | "art" | "venture" | "energy" | "teach" | "study" | "focus" | "ground" | "beauty";
/** When they name a planet and not an angle, the one that says it best. */
const BEST: Record<string, Angle> = { Sun: "overhead", Moon: "beneath", Mercury: "rising", Venus: "rising", Mars: "rising", Jupiter: "overhead", Saturn: "overhead", Uranus: "rising", Neptune: "beneath", Pluto: "rising", Chiron: "beneath", "North Node": "overhead" };
/**
 * Which lines truly answer each part of life, the way an astrologer would match them: career is overhead, love is rising or
 * setting, home is beneath. The number is how many miles farther a line has to be to lose to a better match.
 */
const LINES: Record<Area, string> = {
  love: "Venus rising 0, Venus setting 0, Moon setting 50, Jupiter setting 60, Sun setting 80, Venus beneath 70, Mars setting 100",
  marriage: "Venus setting 0, Jupiter setting 40, Moon setting 40, Sun setting 60, Saturn setting 80, Venus beneath 80, Venus rising 90",
  career: "Sun overhead 0, Jupiter overhead 10, Saturn overhead 40, Venus overhead 40, Mercury overhead 40, Mars overhead 40, North Node overhead 50, Moon overhead 70, Pluto overhead 80, Uranus overhead 90, Neptune overhead 110",
  known: "Sun overhead 0, Venus overhead 10, Moon overhead 10, Sun rising 20, Jupiter overhead 20, Venus rising 30, Jupiter rising 40, Mercury overhead 50",
  money: "Jupiter overhead 0, Jupiter rising 20, Jupiter setting 30, Jupiter beneath 40, Venus overhead 40, Sun overhead 50, Venus beneath 70, Saturn overhead 80",
  home: "Moon beneath 0, Venus beneath 20, Jupiter beneath 20, Sun beneath 40, Moon setting 60, Moon rising 60, Mercury beneath 90, Saturn beneath 100",
  friends: "Mercury setting 0, Jupiter setting 10, Venus setting 40, Mercury rising 40, Venus rising 40, Jupiter rising 40, Moon setting 50, Sun setting 50",
  luck: "Jupiter rising 0, Jupiter overhead 10, Jupiter setting 20, Jupiter beneath 20, Venus rising 30, Sun rising 40",
  self: "Sun rising 0, Jupiter rising 30, Mars rising 40, Venus rising 40, North Node rising 50",
  heal: "Chiron beneath 0, Chiron rising 10, Moon beneath 20, Neptune beneath 30, Chiron setting 40, Chiron overhead 60",
  purpose: "North Node overhead 0, North Node rising 10, North Node setting 30, North Node beneath 30, Sun overhead 70",
  new: "Uranus rising 0, Uranus overhead 30, Uranus beneath 30, Pluto rising 30, North Node rising 30, Uranus setting 70",
  change: "Pluto rising 0, Pluto beneath 10, Pluto overhead 20, Pluto setting 40, Uranus rising 80",
  spirit: "Neptune beneath 0, Neptune rising 10, Moon beneath 50, Jupiter beneath 50, Neptune overhead 60",
  art: "Neptune overhead 0, Venus overhead 10, Neptune rising 20, Venus rising 40, Neptune beneath 50, Sun overhead 70",
  venture: "Mars overhead 0, Jupiter overhead 10, Sun overhead 10, Saturn overhead 30, Uranus overhead 40, Mars rising 50",
  energy: "Mars rising 0, Sun rising 20, Mars overhead 30, Jupiter rising 50",
  teach: "Mercury overhead 0, Jupiter overhead 20, Mercury rising 30, Sun overhead 50",
  study: "Mercury rising 0, Mercury overhead 10, Mercury beneath 10, Mercury setting 50, Jupiter rising 60",
  focus: "Saturn overhead 0, Saturn rising 10, Saturn beneath 30, Saturn setting 70",
  ground: "Saturn beneath 0, Moon beneath 20, Saturn rising 60",
  beauty: "Venus overhead 0, Venus rising 10, Venus setting 50, Venus beneath 50",
};
const linesOf = (a: Area) => LINES[a].split(", ").map((t) => { const m = /^(.+) (\w+) (\d+)$/.exec(t)!; return [m[1], m[2] as Angle, +m[3]] as [string, Angle, number]; });
/** The lines that matter for a part of life and can be felt from a place, closest first. */
export const linesIn = (lines: Line[], area: Area, p: { lon: number; lat: number }) => linesOf(area).map(([n, a]) => lines.find((l) => l.planet === n && l.angle === a)!).map((l) => ({ ...l, miles: milesTo(l.at, p.lon, p.lat) })).filter((l) => l.miles <= 300).sort((a, b) => a.miles - b.miles);
/** What people ask for. The first that fits wins, so the particular comes before the general. */
const THEMES: Array<[RegExp, Area]> = [
  [/\b(heal|healing|trauma|wound|old patterns?|forgive)/i, "heal"], [/\b(purpose|destiny|destined|calling|karma|karmic|fate|meant to)\b/i, "purpose"],
  [/\b(start(ing)? over|start fresh|fresh start|new life|new start|reinvent|change my life|freedom|stuck|a rut|different person|escape)\b/i, "new"],
  [/\b(transform|power|powerful|rebirth|let(ting)? go|deep change)/i, "change"],
  [/\b(marry|marriage|married|wedding|husband|wife|settle down with|life partner|soul ?mate)\b/i, "marriage"], [/\b(love|dat(e|ing)|partner|relationship|romance|romantic|boyfriend|girlfriend|crush|sex)/i, "love"],
  [/\b(popular|famous|fame|known|followers?|audience|viral|public|reputation|attention|influence)/i, "known"],
  [/\b(spiritual|spirit|meditat|pray|prayer|retreat|faith|church|god)/i, "spirit"], [/\b(art|arts|artist|paint|music|sing|film|movie|acting|actor|creat|inspir|dream)/i, "art"],
  [/\b(start (a|my) (own )?(business|company)|entrepreneur|launch|on my own|compet|win\b)/i, "venture"], [/\b(energy|motivat|train|training|athlet|gym|sport|fitness|fit\b|brave|courage|bold)/i, "energy"],
  [/\b(teach|speak|speaker|podcast|media|content)/i, "teach"], [/\b(study|school|college|universit|learn|write|writing|book|language|think)/i, "study"],
  [/\b(friends?|friendships?|social|community|my people|meet people|network)/i, "friends"], [/\b(disciplin|focus|serious|master|hard work)/i, "focus"], [/\b(ground(ed|ing)?|stab(le|ility)|steady|structure|simple life)\b/i, "ground"],
  [/\b(confiden|self.?esteem|be seen|be myself|feel like myself|shine)/i, "self"], [/\b(beaut|style|fashion|model)/i, "beauty"],
  [/\b(money|rich|wealth|invest|afford|financ|paid|income|abundan)/i, "money"], [/\b(career|work|job|business|success|boss|promot|lead)/i, "career"],
  [/\b(luck|lucky|travel|adventure|vacation|trip|fun|happy|happi|grow)/i, "luck"], [/\b(home|family|kids?|child|children|baby|roots|settle|retire|rest|recover|calm|peace|safe|belong)/i, "home"],
];
const ANGLE_WORDS: Array<[RegExp, Angle]> = [[/\b(rising|ascendant|asc|ac)\b/i, "rising"], [/\b(setting|descendant|dsc|dc)\b/i, "setting"], [/\b(overhead|midheaven|culminating|mc)\b/i, "overhead"], [/\b(beneath|imum|ic)\b/i, "beneath"]];
/** What a question is about, or null when it only names a place, or nothing we know. */
export function themeOf(q: string): Theme | null {
  const named = Object.keys(BEST).find((p) => new RegExp(`\\b${p === "North Node" ? "north node|nodes?" : p}\\b`, "i").test(q)), angle = ANGLE_WORDS.find(([re]) => re.test(q))?.[1];
  if (named) return { area: null, lines: ANGLES.map((a) => [named, a, a === (angle ?? BEST[named]) ? 0 : 400]) };
  const t = THEMES.find(([re]) => re.test(q)); return t ? { area: t[1], lines: linesOf(t[1]) } : null;
}
type City = (typeof CITIES)[number];
const WORDY = /^(independence|enterprise|surprise|hope|paradise|commerce|normal|union|temple|liberty|concord|pleasanton|unity|friendship|florence|augusta|aurora|victoria|lawrence|wilson|carson|hoover|gary|marion|tyler|troy|eugene|allen|euless|eagan|coming|success|golden|nice|mobile|reading|bath|home|male|split|orange|jackson|columbia|columbus|springfield|lincoln|bend|most)$/i;
const AREAS: Array<[RegExp, (c: City) => boolean]> = [
  [/\b(?:the )?(west coast)\b/i, (c) => c[3] === "US" && c[1] < -116 && c[1] > -125], [/\b(?:the )?(east coast)\b/i, (c) => c[3] === "US" && c[1] > -82], [/\b(?:the )?(midwest)\b/i, (c) => c[3] === "US" && c[1] > -104 && c[1] < -80.5 && c[2] > 37.5], [/\b(?:the |deep |down )(south)\b(?! (?:america|africa|korea))/i, (c) => c[3] === "US" && c[1] > -100 && c[2] < 37.2],
  [/\bsouth america\b/i, (c) => COUNTRIES[c[3]]?.[1] === "SA"], [/\b(latin|central) america\b/i, (c) => COUNTRIES[c[3]]?.[1] === "SA" || (COUNTRIES[c[3]]?.[1] === "NA" && !/US|CA/.test(c[3]))], [/\bnorth america\b/i, (c) => COUNTRIES[c[3]]?.[1] === "NA"],
  [/\bcaribbean\b/i, (c) => /^(CU|PR|DO|HT|JM|TT|BS|BB)$/.test(c[3])], [/\bmiddle east\b/i, (c) => /^(AE|SA|QA|OM|YE|JO|LB|IL|IQ|IR|SY|KW|BH|TR|EG)$/.test(c[3])],
  [/\beurope\b/i, (c) => COUNTRIES[c[3]]?.[1] === "EU" && c[1] < 45], [/\basia\b/i, (c) => COUNTRIES[c[3]]?.[1] === "AS"], [/\bafrica\b(?<!south africa)/i, (c) => COUNTRIES[c[3]]?.[1] === "AF"],
  [/\b(america|united states|usa|stateside|the states)\b|\b(?:US|U\.S\.A?)(?![a-z])/, (c) => c[3] === "US"], [/\b(america|the us|the usa|in the states)\b/i, (c) => c[3] === "US"], [/\b(england|scotland|uk|britain)\b/i, (c) => c[3] === "GB"],
];
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/ı/g, "i").toLowerCase();
/** What people call them. */
const NICK: Array<[RegExp, string]> = [[/\bL\.?A\.?(?![a-z])|\bin la\b/, "Los Angeles"], [/\b(nyc|n\.y\.c\.|new york(?! (city|state))|manhattan|brooklyn|the big apple)\b/i, "New York City"], [/\b(sf|san fran|the bay area|bay area)\b/i, "San Francisco"], [/\b(washington,? d\.?c\.?|d\.?c\.?)(?![a-z])/i, "Washington, D.C."], [/\bvegas\b/i, "Las Vegas"], [/\bphilly\b/i, "Philadelphia"], [/\b(nola)\b/i, "New Orleans"], [/\bATL\b/, "Atlanta"], [/\bH-?town\b/i, "Houston"], [/\bchi-?town\b/i, "Chicago"]];
const SHORT = new Map("Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY,D.C. DC".split(",").map((t) => [t.slice(0, -3), t.slice(-2)]));
/** "Seattle Washington", "Buffalo, NY", "Paris France": a city with its state or country right behind it. That settles it, before anything else is read. */
function spelled(q: string): City | undefined {
  const t = ` ${plain(q).replace(/[^a-z' -]/g, " ").replace(/\s+/g, " ")} `, raw = ` ${q.replace(/[^A-Za-z' -]/g, " ").replace(/\s+/g, " ")} `, tidy = (x: string) => plain(x).replace(/[^a-z' -]/g, " ").replace(/\s+/g, " ").trim();
  return CITIES.filter((c) => { const [n, ...r] = c[0].split(", "), name = tidy(n), i = t.indexOf(` ${name} `); if (i < 0) return false; const region = r.join(", "), rest = t.slice(i + name.length + 1), short = c[3] === "US" ? SHORT.get(region) : undefined; return rest.startsWith(` ${tidy(region)} `) || (!!short && raw.slice(raw.toLowerCase().indexOf(` ${name} `) + name.length + 1).startsWith(` ${short} `)) || (c[3] === "GB" && / (england|uk|scotland|wales) /.test(rest.slice(0, 10))); })
    .sort((a, b) => b[0].split(",")[0].length - a[0].split(",")[0].length)[0];
}
/** When two places share a name: the one people dream about, then the bigger one, then the rest. */
const FAME = [1, 0, 2];
/** A city, state, country or part of the world named in the question. */
export function whereOf(q: string): { city?: City; area?: (c: City) => boolean } {
  const t = ` ${plain(q).replace(/[^a-z.' -]/g, " ")} `, has = (n: string) => t.includes(` ${n} `) || t.includes(` ${n}'s `);
  if (/\bwashington state\b|\bstate of washington\b/i.test(q)) return { area: (c) => c[0].endsWith(", Washington") };
  const sure = spelled(q); if (sure) return { city: sure };
  for (const [re, n] of NICK) if (re.test(q)) { const c = CITIES.find((x) => x[0] === n || x[0].startsWith(`${n},`)); if (c) return { city: c }; }
  for (const [re, f] of AREAS) if (re.test(q)) return { area: f };
  const state = [...new Set(CITIES.filter((c) => c[3] === "US").map((c) => c[0].split(", ")[1]))].sort((a, b) => b.length - a.length).find((s) => s !== "New York" && s !== "Washington" && has(plain(s)) && !CITIES.some((c) => { const n = plain(c[0].split(",")[0]); return n.length > s.length && ` ${n} `.includes(` ${plain(s)} `) && has(n); }));
  const city = CITIES.filter((c) => { const n = c[0].split(",")[0]; return has(plain(n)) && (!WORDY.test(n) || q.includes(n)) && (c[4] !== 2 || q.includes(n) || new RegExp(`\\b(in|near|at|to|is|about) ${n.replace(/[^\w ]/g, ".")}\\b`, "i").test(q)) && (!state || c[0].endsWith(state)); }).sort((a, b) => { const x = plain(a[0].split(",")[0]), y = plain(b[0].split(",")[0]); return (x.includes(y) || y.includes(x) ? y.length - x.length : t.indexOf(` ${x}`) - t.indexOf(` ${y}`)); }).sort((a, b) => plain(a[0].split(",")[0]) !== plain(b[0].split(",")[0]) ? 0 : FAME[a[4]] - FAME[b[4]])[0];
  if (city && city[0].split(",")[0] !== state) return { city };
  if (state) return { area: (c) => c[3] === "US" && c[0].endsWith(state) };
  const cc = Object.keys(COUNTRIES).sort((a, b) => COUNTRIES[b][0].length - COUNTRIES[a][0].length).find((k) => has(plain(COUNTRIES[k][0])));
  return cc ? { area: (c) => c[3] === cc } : {};
}
/** Far enough from a line to still be on it, and how far it can be felt at all. */
const ON = 150, FELT = 300;
export interface Answer { line: Line; places: Place[]; /** Which of them to open on. */ start: number; /** The part of life they asked about, when they asked about it in one city. */ about: Area | null; /** When nowhere they named is close: the nearest good place in that country, or anywhere. */ better?: string }
/** The line that answers a question, and every city along it from north to south: or the one city they named. */
export function answer(lines: Line[], q: string, /** Stay in this country unless the question names a place. */ within?: string, /** What the birth chart adds to each planet, in points; each is worth four miles. */ loud: (planet: string) => number = () => 0): Answer {
  const named = whereOf(q), city = named.city, area = named.area ?? (!city && within ? (c: City) => c[3] === within : undefined), theme = themeOf(q);
  // "What is Houston doing for me?": whichever line of theirs is closest to it. Anything we don't understand: where they'd feel at home.
  const want: Array<[Line, number]> = !theme && city ? lines.map((l) => [l, 0]) : (theme?.lines ?? linesOf("home")).map(([p, a, far]) => [lines.find((l) => l.planet === p && l.angle === a)!, far]);
  const known = CITIES.filter((c) => c[4] !== 2), pool = city ? [city] : area ? known.filter(area) : known, apart = (a: City, b: City) => Math.hypot(a[2] - b[2], wrap(a[1] - b[1]) * Math.cos(a[2] * RAD));
  const nearby = (l: Line, c: City) => { const x = l.at(c[2]); return x !== null && Math.abs(wrap(x - c[1])) * Math.cos(c[2] * RAD) < 14; };
  let best: { c: City; l: Line; m: number; s: number } | null = null;
  for (const [l, far] of want) for (const c of pool) { if (pool.length > 40 && !nearby(l, c)) continue; const m = milesTo(l.at, c[1], c[2]), s = m + far - loud(l.planet) * 4 + (m > FELT ? 500 : 0) - (c[4] === 1 ? 45 : 0); if (!best || s < best.s) best = { c, l, m, s }; }
  best ??= { c: pool[0] ?? CITIES[0], l: want[0][0], m: 1e5, s: 0 };
  const { c, l, m } = best, put = (x: City): Place => ({ name: x[0], lon: x[1], lat: x[2], miles: milesTo(l.at, x[1], x[2]) });
  // Every stop down the line, well apart; the whole country's or the whole world's, whichever they're looking at.
  let stops: City[] = [c];
  if (m <= FELT) { const along = (city ? known.filter((x) => x[3] === city[3]) : pool).filter((x) => x !== c && nearby(l, x)).map((x) => ({ x, m: milesTo(l.at, x[1], x[2]) })), add = (reach: number) => { for (const { x } of along.filter((o) => o.m <= reach).sort((a, b) => b.x[4] - a.x[4])) if (stops.length < 30 && stops.every((o) => apart(o, x) > 1.1)) stops.push(x); }; add(ON); if (stops.length < 3) add(FELT); }
  stops = stops.sort((a, b) => b[2] - a[2]);
  let better: { n: string; s: number } | null = null;
  if (m > FELT) for (const same of [true, false]) { if (better) break; for (const x of known) { if (same !== (x[3] === c[3])) continue; for (const [k, far] of want) { if (!nearby(k, x)) continue; const d = milesTo(k.at, x[1], x[2]) + far - x[4] * 45; if (d < 200 && (!better || d < better.s)) better = { n: x[0], s: d }; } } }
  return { line: l, places: stops.map(put), start: stops.indexOf(c), about: city ? theme?.area ?? null : null, better: better?.n };
}
/** Other lines passing close to a place. */
export function passing(lines: Line[], own: Line, p: { lon: number; lat: number }): Array<Line & { miles: number }> {
  return lines.filter((l) => l !== own).map((l) => ({ ...l, miles: milesTo(l.at, p.lon, p.lat) })).filter((l) => l.miles < 300).sort((a, b) => a.miles - b.miles).slice(0, 3);
}
/** Where one of this planet's lines crosses another planet's on nearly the same latitude. The two are felt all along it. */
export function crossing(lines: Line[], planet: string, lat: number): { planet: string; miles: number; north: boolean } | null {
  let best: { planet: string; miles: number; north: boolean } | null = null;
  const own = lines.filter((l) => l.planet === planet && (l.angle === "rising" || l.angle === "setting")), flat = lines.filter((l) => l.planet === planet && l.angle !== "rising" && l.angle !== "setting");
  for (const a of [...own, ...flat]) for (const b of lines) {
    if (b.planet === planet || (flat.includes(a) && b.angle !== "rising" && b.angle !== "setting")) continue;
    let was: number | null = null;
    for (let d = -1; d <= 1.001; d += .1) { const x = a.at(lat + d), y = b.at(lat + d), gap: number | null = x === null || y === null ? null : wrap(x - y); if (gap !== null && was !== null && gap * was <= 0 && Math.abs(gap) < 20) { const miles = Math.abs(d - .05) * 69.1; if (!best || miles < best.miles) best = { planet: b.planet, miles, north: d > .05 }; } was = gap; }
  }
  return best;
}
/** How that planet sits in their own birth chart: its closest aspect. */
export function aspectOf(lon: Record<string, number>, planet: string): { to: string; kind: "joins" | "squares" | "opposes" | "trines" | "sextiles"; tense: boolean; off: number } | null {
  let best: { to: string; kind: "joins" | "squares" | "opposes" | "trines" | "sextiles"; tense: boolean; off: number } | null = null;
  for (const to of Object.keys(lon)) { if (to === planet || to === "Chiron" || to === "North Node") continue; const d = Math.abs(wrap(lon[planet] - lon[to])); for (const [at, kind, orb] of [[0, "joins", 7], [60, "sextiles", 4], [90, "squares", 6], [120, "trines", 6], [180, "opposes", 7]] as const) { const off = Math.abs(d - at); if (off < orb && (!best || off < best.off)) best = { to, kind, off, tense: kind === "squares" || kind === "opposes" || (kind === "joins" && /Mars|Saturn|Pluto|Neptune|Uranus/.test(to)) }; } }
  return best;
}

/* ---- Coastlines near a place, only when they're needed ---- */
let shores: Promise<Array<{ p: Float32Array; box: [number, number, number, number] }>> | null = null;
function loadShores() {
  shores ??= import("./shoreData").then(({ default: text }) => {
    const raw = atob(text), out: Array<{ p: Float32Array; box: [number, number, number, number] }> = []; let i = 0;
    const v = () => { let z = 0, m = 1, b; do { b = raw.charCodeAt(i++); z += (b & 127) * m; m *= 128; } while (b > 127); return z & 1 ? -(z + 1) / 2 : z / 2; };
    while (i < raw.length) { const n = v(), p = new Float32Array(n * 2); let x = 0, y = 0, a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let k = 0; k < n; k++) { x += v(); y += v(); p[k * 2] = x / 100; p[k * 2 + 1] = y / 100; a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); } out.push({ p, box: [a / 100, b / 100, c / 100, d / 100] }); }
    return out;
  }).catch((e) => { shores = null; throw e; });
  return shores;
}
/** Shorelines inside a box as runs of [lon, lat], and whole rings for telling land from sea. */
export async function shoreNear(lon: number, lat: number, wide: number, tall: number) {
  const all = await loadShores(), runs: number[][] = [], rings: Float32Array[] = [], [a, b, c, d] = [lon - wide, lat - tall, lon + wide, lat + tall];
  for (const { p, box } of all) for (const s of [-360, 0, 360]) {
    if (box[0] + s > c || box[2] + s < a || box[1] > d || box[3] < b) continue;
    const r = s ? p.map((v, i) => i & 1 ? v : v + s) : p; rings.push(r);
    let run: number[] = [];
    for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, inside = (k: number) => r[k] >= a && r[k] <= c && r[k + 1] >= b && r[k + 1] <= d, edge = Math.abs(wrap(r[i])) > 179.98 && Math.abs(wrap(r[j])) > 179.98; if (!edge && (inside(i) || inside(j))) { if (!run.length) run.push(r[i], r[i + 1]); run.push(r[j], r[j + 1]); } else if (run.length) { runs.push(run); run = []; } }
    if (run.length) runs.push(run);
  }
  return { runs, rings };
}
