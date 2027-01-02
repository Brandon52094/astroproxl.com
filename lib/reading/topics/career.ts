import type { TopicConfig } from "./types";

export const career: TopicConfig = {
  id: "career",
  label: "Career",
  // base (+ Uranus, Midheaven, Vesta, Pallas for career)
  relevantPlanets: new Set(["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Midheaven", "Vesta", "Pallas"]),
  relevantHouses: new Set([10, 6, 2]),
  relevantAspects: new Set(["conjunction", "opposition", "square", "trine", "sextile"]),
  relevantAngles: new Set(["Midheaven", "Ascendant", "Imum Coeli"]),
  owns: {
    points: ["Midheaven"],
    houses: [[10, 5, "career and reputation"], [6, 4, "daily work"]],
  },
  focusLine: "CAREER & PROFESSION — the role, the people with power over it, and what is about to shift",
  windowInstruction: [
    "CAREER READING — what carries the story, strongest first:",
    "  - Slow planets on the Midheaven or the ruler of the 10th: the career event itself — Jupiter a promotion or offer, Saturn more responsibility or a test, Uranus a sudden role change or exit, Pluto a power shift or full reinvention of the work.",
    "  - Slow planets on the Sun, Moon or Ascendant (life weather): the reader is changing, so what they want from work changes too. Show how it lands in career.",
    "  - Saturn or Uranus on the ruler of the 6th: daily work changes — workload, team, schedule, or the job itself.",
    "  - Stations on the Sun, Midheaven or the 10th-house ruler: the turning point — a decision, a review, a direction change.",
    "  - Vesta contacts: a period of devoted, focused output. Pallas contacts: the strategic opening, seeing the winning move.",
    "  - Transiting Sun, Mars, Mercury, Venus or Moon: the DAYS when it shows — an interview, a review, a pitch, a hard conversation. Never the story on their own.",
    "",
    "WHAT A CAREER PREDICTION NAMES:",
    "  - The people by their role: the boss, a decision-maker, a client, a colleague, a recruiter.",
    "  - The concrete event: what is offered, asked of them, announced, reviewed, decided or ended.",
    "  - How it lands: a step up, a test, a change of direction, or an exit, and what to do about it.",
    "",
    "NATAL LENS: read the natal Sun, Saturn, Mars and the 10th and 6th houses to say how this reader works, leads and handles authority, and why this period hits them the way it does.",
    "",
    "Do not invent a career event from a love or money signal. Life-weather transits are the exception: say how they change the reader's work life.",
  ].join("\n"),
};