"use client";

import { useEffect, useRef, useState } from "react";
import { aspectOf, linesFor, passing, type Angle, type Area } from "@/lib/chart/astromap";
import { ALSO, EASY, LIFE, LIVE, REACH, VISIT, inCity, moved, natal, opening, place, stop, type InCity } from "@/lib/chart/mapText";
import { cheatCode, type Move } from "@/lib/chart/mapCheat";
import { forceOf, partsOf, type Force, type Part } from "@/lib/chart/mapForce";
import { crossingsNear, crossSays, crossTitle, runs, type Cross } from "@/lib/chart/mapCross";
import PlanetMark from "./PlanetMark";

/**
 * WHAT THE MAP SAYS when it lands. Dark glass that rises over the page, short first; pull it up for the rest.
 * It starts with them: the sign that planet was in when they were born, then what this place does with it.
 * Pulled up: living there first, in plain words; the astrology behind it after. The words are in lib/chart/mapText.ts.
 * Pull the handle down, press the ×, or tap the globe away from a place, and it melts back into the sky.
 */
export interface Landing { planet: string; angle: Angle; name: string; lon: number; lat: number; miles: number; better?: string; /** The part of life they asked about in this one city. */ about: Area | null; /** Where it is in the line of stops, north to south, and who's on either side. */ stop: number; of: number; first: boolean; before?: string; after?: string; /** How far down the globe it sits, in px. */ y: number }
export interface Reading { says: string; force: Force; parts: Part[]; cheat: Move[]; here: InCity | null; natal: string; /** What the planet runs in their chart. */ runs: string; moved: string; crosses: Cross[]; also: Array<{ planet: string; angle: Angle; miles: number }> }
export async function readPlace(birth: number, rising: number | null, p: Landing): Promise<Reading> {
  const b = await linesFor(birth), own = b.lines.find((l) => l.planet === p.planet && l.angle === p.angle)!, body = p.planet === "Sun" ? "Moon" : "Sun", up = b.rising(p.lon, p.lat), also = passing(b.lines, own, p), close = p.miles <= REACH;
  const here = p.about && p.first ? inCity(p.about, p.name, up, b.sign) : null;
  const says = !close && here ? here.says : !p.first ? stop(p.planet, p.angle, p.miles, also[0], up) : `${close ? `${opening(p.planet, b.sign[p.planet])} ` : ""}${place(p.planet, p.angle, p.miles)}${!close && p.better ? ` You’d feel it more in ${p.better}.` : ""}`;
  return { says, force: forceOf(b, rising, own, p), parts: partsOf(b, rising, p), cheat: cheatCode(b, rising, close ? p : also[0] ?? null, p, here ?? undefined), here, natal: natal(p.planet, aspectOf(b.lon, p.planet)), moved: rising === null ? "" : moved(rising, up, body, b.sign[body]), runs: runs(p.planet, b.sign[p.planet], rising), crosses: crossingsNear(b.lines, p.lat), also };
}
const low = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const far = (m: number) => m < 5 ? "right on it" : `${Math.round(m).toLocaleString("en-US")} miles`;

export default function MapReading({ birth, rising, at, asked, tall, onTall, onClose, other, onOther, onStep }: { birth: number; /** Their Rising sign, 0 to 11. */ rising: number | null; at: Landing | null; asked: string; tall: boolean; onTall: (t: boolean) => void; onClose: () => void; /** The other way to look, when it would change the answer. */ other: string | null; onOther: () => void; /** To the next city down the line, or back up it. */ onStep: (by: number) => void }) {
  // Keeps the last words while it melts away.
  const [now, setNow] = useState<{ p: Landing; r: Reading; asked: string } | null>(null), scroll = useRef<HTMLDivElement | null>(null), from = useRef<{ x: number; y: number; d: number; /** It started on the handle, not the words. */ bar: boolean; /** Where the words were, when it started on the buttons under them: those carry the words along too. */ foot: number | null } | null>(null), still = useRef(0), pull = useRef<HTMLElement | null>(null);
  useEffect(() => { if (!at) return; let live = true; void readPlace(birth, rising, at).then((r) => { if (live) { setNow({ p: at, r, asked }); scroll.current?.scrollTo(0, 0); } }).catch(() => {}); return () => { live = false; }; }, [birth, rising, at, asked]);
  useEffect(() => { if (!tall) { still.current = Date.now() + 500; scroll.current?.scrollTo(0, 0); } }, [tall]);
  const open = !!at && !!now, s = now && LIFE[now.p.planet], close = !!now && now.p.miles <= REACH;
  const shift = (y: number) => { if (pull.current) pull.current.style.translate = y ? `0 ${y}px` : ""; };
  // The words always scroll by themselves, so a swipe is never lost; the first bit of scrolling is what makes the sheet grow.
  // Only the handle makes it short or closes it, so swiping back up too far never loses the answer.
  const drag = (x: number, y: number) => { const f = from.current; if (!f) return; f.d = y - f.y; if (f.foot !== null) { if (Math.abs(f.d) > 8) scroll.current?.scrollTo(0, f.foot - f.d); return; } const down = f.bar && f.d > 10 && f.d > Math.abs(x - f.x); shift(down ? (f.d - 10) * .6 : 0); };
  const end = (done: boolean) => { const f = from.current; from.current = null; shift(0); if (!f || !done) return; if (f.d < -28 && !tall) onTall(true); else if (f.d > 40 && f.bar) { if (tall) onTall(false); else onClose(); } };
  return (
    <section ref={pull} className={`mr${open ? " open" : ""}${tall ? " tall" : ""}${at && at.of > 1 ? " stops" : ""}`} aria-hidden={!open} inert={!open} aria-label="Your answer" data-no-swipe
      onTouchStart={(e) => { const t = e.touches[0]; from.current = e.touches.length > 1 || (e.target as HTMLElement).closest(".mr-x") ? null : { x: t.clientX, y: t.clientY, d: 0, bar: !(e.target as HTMLElement).closest(".mr-in, .mr-foot, .mr-stops"), foot: (e.target as HTMLElement).closest(".mr-foot, .mr-stops") ? scroll.current?.scrollTop ?? 0 : null }; }}
      onTouchMove={(e) => drag(e.touches[0].clientX, e.touches[0].clientY)} onTouchEnd={() => end(true)} onTouchCancel={() => end(false)}>
      <button type="button" className="mr-bar" aria-label={tall ? "Show less" : "Read more"} aria-expanded={tall} onClick={() => onTall(!tall)}><i /></button>
      <button type="button" className="mr-x" aria-label="Close" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg></button>
      {now && s && <div className="mr-in" ref={scroll} role="status" onScroll={(e) => { if (!tall && e.currentTarget.scrollTop > 4 && Date.now() > still.current) onTall(true); }}><div key={now.p.name + now.p.planet + now.p.angle}>
        <em>{now.asked}</em>
        <h2>{now.p.name}</h2>
        {close || !now.r.here ? <p className="mr-line"><b><PlanetMark planet={now.p.planet} />{now.p.planet} {now.p.angle}</b><span>{now.r.force.verdict}</span></p> : <p className="mr-line"><b>{now.r.here.label}</b></p>}
        {(close || !now.r.here) && <p className="mr-go2"><span>Visit <b>{now.r.force.visit.answer.replace(/[.,].*$/, "")}</b></span><span>Move <b>{now.r.force.move.answer.replace(/\.$/, "")}</b></span></p>}
        <p className="mr-say">{now.r.says}</p>
        <div className="mr-more" aria-hidden={!tall}>
          <h4>What to expect</h4><div className="mr-mid">
          {close ? <>
            <p>{LIVE[now.p.planet][now.p.angle]}</p>
            <p><b>The good:</b> {low(EASY[now.p.planet][now.p.angle])} <b>The bad:</b> {low(s.hard)}</p>
            <p><b>Visit?</b> {now.r.force.visit.answer} {now.r.force.visit.because} {VISIT[now.p.planet]}</p>
            <p><b>Move?</b> {now.r.force.move.answer} {now.r.force.move.because}{now.r.force.move.answer === "No." ? "" : " Spend two weeks there living a normal life before you sign anything."}</p>
            {now.r.here && <p>{now.r.here.says}</p>}
          </> : now.r.here ? <p>No line of yours for this runs close by, so it comes down to the houses you’d have here.{now.p.better ? ` Your strongest place for it is ${now.p.better}.` : ""}</p>
            : <><p><b>Visit?</b> {now.r.force.visit.answer} {now.r.force.visit.because}</p><p><b>Move?</b> {now.r.force.move.answer} {now.r.force.move.because}</p></>}
          </div><h4>Navigate this area</h4><div className="mr-mid">
          {now.r.cheat.map((c) => <div key={c.name}><h3>{c.name}</h3><p>{c.says}</p></div>)}
          </div><h4>Life in {now.p.name.split(",")[0]}</h4>
          {now.r.parts.map((x) => <div key={x.name}><h3 className="mr-rate">{x.name}<i className={x.word.toLowerCase()}>{x.word}</i></h3><p>{x.says}</p>{x.tip && <p className="mr-tip">{x.tip}</p>}</div>)}
          <h4>The astrology</h4>
          {(close || !now.r.here) && <><h3>Why it’s {now.r.force.word.toLowerCase()}</h3><div className="mr-force" role="img" aria-label={`${now.r.force.points} out of 100`}><i style={{ width: `${now.r.force.points}%` }} /></div>
          <ul className="mr-why">{now.r.force.why.map((w) => <li key={w.says} className={w.up ? "up" : "down"}>{w.says}</li>)}</ul></>}
          {close && <><h3>In your birth chart</h3>{now.r.runs && <p>{now.r.runs}</p>}<p>{now.r.natal}</p></>}
          {now.r.moved && <><h3>If you lived here</h3><p>{now.r.moved}</p></>}
          {now.r.also.length > 0 && <><h3>Also passing through</h3>{now.r.also.map((a) => <p key={a.planet + a.angle}><b><PlanetMark planet={a.planet} />{a.planet} {a.angle}</b>, {far(a.miles).replace("miles", "miles away")}: {ALSO[a.planet][a.angle]}.</p>)}</>}
          {now.r.crosses.length > 0 && <><h3>Crossing at this latitude</h3>{now.r.crosses.map((c) => <p key={c.a + c.b}><b><PlanetMark planet={c.a} /><PlanetMark planet={c.b} />{crossTitle(c)}</b>: {crossSays(c)}</p>)}</>}
        </div>
      </div></div>}
      <div className="mr-foot" inert={tall}><button type="button" onClick={() => onTall(true)}>Read more</button>{other && <button type="button" onClick={onOther}>See {other}</button>}</div>
      {at && at.of > 1 && <div className="mr-stops" role="group" aria-label="Cities on this line">
        <button type="button" disabled={!at.before} onClick={() => onStep(-1)} aria-label={at.before ? `Up the line to ${at.before}` : "This is the top of the line"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg><span>{at.before}</span></button>
        <i>{at.stop} of {at.of}</i>
        <button type="button" disabled={!at.after} onClick={() => onStep(1)} aria-label={at.after ? `Down the line to ${at.after}` : "This is the end of the line"}><span>{at.after}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg></button>
      </div>}
    </section>
  );
}

export const mapReadingCss = `
.mr { --top: calc(env(safe-area-inset-top) + clamp(4px, 2.6dvh, 26px) + 58px + 2 * clamp(8px, 1.5dvh, 14px) + min(408px, 92vw) - 6px); position: absolute; z-index: 4; left: clamp(12px, 4vw, 16px); right: clamp(12px, 4vw, 16px); top: var(--top); bottom: calc(env(safe-area-inset-bottom) + 56px + 14px); display: flex; flex-direction: column;
  border-radius: 26px; background: linear-gradient(180deg, rgba(150,172,230,.10), rgba(120,142,206,.03) 46%), rgba(5,9,24,.44); box-shadow: inset 0 0 0 1px rgba(203,213,235,.13), inset 0 1px 0 rgba(255,255,255,.16), 0 24px 60px rgba(0,0,0,.35); -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px);
  opacity: 0; transform: translateY(34px); pointer-events: none; touch-action: none; transition: opacity .55s ease, transform .55s cubic-bezier(.3,.7,.3,1), top .75s cubic-bezier(.3,.75,.25,1), background-color .6s ease, translate .3s ease; }
.mr.open { opacity: 1; transform: none; pointer-events: auto; transition-duration: .9s, .9s, .75s, .6s, .3s; } .mr.tall { top: calc(var(--top) - min(236px, 27dvh)); background-color: rgba(5,9,24,.66); }
.mb .mr-bar { position: relative; flex: none; height: 24px; } .mr-bar i { display: block; width: 38px; height: 3.5px; margin: 0 auto; border-radius: 3px; background: rgba(214,224,246,.38); }
.mb .mr-x { position: absolute; z-index: 1; top: 4px; right: 4px; width: 44px; height: 44px; display: grid; place-items: center; color: #A9B5CB; } .mr-x svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
.mr-in { flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: none; touch-action: pan-y; scrollbar-width: none; -webkit-overflow-scrolling: touch; padding: 0 24px; -webkit-mask: linear-gradient(#000 calc(100% - 30px), transparent); mask: linear-gradient(#000 calc(100% - 30px), transparent); } .mr-in::-webkit-scrollbar { display: none; }
.mr:not(.tall) .mr-in { margin-bottom: 36px; -webkit-mask: linear-gradient(#000 calc(100% - 14px), transparent); mask: linear-gradient(#000 calc(100% - 14px), transparent); } .mr-foot { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: center; gap: 8px; transition: opacity .5s ease .3s; } .mb .mr-foot button { height: 44px; padding: 0 16px; font: 500 11px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .15em; text-indent: .15em; text-transform: uppercase; color: #E3CD95; } .mb .mr-foot button + button { color: #A9B5CB; } .mr.tall .mr-foot { opacity: 0; pointer-events: none; transition: opacity .2s; }
/* The cities on this line, north to south: who's before, who's next. */
.mr.stops { --top: calc(env(safe-area-inset-top) + clamp(4px, 2.6dvh, 26px) + 58px + 2 * clamp(8px, 1.5dvh, 14px) + min(408px, 92vw) - 78px); } .mr.stops .mr-in { margin-bottom: 46px; } .mr.stops:not(.tall) .mr-in { margin-bottom: 84px; } .mr.stops .mr-foot { bottom: 42px; }
.mr-stops { position: absolute; left: 0; right: 0; bottom: 0; display: flex; align-items: center; height: 46px; border-top: 1px solid rgba(203,213,235,.11); } .mr-stops i { flex: none; font-size: 12px; font-style: normal; font-variant-numeric: tabular-nums; color: #8B98AF; }
.mb .mr-stops button { flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; height: 46px; padding: 0 16px; font: 500 17px/1 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #E6ECF7; transition: opacity .3s; } .mb .mr-stops button:last-child { justify-content: flex-end; } .mb .mr-stops button:disabled { opacity: .25; cursor: default; } .mb .mr-stops button:not(:disabled):active { opacity: .55; } .mr-stops span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; padding: 3px 0; } .mr-stops svg { flex: none; width: 17px; height: 17px; fill: none; stroke: #F1D694; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.mr-in > div { padding-bottom: 28px; animation: mbUp .7s ease both; }
.mr em { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; padding-right: 26px; font: italic 500 17px/1.3 var(--font-display), Georgia, serif; color: #A9B5CB; }
.mr h2 { margin: 3px 0 0; font: 500 31px/1.12 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #fff; text-wrap: balance; }
.mr-line { display: flex; flex-wrap: wrap; margin: 6px 0 0; font-size: 13px; line-height: 1.45; color: #C3CDDF; } .mr-line b { font-weight: 500; color: #F1D694; } .mr-line span::before { content: "·"; margin: 0 7px; color: #7E8AA3; }
.pm { display: inline-block; width: 1.15em; height: 1.15em; margin-right: .42em; vertical-align: -.2em; }
.mr .mr-say { margin: 12px 0 0; font: 500 21px/1.36 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #F4F7FD; text-wrap: pretty; }
.mr-more { opacity: 0; transition: opacity .35s ease; } .mr.tall .mr-more { opacity: 1; transition: opacity .7s ease .3s; }
.mr h3 { margin: 18px 0 0; font: 500 11px/1.4 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .15em; text-transform: uppercase; color: #A9B5CB; } .mr-more h4 + .mr-mid > p:first-child { margin-top: 14px; } .mr-more p + p { margin-top: 11px; } .mr-more p { margin: 4px 0 0; font-size: 15px; line-height: 1.5; color: #DCE3F0; text-wrap: pretty; } .mr-more p b { font-weight: 500; color: #fff; }
.mr-go2 { display: flex; gap: 20px; margin: 5px 0 0; font-size: 13px; line-height: 1.45; color: #A9B5CB; } .mr-go2 b { margin-left: 4px; font-weight: 600; color: #fff; }
.mr h3.mr-rate { display: flex; justify-content: space-between; } .mr-rate i { font-style: normal; color: #A9B5CB; } .mr-more .mr-tip { margin-top: 5px; color: #F1D694; } .mr-rate .great, .mr-rate .good { color: #F1D694; } .mr-rate .hard { color: #fff; }
/* Only the name of the place and its first words sit in the middle. Everything to read after that starts from the left. */
.mr em, .mr h2, .mr .mr-say { text-align: center; } .mr em { padding: 0 26px; } .mr-line, .mr-go2 { justify-content: center; } .mr .mr-say { text-wrap: balance; }
.mr-force { height: 3px; margin: 11px 0 12px; border-radius: 3px; background: rgba(203,213,235,.13); } .mr-force i { display: block; height: 100%; border-radius: 3px; background: linear-gradient(90deg, rgba(241,214,148,.25), #F1D694); box-shadow: 0 0 12px rgba(241,214,148,.45); transition: width 1s cubic-bezier(.3,.7,.2,1); }
.mr-why { margin: 0; padding: 0; list-style: none; } .mr-why li { display: flex; gap: 10px; font-size: 15px; line-height: 1.65; color: #DCE3F0; } .mr-why li::before { content: "+"; flex: none; width: 10px; text-align: center; color: #F1D694; } .mr-why .down::before { content: "–"; color: #8B98AF; } .mr-why .down { color: #A9B5CB; }
.mr h4 { display: flex; align-items: center; gap: 14px; margin: 30px 0 0; font: 500 11.5px/1.4 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .16em; text-transform: uppercase; white-space: nowrap; color: #E9D6A4; } .mr h4::before, .mr h4::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, transparent, rgba(241,214,148,.45)); } .mr h4::after { transform: scaleX(-1); }
/* While it's open, the question, the buttons and the crest step aside, and the globe lifts with it. */
.mb.reading .mb-box, .mb.reading .mb-go { opacity: 0; pointer-events: none; transition: opacity .4s ease; } .mb .ag-ball { transition: transform .75s cubic-bezier(.3,.75,.25,1); } .mb.tall .ag-ball { transform: translateY(calc(84px - var(--pin, 244px))); } .mb.on.tall .mb-top { opacity: 0; transition: opacity .4s ease; }
/* Short phones: the answer gets its room, and the globe lifts to make it. */
@media (max-height: 860px) { .mr { --short: max(0px, 304px - (100dvh - env(safe-area-inset-bottom) - 70px - var(--top))); } .mr:not(.tall) { top: calc(var(--top) - var(--short)); } .mr:not(.tall) em { display: none; } .mb.reading:not(.tall) .ag-ball { transform: translateY(-72px); } .mb.on.reading .mb-top { opacity: 0; transition: opacity .4s ease; } }
@media (max-width: 389px) { .mr-in { padding: 0 19px; } .mr .mr-say { font-size: 19.5px; } .mr h2 { font-size: 28px; } }
@media (prefers-reduced-motion: reduce) { .mr, .mb .ag-ball { transition-duration: .01s !important; } }
`;
