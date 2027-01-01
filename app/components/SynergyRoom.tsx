"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Who } from "@/lib/chart/people";

/**
 * SYNERGY — two energies coming together.
 *
 *   One light      the reader's, in the middle, in their Big Three's colors: Sun at the heart, then Moon, then Rising.
 *   Two lights     when they pick someone, that person's light comes in as a mirror of theirs, in its own three colors, and each sends a little of
 *                  itself across to the other.
 *   One light      when they say who that person is to them, the two circle in and become one, in the color of that relationship.
 *
 * A birthday is enough; a time makes it more accurate. Nothing typed here is saved.
 */
export const BONDS = ["Friend", "Lovers", "Coworkers", "Family"] as const;
export type Bond = (typeof BONDS)[number];
const LIGHT = [[253, 176, 104], [110, 231, 183], [214, 224, 246], [125, 185, 255]]; // fire, earth, air, water: the chart's own colors

const asDate = (d: string) => d.length > 4 ? `${d.slice(0, 2)} / ${d.slice(2, 4)} / ${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)} / ${d.slice(2)}` : d;
const asTime = (v: string) => { const half = /p/i.test(v) ? " PM" : /a/i.test(v) ? " AM" : "", d = v.replace(/\D/g, "").slice(0, 4), h = d.length > 3 || (d.length === 3 && +d.slice(0, 2) > 12) || (d.length === 3 && half) ? d.length - 2 : 0; return (h ? `${d.slice(0, h)}:${d.slice(h)}` : d) + half; };
export function when(day: string, time: string): number | null {
  if (day.length < 8) return null;
  const m = +day.slice(0, 2), d = +day.slice(2, 4), y = +day.slice(4), at = Date.UTC(y, m - 1, d), k = new Date(at), t = time.match(/^(\d{1,2}):(\d{2}) (AM|PM)$/);
  if (k.getUTCMonth() !== m - 1 || k.getUTCDate() !== d || y < 1950 || at > Date.now()) return null;
  return at + (t ? ((+t[1] % 12) + (t[3] === "PM" ? 12 : 0)) * 36e5 + +t[2] * 6e4 : 18 * 36e5);
}

export interface Them { day: string; time: string; place: string }
export const NOBODY: Them = { day: "", time: "", place: "" };
export function readThem(t: Them) {
  const at = when(t.day, t.time), timed = at !== null && /M$/.test(t.time) && t.time.includes(":");
  return { at, timed, known: at === null ? 0 : !timed ? 1 : t.place.trim().length < 2 ? 2 : 3 };
}

/** What's typed, as numbers: null until it's a real birthday; the time is null until it says AM or PM. */
export function typed(t: Them): { day: [number, number, number]; time: [number, number] | null } | null {
  if (when(t.day, t.time) === null) return null;
  const m = t.time.match(/^(\d{1,2}):(\d{2}) (AM|PM)$/);
  return { day: [+t.day.slice(4), +t.day.slice(0, 2), +t.day.slice(2, 4)], time: m && +m[1] > 0 && +m[1] < 13 && +m[2] < 60 ? [(+m[1] % 12) + (m[3] === "PM" ? 12 : 0), +m[2]] : null };
}

/** Their three lights. What isn't known yet borrows the color inside it: no Rising, the Moon's; a Moon that changed signs that day, the Sun's. */
const three = (w: Who) => { const el = (l: number) => LIGHT[Math.floor(l / 30) % 4], sun = el(w.lon.Sun), moon = w.moonWaits ? sun : el(w.lon.Moon); return [sun, moon, w.rising === null ? moon : LIGHT[w.rising % 4]]; };

export default function SynergySky({ me, them, on, name, joined, mood }: { me: Who; them: Who | null; on: boolean; name: string; joined: boolean; mood: { c: string; l: string } | null }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const scene = useRef({ me: [LIGHT[2], LIGHT[2], LIGHT[2]], them: null as number[][] | null, name: "", joined: false, mood: { c: "241,214,148", l: "255,232,190" } });
  useEffect(() => { const s = scene.current; s.joined = joined && them !== null; if (them) s.name = name; if (mood) s.mood = mood; s.me = three(me); s.them = them && three(them); }, [me, them, name, joined, mood]);

  useEffect(() => {
    const cv = canvas.current, g = cv?.getContext("2d"); if (!cv || !g || !on) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches, dpr = Math.min(2.5, devicePixelRatio || 1), W = cv.offsetWidth, H = cv.offsetHeight, U = Math.min(W, H) / 400; cv.width = W * dpr; cv.height = H * dpr;
    const caps = `${getComputedStyle(cv).getPropertyValue("--font-caps") || "Georgia"}, Cinzel, Georgia, serif`;
    const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }, bell = (n: number) => rnd(n) + rnd(n + .37) + rnd(n + .71) - 1.5, smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
    /** Dust, in pairs, so theirs is a true mirror of the reader's: whose it is, which arm, how far out, which of the three colors, and whether it's one of the few that cross over. */
    const dust = Array.from({ length: 1700 }, (_, n) => ({ n, i: n >> 1 })).map(({ n, i }) => ({ s: n & 1, arm: i & 1, u: Math.pow(rnd(i), .75), dr: bell(i + 1000), dt: bell(i + 2000), size: .6 + rnd(i + 3000) * 1.1, tw: rnd(i + 4000) * 6.3, hot: rnd(i + 5000) > .87, late: rnd(i + 6000), cross: rnd(i + 7000) < .17, f: rnd(i + 8000), up: rnd(i + 9000) < .5 ? 1 : -1, band: 0 })).map((d) => ({ ...d, band: Math.max(0, Math.min(2, Math.floor((d.u + d.dt * .07) * 3.1))) }));
    const TILT = .64, cr = Math.cos(-.3), sr = Math.sin(-.3), cx = W / 2, cy = H / 2, half = 98 * U;
    let raf = 0, last = 0, t0 = 0, here = 0, join = 0, spin = 0, hue: number[][] | null = null, feel: number[] | null = null, soft: number[] | null = null;
    const glow = (x: number, y: number, r: number, rgb: string, k: number, pow: number) => { if (k < .004) return; const q = g.createRadialGradient(x, y, 0, x, y, r); for (let n = 0; n <= 8; n++) q.addColorStop(n / 8, `rgba(${rgb},${(k * Math.pow(1 - n / 8, pow)).toFixed(4)})`); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame); if (!t0) t0 = now; const dt = Math.min(50, now - (last || now)), s = scene.current; last = now; const sec = (now - t0) / 1000;
      const to = (v: number, goal: number, ms: number) => still ? goal : Math.max(0, Math.min(1, v + Math.sign(goal - v) * Math.min(Math.abs(goal - v), dt / ms)));
      here = to(here, s.them || join > .02 ? 1 : 0, 1500); join = to(join, s.joined && here > .6 ? 1 : 0, 2100); if (!still) spin += dt / 1000 * (.22 + .5 * Math.sin(join * Math.PI));
      const two = smooth(here), one = smooth(join), mine = s.me, goal = s.them ?? hue ?? mine, melt = 1 - Math.exp(-dt / 500), toward = (a: number[] | null, b: number[]) => a ? a.map((v, k) => v + (b[k] - v) * melt) : b; hue = hue && here > .04 ? hue.map((c, i) => toward(c, goal[i])) : goal;
      const moodC = s.mood.c.split(",").map(Number), moodL = s.mood.l.split(",").map(Number); feel = one > .02 ? toward(feel, moodC) : moodC; soft = one > .02 ? toward(soft, moodL) : moodL;
      const tones = [[feel, soft, feel], [soft, feel, soft]], col = [mine, hue].map((three, i) => three.map((c, b) => c.map((v, k) => v + (tones[i][b][k] - v) * one * .78))), css = col.map((three) => three.map((c) => c.map(Math.round).join(",")));
      // Where each light is. They face each other, then circle in, half a turn, until they're in the same place.
      const turn = one * Math.PI * 1.1, gap = half * (1 - one), bob = still ? 0 : Math.sin(sec * .7) * 4 * U * two * (1 - one);
      const at = [[cx - Math.cos(turn) * gap * two, cy - Math.sin(turn) * gap * TILT * two + bob], [cx + Math.cos(turn) * (gap + (1 - two) * 130 * U), cy + Math.sin(turn) * gap * TILT + bob]], show = [1, two];
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.globalCompositeOperation = "lighter";
      const swell = Math.sin(Math.PI * smooth((join - .55) / .45));
      // As one: both colors still there, on either side of the same heart.
      for (const i of [0, 1]) { const o = one * 34 * U * (i ? 1 : -1), a = spin * .8; glow(at[i][0] + Math.cos(a) * o, at[i][1] + Math.sin(a) * o * TILT, (150 + 45 * one) * U, css[i][2], (.20 + .12 * one + .10 * swell) * show[i], 2.1); glow(at[i][0] + Math.cos(a) * o, at[i][1] + Math.sin(a) * o * TILT, 104 * U, css[i][1], .20 * show[i], 2); }
      const own = 1.42 - .42 * two; // alone, it fills the space it has
      for (const d of dust) {
        if (d.s && two < .02) continue;
        const j = smooth(join * 1.45 - d.late * .45), c = at[d.s], twk = .72 + .32 * Math.sin(sec * 1.2 + d.tw);
        let x: number, y: number, al = Math.pow(1 - d.u, .9) * twk * show[d.s], rgb = css[d.s][d.band];
        const R0 = (13 + d.u * 74 + d.dr * (3 + d.u * 13)) * U * own, T0 = d.arm * Math.PI + d.u * 3.7 + d.dt * .28 + spin, ax = Math.cos(T0) * R0, ay = Math.sin(T0) * R0 * TILT;
        x = c[0] + (ax * cr - ay * sr) * (d.s ? -1 : 1); y = c[1] + ax * sr + ay * cr;
        if (d.cross && two > .02) {
          // A little of each goes across to the other, and picks up their color on the way.
          const f = (d.f + sec * .13) % 1, v = smooth(f), o = at[1 - d.s], bow = d.up * Math.sin(f * Math.PI) * (46 + d.dr * 20) * U, px = c[0] + (o[0] - c[0]) * v + d.dt * 5 * U * (d.s ? -1 : 1), py = c[1] + (o[1] - c[1]) * v + bow, k = two * (1 - j);
          x += (px - x) * k; y += (py - y) * k; al = al * (1 - k) + Math.sin(f * Math.PI) * .9 * twk * k; if (k > .3) { const m = v * .85, A = col[d.s][d.band], B = col[1 - d.s][d.band]; rgb = `${A[0] + (B[0] - A[0]) * m | 0},${A[1] + (B[1] - A[1]) * m | 0},${A[2] + (B[2] - A[2]) * m | 0}`; }
        }
        if (j > 0) { const R1 = (16 + d.u * 138 + d.dr * (4 + d.u * 16)) * U, T1 = d.s * Math.PI + d.u * 4.6 + d.dt * .34 + spin, bx = Math.cos(T1) * R1, by = Math.sin(T1) * R1 * TILT; x += (cx + bx * cr - by * sr - x) * j; y += (cy + bx * sr + by * cr - y) * j; al += (Math.pow(1 - d.u, .8) * twk - al) * j; }
        if (al < .025) continue;
        g.fillStyle = d.hot ? `rgba(255,248,232,${al})` : `rgba(${rgb},${al * .9})`; g.beginPath(); g.arc(x, y, d.size * U * .72, 0, 7); g.fill();
      }
      // The lights themselves.
      for (const i of [0, 1]) { const k = show[i] * (i ? 1 - .5 * one : 1), b = U * (1.2 - .2 * two) * (still ? 1 : 1 + .025 * Math.sin(sec * 1.5)), [x, y] = at[i]; glow(x, y, 80 * b, css[i][0], .8 * k, 2.4); glow(x, y, 25 * b, "255,246,228", .9 * k, 2); }
      glow(cx, cy, (70 + 60 * swell) * U, soft.map(Math.round).join(","), one * .34 + swell * .36, 2.4);
      for (const i of [0, 1]) { const r = (10.5 + 4 * one + 2 * swell) * U * (1.2 - .2 * two), [x, y] = at[i], q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(255,255,255,${show[i]})`); q.addColorStop(.6, `rgba(255,255,255,${.95 * show[i]})`); q.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
      g.globalCompositeOperation = "source-over";
      // Whose light it is, until they're one.
      const say = 1 - smooth(join * 3); if (say > .01) { g.font = `500 12px ${caps}`; g.textAlign = "center"; g.textBaseline = "middle"; if ("letterSpacing" in g) g.letterSpacing = "1.8px"; g.shadowColor = "rgba(3,6,18,.95)"; g.shadowBlur = 8; ["You", s.name || "Them"].forEach((w, i) => { const a = say * (i ? smooth((here - .5) * 2) : two); if (a < .01) return; g.fillStyle = `rgba(236,241,250,${a})`; g.fillText(w.toUpperCase(), at[i][0] + 1, at[i][1] + 98 * U); }); g.shadowBlur = 0; }
    };
    raf = requestAnimationFrame(frame); return () => cancelAnimationFrame(raf);
  }, [on]);
  return <div className="sy"><canvas ref={canvas} aria-hidden="true" /></div>;
}

/** Under the container: what they know about the other person. The line under each lights when it counts: that's the accuracy. */
export function SynergyFields({ them, onThem }: { them: Them; onThem: (t: Them) => void }) {
  const { timed, known } = readThem(them), [held, setHeld] = useState(false);
  const next = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key !== "Enter") return; e.preventDefault(); const all = [...(e.currentTarget.closest(".sy-in")?.querySelectorAll("input") ?? [])], i = all.indexOf(e.currentTarget); if (all[i + 1]) all[i + 1].focus(); else e.currentTarget.blur(); };
  return (
    <div className="sy-in" role="group" aria-label={`About them. Accuracy ${known} of 3`} data-no-swipe>
      <label className={known > 0 ? "on" : ""}><input aria-label="Their birthday" value={asDate(them.day)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} onChange={(e) => onThem({ ...them, day: e.target.value.replace(/\D/g, "").slice(0, 8) })} onKeyDown={next} inputMode="numeric" placeholder={held ? "mm / dd / yyyy" : "Birthday"} autoComplete="off" enterKeyHint="next" /><i /></label>
      <label className={known > 1 ? "on" : ""}><input aria-label="Their birth time, if you know it" value={them.time} onChange={(e) => onThem({ ...them, time: e.target.value.length < them.time.length ? e.target.value : asTime(e.target.value) })} onKeyDown={next} placeholder="Time" autoComplete="off" enterKeyHint="next" /><i /></label>
      <label className={known > 2 ? "on" : timed ? "" : "wait"}><input aria-label="Where they were born" value={them.place} onChange={(e) => onThem({ ...them, place: e.target.value })} onKeyDown={next} placeholder="Place" autoComplete="off" enterKeyHint="done" maxLength={80} /><i /></label>
    </div>
  );
}
