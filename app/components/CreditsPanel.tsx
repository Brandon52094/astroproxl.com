"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createBorderSparkle } from "@/lib/borderSparkle";
import { ASTROPLUS_PRICE, READING_PACKS, formatUsd, packSavings } from "@/lib/paywallConfig";
import TurningMoon from "./TurningMoon";

/**
 * CREDITS — one list. The more Readings they add, the more comes with them, and the Moon fills. AstroPlus is last:
 * picking it lights that row, quiets the rest and opens Monthly / Yearly.
 *
 * The line with the cart adds up everything they're about to get. Prices come from lib/pricing.ts, what's in each
 * level from READING_PACKS (lib/paywallConfig.ts); the checkout route reads the same lists, so the two can't disagree.
 *
 * Paying happens on Stripe's page. Back here, the page watches until the purchase has arrived, then says so.
 */

/** The page the app lives on, where Stripe sends them back. */
const HOME_PATH = "/reading/intake";
/** What was bought, kept while they're on Stripe's page. */
const PENDING_KEY = "apxl_credits_pending";
const PLUS = 5;
/** Moon pictures for 1 to 4 Readings, lit on the left and filling. */
const MOONS = ["31", "27", "23", "18"];
const EXTRAS = ["", "Voice", "Follow Up", "2 days of Members"];
const EXTRAS_PLUS = ["", "Voice", "Unlimited Follow Ups", "Members, always open"];

type CreditsIntent = "voice" | "followup" | "context" | null;
interface Account { readings: number; isMember: boolean }
/** `readings` and `isMember` as they were before paying. */
interface Pending extends Account { pick: number }

const readingsWord = (n: number) => `${n} ${n === 1 ? "Reading" : "Readings"}`;
/** "$129", not "$129.00". */
const price = (cents: number) => formatUsd(cents).replace(/\.00$/, "");

function inCart(pick: number): string[] {
  if (pick === PLUS) return ["Unlimited Readings", "Voice", "Unlimited Follow Ups", "Members"];
  const p = READING_PACKS[pick - 1];
  return [readingsWord(p.readings), p.voice ? "Voice" : "", p.followUps ? `${p.followUps} Follow Ups` : "", p.memberDays ? `${p.memberDays} days of Members` : ""].filter(Boolean);
}
const thanks = (pick: number) => pick === PLUS ? "Welcome to AstroPlus" : pick === 1 ? "Your Reading is ready" : `${pick} Readings are yours`;

const pending = {
  read(): Pending | null { try { return JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null") as Pending | null; } catch { return null; } },
  save(p: Pending | null) { try { if (p) sessionStorage.setItem(PENDING_KEY, JSON.stringify(p)); else sessionStorage.removeItem(PENDING_KEY); } catch { /* storage unavailable */ } },
};

async function fetchAccount(): Promise<Account | null> {
  try {
    const res = await fetch("/api/user/credits", { cache: "no-store" });
    if (!res.ok) return null;
    const d = await res.json();
    return { readings: Number(d.credits ?? 0), isMember: d.isSubscribed === true };
  } catch {
    return null;
  }
}

export interface CreditsPanelProps {
  embedded?: boolean;
  isActive?: boolean;
  /** What they were reaching for when a locked feature sent them here: that level is picked for them. */
  initialIntent?: CreditsIntent;
  /** After paying: back to Your Day, to choose a Reading. */
  onGetReading?: () => void;
  /** After a purchase arrives, so the rest of the app knows. */
  onPurchased?: () => void;
  // First Founders Offer: paused (lib/founder.ts). Accepted so the pager doesn't change.
  founder?: unknown;
  onFounderClosed?: () => void;
}

export default function CreditsPanel({ isActive = true, initialIntent = null, onGetReading, onPurchased }: CreditsPanelProps) {
  const [pick, setPick] = useState(2);
  const [yearly, setYearly] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);
  const [arriving, setArriving] = useState(false);
  const [bought, setBought] = useState<number | null>(null);
  const [note, setNote] = useState("");

  const plus = pick === PLUS;
  const rowRef = useRef<HTMLButtonElement | null>(null), dustRef = useRef<HTMLCanvasElement | null>(null);
  const before = useRef(2), quiet = useRef(true), watching = useRef(0), opening = useRef(false), purchased = useRef(onPurchased);
  quiet.current = !plus || !isActive;
  purchased.current = onPurchased;

  /* ── What they have, and a purchase on its way ── */
  const refresh = useCallback(async () => {
    const a = await fetchAccount();
    if (a) setAccount(a);
    return a;
  }, []);

  /** Watches until the purchase has arrived. `paid`: Stripe said so; otherwise they may simply have come back. */
  const watch = useCallback(async (p: Pending, paid: boolean) => {
    const id = ++watching.current;
    if (paid) setArriving(true);
    for (let i = 0; i < (paid ? 20 : 6); i++) {
      const a = await refresh();
      if (watching.current !== id) return;
      if (a && (p.pick === PLUS ? a.isMember && !p.isMember : a.readings >= p.readings + p.pick)) {
        pending.save(null);
        opening.current = false;
        setArriving(false); setBusy(false); setNote("");
        setPick(p.pick); setBought(p.pick);
        purchased.current?.();
        return;
      }
      await new Promise((r) => window.setTimeout(r, 1500));
      if (watching.current !== id) return;
    }
    setArriving(false);
    if (paid) setNote("Your payment went through. It will show here in a moment.");
  }, [refresh]);

  useEffect(() => {
    const url = new URL(window.location.href), result = url.searchParams.get("payment"), p = pending.read(), wanted = Number(url.searchParams.get("readings"));
    if (result === "choose" && wanted >= 1 && wanted <= 4) setPick(wanted); // sent here for something that level comes with
    if (result) {
      ["payment", "mode", "plan", "readings", "founder"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState(window.history.state, "", url);
    }
    if (result === "success" && p) void watch(p, true);
    else { if (result === "cancelled") { pending.save(null); if (p) setPick(p.pick); } void refresh(); }
    // On a phone, Stripe can open over the app, or in another tab. Either way, look again when they're back.
    const back = () => {
      if (document.visibilityState !== "visible") return;
      opening.current = false; setBusy(false);
      const now = pending.read();
      if (now) void watch(now, false); else void refresh();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => { watching.current++; document.removeEventListener("visibilitychange", back); window.removeEventListener("pageshow", back); };
  }, [refresh, watch]);

  // Arriving on this page: the number may have changed since (a reading finished, a gift).
  useEffect(() => { if (isActive) void refresh(); }, [isActive, refresh]);

  /* ── Choosing ── */
  const choose = useCallback((to: number) => {
    setBought(null); setNote("");
    setPick((from) => {
      if (from !== PLUS) before.current = from;
      return from === PLUS && to === PLUS ? before.current : to; // AstroPlus again: back to what they had
    });
  }, []);

  useEffect(() => {
    if (initialIntent === "voice") choose(2);
    if (initialIntent === "followup") choose(3);
  }, [initialIntent, choose]);

  // AstroPlus: a few sparkles along its edge, only while it's picked and the page is on screen.
  useEffect(() => {
    if (!dustRef.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const sparkle = createBorderSparkle(dustRef.current, { box: () => rowRef.current, radius: 15, paused: () => quiet.current, color: "#F1D694", rate: 16 });
    return () => sparkle.destroy();
  }, []);

  /* ── Continue ── */
  const go = async () => {
    if (opening.current || arriving) return;
    if (bought !== null) { setBought(null); onGetReading?.(); return; }
    if (account?.isMember && !plus) { setNote("Your AstroPlus already includes this."); return; }
    opening.current = true; setBusy(true); setNote("");
    const stop = (why: string) => { opening.current = false; setBusy(false); setNote(why); };
    try {
      const had = account ?? (await refresh());
      if (!had) { stop("Couldn’t open checkout. Please try again."); return; }
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(plus ? { mode: "subscription", membershipPlan: "plus", billing: yearly ? "year" : "month" } : { mode: "pack", readings: pick }),
          returnUrl: `${window.location.origin}${HOME_PATH}`,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.url) {
        if (!data.manage) {
          pending.save({ ...had, pick });
          try { (window as { ttq?: { track: (e: string, p: object) => void } }).ttq?.track("InitiateCheckout", { content_id: plus ? "astroplus" : `readings_${pick}`, value: (plus ? ASTROPLUS_PRICE[yearly ? "year" : "month"] : READING_PACKS[pick - 1].price) / 100, currency: "USD" }); } catch { /* optional */ }
        }
        window.location.href = data.url;
        return;
      }
      stop(typeof data?.error === "string" && res.status === 409 ? data.error : "Couldn’t open checkout. Please try again.");
    } catch {
      stop("Couldn’t open checkout. Please try again.");
    }
  };

  const left = !account ? "\u00a0" : account.isMember ? "Unlimited Readings" : account.readings === 0 ? "No Readings left" : `${readingsWord(account.readings)} left`;

  return (
    <div className={`cr${plus ? " plus" : ""}`}>
      <style jsx global>{css}</style>
      <header className="cr-top">
        <p className="cr-left">{left}</p>
        <h2 key={bought ?? 0} aria-live="polite">{bought === null ? "Add Readings" : thanks(bought)}</h2>
      </header>

      <section className="cr-card" aria-label="Choose what to add">
        <div className="cr-rows">
          <span className="cr-line" aria-hidden="true"><i style={{ transform: `scaleY(${(pick - 1) / 4})` }} /></span>
          {READING_PACKS.map((p, i) => {
            const n = i + 1, on = pick >= n, saved = packSavings(p);
            return (
              <button key={n} type="button" className={`cr-row${pick === n ? " pick" : on ? " have" : ""}`} aria-pressed={pick === n} onClick={() => choose(n)}>
                <img className={`cr-moon${on ? " on" : ""}`} src={`/reading/moon-${MOONS[i]}.webp`} width={28} height={28} alt="" draggable={false} />
                <span className="cr-what">
                  <b>{readingsWord(n)}</b>
                  {i > 0 && <small className={`cr-gift${on ? " on" : ""}`}><i>{plus ? "Included" : on ? "Unlocked" : "Bonus"}</i>{(plus ? EXTRAS_PLUS : EXTRAS)[i]}</small>}
                </span>
                <span className="cr-price">{price(p.price)}{saved > 0 && <small>{price(saved)} saved</small>}</span>
              </button>
            );
          })}
          <button ref={rowRef} type="button" className={`cr-row cr-ap${plus ? " pick" : ""}`} aria-pressed={plus} onClick={() => choose(PLUS)}>
            <span className="cr-sheen" aria-hidden="true" />
            <span className="cr-halo" aria-hidden="true" />
            <TurningMoon on={plus && isActive} />
            <span className="cr-what">
              <b>AstroPlus<svg className="cr-crown" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 18h18l-1.5-9-4.5 4-3-7-3 7-4.5-4L3 18Zm0 2h18v1.5H3V20Z" /></svg></b>
              <small>Every bonus, unlimited Readings</small>
            </span>
            <span className="cr-price">{price(ASTROPLUS_PRICE[plus && yearly ? "year" : "month"])}</span>
          </button>
          <canvas ref={dustRef} className="cr-dust" aria-hidden="true" />
        </div>
      </section>

      <div className="cr-cart" key={`cart${pick}`} role="status">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 4h2.6l2.3 11.2h10.4L20.4 7.4H6" /><circle cx="9" cy="19.4" r="1.3" /><circle cx="16.6" cy="19.4" r="1.3" /></svg>
        <p>{inCart(pick).map((x) => <span key={x}>{x}</span>)}</p>
      </div>

      {/* Its space is always kept, so nothing moves when it opens. */}
      <div className="cr-term">
        {plus && (
          <div className="cr-term-in">
            <div className="cr-seg" role="group" aria-label="How to pay">
              <button type="button" className={yearly ? "" : "on"} aria-pressed={!yearly} onClick={() => setYearly(false)}>Monthly</button>
              <button type="button" className={yearly ? "on" : ""} aria-pressed={yearly} onClick={() => setYearly(true)}>Yearly</button>
            </div>
            <p>Renews {yearly ? "yearly" : "monthly"}. Cancel anytime.</p>
          </div>
        )}
      </div>

      <div className="cr-end">
        <p className="cr-note" role="status">{arriving ? "Adding it now…" : note}</p>
        <button type="button" className="cr-go" onClick={() => void go()} disabled={busy || arriving} aria-busy={busy || arriving}>{bought !== null ? "Get a Reading" : "Continue"}</button>
      </div>
    </div>
  );
}

const css = `
.cr {
  /* The rows give up a little height on smaller phones, so Continue always sits above the tabs. */
  --h: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  --row: clamp(52px, calc((var(--h) - 430px) / 5), 72px);
  --air: clamp(10px, calc(var(--h) - 5 * var(--row) - 367px), 96px);
  box-sizing: border-box; min-height: 100%; max-width: 440px; margin: 0 auto; display: flex; flex-direction: column; align-items: center;
  padding: calc(env(safe-area-inset-top) + var(--air)) 24px calc(env(safe-area-inset-bottom) + 74px); text-align: center; color: #F1F5F9;
  font: 400 14px/1.45 var(--font-sans, ui-sans-serif), ui-sans-serif, system-ui, sans-serif; user-select: none; -webkit-user-select: none;
}
.cr *, .cr *::before, .cr *::after { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
.cr p, .cr h2 { margin: 0; }
.cr button { margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; touch-action: manipulation; }
.cr button:focus-visible { outline: 2px solid rgba(241,214,148,.8); outline-offset: 2px; }
.cr-top { transition: opacity .7s ease; }
.cr-left { font: 500 11.5px/1.4 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .18em; text-indent: .18em; text-transform: uppercase; color: #F1D694; }
.cr h2 { margin-top: 16px; font: 500 38px/44px var(--font-display), "Cormorant Garamond", Georgia, serif; font-variant-numeric: lining-nums; color: #fff; white-space: nowrap; animation: crIn .45s ease; }

.cr-card { position: relative; flex: none; width: calc(100% + 16px); margin: 18px -8px 0; padding: 7px; }
.cr-card::before, .cr-card::after { content: ""; position: absolute; pointer-events: none; transition: opacity .9s ease; }
.cr-card::before { inset: 0; border-radius: 22px; background: linear-gradient(160deg, rgba(218,183,104,.42), rgba(255,255,255,.07) 45%, rgba(218,183,104,.2)); box-shadow: 0 22px 56px rgba(218,183,104,.1); }
.cr-card::after { inset: 1px; border-radius: 21px; background: radial-gradient(90% 100% at 50% 0%, rgba(218,183,104,.1), transparent 65%), linear-gradient(170deg, rgb(10,13,28), rgb(5,8,20)); }
.cr-rows { position: relative; z-index: 1; }
.cr-line { position: absolute; z-index: 1; left: 23.5px; top: calc(var(--row) / 2); width: 1px; height: calc(var(--row) * 4); background: rgba(203,213,225,.15); pointer-events: none; transition: opacity .7s ease; }
.cr-line i { position: absolute; inset: 0; background: rgba(241,214,148,.6); transform-origin: top; transition: transform .5s cubic-bezier(.4,0,.3,1); }

.cr .cr-row { position: relative; display: flex; align-items: center; width: 100%; height: var(--row); padding: 0 14px 0 54px; border: 1px solid transparent; border-radius: 15px; text-align: left; color: #8C99AE; transition: opacity .7s ease, color .4s, background .4s, border-color .4s; }
.cr .cr-row.have { color: #DCE4F2; }
.cr .cr-row.pick { color: #fff; border-color: rgba(241,214,148,.32); background: linear-gradient(100deg, rgba(218,183,104,.13), rgba(218,183,104,.04)); }
.cr-what { flex: 1; min-width: 0; }
.cr-row b { display: block; font: 500 22px/26px var(--font-display), "Cormorant Garamond", Georgia, serif; font-variant-numeric: lining-nums; }
.cr-row small { display: block; font-size: 12.5px; color: #8896AD; }
.cr-row.have small { color: #A9B6CB; }
.cr-row.pick small { color: #F1D694; }
.cr-row .cr-gift { display: flex; align-items: center; gap: 7px; margin-top: 3px; white-space: nowrap; color: #A9B6CB; }
.cr-gift i { padding: 4px 6px 3px; border: 1px solid rgba(241,214,148,.38); border-radius: 5px; color: #D9C185; font: 500 8.5px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .12em; text-indent: .06em; text-transform: uppercase; transition: background .5s, color .5s, border-color .5s; }
.cr-row .cr-gift.on { color: #F6E7BF; }
.cr-gift.on i { background: #F1D694; border-color: #F1D694; color: #14100a; }
.cr-price { font-size: 15px; text-align: right; font-variant-numeric: tabular-nums; }
.cr-moon { position: absolute; z-index: 2; left: 9px; top: 50%; width: 28px; height: 28px; max-width: none; margin-top: -14px; border-radius: 50%; background: #0b0e1c; filter: grayscale(1) brightness(.4); transition: filter .7s ease; pointer-events: none; }
.cr-moon.on { filter: none; }

/* AstroPlus */
.cr .cr-ap { transition: color .4s, background .4s, border-color .4s, box-shadow 1s ease; }
.cr-ap::before { content: ""; position: absolute; left: 53px; right: 13px; top: -2px; height: 1px; background: rgba(255,255,255,.08); transition: opacity .4s; }
.cr-ap b { color: #E4CB8F; transition: color .4s; }
.cr-ap.pick b { color: #F1D694; }
.cr-crown { display: inline-block; width: 15px; height: 15px; margin-left: 9px; vertical-align: 1px; color: #F1D694; }
.cr-ap.pick .cr-crown { animation: crCrown 3.8s ease-in-out infinite; }
.cr .cr-ap.pick { border-color: rgba(241,214,148,.55); background: radial-gradient(70% 140% at 8% 50%, rgba(241,214,148,.2), transparent 70%), linear-gradient(100deg, rgba(218,183,104,.15), rgba(218,183,104,.07)), #090c1a; box-shadow: 0 0 0 1px rgba(241,214,148,.12), 0 0 22px rgba(241,214,148,.24), 0 0 58px rgba(218,183,104,.2), inset 0 0 26px rgba(241,214,148,.07); }
.cr-ap.pick::before { opacity: 0; }
.cr-ap .cr-what, .cr-ap .cr-price { position: relative; z-index: 2; }
.cr-sheen { position: absolute; z-index: 1; inset: 0; border-radius: 14px; overflow: hidden; pointer-events: none; }
.cr-ap.pick .cr-sheen::after { content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 46%; background: linear-gradient(105deg, transparent 12%, rgba(255,236,190,.07) 34%, rgba(255,244,216,.24) 50%, rgba(255,236,190,.07) 66%, transparent 88%); transform: translateX(-110%); animation: crSheen 7s cubic-bezier(.4,.1,.4,1) .3s infinite; }
.cr-halo { position: absolute; z-index: 1; left: -23px; top: 50%; width: 92px; height: 92px; margin-top: -46px; border-radius: 50%; background: radial-gradient(closest-side, rgba(255,231,174,.8), rgba(246,217,143,.42) 30%, rgba(241,214,148,.15) 55%, rgba(241,214,148,.04) 78%, transparent); opacity: 0; transition: opacity .9s; pointer-events: none; }
.cr-ap.pick .cr-halo { opacity: 1; }
.cr-tmoon { position: absolute; z-index: 2; left: 9px; top: 50%; width: 28px; height: 28px; margin-top: -14px; border-radius: 50%; filter: grayscale(1) brightness(.4); transition: filter .9s ease, transform 1.1s cubic-bezier(.3,0,.2,1); pointer-events: none; }
.cr-tmoon.on { filter: none; transform: scale(1.14); }
.cr-dust { position: absolute; z-index: 2; left: -24px; bottom: -24px; width: calc(100% + 48px); height: calc(var(--row) + 48px); pointer-events: none; }

/* AstroPlus picked: everything else steps back, but stays in reach. */
.cr.plus .cr-top, .cr.plus .cr-line, .cr.plus .cr-row:not(.cr-ap) { opacity: .16; }
.cr.plus .cr-card::before, .cr.plus .cr-card::after { opacity: .3; }

.cr-cart { flex: none; display: flex; align-items: center; justify-content: center; gap: 9px; height: 17px; margin-top: 15px; color: #E9DDBE; animation: crIn .5s ease both; }
.cr-cart svg { flex: none; width: 15px; height: 15px; overflow: visible; fill: none; stroke: #DAB768; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.cr-cart p { font-size: 11.5px; line-height: 1.5; white-space: nowrap; }
.cr-cart span + span::before { content: "·"; margin: 0 6px; color: #DAB768; }
.cr-term { flex: none; width: 224px; height: 91px; padding-top: 20px; }
.cr-term-in { animation: crIn .5s ease; }
.cr-term p { margin-top: 9px; font-size: 12.5px; color: #8896AD; white-space: nowrap; }
.cr-seg { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid rgba(203,213,225,.18); border-radius: 11px; overflow: hidden; }
.cr .cr-seg button { height: 42px; font: 500 10.5px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .14em; text-transform: uppercase; color: #7C8AA3; transition: color .3s, background .3s; }
.cr .cr-seg .on { color: #F1D694; background: rgba(241,214,148,.09); }
.cr-end { position: relative; flex: none; width: 224px; margin-top: auto; padding-top: 10px; }
.cr-note { position: absolute; left: 50%; bottom: calc(100% + 2px); width: 320px; transform: translateX(-50%); font-size: 12.5px; color: #C9D3E4; }
.cr .cr-go { width: 100%; height: 48px; border: 1px solid transparent; border-radius: 16px; color: #F6E7BF; font: 500 12.5px/1 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .15em; text-indent: .15em; text-transform: uppercase; background: radial-gradient(90% 100% at 50% 0%, rgba(218,183,104,.1), transparent 65%) padding-box, linear-gradient(170deg, rgb(10,13,28), rgb(5,8,20)) padding-box, linear-gradient(160deg, rgba(218,183,104,.62), rgba(255,255,255,.1) 45%, rgba(218,183,104,.34)) border-box; box-shadow: 0 22px 56px rgba(218,183,104,.1); transition: transform .2s, opacity .3s; }
.cr .cr-go:active { transform: scale(.985); }
.cr .cr-go:disabled { opacity: .55; cursor: default; }

@keyframes crIn { from { opacity: 0; } }
@keyframes crSheen { 0% { transform: translateX(-110%); } 34%, 100% { transform: translateX(330%); } }
@keyframes crCrown { 0%, 100% { filter: drop-shadow(0 0 3px rgba(241,214,148,.5)); } 50% { filter: drop-shadow(0 0 7px rgba(255,246,220,.9)); } }
@media (max-width: 399px) {
  .cr.plus .cr-row:not(.cr-ap) .cr-price small { visibility: hidden; }
  .cr-row .cr-gift { gap: 6px; font-size: 11.5px; } .cr-gift i { padding-left: 5px; padding-right: 5px; font-size: 7px; letter-spacing: .08em; }
  .cr-cart { gap: 6px; } .cr-cart svg { width: 14px; height: 14px; } .cr-cart p { font-size: 10.8px; } .cr-cart span + span::before { margin: 0 3px; }
}
@media (max-width: 370px) { .cr-cart p { font-size: 10.3px; letter-spacing: -.01em; } }
@media (max-width: 345px) { .cr-cart p { font-size: 9px; } }
@media (prefers-reduced-motion: reduce) { .cr *, .cr *::before, .cr *::after { animation: none !important; transition-duration: .01s !important; } }
`;
