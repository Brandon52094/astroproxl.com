// FILE: lib/readingHandoff.ts
/**
 * READING HANDOFF: the button under the context window becomes the preparing screen's orb.
 *
 *   Your Day (startReadingHandoff)   the button fills with the reading's colour, gathers to a point of light, rises and
 *                                    opens into the orb while the colour spreads across the screen.
 *   Preparing (claimReadingHandoff)  takes the orb over: it glides onto the page's own orb, and this layer is gone.
 *
 * It's drawn on <body>, outside React, so it stays on screen while one page is swapped for the other: no black frame.
 */

export interface HandoffTheme { /** "r,g,b", from READING_THEMES */ c: string; l: string }
export interface Handoff {
  /** Resolves once the orb has landed: the moment to open the preparing page. */
  landed: Promise<void>;
  /** Fades it away (no credits, or an error): back to where they were. */
  cancel(): void;
}

/** How long the whole move takes (ms). The orb lands at 80% of it. */
const HANDOFF_MS = 2000;
/** The preparing page's orb (h-36 w-36). */
const ORB_SIZE = 144;
/** How strongly the reading's colour spreads across the screen (0-1). */
const BLOOM = 0.7;
/** If the preparing page never takes over (a failed navigation), the layer clears itself. */
const GIVE_UP_MS = 15_000;

interface Active { root: HTMLDivElement; back: HTMLDivElement; flyer: HTMLDivElement; claimed: Promise<void> | null; giveUp: number }
let active: Active | null = null;

function el(css: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement("div");
  d.style.cssText = css;
  parent.appendChild(d);
  return d;
}
function clear(a: Active) {
  window.clearTimeout(a.giveUp);
  a.root.remove();
  if (active === a) active = null;
}
const px = (r: { left: number; top: number; width: number; height: number }) =>
  ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });

export function startReadingHandoff({ from, label, theme, reduceMotion = false }: {
  /** The pressed button, on screen. */
  from: DOMRect;
  /** Its words, which fade as it fills. */
  label: string;
  theme: HandoffTheme;
  reduceMotion?: boolean;
}): Handoff {
  if (active) clear(active);
  const { c, l } = theme, ms = reduceMotion ? 500 : HANDOFF_MS;

  const root = el("position:fixed;inset:0;z-index:9999;overflow:hidden;", document.body);
  root.setAttribute("aria-hidden", "true");
  // The preparing page's own background, so nothing changes when it takes over.
  const back = el(
    "position:absolute;inset:0;opacity:0;background:" +
      `radial-gradient(circle at 50% 18%, rgba(${c},.12), transparent 34%),` +
      `radial-gradient(circle at 85% 82%, rgba(${l},.07), transparent 28%),` +
      "linear-gradient(180deg, #061120 0%, #050816 44%, #040611 100%);", root);
  const bloom = el(
    "position:absolute;width:1100px;height:1100px;margin:-550px 0 0 -550px;border-radius:50%;opacity:0;pointer-events:none;" +
      `background:radial-gradient(circle, rgba(${l},.55) 0%, rgba(${c},.42) 18%, rgba(${c},.16) 45%, transparent 68%);`, root);
  const flyer = el("position:absolute;border-radius:22px;", root);
  const skin = el(
    `position:absolute;inset:0;border-radius:inherit;border:1px solid rgb(${l});display:flex;align-items:center;justify-content:center;` +
      "overflow:hidden;white-space:nowrap;font:600 11px/1 var(--font-sans, ui-sans-serif, system-ui, sans-serif);letter-spacing:.16em;text-transform:uppercase;color:#0A0D1C;", flyer);
  const word = el("", skin);
  word.textContent = label;
  // The orb's three circles, as on the preparing page.
  const rings = [[0, `rgba(${c},.2)`], [9.44, `rgba(${c},.3)`], [18.9, `rgba(${l},.4)`]].map(([inset, colour]) =>
    el(`position:absolute;inset:${inset}%;border-radius:inherit;opacity:0;background:${colour};`, flyer));

  // Where the page's orb sits, near enough: the page glides it the last few pixels when it takes over.
  const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
  const ox = window.innerWidth / 2, oy = window.innerHeight / 2 - 8;
  const orb = { left: ox - ORB_SIZE / 2, top: oy - ORB_SIZE / 2, width: ORB_SIZE, height: ORB_SIZE };
  const dot = { left: cx - 21, top: cy - 21, width: 42, height: 42 };
  const glow = `0 0 34px 6px rgba(${l},.55), 0 0 90px 20px rgba(${c},.35)`;
  const soft = `0 0 18px 0 rgba(${l},.35), 0 0 40px 0 rgba(${c},.2)`;
  const calm = `0 0 0 0 rgba(${l},0), 0 0 0 0 rgba(${c},0)`;
  const full = `rgb(${l})`;
  const both = (duration: number, delay = 0, easing = "linear"): KeyframeAnimationOptions => ({ duration, delay, easing, fill: "both" });

  const a: Active = { root, back, flyer, claimed: null, giveUp: 0 };
  active = a;
  a.giveUp = window.setTimeout(() => { if (!a.claimed) clear(a); }, GIVE_UP_MS);

  if (reduceMotion) {
    Object.assign(flyer.style, px(orb), { borderRadius: "72px" });
    skin.style.display = "none";
    rings.forEach((r) => { r.style.opacity = "1"; });
    back.animate([{ opacity: 0 }, { opacity: 1 }], both(ms));
    flyer.animate([{ opacity: 0 }, { opacity: 1 }], both(ms));
  } else {
    flyer.animate([
      { ...px(from), offset: 0, borderRadius: "22px", transform: "scale(1)", boxShadow: soft, easing: "ease-out" },
      { ...px(from), offset: 0.09, borderRadius: "22px", transform: "scale(1.07)", boxShadow: glow, easing: "cubic-bezier(.5,0,.2,1)" },
      { ...px(dot), offset: 0.36, borderRadius: "72px", transform: "scale(1)", boxShadow: glow, easing: "cubic-bezier(.45,0,.15,1)" },
      { ...px(orb), offset: 0.8, borderRadius: "72px", transform: "scale(1)", boxShadow: soft },
      { ...px(orb), offset: 1, borderRadius: "72px", transform: "scale(1)", boxShadow: calm },
    ], both(ms));
    skin.animate([
      { offset: 0, backgroundColor: `rgba(${l},.2)`, opacity: 1 }, { offset: 0.09, backgroundColor: full, opacity: 1 },
      { offset: 0.42, backgroundColor: full, opacity: 1 }, { offset: 0.72, backgroundColor: full, opacity: 0 }, { offset: 1, backgroundColor: full, opacity: 0 },
    ], both(ms));
    word.animate([{ opacity: 1 }, { opacity: 0 }], both(ms * 0.13, ms * 0.05));
    rings.forEach((r, i) => r.animate([{ opacity: 0 }, { opacity: 1 }], both(ms * 0.3, ms * 0.36 + i * 40)));
    bloom.animate([
      { offset: 0, left: `${cx}px`, top: `${cy}px`, opacity: 0, transform: "scale(.04)" },
      { offset: 0.3, left: `${cx}px`, top: `${cy}px`, opacity: BLOOM * 0.6, transform: "scale(.14)", easing: "cubic-bezier(.45,0,.15,1)" },
      { offset: 0.8, left: `${ox}px`, top: `${oy}px`, opacity: BLOOM, transform: "scale(1)", easing: "ease-out" },
      { offset: 1, left: `${ox}px`, top: `${oy}px`, opacity: 0, transform: "scale(1.2)" },
    ], both(ms * 1.25));
    back.animate([{ opacity: 0 }, { opacity: 1 }], both(ms * 0.45, ms * 0.35, "ease"));
  }

  return {
    landed: new Promise((resolve) => window.setTimeout(resolve, reduceMotion ? ms : ms * 0.8 + 20)),
    cancel() {
      if (a.claimed || active !== a) return;
      const out = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease", fill: "both" });
      root.style.pointerEvents = "none";
      out.onfinish = () => clear(a);
      window.setTimeout(() => clear(a), 400);
    },
  };
}

/** True while an orb is on its way to the preparing page. */
export function hasReadingHandoff(): boolean {
  return active !== null;
}

/** The preparing page takes over: the orb glides onto `orb` (the page's own, still hidden). Resolves when it's there. */
export function claimReadingHandoff(orb: HTMLElement): Promise<void> {
  const a = active;
  if (!a) return Promise.resolve();
  if (a.claimed) return a.claimed;
  a.root.style.pointerEvents = "none";
  a.back.remove();   // the page's own background is behind it now, and is the same
  const from = a.flyer.getBoundingClientRect(), to = orb.getBoundingClientRect();
  a.claimed = new Promise((resolve) => {
    const settle = a.flyer.animate([{ ...px(from), boxShadow: getComputedStyle(a.flyer).boxShadow }, { ...px(to), boxShadow: "0 0 0 0 transparent" }],
      { duration: 380, easing: "cubic-bezier(.22,1,.36,1)", fill: "both" });
    const done = () => { a.flyer.style.visibility = "hidden"; resolve(); };
    settle.onfinish = done;
    window.setTimeout(done, 450);
    window.setTimeout(() => clear(a), 1200);   // the last of the colour fades out over the page
  });
  return a.claimed;
}