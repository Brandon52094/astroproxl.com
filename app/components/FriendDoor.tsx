"use client";

import { useEffect, useRef, useState } from "react";
import { Code, FriendStyles, Planet } from "./AstroFriends";
import FriendChart, { type FriendSees } from "./FriendChart";

/** The page a friend's link opens: their planet in the dark, four boxes for the code, then their chart. */
interface Answer { signedIn?: boolean; locked?: boolean; name?: string; planet?: string; chart?: FriendSees; error?: string }

export default function FriendDoor({ link }: { link: string }) {
  const [door, setDoor] = useState<{ name: string; planet: string } | null>(null), [chart, setChart] = useState<FriendSees | null>(null);
  const [signedIn, setSignedIn] = useState(false), [inside, setInside] = useState(false), [gone, setGone] = useState("");
  const [code, setCode] = useState(""), [state, setState] = useState<"" | "ok" | "no">(""), [line, setLine] = useState("Enter the code they gave you.");
  const sky = useRef<HTMLCanvasElement>(null), asking = useRef(false);

  useEffect(() => {
    let off = false;
    fetch(`/api/friends/chart?link=${encodeURIComponent(link)}`).then((r) => r.json()).then((d: Answer) => {
      if (off) return;
      setSignedIn(!!d.signedIn);
      if (d.chart) { setChart(d.chart); setInside(true); } else if (d.locked) setDoor({ name: d.name ?? "A friend", planet: d.planet ?? "Sun" }); else setGone(d.error ?? "This link doesn’t open a chart.");
    }).catch(() => { if (!off) setGone("Couldn’t open this right now."); });
    return () => { off = true; };
  }, [link]);

  /* Quiet stars, drawn once for the size of the screen */
  useEffect(() => {
    const draw = () => {
      const c = sky.current, x = c?.getContext("2d");
      if (!c || !x) return;
      const q = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
      c.width = w * q; c.height = h * q; x.scale(q, q); x.fillStyle = "#dfe7ff";
      let s = 41; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let i = Math.round((w * h) / 3200); i > 0; i--) { x.globalAlpha = 0.1 + r() * 0.5; x.beginPath(); x.arc(r() * w, r() * h, 0.3 + r() ** 4 * 1.4, 0, 7); x.fill(); }
    };
    draw(); window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, []);

  const type = async (v: string, sent = false) => {
    if (asking.current || state === "ok") return;
    setCode(v);
    if (v.length < 4) return;
    asking.current = true;
    const wait = new Promise((ok) => window.setTimeout(ok, 460));
    try {
      const r = await fetch("/api/friends/chart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link, code: v }) });
      const d = (await r.json()) as Answer;
      if (d.chart) { (document.activeElement as HTMLElement | null)?.blur?.(); setState("ok"); setChart(d.chart); setSignedIn(!!d.signedIn); setLine(d.signedIn ? "Saved to your Astro Friends." : "It’s open."); return; }
      setLine(sent && r.status === 403 ? "That code has changed. Ask them for the new one." : d.error ?? "Couldn’t open this right now."); setState("no"); await wait; setState(""); setCode("");
    } catch { setLine("Couldn’t open this right now."); setCode(""); } finally { asking.current = false; }
  };
  /* A shared link carries its code after the #. It types itself in, once, and leaves the address. */
  const typing = useRef(type); typing.current = type;
  useEffect(() => {
    const sent = /^#(\d{4})$/.exec(window.location.hash)?.[1];
    if (!door || !sent) return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    for (let i = 1; i <= 4; i++) window.setTimeout(() => { if (i < 4) setCode(sent.slice(0, i)); else void typing.current(sent, true); }, 700 + i * 190);
  }, [door]);
  const signUp = `/sign-up?redirect_url=${encodeURIComponent(`/friend/${link}`)}`;

  return (
    <main className="af door">
      <FriendStyles />
      <style jsx global>{`
        .af.door { position: fixed; inset: 0; overflow: hidden; background: radial-gradient(120% 60% at 50% 20%, #0b1030, #050816 60%, #03050f); } .door canvas.sky2 { position: absolute; inset: 0; width: 100%; height: 100%; }
        .door .gate { position: absolute; inset: 0; overflow-y: auto; display: flex; flex-direction: column; align-items: center; padding: calc(env(safe-area-inset-top) + 24px) 24px calc(env(safe-area-inset-bottom) + 24px); text-align: center; animation: afIn .8s; }
        .door .mark { font: 500 25px/30px var(--d); letter-spacing: .01em; color: #fff; } .door .mark sup { position: relative; top: -.62em; margin-left: 2px; vertical-align: baseline; font: 500 9px/1 var(--caps); letter-spacing: .06em; color: #F1D694; }
        .door .big { width: 148px; height: 148px; margin: clamp(18px, 5vh, 46px) 0 clamp(16px, 3.4vh, 32px); border-radius: 36px; } .door .big img { transition: filter 1.2s, opacity 1.2s; } .door .big.dark img { filter: brightness(.28) blur(5px); opacity: .75; }
        .door h2 { max-width: 100%; overflow: hidden; text-overflow: ellipsis; } .door .sub { margin: 10px 0 clamp(18px, 4.4vh, 42px); min-height: 21px; color: #A9B6CB; } .door .btn { margin-top: clamp(20px, 4.6vh, 44px); flex: none; }
        .door a.up2 { margin-top: 22px; font-size: 15px; color: #F1D694; text-decoration: underline; text-decoration-color: rgba(241,214,148,.5); text-underline-offset: 5px; } .door .in2 { position: absolute; inset: 0; animation: afIn .9s; }
      `}</style>
      <canvas className="sky2" ref={sky} aria-hidden="true" />
      {!inside && (door || gone) && <div className="gate">
        <div className="mark" aria-label="AstroPro XL">AstroPro<sup>XL</sup></div>
        {door ? <>
          <Planet of={door.planet} className={state === "ok" ? "big" : "big dark"} />
          <h2>{door.name}’s chart</h2>
          <p className="sub" aria-live="polite"><span className="soft" key={line}>{line}</span></p>
          <Code value={code} onChange={(v) => void type(v)} state={state} />
          <button type="button" className="btn" disabled={!chart} onClick={() => setInside(true)}>Open chart</button>
        </> : <p className="sub" style={{ marginTop: "24vh" }}>{gone}</p>}
        {!signedIn && <a className="up2" href={signUp}>Sign Up &amp; get a free Reading</a>}
      </div>}
      {inside && chart && <div className="in2"><FriendChart chart={chart} active tabs={false} back={signedIn ? "Your chart" : "Sign Up"} onBack={() => window.location.assign(signedIn ? "/" : signUp)} /></div>}
    </main>
  );
}
