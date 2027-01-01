import type { CSSProperties } from "react";
import { READING_THEMES } from "./ReadingAmbience";
import type { Bond } from "./SynergyRoom";

/**
 * The mood of each relationship, in the readings' own colors: Lovers is Love, Coworkers is Career.
 * Friend and Family use the teal and the gold the readings already have, with a small sign of their own.
 */
export const MOOD: Record<Bond, { c: string; l: string; d: string; line?: boolean }> = {
  Friend: { ...READING_THEMES.default, d: "M9 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M15 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11", line: true },
  Lovers: { ...READING_THEMES.love, d: "M12 21s-7.5-4.6-9.6-9.1C1 8.8 2.9 5 6.6 5c2.1 0 3.6 1.2 4.4 2.5.8-1.3 2.3-2.5 4.4-2.5 3.7 0 5.6 3.8 4.2 6.9C19.5 16.4 12 21 12 21z" },
  Coworkers: { ...READING_THEMES.career, d: "M3 17l6-6 4 4 8-8M15 7h6v6", line: true },
  Family: { ...READING_THEMES.ask, d: "M4 11.5 12 4.5l8 7M6.5 10v9.5h11V10", line: true },
};
// The same places as in the readings: [left %, top %, size, turn].
const SPOTS = [[9, 11, 14, -12], [87, 8, 11, 10], [20, 29, 10, 8], [91, 36, 13, -8], [6, 56, 12, 6], [82, 61, 10, -14], [15, 80, 13, 12], [72, 87, 11, -6], [94, 76, 9, 4]];

export default function SynergyMood({ bond, on }: { bond: Bond; on: boolean }) {
  const m = MOOD[bond], flat = m.line ? { fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const } : { fill: "currentColor" };
  return (
    <div className={`sm${on ? " on" : ""}`} aria-hidden="true" style={{ "--mc": m.c, "--ml": m.l } as CSSProperties}>
      {SPOTS.map(([x, y, w, r], j) => { const lo = .1 + (j % 3) * .03; return <span key={j} style={{ left: `${x}%`, top: `${y}%`, width: w, height: w, "--r": `${r}deg`, "--o1": lo, "--o2": lo + .26, animationDuration: `${3.4 + (j % 4) * .8}s`, animationDelay: `${(j * .9) % 4}s` } as CSSProperties}><svg viewBox="0 0 24 24"><path d={m.d} {...flat} /></svg></span>; })}
    </div>
  );
}

export const synergyMoodCss = `
.sm { position: absolute; inset: 0; overflow: hidden; pointer-events: none; opacity: 0; transition: opacity .7s ease; background: radial-gradient(circle at 50% 20%, rgba(var(--mc), .17), transparent 42%), radial-gradient(circle at 88% 84%, rgba(var(--ml), .08), transparent 32%), radial-gradient(circle at 6% 66%, rgba(var(--mc), .07), transparent 34%); } .sm.on { opacity: 1; transition: opacity 1.8s ease .7s; }
.sm span { position: absolute; color: rgb(var(--ml)); opacity: var(--o1); transform: translate(-50%, -50%) rotate(var(--r)); animation: smTwinkle ease-in-out infinite; } .sm svg { display: block; width: 100%; height: 100%; overflow: visible; }
@keyframes smTwinkle { 0%, 100% { opacity: var(--o1); transform: translate(-50%, -50%) rotate(var(--r)); } 50% { opacity: var(--o2); transform: translate(-50%, -50%) rotate(var(--r)) scale(1.15); } }
@media (prefers-reduced-motion: reduce) { .sm span { animation: none; } }
`;
