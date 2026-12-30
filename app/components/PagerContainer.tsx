// FILE: app/components/PagerContainer.tsx
"use client";

import React, { useState, useRef, useCallback, useEffect, useLayoutEffect } from "react";
import { useRouter } from "next/navigation";
import { loadStripe } from "@stripe/stripe-js";
import { EmbeddedCheckoutProvider, EmbeddedCheckout } from "@stripe/react-stripe-js";
import DailyPanel from "./DailyPanel";
import BirthChartPanel from "./BirthChartPanel";
import MembersPanel from "./MembersPanel";
import CreditsPanel from "./CreditsPanel";
import SavedReadingsView from "./SavedReadingsView";
import StarfieldBackground from "./StarfieldBackground";
import { migrateChartV2, clearIntake, clearReading, saveIntake, localDayKey } from "@/lib/chartStore";
import type { StoredIntake } from "@/lib/chartStore";
import { PRICING } from "@/lib/paywallConfig";
import { FOUNDER_HANDOFF_KEY, type FounderStatus } from "@/lib/founderTypes";

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!);

// ── Shared with DailyPanel ────────────────────────────────────────────────────
export interface UserStatus {
  credits: number;
  jxlCredits: number;

  isSubscribed: boolean;

  effectiveMembershipPlan:
    | "plus"
    | "plus_xl"
    | null;

  membershipJxlUsed: number;

  membershipEntitlements: {
    readingsPerMonth: number | null;
    jxlPerMonth: number | null;

    voiceReading: boolean;
    addContext: boolean;
    extendedSavedReading: boolean;
    customThemes: boolean;
    commissionAccess: boolean;
  } | null;

  readingsCompleted: number;
  onCooldown: boolean;
  cooldownExpiresAt: string | null;
  canBypass: boolean;
  pwaFreeReadingUsed?: boolean;
}

function normalizeUserStatus(data: any): UserStatus {
  return {
    credits: Number(data?.credits ?? 0),
    jxlCredits: Number(data?.jxlCredits ?? 0),

    isSubscribed: data?.isSubscribed === true,

    effectiveMembershipPlan:
      data?.effectiveMembershipPlan === "plus" ||
      data?.effectiveMembershipPlan === "plus_xl"
        ? data.effectiveMembershipPlan
        : null,

    membershipJxlUsed:
      Number(data?.membershipJxlUsed ?? 0),

    membershipEntitlements:
      data?.membershipEntitlements ?? null,

    readingsCompleted:
      Number(data?.readingsCompleted ?? 0),

    onCooldown:
      data?.onCooldown === true,

    cooldownExpiresAt:
      data?.cooldownExpiresAt ?? null,

    canBypass:
      data?.canBypass === true,

    pwaFreeReadingUsed:
      data?.pwaFreeReadingUsed === true,
  };
}

/** A reading request from a panel: what saveIntake stores. */
export type ReadingIntake = Omit<StoredIntake, "savedAt">;

/**
 * How startReading ended. "started": on its way to the reading (or to Stripe's own page). "checkout": no credits,
 * so the embedded checkout opened over the app; the panel should go back to rest. { error }: nothing happened.
 */
export type StartReadingResult = "started" | "checkout" | { error: string };

/** What Your Day tells the sky: a reading held, someone asking aloud, the voice slide on screen. */
export interface SkyState {
  focus: boolean;
  voice: "holding" | "on" | null;
  voiceMode: boolean;
}

/**
 * PAGER — five panels in a circular loop:
 *
 *   Your Day ⇄ Birth Chart ⇄ Your Readings ⇄ Credits ⇄ Members ⇄ Your Day
 *
 * No duplicate components are mounted. The panels are cyclically reordered after each
 * completed swipe while transitions are disabled for one frame. One slot is rendered per
 * panel (previous, current, then the rest in loop order), so every panel stays mounted
 * and keeps its state while offscreen. Only slots 0–2 are ever on screen.
 *
 * Each panel sets its own sky darkness (SKY_DIM); the stars stay bright.
 */
const DIRECTION_LOCK_THRESHOLD = 12;
const SWIPE_COMMIT_THRESHOLD = 70;
const HORIZONTAL_DOMINANCE_RATIO = 1.4;

type GestureAxis = "undecided" | "horizontal" | "vertical";

type CreditsIntent = "voice" | "context" | null;

// Panel positions in the loop.
const PANEL = {
  daily: 0,
  birthChart: 1,
  readings: 2,
  credits: 3,
  members: 4,
} as const;

const TOTAL_PANELS = 5;

// How dark the sky gets on each panel (0 = full sky, 1 = black). Indexed by PANEL.
// Your Readings now shares Your Day's full sky: its see-through cards, the dashboard's glow and the
// blurred text behind the title were all designed over the nebula, not over black.
// Members matches Birth Chart's 40%. (Today's Sky is now the lower half of the Birth Chart page.)
const SKY_DIM = [0, 0.4, 0, 0.7, 0.4];

// The tab bar: five buttons along the bottom, one tap to each page (the current one glows gold). Quiet on purpose,
// so Your Day's reading button stays the main thing to tap. Swiping between pages still works.
const TABS: Array<{ label: string; name: string; icon: React.ReactNode }> = [
  { label: "Today", name: "Your Day", icon: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> },
  { label: "Chart", name: "Birth Chart", icon: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 3v5M12 16v5M3 12h5M16 12h5" /></> },
  { label: "Readings", name: "Your Readings", icon: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M6.5 17A2.5 2.5 0 0 0 4 19.5 2.5 2.5 0 0 0 6.5 22H20v-5" /></> },
  { label: "Credits", name: "Credits", icon: <><path d="M6 3h12l4 6-10 12L2 9Z" /><path d="M2 9h20M12 21 8 9l4-6 4 6Z" /></> },
  { label: "Members", name: "Members", icon: <path d="M2 18h20M3.5 18 2 7l5.5 4L12 4l4.5 7L22 7l-1.5 11" /> },
];

export default function PagerContainer() {
  const totalPanels = TOTAL_PANELS;
  const [currentIndex, setCurrentIndex] = useState<number>(PANEL.daily);
  const [slideOffset, setSlideOffset] = useState<-1 | 0 | 1>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [suppressTransition, setSuppressTransition] = useState(false);
  const [userStatus, setUserStatus] = useState<UserStatus | null>(null);

  // When a locked feature is triggered from Your Day, we remember
  // what the user was trying to buy, then hand it to CreditsPanel so the
  // correct item can visibly add itself after the panel is on screen.
  const [creditsIntent, setCreditsIntent] =
    useState<CreditsIntent>(null);

  const router = useRouter();
  // Embedded Stripe checkout (a reading with no credits left), over the whole app.
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  // Full-screen fade to black while a reading opens (Your Day: a held button, or a voice question).
  const [blackout, setBlackout] = useState(false);
  // Today on the reader's own clock. Panels that show "today" watch it (Your Day's horoscope reseals when it changes).
  const [localDay, setLocalDay] = useState(localDayKey);

  // First Founders Offer: live right after a first reading (armed by the results page's Home button).
  // When it is, the app opens straight onto Credits, where the offer replaces the membership card.
  const [founder, setFounder] = useState<FounderStatus | null>(null);
  // "fade": the app fades in on Credits (0.35s). "hold": stay hidden until we know (back from Stripe).
  const [founderIntro, setFounderIntro] = useState<"none" | "hold" | "fade">("none");

  // Jumps (Credits handoffs): a neighbour is one slide. For anything further, we
  // temporarily put the target in the previous slot (going back) or the next slot (going forward),
  // slide once, and land on it — always the shorter way round the loop.
  const [jumpOverride, setJumpOverride] = useState<{ panel: number; dir: -1 | 1 } | null>(null);
  const slideTargetRef = useRef<number | null>(null);
  const pendingJumpRef = useRef(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const slideOffsetRef = useRef<-1 | 0 | 1>(0);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffLockedRef = useRef(false);

  const wrapPanelIndex = useCallback(
    (index: number) => (index + totalPanels) % totalPanels,
    [totalPanels]
  );

  // Keep the active panel in slot 1. Slot 0 is its previous neighbor and slot 2 its next one
  // (or a jump target), and the rest follow in loop order. These are the same components,
  // simply reordered after each swipe — there are no clones, and every panel is in one slot.
  const basePrevious = wrapPanelIndex(currentIndex - 1);
  const ahead = Array.from({ length: totalPanels - 2 }, (_, i) => wrapPanelIndex(currentIndex + 1 + i));
  const panelOrder = (() => {
    const base = [basePrevious, currentIndex, ...ahead];
    if (!jumpOverride) return base;
    const rest = base.filter((panel) => panel !== jumpOverride.panel && panel !== currentIndex);
    return jumpOverride.dir === -1
      ? [jumpOverride.panel, currentIndex, ...rest]
      : [rest[0], currentIndex, jumpOverride.panel, ...rest.slice(1)];
  })();

  // The panel the sky should be dimmed for: where we're going while a slide runs.
  const skyPanel =
    slideOffset === -1 ? panelOrder[0] : slideOffset === 1 ? panelOrder[2] : currentIndex;

  // ── Fetch user status + one-time chart migration ────────────────────
  useEffect(() => {
    migrateChartV2();

    const fetchStatus = async () => {
      try {
        const response = await fetch("/api/user/credits");
        const data = await response.json();
        setUserStatus(normalizeUserStatus(data));
      } catch {
        // silent
      }
    };

    fetchStatus();
  }, []);

  // A fresh status, for decisions that must not use a stale one (has credits? → reading or checkout).
  const refreshStatus = useCallback(async (): Promise<UserStatus | null> => {
    try {
      const response = await fetch("/api/user/credits", { cache: "no-store" });
      if (!response.ok) return null;
      const status = normalizeUserStatus(await response.json());
      setUserStatus(status);
      return status;
    } catch {
      return null;
    }
  }, []);

  // Coming back from checkout in another tab: refresh a few times while the webhook lands.
  // (Throttled: at most one request every 2s.)
  const statusInFlight = useRef(false);
  useEffect(() => {
    const throttled = () => {
      if (statusInFlight.current) return;
      statusInFlight.current = true;
      void refreshStatus().finally(() => window.setTimeout(() => { statusInFlight.current = false; }, 2000));
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      throttled();
      window.setTimeout(throttled, 2000);
      window.setTimeout(throttled, 5000);
      window.setTimeout(throttled, 10000);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [refreshStatus]);

  // ── Starting a reading ──────────────────────────────────────────────────
  // The one way into /reading/preparing from the pager's panels: a reading button, a voice or typed question.
  // Saves the intake (clearing the last reading), then checks credits on a fresh status. No credits: the
  // embedded checkout opens over the app, and the reading starts once the webhook has granted the credit.
  // `checkCredits: false` is for callers that already checked access (Ask Anything checks its own allowance).
  // `until`: opens the reading only once this resolves (the button is still becoming the preparing screen's orb).
  const startReading = useCallback(async (
    intake: ReadingIntake,
    { route = "/reading/preparing", checkCredits = true, until }: { route?: string; checkCredits?: boolean; until?: Promise<unknown> } = {},
  ): Promise<StartReadingResult> => {
    try {
      clearIntake();
      clearReading();
      try {
        localStorage.removeItem("dfp_followup_return");
        localStorage.removeItem("dfp_followup_question");
      } catch { /* storage unavailable */ }
      saveIntake(intake);

      if (!checkCredits) {
        await until;
        router.push(route);
        return "started";
      }

      const status = await refreshStatus();
      if (!status) return { error: "Couldn't verify your credits. Please try again." };

      const CREDITS_PER_READING = 1;
      if (status.credits >= CREDITS_PER_READING || status.isSubscribed) {
        await until;
        router.push(route);
        return "started";
      }

      try {
        window.ttq?.track("InitiateCheckout", { content_id: intake.area, value: PRICING.reading.price / 100, currency: "USD" });
      } catch { /* silent */ }
      const checkoutRes = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "one_time",
          // Only satisfies the route's returnUrl guard; the embedded flow stays in the app.
          returnUrl: window.location.origin + "/reading/preparing",
        }),
      });
      const checkoutData = await checkoutRes.json();
      if (checkoutData?.clientSecret) {
        setClientSecret(checkoutData.clientSecret);
        return "checkout";
      }
      if (checkoutData?.url) {
        window.location.href = checkoutData.url;
        return "started";
      }
      return { error: "Couldn't start checkout. Please try again." };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Something went wrong" };
    }
  }, [refreshStatus, router]);

  // ── Sky signals from Your Day ───────────────────────────────────────────
  // Written on <html> (data-astro-focus / -voice / -voice-mode), where this file's styles read them.
  const setSkyState = useCallback((state: SkyState | null) => {
    const root = document.documentElement;
    if (state?.focus) root.dataset.astroFocus = "hold";
    else delete root.dataset.astroFocus;
    if (state?.voice) root.dataset.astroVoice = state.voice;
    else delete root.dataset.astroVoice;
    if (state?.voiceMode) root.dataset.astroVoiceMode = "on";
    else delete root.dataset.astroVoiceMode;
  }, []);
  useEffect(() => () => setSkyState(null), [setSkyState]);

  // ── A new day on the reader's own clock ─────────────────────────────────
  // Midnight, or a new time zone after travel. Checked at the next midnight and whenever the app comes back to
  // the front, since a sleeping phone can miss the timer.
  useEffect(() => {
    let timer = 0;
    const check = () => {
      setLocalDay(localDayKey());
      schedule();
    };
    const schedule = () => {
      window.clearTimeout(timer);
      const n = new Date(), next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 2);
      timer = window.setTimeout(check, Math.min(next.getTime() - n.getTime(), 3600000));
    };
    const onVisibility = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", check);
    schedule();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", check);
    };
  }, []);

  // ── First Founders Offer ─────────────────────────────────────────────────
  // Right after a first reading, the results page hands over the offer in sessionStorage, so the app
  // opens straight onto Credits before its first paint and fades in (no Your Day flash, no jump).
  // Coming back from Stripe (?founder=resume), the app stays hidden until the server answers.
  // Every other load still asks the server in the background.
  useLayoutEffect(() => {
    // Back from paying on Credits: open there, so the page can say what arrived.
    const back = new URLSearchParams(window.location.search);
    if (back.get("payment") && back.get("founder") !== "resume") {
      setCurrentIndex(PANEL.credits);
      return;
    }

    let handed: FounderStatus | null = null;
    try {
      const raw = sessionStorage.getItem(FOUNDER_HANDOFF_KEY);
      sessionStorage.removeItem(FOUNDER_HANDOFF_KEY);
      handed = raw ? (JSON.parse(raw) as FounderStatus) : null;
    } catch { /* storage unavailable */ }

    if (handed?.live) {
      setFounder(handed);
      setCurrentIndex(PANEL.credits);
      setFounderIntro("fade");
      return;
    }
    if (new URLSearchParams(window.location.search).get("founder") === "resume") {
      setFounderIntro("hold");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Never stay hidden for long if the server is slow.
    const giveUp = window.setTimeout(() => setFounderIntro((v) => (v === "hold" ? "fade" : v)), 2500);
    fetch("/api/founder/offer", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((status: FounderStatus | null) => {
        if (cancelled) return;
        if (status?.live) {
          setFounder(status);
          handoffLockedRef.current = true;
          setSuppressTransition(true);
          setCurrentIndex(PANEL.credits);
        } else {
          setFounder(null);
        }
        setFounderIntro((v) => (v === "hold" ? "fade" : v));
      })
      .catch(() => setFounderIntro((v) => (v === "hold" ? "fade" : v)));
    return () => { cancelled = true; window.clearTimeout(giveUp); };
  }, []);

  // ── Welcome reading grant ────────────────────────────────────────────────────
  // Every AstroProXL user gets ONE free regular Reading credit, once ever.
  // The server guards duplicate claims, so this is safe to fire on every load.
  useEffect(() => {
    fetch("/api/user/claim-welcome-reading", { method: "POST" })
      .then((r) => r.json())
      .then((d) => {
        if (d.granted) {
          console.log("[welcome] free reading credit granted");

          // Refetch user status so the new credit appears immediately.
          return fetch("/api/user/credits").then((r) => r.json());
        }
      })
      .then((status) => {
        if (status) {
          setUserStatus(normalizeUserStatus(status));
        }
      })
      .catch(() => {});
  }, []);

  // ── PWA install grant ──────────────────────────────────────────────────────
  // Fires only in standalone (installed) mode. Server guards double-claims, so
  // firing every load is safe. On grant, refetch status so the token shows now.
  useEffect(() => {
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (!isStandalone) return;

    fetch("/api/user/claim-pwa-reading", { method: "POST" })
      .then((r) => r.json())
      .then((d) => {
        if (d.granted) {
          console.log("[pwa] free reading token granted");
          // Refetch user status so the new token appears without a reload:
          return fetch("/api/user/credits").then((r) => r.json());
        }
      })
      .then((status) => {
        if (status) {
          setUserStatus(normalizeUserStatus(status));
        }
      })
      .catch(() => {});
  }, []);

  // Finish a swipe exactly once. Mobile browsers can occasionally miss a
  // transform transitionend while the keyed panels are being reordered,
  // so every swipe also gets a small timeout fallback. This keeps the circular
  // pager from ever getting stranded with slideOffset stuck at -1 or 1.
  const completeSlide = useCallback(() => {
    const completedDirection = slideOffsetRef.current;
    if (completedDirection === 0 || handoffLockedRef.current) return;
    handoffLockedRef.current = true;

    if (handoffTimerRef.current) {
      clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = null;
    }

    const target = slideTargetRef.current;
    slideTargetRef.current = null;

    setSuppressTransition(true);
    setCurrentIndex((prev) => target ?? wrapPanelIndex(prev + completedDirection));
    setJumpOverride(null);
    slideOffsetRef.current = 0;
    setSlideOffset(0);
  }, [wrapPanelIndex]);

  const startSlide = useCallback((direction: -1 | 1) => {
    if (slideOffsetRef.current !== 0 || handoffLockedRef.current) return false;
    slideOffsetRef.current = direction;
    setSlideOffset(direction);
    // The CSS transition is 500ms. This is only a backstop if transitionend
    // does not arrive; the normal path still completes from transitionend.
    handoffTimerRef.current = setTimeout(() => {
      completeSlide();
    }, 560);
    return true;
  }, [completeSlide]);

  const goToNext = useCallback(() => startSlide(1), [startSlide]);
  const goToPrevious = useCallback(() => startSlide(-1), [startSlide]);

  // Go to any panel. By default the shorter way round the loop (ties go forward). From the tab bar (`byOrder`), in the
  // direction of the tabs (a tab to the right slides in from the right). Returns false if a slide is already running.
  const goToPanel = useCallback((target: number, byOrder = false) => {
    if (slideOffsetRef.current !== 0 || handoffLockedRef.current) return false;
    if (target === currentIndex) return true;
    const forward = wrapPanelIndex(target - currentIndex);
    const dir: -1 | 1 = byOrder ? (target > currentIndex ? 1 : -1) : forward <= totalPanels - forward ? 1 : -1;
    if ((dir === 1 && forward === 1) || (dir === -1 && forward === totalPanels - 1)) { startSlide(dir); return true; }
    // Not a neighbour: put it in the slot we'll slide to first; the slide starts once it has rendered.
    slideTargetRef.current = target;
    pendingJumpRef.current = true;
    setJumpOverride({ panel: target, dir });
    return true;
  }, [currentIndex, startSlide, totalPanels, wrapPanelIndex]);

  // ── Locked feature → Credits handoff ────────────────────────────────
  // Your Day tells us WHAT the user wanted. We store that intent,
  // then move to the Credits panel in a single slide.
  // "guidance" (the members crown on Today's Guidance) opens Credits without a preset item:
  // the membership card is what unlocks it, and CreditsPanel only knows "voice" and "context".
  const openCreditsFor = useCallback(
    (intent: "voice" | "context" | "guidance") => {
      setCreditsIntent(intent === "guidance" ? null : intent);
      goToPanel(PANEL.credits);
    },
    [goToPanel]
  );

  useEffect(() => {
    if (jumpOverride === null || !pendingJumpRef.current) return;
    pendingJumpRef.current = false;
    // Two frames so the jump target is painted in its slot before we slide to it.
    const { dir } = jumpOverride;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => startSlide(dir));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [jumpOverride, startSlide]);


  // Once the user has actually reached the Credits panel, clear the stored
  // intent after a beat so it only fires once per locked-feature tap.
  useEffect(() => {
    if (creditsIntent === null) return;
    if (currentIndex !== PANEL.credits) return;

    // We're on Credits now. Leave the intent in place so CreditsPanel can
    // apply it; CreditsPanel guards against re-applying it internally.
    // Clear it after a beat so the next visit to Credits starts neutral.
    const timer = window.setTimeout(() => {
      setCreditsIntent(null);
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [creditsIntent, currentIndex]);

  // ── Circular handoff after each transition ──────────────────────────
  const handleTrackTransitionEnd = useCallback((event: React.TransitionEvent<HTMLDivElement>) => {
    // Ignore transitionend events bubbling up from animated children. Only the
    // pager track's own transform transition completes a page swipe.
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    completeSlide();
  }, [completeSlide]);

  useEffect(() => {
    if (!suppressTransition) return;

    // Two frames guarantees the no-transition snap back to the center slot is
    // actually painted before transitions are re-enabled. One frame can be
    // coalesced on Safari/Chrome during a keyed DOM reorder.
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        handoffLockedRef.current = false;
        setSuppressTransition(false);
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [suppressTransition]);

  useEffect(() => () => {
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
  }, []);

  // ── Direction-locked touch handlers ─────────────────────────────────
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const touchDeltaX = useRef(0);
  const gestureAxis = useRef<GestureAxis>("undecided");
  // True for a gesture that started on a [data-no-swipe] element (e.g. the chart's date drum):
  // the whole gesture is ignored, not just its first touch.
  const ignoreGesture = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    // Let taps on interactive opt-out elements (like the install teaser) through
    // to their own handlers instead of the swipe logic.
    ignoreGesture.current = !!(e.target as HTMLElement).closest?.('[data-no-swipe]');
    if (ignoreGesture.current) return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    touchDeltaX.current = 0;
    gestureAxis.current = "undecided";
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (ignoreGesture.current) return;
    const deltaX = e.touches[0].clientX - touchStartX.current;
    const deltaY = e.touches[0].clientY - touchStartY.current;

    if (gestureAxis.current === "undecided") {
      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaY);
      if (absX < DIRECTION_LOCK_THRESHOLD && absY < DIRECTION_LOCK_THRESHOLD) return;
      gestureAxis.current =
        absX > absY * HORIZONTAL_DOMINANCE_RATIO ? "horizontal" : "vertical";
    }

    if (gestureAxis.current === "vertical") return;
    e.preventDefault();
    touchDeltaX.current = deltaX;
  };

  const handleTouchEnd = () => {
    if (ignoreGesture.current) {
      ignoreGesture.current = false;
      return;
    }
    setIsDragging(false);
    if (gestureAxis.current === "horizontal") {
      if (touchDeltaX.current < -SWIPE_COMMIT_THRESHOLD) goToNext();
      else if (touchDeltaX.current > SWIPE_COMMIT_THRESHOLD) goToPrevious();
    }
    gestureAxis.current = "undecided";
    touchDeltaX.current = 0;
  };

  // ── Mouse drag for desktop ───────────────────────────────────────────
  const mouseStartX = useRef(0);
  const mouseStartY = useRef(0);
  const mouseDeltaX = useRef(0);
  const mouseGestureAxis = useRef<GestureAxis>("undecided");
  const isMouseDown = useRef(false);

  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest?.('[data-no-swipe]')) return;
    mouseStartX.current = e.clientX;
    mouseStartY.current = e.clientY;
    mouseDeltaX.current = 0;
    mouseGestureAxis.current = "undecided";
    isMouseDown.current = true;
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isMouseDown.current) return;
    const deltaX = e.clientX - mouseStartX.current;
    const deltaY = e.clientY - mouseStartY.current;

    if (mouseGestureAxis.current === "undecided") {
      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaY);
      if (absX < DIRECTION_LOCK_THRESHOLD && absY < DIRECTION_LOCK_THRESHOLD) return;
      mouseGestureAxis.current =
        absX > absY * HORIZONTAL_DOMINANCE_RATIO ? "horizontal" : "vertical";
    }

    if (mouseGestureAxis.current === "vertical") return;
    mouseDeltaX.current = deltaX;
  };

  const handleMouseUp = () => {
    if (!isMouseDown.current) return;
    isMouseDown.current = false;
    setIsDragging(false);
    if (mouseGestureAxis.current === "horizontal") {
      if (mouseDeltaX.current < -SWIPE_COMMIT_THRESHOLD) goToNext();
      else if (mouseDeltaX.current > SWIPE_COMMIT_THRESHOLD) goToPrevious();
    }
    mouseGestureAxis.current = "undecided";
    mouseDeltaX.current = 0;
  };

  // ── Keyboard support ─────────────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't hijack arrows while someone is typing.
      const el = document.activeElement;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT")) return;
      if (e.key === "ArrowRight") goToNext();
      else if (e.key === "ArrowLeft") goToPrevious();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goToNext, goToPrevious]);

  const noAnimation = isDragging || suppressTransition;

  // Keep every panel locked to the pager viewport. `overflow-y-auto` by itself
  // can make overflow-x compute to `auto` on mobile browsers, which allows a
  // wide child to create a sideways scroll position inside a panel.
  const panelClass =
    "pager-panel relative h-full min-h-0 w-full min-w-full max-w-full flex-shrink-0 overflow-y-auto overflow-x-hidden overscroll-x-none bg-transparent";

  // Mobile browsers can restore a horizontal scroll offset when returning to a
  // page. The pager itself is transform-driven, so document/panel scrollLeft
  // should always be zero. This does not touch the pager transform animation.
  useEffect(() => {
    const normalizeHorizontalPosition = () => {
      document.documentElement.scrollLeft = 0;
      document.body.scrollLeft = 0;
      if (containerRef.current) containerRef.current.scrollLeft = 0;
      containerRef.current
        ?.querySelectorAll<HTMLElement>("[data-pager-panel]")
        .forEach((panel) => {
          panel.scrollLeft = 0;
        });
    };

    normalizeHorizontalPosition();
    window.addEventListener("pageshow", normalizeHorizontalPosition);
    return () => window.removeEventListener("pageshow", normalizeHorizontalPosition);
  }, []);

  const isShowing = (panel: number) => currentIndex === panel && slideOffset === 0;
  // The tab that glows: the page being slid to, as soon as a slide starts.
  const tabPanel = slideOffset === 0 ? currentIndex : skyPanel;

  // Sizing note: the pager is an in-flow block (like the Preparing screen), not
  // position: fixed, and is never measured in JS. On iOS, fixed elements in an
  // installed PWA (black-translucent status bar, iOS 26) can stop short of the
  // bottom edge, which showed up as a dark bar. Height comes from CSS only:
  // 100vh when installed (the full screen), 100dvh in the browser so panel
  // content isn't hidden behind Safari's toolbar.

  return (
    <div
      className="pager-root w-full min-w-0 max-w-full overflow-hidden text-slate-100"
      ref={containerRef}
      style={{
        background: "linear-gradient(180deg, #061120 0%, #050816 44%, #040611 100%)",
        boxSizing: "border-box",
        overscrollBehavior: "none",
        ["--sky-dim" as string]: SKY_DIM[skyPanel] ?? 0,
      } as React.CSSProperties}
    >
      <style jsx>{`
        .pager-root {
          position: relative;
          height: 100dvh;
        }
        @media (display-mode: standalone) {
          .pager-root {
            height: 100vh;
          }
        }
        .pager-panel {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        .pager-panel::-webkit-scrollbar {
          display: none;
          width: 0;
          height: 0;
        }

        /* Nebula: three soft clouds that drift and breathe very slowly. */
        .sky-cloud {
          position: absolute;
          border-radius: 50%;
          will-change: transform, opacity;
          animation-timing-function: ease-in-out;
          animation-iteration-count: infinite;
          animation-direction: alternate;
        }
        .sky-cloud-violet {
          width: 95vmax; height: 70vmax; left: -35vmax; top: -22vmax;
          background: radial-gradient(closest-side, rgba(110,60,210,0.15), rgba(91,33,182,0.05) 55%, transparent);
          animation-name: skyDriftViolet; animation-duration: 110s;
        }
        .sky-cloud-blue {
          width: 85vmax; height: 62vmax; right: -38vmax; top: 28%;
          background: radial-gradient(closest-side, rgba(37,99,235,0.12), rgba(30,64,175,0.04) 55%, transparent);
          animation-name: skyDriftBlue; animation-duration: 130s;
        }
        .sky-cloud-teal {
          width: 80vmax; height: 55vmax; left: 0; bottom: -28vmax;
          background: radial-gradient(closest-side, rgba(13,148,136,0.09), rgba(20,120,110,0.03) 55%, transparent);
          animation-name: skyDriftTeal; animation-duration: 150s;
        }
        @keyframes skyDriftViolet { from { transform: translate3d(0,0,0) scale(1); opacity: .8; } to { transform: translate3d(8%,6%,0) scale(1.12); opacity: 1; } }
        @keyframes skyDriftBlue { from { transform: translate3d(0,0,0) scale(1.05); opacity: 1; } to { transform: translate3d(-9%,-5%,0) scale(.95); opacity: .7; } }
        @keyframes skyDriftTeal { from { transform: translate3d(0,0,0) scale(1); opacity: .7; } to { transform: translate3d(6%,-7%,0) scale(1.1); opacity: 1; } }

        /* Aurora (Ask Anything): DailyPanel sets <html data-astro-voice-mode="on"> while its voice slide is the
           current one, and <html data-astro-voice="on|holding"> while someone is asking aloud. Soft drifting bands
           fade in above the nebula and below the stars: on the voice slide, then a little richer while speaking. */
        .sky-aurora {
          position: absolute;
          inset: -30%;
          opacity: 0;
          transition: opacity 0.9s cubic-bezier(0.4, 0, 0.2, 1);
        }
        :global(html[data-astro-voice-mode]) .sky-aurora { opacity: 0.75; transition-duration: 1.2s; }
        :global(html[data-astro-voice]) .sky-aurora { opacity: 0.9; }
        .aurora-band {
          position: absolute;
          width: 80%;
          height: 55%;
          border-radius: 50%;
          mix-blend-mode: screen;
          will-change: transform, opacity;
          transition: filter 1.2s ease;
        }
        :global(html[data-astro-voice="holding"]) .aurora-band { filter: saturate(1.4); }
        .aurora-band-a { top: 2%; left: -10%; background: radial-gradient(closest-side, rgba(45,212,191,0.30) 0%, rgba(45,212,191,0.14) 42%, rgba(45,212,191,0) 72%); animation: auroraDriftA 48s ease-in-out infinite; }
        .aurora-band-b { top: 12%; left: 22%; background: radial-gradient(closest-side, rgba(129,90,240,0.28) 0%, rgba(129,90,240,0.12) 44%, rgba(129,90,240,0) 74%); animation: auroraDriftB 62s ease-in-out infinite; }
        .aurora-band-c { top: -4%; left: 8%; background: radial-gradient(closest-side, rgba(56,132,255,0.22) 0%, rgba(56,132,255,0.10) 46%, rgba(56,132,255,0) 74%); animation: auroraDriftC 55s ease-in-out infinite; }
        .aurora-band-d { top: 26%; left: -4%; height: 42%; background: radial-gradient(closest-side, rgba(251,191,36,0.10) 0%, rgba(251,191,36,0.04) 44%, rgba(251,191,36,0) 72%); animation: auroraDriftD 74s ease-in-out infinite; }
        @keyframes auroraDriftA { 0%,100% { transform: translate3d(-4%,0,0) scale(1); opacity: .85; } 50% { transform: translate3d(14%,4%,0) scale(1.18); opacity: 1; } }
        @keyframes auroraDriftB { 0%,100% { transform: translate3d(6%,2%,0) scale(1.1); opacity: .7; } 50% { transform: translate3d(-12%,-3%,0) scale(1); opacity: .95; } }
        @keyframes auroraDriftC { 0%,100% { transform: translate3d(8%,-2%,0) scale(1); opacity: .6; } 50% { transform: translate3d(-6%,5%,0) scale(1.22); opacity: .9; } }
        @keyframes auroraDriftD { 0%,100% { transform: translate3d(0,3%,0) scale(1.05); opacity: .5; } 50% { transform: translate3d(10%,-4%,0) scale(1.15); opacity: .8; } }

        /* Sky dim. One black layer above the nebula and BELOW the stars, so the sky darkens
           while the stars keep shining.
           • Per panel: SKY_DIM, set as --sky-dim on the root. It changes as a slide starts
             and fades on the slide's own 0.5s curve.
           • Press-and-hold: DailyPanel sets <html data-astro-focus="hold"> — one continuous 3s
             fade to full black (its HOLD_TOTAL_MS), easing back when released. */
        .sky-dim {
          position: absolute;
          inset: 0;
          background: #000;
          opacity: var(--sky-dim, 0);
          transition: opacity 0.5s cubic-bezier(0.22, 1, 0.36, 1);
        }
        :global(html[data-astro-focus="hold"]) .sky-dim {
          opacity: 1;
          transition: opacity 3s cubic-bezier(0.37, 0, 0.63, 1);
        }


        /* Tab bar: five buttons along the bottom. Quiet (small, dim), with the current page in gold. */
        .tabbar {
          box-sizing: border-box; position: absolute; z-index: 30; left: 0; right: 0; bottom: 0;
          display: flex; justify-content: space-around; align-items: flex-start;
          padding: 6px 8px calc(env(safe-area-inset-bottom) + 6px); height: calc(env(safe-area-inset-bottom) + 56px);
          background: linear-gradient(180deg, rgba(4,6,17,0), rgba(4,6,17,.78) 40%);
          transition: opacity .6s cubic-bezier(0.4, 0, 0.2, 1);
        }
        /* Out of the way while a reading is held, on Your Day’s voice slide, or while someone is asking aloud. */
        :global(html[data-astro-focus]) .tabbar, :global(html[data-astro-voice]) .tabbar,
        :global(html[data-astro-voice-mode]) .tabbar { opacity: 0; pointer-events: none; }
        .tab {
          flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px 0 2px; border: 0; background: none; cursor: pointer;
          color: rgba(203,213,225,.45); font: 500 9.5px/1 ui-sans-serif, system-ui, -apple-system, sans-serif; letter-spacing: .02em;
          -webkit-tap-highlight-color: transparent; touch-action: manipulation; transition: color .3s ease;
        }
        .tab svg { width: 21px; height: 21px; }
        .tab.is-on { color: #F6E3B4; }
        .tab.is-on svg { filter: drop-shadow(0 0 6px rgba(241,214,148,.45)); }
        .tab:active { transform: scale(.94); }
        .tab:focus-visible { outline: 1px solid rgba(241,214,148,.6); outline-offset: -2px; border-radius: 10px; }

        /* Full-screen fade to black while a reading opens (Your Day asks for it with onBlackout). */
        .pager-blackout {
          position: fixed; inset: 0; z-index: 9998; background: #000; pointer-events: none;
          opacity: 0; transition: opacity 0.5s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .pager-blackout.is-on { opacity: 1; }

        /* Founders offer arrival: the app fades in on Credits (0.35s), or stays hidden until we know. */
        .pager-hold { opacity: 0; }
        .pager-fade { animation: pagerFade 0.35s ease both; }
        @keyframes pagerFade { from { opacity: 0; } to { opacity: 1; } }

        @media (prefers-reduced-motion: reduce) {
          .tab { transition: none; }
          .sky-cloud,
          .aurora-band { animation: none; }
          .pager-fade { animation-duration: 0.01s; }
          .pager-blackout { transition-duration: 0.08s; }
        }
      `}</style>

      {/* ── Shared shimmer, for every panel ──
          One strategic sweep: when a screen appears, its shimmers play once, in turn (slot n starts at
          n × --px-shimmer-step), so a single light passes down the screen. After that only elements
          marked .px-repeat keep sweeping (Your Day: "Get a Reading"), once every 5 steps.
          Your Day slots, top to bottom: 0 profection symbol · 1 element ribbon (E.B) · 2 "Tap to reveal" ·
          3 Get a Reading · 4 Big Three.
          .px-shimmer-text  a light passes through text (resting color --px-shimmer-base, highlight --px-shimmer-hi)
          .px-shine         a soft band sweeps across a box (the box must be positioned) */}
      <style jsx global>{`
        :root { --px-shimmer-step: 1.6s; }
        .px-shimmer-text,
        .px-shine::after {
          animation-duration: calc(var(--px-shimmer-step) * 5);
          animation-timing-function: ease-in-out;
          animation-iteration-count: 1;
          animation-fill-mode: forwards;
          animation-delay: calc(var(--px-shimmer-step) * var(--px-slot, 0));
        }
        .px-repeat,
        .px-repeat.px-shine::after { animation-iteration-count: infinite; }
        .px-shimmer-text {
          background: linear-gradient(90deg,
            var(--px-shimmer-base, rgba(241,214,148,.75)) 0 40%, var(--px-shimmer-hi, #FFF6DC) 50%,
            var(--px-shimmer-base, rgba(241,214,148,.75)) 60% 100%);
          background-size: 250% 100%;
          background-position: 100% 0;
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
          animation-name: pxShimmerText;
        }
        .px-shine { overflow: hidden; isolation: isolate; }
        .px-shine::after {
          content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 45%; pointer-events: none; z-index: 1;
          background: linear-gradient(105deg, transparent 0%, rgba(255,255,255,.09) 45%, rgba(255,255,255,.16) 50%, rgba(255,255,255,.09) 55%, transparent 100%);
          transform: translateX(-140%) skewX(-18deg);
          animation-name: pxShine;
        }
        .px-shine > * { position: relative; z-index: 2; }
        @keyframes pxShimmerText { 0% { background-position: 100% 0; } 20%, 100% { background-position: 0 0; } }
        @keyframes pxShine { 0% { transform: translateX(-140%) skewX(-18deg); } 20%, 100% { transform: translateX(240%) skewX(-18deg); } }
        @media (prefers-reduced-motion: reduce) {
          .px-shimmer-text, .px-shine::after { animation: none !important; }
          .px-shine::after { opacity: 0; }
        }
      `}</style>

      {/* Persistent AstroProXL sky: this never enters the translating pager track. */}
      <div
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
        aria-hidden="true"
      >
        <span className="sky-cloud sky-cloud-violet" />
        <span className="sky-cloud sky-cloud-blue" />
        <span className="sky-cloud sky-cloud-teal" />
        {/* Aurora: fades in while someone is asking aloud. */}
        <div className="sky-aurora">
          <span className="aurora-band aurora-band-a" />
          <span className="aurora-band aurora-band-b" />
          <span className="aurora-band aurora-band-c" />
          <span className="aurora-band aurora-band-d" />
        </div>
        {/* Darkens everything above except the stars: per panel, and during a press-and-hold. */}
        <div className="sky-dim" />
        <StarfieldBackground />
      </div>

      {/* APP / PAGER CONTENT */}
      <div
        className={`relative z-10 h-full w-full min-w-0 max-w-full overflow-hidden touch-pan-y${founderIntro === "hold" ? " pager-hold" : founderIntro === "fade" ? " pager-fade" : ""}`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <div
          className="flex h-full w-full min-w-0 max-w-full"
          onTransitionEnd={handleTrackTransitionEnd}
          style={{
            transform: `translateX(-${(1 + slideOffset) * 100}%)`,
            transition: noAnimation
              ? "none"
              : "transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)",
            cursor: isDragging ? "grabbing" : "grab",
            height: "100%",
          }}
        >
          {panelOrder.map((panelIndex) => (
            <div
              key={panelIndex}
              data-pager-panel
              className={panelClass}
            >
              {panelIndex === PANEL.daily && (
                <DailyPanel
                  userStatus={userStatus}
                  isActive={isShowing(PANEL.daily)}
                  onOpenCredits={openCreditsFor}
                  onStartReading={startReading}
                  onSkyState={setSkyState}
                  onBlackout={setBlackout}
                  localDay={localDay}
                />
              )}

              {panelIndex === PANEL.readings && (
                <SavedReadingsView embedded />
              )}

              {panelIndex === PANEL.birthChart && (
                <BirthChartPanel
                  userStatus={userStatus}
                  isActive={isShowing(PANEL.birthChart)}
                />
              )}

              {panelIndex === PANEL.members && (
                <MembersPanel isActive={isShowing(PANEL.members)} />
              )}

              {panelIndex === PANEL.credits && (
                <CreditsPanel
                  embedded
                  initialIntent={creditsIntent}
                  founder={founder}
                  isActive={isShowing(PANEL.credits)}
                  onFounderClosed={() => setFounder(null)}
                  onPurchased={() => void refreshStatus()}
                  onGetReading={() => goToPanel(PANEL.daily)}
                />
              )}
            </div>
          ))}
        </div>
      </div>


      {/* Tab bar: one tap to each page. */}
      <nav className="tabbar" aria-label="Pages" data-no-swipe>
        {TABS.map((tab, i) => (
          <button
            key={tab.label}
            type="button"
            className={`tab${tabPanel === i ? " is-on" : ""}`}
            aria-label={tab.name}
            aria-current={tabPanel === i ? "page" : undefined}
            onClick={() => {
              try { navigator.vibrate?.(6); } catch { /* haptics are optional */ }
              goToPanel(i, true);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {tab.icon}
            </svg>
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* Fade to black while a reading opens. */}
      <div className={`pager-blackout${blackout ? " is-on" : ""}`} aria-hidden="true" />

      {/* Embedded Stripe checkout (a reading with no credits left). */}
      {clientSecret && (
        <div style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(4,6,17,0.85)", backdropFilter: "blur(6px)", display: "flex", alignItems: "flex-start", justifyContent: "center", overflowY: "auto", padding: "24px 16px calc(24px + env(safe-area-inset-bottom))" }}>
          <div style={{ width: "100%", maxWidth: 480 }}>
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
              <button
                type="button"
                onClick={() => setClientSecret(null)}
                style={{ background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)", color: "#e2e8f0", borderRadius: 9999, width: 36, height: 36, cursor: "pointer", fontSize: 18, lineHeight: 1 }}
                aria-label="Close checkout"
              >
                ✕
              </button>
            </div>
            <div style={{ borderRadius: 16, overflow: "hidden", background: "#fff" }}>
              <EmbeddedCheckoutProvider
                stripe={stripePromise}
                options={{
                  clientSecret,
                  onComplete: async () => {
                    // Wait for the webhook to grant the reading credit, then continue.
                    for (let i = 0; i < 10; i++) {
                      const status = await refreshStatus();
                      if (status && (status.credits >= 1 || status.isSubscribed)) break;
                      await new Promise((r) => setTimeout(r, 800));
                    }
                    setClientSecret(null);
                    router.push("/reading/preparing");
                  },
                }}
              >
                <EmbeddedCheckout />
              </EmbeddedCheckoutProvider>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}