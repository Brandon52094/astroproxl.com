"use client";

import { useEffect, useRef } from "react";

/**
 * The AstroPlus Moon: her own Moon map wrapped around a ball. It rests while AstroPlus isn't picked, eases into a slow
 * turn when it is (one turn every TURN ms), and eases back to rest after. It's the same ball the whole time, so nothing
 * swaps or jumps. Draws only while it's moving. Reduced motion: it rests.
 */
const SIZE = 34, TURN = 20000, EASE = 700, LIFT = 84;
export default function TurningMoon({ on, tex = "/reading/tex-Moon.webp" }: { on: boolean; tex?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), want = useRef(on), wake = useRef<() => void>(() => {});
  want.current = on;
  useEffect(() => {
    const cv = ref.current, g = cv?.getContext("2d");
    if (!cv || !g) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches, n = Math.round(SIZE * Math.min(3, window.devicePixelRatio || 1));
    cv.width = cv.height = n;
    let raf = 0, dead = false;
    const im = new Image();
    im.onload = () => {
      if (dead) return;
      // The map at the size the ball needs, so the craters stay clean and don't shimmer.
      const tw = Math.min(im.naturalWidth, n * 4), th = tw >> 1, o = document.createElement("canvas"); o.width = tw; o.height = th;
      const og = o.getContext("2d", { willReadFrequently: true }); if (!og) return;
      og.imageSmoothingQuality = "high"; og.drawImage(im, 0, 0, tw, th);
      const src = og.getImageData(0, 0, tw, th).data, out = g.createImageData(n, n), d = out.data, r = n / 2;
      const at: number[] = [], lon: number[] = [], row: number[] = [], lit: number[] = [], a: number[] = [];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const px = (x + .5 - r) / r, py = (y + .5 - r) / r, q = Math.hypot(px, py), edge = Math.min(1, Math.max(0, (1 - q) * r + .5));
        if (!edge) continue;
        const k = q > .998 ? .998 / q : 1, X = px * k, Y = py * k, Z = Math.sqrt(Math.max(0, 1 - X * X - Y * Y));
        at.push((y * n + x) * 4); lon.push(Math.atan2(X, Z) / (2 * Math.PI) * tw); row.push(Math.min(th - 1, Math.floor((Math.asin(Y) / Math.PI + .5) * th)) * tw);
        lit.push(.7 + .32 * Math.pow(Z, .55)); a.push(edge * 255);
      }
      let c = tw * .5, speed = 0, last = 0, drawn = 0;
      const paint = () => {
        for (let i = 0; i < at.length; i++) {
          const u = (((c + lon[i]) % tw) + tw) % tw, u0 = u | 0, f = u - u0, p = (row[i] + u0) * 4, q = (row[i] + (u0 + 1) % tw) * 4, o = at[i], l = lit[i];
          for (let k = 0; k < 3; k++) d[o + k] = (LIFT + (src[p + k] * (1 - f) + src[q + k] * f) * (1 - LIFT / 255)) * l;
          d[o + 3] = a[i];
        }
        g.putImageData(out, 0, 0);
      };
      const step = (now: number) => {
        if (dead) return;
        const dt = Math.min(60, now - (last || now)); last = now;
        speed += ((want.current ? 1 : 0) - speed) * (1 - Math.exp(-dt / EASE)); c -= speed * dt / TURN * tw;
        if (now - drawn > 30) { drawn = now; paint(); } // slow enough that 30 a second looks the same as 60
        if (!want.current && speed < .01) { raf = 0; last = 0; speed = 0; return; }
        raf = requestAnimationFrame(step);
      };
      paint(); cv.dataset.ready = "1";
      wake.current = () => { if (!raf && !still) raf = requestAnimationFrame(step); };
      if (want.current) wake.current();
    };
    im.src = tex;
    return () => { dead = true; cancelAnimationFrame(raf); wake.current = () => {}; };
  }, [tex]);
  useEffect(() => { if (on) wake.current(); }, [on]);
  return <canvas ref={ref} className={"cr-tmoon" + (on ? " on" : "")} aria-hidden="true" />;
}
