"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * ASTRO FRIENDS — the page behind the Friends button. ChartScenes.tsx places it and fades it in.
 *
 *   Charts you can open   the reader's own, then every friend who gave them a link and a code. "Enter code" adds one.
 *   Can open yours        who has used theirs. Press and hold someone to choose what they see, or to remove them.
 *
 * Opening this page is what puts the reader's chart on the server (app/api/friends), with a link and a code to share.
 */

const GLOW: Record<string, string> = { Sun: "#FFBE5A", Moon: "#BECDF0", Mercury: "#BEB9BE", Venus: "#F0CDA0", Mars: "#EB7850", Jupiter: "#F1D694", Saturn: "#ECD0A0" };
/** A person, as the planet that rules their chart. */
export const Planet = ({ of, className = "" }: { of: string; className?: string }) => {
  const n = of in GLOW ? of : "Sun";
  return <span className={`pic2 ${className}`} style={{ "--h": GLOW[n] } as React.CSSProperties}><img src={`/reading/${n}.webp`} alt="" draggable={false} /></span>;
};

/** Four boxes for a four-number code. */
export function Code({ value, onChange, state = "", auto }: { value: string; onChange: (v: string) => void; state?: "" | "ok" | "no"; auto?: boolean }) {
  const [on, setOn] = useState(false);
  return (
    <div className={`code ${state}`}>
      {[0, 1, 2, 3].map((i) => <i key={i} className={on && i === Math.min(3, value.length) ? "at" : ""}>{value[i] ?? ""}</i>)}
      <input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))} onFocus={() => setOn(true)} onBlur={() => setOn(false)} autoFocus={auto} disabled={state === "ok"} inputMode="numeric" autoComplete="off" maxLength={4} aria-label="Four number code" />
    </div>
  );
}

/** Shared with the page a friend's link opens (FriendDoor.tsx). */
export const FriendStyles = () => (
  <style jsx global>{`
    .af button, .af input { appearance: none; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; font: inherit; color: inherit; } .af button { cursor: pointer; } .af p, .af h2 { margin: 0; }
    .af { --d: var(--font-display), "Cormorant Garamond", Georgia, serif; --caps: var(--font-caps), Cinzel, Georgia, serif; --ui: var(--font-sans, ui-sans-serif, system-ui, -apple-system, sans-serif); font: 400 14px/1.45 var(--ui); color: #E2E8F0; font-variant-numeric: lining-nums; -webkit-tap-highlight-color: transparent; }
    .af *, .af *::before { box-sizing: border-box; font-variant-numeric: lining-nums !important; }
    .af button:focus-visible { outline: 1.5px solid #F1D694; outline-offset: 3px; border-radius: 10px; }
    .af h2 { font: 500 40px/44px var(--d); text-align: center; color: #fff; }
    .af .pic2 { display: grid; place-items: center; width: 70px; height: 70px; border: 1px solid rgba(203,213,225,.2); border-radius: 18px; background: radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--h, transparent) 24%, transparent), transparent 72%); transition: transform .45s cubic-bezier(.3,0,.2,1), border-color .3s; }
    .af .pic2 img { width: 94%; height: 94%; max-width: none; filter: drop-shadow(0 0 9px var(--h)); pointer-events: none; -webkit-user-drag: none; }
    .af .code { position: relative; display: flex; justify-content: center; gap: 10px; } .af .code i { display: grid; place-items: center; width: 56px; height: 64px; border: 1px solid rgba(203,213,225,.24); border-radius: 11px; font: normal 500 27px/1 var(--d); color: #fff; transition: border-color .3s, box-shadow .3s; }
    .af .code .at { border-color: rgba(255,255,255,.75); box-shadow: 0 0 14px rgba(226,235,255,.25); } .af .code.ok i { border-color: rgba(241,214,148,.8); color: #F1D694; } .af .code input { position: absolute; inset: 0; width: 100%; opacity: 0; font-size: 16px; cursor: text; }
    .af .code.no { animation: afNo .45s; } @keyframes afNo { 25% { transform: translateX(-7px); } 50% { transform: translateX(6px); } 75% { transform: translateX(-3px); } }
    .af .btn { display: grid; place-items: center; width: 286px; height: 46px; margin: 0 auto; border: 1px solid rgba(203,213,225,.26); border-radius: 12px; font: 500 12px/1 var(--caps); letter-spacing: .15em; text-indent: .15em; text-transform: uppercase; color: #fff; transition: opacity .3s; } .af .btn:disabled { opacity: .35; cursor: default; }
    .af .soft { animation: afIn .7s; } @keyframes afIn { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .af *, .af *::before { animation: none !important; transition: none !important; } }
  `}</style>
);

interface Open { link: string; name: string; planet: string }
interface Person { id: string; name: string; planet: string; level: "Friend" | "Reader"; link: string | null }
interface Page { me: { link: string; code: string; name: string | null } | null; open: Open[]; theirs: Person[] }
type Card = { kind: "add" } | { kind: "me" } | { kind: "friend"; who: Open } | { kind: "person"; who: Person };

const LEVELS = [["Friend", "Placements, wheel and birthday"], ["Reader", "All of that, plus birth time and place"]] as const;
/** The private part of a friend's link, from whatever was pasted. */
const linkIn = (t: string) => /\/friend\/([A-Za-z0-9_-]{12})(?![A-Za-z0-9_-])/.exec(t)?.[1] ?? /^\s*([A-Za-z0-9_-]{12})\s*$/.exec(t)?.[1] ?? null;

interface Props {
  /** On screen now. */
  open: boolean;
  chart: { planets: unknown; asc: number | null; mc: number | null; birth?: unknown; points?: unknown };
  onYou: () => void;
  onOpen?: (link: string) => void;
  /** The Chart tab is showing, so the link is fetched ahead: phones only open their share menu straight from a tap. */
  onScreen: boolean;
  /** Filled with what the share button does, on any part of the Chart page. */
  share: { current: () => void };
  /** Words to show over the buttons for a few seconds, when this page isn't open. */
  onTell: (words: ReactNode) => void;
}

export default function AstroFriends({ open, chart, onYou, onOpen, onScreen, share: shareRef, onTell }: Props) {
  const [page, setPage] = useState<Page | null>(null), [trouble, setTrouble] = useState<"" | "sign in" | "later">("");
  const [card, setCard] = useState<Card | null>(null), [up, setUp] = useState(false), [note, setNote] = useState<ReactNode>(null), [busy, setBusy] = useState(false);
  const [name, setName] = useState(""), [code, setCode] = useState(""), [link, setLink] = useState(""), [wrong, setWrong] = useState("");
  const latest = useRef(chart); latest.current = chart;
  const cardEl = useRef<HTMLElement>(null), hush = useRef(0);
  const here = useRef(open); here.current = open;
  const say = useCallback((t: ReactNode) => { window.clearTimeout(hush.current); const put = here.current ? setNote : onTell; onTell(null); setNote(null); put(t); hush.current = window.setTimeout(() => { setNote(null); onTell(null); }, 7000); }, [onTell]);

  const send = useCallback(async (body: object) => {
    const r = await fetch("/api/friends", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    // Signed out, the app's sign-in guard answers before this page's own code does
    if (r.status === 401 || r.status === 404 || r.redirected || !r.headers.get("content-type")?.includes("json")) { setTrouble("sign in"); return null; }
    if (!r.ok) throw new Error(String(r.status));
    const now = (await r.json()) as Page;
    setPage(now); setTrouble("");
    return now;
  }, []);
  const load = useCallback(() => { send({ do: "open", chart: latest.current }).catch(() => setTrouble("later")); }, [send]);
  useEffect(() => { if (open) load(); }, [open, load]);
  useEffect(() => { if (!onScreen) { setUp(false); onTell(null); } }, [onScreen, onTell]);
  // Only asks whether there is a link already. Nothing of theirs is saved until they share or open Friends.
  const asked = useRef(false);
  useEffect(() => {
    if (!onScreen || asked.current) return;
    asked.current = true;
    fetch("/api/friends").then(async (r) => { if (r.ok && !r.redirected) { const now = (await r.json()) as Page; if (now.me) setPage((p) => p ?? now); } }).catch(() => {});
  }, [onScreen]);
  useEffect(() => () => window.clearTimeout(hush.current), []);

  /* The card stays above the keyboard */
  useEffect(() => {
    const v = window.visualViewport;
    if (!up || !v) return;
    const lift = () => { if (cardEl.current) cardEl.current.style.setProperty("--lift", `${Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop))}px`); };
    lift(); v.addEventListener("resize", lift); v.addEventListener("scroll", lift);
    return () => { v.removeEventListener("resize", lift); v.removeEventListener("scroll", lift); };
  }, [up]);

  const show = (c: Card) => { setWrong(""); setLink(""); setName(page?.me?.name ?? ""); setCode(c.kind === "me" ? page?.me?.code ?? "" : ""); setCard(c); setUp(true); };
  const close = () => { (document.activeElement as HTMLElement | null)?.blur?.(); setUp(false); };
  /** Runs one change; keeps the card open and says so if it didn't go through. */
  const act = async (body: object, done?: () => void) => {
    if (busy) return;
    setBusy(true); setWrong("");
    try { if (await send(body)) done?.(); } catch { setWrong("That didn’t save. Try again."); } finally { setBusy(false); }
  };

  const sharing = useRef(false);
  const share = async () => {
    if (sharing.current) return;
    sharing.current = true;
    setNote(null); onTell(null);
    try {
      let me = page?.me;
      if (me) void send({ do: "open", chart: latest.current }).catch(() => {}); // so friends get the chart as it is now
      else me = (await send({ do: "open", chart: latest.current }))?.me;
      if (!me) { say(<a href="/sign-in?redirect_url=/">Sign in to share your chart</a>); return; }
      if (!me.name) { setWrong(""); setName(""); setCode(me.code); setCard({ kind: "me" }); setUp(true); return; }
      const url = `${window.location.origin}/friend/${me.link}`;
      // One piece of text, so no app drops the link or the code on the way
      const words = `Here’s my birth chart on AstroPro XL. My code is ${me.code}.\n${url}#${me.code}`; // the # part fills in the code, and browsers never send it to a server
      try {
        if (navigator.share) { await navigator.share({ title: `${me.name}’s birth chart`, text: words }); }
        else { await navigator.clipboard.writeText(words); say("Copied, with your link and code."); }
      } catch (e) {
        const n = (e as DOMException)?.name;
        if (n === "NotAllowedError") say("Your message is ready. Tap share again.");
        else if (n !== "AbortError") say(url.replace(/^https?:\/\//, ""));
      }
    } catch { say("Couldn’t get your link. Try again."); } finally { sharing.current = false; }
  };
  shareRef.current = () => void share();
  const add = async () => {
    const l = linkIn(link);
    if (!l) { setWrong("There isn’t a friend’s link in that."); return; }
    if (busy) return;
    setBusy(true); setWrong("");
    try {
      const r = await fetch("/api/friends/chart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link: l, code }) });
      const d = (await r.json()) as { error?: string };
      if (r.ok) { close(); load(); onOpen?.(l); } else { setWrong(d.error ?? "Couldn’t open this right now."); if (r.status === 403) setCode(""); }
    } catch { setWrong("Couldn’t open this right now."); } finally { setBusy(false); }
  };

  /* A tap opens; press and hold edits */
  const hold = useRef({ timer: 0, held: false, x: 0, y: 0 });
  const press = (tap: () => void, long?: () => void) => {
    const end = (e: React.PointerEvent) => { window.clearTimeout(hold.current.timer); e.currentTarget.classList.remove("dn"); if (e.type === "pointerup") window.setTimeout(() => { hold.current.held = false; }, 350); };
    return {
      onPointerDown: (e: React.PointerEvent) => { const h = hold.current, el = e.currentTarget; h.held = false; h.x = e.clientX; h.y = e.clientY; el.classList.add("dn"); if (long) h.timer = window.setTimeout(() => { h.held = true; el.classList.remove("dn"); navigator.vibrate?.(10); long(); }, 480); },
      onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 9) end(e); },
      onPointerUp: end, onPointerCancel: end, onPointerLeave: end,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      onClick: () => { if (hold.current.held) hold.current.held = false; else tap(); },
    };
  };
  /** Lifting the finger after a hold can land as a tap on the card that just opened; that one doesn't count. */
  const lifting = (e: React.MouseEvent) => { if (hold.current.held) { hold.current.held = false; e.stopPropagation(); e.preventDefault(); } };
  const tile = (key: string, planet: string, label: string, handlers: ReturnType<typeof press>, level?: string) => (
    <button type="button" key={key} {...handlers}><Planet of={planet} /><span className="nm2">{label}</span>{level && <small className={level === "Reader" ? "rd" : ""}>{level}</small>}</button>
  );
  const asc = chart.asc, mine = asc === null ? "Sun" : ["Mars", "Venus", "Mercury", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Saturn", "Jupiter"][Math.floor(asc / 30)];
  const me = page?.me, who = card?.kind === "friend" || card?.kind === "person" ? card.who : null;
  const person = card?.kind === "person" ? page?.theirs.find((p) => p.id === card.who.id) ?? card.who : null;
  const top = (title: ReactNode, pic?: string) => <div className="who2">{pic && <Planet of={pic} />}<h3>{title}</h3><button type="button" onClick={close}>{card?.kind === "add" || card?.kind === "me" ? "Close" : "Done"}</button></div>;

  return (
    <>
      <FriendStyles />
      <style jsx global>{`
        .af.friends { display: flex; flex-direction: column; } .af .beta { margin-top: 5px; text-align: center; font-size: 12.5px; line-height: 18px; color: #A9B6CB; }
        .af .roll { flex: 1; min-height: 0; margin-top: 8px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; scrollbar-width: none; padding-bottom: 14px; -webkit-mask-image: linear-gradient(transparent, #000 12px, #000 calc(100% - 22px), transparent); mask-image: linear-gradient(transparent, #000 12px, #000 calc(100% - 22px), transparent); } .af .roll::-webkit-scrollbar { display: none; }
        .af .hd { display: flex; justify-content: space-between; align-items: center; padding: 22px 40px 16px; font-size: 12px; color: #8290A8; } .af .roll .hd + .tiles + .hd { padding-top: 30px; } .af .cap { font: 500 11.5px/1.4 var(--caps); letter-spacing: .18em; text-transform: uppercase; color: #F1D694; }
        .af .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px 0; padding: 0 24px; } .af .tiles > button { display: grid; justify-items: center; align-content: start; font: 400 12px/1.45 var(--ui) !important; color: #D6DEEA; touch-action: manipulation; animation: afIn .7s; } .af .dn .pic2 { transform: scale(.9); }
        .af .nm2 { max-width: 92px; margin-top: 8px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .af small { margin-top: 1px; font-size: 11px; line-height: 15px; color: #8290A8; } .af small.rd { color: #F1D694; }
        .af .plus .pic2 { border-style: dashed; font: 300 30px/1 var(--ui); color: #A9B6CB; }
        .af .line { min-height: 42px; padding: 0 34px 6px; display: grid; place-items: center; text-align: center; font-size: 12.5px; color: #A9B6CB; } .af .line u { color: #F1D694; text-underline-offset: 4px; }
        .af .mine2 { display: flex; justify-content: center; align-items: center; gap: 12px; height: 34px; } .af .mine2 .cap { font-size: 10px; color: #94A3B8; } .af .mine2 b { font: 500 20px/1 var(--d); letter-spacing: .28em; color: #D6DEEA; } .af .mine2 button { padding: 10px 8px; margin-left: -8px; font: 400 12px/1.2 var(--ui); color: #94A3B8; }
        .af-back { position: absolute; inset: 0; z-index: 11; }
        .af.card2 { position: absolute; z-index: 12; left: 50%; bottom: 0; width: min(440px, 100%); padding: 24px 28px calc(${56 + 26}px + env(safe-area-inset-bottom)); border: 1px solid rgba(203,213,225,.2); border-bottom: 0; border-radius: 28px 28px 0 0; background: linear-gradient(180deg, #0c1230, #060a1c); transform: translate(-50%, 104%); visibility: hidden; transition: transform .5s cubic-bezier(.22,1,.36,1), visibility 0s .5s; }
        .af.card2.up { transform: translate(-50%, calc(-1 * max(0px, var(--lift, 0px) - 56px))); visibility: visible; transition: transform .5s cubic-bezier(.22,1,.36,1); }
        .af .who2 { display: flex; align-items: center; gap: 14px; min-height: 52px; } .af .who2 .pic2 { width: 52px; height: 52px; border-radius: 14px; } .af h3 { flex: 1; min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 500 28px/34px var(--d); color: #fff; } .af .who2 button { padding: 12px; margin: -12px; font: 400 13px/1.3 var(--ui); color: #D3DBE8; }
        .af .lv { display: flex; align-items: center; gap: 16px; width: 100%; padding: 14px 0 !important; text-align: left; border-bottom: 1px solid rgba(203,213,225,.1) !important; } .af .lv b { display: block; font: 500 23px/27px var(--d); color: #E2E8F0; } .af .lv span span { display: block; font: 400 13px/19px var(--ui); color: #A9B6CB; } .af .lv i { flex: none; width: 18px; height: 18px; border: 1px solid rgba(203,213,225,.45); border-radius: 50%; transition: .3s; } .af .lv[aria-pressed="true"] i { border: 5px solid #F1D694; background: #050816; }
        .af .fine { margin-top: 14px; font-size: 12.5px; color: #8290A8; } .af .rm { display: block; margin: 16px auto 0; padding: 10px 18px; font: 400 13.5px/1.3 var(--ui); color: #F8A5A5; }
        .af .put { display: block; width: 100%; height: 46px; margin: 8px 0 18px !important; padding: 0 14px !important; border: 1px solid rgba(203,213,225,.24) !important; border-radius: 11px !important; font: 400 16px/1.2 var(--ui) !important; color: #fff !important; user-select: text; -webkit-user-select: text; } .af .put::placeholder { color: #6F7D96; } .af .put:focus { outline: none; border-color: rgba(255,255,255,.65) !important; }
        .af .card2 .cap, .af.card2 .cap { display: block; margin-top: 18px; } .af.card2 .code { margin-top: 10px; } .af .oops { min-height: 34px; display: grid; place-items: center; text-align: center; font-size: 13px; color: #F8C8A5; }
      `}</style>
      <section className="af friends" aria-label="Astro Friends" inert>
        <h2>Astro Friends</h2>
        <p className="beta">In Beta. It may not all work yet, but feel free to try it.</p>
        <div className="roll">
          <div className="hd"><span className="cap">Charts you can open</span></div>
          <div className="tiles">
            {tile("you", mine, "You", press(onYou))}
            {page?.open.map((o) => tile(o.link, o.planet, o.name, press(() => onOpen?.(o.link), () => show({ kind: "friend", who: o }))))}
            {me && <button type="button" className="plus" {...press(() => show({ kind: "add" }))}><span className="pic2">+</span><span className="nm2">Enter code</span></button>}
          </div>
          {me && <>
            <div className="hd"><span className="cap">Can open yours</span>{page.theirs.length > 0 && <span>Hold to edit</span>}</div>
            <div className="tiles">
              {page.theirs.map((p) => tile(p.id, p.planet, p.name, press(() => { if (p.link) onOpen?.(p.link); else say(`Press and hold to edit ${p.name}.`); }, () => show({ kind: "person", who: p })), p.level))}
              <button type="button" className="plus" {...press(() => void share())}><span className="pic2">+</span><span className="nm2">Invite</span></button>
            </div>
          </>}
        </div>
        <div className="line" aria-live="polite">
          {trouble === "sign in" ? <a href="/sign-in?redirect_url=/"><u>Sign in to use Astro Friends</u></a>
            : trouble === "later" ? <button type="button" onClick={load}><u>Couldn’t load your friends. Try again</u></button>
            : note && <span className="soft">{note}</span>}
        </div>
        {me && <div className="mine2 soft"><span className="cap">Your code</span><b>{me.code}</b><button type="button" onClick={() => show({ kind: "me" })}>Change</button></div>}
      </section>
      {up && <div className="af-back" onClickCapture={lifting} onClick={close} />}
      <section className={`af card2${up ? " up" : ""}`} ref={cardEl} onClickCapture={lifting} inert={!up} aria-label="Astro Friends options">
        {card?.kind === "add" && <form onSubmit={(e) => { e.preventDefault(); void add(); }}>
          {top("Open a friend’s chart")}
          <label><span className="cap">Their message</span><input className="put" value={link} onChange={(e) => { const t = e.target.value, c = /code is (\d{4})(?!\d)/i.exec(t) ?? /#(\d{4})(?!\d)/.exec(t); setLink(t); if (c && linkIn(t)) setCode(c[1]); }} placeholder="Paste their message or link" autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
          <span className="cap" style={{ marginTop: 0 }}>Their code</span><Code value={code} onChange={setCode} />
          <p className="oops" aria-live="polite">{wrong}</p>
          <button type="submit" className="btn" disabled={busy || code.length < 4 || !link.trim()}>Open chart</button>
        </form>}
        {card?.kind === "me" && <form onSubmit={(e) => { e.preventDefault(); void act({ do: "me", name, code }, () => { close(); say("Saved. Tap share to send your link."); }); }}>
          {top("What friends need")}
          <label><span className="cap">Your name</span><input className="put" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="What friends call you" autoComplete="off" /></label>
          <span className="cap" style={{ marginTop: 0 }}>Your code</span><Code value={code} onChange={setCode} />
          <p className="oops" aria-live="polite">{wrong || <span style={{ color: "#8290A8" }}>If you change it, friends already on your list stay.</span>}</p>
          <button type="submit" className="btn" disabled={busy || code.length < 4 || !name.trim()}>Save</button>
        </form>}
        {card?.kind === "friend" && who && <>
          {top(who.name, who.planet)}
          <p className="fine" style={{ fontSize: 13.5 }}>{who.name} let you open their chart.</p>
          <p className="oops" aria-live="polite">{wrong}</p>
          <button type="button" className="rm" style={{ marginTop: 0 }} onClick={() => void act({ do: "leave", link: card.who.link }, close)}>Remove from my list</button>
        </>}
        {person && <>
          {top(person.name, person.planet)}
          <span className="cap">What {person.name} can see</span>
          {LEVELS.map(([l, t]) => <button type="button" key={l} className="lv" aria-pressed={person.level === l} onClick={() => { if (person.level !== l) void act({ do: "level", id: person.id, level: l }); }}><i /><span><b>{l}</b><span>{t}</span></span></button>)}
          <p className="fine">Today’s Sky is never shared. If you remove someone, change your code too, or they could use it again.</p>
          {wrong && <p className="oops">{wrong}</p>}
          <button type="button" className="rm" onClick={() => void act({ do: "remove", id: person.id }, close)}>Remove {person.name}</button>
        </>}
      </section>
    </>
  );
}
