"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import PlanetMark from "./PlanetMark";
import { BONDS } from "./SynergyRoom";
import { MOOD } from "./SynergyMood";
import type { Who } from "@/lib/chart/people";
import { readTwo, type Bond, type Meeting, type Synergy } from "@/lib/chart/synergy";

const nth = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

/** The page that opens under the two suns. No container: it scrolls in the open sky, and the suns go up with it. */
export default function SynergyReading({ me, them, bond, name, open, onClose, onOver, onBond, onScroll }: { me: Who; them: Who | null; bond: Bond | null; name: string; open: boolean; onClose: () => void; onOver: () => void; onBond: (b: Bond) => void; onScroll: (y: number) => void }) {
  const [r, setR] = useState<(Synergy & { bond: Bond; name: string; key: string }) | null>(null), box = useRef<HTMLDivElement | null>(null), range = useRef<HTMLDivElement | null>(null);
  const was = useRef(false); useEffect(() => { if (!open) was.current = false; }, [open]);
  // The line draws itself when they get down to it, not before.
  useEffect(() => { const el = range.current; if (!el || !r) return; const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add("seen"); o.disconnect(); } }, { threshold: .7 }); o.observe(el); return () => o.disconnect(); }, [r]);
  useEffect(() => { if (!open || !them || !bond) return; box.current?.scrollTo({ top: 0, behavior: was.current ? "smooth" : "auto" }); was.current = true; setR({ ...readTwo(me, them, bond), bond, name, key: them.key }); }, [open, me, them, bond, name]);
  const title = (m: Meeting) => <h3><span>Your {m.mineSign} {m.mine}, their {m.theirSign} {m.theirs}</span><i>{m.kind}</i></h3>;
  return (
    <section className={`sr${open && r ? " open" : ""}`} style={r ? { "--ml": MOOD[r.bond].l } as CSSProperties : undefined} aria-hidden={!open} inert={!open} aria-label="Your synergy" data-no-swipe>
      <div className="sr-in" ref={box} onScroll={(e) => onScroll(e.currentTarget.scrollTop)}>
        {r && <article key={`${r.key}${r.bond}`}>
          <header><h2>{r.name ? `You and ${r.name}` : "The two of you"}</h2><p className="sr-s">{r.suns[0]} and {r.suns[1]}<span>{r.verdict}</span></p></header>
          {r.lands.length > 0 && <div className="sr-h">{r.lands.map((l) => <div key={l.planet}><img src={`/reading/${l.planet}.webp`} alt="" draggable={false} /><b>Their {l.planet}</b><i>in your {nth(l.house)} house</i><p>{l.says}</p></div>)}</div>}
          <h4>The two of you as one</h4>{r.one.map(([w, t]) => <p key={w}><b>{w}:</b> {t}</p>)}<p><b>Worth it?</b> {r.worth}</p>
          {r.easy.length > 0 && <><h4>What comes easy</h4>{r.easy.map((m) => <div key={m.mine + m.theirs}>{title(m)}<p>{m.says}</p><p className="sr-tip">{m.helps}</p></div>)}</>}
          {r.clash.length > 0 && <><h4>Where you clash</h4>{r.clash.map((m) => <div key={m.mine + m.theirs}>{title(m)}<p>{m.says}</p><p className="sr-tip">{m.helps}</p></div>)}</>}
          <h4>How to navigate {r.name || "them"}</h4>{r.how.map((h) => <div key={h.when}><h3>{h.when}</h3><p>{h.says}</p></div>)}
          <h4>Life together</h4>{r.parts.map((x) => <div key={x.name}><h3><span>{x.name}</span><i className={x.word.toLowerCase()}>{x.word}</i></h3><p>{x.says}</p>{x.tip && <p className="sr-tip">{x.tip}</p>}</div>)}
          <h4>The astrology</h4>
          <h3>Your closest ties</h3><ul className="sr-ties">{r.ties.map((t) => <li key={t.a + t.b}><PlanetMark planet={t.a} /><span>Your {t.a} {t.kind} their {t.b}</span><PlanetMark planet={t.b} /><i>{t.off.toFixed(1)}°</i></li>)}</ul>
          <h3>Your chart together</h3><p>{r.oneSigns}. This is the composite, the point halfway between each of your planets.</p>
          <h4>Your range</h4>
          <div className="sr-r" ref={range} role="img" aria-label={`On a bad day ${r.range.low} percent, naturally ${r.range.natural} percent, with our advice ${r.range.high} percent`}>
            <div className="sr-n">{([["On a bad day", r.range.low], ["Naturally", r.range.natural], ["With our advice", r.range.high]] as const).map(([w, n]) => <span key={w}><b>{n}<i>%</i></b>{w}</span>)}</div>
            <div className="sr-l" style={{ "--a": `${r.range.low}%`, "--b": `${r.range.natural}%`, "--c": `${r.range.high}%` } as CSSProperties}><i /><i /><i /></div>
          </div>
          <h4>Keep this one</h4><p className="sr-keep">{r.keep}</p>
          {r.moonWaits && <p className="sr-note">Their Moon changed signs that day. Add their birth time to see how they handle their feelings.</p>}
          <button type="button" className="sr-again" onClick={onOver}>Someone else</button>
        </article>}
      </div>
      {/* The same two people, as something else to each other. */}
      <div className="mb-bonds sr-b" role="group" aria-label="See it as">{BONDS.map((b) => <button key={b} type="button" style={{ "--ml": MOOD[b].l } as CSSProperties} aria-pressed={bond === b} onClick={() => onBond(b)}>{b}</button>)}</div>
      <button type="button" className="mr-x sr-x" aria-label="Close" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg></button>
    </section>
  );
}

export const synergyReadingCss = `
/* Synergy has no container: two suns in open sky, edge to edge. */
.mb .mb-edge { transition: opacity .7s ease; } .mb.v-synergy .mb-edge { opacity: 0 !important; } .mb.on.v-synergy .mb-map { background: none; }
/* Shorter phones: the suns give up a little room so everything under them fits. */
.mb.v-synergy { grid-template-rows: 58px minmax(0, min(408px, 92vw, 100dvh - 512px)) 46px 60px; }
.mb .sy { inset: -34px calc(-1 * clamp(12px, 4vw, 16px)); border-radius: 0; overflow: visible; } .mb .sy canvas { transform-origin: 50% 0; translate: 0 calc(-1px * var(--sc, 0)); transition: transform 1.1s cubic-bezier(.3,.75,.25,1), opacity .5s; -webkit-mask: radial-gradient(closest-side, #000 72%, transparent); mask: radial-gradient(closest-side, #000 72%, transparent); }
.mb.pair .sy canvas { transform: translateY(8px) scale(.6); }
.sy-ask { transition: opacity .5s ease; } .mb.pair .sy-ask, .mb.pair .mb-go { opacity: 0; pointer-events: none; transition: opacity .4s ease; }
/* The question sits exactly where the Map's does, in the same hand; one row of answers under it. */
.sy-ask > div { animation: mbUp .8s ease both; } .sy-ask p { margin: 0; text-align: center; white-space: nowrap; font: 500 23px/46px var(--font-display), "Cormorant Garamond", Georgia, serif; color: #fff; text-shadow: 0 2px 8px rgba(0,0,0,.8); }
.sy-ask { min-width: 0; }
/* Their Astro Friends, the same planets as on the Friends page, in a row that swipes. */
.sy-row { margin: 6px calc(-1 * clamp(12px, 4vw, 16px)) 0; overflow-x: auto; overscroll-behavior-x: contain; touch-action: pan-x; scrollbar-width: none; -webkit-mask: linear-gradient(90deg, transparent, #000 26px calc(100% - 26px), transparent); mask: linear-gradient(90deg, transparent, #000 26px calc(100% - 26px), transparent); } .sy-row::-webkit-scrollbar { display: none; } .sy-row > div { display: flex; gap: 16px; width: max-content; margin: 0 auto; padding: 0 28px; }
.af .pic2 { box-sizing: border-box; display: grid; place-items: center; width: 66px; height: 66px; border: 1px solid rgba(203,213,225,.2); border-radius: 18px; background: radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--h, transparent) 24%, transparent), transparent 72%); transition: transform .45s cubic-bezier(.3,0,.2,1); } .af .pic2 img { width: 94%; height: 94%; max-width: none; filter: drop-shadow(0 0 9px var(--h)); pointer-events: none; -webkit-user-drag: none; }
.sy-row button:active .pic2 { transform: scale(.92); } .sy-row span:last-child { display: block; max-width: 66px; margin-top: 6px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: center; font: 400 12.5px/18px ui-sans-serif, system-ui, -apple-system, sans-serif; color: #D6DEEA; }
.mb.joining .sy-ask, .mb.joining .mb-go { opacity: 0; pointer-events: none; transition: opacity .7s ease; }
.mb .mb-bonds button { color: rgba(var(--ml), .82); } .mb .mb-bonds button[aria-pressed="true"] { color: rgb(var(--ml)); text-shadow: 0 0 14px rgba(var(--ml), .8); }
.sy-ask .mb-bonds { height: 44px; margin-top: 8px; border-radius: 12px; }
.sy-on { display: flex; justify-content: center; gap: 12px; margin-top: 8px; } .mb .sy-on button { height: 44px; padding: 0 16px; font: 500 11px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .15em; text-indent: .15em; text-transform: uppercase; color: #A9B5CB; } .mb .sy-on .go { color: #F6E6BE; animation: mbSoft .6s ease both; }
.sr { position: absolute; z-index: 3; left: 0; right: 0; top: calc(env(safe-area-inset-top) + clamp(4px, 2.6dvh, 26px) + 62px); bottom: calc(env(safe-area-inset-bottom) + 56px); opacity: 0; pointer-events: none; transition: opacity .4s ease; } .sr.open { opacity: 1; pointer-events: auto; transition: opacity 1s ease .45s; }
.sr .sr-b { position: absolute; left: clamp(12px, 4vw, 28px); right: clamp(12px, 4vw, 28px); bottom: 12px; width: auto; height: 40px; margin: 0; border-radius: 12px; } .mb .sr-b button[aria-pressed="false"] { color: #9AA7BE; }
.sr-in { height: calc(100% - 58px); box-sizing: border-box; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; padding: min(236px, 27dvh) clamp(22px, 6.4vw, 30px) 50px; -webkit-mask: linear-gradient(transparent, #000 26px calc(100% - 40px), transparent); mask: linear-gradient(transparent, #000 26px calc(100% - 40px), transparent); } .sr-in::-webkit-scrollbar { display: none; }
.sr header { text-align: center; } .sr h2 { margin: 0; font: 500 33px/1.1 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #fff; text-wrap: balance; } .sr-s { margin: 7px 0 0; font-size: 13px; line-height: 1.4; color: rgb(var(--ml)); } .sr-s span { color: #A9B5CB; } .sr-s span::before { content: "·"; margin: 0 8px; color: #7E8AA3; }
/* The range: three numbers, and where they sit on one line. The one they can reach is the one that's lit. */
.sr-r { margin: 24px auto 0; text-align: center; max-width: 360px; } .sr-n { display: grid; grid-template-columns: repeat(3, 1fr); } .sr-n span { font-size: 12.5px; line-height: 1.4; color: #A9B5CB; } .sr-n b { display: block; font: 500 34px/1.08 var(--font-display), "Cormorant Garamond", Georgia, serif; font-variant-numeric: lining-nums; color: #8F9CB4; } .sr-n i { margin-left: 1px; font-size: .58em; font-style: normal; } .sr-n span:nth-child(2) b { color: #E8EDF7; } .sr-n span:nth-child(3) { color: #E8EDF7; } .sr-n span:nth-child(3) b { color: rgb(var(--ml)); text-shadow: 0 0 20px rgba(var(--ml), .65); }
.sr-l { position: relative; height: 2px; margin: 18px 6px 0; border-radius: 2px; background: rgba(203,213,225,.14); } .sr-l::before { content: ""; position: absolute; inset: 0 auto 0 var(--a); width: calc(var(--c) - var(--a)); border-radius: 2px; background: linear-gradient(90deg, rgba(143,156,180,.6), rgb(var(--ml))); transform-origin: 0 50%; transform: scaleX(0); } .seen .sr-l::before { transform: none; transition: transform 1.6s cubic-bezier(.3,.7,.2,1) .2s; }
.sr-l i { position: absolute; top: -3px; width: 8px; height: 8px; margin-left: -4px; border-radius: 50%; opacity: 0; } .seen .sr-l i { opacity: 1; transition: opacity .6s ease var(--w, .2s); } .sr-l i:nth-child(1) { left: var(--a); background: #8F9CB4; --w: .2s; } .sr-l i:nth-child(2) { left: var(--b); background: #E8EDF7; --w: .8s; } .sr-l i:nth-child(3) { left: var(--c); background: rgb(var(--ml)); box-shadow: 0 0 14px 2px rgba(var(--ml), .7); --w: 1.4s; }
/* Where they land: their planets in the reader's houses, three across, like the range at the other end. */
.sr-h { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 10px; margin: 24px -8px 0; text-align: center; } .sr-h img { display: block; width: 58px; height: 58px; margin: 0 auto 9px; filter: drop-shadow(0 0 13px rgba(var(--ml), .5)); pointer-events: none; } .sr-h b { display: block; font: 500 18px/1.2 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #fff; white-space: nowrap; } .sr-h i { display: block; margin-top: 3px; font-size: 12px; font-style: normal; line-height: 1.4; color: rgb(var(--ml)); } .sr-h p { margin: 7px 0 0; font-size: 13.5px; line-height: 1.42; color: #D3DCEB; text-wrap: balance; }
.sr h4 { display: flex; align-items: center; gap: 14px; margin: 36px 0 0; font: 500 11.5px/1.4 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .16em; text-transform: uppercase; white-space: nowrap; color: rgb(var(--ml)); } .sr h4::before, .sr h4::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, transparent, rgba(var(--ml), .45)); } .sr h4::after { transform: scaleX(-1); }
/* One clean style all the way down, the same as the Map's answer: small gray labels, plain words, and what to do about it in the mood's own color. */
.sr h3 { display: flex; justify-content: space-between; gap: 14px; margin: 18px 0 0; font: 500 11px/1.5 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .13em; text-transform: uppercase; color: #A9B5CB; } .sr h3 i { flex: none; font-style: normal; color: #7E8AA3; } .sr h3 .great, .sr h3 .good { color: rgb(var(--ml)); } .sr h3 .quiet { color: #A9B5CB; } .sr h3 .hard { color: #fff; }
.sr article > p, .sr article > div:not([class]) p { margin: 4px 0 0; font-size: 15px; line-height: 1.5; color: #DCE3F0; text-wrap: pretty; } .sr article h4 + p { margin-top: 14px; } .sr article > p + p { margin-top: 11px; } .sr article p b { font-weight: 500; color: #fff; } .sr article > div:not([class]) .sr-tip { margin-top: 5px; color: rgb(var(--ml)); }
.sr-ties { margin: 8px 0 0; padding: 0; list-style: none; } .sr-ties li { display: grid; grid-template-columns: 18px auto 18px 1fr; align-items: center; gap: 9px; padding: 3.5px 0; font-size: 15px; line-height: 1.4; color: #DCE3F0; } .sr-ties .pm { width: 16px; height: 16px; margin: 0; color: rgb(var(--ml)); } .sr-ties i { text-align: right; font-size: 13px; font-style: normal; font-variant-numeric: tabular-nums; color: #8B98AF; }
.sr article .sr-keep { margin: 18px 0 0; text-align: center; font: italic 500 26px/1.28 var(--font-display), Georgia, serif; color: #fff; text-wrap: balance; } .sr article .sr-note { margin: 30px 0 0; text-align: center; font-size: 13.5px; line-height: 1.5; color: #A9B5CB; text-wrap: balance; }
.mb .sr-again { display: block; height: 44px; margin: 30px auto 0; padding: 0 20px; font: 500 11.5px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .15em; text-transform: uppercase; color: rgb(var(--ml)); } .mb .sr-x { top: -44px; right: 8px; }
.sr article > * { animation: mbUp .9s ease .5s both; }
@media (prefers-reduced-motion: reduce) { .mb .sy canvas { transition: none; } .sr article > * { animation: none; } }
`;
