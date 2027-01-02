import { type Angle, type Line } from "./astromap";

/**
 * CROSSINGS. Where two of their lines cross, both planets are felt together, and not only at that spot: along that whole
 * latitude, all the way around the Earth. So every pair is checked from every place, not just the line they landed on.
 * About 2° north or south still counts (140 miles). Within 70 miles it's plain; farther out it's quieter.
 */
export interface Cross { a: string; b: string; aAngle: Angle; bAngle: Angle; lat: number; miles: number; north: boolean }
const REACH = 2.1, ORDER = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron", "North Node"];
const turn = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180, flat = (a: Angle) => a === "overhead" || a === "beneath";

export function crossingsNear(lines: Line[], lat: number): Cross[] {
  const best = new Map<string, Cross>();
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const one = lines[i], two = lines[j];
    if (one.planet === two.planet || (flat(one.angle) && flat(two.angle))) continue; // overhead and beneath run pole to pole, so those never meet
    let was: number | null = null;
    for (let d = -REACH - .1; d <= REACH + .05; d += .1) {
      const x = one.at(lat + d), y = two.at(lat + d), gap = x === null || y === null ? null : turn(x - y);
      if (gap !== null && was !== null && gap * was <= 0 && Math.abs(gap - was) < 20) {
        const at = d - .1 * Math.abs(gap) / (Math.abs(gap) + Math.abs(was) || 1), miles = Math.abs(at) * 69.1;
        const [p, q] = ORDER.indexOf(one.planet) <= ORDER.indexOf(two.planet) ? [one, two] : [two, one], key = `${p.planet}+${q.planet}`, had = best.get(key);
        if (Math.abs(at) <= REACH && (!had || miles < had.miles)) best.set(key, { a: p.planet, b: q.planet, aAngle: p.angle, bAngle: q.angle, lat: lat + at, miles, north: at > 0 });
      }
      was = gap;
    }
  }
  return [...best.values()].sort((x, y) => x.miles - y.miles).slice(0, 3);
}

/** What two planets do together in a place, straight: the good and the cost. Written once; the chart picks. */
const TOGETHER: Record<string, string> = {
  "Sun+Moon": "What you want and what you need line up here. You feel like one person instead of two.",
  "Sun+Mercury": "People hear you here. It’s good for speaking, teaching and being known for what you say.",
  "Sun+Venus": "You’re liked before you try. It’s easy to get comfortable and stop pushing.",
  "Sun+Mars": "You’ve got drive and nerve here. You’ll also pick fights you didn’t need.",
  "Sun+Jupiter": "Doors open and people bet on you. Watch the big promises.",
  "Sun+Saturn": "You earn everything here, slowly. The respect is real, and so is the tiredness.",
  "Sun+Uranus": "You become someone new here, and fast. Don’t count on it staying still.",
  "Sun+Neptune": "You feel inspired, and a little lost. People see what they want to see in you.",
  "Sun+Pluto": "You find out how strong you are, usually because something tested you.",
  "Sun+Chiron": "An old hurt about being seen comes up here, and it’s where you start to get over it.",
  "Sun+North Node": "The right people notice you. It feels like you’re supposed to be there.",
  "Moon+Mercury": "You can finally say what you feel. You may also think about it all night.",
  "Moon+Venus": "It’s soft here. You’re cared for, and home feels good.",
  "Moon+Mars": "Everything hits harder. You protect your people, and you snap at them too.",
  "Moon+Jupiter": "You feel safe and well fed here. People are generous with you.",
  "Moon+Saturn": "It can get lonely. You end up being the strong one, and you carry home on your own back. What you build for yourself here does last.",
  "Moon+Uranus": "You feel free and a little unsettled. Home keeps changing.",
  "Moon+Neptune": "You pick up on everything. Beautiful for art and rest, hard on your boundaries.",
  "Moon+Pluto": "Old feelings come up, strong ones. You leave lighter than you came, but not right away.",
  "Moon+Chiron": "This is where the family stuff comes up, and where it can finally heal.",
  "Moon+North Node": "You meet people who feel like family, and some of them change your life.",
  "Mercury+Venus": "You’re charming here. Good for writing, selling and first dates.",
  "Mercury+Mars": "You think fast and talk fast. Great for winning an argument you’ll be sorry about later.",
  "Mercury+Jupiter": "Big ideas and good news. Study, publish or teach here. Read the small print.",
  "Mercury+Saturn": "You get serious and get it written. It can also get quiet and heavy in your head.",
  "Mercury+Uranus": "Your best ideas come here, all at once. Sleep is another story.",
  "Mercury+Neptune": "Your imagination is wide open. Get every agreement in writing.",
  "Mercury+Pluto": "You see what people aren’t saying. Good for research, hard on small talk.",
  "Mercury+Chiron": "You find words for something you never could say.",
  "Mercury+North Node": "One conversation here can change your direction.",
  "Venus+Mars": "There’s chemistry everywhere. It starts quickly, and not all of it is meant to last.",
  "Venus+Jupiter": "Love, money and good times come easily. So does overdoing it.",
  "Venus+Saturn": "Love takes its time here. You meet fewer people, and the one who stays is serious.",
  "Venus+Uranus": "You fall for someone you never would have picked. It’s exciting, and it can end the way it started.",
  "Venus+Neptune": "It’s romantic here, like a movie. Make sure they’re who you think they are.",
  "Venus+Pluto": "You don’t love halfway here. It can pull you in deep, and jealousy comes with it.",
  "Venus+Chiron": "You learn what you’re worth here, sometimes by getting less than that first.",
  "Venus+North Node": "You meet someone who matters. It may not be forever, but it isn’t random.",
  "Mars+Jupiter": "Big moves pay off here. You have the energy, so pick one thing and go.",
  "Mars+Saturn": "You push and it pushes back. You get strong here, and worn out if you never stop.",
  "Mars+Uranus": "Things happen suddenly. You’re brave here, so slow down on the road and in an argument.",
  "Mars+Neptune": "Your energy comes and goes. Use it for something creative, and rest when you’re tired.",
  "Mars+Pluto": "It’s intense. You can do what you thought was impossible, and so can whoever’s against you.",
  "Mars+Chiron": "You learn to stand up for yourself, because something here makes you.",
  "Mars+North Node": "You act on the thing you’ve been putting off. People push you toward it.",
  "Jupiter+Saturn": "Good luck that you have to work for. It’s one of the best for building something that lasts.",
  "Jupiter+Uranus": "You get a lucky break you didn’t see coming. Say yes quickly.",
  "Jupiter+Neptune": "Your faith gets bigger here. So can the fantasy, so check the numbers.",
  "Jupiter+Pluto": "You can build something big, with real money and power behind it. Keep it honest.",
  "Jupiter+Chiron": "Someone here teaches you something that helps you heal. Later, you teach it.",
  "Jupiter+North Node": "You’re in the right place, and the right people show up to help.",
  "Saturn+Uranus": "You want freedom and you want something steady, and you have to build a life that has both.",
  "Saturn+Neptune": "A dream gets real here, or you find out it was only a dream. Both help.",
  "Saturn+Pluto": "It’s heavy, and it makes you tough. Come with a reason and a date to leave.",
  "Saturn+Chiron": "You face something old and hard here, and you’re finally grown enough for it.",
  "Saturn+North Node": "You take on something serious here, and it turns out to be yours to do.",
  "Uranus+Neptune": "You see life differently here. It’s more about your mind than your plans.",
  "Uranus+Pluto": "Everything gets shaken up. People come here to start over, whether they planned to or not.",
  "Uranus+Chiron": "You stop hiding the thing that makes you different.",
  "Uranus+North Node": "Your life changes direction here, quickly.",
  "Neptune+Pluto": "It’s deep and dreamy, and hard to explain. Most people feel it more than they see it.",
  "Neptune+Chiron": "It’s a gentle place to grieve, rest and forgive.",
  "Neptune+North Node": "Your intuition leads here. You end up where you were meant to be without a map.",
  "Pluto+Chiron": "You go all the way to the bottom of an old hurt here, and come back up.",
  "Pluto+North Node": "Someone or something here changes you for good.",
  "Chiron+North Node": "The thing that hurt you turns out to be how you help people.",
};
export const crossTitle = (c: Cross) => `${c.a} and ${c.b}`;
export const crossSays = (c: Cross) => `${TOGETHER[`${c.a}+${c.b}`] ?? ""} ${c.miles < 12 ? "They cross right at this latitude, so you’d feel it clearly." : c.miles <= 70 ? `They cross about ${Math.round(c.miles)} miles ${c.north ? "north" : "south"} of here, close enough to feel clearly.` : `They cross about ${Math.round(c.miles)} miles ${c.north ? "north" : "south"} of here, so it’s quieter, but it’s there.`}`.trim();

/** What each part of life is called on the map. */
const LIFE_OF = ["", "who you are", "your money", "how you talk and write", "your home and family", "romance, kids and fun", "your daily work and health", "partners", "trust and shared money", "travel, study and publishing", "your career", "your friends and audience", "rest and your inner life"];
const RULES: Record<string, number[]> = { Sun: [4], Moon: [3], Mercury: [2, 5], Venus: [1, 6], Mars: [0, 7], Jupiter: [8, 11], Saturn: [9, 10], Uranus: [10], Neptune: [11], Pluto: [7] };

/** What this planet runs in THEIR chart, so a Mars line isn't the same Mars line everyone gets. */
export function runs(planet: string, sign: number, rising: number | null): string {
  if (rising === null) return "";
  const house = (s: number) => (s - rising + 12) % 12 + 1, lives = house(sign), rules = (RULES[planet] ?? []).map(house).sort((a, b) => a - b), name = /^(Sun|Moon|North Node)$/.test(planet) ? `Your ${planet}` : planet;
  const runsIt = rules.map((h) => LIFE_OF[h]).join(", and also ");
  if (!rules.length) return `${name} sits in the part of your chart about ${LIFE_OF[lives]}, so that’s what this place wakes up.`;
  return `In your chart, ${name.replace(/^Your/, "your")} runs ${runsIt}${rules.includes(lives) ? ", and it lives right there" : `. It sits in the part about ${LIFE_OF[lives]}`}. So that’s what this place turns up.`;
}
