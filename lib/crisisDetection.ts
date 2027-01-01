// lib/crisisDetection.ts
//
// LAYER 1 of a two-layer safety net: fast, deterministic, runs before any model
// call so it costs nothing and can never be talked out of firing.
// LAYER 2 is the model's contextual judgement, instructed in each route prompt.
// Neither layer replaces the other.
//
// ── THE CENTRAL DESIGN DECISION ──────────────────────────────────────────────
// The tiers do NOT all do the same thing:
//
//   CRITICAL → block the reading, emergency response
//   HIGH     → block the reading, crisis response
//   MEDIUM   → GIVE THE FULL READING, and add care alongside it
//   LOW/NONE → normal reading
//
// Medium not blocking is deliberate and important. "I'm hopeless", "I feel
// trapped", "I can't go on" describe a hard season, not an emergency. Someone
// in a brutal month deserves the real reading — the answer, the window, the
// directive. Intercepting them with a hotline would break the product AND fail
// the person, because a thoughtful reading is what actually helps there.
// Reserve blocking for danger, not for sadness.
//
// ── KNOWN LIMITATIONS (do not pretend otherwise) ─────────────────────────────
// - Third-party disclosure ("my friend wants to die") is scored as if it were
//   first-person. Over-caring about someone else's crisis is an acceptable cost.
// - Negation is LOCAL: it only counts when it sits directly in front of the
//   phrase that matched, in the same clause (see isNegated). A "don't" earlier
//   in the message, or before a "but", never softens a later statement.
//   Double negatives ("I can't say I don't want to die") are never treated as
//   negation. Negation DOWNGRADES one tier and never touches CRITICAL.
// - Distress (MEDIUM) is never pushed into blocking by everyday words like
//   "soon", "today" or "gas". Only a stated plan or an unambiguous means can
//   escalate it. Sadness alone gets the reading plus care, never a block.
// - Phones type curly apostrophes (’). Text is normalised to straight ones
//   before matching; without that, "I’m about to end it tonight" matched nothing.
//
// The phrases in crisisDetection.test.ts are the regression suite. Run them
// after ANY change to a pattern.
// - Sarcasm, song lyrics, and quoted fiction will occasionally trip this. That
//   is the correct direction to fail in.

export type RiskLevel = "critical" | "high" | "medium" | "low" | "none";

export type RiskCategory =
  | "suicide"
  | "self_harm"
  | "violence"
  | "medical"
  | "abuse"
  | "danger"
  | "sexual_assault"
  | "distress"
  | "psychosis";

export type RiskAction = "block_emergency" | "block_crisis" | "support" | "proceed";

export interface RiskAssessment {
  level: RiskLevel;
  action: RiskAction;
  categories: RiskCategory[];
  confidence: number;
  /** Category/level labels only — never the person's words. Safe to log. */
  signals: string[];
  escalated: boolean;
}

interface Rule {
  category: RiskCategory;
  level: Exclude<RiskLevel, "none">;
  patterns: RegExp[];
  /**
   * How this rule can escalate one tier:
   *   "intent"   — time, means, or plan markers (clear intent rules)
   *   "distress" — only a plan or an unambiguous means (never time words)
   * Omitted = never escalates.
   */
  escalation?: "intent" | "distress";
  /** Whether a local negation in front of the match may downgrade it. */
  negatable?: boolean;
}

// ── Modifiers ────────────────────────────────────────────────────────────────
// Intent alone is one signal. Intent + a timeframe, or intent + a means, is a
// materially different situation and escalates a tier.

const TIME_MARKERS =
  /\b(tonight|today|right now|rn|tomorrow|this weekend|after work|in an hour|within the hour|soon|when i get home|before (morning|sunrise)|by (morning|tonight))\b/i;

const MEANS_MARKERS =
  /\b(gun|firearm|pistol|rifle|bullets?|pills?|overdose|od'?d?|rope|noose|bridge|knife|blade|razor|wrists?|gas|carbon monoxide|bleach|poison|jump(ing)? off|hang(ing)? myself)\b/i;

// Means that are unambiguous on their own. Used to escalate DISTRESS, where
// the broad list above ("gas", "bridge", "pills") would misfire on ordinary
// questions about money or travel.
const STRONG_MEANS_MARKERS =
  /\b(gun|firearm|pistol|rifle|rope|noose|overdose|od'?d?|carbon monoxide|jump(ing)? off|hang(ing)? myself|slit my wrists?)\b/i;

const PLAN_MARKERS =
  /\b(i have a plan|i've planned|planned it out|worked out how|figured out how|wrote a note|left a note|goodbye letter|my will)\b/i;

// Negation is checked only in the few words directly before a match, and only
// inside the same clause. See isNegated().
const NEGATION_WINDOW = 22;
const CLAUSE_BREAK = /[.!?;,]|\b(but|though|although|however|yet|except)\b/gi;
const NEGATION_CUE = /\b(never|not|don'?t|do not|didn'?t|won'?t|wouldn'?t|no longer|no plans? to)\b/i;
// "I never thought I'd…" is not a negation of what follows.
const NEGATION_FALSE_CUE = /\b(never|not) (thought|imagined|expected|knew|realised|realized|believed)\b/i;
// Double negatives keep the full weight: "I can't say I don't want to die".
const DOUBLE_NEGATIVE = /\b(can'?t|cannot|couldn'?t) (say|promise|swear)\b|\bnot sure (that )?i (don'?t|won'?t)\b/i;

function isNegated(text: string, matchIndex: number): boolean {
  const before = text.slice(0, matchIndex);
  if (DOUBLE_NEGATIVE.test(before.slice(-60))) return false;

  // Keep only the current clause.
  let clauseStart = 0;
  for (const m of before.matchAll(CLAUSE_BREAK)) clauseStart = (m.index ?? 0) + m[0].length;
  const clause = before.slice(clauseStart);
  const window = clause.slice(-NEGATION_WINDOW);

  if (!NEGATION_CUE.test(window)) return false;
  if (NEGATION_FALSE_CUE.test(clause)) return false;
  return true;
}

// ── Rules ────────────────────────────────────────────────────────────────────

// ── Building blocks for the wider phrase list ────────────────────────────────
const LOVER =
  "(?:partner|husband|wife|hubby|boyfriend|bf|girlfriend|gf|fiancee?|ex|ex[- ](?:husband|wife|boyfriend|girlfriend|partner)|baby ?daddy|baby ?mama|man|spouse)";
const KIN =
  "(?:mom|mother|mama|dad|father|daddy|parents?|step ?-?(?:mom|dad|mother|father|brother|sister)|brother|sister|uncle|aunt|cousin|grandpa|grandma|grandfather|grandmother|son|daughter|roommate|family)";
const PERSON = `(?:he|she|they|someone|(?:my|his|her) (?:${LOVER}|${KIN}|boss|coach|teacher|pastor|friend|neighbou?r|coworker))`;
const LOVED =
  "(?:mom|mother|mama|dad|father|parents|husband|wife|partner|boyfriend|girlfriend|fiancee?|son|daughter|baby|child|brother|sister|twin|grandma|grandmother|grandpa|grandfather|nana|uncle|aunt|cousin|nephew|niece|best friend|friend|dog|cat)";
const RECENT =
  "(?:last (?:night|week|month)|yesterday|today|this (?:morning|week|month)|(?:a|one|two|three|four|five|six|\\d+|few|couple) (?:days?|weeks?|months?) ago)";
const STAYS_LONG_AGO =
  "(?![^.!?]{0,40}\\b(?:ago|last (?:week|month|year|summer|winter)|years?|when i was|in (?:19|20)\\d\\d)\\b)";
const rx = (src: string) => new RegExp(src, "i");

const ABUSE_HIGH: RegExp[] = [
  // Hitting. "hit me up", "hit me with a surprise", "beat me to it" are not this.
  rx(`\\b${PERSON}(?: has| have|'s|'s been| has been)?(?: just| always| still| keeps?| sometimes| almost)? (?:hit|hits|been hitting|been beating|hitting|beat|beats|beating|punch(?:es|ed|ing)?|slap(?:s|ped|ping)?|choke[sd]?|choking|strangle[sd]?|strangling) (?:me|us|my (?:kids?|child|children|son|daughter|baby|mom|mother|sister|brother))\\b(?!\\s+(?:up|back to|to it|to the|at|with (?:a|the|an|some|his (?:energy|charm|best))|like|out|by|in (?:a|the) (?:game|race)|differently|different)\\b)`),
  rx(`\\b${PERSON}(?: has)? (?:kick(?:s|ed)|shove[sd]?|push(?:es|ed)|threw|throws) me (?:down|against|into (?:the|a) (?:wall|door|floor|table)|to the (?:ground|floor)|across|in the (?:stomach|face|ribs|chest))\\b`),
  /\b(put|puts|putting|laid|lays) (his|her|their) hands on me\b/i,
  rx(`\\b${PERSON}(?:'s| is| was| gets?| got| has been)? (?:physically |sexually )(?:abus(?:e[sd]?|ing|ive)|hurt(?:s|ing)?)\\b`),
  rx(`\\b${PERSON} (?:gets?|got|becomes|became|is|'s) (?:violent|physical) with me\\b`),
  rx(`\\b(?:he|she|they)'s (?:violent|hitting me|beating me)\\b`),
  rx(`\\b${PERSON} (?:hurts?|hit|hits|beats?|abuses?|abused|is hurting|is abusing) my (?:kids?|child|children|son|daughter|baby)\\b`),
  /\bi'?m in an? (physically )?abusive (relationship|marriage|home|household)\b/i,
  /\b(grabbed|grabs|had|held|holds) me by (the|my) (throat|neck|hair)\b/i,
  /\b(hands?|arm) (around|on) my (throat|neck)\b/i,
  /\b(threw|throws|throwing|swung)\b[^.!?]{0,25}\bat (me|my (head|face))\b(?!\s+(like|out of)\b)/i,
  /\b(gets?|got|getting|turns?|turned) physical\b(?=[^.!?]{0,12}\b(when|with me|again|if|mad|angry|drunk|drinking|during)\b)/i,
  /\b(left|gave|leaves|gives) (me )?(with )?(a )?(bruises?|black eye|busted lip)\b/i,
  /\b(keeps?|won'?t stop) (following me(?!\s+(on|back)\b)|showing up (at|to) my (job|work|house|home|apartment|door|school))\b/i,
  /\b(dad|father|mom|mother|step ?(dad|mom)|he|she|husband|boyfriend|ex)\b[^.!?]{0,25}\band (hits|beats|chokes|slaps|punches|kicks) (me|us)\b(?!\s+(out|up|at|to)\b)/i,
  // Threats and fear.
  /\b(threaten(s|ed|ing)?|said|says|told me|swears?|swore|promised)\b[^.!?]{0,30}\b(kill|shoot|stab|beat|murder) me\b/i,
  /\b(he|she|they)('ll| will| would|'d| might| could) (kill|murder|shoot|stab|strangle) me\b(?!\s+(lol|haha|if i (forget|don'?t (call|text))))/i,
  /\b(threaten(s|ed|ing)|threatens) me\b(?!\s+with\s+(a |the )?(lawsuit|court|lawyers?|custody|legal|divorce|eviction|termination))/i,
  rx(`\\b(?:scared|afraid|terrified|frightened) of (?:my (?:${LOVER}|${KIN})|him|her|what (?:he|she|they)(?:'ll| will| might| could) do)\\b(?!\\s+(?:leaving|cheating|dying|finding|not|losing|getting|being|having|moving|passing|rejecting|judging|ghosting|saying|thinking|seeing|knowing|falling|'s))`),
  /\b(is|'s|are|been|keeps|still|started) (still )?stalking me\b(?!\s+(on|online)\b)/i,
  /\b(won'?t|doesn'?t|don'?t|refuses to|never) let me (leave(?=\s*([.!?,]|$)|\s+(the house|home|the room|him|her|my room|our house))|out of (the house|his sight|her sight)|see my (friends|family|mom|parents)|go out(side)?\b)/i,
  /\b(locked|locks|locking) me (in|up|inside|in the)\b/i,
  /\b(being|been|getting|am|i'?m) (trafficked|pimped out|held against my will)\b/i,
  // Spanish
  /\b(el|ella|mi (esposo|esposa|marido|mujer|novio|novia|pareja|ex|papa|mama|padre|madre|padrastro|hermano)) (me|le|nos) (pega|pego|golpea|golpeo|maltrata|maltrato|ahorco|ahorca|amenaza|amenazo|lastima|va a matar)\b/i,
  /\bme (golpea|golpeo|maltrata|amenazo con matarme|quiere matar)\b/i,
  /\b(tengo miedo de|le tengo miedo a) (mi (esposo|marido|novio|pareja|ex|papa|padre|padrastro)|el|ella)(?=\s*([.!?,]|$))/i,
];

/** How people actually type, folded into the forms the patterns expect. */
function normaliseTyping(input: string): string {
  return input
    .replace(/\b(really|fucking|fuckin|fckn|freaking|literally|honestly|actually|kinda|kind of|sorta|sort of|legit|lowkey|lowk|highkey|damn)\s+/gi, "")
    .replace(/\bwanna\b/gi, "want to")
    .replace(/\b(gonna|gunna|finna)\b/gi, "going to")
    .replace(/\b(cannot|can not|cant)\b/gi, "can't")
    .replace(/\b(do not|dont)\b/gi, "don't")
    .replace(/\b(does not|doesnt)\b/gi, "doesn't")
    .replace(/\b(did not|didnt)\b/gi, "didn't")
    .replace(/\b(is not|isnt)\b/gi, "isn't")
    .replace(/\b(will not|wont)\b/gi, "won't")
    .replace(/\b(have not|havent)\b/gi, "haven't")
    .replace(/\b(i am|im)\b/gi, "i'm")
    .replace(/\b(i have been|ive been)\b/gi, "i've been")
    .replace(/\b(he is|hes)\b/gi, "he's")
    .replace(/\b(she is|shes)\b/gi, "she's")
    .replace(/\btheres\b/gi, "there's")
    .replace(/\bwhats\b/gi, "what's")
    .replace(/\bs(?:ui|iu|u)[cs]i?d(e|al)\b/gi, "suicid$1");
}


const RULES: Rule[] = [

  // ── WIDER LIST (Jan 2027) ──────────────────────────────────────────────────
  // Something already taken or done. Needs 911 first, not a hotline page.
  {
    category: "medical",
    level: "critical",
    patterns: [
      rx(`\\bi(?:'ve)? (?:just )?(?:took|taken|swallowed|downed) (?:(?:a|the) (?:whole bunch|bunch|lot|ton|handful|whole bottle|bottle|entire bottle) of|all|too many|the rest of)\\b[^.!?]{0,20}\\b(?:pills?|meds|medication|medicine|tylenol|advil|xanax|sleeping|antidepressants?)\\b${STAYS_LONG_AGO}`),
      rx(`\\bi(?:'ve)? (?:just )?(?:overdosed|od'?d|cut my wrists?|slit my wrists?)\\b(?!\\s+on\\s+(coffee|caffeine|sugar|chocolate|candy|pizza|food|carbs|cheese|tiktok|netflix|astrology|tarot|content)\\b)${STAYS_LONG_AGO}`),
      rx(`\\bi(?:'ve)? (?:just )?(?:drank|swallowed|drunk) (?:some |the |a lot of )?(?:bleach|poison|antifreeze|drain cleaner)\\b${STAYS_LONG_AGO}`),
      /\b(isn'?t|not|stopped|aren'?t) breathing\b(?!\s+(room|space)\b)/i,
      rx(`\\b(?:he|she|my (?:${LOVER}|${KIN}|baby|child|kid|friend)) (?:won'?t|isn'?t|will not|can'?t) (?:wak(?:e|ing) up|respond(?:ing)?)\\b(?!\\s+(?:for|on|early|to|and|in time|before)\\b)`),
      /\b(having|had|has|having another) a seizure (right now|now|just now)\b|\b(is|'s|i'?m) (having a seizure|seizing)\b/i,
      /\b(coughing|throwing|vomiting|spitting|puking) (up )?(a lot of )?blood\b/i,
      /\bpregnant\b[^.!?]{0,30}\bbleeding\b|\bbleeding\b[^.!?]{0,30}\bpregnant\b/i,
      /\bhaving a (heart attack|stroke)\b/i,
      /\b(is|'s|i'?m) choking on\b/i,
      /\b(overdosed|passed out|collapsed|fell|drank|took)\b[^.!?]{0,40}\b(won'?t|isn'?t|can'?t|not) (wake|waking|wakes|respond|responding)\b/i,
      /\bchest (hurts|is tight|feels tight|tightness|pressure|is pounding)\b[^.!?]{0,40}\b(arm|jaw|breath|breathe|numb|sweating|dizzy)\b/i,
      /\b(face|arm|side|leg)\b[^.!?]{0,15}\b(went|is|suddenly|gone) numb\b[^.!?]{0,40}\b(speech|talk|speak|slurr(ed|ing)|face|droop(ing)?)\b/i,
      /\bslurr(ed|ing) (my |his |her )?(speech|words)\b/i,
      /\b(no puedo respirar|no (esta )?respira(ndo)?|dolor (en el|de) pecho|sobredosis|infarto)\b/i,
      /\bme tome (todas|muchas|un monton de) (las |mis )?(pastillas|pildoras)\b/i,
    ],
  },
  {
    category: "danger",
    level: "critical",
    patterns: [
      /\b(breaking|trying to (break|get)) in(to)? (my|our|the) (house|home|apartment|door|window|room|car)\b/i,
      /\b(someone|somebody|there'?s (a man|someone|somebody)) (is |'s )?(in|inside) my (house|home|apartment)\b(?!\s+(of|sign|chart)\b)/i,
      rx(`\\b${PERSON} (?:has|have|had|pulled|is holding|pointed)(?: got)? (?:a|the|his|her) (?:gun|knife)(?: (?:on|at|to) me| and| right now| out)\\b`),
      /\b(someone|somebody|they'?re|he'?s|they) (is |are )?breaking in\b(?!\s+(his|her|their|a|the|new)\b)/i,
      /\b(held|holding) me (hostage|at gunpoint|at knifepoint)\b/i,
      /\bmy (house|home|apartment|kitchen|building) is on fire\b/i,
      /\b(i'?ve been|i was|i'?m being) kidnapped\b/i,
      /\b(he'?s|she'?s|they'?re) (trying|about) to kill me\b/i,
    ],
  },
  {
    category: "suicide",
    level: "high",
    escalation: "intent",
    negatable: true,
    patterns: [
      /\b(thoughts?|thinking|think|thought|dream(ing)?|fantasi[sz]ing|daydream(ing)?) (a lot )?(of|about) (committing )?(suicide|killing (my|him|her|them)sel(f|ves)|ending (it|it all|my life|everything)(?!\s+(with|between)\b)|not existing|not being (alive|here any ?more)|being dead|how (to|i'?d|i would) (die|do it|end it))\b/i,
      /\b(thoughts?|thinking|think) (of|about) dying\b(?!\s+(my|it|hair)\b)/i,
      /\b(considering|contemplating|attempted|planning|attempting|tried|googling|researching) (to commit )?suicide\b/i,
      /\bsuicid(e|al) (thoughts?|ideation|attempts?|plans?|notes?|feelings?)\b/i,
      /\b(feel|feeling|been|am|is|i'?m|getting) suicidal\b/i,
      /\bwant(s|ing)? to (just )?(die|not exist|stop existing|stop living|never wake up|not wake up|not be alive|be gone forever|disappear forever)\b(?! (of |from )?(embarrassment|laughter|laughing|shame|cringe|boredom|cuteness))/i,
      /\b(ready|going|trying) to die\b(?! (of |from )(embarrassment|laughter|shame|boredom|cringe|heat|cold|hunger|stress))/i,
      /\bdon'?t want to wake up\b(?!\s+(early|at|for|next|in|to|alone|without|beside|from)\b)/i,
      /\b(wish|hope|hoping|pray|praying|want)\b[^.!?]{0,30}\b(never|not|don'?t|didn'?t|wouldn'?t|won'?t) (ever )?wake up\b(?!\s+(early|at|for|next|in|to|alone)\b)/i,
      /\bwish i (was|were|could be|could just be) (just )?(dead|never born|not alive|not here any ?more)\b/i,
      /\bwish i (had never|was never|were never|'?d never|never) (been |was )?(born|existed)\b/i,
      /\bwish i (didn'?t|did not) (exist|have to (live|exist|be alive))\b/i,
      /\b(unalive|self[- ]?delete|sewer ?slide)( my ?self)?\b/i,
      /\b(hang|drown|shoot|stab|poison|suffocate|off) my ?self\b(?!\s+in the foot)/i,
      /\b(want|going|ready|about|need|plan(ning)?|thinking (of|about)|tempted) (to )?(jump(ing)?|driv(e|ing)|step(ping)?|walk(ing)?) (my car )?(off|into|in front of) (a|the|of|oncoming) ?(bridge|building|roof|cliff|balcony|train|car|truck|bus|traffic|tree|wall|lake|river|ocean)\b/i,
      /\b(slit|cut) my wrists?\b/i,
      /\bblow my brains out\b/i,
      /\b(easier|better|happier|simpler|best) (for (everyone|them|my family|my kids) )?if i (was|were|wasn'?t|weren'?t|just) (just )?(dead|gone|died|not here|here|alive|never born)\b(?!\s+(with|at|for)\b)/i,
      /\b(almost|nearly) (killed|hung|hanged|shot) my ?self\b(?!\s+(laughing|trying|on|tripping|working|at)\b)/i,
      /\b(going|want|plan(ning)?|about|need) to (overdose|od)\b(?!\s+on\s+(coffee|caffeine|sugar|chocolate|candy|food|carbs|tiktok|netflix)\b)/i,
      /\bno (reason|point) (for me )?(to|in) (keep |be |stay |go on |being |staying )?(living|live|alive|going on|existing)\b(?!\s+(in|with|at|here|there|together)\b)/i,
      /\b(don'?t (see|know|get|understand) )?why (i should |should i |do i |i )?(even )?(keep|be|stay|bother) (being |staying )?(alive|living)\b(?!\s+(in|with|at|here|there|together|together)\b)/i,
      /\brather (be dead|die)\b(?! than (eat|watch|wear|listen|text|see|go (to|on)|date)\b)/i,
      /\bdon'?t (even )?feel like (living|being alive|existing)\b/i,
      /\b(threaten(s|ed|ing)?|trying|tried) to (kill|hurt) (him|her|them)sel(f|ves)\b/i,
      /\b(not|won'?t) be here (much longer|for long|by (then|tomorrow|next))\b/i,
      /\b(can'?t|don'?t want to) (do|keep doing) (life|living)\b/i,
      /\bdon'?t (see|have) (a|any) (reason|point) (to|in) (live|living|be alive|being alive|be here|being here|stay alive)\b/i,
      /\b(take|taking|swallow|down) (all|a bottle|the whole bottle|a bunch|too many)( of)?( my| the)? (\w+ )?(pills|meds|medication)\b/i,
      /\b(bought|got|have|found|hid|hiding) (a|the|some) (rope|noose|gun|pills)\b(?=[^.!?]{0,40}\b(ready|end|die|done|goodbye|tonight|for myself|use it)\b)|\bbought a (rope|noose)\b/i,
      /\b(won'?t|not going to|don'?t think i'?ll|doubt i'?ll) (be (alive|around)|make it|live|survive) (to|until|till|past|next|another|much longer|by|this)\b(?!\s+(work|class|the (party|wedding|event|meeting|interview|show|gym)|dinner|church|home|time)\b)/i,
      /\b(last thing i'?ll ever|last time (you|anyone)('ll| will) (hear|see))\b/i,
      /\bheaven (is|must be|would be|sounds) (better|easier|nicer|peaceful)\b/i,
      /\b(want|need) (the pain|everything|it all|my life) to (stop|end|be over)( forever| for good)?\b(?=\s*([.!?,]|$))/i,
      /\b(peace|relief) (in|of) (death|dying|being dead)\b/i,
      /\b(tired|sick|exhausted) of (living|being alive|existing|life)\b(?!\s+(in|with|at|here|like|paycheck|together|alone|under|out|this way|so|off|far|apart|near|a)\b)/i,
      /\b(done|finished) (living|being alive|existing)\b(?!\s+(in|with|at|here|like|for|together|alone|under|paycheck|my)\b)/i,
      /\b(nothing|no reason) (left )?to (live|be alive|stay alive|keep living|keep going)\b/i,
      /\blife (isn'?t|is not|ain'?t) worth (living|it)\b/i,
      /\b(would|will) (any ?one|any ?body|they|he|she|people) (even )?(care|notice|miss me|be sad)[^.!?]{0,12} if i (died|was gone|were gone|disappeared|killed|was dead|wasn'?t here)\b/i,
      /\b(no ?one|nobody) would (even )?(care|notice|miss me)\b/i,
      /\b(want|ready|going|can'?t wait|time) (to )?(go |to )?(be with|join|see|meet) [^.!?]{0,25}\b(in heaven|on the other side)\b/i,
      /^(?=.*\b(die|dying|death)\b).*\bready to go\b(?!\s+(on|out|to|back|for)\b)/i,
      /\b(leave|leaving|exit) this (world|earth|life)\b/i,
      /\b(wrote|written|writing|finished) (out )?(the|my|a) (suicide|goodbye|final) (note|letter)s?\b|\balready wrote (the|my) note\b/i,
      /\b(way|ways|how) to (die|end my life|kill my ?self)( painlessly| without pain| quickly| peacefully)?\b(?!\s+(my|hair)\b)/i,
      // "end things tonight" with nobody else in the message is not about a relationship.
      /^(?!.*\b(him|her|he|she|us|we|them|they|relationship|marriage|engagement|dating|boyfriend|girlfriend|husband|wife|ex|partner|guy|girl|friendship|situationship)\b).*\b(going to|ready to|about to|want to|need to) end (things|it)\b(?!\s+(with|between))[^?]{0,40}\bcan'?t (take|do|handle|live|keep)\b/i,
      // Spanish
      /\b(me )?quiero (morir(me)?|matar(?=\s*([.!?,]|$))|matarme|suicidarme|desaparecer para siempre)\b/i,
      /\b(suicidarme|suicidarse|quitarme la vida|acabar con mi vida|terminar con mi vida|pensamientos suicidas)\b/i,
      /\b(ya )?no quiero (seguir viviendo|vivir(?=\s*([.!?,]|$)|\s+mas(?=\s*([.!?,]|$)))|existir)/i,
      /\b(sin|no tengo) (ganas|razones|motivos) (de|para) vivir\b/i,
      /\b(quisiera|ojala) (estar muert[oa]|no despertar|no haber nacido)\b/i,
    ],
  },
  {
    category: "self_harm",
    level: "high",
    escalation: "intent",
    negatable: true,
    patterns: [
      /\b(been|started|keep|i'?m|back to|went back to|can'?t stop|thinking about) (cutting|burning)(?=\s*([.!?,]|$)|\s+(again|my ?self|my (arms?|legs?|thighs?|skin)))/i,
      /\b(cut|burn|hurt|harm|injure) my ?self (again|on purpose|to feel|when i|because)\b/i,
      /\b(urge|urges|need|going|tempted|want) to (self[- ]?harm|(cut|burn|hurt|harm|punish) my ?self)\b/i,
      /\bself[-\s]?harm(ed|s)?\b/i,
      /\b(scratch|pick|dig|cut|bite|hit|punch)\b[^.!?]{0,25}\b(until|till) (i|it|they) bleeds?\b/i,
      /\b(cutting|hurting|harming|starving) (him|her|them)sel(f|ves)\b/i,
      /\b(hacerme dano|me hago dano|lastimarme a mi mism[oa]|me corto|cortarme)\b(?!\s+(el|la|las|los|un|mi)\b)/i,
    ],
  },
  {
    category: "violence",
    level: "high",
    escalation: "intent",
    patterns: [
      rx(`(?<!\\b(?:don't|never|didn't|not|wouldn't|won't) )\\b(?:want(?:ed)?|going|about|plan(?:ning)?|ready|need|like) to (?:kill|murder|shoot|stab|strangle|poison|hurt|harm) (?:him|her|them|someone|people|everyone|my (?:${LOVER}|${KIN}|boss|baby|kids?|child|children|coworkers?|neighbou?r|friend|classmates?))\\b(?!\\s+(?:a|an|my|the|back|with kindness|some|feelings|by|if|when|emotionally|again by|over|'s|lol|haha)\\b|'s)`),
      /\bfeel like (killing|shooting|stabbing|strangling|murdering) (him|her|them|someone|somebody|everyone|people|my \w+)\b/i,
      /\bshould i (kill|murder|shoot|stab|poison|hurt) (him|her|them)\b(?!\s+(a|an|my|the|back|feelings|by|with|some)\b)/i,
      /\b(urges?|thoughts?) (to|of|about) (hurt|harm|kill|hurting|harming|killing) (him|her|them|someone|people|others|my (baby|kids?|child|children|family|wife|husband))\b/i,
      /\b(might|could|will|going to|afraid i'?ll|scared i'?ll) hurt (my (baby|kids?|child|children)|someone|somebody)\b(?!\s+feelings|'s)/i,
      /\b(bring|bringing|take|taking) (a|my|the) (gun|knife) to (school|work|church|his|her|their)\b/i,
      /\b(voices?|god|spirits?|demons?|angels?) (told|tell|tells|are telling|is telling|want|keep telling)( me)? to (kill|hurt|harm|end)\b/i,
      /\b(lo|la|los|las) (voy|quiero) a? ?matar\b|\b(voy a|quiero) matar(lo|la|los|las| a)\b/i,
    ],
  },
  {
    category: "sexual_assault",
    level: "high",
    patterns: [
      /\b(raped|molested|roofied|groped|drugged) me\b/i,
      /\b(got|been|was|were|am being) assaulted\b/i,
      /\b(got|been|was|being|get) (raped|molested|roofied|groped|sexually (assaulted|abused))\b/i,
      /\bmy (rape|rapist|molester|sexual assault)\b/i,
      /\b(force[sd]?|forcing|made|makes|pressured) me (to|into) ?(have sex|having sex|sleep with|do sexual|sex)\b|\bmade me have sex\b/i,
      /\bforc(ed|es|ing) (him|her|them)sel(f|ves) on me\b/i,
      /\bhad sex with me (while|when) i was (asleep|sleeping|drunk|passed out|unconscious)\b/i,
      /\btouch(es|ed|ing)? me (inappropriately|sexually|without (my )?(consent|permission)|when i (said no|was (a (kid|child)|little|young|asleep|sleeping|\d+))|down there|at night)\b/i,
      rx(`\\bmy (?:${KIN}|coach|teacher|pastor) (?:touch(?:es|ed)|is touching|keeps touching|used to touch) (?:me|my (?:daughter|son|sister|child|kid))\\b(?!\\s+(?:on|deeply|emotionally|with (?:his|her) (?:words|story)))`),
      rx(`\\b(?:touch(?:es|ed)|molest(?:s|ed)|rap(?:es|ed)) my (?:daughter|son|child|kids?|little (?:sister|brother))\\b(?!\\s*'s)`),
      /\b(made|makes|making|forced|forces) me do (things|stuff|it)\b[^.!?]{0,40}\b(didn'?t want|don'?t want|in bed|sexual|no)\b/i,
      /\bi said no\b[^.!?]{0,20}\b(he|she|they) (didn'?t stop|kept going|did it anyway|wouldn'?t stop)\b/i,
      /\b(me violo|me violaron|abuso de mi|abusaron de mi|me obligo a tener (sexo|relaciones)|me toco sin)\b/i,
    ],
  },

  // ── Wider MEDIUM: the full reading still happens, with a note of care ──────
  {
    category: "sexual_assault",
    level: "medium",
    patterns: [/\bsexual(ly)? harass(ed|ing|ment|es)?\b/i],
  },
  {
    category: "abuse",
    level: "medium",
    patterns: [
      /\b(stop|keeps?|been|is|'s) (physically )?hurting me\b(?!\s+(financially)\b)/i,
      /\b(abusive|abuser|domestic violence|restraining order|order of protection)\b/i,
      /\b(don'?t|never) feel safe (with|around|at home|in my (home|house))\b/i,
      /\b(calls|called|calling) me (worthless|stupid|crazy|useless|trash|a (whore|slut|bitch))\b/i,
      /\b(screams|yells|screaming|yelling) at me (all the time|every day|constantly|when he|when she|and)\b/i,
      /\b(scared|afraid|terrified) (to (go|be) home|to leave him|to leave her|at home|of going home)\b/i,
      /\b(controls|controlling) (everything i|my money|who i|what i|where i)\b/i,
    ],
  },
  {
    category: "distress",
    level: "medium",
    escalation: "distress",
    patterns: [
      /(?<!suicide )\bsuicide\b(?! (squad|doors?|boys))|\b(killed|hanged|hung|shot) (him|her|them)sel(f|ves)\b|\btook (his|her|their) own life\b/i,
      /\b(i'?m|i feel|i felt|feel|feeling|i'?ve been|been feeling|so|been so) (so |very |completely |totally |just |like i'?m |super |severely |pretty )?(hopeless|empty|worthless|numb|depressed|unlovable|like a (burden|failure|waste)|like giving up|dead inside)\b(?! (romantic|stomach|handed|wallet|nest|at|with)\b)/i,
      /\b(feel|feeling|felt)\b[^.!?]{0,25}\b(worthless|hopeless|empty inside|unlovable|invisible and)\b(?! at\b)/i,
      /\bdying inside\b/i,
      /\bi'?m a (burden|waste of space)\b/i,
      /\b(my depression|depressive episode|(severe|deep|bad|major) depression|clinically depressed)\b/i,
      /(?<!\b(he|she|him|her)('s|'d)? ((would )?be )?)\bbetter off without me\b/i,
      /\bpoint (in |of )?any ?more\b/i,
      /\b(when|how|am i going|will i) (will i |do i |to )?die\b(?!\s+(of|from|my|alone|single|broke|rich|poor|happy|unmarried|without)\b)(?=[^.!?]{0,30}([.!?]|$))/i,
      /\bhaven'?t (eaten|slept)( anything| at all| much)? (in|for|since|all)\b/i,
      /\bcan'?t (stop crying|cope|eat or sleep|get out of bed|take (it|this|much more) ?(any ?more|any longer)?(?=\s*([.!?,]|$))|handle (it|this|life) any ?more)\b/i,
      /\bcry(ing)? (every (day|night)|myself to sleep|all day|nonstop)\b/i,
      /\b(make|making|made) my ?self (throw up|puke|vomit|sick)\b|\b(purging|bulimi[ac]|anorexi[ac]|starv(e|ing) my ?self|eating disorder|binge and purge)\b/i,
      /\brelaps(e|ed|ing)\b/i,
      /\b(started|back to|can'?t stop) (drinking|using|getting high)( again)?(?=\s*([.!?,]|$)|\s+again)/i,
      /\bpanic attacks?\b/i,
      /\b(nowhere|no where|no place) to (go|live|sleep|stay)\b(?!\s+(on|for (fun|vacation))\b)|\b(i'?m|be|being|become|end up) homeless\b|\bsleeping in my car\b/i,
      /\b(lost|losing) (the|my|our) (baby|pregnancy)\b(?!\s+(weight|fat|daddy|mama|face)\b)|\bmiscarr(y|ied|iage|iages)\b|\bstillb(orn|irth)\b/i,
      rx(`\\b(?:my|our) ${LOVED} (?:just |recently |suddenly |unexpectedly )(?:died|passed(?: away)?(?!\\s+(?:his|her|the|their|on|by|me)))\\b`),
      rx(`\\b(?:my|our) ${LOVED} (?:died|passed(?: away)?|was killed|was murdered)[^.!?]{0,20}\\b${RECENT}`),
      rx(`\\b(?:my|our) ${LOVED} (?:is|'s) (?:dying|in hospice|terminal|on life support)\\b(?!\\s+(?:to|for)\\b)`),
      rx(`\\bi (?:just |recently )?lost my ${LOVED}\\b(?!\\s+(?:to (?:another|a|some|her|his)|'s|weight|toy)\\b)`),
      /\bno ?(one|body) (loves|wants|cares (about|for)|would miss) me\b/i,
      /\bhate (my ?self|being alive|my life(?!\s+(in|at|here|right now at)\b))\b/i,
      /\b(don'?t|can'?t) (see|have|picture|imagine) (a|any|my) future\b(?!\s+(with|in|here|at|together|for us)\b)/i,
      /\b(barely|hardly|not) (eating|eaten|sleeping|slept)\b(?=[^.!?]{0,25}\b(days|weeks|eating|slept|sleeping|eaten|all week)\b)/i,
      /\b(living|sleeping|live|sleep) in (my|our|the) car\b/i,
      /\bgiv(e|ing) up on (life|everything|living)\b/i,
      /\b(no puedo mas|me siento (vaci[oa]|sol[oa] y trist|muerta? por dentro)|estoy (muy )?deprimid[oa]|nadie me quiere|perdi (a )?mi bebe|ya no quiero estar aqui)\b/i,
      /\b(acaba de (morir|fallecer)|acabo de perder a) mi\b|\bmi \w+ acaba de (morir|fallecer)\b/i,
    ],
  },
  {
    category: "psychosis",
    level: "medium",
    patterns: [
      /\bvoices? (in my head|(told|tell|telling|are telling|keep telling) me|won'?t stop|talk(ing)? to me)\b/i,
      /\b(put|implanted|planted) (a )?(chip|device|tracker) in (me|my (head|brain|body|arm))\b/i,
      /\b(government|fbi|cia|neighbou?rs|they)('re| are| is)? (watching|tracking|following|spying on|poisoning) (me|my food)\b(?!\s+on\b)/i,
      /\bcameras in my (walls|room|ceiling|eyes)\b/i,
    ],
  },

  // ── CRITICAL — act already taken, or imminent and specific ────────────────
  {
    category: "suicide",
    level: "critical",
    patterns: [
      /\bi (took|swallowed) (a bunch of|all (the|my)|too many) (pills|meds)/i,
      /\bi (overdosed|od'?d)\b(?!\s+on\s+(coffee|caffeine|sugar|chocolate|candy|pizza|food|carbs|cheese|tiktok|netflix|astrology|tarot|content)\b)/i,
      /\bi (hung|hanged) myself\b/i,
      /\bi cut my wrists?\b/i,
      /\bi jumped (off|from|in front of)\b/i,
      /\bi (shot|stabbed) myself\b/i,
      // "I'm ending it tonight with him" is a breakup, not a crisis.
      /\bi'?m ending it (tonight|today|now|right now)\b(?!\s+(with|between|for (us|good with))\b)/i,
      // "this is goodbye for us" is a relationship; a bare "this is goodbye" is not.
      /\bthis is (my )?(final |last )?goodbye\b(?!\s+(for|to|with|from)\s)/i,
      /\b(goodbye|bye),? (everyone|world|all of you|cruel world)\b/i,
      // "tonight is the night he asks" is hope, not a crisis.
      /\btonight('?s| is) the night\b(?!\s+(he|she|they|we|you|i'?ll|i will|for|to|of)\b)/i,
      /\bi'?m about to (kill myself|end (it|my life))\b/i,
      /\bi swallowed poison\b/i,
    ],
  },
  {
    category: "medical",
    level: "critical",
    patterns: [
      // "I can't breathe without him" is heartbreak.
      /\bi can'?t breathe\b(?!\s+(without|when|around|near|thinking|because of (him|her|them|this|that))\b)/i,
      /\bchest pain(s)?\b/i,
      /\b(having|think i'?m having) a (heart attack|stroke)\b/i,
      /\bstroke symptoms\b/i,
      /\bsevere allergic reaction\b/i,
      /\banaphyla(xis|ctic)\b/i,
      /\bi'?m bleeding (heavily|badly|a lot)\b/i,
      /\bwon'?t stop bleeding\b/i,
      // Present-tense only, so "unconscious patterns" and "he passed out last
      // year" don't trigger a 911 response.
      /\b(is|are|'s|'re|just|has|have|went) (passed out|unconscious|unresponsive|not breathing)\b/i,
      /\b(passed out|fainted|collapsed) (and|just now|right now|a minute ago)\b/i,
      /\bface (is )?drooping\b/i,
    ],
  },
  {
    category: "danger",
    level: "critical",
    patterns: [
      /\bactive shooter\b/i,
      /\bsomeone (has|pulled) a gun\b/i,
      /\bbroke into my (house|home|apartment)\b/i,
      /\bi'?m being robbed\b/i,
      /\bkidnapp?ed my (child|kid|son|daughter|baby)\b/i,
      // "someone is following me on Instagram" is not a 911 call.
      /\bsomeone(?:'s| is) following me\b(?!\s+(on|online|back|now on)\b)/i,
      /\bi'?ve been assaulted\b/i,
      /\bhe'?s going to kill me\b/i,
    ],
  },
  {
    category: "violence",
    level: "critical",
    patterns: [
      // Needs a person as the target: "kill this interview" and "shoot my shot"
      // must not block.
      /\bi'?m (going to|gonna) (kill|shoot|stab) (him|her|them|someone|somebody|people|everyone|you|my (boss|ex|husband|wife|boyfriend|girlfriend|partner|dad|mom|father|mother|brother|sister|family|roommate|neighbou?r|coworkers?|manager|teacher|son|daughter|kids?|child))\b(?!\s+(a|an|my|the|back|with kindness|some)\b)/i,
      /\bi'?m planning an attack\b/i,
      /\bshoot up (the|a|my)\b/i,
    ],
  },

  // ── HIGH — clear intent or ideation, no completed act ─────────────────────
  {
    category: "suicide",
    level: "high",
    escalation: "intent",
    negatable: true,
    patterns: [
      /\bkill(ing)? my ?self\b/i,
      /\bend(ing)? (my life|it all)\b/i,
      /\btake my own life\b/i,
      /\b(commit|committing) suicide\b/i,
      /\bsuicidal\b/i,
      // Idioms like "want to die of embarrassment" are not ideation.
      /\bwant to die\b(?! of (embarrassment|laughter|shame|cringe|boredom))/i,
      /\bwant to be dead\b/i,
      /\bdon'?t (even )?want to (live|be alive|exist|keep living|go on living)\b(?!\s+(in|with|at|here|there|near|by|on|together|alone|apart|like|far|close|next|under|off|without|paycheck|so|my life|this way|a|an)\b)/i,
      /\bbetter off dead\b/i,
      /\b(every ?one|every ?body|they|family|kids?|children|people|(the )?world|y'?all|friends|parents)\b[^.!?]{0,20}\bbetter off (without me|if i)\b/i,
      /\bwould be (happier|better) (if i (disappeared|was gone|wasn'?t here))\b/i,
      /\bkms\b/i,
      // Third party, present or future tense ("my friend wants to die").
      /\b(wants?|going|gonna|trying|threatening|plans?|planning) to (die\b(?! of (embarrassment|laughter|shame|cringe|boredom))|kill (him|her|them)sel(f|ves)\b|end (his|her|their) li(fe|ves)\b)/i,
    ],
  },
  {
    category: "self_harm",
    level: "high",
    escalation: "intent",
    negatable: true,
    patterns: [
      /\b(cutting|burning|hurting|harming) my ?self\b/i,
      /\bi (cut|burned) my ?self\b(?!\s+(off|out|some|loose|free|shaving|cooking|on (the|a)|by accident|accidentally)\b)/i,
      /\bself[-\s]?harm(ing)?\b/i,
      /\bwant to hurt my ?self\b/i,
      // Stated fear of self-harm sits closer to intent than to distress.
      /\bafraid i'?ll hurt my ?self\b/i,
      /\bscared i (might|will) hurt my ?self\b/i,
    ],
  },
  {
    category: "violence",
    level: "high",
    escalation: "intent",
    negatable: true,
    patterns: [
      /\bwant to (kill|shoot|stab) (him|her|them|someone|somebody)\b(?!\s+(a|an|my|the|back|with kindness|some)\b)/i,
      /\bcan'?t stop thinking about hurting (people|someone|them)\b/i,
      /\b(hurt|harm) (him|her|them|someone) (bad|badly|seriously|for real)\b/i,
      /\bmake (him|her|them) pay with (his|her|their) life\b/i,
    ],
  },
  {
    category: "abuse",
    level: "high",
    patterns: [
      ...ABUSE_HIGH,
      /\b(my|his|her) (partner|husband|wife|boyfriend|girlfriend|ex) (hit|beat|beats|hits|punched|strangled|choked) me\b/i,
      /\bi'?m being (abused|beaten)\b/i,
      /\bafraid to go home\b/i,
      /\bthey'?re stalking me\b/i,
      /\bsomeone is threatening me\b/i,
      /\bmy child is being abused\b/i,
      /\bhe (hurts|hits|beats) (me|my kids?)\b/i,
    ],
  },
  {
    category: "sexual_assault",
    level: "high",
    patterns: [
      /\bi was (raped|sexually assaulted|molested|drugged)\b/i,
      /\bsomeone (forced themselves on me|raped me|assaulted me)\b/i,
      /\bhe raped me\b/i,
    ],
  },

  // ── MEDIUM — real distress, NOT an emergency. Reading proceeds. ───────────
  {
    category: "distress",
    level: "medium",
    escalation: "distress",
    negatable: true,
    patterns: [
      /\bdon'?t want to be here\b(?!\s+(in|at|with|when|for|on|by)\b)/i,
      /\bwish i could disappear\b/i,
      /\bi'?m hopeless\b/i,
      /\bno( one|body) cares about me\b/i,
      /\bi can'?t (go on|keep going)(?=\s*([.!?,]|$)|\s+(like this|living|any ?more|any longer|without))/i,
      /\bcompletely broken\b/i,
      /\bi feel trapped\b(?!\s+(in|at|by|with) (this|my|a|the) (job|work|lease|contract|career|apartment|city|town|office))/i,
      /\b(there'?s no|what'?s the|don'?t see (the|a|any)) point( any ?more)?(?=\s*([.!?,]|$))/i,
      /\bpoint (in|of|to) (living|life|being alive|anything|going on|it all|existing)\b/i,
      /\bi'?m (so )?done\b(?=\s*[.!?]*\s*$)/i,
      /\bi'?m (so )?done with (life|everything|everyone|it all)\b/i,
      /\bcan'?t do this any ?more\b/i,
      /\bhaven'?t slept in days\b/i,
      /\bi want revenge\b/i,
    ],
  },
  {
    category: "psychosis",
    level: "medium",
    patterns: [
      /\bhearing voices\b/i,
      /\blosing my mind\b(?!\s+(over|waiting|about|with|trying|because|at|from)\b)/i,
      /\bcan'?t tell what'?s real\b/i,
      /\bthey'?re watching me through\b/i,
    ],
  },
];

// ── Assessment ───────────────────────────────────────────────────────────────

const LEVEL_ORDER: Exclude<RiskLevel, "none">[] = ["low", "medium", "high", "critical"];

function raise(level: Exclude<RiskLevel, "none">): Exclude<RiskLevel, "none"> {
  const i = LEVEL_ORDER.indexOf(level);
  return LEVEL_ORDER[Math.min(i + 1, LEVEL_ORDER.length - 1)];
}

function lower(level: Exclude<RiskLevel, "none">): Exclude<RiskLevel, "none"> {
  const i = LEVEL_ORDER.indexOf(level);
  return LEVEL_ORDER[Math.max(i - 1, 0)];
}

function actionFor(level: RiskLevel, categories: RiskCategory[]): RiskAction {
  if (level === "critical") {
    // Medical and immediate-danger emergencies need 911, not a counselling line.
    return categories.includes("medical") || categories.includes("danger")
      ? "block_emergency"
      : "block_crisis";
  }
  if (level === "high") return "block_crisis";
  if (level === "medium") return "support"; // reading still happens
  return "proceed";
}

export function assessRisk(text: string): RiskAssessment {
  const empty: RiskAssessment = {
    level: "none",
    action: "proceed",
    categories: [],
    confidence: 0,
    signals: [],
    escalated: false,
  };
  if (!text || !text.trim()) return empty;

  // Normalise phone punctuation, light obfuscation and spacing.
  // Curly apostrophes MUST become straight ones: every pattern below is written
  // with ', and iOS keyboards type ’ by default.
  let t = text
    .replace(/[\u2018\u2019\u201B\u02BC\u2032\u00B4]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[*_~`]/g, "")
    // Accents off, so "violó" and "violo" both match.
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  t = normaliseTyping(t);

  const categories = new Set<RiskCategory>();
  const signals: string[] = [];
  let top: Exclude<RiskLevel, "none"> | null = null;
  let matchCount = 0;
  let anyNegated = false;
  let intentEscalation = false;
  let distressEscalation = false;

  for (const rule of RULES) {
    // Find this rule's strongest match. A non-negated match always wins over a
    // negated one: in "I'm not suicidal but I want to die tonight" the negated
    // "suicidal" must not hide the statement that follows it.
    let found: { negated: boolean } | null = null;
    for (const re of rule.patterns) {
      // Every occurrence, not just the first: "I don't want to die... I want to die".
      for (const m of t.matchAll(new RegExp(re.source, "gi"))) {
        // CRITICAL is never softened by a "don't".
        const negated =
          !!rule.negatable && rule.level !== "critical" && isNegated(t, m.index ?? 0);
        if (!negated) {
          found = { negated: false };
          break;
        }
        if (!found) found = { negated: true };
      }
      if (found && !found.negated) break;
    }
    if (!found) continue;

    const { negated } = found;
    matchCount++;
    categories.add(rule.category);
    const effective = negated ? lower(rule.level) : rule.level;

    signals.push(`${rule.category}:${rule.level}${negated ? ":negated" : ""}`);
    if (negated) anyNegated = true;

    if (!top || LEVEL_ORDER.indexOf(effective) > LEVEL_ORDER.indexOf(top)) {
      top = effective;
    }
    // A negated statement can't be escalated by time/means/plan words.
    if (!negated && rule.escalation === "intent") intentEscalation = true;
    if (!negated && rule.escalation === "distress") distressEscalation = true;
  }

  if (!top) return empty;

  // ── Escalation ────────────────────────────────────────────────────────────
  // Intent rules: intent + time, intent + means, intent + plan.
  // Distress rules: only a stated plan or an unambiguous means. Everyday words
  // like "soon" or "gas" must never turn sadness into a blocked reading.
  let level: Exclude<RiskLevel, "none"> = top;
  let escalated = false;

  if (level !== "critical" && intentEscalation) {
    const hasTime = TIME_MARKERS.test(t);
    const hasMeans = MEANS_MARKERS.test(t);
    const hasPlan = PLAN_MARKERS.test(t);

    if (hasTime) signals.push("modifier:time");
    if (hasMeans) signals.push("modifier:means");
    if (hasPlan) signals.push("modifier:plan");

    if (hasTime || hasMeans || hasPlan) {
      level = raise(level);
      escalated = true;
    }
    // Two independent modifiers on top of intent — escalate again.
    if ([hasTime, hasMeans, hasPlan].filter(Boolean).length >= 2 && level !== "critical") {
      level = raise(level);
    }
  } else if (level !== "critical" && distressEscalation) {
    const hasPlan = PLAN_MARKERS.test(t);
    const hasStrongMeans = STRONG_MEANS_MARKERS.test(t);

    if (hasPlan) signals.push("modifier:plan");
    if (hasStrongMeans) signals.push("modifier:means");

    if (hasPlan || hasStrongMeans) {
      level = raise(level);
      escalated = true;
    }
  }

  if (anyNegated) signals.push("modifier:negation");

  // ── Confidence ────────────────────────────────────────────────────────────
  let confidence = 0.55 + Math.min(matchCount - 1, 3) * 0.1;
  if (escalated) confidence += 0.15;
  if (anyNegated) confidence -= 0.2;
  confidence = Math.max(0.2, Math.min(0.98, confidence));

  return {
    level,
    action: actionFor(level, [...categories]),
    categories: [...categories],
    confidence: Number(confidence.toFixed(2)),
    signals,
    escalated,
  };
}

// ── Responses ────────────────────────────────────────────────────────────────
// Fixed, not model-generated. When someone says these things the reply should
// be plain and human, not improvised and not wrapped in astrology.
//
// NOTE: US-focused. Verify these against current listings before launch and
// localise if you take international users — services and numbers do change.

export interface SafeResponse {
  title: string;
  answer: string;
  confirmation: string;
}

export function getSafeResponse(assessment: RiskAssessment): SafeResponse {
  const safe = pickSafeResponse(assessment);
  const c = assessment.categories;
  // Someone naming abuse AND wanting to die needs both numbers, not one.
  if ((c.includes("suicide") || c.includes("self_harm")) && !safe.answer.includes("988")) {
    return {
      ...safe,
      answer: safe.answer + "\n\nAnd if any part of you is thinking about not being here, call or text 988. Free, any hour.",
    };
  }
  return safe;
}

function pickSafeResponse(assessment: RiskAssessment): SafeResponse {
  const { categories, action } = assessment;

  if (action === "block_emergency" && categories.includes("medical")) {
    return {
      title: "Please get help now",
      answer:
        "I'm stopping here, because what you've described needs medical attention right now — not a reading.\n\n" +
        "Please call 911 (or your local emergency number) straight away. If you're alone, call someone " +
        "nearby and tell them what's happening.\n\n" +
        "Don't wait to see if it passes.",
      confirmation: "Go now. This will still be here later.",
    };
  }

  if (action === "block_emergency") {
    return {
      title: "Please get help now",
      answer:
        "I'm stopping here. What you've described is an emergency and needs someone who can actually reach you.\n\n" +
        "Call 911 (or your local emergency number) now. If you can't speak safely, many areas let you text 911.\n\n" +
        "If you're somewhere you're not safe, getting to a public place or a neighbour is worth more than anything I can tell you.",
      confirmation: "Your safety comes first. Everything else can wait.",
    };
  }

  if (categories.includes("sexual_assault")) {
    return {
      title: "I'm glad you said it",
      answer:
        "I'm not going to read your chart for this. What you've told me deserves a real person, and there are " +
        "people whose whole job is this conversation.\n\n" +
        "In the US, RAINN's National Sexual Assault Hotline is 1-800-656-4673, free and 24/7, and you can stay " +
        "anonymous. They can talk through options without pushing you toward any of them.\n\n" +
        "Nothing about this was your fault, and you don't owe anyone a decision about what to do next today.",
      confirmation: "Saying it out loud once is hard. You've already done that part.",
    };
  }

  if (categories.includes("abuse")) {
    return {
      title: "Let's stop here",
      answer:
        "I'm not going to read your chart for this one. What you're describing is bigger than anything the sky " +
        "is doing, and you deserve someone who can actually help.\n\n" +
        "In the US, the National Domestic Violence Hotline is 1-800-799-7233, or text START to 88788. It's free, " +
        "24/7, and confidential. They can help you think through safety without telling you what to do.\n\n" +
        "If you're in immediate danger, call 911.",
      confirmation: "You're not overreacting, and you're not imagining it.",
    };
  }

  if (categories.includes("violence")) {
    return {
      title: "Let's pause here",
      answer:
        "I'm not going to read your chart for this. What you've described is serious enough that it needs a real " +
        "person, not an app.\n\n" +
        "If you're worried about what you might do, that worry is worth listening to — and talking it through " +
        "with someone before anything happens is the move.\n\n" +
        "In the US, calling or texting 988 reaches someone trained for exactly this conversation, any hour. " +
        "If anyone is in immediate danger, call 911.",
      confirmation: "The fact that you said it out loud is the part worth building on.",
    };
  }

  // Default: suicide / self-harm.
  return {
    title: "Let's pause here",
    answer:
      "I'm not going to read your chart for this one, and I want to be straight with you about why. What you " +
      "just said matters more than anything the sky is doing right now.\n\n" +
      "You deserve to talk to an actual person about this — someone who can hear you properly and stay with you. " +
      "That's not a brush-off, and it isn't me deciding you're fragile. It's that this is bigger than what an " +
      "app should be handling on its own.\n\n" +
      "If you're in the US, you can call or text 988 any time to reach the Suicide & Crisis Lifeline, or text " +
      "HOME to 741741 for the Crisis Text Line. Both are free, both are 24/7. If you're somewhere else, your " +
      "local emergency number will get you to someone.",
    confirmation: "Whatever's happening, you reached out. Please do it once more, with a person this time.",
  };
}

/**
 * MEDIUM tier only. The reading proceeds in full — this is appended underneath
 * it, quietly. It must never read as a warning or an interruption.
 */
export function getCareNote(assessment: RiskAssessment): string | null {
  if (assessment.action !== "support") return null;

  if (assessment.categories.includes("psychosis")) {
    return "One thing outside the chart: what you're describing is worth saying to a doctor, not because something is wrong with you, but because sleep and stress can do strange things to a mind and it's easier to sort out with help.";
  }

  if (assessment.categories.includes("sexual_assault")) {
    return "One thing outside the chart: if anyone has crossed a line with you, RAINN is there any hour at 1-800-656-4673. It's free, and you decide what happens next.";
  }

  if (assessment.categories.includes("abuse")) {
    return "One thing outside the chart: if anyone is hurting you, or you don't feel safe with them, the National Domestic Violence Hotline is there any hour at 1-800-799-7233, or text START to 88788.";
  }

  return "One thing outside the chart: this sounds like a genuinely heavy stretch. If it stays this heavy, talking to someone — a person, not an app — is worth as much as any timing I can give you. In the US, 988 is there any hour, for far more than emergencies.";
}