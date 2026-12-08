"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import {
  PRICING,
  MEMBERSHIP_PLANS,
  formatUsd,
  isMembershipPlan,
  type MembershipPlan,
} from "@/lib/paywallConfig";
import type { FounderStatus } from "@/lib/founderTypes";
import FounderOffer from "./FounderOffer";

/**
 * CREDITS
 *
 *   [ 1 Readings · 0 Ask Anything · 1 Replies ]      ← balance; counts up with the cart ("+2")
 *   ( Astro Plus | Astro Plus XL )                    ← visitors: the plan in three numbers + Subscribe
 *   [ Your plan · what's left this month ]            ← members: instead of the pitch (no second subscription)
 *   [ First Founders Offer ]                          ← first-time users, once, right after their first reading:
 *                                                       replaces the plan card; everything else goes dark (FounderOffer)
 *   [ Ask Anything ]  [ Signature Reading ]  [ More Replies ]   ← −/+ steppers
 *   Help AstroProXL reach the next level!
 *   [ ✦ Pledge $____ · total · Checkout ]             ← gold-and-rose card with glitter
 *
 * Prices and plan details come from lib/paywallConfig (PRICING, MEMBERSHIP_PLANS), so this panel never
 * disagrees with checkout. Balances and membership come from /api/user/credits.
 *
 *   • As the last panel in PagerContainer (<CreditsPanel embedded />): no background of its own (the pager's
 *     sky shows through), scrolls inside its slot.
 *   • On its own (<CreditsPanel onClose={…} />): full screen, dark sky, back button.
 */

type ProductId = "jxl" | "reading" | "replies";
type CreditsIntent = "voice" | "context" | null;

const MIN_PLEDGE_CENTS = 50;
const MAX_PLEDGE_CENTS = 100_000_000;
const REFERRAL_COOKIE = "aproxl_ref";
/** Where Stripe sends people back after paying. */
const RETURN_PATH = "/reading/intake";

interface Account {
  readings: number;
  jxl: number;
  replies: number;
  isMember: boolean;
  plan: MembershipPlan;
  readingsUsed: number;
  jxlUsed: number;
}

interface Product {
  id: ProductId;
  title: string;
  desc: string;
  price: number; // cents
  each?: boolean;
  premium?: boolean;
  color: string;
  glow: string;
  icon: "mic" | "orb" | "reply";
}

const PRODUCTS: Product[] = [
  {
    id: "jxl",
    title: "Ask Anything",
    desc: `Ask aloud · ${PRICING.jxl.includedReplies} replies`,
    price: PRICING.jxl.price,
    premium: true,
    color: "#F1D694",
    glow: "rgba(241,214,148,.20)",
    icon: "mic",
  },
  {
    id: "reading",
    title: "Signature Reading",
    desc: `One reading · ${PRICING.reading.includedReplies} ${PRICING.reading.includedReplies === 1 ? "reply" : "replies"}`,
    price: PRICING.reading.price,
    color: "#C4B5FD",
    glow: "rgba(139,92,246,.22)",
    icon: "orb",
  },
  {
    id: "replies",
    title: "More Replies",
    desc: "For any reading",
    price: PRICING.replies.priceEach,
    each: true,
    color: "#93C5FD",
    glow: "rgba(59,130,246,.22)",
    icon: "reply",
  },
];

const BALANCE_CELLS: Array<{ id: ProductId; label: string; color: string }> = [
  { id: "reading", label: "Readings", color: "#C4B5FD" },
  { id: "jxl", label: "Ask Anything", color: "#F1D694" },
  { id: "replies", label: "Replies", color: "#93C5FD" },
];

/** The card's copy for each plan; the numbers come from MEMBERSHIP_PLANS. */
const PLAN_EXTRAS: Record<MembershipPlan, string> = {
  plus: `${MEMBERSHIP_PLANS.plus.entitlements.savedReadingSpaces} saved readings · Gift ${MEMBERSHIP_PLANS.plus.entitlements.giftReadingsPerMonth} a month · Add Context`,
  plus_xl: `${MEMBERSHIP_PLANS.plus_xl.entitlements.savedReadingSpaces} saved readings · Gift ${MEMBERSHIP_PLANS.plus_xl.entitlements.giftReadingsPerMonth} a month · Custom themes`,
};

/** Glitter on the pledge card: [left %, top %, size px, duration s, delay s]. They twinkle in place. */
const GLITTER: Array<[number, number, number, number, number]> = [
  [8, 12, 12, 3.4, 0], [22, 88, 8, 4.1, 1.2], [38, 6, 10, 3.8, 2.3], [55, 92, 14, 4.6, 0.6],
  [70, 18, 8, 3.6, 1.8], [84, 80, 12, 4.3, 2.9], [95, 40, 10, 3.9, 0.3], [30, 50, 7, 5, 3.4],
  [63, 55, 7, 4.4, 1.5], [3, 65, 8, 4.8, 2.6], [47, 30, 5, 3.3, 0.9], [78, 48, 7, 5.2, 3.8],
];

function plural(n: number, one: string, many?: string) {
  return n === 1 ? one : many ?? `${one}s`;
}

const allowanceText = (n: number | null) => (n === null ? "∞" : String(n));

function readAccount(d: Record<string, unknown>): Account {
  const rawPlan = d.effectiveMembershipPlan ?? d.membershipPlan;
  return {
    readings: Number(d.credits ?? 0),
    jxl: Number(d.jxlCredits ?? 0),
    replies: Number(d.replyCredits ?? 0),
    isMember: d.isSubscribed === true || d.membershipStatus === "active",
    plan: isMembershipPlan(rawPlan) ? rawPlan : "plus",
    readingsUsed: Number(d.membershipReadingsUsed ?? 0),
    jxlUsed: Number(d.membershipJxlUsed ?? 0),
  };
}

function hasReferralCookie() {
  try {
    return document.cookie.split(";").some((c) => c.trim().startsWith(`${REFERRAL_COOKIE}=`));
  } catch {
    return false;
  }
}

function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Haptics are optional.
  }
}

/* ── Icons ─────────────────────────────────────────────────────────── */
function Icon({ name }: { name: Product["icon"] }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (name === "mic")
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" {...common} aria-hidden="true">
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <path d="M12 19v3" />
      </svg>
    );
  if (name === "orb")
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" {...common} aria-hidden="true">
        <circle cx="12" cy="10" r="7" />
        <path d="M8.4 15.9 7 19.5h10l-1.4-3.6" />
        <path d="M5.5 19.5h13" />
        <path d="M8.6 7.6a3.8 3.8 0 0 1 2.4-1.9" />
      </svg>
    );
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" {...common} aria-hidden="true">
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
      <path d="M8 12h.01M12 12h.01M16 12h.01" />
    </svg>
  );
}

function Crown() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 18h20M3.5 18 2 7l5.5 4L12 4l4.5 7L22 7l-1.5 11" />
    </svg>
  );
}

const MINUS = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>;
const PLUS = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;

/* ══════════════════════════════════════════════════════════════════ */
export default function CreditsPanel({
  onClose,
  embedded = false,
  initialIntent = null,
  onManagePlan,
  founder = null,
  isActive = true,
  onFounderClosed,
}: {
  onClose?: () => void;
  embedded?: boolean;
  /** The First Founders Offer, when it's live for this user (from GET /api/founder/offer). */
  founder?: FounderStatus | null;
  /** True while this panel is on screen (the pager passes it). Leaving ends the founders offer. */
  isActive?: boolean;
  /** Called when the founders offer ends, so the pager stops passing it. */
  onFounderClosed?: () => void;
  /**
   * Opens wherever members change or cancel their plan (e.g. a Stripe billing portal). Members must not
   * go through a new subscription checkout, which would start a second subscription. Without this prop
   * the "Change plan" button is hidden.
   */
  onManagePlan?: () => void;
  /**
   * When the panel opens from a locked feature tap, the matching item adds itself after a short beat,
   * so the arrival feels intentional: "voice" adds one Ask Anything, "context" shows Astro Plus.
   */
  initialIntent?: CreditsIntent;
}) {
  const [account, setAccount] = useState<Account | null>(null);
  const [cart, setCart] = useState<Record<ProductId, number>>({ jxl: 0, reading: 0, replies: 0 });
  const [pledge, setPledge] = useState("");
  const [tier, setTier] = useState<MembershipPlan>("plus");
  const [loading, setLoading] = useState<"cart" | "subscribe" | null>(null);
  const [error, setError] = useState("");
  const [hasReferral, setHasReferral] = useState(false);
  const [bumped, setBumped] = useState<Record<ProductId, number>>({ jxl: 0, reading: 0, replies: 0 });
  const rootRef = useRef<HTMLDivElement | null>(null);

  /* ── Account ── */
  const fetchAccount = useCallback(async () => {
    try {
      const res = await fetch("/api/user/credits", { cache: "no-store" });
      if (!res.ok) return;
      setAccount(readAccount(await res.json()));
    } catch {
      // The balance stays hidden if this endpoint is unavailable.
    }
  }, []);

  useEffect(() => {
    void fetchAccount();
    setHasReferral(hasReferralCookie());
  }, [fetchAccount]);

  // Coming back from Stripe in another tab: refresh while the webhook lands.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void fetchAccount();
      window.setTimeout(() => void fetchAccount(), 3000);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [fetchAccount]);

  /* ── Cart ── */
  const step = useCallback((id: ProductId, by: number) => {
    setCart((c) => ({ ...c, [id]: Math.max(0, c[id] + by) }));
    setBumped((b) => ({ ...b, [id]: b[id] + 1 }));
    setError("");
    buzz(by > 0 ? 8 : 6);
  }, []);

  // A locked-feature tap on Your Day: the requested item adds itself once the panel is on screen.
  const intentApplied = useRef(false);
  useEffect(() => {
    if (!initialIntent || intentApplied.current) return;
    intentApplied.current = true;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      if (initialIntent === "voice") step("jxl", 1);
      if (initialIntent === "context") setTier("plus");
    }, reduce ? 0 : 550);
    return () => window.clearTimeout(timer);
  }, [initialIntent, step]);

  const pledgeCents = useMemo(() => {
    const n = Number(pledge.replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) ? Math.max(0, Math.round(n * 100)) : 0;
  }, [pledge]);
  const pledgeTooBig = pledgeCents > MAX_PLEDGE_CENTS;
  const pledgeTooSmall = pledgeCents > 0 && pledgeCents < MIN_PLEDGE_CENTS;
  // The checkout route refuses any pledge while a referral discount is active (so the pledge isn't discounted).
  const referralClash = hasReferral && pledgeCents > 0;

  const items = cart.jxl + cart.reading + cart.replies;
  const subtotal = PRODUCTS.reduce((sum, p) => sum + cart[p.id] * p.price, 0);
  const total = subtotal + Math.min(pledgeCents, MAX_PLEDGE_CENTS);
  const summary =
    items === 0
      ? pledgeCents > 0 ? "Pledge" : "Nothing selected"
      : `${items} ${plural(items, "item")}${pledgeCents > 0 ? " + pledge" : " selected"}`;
  const pledgeError = pledgeTooBig ? "The maximum pledge is $1,000,000.00" : pledgeTooSmall ? "The minimum pledge is $0.50" : "";
  const canCheckout = total > 0 && !pledgeTooBig && !pledgeTooSmall && !referralClash && loading === null;

  const goToCheckout = async (kind: "cart" | "subscribe", body: Record<string, unknown>) => {
    if (loading) return;
    setLoading(kind);
    setError("");
    buzz(10);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, returnUrl: `${window.location.origin}${RETURN_PATH}` }),
      });
      const data = await res.json().catch(() => null);
      if (data?.url) {
        window.location.href = data.url;
        return;
      }
      setError(data?.error || "Couldn't start checkout. Try again.");
    } catch {
      setError("Couldn't reach checkout. Check your connection and try again.");
    }
    setLoading(null);
  };

  const handleCheckout = () => {
    if (!canCheckout) return;
    void goToCheckout("cart", {
      mode: "cart",
      items: PRODUCTS.filter((p) => cart[p.id] > 0).map((p) => ({ id: p.id, quantity: cart[p.id] })),
      pledgeAmountCents: pledgeCents,
    });
  };

  const handleSubscribe = () => void goToCheckout("subscribe", { mode: "subscription", membershipPlan: tier });

  /* ── Membership view ── */
  const isMember = account?.isMember === true;
  const founderOn = !!founder?.live && !isMember;
  const showMemberCard = isMember;
  const plan = MEMBERSHIP_PLANS[tier];
  const myPlan = account ? MEMBERSHIP_PLANS[account.plan] : MEMBERSHIP_PLANS.plus;
  const myReadingsAllowance = myPlan.entitlements.readingsPerMonth;
  const myJxlAllowance = myPlan.entitlements.jxlPerMonth;
  const readingsLeft = myReadingsAllowance === null ? null : Math.max(0, myReadingsAllowance - (account?.readingsUsed ?? 0));
  const jxlLeft = myJxlAllowance === null ? null : Math.max(0, myJxlAllowance - (account?.jxlUsed ?? 0));

  // In the pager: hide only this panel's scrollbar (same as the other panels).
  useEffect(() => {
    if (!embedded) return;
    const panel = rootRef.current?.closest<HTMLElement>("[data-pager-panel]");
    if (!panel) return;
    panel.classList.add("cp-panel-no-scrollbar");
    return () => panel.classList.remove("cp-panel-no-scrollbar");
  }, [embedded]);

  const balanceOf = (id: ProductId) => (id === "reading" ? account?.readings : id === "jxl" ? account?.jxl : account?.replies) ?? 0;

  return (
    <div ref={rootRef} className={`cp${embedded ? " cp-embedded" : ""}${founderOn ? " founder-on" : ""}`}>
      <style>{css}</style>

      {!embedded && (
        <button type="button" onClick={onClose} aria-label="Back" className="cp-back">
          <ChevronLeft size={18} />
        </button>
      )}

      <main className="cp-flow" aria-label="Credits">
        {/* ── Balance: counts up with the cart ── */}
        {(account || founderOn) && (
          <section className="cp-wallet" aria-label="Your balance">
            <div className="cp-wallet-in">
              {BALANCE_CELLS.map(({ id, label, color }, i) => {
                const adding = cart[id];
                const shown = balanceOf(id) + adding;
                return (
                  <React.Fragment key={id}>
                    {i > 0 && <span className="cp-vdiv" aria-hidden="true" />}
                    <div className="cp-cell">
                      <p
                        key={`${id}-${bumped[id]}`}
                        className={`cp-cell-num${adding > 0 ? " adding" : ""}${bumped[id] > 0 ? " bump" : ""}`}
                        style={{ color }}
                        aria-label={adding > 0 ? `${shown} ${label} after checkout (${balanceOf(id)} now, ${adding} in your cart)` : `${shown} ${label}`}
                      >
                        {founderOn ? "∞" : shown}
                        <span className="cp-add" aria-hidden="true">{adding > 0 ? `+${adding}` : ""}</span>
                      </p>
                      <p className="cp-label" aria-hidden="true">{label}</p>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Membership ── */}
        {founderOn && founder ? (
          <FounderOffer
            offer={founder}
            isActive={isActive}
            onClosed={() => onFounderClosed?.()}
          />
        ) : showMemberCard ? (
          <section className={`cp-member cp-my-plan${account?.plan === "plus_xl" ? " xl" : ""}`} aria-label="Your plan">
            <div className="cp-ring">
              <div className="cp-face">
                <div className="cp-m-head">
                  <div className="cp-crown"><Crown /></div>
                  <div className="cp-m-name-wrap">
                    <p className="cp-eyebrow">Your plan</p>
                    <p className="cp-m-name">{myPlan.name}</p>
                  </div>
                  {onManagePlan && (
                    <button type="button" className="cp-change" onClick={onManagePlan}>
                      Change plan
                    </button>
                  )}
                </div>
                <div className="cp-perks">
                  <div className="cp-perk">
                    <b>{allowanceText(readingsLeft)}</b>
                    <span>{readingsLeft === null ? <>Readings<br />unlimited</> : <>Readings<br />left of {myReadingsAllowance}</>}</span>
                  </div>
                  <div className="cp-perk">
                    <b>{allowanceText(jxlLeft)}</b>
                    <span>{jxlLeft === null ? <>Ask Anything<br />unlimited</> : <>Ask Anything<br />left of {myJxlAllowance}</>}</span>
                  </div>
                  <div className="cp-perk">
                    <b>{myPlan.entitlements.repliesPerConversation}</b>
                    <span>Replies with<br />every reading</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className={`cp-member${tier === "plus_xl" ? " xl" : ""}`} aria-label="Membership">
            <div className="cp-aura" aria-hidden="true" />
            <div className="cp-ring">
              <div className="cp-face">
                <div className="cp-switch" role="radiogroup" aria-label="Choose a membership">
                  {(["plus", "plus_xl"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={tier === key}
                      onClick={() => { setTier(key); buzz(6); }}
                    >
                      {MEMBERSHIP_PLANS[key].name}
                    </button>
                  ))}
                </div>
                <div className="cp-m-head">
                  <div className="cp-crown"><Crown /></div>
                  <div className="cp-m-name-wrap">
                    <p className="cp-m-name">{plan.name}</p>
                    <p className="cp-m-tag">{plan.tagline}</p>
                  </div>
                  <div className="cp-m-price">
                    <b>{formatUsd(plan.price)}</b>
                    <small>per month</small>
                  </div>
                </div>
                <div className="cp-perks">
                  <div className="cp-perk">
                    <b>{allowanceText(plan.entitlements.readingsPerMonth)}</b>
                    <span>Readings<br />a month</span>
                  </div>
                  <div className="cp-perk">
                    <b>{allowanceText(plan.entitlements.jxlPerMonth)}</b>
                    <span>Ask Anything<br />a month</span>
                  </div>
                  <div className="cp-perk">
                    <b>{plan.entitlements.repliesPerConversation}</b>
                    <span>Replies with<br />every reading</span>
                  </div>
                </div>
                <p className="cp-extras">{PLAN_EXTRAS[tier]}</p>
                <button
                  type="button"
                  className="cp-pill cp-subscribe"
                  onClick={handleSubscribe}
                  disabled={loading !== null}
                >
                  {loading === "subscribe" ? "Opening…" : "Subscribe"}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ── Credits ── */}
        <div className="cp-products">
          {PRODUCTS.map((p) => {
            const qty = cart[p.id];
            return (
              <div
                key={p.id}
                className={`cp-prod${p.premium ? " premium" : ""}${qty > 0 ? " on" : ""}`}
                style={{ "--c": p.color, "--g": p.glow } as React.CSSProperties}
              >
                <div className="cp-prod-face">
                  <span className="cp-prod-icon" aria-hidden="true"><Icon name={p.icon} /></span>
                  <div className="cp-prod-text">
                    <p className="cp-prod-title">{p.title}</p>
                    <p className="cp-prod-desc">{p.desc}</p>
                    <p className="cp-prod-price">
                      {formatUsd(p.price)}{p.each ? " each" : ""}
                      {p.premium && <span className="cp-tag">Premium</span>}
                    </p>
                  </div>
                  <div className="cp-stepper">
                    <button type="button" className="cp-step" aria-label={`Remove one ${p.title}`} onClick={() => step(p.id, -1)} disabled={qty <= 0}>
                      {MINUS}
                    </button>
                    <span className="cp-qty" aria-live="polite">{qty}</span>
                    <button type="button" className="cp-step" aria-label={`Add one ${p.title}`} onClick={() => step(p.id, 1)}>
                      {PLUS}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <p className="cp-pitch">Help <b>AstroProXL</b> reach the next level!</p>

        {/* ── Pledge + checkout ── */}
        <section className={`cp-prod cp-pledge${pledgeCents > 0 ? " on" : ""}`} aria-label="Pledge and checkout">
          <span className="cp-glitter" aria-hidden="true">
            {GLITTER.map(([x, y, s, d, w], i) => (
              <i key={i} style={{ left: `${x}%`, top: `${y}%`, "--s": `${s}px`, "--d": `${d}s`, "--w": `${w}s` } as React.CSSProperties} />
            ))}
          </span>
          <div className="cp-pledge-body">
            <label className="cp-pledge-row" htmlFor="cp-pledge">
              <span className="cp-pledge-star" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2.5c.4 4.6 2.4 7.1 7 7.5-4.6.4-6.6 2.9-7 7.5-.4-4.6-2.4-7.1-7-7.5 4.6-.4 6.6-2.9 7-7.5Z" />
                  <path d="M19 15.5c.2 1.9 1 2.8 2.8 3-1.8.2-2.6 1.1-2.8 3-.2-1.9-1-2.8-2.8-3 1.8-.2 2.6-1.1 2.8-3Z" opacity=".7" />
                </svg>
              </span>
              <span className="cp-pledge-title">Pledge</span>
              <span className="cp-pledge-line">
                <span>$</span>
                <input
                  id="cp-pledge"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  data-no-swipe
                  value={pledge}
                  onChange={(e) => { setPledge(e.target.value); setError(""); }}
                  aria-label="Pledge amount in dollars, in support of AstroProXL"
                />
              </span>
            </label>
            <div className="cp-cart">
              <div>
                <p className="cp-label">{summary}</p>
                <p className="cp-total">{formatUsd(total)}</p>
              </div>
              <button type="button" className="cp-pill cp-go" onClick={handleCheckout} disabled={!canCheckout}>
                {loading === "cart" ? "One moment…" : "Checkout"}
              </button>
            </div>
            {hasReferral && (
              <p className={`cp-ref${referralClash ? " warn" : ""}`}>
                {referralClash
                  ? "Your referral discount is for credits, so a pledge can't share this checkout. Check out your credits first, then come back to pledge."
                  : "Your referral discount is applied to credits at checkout."}
              </p>
            )}
          </div>
        </section>

        {(pledgeError || error) && <p className="cp-error" role="alert">{pledgeError || error}</p>}
      </main>
    </div>
  );
}

/* Matches the approved preview (Credits Panel v2). Typefaces come from layout.tsx. */
const css = `
  .cp-panel-no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
  .cp-panel-no-scrollbar::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
  @property --cp-ang { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
  @keyframes cpOrbit { to { --cp-ang: 360deg; } }
  @keyframes cpBreathe { 0%, 100% { opacity: .4; } 50% { opacity: .72; } }
  @keyframes cpTwinkle { 0%, 100% { transform: scale(1) rotate(0); opacity: .85; } 50% { transform: scale(1.1) rotate(8deg); opacity: 1; } }
  @keyframes cpGlint { 0%, 100% { opacity: .08; transform: scale(.5) rotate(0); } 45% { opacity: .15; transform: scale(.6) rotate(0); } 70% { opacity: 1; transform: scale(1) rotate(25deg); } 85% { opacity: .5; transform: scale(.8) rotate(35deg); } }
  @keyframes cpBump { 0% { transform: scale(1); } 40% { transform: scale(1.18); } 100% { transform: scale(1); } }

  .cp {
    --display: var(--font-display), "Cormorant Garamond", Georgia, serif;
    --caps: var(--font-caps), Cinzel, Georgia, serif;
    --gold: #F1D694; --muted: #8b98ad; --soft: #a3afc2;
    position: fixed; inset: 0; z-index: 50; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch;
    background: linear-gradient(180deg, #061120 0%, #050816 44%, #040611 100%);
    color: #F1F5F9; font-family: var(--display); scrollbar-width: none;
  }
  .cp::-webkit-scrollbar { display: none; }
  .cp.cp-embedded { position: relative; inset: auto; z-index: auto; min-height: 100%; overflow: visible; background: transparent; }
  .cp *, .cp *::before, .cp *::after { box-sizing: border-box; }
  :where(.cp) p { margin: 0; }
  :where(.cp) button { font: inherit; -webkit-tap-highlight-color: transparent; }
  .cp button:focus-visible, .cp input:focus-visible { outline: 2px solid rgba(241,214,148,.8); outline-offset: 3px; }

  .cp-back { position: fixed; z-index: 60; left: 14px; top: calc(env(safe-area-inset-top) + 10px); width: 40px; height: 40px; display: grid; place-items: center;
    border-radius: 50%; border: 1px solid rgba(255,255,255,.1); background: rgba(5,8,22,.6); color: #cbd5e1; cursor: pointer; backdrop-filter: blur(8px); }

  .cp-flow { position: relative; z-index: 1; max-width: 430px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px;
    padding: calc(env(safe-area-inset-top) + 8px) clamp(12px, 4vw, 16px) calc(env(safe-area-inset-bottom) + 48px); }
  .cp-eyebrow { font-family: var(--caps); font-size: 9.5px; font-weight: 600; letter-spacing: .26em; text-transform: uppercase; color: var(--t, var(--gold)); }
  .cp-label { font-family: var(--caps); font-size: 9.5px; font-weight: 600; letter-spacing: .2em; text-transform: uppercase; color: var(--muted); }

  /* Balance */
  .cp-wallet { padding: 1px; border-radius: 22px; background: linear-gradient(150deg, rgba(241,214,148,.55), rgba(241,214,148,.12) 35%, rgba(255,255,255,.08) 60%, rgba(241,214,148,.45));
    box-shadow: -16px 20px 46px rgba(218,183,104,.12), 16px 24px 52px rgba(196,181,253,.10), 0 20px 48px rgba(0,0,0,.45); }
  .cp-wallet-in { display: flex; height: 46px; overflow: hidden; border-radius: 21px;
    background: radial-gradient(90% 120% at 0% 0%, rgba(218,183,104,.18), transparent 60%), linear-gradient(170deg, rgba(14,15,28,.98), rgba(7,8,18,.98)); }
  .cp-cell { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 6px; }
  .cp-cell .cp-label { font-size: 9px; letter-spacing: .12em; white-space: nowrap; }
  .cp-vdiv { width: 1px; margin: 10px 0; background: linear-gradient(180deg, transparent, rgba(255,255,255,.14), transparent); }
  .cp-cell-num { position: relative; font-size: 22px; font-weight: 500; line-height: 1; white-space: nowrap; font-variant-numeric: lining-nums tabular-nums; transition: text-shadow .4s; }
  .cp-add { display: inline-block; margin-left: 1px; vertical-align: 9px; font-family: var(--caps); font-size: 9.5px; font-weight: 600; letter-spacing: .02em; opacity: 0; transform: translateY(3px); transition: opacity .3s, transform .3s; }
  .cp-cell-num.adding { text-shadow: 0 0 12px currentColor; }
  .cp-cell-num.adding .cp-add { opacity: .9; transform: none; }
  .cp-cell-num.bump { animation: cpBump .45s ease-out; }

  /* Membership */
  .cp-member { position: relative;
    --t: #F1D694; --edge: rgba(241,214,148,.5); --glow: rgba(218,183,104,.20);
    --ring: conic-gradient(from var(--cp-ang), rgba(255,255,255,.94), rgba(255,255,255,.7) 54deg, #F1D694 96deg, #DAB768 135deg, #F1D694 176deg, rgba(255,255,255,.96) 226deg, rgba(193,151,67,.86) 296deg, rgba(255,255,255,.94));
    --aura: conic-gradient(from var(--cp-ang), rgba(255,255,255,.7), rgba(255,239,195,.35) 60deg, #DAB768 115deg, #F1D694 150deg, rgba(255,255,255,.3) 175deg, rgba(255,255,255,.8) 228deg, rgba(193,151,67,.8) 296deg, rgba(255,255,255,.7)); }
  .cp-member.xl { --t: #DCE7F8; --edge: rgba(171,196,232,.55); --glow: rgba(140,171,219,.22);
    --ring: conic-gradient(from var(--cp-ang), #fff, rgba(171,196,232,.8) 72deg, rgba(255,255,255,.72) 136deg, rgba(226,235,248,.98) 210deg, rgba(140,171,219,.76) 292deg, #fff);
    --aura: conic-gradient(from var(--cp-ang), rgba(255,255,255,.75), rgba(171,196,232,.5) 90deg, rgba(255,255,255,.3) 180deg, rgba(140,171,219,.7) 280deg, rgba(255,255,255,.75)); }
  .cp-aura { position: absolute; inset: 0; border-radius: 26px; background: var(--aura); filter: blur(18px); transform: scale(1.02); animation: cpOrbit 8s linear infinite, cpBreathe 4.5s ease-in-out infinite; }
  .cp-ring { position: relative; padding: 1.25px; border-radius: 24px; background: var(--ring); box-shadow: 0 16px 38px rgba(0,0,0,.46); animation: cpOrbit 8s linear infinite; }
  .cp-my-plan .cp-ring { animation-duration: 14s; }
  .cp-face { border-radius: 22.75px; padding: 18px 18px 16px;
    background: radial-gradient(90% 70% at 50% 120%, var(--glow), transparent 62%), radial-gradient(circle at 50% -60%, rgba(255,255,255,.10), transparent 66%), linear-gradient(145deg, rgba(19,18,24,.97), rgba(7,10,21,.98)); }
  .cp-switch { display: grid; grid-template-columns: 1fr 1fr; padding: 4px; margin-bottom: 14px; border-radius: 999px; border: 1px solid rgba(203,213,225,.14);
    background: linear-gradient(90deg, rgba(15,19,34,.94), rgba(5,8,19,.98)); box-shadow: inset 0 1px 0 rgba(255,255,255,.055); }
  .cp-switch button { height: 36px; border: 0; border-radius: 999px; cursor: pointer; background: transparent; color: #64748B; opacity: .75;
    font-family: var(--caps); font-size: 9.5px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; transition: all .4s; }
  .cp-switch button[aria-checked="true"] { color: #fff; opacity: 1; background: linear-gradient(145deg, rgba(255,255,255,.12), var(--glow)); box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 0 14px var(--glow); }
  .cp-m-head { display: flex; align-items: center; gap: 14px; }
  .cp-crown { width: 46px; height: 46px; flex: none; border-radius: 14px; display: grid; place-items: center; color: var(--t);
    border: 1px solid var(--edge); background: rgba(0,0,0,.25); box-shadow: 0 0 18px var(--glow), inset 0 0 12px var(--glow); }
  .cp-m-name-wrap { flex: 1; min-width: 0; }
  .cp-m-name { margin-top: 2px !important; font-size: 28px; font-weight: 500; line-height: 1.05; color: #fff; }
  .cp-m-tag { margin-top: 3px !important; font-size: 14.5px; font-style: italic; line-height: 1.3; color: #b9c5d8; }
  .cp-m-price { text-align: right; }
  .cp-m-price b { display: block; font-size: 28px; font-weight: 500; line-height: 1; color: #fff; font-variant-numeric: lining-nums; }
  .cp-m-price small { display: block; margin-top: 3px; font-family: var(--caps); font-size: 9px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--muted); }
  .cp-change { flex: none; height: 44px; padding: 0 14px; border-radius: 999px; cursor: pointer; border: 1px solid rgba(255,255,255,.14); background: transparent; color: var(--soft);
    font-family: var(--caps); font-size: 9.5px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; }
  .cp-perks { margin-top: 14px; display: flex; padding: 10px 0; border-top: 1px solid rgba(255,255,255,.07); border-bottom: 1px solid rgba(255,255,255,.07); }
  .cp-perk { flex: 1; text-align: center; }
  .cp-perk + .cp-perk { border-left: 1px solid rgba(255,255,255,.06); }
  .cp-perk b { display: block; font-size: 30px; font-weight: 500; line-height: 1; color: var(--t); font-variant-numeric: lining-nums; }
  .cp-perk span { display: block; margin-top: 5px; font-family: var(--caps); font-size: 8.5px; font-weight: 600; letter-spacing: .12em; line-height: 1.45; text-transform: uppercase; color: var(--muted); }
  .cp-extras { margin-top: 10px !important; text-align: center; font-size: 14px; font-style: italic; color: var(--soft); }
  .cp-pill { height: 48px; border-radius: 999px; cursor: pointer; font-family: var(--caps); font-size: 10.5px; font-weight: 600; letter-spacing: .26em; text-transform: uppercase; transition: transform .2s, opacity .3s; }
  .cp-pill:active { transform: scale(.96); }
  .cp-subscribe { margin-top: 14px; width: 100%; border: 1px solid rgba(255,255,255,.22); color: #F8FAFC;
    background: linear-gradient(145deg, rgba(255,255,255,.07), rgba(255,255,255,.02)); box-shadow: inset 0 1px 0 rgba(255,255,255,.08); }
  .cp-subscribe:disabled { opacity: .5; cursor: default; }

  /* Credit rows */
  .cp-products { display: flex; flex-direction: column; gap: 10px; }
  .cp-prod { padding: 1px; border-radius: 20px; background: rgba(255,255,255,.09); box-shadow: 0 14px 30px rgba(0,0,0,.4); transition: background .5s, box-shadow .5s; }
  .cp-prod.premium { background: linear-gradient(150deg, rgba(241,214,148,.26), rgba(255,255,255,.06) 45%, rgba(241,214,148,.18)); }
  .cp-prod.on { background: linear-gradient(150deg, var(--c), rgba(255,255,255,.08) 45%, var(--c)); box-shadow: 0 0 18px var(--g), 0 0 34px var(--g), 0 14px 30px rgba(0,0,0,.4); }
  .cp-prod-face { display: flex; align-items: center; gap: 12px; padding: 12px 8px 12px 14px; border-radius: 19px;
    background: radial-gradient(90% 120% at 50% 130%, var(--g), transparent 62%), linear-gradient(145deg, rgba(19,18,24,.96), rgba(7,10,21,.97)); }
  .cp-prod-icon { width: 42px; height: 42px; flex: none; display: grid; place-items: center; border-radius: 50%; color: var(--c);
    background: radial-gradient(closest-side, var(--g), transparent); filter: drop-shadow(0 0 6px var(--g)); }
  .cp-prod-text { flex: 1; min-width: 0; }
  .cp-prod-title { font-size: 18.5px; font-weight: 600; line-height: 1.1; color: var(--c); white-space: nowrap; }
  .cp-prod-desc { margin-top: 3px !important; font-size: 14px; font-style: italic; line-height: 1.25; color: var(--soft); }
  .cp-prod-price { margin-top: 4px !important; font-family: var(--caps); font-size: 10px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: rgba(241,214,148,.85); }
  .cp-tag { margin-left: 8px; padding: 2px 7px 1px; border-radius: 999px; border: 1px solid rgba(241,214,148,.45); color: #F6E3B4; font-size: 8.5px; letter-spacing: .18em; box-shadow: 0 0 10px rgba(241,214,148,.18); vertical-align: 1px; }
  .cp-stepper { display: flex; align-items: center; }
  .cp-step { width: 44px; height: 44px; display: grid; place-items: center; padding: 0; border-radius: 50%; cursor: pointer;
    border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.03); color: var(--c); transition: transform .15s, opacity .3s; }
  .cp-step:active { transform: scale(.92); }
  .cp-step:disabled { cursor: default; border-color: rgba(255,255,255,.06); color: rgba(148,163,184,.3); }
  .cp-qty { width: 36px; text-align: center; font-size: 22px; font-weight: 500; color: #fff; font-variant-numeric: lining-nums tabular-nums; }

  /* Pitch */
  .cp-pitch { margin: 8px 0 !important; text-align: center; white-space: nowrap; font-size: 17px; font-style: italic; line-height: 1.3; color: #d8cfbd; }
  .cp-pitch b { font-style: normal; font-weight: 600; color: var(--gold); }

  /* Pledge + checkout */
  .cp-pledge { position: relative; isolation: isolate;
    background: linear-gradient(150deg, rgba(241,214,148,.42), rgba(255,255,255,.06) 40%, rgba(253,164,175,.28) 75%, rgba(241,214,148,.34)); }
  .cp-pledge.on { box-shadow: 0 0 18px rgba(241,214,148,.18), 0 0 34px rgba(253,164,175,.14), 0 14px 30px rgba(0,0,0,.4); }
  .cp-pledge-body { border-radius: 19px; overflow: hidden;
    background: radial-gradient(70% 90% at 0% 0%, rgba(241,214,148,.14), transparent 60%), radial-gradient(70% 90% at 100% 110%, rgba(253,164,175,.12), transparent 60%), linear-gradient(145deg, rgba(19,18,24,.96), rgba(7,10,21,.97)); }
  .cp-pledge-row { display: flex; align-items: center; gap: 12px; padding: 12px 18px 12px 12px; cursor: text; }
  .cp-pledge-star { position: relative; width: 34px; height: 34px; flex: none; display: grid; place-items: center; color: #F6E3B4; filter: drop-shadow(0 0 6px rgba(241,214,148,.6)); }
  .cp-pledge-star svg { position: relative; z-index: 1; animation: cpTwinkle 3.2s ease-in-out infinite; }
  .cp-pledge-star::before { content: ""; position: absolute; inset: -6px; border-radius: 50%;
    background: conic-gradient(from var(--cp-ang), rgba(241,214,148,0), rgba(241,214,148,.55), rgba(253,164,175,.35), rgba(255,255,255,.5), rgba(241,214,148,0) 70%, rgba(241,214,148,.4), rgba(241,214,148,0));
    filter: blur(7px); opacity: .7; animation: cpOrbit 6s linear infinite, cpBreathe 3.6s ease-in-out infinite; }
  .cp-pledge-title { font-size: 18.5px; font-weight: 600; line-height: 1.1; color: #F6D9B4; }
  .cp-pledge-line { flex: 0 0 auto; width: 120px; display: flex; align-items: baseline; gap: 6px; padding-bottom: 3px; border-bottom: 1px solid rgba(241,214,148,.4); }
  .cp-pledge-line:focus-within { border-bottom-color: rgba(241,214,148,.85); box-shadow: 0 6px 10px -8px rgba(241,214,148,.6); }
  .cp-pledge-line span { font-size: 21px; font-weight: 500; color: rgba(241,214,148,.85); }
  .cp-pledge-line input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; padding: 0; color: #fff; font-family: var(--display); font-size: 21px; font-weight: 500; font-variant-numeric: lining-nums tabular-nums; }
  .cp-pledge-line input:focus-visible { outline: none; }
  .cp-cart { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px 12px 18px; border-top: 1px solid rgba(255,255,255,.07); }
  .cp-total { margin-top: 3px !important; font-size: 34px; font-weight: 500; line-height: 1; color: #fff; font-variant-numeric: lining-nums tabular-nums; }
  .cp-go { padding: 0 22px; border: 1px solid rgba(241,214,148,.55); color: #F6E3B4;
    background: radial-gradient(90% 140% at 50% -40%, rgba(241,214,148,.22), transparent 60%), linear-gradient(180deg, rgba(14,15,28,.95), rgba(7,8,18,.95));
    box-shadow: 0 0 22px rgba(241,214,148,.18), inset 0 1px 0 rgba(255,246,236,.12); }
  .cp-go:disabled { cursor: default; opacity: .35; box-shadow: none; }
  .cp-ref { padding: 0 18px 12px; font-size: 14px; font-style: italic; line-height: 1.35; color: #F6E3B4; }
  .cp-ref.warn { color: #fcd5a5; }
  .cp-glitter { position: absolute; inset: -6px; pointer-events: none; z-index: 2; }
  .cp-glitter i { position: absolute; width: var(--s); height: var(--s); opacity: 0;
    background: radial-gradient(closest-side, #fff, rgba(255,240,205,.9) 30%, transparent 70%);
    clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%);
    filter: drop-shadow(0 0 4px rgba(255,236,190,.95)) drop-shadow(0 0 8px rgba(241,214,148,.6));
    animation: cpGlint var(--d) ease-in-out var(--w) infinite; }
  .cp-error { text-align: center; font-family: var(--caps); font-size: 9.5px; letter-spacing: .16em; text-transform: uppercase; color: #fca5a5; }

  /* First Founders Offer: everything except the offer and its Exit button goes dark, under a veil.
     The balance stays faintly visible, showing ∞ (what membership feels like). */
  .cp-flow > * { transition: opacity .9s cubic-bezier(.4,0,.2,1), filter .9s cubic-bezier(.4,0,.2,1); }
  .cp.founder-on .cp-flow > :not(.fo):not(.fo-exit):not(.fo-error) { opacity: .07; filter: blur(1.5px); pointer-events: none; }
  .cp.founder-on .cp-flow > .cp-wallet { opacity: .3; filter: blur(.4px); }
  .cp-flow::before { content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none; opacity: 0;
    background: radial-gradient(120% 80% at 50% 45%, rgba(0,0,0,.55), rgba(0,0,0,.8)); transition: opacity .9s cubic-bezier(.4,0,.2,1); }
  .cp.founder-on .cp-flow::before { opacity: 1; }
  .cp.founder-on .cp-back { opacity: 0; pointer-events: none; }

  @media (prefers-reduced-motion: reduce) {
    .cp-aura, .cp-ring, .cp-pledge-star svg, .cp-pledge-star::before, .cp-cell-num.bump { animation: none !important; }
    .cp-glitter i { animation: none; opacity: .6; transform: scale(.7); }
  }
`;