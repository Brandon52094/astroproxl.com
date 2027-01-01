import type { Who } from "./people";

/**
 * SYNERGY — two charts, read for one person: what comes easy, where they clash, and what helps. Only the reader is
 * holding the phone, so every piece of advice is for them; the other person is only ever explained.
 */
export type Bond = "Friend" | "Lovers" | "Coworkers" | "Family";
type Body = "Sun" | "Moon" | "Mercury" | "Venus" | "Mars";
const BODIES: Body[] = ["Sun", "Moon", "Mercury", "Venus", "Mars"];
export const SIGNS = "Aries Taurus Gemini Cancer Leo Virgo Libra Scorpio Sagittarius Capricorn Aquarius Pisces".split(" ");

/** By planet, then sign: what that person does (reads after "you" or "they"), and what helps with someone like that. */
const DOES: Record<Body, Array<[string, string]>> = {
  Sun: [
    ["need to go first", "Let them start things. You can come in on the finish."],
    ["need things to stay steady", "Give them notice before you change the plan."],
    ["need something new to think about", "Bring them news, a question, or a place they haven’t been."],
    ["need to feel needed", "Ask for their help with something real."],
    ["need to be seen", "Say what you love about them before you say what you’d change."],
    ["need to be useful", "Let them help their own way, and don’t redo it after."],
    ["don’t want to do it alone", "Decide things together, even the small ones."],
    ["need to trust someone all the way", "Keep what they tell you to yourself. Every time."],
    ["need room to roam", "Don’t hold them to every plan. Hold them to the ones that matter."],
    ["need to be respected", "Notice how hard they work before you ask for more."],
    ["won’t be told who to be", "Skip the advice, and ask about the strange idea instead."],
    ["need somewhere quiet to drift off to", "Give them a little quiet before you ask for a decision."],
  ],
  Moon: [
    ["get loud first and feel it after", "Let them get it out. Don’t answer the first thing they say, answer the second."],
    ["go quiet and slow down", "Don’t push. Bring food, sit close, and let them get there."],
    ["need to talk it all the way through", "Let them talk, even when they repeat themselves. They’re working it out as they go."],
    ["pull back and wait to be checked on", "Check on them twice. The first “I’m fine” isn’t the answer."],
    ["need to know it matters to someone", "Put the phone down and look at them. Five real minutes fixes most of it."],
    ["try to fix it right away", "Give them one thing they can do about it. Don’t tell them they’re overthinking."],
    ["smooth it over and say it’s fine", "Ask what they’d want if nobody would be upset about it."],
    ["hold it in and watch who notices", "Tell them you can see something’s wrong, then stay. Don’t pry, and don’t joke."],
    ["need to get out of the house", "Let them go clear their head. Ask when they’ll be back, not why they’re leaving."],
    ["get busy and say nothing", "Help with something on their list. They’ll talk while their hands are full."],
    ["step back and think about it", "Give them space without taking it personally. Text instead of calling."],
    ["take in everyone’s feelings at once", "Lower your voice. Ask if this one is even theirs to carry."],
  ],
  Mercury: [
    ["say it straight and move on", "Get to the point in your first sentence. Explain after."],
    ["think it over before answering", "Ask, then leave it alone for a day. A slow answer isn’t a no."],
    ["say three things at once", "Pick the one thing you need settled, and keep bringing it back."],
    ["say how it felt before what happened", "Answer the feeling first. The facts can wait ten minutes."],
    ["tell it like a story", "Let them finish. If you cut in, you’ll hear it again from the top."],
    ["go right to the details", "Be exact. “Soon” means nothing to them. “Thursday” does."],
    ["weigh both sides out loud", "Don’t rush them. Offer two choices, not ten."],
    ["hold back the real thing", "Ask once, plainly, and don’t look shocked by the answer."],
    ["say the big honest thing", "Don’t take the delivery personally. Ask what they meant by it."],
    ["keep it short and practical", "Say what you need and by when. They’ll take it from there."],
    ["argue the idea and skip the feeling", "Tell them up front if you want an ear and not a debate."],
    ["hint at it and hope it’s understood", "Ask what they’re not saying, and ask gently."],
  ],
  Venus: [
    ["make the first move", "Let them reach out first sometimes. Then make sure the next one comes from you."],
    ["show up, stay, and feed people", "Be steady. Something small every week means more to them than one big night."],
    ["send messages all day", "Text back. To them, a funny reply is affection."],
    ["take care of people", "Let them do it, and say thank you out loud."],
    ["make a big deal out of people", "Praise them in front of somebody."],
    ["do useful things nobody asked for", "Notice it. “You did that for me” goes a long way."],
    ["keep things sweet and even", "Plan something nice, and don’t leave all the deciding to them."],
    ["give all of it or nothing", "Don’t play it cool. Tell them exactly where they stand with you."],
    ["invite people along", "Say yes to the trip, and don’t ask them to check in every hour."],
    ["commit and provide", "Take their planning seriously. That’s them saying it."],
    ["give people room", "Be their friend first. Space from them isn’t a lack of caring."],
    ["give more than anyone asked for", "Ask what they need. They’ll forget to tell you."],
  ],
  Mars: [
    ["blow up and get over it", "Don’t bring it up again tomorrow. For them it’s already finished."],
    ["dig in and won’t move", "Stop pushing. Make your offer, then walk away from it."],
    ["argue fast, with words", "Slow it down. Ask which point matters most to them."],
    ["get quiet and defensive", "Try “can we talk later” instead of “we need to talk.”"],
    ["take it personally", "Say it in private. Never in front of people."],
    ["point out what went wrong", "Take the one fair point and leave the rest alone."],
    ["avoid it until it spills over", "Bring it up while it’s small, because they won’t."],
    ["go cold and remember everything", "Apologize for the exact thing, once, and mean it."],
    ["say too much, too honestly", "Wait ten minutes before you answer. They’ll take half of it back."],
    ["shut down and take control", "Come with a plan instead of a complaint."],
    ["step back and get logical", "Make your case calmly. Then tell them how it felt."],
    ["slip away instead of fighting", "Let them know it’s safe to stay and say it."],
  ],
};
const WHEN: Record<Body, (w: "you" | "they") => string> = {
  Sun: (w) => `Deep down, ${w} `, Moon: (w) => `When something hurts, ${w} `, Mercury: (w) => `When it’s time to talk, ${w} `, Venus: (w) => `To show ${w === "you" ? "you" : "they"} care, ${w} `, Mars: (w) => `When ${w === "you" ? "you’re" : "they’re"} mad, ${w} `,
};
/** What the difference feels like: [square, opposite]. */
const CLASH: Record<Body, [string, string]> = {
  Sun: ["You’ll step on each other’s toes without meaning to.", "You’re each holding the half the other one is missing."],
  Moon: ["It can look like they don’t care. They do, just not at your speed.", "You want the same comfort, and you go looking for it in opposite places."],
  Mercury: ["You can both be right and still miss each other.", "Together you see the whole thing, once you stop correcting each other."],
  Venus: ["The care is there. It just doesn’t arrive the way you’d send it.", "What each of you gives is what the other one forgets to ask for."],
  Mars: ["Most of your fights are really about timing.", "You bring out the fight in each other, and the drive too."],
};
const EASE: Record<Body, string> = {
  Sun: "You make sense to each other. You don’t have to explain why you are the way you are.",
  Moon: "You calm each other down without trying. A bad day gets shorter when you’re together.",
  Mercury: "You can say half a sentence and they’ve got it.",
  Venus: "Liking each other is the easy part. You enjoy the same kind of care.",
  Mars: "You move well together. When one of you starts, the other one is already up.",
};
/** Something to work toward where it’s already good, by their planet and their sign’s element: fire, earth, air, water. */
const GROW: Record<Body, [string, string, string, string]> = {
  Sun: ["Pick something you both want to win at this year, and go after it together.", "Build one thing together that will still be here in a year.", "Learn something new together, where neither of you is the expert.", "Tell them one thing this month that you haven’t told anyone else."],
  Moon: ["Celebrate their good news as hard as you show up for the bad.", "Make one thing a ritual: Sunday dinner, a morning walk, the same table.", "Ask “how are you really?” once a week, and wait for the second answer.", "Say what you need out loud. You’re so used to being understood that it’s easy to stop asking."],
  Mercury: ["Have the talk you’ve both been putting off. You two can handle it.", "Make one plan together, and write it down.", "Trade something good every week: a song, a book, a question.", "Write them something by hand. They’ll keep it."],
  Venus: ["Surprise them once a month. Small counts.", "Save up for one thing you’ll both love, and take your time enjoying it.", "Go somewhere neither of you has been.", "Tell them what they mean to you while nothing is wrong."],
  Mars: ["Train for something together, or get competitive over something silly.", "Finish one project you keep talking about. Put a date on it.", "Take one idea you keep joking about, and try it for real.", "Do something good for somebody else, together."],
};
const GROW_AT_WORK: Record<Body, string> = {
  Sun: "Go after one win this season with both your names on it.", Moon: "Ask how their week is going before you ask for anything.", Mercury: "Give each other one honest note a month.", Venus: "Take lunch together, and don’t talk about work.", Mars: "Pick one project to finish together, and set the date now.",
};
/** Two different planets meeting: [when it's hard, when it's easy]. */
const PAIR: Record<string, [string, string]> = {
  "Sun Moon": ["One of you is just being yourself, and the other one feels it.", "You can both relax and be yourselves here."],
  "Sun Mercury": ["Advice can sound like criticism between you two.", "You get how each other thinks, even when you don’t agree."],
  "Sun Venus": ["You like each other, and you still want to be appreciated in different ways.", "You enjoy each other as you are. Nobody has to perform."],
  "Sun Mars": ["It can turn into who’s in charge.", "You push each other forward, and it feels like support instead of pressure."],
  "Moon Mercury": ["One of you is explaining while the other one is hurting.", "You can talk about feelings here without it getting heavy."],
  "Moon Venus": ["The care is real, and it can still miss the sore spot.", "There’s real tenderness between you, and it shows on the hard days."],
  "Moon Mars": ["A small comment can land a lot harder than it was meant to.", "You look out for each other. One of you gets hurt, and the other one is already there."],
  "Mercury Venus": ["The words and the feeling behind them don’t always match.", "Kind words come easily here, and you both mean them."],
  "Mercury Mars": ["A talk can turn into a debate before either of you notices.", "An idea turns into a plan fast with you two."],
  "Venus Mars": ["You want to be around each other, and your timing is off.", "You have fun together, and you both want more of it."],
};
/* ---- Where they land ----
   Their planets, in the reader's houses (whole sign, counted from Rising, as on the Chart page). Each relationship
   looks in its own houses first, and to its own planets. */
export type Lander = Body | "Jupiter" | "Saturn";
const LANDERS: Lander[] = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn"];
const LOOKS: Record<Bond, { houses: number[]; planets: Lander[] }> = {
  Friend: { houses: [11, 3, 5], planets: ["Mercury", "Jupiter"] }, Lovers: { houses: [7, 5, 8], planets: ["Venus", "Mars"] }, Coworkers: { houses: [10, 6, 11], planets: ["Mercury", "Saturn"] }, Family: { houses: [4, 3, 10], planets: ["Moon", "Sun"] },
};
/** Their planet in each of the reader's houses, first to twelfth. */
const LANDS: Record<Lander, string[]> = {
  Sun: ["They bring you out of yourself.", "They remind you what you’re worth.", "They get you talking.", "They feel like home.", "They make life more fun.", "They help you get it together.", "They feel like your other half.", "They see what you hide.", "They open up your world.", "They believe in your work.", "They feel like one of your people.", "They get you without many words."],
  Moon: ["They pick up on your mood.", "They make you feel secure.", "You can tell them anything.", "You take care of each other.", "They bring out your sweet side.", "They notice when you’re tired.", "They like you close.", "Feelings run deep here.", "They feel like an adventure.", "They care how you’re seen.", "They feel like chosen family.", "They sense what you don’t say."],
  Mercury: ["They get you right away.", "They talk sense about money.", "You two never run out of words.", "You do your best talking at home.", "They make you laugh.", "They help you sort things out.", "They meet you halfway.", "They ask the real questions.", "They change how you think.", "They help you say it at work.", "They love your ideas.", "They hear what’s underneath."],
  Venus: ["They like you as you are.", "They treat you well.", "Sweet words come easily.", "They make your home feel warm.", "They bring out your playful side.", "They care in small, useful ways.", "They’re on your side.", "They keep your secrets.", "They make you want to go places.", "They make you look good.", "With them, friendship comes first.", "They’re a soft spot you keep quiet."],
  Mars: ["They get you moving.", "They push you to ask for more.", "Quick talks, quick arguments.", "They can stir things up at home.", "They love to compete with you.", "They get things done with you.", "They pull you in, and they push you.", "It gets intense, good and bad.", "They dare you to go.", "They push your ambition.", "They get the whole group going.", "They hit nerves you forgot you had."],
  Jupiter: ["They make you feel bigger.", "They’re good luck for your money.", "They open your mind.", "They make home feel generous.", "Everything’s more fun with them.", "They lighten your daily load.", "They’re good for you.", "They help you trust.", "They widen your whole view.", "They open doors for you.", "They bring you good people.", "They quietly have your back."],
  Saturn: ["You take yourself seriously around them.", "They teach you to save.", "They choose their words with you.", "They feel like a responsibility.", "They bring you back to earth.", "They hold you to your word.", "They’re in it for the long run.", "Trust takes time here.", "They test what you believe.", "They expect a lot from you.", "They’re around for years.", "They see the fears you hide."],
};
export interface Landing { planet: Lander; house: number; says: string }
/** The one line to keep, by what they are to each other and where the biggest clash sits. */
const KEEP: Record<Bond, Record<Body, string>> = {
  Friend: { Sun: "You don’t have to be alike to be close.", Moon: "Check in before you give advice.", Mercury: "Call. You two are better out loud than over text.", Venus: "Make the plan, and put a date on it.", Mars: "Don’t let one bad day turn into three quiet months." },
  Lovers: { Sun: "Cheer for the part of them you don’t understand.", Moon: "Go to bed kind, even when it isn’t solved.", Mercury: "Say the thing before it turns into a tone.", Venus: "Ask how they like to be loved, then ask again next year.", Mars: "Take the break, and always say when you’re coming back." },
  Coworkers: { Sun: "Let them be known for their part.", Moon: "Read the room before you send the message.", Mercury: "Put it in writing.", Venus: "Thank them where other people can hear it.", Mars: "Decide who owns what before you start." },
  Family: { Sun: "They’ve known you a long time. Show them who you are now.", Moon: "You can love them and still leave the room.", Mercury: "Ask one question before you explain yourself.", Venus: "Let them show it their own way.", Mars: "You don’t have to finish the old fight." },
};
/** What matters most for each kind of relationship. */
const WEIGH: Record<Bond, Record<Body, number>> = {
  Friend: { Mercury: 5, Venus: 4, Moon: 3, Sun: 3, Mars: 2 }, Lovers: { Venus: 5, Moon: 5, Mars: 4, Mercury: 3, Sun: 2 }, Coworkers: { Mercury: 5, Mars: 5, Sun: 4, Venus: 1, Moon: 1 }, Family: { Moon: 5, Sun: 4, Mercury: 3, Mars: 3, Venus: 2 },
};

/* ---- The two of you as one: the composite chart, halfway between each of their planets ---- */
const ONE: Record<"Sun" | "Moon" | "Mars", string[]> = {
  Sun: ["You make each other braver. You start things fast, and you’re never bored. You also rush, and you leave things half done.", "You build a good life, with good food in it, and you like your routines. You also get stuck, because neither of you wants to change first.", "You never stop talking. You trade jokes, links and plans, and you need something new every week. You also talk around the real thing.", "You feel like family fast, and you protect each other. You also keep score of old hurts.", "People notice when you two walk in. You’re fun, loyal and a little dramatic. You also both need a lot of credit.", "You make each other’s lives work better. You fix, plan and help. You also pick at each other when you’re stressed.", "You’re good company, and people love having you around. You’re fair with each other. You also put off the hard talk.", "It goes deep, and it’s nobody else’s business. You’d do anything for each other. You also test each other, and you hold on to things.", "You’re an adventure. You laugh a lot, and you want to go everywhere. You also promise more than you do.", "You’re building something. You respect each other, and you get results. You also forget to have fun.", "You don’t do it like anyone else, and that’s the point. You also go cold when feelings come up.", "You’re gentle with each other, and you get it without words. You also lose track of who said they’d do what."],
  Moon: ["It’s loud and honest, and it’s over quickly.", "It’s calm and slow, and being in the same room is enough.", "Somebody’s always talking, and the jokes don’t stop.", "You take care of each other, and moods spread fast.", "There’s a lot of warmth, and somebody always needs to hear that they matter.", "You show it by helping, and you worry about each other.", "It’s polite and peaceful, and sometimes too polite.", "It’s all the way in. Nothing small stays small.", "It’s light and funny, and you each need your own space.", "It’s steady and a little serious, and feelings come out late.", "It’s easy and a little distant, and you like it that way.", "It’s soft, and you soak up each other’s moods."],
  Mars: ["You blow up, and you make up the same day.", "You both dig in, and it lasts longer than it should.", "You argue with words, and you both want the last one.", "You go quiet and hurt, and somebody has to ask.", "Pride gets in the way, and an apology fixes more than an explanation.", "You pick at small things when it’s really about a big one.", "You act fine until you’re not.", "It goes cold, and nobody forgets.", "You say too much, and then you laugh about it.", "You shut down and get back to work.", "You step back and get logical, and it can feel like leaving.", "You slip away and hope it passes."],
};
/** What helps when two planets clash. */
const TIP: Record<string, string> = {
  "Sun Sun": "Look for the thing you both want. Avoid turning it into who’s right.",
  "Moon Moon": "Ask what they need before you give what you’d need. Avoid guessing.",
  "Mercury Mercury": "Say the point first, then the story. Avoid cutting each other off.",
  "Venus Venus": "Tell them one thing that makes you feel cared for. Avoid assuming they know.",
  "Mars Mars": "Take turns deciding. Avoid arguing when either of you is hungry or tired.",
  "Sun Moon": "Watch their face, not only their words. Avoid “that’s just how I am.”",
  "Sun Mercury": "Ask “do you want my opinion?” first. Avoid giving it in front of people.",
  "Sun Venus": "Thank them the way they’d want it. Avoid waiting to be thanked.",
  "Sun Mars": "Give each other something to run. Avoid telling them how to do it.",
  "Moon Mercury": "Listen all the way through before you explain. Avoid “but what I meant was.”",
  "Moon Venus": "Ask where it hurts before you cheer them up. Avoid skipping the sorry.",
  "Moon Mars": "Lower your voice first. Avoid jokes about the thing they’re touchy about.",
  "Mercury Venus": "Say the nice thing when you think it. Avoid sarcasm.",
  "Mercury Mars": "Put a time limit on the debate. Avoid needing to win it.",
  "Venus Mars": "Ask if it’s a good time. Avoid taking a no personally.",
};
/** Is it worth it: great, good, work, hard. */
const WORTH: Record<Bond, [string, string, string, string]> = {
  Lovers: ["Yes. This is the kind you don’t let go of over something small.", "Yes. There’s a lot here to build on.", "Yes, if you’re both working at it. One of you can’t carry this alone.", "Only if you both want it badly. The feelings can be real and the daily life can still be hard, so take your time before you move in."],
  Friend: ["Yes. This is a call-at-2-a.m. friend.", "Yes. Keep showing up for this one.", "Yes, in the right doses. Some weeks are better than others.", "Yes, but keep it light. You’ll like each other more with some space."],
  Coworkers: ["Yes. Ask to get put on things together.", "Yes. You’ll get a lot done.", "Yes, with clear roles. Decide who does what before you start.", "Only if it’s in writing. Keep it polite, and keep it about the work."],
  Family: ["Yes. This is one of your people for life.", "Yes. You can count on each other.", "Yes, with some distance in it. You do better when you each have your own space.", "You can love them and still limit the time. Short visits go better than long ones."],
};
/** Each part of a relationship: [name, great, good, quiet, hard, what to do when it's quiet, what to do when it's hard]. */
const PART: Record<string, string[]> = {
  chem: ["Chemistry", "It’s strong, and you both know it.", "There’s a real pull here.", "It’s more of a slow burn than a spark.", "You want each other on different days.", "Plan something neither of you has done. New things wake this up.", "Say what you want out loud. Avoid keeping count of who started it."],
  feel: ["Feelings", "You calm each other down just by being there.", "You care, and it shows.", "You don’t talk about feelings much.", "You hurt each other without meaning to.", "Ask “how are you really?” and wait for the second answer.", "Ask before you fix it. Avoid saying “you’re too sensitive.”"],
  talk: ["Talking", "You can say half a sentence and they’ve got it.", "You can talk about almost anything.", "You talk about plans more than what’s going on.", "You hear something different from what they said.", "Take a walk with no phones. It comes out when you’re moving.", "Repeat back what you heard before you answer. Avoid serious talks over text."],
  fight: ["Arguments", "You can disagree and be fine by dinner.", "You fight fair, most of the time.", "You don’t really fight, so things go unsaid.", "You know exactly how to set each other off.", "Bring up one small thing while it’s still small.", "Take twenty minutes apart, and come back when you said you would. Avoid bringing up the past."],
  last: ["Staying power", "This one lasts. You show up for each other.", "You’re in it for more than the good days.", "Nothing is holding you here but the two of you.", "It can feel heavy, like you owe each other.", "Make a plan six months out, and keep it.", "Say thank you for the everyday things. Avoid acting like their parent."],
  fun: ["Fun", "You’re each other’s best time.", "You have a good time together.", "Fun takes some planning with you two.", "You like different things.", "Put one thing on the calendar every month.", "Take turns picking. Avoid dragging them to your thing every time."],
  team: ["Teamwork", "You get twice as much done together.", "You work well side by side.", "You work near each other more than with each other.", "You both want to drive.", "Start the week with ten minutes on who’s doing what.", "Split it into lanes, and stay in yours. Avoid correcting them in front of people."],
  close: ["Closeness", "You feel like home to each other.", "You’re close, even when you don’t call.", "You love each other from a distance.", "You want to be close, and old stuff keeps getting in the way.", "Send a photo once a week. No occasion needed.", "Talk about now, and leave ten years ago alone. Avoid answering for them."],
};
const PARTS_OF: Record<Bond, string[]> = { Lovers: ["chem", "feel", "talk", "fight", "last"], Friend: ["fun", "talk", "feel", "fight", "last"], Coworkers: ["team", "talk", "fight", "last"], Family: ["close", "talk", "feel", "fight", "last"] };
/** Which pairs of planets, either way around, speak for each part. */
const SPEAKS: Record<string, string> = {
  chem: "Venus Mars, Venus Venus, Mars Mars, Sun Mars, Venus Pluto, Sun Venus", feel: "Moon Moon, Moon Sun, Moon Venus, Moon Saturn, Moon Neptune, Moon Pluto", talk: "Mercury Mercury, Mercury Sun, Mercury Moon, Mercury Jupiter, Mercury Saturn, Mercury Mars",
  fight: "Mars Mars, Mars Sun, Mars Moon, Mars Mercury, Mars Saturn, Mars Pluto", last: "Saturn Sun, Saturn Moon, Saturn Venus, Saturn Saturn, Saturn Mars", fun: "Venus Jupiter, Sun Jupiter, Moon Jupiter, Sun Venus, Venus Venus, Mercury Jupiter", team: "Mars Mars, Mars Sun, Mars Saturn, Sun Saturn, Mercury Mars, Sun Jupiter", close: "Moon Moon, Moon Venus, Sun Moon, Sun Venus, Moon Jupiter, Moon Saturn",
};
const MAJOR: Array<[number, number, string, number]> = [[0, 8, "joins", 1], [60, 4, "sextiles", 1], [90, 7, "squares", -1], [120, 7, "trines", 1], [180, 8, "opposes", -1]];
const TEN = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"], ROUGH = ["Mars", "Saturn", "Pluto"];
/** A true angle between one of the reader's planets and one of theirs, by degree. */
interface Tie { a: string; b: string; kind: string; off: number; /** Above 0 flows, below 0 grinds; closer counts more. */ pull: number }
export interface Part { name: string; word: "Great" | "Good" | "Quiet" | "Hard"; says: string; tip: string }
/** How to handle the other person, by where their own planets are. */
export interface How { when: string; says: string }

export interface Meeting { mine: string; theirs: string; mineSign: string; theirSign: string; kind: "same sign" | "sextile" | "trine" | "square" | "opposite"; says: string; /** What helps with a clash, or what to work toward where it’s easy. */ helps: string }
/** How well two people do, in percent: on a bad day, left alone, and with the advice on this page. */
export interface Range { low: number; natural: number; high: number }
export interface Synergy { range: Range; verdict: string; worth: string; one: Array<[string, string]>; oneSigns: string; how: How[]; parts: Part[]; ties: Array<{ a: string; b: string; kind: string; off: number }>; suns: [string, string]; /** Empty when the reader has no Rising sign. */ lands: Landing[]; easy: Meeting[]; clash: Meeting[]; keep: string; /** Their Moon changed signs that day, so it needs a birth time. */ moonWaits: boolean }
export function readTwo(me: Who, them: Who, bond: Bond): Synergy {
  const sg = (l: number) => Math.floor(l / 30) % 12, { moonWaits } = them, { rising } = me, w = WEIGH[bond];
  const all = BODIES.flatMap((a) => BODIES.flatMap((b) => {
    if (b === "Moon" && moonWaits) return [];
    const x = me.lon[a], y = them.lon[b], i = sg(x), j = sg(y), n = Math.min((i - j + 12) % 12, (j - i + 12) % 12); if (n === 1 || n === 5) return [];
    const off = Math.abs(Math.abs(((x - y + 540) % 360) - 180) - n * 30), hard = n === 3 || n === 6;
    // The same planet in both charts is the clearest to explain; a close angle is the strongest to feel.
    return [{ a, b, i, j, n, hard, score: w[a] + w[b] + (a === b ? 9 : 0) + (off < 3 ? 5 : off < 6 ? 3 : off < 10 ? 1 : 0) }];
  })).sort((p, q) => q.score - p.score);
  const pick = (hard: boolean, most: number) => all.filter((m) => m.hard === hard).reduce<typeof all>((k, m) => k.length < most && k.every((o) => o.b !== m.b) ? [...k, m] : k, []);
  const hard = pick(true, 3), soft = pick(false, 2);
  const both = (m: (typeof all)[number]) => {
    const you = DOES[m.a][m.i][0], they = DOES[m.b][m.j][0];
    return m.a === m.b ? `${WHEN[m.a]("you")}${you}. They ${they}.` : `${WHEN[m.a]("you")}${you}. ${WHEN[m.b]("they")}${they}.`;
  };
  const put = (m: (typeof all)[number]): Meeting => ({ mine: m.a, theirs: m.b, mineSign: SIGNS[m.i], theirSign: SIGNS[m.j], kind: m.n === 0 ? "same sign" : m.n === 2 ? "sextile" : m.n === 4 ? "trine" : m.n === 3 ? "square" : "opposite", says: m.a === m.b ? (m.hard ? `${both(m)} ${CLASH[m.b][m.n === 3 ? 0 : 1]}` : EASE[m.b]) : (([h, e]) => m.hard ? `${both(m)} ${h}` : e)(PAIR[`${m.a} ${m.b}`] ?? PAIR[`${m.b} ${m.a}`]), helps: m.hard ? TIP[`${m.a} ${m.b}`] ?? TIP[`${m.b} ${m.a}`] : bond === "Coworkers" ? GROW_AT_WORK[m.b] : GROW[m.b][m.j % 4] });
  const i = sg(me.lon["Sun"]), j = sg(them.lon["Sun"]), look = LOOKS[bond];
  const lands = rising === null ? [] : LANDERS.filter((p) => p !== "Moon" || !moonWaits).map((p) => { const house = (sg(them.lon[p]) - rising + 12) % 12 + 1, h = look.houses.indexOf(house), k = look.planets.indexOf(p); return { planet: p, house, says: LANDS[p][house - 1], score: (h < 0 ? 0 : 7 - h) + (k < 0 ? 0 : 5 - k) }; }).sort((x, y) => y.score - x.score).slice(0, 3).map(({ planet, house, says }) => ({ planet, house, says }));
  // Every meeting counts by how much it matters for this kind of relationship, and a close angle counts more.
  // The more friction there is, the lower a bad day goes, and the more there is to gain from knowing what helps.
  const sum = (hard: boolean) => all.filter((m) => m.hard === hard).reduce((t, m) => t + m.score, 0), ease = sum(false) / Math.max(1, sum(false) + sum(true)), natural = Math.round(38 + ease * 48);
  const range = { low: Math.max(28, natural - Math.round(8 + (1 - ease) * 14)), natural, high: Math.min(97, natural + Math.round(8 + (1 - ease) * 26)) };
  const ties: Tie[] = TEN.flatMap((a) => TEN.flatMap((b) => {
    if ((b === "Moon" && moonWaits) || (TEN.indexOf(a) > 4 && TEN.indexOf(b) > 4)) return [];
    const d = Math.abs(((me.lon[a] - them.lon[b] + 540) % 360) - 180), m = MAJOR.find(([x, orb]) => Math.abs(d - x) < orb); if (!m) return [];
    const off = Math.abs(d - m[0]), rough = m[2] === "joins" && (ROUGH.includes(a) || ROUGH.includes(b)) ? -1 : 1; return [{ a, b, kind: m[2], off, pull: m[3] * rough * (1.3 - off / m[1]) * (m[2] === "joins" ? 1.4 : 1) }];
  }));
  const parts: Part[] = PARTS_OF[bond].map((id) => {
    const pairs = SPEAKS[id].split(", "), mine = ties.filter((t) => pairs.includes(`${t.a} ${t.b}`) || pairs.includes(`${t.b} ${t.a}`)), [name, great, good, quiet, hard, wake, ease2] = PART[id];
    // Heat is heat: in chemistry even a square pulls. And Saturn holds people together whether it's easy or not.
    const worth = (t: Tie) => id === "chem" ? (t.pull < 0 ? Math.abs(t.pull) * (t.kind === "opposes" || t.kind === "joins" ? .8 : .1) : t.pull) : id === "last" ? (t.pull < 0 ? t.pull * .6 : t.pull * 1.2) : t.pull;
    // The slow planets say less about two people than the quick ones do, and the strongest tie gets the last word.
    const loud = (t: Tie) => /Uranus|Neptune|Pluto/.test(t.a + t.b) ? .4 : id !== "last" && /Saturn/.test(t.a + t.b) ? .7 : 1, n = mine.reduce((t, x) => t + worth(x) * loud(x), 0), top = [...mine].sort((x, y) => Math.abs(worth(y) * loud(y)) - Math.abs(worth(x) * loud(x)))[0], force = top ? worth(top) * loud(top) : 0;
    // Quiet means nothing is going on. With one strong tie it isn't quiet, and a close, hard one outvotes the small ones.
    const word = force < -.9 && n < 1.2 ? "Hard" : n > 1.5 ? "Great" : n > .3 ? "Good" : n < -.45 ? "Hard" : Math.abs(force) > .5 ? (force > 0 ? "Good" : "Hard") : "Quiet", lead = mine.filter((t) => word === "Quiet" || Math.sign(worth(t)) === (word === "Hard" ? -1 : 1)).sort((x, y) => Math.abs(y.pull) * loud(y) - Math.abs(x.pull) * loud(x))[0];
    return { name, word, says: `${{ Great: great, Good: good, Quiet: quiet, Hard: hard }[word]}${lead ? ` Your ${lead.a} ${lead.kind} their ${lead.b}.` : ""}`, tip: word === "Quiet" ? wake : word === "Hard" ? ease2 : "" };
  });
  const mid = (p: string) => { const x = me.lon[p], d = ((them.lon[p] - x + 540) % 360) - 180; return sg((((x + d / 2) % 360) + 360) % 360); }, sun = mid("Sun"), moon = mid("Moon"), mars = mid("Mars");
  const one: Array<[string, string]> = [["Together", ONE.Sun[sun]], ...(moonWaits ? [] : [["When nobody’s watching", ONE.Moon[moon]] as [string, string]]), ["When it gets hard", ONE.Mars[mars]]];
  const their = (b: Body) => DOES[b][sg(them.lon[b])], how: How[] = ([["When they’re hurting", "Moon"], ["When they’re mad", "Mars"], ["When you need to talk", "Mercury"], ["To show you care", "Venus"], ["What they need most", "Sun"]] as Array<[string, Body]>).filter(([, b]) => b !== "Moon" || !moonWaits).map(([when, b]) => ({ when, says: `They ${their(b)[0]}. ${their(b)[1]}` }));
  const grade = natural >= 75 ? 0 : natural >= 65 ? 1 : natural >= 55 ? 2 : 3;
  return { verdict: ["Great together", "Good together", "Worth the work", "Hard together"][grade], worth: WORTH[bond][grade], one, oneSigns: `${SIGNS[sun]} Sun${moonWaits ? "" : `, ${SIGNS[moon]} Moon`}, ${SIGNS[mars]} Mars`, how, parts, ties: [...ties].sort((x, y) => x.off - y.off).slice(0, 7).map(({ a, b, kind, off }) => ({ a, b, kind, off })),
    range, suns: [SIGNS[i], SIGNS[j]], lands, easy: soft.map(put), clash: hard.map(put), keep: KEEP[bond][(hard[0] ?? soft[0])?.b ?? "Sun"], moonWaits };
}
