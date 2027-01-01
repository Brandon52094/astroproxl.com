"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import AstroGlobe, { GLOBE_QUESTIONS } from "./AstroGlobe";
import { whereOf } from "@/lib/chart/astromap";
import { findPlace, friendFrom, readerFrom, someoneFrom, type Reader, type Who } from "@/lib/chart/people";
import { ensureFreshChart } from "@/lib/chartStore";
import ComingSoon from "./ComingSoon";
import MapReading, { mapReadingCss, type Landing } from "./MapReading";
import SynergySky, { BONDS, NOBODY, SynergyFields, typed, type Bond, type Them } from "./SynergyRoom";
import { Planet } from "./AstroFriends";
import SynergyMood, { MOOD, synergyMoodCss } from "./SynergyMood";
import SynergyReading, { synergyReadingCss } from "./SynergyReading";

/**
 * MEMBERS, inside. MembersPanel.tsx is the door and only loads this for someone who can come in.
 * Map and Synergy read the reader's own chart and their own Astro Friends. Best Day and Personalize are still to come.
 *
 * The slow build: each time the page comes on screen, light draws the edge once around, then the inside follows.
 * Reduced motion: it's simply there.
 */
const ROOMS = [{ id: "map", name: "" }];

/** What the container can hold, one at a time. The arrows go round: Map, Synergy, Best Day, Personalize. */
const VIEWS: Array<{ id: "map" | "day" | "synergy" | "you"; title: string; name: string; questions: string[] }> = [
  { id: "map", title: "Astrocartography", name: "Map", questions: GLOBE_QUESTIONS },
  { id: "synergy", title: "Synergy", name: "Synergy", questions: [] },
  { id: "day", title: "Best Day", name: "Best Day", questions: [] },
  { id: "you", title: "Personalize", name: "Personalize", questions: [] },
];

/** Their question names somewhere, so Global or their own country wouldn't change the answer. */
const placed = (q: string) => { const w = whereOf(q); return !!(w.city || w.area); };

/** What to ask, with the city they're in as one of them. */
const questionsFor = (city: string | null) => { if (!city) return GLOBE_QUESTIONS; const short = city.split(",")[0], own = [short, city].find((n) => whereOf(`What is ${n} doing for me?`).city?.[0] === city); return own ? [...GLOBE_QUESTIONS.slice(0, 3), `What is ${own} doing for me?`, ...GLOBE_QUESTIONS.slice(3)] : GLOBE_QUESTIONS; };
interface Friend { link: string; name: string; planet: string }

export default function MembersRoom({ isActive = true }: { isActive?: boolean }) {
  // Off screen it clears a moment after the slide away, so arriving always starts from the dark.
  const [on, setOn] = useState(false), [at, setAt] = useState(0), { id: view } = VIEWS[at];
  // The reader, from the chart on this phone. Read again each time they come back, in case their birth details changed.
  const [me, setMe] = useState<Reader | null>(null), [none, setNone] = useState(false);
  useEffect(() => {
    if (!isActive) return;
    let live = true;
    const take = () => { const r = readerFrom(); if (r) { setNone(false); setMe((m) => m?.key === r.key ? m : r); } return !!r; };
    if (!take()) void ensureFreshChart().catch(() => "error").then(() => { if (live && !take()) { setMe(null); setNone(true); } });
    return () => { live = false; };
  }, [isActive]);
  const ready = !!me && me.birth !== null, questions = useMemo(() => view === "map" && ready ? questionsFor(me.city) : [], [view, ready, me]);
  const [q, setQ] = useState(""), [asked, setAsked] = useState({ q: "", n: 0 }), [hint, setHint] = useState(0), field = useRef<HTMLTextAreaElement | null>(null);
  const [bond, setBond] = useState<Bond | null>(null), [them, setThem] = useState<Them>(NOBODY), [pair, setPair] = useState(false), [fresh, setFresh] = useState<"no" | "typing" | "done">("no"), frame = useRef<HTMLDivElement | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]), [friend, setFriend] = useState<Friend | null>(null), [who, setWho] = useState<Who | null>(null), [busy, setBusy] = useState(false), [note, setNote] = useState(""), turn = useRef(0), together = view === "synergy" && pair && !!who;
  useEffect(() => {
    if (!isActive) return;
    let live = true;
    void fetch("/api/friends", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d: { open?: Friend[] } | null) => { if (live && d) setFriends(d.open ?? []); }).catch(() => { /* Someone new still works */ });
    return () => { live = false; };
  }, [isActive]);
  const drift = (y: number) => frame.current?.style.setProperty("--sc", String(Math.round(y)));
  const soon = useRef(0), apart = () => { window.clearTimeout(soon.current); setPair(false); drift(0); };
  // One question at a time: who, then (for someone new) when they were born, then what they are to each other.
  const step = fresh === "typing" ? "born" : who ? "what" : "who", over = () => { turn.current++; apart(); setThem(NOBODY); setWho(null); setFriend(null); setBond(null); setFresh("no"); setBusy(false); setNote(""); };
  /** A friend: the chart they share, exactly as it was calculated. */
  const choose = async (f: Friend) => {
    const t = ++turn.current; setNote(""); setBusy(true);
    try {
      const d = (await (await fetch(`/api/friends/chart?link=${encodeURIComponent(f.link)}`, { cache: "no-store" })).json()) as { chart?: Parameters<typeof friendFrom>[1] }, w = d.chart ? friendFrom(f.link, d.chart) : null;
      if (t !== turn.current) return;
      if (w) { setFriend(f); setWho(w); } else setNote(`${f.name}’s chart isn’t open to you right now.`);
    } catch { if (t === turn.current) setNote("That didn’t go through. Try again."); }
    if (t === turn.current) setBusy(false);
  };
  /** Someone new: their light comes in with the birthday, and again with each thing added. */
  const zone = me?.zone ?? "UTC";
  const tell = (next: Them) => {
    setThem(next); setNote(""); const t = ++turn.current, d = typed(next);
    if (!d) { setWho(null); if (next.day.length === 8) setNote(+next.day.slice(4) < 1950 ? "Birthdays from 1950 on, for now." : "That date doesn’t look right."); return; }
    void someoneFrom(d.day, d.time, zone, null).then((w) => { if (t === turn.current) setWho(w); }).catch(() => { if (t === turn.current) setNote("That didn’t load. Try again."); });
  };
  const settle = async () => {
    const d = typed(them), place = them.place.trim(); if (!d || busy) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (them.time.trim() && !d.time) { setNote("Add AM or PM to the time."); return; }
    const t = ++turn.current;
    if (d.time && place.length > 1) {
      setBusy(true); setNote("");
      try { const p = await findPlace(place); if (t !== turn.current) return; if (!p) { setBusy(false); setNote("I can’t find that place. Try the city and state."); return; } const w = await someoneFrom(d.day, d.time, p.zone, p); if (t !== turn.current) return; setWho(w); setThem((x) => ({ ...x, place: p.label })); }
      catch { if (t === turn.current) { setBusy(false); setNote("That didn’t go through. Try again."); } return; }
      setBusy(false);
    } else { try { const w = await someoneFrom(d.day, d.time, zone, null); if (t !== turn.current) return; setWho(w); } catch { setNote("That didn’t load. Try again."); return; } }
    setFresh("done");
  };
  const pick = (b: Bond) => { setBond(b); (document.activeElement as HTMLElement | null)?.blur(); window.clearTimeout(soon.current); soon.current = window.setTimeout(() => setPair(true), 2300); };
  const [land, setLand] = useState<Landing | null>(null), [tall, setTall] = useState(false), here = view === "map" ? land : null;
  // Where the Map looks. Flipping it with an answer up asks the same question again.
  const [home, setHome] = useState(true), [down, setDown] = useState({ by: 0, n: 0 }), look = (v: boolean) => { if (v === home) return; setHome(v); setTall(false); setLand(null); setAsked((a) => a.q ? { q: a.q, n: a.n + 1 } : a); };
  const close = () => { setTall(false); setLand(null); setQ(""); setAsked((a) => ({ q: "", n: a.n + 1 })); };
  const go = (by: number) => { setAt((n) => (n + by + VIEWS.length) % VIEWS.length); setQ(""); setHint(0); setLand(null); setTall(false); apart(); setBond(null); setNote(""); setAsked({ q: "", n: 0 }); };
  const send = (text: string) => { setQ(text); field.current?.blur(); setAsked((a) => ({ q: text, n: a.n + 1 })); };
  useEffect(() => { if (!on || questions.length < 2) return; const t = window.setInterval(() => setHint((h) => (h + 1) % questions.length), 3800); return () => window.clearInterval(t); }, [on, questions]);
  // A long question gets as many lines as it needs, never off the side.
  useEffect(() => { const f = field.current; if (!f) return; f.style.height = "52px"; if (f.scrollHeight > 54) f.style.height = `${f.scrollHeight}px`; }, [q, view]);
  // The keyboard: the box rides on top of it.
  useEffect(() => { const v = window.visualViewport, el = frame.current; if (!v || !el) return; const lift = () => el.style.setProperty("--lift", `${Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop))}px`); v.addEventListener("resize", lift); v.addEventListener("scroll", lift); return () => { v.removeEventListener("resize", lift); v.removeEventListener("scroll", lift); }; }, []);
  useEffect(() => {
    const t = window.setTimeout(() => setOn(isActive), isActive ? 60 : 500);
    return () => window.clearTimeout(t);
  }, [isActive]);
  return (
    <div ref={frame} className={`mb${on ? " on" : ""} v-${view} open${here ? " reading" : ""}${here && tall ? " tall" : ""}${together ? " pair" : ""}${view === "synergy" && bond && !pair ? " joining" : ""}`} style={here ? { "--pin": `${Math.round(here.y)}px` } as CSSProperties : undefined}>
      <style>{css + mapReadingCss + synergyReadingCss + synergyMoodCss}</style>
      {view === "synergy" && BONDS.map((b) => <SynergyMood key={b} bond={b} on={on && bond === b} />)}
      <header className="mb-top" key={view}>
        <div className="mb-t"><p aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 18h18l-1.5-9-4.5 4-3-7-3 7-4.5-4L3 18Zm0 2h18v1.5H3V20Z" /></svg></p><h1>{VIEWS[at].title}</h1></div>
      </header>
      {view === "map" && ready && me.country && <div className="mb-where" role="group" aria-label="Where to look" data-no-swipe>{([[false, "Global"], [true, me.country.name]] as const).map(([v, w]) => <button key={w} type="button" aria-pressed={home === v} onClick={() => look(v)}>{w}</button>)}</div>}
      {ROOMS.map((r, i) => (
        <section key={r.id} className={`mb-room mb-${r.id}`} style={{ "--d": `${(i * 0.55).toFixed(2)}s` } as CSSProperties} aria-label={r.name || undefined}>
          <span className="mb-edge" aria-hidden="true" />
          <AstroGlobe birth={me?.birth ?? 0} rising={me?.who.rising ?? null} on={on && view === "map"} asked={asked} open tall={!!here && tall} within={home ? me?.country?.code : undefined} step={down} onLand={setLand} onAway={close} />
          {me && <SynergySky me={me.who} them={who} on={on && view === "synergy"} name={friend?.name ?? ""} joined={bond !== null} mood={bond && MOOD[bond]} />}
          {r.name && <h2>{r.name}</h2>}
        </section>
      ))}
      {/* Where they type: glass so faint it's mostly sky. While it's empty, questions to ask come and go; the arrow, or return, asks the one that's showing. */}
      {questions.length > 0 && <form className="mb-box" key={`${view}box`} data-no-swipe onSubmit={(e: FormEvent) => { e.preventDefault(); send(q.trim() || questions[hint]); }}>
        <textarea ref={field} rows={1} value={q} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setAsked((a) => ({ q: "", n: a.n + 1 })); }} aria-label="Your question" enterKeyHint="go" autoComplete="off" maxLength={140} />
        {!q && <i key={hint} aria-hidden="true">{questions[hint]}</i>}
        <button type="submit" className="mb-ask" aria-label="Ask"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5.5M6 11l6-6 6 6" /></svg></button>
      </form>}
      {view === "synergy" && me && <div className="sy-ask" data-no-swipe><div key={step}>
        <p>{step === "who" ? "Who’s on your mind?" : step === "born" ? "When were they born?" : `Who is ${friend?.name ?? "this person"} to you?`}</p>
        {step === "who" && <>{friends.length > 0 && <div className="sy-row af"><div>{friends.map((f) => <button key={f.link} type="button" disabled={busy} onClick={() => void choose(f)}><Planet of={f.planet} /><span>{f.name}</span></button>)}</div></div>}<div className="sy-on"><button type="button" className="go" onClick={() => { turn.current++; setBusy(false); setNote(""); setFresh("typing"); }}>Someone new</button></div></>}
        {step === "born" && <><SynergyFields them={them} onThem={tell} /><div className="sy-on"><button type="button" onClick={over}>Back</button>{who && <button type="button" className="go" disabled={busy} onClick={() => void settle()}>Next</button>}</div></>}
        {step === "what" && <><div className="mb-bonds" role="group" aria-label="What are you to each other?">{BONDS.map((b) => <button key={b} type="button" style={{ "--ml": MOOD[b].l } as CSSProperties} aria-pressed={bond === b} onClick={() => pick(b)}>{b}</button>)}</div><div className="sy-on"><button type="button" onClick={() => { apart(); setBond(null); if (fresh === "done") setFresh("typing"); else over(); }}>Back</button></div></>}
      </div><small className="sy-note" role="status">{note}</small></div>}
      {/* What's missing, when something is. */}
      {(view === "map" || view === "synergy") && (none || (view === "map" && me && !ready)) && <p className="mb-need">{me?.why === "year" ? "The Map covers birthdays from 1950 on, for now." : <>{none ? "This opens with your birth details." : "The Map needs your birth time."} <a href="/chart-data">Add {none ? "them" : "it"}</a></>}</p>}
      {(view === "day" || view === "you") && <div className="mb-soon"><ComingSoon on={on} /></div>}
      {ready && <MapReading birth={me.birth!} rising={me.who.rising} at={here} asked={asked.q} tall={tall} onTall={setTall} onClose={close} other={!me.country || placed(asked.q) ? null : home ? "Global" : me.country.name} onOther={() => look(!home)} onStep={(by) => setDown((s) => ({ by, n: s.n + 1 }))} />}
      {me && <SynergyReading me={me.who} them={who} bond={bond} name={friend?.name ?? ""} open={together} onClose={() => { apart(); setBond(null); }} onOver={over} onBond={setBond} onScroll={drift} />}
      {/* The same joined buttons as the Chart page: back, where you are, forward. The name is forward too. */}
      <nav className="mb-go" aria-label="Members" data-no-swipe>
        <button type="button" aria-label="Previous" onClick={() => go(-1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg></button>
        <button type="button" className="mb-now" aria-live="polite" onClick={() => go(1)}><span key={view}>{VIEWS[at].name}</span></button>
        <button type="button" aria-label="Next" onClick={() => go(1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg></button>
      </nav>
    </div>
  );
}

const css = `
@property --mb-draw { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
@property --mb-turn { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
.mb { box-sizing: border-box; height: 100%; max-width: 480px; margin: 0 auto; display: grid; grid-template: 58px minmax(0, min(408px, 92vw)) 52px 60px / minmax(0, 1fr); gap: 10px; row-gap: clamp(8px, 1.5dvh, 14px); align-content: start;
  padding: calc(env(safe-area-inset-top) + clamp(4px, 2.6dvh, 26px)) clamp(12px, 4vw, 16px) calc(env(safe-area-inset-bottom) + 56px + 58px); user-select: none; -webkit-user-select: none; }
.mb { position: relative; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
.mb-top { grid-column: 1 / -1; opacity: 0; transition: opacity .4s; } .mb.on .mb-top { opacity: 1; transition: opacity 1.4s ease .2s; }
/* A crest: the crown between two lines, the name under it. */
.mb-t { display: flex; height: 58px; flex-direction: column; align-items: center; justify-content: flex-end; }
.mb-t p { display: flex; align-items: center; gap: 14px; margin: 0; } .mb-t p::before, .mb-t p::after { content: ""; width: 74px; height: 1px; background: linear-gradient(90deg, transparent, rgba(241,214,148,.75)); } .mb-t p::after { transform: scaleX(-1); } .mb-t svg { width: 18px; height: 18px; color: #F1D694; filter: drop-shadow(0 0 7px rgba(241,214,148,.65)); }
.mb-t h1 { margin: 5px 0 0; white-space: nowrap; font: 500 21px/26px var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .2em; text-indent: .2em; text-transform: uppercase; color: transparent; background: linear-gradient(180deg, #FFFDF6, #E9D6A4 78%, #C9A862); -webkit-background-clip: text; background-clip: text; filter: drop-shadow(0 2px 5px rgba(0,0,0,.9)); }
@media (max-width: 389px) { .mb-t h1 { font-size: 19px; letter-spacing: .16em; text-indent: .16em; } }
.mb-t > * { animation: mbUp .7s ease both; }
.mb-go { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 56px + 16px); display: flex; width: 248px; height: 34px; transform: translateX(-50%); border: 1px solid rgba(203,213,225,.2); border-radius: 9px; opacity: 0; transition: opacity .4s; } .mb.on .mb-go { opacity: 1; transition: opacity 1.4s ease 1.9s; }
.mb .mb-go button { position: relative; flex: 0 0 48px; display: grid; place-items: center; color: #D3DBE8; } .mb-go button::before { content: ""; position: absolute; inset: -8px 0; } .mb .mb-go button + button { border-left: 1px solid rgba(203,213,225,.2); } .mb-go svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; } .mb-go button:active svg { opacity: .5; }
.mb .mb-go .mb-now { flex: 1; font: 500 11px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .15em; text-indent: .15em; text-transform: uppercase; color: #fff; text-shadow: 0 0 6px rgba(255,255,255,.6), 0 0 16px rgba(226,235,255,.6), 0 0 30px rgba(200,216,255,.4); } .mb-now span { display: block; animation: mbSoft .5s ease both; } @keyframes mbSoft { from { opacity: 0; } }
.mb.on:not(.v-map) .ag { opacity: 0; pointer-events: none; transition: opacity .5s ease; } .mb.on.v-map .ag { transition-delay: .1s; }
.mb-room { position: relative; min-height: 0; border-radius: 28px; display: flex; align-items: flex-end; padding: 18px 20px; }
.mb-map { grid-column: 1 / -1; }
.mb-room::before { content: ""; position: absolute; inset: 0; border-radius: inherit; opacity: 0; transition: opacity .4s ease;
  background: radial-gradient(90% 70% at 0% 0%, rgba(218,183,104,.20), transparent 60%), linear-gradient(170deg, rgba(10,13,28,.97), rgba(5,8,20,.97)); }
.mb-map::before { box-shadow: -16px 20px 46px rgba(249,115,22,.16), 16px 24px 52px rgba(125,211,252,.13), 0 38px 84px rgba(96,165,250,.14); }
.mb-room:not(.mb-map)::before { background: radial-gradient(90% 90% at 0% 0%, rgba(218,183,104,.12), transparent 60%), linear-gradient(170deg, rgba(10,13,28,.97), rgba(5,8,20,.97)); }
.mb-edge { position: absolute; z-index: 2; inset: 0; border-radius: inherit; opacity: 0; pointer-events: none; transition: opacity .4s ease; -webkit-mask: conic-gradient(from -40deg, #fff var(--mb-draw), transparent calc(var(--mb-draw) + 24deg)); mask: conic-gradient(from -40deg, #fff var(--mb-draw), transparent calc(var(--mb-draw) + 24deg)); }
.mb-edge::after { content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1px;
  background: conic-gradient(from var(--mb-turn), rgba(255,255,255,.75), rgba(255,255,255,.12) 90deg, rgba(255,255,255,.08) 180deg, rgba(255,255,255,.40) 270deg, rgba(255,255,255,.75));
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
.mb-room h2 { position: relative; margin: 0; opacity: 0; font: 500 22px/1.15 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #fff; text-shadow: 0 2px 6px rgba(0,0,0,.8); transition: opacity .4s ease; }
.mb.on .mb-edge { opacity: 1; animation: mbDraw 2.6s cubic-bezier(.45,0,.25,1) var(--d) both; }
.mb.on .mb-edge::after { animation: mbTurn 14s linear infinite; }
.mb.on .mb-room::before { opacity: 1; transition: opacity 2s ease calc(var(--d) + 1.1s); }
.mb.on .mb-room h2 { opacity: 1; transition: opacity 1.4s ease calc(var(--d) + 1.9s); }
.mb input, .mb button { margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; } .mb button { cursor: pointer; -webkit-tap-highlight-color: transparent; }
.mb-map, .mb-today { padding: 0; }
.mb-today { grid-row: 3; } .mb-synergy, .mb-gift { grid-row: 4; }
.ag, .gd { position: absolute; inset: 0; border-radius: inherit; opacity: 0; transition: opacity .4s ease; } .gd { overflow: hidden; } .mb.on .ag, .mb.on .gd { opacity: 1; transition: opacity 1.4s ease calc(var(--d) + 1.2s); }
.ag-ball { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; } .ag canvas { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; } .ag canvas:active { cursor: grabbing; }
.ag-place { position: absolute; left: 0; right: 0; top: calc(100% + 46px + 2 * clamp(8px, 1.5dvh, 14px)); text-align: center; }
@keyframes mbHint { 0% { opacity: 0; transform: translateY(5px); } 14%, 88% { opacity: 1; transform: none; } 100% { opacity: 0; } }
.mb-box { opacity: 0; transition: opacity .4s; } .mb.on .mb-box { opacity: 1; transition: opacity 1.2s ease 1.2s; }
/* Global or America, at the bottom over the Map button: two words, no box, so it never looks like a second set of arrows. */
.mb-where { position: absolute; z-index: 3; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 56px + 16px + 34px + 12px); display: flex; width: 232px; height: 32px; margin-left: -116px; opacity: 0; transition: opacity .4s; } .mb.on .mb-where { opacity: 1; transition: opacity 1.2s ease 1.5s; } .mb.on.reading .mb-where { opacity: 0; pointer-events: none; transition: opacity .4s ease; }
.mb .mb-where button { position: relative; flex: 1; font: 500 11px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .15em; text-indent: .15em; text-transform: uppercase; color: #7F8CA4; transition: color .4s, text-shadow .4s; } .mb-where button::before { content: ""; position: absolute; inset: -6px 0; } .mb-where button + button::after { content: ""; position: absolute; left: 0; top: 9px; bottom: 9px; width: 1px; background: rgba(203,213,225,.22); } .mb .mb-where button[aria-pressed="true"] { color: #F6E6BE; text-shadow: 0 0 14px rgba(241,214,148,.65); }
/* At the bottom, where the thumb is, just over the buttons; it grows upward. */
.mb.v-map .mb-box { --over: 44px; }
.mb-box { position: absolute; z-index: 3; left: clamp(12px, 4vw, 16px); right: clamp(12px, 4vw, 16px); bottom: max(calc(env(safe-area-inset-bottom) + 56px + 16px + 34px + 20px + var(--over, 0px)), var(--lift, 0px) + 12px); min-height: 52px; border-radius: 18px; background: linear-gradient(180deg, rgba(150,172,230,.085), rgba(120,142,206,.03)); box-shadow: inset 0 0 0 1px rgba(203,213,235,.11), inset 0 1px 0 rgba(255,255,255,.07); transition: opacity .4s, box-shadow .5s ease, background-color .5s ease; }
.mb-box:focus-within { background-color: rgba(150,172,230,.05); box-shadow: inset 0 0 0 1px rgba(241,214,148,.42), 0 0 34px rgba(241,214,148,.07); }
.mb .mb-box textarea { display: block; box-sizing: border-box; resize: none; overflow: hidden; border: 0; margin: 0; background: none; width: 100%; height: 52px; padding: 12px 58px 12px 20px; outline: 0; font: 500 21px/28px var(--font-display), "Cormorant Garamond", Georgia, serif; color: #fff; caret-color: #F1D694; user-select: text; -webkit-user-select: text; }
.mb-box i { position: absolute; left: 20px; right: 56px; top: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; font: italic 500 21px/28px var(--font-display), "Cormorant Garamond", Georgia, serif; color: #A9B5CB; animation: mbHint 3.8s ease both; } .mb-box textarea:focus + i { color: #6B7890; }
.mb .mb-box .mb-ask { position: absolute; right: 4px; bottom: 4px; display: grid; place-items: center; width: 44px; height: 44px; color: #A9B5CB; transition: color .4s; } .mb-ask::before { content: ""; position: absolute; inset: 5px; border-radius: 50%; background: rgba(203,213,235,.07); box-shadow: inset 0 0 0 1px rgba(203,213,235,.14); transition: background .4s, box-shadow .4s; } .mb-ask svg { position: relative; width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.mb .mb-box:focus-within .mb-ask, .mb .mb-box .mb-ask:active { color: #F6E6BE; } .mb-box:focus-within .mb-ask::before { background: rgba(241,214,148,.12); box-shadow: inset 0 0 0 1px rgba(241,214,148,.45); }
@media (max-width: 389px) { .mb-box i, .mb .mb-box textarea { font-size: 19px; } }
.ag-place b, .ag-place span { display: block; animation: mbUp .7s ease both; } .ag-place b { font: 500 27px/1.15 var(--font-display), Georgia, serif; color: #fff; } .ag-place span { margin-top: 4px; font-size: 13.5px; color: #C9D3E4; white-space: nowrap; animation-delay: .15s; }
@keyframes mbUp { from { opacity: 0; transform: translateY(8px); } }
/* Synergy: the same container, barely there, holding two lights and what they know about the other person. */
.mb.v-synergy .mb-map::before { opacity: 0; transition: opacity .7s ease; }
.mb .mb-map { transition: background .7s ease, opacity .7s ease; } .mb.on.v-synergy .mb-map { background: linear-gradient(180deg, rgba(150,172,230,.055), rgba(150,172,230,.02)); }
.sy { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; opacity: 0; pointer-events: none; transition: opacity .4s ease; } .mb.on.v-synergy .sy { opacity: 1; transition: opacity 1.4s ease .3s; } .sy canvas { display: block; width: 100%; height: 100%; }
.sy-in { display: grid; grid-template-columns: 1.25fr 1fr 1.1fr; height: 46px; } .sy-in label { position: relative; min-width: 0; transition: opacity .4s; } .sy-in label.wait { opacity: .5; }
.mb .sy-in input { width: 100%; height: 42px; outline: 0; text-align: center; text-overflow: ellipsis; font: 500 21px/42px var(--font-display), "Cormorant Garamond", Georgia, serif; font-variant-numeric: lining-nums; color: #fff; caret-color: #F1D694; user-select: text; -webkit-user-select: text; } .mb .sy-in input::placeholder { color: #A9B5CB; opacity: 1; }
.sy-in i { position: absolute; left: 50%; bottom: 0; width: 44px; height: 1.5px; margin-left: -22px; border-radius: 2px; background: rgba(203,213,225,.2); transition: background .6s, box-shadow .6s, width .6s, margin .6s; } .sy-in .on i { width: 64px; margin-left: -32px; background: #F1D694; box-shadow: 0 0 10px rgba(241,214,148,.75); }
.sy-ask { position: relative; animation: mbSoft .7s ease both; } .mb-bonds { display: flex; width: min(384px, 100%); height: 34px; margin: clamp(10px, 1.7dvh, 16px) auto 0; border: 1px solid rgba(203,213,225,.2); border-radius: 9px; }
.mb .mb-bonds button { position: relative; flex: 1; height: 100%; font: 500 10.5px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .1em; text-indent: .1em; text-transform: uppercase; color: #A9B5CB; transition: color .4s, text-shadow .4s; } .mb-bonds button::before { content: ""; position: absolute; inset: -6px 0; } .mb .mb-bonds button + button { border-left: 1px solid rgba(203,213,225,.2); } .mb .mb-bonds button[aria-pressed="true"] { color: #F6E3B4; text-shadow: 0 0 8px rgba(241,214,148,.6), 0 0 22px rgba(241,214,148,.4); }
.mb-bond .mb-match { position: static; margin-top: clamp(9px, 1.7dvh, 16px); } @media (max-width: 389px) { .mb .sy-in input { font-size: 18.5px; } .mb .mb-bonds button { font-size: 9.5px; letter-spacing: .06em; } }
/* The globe with no container: it floats in the sky, a little larger, edge to edge. */
.mb .mb-edge { transition: opacity .7s ease; } .mb.open.v-map .mb-edge, .mb.open.v-map .mb-map::before { opacity: 0; transition: opacity .7s ease; }
.mb.open .ag-ball { inset: -40px calc(-1 * clamp(12px, 4vw, 16px)); border-radius: 0; }
/* Best Day and Personalize have no container: only the sky and two words. */
.mb-soon { position: absolute; inset: 0; pointer-events: none; animation: mbSoft 1s ease both; } .mb-need { position: absolute; left: 24px; right: 24px; bottom: calc(env(safe-area-inset-bottom) + 56px + 16px + 34px + 34px); margin: 0; text-align: center; font: 500 20px/1.35 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #E6EBF5; animation: mbSoft 1s ease both; } .mb-need a { color: #F1D694; text-decoration: underline; text-underline-offset: 4px; }
.sy-note { display: block; min-height: 20px; margin-top: 4px; text-align: center; font-size: 13.5px; line-height: 20px; color: #E8CF92; } .mb .sy-ask button:disabled { opacity: .5; }
.mb .mb-room { transition: opacity .7s ease; } .mb .mb-room.mb-map { transition: background .7s ease, opacity .7s ease; } .mb.v-you .mb-room, .mb.v-day .mb-room { opacity: 0; pointer-events: none; }
@keyframes mbDraw { from { --mb-draw: -24deg; } to { --mb-draw: 360deg; } }
@keyframes mbTurn { to { --mb-turn: 360deg; } }
@media (prefers-reduced-motion: reduce) { .mb .mb-edge { animation: none !important; -webkit-mask: none; mask: none; } .mb .mb-edge::after { animation: none !important; } .mb .mb-room::before, .mb .mb-room h2 { transition: none !important; } }
`;
