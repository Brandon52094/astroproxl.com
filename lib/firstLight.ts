/**
 * The light that carries someone from one page to the next.
 *   dawn()  sign-in → birth details: one star on the night sky grows until the screen is white.
 *   dusk()  birth details → Your Day: their colour gathers into one star, night comes back, and the star fades
 *           away as Your Day comes in.
 * It lives on <body>, so changing pages never interrupts it. It never takes a touch, and it always clears itself away.
 */
const ID = "first-light";
const HOLD_MAX = 12000; // if the next page never arrives, let go
const NIGHT = "linear-gradient(180deg,#061120 0%,#050816 44%,#040611 100%)";
/** A soft falloff with no hard middle, so growing light reads as light and not as a disc. */
const SOFT = Array.from({ length: 17 }, (_, k) => {
  const end = Math.exp(-4.2), a = (Math.exp(-4.2 * (k / 16) ** 1.5) - end) / (1 - end);
  return `rgba(255,255,255,${a.toFixed(3)}) ${((100 * k) / 16).toFixed(1)}%`;
}).join(",");
const GLOW = Array.from({ length: 15 }, (_, k) => {
  const end = Math.exp(-3.6), a = (Math.exp(-3.6 * (k / 14) ** 2) - end) / (1 - end);
  return `rgba(0,0,0,${a.toFixed(3)}) ${((100 * k) / 14).toFixed(1)}%`;
}).join(",");
/** The glow behind the birth details, as a mask, so the page and the light that takes over from it match exactly. */
export const GLOW_MASK = `radial-gradient(closest-side,${GLOW})`;
export const GLOW_SIZE = 760;

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const css = (el: HTMLElement, s: Partial<CSSStyleDeclaration>) => Object.assign(el.style, s);

function layer(parent: HTMLElement, s: Partial<CSSStyleDeclaration>): HTMLElement {
  const el = document.createElement("i");
  css(el, { position: "absolute", display: "block", pointerEvents: "none", ...s });
  parent.append(el);
  return el;
}
function stage(): HTMLElement {
  document.getElementById(ID)?.remove();
  const root = document.createElement("div");
  root.id = ID;
  root.setAttribute("aria-hidden", "true");
  css(root, { position: "fixed", inset: "0", zIndex: "2147483000", overflow: "hidden", pointerEvents: "none" });
  document.body.append(root);
  return root;
}
/** The growing light: big enough at full size to cover the screen from its middle. */
function daylight(root: HTMLElement) {
  const big = Math.hypot(window.innerWidth, window.innerHeight) * 5.6;
  const light = layer(root, { left: "50%", top: "46%", width: "1200px", height: "1200px", margin: "-600px 0 0 -600px", borderRadius: "50%", background: `radial-gradient(closest-side,${SOFT})`, willChange: "transform,opacity" });
  const flat = layer(root, { inset: "0", background: "#fff", opacity: "0" });
  return { light, flat, full: big / 1200 };
}

/* ── Dawn ── */
/** Resolves once the screen is white. The birth details page calls dawnOver() when it's ready underneath. */
export async function dawn(): Promise<void> {
  const root = stage(), { light, flat, full } = daylight(root), quick = still();
  setTimeout(() => dawnOver(), HOLD_MAX);
  if (!quick) {
    light.animate([{ opacity: 0, transform: "scale(.004)" }, { opacity: 1, transform: "scale(.012)", offset: 0.15 }, { opacity: 1, transform: `scale(${full})` }], { duration: 2200, easing: "cubic-bezier(.7,0,.6,1)", fill: "forwards" });
  } else light.remove();
  flat.animate([{ opacity: 0 }, { opacity: 1 }], { duration: quick ? 300 : 850, delay: quick ? 0 : 1300, easing: "ease", fill: "forwards" });
  await wait(quick ? 320 : 2200);
}
/** White page under white light: this can't be seen, it just hands over. True if there was a dawn. */
export function dawnOver(): boolean {
  const root = document.getElementById(ID);
  if (!root || root.dataset.kind === "dusk") return false;
  const out = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: "forwards" });
  out.onfinish = () => root.remove();
  return true;
}

/* ── Dusk ── */
export interface Dusk {
  /** The chart is ready: night comes back. Resolves when it's dark enough to change pages. */
  fall(): Promise<void>;
  /** Something went wrong: back to the page as it was. */
  cancel(): void;
}
/** `glow` = the page's glow element (it takes over from exactly where that is); null = no colour yet. */
export function dusk(glow: HTMLElement | null, color: string): Dusk {
  const root = stage(), quick = still();
  root.dataset.kind = "dusk";
  const night = layer(root, { inset: "0", background: NIGHT, opacity: "0" });
  const { light, flat, full } = daylight(root);
  css(light, { transform: `scale(${full})`, opacity: "0" });
  flat.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, easing: "ease", fill: "forwards" });

  const W = window.innerWidth, H = window.innerHeight, star = layer(root, { left: "50%", top: "46%", width: "0", height: "0" });
  const box = glow?.getBoundingClientRect(), k = GLOW_SIZE;
  const tint = layer(star, { left: `${-k / 2}px`, top: `${-k / 2}px`, width: `${k}px`, height: `${k}px`, borderRadius: "50%", backgroundColor: color, willChange: "transform,opacity" });
  tint.style.setProperty("-webkit-mask-image", GLOW_MASK);
  tint.style.setProperty("mask-image", GLOW_MASK);
  const from = box && glow
    ? { opacity: Number(getComputedStyle(glow).opacity) || 0.17, transform: `translate(${box.left + box.width / 2 - W / 2}px,${box.top + box.height / 2 - H * 0.46}px) scale(${box.width / k})` }
    : { opacity: 0, transform: "scale(1)" };
  tint.animate([from, { opacity: 0.34, transform: "translate(0px,0px) scale(.13)" }], { duration: quick ? 1 : 1300, easing: "cubic-bezier(.6,0,.3,1)", fill: "forwards" });
  const core = layer(star, { left: "-2.5px", top: "-2.5px", width: "5px", height: "5px", borderRadius: "50%", background: "#fff", boxShadow: "0 0 8px 2px rgba(255,255,255,.95),0 0 22px 6px rgba(255,255,255,.45)", opacity: "0" });
  // While the chart is being worked out, the light breathes instead of showing a spinner.
  const breath = quick ? null : tint.animate([{ opacity: 0.34 }, { opacity: 0.2 }, { opacity: 0.34 }], { duration: 1900, delay: 1300, iterations: Infinity, easing: "ease-in-out" });
  const gathered = wait(quick ? 100 : 1250);
  let gone = false;
  const clear = (ms: number) => {
    if (gone) return;
    gone = true;
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease", fill: "forwards" }).onfinish = () => root.remove();
  };

  return {
    cancel: () => clear(400),
    async fall() {
      await gathered;
      breath?.cancel();
      css(night, { opacity: "1" });
      css(light, { opacity: "1" });
      flat.animate([{ opacity: 1 }, { opacity: 0 }], { duration: quick ? 300 : 650, easing: "ease", fill: "forwards" });
      if (quick) css(light, { opacity: "0" });
      else light.animate([{ opacity: 1, transform: `scale(${full})` }, { opacity: 1, transform: "scale(.02)", offset: 0.92 }, { opacity: 0, transform: "scale(.004)" }], { duration: 1500, easing: "cubic-bezier(.35,0,.35,1)", fill: "forwards" });
      core.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: quick ? 0 : 500, fill: "forwards" });
      void land();
      await wait(quick ? 200 : 900);
    },
  };

  /** Waits for Your Day, then the star fades where it is and the page comes through. */
  async function land() {
    const dark = wait(quick ? 300 : 1450), until = performance.now() + HOLD_MAX;
    while (performance.now() < until && !gone && !document.querySelector(".dp.is-revealed")) await wait(60);
    await dark;
    if (gone) return;
    star.animate([{ opacity: 1 }, { opacity: 0 }], { duration: quick ? 200 : 650, easing: "ease-out", fill: "forwards" });
    await wait(quick ? 0 : 350);
    clear(quick ? 400 : 1200);
  }
}
