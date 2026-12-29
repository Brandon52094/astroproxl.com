"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";

import NightSky from "@/app/components/NightSky";
import { burst, moonGlobe, sweep } from "@/app/components/signInLights";
import { loadSky } from "@/lib/chart/sky";
import { dawn } from "@/lib/firstLight";

/** Where people go once they are in, unless a link (like a friend's chart) asked for somewhere else. */
const HOME = "/reading/intake";
/** Someone new goes straight to their birth details, and the night turns to day on the way. */
const BIRTH_DETAILS = "/chart-data";
/** What they get, one line at a time under Continue. */
const LINES = ["Real astrological accuracy", "Unbiased calculated readings", "Ask about anything", "Be prepared for dates that matter", "No more unknown"];
const SIGNS = "Aries Taurus Gemini Cancer Leo Virgo Libra Scorpio Sagittarius Capricorn Aquarius Pisces".split(" ");
const phaseName = (e: number) =>
  e < 6 || e > 354 ? "New Moon" : e < 84 ? "Waxing Crescent" : e < 96 ? "First Quarter" : e < 174 ? "Waxing Gibbous" : e < 186 ? "Full Moon" : e < 264 ? "Waning Gibbous" : e < 276 ? "Last Quarter" : "Waning Crescent";
const isStill = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/** Only ever a page of this app: a link can't send someone to another website. */
function destination(): string {
  try {
    const asked = new URLSearchParams(window.location.search).get("redirect_url");
    if (!asked) return HOME;
    const url = new URL(asked, window.location.origin);
    if (url.origin !== window.location.origin || /^\/sign-(in|up)(\/|$)/.test(url.pathname)) return HOME;
    return url.pathname + url.search + url.hash;
  } catch {
    return HOME;
  }
}

/** Clerk's reason, whichever shape it arrives in. */
function reason(error: unknown): { code: string; text: string } {
  const e = error as { code?: string; message?: string; longMessage?: string; errors?: Array<{ code?: string; message?: string; longMessage?: string }> } | null;
  const first = e?.errors?.[0];
  return { code: first?.code ?? e?.code ?? "", text: first?.longMessage ?? first?.message ?? e?.longMessage ?? "" };
}
function plain(error: unknown): string {
  const { code, text } = reason(error);
  if (code === "form_code_incorrect") return "That code isn’t right. Try again.";
  if (code === "verification_expired") return "That code ran out. Tap Send again.";
  if (code === "verification_failed" || code === "too_many_requests" || code === "user_locked") return text || "Too many tries. Wait a moment, then tap Send again.";
  if (code === "form_param_format_invalid") return "Check your email address.";
  return text || "Something went wrong. Please try again.";
}

type Way = "in" | "up";

export default function SignInPage() {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();

  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(false);
  const [note, setNote] = useState("");
  const [typing, setTyping] = useState(false);
  /** After the last number: wait (checking) → lit (light runs across) → in (You're in) → form fades → name fades. */
  const [end, setEnd] = useState<"" | "wait" | "no" | "lit" | "in" | "form" | "name">("");
  const [line, setLine] = useState({ at: 0, cls: "" });
  const [tonight, setTonight] = useState<{ angle: number; moon: string; sun: string } | null>(null);

  const way = useRef<Way>("in"), leaving = useRef(false), resumed = useRef(false), swept = useRef(false);
  const mark = useRef<HTMLHeadingElement>(null), row = useRef<HTMLDivElement>(null), moon = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const emailBox = useRef<HTMLInputElement>(null), codeBox = useRef<HTMLInputElement>(null);

  // Already signed in: straight through.
  useEffect(() => {
    if (isLoaded && isSignedIn && !leaving.current) { leaving.current = true; router.replace(destination()); }
  }, [isLoaded, isSignedIn, router]);

  // Phones often reload an app while someone is away reading their email. If a code is still good, open on the code page.
  useEffect(() => {
    if (!isLoaded || isSignedIn || resumed.current) return;
    resumed.current = true;
    const fresh = (v?: { status?: string | null; strategy?: string | null; expireAt?: Date | null } | null) =>
      v?.status === "unverified" && v.strategy === "email_code" && v.expireAt ? new Date(v.expireAt).getTime() : 0;
    const a = signIn?.status === "needs_first_factor" && signIn.identifier ? fresh(signIn.firstFactorVerification) : 0;
    const b = signUp?.status === "missing_requirements" && signUp.emailAddress ? fresh(signUp.verifications.emailAddress) : 0;
    if (Math.max(a, b) < Date.now() + 15000) return;
    way.current = a >= b ? "in" : "up";
    setEmail((a >= b ? signIn.identifier : signUp.emailAddress) ?? "");
    setStep("code");
  }, [isLoaded, isSignedIn, signIn, signUp]);

  // Tonight's real Moon and Sun.
  useEffect(() => {
    let gone = false;
    loadSky().then((sky) => {
      if (gone) return;
      const now = Date.now(), m = sky.lon("Moon", now), s = sky.lon("Sun", now);
      setTonight({ angle: (m - s + 360) % 360, moon: SIGNS[Math.floor(m / 30)], sun: SIGNS[Math.floor(s / 30)] });
    }).catch(() => {});
    return () => { gone = true; };
  }, []);
  useEffect(() => (tonight && step === "email" && moon.current ? moonGlobe(moon.current, tonight.angle, isStill()) : undefined), [tonight, step]);

  // The Northern Lights cross the name once, when the page opens.
  useEffect(() => {
    if (isStill()) return;
    let stop = () => {}, gone = false;
    const go = () => { if (!gone && !swept.current && mark.current) { stop = sweep(mark.current, 700); swept.current = true; } };
    document.fonts.ready.then(go, go);
    return () => { gone = true; stop(); swept.current = false; };
  }, []);

  useEffect(() => {
    if (step !== "email" || isStill()) return;
    let a: ReturnType<typeof setTimeout>, b: ReturnType<typeof setTimeout>;
    const turn = setInterval(() => {
      setLine((l) => ({ ...l, cls: "out" }));
      a = setTimeout(() => setLine((l) => ({ at: (l.at + 1) % LINES.length, cls: "pre" })), 400);
      b = setTimeout(() => setLine((l) => ({ ...l, cls: "" })), 440);
    }, 3200);
    return () => { clearInterval(turn); clearTimeout(a); clearTimeout(b); setLine((l) => ({ ...l, cls: "" })); };
  }, [step]);

  // While the keyboard is up, centre everything in the space above it so Continue is never covered.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const up = vv.scale < 1.05 && window.innerHeight - vv.height > 120;
      el.style.top = up ? `${vv.offsetTop}px` : "";
      el.style.height = up ? `${vv.height}px` : "";
      el.classList.toggle("up", up);
      el.classList.toggle("tight", up && vv.height < 600);
    };
    fit();
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);

  const swap = useCallback(async (fn: () => void) => { setOff(true); await pause(isStill() ? 0 : 380); fn(); setOff(false); }, []);

  /** Sends the code. Someone new gets an account; someone known signs in. They never have to choose. */
  const send = async (address: string) => {
    const known = await signIn.emailCode.sendCode({ emailAddress: address });
    if (!known.error) { way.current = "in"; return; }
    if (reason(known.error).code !== "form_identifier_not_found") throw known.error;
    const made = await signUp.create({ emailAddress: address });
    if (made.error) throw made.error;
    const sent = await signUp.verifications.sendEmailCode();
    if (sent.error) throw sent.error;
    way.current = "up";
  };

  const alreadyIn = (error: unknown) => {
    if (!/^(session_exists|identifier_already_signed_in)$/.test(reason(error).code)) return false;
    leaving.current = true; router.replace(destination());
    return true;
  };

  const good = /^\S+@\S+\.\S{2,}$/.test(email.trim());
  const submitEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    if (step !== "email" || busy || !good) return;
    const address = email.trim();
    setBusy(true); setNote(""); setCode(""); setEnd("");
    codeBox.current?.focus({ preventScroll: true }); // done inside the tap, so an iPhone keeps its keyboard open for the code
    try {
      await send(address);
      await swap(() => { setEmail(address); setStep("code"); });
    } catch (error) {
      if (alreadyIn(error)) return;
      setNote(plain(error));
      emailBox.current?.focus({ preventScroll: true });
    } finally {
      setBusy(false);
    }
  };

  const again = async () => {
    if (busy || end) return;
    setBusy(true); setNote("");
    try {
      if (way.current === "up") {
        const sent = await signUp.verifications.sendEmailCode();
        if (sent.error) throw sent.error;
      } else await send(email);
      setCode(""); setNote("Sent. Check your email again.");
      codeBox.current?.focus({ preventScroll: true });
    } catch (error) {
      if (!alreadyIn(error)) setNote(plain(error));
    } finally {
      setBusy(false);
    }
  };

  const wrong = async (text: string) => {
    setNote(text); setEnd("no");
    await pause(500);
    setCode(""); setEnd("");
    codeBox.current?.focus({ preventScroll: true });
  };

  const check = async (six: string) => {
    setEnd("wait"); setNote("");
    try {
      const done = way.current === "up" ? await signUp.verifications.verifyEmailCode({ code: six }) : await signIn.emailCode.verifyCode({ code: six });
      if (done.error) { if (!alreadyIn(done.error)) await wrong(plain(done.error)); return; }
      const status: string = (way.current === "up" ? signUp.status : signIn.status) ?? "";
      if (status !== "complete") {
        const need = way.current === "up" ? [...signUp.missingFields, ...signUp.unverifiedFields].join(", ").replace(/_/g, " ") : status.replace(/_/g, " ");
        console.error("[sign-in] Clerk is asking for something this page doesn't:", need);
        await wrong(`Your code worked, but your account still needs: ${need}.`);
        return;
      }
      leaving.current = true;
      // Someone new, unless they came from a friend's chart: those go right back to it.
      const fresh = way.current === "up" && !destination().startsWith("/friend/");
      const seen = goodbye(fresh);
      const go = async ({ decorateUrl }: { decorateUrl: (url: string) => string }) => {
        await seen;
        if (fresh) await dawn();
        const url = decorateUrl(fresh ? BIRTH_DETAILS : destination());
        if (/^https?:/.test(url)) window.location.href = url; else router.replace(url);
      };
      const out = way.current === "up" ? await signUp.finalize({ navigate: go }) : await signIn.finalize({ navigate: go });
      if (out.error) { leaving.current = false; await seen; await wrong(plain(out.error)); }
    } catch (error) {
      leaving.current = false;
      await wrong(plain(error));
    }
  };

  /** Light across the boxes, "You're in.", the form fades, then the name, and the sky stays. */
  const goodbye = async (fresh: boolean) => {
    codeBox.current?.blur();
    const k = isStill() ? 0.3 : 1;
    setEnd("lit");
    if (k === 1) for (let i = 0; i < 6; i++) setTimeout(() => row.current && burst(row.current, i, 22), i * 95);
    await pause(750 * k); setEnd("in"); setNote("You’re in.");
    await pause(1000 * k); setEnd("form");
    await pause(500 * k); setEnd("name");
    await pause((fresh ? 400 : 1000) * k);
  };

  const type = (raw: string) => {
    if (step !== "code" || end) return;
    const next = raw.replace(/\D/g, "").slice(0, 6);
    if (!isStill() && row.current) for (let i = code.length; i < next.length; i++) burst(row.current, i, 16);
    if (next && note) setNote("");
    setCode(next);
    if (next.length === 6) void check(next);
  };

  const gone = end === "form" || end === "name";
  const cells = "si-code" + (step === "email" ? " later" : "") + (end === "wait" ? " wait" : end === "no" ? " no" : end === "lit" ? " lit" : end === "in" || gone ? " ok" : "");

  return (
    <main className="si">
      <NightSky bright={gone} />
      <div ref={box} className={"si-in" + (step === "code" ? " two" : "") + (off ? " off" : "") + (gone ? " g1" : "") + (end === "name" ? " g2" : "")}>
        <h1 ref={mark} className="si-mark" aria-label="AstroPro XL">
          AstroPro<sup>XL</sup>
          <span className="si-aur" aria-hidden="true">AstroPro</span>
          <canvas aria-hidden="true" />
        </h1>
        <p className="si-tag">The Astrology Engine</p>

        {step === "email" && (
          <div className="si-sky">
            <div className="si-orb"><canvas ref={moon} width={192} height={192} aria-hidden="true" /></div>
            <span className="si-eye">{tonight ? phaseName(tonight.angle) : "\u00a0"}</span>
            <p className="si-sub">{tonight ? `Moon in ${tonight.moon} · Sun in ${tonight.sun}` : "\u00a0"}</p>
          </div>
        )}

        <form className="si-form" onSubmit={submitEmail} noValidate>
          {step === "email" && (
            <>
              <input ref={emailBox} className="si-field" type="email" name="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                enterKeyHint="go" placeholder="Email address" aria-label="Email address" value={email} onChange={(e) => { setEmail(e.target.value); if (note) setNote(""); }} />
              <button className={"si-go" + (good ? " on" : "")} type="submit" disabled={!good || busy}>{busy ? "Sending" : "Continue"}</button>
            </>
          )}
          {step === "code" && (
            <p className="si-sent" role="status">{note ? <span key={note}>{note}</span> : <>Enter the code we sent to <b>{email}</b></>}</p>
          )}
          <div key="code" ref={row} className={cells} aria-hidden={step === "email" && !busy}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <i key={i} className={(code[i] ? "hit" : "") + (typing && !end && i === code.length ? " at" : "")} style={{ animationDelay: end === "lit" ? `${i * 95}ms` : undefined }}>{code[i] ?? ""}</i>
            ))}
            <canvas aria-hidden="true" />
            <input ref={codeBox} type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} aria-label="Six number code" tabIndex={step === "code" ? 0 : -1}
              value={code} readOnly={!!end} onChange={(e) => type(e.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} />
          </div>
          {step === "email" && (
            <>
              {/* Clerk shows its "are you human" check here, only if it needs to. */}
              <div id="clerk-captcha" data-cl-theme="dark" data-cl-size="flexible" />
              {note
                ? <p className="si-oops" role="alert">{note}</p>
                : <p className="si-what" aria-label={LINES.join(". ")}><span className={line.cls} aria-hidden="true">{LINES[line.at]}</span></p>}
            </>
          )}
          {step === "code" && (
            <div className="si-lnk">
              <button type="button" onClick={() => void again()} disabled={busy}>Send again</button>
              <button type="button" onClick={() => { if (!end && !busy) void swap(() => { setStep("email"); setCode(""); setNote(""); }); }}>Change</button>
            </div>
          )}
        </form>
      </div>

      <style jsx global>{`
        .si { position: fixed; inset: 0; overflow: hidden; overflow: clip; background: #050816; color: #E2E8F0; font: 400 14px/1.45 ui-sans-serif, system-ui, -apple-system, sans-serif; font-variant-numeric: lining-nums; -webkit-tap-highlight-color: transparent; }
        .si-in { position: absolute; left: 0; right: 0; top: 0; height: 100%; padding: max(24px, env(safe-area-inset-top)) 40px max(24px, env(safe-area-inset-top)); display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; transition: opacity .36s; }
        .si-in.up { padding-bottom: 14px; }
        .si-in.off { opacity: 0; }
        .si-mark { position: relative; margin: 0; font: 500 min(86px, 19.5vw)/1.024 var(--font-display), serif; letter-spacing: -.012em; color: #fff; white-space: nowrap; text-shadow: 0 2px 2px rgba(0,0,0,.9), 0 5px 9px rgba(0,0,0,.9), 0 12px 22px rgba(0,0,0,.8), 0 24px 44px rgba(0,0,0,.6), 0 -4px 60px rgba(176,198,255,.5), 0 0 110px rgba(150,176,255,.34); }
        .si-mark sup { position: absolute; left: 100%; top: .62em; margin-left: .24em; font: 500 .244em/1 var(--font-caps), serif; letter-spacing: .05em; color: #F1D694; vertical-align: baseline; text-shadow: 0 1px 2px rgba(0,0,0,.9), 0 4px 8px rgba(0,0,0,.8), 0 0 20px rgba(241,214,148,.35); }
        .si-mark canvas { position: absolute; left: -50px; top: -40px; max-width: none; pointer-events: none; }
        .si-aur { position: absolute; left: 0; top: 0; opacity: 0; pointer-events: none; color: transparent; text-shadow: none; background: linear-gradient(100deg, transparent 36%, #5EEAD4 42%, #4ADE80 46%, #A7F3D0 49%, #38BDF8 53%, #818CF8 57%, #C084FC 61%, transparent 67%) 100% 0/340% 100% no-repeat; -webkit-background-clip: text; background-clip: text; filter: drop-shadow(0 0 11px rgba(74,222,190,.38)) drop-shadow(0 0 28px rgba(110,130,255,.28)); }
        .si-mark.play .si-aur { opacity: .74; }
        .si-mark.xl sup { animation: si-xl 1.8s both; }
        .si-tag { margin: 6px 0 0; font: 500 25px/30px var(--font-display), serif; letter-spacing: .01em; color: #D6DEEA; }
        .si-sky { display: flex; flex-direction: column; align-items: center; max-height: 200px; transition: max-height .3s ease, opacity .25s; }
        .si-in.tight .si-sky { max-height: 0; opacity: 0; }
        .si-orb { position: relative; width: 64px; height: 64px; margin-top: 52px; }
        .si-orb::before { content: ""; position: absolute; inset: -78px; border-radius: 50%; background: radial-gradient(closest-side, rgba(214,225,255,.34), rgba(190,206,255,.13) 42%, rgba(190,206,255,.04) 68%, transparent); }
        .si-orb canvas { position: relative; display: block; width: 64px; height: 64px; filter: drop-shadow(0 0 9px rgba(226,234,255,.5)); }
        .si-eye { margin-top: 18px; font: 500 11.5px/1.4 var(--font-caps), serif; letter-spacing: .18em; text-indent: .18em; text-transform: uppercase; color: #F1D694; }
        .si-sub { margin: 4px 0 0; color: #A9B6CB; font-size: 13px; }
        .si-form { position: relative; width: 100%; max-width: 360px; margin: 32px 0 0; }
        .si-in.up .si-form { margin-top: 24px; }
        .si-in.two .si-form { margin-top: 36px; }
        .si-field { display: block; width: 100%; height: 50px; padding: 0 16px; border: 1px solid rgba(203,213,225,.38); border-radius: 12px; background: rgba(5,8,22,.55); font-size: 16px; color: #fff; outline: none; transition: border-color .3s, box-shadow .3s; }
        .si-field::placeholder { color: #7C8AA3; opacity: 1; }
        .si-field:focus { border-color: rgba(255,255,255,.7); box-shadow: 0 0 14px rgba(226,235,255,.18); }
        .si-field:-webkit-autofill { -webkit-text-fill-color: #fff; transition: background-color 99999s; }
        .si-go { display: grid; place-items: center; width: 100%; height: 50px; margin-top: 12px; border: 0; border-radius: 12px; background: rgba(226,234,255,.1); box-shadow: inset 0 0 0 1px rgba(226,234,255,.22); font: 500 12.5px/1 var(--font-caps), serif; letter-spacing: .15em; text-indent: .15em; text-transform: uppercase; color: #DCE4F2; transition: background .3s, color .3s, box-shadow .3s; }
        .si-go.on { background: #EDF1FA; box-shadow: none; color: #0a1029; cursor: pointer; }
        .si-go.on:disabled { opacity: .75; }
        .si-what, .si-oops { margin: 18px 0 0; min-height: 16px; }
        .si-what span { display: block; font: 500 11.5px/1.4 var(--font-caps), serif; letter-spacing: .14em; text-indent: .14em; text-transform: uppercase; white-space: nowrap; color: #D5DDEC; transition: opacity .4s ease, transform .5s cubic-bezier(.3,0,.2,1); }
        .si-what .out { opacity: 0; transform: translateY(-5px); }
        .si-what .pre { opacity: 0; transform: translateY(6px); transition: none; }
        .si-oops { color: #F6C1B8; }
        .si-sent { margin: 0 0 24px; color: #A9B6CB; overflow-wrap: anywhere; }
        .si-sent b { font-weight: 500; color: #fff; }
        .si-sent span { display: block; animation: si-in .7s; }
        .si-code { position: relative; display: flex; justify-content: center; gap: 9px; }
        .si-code.later { position: absolute; left: 0; right: 0; top: 0; opacity: 0; pointer-events: none; }
        .si-code i { position: relative; flex: 0 1 43px; min-width: 0; display: grid; place-items: center; height: 52px; border: 1px solid rgba(203,213,225,.24); border-radius: 10px; font: 500 24px/1 var(--font-display), serif; font-variant-numeric: lining-nums; color: #fff; transition: border-color .3s, box-shadow .3s; }
        .si-code .at { border-color: rgba(255,255,255,.75); box-shadow: 0 0 14px rgba(226,235,255,.25); }
        .si-code .hit { animation: si-drop .42s cubic-bezier(.2,.8,.3,1); }
        .si-code.wait i { animation: si-wait 1.4s ease-in-out infinite; }
        .si-code.lit i { animation: si-lit 1s ease both; }
        .si-code.ok i { border-color: rgba(241,214,148,.8); color: #F1D694; animation: none; }
        .si-code.no { animation: si-no .45s; }
        .si-code.no i { border-color: rgba(248,180,170,.7); }
        .si-code canvas { position: absolute; left: -24px; top: -24px; max-width: none; pointer-events: none; }
        .si-code input { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; border: 0; opacity: 0; background: none; font-size: 16px; cursor: text; }
        .si-lnk { display: flex; justify-content: center; gap: 10px; margin-top: 14px; }
        .si-lnk button { min-height: 44px; padding: 8px; border: 0; background: none; color: #A9B6CB; font-size: 13.5px; cursor: pointer; }
        .si-lnk button:disabled { opacity: .5; }
        #clerk-captcha:not(:empty) { margin-top: 12px; }
        .si-form, .si-mark, .si-tag { transition: opacity .8s ease, transform 1.3s cubic-bezier(.3,0,.2,1); }
        .si-in.g1 .si-form, .si-in.g1 .si-tag { opacity: 0; }
        .si-in.g2 .si-mark { opacity: 0; transform: scale(1.07); }
        @media (max-width: 400px) { .si-in { padding-left: 28px; padding-right: 28px; } }
        @media (max-height: 640px) { .si-orb { margin-top: 26px; } .si-eye { margin-top: 12px; } .si-form { margin-top: 22px; } }
        @media (max-height: 520px) { .si-sky { display: none; } }
        @keyframes si-in { from { opacity: 0; } }
        @keyframes si-drop { 0% { border-color: rgba(190,240,232,.95); box-shadow: 0 0 16px rgba(120,220,220,.4); } }
        @keyframes si-wait { 50% { border-color: rgba(203,213,225,.6); } }
        @keyframes si-lit { 30% { border-color: #7FE9D6; color: #D9FFF6; box-shadow: 0 0 20px rgba(94,234,212,.5); } 60% { border-color: #A99BFA; color: #E9E3FF; box-shadow: 0 0 20px rgba(150,130,250,.45); } 100% { border-color: rgba(241,214,148,.8); color: #F1D694; box-shadow: 0 0 12px rgba(241,214,148,.18); } }
        @keyframes si-no { 25% { transform: translateX(-7px); } 50% { transform: translateX(6px); } 75% { transform: translateX(-3px); } }
        @keyframes si-xl { 0%, 100% { color: #F1D694; } 35% { color: #C6EFD2; text-shadow: 0 0 18px rgba(94,234,212,.55); } 65% { color: #D3C8F4; text-shadow: 0 0 18px rgba(167,139,250,.5); } }
        @media (prefers-reduced-motion: reduce) { .si * { animation: none !important; transition: none !important; } }
      `}</style>
    </main>
  );
}
