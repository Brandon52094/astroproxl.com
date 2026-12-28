"use client";

/** MEMBERS — not open yet: just two words over the sky. One light passes through them each time the page comes on screen. */
export default function MembersPanel({ isActive = true }: { isActive?: boolean }) {
  return (
    <div className={`mb${isActive ? " on" : ""}`}>
      <style jsx global>{`
        .mb { box-sizing: border-box; height: 100%; display: grid; place-items: center; padding: env(safe-area-inset-top) 24px calc(env(safe-area-inset-bottom) + 56px); -webkit-user-select: none; user-select: none; }
        .mb p { margin: 0; padding: 6px 0; font: 500 20px/1.4 var(--font-caps), Cinzel, Georgia, serif; letter-spacing: .18em; text-indent: .18em; text-transform: uppercase; text-align: center; color: transparent; background: linear-gradient(105deg, #E3C47C 0 42%, #FFFDF4 50%, #E3C47C 58% 100%) 100% 0 / 300% 100%; -webkit-background-clip: text; background-clip: text; }
        .mb.on p { animation: mbShimmer 2.6s .4s linear both; }
        @keyframes mbShimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }
        @media (prefers-reduced-motion: reduce) { .mb.on p { animation: none; } }
      `}</style>
      <p>Coming Soon</p>
    </div>
  );
}
