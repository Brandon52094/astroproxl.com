"use client";

import React from "react";
import StarfieldBackground from "./StarfieldBackground";

/**
 * The night sky behind sign-in (and, soon, birth details): the app's own background and stars,
 * with a little Northern Lights at the top and bottom edges. `bright` lifts the lights for the way in.
 */
const EASE = [1, 0.833, 0.682, 0.547, 0.427, 0.323, 0.233, 0.159, 0.1, 0.054, 0.023, 0.006, 0]; // a soft edge, no visible rings
const TEAL = "45,212,191", VIOLET = "139,92,246", BLUE = "56,132,255";
/** x and rx are % of the width, so it fits any screen; y and ry are px. */
const light = (rgb: string, alpha: number, x: number, y: number, rx: number, ry: number) =>
  `radial-gradient(${rx}% ${ry}px at ${x}% ${y}px,${EASE.map((e, i) => `rgba(${rgb},${(alpha * e).toFixed(4)}) ${((i / 12) * 100).toFixed(1)}%`).join(",")})`;
const TOP = [light(TEAL, 0.464, 21.4, 0, 59, 250), light(VIOLET, 0.619, 76.8, -10, 62.5, 270), light(BLUE, 0.413, 50, -20, 57, 210)].join(",");
const BOTTOM = [light(TEAL, 0.48, 76.8, 470, 60.7, 230), light(VIOLET, 0.6, 21.4, 480, 62.5, 250), light(BLUE, 0.44, 50, 490, 59, 210)].join(",");

export default function NightSky({ bright = false }: { bright?: boolean }) {
  return (
    <div className="nsky" aria-hidden="true">
      <i className="nsky-c v" />
      <i className="nsky-c b" />
      <i className="nsky-c t" />
      <div className={"nsky-l" + (bright ? " on" : "")}>
        <i className="up" style={{ background: TOP }} />
        <i className="down" style={{ background: BOTTOM }} />
      </div>
      <div className="nsky-s"><StarfieldBackground /></div>
      <style jsx global>{`
        .nsky { position: fixed; inset: 0; overflow: hidden; pointer-events: none; background: linear-gradient(180deg, #061120 0%, #050816 44%, #040611 100%); }
        .nsky i, .nsky-l, .nsky-s { position: absolute; }
        .nsky-l, .nsky-s { inset: 0; }
        .nsky-c { border-radius: 50%; animation: 3s ease-in-out infinite alternate; }
        .nsky-c.v { width: 206%; height: 70%; left: -76%; top: -22%; background: radial-gradient(closest-side, rgba(110,60,210,.15), rgba(91,33,182,.05) 55%, transparent); animation-name: nsky-v; animation-duration: 110s; }
        .nsky-c.b { width: 185%; height: 62%; right: -82%; top: 28%; background: radial-gradient(closest-side, rgba(37,99,235,.12), rgba(30,64,175,.04) 55%, transparent); animation-name: nsky-b; animation-duration: 130s; }
        .nsky-c.t { width: 174%; height: 55%; left: 0; bottom: -28%; background: radial-gradient(closest-side, rgba(13,148,136,.09), rgba(20,120,110,.03) 55%, transparent); animation-name: nsky-t; animation-duration: 150s; }
        .nsky-l { opacity: .175; transition: opacity 1.6s ease; }
        .nsky-l.on { opacity: .62; }
        .nsky-l i { left: -60px; right: -60px; height: 470px; will-change: transform, opacity; animation: nsky-up 13s ease-in-out infinite alternate; }
        .nsky-l .up { top: 0; transform-origin: 50% 0; }
        .nsky-l .down { bottom: 0; transform-origin: 50% 100%; animation: nsky-down 17s ease-in-out -8s infinite alternate; }
        .nsky-s { -webkit-mask-image: linear-gradient(#000 19%, rgba(0,0,0,.13) 25%, rgba(0,0,0,.13) 73%, #000 79%); mask-image: linear-gradient(#000 19%, rgba(0,0,0,.13) 25%, rgba(0,0,0,.13) 73%, #000 79%); }
        @keyframes nsky-v { from { opacity: .8; } to { transform: translate3d(8%,6%,0) scale(1.12); opacity: 1; } }
        @keyframes nsky-b { from { transform: scale(1.05); opacity: 1; } to { transform: translate3d(-9%,-5%,0) scale(.95); opacity: .7; } }
        @keyframes nsky-t { from { opacity: .7; } to { transform: translate3d(6%,-7%,0) scale(1.1); opacity: 1; } }
        @keyframes nsky-up { from { opacity: .72; transform: translate3d(-26px,0,0) scaleY(.94); } to { opacity: 1; transform: translate3d(26px,0,0) scaleY(1.1); } }
        @keyframes nsky-down { from { opacity: .7; transform: translate3d(14px,0,0) scaleY(.92); } to { opacity: 1; transform: translate3d(-14px,0,0) scaleY(1.1); } }
        @media (prefers-reduced-motion: reduce) { .nsky i { animation: none !important; } .nsky-l { transition: none; } }
      `}</style>
    </div>
  );
}
