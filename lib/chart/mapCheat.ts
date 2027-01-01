import type { Angle, Birth } from "./astromap";
import { partsOf, type Part } from "./mapForce";
import type { Side } from "./mapText";

/**
 * THE CHEAT CODE: how to play a place in their favor, whatever the chart says about it. Five moves: how to work the line,
 * what to lead with, how to cover the weak spot, where to live, and which day is theirs. Somewhere with no line close by,
 * the closest other line steps in, or the planet that would rule their chart there, so there's always a way to play it.
 */
/** Working each line. */
const PLAY: Record<string, Record<Angle, string>> = {
  Sun: { rising: "Introduce yourself first, and say what you do in one sentence. This place rewards whoever steps up, so don’t wait to be picked.", setting: "Find one person who’s already where you want to be, and make yourself useful to them. Your luck here travels through people.", overhead: "Put your real name on everything: the door, the website, the work. One public win here does more than ten quiet ones.", beneath: "Make your home your headquarters. Host, work from there, and let people come to you." },
  Moon: { rising: "Tell people how you feel before it shows on your face. Then give yourself one night a week with nobody in it.", setting: "Decide what you won’t do for people before you get there. Then let somebody take care of you, and don’t argue about it.", overhead: "Share something true in public. People here follow warmth, so your story will do more for you than your résumé.", beneath: "Set up your home first, before the job and before the friends. Once you sleep well here, everything else falls in line." },
  Mercury: { rising: "Carry a notebook and talk to strangers. Your best ideas here come out of your mouth before you’ve thought of them.", setting: "Ask more questions than you answer, and follow up within a day. That’s what turns a good talk into something real.", overhead: "Publish it: the newsletter, the class, the talk. This place pays you for saying it out loud.", beneath: "Set up one good desk by a window, and protect your mornings. Finish the thing here that you couldn’t finish anywhere else." },
  Venus: { rising: "Dress well, smile, and let people come to you. Ask for the favor, the table, the discount. You’ll hear yes more than you’re used to.", setting: "Say yes to introductions, and tell people plainly that you’re looking. Somebody here knows somebody.", overhead: "Make your work look beautiful, and charge more for it. Your taste is worth money here.", beneath: "Spend on your home before your wardrobe, and have people over. The good things here happen at your table." },
  Mars: { rising: "Move your body every morning, or that energy turns into an argument. Then go after the thing that scares you, first thing.", setting: "Say what bothers you the same day. Keep the people who can take a real conversation, and leave the ones who only like to fight.", overhead: "Go for the job that feels one size too big. Finish what you start, and let your work do the arguing.", beneath: "Give your hands something to do at home: paint it, fix it, build it. Take family arguments outside, on a walk." },
  Jupiter: { rising: "Ask for more than feels polite. Then pick three things to say yes to, and turn down the rest.", setting: "Go where generous people already are: classes, fundraisers, other people’s parties. One of them opens your next door.", overhead: "Aim two levels higher than you planned. Tell everyone the big version of what you want, because someone here can give it to you.", beneath: "Get the bigger place, or make the one you have feel big. Your luck here starts at home, so invite people in." },
  Saturn: { rising: "Pick one habit and keep it for ninety days. This place pays you back for showing up, and it ignores everything else.", setting: "Choose two or three people and show up for them. Skip the crowd, because loyalty is what works here.", overhead: "Take the hard job nobody wants, and do it well. In two years you’ll be the one they can’t replace.", beneath: "Build a routine with people in it: a class, a church, a standing dinner. That’s what keeps quiet from turning into lonely." },
  Uranus: { rising: "Change one thing about yourself the first week. This place helps whoever stops explaining themselves.", setting: "Enjoy people without planning around them. The ones still here after a year are the ones to build with.", overhead: "Bring the idea that’s too strange for home. Keep three months of money saved, and take the leap here.", beneath: "Rent, don’t buy. Keep your life light enough to move, and you’ll be ready when the better thing shows up." },
  Neptune: { rising: "Make things and let people see them. Tell them exactly who you are and what you charge, so they don’t fill in the blanks.", setting: "Enjoy the romance, and check the facts. Meet their friends, see where they live, and watch what they do.", overhead: "Lead with your art, and hire someone for the numbers. A contract is what keeps the dream yours.", beneath: "Put your bills on autopay, then let yourself drift. The quiet here is where your best work comes from." },
  Pluto: { rising: "Tell fewer people your plans, and make bigger ones. You come out of this place stronger once you stop fighting the change.", setting: "Say your limits out loud, early. The right person respects them, and the wrong one shows you right away.", overhead: "Learn who really makes the decisions, and keep your hands clean. Power goes to whoever stays calm here.", beneath: "Go through the old boxes, for real. Make peace with one family thing, and this place gets lighter." },
  Chiron: { rising: "Say the thing you’re embarrassed about first. Once you own it, nobody here can use it against you.", setting: "Ask “do you want help, or do you want me to listen?” You’ll keep your energy and your friends.", overhead: "Teach what you had to learn the hard way. That story is your best credential here.", beneath: "Do one kind thing for the kid you used to be. It sounds small, and it’s what opens this place up." },
  "North Node": { rising: "Say yes before you feel ready. Ready comes later here.", setting: "Follow up with whoever keeps crossing your path. That’s the point of this place.", overhead: "Take the smaller title if the work feels right. It grows fast once you’re in the right room.", beneath: "Start one tradition of your own: a Sunday meal, a garden, anything you repeat. That’s how this place becomes yours." },
};
const LIVE_IN: Record<string, string> = {
  Sun: "Somewhere bright, close to the center of things. Get sun on your face before you check your phone.",
  Moon: "Near water, or on a street where people know each other’s names.",
  Mercury: "Where you can walk to coffee, books and people. You need some noise within reach.",
  Venus: "The pretty street over the bigger place. You do better around things you like looking at.",
  Mars: "Near a gym, a trail or a court. If you can’t burn it off, you’ll bring it home.",
  Jupiter: "Near a college, a park or the airport. You want open space and people from everywhere.",
  Saturn: "An older building on a quiet street. Make sure it gets good light, because this place can feel gray without it.",
  Uranus: "The neighborhood that’s changing. Skip the long lease.",
  Neptune: "By the water. Ocean, lake or river, it clears your head every time.",
  Pluto: "Somewhere private: a top floor, a locked gate, a place that’s only yours.",
  Chiron: "Close to something gentle: a garden, a good friend, a place to pray.",
  "North Node": "The side of town you wouldn’t normally pick. That’s usually the right one here.",
};
/** Each planet has had its own day for two thousand years. The newer ones share their sign's old ruler's. */
const DAY: Record<string, [string, string]> = {
  Sun: ["Sunday", "Plan your week, post the thing, and be seen."],
  Moon: ["Monday", "Start things then. Your instincts are sharpest."],
  Mercury: ["Wednesday", "Send it then: the email, the application, the text."],
  Venus: ["Friday", "Book the date, the dinner, the photo shoot."],
  Mars: ["Tuesday", "Do the hard thing then: the workout, the pitch, the honest talk."],
  Jupiter: ["Thursday", "Ask for what you want then. It’s your lucky day here."],
  Saturn: ["Saturday", "Get ahead while everyone else rests."],
  Uranus: ["Saturday", "Leave it open. The surprise is usually the good part."],
  Neptune: ["Thursday", "Keep the night for art, music or prayer. That’s when it comes through."],
  Pluto: ["Tuesday", "Clear something out: a drawer, a debt, a grudge."],
  Chiron: ["Monday", "Check on yourself before you check on anyone else."],
  "North Node": ["Every new moon", "Start something small, and watch it grow here."],
};
const LEAD: Record<Side, string> = {
  love: "Your heart does better here than your to-do list, so make time for people first.", career: "Line it up before you land if you can. Once work is moving, the rest follows.", money: "It flows better here, so set your price high and save while it’s good.",
  home: "Get settled first, and you’ll have something solid to stand on.", friends: "Find your people first, because everything else here comes through them.", look: "",
};
/** The weak spot, by the element it runs on there: fire, earth, air, water. */
const COVER: Record<Side, [string, string, string, string]> = {
  love: ["It burns hot and fast, so wait a month before you call it anything.", "It gets serious too soon, so plan things that are only for fun.", "It stays in your heads, so put the phone down and meet in person.", "You’ll feel it before you know them, so ask real questions early."],
  career: ["You’ll want to quit or fight, so sleep on it before you send it.", "It can feel stuck, so ask for a date when things get reviewed.", "You’ll have too many ideas, so pick one and finish it.", "You’ll take work personally, so keep one friend there who tells you the truth."],
  money: ["You’ll spend it while you’re excited, so wait two days on anything big.", "You’ll worry about it more than you need to, so look once a week and then stop.", "It comes in pieces, so put part of each one away the day it lands.", "You’ll spend it on feelings and on other people, so set an amount for giving."],
  home: ["It gets tense, so get out and move before you talk about it.", "It can feel heavy, so keep it small and bring in light and plants.", "It’s never quiet, so keep one room with no phones in it.", "Old feelings sit in the walls, so open the windows and have people over."],
  friends: ["They’re fun and they come and go, so keep an old friend on the phone.", "It takes time, so join something that meets every week.", "You’ll know everyone and feel close to no one, so have two people over at a time.", "It gets deep and messy, so don’t get in the middle."],
  look: ["", "", "", ""],
};
const RULER = ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"];
export interface Move { name: string; says: string }
export function cheatCode(b: Birth, rising: number | null, line: { planet: string; angle: Angle } | null, p: { lon: number; lat: number }, ask?: { word: string; go: string }): Move[] {
  const parts = partsOf(b, rising, p), rank = (x: Part) => x.points, best = [...parts].sort((x, y) => rank(y) - rank(x))[0], worst = [...parts].sort((x, y) => rank(x) - rank(y))[0], planet = line?.planet ?? RULER[b.rising(p.lon, p.lat)], [day, what] = DAY[planet];
  const first = line ? PLAY[line.planet][line.angle] : PLAY[planet].rising;
  return [
    ...(ask ? [{ name: `For your ${ask.word}`, says: ask.go }] : []),
    { name: ask ? "Play the city" : "Play it like this", says: first }, { name: `Lead with ${best.name.toLowerCase()}`, says: LEAD[best.side] }, { name: `Cover ${worst.name.toLowerCase()}`, says: COVER[worst.side][worst.at % 4] },
    { name: "Where to live", says: LIVE_IN[planet] }, { name: `Your day: ${day}`, says: what },
  ];
}
