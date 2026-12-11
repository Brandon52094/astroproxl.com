import type { TopicConfig } from "./types";

export const whatsComing: TopicConfig = {
  id: "general",
  label: "What's Coming",
  // base + Chiron, plus the outer planets and the Node: a whole-life read is
  // driven by slow planets, so they earn topic weight here.
  relevantPlanets: new Set([
    "Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn",
    "Uranus", "Neptune", "Pluto", "North Node", "Chiron",
  ]),
  relevantHouses: new Set([1, 4, 7, 10]),
  relevantAspects: new Set(["conjunction", "opposition", "square", "trine", "sextile"]),
  relevantAngles: new Set(["Ascendant", "Midheaven", "Descendant", "Imum Coeli"]),
  focusLine: "WHAT'S COMING — the whole life: the season the reader is in, and the one development that matters most next",
  windowInstruction: [
    "WHAT'S COMING READING — what carries the story, strongest first:",
    "  - The SPINE and any PEAK trigger window lead. Then life weather: slow planets (Jupiter, Saturn, Uranus, Neptune, Pluto) on the Sun, Moon, Ascendant, Midheaven or Time Lord — the season the reader is living in.",
    "  - Slow planets on the angles: the area of life where it shows — Ascendant the self and body, Midheaven work and reputation, Descendant partners and close one-on-ones, IC home and family.",
    "  - Stations on a natal point: the turning point, when what has been building locks in.",
    "  - Chiron contacts: an old wound surfacing, to be worked with rather than around.",
    "  - Transiting Sun, Moon, Mercury, Venus or Mars: the DAYS when the main story shows itself. Never the story on their own.",
    "",
    "CHOOSE THE ARENA: lead with the ONE area of life where the strongest evidence actually lands (love, money, work, home, health routines, or the self). Name it plainly in the glimpse. Do not spread thin across every area to cover the whole life.",
    "A second area may appear only if a second strong signal clearly points there.",
    "",
    "WHAT A PREDICTION NAMES: the person by their role in the dynamic, the concrete scene (what is said, offered, decided, ended or begun), and how it lands.",
    "",
    "NATAL LENS: read the natal Sun, Moon, Ascendant and Time Lord to say who this reader is right now and why this season hits them the way it does.",
    "",
    "TIMING: let the evidence decide whether the reading is immediate, structural, or both. Give one long-term theme and one immediate action; do not invent a short-term event for variety.",
  ].join("\n"),
};