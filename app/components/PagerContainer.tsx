"use client";

import React, { useState, useRef, useCallback, useEffect, useLayoutEffect } from "react";
import DailyPanel from "./DailyPanel";
import BirthChartPanel from "./BirthChartPanel";
import TodaySkyPanel from "./TodaySkyPanel";
import CreditsPanel from "./CreditsPanel";
import SavedReadingsView from "./SavedReadingsView";
import StarfieldBackground from "./StarfieldBackground";
import { migrateChartV2 } from "@/lib/chartStore";
import { FOUNDER_HANDOFF_KEY, type FounderStatus } from "@/lib/founderTypes";
import { createEdgeTrail, type EdgeTrail, type RGB, type StreakConfig, type TrailConfig } from "@/lib/edgeTrail";

// ── Shared with DailyPanel ────────────────────────────────────────────────────
interface UserStatus {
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

/**
 * PAGER — five panels in a circular loop:
 *
 *   Your Day ⇄ Your Readings ⇄ Birth Chart ⇄ Today's Sky ⇄ Credits ⇄ Your Day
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
  readings: 1,
  birthChart: 2,
  todaySky: 3,
  credits: 4,
} as const;

const TOTAL_PANELS = 5;

// How dark the sky gets on each panel (0 = full sky, 1 = black). Indexed by PANEL.
// Your Readings now shares Your Day's full sky: its see-through cards, the dashboard's glow and the
// blurred text behind the title were all designed over the nebula, not over black.
// Today's Sky matches Birth Chart's 40% — tune if it was designed for a different darkness.
const SKY_DIM = [0, 0, 0.4, 0.4, 0.7];

// Page change: the screen edge the page leaves by glows, and streaks pull out from it one after
// another, top to bottom (lib/edgeTrail — the same engine as Your Day's reading switch).
// Next page (swipe left) → left edge. Previous page (swipe right) → right edge.
const SCREEN_TRAIL: Partial<TrailConfig> = {
  duration: 1100,
  reach: 0,          // stays on the straight side
  span: 0.6,         // the middle 60% of the edge glows; it never reaches the corners
  glowWidth: 16,     // a wide, soft glow
  sparkRate: 400,
  sparkSpread: 6,
  drift: 26,         // glitter drifts in from the edge (px/s)
  brightness: 0.35,
};
const SCREEN_STREAKS: Partial<StreakConfig> = {
  count: 4,
  cascade: 710,      // the streaks start top to bottom over this many ms
  order: "top-down",
  span: 0.9,
  jitter: 0.6,
  reach: 0.13,       // how far in they pull, as a share of the screen's width
  reachVar: 0.95,
  tail: 0.7,
  duration: 900,
  thickness: 1.4,
  glow: 9,
  brightness: 0.55,
  tilt: 4,
  sparkle: 30,
};
const SCREEN_EDGE_STRENGTH = 1;             // the edge glow under the streaks (0 = streaks only)

// Page slider (the slider from Saved Readings): one fine line with a glowing segment for the page you're on.
// It sits centred at the bottom, just under the reading button. Tap a fifth of it, or drag the segment and let go;
// the moving segment sheds a comet of stardust.
const SLIDER_H = 26;   // the strip height
const SPARK_PAD_X = 46;
const SPARK_PAD_Y = 30;
const SPARK_TINTS = [[255, 255, 255], [255, 244, 214], [214, 228, 255]] as const;
type Spark = { x: number; y: number; vx: number; vy: number; born: number; life: number; r: number; tw: number; c: readonly number[]; s: number };
const SCREEN_EDGE_RADIUS = 44;

const SCREEN_EDGE_RGB: RGB = [241, 214, 148]; // the app's gold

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

  // First Founders Offer: live right after a first reading (armed by the results page's Home button).
  // When it is, the app opens straight onto Credits, where the offer replaces the membership card.
  const [founder, setFounder] = useState<FounderStatus | null>(null);
  // "fade": the app fades in on Credits (0.35s). "hold": stay hidden until we know (back from Stripe).
  const [founderIntro, setFounderIntro] = useState<"none" | "hold" | "fade">("none");

  // Jumps (Credits handoffs): a neighbour is one slide. For anything further, we
  // temporarily put the target in the previous slot (going back) or the next slot (going forward),
  // slide once, and land on it — always the shorter way round the loop.
  const [jumpOverride, setJumpOverride] = useState<{ panel: number; dir: -1 | 1; edge?: "left" | "right" } | null>(null);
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

  // ── First Founders Offer ─────────────────────────────────────────────────
  // Right after a first reading, the results page hands over the offer in sessionStorage, so the app
  // opens straight onto Credits before its first paint and fades in (no Your Day flash, no jump).
  // Coming back from Stripe (?founder=resume), the app stays hidden until the server answers.
  // Every other load still asks the server in the background.
  useLayoutEffect(() => {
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

  // ── Screen-edge shimmer on a page swipe ─────────────────────────────
  const edgeCanvasRef = useRef<HTMLCanvasElement>(null);
  const edgeTrailRef = useRef<EdgeTrail | null>(null);
  useEffect(() => () => edgeTrailRef.current?.destroy(), []);

  // Which edge lights: by default the one the page leaves by (a swipe); the page slider passes the side its segment moves to.
  const flashScreenEdge = useCallback((direction: -1 | 1, side?: "left" | "right") => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = edgeCanvasRef.current;
    if (!canvas) return;
    let trail = edgeTrailRef.current;
    if (trail?.canvas !== canvas) {
      trail?.destroy();
      trail = edgeTrailRef.current = createEdgeTrail(canvas, SCREEN_TRAIL);
    }
    const rect = trail.fit();
    const box = { x: 1, y: 1, w: rect.width - 2, h: rect.height - 2, r: SCREEN_EDGE_RADIUS };
    const end = side ?? (direction === 1 ? "left" : "right");
    if (SCREEN_EDGE_STRENGTH > 0) {
      trail.launch([{ box, end, k: SCREEN_EDGE_STRENGTH, driftX: end === "left" ? 1 : -1, inward: true, rgb: SCREEN_EDGE_RGB }]);
    }
    trail.streaks(box, end, SCREEN_EDGE_RGB, SCREEN_STREAKS);
  }, []);

  const startSlide = useCallback((direction: -1 | 1, edgeSide?: "left" | "right") => {
    if (slideOffsetRef.current !== 0 || handoffLockedRef.current) return false;
    flashScreenEdge(direction, edgeSide);
    slideOffsetRef.current = direction;
    setSlideOffset(direction);
    // The CSS transition is 500ms. This is only a backstop if transitionend
    // does not arrive; the normal path still completes from transitionend.
    handoffTimerRef.current = setTimeout(() => {
      completeSlide();
    }, 560);
    return true;
  }, [completeSlide, flashScreenEdge]);

  const goToNext = useCallback(() => startSlide(1), [startSlide]);
  const goToPrevious = useCallback(() => startSlide(-1), [startSlide]);

  // ── Page slider ─────────────────────────────────────────────────────
  const PAGE_LABELS = ["Your Day", "Your Readings", "Birth Chart", "Today’s Sky", "Credits"];
  const sliderRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const sparksRef = useRef<HTMLCanvasElement>(null);
  const sliderDragRef = useRef<{ x: number; moved: boolean } | null>(null);
  const sliderEngageTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const linePanelRef = useRef(0);
  const [sliderEngaged, setSliderEngaged] = useState(false);   // in focus (it rests faded)
  const [sliderDragging, setSliderDragging] = useState(false);
  const [sliderFlash, setSliderFlash] = useState(false);       // the segment glows on a page change
  useEffect(() => () => clearTimeout(sliderEngageTimerRef.current), []);
  const engageSlider = useCallback(() => {
    setSliderEngaged(true);
    clearTimeout(sliderEngageTimerRef.current);
    sliderEngageTimerRef.current = setTimeout(() => setSliderEngaged(false), 2000);
  }, []);
  // The segment's position (in pages, fractional while dragging) is set straight on the slider, so drags don't re-render.
  const placeThumb = (p: number) => sliderRef.current?.style.setProperty("--p", String(p));
  const fractionAt = (clientX: number) => {
    const r = sliderRef.current!.getBoundingClientRect(), seg = r.width / totalPanels;
    return Math.max(0, Math.min(totalPanels - 1, (clientX - r.left - seg / 2) / seg));
  };
  const onSliderDown = (e: React.PointerEvent<HTMLDivElement>) => {
    engageSlider();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    sliderDragRef.current = { x: e.clientX, moved: false };
  };
  const onSliderMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDragRef.current;
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 6) return;
    if (!drag.moved) { drag.moved = true; setSliderDragging(true); }
    placeThumb(Number(fractionAt(e.clientX).toFixed(3)));
  };
  const onSliderUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sliderDragRef.current;
    if (!drag) return;
    const r = e.currentTarget.getBoundingClientRect();
    const target = drag.moved
      ? Math.round(fractionAt(e.clientX))
      : Math.max(0, Math.min(totalPanels - 1, Math.floor(((e.clientX - r.left) / r.width) * totalPanels)));
    sliderDragRef.current = null;
    setSliderDragging(false);
    engageSlider();
    placeThumb(target);   // the segment starts moving right away; the page follows
    if (!goToPanel(target, true)) placeThumb(linePanelRef.current);
  };
  const onSliderCancel = () => { sliderDragRef.current = null; setSliderDragging(false); placeThumb(linePanelRef.current); };

  /* Stardust: while the segment moves, its leading edge sheds tiny stars that drift back and fade. */
  useEffect(() => {
    const slider = sliderRef.current, canvas = sparksRef.current, thumb = thumbRef.current;
    const ctx = canvas?.getContext("2d");
    if (!slider || !canvas || !thumb || !ctx) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let particles: Spark[] = [];
    let raf = 0, lastX: number | null = null, lastT = 0, stillFor = 0;
    const size = () => {
      const w = slider.offsetWidth + SPARK_PAD_X * 2, h = SLIDER_H + SPARK_PAD_Y * 2, dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const star = (x: number, y: number, r: number) => {   // a soft four-point sparkle
      ctx.beginPath(); ctx.moveTo(x, y - r);
      ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
      ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
    };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016); lastT = now;
      const sr = slider.getBoundingClientRect(), tr = thumb.getBoundingClientRect();
      const x = tr.left + tr.width / 2 - sr.left + SPARK_PAD_X, y = SLIDER_H / 2 + SPARK_PAD_Y;
      if (lastX !== null) {
        const dx = x - lastX, dir = Math.sign(dx), speed = Math.abs(dx) / dt;
        if (Math.abs(dx) > 0.3) {
          stillFor = 0;
          const count = Math.min(6, Math.ceil(Math.abs(dx) / 5));   // along the path travelled, at the leading edge
          for (let k = 0; k < count && particles.length <= 90; k++) {
            const hx = lastX + dx * (k / count) + dir * tr.width * 0.42;
            particles.push({ x: hx + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 5,
              vx: -dir * (8 + Math.random() * 26) - dx * 0.4, vy: (Math.random() - 0.5) * 16 - 3,
              born: now, life: 650 + Math.random() * 650, r: 0.7 + Math.random() * 1.5, tw: Math.random() * 6.28,
              c: SPARK_TINTS[Math.floor(Math.random() * SPARK_TINTS.length)], s: Math.min(1, 0.45 + speed / 900) });
          }
        } else stillFor += dt;
      }
      lastX = x;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "lighter";
      particles = particles.filter((p) => {
        const age = (now - p.born) / p.life;
        if (age >= 1) return false;
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
        const a = Math.pow(1 - age, 1.4) * (0.55 + 0.45 * Math.sin(p.tw + now / 70)) * p.s;
        const [R, G, B] = p.c;
        ctx.fillStyle = `rgba(${R},${G},${B},${(a * 0.3).toFixed(3)})`; star(p.x, p.y, p.r * 3);
        ctx.fillStyle = `rgba(${R},${G},${B},${a.toFixed(3)})`; star(p.x, p.y, p.r);
        return true;
      });
      ctx.globalCompositeOperation = "source-over";
      if (particles.length || stillFor < 0.25) raf = requestAnimationFrame(frame);
      else { raf = 0; lastX = null; }
    };
    const wake = () => {
      if (raf) return;
      stillFor = 0; lastT = performance.now(); raf = requestAnimationFrame(frame);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(slider);
    // Any move of the segment (a drag, a tap, a swipe) changes the slider's --p or class: wake the stardust then.
    const mo = new MutationObserver(wake);
    mo.observe(slider, { attributes: true, attributeFilter: ["style", "class"] });
    slider.addEventListener("pointerdown", wake);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect(); mo.disconnect();
      slider.removeEventListener("pointerdown", wake);
    };
  }, []);


  // Go to any panel. By default the shorter way round the loop (ties go forward). With `fromSlider`, in the
  // direction the slider's segment moves (right = forward), and the edge streaks come in from that same side.
  // Returns false if a slide is already running.
  const goToPanel = useCallback((target: number, fromSlider = false) => {
    if (slideOffsetRef.current !== 0 || handoffLockedRef.current) return false;
    if (target === currentIndex) return true;
    const forward = wrapPanelIndex(target - currentIndex);
    const dir: -1 | 1 = fromSlider ? (target > currentIndex ? 1 : -1) : forward <= totalPanels - forward ? 1 : -1;
    const edge = fromSlider ? (dir === 1 ? "right" : "left") : undefined;
    if ((dir === 1 && forward === 1) || (dir === -1 && forward === totalPanels - 1)) { startSlide(dir, edge); return true; }
    // Not a neighbour: put it in the slot we'll slide to first; the slide starts once it has rendered.
    slideTargetRef.current = target;
    pendingJumpRef.current = true;
    setJumpOverride({ panel: target, dir, edge });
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
    const { dir, edge } = jumpOverride;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => startSlide(dir, edge));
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
  // Where the slider shows you are: the page being slid to, as soon as a slide starts.
  const linePanel = slideOffset === 0 ? currentIndex : skyPanel;
  linePanelRef.current = linePanel;
  useEffect(() => {
    sliderRef.current?.style.setProperty("--p", String(linePanel));
    setSliderFlash(false);
    const raf = requestAnimationFrame(() => setSliderFlash(true));   // restart the glow on quick repeat changes
    return () => cancelAnimationFrame(raf);
  }, [linePanel]);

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

        /* Aurora (Ask Anything): DailyPanel sets <html data-astro-voice="on|holding"> while
           someone is asking aloud. Soft drifting bands fade in above the nebula and below
           the stars, a little richer while the button is held. */
        .sky-aurora {
          position: absolute;
          inset: -30%;
          opacity: 0;
          transition: opacity 0.9s cubic-bezier(0.4, 0, 0.2, 1);
        }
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


        /* Page slider: centred at the bottom, just under the reading button. */
        .page-nav {
          position: absolute; z-index: 30; height: ${SLIDER_H}px;
          left: 50%; width: min(240px, 62vw); transform: translateX(-50%);
          bottom: calc(env(safe-area-inset-bottom) + 6px);
          transition: opacity .6s cubic-bezier(0.4, 0, 0.2, 1);
        }
        /* Out of the way while a reading is held or someone is asking aloud. */
        :global(html[data-astro-focus]) .page-nav, :global(html[data-astro-voice]) .page-nav { opacity: 0; pointer-events: none; }
        .pg-slider { position: relative; width: 100%; height: 100%; cursor: pointer; touch-action: none; -webkit-tap-highlight-color: transparent;
          opacity: .62; transition: opacity .9s cubic-bezier(.4,0,.2,1); outline: none; user-select: none; -webkit-user-select: none; }
        .pg-slider.is-engaged, .pg-slider:focus-visible { opacity: 1; transition-duration: .25s; }
        @media (hover: hover) { .pg-slider:hover { opacity: 1; transition-duration: .25s; } }
        .pg-track { position: absolute; left: 0; right: 0; top: 50%; height: 1px; pointer-events: none;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,.4) 14%, rgba(255,255,255,.4) 86%, transparent); box-shadow: 0 0 6px rgba(255,255,255,.16); }
        .pg-thumb { position: absolute; left: 0; top: 50%; width: calc(100% / ${TOTAL_PANELS}); height: 2px; margin-top: -1px; border-radius: 2px; pointer-events: none;
          background: linear-gradient(90deg, transparent, #fff 28%, #fff 72%, transparent);
          box-shadow: 0 0 8px rgba(255,255,255,.75), 0 0 20px rgba(210,225,255,.4);
          transform: translateX(calc(var(--p, 0) * 100%)); transition: transform .7s cubic-bezier(.22,1,.36,1); }
        .pg-slider.is-dragging .pg-thumb { transition: none; }
        @keyframes thumbGlow { 0% { box-shadow: 0 0 14px rgba(255,255,255,1), 0 0 36px rgba(210,225,255,.7); } 100% { box-shadow: 0 0 8px rgba(255,255,255,.75), 0 0 20px rgba(210,225,255,.4); } }
        .pg-slider.flash .pg-thumb { animation: thumbGlow 1.2s ease-out; }
        .pg-slider:focus-visible .pg-track { box-shadow: 0 0 0 1px rgba(255,255,255,.25), 0 0 10px rgba(255,255,255,.3); }
        /* A comet of stardust: the moving segment sheds tiny twinkling stars that drift behind it and fade. */
        .pg-sparks { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: none; z-index: 2; }

        /* Founders offer arrival: the app fades in on Credits (0.35s), or stays hidden until we know. */
        .pager-hold { opacity: 0; }
        .pager-fade { animation: pagerFade 0.35s ease both; }
        @keyframes pagerFade { from { opacity: 0; } to { opacity: 1; } }

        @media (prefers-reduced-motion: reduce) {
          .pg-thumb { transition: none; }
          .pg-sparks { display: none; }
          .pg-slider.flash .pg-thumb { animation: none; }
          .sky-cloud,
          .aurora-band { animation: none; }
          .pager-fade { animation-duration: 0.01s; }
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

              {panelIndex === PANEL.todaySky && (
                <TodaySkyPanel
                  userStatus={userStatus}
                  isActive={isShowing(PANEL.todaySky)}
                />
              )}

              {panelIndex === PANEL.credits && (
                <CreditsPanel
                  embedded
                  initialIntent={creditsIntent}
                  founder={founder}
                  isActive={isShowing(PANEL.credits)}
                  onFounderClosed={() => setFounder(null)}
                />
              )}
            </div>
          ))}
        </div>
      </div>


      {/* Page slider: tap a fifth of the line, or drag the glowing segment and let go. */}
      <nav className="page-nav" aria-label="Pages" data-no-swipe>
        <div
          ref={sliderRef}
          role="slider"
          tabIndex={0}
          className={`pg-slider${sliderEngaged ? " is-engaged" : ""}${sliderDragging ? " is-dragging" : ""}${sliderFlash ? " flash" : ""}`}
          aria-label="Pages"
          aria-valuemin={1}
          aria-valuemax={totalPanels}
          aria-valuenow={linePanel + 1}
          aria-valuetext={PAGE_LABELS[linePanel]}
          onPointerDown={onSliderDown}
          onPointerMove={onSliderMove}
          onPointerUp={onSliderUp}
          onPointerCancel={onSliderCancel}
        >
          <span className="pg-track" />
          <span ref={thumbRef} className="pg-thumb" onAnimationEnd={() => setSliderFlash(false)} />
        </div>
        <canvas ref={sparksRef} className="pg-sparks" aria-hidden="true" />
      </nav>

      {/* Screen-edge shimmer on a page swipe: above the panels, never takes touches. */}
      <canvas
        ref={edgeCanvasRef}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
        aria-hidden="true"
      />
    </div>
  );
}